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
import { normalizeAngle } from '../../shared/math';
import type { Damageable, ProjectileSpawner } from '../../shared/ports';
import { mulberry32, type Rng } from '../../shared/rng';
import type { Facing, Vec2 } from '../../shared/state';
import { isPointVisible, type VisionRect } from '../../shared/visibilityMath';
import { Enemy, ENEMY_PHYSICS } from '../entities/Enemy';
import {
  ENEMY_AI_TUNING,
  ENEMY_SPAWNS,
  type EnemyAiTuning,
  type EnemySpawnConfig,
} from '../entities/enemies/enemyArchetypes';
import { CombatSystem } from './CombatSystem';
import { FactionSystem } from './FactionSystem';
import {
  advanceBurst,
  aggressionFactorForPhase,
  aimAngleDeg,
  burstIntervalMs,
  createBurstState,
  detectionRangeForPhase,
  probePatrolTerrain,
  resolvePatrolDirection,
  selectTarget,
  stepAiState,
  type AiTargetCandidate,
  type BurstState,
  type EnemyAiState,
  type LanternConeBuffer,
} from './enemyAiMath';
import {
  V04_LANTERN_CONE_HALF_ANGLE_DEG,
  V04_LANTERN_CONE_RANGE_PX,
} from './lightingTuning';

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
}

interface EnemyRuntime {
  readonly enemy: Enemy;
  state: EnemyAiState;
  alertRemainingMs: number;
  heardNoise: boolean;
  alertPoint: Vec2 | null;
  lastKnownTarget: Vec2 | null;
  target: AiTargetCandidate | null;
  patrolDirection: Facing;
  burst: BurstState;
  rng: Rng;
}

const SHOT_RNG_SALT = 0x9e3779b9;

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
  private readonly lanternBlockers: readonly VisionRect[];
  private readonly lanternCone: LanternConeBuffer;
  private readonly colliders: Phaser.Physics.Arcade.Collider[] = [];
  private readonly fallbackSolids: Phaser.GameObjects.Zone[] = [];
  private readonly runtimes: EnemyRuntime[] = [];
  private readonly unsubscribeNoise: () => void;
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
          enemy.setAiState('dead');
        }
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
  ): readonly Enemy[] {
    if (this.destroyed) {
      return [];
    }

    const spawned: Enemy[] = [];

    for (const spawn of spawns) {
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

      this.runtimes.push(this.createRuntime(enemy));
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
    return {
      enemy,
      state: 'patrol',
      alertRemainingMs: 0,
      heardNoise: false,
      alertPoint: null,
      lastKnownTarget: null,
      target: null,
      patrolDirection: enemy.spawn.facing,
      burst: createBurstState(this.scene.time.now, enemy.archetype.burst),
      rng: this.createRng(enemy.deathInfo.seed, SHOT_RNG_SALT),
    };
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
  ): void {
    const enemy = runtime.enemy;
    const tuning = this.getTuning(runtime);

    // v0.4/D2: a lanterna é VISÃO do jogador sobre o inimigo, não ruído.
    // Um inimigo hostil iluminado entra em alerta e investiga a origem da luz.
    const sawLantern =
      lanternOrigin !== null &&
      this.factionSystem.isHostile('player', enemy.faction) &&
      isPointVisible(
        lanternOrigin,
        enemy.eye,
        this.lanternCone,
        this.lanternBlockers,
      );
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
      ignoreCone: runtime.state === 'combat',
      isHostile: (source, target) => this.factionSystem.isHostile(source, target),
    });

    const previousState = runtime.state;
    const transition = stepAiState({
      state: runtime.state,
      alive: enemy.isAlive(),
      hasVisibleTarget: visible !== null,
      heardNoise: runtime.heardNoise,
      sawLantern,
      alertRemainingMs: runtime.alertRemainingMs,
      alertDurationMs: tuning.alertDurationMs,
      deltaMs: delta,
    });

    if (sawLantern && transition.state === 'alert' && !runtime.heardNoise && lanternOrigin) {
      // Reutiliza o objeto quando possível: nenhuma alocação por frame.
      this.setAlertPoint(runtime, lanternOrigin.x, lanternOrigin.y);
    }
    runtime.heardNoise = false;

    if (transition.lostTarget) {
      const lastKnown = runtime.target?.center ?? runtime.lastKnownTarget;
      if (lastKnown) {
        runtime.alertPoint = { x: lastKnown.x, y: lastKnown.y };
      }
      runtime.target = null;
    }

    if (transition.state === 'combat' && visible) {
      runtime.target = visible;
      runtime.lastKnownTarget = { x: visible.center.x, y: visible.center.y };
      runtime.alertPoint = { x: visible.center.x, y: visible.center.y };
    } else if (transition.state !== 'combat') {
      runtime.target = null;
    }

    if (transition.state === 'patrol') {
      runtime.alertPoint = null;
      runtime.lastKnownTarget = null;
    }

    if (transition.state !== previousState) {
      if (transition.state === 'combat') {
        runtime.burst = createBurstState(now, enemy.archetype.burst);
      }
      enemy.setAiState(transition.state);
    }

    runtime.state = transition.state;
    runtime.alertRemainingMs = transition.alertRemainingMs;

    if (runtime.state === 'patrol') {
      this.patrol(runtime);
    } else if (runtime.state === 'alert') {
      this.investigate(runtime, tuning);
    } else if (runtime.state === 'combat') {
      this.combatStep(runtime, tuning, now);
    }

    enemy.updateVisual(delta);
  }

  private resolveFacingDeg(runtime: EnemyRuntime): number {
    const enemy = runtime.enemy;

    if (runtime.state === 'combat' && runtime.target) {
      return aimAngleDeg(enemy.eye, runtime.target.center);
    }

    if (runtime.alertPoint) {
      return aimAngleDeg(enemy.eye, runtime.alertPoint);
    }

    return runtime.patrolDirection === 1 ? 0 : 180;
  }

  private patrol(runtime: EnemyRuntime): void {
    const enemy = runtime.enemy;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      runtime.patrolDirection,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );
    const direction = resolvePatrolDirection(
      runtime.patrolDirection,
      enemy.x,
      {
        minX: enemy.spawn.patrolMinX,
        maxX: enemy.spawn.patrolMaxX,
      },
      probe,
    );

    runtime.patrolDirection = direction;
    enemy.setFacing(direction);
    enemy.setAimAngle(direction === 1 ? 0 : 180);
    enemy.arcadeBody.setVelocityX(
      direction * enemy.archetype.speed * this.aggression(),
    );
  }

  private investigate(runtime: EnemyRuntime, tuning: EnemyAiTuning): void {
    const enemy = runtime.enemy;
    const point = runtime.alertPoint;

    if (!point) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    enemy.setAimTarget(point);

    const dx = point.x - enemy.x;
    if (Math.abs(dx) <= tuning.stopDistancePx) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const direction: Facing = dx > 0 ? 1 : -1;
    const probe = probePatrolTerrain(
      { x: enemy.x, y: enemy.y },
      direction,
      this.solids,
      { halfWidth: ENEMY_PHYSICS.width / 2 },
    );

    if (probe.wallAhead || !probe.groundAhead) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    enemy.setFacing(direction);
    enemy.arcadeBody.setVelocityX(
      direction * enemy.archetype.speed * tuning.alertSpeedFactor * this.aggression(),
    );
  }

  private combatStep(
    runtime: EnemyRuntime,
    tuning: EnemyAiTuning,
    now: number,
  ): void {
    const enemy = runtime.enemy;
    const target = runtime.target;

    if (!target || !target.alive) {
      enemy.arcadeBody.setVelocityX(0);
      return;
    }

    const center = target.center;
    enemy.setAimTarget(center);

    const distance = Math.hypot(
      enemy.eye.x - center.x,
      enemy.eye.y - center.y,
    );
    const inFireRange = distance <= enemy.archetype.fireRange;

    if (inFireRange) {
      enemy.arcadeBody.setVelocityX(0);
    } else {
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
            this.aggression(),
        );
      }
    }

    if (inFireRange) {
      this.tryFire(runtime, now, tuning);
    }
  }

  private tryFire(
    runtime: EnemyRuntime,
    now: number,
    tuning: EnemyAiTuning,
  ): void {
    const enemy = runtime.enemy;
    const tick = advanceBurst(runtime.burst, now, {
      intervalMs: burstIntervalMs(enemy.archetype.rpm),
      burstSize: enemy.archetype.burst,
      recoveryMs: tuning.burstRecoveryMs,
    });
    runtime.burst = tick.state;

    if (!tick.fired) {
      return;
    }

    const spread =
      (runtime.rng() * 2 - 1) * (enemy.archetype.spreadDeg / 2);
    const angle = normalizeAngle(enemy.aimAngle + spread);
    const muzzle = enemy.getMuzzlePoint();

    this.projectileSpawner.spawn({
      x: muzzle.x,
      y: muzzle.y,
      angleDeg: angle,
      speed: enemy.archetype.projectileSpeed,
      damage: enemy.archetype.damage,
      faction: enemy.faction,
      ownerId: enemy.id,
      ttlMs: this.projectileTtlMs(enemy.archetype),
    });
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

      // Já em combate, não rebaixa a FSM por um ruído.
      if (runtime.state === 'combat') {
        continue;
      }

      runtime.heardNoise = true;
      this.setAlertPoint(runtime, noise.x, noise.y);
      runtime.alertRemainingMs = this.getTuning(runtime).alertDurationMs;
    }
  }
}
