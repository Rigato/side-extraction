import type { Point } from '../../../shared/assets';
import { clamp, normalizeAngle, sign } from '../../../shared/math';
import type { Facing } from '../../../shared/state';

/**
 * Matemática pura do rig Chibi 1.6H.
 *
 * Convenções:
 * - ângulos em graus, 0 = direita, positivo = horário na tela (Y para baixo);
 * - normalização em (-180, 180];
 * - o corpo é espelhado por `scaleX = facing`; o ângulo local precisa levar
 *   esse espelhamento em conta antes de rotacionar a arma/hand.
 */
export const RIG_MATH = {
  flipThresholdDegrees: 90,
  baseRunSpeed: 360,
} as const;

/**
 * Compensação das poses extremas de mira (handoff v0.8 §4, WP0.1).
 *
 * Em -90° (cima) a órbita radial ergueria a empunhadura e o cano atravessaria
 * o capacete Chibi; em +90° (baixo) o cano afundaria abaixo da linha dos pés
 * (y = 0). A compensação substitui suavemente o offset radial por um offset
 * seguro conforme `|sin(ângulo)|` se aproxima de 1 (a partir de ~58°).
 */
export const AIM_EXTREME = {
  /** |sin| a partir do qual a compensação começa a entrar. */
  onsetSin: 0.85,
  /** -90°: empurra a arma à frente da silhueta sem erguer a empunhadura. */
  upForwardPx: 14,
  upVerticalPx: 3,
  /** +90°: ergue a empunhadura para o cano ficar acima da linha dos pés. */
  downForwardPx: 3,
  downVerticalPx: -10,
} as const;

/**
 * Geometria do Chibi 1.6H (52 px montado, pés em y = 0).
 *
 * `body` tem 44 px (cabeça ~32 + tronco ~12) e ancora a base em `bodyBaseY`;
 * as botas de 10 px deixam 8 px visíveis e 2 px de sobreposição sob o corpo.
 */
export const CHIBI_PROPORTIONS = {
  totalHeight: 52,
  headVisualHeight: 32,
  bodyBaseY: -8,
  footStanceX: 5,
  crouchFootStanceX: 7,
  eyeHeight: 34,
  crouchEyeHeight: 24,
} as const;

/** Ajustes de pose/animação que não alteram a geometria do catálogo. */
export const CHIBI_POSE = {
  longWeaponOrbitRadius: 4,
  pistolOrbitRadius: 7,
  recoilKickPx: 5,
  recoilKickDegrees: 7,
  recoilDecayRate: 18,
  crouchBodyOffsetY: 8,
  crouchScaleX: 1.1,
  crouchScaleY: 0.8,
  crouchLeanDegrees: 8,
  jumpStretchScaleX: 0.88,
  jumpStretchScaleY: 1.14,
  fallStretchScaleX: 0.93,
  fallStretchScaleY: 1.07,
  landSquashScaleX: 1.18,
  landSquashScaleY: 0.82,
  landRecoverMs: 130,
  walkStrideX: 6.5,
  walkLiftY: 4.5,
  walkFootTiltDegrees: 14,
  walkBodyBobY: 2.5,
  walkBackpackLagRad: 0.55,
  walkBackpackBobY: 1.5,
  maxRunLeanDegrees: 7,
  maxWeightLeanDegrees: 8,
  maxAimBodyTiltDegrees: 5,
} as const;

/**
 * Converte um ângulo de mira no mundo para o espaço local do rig.
 *
 * Com `facing = -1` o corpo é desenhado espelhado: uma direção de mundo `a`
 * aparece no espaço local como `180 - a`.
 */
export function worldAimToLocal(worldAngleDegrees: number, facing: Facing): number {
  const mirrored = facing === 1 ? worldAngleDegrees : 180 - worldAngleDegrees;
  return normalizeAngle(mirrored);
}

/** A arma/hand trocam de lado (flip) quando passam de ±90° locais. */
export function isAimFlipped(localAngleDegrees: number): boolean {
  return Math.abs(localAngleDegrees) > RIG_MATH.flipThresholdDegrees;
}

export interface ArmPose {
  /** `true` quando o visual da arma é desenhado espelhado (mira para trás). */
  flipped: boolean;
  /** Rotação local, já compensando o flip de 180°. */
  rotationDegrees: number;
}

/** Resolve rotação + flip do conjunto arma/luvas a partir do ângulo local. */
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

/** Rotaciona um ponto local em torno da origem (Y para baixo). */
export function rotatePoint(point: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
}

/** Limite total de inclinação do corpo (corrida + peso + mira). */
export function clampChibiLean(degrees: number): number {
  const max =
    CHIBI_POSE.maxRunLeanDegrees +
    CHIBI_POSE.maxWeightLeanDegrees +
    CHIBI_POSE.maxAimBodyTiltDegrees;
  return clamp(degrees, -max, max);
}

/**
 * Inclinação local do corpo: componente da velocidade (positiva no sentido da
 * corrida) + peso + inclinação suave da mira (para baixo inclina à frente).
 */
export function chibiLeanDegrees(
  velocityX: number,
  facing: Facing,
  weightTiltDegrees: number,
  aimTiltDegrees = 0,
): number {
  const speedLean = clamp(
    (facing * (velocityX / RIG_MATH.baseRunSpeed)) * CHIBI_POSE.maxRunLeanDegrees,
    -CHIBI_POSE.maxRunLeanDegrees,
    CHIBI_POSE.maxRunLeanDegrees,
  );

  return clampChibiLean(speedLean + weightTiltDegrees + aimTiltDegrees);
}

/** Inclinação do corpo causada pela mira (positiva para baixo). */
export function aimBodyTiltDegrees(localAngleDegrees: number): number {
  const radians = (normalizeAngle(localAngleDegrees) * Math.PI) / 180;
  return clamp(
    Math.sin(radians) * CHIBI_POSE.maxAimBodyTiltDegrees,
    -CHIBI_POSE.maxAimBodyTiltDegrees,
    CHIBI_POSE.maxAimBodyTiltDegrees,
  );
}

/** Fase da passada; acelera com a velocidade e nunca anda para trás. */
export function advanceRunPhase(
  phase: number,
  velocityX: number,
  deltaSeconds: number,
): number {
  return phase + (Math.abs(velocityX) / 120) * deltaSeconds * Math.PI * 2;
}

/** Fator 0..1 da animação de corrida a partir da velocidade real. */
export function runSpeedFactor(velocityX: number): number {
  return clamp(Math.abs(velocityX) / RIG_MATH.baseRunSpeed, 0, 1);
}

export interface FootOrbitPose {
  readonly x: number;
  readonly y: number;
  readonly angleDegrees: number;
}

function cleanZero(value: number): number {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

/**
 * Órbita elíptica de uma bota: levanta só na metade positiva e nunca afunda
 * abaixo de y = 0 (a sola não atravessa o chão).
 */
export function footOrbitPose(
  phase: number,
  baseX: number,
  speedFactor: number,
): FootOrbitPose {
  const factor = clamp(speedFactor, 0, 1);
  return {
    x: baseX + Math.cos(phase) * CHIBI_POSE.walkStrideX * factor,
    y: cleanZero(-Math.max(0, Math.sin(phase)) * CHIBI_POSE.walkLiftY * factor),
    angleDegrees: Math.cos(phase) * CHIBI_POSE.walkFootTiltDegrees * factor,
  };
}

/** Bobbing vertical do corpo durante a corrida. */
export function bodyBobY(phase: number, speedFactor: number): number {
  return cleanZero(
    -Math.abs(Math.sin(phase)) * CHIBI_POSE.walkBodyBobY * clamp(speedFactor, 0, 1),
  );
}

export interface BackpackSway {
  readonly y: number;
  readonly rotationDegrees: number;
}

/** Secondary motion da mochila (atrasada em relação à passada). */
export function backpackSway(phase: number, speedFactor: number): BackpackSway {
  const factor = clamp(speedFactor, 0, 1);
  return {
    y:
      Math.sin(phase * 2 - CHIBI_POSE.walkBackpackLagRad) *
      CHIBI_POSE.walkBackpackBobY *
      factor,
    rotationDegrees:
      Math.sin(phase * 2 - CHIBI_POSE.walkBackpackLagRad) * 3 * factor,
  };
}

export interface ScalePose {
  readonly scaleX: number;
  readonly scaleY: number;
}

/** Squash & stretch no ar conforme a velocidade vertical (px/s). */
export function airStretch(velocityY: number): ScalePose {
  if (velocityY < -60) {
    return {
      scaleX: CHIBI_POSE.jumpStretchScaleX,
      scaleY: CHIBI_POSE.jumpStretchScaleY,
    };
  }
  if (velocityY > 80) {
    return {
      scaleX: CHIBI_POSE.fallStretchScaleX,
      scaleY: CHIBI_POSE.fallStretchScaleY,
    };
  }
  return { scaleX: 1, scaleY: 1 };
}

/**
 * Squash do pouso interpolado de volta para (1, 1) em `landRecoverMs`.
 * `elapsedMs < 0` (ainda não pousou) devolve a pose neutra.
 */
export function landSquash(elapsedMs: number): ScalePose {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return { scaleX: 1, scaleY: 1 };
  }

  const t = clamp(elapsedMs / CHIBI_POSE.landRecoverMs, 0, 1);
  return {
    scaleX: 1 + (CHIBI_POSE.landSquashScaleX - 1) * (1 - t),
    scaleY: 1 + (CHIBI_POSE.landSquashScaleY - 1) * (1 - t),
  };
}

/** Respiração sutil do idle. */
export function idleBreath(timeMs: number): { bobY: number; scaleX: number; scaleY: number } {
  const wave = Math.sin(timeMs * 0.0026);
  return {
    bobY: wave * 0.8,
    scaleX: 1 - wave * 0.015,
    scaleY: 1 + wave * 0.02,
  };
}

/**
 * Offset da órbita da arma a partir do `weapon_anchor`.
 *
 * Fora das extremidades mantém o offset radial original (`cos/sin * radius`).
 * Perto de ±90° interpola para um offset seguro que impede o cano de cruzar o
 * capacete (cima) ou os pés (baixo). A transição é contínua, então não há
 * "salto" visual ao girar a mira.
 */
export function weaponOrbitOffset(aimDegrees: number, radius: number): Point {
  const radians = (aimDegrees * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const base = { x: cos * radius, y: sin * radius };

  const onset = AIM_EXTREME.onsetSin;
  const weight = clamp(
    (Math.abs(sin) - onset) / (1 - onset),
    0,
    1,
  );
  if (weight <= 0) {
    return base;
  }

  // `sin < 0` => mira para cima no espaço local (Y cresce para baixo).
  const target = sin < 0
    ? { x: AIM_EXTREME.upForwardPx, y: AIM_EXTREME.upVerticalPx }
    : { x: AIM_EXTREME.downForwardPx, y: AIM_EXTREME.downVerticalPx };

  return {
    x: base.x + (target.x - base.x) * weight,
    y: base.y + (target.y - base.y) * weight,
  };
}
