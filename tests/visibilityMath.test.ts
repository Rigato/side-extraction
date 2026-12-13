import { describe, expect, it } from 'vitest';
import type { SectorTileKind } from '../src/shared/sector';
import {
  angleDeltaDeg,
  computeVisibilityConeRays,
  createConeRayBuffer,
  isEntityVisible,
  isPointInNearRadius,
  isPointVisible,
  isSegmentOccluded,
  LANTERN_CONE_HALF_ANGLE_DEG,
  LANTERN_CONE_RANGE_PX,
  lanternCone,
  pointInCone,
  segmentIntersectsRect,
  tileBlocksVision,
  type VisionCone,
  type VisionRect,
} from '../src/shared/visibilityMath';

const CONE: VisionCone = { angleDeg: 0, halfAngleDeg: 30, rangePx: 500 };

function blocker(
  x: number,
  y: number,
  width: number,
  height: number,
  tile: SectorTileKind = 'wall',
): VisionRect {
  return { x, y, width, height, tile };
}

describe('visibilityMath — tipos de tile', () => {
  it('bloqueia piso/parede/frágil/porta, mas não a plataforma metal', () => {
    expect(tileBlocksVision('metal')).toBe(false);
    for (const tile of ['floor', 'wall', 'fragile', 'vault_door'] as const) {
      expect(tileBlocksVision(tile)).toBe(true);
    }
  });

  it('oferece um cone padrão de lanterna nomeado', () => {
    expect(lanternCone(90)).toEqual({
      angleDeg: 90,
      halfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
      rangePx: LANTERN_CONE_RANGE_PX,
    });
    expect(LANTERN_CONE_HALF_ANGLE_DEG).toBeGreaterThan(0);
    expect(LANTERN_CONE_RANGE_PX).toBeGreaterThan(0);
  });
});

describe('visibilityMath — ângulos e cone', () => {
  it('normaliza a diferença angular para [-180, 180]', () => {
    expect(angleDeltaDeg(10, 0)).toBe(10);
    expect(angleDeltaDeg(0, 10)).toBe(-10);
    expect(angleDeltaDeg(350, 10)).toBe(-20);
    expect(angleDeltaDeg(10, 350)).toBe(20);
    expect(angleDeltaDeg(180, -180)).toBe(0);
  });

  it('aceita pontos dentro do alcance e da abertura', () => {
    expect(pointInCone({ x: 0, y: 0 }, { x: 100, y: 0 }, CONE)).toBe(true);
    expect(pointInCone({ x: 0, y: 0 }, { x: 100, y: 40 }, CONE)).toBe(true);
    expect(pointInCone({ x: 0, y: 0 }, { x: 0, y: 0 }, CONE)).toBe(true);
  });

  it('rejeita pontos fora do alcance ou da abertura', () => {
    expect(pointInCone({ x: 0, y: 0 }, { x: 501, y: 0 }, CONE)).toBe(false);
    expect(pointInCone({ x: 0, y: 0 }, { x: 0, y: 100 }, CONE)).toBe(false);
    expect(pointInCone({ x: 0, y: 0 }, { x: -100, y: 0 }, CONE)).toBe(false);
  });
});

describe('visibilityMath — segmento × retângulo', () => {
  it('detecta travessia e contato na borda', () => {
    const rect = blocker(100, -10, 20, 20);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 200, y: 0 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 100, y: 0 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 110, y: 0 }, { x: 200, y: 0 }, rect)).toBe(true);
  });

  it('não detecta segmento que passa ao lado', () => {
    const rect = blocker(100, 20, 20, 20);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 200, y: 0 }, rect)).toBe(false);
  });

  it('considera origem dentro do retângulo e segmento nulo', () => {
    const rect = blocker(0, 0, 48, 48);
    expect(segmentIntersectsRect({ x: 10, y: 10 }, { x: 200, y: 0 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 10, y: 10 }, { x: 10, y: 10 }, rect)).toBe(true);
  });
});

describe('visibilityMath — oclusão e visibilidade', () => {
  it('sólidos opacos ocluem; plataformas não', () => {
    const origin = { x: 0, y: 0 };
    const target = { x: 200, y: 0 };
    expect(isSegmentOccluded(origin, target, [blocker(100, -10, 20, 20)])).toBe(true);
    expect(isSegmentOccluded(origin, target, [blocker(100, -10, 20, 20, 'metal')])).toBe(false);
    expect(isSegmentOccluded(origin, target, [])).toBe(false);
  });

  it('respeita todos os tipos opacos e ignora metal em misturas', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 400, y: 0 };
    const blockers = [
      blocker(100, -10, 10, 20, 'metal'),
      blocker(200, -10, 10, 20, 'fragile'),
      blocker(300, -10, 10, 20, 'vault_door'),
    ];
    expect(isSegmentOccluded(from, to, blockers)).toBe(true);
    expect(
      isSegmentOccluded(from, to, blockers.filter((item) => item.tile !== 'fragile' && item.tile !== 'vault_door')),
    ).toBe(false);
  });

  it('ponto visível só se estiver no cone e sem oclusão', () => {
    const origin = { x: 0, y: 0 };
    const target = { x: 200, y: 0 };
    expect(isPointVisible(origin, target, CONE, [])).toBe(true);
    expect(isPointVisible(origin, target, CONE, [blocker(100, -5, 10, 10)])).toBe(false);
    expect(isPointVisible(origin, { x: -200, y: 0 }, CONE, [])).toBe(false);
  });

  it('entidade é visível por uma borda quando o centro está atrás de uma parede', () => {
    const origin = { x: 0, y: 0 };
    const entity = { x: 200, y: 0, radiusPx: 30 };
    const wall = blocker(100, -10, 20, 20);

    expect(isPointVisible(origin, entity, CONE, [wall])).toBe(false);
    expect(isEntityVisible(origin, entity, CONE, [wall])).toBe(true);
  });

  it('entidade sem raio usa o centro', () => {
    const origin = { x: 0, y: 0 };
    expect(isEntityVisible(origin, { x: 100, y: 0 }, CONE, [])).toBe(true);
    expect(isEntityVisible(origin, { x: 100, y: 0 }, CONE, [blocker(50, -5, 10, 10)])).toBe(
      false,
    );
  });
});

/** Referência com o array `edges` (semântica original) para a prova de equivalência. */
function referenceIntersectsRect(
  from: { x: number; y: number },
  to: { x: number; y: number },
  rect: VisionRect,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let tMin = 0;
  let tMax = 1;
  const edges: readonly (readonly [number, number])[] = [
    [-dx, from.x - rect.x],
    [dx, rect.x + rect.width - from.x],
    [-dy, from.y - rect.y],
    [dy, rect.y + rect.height - from.y],
  ];

  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > tMax) {
        return false;
      }
      if (t > tMin) {
        tMin = t;
      }
    } else {
      if (t < tMin) {
        return false;
      }
      if (t < tMax) {
        tMax = t;
      }
    }
  }
  return true;
}

describe('visibilityMath — segmento zero-alocação', () => {
  it('mantém exatamente a semântica do Liang–Barsky com array', () => {
    const rect = blocker(100, -20, 30, 40);
    const coords = [-50, -20, 0, 50, 99, 100, 115, 130, 180];

    for (const fromX of coords) {
      for (const fromY of coords) {
        for (const toX of coords) {
          for (const toY of coords) {
            const from = { x: fromX, y: fromY };
            const to = { x: toX, y: toY };
            expect(segmentIntersectsRect(from, to, rect)).toBe(
              referenceIntersectsRect(from, to, rect),
            );
          }
        }
      }
    }
  });
});

describe('visibilityMath — percepção próxima 360°', () => {
  it('vê alvo colado atrás do operador quando não há parede', () => {
    const origin = { x: 0, y: 0 };
    expect(isPointInNearRadius(origin, { x: -40, y: 0 }, 115, [])).toBe(true);
    expect(isPointInNearRadius(origin, { x: 0, y: 100 }, 115, [])).toBe(true);
  });

  it('respeita o raio e a LOS (parede esconde, metal não)', () => {
    const origin = { x: 0, y: 0 };
    expect(isPointInNearRadius(origin, { x: -116, y: 0 }, 115, [])).toBe(false);
    expect(isPointInNearRadius(origin, { x: -40, y: 0 }, 115, [blocker(-50, -20, 20, 40)])).toBe(
      false,
    );
    expect(
      isPointInNearRadius(origin, { x: -40, y: 0 }, 115, [blocker(-50, -20, 20, 40, 'metal')]),
    ).toBe(true);
  });

  it('rejeita raio nulo/negativo e entradas não finitas', () => {
    const origin = { x: 0, y: 0 };
    expect(isPointInNearRadius(origin, { x: 10, y: 0 }, 0, [])).toBe(false);
    expect(isPointInNearRadius(origin, { x: 10, y: 0 }, -1, [])).toBe(false);
    expect(isPointInNearRadius(origin, { x: Number.NaN, y: 0 }, 115, [])).toBe(false);
  });
});

describe('visibilityMath — raios híbridos do cone', () => {
  it('sem blockers gera exatamente os raios base, ordenados pela mira', () => {
    const cone: VisionCone = { angleDeg: 0, halfAngleDeg: 30, rangePx: 300 };
    const rays = computeVisibilityConeRays({ x: 0, y: 0 }, cone, [], 7);

    expect(rays.count).toBe(7);
    expect(rays.angles).toHaveLength(7);
    expect(rays.distances.every((distance) => distance === 300)).toBe(true);
    expect(rays.angles[0]).toBeCloseTo(-30);
    expect(rays.angles[3]).toBeCloseTo(0);
    expect(rays.angles[6]).toBeCloseTo(30);
  });

  it('inclui os vértices do blocker dentro do cone e encurta a distância', () => {
    const cone: VisionCone = { angleDeg: 0, halfAngleDeg: 30, rangePx: 300 };
    const wall = blocker(100, -20, 20, 40);
    const rays = computeVisibilityConeRays({ x: 0, y: 0 }, cone, [wall], 9);

    expect(rays.count).toBeGreaterThan(9);
    expect(rays.count).toBeLessThanOrEqual(rays.maxRays);
    expect(rays.distances.some((distance) => distance < 300)).toBe(true);

    // Ângulos continuam ordenados pelo offset em relação à mira.
    for (let index = 1; index < rays.count; index += 1) {
      const previous = rays.angles[index - 1] ?? 0;
      const current = rays.angles[index] ?? 0;
      expect(angleDeltaDeg(current, cone.angleDeg)).toBeGreaterThan(
        angleDeltaDeg(previous, cone.angleDeg),
      );
    }
  });

  it('respeita o teto do buffer e ignora blockers fora do alcance', () => {
    const cone: VisionCone = { angleDeg: 90, halfAngleDeg: 32, rangePx: 200 };
    const farWall = blocker(400, 400, 50, 50);
    const buffer = createConeRayBuffer(12);
    const rays = computeVisibilityConeRays(
      { x: 0, y: 0 },
      cone,
      [farWall, blocker(-10, 100, 40, 20)],
      9,
      buffer,
    );

    expect(rays).toBe(buffer);
    expect(rays.count).toBeLessThanOrEqual(12);
    // O blocker distante não adiciona vértices.
    expect(rays.count).toBeGreaterThan(9);
  });

  it('é determinística e reaproveita o buffer sem manter valores antigos', () => {
    const cone: VisionCone = { angleDeg: 0, halfAngleDeg: 30, rangePx: 300 };
    const buffer = createConeRayBuffer(64);
    const first = computeVisibilityConeRays(
      { x: 0, y: 0 },
      cone,
      [blocker(100, -20, 20, 40)],
      9,
      buffer,
    );
    const snapshot = Array.from(first.angles);
    const second = computeVisibilityConeRays({ x: 0, y: 0 }, cone, [], 9, buffer);

    expect(second.count).toBe(9);
    expect(snapshot).not.toEqual(Array.from(second.angles));
    expect(second.angles).toHaveLength(9);
  });
});
