import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';

/**
 * Parâmetros do grappling hook (plano, seção 10.1, revisados no R2).
 *
 * O alcance é medido da mão até o alvo do cursor. O comprimento da corda
 * sempre fica dentro de `[minRopeLength, maxRange]`.
 */
export const GRAPPLE = {
  maxRange: 1280,
  minRopeLength: 160,
  cooldownMs: 150,
  /** Aceleração horizontal aplicada por A/D enquanto ancorado (px/s²). */
  swingAcceleration: 780,
  /** Pixels de corda por unidade de deltaY da roda do mouse. */
  wheelReelFactor: 0.55,
  /** Tempo em fase `reeling` após um ajuste de roda, para feedback no HUD. */
  reelVisualMs: 120,
  damping: 0.995,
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

const RAY_EPSILON = 0.0001;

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
 * Raycast do grappling contra os retângulos sólidos da sala.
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

/** Comprimento inicial da corda a partir da distância dos pés até a âncora. */
export function initialRopeLength(distance: number): number {
  return clamp(distance, GRAPPLE.minRopeLength, GRAPPLE.maxRange);
}

export interface SweptBox {
  /** Metade da largura do collider (já sem o epsilon de folga). */
  readonly halfWidth: number;
  /** Altura do collider (em pé ou agachado). */
  readonly height: number;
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
  epsilon = 0.02,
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
