import { describe, expect, it } from 'vitest';
import {
  GRAPPLE,
  attemptRopeChange,
  constrainRopeVelocity,
  grapplePressAction,
  initialRopeLength,
  isRopeTaut,
  pathClearsSolids,
  raycastInDirection,
  raycastSolids,
  reelRopeLength,
  swingTangent,
  wheelRopeLength,
  type SolidBounds,
} from '../src/game/systems/grappleMath';

const WALL_FAR: SolidBounds = { left: 80, right: 90, top: -10, bottom: 10 };
const WALL_NEAR: SolidBounds = { left: 40, right: 60, top: -10, bottom: 10 };

describe('GRAPPLE', () => {
  it('usa alcance 768, recolhimento 900 e swing tangencial de 1200', () => {
    expect(GRAPPLE.maxRange).toBe(768);
    expect(GRAPPLE.minRopeLength).toBe(160);
    expect(GRAPPLE.cooldownMs).toBe(150);
    expect(GRAPPLE.swingAcceleration).toBe(1200);
    expect(GRAPPLE.reelSpeed).toBe(900);
    expect(GRAPPLE.wheelReelFactor).toBe(0.55);
    expect(GRAPPLE.reelVisualMs).toBe(120);
    expect(GRAPPLE.damping).toBe(0.999);
  });
});

describe('initialRopeLength', () => {
  it('mantém a distância dentro de [160, 768]', () => {
    expect(initialRopeLength(500)).toBe(500);
    expect(initialRopeLength(100)).toBe(GRAPPLE.minRopeLength);
    expect(initialRopeLength(2000)).toBe(GRAPPLE.maxRange);
    expect(initialRopeLength(GRAPPLE.maxRange)).toBe(GRAPPLE.maxRange);
  });
});

describe('wheelRopeLength', () => {
  it('scroll up recolhe e scroll down solta na razão de 0,55 px/unidade', () => {
    expect(wheelRopeLength(760, -100)).toBeCloseTo(705);
    expect(wheelRopeLength(700, 100)).toBeCloseTo(755);
    expect(wheelRopeLength(760, -1)).toBeCloseTo(759.45);
  });

  it('satura no mínimo e no máximo', () => {
    expect(wheelRopeLength(GRAPPLE.minRopeLength, -1000)).toBe(
      GRAPPLE.minRopeLength,
    );
    expect(wheelRopeLength(760, 1000)).toBe(GRAPPLE.maxRange);
  });
});

describe('reelRopeLength', () => {
  it('recolhe a 900 px/s sem estender', () => {
    expect(reelRopeLength(760, 0.1)).toBeCloseTo(670);
    expect(reelRopeLength(500, 0)).toBe(500);
    expect(reelRopeLength(500, -0.5)).toBe(500);
  });

  it('satura em minRopeLength', () => {
    expect(reelRopeLength(200, 1)).toBe(GRAPPLE.minRopeLength);
    expect(reelRopeLength(GRAPPLE.minRopeLength, 1)).toBe(
      GRAPPLE.minRopeLength,
    );
  });
});

describe('isRopeTaut / constrainRopeVelocity', () => {
  const ANCHOR = { x: 0, y: 0 };

  it('em folga não restringe a velocidade (gravidade livre)', () => {
    const velocity = { x: 40, y: 300 };

    expect(isRopeTaut(399, 400)).toBe(false);
    expect(
      constrainRopeVelocity(velocity, ANCHOR, { x: 0, y: 399 }, 400),
    ).toEqual(velocity);
  });

  it('taut remove só a radial e preserva a tangencial', () => {
    expect(isRopeTaut(400, 400)).toBe(true);

    const constrained = constrainRopeVelocity(
      { x: 100, y: 200 },
      ANCHOR,
      { x: 0, y: 400 },
      400,
    );

    expect(constrained.x).toBeCloseTo(100);
    expect(constrained.y).toBeCloseTo(0);
  });

  it('na diagonal preserva exatamente a componente tangente', () => {
    const position = { x: 300, y: 400 };
    const velocity = { x: 100, y: 0 };
    const tangent = { x: -0.8, y: 0.6 };
    const tangentialSpeed = velocity.x * tangent.x + velocity.y * tangent.y;
    const constrained = constrainRopeVelocity(velocity, ANCHOR, position, 500);

    expect(constrained.x).toBeCloseTo(tangent.x * tangentialSpeed);
    expect(constrained.y).toBeCloseTo(tangent.y * tangentialSpeed);
  });
});

describe('swingTangent', () => {
  const ANCHOR = { x: 0, y: 0 };

  it('no ponto mais baixo empurra para o lado pressionado', () => {
    const right = swingTangent(ANCHOR, { x: 0, y: 100 }, 1);
    expect(right.x).toBe(1);
    expect(right.y).toBeCloseTo(0);

    const left = swingTangent(ANCHOR, { x: 0, y: 100 }, -1);
    expect(left.x).toBe(-1);
    expect(left.y).toBeCloseTo(0);
  });

  it('na diagonal inferior direita acompanha D e A', () => {
    const right = swingTangent(ANCHOR, { x: 100, y: 100 }, 1);
    expect(right.x).toBeCloseTo(Math.SQRT1_2);
    expect(right.y).toBeCloseTo(-Math.SQRT1_2);

    const left = swingTangent(ANCHOR, { x: 100, y: 100 }, -1);
    expect(left.x).toBeCloseTo(-Math.SQRT1_2);
    expect(left.y).toBeCloseTo(Math.SQRT1_2);
  });

  it('é unitária e perpendicular à corda em qualquer ângulo', () => {
    const angles = [-150, -90, -30, -0.1, 0.1, 45, 90, 135, 179];

    for (const degrees of angles) {
      const radians = (degrees * Math.PI) / 180;
      const position = {
        x: Math.cos(radians) * 300,
        y: Math.sin(radians) * 300,
      };
      const nx = position.x / 300;
      const ny = position.y / 300;

      for (const axis of [-1, 1] as const) {
        const tangent = swingTangent(ANCHOR, position, axis);

        expect(tangent.x * nx + tangent.y * ny).toBeCloseTo(0);
        expect(Math.hypot(tangent.x, tangent.y)).toBeCloseTo(1);
      }
    }
  });
});

describe('attemptRopeChange', () => {
  const ANCHOR = { x: 0, y: 0 };
  const BODY = { halfWidth: 14, height: 140 };

  it('encurta quando o destino está livre', () => {
    expect(
      attemptRopeChange(ANCHOR, { x: 400, y: 0 }, 400, 300, [], BODY),
    ).toEqual({ length: 300, blocked: false });
  });

  it('bloqueia quando o destino cruza um sólido', () => {
    const wall: SolidBounds = {
      left: 330,
      right: 340,
      top: -100,
      bottom: 100,
    };

    expect(
      attemptRopeChange(ANCHOR, { x: 400, y: 0 }, 400, 300, [wall], BODY),
    ).toEqual({ length: 400, blocked: true });
  });

  it('permite estender sem validar caminho (o corpo não se move)', () => {
    const wall: SolidBounds = {
      left: 330,
      right: 340,
      top: -100,
      bottom: 100,
    };

    expect(
      attemptRopeChange(ANCHOR, { x: 400, y: 0 }, 400, 500, [wall], BODY),
    ).toEqual({ length: 500, blocked: false });
  });

  it('em folga encurta sem mover o corpo e sem atravessar a parede próxima', () => {
    const wall: SolidBounds = {
      left: 100,
      right: 110,
      top: -100,
      bottom: 100,
    };

    expect(
      attemptRopeChange(ANCHOR, { x: 200, y: 0 }, 400, 300, [wall], BODY),
    ).toEqual({ length: 300, blocked: false });
  });

  it('satura no comprimento mínimo', () => {
    expect(
      attemptRopeChange(ANCHOR, { x: 400, y: 0 }, 400, 10, [], BODY),
    ).toEqual({ length: GRAPPLE.minRopeLength, blocked: false });
  });
});

describe('grapplePressAction', () => {
  it('ancora na primeira borda e solta em uma nova borda (toggle)', () => {
    expect(grapplePressAction('idle', true, false)).toBe('attach');
    expect(grapplePressAction('attached', true, true)).toBe('none');
    expect(grapplePressAction('attached', false, true)).toBe('none');
    expect(grapplePressAction('attached', true, false)).toBe('release');

    // Segurar depois de soltar mantém a corda; a próxima borda solta.
    expect(grapplePressAction('reeling', true, true)).toBe('none');
    expect(grapplePressAction('reeling', true, false)).toBe('release');
  });

  it('ignora a pressão durante o cooldown', () => {
    expect(grapplePressAction('cooldown', true, false)).toBe('busy');
    expect(grapplePressAction('cooldown', true, true)).toBe('none');
    expect(grapplePressAction('idle', false, false)).toBe('none');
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

describe('raycastInDirection', () => {
  const WALL_A: SolidBounds = { left: 400, right: 410, top: -10, bottom: 10 };
  const WALL_B: SolidBounds = { left: 600, right: 610, top: -10, bottom: 10 };
  const SQUARE: SolidBounds = { left: 40, right: 60, top: 40, bottom: 60 };

  it('prende na parede mesmo com o cursor antes dela', () => {
    const hit = raycastInDirection(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      GRAPPLE.maxRange,
      [WALL_A],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBe(400);
    expect(hit?.y).toBe(0);
    expect(hit?.distance).toBe(400);
    expect(hit?.t).toBeCloseTo(400 / GRAPPLE.maxRange);
  });

  it('continua além do cursor e prende na parede quando o cursor está depois dela', () => {
    const hit = raycastInDirection(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      GRAPPLE.maxRange,
      [WALL_A],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBe(400);
    expect(hit?.distance).toBe(400);
  });

  it('ancora no limite do novo alcance de 768 px', () => {
    const nearMax: SolidBounds = {
      left: 750,
      right: 760,
      top: -10,
      bottom: 10,
    };

    expect(
      raycastInDirection(
        { x: 0, y: 0 },
        { x: 2000, y: 0 },
        GRAPPLE.maxRange,
        [nearMax],
      )?.x,
    ).toBe(750);
  });

  it('não ancora quando a parede fica além de 768 px', () => {
    const beyondRange: SolidBounds = {
      left: 800,
      right: 810,
      top: -10,
      bottom: 10,
    };

    expect(
      raycastInDirection(
        { x: 0, y: 0 },
        { x: 2000, y: 0 },
        GRAPPLE.maxRange,
        [beyondRange],
      ),
    ).toBeNull();
  });

  it('escolhe o primeiro contato entre duas paredes, sem depender da ordem', () => {
    const hit = raycastInDirection(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      GRAPPLE.maxRange,
      [WALL_B, WALL_A],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBe(400);
    expect(hit?.distance).toBe(400);
  });

  it('calcula o primeiro contato na diagonal', () => {
    const hit = raycastInDirection(
      { x: 0, y: 0 },
      { x: 200, y: 200 },
      GRAPPLE.maxRange,
      [SQUARE],
    );

    expect(hit).not.toBeNull();
    expect(hit?.x).toBeCloseTo(40);
    expect(hit?.y).toBeCloseTo(40);
    expect(hit?.distance).toBeCloseTo(Math.hypot(40, 40));
  });

  it('retorna null quando a origem coincide com o aim', () => {
    expect(
      raycastInDirection(
        { x: 50, y: 50 },
        { x: 50, y: 50 },
        GRAPPLE.maxRange,
        [SQUARE],
      ),
    ).toBeNull();
  });
});
