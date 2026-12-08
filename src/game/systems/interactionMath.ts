/**
 * Matemática pura de interação por proximidade.
 *
 * O raio de interação é medido dos pés do jogador até o ponto de interação do
 * alvo (centro de um container/pickup). O limite é inclusivo: exatamente
 * `rangePx` ainda interage. Nenhuma função importa Phaser ou React.
 */
import type { Vec2 } from '../../shared/state';

/** Alcance de interação do plano (seção 5.5): até 72 px. */
export const INTERACTION_RANGE_PX = 72;

export interface InteractionCandidate {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface NearestInteraction<T extends InteractionCandidate> {
  readonly target: T;
  readonly distance: number;
}

function isFinitePoint(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Distância ao quadrado; evita `sqrt` em comparações de proximidade. */
export function interactionDistanceSquared(origin: Vec2, target: Vec2): number {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  return dx * dx + dy * dy;
}

/** Distância euclidiana entre dois pontos. */
export function interactionDistance(origin: Vec2, target: Vec2): number {
  return Math.sqrt(interactionDistanceSquared(origin, target));
}

/**
 * `true` quando o alvo está dentro do alcance (borda inclusiva).
 * Pontos/raios não finitos ou raio negativo nunca interagem.
 */
export function isWithinInteractionRange(
  origin: Vec2,
  target: Vec2,
  rangePx: number = INTERACTION_RANGE_PX,
): boolean {
  if (!isFinitePoint(origin) || !isFinitePoint(target)) {
    return false;
  }

  if (!Number.isFinite(rangePx) || rangePx < 0) {
    return false;
  }

  return interactionDistanceSquared(origin, target) <= rangePx * rangePx;
}

/**
 * Alvo mais próximo dentro do alcance.
 *
 * Empates mantêm o primeiro candidato da lista (seleção estável). Candidatos
 * com coordenadas não finitas são ignorados; lista vazia devolve `null`.
 */
export function nearestInteraction<T extends InteractionCandidate>(
  origin: Vec2,
  candidates: readonly T[],
  rangePx: number = INTERACTION_RANGE_PX,
): NearestInteraction<T> | null {
  if (!isFinitePoint(origin) || !Number.isFinite(rangePx) || rangePx < 0) {
    return null;
  }

  const maxDistanceSquared = rangePx * rangePx;
  let best: NearestInteraction<T> | null = null;
  let bestDistanceSquared = maxDistanceSquared;

  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) {
      continue;
    }

    const dx = candidate.x - origin.x;
    const dy = candidate.y - origin.y;
    const distanceSquared = dx * dx + dy * dy;

    if (distanceSquared > maxDistanceSquared) {
      continue;
    }

    if (best === null || distanceSquared < bestDistanceSquared) {
      best = {
        target: candidate,
        distance: Math.sqrt(distanceSquared),
      };
      bestDistanceSquared = distanceSquared;
    }
  }

  return best;
}
