import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { GrapplePhase } from '../../shared/state';

/**
 * Parâmetros do grappling hook (plano, seção 10.1; revisados no polish da
 * etapa 2).
 *
 * O alcance é o comprimento máximo do raio disparado da mão na direção do
 * cursor. O comprimento da corda sempre fica dentro de
 * `[minRopeLength, maxRange]`.
 */
export const GRAPPLE = {
  maxRange: 768,
  minRopeLength: 160,
  cooldownMs: 150,
  /** Aceleração tangencial aplicada por A/D enquanto ancorado (px/s²). */
  swingAcceleration: 1200,
  /** Recolhimento contínuo enquanto RMB/E fica pressionado (px/s). */
  reelSpeed: 900,
  /** Pixels de corda por unidade de deltaY da roda do mouse. */
  wheelReelFactor: 0.55,
  /** Tempo em fase `reeling` após um ajuste/passo de recolhimento (feedback). */
  reelVisualMs: 120,
  /**
   * Damping por frame aplicado somente à velocidade tangencial com a corda
   * taut; em folga o corpo cai livremente.
   */
  damping: 0.999,
  color: 0x4fd1c5,
} as const;

export interface GrappleRayHit {
  x: number;
  y: number;
  /** Distância em px a partir da origem do raio. */
  distance: number;
  /** Parâmetro 0..1 ao longo do segmento. */
  t: number;
}

/** AABB mínimo aceito pelo raycast; `Phaser.Geom.Rectangle` é compatível. */
export interface SolidBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface SweptBox {
  /** Metade da largura do collider (já sem o epsilon de folga). */
  readonly halfWidth: number;
  /** Altura do collider (em pé ou agachado). */
  readonly height: number;
}

/** Resultado de uma tentativa de mudar o comprimento da corda. */
export interface RopeChange {
  /** Comprimento resultante (igual ao atual quando bloqueado). */
  readonly length: number;
  /** `true` quando o encurtamento cruzaria um sólido. */
  readonly blocked: boolean;
}

/** Ação resolvida pela borda de pressionar do botão/tecla do grapple. */
export type GrapplePressAction = 'attach' | 'release' | 'busy' | 'none';

const RAY_EPSILON = 0.0001;
const AIM_EPSILON = 1e-6;
const ROPE_EPSILON = 0.0001;
const SWEEP_EPSILON = 0.02;

/** Interseção de um segmento com um AABB. Devolve `t` (0..1) ou `null`. */
function segmentRectangleT(
  origin: Point,
  delta: Point,
  rect: SolidBounds,
): number | null {
  let tMin = 0;
  let tMax = 1;

  const axes = [
    { origin: origin.x, direction: delta.x, min: rect.left, max: rect.right },
    { origin: origin.y, direction: delta.y, min: rect.top, max: rect.bottom },
  ];

  for (const axis of axes) {
    if (Math.abs(axis.direction) < 1e-9) {
      if (axis.origin < axis.min || axis.origin > axis.max) {
        return null;
      }
      continue;
    }

    let t1 = (axis.min - axis.origin) / axis.direction;
    let t2 = (axis.max - axis.origin) / axis.direction;

    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }

    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);

    if (tMin > tMax) {
      return null;
    }
  }

  // Origem dentro de um sólido não é uma âncora válida.
  return tMin > RAY_EPSILON ? tMin : null;
}

/**
 * Raycast de um segmento contra os retângulos sólidos da sala.
 * Devolve a interseção mais próxima ou `null` se nenhum sólido for atingido.
 */
export function raycastSolids(
  origin: Point,
  target: Point,
  solids: readonly SolidBounds[],
): GrappleRayHit | null {
  const delta = { x: target.x - origin.x, y: target.y - origin.y };
  let best: GrappleRayHit | null = null;

  for (const solid of solids) {
    const t = segmentRectangleT(origin, delta, solid);
    if (t === null) {
      continue;
    }

    if (best === null || t < best.t) {
      best = {
        x: origin.x + delta.x * t,
        y: origin.y + delta.y * t,
        distance: Math.hypot(delta.x * t, delta.y * t),
        t,
      };
    }
  }

  return best;
}

/**
 * Raycast direcional do grappling: calcula a direção normalizada de `origin`
 * para `aim` e estende o raio até `maxRange`, independentemente de onde o
 * cursor parou. O gancho prende no primeiro sólido ao longo da mira mesmo que
 * o cursor esteja no vazio antes ou depois dele; se o cursor estiver além do
 * alcance, o raio termina em `maxRange`.
 *
 * Devolve `null` quando a mira coincide com a origem (direção indefinida),
 * quando `maxRange` não é positivo ou quando nenhum sólido é atingido.
 */
export function raycastInDirection(
  origin: Point,
  aim: Point,
  maxRange: number,
  solids: readonly SolidBounds[],
): GrappleRayHit | null {
  const dx = aim.x - origin.x;
  const dy = aim.y - origin.y;
  const aimLength = Math.hypot(dx, dy);

  if (aimLength < AIM_EPSILON || maxRange <= 0) {
    return null;
  }

  const directionX = dx / aimLength;
  const directionY = dy / aimLength;

  return raycastSolids(
    origin,
    {
      x: origin.x + directionX * maxRange,
      y: origin.y + directionY * maxRange,
    },
    solids,
  );
}

/** Comprimento inicial da corda a partir da distância dos pés até a âncora. */
export function initialRopeLength(distance: number): number {
  return clamp(distance, GRAPPLE.minRopeLength, GRAPPLE.maxRange);
}

/** `true` quando a distância alcança o comprimento; folga é estritamente menor. */
export function isRopeTaut(distance: number, ropeLength: number): boolean {
  return distance >= ropeLength;
}

/**
 * Ponto dos pés na corda esticada para um comprimento.
 *
 * Em folga devolve a posição atual: encurtar a corda ainda não move o corpo.
 */
export function tautTarget(
  anchor: Point,
  position: Point,
  ropeLength: number,
): Point {
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= ropeLength || distance < ROPE_EPSILON) {
    return { x: position.x, y: position.y };
  }

  return {
    x: anchor.x + (dx / distance) * ropeLength,
    y: anchor.y + (dy / distance) * ropeLength,
  };
}

/**
 * Comprimento após um passo de recolhimento contínuo. Nunca estende: sem
 * `deltaSeconds` positivo mantém o comprimento atual.
 */
export function reelRopeLength(
  currentLength: number,
  deltaSeconds: number,
): number {
  const current = clamp(
    currentLength,
    GRAPPLE.minRopeLength,
    GRAPPLE.maxRange,
  );

  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return current;
  }

  return clamp(
    current - GRAPPLE.reelSpeed * deltaSeconds,
    GRAPPLE.minRopeLength,
    current,
  );
}

/**
 * Remove a componente radial da velocidade quando a corda está taut e
 * preserva a tangencial. Em folga devolve a velocidade original, deixando a
 * gravidade agir livremente.
 */
export function constrainRopeVelocity(
  velocity: Point,
  anchor: Point,
  position: Point,
  ropeLength: number,
): Point {
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const distance = Math.hypot(dx, dy);

  if (distance < ROPE_EPSILON || !isRopeTaut(distance, ropeLength)) {
    return { x: velocity.x, y: velocity.y };
  }

  const nx = dx / distance;
  const ny = dy / distance;
  const radial = velocity.x * nx + velocity.y * ny;

  return {
    x: velocity.x - radial * nx,
    y: velocity.y - radial * ny,
  };
}

/**
 * Direção tangente unitária para A/D bombear o balanço em qualquer ângulo.
 * O sentido é escolhido para acompanhar o eixo pressionado; o resultado é
 * sempre perpendicular à corda.
 */
export function swingTangent(
  anchor: Point,
  position: Point,
  axis: -1 | 1,
): Point {
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const distance = Math.hypot(dx, dy);

  if (distance < AIM_EPSILON) {
    return { x: axis, y: 0 };
  }

  const nx = dx / distance;
  const ny = dy / distance;
  let tx = -ny;
  let ty = nx;

  if (tx * axis < 0 || (Math.abs(tx) < AIM_EPSILON && axis < 0)) {
    tx = -tx;
    ty = -ty;
  }

  return { x: tx, y: ty };
}

/**
 * Resolve a borda de pressionar do grapple a partir da fase e do histórico.
 *
 * Manter o botão pressionado depois do engate não gera nova borda (o
 * recolhimento contínuo assume); soltar também não solta a corda. Uma nova
 * borda solta a corda, preservando o toggle. Durante o cooldown a pressão é
 * ignorada com feedback.
 */
export function grapplePressAction(
  phase: GrapplePhase,
  held: boolean,
  wasHeld: boolean,
): GrapplePressAction {
  if (!held || wasHeld) {
    return 'none';
  }

  switch (phase) {
    case 'idle':
      return 'attach';
    case 'attached':
    case 'reeling':
      return 'release';
    case 'cooldown':
      return 'busy';
  }
}

/**
 * Testa se o collider do player pode transladar de `start` até `target` sem
 * sobrepor nenhum sólido.
 *
 * A caixa é varrida de forma contínua: para cada sólido, expandimos o
 * retângulo pelas meias-extensões do collider e testamos o segmento dos pés
 * contra o retângulo expandido. Isso é exato para translação AABB e não deixa
 * uma viga/parede fina escapar entre amostras fixas.
 *
 * Sólidos que já contêm o ponto inicial são ignorados: o player pode sair de
 * uma sobreposição existente (ex.: correção do Arcade no frame anterior).
 */
export function pathClearsSolids(
  start: Point,
  target: Point,
  solids: readonly SolidBounds[],
  box: SweptBox,
  epsilon = SWEEP_EPSILON,
): boolean {
  const delta = { x: target.x - start.x, y: target.y - start.y };
  const contactEpsilon = 0.0001;

  for (const solid of solids) {
    const expanded = {
      left: solid.left - box.halfWidth + epsilon + contactEpsilon,
      right: solid.right + box.halfWidth - epsilon - contactEpsilon,
      top: solid.top + epsilon + contactEpsilon,
      bottom: solid.bottom + box.height - epsilon - contactEpsilon,
    };

    if (expanded.right <= expanded.left || expanded.bottom <= expanded.top) {
      continue;
    }

    const startInside =
      start.x > expanded.left &&
      start.x < expanded.right &&
      start.y > expanded.top &&
      start.y < expanded.bottom;

    if (startInside) {
      continue;
    }

    if (segmentRectangleT(start, delta, expanded) !== null) {
      return false;
    }
  }

  return true;
}

/**
 * Tenta mudar o comprimento da corda validando o destino do encurtamento
 * contra os sólidos. Se o novo ponto taut cruzar uma viga/parede, mantém o
 * comprimento atual e sinaliza o bloqueio. Estender é sempre permitido: o
 * corpo não se move ao ganhar folga.
 */
export function attemptRopeChange(
  anchor: Point,
  position: Point,
  currentLength: number,
  requestedLength: number,
  solids: readonly SolidBounds[],
  box: SweptBox,
  epsilon = SWEEP_EPSILON,
): RopeChange {
  const targetLength = clamp(
    requestedLength,
    GRAPPLE.minRopeLength,
    GRAPPLE.maxRange,
  );

  if (targetLength >= currentLength) {
    return { length: targetLength, blocked: false };
  }

  const target = tautTarget(anchor, position, targetLength);

  if (!pathClearsSolids(position, target, solids, box, epsilon)) {
    return { length: currentLength, blocked: true };
  }

  return { length: targetLength, blocked: false };
}

/**
 * Ajusta a corda pela roda do mouse: `deltaY < 0` (scroll up) recolhe e
 * `deltaY > 0` (scroll down) solta, sempre dentro dos limites.
 */
export function wheelRopeLength(currentLength: number, deltaY: number): number {
  return clamp(
    currentLength + deltaY * GRAPPLE.wheelReelFactor,
    GRAPPLE.minRopeLength,
    GRAPPLE.maxRange,
  );
}
