/**
 * P4/WP4.4 — posicionamento seguro de drops de inimigos.
 *
 * A causa raiz do "loot afundado" era somar um `offsetY` positivo a uma
 * posição que já estava junto dos pés: o pickup visual (pivot na base) caía
 * para dentro do tile de piso. Aqui a decisão é pura e determinística:
 *
 * 1. filtra os sólidos candidatos por proximidade HORIZONTAL em torno do
 *    inimigo (`x`, com tolerância padrão de 72 px) — um piso de outra
 *    plataforma/sala fora do alcance não pode capturar o drop (P5.4/BUG #1);
 * 2. escolhe a face superior do sólido imediatamente abaixo do ponto
 *    (`floorTopY`) — piso OU plataforma one-way — e devolve `y = floorTopY`
 *    (ou seja, `offsetY = 0`);
 * 3. aplica `offsetX` e clampa dentro do **segmento livre** daquela superfície,
 *    sem invadir paredes laterais nem escorregar para o vazio;
 * 4. sem superfície no alcance, mantém `fallbackY` (comportamento legado) e
 *    não inventa uma âncora.
 *
 * Nenhuma dependência de Phaser: só `SectorSolid`/`platformMath`/`math`.
 */
import { clamp } from './math';
import type { SectorSolid } from './sector';

export interface DropPosition {
  readonly x: number;
  readonly y: number;
}

export interface ResolveDropPositionOptions {
  /** Espalhamento horizontal aplicado ANTES do clamp (padrão `0`). */
  readonly offsetX?: number;
  /**
   * Meia-largura do pickup usada como folga contra paredes e bordas.
   * Padrão `7` (raio do losango de fallback em `LootPickup`).
   */
  readonly halfWidth?: number;
  /** Distância máxima de busca da face superior para baixo (padrão `96`). */
  readonly maxDropDistance?: number;
  /**
   * Tolerância horizontal (px) em torno do `x` do inimigo para considerar um
   * sólido como superfície candidata. `offsetX` desloca apenas o destino, não
   * a âncora de proximidade. Padrão `72`.
   */
  readonly horizontalTolerance?: number;
  /** `y` usado quando NÃO há superfície (padrão: o `y` recebido). */
  readonly fallbackY?: number;
}

/** Tolerância horizontal padrão (px) para aceitar um piso sob o inimigo. */
export const DEFAULT_DROP_HORIZONTAL_TOLERANCE_PX = 72;

interface Interval {
  readonly left: number;
  readonly right: number;
}

const DEFAULT_HALF_WIDTH = 7;
const DEFAULT_MAX_DROP_DISTANCE = 96;
/** Tolerância para tiles encostados (48 px alinhados) virarem um só segmento. */
const SEGMENT_EPSILON = 0.5;

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Une intervalos sobrepostos/encostados em segmentos contínuos de piso. */
function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.left - b.left);
  const merged: Interval[] = [];

  for (const current of sorted) {
    const last = merged[merged.length - 1];
    if (last && current.left <= last.right + SEGMENT_EPSILON) {
      merged[merged.length - 1] = {
        left: last.left,
        right: Math.max(last.right, current.right),
      };
    } else {
      merged.push({ ...current });
    }
  }

  return merged;
}

/** Segmento cujo intervalo contém `x`, ou o mais próximo quando `x` está no vazio. */
function closestInterval(intervals: readonly Interval[], x: number): Interval | null {
  let best: Interval | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const interval of intervals) {
    const distance =
      x < interval.left
        ? interval.left - x
        : x > interval.right
          ? x - interval.right
          : 0;
    if (distance < bestDistance) {
      best = interval;
      bestDistance = distance;
    }
  }

  return best;
}

/**
 * Resolve a posição exata de um pickup sobre o terreno.
 *
 * @param x centro aproximado do inimigo (`enemy:died.x`)
 * @param y altura aproximada junto aos pés / centro do corpo (`enemy:died.y`)
 * @param solids sólidos do setor (`SectorLayout.solids`), incluindo plataformas
 */
export function resolveDropPosition(
  x: number,
  y: number,
  solids: readonly SectorSolid[],
  options: ResolveDropPositionOptions = {},
): DropPosition {
  const offsetX = finiteOr(options.offsetX, 0);
  const halfWidth = Math.max(0, finiteOr(options.halfWidth, DEFAULT_HALF_WIDTH));
  const maxDrop = Math.max(0, finiteOr(options.maxDropDistance, DEFAULT_MAX_DROP_DISTANCE));
  const horizontalTolerance = Math.max(
    0,
    finiteOr(
      options.horizontalTolerance,
      DEFAULT_DROP_HORIZONTAL_TOLERANCE_PX,
    ),
  );
  const fallbackY = finiteOr(options.fallbackY, y);
  const desiredX = x + offsetX;

  const surfaces = solids.filter(
    (solid) =>
      Number.isFinite(solid.x) &&
      Number.isFinite(solid.y) &&
      solid.width > 0 &&
      solid.height > 0 &&
      solid.y >= y - SEGMENT_EPSILON &&
      solid.y <= y + maxDrop + SEGMENT_EPSILON &&
      solid.x + solid.width >= x - horizontalTolerance - SEGMENT_EPSILON &&
      solid.x <= x + horizontalTolerance + SEGMENT_EPSILON,
  );

  if (surfaces.length === 0) {
    return { x: desiredX, y: fallbackY };
  }

  let floorTopY = Number.POSITIVE_INFINITY;
  for (const solid of surfaces) {
    floorTopY = Math.min(floorTopY, solid.y);
  }

  const runs = mergeIntervals(
    surfaces
      .filter((solid) => Math.abs(solid.y - floorTopY) <= SEGMENT_EPSILON)
      .map((solid) => ({ left: solid.x, right: solid.x + solid.width })),
  );
  const run = closestInterval(runs, desiredX);
  if (!run) {
    return { x: desiredX, y: floorTopY };
  }

  let free: Interval[] = [
    { left: run.left + halfWidth, right: run.right - halfWidth },
  ];

  // Paredes/frágeis que se erguem ACIMA da superfície cortam a faixa onde o
  // pickup vive. Tiles na mesma altura são piso (não bloqueiam). Cada obstáculo
  // subtrai sua faixa (com folga de `halfWidth`) dos intervalos livres.
  const bandTop = floorTopY - Math.max(halfWidth * 2, 14);
  for (const solid of solids) {
    if (Math.abs(solid.y - floorTopY) <= SEGMENT_EPSILON) {
      continue;
    }
    if (solid.y >= floorTopY - SEGMENT_EPSILON) {
      continue;
    }
    if (solid.y + solid.height <= bandTop) {
      continue;
    }

    const banLeft = solid.x - halfWidth;
    const banRight = solid.x + solid.width + halfWidth;
    const next: Interval[] = [];
    for (const interval of free) {
      if (banRight <= interval.left || banLeft >= interval.right) {
        next.push(interval);
        continue;
      }
      if (banLeft > interval.left) {
        next.push({ left: interval.left, right: Math.min(interval.right, banLeft) });
      }
      if (banRight < interval.right) {
        next.push({ left: Math.max(interval.left, banRight), right: interval.right });
      }
    }
    free = next;
    if (free.length === 0) {
      break;
    }
  }

  const chosen =
    closestInterval(free, desiredX) ??
    { left: run.left + halfWidth, right: run.right - halfWidth };
  return { x: clamp(desiredX, chosen.left, chosen.right), y: floorTopY };
}
