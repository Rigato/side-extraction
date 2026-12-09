/**
 * Cena da raid procedural (v0.3, WP4 + wiring WP7).
 *
 * Segue o **padrão** da `TestRoomScene` (mesma ordem de criação/update, mesma
 * pausa de UI e mesmo cleanup), mas é orientada a dados: o cenário vem de
 * `buildSector(seed)` e é montado por `raidLevelAssembly`.
 *
 * O ciclo real de run vive aqui (WP7):
 * - população via `derivePopulation` (WP6), extração/relógio via WP5;
 * - `run:started` + `raidWasActive=true` no boot de cada run;
 * - extração preserva a mochila; morte/timeout capturam `lost[]`, restauram o
 *   kit e publicam `run:ended`;
 * - `result` → `base` (`cmd:goToBase`), `base` → nova run (`cmd:startRun`);
 * - boot com `raidWasActive=true` aplica a política de abandono (D14).
 *
 * A seed exibida/publicada é sempre a DA RUN (`getRunSeed()`), nunca
 * `layout.seed`: após retry o gerador devolve uma seed derivada diferente.
 */
import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { SaveData, SaveV3 } from '../../shared/persistence';
import { createDefaultBackpack } from '../../shared/persistence';
import {
  MAX_TICK_DELTA_MS,
  applyAbandonedRun,
  computeCarried,
  computeLost,
  type RunStats,
} from '../../shared/raid';
import type { SectorLayout } from '../../shared/sector';
import { buildSector } from '../../shared/procgen/sectorBuilder';
import { SceneKeys } from '../../shared/routes';
import type { RunStatus, UiMode, Vec2 } from '../../shared/state';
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
import { ExtractionSystem } from '../systems/ExtractionSystem';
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
import { RaidClockSystem } from '../systems/RaidClockSystem';
import { derivePopulation } from '../systems/raidPopulation';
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
 * Seed de uma nova run quando `cmd:startRun` não informa uma.
 *
 * `Math.random` restrito à borda de UI/boot; o procgen em si só recebe a seed
 * e é determinístico (mesma seed ⇒ mesmo setor).
 */
function randomRunSeed(): number {
  return Math.floor(Math.random() * 0x1_0000_0000) >>> 0;
}

/** `SaveSystem.load()` devolve `SaveData`; o save v3 completo tem os campos. */
function isCompleteSave(save: SaveData): save is SaveV3 {
  return save.backpack !== undefined && save.raidWasActive !== undefined;
}

/**
 * Completa um `SaveData` legado para a política de abandono (`applyAbandonedRun`
 * exige `SaveV3`). Só é usado quando `raidWasActive === true`; nesse caminho a
 * mochila de entrada é descartada e recriada como kit, então o fallback não
 * importa além de satisfazer o tipo.
 */
function toCompleteSave(save: SaveData): SaveV3 {
  if (isCompleteSave(save)) {
    return save;
  }

  return {
    // Shell v3 exigido por `applyAbandonedRun` (SaveV3) — só para a política de
    // abandono; a gravação real (`SaveSystem`/`serializeSave`) usa SAVE_VERSION.
    version: 3,
    savedAt: save.savedAt,
    stash: save.stash,
    backpack: save.backpack ?? createDefaultBackpack(),
    loadout: save.loadout,
    raidWasActive: save.raidWasActive ?? false,
  };
}

/** Formata um marco do relógio (ex.: 180000 → "3:00") para o toast. */
function formatClockMark(markMs: number): string {
  const totalSeconds = Math.max(0, Math.round(markMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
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
  /** `heldMs` do último `extraction:state`; `null` quando o canal está inativo. */
  private extractionChannelMs: number | null = null;

  /** FSM de run: `active` durante o gameplay, `extracted`/`dead` após `run:ended`. */
  private runStatus: RunStatus = 'idle';
  /** Tempo jogado (soma de `delta` apenas em `uiMode === 'game'`). */
  private runElapsedMs = 0;
  /** Baixas confirmadas na run (contador de `enemy:died`). */
  private kills = 0;
  /** Evita `scene.restart` duplicado por clique duplo no abrigo. */
  private restartQueued = false;

  private containers: Container[] = [];

  private keyTab!: Phaser.Input.Keyboard.Key;
  private keyE!: Phaser.Input.Keyboard.Key;
  private keyEscape!: Phaser.Input.Keyboard.Key;
  private keySlot1!: Phaser.Input.Keyboard.Key;
  private keySlot2!: Phaser.Input.Keyboard.Key;
  private onPageHide: (() => void) | null = null;
  /** Instante da entrada na pausa de UI; `null` quando o gameplay está ativo. */
  private uiPausedAt: number | null = null;

  private solids: Phaser.Geom.Rectangle[] = [];
  /**
   * Sólidos que a IA enxerga (sonda de patrulha e corpos de colisão): o
   * terreno do setor SEM os containers. Caixas são passáveis para personagens
   * (v0.3.1); se entrassem aqui, a sonda trataria a caixa como parede/borda.
   */
  private aiSolids: Phaser.Geom.Rectangle[] = [];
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
    this.aiSolids = [];
    this.platformObjects = [];
    this.containers = [];
    this.unsubscribers = [];
    this.cleanedUp = false;
    this.runEndHandled = false;
    this.uiPausedAt = null;
    this.extraction = null;
    this.raidClock = null;
    this.extractionProximityPx = null;
    this.extractionChannelMs = null;
    this.runStatus = 'idle';
    this.runElapsedMs = 0;
    this.kills = 0;
    this.restartQueued = false;
    this.time.paused = false;

    this.cameras.main.setBackgroundColor('#0b100e');
    this.input.mouse?.disableContextMenu();

    // Seed da RUN fixada no `init`; `layout.seed` pode mudar após retry do
    // gerador e não deve ser usada como identidade da run.
    this.layout = buildSector(this.runSeed);
    this.plan = planLevelAssembly(this.layout);
    this.drawBackdrop();

    // Sólidos/tiles ANTES de qualquer sistema: `this.solids` é o array
    // compartilhado que Grapple/Locomotion/Projectile consomem (e os
    // containers recebem push depois). A IA leva um snapshot do terreno SEM
    // os containers — caixas são passáveis (ver `createContainers`).
    const level = assembleLevel(this, this.layout, this.catalog);
    this.platformObjects = level.platformObjects;
    this.solids = level.solids;
    this.aiSolids = [...level.solids];

    this.player = new Player(this, this.catalog, level.spawn.x, level.spawn.y);
    this.physics.add.collider(this.player, this.platformObjects);

    this.setupCamera();

    this.grapple = new GrappleSystem(this, this.player, this.solids);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchoredJump: () => this.grapple.release(),
      // Backspace: registramos um no-op explícito. Sem `onReset`, o
      // LocomotionSystem chamaria o `reset()` interno e limparia
      // coyote/jump buffer; em raid a tecla é literalmente inerte.
      // `debug:resetRoom` vem pelo Event Bus e regenera a MESMA seed.
      onReset: () => undefined,
    });

    this.aim = new AimSystem(this, this.player);

    this.saveSystem = new SaveSystem({ bus: gameBus });
    let initialSave = this.saveSystem.load();

    // Política D14: reload no meio de uma raid = run abandonada. A mochila
    // volta ao kit inicial (stash/loadout preservados), o save corrigido é
    // gravado imediatamente e o jogador é avisado.
    if (initialSave.raidWasActive === true) {
      const recovered = applyAbandonedRun(toCompleteSave(initialSave));
      this.saveSystem.saveNow(recovered);
      initialSave = recovered;
      gameBus.emit('ui:toast', {
        tone: 'warning',
        message: 'INCURSÃO INTERROMPIDA — MOCHILA E CINTO PADRÃO RESTAURADOS',
      });
    }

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
      // `aiSolids` = terreno sem caixas; `platforms` = só os TileSprites do
      // setor. Inimigos atravessam corredores com caixas e não ganham collider
      // com containers (v0.3.1) — a passagem vale para todo personagem.
      solids: this.aiSolids,
      projectileSpawner: this.projectiles,
      getPlayerTarget: () => this.player,
      combat: this.combat,
      platforms: [...this.platformObjects],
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
        status: () => this.runStatus,
        inventory: () => this.inventory.getInventorySummary(),
        weapon: () => {
          if (!this.inventory.getEquippedWeapon()) {
            return null;
          }
          return this.weapon.getHudState() ?? this.inventory.getWeaponHudState();
        },
        interactPrompt: () => this.interaction.getPrompt(),
        enemiesAlive: () => this.enemyAi.getAliveCount(),
        raidSeed: () => this.runSeed,
        raidClockMs: () => this.getRaidClockRemainingMs(),
        extractionProximity: () => this.extractionProximityPx,
        extractionChannelMs: () => this.extractionChannelMs,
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
      // descompasso no HUD. O RESET GERAL também emite `debug:resetRoom`,
      // que reinicia a cena com a MESMA seed.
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
      // Resultado → abrigo. Só vale depois de uma run encerrada.
      gameBus.on('cmd:goToBase', () => {
        if (!this.runEndHandled) {
          return;
        }

        // v0.3.1: libera a stash ANTES de publicar o modo — o BaseOverlay
        // monta lendo `inventory:state` e o backend precisa aceitar os
        // movimentos de stash já no primeiro render. `setStashAvailable`
        // publica o snapshot completo quando o valor muda (a run travou a
        // stash no início, então o abrigo sempre chega com `false` → `true`).
        this.inventory.setStashAvailable(true);
        this.setUiMode('base');
      }),
      // Abrigo → nova incursão: reinicia a cena (create re-monta o setor).
      gameBus.on('cmd:startRun', (payload) => {
        const seed =
          typeof payload?.seed === 'number' && Number.isFinite(payload.seed)
            ? normalizeSeed(payload.seed)
            : randomRunSeed();
        this.restartRun(seed);
      }),
      // `debug:resetRoom` em raid regenera o setor com a MESMA seed.
      gameBus.on('debug:resetRoom', () => {
        this.restartRun(this.runSeed);
      }),
      // Canal de extração (WP5) → snapshot `extractionChannelMs`.
      gameBus.on('extraction:state', (state) => {
        this.extractionChannelMs = state ? state.heldMs : null;
      }),
      // Baixas da run; o contador é zerado no início de cada run.
      gameBus.on('enemy:died', () => {
        this.kills += 1;
      }),
    );

    this.onPageHide = () => {
      this.inventory.saveNow();
    };
    window.addEventListener('pagehide', this.onPageHide);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    gameBus.publishUiMode('game');
    this.startRun();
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

      // Tempo de run: só gameplay acumula (pausa de UI congela o relógio).
      this.runElapsedMs += Math.min(Math.max(0, delta), MAX_TICK_DELTA_MS);

      // Ordem 4.4: extração antes do relógio.
      if (this.extraction) {
        this.extraction.update(delta);
      }
      // A extração pode ter encerrado a run neste frame; nesse caso o clock
      // não deve dar um último tick (o relógio já está pausado no resultado).
      if (this.raidClock && !this.runEndHandled) {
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
      this.handleRunEnd('killed');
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

  /** Restante do relógio em ms (0 após expirar; `null` sem relógio). */
  getRaidClockRemainingMs(): number | null {
    return this.raidClock?.getRemainingMs?.() ?? null;
  }

  /* ------------------------------------------------------------------------ */
  /* Ciclo de run e plugs                                                     */
  /* ------------------------------------------------------------------------ */

  /** População do setor: tradução pura do layout para spawns/containers (WP6). */
  protected createPopulation(layout: SectorLayout): RaidPopulationData {
    return derivePopulation(layout);
  }

  /**
   * Sistema de extração (beacons, canal de 3 s, `extraction:state`).
   * As `deps` da cena já batem com as options do WP5; os pontos vêm do layout.
   */
  protected createExtractionSystem(
    layout: SectorLayout,
    deps: RaidExtractionDeps,
  ): RaidExtractionHandle | null {
    return new ExtractionSystem({
      ...deps,
      extractionPoints: layout.extractionPoints,
    });
  }

  /**
   * Relógio da raid (countdown por delta; imune ao Clock do Phaser 3.90).
   * Expiração = fim de run como morte (`timeout`), regra D10.
   */
  protected createRaidClock(): RaidClockHandle | null {
    return new RaidClockSystem({
      onExpire: () => this.handleRunEnd('timeout'),
      onWarn: (markMs) => {
        gameBus.emit('ui:toast', {
          tone: 'warning',
          message: `TEMPO DE INCURSÃO RESTANTE: ${formatClockMark(markMs)}`,
        });
      },
    });
  }

  /**
   * Início de run: FSM `active`, contadores zerados, `raidWasActive = true` no
   * save v3 (gravação imediata) e `run:started` (não retido, só emit).
   * Extração/relógio nascem zerados junto com a cena; num restart o `create`
   * inteiro é re-executado.
   */
  private startRun(): void {
    this.runStatus = 'active';
    this.runElapsedMs = 0;
    this.kills = 0;
    this.extractionChannelMs = null;

    // v0.3.1: incursão = stash travada. Cobre todos os caminhos de início de
    // run (boot, `cmd:startRun` após o abrigo e `debug:resetRoom`), pois o
    // restart recria a cena e passa por aqui. Publica `inventory:state` só na
    // transição (o método ignora chamadas redundantes).
    this.inventory.setStashAvailable(false);

    this.inventory.setRaidWasActive(true);
    this.inventory.saveNow();

    gameBus.emit('run:started', { seed: this.runSeed });
    this.statePublisher.publish();
  }

  /**
   * Reinicia a cena (nova seed em `cmd:startRun`, mesma em `debug:resetRoom`).
   *
   * Se a run ainda estiver ativa, fecha a bookkeeping antes do restart: o
   * `cleanup` do shutdown grava o save e um `raidWasActive=true` remanescente
   * faria a política de abandono disparar no `create` seguinte.
   */
  private restartRun(seed: number): void {
    if (this.restartQueued) {
      return;
    }
    this.restartQueued = true;

    if (!this.runEndHandled) {
      this.runEndHandled = true;
      this.runStatus = 'dead';
      this.inventory.setRaidWasActive(false);
      this.inventory.saveNow();
    }

    this.scene.restart({ seed });
  }

  /**
   * Fim de run por morte (`killed`) ou expiração do relógio (`timeout`).
   *
   * Morte em raid NÃO abre respawn: captura `lost[]` ANTES de `handleDeath`,
   * publica `run:ended`, zera `raidWasActive` no save e pausa em 'result'.
   */
  protected handleRunEnd(cause: 'killed' | 'timeout'): void {
    if (this.runEndHandled) {
      return;
    }
    this.runEndHandled = true;
    this.runStatus = 'dead';
    this.extractionChannelMs = null;
    this.player.arcadeBody.setVelocity(0, 0);

    // Regra do WP2 + E4 (v0.3.2): o que foi perdido é capturado antes de a
    // mochila voltar ao kit e de o cinto esvaziar no `handleDeath`. O `lost[]`
    // combina as DUAS grades em uma chamada só de `computeLost` (concat dos
    // itens) — a agregação por `defId` já soma pilhas repetidas entre elas.
    const belt = this.inventory.getBeltGrid();
    const lost = computeLost([
      ...this.inventory.getBackpack().items,
      ...(belt ? belt.items : []),
    ]);
    this.inventory.handleDeath();

    const stats: RunStats = {
      outcome: 'dead',
      cause,
      seed: this.runSeed,
      elapsedMs: Math.round(this.runElapsedMs),
      kills: this.kills,
      carried: null,
      lost,
    };

    gameBus.publishRunEnded({ outcome: 'dead', cause, stats });
    this.inventory.setRaidWasActive(false);
    this.inventory.saveNow();
    this.setUiMode('result');
  }

  /**
   * Porta de conclusão do canal de extração: mochila INTACTA, stats `carried`,
   * `run:ended` e pausa em 'result' (sem `handleDeath`).
   */
  protected handleExtractionComplete(extractionId: string): void {
    void extractionId;

    if (this.runEndHandled) {
      return;
    }
    this.runEndHandled = true;
    this.runStatus = 'extracted';
    this.extractionChannelMs = null;
    this.player.arcadeBody.setVelocity(0, 0);

    const stats: RunStats = {
      outcome: 'extracted',
      cause: 'extraction',
      seed: this.runSeed,
      elapsedMs: Math.round(this.runElapsedMs),
      kills: this.kills,
      carried: computeCarried(this.inventory.getBackpack().items),
      lost: null,
    };

    gameBus.publishRunEnded({ outcome: 'extracted', cause: 'extraction', stats });
    this.inventory.setRaidWasActive(false);
    this.inventory.saveNow();
    this.setUiMode('result');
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
      // v0.3.1: caixa passável — sem corpo Arcade e sem collider com o player
      // (corredor de 2 blocos com caixa precisa manter a passagem). O AABB
      // abaixo fica em `solids` APENAS para projéteis pararem na caixa e para
      // o grapple poder ancorar nela; a IA não vê containers (`aiSolids`).
      const container = new Container(definition, {
        scene: this,
        inventory: this.inventory,
        crateTextureKey: 'prop_crate',
      });

      this.containers.push(container);

      // Push no MESMO array compartilhado; fica imediatamente visível para
      // Grapple/Locomotion/Projectile.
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

    this.grapple?.destroy();

    // No SHUTDOWN do scene.restart o plugin Arcade já destruiu o world antes
    // deste listener rodar; acessar `resume()` sem guarda lançava
    // "Cannot read properties of null (reading 'resume')" e matava o loop.
    // `time` também pode estar descartado; ambos os acessos são null-safe.
    if (this.physics?.world) {
      this.physics.world.resume();
    }
    if (this.time) {
      this.time.paused = false;
    }
  }
}
