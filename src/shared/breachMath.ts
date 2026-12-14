/**
 * Matemática pura da Carga de Demolição (WP2.1) — sem Phaser/React, sem RNG
 * e sem efeitos colaterais.
 *
 * A carga é plantada colada à face de uma barricada frágil ou da porta
 * reforçada do cofre, dentro de um alcance curto ao redor do operador, e
 * detona após um temporizador fixo. A explosão usa um spec próprio, distinto
 * da granada (`GRENADE_EXPLOSION`): raio menor e dano radial moderado, mas
 * suficiente para derrubar a barricada em que foi colada.
 */
import type { ExplosionSpec } from './explosionMath';
import type { ItemId } from './items';
import type { Facing, Vec2 } from './state';

/** Item canônico consumido pelo plantio (`ITEM_DEFS`). */
export const BREACH_CHARGE_ITEM_ID: ItemId = 'item_breach_charge';

/** Tempo de detonação (ms): janela de 3,5–4,5 s para o operador recuar. */
export const BREACH_CHARGE_TIMER_MS = 4000;

/** Alcance do plantio (px): distância do centro do jogador à AABB do alvo. */
export const BREACH_CHARGE_REACH_PX = 84;

/** Máximo de cargas plantadas simultaneamente na raid. */
export const BREACH_CHARGE_MAX_ACTIVE = 8;

/** Explosão da carga: distinta da granada (60/160), raio 110 e dano 40. */
export const BREACH_CHARGE_EXPLOSION: ExplosionSpec = {
  damage: 40,
  radiusPx: 110,
};

/** Cadência do LED/beep: mais rápida conforme o temporizador esvazia. */
export const BREACH_BLINK_START_MS = 620;
export const BREACH_BLINK_END_MS = 140;

/** Distância da face do alvo para o centro visual da carga (colada). */
export const BREACH_CHARGE_FACE_MARGIN_PX = 2;

/** Shake de câmera na detonação (a cena aplica via `cameras.main.shake`). */
export const BREACH_CHARGE_SHAKE = {
  intensity: 0.011,
  durationMs: 220,
} as const;

export type BreachTargetKind = 'fragile' | 'vault_door';

/** Alvo plantável: AABB de uma barricada frágil ou da porta reforçada. */
export interface BreachTarget {
  readonly id: string;
  readonly kind: BreachTargetKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type BreachFace = 'left' | 'right' | 'top' | 'bottom';

/** Posição visual da carga colada à face do alvo. */
export interface BreachChargePlacement {
  readonly x: number;
  readonly y: number;
  readonly side: BreachFace;
}

/** Resultado da seleção de alvo: alvo, distância e posição da carga. */
export interface BreachTargetSelection {
  readonly target: BreachTarget;
  readonly distancePx: number;
  readonly placement: BreachChargePlacement;
}

function isFiniteNumber(value: number): boolean {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Entrada utilizável: id não vazio, tipo suportado e AABB finita positiva. */
export function isValidBreachTarget(target: BreachTarget): boolean {
  return (
    typeof target.id === 'string' &&
    target.id.length > 0 &&
    (target.kind === 'fragile' || target.kind === 'vault_door') &&
    isFiniteNumber(target.x) &&
    isFiniteNumber(target.y) &&
    isFiniteNumber(target.width) &&
    isFiniteNumber(target.height) &&
    target.width > 0 &&
    target.height > 0
  );
}

/**
 * Distância euclidiana do ponto até a AABB (0 quando o ponto está dentro ou
 * sobre a borda). Entradas inválidas devolvem `Infinity`.
 */
export function pointToRectDistance(point: Vec2, rect: BreachTarget): number {
  if (
    !point ||
    !isFiniteNumber(point.x) ||
    !isFiniteNumber(point.y) ||
    !isFiniteNumber(rect.x) ||
    !isFiniteNumber(rect.y) ||
    !isFiniteNumber(rect.width) ||
    !isFiniteNumber(rect.height) ||
    rect.width < 0 ||
    rect.height < 0
  ) {
    return Number.POSITIVE_INFINITY;
  }

  const nearestX = clamp(point.x, rect.x, rect.x + rect.width);
  const nearestY = clamp(point.y, rect.y, rect.y + rect.height);
  return Math.hypot(point.x - nearestX, point.y - nearestY);
}

/**
 * Posição visual da carga colada à face mais próxima do alvo, projetada na
 * coordenada do jogador e limitada para não escapar dos cantos da AABB.
 */
export function breachChargePlacement(
  player: Vec2,
  target: BreachTarget,
  marginPx: number = BREACH_CHARGE_FACE_MARGIN_PX,
): BreachChargePlacement {
  const margin = isFiniteNumber(marginPx) ? marginPx : BREACH_CHARGE_FACE_MARGIN_PX;
  const width = isFiniteNumber(target.width) ? Math.max(1, target.width) : 1;
  const height = isFiniteNumber(target.height) ? Math.max(1, target.height) : 1;
  const x = isFiniteNumber(target.x) ? target.x : 0;
  const y = isFiniteNumber(target.y) ? target.y : 0;
  const right = x + width;
  const bottom = y + height;
  const px = isFiniteNumber(player.x) ? player.x : x;
  const py = isFiniteNumber(player.y) ? player.y : y;

  const insetX = Math.min(12, width / 2);
  const insetY = Math.min(12, height / 2);

  const distances: ReadonlyArray<{ side: BreachFace; value: number }> = [
    { side: 'left', value: Math.abs(px - x) },
    { side: 'right', value: Math.abs(px - right) },
    { side: 'top', value: Math.abs(py - y) },
    { side: 'bottom', value: Math.abs(py - bottom) },
  ];

  let best = distances[0]!;
  for (const candidate of distances) {
    if (candidate.value < best.value) {
      best = candidate;
    }
  }

  if (best.side === 'left' || best.side === 'right') {
    const anchorY = clamp(py, y + insetY, bottom - insetY);
    return {
      side: best.side,
      x: best.side === 'left' ? x - margin : right + margin,
      y: anchorY,
    };
  }

  const anchorX = clamp(px, x + insetX, right - insetX);
  return {
    side: best.side,
    x: anchorX,
    y: best.side === 'top' ? y - margin : bottom + margin,
  };
}

/**
 * Seleciona o alvo plantável mais próximo dentro do alcance. Alvos fora do
 * alcance ou inválidos são ignorados. Empate exato de distância prefere o
 * alvo à frente (`facing`) e, persistindo, o menor `id` (determinístico).
 */
export function selectBreachTarget(
  player: Vec2,
  facing: Facing | number,
  targets: readonly BreachTarget[],
  reachPx: number = BREACH_CHARGE_REACH_PX,
): BreachTargetSelection | null {
  if (
    !player ||
    !isFiniteNumber(player.x) ||
    !isFiniteNumber(player.y) ||
    !isFiniteNumber(reachPx) ||
    reachPx < 0
  ) {
    return null;
  }

  const direction = facing === -1 ? -1 : 1;
  let bestTarget: BreachTarget | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestFront = Number.NEGATIVE_INFINITY;

  for (const target of targets) {
    if (!isValidBreachTarget(target)) {
      continue;
    }
    const distance = pointToRectDistance(player, target);
    if (distance > reachPx) {
      continue;
    }

    const centerX = target.x + target.width / 2;
    const front = (centerX - player.x) * direction;
    const closer = distance < bestDistance - 1e-9;
    const tie = Math.abs(distance - bestDistance) <= 1e-9;
    const betterTie =
      tie &&
      (front > bestFront + 1e-9 ||
        (Math.abs(front - bestFront) <= 1e-9 &&
          bestTarget !== null &&
          target.id < bestTarget.id));

    if (bestTarget === null || closer || betterTie) {
      bestTarget = target;
      bestDistance = distance;
      bestFront = front;
    }
  }

  if (!bestTarget) {
    return null;
  }

  return {
    target: bestTarget,
    distancePx: bestDistance,
    placement: breachChargePlacement(player, bestTarget),
  };
}

/** Fração do temporizador já decorrida (0 = recém-plantada, 1 = iminente). */
export function breachProgress(remainingMs: number, totalMs: number): number {
  if (
    !isFiniteNumber(remainingMs) ||
    !isFiniteNumber(totalMs) ||
    totalMs <= 0
  ) {
    return remainingMs <= 0 ? 1 : 0;
  }
  return clamp(1 - remainingMs / totalMs, 0, 1);
}

/**
 * Intervalo entre piscadas/beeps (ms): interpola linearmente de
 * `BREACH_BLINK_START_MS` a `BREACH_BLINK_END_MS` conforme o tempo esvazia.
 */
export function breachBlinkIntervalMs(
  remainingMs: number,
  totalMs: number,
): number {
  const progress = breachProgress(remainingMs, totalMs);
  return Math.round(
    BREACH_BLINK_START_MS +
      (BREACH_BLINK_END_MS - BREACH_BLINK_START_MS) * progress,
  );
}

/**
 * LED aceso determinístico no instante `elapsedMs`: metade de cada intervalo
 * fica acesa. Como o intervalo encolhe com o progresso, a piscada acelera.
 */
export function isBreachLedLit(
  elapsedMs: number,
  remainingMs: number,
  totalMs: number,
): boolean {
  const interval = breachBlinkIntervalMs(remainingMs, totalMs);
  const safeElapsed = isFiniteNumber(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  return safeElapsed % interval < interval / 2;
}
