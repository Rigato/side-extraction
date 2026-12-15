/**
 * WP3.1 — BaseScene 2D jogável e construível.
 *
 * Abrigo subterrâneo com iluminação quente/âmbar, operador real (Player +
 * LocomotionSystem) andando/pulando entre plataformas e 3 alas construíveis:
 * - Ala 1 (sempre): Elevador, Comerciante, Caixa de Munição, Stash.
 * - Ala 2: Mecânico, Bancada, Rack de Armas (+ bônus −10% reparo/crafting).
 * - Ala 3: Médico, Armário Médico, Especialista em Drones/Doca (cofre 3×2)
 *   e Portão da Arena (gancho WP3.3).
 *
 * Interação: `E` por proximidade nas estações/NPCs + atalhos sempre acessíveis
 * `[I]` Stash/Loadout, `[T]` Talentos, `[B]` Comerciante/Bancada e `[R]`
 * Iniciar Raid. Menus pausam a caminhada; `Esc` fecha o topo aberto.
 *
 * A cena não acessa React: toda comunicação sai pelo GameBus tipado
 * (`ui:baseScene`, `ui:basePanel`, `ui:mode`, `ui:toast`, `base:arenaAccess`).
 * Os assets vêm do catálogo via `baseAssets.ts` (fallback geométrico
 * obrigatório quando a chave P3 ainda não está no catálogo).
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  BASE_SCENE_ASSET_SPECS,
  BASE_SPAWN,
  BASE_WORLD,
  BASE_PLATFORMS,
  findNearestStation,
  resolveBaseStations,
  type BasePanelId,
  type BaseStationDef,
} from '../../shared/baseSceneMath';
import { resolveArenaGateDecision } from '../../shared/arenaMath';
import { isWingUnlocked, type BaseWings } from '../../shared/baseExpansion';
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
  readonly wing: 1 | 2 | 3;
  readonly title: Phaser.GameObjects.Text;
  readonly lock: Phaser.GameObjects.Text;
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
  private wingBanners: WingBanner[] = [];
  private promptText!: Phaser.GameObjects.Text;

  private keyE!: Phaser.Input.Keyboard.Key;
  private keyI!: Phaser.Input.Keyboard.Key;
  private keyT!: Phaser.Input.Keyboard.Key;
  private keyB!: Phaser.Input.Keyboard.Key;
  private keyR!: Phaser.Input.Keyboard.Key;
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
    this.wingBanners = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.wasPaused = false;
    this.nearestStation = null;
    this.lastPrompt = null;
    this.lastPromptDisplay = null;
    this.wingsKey = '';

    this.cameras.main.setBackgroundColor('#140e09');
    this.physics.world.setBounds(0, 0, BASE_WORLD.width, BASE_WORLD.height);
    this.cameras.main.setBounds(0, 0, BASE_WORLD.width, BASE_WORLD.height);
    this.input.mouse?.disableContextMenu();

    this.drawBackdrop();
    this.createTerrain();

    // Save/Inventário do abrigo (mesma política de abandono do boot da raid).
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
        message: 'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PADRÃO RESTAURADOS',
      });
    }

    this.player = new Player(
      this,
      this.catalog,
      BASE_SPAWN.x,
      BASE_SPAWN.y,
    );
    this.physics.add.collider(this.player, this.platformObjects);

    this.inventory = new InventorySystem({
      bus: gameBus,
      initialSave,
      saveSink: this.saveSystem,
      onWeightRatioChanged: (ratio) => {
        this.player?.setWeightRatio(ratio);
        this.locomotion?.setWeightRatio(ratio);
      },
    });
    this.inventory.setStashAvailable(true);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      onAnchoredJump: () => undefined,
      onReset: () => undefined,
    });
    this.locomotion.setWeightRatio(this.inventory.getWeightRatio());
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
  }

  /* ---------------------------------------------------------------------- */
  /* Cenário / terreno                                                      */
  /* ---------------------------------------------------------------------- */

  private drawBackdrop(): void {
    const { width, height, floorTop } = BASE_WORLD;
    const g = this.add.graphics().setDepth(-30);
    g.fillStyle(COLORS.far, 1);
    g.fillRect(0, 0, width, height);

    // Faixas verticais quentes do bunker.
    g.fillStyle(0x1d140d, 0.9);
    g.fillRect(0, 0, width, 120);
    g.fillStyle(0x24180f, 0.75);
    for (let x = 0; x < width; x += 240) {
      g.fillRect(x, 0, 120, floorTop);
    }

    // Painéis bg_base_bunker repetidos ao longo do piso (pivot base-centro).
    const spacing = 216;
    for (let x = 108; x < width; x += spacing) {
      const panel = addBaseSprite(this, this.catalog, 'bg_base_bunker', x, floorTop);
      panel.setDepth(-22).setAlpha(0.88);
    }

    // Luzes âmbar de teto/armário e linhas técnicas.
    g.lineStyle(2, COLORS.warm, 0.16);
    for (let x = 48; x < width; x += 96) {
      g.lineBetween(x, 108, x, floorTop - 180);
    }
    g.fillStyle(COLORS.warm, 0.12);
    for (let x = 220; x < width; x += 420) {
      g.fillCircle(x, 86, 26);
      g.fillCircle(x, 86, 52);
    }
    g.lineStyle(2, 0x6a4a25, 0.7);
    g.lineBetween(0, floorTop - 120, width, floorTop - 120);
    g.lineStyle(1, 0x8a6230, 0.35);
    g.lineBetween(0, floorTop - 84, width, floorTop - 84);

    // Divisórias visuais entre alas.
    for (const boundary of [1200, 2160]) {
      g.fillStyle(0x2d2014, 0.9);
      g.fillRect(boundary - 10, 120, 20, floorTop - 120);
      g.lineStyle(1, COLORS.warm, 0.35);
      g.strokeRect(boundary - 10, 120, 20, floorTop - 120);
    }

    // Lanternas quentes ao longo do teto.
    for (let x = 160; x < width; x += 360) {
      const lamp = this.add.rectangle(x, 112, 26, 8, 0xf2c14e, 0.85).setDepth(-15);
      lamp.setStrokeStyle(1, 0x6a4a25, 0.9);
      this.add.circle(x, 124, 34, 0xf2c14e, 0.06).setDepth(-16);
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

    // Plataformas (lajes finas alcançáveis por pulo).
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
    const definitions: Array<{
      wing: 1 | 2 | 3;
      x: number;
      title: string;
    }> = [
      { wing: 1, x: 720, title: 'ALA 1 · ABRIGO INICIAL' },
      { wing: 2, x: 1680, title: 'ALA 2 · OFICINA & ARSENAL' },
      { wing: 3, x: 2780, title: 'ALA 3 · ALA MÉDICA · DRONE · ARENA' },
    ];

    for (const def of definitions) {
      const title = this.add
        .text(def.x, 168, def.title, {
          fontFamily: 'monospace',
          fontSize: '15px',
          color: COLORS.amberText,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(2);
      const lock = this.add
        .text(def.x, 192, '', {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: COLORS.rustText,
        })
        .setOrigin(0.5, 0.5)
        .setDepth(2);
      this.wingBanners.push({ wing: def.wing, title, lock });
    }
  }

  private refreshWingBanners(wings: BaseWings): void {
    for (const banner of this.wingBanners) {
      const unlocked = isWingUnlocked(wings, banner.wing);
      banner.title.setColor(unlocked ? COLORS.amberText : '#7a6548');
      banner.title.setAlpha(unlocked ? 1 : 0.65);
      banner.lock.setText(
        unlocked
          ? ''
          : 'BLOQUEADA · DESBLOQUEIE EM [B] → CONSTRUÇÃO',
      );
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

    const wings = this.inventory.getBaseWings();
    this.wingsKey = JSON.stringify(wings.unlocked);
    this.refreshWingBanners(wings);

    const stations = resolveBaseStations(wings);
    for (const station of stations) {
      const spec = BASE_SCENE_ASSET_SPECS[station.spriteKey];
      const spriteHeight = spec?.height ?? 60;

      const glow = this.add
        .ellipse(station.x, station.y - 18, 66, 82, COLORS.warm, 0.1)
        .setDepth(3);
      const sprite = addBaseSprite(
        this,
        this.catalog,
        station.spriteKey,
        station.x,
        station.y,
      ).setDepth(5);

      const label = this.add
        .text(station.x, station.y - spriteHeight - 10, station.label, {
          fontFamily: 'monospace',
          fontSize: '10px',
          color: station.kind === 'npc' ? '#f2d08a' : '#c9a468',
          align: 'center',
        })
        .setOrigin(0.5, 1)
        .setDepth(6);

      const marker =
        station.action === 'arenaGate'
          ? this.add
              .text(station.x, station.y - spriteHeight - 28, '[ARENA]', {
                fontFamily: 'monospace',
                fontSize: '9px',
                color: '#e07040',
              })
              .setOrigin(0.5, 1)
              .setDepth(6)
          : null;

      this.stationObjects.push(glow, sprite, label);
      if (marker) {
        this.stationObjects.push(marker);
      }
    }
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
      Phaser.Input.Keyboard.KeyCodes.I,
      Phaser.Input.Keyboard.KeyCodes.T,
      Phaser.Input.Keyboard.KeyCodes.B,
      Phaser.Input.Keyboard.KeyCodes.R,
      Phaser.Input.Keyboard.KeyCodes.ESC,
    ]);
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyI = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.I);
    this.keyT = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.keyB = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.B);
    this.keyR = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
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

    if (!suppressGamepadGameplay && this.gamepad?.wasPressed('menu')) {
      this.openPanel('stash');
      return;
    }

    if (
      Phaser.Input.Keyboard.JustDown(this.keyE) ||
      (!suppressGamepadGameplay && this.gamepad?.wasPressed('interact'))
    ) {
      this.interactNearest();
    } else if (Phaser.Input.Keyboard.JustDown(this.keyI)) {
      this.openPanel('stash');
    } else if (Phaser.Input.Keyboard.JustDown(this.keyT)) {
      gameBus.publishSkillTreeOpen(true);
    } else if (Phaser.Input.Keyboard.JustDown(this.keyB)) {
      this.openPanel('trader');
    } else if (Phaser.Input.Keyboard.JustDown(this.keyR)) {
      this.openPanel('raid');
    } else if (!suppressGamepadGameplay && this.gamepad?.wasPressed('swap')) {
      gameBus.publishSkillTreeOpen(true);
    } else if (!suppressGamepadGameplay && this.gamepad?.wasPressed('reload')) {
      this.openPanel('trader');
    } else if (!suppressGamepadGameplay && this.gamepad?.wasPressed('menuNext')) {
      this.openPanel('raid');
    } else if (!suppressGamepadGameplay && this.gamepad?.wasPressed('menuPrev')) {
      this.openPanel('craft');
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
  }
}
