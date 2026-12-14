/**
 * Matemática pura do Pet/Drone "Mula-01" (WP1.4).
 *
 * O companheiro flutua atrás do operador, suaviza o deslocamento e alterna
 * entre descanso/deslocamento com histerese (sem piscar a cada frame). Tudo
 * aqui é testável em Node — nenhuma dependência de Phaser ou React.
 *
 * Os sprites nativos olham para a DIREITA; `petFlipX` traduz o facing do
 * operador para o `flipX` do sprite.
 */
import type { Facing } from './state';

export interface PetPoint {
  readonly x: number;
  readonly y: number;
}

export interface PetBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export type PetMotion = 'idle' | 'move';

/** Chaves canônicas dos sprites publicados pelo catálogo (P1). */
export const PET_SPRITE_KEYS = {
  idle: 'pet_companion_idle',
  move: 'pet_companion_move',
} as const;

/** Constantes de leitura/feel do drone; a cena pode ajustar via opções. */
export const PET_MATH = {
  /** Distância horizontal do operador (atrás do facing). */
  followOffsetX: 26,
  /** Altura do centro do drone acima dos pés do operador. */
  followOffsetY: 46,
  /** Suavização exponencial: fração do erro corrigida por segundo. */
  smoothingRatePerSec: 9,
  /** Teto de velocidade para o drone não "teleportar" em rampas/grapple. */
  maxSpeedPxPerSec: 520,
  /** Distância que entra em `move` (px). */
  moveEnterPx: 6,
  /** Distância que volta para `idle` (px) — histerese. */
  moveExitPx: 1.5,
  /** Amplitude e período do hover vertical. */
  hoverAmplitudePx: 3,
  hoverPeriodMs: 2200,
  /** Margem usada pelo clamp contra as bordas da câmera/mundo. */
  boundMarginPx: 12,
} as const;

/** Ponto-alvo do drone: atrás do operador e acima dos pés. */
export function petFollowTarget(
  player: PetPoint,
  facing: Facing,
  options: { readonly offsetX?: number; readonly offsetY?: number } = {},
): PetPoint {
  const offsetX = options.offsetX ?? PET_MATH.followOffsetX;
  const offsetY = options.offsetY ?? PET_MATH.followOffsetY;
  return { x: player.x - facing * offsetX, y: player.y - offsetY };
}

/** Offset vertical do hover (senoide suave em torno de 0). */
export function hoverOffsetPx(
  elapsedMs: number,
  amplitude: number = PET_MATH.hoverAmplitudePx,
  periodMs: number = PET_MATH.hoverPeriodMs,
): number {
  const elapsed = Number.isFinite(elapsedMs) ? elapsedMs : 0;
  const period = periodMs > 0 ? periodMs : PET_MATH.hoverPeriodMs;
  const safeAmplitude = Number.isFinite(amplitude) ? amplitude : 0;
  return Math.sin((elapsed / period) * Math.PI * 2) * safeAmplitude;
}

/**
 * Estado de locomoção com histerese: entra em `move` acima de `moveEnterPx` e
 * só volta a `idle` abaixo de `moveExitPx`.
 */
export function petMotionState(
  distancePx: number,
  previous: PetMotion = 'idle',
): PetMotion {
  const distance = Number.isFinite(distancePx) ? distancePx : 0;

  if (previous === 'move') {
    return distance > PET_MATH.moveExitPx ? 'move' : 'idle';
  }

  return distance >= PET_MATH.moveEnterPx ? 'move' : 'idle';
}

/** Os sprites olham para a direita: andar para a esquerda espelha. */
export function petFlipX(facing: Facing): boolean {
  return facing === -1;
}

export interface PetStepOptions {
  readonly smoothingRatePerSec?: number;
  readonly maxSpeedPxPerSec?: number;
  readonly previousMotion?: PetMotion;
}

export interface PetStepResult {
  readonly x: number;
  readonly y: number;
  readonly motion: PetMotion;
  /** Distância até o alvo ANTES do passo (usada só para a leitura de estado). */
  readonly distancePx: number;
}

/**
 * Passo de suavização até `target`, limitado por velocidade.
 *
 * Usa `1 - e^(-rate·dt)` (independente de framerate) e clampa o deslocamento
 * por `maxSpeed·dt`. `dt` é limitado a 100 ms para um tab travado não saltar.
 */
export function stepPetFollow(
  pet: PetPoint,
  target: PetPoint,
  deltaMs: number,
  options: PetStepOptions = {},
): PetStepResult {
  const dtMs = Math.min(Math.max(Number.isFinite(deltaMs) ? deltaMs : 0, 0), 100);
  const dt = dtMs / 1000;
  const dx = target.x - pet.x;
  const dy = target.y - pet.y;
  const distancePx = Math.hypot(dx, dy);
  const motion = petMotionState(distancePx, options.previousMotion ?? 'idle');

  if (dt <= 0 || distancePx === 0) {
    return { x: pet.x, y: pet.y, motion, distancePx };
  }

  const rate = Math.max(0, options.smoothingRatePerSec ?? PET_MATH.smoothingRatePerSec);
  const factor = 1 - Math.exp(-rate * dt);
  let stepX = dx * factor;
  let stepY = dy * factor;

  const maxStep =
    Math.max(0, options.maxSpeedPxPerSec ?? PET_MATH.maxSpeedPxPerSec) * dt;
  const stepLength = Math.hypot(stepX, stepY);
  if (stepLength > maxStep && stepLength > 0) {
    const scale = maxStep / stepLength;
    stepX *= scale;
    stepY *= scale;
  }

  const nextX = pet.x + stepX;
  const nextY = pet.y + stepY;
  const remaining = Math.hypot(target.x - nextX, target.y - nextY);

  // Evita "creep" infinito de sub-pixel quando já está praticamente no alvo.
  if (remaining < 0.25) {
    return { x: target.x, y: target.y, motion, distancePx };
  }

  return { x: nextX, y: nextY, motion, distancePx };
}

/** Mantém o drone dentro dos limites do mundo/câmera. */
export function clampPetToBounds(point: PetPoint, bounds: PetBounds): PetPoint {
  const minX = Math.min(bounds.minX, bounds.maxX);
  const maxX = Math.max(bounds.minX, bounds.maxX);
  const minY = Math.min(bounds.minY, bounds.maxY);
  const maxY = Math.max(bounds.minY, bounds.maxY);

  return {
    x: Math.min(Math.max(point.x, minX), maxX),
    y: Math.min(Math.max(point.y, minY), maxY),
  };
}
