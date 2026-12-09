import { describe, expect, it } from 'vitest';
import type { SectorTileKind } from '../src/shared/sector';
import {
  angleDeltaDeg,
  isEntityVisible,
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
