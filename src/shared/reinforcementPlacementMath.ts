/**
 * Matemática pura de posicionamento de reforços da extração ruidosa (WP4.11).
 *
 * Ajuda `deriveExtractionReinforcements` a responder três perguntas sem
 * depender de Phaser/cena:
 * - o ponto de spawn está fora do viewport da câmera?
 * - está fora da linha de visão do jogador (oclusão por `visionBlockers`)?
 * - qual direção de entrada da topologia (`left/right/top/bottom`) a sala
 *   de origem representa para a câmara de extração?
 */
import type { DoorSide, SectorConnection } from './sector';
import type { Vec2 } from './state';
import { isSegmentOccluded, type VisionRect } from './visibilityMath';

export const REINFORCEMENT_MIN_DISTANCE_PX = 650;
export const REINFORCEMENT_VIEW_TARGET_OFFSET_Y = 18;

export interface ReinforcementViewport {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const REINFORCEMENT_DIRECTIONS: readonly DoorSide[] = [
  'left',
  'right',
  'top',
  'bottom',
];

export function reinforcementDistancePx(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  return Math.hypot(ax - bx, ay - by);
}

/** `true` quando o ponto está dentro do retângulo do viewport (borda inclusiva). */
export function isPointInViewport(
  x: number,
  y: number,
  viewport: ReinforcementViewport | null | undefined,
  marginPx = 0,
): boolean {
  if (!viewport) {
    return false;
  }
  const margin = Number.isFinite(marginPx) ? Math.max(0, marginPx) : 0;
  return (
    x >= viewport.x - margin &&
    x <= viewport.x + viewport.width + margin &&
    y >= viewport.y - margin &&
    y <= viewport.y + viewport.height + margin
  );
}

/**
 * `true` quando um blocker opaco corta a linha do jogador até o ponto de
 * spawn (alvo no tronco, acima do piso, para não confundir a laje de piso).
 */
export function isSpawnOccludedFromPlayer(
  player: Vec2,
  blockers: readonly VisionRect[],
  x: number,
  y: number,
): boolean {
  if (blockers.length === 0) {
    return false;
  }
  return isSegmentOccluded(
    player,
    { x, y: y - REINFORCEMENT_VIEW_TARGET_OFFSET_Y },
    blockers,
  );
}

/** Direção da porta na sala de extração para uma conexão que a toca. */
export function connectionDirectionForExtraction(
  connection: SectorConnection,
  extractionRoomId: string,
): DoorSide | null {
  if (connection.fromRoomId === extractionRoomId) {
    return connection.fromSide;
  }
  if (connection.toRoomId === extractionRoomId) {
    return connection.toSide;
  }
  return null;
}

/** Direção geográfica do centro da sala destino em relação à origem. */
export function inferDirectionBetween(
  origin: { readonly x: number; readonly y: number },
  target: { readonly x: number; readonly y: number },
): DoorSide {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

/** Normaliza e ordena direções únicas na ordem canônica determinística. */
export function normalizeDirections(
  directions: readonly DoorSide[] | undefined,
): DoorSide[] {
  const set = new Set<DoorSide>();
  for (const direction of directions ?? []) {
    if (REINFORCEMENT_DIRECTIONS.includes(direction)) {
      set.add(direction);
    }
  }
  if (set.size === 0) {
    return ['left', 'right'];
  }
  return REINFORCEMENT_DIRECTIONS.filter((direction) => set.has(direction));
}

/**
 * Distribui os índices da onda entre todas as direções disponíveis, girando
 * o ponto de partida por onda (onda 1 usa left/right; onda 2 usa
 * right/left...). Lista vazia devolve `null`.
 */
export function directionForSpawnIndex(
  directions: readonly DoorSide[],
  index: number,
  waveIndex: number,
): DoorSide | null {
  if (directions.length === 0) {
    return null;
  }
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
  const safeWave = Number.isFinite(waveIndex) ? Math.max(0, Math.trunc(waveIndex)) : 0;
  const rotated =
    (safeIndex + (safeWave % directions.length)) % directions.length;
  return directions[rotated] ?? null;
}
