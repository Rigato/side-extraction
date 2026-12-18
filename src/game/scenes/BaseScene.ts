/**
 * WP3.1 — BaseScene 2D jogável e construível.
 *
 * Abrigo subterrâneo com iluminação quente/âmbar, operador real (Player +
 * LocomotionSystem) andando/pulando entre plataformas e 3 alas construíveis:
 * - Ala 1 (sempre): Elevador Esq., Bancada Improvisada, Comerciante, Stash,
 *   Terminal da Base (expansão das Alas 2/3) e Elevador Dir.
 * - Ala 2: Mecânico, Bancada, Rack de Armas (+ bônus −10% reparo/crafting).
 * - Ala 3: Médico, Armário Médico, Especialista em Drones/Doca (cofre 3×2)
 *   e Portão da Arena (gancho WP3.3).
 *
 * Interação: caminhar até cada estação/NPC e pressionar `E` (ou interact no
 * gamepad) abre exclusivamente o `panel` daquela estação. Atalhos globais:
 * `[T]` Talentos e `[Esc]` fecha o topo aberto. Menus pausam a caminhada.
 *
 * A cena não acessa React: toda comunicação sai pelo GameBus tipado
 * (`ui:baseScene`, `ui:basePanel`, `ui:mode`, `ui:toast`, `base:arenaAccess`).
 * Os assets vêm do catálogo via `baseAssets.ts` (fallback geométrico
 * obrigatório quando a chave P3 ainda não está no catálogo).
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  BASE_ARENA_LIGHT_PALETTE,
  BASE_CEILING_LIGHTS,
  BASE_CEILING_Y,
  BASE_DUST_MOTES,
  BASE_PARALLAX_LAYERS,
  BASE_PLATFORM_DRESSING,
  BASE_SCENE_ASSET_SPECS,
  BASE_SPAWN,
  BASE_STATIONS,
  BASE_VAULT_DOOR_SCALE,
  BASE_WING_BANNERS,
  BASE_WING_BANNER_Y,
  BASE_WING_DOORS,
  BASE_WING_LED_COLORS,
  BASE_WING_LIGHT_PALETTES,
  BASE_WING_SHADE_DEFS,
  BASE_WORLD,
  BASE_PLATFORMS,
  findNearestStation,
  resolveBaseStations,
  type BasePanelId,
  type BaseStationDef,
} from '../../shared/baseSceneMath';
import { resolveArenaGateDecision } from '../../shared/arenaMath';
import {
  isWingUnlocked,
  type BaseWingId,
  type BaseWings,
} from '../../shared/baseExpansion';
import { isBiomeId, type BiomeId } from '../../shared/biomes';
import { resolvePromptKind, transformPrompt } from '../../shared/gamepadMath';
import { settingsStore } from '../../shared/settings';
import { gameBus } from '../../shared/gameBus';
import type { SaveData, SaveSlotId, SaveV3 } from '../../shared/persistence';
import { applyAbandonedRun } from '../../shared/raid';
import {
  clearActiveSlot,
  createSlotSave,
  getActiveSlot,
  resolveSlotStorage,
  setActiveSlot,
} from '../../shared/saveSlots';
import { sceneForCommand, SceneKeys } from '../../shared/routes';
import type { UiMode } from '../../shared/state';
import { getGameBootContext } from '../assets/bootstrap';
import { Player } from '../entities/Player';
import { GamepadSystem } from '../systems/GamepadSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { addBaseSprite, addBaseTileSprite } from './baseAssets';

const COLORS = {
  far: 0x140e09,
  warm: 0xd9a441,
  amberText: '#e2b865',
  mutedText: '#a48a64',
  rustText: '#d97a4a',
  arena: 0xff6a3c,
  cyan: 0x4fe0e6,
} as const;

/** Dados de `scene.start` vindos do Menu Principal (WP4.1). */
export interface BaseSceneInit {
  readonly slot?: SaveSlotId;
  /** `true` = NOVO SAVE: substitui o conteúdo do slot pelo perfil padrão. */
  readonly fresh?: boolean;
}

const DEFAULT_BASE_SEED = 42;

function normalizeSeed(seed: number | undefined): number {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    return DEFAULT_BASE_SEED;
  }
  return Math.trunc(seed) >>> 0;
}

function randomRunSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

interface Destroyable {
  destroy(): void;
}

interface WingBanner {
  readonly wing: BaseWingId;
  readonly frame: Phaser.GameObjects.Rectangle;
  readonly title: Phaser.GameObjects.Text;
  readonly lock: Phaser.GameObjects.Text;
}

interface WingShade {
  readonly wing: 2 | 3;
  readonly rect: Phaser.GameObjects.Rectangle;
}

interface DoorVisual {
  readonly wing: 2 | 3;
  readonly sprite: Phaser.GameObjects.Image;
  readonly glow: Phaser.GameObjects.Image;
  readonly led: Phaser.GameObjects.Arc;
  readonly unlockedColor: number;
}

interface StationVisual {
  readonly station: BaseStationDef;
  readonly glow: Phaser.GameObjects.Image;
  readonly label: Phaser.GameObjects.Text;
  readonly indicator: Phaser.GameObjects.Text;
  readonly baseGlowScale: number;
  readonly baseGlowAlpha: number;
  readonly baseLabelColor: string;
  readonly indicatorY: number;
}

interface NpcAnimState {
  readonly x: number;
  readonly sprite: Phaser.GameObjects.Image;
  readonly baseScaleY: number;
  readonly phase: number;
}

interface AmbientDustVisual {
  readonly image: Phaser.GameObjects.Image;
  readonly baseX: number;
  readonly baseY: number;
  readonly radius: number;
  readonly phase: number;
  readonly speed: number;
  readonly baseAlpha: number;
}

interface AmbientWispVisual {
  readonly image: Phaser.GameObjects.Image;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseAlpha: number;
  readonly phase: number;
  readonly drift: number;
  readonly bob: number;
}

interface PulseLightVisual {
  readonly image: Phaser.GameObjects.Image;
  readonly baseAlpha: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
  readonly phase: number;
  readonly speed: number;
  readonly minFactor: number;
}

export class BaseScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private saveSystem!: SaveSystem;
  private inventory!: InventorySystem;
  private player!: Player;
  private locomotion!: LocomotionSystem;

  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private solids: Phaser.Geom.Rectangle[] = [];
  private stationObjects: Destroyable[] = [];
  private stationVisuals: StationVisual[] = [];
  private npcAnims: NpcAnimState[] = [];
  private sceneryObjects: Destroyable[] = [];
  private wingBanners: WingBanner[] = [];
  private wingShades: WingShade[] = [];
  private doorVisuals: DoorVisual[] = [];
  private ambientDust: AmbientDustVisual[] = [];
  private ambientWisps: AmbientWispVisual[] = [];
  private pulseLights: PulseLightVisual[] = [];
  private playerShadow: Phaser.GameObjects.Ellipse | null = null;
  private vignette: Phaser.GameObjects.Image | null = null;
  private visualTimeMs = 0;
  private promptText!: Phaser.GameObjects.Text;

  private keyE!: Phaser.Input.Keyboard.Key;
  private keyT!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;

  private unsubscribers: Array<() => void> = [];
  private onPageHide: (() => void) | null = null;
  private cleanedUp = false;
  private wasPaused = false;
  private nearestStation: BaseStationDef | null = null;
  private lastPrompt: string | null = null;
  private lastPromptDisplay: string | null = null;
  private wingsKey = '';
  private gamepad: GamepadSystem | null = null;
  private activeSlot: SaveSlotId | null = null;
  private freshSlot = false;

  constructor() {
    super({ key: SceneKeys.Base });
  }

  init(payload: BaseSceneInit = {}): void {
    this.activeSlot =
      payload.slot !== undefined && payload.slot !== null
        ? payload.slot
        : getActiveSlot();
    this.freshSlot = payload.fresh === true;
    if (this.activeSlot) {
      setActiveSlot(this.activeSlot);
    }
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.platformObjects = [];
    this.solids = [];
    this.stationObjects = [];
    this.stationVisuals = [];
    this.npcAnims = [];
    this.sceneryObjects = [];
    this.wingBanners = [];
    this.wingShades = [];
    this.doorVisuals = [];
    this.ambientDust = [];
    this.ambientWisps = [];
    this.pulseLights = [];
    this.playerShadow = null;
    this.vignette = null;
    this.visualTimeMs = 0;
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.wasPaused = false;
    this.nearestStation = null;
    this.lastPrompt = null;
    this.lastPromptDisplay = null;
    this.wingsKey = '';

    this.cameras.main.setBackgroundColor('#0d0907');
    this.physics.world.setBounds(0, 0, BASE_WORLD.width, BASE_WORLD.height);
    this.cameras.main.setBounds(0, 0, BASE_WORLD.width, BASE_WORLD.height);
    this.input.mouse?.disableContextMenu();

    this.drawBackdrop();
    this.createCeiling();
    this.createWingDoors();
    this.createTerrain();
    this.createAmbientFx();
    this.createVignette();

    // Save/Inventário do abrigo (mesma política de abandono do boot da raid:
    // penalidade de morte P5.10 — mochila/cinto e conteúdos perdidos,
    // armadura/capacete com chance de perda e armas danificadas).
    // WP4.1: o slot escolhido no menu isola principal/backup/corrompido; sem
    // slot (rotas de QA) o save legado de chave única continua valendo.
    this.saveSystem = new SaveSystem({ bus: gameBus, slot: this.activeSlot });
    if (this.freshSlot && this.activeSlot) {
      createSlotSave(resolveSlotStorage(), this.activeSlot);
      this.freshSlot = false;
    }
    gameBus.publishActiveSlot(this.activeSlot);
    let initialSave = this.saveSystem.load();
    if (initialSave.raidWasActive === true) {
      const recovered = applyAbandonedRun(
        initialSave as unknown as SaveV3,
      ) as unknown as SaveData;
      this.saveSystem.saveNow(recovered);
      initialSave = recovered;
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message:
          'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PERDIDOS; EQUIPAMENTO DANIFICADO',
      });
    }

    this.player = new Player(
      this,
      this.catalog,
      BASE_SPAWN.x,
      BASE_SPAWN.y,
    );
    this.createPlayerShadow();
    this.physics.add.collider(this.player, this.platformObjects);

    this.inventory = new InventorySystem({
      bus: gameBus,
      initialSave,
      saveSink: this.saveSystem,
      // P5.5: na Base a mobilidade é sempre 100% leve, independente do peso
      // da mochila; o InventorySystem segue publicando o peso real para a UI.
      onWeightRatioChanged: (_ratio) => {
        this.player?.setWeightRatio(0);
        this.locomotion?.setWeightRatio(0);
      },
    });
    this.inventory.setStashAvailable(true);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      onAnchoredJump: () => undefined,
      onReset: () => undefined,
    });
    this.player.setWeightRatio(0);
    this.locomotion.setWeightRatio(0);
    this.gamepad = new GamepadSystem();
    this.locomotion.setGamepadInput(this.gamepad);

    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.setupInput();
    this.createPromptText();
    this.createWingBanners();
    this.rebuildStations();

    this.bindEvents();

    this.onPageHide = () => {
      this.inventory?.saveNow();
    };
    window.addEventListener('pagehide', this.onPageHide);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    this.inventory.publishInventory();
    gameBus.publishUiMode('game');
    gameBus.publishBaseScene({ active: true, prompt: null });
    this.inventory.saveNow();
  }

  override update(time: number, delta: number): void {
    const uiModeBefore = gameBus.getUiMode();
    const settingsWasOpen = gameBus.getSettingsOpen();
    const skillTreeWasOpen = gameBus.getSkillTreeOpen();
    this.gamepad?.update(delta);

    const suppressGamepadGameplay =
      (uiModeBefore !== 'game' && gameBus.getUiMode() === 'game') ||
      (settingsWasOpen && !gameBus.getSettingsOpen()) ||
      (skillTreeWasOpen && !gameBus.getSkillTreeOpen());
    this.handleInput(suppressGamepadGameplay);

    const uiMode = gameBus.getUiMode();
    const skillTreeOpen = gameBus.getSkillTreeOpen();
    const paused = uiMode !== 'game' || skillTreeOpen || gameBus.getSettingsOpen();

    if (paused !== this.wasPaused) {
      this.wasPaused = paused;
      if (paused) {
        this.player.arcadeBody.setVelocity(0, 0);
        this.physics.world.pause();
      } else {
        this.physics.world.resume();
      }
      if (paused) {
        this.setPrompt(null);
      }
    }

    if (!paused) {
      this.locomotion.update(delta);
      const nearest = findNearestStation(
        { x: this.player.x, y: this.player.y },
        resolveBaseStations(this.inventory.getBaseWings()),
      );
      this.nearestStation = nearest;
      this.setPrompt(nearest);
    } else {
      this.nearestStation = null;
    }

    this.player.syncRig(time, delta);
    this.visualTimeMs += Number.isFinite(delta) && delta > 0 ? delta : 0;
    this.updateNpcLife();
    this.updateStationFocus(this.nearestStation);
    this.updatePlayerShadow();
    this.updateAmbientFx();
  }

  /* ---------------------------------------------------------------------- */
  /* Cenário / terreno                                                      */
  /* ---------------------------------------------------------------------- */

  private drawBackdrop(): void {
    const { width, height, floorTop } = BASE_WORLD;

    // Base escura sólida: garante zero buracos atrás do parallax.
    const base = this.add
      .rectangle(0, 0, width, height, COLORS.far, 1)
      .setOrigin(0, 0)
      .setDepth(-40);
    this.sceneryObjects.push(base);

    // Parallax real: arcos (0.25), tubulações (0.45), maquinário (0.65) e bunker (1.0).
    for (const layer of BASE_PARALLAX_LAYERS) {
      if (layer.key === 'bg_base_bunker') {
        // Fundo do bunker (scrollFactor 1) cobrindo o vão vertical até o piso.
        const panelHeight = BASE_SCENE_ASSET_SPECS[layer.key]?.height ?? 96;
        const rows = Math.ceil(floorTop / panelHeight);
        const bunkerHeight = rows * panelHeight;
        const bunker = addBaseTileSprite(
          this,
          this.catalog,
          layer.key,
          0,
          floorTop - bunkerHeight,
          width,
          bunkerHeight,
        );
        bunker
          .setScrollFactor(layer.scrollFactor, 1)
          .setDepth(layer.depth)
          .setAlpha(layer.alpha)
          .setTint(layer.tint);
        this.sceneryObjects.push(bunker);
        continue;
      }

      const panel = addBaseTileSprite(
        this,
        this.catalog,
        layer.key,
        0,
        0,
        width,
        height,
      );
      panel
        .setScrollFactor(layer.scrollFactor, 1)
        .setDepth(layer.depth)
        .setAlpha(layer.alpha)
        .setTint(layer.tint);
      this.sceneryObjects.push(panel);
    }

    // Overlays escuros das alas bloqueadas (atualizados em refreshWingBanners).
    for (const shadeDef of BASE_WING_SHADE_DEFS) {
      const rect = this.add
        .rectangle(
          shadeDef.x,
          shadeDef.y,
          shadeDef.width,
          shadeDef.height,
          0x050403,
          0.42,
        )
        .setOrigin(0, 0)
        .setDepth(3);
      this.wingShades.push({ wing: shadeDef.wing, rect });
      this.sceneryObjects.push(rect);
    }
  }

  private createCeiling(): void {
    const { width } = BASE_WORLD;
    const ceilingHeight = BASE_CEILING_Y;

    // Teto estrutural sólido em tile_base_wall + sombra de borda.
    const ceiling = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      0,
      0,
      width,
      ceilingHeight,
    )
      .setDepth(-20)
      .setTint(0x9a8e7c);
    const lip = this.add
      .rectangle(0, ceilingHeight, width, 6, 0x120d08, 0.85)
      .setOrigin(0, 1)
      .setDepth(-19);
    this.sceneryObjects.push(ceiling, lip);

    // Tubulações, cabos e dutos determinísticos ao longo do teto.
    const pipes = addBaseTileSprite(
      this,
      this.catalog,
      'prop_pipes',
      0,
      82,
      width,
      24,
    )
      .setDepth(-12)
      .setAlpha(0.9)
      .setTint(0xa89478);
    const cables = addBaseTileSprite(
      this,
      this.catalog,
      'prop_cables',
      0,
      110,
      width,
      24,
    )
      .setDepth(-11)
      .setAlpha(0.82)
      .setTint(0x6a6258);
    this.sceneryObjects.push(pipes, cables);

    const ventXs = [300, 860, 1460, 2020, 2450, 2900, 3240];
    ventXs.forEach((x, index) => {
      const vent = addBaseSprite(
        this,
        this.catalog,
        'prop_vent_duct',
        x,
        78 + (index % 2) * 6,
      );
      vent
        .setScale(vent.scaleX * 1.1, vent.scaleY * 1.1)
        .setDepth(-10)
        .setTint(0x98a39b);
      this.sceneryObjects.push(vent);
    });

    // Luminárias, cones, halos e névoa por feixe (paleta por ala).
    BASE_CEILING_LIGHTS.forEach((lightDef, index) => {
      const fixture = addBaseSprite(
        this,
        this.catalog,
        'prop_light_fixture',
        lightDef.x,
        lightDef.y,
      );
      fixture
        .setScale(fixture.scaleX * 1.12, fixture.scaleY * 1.12)
        .setDepth(-9)
        .setTint(lightDef.fixtureTint);

      const cone = addBaseSprite(
        this,
        this.catalog,
        'light_fixture_cone',
        lightDef.x,
        lightDef.y + 8,
      );
      cone
        .setScale(cone.scaleX * 1.55, cone.scaleY * 1.55)
        .setDepth(-17)
        .setTint(lightDef.coneTint)
        .setAlpha(lightDef.coneAlpha)
        .setBlendMode(Phaser.BlendModes.ADD);

      const glow = addBaseSprite(
        this,
        this.catalog,
        'light_glow_soft',
        lightDef.x,
        lightDef.y + 4,
      );
      glow
        .setScale(glow.scaleX * 1.1, glow.scaleY * 1.1)
        .setDepth(-16)
        .setTint(lightDef.glowTint)
        .setAlpha(lightDef.glowAlpha)
        .setBlendMode(Phaser.BlendModes.ADD);

      const phase = index * 0.83;
      if (lightDef.pulse) {
        this.pulseLights.push({
          image: glow,
          baseAlpha: lightDef.glowAlpha,
          baseScaleX: glow.scaleX,
          baseScaleY: glow.scaleY,
          phase,
          speed: 0.0034,
          minFactor: 0.35,
        });
        this.pulseLights.push({
          image: cone,
          baseAlpha: lightDef.coneAlpha,
          baseScaleX: cone.scaleX,
          baseScaleY: cone.scaleY,
          phase: phase + 0.4,
          speed: 0.0034,
          minFactor: 0.3,
        });
      }

      const wisp = addBaseSprite(
        this,
        this.catalog,
        'fx_fog_wisp',
        lightDef.x,
        lightDef.y + 96,
      );
      wisp
        .setScale(wisp.scaleX * 1.15, wisp.scaleY * 0.85)
        .setDepth(-15.5)
        .setTint(lightDef.glowTint)
        .setAlpha(0.09)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.ambientWisps.push({
        image: wisp,
        baseX: lightDef.x,
        baseY: lightDef.y + 96,
        baseAlpha: 0.09,
        phase: phase + 1.2,
        drift: 26,
        bob: 5,
      });
      this.sceneryObjects.push(fixture, cone, glow, wisp);
    });

    // Halo pulsante do Portão da Arena (vermelho-âmbar).
    const arenaGate = BASE_STATIONS.find((station) => station.id === 'arena_gate');
    if (arenaGate) {
      const arenaGlow = addBaseSprite(
        this,
        this.catalog,
        'light_glow_soft',
        arenaGate.x,
        arenaGate.y - 66,
      );
      arenaGlow
        .setScale(arenaGlow.scaleX * 1.9, arenaGlow.scaleY * 1.9)
        .setDepth(4.2)
        .setTint(BASE_ARENA_LIGHT_PALETTE.glow)
        .setAlpha(0.16)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.pulseLights.push({
        image: arenaGlow,
        baseAlpha: 0.17,
        baseScaleX: arenaGlow.scaleX,
        baseScaleY: arenaGlow.scaleY,
        phase: 0,
        speed: 0.0042,
        minFactor: 0.3,
      });
      this.sceneryObjects.push(arenaGlow);
    }
  }

  private createWingDoors(): void {
    const floorTop = BASE_WORLD.floorTop;
    const doorEntry = this.catalog.assets['prop_vault_door'];
    const readerSocket = doorEntry?.sockets.reader ?? { x: 46, y: 48 };
    const doorPivot = doorEntry?.pivot ?? { x: 24, y: 96 };

    for (const def of BASE_WING_DOORS) {
      const bulkhead = addBaseTileSprite(
        this,
        this.catalog,
        'tile_base_wall',
        def.x - 52,
        floorTop - 184,
        104,
        184,
      )
        .setDepth(4.4)
        .setTint(0x8f8474);
      const shadow = this.add
        .ellipse(def.x, floorTop + 4, 78, 10, 0x000000, 0.4)
        .setDepth(2.5);

      const sprite = addBaseSprite(
        this,
        this.catalog,
        'prop_vault_door',
        def.x,
        floorTop,
      );
      sprite
        .setScale(
          sprite.scaleX * BASE_VAULT_DOOR_SCALE,
          sprite.scaleY * BASE_VAULT_DOOR_SCALE,
        )
        .setDepth(5.6);

      const readerX =
        def.x + (readerSocket.x - doorPivot.x) * BASE_VAULT_DOOR_SCALE;
      const readerY =
        floorTop + (readerSocket.y - doorPivot.y) * BASE_VAULT_DOOR_SCALE;
      const reader = addBaseSprite(
        this,
        this.catalog,
        'prop_keycard_reader',
        readerX,
        readerY,
      );
      reader
        .setScale(reader.scaleX * 1.35, reader.scaleY * 1.35)
        .setDepth(6.2);

      const ledY = readerY - 13;
      const glow = addBaseSprite(
        this,
        this.catalog,
        'light_glow_soft',
        readerX,
        ledY,
      );
      glow
        .setScale(glow.scaleX * 0.36, glow.scaleY * 0.36)
        .setDepth(6.1)
        .setTint(BASE_WING_LED_COLORS.locked)
        .setAlpha(0.42)
        .setBlendMode(Phaser.BlendModes.ADD);
      const led = this.add
        .circle(readerX, ledY, 3, BASE_WING_LED_COLORS.locked, 1)
        .setStrokeStyle(1, 0x1a0f0c, 0.9)
        .setDepth(6.3);

      this.doorVisuals.push({
        wing: def.wing,
        sprite,
        glow,
        led,
        unlockedColor:
          def.wing === 2
            ? BASE_WING_LED_COLORS.wing2Unlocked
            : BASE_WING_LED_COLORS.wing3Unlocked,
      });
      this.sceneryObjects.push(bulkhead, shadow, sprite, reader, glow, led);
    }
  }

  private createTerrain(): void {
    const { width, height, floorTop } = BASE_WORLD;
    const floorHeight = height - floorTop;
    const floor = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_floor',
      0,
      floorTop,
      width,
      floorHeight,
    ).setDepth(0);
    this.registerSolid(floor, 0, floorTop, width, floorHeight);

    // Paredes laterais.
    const leftWall = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      0,
      0,
      48,
      floorTop,
    ).setDepth(0);
    this.registerSolid(leftWall, 0, 0, 48, floorTop);
    const rightWall = addBaseTileSprite(
      this,
      this.catalog,
      'tile_base_wall',
      width - 48,
      0,
      48,
      floorTop,
    ).setDepth(0);
    this.registerSolid(rightWall, width - 48, 0, 48, floorTop);

    // Plataformas (lajes finas alcançáveis por pulo) + acabamento das pontas.
    for (const platform of BASE_PLATFORMS) {
      const tile = addBaseTileSprite(
        this,
        this.catalog,
        'tile_base_platform',
        platform.x,
        platform.y,
        platform.width,
        platform.height,
      ).setDepth(1);
      this.registerSolid(
        tile,
        platform.x,
        platform.y,
        platform.width,
        platform.height,
      );

      const capLeft = addBaseSprite(
        this,
        this.catalog,
        'tile_platform_endcap_l',
        platform.x,
        platform.y,
      );
      capLeft
        .setScale(capLeft.scaleX * 1.5, capLeft.scaleY * 1.5)
        .setDepth(1.2);
      const capRight = addBaseSprite(
        this,
        this.catalog,
        'tile_platform_endcap_r',
        platform.x + platform.width,
        platform.y,
      );
      capRight
        .setScale(capRight.scaleX * 1.5, capRight.scaleY * 1.5)
        .setDepth(1.2);
      this.sceneryObjects.push(capLeft, capRight);
    }

    // Set dressing leve (sem física/colisão/interação).
    for (const dressing of BASE_PLATFORM_DRESSING) {
      const prop = addBaseSprite(
        this,
        this.catalog,
        dressing.key,
        dressing.x,
        dressing.y,
      );
      prop
        .setScale(prop.scaleX * dressing.scale, prop.scaleY * dressing.scale)
        .setTint(dressing.tint)
        .setDepth(1.5);
      this.sceneryObjects.push(prop);
    }
  }

  private createAmbientFx(): void {
    for (const mote of BASE_DUST_MOTES) {
      const image = addBaseSprite(
        this,
        this.catalog,
        'fx_dust_mote',
        mote.x,
        mote.y,
      );
      image
        .setScale(image.scaleX * mote.scale, image.scaleY * mote.scale)
        .setTint(mote.tint)
        .setAlpha(mote.alpha)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(-15);
      this.ambientDust.push({
        image,
        baseX: mote.x,
        baseY: mote.y,
        radius: mote.radius,
        phase: mote.phase,
        speed: mote.speed,
        baseAlpha: mote.alpha,
      });
      this.sceneryObjects.push(image);
    }
  }

  private createVignette(): void {
    const viewWidth = this.scale.width || 1920;
    const viewHeight = this.scale.height || 1080;
    const spec = BASE_SCENE_ASSET_SPECS.fx_atmosphere_vignette;
    const specWidth = spec?.width ?? 640;
    const specHeight = spec?.height ?? 360;
    const vignette = addBaseSprite(
      this,
      this.catalog,
      'fx_atmosphere_vignette',
      0,
      0,
    );
    vignette
      .setScale(
        vignette.scaleX * (viewWidth / specWidth),
        vignette.scaleY * (viewHeight / specHeight),
      )
      .setScrollFactor(0)
      .setDepth(20)
      .setAlpha(0.4);
    this.vignette = vignette;
    this.sceneryObjects.push(vignette);
  }

  private createPlayerShadow(): void {
    this.playerShadow = this.add
      .ellipse(this.player.x, this.player.y + 4, 34, 10, 0x000000, 0.34)
      .setDepth(2.4);
    this.sceneryObjects.push(this.playerShadow);
  }

  private updateNpcLife(): void {
    if (!this.player) {
      return;
    }
    for (const npc of this.npcAnims) {
      const breath = Math.sin(this.visualTimeMs * 0.0024 + npc.phase);
      npc.sprite.scaleY = npc.baseScaleY * (1 + breath * 0.022);
      const dx = this.player.x - npc.x;
      if (Math.abs(dx) <= 280) {
        npc.sprite.setFlipX(dx < 0);
      }
    }
  }

  private updateStationFocus(station: BaseStationDef | null): void {
    const focusedId = station?.id ?? null;
    const pulse = 0.5 + 0.5 * Math.sin(this.visualTimeMs * 0.006);
    for (const visual of this.stationVisuals) {
      const focused = visual.station.id === focusedId;
      if (focused) {
        visual.glow.setAlpha(
          Math.min(0.7, visual.baseGlowAlpha + 0.16 + 0.14 * pulse),
        );
        const focusScale = visual.baseGlowScale * (1.06 + 0.12 * pulse);
        visual.glow.setScale(focusScale, focusScale);
        visual.label.setColor('#fff1c9');
        visual.indicator.setAlpha(0.45 + 0.55 * pulse);
        visual.indicator.setY(
          visual.indicatorY + Math.sin(this.visualTimeMs * 0.006) * 2,
        );
      } else {
        visual.glow.setAlpha(visual.baseGlowAlpha);
        visual.glow.setScale(visual.baseGlowScale, visual.baseGlowScale);
        visual.label.setColor(visual.baseLabelColor);
        visual.indicator.setAlpha(0);
        visual.indicator.setY(visual.indicatorY);
      }
    }
  }

  private updatePlayerShadow(): void {
    if (!this.playerShadow || !this.player) {
      return;
    }
    const px = this.player.x;
    const py = this.player.y;
    let surfaceY: number = BASE_WORLD.floorTop;
    let found = false;
    for (const solid of this.solids) {
      if (px < solid.left - 6 || px > solid.right + 6) {
        continue;
      }
      if (solid.top < py - 4) {
        continue;
      }
      if (!found || solid.top < surfaceY) {
        surfaceY = solid.top;
        found = true;
      }
    }
    this.playerShadow.setPosition(px, surfaceY + 4);
    const height = Math.max(0, surfaceY - py);
    this.playerShadow.setAlpha(Math.max(0.12, 0.34 - height * 0.0012));
    const scale = Math.max(0.55, 1 - height * 0.0015);
    this.playerShadow.setScale(scale, 1);
  }

  private updateAmbientFx(): void {
    const t = this.visualTimeMs;
    for (const dust of this.ambientDust) {
      const phase = t * dust.speed + dust.phase;
      dust.image.x = dust.baseX + Math.cos(phase * 0.7) * dust.radius * 0.55;
      dust.image.y = dust.baseY + Math.sin(phase) * dust.radius;
      dust.image.setAlpha(
        dust.baseAlpha * (0.62 + 0.38 * Math.sin(t * 0.0011 + dust.phase)),
      );
    }
    for (const wisp of this.ambientWisps) {
      wisp.image.x = wisp.baseX + Math.sin(t * 0.00035 + wisp.phase) * wisp.drift;
      wisp.image.y =
        wisp.baseY + Math.sin(t * 0.0005 + wisp.phase * 1.7) * wisp.bob;
      wisp.image.setAlpha(
        wisp.baseAlpha * (0.7 + 0.3 * Math.sin(t * 0.0008 + wisp.phase)),
      );
    }
    for (const pulse of this.pulseLights) {
      const wave = 0.5 + 0.5 * Math.sin(t * pulse.speed + pulse.phase);
      const factor = pulse.minFactor + (1 - pulse.minFactor) * wave;
      pulse.image.setAlpha(pulse.baseAlpha * factor);
      const scale = 0.96 + 0.08 * wave;
      pulse.image.setScale(
        pulse.baseScaleX * scale,
        pulse.baseScaleY * scale,
      );
    }
  }

  private registerSolid(
    tile: Phaser.GameObjects.TileSprite,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.platformObjects.push(tile);
    this.physics.add.existing(tile, true);
    this.solids.push(new Phaser.Geom.Rectangle(x, y, width, height));
  }

  private createPromptText(): void {
    this.promptText = this.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#f2d08a',
        backgroundColor: 'rgba(12, 9, 6, 0.82)',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(30)
      .setVisible(false);
  }

  private createWingBanners(): void {
    for (const def of BASE_WING_BANNERS) {
      const frame = this.add
        .rectangle(def.x, BASE_WING_BANNER_Y, def.width, 58, 0x120c08, 0.72)
        .setStrokeStyle(1, 0x8a6230, 0.75)
        .setDepth(4.2);
      const title = this.add
        .text(def.x, BASE_WING_BANNER_Y - 8, def.title, {
          fontFamily: 'monospace',
          fontSize: '13px',
          color: COLORS.amberText,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(4.5);
      const lock = this.add
        .text(def.x, BASE_WING_BANNER_Y + 12, '', {
          fontFamily: 'monospace',
          fontSize: '10px',
          color: COLORS.rustText,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(4.5);
      this.wingBanners.push({ wing: def.wing, frame, title, lock });
    }
  }

  private refreshWingBanners(wings: BaseWings): void {
    for (const banner of this.wingBanners) {
      const unlocked = isWingUnlocked(wings, banner.wing);
      banner.title.setColor(unlocked ? COLORS.amberText : '#7a6548');
      banner.title.setAlpha(unlocked ? 1 : 0.65);
      banner.frame.setStrokeStyle(
        1,
        unlocked ? 0x8a6230 : 0x4a3b2a,
        unlocked ? 0.75 : 0.55,
      );
      banner.lock.setText(
        unlocked ? '' : 'BLOQUEADA · USE O TERMINAL DA BASE [E]',
      );
    }
    for (const shade of this.wingShades) {
      shade.rect.setVisible(!isWingUnlocked(wings, shade.wing));
    }
    for (const door of this.doorVisuals) {
      const unlocked = isWingUnlocked(wings, door.wing);
      const color = unlocked ? door.unlockedColor : BASE_WING_LED_COLORS.locked;
      door.led.setFillStyle(color, 1);
      door.glow.setTint(color);
      door.glow.setAlpha(unlocked ? 0.55 : 0.42);
      door.sprite.setTint(unlocked ? 0xffffff : 0xa89a8c);
      door.sprite.setAlpha(unlocked ? 1 : 0.95);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Estações / NPCs                                                        */
  /* ---------------------------------------------------------------------- */

  private rebuildStations(): void {
    for (const object of this.stationObjects) {
      object.destroy();
    }
    this.stationObjects = [];
    this.stationVisuals = [];
    this.npcAnims = [];

    const wings = this.inventory.getBaseWings();
    this.wingsKey = JSON.stringify(wings.unlocked);
    this.refreshWingBanners(wings);

    const stations = resolveBaseStations(wings);
    stations.forEach((station, index) => {
      const spec = BASE_SCENE_ASSET_SPECS[station.spriteKey];
      const spriteWidth = spec?.width ?? 44;
      const spriteHeight = spec?.height ?? 60;
      const glowTint =
        station.wing === 1
          ? BASE_WING_LIGHT_PALETTES[1].glow
          : station.wing === 2
            ? BASE_WING_LIGHT_PALETTES[2].glow
            : station.id === 'arena_gate'
              ? COLORS.arena
              : BASE_WING_LIGHT_PALETTES[3].glow;

      const shadow = this.add
        .ellipse(
          station.x,
          station.y + 3,
          Math.max(28, spriteWidth * 1.15),
          9,
          0x000000,
          0.36,
        )
        .setDepth(2.5);

      const glow = addBaseSprite(
        this,
        this.catalog,
        'light_glow_soft',
        station.x,
        station.y - spriteHeight * 0.45,
      );
      const baseGlowScale = glow.scaleX * 0.7;
      glow
        .setScale(baseGlowScale, baseGlowScale)
        .setDepth(5)
        .setTint(glowTint)
        .setAlpha(0.16)
        .setBlendMode(Phaser.BlendModes.ADD);

      const sprite = addBaseSprite(
        this,
        this.catalog,
        station.spriteKey,
        station.x,
        station.y,
      ).setDepth(6);

      const baseLabelColor = station.kind === 'npc' ? '#f2d08a' : '#c9a468';
      const label = this.add
        .text(station.x, station.y - spriteHeight - 10, station.label, {
          fontFamily: 'monospace',
          fontSize: '10px',
          color: baseLabelColor,
          align: 'center',
          backgroundColor: 'rgba(10, 7, 5, 0.55)',
          padding: { x: 4, y: 2 },
        })
        .setOrigin(0.5, 1)
        .setDepth(8);

      const marker =
        station.action === 'arenaGate'
          ? this.add
              .text(station.x, station.y - spriteHeight - 28, '[ARENA]', {
                fontFamily: 'monospace',
                fontSize: '9px',
                color: '#e07040',
                backgroundColor: 'rgba(10, 7, 5, 0.55)',
                padding: { x: 3, y: 1 },
              })
              .setOrigin(0.5, 1)
              .setDepth(8)
          : null;

      const labelY = station.y - spriteHeight - 10;
      const indicatorY = labelY - (marker ? 36 : 20);
      const indicator = this.add
        .text(station.x, indicatorY, '▼', {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: '#ffe2a0',
        })
        .setOrigin(0.5, 1)
        .setDepth(8.5)
        .setAlpha(0);

      this.stationObjects.push(shadow, glow, sprite, label, indicator);
      if (marker) {
        this.stationObjects.push(marker);
      }

      this.stationVisuals.push({
        station,
        glow,
        label,
        indicator,
        baseGlowScale,
        baseGlowAlpha: 0.16,
        baseLabelColor,
        indicatorY,
      });

      if (station.kind === 'npc') {
        this.npcAnims.push({
          x: station.x,
          sprite,
          baseScaleY: sprite.scaleY,
          phase: index * 1.37 + station.x * 0.011,
        });
      }
    });
  }

  private promptPresentation(): { kind: 'keyboard' | 'gamepad'; preset: 'xbox' | 'playstation' } {
    const prefs = settingsStore.getPreferences();
    const input = gameBus.getInputState();
    return {
      kind: resolvePromptKind(prefs.promptMode, input.lastInputKind),
      preset: input.preset,
    };
  }

  private setPrompt(station: BaseStationDef | null): void {
    const prompt = station?.prompt ?? null;
    if (prompt !== this.lastPrompt) {
      this.lastPrompt = prompt;
      gameBus.publishBaseScene({ active: true, prompt });
    }
    const presentation = this.promptPresentation();
    const display =
      prompt === null
        ? null
        : transformPrompt(prompt, presentation.kind, {
            preset: presentation.preset,
          });
    if (display === this.lastPromptDisplay) {
      return;
    }
    this.lastPromptDisplay = display;
    if (station && display) {
      this.promptText
        .setText(display)
        .setPosition(station.x, station.y - 108)
        .setVisible(true);
    } else {
      this.promptText.setVisible(false);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Input / fluxo de UI                                                    */
  /* ---------------------------------------------------------------------- */

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível na BaseScene.');
    }
    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.E,
      Phaser.Input.Keyboard.KeyCodes.T,
      Phaser.Input.Keyboard.KeyCodes.ESC,
    ]);
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyT = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
  }

  private handleInput(suppressGamepadGameplay = false): void {
    if (this.gamepad?.wasPressed('select')) {
      gameBus.publishSettingsOpen(!gameBus.getSettingsOpen());
    }
    if (gameBus.getSettingsOpen()) {
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.keyEscape)) {
      if (gameBus.getSkillTreeOpen()) {
        gameBus.publishSkillTreeOpen(false);
        return;
      }
      if (gameBus.getUiMode() === 'base') {
        this.closeBaseOverlay();
        return;
      }
    }

    if (gameBus.getUiMode() !== 'game' || gameBus.getSkillTreeOpen()) {
      if (this.gamepad?.wasPressed('menu')) {
        if (gameBus.getSkillTreeOpen()) {
          gameBus.publishSkillTreeOpen(false);
        } else if (gameBus.getUiMode() === 'base') {
          this.closeBaseOverlay();
        }
      }
      return;
    }

    if (
      Phaser.Input.Keyboard.JustDown(this.keyE) ||
      (!suppressGamepadGameplay && this.gamepad?.wasPressed('interact'))
    ) {
      this.interactNearest();
    } else if (Phaser.Input.Keyboard.JustDown(this.keyT)) {
      gameBus.publishSkillTreeOpen(true);
    } else if (!suppressGamepadGameplay && this.gamepad?.wasPressed('swap')) {
      gameBus.publishSkillTreeOpen(true);
    }
  }

  private interactNearest(): void {
    const station = this.nearestStation;
    if (!station) {
      return;
    }

    if (station.action === 'arenaGate') {
      const wings = this.inventory.getBaseWings();
      const unlocked = isWingUnlocked(wings, 3);
      gameBus.emit('base:arenaAccess', { unlocked });
      const decision = resolveArenaGateDecision(
        wings,
        this.inventory.countArenaPasses(),
      );
      if (decision === 'locked') {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message: 'PORTÃO DA ARENA BLOQUEADO — DESBLOQUEIE A ALA 3.',
        });
        return;
      }
      if (decision === 'no-pass') {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message:
            'PASSE DA ARENA NECESSÁRIO — COMPRE NO COMERCIANTE (350 CR) OU DROP EM COFRES/CHEFES.',
        });
        return;
      }
      // O backend (`InventorySystem`) consome o passe atomicamente e emite
      // `arena:entered`; o listener abaixo inicia a ArenaScene.
      gameBus.emit('cmd:enterArena', {});
      return;
    }

    if (station.id === 'npc_medic') {
      gameBus.emit('cmd:medicHeal', undefined);
    }

    if (station.panel) {
      this.openPanel(station.panel);
    }
  }

  private openPanel(panel: BasePanelId): void {
    if (gameBus.getUiMode() === 'base') {
      gameBus.publishBasePanel(panel);
      return;
    }
    gameBus.publishSkillTreeOpen(false);
    this.inventory.publishInventory();
    gameBus.publishBasePanel(panel);
    this.setUiMode('base');
  }

  private closeBaseOverlay(): void {
    gameBus.publishSkillTreeOpen(false);
    this.inventory.publishInventory();
    this.setUiMode('game');
  }

  private setUiMode(mode: UiMode): void {
    gameBus.publishUiMode(mode);
    if (mode !== 'game') {
      this.player.arcadeBody.setVelocity(0, 0);
      this.setPrompt(null);
    }
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      gameBus.on('cmd:openBasePanel', (payload) => {
        if (payload?.panel) {
          this.openPanel(payload.panel);
        }
      }),
      gameBus.on('cmd:closeUi', () => {
        if (gameBus.getSkillTreeOpen()) {
          gameBus.publishSkillTreeOpen(false);
          return;
        }
        if (gameBus.getUiMode() === 'base') {
          this.closeBaseOverlay();
        }
      }),
      gameBus.on('cmd:startRun', (payload) => {
        const seed =
          typeof payload?.seed === 'number' && Number.isFinite(payload.seed)
            ? normalizeSeed(payload.seed)
            : randomRunSeed();
        const rawBiome = payload?.biome;
        const biome: BiomeId | undefined = isBiomeId(rawBiome)
          ? rawBiome
          : undefined;
        this.inventory.saveNow();
        this.scene.start(sceneForCommand('cmd:startRun'), {
          seed,
          ...(biome !== undefined ? { biome } : {}),
          ...(this.activeSlot !== null ? { slot: this.activeSlot } : {}),
        });
      }),
      gameBus.on('cmd:goToMenu', () => {
        // Devolve ao Menu Principal para trocar de slot. O flush garante que
        // qualquer mutação pendente do Abrigo já esteja no artefato do slot.
        this.inventory.saveNow();
        this.saveSystem.flush();
        clearActiveSlot();
        gameBus.publishActiveSlot(null);
        this.scene.start(SceneKeys.Menu);
      }),
      gameBus.on('arena:entered', (payload) => {
        const seed =
          typeof payload?.seed === 'number' && Number.isFinite(payload.seed)
            ? normalizeSeed(payload.seed)
            : randomRunSeed();
        this.inventory.saveNow();
        this.scene.start(SceneKeys.Arena, { seed });
      }),
      gameBus.on('inventory:state', () => {
        const wings = this.inventory.getBaseWings();
        const key = JSON.stringify(wings.unlocked);
        if (key !== this.wingsKey) {
          this.rebuildStations();
        }
      }),
    );
  }

  private cleanup(): void {
    if (this.cleanedUp) {
      return;
    }
    this.cleanedUp = true;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];

    if (this.onPageHide) {
      window.removeEventListener('pagehide', this.onPageHide);
      this.onPageHide = null;
    }

    if (this.inventory) {
      this.inventory.saveNow();
      this.inventory.dispose();
    }
    this.saveSystem?.dispose();
    this.gamepad?.destroy();
    this.gamepad = null;

    gameBus.publishSkillTreeOpen(false);
    gameBus.publishBaseScene({ active: false, prompt: null });
    if (gameBus.getUiMode() === 'base') {
      gameBus.publishUiMode('game');
    }

    if (this.physics?.world) {
      this.physics.world.resume();
    }
    this.wasPaused = false;

    for (const object of this.stationObjects) {
      object.destroy();
    }
    this.stationObjects = [];
    this.stationVisuals = [];
    this.npcAnims = [];

    for (const banner of this.wingBanners) {
      banner.frame.destroy();
      banner.title.destroy();
      banner.lock.destroy();
    }
    this.wingBanners = [];
    this.wingShades = [];
    this.doorVisuals = [];
    this.ambientDust = [];
    this.ambientWisps = [];
    this.pulseLights = [];

    for (const object of this.sceneryObjects) {
      object.destroy();
    }
    this.sceneryObjects = [];
    this.playerShadow = null;
    this.vignette = null;
  }
}
