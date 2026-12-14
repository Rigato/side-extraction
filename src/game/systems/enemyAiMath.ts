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
  type FactionId,
  type RectLike,
} from '../../shared/combat';
import { normalizeAngle, radToDeg } from '../../shared/math';
import {
  aggressionMultiplier,
  detectionRangeMultiplier,
  normalizeDangerPhase,
} from '../../shared/dangerPhase';
import type { Vec2 } from '../../shared/state';
import {
  isPointVisible,
  LANTERN_CONE_HALF_ANGLE_DEG,
  LANTERN_CONE_RANGE_PX,
  type VisionCone,
  type VisionRect,
} from '../../shared/visibilityMath';

export type EnemyAiState = 'patrol' | 'alert' | 'combat' | 'dead';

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
