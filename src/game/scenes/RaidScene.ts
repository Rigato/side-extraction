/**
 * Cena da raid procedural (v0.3, WP4).
 *
 * Segue o **padrão** da `TestRoomScene` (mesma ordem de criação/update, mesma
 * pausa de UI e mesmo cleanup), mas é orientada a dados: o cenário vem de
 * `buildSector(seed)` e é montado por `raidLevelAssembly`.
 *
 * A cena ainda **não** é registrada no `config.ts` nem iniciada pelo
 * `BootScene`: a rota é ligada no WP7. Até lá, a montagem é verificável por
 * chamada direta (registrar a cena e `scene.start('RaidScene', { seed: 42 })`).
 *
 * ## Plugs para o WP7 (cada um com guarda `null` no `update`)
 *
 * - `createPopulation(layout)` → hoje `{ enemySpawns: [], containers: [] }`.
 *   O WP7 troca pelo `derivePopulation(layout)` do WP6.
 * - `createExtractionSystem(layout, deps)` → hoje `null`. O WP7 instancia o
 *   `ExtractionSystem` do WP5 (contrato estrutural abaixo).
 * - `createRaidClock()` → hoje `null`. O WP7 instancia o `RaidClockSystem` do
 *   WP5 (contrato estrutural abaixo).
 * - `handleRunEnd()` / `handleExtractionComplete()` → hoje pausam/ignoram.
 *   O ciclo real (stats, `run:ended`, `handleDeath`, `ui:mode 'result'`,
 *   `raidWasActive`) é do WP7.
 *
 * A seed exibida/publicada deve ser sempre a DA RUN (`getRunSeed()`), nunca
 * `layout.seed`: após retry o gerador devolve uma seed derivada diferente.
 */
import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { SectorLayout } from '../../shared/sector';
import { buildSector } from '../../shared/procgen/sectorBuilder';
import { SceneKeys } from '../../shared/routes';
import type { UiMode, Vec2 } from '../../shared/state';
import { MEDKIT_HEAL_AMOUNT } from '../../shared/weapons';
import type { AssetCatalog } from '../../shared/assets';
import { getGameBootContext } from '../assets/bootstrap';
import { Container } from '../entities/Container';
import type { ContainerDefinition } from '../entities/Container';
import type { EnemySpawnConfig } from '../entities/enemies/enemyArchetypes';
import { Player } from '../entities/Player';
import { AimSystem } from '../systems/AimSystem';
import { CombatSystem } from '../systems/CombatSystem';
import { EnemyAiSystem } from '../systems/EnemyAiSystem';
import { GrappleSystem } from '../systems/GrappleSystem';
import { InteractionSystem, type Interactable } from '../systems/InteractionSystem';
import { InventorySystem } from '../systems/InventorySystem';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { LootSystem } from '../systems/LootSystem';
import { NoiseSystem } from '../systems/NoiseSystem';
import {
  ProjectileSystem,
  makeProjectileTarget,
  type ProjectileTarget,
} from '../systems/ProjectileSystem';
import { ReticleSystem } from '../systems/ReticleSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { StatePublisher } from '../systems/StatePublisher';
import { WeaponSystem } from '../systems/WeaponSystem';
import {
  CAMERA_LERP,
  assembleLevel,
  planLevelAssembly,
  type PlannedLevel,
} from './raidLevelAssembly';

/**
 * Seed de desenvolvimento quando nada é passado ao iniciar a cena.
 *
 * O WP7 decide a seed real (URL `?seed=N` ou aleatória por run) e passa em
 * `scene.start(SceneKeys.Raid, { seed })`.
 */
export const DEFAULT_RAID_SEED = 42;

/** Dados aceitos por `init`/`scene.start`. */
export interface RaidSceneInit {
  readonly seed?: number;
}

/** Spawns/containers derivados do layout pelo plug de população (WP6/WP7). */
export interface RaidPopulationData {
  readonly enemySpawns: readonly EnemySpawnConfig[];
  readonly containers: readonly ContainerDefinition[];
}

/** Dependências entregues ao plug de extração (WP5/WP7). */
export interface RaidExtractionDeps {
  /** Cena dona dos beacons (`ExtractionPoint`). */
  readonly scene: Phaser.Scene;
  /** Centro do corpo do jogador; o raio de 64 px é medido a partir dele. */
  readonly getPlayerCenter: () => Vec2;
  /** `true` só em `uiMode === 'game'` (pausa de UI não acumula canal). */
  readonly isGameplayActive: () => boolean;
  /** `E` fisicamente mantido (o canal exige segurar 3 s, não `JustDown`). */
  readonly isHoldingInteract: () => boolean;
  /** Porta de conclusão do canal; o WP7 liga ao fim de run `extracted`. */
  readonly onComplete: (extractionId: string) => void;
  /** Distância até o ponto mais próximo; o WP7 guarda para o HUD. */
  readonly onProximityChange?: (distancePx: number | null) => void;
  /** Registro no `InteractionSystem` para prompt/`E` nos beacons. */
  readonly register?: (target: Interactable) => void;
}

/**
 * Contrato estrutural mínimo do `ExtractionSystem` (WP5).
 *
 * O WP7 pode substituir por classes concretas; a cena só chama `update` no
 * gameplay e `destroy` no cleanup.
 */
export interface RaidExtractionHandle {
  update(deltaMs: number): void;
  destroy?: () => void;
}

/**
 * Contrato estrutural mínimo do `RaidClockSystem` (WP5).
 *
 * O WP7 lê o restante via `getRemainingMs` para o snapshot/HUD.
 */
export interface RaidClockHandle {
  update(deltaMs: number): void;
  destroy?: () => void;
  getRemainingMs?(): number;
}

const COLORS = {
  far: 0x0b100e,
  grid: 0x1b2822,
  gridStrong: 0x22312a,
  cyan: '#4fd1c5',
  ink: '#c8d0c4',
  muted: '#7d8a80',
} as const;

/** Normaliza a seed de entrada; inválida/ausente cai no default de dev. */
function normalizeSeed(seed: number | undefined): number {
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    return DEFAULT_RAID_SEED;
  }

  return Math.trunc(seed) >>> 0;
}

/**
 * Raid de um setor procedural. A cena é dona da composição: monta o nível,
 * cria os sistemas na ordem validada da Etapa 2, pausa com a UI e expõe os
 * plugs do WP5/WP6/WP7.
 */
export class RaidScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private layout!: SectorLayout;
  private plan!: PlannedLevel;
  private runSeed = DEFAULT_RAID_SEED;

  private player!: Player;
  private locomotion!: LocomotionSystem;
  private aim!: AimSystem;
  private grapple!: GrappleSystem;
  private statePublisher!: StatePublisher;

  private saveSystem!: SaveSystem;
  private inventory!: InventorySystem;
  private combat!: CombatSystem;
  private projectiles!: ProjectileSystem;
  private noise!: NoiseSystem;
  private enemyAi!: EnemyAiSystem;
  private weapon!: WeaponSystem;
  private reticle!: ReticleSystem;
  private interaction!: InteractionSystem;
  private loot!: LootSystem;

  private extraction: RaidExtractionHandle | null = null;
  private raidClock: RaidClockHandle | null = null;
  /** Distância ao ponto de extração mais próximo (WP5 → WP7 publica no HUD). */
  private extractionProximityPx: number | null = null;

  private containers: Container[] = [];
  private containerObjects: Phaser.GameObjects.GameObject[] = [];

  private keyTab!: Phaser.Input.Keyboard.Key;
  private keyE!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;
  private keySlot1!: Phaser.Input.Keyboard.Key;
  private keySlot2!: Phaser.Input.Keyboard.Key;
  private onPageHide: (() => void) | null = null;
  /** Instante da entrada na pausa de UI; `null` quando o gameplay está ativo. */
  private uiPausedAt: number | null = null;

  private solids: Phaser.Geom.Rectangle[] = [];
  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private unsubscribers: Array<() => void> = [];
  private cleanedUp = false;
  private runEndHandled = false;

  constructor() {
    super({ key: SceneKeys.Raid });
  }

  init(data: RaidSceneInit = {}): void {
    this.runSeed = normalizeSeed(data.seed);
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.solids = [];
    this.platformObjects = [];
    this.containers = [];
    this.containerObjects = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.runEndHandled = false;
    this.uiPausedAt = null;
    this.extraction = null;
    this.raidClock = null;
    this.extractionProximityPx = null;
    this.time.paused = false;

    this.cameras.main.setBackgroundColor('#0b100e');
    this.input.mouse?.disableContextMenu();

    // Seed da RUN fixada no `init`; `layout.seed` pode mudar após retry do
    // gerador e não deve ser usada como identidade da run.
    this.layout = buildSector(this.runSeed);
    this.plan = planLevelAssembly(this.layout);
    this.drawBackdrop();

    // Sólidos/tiles ANTES de qualquer sistema: o array abaixo é o mesmo que
    // Grapple/Locomotion/Projectile/EnemyAi consomem (e os containers do WP7
    // receberão push depois).
    const level = assembleLevel(this, this.layout, this.catalog);
    this.platformObjects = level.platformObjects;
    this.solids = level.solids;

    this.player = new Player(this, this.catalog, level.spawn.x, level.spawn.y);
    this.physics.add.collider(this.player, this.platformObjects);

    this.setupCamera();

    this.grapple = new GrappleSystem(this, this.player, this.solids);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchoredJump: () => this.grapple.release(),
      // Backspace: NÃO registramos `onReset` (run não tem reset de sala).
      // O LocomotionSystem ainda intercepta a tecla e apenas limpa
      // coyote/jump buffer; `debug:resetRoom` é ligado pelo WP7 à regeneração
      // da MESMA seed.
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
        if (def.id === 'item_medkit') {
          if (!this.player.isAlive()) {
            return false;
          }

          const healed = this.player.heal(MEDKIT_HEAL_AMOUNT);
          if (healed <= 0) {
            gameBus.emit('ui:toast', {
              tone: 'warning',
              message: 'HP já está cheio.',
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
        this.combat.applyDamageById(hit.targetId, hit.damage, hit.faction);
      },
    });

    this.noise = new NoiseSystem(gameBus);

    // PLUG WP7: substituir por derivePopulation(layout) (WP6).
    const population = this.createPopulation(this.layout);
    this.createContainers(population.containers);

    this.enemyAi = new EnemyAiSystem(this, {
      solids: this.solids,
      projectileSpawner: this.projectiles,
      getPlayerTarget: () => this.player,
      combat: this.combat,
      platforms: [...this.platformObjects, ...this.containerObjects],
      spawns: population.enemySpawns,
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
    });

    // PLUG WP7: ExtractionSystem (WP5) e RaidClockSystem (WP5).
    this.extraction = this.createExtractionSystem(this.layout, {
      scene: this,
      getPlayerCenter: () => this.player.center,
      isGameplayActive: () => this.isGameplayActive(),
      isHoldingInteract: () => this.keyE.isDown,
      onComplete: (extractionId) => this.handleExtractionComplete(extractionId),
      onProximityChange: (distancePx) => {
        this.extractionProximityPx = distancePx;
      },
      register: (target) => this.interaction.register(target),
    });
    this.raidClock = this.createRaidClock();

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
      gameBus.on('cmd:toggleInventory', () => {
        this.toggleInventory();
      }),
      gameBus.on('cmd:closeUi', () => {
        this.closeUi();
      }),
      gameBus.on('cmd:simulateDeath', () => {
        this.player.debugKill();
      }),
      // Mesmo cuidado da sala de teste: `createDefaultSave` repete os
      // instanceIds ao resetar o save; descartar o runtime antigo evita
      // descompasso no HUD. O WP7 liga o RESET GERAL à nova raid.
      gameBus.on('cmd:resetSave', () => {
        this.weapon.resetRuntimeStates();
        this.statePublisher.publish();
      }),
      gameBus.on('container:state', (state) => {
        if (state !== null) {
          const mode = gameBus.getUiMode();
          if (
            mode !== 'dead' &&
            mode !== 'result' &&
            mode !== 'base' &&
            mode !== 'container'
          ) {
            this.setUiMode('container');
          }
          return;
        }

        if (gameBus.getUiMode() === 'container') {
          this.setUiMode('game');
        }
      }),
      // WP7: `cmd:goToBase` (resultado → abrigo) e `cmd:startRun` (nova seed)
      // ficam fora deste pacote; a cena já pausa em 'base'/'result'.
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
      // Interação antes do grapple para o guard do `E` enxergar o alvo do
      // frame corrente (mesma correção F4 da sala de teste).
      this.interaction.update();
      this.grapple.update(time, delta);
      this.enemyAi.update(delta);
      this.projectiles.update(delta);
      this.handleInteractionInput();

      // Ordem 4.4: extração antes do relógio. Ambos são plugs do WP5 e
      // continuam com guarda `null` até o WP7.
      if (this.extraction) {
        this.extraction.update(delta);
      }
      if (this.raidClock) {
        this.raidClock.update(delta);
      }
    } else if (uiMode === 'container') {
      this.handleContainerCloseInput();
    }

    // Roda em todos os modos: retícula desenha só em 'game' e some na UI.
    this.reticle.update(delta);

    this.loot.update();
    this.player.syncRig(time, delta);
    this.grapple.render();

    if (!this.player.isAlive() && !this.runEndHandled) {
      this.handleRunEnd();
    }

    this.statePublisher.update(delta);
  }

  /** Seed da run (identidade da raid; pode diferir de `layout.seed`). */
  getRunSeed(): number {
    return this.runSeed;
  }

  /** Layout montado; exposto para depuração e para o wiring do WP7. */
  getLayout(): SectorLayout {
    return this.layout;
  }

  /** Distância (px) ao ponto de extração mais próximo, ou `null`. */
  getExtractionProximityPx(): number | null {
    return this.extractionProximityPx;
  }

  /** Restante do relógio em ms (null enquanto o plug do WP5 estiver vazio). */
  getRaidClockRemainingMs(): number | null {
    return this.raidClock?.getRemainingMs?.() ?? null;
  }

  /* ------------------------------------------------------------------------ */
  /* Plugs do WP7 (sobrescrever/editar aqui)                                  */
  /* ------------------------------------------------------------------------ */

  /**
   * População do setor (inimigos/containers).
   *
   * // PLUG WP7: substituir por derivePopulation(layout) (WP6)
   */
  protected createPopulation(_layout: SectorLayout): RaidPopulationData {
    return { enemySpawns: [], containers: [] };
  }

  /**
   * Sistema de extração (beacons, canal de 3 s, `extraction:state`).
   *
   * // PLUG WP7: ExtractionSystem (WP5)
   * // return new ExtractionSystem({ ...deps, extractionPoints: layout.extractionPoints });
   */
  protected createExtractionSystem(
    _layout: SectorLayout,
    _deps: RaidExtractionDeps,
  ): RaidExtractionHandle | null {
    return null;
  }

  /**
   * Relógio da raid (countdown por delta; imune ao Clock do Phaser 3.90).
   *
   * // PLUG WP7: RaidClockSystem (WP5)
   * // return new RaidClockSystem({ onExpire: () => this.handleRunEnd(), onWarn });
   */
  protected createRaidClock(): RaidClockHandle | null {
    return null;
  }

  /**
   * Fim de run por morte (ou expiração, quando o relógio do WP5 existir).
   *
   * Morte em raid NÃO abre respawn: a cena pausa em 'result' e mantém o
   * estado consistente. O ciclo completo é do WP7.
   *
   * // PLUG WP7: run:ended + handleDeath + ui:mode 'result'
   */
  protected handleRunEnd(): void {
    if (this.runEndHandled) {
      return;
    }
    this.runEndHandled = true;

    // Sem respawn e sem limpar a mochila aqui: o WP7 captura `lost[]` antes
    // do `handleDeath`, publica `run:ended` e decide a navegação.
    this.player.arcadeBody.setVelocity(0, 0);
    this.setUiMode('result');
    this.statePublisher.publish();
  }

  /**
   * Porta de conclusão do canal de extração.
   *
   * // PLUG WP7: encerrar a run como `extracted` (mochila intacta, run:ended)
   */
  protected handleExtractionComplete(extractionId: string): void {
    void extractionId;
  }

  /* ------------------------------------------------------------------------ */
  /* Input, UI e ciclo de vida                                                */
  /* ------------------------------------------------------------------------ */

  private setupInput(): void {
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível para a raid.');
    }

    // Backspace DELIBERADAMENTE fora: a run não tem reset de sala. O
    // LocomotionSystem já registra `addCapture(BACKSPACE)` e impede a
    // navegação do navegador; o WP7 liga `debug:resetRoom` à regeneração da
    // MESMA seed.
    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.TAB,
      Phaser.Input.Keyboard.KeyCodes.ESC,
      Phaser.Input.Keyboard.KeyCodes.E,
    ]);

    this.keyTab = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TAB);
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyEscape = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.keySlot1 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ONE);
    this.keySlot2 = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TWO);
  }

  /** Input de UI roda mesmo pausado: Tab/Escape/slots. */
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

    // Sem branch de Backspace: em raid a morte encerra a run (WP7); não há
    // respawn nem reset de sala.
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
   * `result` e `base` usam a mesma pausa total do `dead` (nenhum gameplay
   * acumula): velocidade zerada, física pausada, `time.paused` e
   * `uiPausedAt`. A retomada desloca os timers do WeaponSystem por
   * `shiftTimers` — necessário porque, no Phaser 3.90, `scene.time.now` não
   * congela com `time.paused` (o Clock grava `now` antes de checar `paused`).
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

  /* ------------------------------------------------------------------------ */
  /* Montagem do mundo                                                        */
  /* ------------------------------------------------------------------------ */

  private drawBackdrop(): void {
    const { width, height } = this.layout.world;

    this.add
      .graphics()
      .setDepth(-30)
      .fillStyle(COLORS.far, 1)
      .fillRect(0, 0, width, height);

    const grid = this.add.graphics().setDepth(-10);
    grid.lineStyle(1, COLORS.grid, 0.55);
    for (let x = 0; x <= width; x += 96) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 96) {
      grid.lineBetween(0, y, width, y);
    }
    grid.lineStyle(2, COLORS.gridStrong, 0.75);
    for (let x = 0; x <= width; x += 480) {
      grid.lineBetween(x, 0, x, height);
    }
    for (let y = 0; y <= height; y += 480) {
      grid.lineBetween(0, y, width, y);
    }

    this.add
      .text(72, 72, `RAID // SEED ${this.runSeed}`, {
        fontFamily: 'monospace',
        fontSize: '20px',
        color: COLORS.ink,
      })
      .setDepth(1);
    this.add
      .text(
        72,
        100,
        `${this.layout.rooms.length} SALAS · ${width}×${height} · ${this.layout.solids.length} SÓLIDOS`,
        {
          fontFamily: 'monospace',
          fontSize: '11px',
          color: COLORS.muted,
        },
      )
      .setDepth(1);

    const spawn = this.layout.spawn;
    this.add
      .text(spawn.x, spawn.y - 112, `SPAWN // SEED ${this.runSeed}`, {
        fontFamily: 'monospace',
        fontSize: '10px',
        color: COLORS.cyan,
      })
      .setOrigin(0.5, 1)
      .setAlpha(0.72)
      .setDepth(1);
  }

  private createContainers(definitions: readonly ContainerDefinition[]): void {
    for (const definition of definitions) {
      const container = new Container(definition, {
        scene: this,
        inventory: this.inventory,
        crateTextureKey: 'prop_crate',
      });

      this.containers.push(container);

      const physical = container.physicalObject;
      if (physical) {
        this.containerObjects.push(physical);
        this.physics.add.collider(this.player, physical);
      }

      // Push no MESMO array compartilhado; fica imediatamente visível para
      // Grapple/Locomotion/Projectile/EnemyAi.
      this.solids.push(
        new Phaser.Geom.Rectangle(
          container.bounds.x,
          container.bounds.y,
          container.bounds.width,
          container.bounds.height,
        ),
      );
    }
  }

  private setupCamera(): void {
    // Bounds/deadzone/centro inicial já foram aplicados por `assembleLevel`;
    // aqui só liga o follow no player, como a TestRoomScene.
    const camera = this.cameras.main;
    camera.startFollow(this.player, true, CAMERA_LERP, CAMERA_LERP);
    camera.centerOn(this.plan.cameraCenter.x, this.plan.cameraCenter.y);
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

    this.extraction?.destroy?.();
    this.extraction = null;
    this.raidClock?.destroy?.();
    this.raidClock = null;

    this.weapon?.destroy();
    this.reticle?.destroy();
    this.projectiles?.destroy();
    this.enemyAi?.destroy();
    this.loot?.destroy();
    this.interaction?.destroy();

    for (const container of this.containers) {
      container.destroy();
    }
    this.containers = [];
    this.containerObjects = [];

    this.grapple?.destroy();
    this.physics.world.resume();
    this.time.paused = false;
  }
}
