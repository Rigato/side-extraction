import { clamp, normalizeAngle, sign } from '../../../shared/math';
import type { Facing } from '../../../shared/state';

/**
 * Matemática pura do rig modular.
 *
 * Convenções (plano, seção 5.2):
 * - ângulos em graus, 0 = direita, positivo = horário na tela (Y para baixo);
 * - normalização em (-180, 180];
 * - o corpo é espelhado por `scaleX = facing`, então o ângulo local precisa
 *   levar esse espelhamento em conta antes de rotacionar o braço.
 */
export const RIG_MATH = {
  maxTorsoLeanDegrees: 6,
  maxHeadAimInfluenceDegrees: 6,
  headAimInfluence: 0.05,
  flipThresholdDegrees: 90,
  baseRunSpeed: 360,
} as const;

/**
 * Converte um ângulo de mira no mundo para o espaço local do rig.
 *
 * Com `facing = -1` o corpo é desenhado espelhado: uma direção de mundo `a`
 * aparece no espaço local como `180 - a`. Ex.: mirar para baixo (90°) continua
 * sendo 90° localmente, e mirar para a direita (0°) vira 180° local.
 */
export function worldAimToLocal(worldAngleDegrees: number, facing: Facing): number {
  const mirrored = facing === 1 ? worldAngleDegrees : 180 - worldAngleDegrees;
  return normalizeAngle(mirrored);
}

/** O braço/arma trocam de lado (flip) quando passam de ±90° locais. */
export function isAimFlipped(localAngleDegrees: number): boolean {
  return Math.abs(localAngleDegrees) > RIG_MATH.flipThresholdDegrees;
}

export interface ArmPose {
  /** `true` quando o sprite do braço é desenhado espelhado (mira para trás). */
  flipped: boolean;
  /** Rotação local do braço, já compensando o flip de 180°. */
  rotationDegrees: number;
}

/**
 * Resolve rotação + flip do braço a partir do ângulo local.
 * A rotação devolvida ainda não compensa a inclinação do tronco; o rig subtrai
 * `torso.rotation` ao aplicar.
 */
export function resolveArmPose(localAngleDegrees: number): ArmPose {
  const local = normalizeAngle(localAngleDegrees);

  if (!isAimFlipped(local)) {
    return { flipped: false, rotationDegrees: local };
  }

  return {
    flipped: true,
    rotationDegrees: local - sign(local) * 180,
  };
}

/** Limita a inclinação base do tronco (sem o peso) a ±6°. */
export function clampTorsoLean(degrees: number): number {
  return clamp(degrees, -RIG_MATH.maxTorsoLeanDegrees, RIG_MATH.maxTorsoLeanDegrees);
}

/**
 * Inclinação local do tronco: componente da velocidade (positiva no sentido da
 * corrida) mais a inclinação extra da faixa de peso.
 */
export function torsoLeanDegrees(
  velocityX: number,
  facing: Facing,
  weightTiltDegrees: number,
): number {
  const speedLean = clampTorsoLean(
    facing * (velocityX / RIG_MATH.baseRunSpeed) * RIG_MATH.maxTorsoLeanDegrees,
  );

  return speedLean + weightTiltDegrees;
}

/** Influência suave da mira na cabeça, limitada a ±6°. */
export function headAimInfluence(localAngleDegrees: number): number {
  return clamp(
    localAngleDegrees * RIG_MATH.headAimInfluence,
    -RIG_MATH.maxHeadAimInfluenceDegrees,
    RIG_MATH.maxHeadAimInfluenceDegrees,
  );
}
