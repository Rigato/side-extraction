/**
 * Dono da IA dos seis inimigos da sala de teste.
 *
 * A FSM e seus números puros vivem em `enemyAiMath.ts`; este sistema aplica o
 * estado ao corpo Arcade, sonda sólidos para patrulha, escuta ruído pelo
 * `gameBus`, atira pelo `ProjectileSpawner` e delega a validação de alvo às
 * facções. Nenhuma cena é importada: a composição injeta as dependências.
 *
 * Integração (WP9): construir o `ProjectileSystem` antes, passar
 * `platforms: this.platformObjects`, registrar o player no `CombatSystem` e
 * mapear os inimigos vivos para `makeProjectileTarget` na lista do
 * `ProjectileSystem`, resolvendo o hit com `CombatSystem.applyDamageById`.
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  getEnemyArchetype,
  type EnemyArchetype,
  type RectLike,
} from '../../shared/combat';
import { gameBus } from '../../shared/gameBus';
import {
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import type { LootRoll } from '../../shared/loot';
import { normalizeAngle } from '../../shared/math';
import type { Damageable, ProjectileSpawner } from '../../shared/ports';
import type { ItemId } from '../../shared/items';
import { getWeaponDef } from '../../shared/weapons';
import { mulberry32, type Rng } from '../../shared/rng';
import type {
  DoorSide,
  SectorLayout,
  SectorRoom,
} from '../../shared/sector';
import type { BossHudState, Facing, Vec2 } from '../../shared/state';
import { isPointVisible, type VisionRect } from '../../shared/visibilityMath';
import { Enemy, ENEMY_PHYSICS } from '../entities/Enemy';
import {
  ENEMY_AI_TUNING,
  ENEMY_SPAWNS,
  type EnemyAiTuning,
  type EnemySpawnConfig,
} from '../entities/enemies/enemyArchetypes';
import {
  DROP_THROUGH_MS,
  findPlatformUnderFeet,
  getOneWayPlatforms,
  type OneWayPlatform,
} from '../entities/playerPhysics';
import { CombatSystem } from './CombatSystem';
import { FactionSystem } from './FactionSystem';
import {
  advanceBurst,
  aggressionFactorForPhase,
  aimAngleDeg,
  bossPhaseState,
  bossTimingFor,
  burstIntervalMs,
  canMeleeAttack,
  collectLoot,
  createBurstState,
  createLootInventory,
  detectionRangeForPhase,
  dropLootFromInventory,
  enemyWeaponStats,
  ENEMY_LOOT_TUNING,
  meleeApproachSpeedFactor,
  meleeCooldownUntil,
  meleeKnockbackVelocity,
  probePatrolTerrain,
  remainingLootCapacity,
  researcherFleeDirection,
  researcherShouldFlee,
  resolveLanternReaction,
  resolvePatrolDirection,
  selectLootTarget,
  selectTarget,
  stepLootDwell,
  type AiLootSource,
  type AiTargetCandidate,
  type BurstState,
  type EnemyAiState,
  type EnemyLootInventory,
  type LanternConeBuffer,
} from './enemyAiMath';
import {
  burstIsReloading,
  buildSectorNavigation,
  corporateTacticFor,
  detectDamageEvent,
  findCoverPoint,
  healAmountFor,
  isBehindTarget,
  navigablePlatformsFromLayout,
  nextRoomToward,
  pickFleeRoom,
  pickRoamRoom,
  planDropThrough,
  planFlank,
  planJumpToPlatform,
  planReinforcementSpawn,
  profileForArchetype,
  resolveRadioAlert,
  roomIdAtPoint,
  roomTransitionPoint,
  sectorRoomById,
  stalkerAmbushPoint,
  stepTacticalAi,
  TACTICAL_JUMP,
  type FlankPlan,
  type JumpPlan,
  type NavigablePlatform,
  type RadioAlertEvent,
  type SectorNavigation,
  type TacticalAiState,
  type TacticalProfile,
} from './tacticalAiMath';
import type { RadioDecision } from './tacticalAiMath';
import {
  V04_LANTERN_CONE_HALF_ANGLE_DEG,
  V04_LANTERN_CONE_RANGE_PX,
} from './lightingTuning';

export type { RadioAlertEvent } from './tacticalAiMath';

export interface EnemyAiSystemOptions {
  readonly solids: readonly RectLike[];
  readonly projectileSpawner: ProjectileSpawner;
  readonly getPlayerTarget: () => Damageable | null;
  readonly combat: CombatSystem;
  /**
   * Objetos estáticos com corpo Arcade (as plataformas da cena) para colisão
   * dos inimigos. Quando omitidos, o sistema cria corpos estáticos invisíveis
   * a partir de `solids` (funciona sem fiação extra da cena).
   */
  readonly platforms?: readonly Phaser.GameObjects.GameObject[];
  /** Catálogo de assets: de onde vêm as peças de facção do visual. */
  readonly catalog: AssetCatalog;
  /** Override de QA/teste; default são os seis spawns da seção 7.3. */
  readonly spawns?: readonly EnemySpawnConfig[];

  /**
   * v0.4/D2: providers da lanterna do jogador. VISÃO, não ruído — o
   * `NoiseSystem` não é alterado. Quando ausentes, a reação é desligada e o
   * comportamento é idêntico ao da v0.3.
   */
  readonly getLanternOrigin?: () => Vec2 | null;
  readonly getLanternAimDeg?: () => number;
  readonly lanternHalfAngleDeg?: number;
  readonly lanternRangePx?: number;
  /**
   * Retângulos opacos com tipo efetivo. Sem este campo, todos os `solids`
   * recebidos são tratados como opacos (fallback conservador); a Onda 3 passa
   * `visionBlockersFromSector(layout.solids, layout.vaultDoor)` para que a
   * laje `metal` não bloqueie a luz.
   */
  readonly lanternBlockers?: readonly VisionRect[];
  /**
   * WP1.2: fase de perigo da raid (1..3); default 1. Multiplica detecção e
   * agressão. A cena entrega o getter do relógio — sem acoplamento.
   */
  readonly getDangerPhase?: () => DangerPhase;
  /**
   * WP2.2: mundo de looting autônomo (containers + pickups). Sem ele a IA
   * humana patrulha como antes.
   */
  readonly lootWorld?: EnemyLootWorld;
  /** WP2.2: empurrão de melee/investida no alvo atingido. */
  readonly applyKnockback?: (targetId: string, vx: number, vy: number) => void;
  /** WP2.2: marcador visual do morteiro 40mm telegrafado (`null` = fim). */
  readonly onBossTelegraph?: (marker: BossTelegraphMarker | null) => void;
  /**
   * WP4.10: layout do setor para roaming/investigação/flanqueio/fuga/rádio.
   * Opcional: sem ele a IA cai na patrulha local legada (seguro).
   */
  readonly getLayout?: () => SectorLayout | null;
  /**
   * WP4.10: emitido quando um corporativo chama reforços por rádio
   * (throttle por cooldown). A cena pode tocar SFX discreto e mostrar marcador.
   * Contrato: `event.x/y` = posição do emissor; `event.sourceX/sourceY` =
   * ponto de alerta (ruído/último alvo); `event.targetRoomIds` = salas
   * vizinhas alertadas.
   */
  readonly onRadioAlert?: (event: RadioAlertEvent) => void;
}

/** Opções retrocompatíveis de `spawnReinforcements` (WP4.10). */
export interface ReinforcementSpawnOptions {
  /** Quando ausente, os reforços nascem em `patrol` como antes. */
  readonly initialMode?: 'engage' | 'reposition_flank';
  /** Zona/ponto do alarme rumo ao qual os reforços avançam. */
  readonly targetPoint?: Vec2 | null;
  /** Direções reais de entrada da câmara (distribuídas por índice). */
  readonly entryDirections?: readonly DoorSide[];
}

/** Resultado do saque de um container por facção humana. */
export interface EnemyLootTakeResult {
  readonly taken: readonly LootRoll[];
  readonly remaining: number;
}

/** Porta de looting autônomo injetada pela cena (WP2.2). */
export interface EnemyLootWorld {
  readonly getSources: () => readonly AiLootSource[];
  readonly takeContainerLoot: (
    containerId: string,
    maxItems: number,
  ) => EnemyLootTakeResult;
  readonly takePickupLoot: (pickupId: string) => LootRoll | null;
}

/** Aviso visual do morteiro telegrafado do chefe. */
export interface BossTelegraphMarker {
  readonly id: string;
  readonly enemyId: string;
  readonly targetX: number;
  readonly targetY: number;
  readonly radiusPx: number;
  readonly startedAtMs: number;
  readonly durationMs: number;
}

interface BossTelegraphState {
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly target: Vec2;
  readonly radiusPx: number;
}

interface EnemyRuntime {
  readonly enemy: Enemy;
  readonly profile: TacticalProfile;
  state: EnemyAiState;
  alertRemainingMs: number;
  heardNoise: boolean;
  alertPoint: Vec2 | null;
  lastKnownTarget: Vec2 | null;
  target: AiTargetCandidate | null;
  patrolDirection: Facing;
  burst: BurstState;
  rng: Rng;
  roamRng: Rng;
  baseWeaponDefId: string | null;
  loot: EnemyLootInventory;
  upgradedWeaponDefId: string | null;
  lootTargetId: string | null;
  lootDwellMs: number;
  lootCooldownUntilMs: number;
  meleeCooldownUntilMs: number;
  bossTelegraph: BossTelegraphState | null;
  bossCooldownUntilMs: number;
  bossEngaged: boolean;
  /* WP4.10 — estado tático. */
  roomId: string | null;
  lastHp: number;
  healUsed: boolean;
  healElapsedMs: number;
  lastDamageAtMs: number;
  stateEnteredAtMs: number;
  repositionTarget: Vec2 | null;
  /** `true` quando `repositionTarget.y` já é o nível do piso (não centro do corpo). */
  repositionTargetFloorY: boolean;
  repositionRoomId: string | null;
  flankReached: boolean;
  flankReadyAtMs: number;
  /** `true` após a primeira rajada disparada desde a entrada em engage. */
  shotsFiredInEngage: boolean;
  coverPoint: Vec2 | null;
  fleeRoomId: string | null;
  retreatUntilMs: number;
  retreatCooldownUntilMs: number;
  lastRoamRoomId: string | null;
  previousRoamRoomId: string | null;
  roamTargetRoomId: string | null;
  roamDwellUntilMs: number;
  radioCooldownUntilMs: number;
  assaultOrder: boolean;
  assaultUntilMs: number;
  /** Ponto objetivo persistente da ordem de assalto (nível do piso). */
  assaultTarget: Vec2 | null;
  dropPlatform: OneWayPlatform | null;
  dropUntilMs: number;
  dropCooldownUntilMs: number;
  jumpCooldownUntilMs: number;
}

/** Arma-base visual/tática do arquétipo (para upgrades de looting). */
function baseWeaponDefIdFor(archetype: EnemyArchetype): string | null {
  if (archetype.weaponKey) {
    return archetype.weaponKey;
  }
  if (archetype.id === 'scavenger') {
    return 'weapon_shotgun';
  }
  if (archetype.id === 'corporate' || archetype.id === 'heavy') {
    return 'weapon_smg';
  }
  return null;
}

function lootCapacityFor(archetype: EnemyArchetype): number {
  if (typeof archetype.lootCapacity === 'number') {
    return archetype.lootCapacity;
  }
  if (archetype.faction === 'mutant' || archetype.behavior === 'boss') {
    return 0;
  }
  return archetype.id === 'corporate' ? 2 : 2;
}

const SHOT_RNG_SALT = 0x9e3779b9;
const ROAM_RNG_SALT = 0x85ebca6b;
const HEAL_SAFE_AFTER_DAMAGE_MS = 600;
const ASSAULT_ORDER_DURATION_MS = 45_000;
const ASSAULT_ARRIVAL_DISTANCE_PX = 48;
/** Multiplicador de velocidade de movimento durante a ordem de assalto. */
export const ASSAULT_SPEED_MULTIPLIER = 1.65;
/** Atraso mínimo antes de um inimigo que acabou de engajar poder flanquear. */
const INITIAL_FLANK_DELAY_MS = 2200;
/** Cooldown de recuo padrão para perfis sem tuning explícito. */
const DEFAULT_RETREAT_COOLDOWN_MS = 3000;
const FLANK_REACHED_DISTANCE_PX = 30;
const COMBAT_TRACKING_STATES: ReadonlySet<string> = new Set([
  'engage',
  'reposition_flank',
  'retreat_cover',
  'combat',
]);

function toCandidate(target: Damageable): AiTargetCandidate {
  return {
    id: target.id,
    faction: target.faction,
    center: target.center,
    alive: target.isAlive(),
  };
}

export class EnemyAiSystem {
  private readonly scene: Phaser.Scene;
  private readonly solids: readonly RectLike[];
  private readonly projectileSpawner: ProjectileSpawner;
  private readonly getPlayerTarget: () => Damageable | null;
  private readonly combat: CombatSystem;
  private readonly factionSystem = new FactionSystem();
  private readonly platforms: readonly Phaser.GameObjects.GameObject[];
  private readonly collisionTargets: readonly Phaser.GameObjects.GameObject[];
  private readonly spawns: readonly EnemySpawnConfig[];
  private readonly catalog: AssetCatalog;
  private readonly getLanternOrigin: (() => Vec2 | null) | null;
  private readonly getLanternAimDeg: (() => number) | null;
  private readonly getDangerPhase: (() => DangerPhase) | null;
  private readonly lootWorld: EnemyLootWorld | null;
  private readonly applyKnockback: ((targetId: string, vx: number, vy: number) => void) | null;
  private readonly onBossTelegraph: ((marker: BossTelegraphMarker | null) => void) | null;
  private readonly getLayout: (() => SectorLayout | null) | null;
  private readonly onRadioAlert: ((event: RadioAlertEvent) => void) | null;
  private readonly lanternBlockers: readonly VisionRect[];
  private readonly lanternCone: LanternConeBuffer;
  private readonly colliders: Phaser.Physics.Arcade.Collider[] = [];
  private readonly fallbackSolids: Phaser.GameObjects.Zone[] = [];
  private readonly runtimes: EnemyRuntime[] = [];
  private readonly unsubscribeNoise: () => void;
  private cachedLayout: SectorLayout | null = null;
  private cachedNav: SectorNavigation | null = null;
  private cachedOneWayPlatforms: readonly OneWayPlatform[] | null = null;
  private navigablePlatforms: readonly NavigablePlatform[] = [];
  private layoutPlatforms: readonly NavigablePlatform[] = [];
  private sceneOneWayPlatforms: readonly NavigablePlatform[] = [];
  private dangerPhase: DangerPhase = 1;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: EnemyAiSystemOptions) {
    this.scene = scene;
    this.solids = options.solids;
    this.projectileSpawner = options.projectileSpawner;
    this.getPlayerTarget = options.getPlayerTarget;
    this.combat = options.combat;
    this.platforms = [...(options.platforms ?? [])];
    this.spawns = options.spawns ?? ENEMY_SPAWNS;
    this.catalog = options.catalog;
    this.getLanternOrigin = options.getLanternOrigin ?? null;
    this.getLanternAimDeg = options.getLanternAimDeg ?? null;
    this.getDangerPhase = options.getDangerPhase ?? null;
    this.lootWorld = options.lootWorld ?? null;
    this.applyKnockback = options.applyKnockback ?? null;
    this.onBossTelegraph = options.onBossTelegraph ?? null;
    this.getLayout = options.getLayout ?? null;
    this.onRadioAlert = options.onRadioAlert ?? null;
    this.lanternBlockers =
      options.lanternBlockers ??
      options.solids.map((solid): VisionRect => ({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
        tile: 'wall',
      }));
    this.lanternCone = {
      angleDeg: 0,
      halfAngleDeg:
        options.lanternHalfAngleDeg ?? V04_LANTERN_CONE_HALF_ANGLE_DEG,
      rangePx: options.lanternRangePx ?? V04_LANTERN_CONE_RANGE_PX,
    };

    if (this.platforms.length === 0) {
      this.fallbackSolids = this.createFallbackSolids();
    }
    this.collisionTargets =
      this.platforms.length > 0 ? this.platforms : this.fallbackSolids;

    this.unsubscribeNoise = gameBus.on('noise:emitted', (noise) => {
      this.handleNoise(noise);
    });

    this.refreshNavigation();
    this.spawnAll();
  }

  update(deltaMs: number): void {
    if (this.destroyed) {
      return;
    }

    const delta = Math.min(
      Math.max(Number.isFinite(deltaMs) ? deltaMs : 0, 0),
      100,
    );
    const now = this.scene.time.now;
    const candidates = this.collectCandidates(this.getPlayerTarget()).map(toCandidate);
    this.dangerPhase = normalizeDangerPhase(this.getDangerPhase?.() ?? 1);
    const nav = this.refreshNavigation();

    const lanternOrigin = this.getLanternOrigin?.() ?? null;
    const hasLantern =
      lanternOrigin !== null &&
      Number.isFinite(lanternOrigin.x) &&
      Number.isFinite(lanternOrigin.y);
    if (hasLantern) {
      const rawAim = this.getLanternAimDeg?.() ?? 0;
      this.lanternCone.angleDeg = Number.isFinite(rawAim) ? rawAim : 0;
    }

    for (const runtime of this.runtimes) {
      const enemy = runtime.enemy;

      if (!enemy.isAlive()) {
        if (runtime.state !== 'dead') {
          runtime.state = 'dead';
          runtime.target = null;
          runtime.alertRemainingMs = 0;
          runtime.healElapsedMs = 0;
          runtime.lastHp = 0;
          this.releaseDropThrough(runtime);
          this.cancelBossTelegraph(runtime);
          enemy.setAiState('dead');
        }
        this.releaseDropThrough(runtime);
        enemy.arcadeBody.setVelocityX(0);
        enemy.updateVisual(delta);
        continue;
      }

      this.updateRuntime(
        runtime,
        candidates,
        now,
        delta,
        hasLantern ? lanternOrigin : null,
        nav,
      );
    }
  }

  getEnemies(): readonly Enemy[] {
    return this.runtimes.map((runtime) => runtime.enemy);
  }

  getAliveCount(): number {
    return this.runtimes.reduce(
      (count, runtime) => (runtime.enemy.isAlive() ? count + 1 : count),
      0,
    );
  }

  /**
   * WP1.2: adiciona patrulhas errantes extras em tempo de execução.
   *
   * Os `spawns` vêm determinísticos da seed da raid (`deriveWanderingPatrols`),
   * então a mesma seed sempre libera os mesmos reforços, no mesmo ponto, com o
   * mesmo `deathSeed`. Ids repetidos são ignorados (idempotente), o que torna
   * seguro chamar de novo se a cena reprocessar a fase. Devolve os inimigos
   * criados, na ordem da entrada.
   */
  spawnReinforcements(
    spawns: readonly EnemySpawnConfig[],
    options?: ReinforcementSpawnOptions,
  ): readonly Enemy[] {
    if (this.destroyed) {
      return [];
    }

    this.refreshNavigation();
    const now = this.scene.time.now;
    const spawned: Enemy[] = [];

    for (let index = 0; index < spawns.length; index += 1) {
      const spawn = spawns[index];
      if (!spawn) {
        continue;
      }
      const archetype = getEnemyArchetype(spawn.archetypeId);
      if (!archetype) {
        continue;
      }
      if (this.runtimes.some((runtime) => runtime.enemy.id === spawn.id)) {
        continue;
      }

      const enemy = new Enemy(this.scene, spawn, archetype, this.catalog);
      this.combat.register(enemy);

      if (this.collisionTargets.length > 0) {
        this.colliders.push(
          this.scene.physics.add.collider(enemy, [...this.collisionTargets]),
        );
      }

      const runtime = this.createRuntime(enemy);
      const plan = options
        ? planReinforcementSpawn({
            spawn,
            index,
            initialMode: options.initialMode,
            targetPoint: options.targetPoint ?? null,
            entryDirections: options.entryDirections,
          })
        : null;
      if (plan) {
        runtime.state = plan.state;
        runtime.stateEnteredAtMs = now;
        runtime.alertPoint = { x: plan.targetPoint.x, y: plan.targetPoint.y };
        runtime.lastKnownTarget = { x: plan.targetPoint.x, y: plan.targetPoint.y };
        runtime.alertRemainingMs = this.getTuning(runtime).alertDurationMs;
        runtime.assaultOrder = true;
        runtime.assaultUntilMs = now + ASSAULT_ORDER_DURATION_MS;
        runtime.assaultTarget = {
          x: plan.targetPoint.x,
          y: plan.targetPoint.y,
        };
        runtime.patrolDirection = plan.facing;
        enemy.setFacing(plan.facing);
        if (plan.state === 'reposition_flank') {
          runtime.repositionTarget = plan.flankPoint
            ? { x: plan.flankPoint.x, y: plan.flankPoint.y }
            : { x: plan.targetPoint.x, y: plan.targetPoint.y };
          // `targetPoint`/`flankPoint` de reforço vêm no nível do piso.
          runtime.repositionTargetFloorY = true;
          runtime.repositionRoomId = null;
          runtime.flankReached = false;
          runtime.flankReadyAtMs = now + runtime.profile.flankCooldownMs;
        } else {
          runtime.flankReadyAtMs = now + INITIAL_FLANK_DELAY_MS;
        }
        enemy.setAiState(plan.state);
      }

      this.runtimes.push(runtime);
      spawned.push(enemy);
    }

    return spawned;
  }

  getEnemyState(id: string): EnemyAiState | null {
    const runtime = this.runtimes.find((entry) => entry.enemy.id === id);
    return runtime?.state ?? null;
  }

  /** Restaura os seis inimigos nos spawns originais, com HP e RNG zerados. */
  reset(): void {
    if (this.destroyed) {
      return;
    }

    const now = this.scene.time.now;

    for (const runtime of this.runtimes) {
      this.releaseDropThrough(runtime);
      this.cancelBossTelegraph(runtime);
      runtime.enemy.reset();
      this.combat.register(runtime.enemy);

      runtime.state = 'patrol';
      runtime.alertRemainingMs = 0;
      runtime.heardNoise = false;
      runtime.alertPoint = null;
      runtime.lastKnownTarget = null;
      runtime.target = null;
      runtime.patrolDirection = runtime.enemy.spawn.facing;
      runtime.burst = createBurstState(now, runtime.enemy.archetype.burst);
      runtime.rng = this.createRng(runtime.enemy.deathInfo.seed, SHOT_RNG_SALT);
      runtime.roamRng = this.createRng(runtime.enemy.deathInfo.seed, ROAM_RNG_SALT);
      this.resetLootRuntime(runtime);
      runtime.meleeCooldownUntilMs = 0;
      runtime.bossCooldownUntilMs = 0;
      runtime.bossEngaged = false;
      runtime.enemy.setCarriedLoot([]);
      runtime.roomId = this.cachedNav
        ? roomIdAtPoint(this.cachedNav, {
            x: runtime.enemy.x,
            y: runtime.enemy.y,
          })
        : null;
      runtime.lastHp = runtime.enemy.hp;
      runtime.healUsed = false;
      runtime.healElapsedMs = 0;
      runtime.lastDamageAtMs = 0;
      runtime.stateEnteredAtMs = now;
      runtime.repositionTarget = null;
      runtime.repositionTargetFloorY = false;
      runtime.repositionRoomId = null;
      runtime.flankReached = false;
      runtime.flankReadyAtMs = 0;
      runtime.shotsFiredInEngage = false;
      runtime.coverPoint = null;
      runtime.fleeRoomId = null;
      runtime.retreatUntilMs = 0;
      runtime.retreatCooldownUntilMs = 0;
      runtime.lastRoamRoomId = null;
      runtime.previousRoamRoomId = null;
      runtime.roamTargetRoomId = null;
      runtime.roamDwellUntilMs = 0;
      runtime.radioCooldownUntilMs = 0;
      runtime.assaultOrder = false;
      runtime.assaultUntilMs = 0;
      runtime.assaultTarget = null;
      runtime.dropUntilMs = 0;
      runtime.dropCooldownUntilMs = 0;
      runtime.jumpCooldownUntilMs = 0;
      runtime.enemy.setAiState('patrol');
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    this.unsubscribeNoise();

    for (const collider of this.colliders) {
      collider.destroy();
    }
    this.colliders.length = 0;

    for (const zone of this.fallbackSolids) {
      zone.destroy();
    }
    this.fallbackSolids.length = 0;

    for (const runtime of this.runtimes) {
      this.releaseDropThrough(runtime);
      this.cancelBossTelegraph(runtime);
      this.combat.unregister(runtime.enemy.id);
      runtime.enemy.destroy();
    }
    this.runtimes.length = 0;
  }

  /**
   * Corpos estáticos invisíveis para a colisão dos inimigos quando a cena não
   * passa `platforms`. Só os inimigos colidem com eles; o player continua
   * usando os corpos originais da cena.
   */
  private createFallbackSolids(): Phaser.GameObjects.Zone[] {
    const zones: Phaser.GameObjects.Zone[] = [];

    for (const solid of this.solids) {
      if (
        !Number.isFinite(solid.x) ||
        !Number.isFinite(solid.y) ||
        !Number.isFinite(solid.width) ||
        !Number.isFinite(solid.height) ||
        solid.width <= 0 ||
        solid.height <= 0
      ) {
        continue;
      }

      const zone = this.scene.add.zone(
        solid.x + solid.width / 2,
        solid.y + solid.height / 2,
        solid.width,
        solid.height,
      );
      this.scene.physics.add.existing(zone, true);
      const body = zone.body as Phaser.Physics.Arcade.StaticBody;
      body.updateFromGameObject();
      zones.push(zone);
    }

    return zones;
  }

  private spawnAll(): void {
    for (const spawn of this.spawns) {
      const archetype = getEnemyArchetype(spawn.archetypeId);
      if (!archetype) {
        throw new Error(
          `Arquétipo "${spawn.archetypeId}" desconhecido no spawn "${spawn.id}".`,
        );
      }

      const enemy = new Enemy(this.scene, spawn, archetype, this.catalog);
      this.combat.register(enemy);

      if (this.collisionTargets.length > 0) {
        this.colliders.push(
          this.scene.physics.add.collider(enemy, [...this.collisionTargets]),
        );
      }

      this.runtimes.push(this.createRuntime(enemy));
    }
  }

  private createRuntime(enemy: Enemy): EnemyRuntime {
    const now = this.scene.time.now;
    const runtime: EnemyRuntime = {
      enemy,
      profile: profileForArchetype(enemy.archetype.id),
      state: 'patrol',
      alertRemainingMs: 0,
      heardNoise: false,
      alertPoint: null,
      lastKnownTarget: null,
      target: null,
      patrolDirection: enemy.spawn.facing,
      burst: createBurstState(now, enemy.archetype.burst),
      rng: this.createRng(enemy.deathInfo.seed, SHOT_RNG_SALT),
      roamRng: this.createRng(enemy.deathInfo.seed, ROAM_RNG_SALT),
      baseWeaponDefId: baseWeaponDefIdFor(enemy.archetype),
      loot: createLootInventory(0, null),
      upgradedWeaponDefId: null,
      lootTargetId: null,
      lootDwellMs: 0,
      lootCooldownUntilMs: 0,
      meleeCooldownUntilMs: 0,
      bossTelegraph: null,
      bossCooldownUntilMs: 0,
      bossEngaged: false,
      roomId: this.cachedNav
        ? roomIdAtPoint(this.cachedNav, { x: enemy.x, y: enemy.y })
        : null,
      lastHp: enemy.hp,
      healUsed: false,
      healElapsedMs: 0,
      lastDamageAtMs: 0,
      stateEnteredAtMs: now,
      repositionTarget: null,
      repositionTargetFloorY: false,
      repositionRoomId: null,
      flankReached: false,
      flankReadyAtMs: 0,
      shotsFiredInEngage: false,
      coverPoint: null,
      fleeRoomId: null,
      retreatUntilMs: 0,
      retreatCooldownUntilMs: 0,
      lastRoamRoomId: null,
      previousRoamRoomId: null,
      roamTargetRoomId: null,
      roamDwellUntilMs: 0,
      radioCooldownUntilMs: 0,
      assaultOrder: false,
      assaultUntilMs: 0,
      assaultTarget: null,
      dropPlatform: null,
      dropUntilMs: 0,
      dropCooldownUntilMs: 0,
      jumpCooldownUntilMs: 0,
    };
    this.resetLootRuntime(runtime);
    return runtime;
  }

  /**
   * Cache do índice de navegação e das plataformas navegáveis. Reconstrói só
   * quando a referência do layout ou o registro da cena muda.
   *
   * Inclui TODOS os sólidos do layout (degraus/lajes sólidas além das
   * one-way `metal`), combinados com as plataformas one-way registradas na
   * cena; o drop-through continua restrito às one-way (`planDropThrough`).
   */
  private refreshNavigation(): SectorNavigation | null {
    let platformsDirty = false;
    const layout = this.getLayout?.() ?? null;
    if (layout !== this.cachedLayout) {
      this.cachedLayout = layout;
      this.cachedNav = layout ? buildSectorNavigation(layout) : null;
      this.layoutPlatforms = layout
        ? navigablePlatformsFromLayout(layout)
        : [];
      platformsDirty = true;
    }
    const oneWay = getOneWayPlatforms(this.scene);
    if (oneWay !== this.cachedOneWayPlatforms) {
      this.cachedOneWayPlatforms = oneWay;
      const mapped: NavigablePlatform[] = [];
      for (const platform of oneWay) {
        mapped.push({
          left: platform.bounds.left,
          right: platform.bounds.right,
          top: platform.bounds.top,
          bottom: platform.bounds.bottom,
          oneWay: true,
        });
      }
      this.sceneOneWayPlatforms = mapped;
      platformsDirty = true;
    }
    if (platformsDirty) {
      const combined: NavigablePlatform[] = [...this.layoutPlatforms];
      for (const platform of this.sceneOneWayPlatforms) {
        const duplicate = combined.some(
          (existing) =>
            Math.abs(existing.left - platform.left) <= 0.5 &&
            Math.abs(existing.right - platform.right) <= 0.5 &&
            Math.abs(existing.top - platform.top) <= 0.5 &&
            Math.abs(existing.bottom - platform.bottom) <= 0.5,
        );
        if (!duplicate) {
          combined.push(platform);
        }
      }
      this.navigablePlatforms = combined;
    }
    return this.cachedNav;
  }

  private resetLootRuntime(runtime: EnemyRuntime): void {
    runtime.loot = createLootInventory(
      lootCapacityFor(runtime.enemy.archetype),
      runtime.baseWeaponDefId,
    );
    runtime.upgradedWeaponDefId = null;
    runtime.lootTargetId = null;
    runtime.lootDwellMs = 0;
    runtime.lootCooldownUntilMs = 0;
  }

  private cancelBossTelegraph(runtime: EnemyRuntime): void {
    if (!runtime.bossTelegraph) {
      return;
    }
    runtime.bossTelegraph = null;
    this.onBossTelegraph?.(null);
  }

  private createRng(seed: number, salt: number): Rng {
    return mulberry32((seed ^ salt) >>> 0);
  }

  private getTuning(runtime: EnemyRuntime): EnemyAiTuning {
    return ENEMY_AI_TUNING[runtime.enemy.spawn.archetypeId];
  }

  /** Multiplicador de agressão da fase corrente (WP1.2). */
  private aggression(): number {
    return aggressionFactorForPhase(this.dangerPhase);
  }

  private collectCandidates(player: Damageable | null): Damageable[] {
    const seen = new Set<string>();
    const candidates: Damageable[] = [];

    for (const target of this.combat.getTargets()) {
      if (!seen.has(target.id)) {
        seen.add(target.id);
        candidates.push(target);
      }
    }

    if (player && !seen.has(player.id)) {
      candidates.push(player);
    }

    return candidates;
  }

  private updateRuntime(
    runtime: EnemyRuntime,
    candidates: readonly AiTargetCandidate[],
    now: number,
    delta: number,
    lanternOrigin: Vec2 | null,
    nav: SectorNavigation | null,
  ): void {
    const enemy = runtime.enemy;
    const tuning = this.getTuning(runtime);
    const profile = runtime.profile;

    this.releaseExpiredDropThrough(runtime, now);
    this.updateRuntimeRoom(runtime, nav);
    const damage = detectDamageEvent(
      runtime.lastHp,
      enemy.hp,
      enemy.maxHp,
      profile,
    );
    if (damage.damaged) {
      runtime.lastDamageAtMs = now;
    }

    // v0.4/D2: a lanterna é VISÃO do jogador sobre o inimigo, não ruído.
    // Um inimigo hostil iluminado entra em alerta e investiga a origem da luz.
    const lanternLit =
      lanternOrigin !== null &&
      this.factionSystem.isHostile('player', enemy.faction) &&
      isPointVisible(
        lanternOrigin,
        enemy.eye,
        this.lanternCone,
        this.lanternBlockers,
      );
    const reaction = resolveLanternReaction(
      lanternLit,
      enemy.archetype.reactToLight,
    );
    const sawLantern = reaction.alert;
    const observer = {
      id: enemy.id,
      faction: enemy.faction,
      eye: enemy.eye,
      facingDeg: this.resolveFacingDeg(runtime),
      coneDeg: enemy.archetype.sightConeDeg,
      range: detectionRangeForPhase(
        enemy.archetype.sightRange,
        this.dangerPhase,
      ),
      solids: this.solids,
    };

    // Em combate o inimigo gira para o alvo; fora dele, o cone é a frente da
    // patrulha ou a direção do ruído investigado.
    const visible = selectTarget(observer, candidates, {
      ignoreCone: COMBAT_TRACKING_STATES.has(runtime.state),
      isHostile: (source, target) => this.factionSystem.isHostile(source, target),
    });
    const visibleDistance =
      visible !== null
        ? Math.hypot(enemy.eye.x - visible.center.x, enemy.eye.y - visible.center.y)
        : Number.POSITIVE_INFINITY;
    const threatened =
      visible !== null && visibleDistance <= profile.threatenDistancePx;
    const safeToHeal =
      !threatened &&
      (visible === null || visibleDistance >= profile.healSafeDistancePx) &&
      now - runtime.lastDamageAtMs >= HEAL_SAFE_AFTER_DAMAGE_MS;
    const reloading = burstIsReloading(runtime.burst, now);
    const assaultActive =
      runtime.assaultOrder && now < runtime.assaultUntilMs;
    const assaultOrder = assaultActive && visible === null;
    const stateElapsedMs = Math.max(0, now - runtime.stateEnteredAtMs);
    const aimDeg = this.getLanternAimDeg?.();
    const behindTarget =
      visible !== null &&
      typeof aimDeg === 'number' &&
      Number.isFinite(aimDeg) &&
      isBehindTarget(enemy.eye, visible.center, aimDeg, 110);
    const shotsBeforeFlank =
      profile.personality === 'scavenger' || profile.personality === 'corporate'
        ? runtime.shotsFiredInEngage
        : true;
    const canFlank =
      profile.flanks &&
      !assaultActive &&
      shotsBeforeFlank &&
      this.canFlank(runtime, visible?.center ?? runtime.alertPoint, now);
    // Arma o cooldown inicial de flanco antes da FSM rodar quando o inimigo
    // avista o alvo fora de combate (evita flank no 1º frame de visão).
    if (
      visible !== null &&
      !COMBAT_TRACKING_STATES.has(runtime.state) &&
      runtime.flankReadyAtMs <= now
    ) {
      runtime.flankReadyAtMs = now + INITIAL_FLANK_DELAY_MS;
    }
    const flankTarget = runtime.repositionTarget;
    const flankTargetRoom = flankTarget && nav
      ? runtime.repositionRoomId ?? roomIdAtPoint(nav, flankTarget)
      : null;
    const flankSameRoom =
      !nav ||
      !runtime.roomId ||
      !flankTargetRoom ||
      flankTargetRoom === runtime.roomId;
    const flankTargetFeetY = flankTarget
      ? flankTarget.y +
        (runtime.repositionTargetFloorY ? 0 : ENEMY_PHYSICS.height / 2)
      : 0;
    const flankReached =
      runtime.state === 'reposition_flank' &&
      flankTarget !== null &&
      flankSameRoom &&
      Math.hypot(
        flankTarget.x - enemy.x,
        flankTargetFeetY - enemy.y,
      ) <= FLANK_REACHED_DISTANCE_PX;
    if (flankReached) {
      runtime.flankReached = true;
    }

    const previousState = runtime.state;
    const transition = stepTacticalAi({
      state: runtime.state as TacticalAiState,
      alive: enemy.isAlive(),
      profile,
      hasVisibleTarget: visible !== null,
      heardNoise: runtime.heardNoise,
      sawLantern,
      alertRemainingMs: runtime.alertRemainingMs,
      alertDurationMs: tuning.alertDurationMs,
      deltaMs: delta,
      stateElapsedMs,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      healUsed: runtime.healUsed,
      healElapsedMs: runtime.healElapsedMs,
      tookDamage: damage.damaged,
      tookHeavyDamage: damage.heavy,
      reloading,
      threatened,
      safeToHeal,
      canFlank,
      flankReadyAtMs: runtime.flankReadyAtMs,
      nowMs: now,
      navAvailable: nav !== null,
      roomId: runtime.roomId,
      vaultRoomId: nav?.vaultRoomId ?? null,
      behindTarget,
      assaultOrder,
      // A FSM desconta `delta` internamente: passar o restante no início do
      // tick evita expirar a ordem um tick antes dos 45 s.
      assaultRemainingMs: Math.max(
        0,
        runtime.assaultUntilMs - now + delta,
      ),
      flankReached: runtime.flankReached || flankReached,
      retreatCooldownUntilMs: runtime.retreatCooldownUntilMs,
    });

    const heardNoiseThisTick = runtime.heardNoise;
    if (
      sawLantern &&
      transition.state === 'investigate' &&
      !heardNoiseThisTick &&
      lanternOrigin
    ) {
      if (profile.stealthAmbush) {
        const ambush = stalkerAmbushPoint(
          { x: lanternOrigin.x, y: lanternOrigin.y },
          typeof aimDeg === 'number' && Number.isFinite(aimDeg)
            ? aimDeg
            : this.lanternCone.angleDeg,
          96,
        );
        this.setAlertPoint(runtime, ambush.x, ambush.y);
      } else {
        // Reutiliza o objeto quando possível: nenhuma alocação por frame.
        this.setAlertPoint(runtime, lanternOrigin.x, lanternOrigin.y);
      }
    }
    runtime.heardNoise = false;

    if (transition.lostTarget) {
      const lastKnown = runtime.target?.center ?? runtime.lastKnownTarget;
      if (lastKnown) {
        this.setAlertPoint(runtime, lastKnown.x, lastKnown.y);
      }
      runtime.target = null;
    }

    let nextState: TacticalAiState = transition.state;
    if (nextState === 'reposition_flank' && previousState !== 'reposition_flank') {
      const anchor = visible?.center ?? runtime.alertPoint ?? runtime.lastKnownTarget;
      if (!this.beginFlank(runtime, anchor, nav, now)) {
        nextState = 'engage';
      }
    }

    if (transition.startHeal) {
      runtime.healUsed = true;
      runtime.healElapsedMs = 0;
    } else if (transition.finishHeal) {
      const amount = healAmountFor(enemy.maxHp, profile);
      if (amount > 0) {
        enemy.heal(amount);
      }
      runtime.healElapsedMs = 0;
    } else if (transition.cancelHeal) {
      runtime.healElapsedMs = 0;
    } else if (nextState === 'heal' && previousState === 'heal') {
      runtime.healElapsedMs += delta;
    }

    if (nextState !== previousState) {
      runtime.stateEnteredAtMs = now;
      if (nextState === 'engage') {
        runtime.burst = createBurstState(
          now,
          enemyWeaponStats(runtime.upgradedWeaponDefId)?.burst ??
            enemy.archetype.burst,
        );
        runtime.shotsFiredInEngage = false;
      }
      if (previousState === 'reposition_flank') {
        runtime.flankReadyAtMs = now + profile.flankCooldownMs;
      } else if (nextState === 'engage') {
        runtime.flankReadyAtMs = Math.max(
          runtime.flankReadyAtMs,
          now + INITIAL_FLANK_DELAY_MS,
        );
      }
      if (nextState === 'retreat_cover') {
        const threatPoint =
          visible?.center ?? runtime.alertPoint ?? runtime.lastKnownTarget;
        this.beginRetreat(runtime, threatPoint, nav, now, tuning);
      }
      if (nextState === 'roam') {
        runtime.roamTargetRoomId = null;
        runtime.roamDwellUntilMs = now;
      }
      if (nextState !== 'engage' && nextState !== 'reposition_flank') {
        this.cancelBossTelegraph(runtime);
        runtime.assaultOrder = false;
      }
      if (nextState !== 'retreat_cover') {
        runtime.coverPoint = null;
        runtime.fleeRoomId = null;
      }
      enemy.setAiState(nextState);
    }

    runtime.state = nextState;
    runtime.alertRemainingMs = transition.alertRemainingMs;

    const tracksTarget = COMBAT_TRACKING_STATES.has(nextState);
    if (visible && tracksTarget) {
      runtime.target = visible;
      const center = visible.center;
      runtime.lastKnownTarget = this.setPoint(
        runtime.lastKnownTarget,
        center.x,
        center.y,
      );
      this.setAlertPoint(runtime, center.x, center.y);
      // A ordem de assalto NÃO é cancelada só por ver o alvo (L1093–1096
      // antigo): o inimigo mantém o impulso/multiplicador até chegar ao ponto
      // objetivo ou até a FSM sair de engage/reposition_flank.
    } else if (!tracksTarget) {
      runtime.target = null;
    }

    if (nextState === 'patrol' || nextState === 'roam') {
      runtime.alertPoint = null;
      runtime.lastKnownTarget = null;
    }

    if (enemy.archetype.behavior === 'boss') {
      if ((nextState !== 'patrol' && nextState !== 'roam') || enemy.hp < enemy.maxHp) {
        runtime.bossEngaged = true;
      }
    }

    if (nextState === 'engage' || nextState === 'investigate') {
      this.maybeEmitRadio(
        runtime,
        nextState,
        now,
        tuning,
        runtime.alertPoint ?? runtime.lastKnownTarget,
        nav,
      );
    }

    switch (nextState) {
      case 'roam':
        this.patrolOrLoot(runtime, tuning, now, delta, () =>
          this.roamStep(runtime, tuning, now, nav),
        );
        break;
      case 'patrol':
        this.patrolOrLoot(runtime, tuning, now, delta, () =>
          this.patrol(runtime, nav),
        );
        break;
      case 'investigate':
        this.investigate(runtime, tuning, reaction.speedFactor, now, nav);
        break;
      case 'engage':
        this.combatStep(runtime, tuning, now, delta, reaction.speedFactor, nav);
        break;
      case 'reposition_flank':
        this.flankStep(runtime, tuning, now, reaction.speedFactor, nav);
        break;
      case 'retreat_cover':
        this.retreatStep(runtime, tuning, now, reaction.speedFactor, nav);
        break;
      case 'heal':
        enemy.arcadeBody.setVelocityX(0);
        break;
      default:
        break;
    }

    runtime.lastHp = enemy.hp;
    enemy.updateVisual(delta);
  }

  private resolveFacingDeg(runtime: EnemyRuntime): number {
    const enemy = runtime.enemy;

    if (COMBAT_TRACKING_STATES.has(runtime.state) && runtime.target) {
      return aimAngleDeg(enemy.eye, runtime.target.center);
    }

    if (runtime.alertPoint) {
      return aimAngleDeg(enemy.eye, runtime.alertPoint);
    }

    return runtime.patrolDirection === 1 ? 0 : 180;
  }

  private patrol(runtime: EnemyRuntime, nav: SectorNavigation | null = null): void {
    const enemy = runtime.enemy;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      runtime.patrolDirection,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );
    let bounds = {
      minX: enemy.spawn.patrolMinX,
      maxX: enemy.spawn.patrolMaxX,
    };
    if (nav && nav.vaultRoomId !== null && runtime.roomId === nav.vaultRoomId) {
      const room = sectorRoomById(nav, runtime.roomId);
      if (room) {
        const margin = ENEMY_PHYSICS.width / 2 + 12;
        bounds = {
          minX: room.bounds.x + margin,
          maxX: room.bounds.x + room.bounds.width - margin,
        };
      }
    }
    const direction = resolvePatrolDirection(
      runtime.patrolDirection,
      enemy.x,
      bounds,
      probe,
    );

    runtime.patrolDirection = direction;
    enemy.setFacing(direction);
    enemy.setAimAngle(direction === 1 ? 0 : 180);
    enemy.arcadeBody.setVelocityX(
      direction * enemy.archetype.speed * this.aggression(),
    );
  }

  /**
   * WP2.2: patrulha/roam + looting autônomo fora de combate. Facções humanas
   * (scavenger/corporate) investigam containers e pickups próximos, fazem
   * dwell e coletam respeitando a capacidade; mutantes e o chefe não saqueiam.
   */
  private patrolOrLoot(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    delta: number,
    fallback: () => void,
  ): void {
    const enemy = runtime.enemy;
    const world = this.lootWorld;
    const canLoot =
      world !== null &&
      enemy.archetype.faction !== 'mutant' &&
      enemy.archetype.behavior !== 'boss' &&
      remainingLootCapacity(runtime.loot) > 0;

    if (!canLoot || !world) {
      runtime.lootTargetId = null;
      runtime.lootDwellMs = 0;
      fallback();
      return;
    }

    if (runtime.lootTargetId === null) {
      if (now < runtime.lootCooldownUntilMs) {
        fallback();
        return;
      }
      const sources = world.getSources();
      const chosen = selectLootTarget(
        { x: enemy.x, y: enemy.y },
        sources,
        {
          canReach: (source) => this.canReachLootSource(enemy, source),
        },
      );
      if (!chosen) {
        fallback();
        return;
      }
      runtime.lootTargetId = chosen.id;
      runtime.lootDwellMs = 0;
    }

    const sources = world.getSources();
    const source = sources.find(
      (candidate) =>
        candidate.id === runtime.lootTargetId && candidate.available !== false,
    );
    if (!source) {
      runtime.lootTargetId = null;
      runtime.lootDwellMs = 0;
      fallback();
      return;
    }

    const dx = source.x - enemy.x;
    const inReachX = Math.abs(dx) <= ENEMY_LOOT_TUNING.reachPx;
    const inReachY =
      Math.abs(source.y - enemy.y) <= ENEMY_LOOT_TUNING.maxVerticalDeltaPx;
    enemy.setAimTarget({ x: source.x, y: source.y });

    if (!inReachX) {
      const direction: Facing = dx >= 0 ? 1 : -1;
      const probe = probePatrolTerrain(
        { x: enemy.x, y: enemy.y },
        direction,
        this.solids,
        { halfWidth: ENEMY_PHYSICS.width / 2 },
      );
      if (probe.wallAhead || !probe.groundAhead) {
        runtime.lootTargetId = null;
        runtime.lootDwellMs = 0;
        runtime.lootCooldownUntilMs = now + ENEMY_LOOT_TUNING.retryCooldownMs;
        enemy.arcadeBody.setVelocityX(0);
        return;
      }
      enemy.setFacing(direction);
      enemy.arcadeBody.setVelocityX(
        direction *
          enemy.archetype.speed *
          tuning.approachSpeedFactor *
          0.85 *
          this.aggression(),
      );
      runtime.lootDwellMs = 0;
      return;
    }

    enemy.arcadeBody.setVelocityX(0);
    enemy.setFacing(dx >= 0 ? 1 : -1);

    const dwell = stepLootDwell(
      runtime.lootDwellMs,
      delta,
      ENEMY_LOOT_TUNING.dwellMs,
      inReachX && inReachY,
    );
    runtime.lootDwellMs = dwell.elapsedMs;
    if (!dwell.completed) {
      return;
    }

    const capacity = remainingLootCapacity(runtime.loot);
    if (capacity <= 0) {
      runtime.lootTargetId = null;
      runtime.lootDwellMs = 0;
      return;
    }

    let taken: readonly LootRoll[] = [];
    let containerRemaining = 0;
    if (source.kind === 'container') {
      const result = world.takeContainerLoot(source.id, capacity);
      taken = result.taken;
      containerRemaining = result.remaining;
    } else {
      const roll = world.takePickupLoot(source.id);
      if (roll) {
        taken = [roll];
      }
    }

    if (taken.length > 0) {
      const collected = collectLoot(runtime.loot, taken);
      runtime.loot = collected.inventory;
      if (collected.upgradedWeapon) {
        runtime.upgradedWeaponDefId = collected.upgradedWeapon;
        enemy.setEquippedWeapon(collected.upgradedWeapon);
        runtime.burst = createBurstState(
          now,
          enemyWeaponStats(collected.upgradedWeapon)?.burst ??
            enemy.archetype.burst,
        );
      }
      enemy.setCarriedLoot(
        dropLootFromInventory(runtime.loot, runtime.baseWeaponDefId),
      );
    }

    runtime.lootDwellMs = 0;
    // Se o container ainda tem itens e há espaço, reassume no próximo tick;
    // se vazio/full/corpo saqueado, a fonte some e volta a patrulhar.
    if (
      source.kind === 'container' &&
      containerRemaining > 0 &&
      remainingLootCapacity(runtime.loot) > 0
    ) {
      return;
    }
    runtime.lootTargetId = null;
  }

  private canReachLootSource(
    enemy: Enemy,
    source: AiLootSource,
  ): boolean {
    if (
      Math.abs(source.y - enemy.y) > ENEMY_LOOT_TUNING.maxVerticalDeltaPx
    ) {
      return false;
    }
    const dx = source.x - enemy.x;
    if (Math.abs(dx) <= ENEMY_LOOT_TUNING.reachPx) {
      return true;
    }
    const direction: Facing = dx >= 0 ? 1 : -1;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      direction,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );
    return !probe.wallAhead && probe.groundAhead;
  }

  /* ---------------------------------------------------------------------- */
  /* WP4.10 — navegação tática, cobertura, cura, rádio e flanco              */
  /* ---------------------------------------------------------------------- */

  private updateRuntimeRoom(
    runtime: EnemyRuntime,
    nav: SectorNavigation | null,
  ): void {
    if (!nav) {
      runtime.roomId = null;
      return;
    }
    const roomId = roomIdAtPoint(nav, {
      x: runtime.enemy.x,
      y: runtime.enemy.y,
    });
    if (roomId !== null) {
      runtime.roomId = roomId;
    }
  }

  private isAssaulting(runtime: EnemyRuntime, now: number): boolean {
    return runtime.assaultOrder && now < runtime.assaultUntilMs;
  }

  private assaultSpeedFactor(runtime: EnemyRuntime, now: number): number {
    return this.isAssaulting(runtime, now) ? ASSAULT_SPEED_MULTIPLIER : 1;
  }

  /** Perfis sem traversal vertical (heavy/boss) ganham pulo na ordem de assalto. */
  private canTraverseVertically(runtime: EnemyRuntime, now: number): boolean {
    return runtime.profile.verticalTraversal || this.isAssaulting(runtime, now);
  }

  private isGrounded(runtime: EnemyRuntime): boolean {
    const body = runtime.enemy.arcadeBody;
    return body.blocked.down || body.touching.down;
  }

  private enemyFeetY(runtime: EnemyRuntime): number {
    const enemy = runtime.enemy;
    const bottom = enemy.arcadeBody.bottom;
    return Number.isFinite(bottom) ? bottom : enemy.y;
  }

  private releaseDropThrough(runtime: EnemyRuntime): void {
    if (!runtime.dropPlatform) {
      return;
    }
    runtime.dropPlatform.setTopCollision(true);
    runtime.dropPlatform = null;
    runtime.dropUntilMs = 0;
  }

  private releaseExpiredDropThrough(runtime: EnemyRuntime, now: number): void {
    if (runtime.dropPlatform && now >= runtime.dropUntilMs) {
      this.releaseDropThrough(runtime);
    }
  }

  private canFlank(
    runtime: EnemyRuntime,
    targetPoint: Vec2 | null,
    now: number,
  ): boolean {
    const nav = this.cachedNav;
    if (nav && runtime.roomId) {
      const room = nav.roomById.get(runtime.roomId);
      if (room && room.neighbors.length > 0) {
        return true;
      }
    }
    if (!this.canTraverseVertically(runtime, now) || this.navigablePlatforms.length === 0) {
      return false;
    }
    const enemy = runtime.enemy;
    for (const platform of this.navigablePlatforms) {
      const vertical = Math.abs(platform.top - enemy.y);
      if (vertical < 24) {
        continue;
      }
      if (platform.top < enemy.y && enemy.y - platform.top > TACTICAL_JUMP.maxHeightPx) {
        continue;
      }
      if (
        platform.right < enemy.x - TACTICAL_JUMP.horizontalReachPx ||
        platform.left > enemy.x + TACTICAL_JUMP.horizontalReachPx
      ) {
        continue;
      }
      if (
        targetPoint &&
        Math.abs(platform.top - targetPoint.y) > 240 &&
        vertical > 96
      ) {
        continue;
      }
      return true;
    }
    return false;
  }

  private tryJump(
    runtime: EnemyRuntime,
    target: Vec2,
    direction: Facing,
    wallAhead: boolean,
    now: number,
  ): JumpPlan | null {
    if (!this.canTraverseVertically(runtime, now)) {
      return null;
    }
    if (now < runtime.jumpCooldownUntilMs) {
      return null;
    }
    if (this.navigablePlatforms.length === 0 || !this.isGrounded(runtime)) {
      return null;
    }
    const enemy = runtime.enemy;
    const plan = planJumpToPlatform({
      feet: { x: enemy.x, y: enemy.y },
      grounded: true,
      bodyHalfWidth: ENEMY_PHYSICS.width / 2,
      target,
      direction,
      wallAhead,
      platforms: this.navigablePlatforms,
    });
    if (!plan.shouldJump) {
      return null;
    }
    enemy.arcadeBody.setVelocityY(plan.velocityY);
    runtime.jumpCooldownUntilMs = now + TACTICAL_JUMP.jumpCooldownMs;
    return plan;
  }

  private tryDropThrough(
    runtime: EnemyRuntime,
    target: Vec2,
    now: number,
  ): boolean {
    if (!this.canTraverseVertically(runtime, now)) {
      return false;
    }
    if (runtime.dropPlatform || now < runtime.dropCooldownUntilMs) {
      return false;
    }
    if (!this.isGrounded(runtime)) {
      return false;
    }
    const scenePlatforms = getOneWayPlatforms(this.scene);
    if (scenePlatforms.length === 0) {
      return false;
    }
    const enemy = runtime.enemy;
    const feetY = this.enemyFeetY(runtime);
    const plan = planDropThrough({
      feet: { x: enemy.x, y: feetY },
      bodyHalfWidth: ENEMY_PHYSICS.width / 2,
      grounded: true,
      target,
      platforms: this.navigablePlatforms,
    });
    if (!plan.shouldDrop) {
      return false;
    }
    const platform = findPlatformUnderFeet(
      scenePlatforms,
      enemy.x,
      feetY,
      ENEMY_PHYSICS.width / 2,
      6,
    );
    if (!platform) {
      return false;
    }
    if (runtime.dropPlatform && runtime.dropPlatform !== platform) {
      this.releaseDropThrough(runtime);
    }
    runtime.dropPlatform = platform;
    runtime.dropUntilMs = now + DROP_THROUGH_MS;
    runtime.dropCooldownUntilMs = now + TACTICAL_JUMP.dropCooldownMs;
    platform.setTopCollision(false);
    enemy.arcadeBody.setVelocityY(plan.velocityY);
    return true;
  }

  /**
   * Move em direção a um ponto usando sonda de terreno + pulo em plataforma
   * one-way + drop-through.
   *
   * Convenção de coordenadas: por padrão `target.y` é o CENTRO do corpo
   * (mesmo referencial de `AiTargetCandidate.center`), então somamos
   * `height / 2` para chegar aos pés. Pontos já no nível do piso — transição
   * de sala, porta, cobertura e alvos `floor` de flanco — passam
   * `targetYMode: 'floor'` e NÃO recebem o offset vertical (antes o
   * `+halfHeight` fazia o inimigo achar que o alvo estava meio corpo abaixo e
   * disparava drop-through/pulo indevidos na soleira).
   */
  private moveToward(
    runtime: EnemyRuntime,
    target: Vec2,
    speed: number,
    now: number,
    options: {
      readonly stopDistancePx?: number;
      readonly allowJump?: boolean;
      readonly allowDrop?: boolean;
      readonly targetYMode?: 'center' | 'floor';
    } = {},
  ): void {
    const enemy = runtime.enemy;
    const body = enemy.arcadeBody;
    if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) {
      if (this.isGrounded(runtime)) {
        body.setVelocityX(0);
      }
      return;
    }
    const effectiveSpeed = Math.max(0, speed) * this.assaultSpeedFactor(runtime, now);
    const halfHeight = ENEMY_PHYSICS.height / 2;
    const targetFeetY =
      target.y + (options.targetYMode === 'floor' ? 0 : halfHeight);
    const dx = target.x - enemy.x;
    const dy = targetFeetY - enemy.y;
    const stop = Math.max(0, options.stopDistancePx ?? 0);
    const direction: Facing =
      Math.abs(dx) > 2 ? (dx > 0 ? 1 : -1) : enemy.facing;
    const grounded = this.isGrounded(runtime);

    if (!grounded) {
      // No ar: preserva o impulso horizontal do pulo, com leve controle
      // aéreo em direção ao alvo, até aterrissar. Nunca zera a velocidade por
      // causa da sonda de terreno (`!probe.groundAhead`), que antes congelava
      // o inimigo no meio do voo.
      const currentVx = Number.isFinite(body.velocity.x) ? body.velocity.x : 0;
      let nextVx = currentVx;
      if (Math.abs(dx) > 4 && effectiveSpeed > 0) {
        const control = effectiveSpeed * 0.15;
        const limit = Math.max(effectiveSpeed, Math.abs(currentVx));
        nextVx = Math.max(
          -limit,
          Math.min(limit, currentVx + direction * control),
        );
      }
      if (nextVx > 0.01 || nextVx < -0.01) {
        enemy.setFacing(nextVx > 0 ? 1 : -1);
      } else if (Math.abs(dx) > 2) {
        enemy.setFacing(direction);
      }
      body.setVelocityX(nextVx);
      return;
    }

    if (Math.abs(dx) <= stop && Math.abs(dy) <= 50) {
      body.setVelocityX(0);
      return;
    }
    const verticalAllowed = this.canTraverseVertically(runtime, now);
    const allowJump =
      options.allowJump !== false && verticalAllowed;
    const allowDrop =
      options.allowDrop !== false && verticalAllowed;

    if (allowDrop && dy > TACTICAL_JUMP.dropBelowDeltaPx) {
      const planTarget: Vec2 = { x: target.x, y: targetFeetY };
      if (this.tryDropThrough(runtime, planTarget, now)) {
        enemy.setFacing(direction);
        if (Math.abs(dx) > 4) {
          body.setVelocityX(direction * effectiveSpeed * 0.5);
        }
        return;
      }
    }

    const directionForProbe: Facing =
      Math.abs(dx) > 2 ? direction : enemy.facing;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      directionForProbe,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );

    if (allowJump && (probe.wallAhead || dy < -24)) {
      const planTarget: Vec2 = { x: target.x, y: targetFeetY };
      const plan = this.tryJump(
        runtime,
        planTarget,
        directionForProbe,
        probe.wallAhead || dy < -24,
        now,
      );
      if (plan) {
        const jumpDir: Facing =
          plan.horizontalDirection !== 0
            ? plan.horizontalDirection
            : Math.abs(dx) > 4
              ? direction
              : enemy.facing;
        enemy.setFacing(jumpDir);
        enemy.setAimAngle(jumpDir === 1 ? 0 : 180);
        body.setVelocityX(
          Math.abs(dx) > 4 || plan.horizontalDirection !== 0
            ? jumpDir * effectiveSpeed * 0.9
            : 0,
        );
        return;
      }
    }

    if (probe.wallAhead || !probe.groundAhead) {
      // Perseguição vertical: deixar cair da borda quando o alvo está abaixo.
      if (!probe.groundAhead && !probe.wallAhead && dy > 16) {
        enemy.setFacing(direction);
        body.setVelocityX(direction * effectiveSpeed);
        return;
      }
      body.setVelocityX(0);
      return;
    }

    enemy.setFacing(direction);
    body.setVelocityX(direction * effectiveSpeed);
  }

  private patrolWithinRoom(
    runtime: EnemyRuntime,
    room: { readonly bounds: SectorRoom['bounds'] },
  ): void {
    const enemy = runtime.enemy;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      runtime.patrolDirection,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );
    const margin = ENEMY_PHYSICS.width / 2 + 12;
    const direction = resolvePatrolDirection(
      runtime.patrolDirection,
      enemy.x,
      {
        minX: room.bounds.x + margin,
        maxX: room.bounds.x + room.bounds.width - margin,
      },
      probe,
    );
    runtime.patrolDirection = direction;
    enemy.setFacing(direction);
    enemy.setAimAngle(direction === 1 ? 0 : 180);
    enemy.arcadeBody.setVelocityX(
      direction * enemy.archetype.speed * 0.8 * this.aggression(),
    );
  }

  private roamStep(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    nav: SectorNavigation | null,
  ): void {
    if (!nav || !runtime.roomId) {
      this.patrol(runtime, nav);
      return;
    }
    const enemy = runtime.enemy;
    const currentRoomId =
      roomIdAtPoint(nav, { x: enemy.x, y: enemy.y }) ?? runtime.roomId;
    if (currentRoomId !== runtime.roomId) {
      runtime.roomId = currentRoomId;
    }
    const room = nav.roomById.get(currentRoomId);
    if (!room) {
      this.patrol(runtime, nav);
      return;
    }

    if (runtime.roamTargetRoomId === currentRoomId) {
      runtime.roamTargetRoomId = null;
      runtime.roamDwellUntilMs = now + runtime.profile.roamDwellMs;
    }

    if (runtime.roamTargetRoomId && runtime.roamTargetRoomId !== currentRoomId) {
      const point = roomTransitionPoint(
        nav,
        currentRoomId,
        runtime.roamTargetRoomId,
        { x: enemy.x, y: enemy.y },
      );
      if (point) {
        const speed =
          enemy.archetype.speed *
          tuning.alertSpeedFactor *
          0.85 *
          this.aggression();
        this.moveToward(runtime, point, speed, now, {
          stopDistancePx: 6,
          allowJump: true,
          allowDrop: true,
          targetYMode: 'floor',
        });
        return;
      }
      runtime.roamTargetRoomId = null;
    }

    if (now < runtime.roamDwellUntilMs) {
      this.patrolWithinRoom(runtime, room);
      return;
    }

    const memory: string[] = [];
    if (runtime.lastRoamRoomId) {
      memory.push(runtime.lastRoamRoomId);
    }
    if (runtime.previousRoamRoomId) {
      memory.push(runtime.previousRoamRoomId);
    }
    const next = pickRoamRoom(nav, currentRoomId, runtime.roamRng, {
      recentRoomIds: memory,
      avoidVault: true,
    });
    if (!next) {
      this.patrol(runtime, nav);
      return;
    }
    runtime.previousRoamRoomId = runtime.lastRoamRoomId;
    runtime.lastRoamRoomId = currentRoomId;
    runtime.roamTargetRoomId = next;
    const point = roomTransitionPoint(nav, currentRoomId, next, {
      x: enemy.x,
      y: enemy.y,
    });
    if (point) {
      const speed =
        enemy.archetype.speed *
        tuning.alertSpeedFactor *
        0.85 *
        this.aggression();
      this.moveToward(runtime, point, speed, now, {
        stopDistancePx: 6,
        allowJump: true,
        allowDrop: true,
        targetYMode: 'floor',
      });
    } else {
      enemy.arcadeBody.setVelocityX(0);
    }
  }

  private beginFlank(
    runtime: EnemyRuntime,
    anchor: Vec2 | null,
    nav: SectorNavigation | null,
    now: number,
  ): boolean {
    const enemy = runtime.enemy;
    if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) {
      return false;
    }
    const recent: string[] = [];
    if (runtime.lastRoamRoomId) {
      recent.push(runtime.lastRoamRoomId);
    }
    if (runtime.previousRoamRoomId) {
      recent.push(runtime.previousRoamRoomId);
    }
    const plan = planFlank({
      self: { x: enemy.x, y: enemy.y },
      target: anchor,
      facing: enemy.facing,
      nav,
      currentRoomId: runtime.roomId,
      platforms: this.navigablePlatforms,
      bodyHalfWidth: ENEMY_PHYSICS.width / 2,
      rng: runtime.roamRng,
      recentRoomIds: recent,
      maxJumpHeightPx: TACTICAL_JUMP.maxHeightPx,
    });
    if (!plan) {
      return false;
    }
    runtime.repositionTarget = {
      x: plan.targetPoint.x,
      y: plan.targetPoint.y,
    };
    // `platform`/`room` apontam para topo de plataforma ou ponto de transição
    // (piso); `side` herda o âncora do alvo (centro do corpo).
    runtime.repositionTargetFloorY = plan.kind !== 'side';
    runtime.repositionRoomId = plan.roomId;
    runtime.flankReached = false;
    runtime.flankReadyAtMs = now + runtime.profile.flankCooldownMs;
    return true;
  }

  private flankStep(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    speedFactor: number,
    nav: SectorNavigation | null,
  ): void {
    const enemy = runtime.enemy;
    const target = runtime.repositionTarget;
    if (!target) {
      enemy.arcadeBody.setVelocityX(0);
      runtime.flankReached = true;
      return;
    }
    if (runtime.target && runtime.target.alive) {
      enemy.setAimTarget(runtime.target.center);
    } else if (runtime.alertPoint) {
      enemy.setAimTarget(runtime.alertPoint);
    }
    const assaulting = this.isAssaulting(runtime, now);
    const speed =
      enemy.archetype.speed *
      (assaulting ? 1 : tuning.approachSpeedFactor) *
      1.05 *
      speedFactor *
      this.aggression();
    const verticalTraversal = this.canTraverseVertically(runtime, now);

    // Navegação entre salas: se o alvo do flanco está em outra sala, cruza as
    // portas pelo grafo (`nextRoomToward` + `roomTransitionPoint`) até entrar
    // na sala destino; só então considera chegada/`flankReached`.
    const targetRoomId = nav
      ? runtime.repositionRoomId ?? roomIdAtPoint(nav, target)
      : null;
    const inTargetRoom =
      !nav ||
      !runtime.roomId ||
      !targetRoomId ||
      targetRoomId === runtime.roomId;
    if (!inTargetRoom && nav && runtime.roomId && targetRoomId) {
      const next = nextRoomToward(nav, runtime.roomId, targetRoomId);
      if (next) {
        const transition = roomTransitionPoint(
          nav,
          runtime.roomId,
          next,
          { x: enemy.x, y: enemy.y },
        );
        if (transition) {
          runtime.flankReached = false;
          this.moveToward(runtime, transition, speed, now, {
            allowJump: verticalTraversal,
            allowDrop: verticalTraversal,
            targetYMode: 'floor',
          });
          return;
        }
      }
    }

    const targetFeetY =
      target.y +
      (runtime.repositionTargetFloorY ? 0 : ENEMY_PHYSICS.height / 2);
    const distance = Math.hypot(target.x - enemy.x, targetFeetY - enemy.y);
    if (inTargetRoom && distance <= FLANK_REACHED_DISTANCE_PX) {
      runtime.flankReached = true;
      enemy.arcadeBody.setVelocityX(0);
      return;
    }
    this.moveToward(runtime, target, speed, now, {
      allowJump: verticalTraversal,
      allowDrop: verticalTraversal,
      targetYMode: runtime.repositionTargetFloorY ? 'floor' : 'center',
    });
  }

  private preferredEscortRooms(runtime: EnemyRuntime): Set<string> {
    const result = new Set<string>();
    const enemy = runtime.enemy;
    for (const other of this.runtimes) {
      if (other === runtime || !other.enemy.isAlive()) {
        continue;
      }
      if (other.enemy.faction !== enemy.faction) {
        continue;
      }
      if (
        other.enemy.archetype.id !== 'corporate' &&
        other.enemy.archetype.id !== 'heavy'
      ) {
        continue;
      }
      if (other.roomId) {
        result.add(other.roomId);
      }
    }
    return result;
  }

  private beginRetreat(
    runtime: EnemyRuntime,
    threat: Vec2 | null,
    nav: SectorNavigation | null,
    now: number,
    tuning?: EnemyAiTuning,
  ): void {
    const enemy = runtime.enemy;
    const profile = runtime.profile;
    const threatFinite =
      threat !== null && Number.isFinite(threat.x) && Number.isFinite(threat.y);
    const threatPoint = threatFinite ? threat : null;
    const room =
      nav && runtime.roomId ? sectorRoomById(nav, runtime.roomId) : null;
    runtime.coverPoint = findCoverPoint({
      self: { x: enemy.x, y: enemy.y },
      threat: threatPoint,
      room,
      bodyHalfWidth: ENEMY_PHYSICS.width / 2,
      bodyHeight: ENEMY_PHYSICS.height,
    });
    runtime.retreatUntilMs = now + profile.retreatDurationMs;
    const retreatCooldownMs =
      profile.retreatCooldownMs ?? tuning?.retreatCooldownMs ?? DEFAULT_RETREAT_COOLDOWN_MS;
    runtime.retreatCooldownUntilMs =
      now + Math.max(0, retreatCooldownMs);

    if (profile.fleeToAllies && nav && runtime.roomId) {
      const prefer = this.preferredEscortRooms(runtime);
      const recent: string[] = [];
      if (runtime.lastRoamRoomId) {
        recent.push(runtime.lastRoamRoomId);
      }
      if (runtime.previousRoamRoomId) {
        recent.push(runtime.previousRoamRoomId);
      }
      runtime.fleeRoomId =
        pickFleeRoom(nav, runtime.roomId, threatPoint, {
          recentRoomIds: recent,
          preferRoomIds: prefer,
        }) ??
        pickFleeRoom(nav, runtime.roomId, threatPoint, {
          preferRoomIds: prefer,
        });
    } else {
      runtime.fleeRoomId = null;
    }
  }

  private retreatStep(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    speedFactor: number,
    nav: SectorNavigation | null,
  ): void {
    const enemy = runtime.enemy;
    const profile = runtime.profile;
    const threat =
      runtime.target?.center ?? runtime.alertPoint ?? runtime.lastKnownTarget;
    const threatPoint =
      threat && Number.isFinite(threat.x) && Number.isFinite(threat.y)
        ? threat
        : null;

    if (profile.fleeToAllies && nav && runtime.roomId) {
      if (runtime.roomId === runtime.fleeRoomId) {
        const prefer = this.preferredEscortRooms(runtime);
        runtime.fleeRoomId = pickFleeRoom(nav, runtime.roomId, threatPoint, {
          preferRoomIds: prefer,
        });
      }
      if (runtime.fleeRoomId && runtime.fleeRoomId !== runtime.roomId) {
        const point = roomTransitionPoint(
          nav,
          runtime.roomId,
          runtime.fleeRoomId,
          { x: enemy.x, y: enemy.y },
        );
        if (point) {
          const speed =
            enemy.archetype.speed *
            1.15 *
            speedFactor *
            this.aggression();
          this.moveToward(runtime, point, speed, now, {
            stopDistancePx: 8,
            allowJump: profile.verticalTraversal,
            allowDrop: profile.verticalTraversal,
            targetYMode: 'floor',
          });
          if (threatPoint) {
            enemy.setAimTarget(threatPoint);
          }
          return;
        }
      }
    }

    if (runtime.coverPoint) {
      const speed =
        enemy.archetype.speed *
        tuning.approachSpeedFactor *
        0.95 *
        speedFactor *
        this.aggression();
      this.moveToward(runtime, runtime.coverPoint, speed, now, {
        stopDistancePx: 14,
        allowJump: profile.verticalTraversal,
        allowDrop: profile.verticalTraversal,
        targetYMode: 'floor',
      });
      if (threatPoint) {
        enemy.setAimTarget(threatPoint);
      }
      return;
    }

    if (threatPoint) {
      const direction = enemy.x >= threatPoint.x ? 1 : -1;
      const away: Vec2 = {
        x: enemy.x + direction * 120,
        y: enemy.y - ENEMY_PHYSICS.height / 2,
      };
      const speed =
        enemy.archetype.speed *
        1.05 *
        speedFactor *
        this.aggression();
      this.moveToward(runtime, away, speed, now, {
        allowJump: profile.verticalTraversal,
        allowDrop: profile.verticalTraversal,
      });
      enemy.setAimTarget(threatPoint);
      return;
    }

    enemy.arcadeBody.setVelocityX(0);
  }

  private maybeEmitRadio(
    runtime: EnemyRuntime,
    state: TacticalAiState,
    now: number,
    tuning: EnemyAiTuning,
    sourcePoint: Vec2 | null,
    nav: SectorNavigation | null,
  ): void {
    if (!nav || !runtime.profile.radioEnabled) {
      return;
    }
    if (now < runtime.radioCooldownUntilMs) {
      return;
    }
    const enemy = runtime.enemy;
    const decision: RadioDecision | null = resolveRadioAlert({
      enemyId: enemy.id,
      faction: enemy.faction,
      profile: runtime.profile,
      state,
      roomId: runtime.roomId,
      x: enemy.x,
      y: enemy.y,
      sourcePoint,
      nav,
      nowMs: now,
      cooldownUntilMs: runtime.radioCooldownUntilMs,
      alertDurationMs: tuning.alertDurationMs,
    });
    if (!decision) {
      return;
    }
    runtime.radioCooldownUntilMs = decision.cooldownUntilMs;
    const event = decision.event;
    this.onRadioAlert?.(event);

    const targetRooms = new Set(decision.targetRoomIds);
    for (const ally of this.runtimes) {
      if (ally === runtime || !ally.enemy.isAlive()) {
        continue;
      }
      if (ally.enemy.faction !== enemy.faction) {
        continue;
      }
      if (this.factionSystem.isHostile(enemy.faction, ally.enemy.faction)) {
        continue;
      }
      const allyRoom =
        ally.roomId ??
        roomIdAtPoint(nav, { x: ally.enemy.x, y: ally.enemy.y });
      if (!allyRoom || !targetRooms.has(allyRoom)) {
        continue;
      }
      // Throttle em cascata: quem foi chamado por rádio não retransmite no
      // mesmo instante (evita spam em cadeia entre salas adjacentes).
      ally.radioCooldownUntilMs = Math.max(
        ally.radioCooldownUntilMs,
        now + ally.profile.radioCooldownMs,
      );
      if (
        ally.state === 'engage' ||
        ally.state === 'reposition_flank' ||
        ally.state === 'dead'
      ) {
        this.setAlertPoint(ally, event.sourceX, event.sourceY);
        ally.lastKnownTarget = this.setPoint(
          ally.lastKnownTarget,
          event.sourceX,
          event.sourceY,
        );
        if (ally.state !== 'dead') {
          ally.alertRemainingMs = decision.alertDurationMs;
        }
        continue;
      }
      ally.healElapsedMs = 0;
      ally.state = 'investigate';
      ally.stateEnteredAtMs = now;
      ally.target = null;
      ally.alertRemainingMs = decision.alertDurationMs;
      this.setAlertPoint(ally, event.sourceX, event.sourceY);
      ally.lastKnownTarget = this.setPoint(
        ally.lastKnownTarget,
        event.sourceX,
        event.sourceY,
      );
      ally.assaultOrder = false;
      ally.enemy.setAiState('investigate');
    }
  }

  private investigate(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    speedFactor: number,
    now: number,
    nav: SectorNavigation | null,
  ): void {
    const enemy = runtime.enemy;
    const point = runtime.alertPoint;

    if (!point) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    enemy.setAimTarget(point);

    let destination: Vec2 = point;
    let overTransition = false;
    if (nav && runtime.roomId) {
      const pointRoom = roomIdAtPoint(nav, point);
      if (pointRoom && pointRoom !== runtime.roomId) {
        const next = nextRoomToward(nav, runtime.roomId, pointRoom);
        if (next) {
          const transition = roomTransitionPoint(
            nav,
            runtime.roomId,
            next,
            { x: enemy.x, y: enemy.y },
          );
          if (transition) {
            destination = transition;
            overTransition = true;
          }
        }
      }
    }

    const dx = destination.x - enemy.x;
    const dy = destination.y - enemy.y;
    // Em trânsito entre salas, exige chegar perto do ponto projetado (48 px
    // dentro da sala destino) para não parar na fronteira sem atualizar a sala.
    const stopDistancePx = overTransition ? 8 : tuning.stopDistancePx;
    if (Math.abs(dx) <= stopDistancePx && Math.abs(dy) <= 40) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const speed =
      enemy.archetype.speed *
      tuning.alertSpeedFactor *
      speedFactor *
      this.aggression();
    this.moveToward(runtime, destination, speed, now, {
      stopDistancePx,
      allowJump: runtime.profile.verticalTraversal,
      allowDrop: runtime.profile.verticalTraversal,
      targetYMode: overTransition ? 'floor' : 'center',
    });
  }

  private combatStep(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    delta: number,
    speedFactor: number,
    nav: SectorNavigation | null,
  ): void {
    void delta;
    const enemy = runtime.enemy;
    const target = runtime.target;
    const profile = runtime.profile;

    const assaultActive =
      this.isAssaulting(runtime, now) &&
      (runtime.state as TacticalAiState) === 'engage';
    const objective =
      runtime.assaultTarget ?? runtime.alertPoint ?? runtime.lastKnownTarget;

    // Prioridade de assalto: corre até o ponto da extração mesmo com alvo
    // visível, usando o piso como referência vertical (nunca o centro do
    // corpo, que somava +halfHeight e causava pulo/drop indevidos).
    if (assaultActive && objective) {
      const objRoom = nav ? roomIdAtPoint(nav, objective) : null;
      const inObjectiveRoom =
        !nav || !runtime.roomId || !objRoom || objRoom === runtime.roomId;
      let destination: Vec2 = objective;
      if (!inObjectiveRoom && nav && runtime.roomId && objRoom) {
        const next = nextRoomToward(nav, runtime.roomId, objRoom);
        if (next) {
          const transition = roomTransitionPoint(
            nav,
            runtime.roomId,
            next,
            { x: enemy.x, y: enemy.y },
          );
          if (transition) {
            destination = transition;
          }
        }
      }
      const arrived =
        inObjectiveRoom &&
        Math.hypot(objective.x - enemy.x, objective.y - enemy.y) <=
          ASSAULT_ARRIVAL_DISTANCE_PX;
      if (arrived) {
        enemy.arcadeBody.setVelocityX(0);
        runtime.assaultOrder = false;
        runtime.assaultTarget = null;
        if (!target || !target.alive) {
          return;
        }
        // Alvo presente: segue para o combate normal neste mesmo tick.
      } else {
        if (target && target.alive) {
          enemy.setAimTarget(target.center);
        } else {
          enemy.setAimTarget(objective);
        }
        // Approach factor não freia a corrida de assalto; moveToward ainda
        // aplica ASSAULT_SPEED_MULTIPLIER (1.65×) sobre esta base.
        const speed =
          enemy.archetype.speed * speedFactor * this.aggression();
        const verticalTraversal = this.canTraverseVertically(runtime, now);
        this.moveToward(runtime, destination, speed, now, {
          allowJump: verticalTraversal,
          allowDrop: verticalTraversal,
          targetYMode: 'floor',
        });
        return;
      }
    }

    if (!target || !target.alive) {
      enemy.arcadeBody.setVelocityX(0);
      this.cancelBossTelegraph(runtime);
      return;
    }

    const behavior = enemy.archetype.behavior ?? 'standard';
    if (behavior === 'melee' && enemy.archetype.melee) {
      this.meleeCombat(runtime, tuning, now, speedFactor);
      return;
    }
    if (behavior === 'evasive') {
      this.evasiveCombat(runtime, tuning, now, speedFactor);
      return;
    }
    if (behavior === 'boss' && enemy.archetype.boss) {
      this.bossCombat(runtime, tuning, now, speedFactor);
      return;
    }

    const center = target.center;
    enemy.setAimTarget(center);

    const distance = Math.hypot(
      enemy.eye.x - center.x,
      enemy.eye.y - center.y,
    );
    const inFireRange = distance <= enemy.archetype.fireRange;
    const speed =
      enemy.archetype.speed *
      tuning.approachSpeedFactor *
      this.aggression();
    const verticalTraversal = this.canTraverseVertically(runtime, now);

    if (profile.personality === 'corporate') {
      const tactic = corporateTacticFor({
        nowMs: now,
        distancePx: distance,
        fireRangePx: enemy.archetype.fireRange,
        reloading: false,
      });
      const shouldAdvance =
        !inFireRange ||
        (tactic === 'advance' && distance > enemy.archetype.fireRange * 0.45);
      if (shouldAdvance) {
        this.moveToward(runtime, center, speed, now, {
          allowJump: verticalTraversal,
          allowDrop: verticalTraversal,
        });
      } else {
        enemy.arcadeBody.setVelocityX(0);
      }
    } else if (profile.personality === 'heavy') {
      // Âncora: avança firme pressionando a linha de tiro.
      const shouldAdvance = distance > enemy.archetype.fireRange * 0.6;
      if (shouldAdvance) {
        this.moveToward(runtime, center, speed, now, {
          allowJump: false,
          allowDrop: false,
        });
      } else {
        enemy.arcadeBody.setVelocityX(0);
      }
    } else if (inFireRange) {
      enemy.arcadeBody.setVelocityX(0);
    } else {
      this.moveToward(runtime, center, speed, now, {
        allowJump: verticalTraversal,
        allowDrop: verticalTraversal,
      });
    }

    if (inFireRange) {
      this.tryFire(runtime, now, tuning);
    }
  }

  /** WP2.2: mutantes corpo-a-corpo com cooldown, dano e empurrão. */
  private meleeCombat(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    speedFactor: number,
  ): void {
    const enemy = runtime.enemy;
    const target = runtime.target;
    const melee = enemy.archetype.melee;
    if (!target || !target.alive || !melee) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const center = target.center;
    enemy.setAimTarget(center);
    const dx = center.x - enemy.x;
    const distance = Math.abs(dx);
    const direction: Facing = dx >= 0 ? 1 : -1;

    if (
      Math.abs(center.y - enemy.y) <= 72 &&
      canMeleeAttack(distance, runtime.meleeCooldownUntilMs, now, melee.rangePx)
    ) {
      runtime.meleeCooldownUntilMs = meleeCooldownUntil(now, melee.cooldownMs);
      const dealt = this.combat.applyDamageById(
        target.id,
        melee.damage,
        enemy.faction,
      );
      if (dealt) {
        const knock = meleeKnockbackVelocity(
          enemy.x,
          center.x,
          melee.knockbackPx,
        );
        this.applyKnockback?.(target.id, knock.vx, knock.vy);
        enemy.triggerRecoil();
      }
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    if (distance <= melee.rangePx && Math.abs(center.y - enemy.y) <= 72) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const charge = meleeApproachSpeedFactor(melee, distance);
    const profile = runtime.profile;
    const speed =
      enemy.archetype.speed *
      tuning.approachSpeedFactor *
      charge *
      speedFactor *
      this.aggression();
    this.moveToward(runtime, center, speed, now, {
      allowJump: profile.verticalTraversal,
      allowDrop: profile.verticalTraversal,
    });
    if (enemy.arcadeBody.velocity.x === 0) {
      enemy.setFacing(direction);
    }
  }

  /** WP2.2: pesquisador recua quando pressionado e atira em autodefesa. */
  private evasiveCombat(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    speedFactor: number,
  ): void {
    const enemy = runtime.enemy;
    const target = runtime.target;
    if (!target || !target.alive) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const center = target.center;
    enemy.setAimTarget(center);
    const dx = center.x - enemy.x;
    const horizontal = Math.abs(dx);
    const distance = Math.hypot(enemy.eye.x - center.x, enemy.eye.y - center.y);
    const hpRatio = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 0;
    const fleeing = researcherShouldFlee(hpRatio, horizontal);
    const profile = runtime.profile;

    if (fleeing) {
      const direction = researcherFleeDirection(center.x, enemy.x, enemy.facing);
      const away: Vec2 = {
        x: enemy.x + direction * 120,
        y: enemy.y - ENEMY_PHYSICS.height / 2,
      };
      const speed =
        enemy.archetype.speed * 1.1 * speedFactor * this.aggression();
      this.moveToward(runtime, away, speed, now, {
        stopDistancePx: 24,
        allowJump: profile.verticalTraversal,
        allowDrop: profile.verticalTraversal,
      });
      enemy.setFacing(center.x >= enemy.x ? 1 : -1);
    } else if (distance <= enemy.archetype.fireRange) {
      enemy.arcadeBody.setVelocityX(0);
    } else {
      const speed =
        enemy.archetype.speed *
        tuning.approachSpeedFactor *
        speedFactor *
        this.aggression();
      this.moveToward(runtime, center, speed, now, {
        allowJump: profile.verticalTraversal,
        allowDrop: profile.verticalTraversal,
      });
    }

    if (distance <= enemy.archetype.fireRange) {
      this.tryFire(runtime, now, tuning);
    }
  }

  /** WP2.2: chefe com morteiro 40mm telegrafado e fase de fúria. */
  private bossCombat(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
    speedFactor: number,
  ): void {
    const enemy = runtime.enemy;
    const target = runtime.target;
    const bossSpec = enemy.archetype.boss;
    if (!target || !target.alive || !bossSpec) {
      enemy.arcadeBody.setVelocityX(0);
      this.cancelBossTelegraph(runtime);
      return;
    }

    const phase = bossPhaseState(
      enemy.hp,
      enemy.maxHp,
      bossSpec.enrageThreshold,
    );
    const timing = bossTimingFor(bossSpec, phase.phase);
    const center = target.center;
    enemy.setAimTarget(center);

    if (runtime.bossTelegraph) {
      enemy.arcadeBody.setVelocityX(0);
      if (now - runtime.bossTelegraph.startedAtMs >= runtime.bossTelegraph.durationMs) {
        const telegraph = runtime.bossTelegraph;
        runtime.bossTelegraph = null;
        const muzzle = enemy.getMuzzlePoint();
        const angle = aimAngleDeg(muzzle, telegraph.target);
        this.projectileSpawner.spawn({
          x: muzzle.x,
          y: muzzle.y,
          angleDeg: angle,
          speed: enemy.archetype.projectileSpeed,
          damage: enemy.archetype.damage,
          faction: enemy.faction,
          ownerId: enemy.id,
          ttlMs: Math.max(900, this.projectileTtlMs(enemy.archetype)),
          explosion: {
            damage: bossSpec.explosionDamage,
            radiusPx: bossSpec.explosionRadiusPx,
          },
        });
        enemy.triggerRecoil();
        runtime.bossCooldownUntilMs = meleeCooldownUntil(now, timing.cooldownMs);
        this.onBossTelegraph?.(null);
      }
      return;
    }

    const distance = Math.hypot(
      enemy.eye.x - center.x,
      enemy.eye.y - center.y,
    );
    if (distance > enemy.archetype.fireRange) {
      const direction: Facing = center.x >= enemy.x ? 1 : -1;
      const probe = probePatrolTerrain(
        { x: enemy.x, y: enemy.y },
        direction,
        this.solids,
        { halfWidth: ENEMY_PHYSICS.width / 2 },
      );
      if (probe.wallAhead || !probe.groundAhead) {
        enemy.arcadeBody.setVelocityX(0);
      } else {
        enemy.setFacing(direction);
        enemy.arcadeBody.setVelocityX(
          direction *
            enemy.archetype.speed *
            tuning.approachSpeedFactor *
            speedFactor *
            (phase.enraged ? 1.2 : 1) *
            this.aggression(),
        );
      }
      return;
    }

    enemy.arcadeBody.setVelocityX(0);
    if (now < runtime.bossCooldownUntilMs) {
      return;
    }

    const targetPoint = { x: center.x, y: center.y };
    const durationMs = timing.telegraphMs;
    runtime.bossTelegraph = {
      startedAtMs: now,
      durationMs,
      target: targetPoint,
      radiusPx: bossSpec.explosionRadiusPx,
    };
    this.onBossTelegraph?.({
      id: `${enemy.id}:mortar`,
      enemyId: enemy.id,
      targetX: targetPoint.x,
      targetY: targetPoint.y,
      radiusPx: bossSpec.explosionRadiusPx,
      startedAtMs: now,
      durationMs,
    });
  }

  /** WP2.2: snapshot do chefe para o HUD dedicado (null sem boss vivo). */
  getBossStatus(): BossHudState | null {
    const runtime = this.runtimes.find(
      (entry) =>
        entry.enemy.archetype.behavior === 'boss' && entry.enemy.isAlive(),
    );
    if (!runtime) {
      return null;
    }
    const enemy = runtime.enemy;
    const phase = bossPhaseState(
      enemy.hp,
      enemy.maxHp,
      enemy.archetype.boss?.enrageThreshold ?? 0.5,
    );
    return {
      id: enemy.id,
      name: enemy.archetype.name,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
      phase: phase.phase,
      enraged: phase.enraged,
      engaged:
        runtime.bossEngaged ||
        (runtime.state !== 'patrol' && runtime.state !== 'roam'),
      telegraphing: runtime.bossTelegraph !== null,
    };
  }

  private tryFire(
    runtime: EnemyRuntime,
    now: number,
    tuning: EnemyAiTuning,
  ): void {
    const enemy = runtime.enemy;
    const override = enemyWeaponStats(runtime.upgradedWeaponDefId);
    const damage = override?.damage ?? enemy.archetype.damage;
    const rpm = override?.rpm ?? enemy.archetype.rpm;
    const burst = override?.burst ?? enemy.archetype.burst;
    const spreadDeg = override?.spreadDeg ?? enemy.archetype.spreadDeg;
    const projectileSpeed =
      override?.projectileSpeed ?? enemy.archetype.projectileSpeed;
    const overrideDef =
      override && runtime.upgradedWeaponDefId
        ? getWeaponDef(runtime.upgradedWeaponDefId as ItemId)
        : undefined;
    const pellets = Math.max(
      1,
      Math.floor(
        overrideDef
          ? overrideDef.pellets
          : (enemy.archetype.pellets ?? 1),
      ),
    );
    const tick = advanceBurst(runtime.burst, now, {
      intervalMs: burstIntervalMs(rpm),
      burstSize: burst,
      recoveryMs: tuning.burstRecoveryMs,
    });
    runtime.burst = tick.state;

    if (!tick.fired) {
      return;
    }
    runtime.shotsFiredInEngage = true;

    const muzzle = enemy.getMuzzlePoint();
    const ttlMs = this.projectileTtlMs(enemy.archetype);
    for (let pellet = 0; pellet < pellets; pellet += 1) {
      const spread = (runtime.rng() * 2 - 1) * (spreadDeg / 2);
      const angle = normalizeAngle(enemy.aimAngle + spread);
      this.projectileSpawner.spawn({
        x: muzzle.x,
        y: muzzle.y,
        angleDeg: angle,
        speed: projectileSpeed,
        damage,
        faction: enemy.faction,
        ownerId: enemy.id,
        ttlMs,
      });
    }
    enemy.triggerRecoil();
  }

  private projectileTtlMs(archetype: EnemyArchetype): number {
    const travelMs =
      ((archetype.fireRange * 1.35) / archetype.projectileSpeed) * 1000;
    return Math.max(500, Math.ceil(travelMs));
  }

  /** Atualiza o ponto de investigação sem allocates no caminho quente. */
  private setAlertPoint(runtime: EnemyRuntime, x: number, y: number): void {
    if (runtime.alertPoint) {
      runtime.alertPoint.x = x;
      runtime.alertPoint.y = y;
    } else {
      runtime.alertPoint = { x, y };
    }
  }

  private setPoint(point: Vec2 | null, x: number, y: number): Vec2 {
    if (point) {
      point.x = x;
      point.y = y;
      return point;
    }
    return { x, y };
  }

  private handleNoise(noise: {
    x: number;
    y: number;
    radius: number;
    faction: Damageable['faction'];
  }): void {
    if (this.destroyed) {
      return;
    }
    if (
      !Number.isFinite(noise.x) ||
      !Number.isFinite(noise.y) ||
      !Number.isFinite(noise.radius) ||
      noise.radius <= 0
    ) {
      return;
    }

    const radiusSq = noise.radius * noise.radius;

    for (const runtime of this.runtimes) {
      if (!runtime.enemy.isAlive()) {
        continue;
      }
      if (!this.factionSystem.isHostile(noise.faction, runtime.enemy.faction)) {
        continue;
      }

      const center = runtime.enemy.center;
      const dx = center.x - noise.x;
      const dy = center.y - noise.y;

      if (dx * dx + dy * dy > radiusSq) {
        continue;
      }

      // Já em combate/manobra, não rebaixa a FSM por um ruído.
      if (
        runtime.state === 'combat' ||
        runtime.state === 'engage' ||
        runtime.state === 'reposition_flank'
      ) {
        continue;
      }

      runtime.heardNoise = true;
      this.setAlertPoint(runtime, noise.x, noise.y);
      runtime.alertRemainingMs = this.getTuning(runtime).alertDurationMs;
    }
  }
}
