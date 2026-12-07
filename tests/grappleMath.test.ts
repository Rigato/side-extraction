import { describe, expect, it } from 'vitest';
import {
  GRAPPLE,
  initialRopeLength,
  pathClearsSolids,
  raycastSolids,
  wheelRopeLength,
  type SolidBounds,
} from '../src/game/systems/grappleMath';

const WALL_FAR: SolidBounds = { left: 80, right: 90, top: -10, bottom: 10 };
const WALL_NEAR: SolidBounds = { left: 40, right: 60, top: -10, bottom: 10 };

describe('GRAPPLE', () => {
  it('usa o alcance dobrado e os parâmetros de swing/roda do R2', () => {
    expect(GRAPPLE.maxRange).toBe(1280);
    expect(GRAPPLE.minRopeLength).toBe(160);
    expect(GRAPPLE.cooldownMs).toBe(150);
    expect(GRAPPLE.swingAcceleration).toBe(780);
    expect(GRAPPLE.wheelReelFactor).toBe(0.55);
    expect(GRAPPLE.reelVisualMs).toBe(120);
    expect(GRAPPLE.damping).toBe(0.995);
    expect('reelSpeed' in GRAPPLE).toBe(false);
  });
});

describe('initialRopeLength', () => {
  it('mantém a distância dentro de [160, 1280]', () => {
    expect(initialRopeLength(500)).toBe(500);
    expect(initialRopeLength(100)).toBe(GRAPPLE.minRopeLength);
    expect(initialRopeLength(2000)).toBe(GRAPPLE.maxRange);
    expect(initialRopeLength(GRAPPLE.maxRange)).toBe(1280);
  });
});

describe('wheelRopeLength', () => {
  it('scroll up recolhe e scroll down solta na razão de 0,55 px/unidade', () => {
    expect(wheelRopeLength(800, -100)).toBeCloseTo(745);
    expect(wheelRopeLength(800, 100)).toBeCloseTo(855);
    expect(wheelRopeLength(800, -1)).toBeCloseTo(799.45);
  });

  it('satura no mínimo e no máximo', () => {
    expect(wheelRopeLength(GRAPPLE.minRopeLength, -1000)).toBe(
      GRAPPLE.minRopeLength,
    );
    expect(wheelRopeLength(GRAPPLE.maxRange, 1000)).toBe(GRAPPLE.maxRange);
  });
});

describe('pathClearsSolids', () => {
  const BODY = { halfWidth: 14, height: 140 };

  it('bloqueia uma parede fina que os 4 passos fixos pulariam', () => {
    const wall: SolidBounds = { left: 220, right: 236, top: -100, bottom: 100 };

    // Com 4 amostras em x=150/300/450/600, a caixa de 28 px não encosta
    // na parede de 16 px em nenhuma delas.
    expect(
      pathClearsSolids({ x: 0, y: 0 }, { x: 600, y: 0 }, [wall], BODY),
    ).toBe(false);
  });

  it('permite o mesmo trajeto quando a parede fica fora da faixa dos pés', () => {
    const wall: SolidBounds = { left: 220, right: 236, top: 200, bottom: 300 };

    expect(
      pathClearsSolids({ x: 0, y: 0 }, { x: 600, y: 0 }, [wall], BODY),
    ).toBe(true);
  });

  it('permite sair de uma sobreposição já existente', () => {
    const wall: SolidBounds = { left: 220, right: 236, top: -100, bottom: 100 };

    expect(
      pathClearsSolids({ x: 230, y: 0 }, { x: 600, y: 0 }, [wall], BODY),
    ).toBe(true);
  });

  it('bloqueia uma viga fina atravessada na vertical', () => {
    const beam: SolidBounds = { left: -100, right: 100, top: 300, bottom: 316 };

    expect(
      pathClearsSolids({ x: 0, y: 0 }, { x: 0, y: 600 }, [beam], BODY),
    ).toBe(false);
  });
});

describe('raycastSolids', () => {
  it('devolve a interseção mais próxima', () => {
    const hit = raycastSolids(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      [WALL_FAR, WALL_NEAR],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBe(40);
    expect(hit?.y).toBe(0);
    expect(hit?.distance).toBe(40);
    expect(hit?.t).toBeCloseTo(0.4);
  });

  it('retorna null sem interseção ou quando a origem está dentro do sólido', () => {
    expect(
      raycastSolids({ x: 0, y: 0 }, { x: 100, y: 0 }, [
        { left: 40, right: 60, top: 20, bottom: 40 },
      ]),
    ).toBeNull();

    expect(
      raycastSolids({ x: 50, y: 0 }, { x: 100, y: 0 }, [WALL_NEAR]),
    ).toBeNull();
  });

  it('calcula o ponto de entrada na diagonal', () => {
    const hit = raycastSolids(
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      [{ left: 40, right: 60, top: 40, bottom: 60 }],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBeCloseTo(40);
    expect(hit?.y).toBeCloseTo(40);
    expect(hit?.distance).toBeCloseTo(Math.hypot(40, 40));
    expect(hit?.t).toBeCloseTo(0.4);
  });
});
