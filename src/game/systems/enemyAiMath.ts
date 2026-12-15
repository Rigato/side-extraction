/**
 * Matemática pura da IA de inimigos (sem Phaser, testável em node).
 *
 * O `EnemyAiSystem` é o dono do estado mutável (posição, alvo, RNG). Este
 * módulo concentra as decisões que podem ser testadas isoladamente: transição
 * da FSM, seleção de alvo, patrulha com borda/parede, rajadas e timer de alerta.
 */
import {
  canDamage,
  coneContains,
  hasLineOfSight,
  type EnemyBossSpec,
  type EnemyMeleeSpec,
  type FactionId,
  type RectLike,
} from '../../shared/combat';
import type { LootRoll } from '../../shared/loot';
import { normalizeAngle, radToDeg } from '../../shared/math';
import {
  aggressionMultiplier,
  detectionRangeMultiplier,
  normalizeDangerPhase,
} from '../../shared/dangerPhase';
import type { Facing, Vec2 } from '../../shared/state';
import type { TacticalAiState } from './tacticalAiMath';
import {
  isPointVisible,
  LANTERN_CONE_HALF_ANGLE_DEG,
  LANTERN_CONE_RANGE_PX,
  type VisionCone,
  type VisionRect,
} from '../../shared/visibilityMath';

export { tacticalToLegacyState } from './tacticalAiMath';

/**
 * Estados legados da FSM v0.3 (`patrol`/`alert`/`combat`/`dead`) mais os
 * estados táticos do WP4.10 (`roam`/`investigate`/`engage`/
 * `reposition_flank`/`retreat_cover`/`heal`). `stepAiState` continua emitindo
 * somente os legados; o `EnemyAiSystem` usa a FSM tática e o visual mapeia
 * ambos.
 */
export type EnemyAiState = LegacyAiState | TacticalAiState;

type LegacyAiState = 'patrol' | 'alert' | 'combat' | 'dead';

/** Normaliza qualquer estado para o vocabulário legado do visual/HUD. */
export function toLegacyEnemyAiState(state: EnemyAiState): LegacyAiState {
  switch (state) {
    case 'investigate':
      return 'alert';
    case 'engage':
    case 'reposition_flank':
    case 'retreat_cover':
    case 'heal':
      return 'combat';
    case 'patrol':
    case 'roam':
      return 'patrol';
    case 'alert':
    case 'combat':
    case 'dead':
      return state;
  }
}

export type PatrolDirection = -1 | 1;

/** Subconjunto estrutural de `Damageable` que a seleção de alvo precisa. */
export interface AiTargetCandidate {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;
  readonly alive: boolean;
}

/** Observador da percepção (olho, direção e alcance do inimigo). */
export interface AiObserver {
  readonly id: string;
  readonly faction: FactionId;
  readonly eye: Vec2;
  readonly facingDeg: number;
  readonly coneDeg: number;
  readonly range: number;
  readonly solids: readonly RectLike[];
}

export interface TargetSelectionOptions {
  /**
   * Mantém alvos fora do cone de visão (usado quando o inimigo já está em
   * combate e gira para o alvo). A linha de visão continua obrigatória.
   */
  readonly ignoreCone?: boolean;
  /** Predicado de hostilidade; o default é a matriz de facções. */
  readonly isHostile?: (source: FactionId, target: FactionId) => boolean;
}

export interface AiStateInput {
  readonly state: EnemyAiState;
  readonly alive: boolean;
  readonly hasVisibleTarget: boolean;
  readonly heardNoise: boolean;
  /**
   * v0.4/D2: o inimigo está dentro do cone da lanterna do jogador. É VISÃO,
   * não ruído — o `NoiseSystem` continua somente leitura. Opcional para não
   * mudar os chamadores/testes da v0.3.
   */
  readonly sawLantern?: boolean;
  readonly alertRemainingMs: number;
  readonly alertDurationMs: number;
  readonly deltaMs: number;
}

export interface AiStateResult {
  readonly state: EnemyAiState;
  readonly alertRemainingMs: number;
  /** `true` quando o combate perdeu o alvo e passa a investigar o último ponto. */
  readonly lostTarget: boolean;
}

export interface PatrolProbe {
  readonly wallAhead: boolean;
  readonly groundAhead: boolean;
}

export interface PatrolBounds {
  readonly minX: number;
  readonly maxX: number;
}

export interface PatrolProbeOptions {
  readonly halfWidth?: number;
  readonly aheadPadding?: number;
  readonly groundDepth?: number;
  /** Alturas (relativas aos pés) usadas para detectar parede à frente. */
  readonly wallHeights?: readonly number[];
}

export interface BurstConfig {
  readonly intervalMs: number;
  readonly burstSize: number;
  readonly recoveryMs: number;
}

export interface BurstState {
  readonly shotsRemaining: number;
  readonly nextShotAtMs: number;
  readonly recoveryUntilMs: number;
}

export interface BurstTick {
  readonly state: BurstState;
  readonly fired: boolean;
  readonly reloading: boolean;
}

function isFiniteVec2(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function distanceSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Ângulo em graus de `from` até `to`, normalizado em (-180, 180]. */
export function aimAngleDeg(from: Vec2, to: Vec2): number {
  return normalizeAngle(radToDeg(Math.atan2(to.y - from.y, to.x - from.x)));
}

/** Origem e direção do cone da lanterna (v0.4/D2). */
export interface LanternSource {
  readonly origin: Vec2;
  readonly angleDeg: number;
  readonly halfAngleDeg?: number;
  readonly rangePx?: number;
}

/** Buffer mutável passado pelo chamador para evitar alocação por frame. */
export interface LanternConeBuffer {
  angleDeg: number;
  halfAngleDeg: number;
  rangePx: number;
}

/**
 * Um ponto está iluminado pela lanterna? Usa `visibilityMath` (cone + raycast):
 * `metal` não bloqueia a laje fina; paredes/porta do cofre bloqueiam.
 */
export function isLanternLit(
  point: Vec2,
  lantern: LanternSource,
  blockers: readonly VisionRect[],
  reusableCone?: LanternConeBuffer,
): boolean {
  if (
    !isFiniteVec2(point) ||
    !isFiniteVec2(lantern.origin) ||
    !Number.isFinite(lantern.angleDeg)
  ) {
    return false;
  }

  const cone: LanternConeBuffer = reusableCone ?? {
    angleDeg: 0,
    halfAngleDeg: 0,
    rangePx: 0,
  };
  cone.angleDeg = lantern.angleDeg;
  cone.halfAngleDeg = lantern.halfAngleDeg ?? LANTERN_CONE_HALF_ANGLE_DEG;
  cone.rangePx = lantern.rangePx ?? LANTERN_CONE_RANGE_PX;

  return isPointVisible(lantern.origin, point, cone as VisionCone, blockers);
}

function sanitizeTime(value: number, fallback = 0): number {
  return Number.isFinite(value) ? Math.max(0, value) : fallback;
}

function sanitizeBurstSize(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

/** Converte cadência (rpm) em intervalo entre tiros. Fallback seguro: 1 s. */
export function burstIntervalMs(rpm: number): number {
  if (!Number.isFinite(rpm) || rpm <= 0) {
    return 60000;
  }

  return 60000 / rpm;
}

/** Decrementa o timer de alerta sem passar de zero. */
export function tickAlertTimer(remainingMs: number, deltaMs: number): number {
  const remaining = sanitizeTime(remainingMs);
  const delta = sanitizeTime(deltaMs);
  return Math.max(0, remaining - delta);
}

/**
 * Raio de detecção efetivo para a fase de perigo (WP1.2).
 *
 * A fase multiplica o `sightRange` do arquétipo (fase 1 = base): os inimigos
 * enxergam um pouco mais longe no alerta de setor e ainda mais no colapso.
 * Entradas inválidas caem na fase 1 e raio negativo vira 0.
 */
export function detectionRangeForPhase(
  baseRangePx: number,
  phase: unknown,
): number {
  const base = Number.isFinite(baseRangePx) ? Math.max(0, baseRangePx) : 0;
  return base * detectionRangeMultiplier(normalizeDangerPhase(phase));
}

/**
 * Multiplicador de agressão da fase: aplicado à velocidade de patrulha,
 * investigação e aproximação. Fase 1 = 1 (idêntico à v0.4).
 */
export function aggressionFactorForPhase(phase: unknown): number {
  return aggressionMultiplier(normalizeDangerPhase(phase));
}

/**
 * FSM pura: patrulha → combate ao ver um alvo hostil; ruído leva a alerta;
 * perda de alvo em combate volta a alerta pelo tempo restante; alerta expirado
 * volta a patrulhar. Morte é terminal.
 */
export function stepAiState(input: AiStateInput): AiStateResult {
  if (!input.alive || input.state === 'dead') {
    return { state: 'dead', alertRemainingMs: 0, lostTarget: false };
  }

  const alertDurationMs = sanitizeTime(input.alertDurationMs);

  if (input.hasVisibleTarget) {
    return {
      state: 'combat',
      alertRemainingMs: alertDurationMs,
      lostTarget: false,
    };
  }

  if (input.heardNoise || input.sawLantern === true) {
    return {
      state: 'alert',
      alertRemainingMs: alertDurationMs,
      lostTarget: false,
    };
  }

  if (input.state === 'combat') {
    // O último ponto conhecido do alvo vira o ponto de investigação.
    return {
      state: 'alert',
      alertRemainingMs: alertDurationMs,
      lostTarget: true,
    };
  }

  if (input.state === 'alert') {
    const alertRemainingMs = tickAlertTimer(input.alertRemainingMs, input.deltaMs);
    return alertRemainingMs > 0
      ? { state: 'alert', alertRemainingMs, lostTarget: false }
      : { state: 'patrol', alertRemainingMs: 0, lostTarget: false };
  }

  return { state: 'patrol', alertRemainingMs: 0, lostTarget: false };
}

/**
 * Um ponto está dentro de algum sólido? Bordas contam como dentro, coerente
 * com o raycast de segmento do contrato de combate.
 */
export function pointInSolids(point: Vec2, solids: readonly RectLike[]): boolean {
  if (!isFiniteVec2(point)) {
    return false;
  }

  for (const rect of solids) {
    if (
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Sonda o terreno à frente dos pés: existe chão? existe parede?
 * A sonda de chão olha um pouco abaixo dos pés e a de parede em alturas do
 * tronco; ambos os pontos são deslocados meia-largura + padding à frente.
 */
export function probePatrolTerrain(
  feet: Vec2,
  direction: PatrolDirection,
  solids: readonly RectLike[],
  options: PatrolProbeOptions = {},
): PatrolProbe {
  if (!isFiniteVec2(feet)) {
    return { wallAhead: true, groundAhead: false };
  }

  const halfWidth = options.halfWidth ?? 14;
  const aheadPadding = options.aheadPadding ?? 10;
  const groundDepth = options.groundDepth ?? 6;
  const wallHeights = options.wallHeights ?? [-30, -64];
  const aheadX = feet.x + direction * (halfWidth + aheadPadding);

  const groundAhead = pointInSolids({ x: aheadX, y: feet.y + groundDepth }, solids);
  const wallAhead = wallHeights.some((height) =>
    pointInSolids({ x: aheadX, y: feet.y + height }, solids),
  );

  return { wallAhead, groundAhead };
}

/**
 * Decide a direção de patrulha. Parede, borda ou fim do vaivém invertem a
 * direção; caso contrário, mantém.
 */
export function resolvePatrolDirection(
  direction: PatrolDirection,
  x: number,
  bounds: PatrolBounds | null,
  probe: PatrolProbe,
): PatrolDirection {
  if (probe.wallAhead || !probe.groundAhead) {
    return direction === 1 ? -1 : 1;
  }

  if (bounds) {
    if (direction === -1 && x <= bounds.minX) {
      return 1;
    }
    if (direction === 1 && x >= bounds.maxX) {
      return -1;
    }
  }

  return direction;
}

/**
 * Escolhe o alvo hostil vivo mais próximo que o observador consegue ver.
 * Empates são resolvidos por `id` para manter determinismo entre execuções.
 */
export function selectTarget(
  observer: AiObserver,
  candidates: readonly AiTargetCandidate[],
  options: TargetSelectionOptions = {},
): AiTargetCandidate | null {
  if (
    !isFiniteVec2(observer.eye) ||
    !Number.isFinite(observer.range) ||
    observer.range < 0
  ) {
    return null;
  }

  const isHostile = options.isHostile ?? canDamage;
  let best: AiTargetCandidate | null = null;
  let bestDistanceSq = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    if (candidate.id === observer.id || !candidate.alive) {
      continue;
    }
    if (!isFiniteVec2(candidate.center)) {
      continue;
    }
    if (!isHostile(observer.faction, candidate.faction)) {
      continue;
    }

    const candidateDistanceSq = distanceSq(observer.eye, candidate.center);
    if (candidateDistanceSq > observer.range * observer.range) {
      continue;
    }

    if (
      !options.ignoreCone &&
      !coneContains(
        observer.eye,
        observer.facingDeg,
        observer.coneDeg,
        candidate.center,
      )
    ) {
      continue;
    }

    if (!hasLineOfSight(observer.eye, candidate.center, observer.solids)) {
      continue;
    }

    if (
      best === null ||
      candidateDistanceSq < bestDistanceSq ||
      (candidateDistanceSq === bestDistanceSq && candidate.id < best.id)
    ) {
      best = candidate;
      bestDistanceSq = candidateDistanceSq;
    }
  }

  return best;
}

/** Estado inicial de uma rajada; o primeiro tiro fica disponível em `nowMs`. */
export function createBurstState(nowMs: number, burstSize: number): BurstState {
  return {
    shotsRemaining: sanitizeBurstSize(burstSize),
    nextShotAtMs: sanitizeTime(nowMs),
    recoveryUntilMs: 0,
  };
}

/**
 * Avança a rajada em um tick. Dispara no máximo um projétil por chamada;
 * ao esgotar a rajada, entra em recuperação antes de recomeçar.
 */
export function advanceBurst(
  state: BurstState,
  nowMs: number,
  config: BurstConfig,
): BurstTick {
  const now = sanitizeTime(nowMs);
  const intervalMs = Number.isFinite(config.intervalMs)
    ? Math.max(0, config.intervalMs)
    : Number.MAX_SAFE_INTEGER;
  const recoveryMs = sanitizeTime(config.recoveryMs);
  const burstSize = sanitizeBurstSize(config.burstSize);

  let shotsRemaining = Math.max(0, Math.floor(state.shotsRemaining));
  let nextShotAtMs = sanitizeTime(state.nextShotAtMs);
  let recoveryUntilMs = sanitizeTime(state.recoveryUntilMs);

  if (shotsRemaining <= 0) {
    if (now < recoveryUntilMs) {
      return {
        state: { shotsRemaining, nextShotAtMs, recoveryUntilMs },
        fired: false,
        reloading: true,
      };
    }

    shotsRemaining = burstSize;
    nextShotAtMs = now;
    recoveryUntilMs = 0;
  }

  if (now < recoveryUntilMs) {
    return {
      state: { shotsRemaining, nextShotAtMs, recoveryUntilMs },
      fired: false,
      reloading: true,
    };
  }

  if (now < nextShotAtMs) {
    return {
      state: { shotsRemaining, nextShotAtMs, recoveryUntilMs },
      fired: false,
      reloading: false,
    };
  }

  shotsRemaining -= 1;

  if (shotsRemaining <= 0) {
    recoveryUntilMs = now + recoveryMs;
    nextShotAtMs = recoveryUntilMs;
  } else {
    nextShotAtMs = now + intervalMs;
  }

  return {
    state: { shotsRemaining, nextShotAtMs, recoveryUntilMs },
    fired: true,
    reloading: false,
  };
}

/* -------------------------------------------------------------------------- */
/* WP2.2 — Melee, looting autônomo, evasão, luz e chefe                      */
/* -------------------------------------------------------------------------- */

/** Stats de tiro de uma arma usada por inimigo (upgrade via looting). */
export interface EnemyWeaponStats {
  readonly damage: number;
  readonly rpm: number;
  readonly burst: number;
  readonly spreadDeg: number;
  readonly projectileSpeed: number;
}

/** Prioridade de arma: maior vence no swap autônomo do inimigo. */
export const ENEMY_WEAPON_PRIORITY: Readonly<Record<string, number>> = {
  weapon_pistol: 1,
  weapon_smg: 1,
  weapon_shotgun: 2,
  weapon_carbine: 2,
  weapon_rifle: 3,
  weapon_sniper: 4,
  weapon_grenade_launcher: 4,
};

/** Stats usadas quando o inimigo troca para uma arma melhor do loot. */
export const ENEMY_WEAPON_STATS: Readonly<Record<string, EnemyWeaponStats>> = {
  weapon_pistol: {
    damage: 6,
    rpm: 110,
    burst: 1,
    spreadDeg: 5,
    projectileSpeed: 900,
  },
  weapon_smg: {
    damage: 8,
    rpm: 420,
    burst: 2,
    spreadDeg: 4,
    projectileSpeed: 1000,
  },
  weapon_shotgun: {
    damage: 15,
    rpm: 70,
    burst: 1,
    spreadDeg: 7,
    projectileSpeed: 850,
  },
  weapon_carbine: {
    damage: 10,
    rpm: 240,
    burst: 2,
    spreadDeg: 3,
    projectileSpeed: 1050,
  },
  weapon_rifle: {
    damage: 13,
    rpm: 320,
    burst: 3,
    spreadDeg: 3,
    projectileSpeed: 1100,
  },
  weapon_sniper: {
    damage: 28,
    rpm: 45,
    burst: 1,
    spreadDeg: 0.5,
    projectileSpeed: 1400,
  },
  weapon_grenade_launcher: {
    damage: 30,
    rpm: 35,
    burst: 1,
    spreadDeg: 2,
    projectileSpeed: 720,
  },
};

export function enemyWeaponStats(defId: string | null | undefined): EnemyWeaponStats | null {
  if (!defId || typeof defId !== 'string') {
    return null;
  }
  return ENEMY_WEAPON_STATS[defId] ?? null;
}

export function weaponUpgradePriority(defId: string | null | undefined): number {
  if (!defId) {
    return 0;
  }
  return ENEMY_WEAPON_PRIORITY[defId] ?? 0;
}

/**
 * Resolve troca por arma melhor: devolve a arma oferecida quando a prioridade
 * é estritamente maior; caso contrário `null`.
 */
export function resolveWeaponUpgrade(
  currentDefId: string | null | undefined,
  offeredDefId: string,
): string | null {
  const offeredPriority = weaponUpgradePriority(offeredDefId);
  if (offeredPriority <= 0) {
    return null;
  }
  return offeredPriority > weaponUpgradePriority(currentDefId) ? offeredDefId : null;
}

/** Inventário interno limitado de um inimigo que saqueia. */
export interface EnemyLootInventory {
  readonly capacity: number;
  readonly items: readonly LootRoll[];
  readonly weaponDefId: string | null;
}

export function createLootInventory(
  capacity: number,
  weaponDefId: string | null = null,
): EnemyLootInventory {
  return {
    capacity: Number.isFinite(capacity) ? Math.max(0, Math.floor(capacity)) : 0,
    items: [],
    weaponDefId,
  };
}

export function remainingLootCapacity(inventory: EnemyLootInventory): number {
  return Math.max(0, inventory.capacity - inventory.items.length);
}

export interface CollectLootResult {
  readonly inventory: EnemyLootInventory;
  readonly accepted: readonly LootRoll[];
  readonly rejected: readonly LootRoll[];
  readonly upgradedWeapon: string | null;
}

/**
 * Coleta determinística: arma melhor troca a equipada sem consumir espaço;
 * o resto entra no inventário até a capacidade e o excedente é rejeitado.
 */
export function collectLoot(
  inventory: EnemyLootInventory,
  rolls: readonly LootRoll[],
): CollectLootResult {
  const capacity = Math.max(0, Math.floor(inventory.capacity));
  const items: LootRoll[] = inventory.items.map((item) => ({ ...item }));
  const accepted: LootRoll[] = [];
  const rejected: LootRoll[] = [];
  let weaponDefId = inventory.weaponDefId;
  let upgradedWeapon: string | null = null;

  for (const roll of rolls) {
    if (!roll || typeof roll.defId !== 'string' || !Number.isFinite(roll.quantity) || roll.quantity <= 0) {
      continue;
    }

    const upgrade = resolveWeaponUpgrade(weaponDefId, roll.defId);
    if (upgrade !== null) {
      weaponDefId = upgrade;
      upgradedWeapon = upgrade;
      accepted.push({ ...roll });
      continue;
    }

    if (items.length < capacity) {
      items.push({ ...roll });
      accepted.push({ ...roll });
    } else {
      rejected.push({ ...roll });
    }
  }

  return {
    inventory: {
      capacity: inventory.capacity,
      items,
      weaponDefId,
    },
    accepted,
    rejected,
    upgradedWeapon,
  };
}

/**
 * Loot que cai quando o inimigo morre: itens carregados + arma melhorada
 * (se diferente da arma-base do arquétipo).
 */
export function dropLootFromInventory(
  inventory: EnemyLootInventory,
  baseWeaponDefId: string | null = null,
): LootRoll[] {
  const drop: LootRoll[] = inventory.items.map((item) => ({ ...item }));
  if (
    inventory.weaponDefId &&
    inventory.weaponDefId !== baseWeaponDefId
  ) {
    drop.push({ defId: inventory.weaponDefId as LootRoll['defId'], quantity: 1 });
  }
  return drop;
}

/** Fonte de loot investigável pela IA (container ou pickup no chão). */
export type AiLootSourceKind = 'container' | 'pickup';

export interface AiLootSource {
  readonly id: string;
  readonly kind: AiLootSourceKind;
  readonly x: number;
  readonly y: number;
  readonly available?: boolean;
}

export interface LootSelectionOptions {
  readonly rangePx?: number;
  readonly maxVerticalDeltaPx?: number;
  readonly excludeIds?: ReadonlySet<string>;
  readonly canReach?: (source: AiLootSource) => boolean;
}

export const ENEMY_LOOT_TUNING = {
  searchRangePx: 280,
  maxVerticalDeltaPx: 120,
  reachPx: 34,
  dwellMs: 650,
  retryCooldownMs: 900,
} as const;

/**
 * Escolhe a fonte de loot disponível mais próxima dentro do alcance e da
 * mesma faixa vertical; empate resolvido por `id` (determinístico).
 */
export function selectLootTarget(
  origin: Vec2,
  sources: readonly AiLootSource[],
  options: LootSelectionOptions = {},
): AiLootSource | null {
  if (!isFiniteVec2(origin)) {
    return null;
  }
  const range = Number.isFinite(options.rangePx)
    ? Math.max(0, options.rangePx as number)
    : ENEMY_LOOT_TUNING.searchRangePx;
  const maxVertical = Number.isFinite(options.maxVerticalDeltaPx)
    ? Math.max(0, options.maxVerticalDeltaPx as number)
    : ENEMY_LOOT_TUNING.maxVerticalDeltaPx;

  let best: AiLootSource | null = null;
  let bestDistanceSq = Number.POSITIVE_INFINITY;

  for (const source of sources) {
    if (!source || source.available === false) {
      continue;
    }
    if (options.excludeIds?.has(source.id)) {
      continue;
    }
    if (!isFiniteVec2(source)) {
      continue;
    }
    if (Math.abs(source.x - origin.x) > range) {
      continue;
    }
    if (Math.abs(source.y - origin.y) > maxVertical) {
      continue;
    }
    if (options.canReach && !options.canReach(source)) {
      continue;
    }

    const distanceSq = distanceSqBetween(origin, source);
    if (
      best === null ||
      distanceSq < bestDistanceSq ||
      (distanceSq === bestDistanceSq && source.id < best.id)
    ) {
      best = source;
      bestDistanceSq = distanceSq;
    }
  }

  return best;
}

function distanceSqBetween(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Avança o dwell de saque; sair do alcance zera o progresso. */
export function stepLootDwell(
  elapsedMs: number,
  deltaMs: number,
  dwellMs: number,
  inRange: boolean,
): { readonly elapsedMs: number; readonly completed: boolean } {
  const dwell = Number.isFinite(dwellMs) ? Math.max(0, dwellMs) : 0;
  if (!inRange || dwell <= 0) {
    if (inRange && dwell <= 0) {
      return { elapsedMs: 0, completed: true };
    }
    return { elapsedMs: 0, completed: false };
  }
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const delta = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
  const next = Math.min(dwell, elapsed + delta);
  return { elapsedMs: next, completed: next >= dwell };
}

/** `true` quando o ataque melee pode ocorrer (alcance + cooldown). */
export function canMeleeAttack(
  distancePx: number,
  cooldownUntilMs: number,
  nowMs: number,
  rangePx: number,
): boolean {
  if (
    !Number.isFinite(distancePx) ||
    !Number.isFinite(cooldownUntilMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(rangePx) ||
    rangePx < 0
  ) {
    return false;
  }
  return distancePx <= rangePx && nowMs >= cooldownUntilMs;
}

export function meleeCooldownUntil(nowMs: number, cooldownMs: number): number {
  const now = Number.isFinite(nowMs) ? nowMs : 0;
  const cooldown = Number.isFinite(cooldownMs) ? Math.max(0, cooldownMs) : 0;
  return now + cooldown;
}

export function meleeCooldownRemainingMs(
  cooldownUntilMs: number,
  nowMs: number,
): number {
  if (!Number.isFinite(cooldownUntilMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  return Math.max(0, cooldownUntilMs - nowMs);
}

/** Velocidade de empurrão aplicada ao alvo atingido (direção para longe). */
export function meleeKnockbackVelocity(
  attackerX: number,
  targetX: number,
  knockbackPx: number,
): { readonly vx: number; readonly vy: number } {
  const strength = Number.isFinite(knockbackPx) ? Math.max(0, knockbackPx) : 0;
  const dx = targetX - attackerX;
  const direction = dx === 0 ? 1 : dx < 0 ? -1 : 1;
  return {
    vx: direction * strength,
    vy: -Math.min(180, strength * 0.45),
  };
}

/** Fator de investida: Brute acelera dentro da faixa de carga. */
export function meleeApproachSpeedFactor(
  melee: EnemyMeleeSpec | undefined,
  distancePx: number,
): number {
  if (!melee) {
    return 1;
  }
  const chargeRange = melee.chargeRangePx;
  const chargeFactor = melee.chargeSpeedFactor;
  if (
    typeof chargeRange !== 'number' ||
    !Number.isFinite(chargeRange) ||
    chargeRange <= 0 ||
    typeof chargeFactor !== 'number' ||
    !Number.isFinite(chargeFactor) ||
    chargeFactor <= 1
  ) {
    return 1;
  }
  if (!Number.isFinite(distancePx) || distancePx > chargeRange) {
    return 1;
  }
  if (distancePx <= melee.rangePx) {
    return 1;
  }
  return chargeFactor;
}

/** Pesquisador foge quando ferido ou com hostil próximo demais. */
export function researcherShouldFlee(
  hpRatio: number,
  distancePx: number,
  hpThreshold = 0.7,
  fearRadiusPx = 150,
): boolean {
  const ratio = Number.isFinite(hpRatio) ? Math.min(1, Math.max(0, hpRatio)) : 0;
  const distance = Number.isFinite(distancePx) ? Math.max(0, distancePx) : Number.POSITIVE_INFINITY;
  return ratio <= hpThreshold || distance <= fearRadiusPx;
}

export function researcherFleeDirection(
  threatX: number,
  selfX: number,
  fallbackFacing: Facing = 1,
): Facing {
  if (Number.isFinite(threatX) && Number.isFinite(selfX)) {
    if (threatX < selfX) {
      return 1;
    }
    if (threatX > selfX) {
      return -1;
    }
  }
  return fallbackFacing;
}

/** Reação à lanterna: mutantes ficam agressivos e mais rápidos. */
export interface LanternReaction {
  readonly alert: boolean;
  readonly aggressive: boolean;
  readonly speedFactor: number;
}

export const MUTANT_LIGHT_REACTION = {
  aggressiveSpeedFactor: 1.25,
} as const;

export function resolveLanternReaction(
  sawLantern: boolean,
  reactsToLight: boolean | undefined,
): LanternReaction {
  if (!sawLantern) {
    return { alert: false, aggressive: false, speedFactor: 1 };
  }
  if (reactsToLight === true) {
    return {
      alert: true,
      aggressive: true,
      speedFactor: MUTANT_LIGHT_REACTION.aggressiveSpeedFactor,
    };
  }
  return { alert: true, aggressive: false, speedFactor: 1 };
}

/** Fase simples do chefe: fase 2 (fúria) em HP <= threshold. */
export interface BossPhaseState {
  readonly phase: 1 | 2;
  readonly enraged: boolean;
  readonly hpRatio: number;
}

export function bossPhaseState(
  hp: number,
  maxHp: number,
  enrageThreshold = 0.5,
): BossPhaseState {
  const safeMax = Number.isFinite(maxHp) && maxHp > 0 ? maxHp : 1;
  const safeHp = Number.isFinite(hp) ? Math.max(0, hp) : 0;
  const threshold = Number.isFinite(enrageThreshold)
    ? Math.min(1, Math.max(0, enrageThreshold))
    : 0.5;
  const hpRatio = Math.min(1, safeHp / safeMax);
  const enraged = hpRatio <= threshold && safeHp > 0;
  return { phase: enraged ? 2 : 1, enraged, hpRatio };
}

export interface BossTiming {
  readonly telegraphMs: number;
  readonly cooldownMs: number;
}

export function bossTimingFor(
  spec: EnemyBossSpec,
  phase: 1 | 2,
): BossTiming {
  return phase === 2
    ? { telegraphMs: spec.enragedTelegraphMs, cooldownMs: spec.enragedCooldownMs }
    : { telegraphMs: spec.telegraphMs, cooldownMs: spec.cooldownMs };
}
