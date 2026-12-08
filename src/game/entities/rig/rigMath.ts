import type { Point } from '../../../shared/assets';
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
 * Geometria de montagem do rig de 3 cabeças (80 px no total).
 *
 * As dimensões dos ossos vêm do catálogo; aqui ficam apenas as constantes de
 * encaixe que precisam fechar a corrente: quadril, afastamento das pernas e
 * pose de agachamento. O teste do catálogo verifica que a soma fecha em 80 px.
 */
export const RIG_PROPORTIONS = {
  /** Altura do quadril acima dos pés: 13 (coxa) + 13 (canela) = 26. */
  hipY: -26,
  /** Afastamento lateral dos quadris; as duas pernas ficam dentro do tronco. */
  legStanceX: 4,
} as const;

/** Ajustes de pose que não alteram a geometria do catálogo. */
export const RIG_POSE = {
  crouchScale: 0.7,
  crouchTorsoLeanDegrees: 26,
  /**
   * Fração do alcance do braço usada como alvo da mão da pistola. Mantém o
   * cotovelo dobrado e a mão à frente do peito em vez de esticar o braço.
   */
  pistolReachRatio: 0.62,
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
 * Resolve rotação + flip do braço a partir do ângulo local, na convenção
 * histórica em que o container do braço gira pelo ângulo da mira.
 *
 * O rig atual usa IK de dois ossos; esta função permanece como a regra pura
 * de flip em ±90° (e é coberta pelos testes), sem participar da pose da arma.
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

/**
 * Alvo da mão para uma arma longa.
 *
 * A coronha (`stock`, relativa ao grip) deve cair no apoio do torso. O grip
 * fica no alvo da mão; com o braço espelhado, o sprite da arma também é
 * espelhado e o Y local inverte no espaço visual, daí o offset efetivo.
 */
export function weaponHandTarget(
  support: Point,
  stockLocal: Point,
  aimDegrees: number,
  flipped: boolean,
): Point {
  const effectiveStock: Point = flipped
    ? { x: stockLocal.x, y: -stockLocal.y }
    : stockLocal;
  const rotatedStock = rotatePoint(effectiveStock, aimDegrees);
  return {
    x: support.x - rotatedStock.x,
    y: support.y - rotatedStock.y,
  };
}

export interface ElbowIkSolution {
  /** `true` quando o alvo estava dentro do alcance e não precisou ser limitado. */
  readonly reachable: boolean;
  /** Direção do braço superior no espaço local, em graus. */
  readonly upperAngleDegrees: number;
  /** Direção do antebraço no espaço local, em graus. */
  readonly lowerAngleDegrees: number;
  /** Flexão relativa do cotovelo (`lower - upper`), em graus. */
  readonly elbowBendDegrees: number;
  /** Posição do cotovelo no espaço local. */
  readonly elbow: Point;
  /** Posição da mão (o alvo, limitado ao alcance), no espaço local. */
  readonly hand: Point;
}

const IK_EPSILON = 1e-6;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * IK de dois ossos com o cotovelo para baixo.
 *
 * Resolve o triângulo ombro-cotovelo-mão no espaço local (Y para baixo). Das
 * duas interseções possíveis, escolhe a que fica do lado de baixo da linha
 * ombro-mão. Alvos fora do alcance são limitados: longe demais, o braço
 * estica na direção do alvo; perto demais, o antebraço dobra sobre o braço.
 * Alvo exatamente no ombro usa "para baixo" como direção degenerada.
 */
export function solveElbowDown(
  shoulder: Point,
  target: Point,
  upperLen: number,
  lowerLen: number,
): ElbowIkSolution {
  const upper = Math.max(upperLen, IK_EPSILON);
  const lower = Math.max(lowerLen, IK_EPSILON);
  const dx = target.x - shoulder.x;
  const dy = target.y - shoulder.y;
  const rawDistance = Math.hypot(dx, dy);
  const minReach = Math.abs(upper - lower);
  const maxReach = upper + lower;
  const reachable =
    rawDistance >= minReach - IK_EPSILON && rawDistance <= maxReach + IK_EPSILON;
  const distance = clamp(rawDistance, minReach, maxReach);

  // Alvo no ombro: sem direção definida; usa "para baixo".
  const direction = rawDistance > IK_EPSILON ? Math.atan2(dy, dx) : Math.PI / 2;
  const dirX = Math.cos(direction);
  const dirY = Math.sin(direction);

  if (distance <= IK_EPSILON) {
    // Braços de mesmo comprimento com o alvo no ombro: dobra total.
    return {
      reachable,
      upperAngleDegrees: 90,
      lowerAngleDegrees: -90,
      elbowBendDegrees: -180,
      elbow: { x: shoulder.x, y: shoulder.y + upper },
      hand: { x: shoulder.x, y: shoulder.y },
    };
  }

  // Projeção do cotovelo sobre a linha ombro-mão e meia-corda perpendicular.
  const along = (distance * distance + upper * upper - lower * lower) / (2 * distance);
  const perpendicular = Math.sqrt(Math.max(0, upper * upper - along * along));

  // (-dirY, dirX) aponta para baixo quando a linha aponta para +X. O sinal
  // garante que o deslocamento do cotovelo tenha componente Y não negativa.
  const perpX = -dirY;
  const perpY = dirX;
  const side = perpY >= 0 ? 1 : -1;

  const elbow: Point = {
    x: shoulder.x + dirX * along + side * perpX * perpendicular,
    y: shoulder.y + dirY * along + side * perpY * perpendicular,
  };
  const hand: Point = {
    x: shoulder.x + dirX * distance,
    y: shoulder.y + dirY * distance,
  };

  const upperAngleDegrees =
    Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x) * RAD_TO_DEG;
  const lowerAngleDegrees =
    Math.atan2(hand.y - elbow.y, hand.x - elbow.x) * RAD_TO_DEG;

  return {
    reachable,
    upperAngleDegrees: normalizeAngle(upperAngleDegrees),
    lowerAngleDegrees: normalizeAngle(lowerAngleDegrees),
    elbowBendDegrees: normalizeAngle(lowerAngleDegrees - upperAngleDegrees),
    elbow,
    hand,
  };
}
