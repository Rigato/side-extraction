/**
 * Matemática pura dos pontos de extração (sem Phaser).
 *
 * Convenção de âncoras (WP1 + plano §10.8):
 * - `SectorExtractionPoint.x/y` é a BASE do beacon, apoiada no piso (não o
 *   centro do visual de 96 px).
 * - O raio de 64 px é medido do CENTRO do corpo do jogador (`Player.center`,
 *   ~39 px acima dos pés) até essa base. Na prática, um jogador em pé no mesmo
 *   piso alcança ~50 px na horizontal; deitado/agachado muda pouco porque o
 *   centro do collider desce só 13 px.
 *
 * Todos os limites são inclusivos (`<=`) e valores não finitos nunca estão no
 * raio. Este módulo não importa Phaser nem React.
 */
import { RAID_CONFIG } from '../../shared/raid';
import type { Vec2 } from '../../shared/state';

/**
 * Escala de apresentação do mundo: 48 px = 1 m (mesmo valor de
 * `PX_PER_METER` em `src/ui/raid/resultViewMath.ts`). O plano de jogo continua
 * em px; metros existem só para HUD/resultado.
 */
export const PIXELS_PER_METER = 48;

/** Âncora mínima de extração: id estável + base do beacon no piso. */
export interface ExtractionAnchor {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface NearestExtraction {
  readonly id: string;
  /** Distância euclidiana até a base do beacon, em px. */
  readonly dist: number;
}

function isFinitePoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

/**
 * `true` quando o centro do jogador está a até `radiusPx` da base do beacon.
 *
 * Borda inclusiva: exatamente `radiusPx` conta. A distância é euclidiana
 * (diagonal não é aproximada por Manhattan) e não depende da altura visual do
 * beacon. Raio não finito/negativo nunca inclui o ponto.
 */
export function isPlayerWithin(
  px: number,
  py: number,
  point: { readonly x: number; readonly y: number },
  radiusPx: number,
): boolean {
  if (!isFinitePoint(px, py) || !isFinitePoint(point.x, point.y)) {
    return false;
  }
  if (!Number.isFinite(radiusPx) || radiusPx < 0) {
    return false;
  }

  const dx = point.x - px;
  const dy = point.y - py;
  return dx * dx + dy * dy <= radiusPx * radiusPx;
}

/**
 * `true` quando o centro do jogador está a até `RAID_CONFIG.extractionRadiusPx`
 * (64 px) da base do beacon. Borda inclusiva: exatamente 64 px conta.
 *
 * A distância é euclidiana (diagonal não é aproximada por Manhattan) e não
 * depende da altura visual do beacon.
 */
export function isPlayerInRange(
  px: number,
  py: number,
  point: { readonly x: number; readonly y: number },
): boolean {
  return isPlayerWithin(px, py, point, RAID_CONFIG.extractionRadiusPx);
}

/**
 * Ponto de extração mais próximo do centro do jogador.
 *
 * Diferente de `isPlayerInRange`, não filtra por raio: serve ao HUD de
 * proximidade (distância até mesmo quando longe). Empates mantêm o primeiro
 * ponto da lista (seleção estável, portanto determinística pela ordem do
 * layout). Pontos com coordenadas não finitas são ignorados; lista vazia ou
 * centro inválido devolvem `null`.
 */
export function nearestExtraction(
  center: Vec2,
  points: readonly ExtractionAnchor[],
): NearestExtraction | null {
  if (!isFinitePoint(center.x, center.y)) {
    return null;
  }

  let best: NearestExtraction | null = null;
  let bestDistanceSquared = Number.POSITIVE_INFINITY;

  for (const point of points) {
    if (!isFinitePoint(point.x, point.y)) {
      continue;
    }

    const dx = point.x - center.x;
    const dy = point.y - center.y;
    const distanceSquared = dx * dx + dy * dy;

    if (distanceSquared < bestDistanceSquared) {
      best = { id: point.id, dist: Math.sqrt(distanceSquared) };
      bestDistanceSquared = distanceSquared;
    }
  }

  return best;
}

/**
 * Progresso do canal de extração em `[0, 1]` para barras de HUD.
 *
 * `heldMs / RAID_CONFIG.extractionChannelMs`, saturado em 1. Negativo, `NaN`
 * e infinito viram 0 (o canal nunca começa com lixo).
 */
export function channelProgress(heldMs: number): number {
  if (!Number.isFinite(heldMs) || heldMs <= 0) {
    return 0;
  }

  return Math.min(1, heldMs / RAID_CONFIG.extractionChannelMs);
}

/**
 * Converte distância em px para "metros" de apresentação (48 px = 1 m).
 *
 * `null` (sem ponto), negativo e não finito devolvem `null`; `0` devolve `0`.
 * O valor não é arredondado — o arredondamento/formatador é da UI.
 */
export function proximityMeters(distancePx: number | null): number | null {
  if (
    distancePx === null ||
    !Number.isFinite(distancePx) ||
    distancePx < 0
  ) {
    return null;
  }

  return distancePx / PIXELS_PER_METER;
}
