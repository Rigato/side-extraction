import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { SceneKeys } from '../../shared/routes';
import type { UiMode } from '../../shared/state';
import { getConsumableDef } from '../../shared/weapons';
import type { SectorLayout } from '../../shared/sector';
import { getGameBootContext } from '../assets/bootstrap';
import { getCatalogDisplayScale } from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { Player } from '../entities/Player';
import { Container, CONTAINER_DEFINITIONS } from '../entities/Container';
import { spawnDustPuff } from '../entities/fx/fxSprites';
import { AimSystem } from '../systems/AimSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { EnemyAiSystem } from '../systems/EnemyAiSystem';
import { ExplosionSystem } from '../systems/ExplosionSystem';
import { GrappleSystem } from '../systems/GrappleSystem';
import { InteractionSystem } from '../systems/InteractionSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { LootSystem } from '../systems/LootSystem';
import { NoiseSystem } from '../systems/NoiseSystem';
import { GAMEPLAY_CAMERA_ZOOM } from './cameraTuning';
import { createRaidBackdrop } from './raidBackdrop';
import { createPlatformEndcaps } from './raidLevelAssembly';
import {
  ProjectileSystem,
  makeProjectileTarget,
  type ProjectileTarget,
} from '../systems/ProjectileSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { ReticleSystem } from '../systems/ReticleSystem';
import { StatePublisher } from '../systems/StatePublisher';
import { WeaponSystem } from '../systems/WeaponSystem';

const WORLD = { width: 3840, height: 2160 } as const;
const SPAWN = { x: 480, y: 1680 } as const;

type TileKind = 'floor' | 'wall' | 'metal';

interface SolidSpec {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tile: TileKind;
}

const TILE_KEYS: Record<TileKind, string> = {
  floor: 'tile_industrial_floor',
  wall: 'tile_industrial_wall',
  metal: 'tile_metal_platform',
};

/** Layout da seção 12.2 do plano. */
const SOLIDS: readonly SolidSpec[] = [
  { x: 0, y: 2016, width: 3840, height: 144, tile: 'floor' },
  { x: 0, y: 0, width: 48, height: 2160, tile: 'wall' },
  { x: 3792, y: 0, width: 48, height: 2160, tile: 'wall' },
  { x: 240, y: 1680, width: 720, height: 48, tile: 'metal' },
  { x: 720, y: 1440, width: 480, height: 48, tile: 'metal' },
  { x: 1200, y: 960, width: 480, height: 48, tile: 'metal' },
  { x: 1680, y: 1440, width: 480, height: 48, tile: 'metal' },
  { x: 2160, y: 1200, width: 480, height: 48, tile: 'metal' },
  { x: 2640, y: 600, width: 240, height: 16, tile: 'metal' },
  { x: 2880, y: 800, width: 720, height: 48, tile: 'metal' },
  { x: 2880, y: 1872, width: 720, height: 48, tile: 'metal' },
];

const GRAPPLE_HINTS = [
  { x: 1440, y: 1008, label: 'VÃO' },
  { x: 2760, y: 616, label: 'POÇO' },
  { x: 1680, y: 1480, label: 'PIT' },
] as const;

/** Topo da laje de piso de `SOLIDS[0]` (superfície de caminhada). */
const TEST_FLOOR_TOP = SOLIDS[0]?.y ?? WORLD.height - 144;

/**
 * Layout sintético da sala de teste para o MESMO plano de backdrop da raid.
 * Um único salão cobre o mundo; `bounds.height` é escolhido para que o helper
 * (`floorTop = bounds.y + bounds.height - 48`) assente a base do painel
 * exatamente em `TEST_FLOOR_TOP`. Seed fixa ⇒ distribuição determinística.
 * Nada aqui entra em `solids`/`aiSolids`: é puramente visual.
 */
const TEST_ROOM_LAYOUT: SectorLayout = {
  seed: 0x54455354, // 'TEST'
  world: WORLD,
  spawn: SPAWN,
  rooms: [
    {
      id: 'test-room',
      kind: 'hall',
      bounds: {
        x: 0,
        y: 0,
        width: WORLD.width,
        height: TEST_FLOOR_TOP + 48,
      },
      solids: [],
      doorways: [],
    },
  ],
  solids: [],
  extractionPoints: [],
  vaultRoomId: '',
  enemySpawns: [],
  containers: [],
};

// Contraste de teste (Etapa 1): clareia fundo/grade/plataformas o suficiente
// para leitura em monitor comum. Não é o sistema de iluminação final.
const COLORS = {
  far: 0x0e1512,
  farB: 0x131e19,
  farC: 0x18251f,
  pipe: 0x1d2b25,
  pipeHi: 0x24342d,
  grid: 0x22312a,
  cyan: 0x4fd1c5,
  ink: '#c8d0c4',
  muted: '#7d8a80',
  dim: '#4d5e55',
  cyanText: '#4fd1c5',
} as const;

/**
 * Sala de teste assimétrica de 3840×2160 com o layout do plano, plataformas
 * TileSprite com corpos estáticos e fallback 100% geométrico.
 *
 * O WP9 é dono da composição: cria e ordena todos os sistemas da Etapa 2,
 * controla o modo de UI/pausa e o fluxo de morte/respawn.
 */
export class TestRoomScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private player!: Player;
  private locomotion!: LocomotionSystem;
  private aim!: AimSystem;
  private grapple!: GrappleSystem;
  private statePublisher!: StatePublisher;

  private saveSystem!: SaveSystem;
  private inventory!: InventorySystem;
  private combat!: CombatSystem;
  private projectiles!: ProjectileSystem;
  private explosions: ExplosionSystem | null = null;
  private noise!: NoiseSystem;
  private enemyAi!: EnemyAiSystem;
  private weapon!: WeaponSystem;
  private reticle!: ReticleSystem;
  private interaction!: InteractionSystem;
  private loot!: LootSystem;
  private containers: Container[] = [];

  private keyTab!: Phaser.Input.Keyboard.Key;
  private keyE!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;
  private keyBackspace!: Phaser.Input.Keyboard.Key;
  private keySlot1!: Phaser.Input.Keyboard.Key;
  private keySlot2!: Phaser.Input.Keyboard.Key;
  private onPageHide: (() => void) | null = null;
  /** Instante da entrada na pausa de UI; `null` quando o gameplay está ativo. */
  private uiPausedAt: number | null = null;

  private solids: Phaser.Geom.Rectangle[] = [];
  /**
   * Sólidos vistos pela IA (sonda/colisão): só as plataformas do cenário.
   * Caixas (containers e o caixote) não entram em `solids` nem aqui: são
   * passáveis para personagens e projéteis e não viram parede/borda falsa na
   * patrulha dos inimigos.
   */
  private aiSolids: Phaser.Geom.Rectangle[] = [];
  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private unsubscribers: Array<() => void> = [];
  private cleanedUp = false;
  private deathHandled = false;

  constructor() {
    super({ key: SceneKeys.TestRoom });
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.solids = [];
    this.aiSolids = [];
    this.platformObjects = [];
    this.containers = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.deathHandled = false;
    this.uiPausedAt = null;
    this.time.paused = false;

    this.cameras.main.setBackgroundColor('#0b100e');
    this.physics.world.setBounds(0, 0, WORLD.width, WORLD.height);
    this.input.mouse?.disableContextMenu();

    this.drawBackdrop();
    this.createBackgroundLayers();
    this.createPlatforms();
    // Snapshot do terreno (só plataformas): caixote e containers são puramente
    // visuais/interativos e não entram em `solids` nem em `aiSolids`.
    this.aiSolids = [...this.solids];
    this.createCrate();

    this.player = new Player(this, this.catalog, SPAWN.x, SPAWN.y);
    this.physics.add.collider(this.player, this.platformObjects);

    this.setupCamera();

    this.grapple = new GrappleSystem(this, this.player, this.solids, this.catalog);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchoredJump: () => this.grapple.release(),
      onLand: (speed) =>
        spawnDustPuff(
          this,
          this.catalog,
          this.player.x,
          this.player.y,
          Math.min(1.6, 0.6 + speed / 1600),
        ),
      onReset: () => {
        this.resetRoom();
      },
    });

    this.aim = new AimSystem(this, this.player);

    this.saveSystem = new SaveSystem({ bus: gameBus });
    const initialSave = this.saveSystem.load();

    this.inventory = new InventorySystem({
      bus: gameBus,
      initialSave,
      saveSink: this.saveSystem,
      onWeightRatioChanged: (ratio) => {
        this.player.setWeightRatio(ratio);
        this.locomotion.setWeightRatio(ratio);
        this.grapple.setWeightRatio(ratio);
      },
      onUseItem: (_item, def) => {
        const healAmount = getConsumableDef(def.id)?.healAmount;
        if (healAmount !== undefined && healAmount > 0) {
          if (!this.player.isAlive()) {
            return false;
          }

          const healMultiplier =
            this.inventory.getSkillModifiers().medkitHealMultiplier;
          const healed = this.player.heal(healAmount * healMultiplier);
          if (healed <= 0) {
            gameBus.emit('ui:toast', {
              tone: 'warning',
              message: `${def.name.toUpperCase()} — HP já está cheio.`,
            });
            return false;
          }

          return true;
        }

        if (def.category === 'explosive') {
          gameBus.emit('ui:toast', {
            tone: 'info',
            message: 'Granada ainda não implementada nesta etapa.',
          });
          return false;
        }

        return false;
      },
    });

    this.combat = new CombatSystem();
    this.combat.register(this.player);

    this.projectiles = new ProjectileSystem(this, {
      getSolids: () => this.solids,
      getTargets: () => this.getProjectileTargets(),
      onTargetHit: (hit) => {
        this.combat.applyDamageById(
          hit.targetId,
          hit.damage,
          hit.faction,
          hit.penetration ?? 0,
        );
      },
      onExplosion: (center, spec, faction) => {
        this.explosions?.detonatePoint(center, spec, { faction });
      },
    });

    this.noise = new NoiseSystem(gameBus);
    this.explosions = new ExplosionSystem({
      combat: this.combat,
      noise: this.noise,
      getTargets: () => this.combat.getTargets(),
      getSolids: () => this.solids,
      world: {
        solids: this.solids,
        aiSolids: this.aiSolids,
        renderObjects: null,
      },
    });
    this.createContainers();

    this.enemyAi = new EnemyAiSystem(this, {
      // v0.3.1: a IA usa só o terreno (`aiSolids`) e as plataformas; os
      // caixotes/containers são passáveis e não têm collider com inimigos.
      solids: this.aiSolids,
      projectileSpawner: this.projectiles,
      getPlayerTarget: () => this.player,
      combat: this.combat,
      platforms: [...this.platformObjects],
      catalog: this.catalog,
    });

    this.weapon = new WeaponSystem(
      this,
      this.player,
      this.inventory,
      this.projectiles,
      { isGameplayActive: () => this.isGameplayActive() },
      this.noise,
      this.aim,
    );

    this.reticle = new ReticleSystem(
      this,
      this.player,
      () => gameBus.getUiMode(),
      () => this.weapon.getSpreadDeg(),
    );

    this.interaction = new InteractionSystem({
      getPlayerPosition: () => ({ x: this.player.x, y: this.player.y }),
      isGameplayActive: () => this.isGameplayActive(),
    });
    for (const container of this.containers) {
      this.interaction.register(container);
    }

    this.loot = new LootSystem({
      scene: this,
      inventory: this.inventory,
      interaction: this.interaction,
      catalog: this.catalog,
    });

    this.grapple.setInteractionGuard(
      () => this.interaction.hasTarget() || gameBus.getContainer() !== null,
    );

    this.statePublisher = new StatePublisher(
      this,
      this.player,
      () => this.grapple.phase,
      {
        hp: () => this.player.hp,
        maxHp: () => this.player.maxHp,
        status: () => (this.player.isAlive() ? 'active' : 'dead'),
        inventory: () => this.inventory.getInventorySummary(),
        weapon: () => {
          if (!this.inventory.getEquippedWeapon()) {
            return null;
          }
          return this.weapon.getHudState() ?? this.inventory.getWeaponHudState();
        },
        interactPrompt: () => this.interaction.getPrompt(),
        enemiesAlive: () => this.enemyAi.getAliveCount(),
      },
    );

    this.setupInput();

    this.unsubscribers.push(
      gameBus.on('debug:resetRoom', () => {
        this.resetRoom();
      }),
      gameBus.on('cmd:toggleInventory', () => {
        this.toggleInventory();
      }),
      gameBus.on('cmd:closeUi', () => {
        this.closeUi();
      }),
      gameBus.on('cmd:simulateDeath', () => {
        this.player.debugKill();
      }),
      // Correção F6: `createDefaultSave` repete os instanceIds, então o runtime
      // de arma da sessão anterior precisa ser descartado. O InventorySystem
      // já restaurou os defaults; limpar o Map não depende da ordem disso.
      gameBus.on('cmd:resetSave', () => {
        this.weapon.resetRuntimeStates();
        this.statePublisher.publish();
      }),
      gameBus.on('container:state', (state) => {
        if (state !== null) {
          const mode = gameBus.getUiMode();
          if (mode !== 'dead' && mode !== 'container') {
            this.setUiMode('container');
          }
          return;
        }

        if (gameBus.getUiMode() === 'container') {
          this.setUiMode('game');
        }
      }),
    );

    this.onPageHide = () => {
      this.inventory.saveNow();
    };
    window.addEventListener('pagehide', this.onPageHide);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    gameBus.publishUiMode('game');
    this.statePublisher.publish();
  }

  override update(time: number, delta: number): void {
    this.handleUiInput();

    const uiMode = gameBus.getUiMode();

    if (uiMode === 'game') {
      this.locomotion.update(delta);
      this.player.rig.root.setPosition(this.player.x, this.player.y);
      this.aim.update();
      this.weapon.update(delta);
      // Correção F4: a interação atualiza ANTES do grapple para o guard do `E`
      // enxergar o alvo do frame corrente. Nada depende da ordem inversa.
      this.interaction.update();
      this.grapple.update(time, delta);
      this.enemyAi.update(delta);
      this.projectiles.update(delta);
      this.handleInteractionInput();
    } else if (uiMode === 'container') {
      this.handleContainerCloseInput();
    }

    // Roda em todos os modos: desenha a retícula após a mira quando jogando e
    // a oculta quando uma UI está aberta. O cursor do sistema fica visível.
    this.reticle.update(delta);

    this.loot.update();
    this.player.syncRig(time, delta);
    this.grapple.render();

    if (!this.player.isAlive() && !this.deathHandled) {
      this.handlePlayerDeath();
    }

    this.statePublisher.update(delta);
  }

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível para a sala de teste.');
    }

    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.TAB,
      Phaser.Input.Keyboard.KeyCodes.ESC,
      Phaser.Input.Keyboard.KeyCodes.E,
      Phaser.Input.Keyboard.KeyCodes.BACKSPACE,
    ]);

    this.keyTab = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TAB);
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.keyBackspace = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.BACKSPACE);
    this.keySlot1 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.keySlot2 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
  }

  /** Input de UI roda mesmo pausado: Tab/Escape/Backspace de morte. */
  private handleUiInput(): void {
    if (Phaser.Input.Keyboard.JustDown(this.keyTab)) {
      this.toggleInventory();
    }

    if (Phaser.Input.Keyboard.JustDown(this.keyEscape)) {
      this.closeUi();
    }

    if (gameBus.getUiMode() === 'game') {
      if (Phaser.Input.Keyboard.JustDown(this.keySlot1)) {
        gameBus.emit('cmd:switchWeapon', { index: 0 });
      }
      if (Phaser.Input.Keyboard.JustDown(this.keySlot2)) {
        gameBus.emit('cmd:switchWeapon', { index: 1 });
      }
    }

    if (
      gameBus.getUiMode() === 'dead' &&
      Phaser.Input.Keyboard.JustDown(this.keyBackspace)
    ) {
      this.resetRoom();
    }
  }

  /** `E` depois do update da interação, para ter prioridade sobre o grapple. */
  private handleInteractionInput(): void {
    if (!Phaser.Input.Keyboard.JustDown(this.keyE)) {
      return;
    }

    if (this.interaction.hasTarget()) {
      this.interaction.interact();
    }
  }

  /** Com container aberto, `E` fecha o painel (sem reabrir). */
  private handleContainerCloseInput(): void {
    if (!Phaser.Input.Keyboard.JustDown(this.keyE)) {
      return;
    }

    this.interaction.interact();
  }

  private toggleInventory(): void {
    const mode = gameBus.getUiMode();

    if (mode === 'game') {
      this.inventory.publishInventory();
      this.setUiMode('inventory');
    } else if (mode === 'inventory') {
      this.setUiMode('game');
    }
  }

  private closeUi(): void {
    const mode = gameBus.getUiMode();

    if (mode === 'inventory') {
      this.setUiMode('game');
    } else if (mode === 'container') {
      this.interaction.closeContainer();
    }
  }

  /**
   * Entra/sai do modo de UI, pausando física E relógio da cena.
   *
   * Verificado no fonte do Phaser 3.90 (`src/time/Clock.js`): `update()` grava
   * `now = time` ANTES de checar `paused`. Portanto `this.time.paused = true`
   * pausa TimerEvents, mas NÃO congela `scene.time.now`. Por isso a cena
   * cronometra a pausa e desloca os deadlines de recarga/cadência via
   * `WeaponSystem.shiftTimers` ao retomar. Nenhum timer é concluído com
   * `update(0)`.
   */
  private setUiMode(mode: UiMode): void {
    if (mode === 'game') {
      this.time.paused = false;
      this.physics.world.resume();

      if (this.uiPausedAt !== null) {
        const pausedMs = Math.max(0, this.time.now - this.uiPausedAt);
        this.uiPausedAt = null;
        this.weapon?.shiftTimers(pausedMs);
      }

      // Reflete troca/equipamento feito na UI parada sem avançar timers.
      this.weapon?.refreshEquipment();
    } else {
      if (this.uiPausedAt === null) {
        this.uiPausedAt = this.time.now;
      }
      this.player.arcadeBody.setVelocity(0, 0);
      this.physics.world.pause();
      this.time.paused = true;
    }

    gameBus.publishUiMode(mode);

    if (this.statePublisher) {
      this.statePublisher.publish();
    }
  }

  private isGameplayActive(): boolean {
    return gameBus.getUiMode() === 'game';
  }

  private getProjectileTargets(): readonly ProjectileTarget[] {
    const targets: ProjectileTarget[] = [];

    if (this.enemyAi) {
      for (const enemy of this.enemyAi.getEnemies()) {
        if (!enemy.isAlive()) {
          continue;
        }

        const body = enemy.arcadeBody;
        targets.push(
          makeProjectileTarget(enemy.id, enemy.faction, {
            x: body.x,
            y: body.y,
            width: body.width,
            height: body.height,
          }),
        );
      }
    }

    if (this.player.isAlive()) {
      const body = this.player.arcadeBody;
      targets.push(
        makeProjectileTarget(this.player.id, this.player.faction, {
          x: body.x,
          y: body.y,
          width: body.width,
          height: body.height,
        }),
      );
    }

    return targets;
  }

  private createContainers(): void {
    for (const definition of CONTAINER_DEFINITIONS) {
      // v0.3.1/v0.5: caixa de loot inteiramente atravessável — sem corpo,
      // collider ou AABB em `solids`/`aiSolids` (mesma decisão da raid).
      // Interação `E` lê `container.bounds` diretamente.
      const container = new Container(definition, {
        scene: this,
        inventory: this.inventory,
        crateTextureKey: 'prop_crate',
      });

      this.containers.push(container);
    }
  }

  private handlePlayerDeath(): void {
    this.deathHandled = true;
    this.inventory.handleDeath();
    this.setUiMode('dead');
    gameBus.emit('ui:toast', {
      tone: 'error',
      message: 'Operador morto. Mochila perdida; stash e loadout preservados.',
    });
    this.statePublisher.publish();
  }

  private drawBackdrop(): void {
    const far = this.add.graphics().setScrollFactor(0.2).setDepth(-30);
    far.fillStyle(COLORS.far, 1);
    far.fillRect(0, 0, WORLD.width, WORLD.height);

    for (let x = 120; x < WORLD.width; x += 420) {
      far.fillStyle(COLORS.farB, 0.9);
      far.fillRect(x, 0, 180, WORLD.height);
      far.fillStyle(COLORS.farC, 0.55);
      far.fillRect(x + 28, 120, 18, WORLD.height - 240);
      far.fillRect(x + 132, 260, 12, WORLD.height - 520);
    }

    const mid = this.add.graphics().setScrollFactor(0.4).setDepth(-20);
    mid.lineStyle(18, COLORS.pipe, 0.9);
    mid.lineBetween(0, 980, WORLD.width, 980);
    mid.lineBetween(0, 1660, WORLD.width, 1660);
    mid.lineStyle(4, COLORS.pipeHi, 0.9);
    mid.lineBetween(0, 960, WORLD.width, 960);
    mid.lineBetween(0, 1640, WORLD.width, 1640);

    for (let x = 260; x < WORLD.width; x += 620) {
      mid.lineStyle(3, COLORS.pipe, 0.8);
      mid.strokeCircle(x, 980, 46);
      mid.strokeCircle(x + 280, 1660, 36);
    }

    const grid = this.add.graphics().setDepth(-10);
    grid.lineStyle(1, COLORS.grid, 0.55);
    for (let x = 0; x <= WORLD.width; x += 96) {
      grid.lineBetween(x, 0, x, WORLD.height);
    }
    for (let y = 0; y <= WORLD.height; y += 96) {
      grid.lineBetween(0, y, WORLD.width, y);
    }
    grid.lineStyle(2, COLORS.grid, 0.75);
    for (let x = 0; x <= WORLD.width; x += 480) {
      grid.lineBetween(x, 0, x, WORLD.height);
    }
    for (let y = 0; y <= WORLD.height; y += 480) {
      grid.lineBetween(0, y, WORLD.width, y);
    }

    this.add
      .text(84, 120, 'SECTOR 01 // CALDEIRAS', {
        fontFamily: 'monospace',
        fontSize: '20px',
        color: COLORS.ink,
      })
      .setDepth(1);
    this.add
      .text(84, 148, 'TEST RIG · 3840×2160 · TILE 48', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: COLORS.muted,
      })
      .setDepth(1);

    const labels: Array<{ x: number; y: number; text: string }> = [
      { x: 268, y: 1598, text: 'SPAWN // A-01' },
      { x: 1268, y: 1372, text: 'PIT // 480PX' },
      { x: 2440, y: 1112, text: 'PLATAFORMA 04' },
      { x: 2668, y: 512, text: 'POÇO // 600PX' },
      { x: 2916, y: 1948, text: 'TÚNEL // 96PX' },
      { x: 2916, y: 736, text: 'ALTO // 800PX' },
    ];

    for (const label of labels) {
      this.add
        .text(label.x, label.y, label.text, {
          fontFamily: 'monospace',
          fontSize: '10px',
          color: COLORS.dim,
        })
        .setDepth(1);
    }

    const hints = this.add.graphics().setDepth(1);
    for (const hint of GRAPPLE_HINTS) {
      hints.lineStyle(1, COLORS.cyan, 0.38);
      hints.strokeCircle(hint.x, hint.y, 7);
      hints.lineBetween(hint.x - 11, hint.y, hint.x + 11, hint.y);
      hints.lineBetween(hint.x, hint.y - 11, hint.x, hint.y + 11);
      this.add
        .text(hint.x + 12, hint.y - 6, hint.label, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: COLORS.cyanText,
        })
        .setAlpha(0.68)
        .setDepth(1);
    }
  }

  /**
   * Mesmo plano de painéis industriais da raid, ancorado no piso da sala de
   * teste (pivot base-centro, alpha contido, parallax sutil). Sem colisão e
   * atrás de props/inimigos/operador — a ordem de profundidade de gameplay
   * permanece intacta. Camada indisponível é omitida pelo helper.
   */
  private createBackgroundLayers(): void {
    createRaidBackdrop(this, TEST_ROOM_LAYOUT, this.catalog);
  }

  private createPlatforms(): void {
    this.platformObjects = [];

    for (const spec of SOLIDS) {
      const key = this.ensureTileTexture(spec.tile);
      const tile = this.add
        .tileSprite(spec.x, spec.y, spec.width, spec.height, key)
        .setOrigin(0, 0)
        .setDepth(0);
      const entry = this.catalog.assets[key];
      if (entry) {
        const display = getCatalogDisplayScale(this, entry);
        tile.setTileScale(display.x, display.y);
      }

      this.physics.add.existing(tile, true);
      const body = tile.body as Phaser.Physics.Arcade.StaticBody;
      body.updateFromGameObject();

      this.platformObjects.push(tile);
      this.solids.push(
        new Phaser.Geom.Rectangle(spec.x, spec.y, spec.width, spec.height),
      );
    }

    // Suportes HD 3× nas pontas livres das plataformas metal (sem colisão).
    createPlatformEndcaps(this, SOLIDS, this.catalog);
  }

  private createCrate(): void {
    const key = 'prop_crate';
    const entry = this.catalog.assets[key];
    if (!entry) {
      return;
    }

    if (!this.textures.exists(key)) {
      createFallbackTexture(this, entry);
    }

    const x = 600 + entry.pivot.x;
    const y = 1632 + entry.pivot.y;

    const display = getCatalogDisplayScale(this, entry);
    this.add
      .image(x, y, key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setScale(display.x, display.y)
      .setDepth(1);

    // v0.3.1/v0.5: caixote puramente visual — sem corpo estático, sem collider
    // e sem AABB em `solids`/`aiSolids`: balas e granadas passam, o grapple
    // não ancora nele e corredores com caixa mantêm a passagem livre.
  }

  private ensureTileTexture(kind: TileKind): string {
    const key = TILE_KEYS[kind];
    const entry = this.catalog.assets[key];

    if (!entry) {
      throw new Error(`Tile "${key}" ausente no catálogo.`);
    }

    if (!this.textures.exists(key)) {
      createFallbackTexture(this, entry);
    }

    return key;
  }

  private setupCamera(): void {
    const camera = this.cameras.main;
    camera.setBounds(0, 0, WORLD.width, WORLD.height);
    camera.setDeadzone(320, 180);
    camera.setZoom(GAMEPLAY_CAMERA_ZOOM);
    camera.startFollow(this.player, true, 0.12, 0.12);
    camera.centerOn(SPAWN.x, SPAWN.y - 120);
  }

  private resetRoom(): void {
    this.player.revive();
    this.locomotion.reset();
    this.grapple.reset();
    this.player.resetTo(SPAWN.x, SPAWN.y);

    this.combat.register(this.player);
    this.enemyAi.reset();
    this.projectiles.reset();
    for (const container of this.containers) {
      container.reset();
    }
    this.loot.reset();

    this.deathHandled = false;
    this.setUiMode('game');
    this.interaction.update();

    const camera = this.cameras.main;
    camera.stopFollow();
    camera.startFollow(this.player, true, 0.12, 0.12);
    camera.setDeadzone(320, 180);
    camera.centerOn(SPAWN.x, SPAWN.y - 120);

    this.player.syncRig(this.time.now, 16);
    this.statePublisher.publish();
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

    this.weapon?.destroy();
    this.reticle?.destroy();
    this.projectiles?.destroy();
    this.explosions?.destroy();
    this.explosions = null;
    this.enemyAi?.destroy();
    this.loot?.destroy();
    this.interaction?.destroy();

    for (const container of this.containers) {
      container.destroy();
    }
    this.containers = [];

    this.grapple?.destroy();
    this.physics.world.resume();
    this.time.paused = false;
  }
}
