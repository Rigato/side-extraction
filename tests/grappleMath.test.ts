import { describe, expect, it } from 'vitest';
import {
  GRAPPLE,
  attemptRopeChange,
  grapplePressAction,
  initialRopeLength,
  isRopeTaut,
  pathClearsSolids,
  pendulumAcceleration,
  pendulumEnergy,
  pendulumPosition,
  pendulumReleaseVelocity,
  pendulumStateFromPosition,
  pendulumTangent,
  raycastInDirection,
  raycastSolids,
  reelAngularVelocity,
  reelRopeLength,
  smallAmplitudePeriod,
  stepPendulum,
  swingInput,
  tautTarget,
  wheelRopeLength,
  type PendulumState,
  type PendulumStepOptions,
  type SolidBounds,
} from '../src/game/systems/grappleMath';
import {
  PLATFORM_THICKNESS_PX,
  PLATFORM_TILE,
  canGrappleAnchor,
  raycastBoundsForTile,
} from '../src/shared/platformMath';

const WALL_FAR: SolidBounds = { left: 80, right: 90, top: -10, bottom: 10 };
const WALL_NEAR: SolidBounds = { left: 40, right: 60, top: -10, bottom: 10 };

function integratePendulum(
  initial: PendulumState,
  length: number,
  seconds: number,
  deltaSeconds: number,
  input: -1 | 0 | 1 = 0,
  options: PendulumStepOptions = {},
): PendulumState {
  let state = initial;
  const steps = Math.round(seconds / deltaSeconds);

  for (let index = 0; index < steps; index += 1) {
    state = stepPendulum(state, length, input, deltaSeconds, options);
  }

  return state;
}

/** Altura do collider em pé do Chibi (espelha `PLAYER_PHYSICS.height`). */
const PLAYER_PHYSICS_HEIGHT = 50;

describe('GRAPPLE', () => {
  it('usa o rebalanceamento WP0.1: alcance 504, recolhimento 580, swing 880', () => {
    expect(GRAPPLE.maxRange).toBe(504);
    expect(GRAPPLE.minRopeLength).toBe(80);
    expect(GRAPPLE.cooldownMs).toBe(150);
    expect(GRAPPLE.swingAcceleration).toBe(880);
    expect(GRAPPLE.reelSpeed).toBe(580);
    expect(GRAPPLE.wheelReelFactor).toBe(0.55);
    expect(GRAPPLE.reelVisualMs).toBe(120);
    expect(GRAPPLE.gravity).toBe(2200);
    expect(GRAPPLE.angularDamping).toBe(0.35);
    expect(GRAPPLE.maxOmega).toBe(6.0);
    expect(GRAPPLE.releaseJumpMultiplier).toBe(1.05);
  });

  it('P5.7: releaseJumpMultiplier 1.05 mantém o salto hookado ágil sem ficar apelão', () => {
    expect(GRAPPLE.releaseJumpMultiplier).toBe(1.05);
    // -770 × 1,05 = -808,5 px/s (≈ 3,09 tiles em peso leve).
    expect(-770 * GRAPPLE.releaseJumpMultiplier).toBeCloseTo(-808.5, 6);
    expect(GRAPPLE.releaseJumpMultiplier).toBeGreaterThan(1);
    expect(GRAPPLE.releaseJumpMultiplier).toBeLessThan(1.22);
  });

  it('mantém o novo alcance e recolhimento dentro das faixas aceitáveis', () => {
    expect(GRAPPLE.maxRange).toBeGreaterThanOrEqual(480);
    expect(GRAPPLE.maxRange).toBeLessThanOrEqual(528);
    expect(GRAPPLE.reelSpeed).toBeGreaterThanOrEqual(540);
    expect(GRAPPLE.reelSpeed).toBeLessThanOrEqual(620);
  });

  it('usa o mínimo de 80 px (faixa 72–84) para puxar junto de tetos/paredes', () => {
    expect(GRAPPLE.minRopeLength).toBeGreaterThanOrEqual(72);
    expect(GRAPPLE.minRopeLength).toBeLessThanOrEqual(84);
    // 80 px de corda - 50 px de collider = 30 px de folga para a cabeça.
    expect(GRAPPLE.minRopeLength - PLAYER_PHYSICS_HEIGHT).toBeGreaterThanOrEqual(
      24,
    );
  });
});

describe('initialRopeLength', () => {
  it('mantém a distância dentro de [minRopeLength, maxRange]', () => {
    expect(initialRopeLength(500)).toBe(500);
    expect(initialRopeLength(GRAPPLE.minRopeLength - 10)).toBe(
      GRAPPLE.minRopeLength,
    );
    expect(initialRopeLength(2000)).toBe(GRAPPLE.maxRange);
    expect(initialRopeLength(GRAPPLE.maxRange)).toBe(GRAPPLE.maxRange);
  });
});

describe('wheelRopeLength', () => {
  it('scroll up recolhe e scroll down solta na razão de 0,55 px/unidade', () => {
    expect(wheelRopeLength(480, -100)).toBeCloseTo(425);
    expect(wheelRopeLength(300, 100)).toBeCloseTo(355);
    expect(wheelRopeLength(300, -1)).toBeCloseTo(299.45);
  });

  it('satura no mínimo e no máximo', () => {
    expect(wheelRopeLength(GRAPPLE.minRopeLength, -1000)).toBe(
      GRAPPLE.minRopeLength,
    );
    expect(wheelRopeLength(760, 1000)).toBe(GRAPPLE.maxRange);
  });
});

describe('reelRopeLength', () => {
  it('recolhe a 580 px/s sem estender', () => {
    // 760 satura em 504; 0,1 s de recolhimento desconta 58 px.
    expect(reelRopeLength(760, 0.1)).toBeCloseTo(446);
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

describe('folga x taut', () => {
  it('em folga não engaja o pêndulo e o alvo é a posição atual', () => {
    expect(isRopeTaut(399.99, 400)).toBe(false);
    expect(isRopeTaut(400, 400)).toBe(true);
    expect(isRopeTaut(401, 400)).toBe(true);

    const position = { x: 0, y: 399 };
    expect(tautTarget({ x: 0, y: 0 }, position, 400)).toEqual(position);
  });
});

describe('pêndulo: geometria', () => {
  const ANCHOR = { x: 10, y: 20 };

  it('theta=0 fica abaixo da âncora e +pi/2 à direita', () => {
    expect(pendulumPosition(ANCHOR, 0, 100)).toEqual({ x: 10, y: 120 });

    const right = pendulumPosition(ANCHOR, Math.PI / 2, 100);
    expect(right.x).toBeCloseTo(110);
    expect(right.y).toBeCloseTo(20);

    const left = pendulumPosition(ANCHOR, -Math.PI / 2, 100);
    expect(left.x).toBeCloseTo(-90);
    expect(left.y).toBeCloseTo(20);
  });

  it('a tangente é unitária e aponta no sentido de theta crescente', () => {
    const bottom = pendulumTangent(0);
    expect(bottom.x).toBeCloseTo(1);
    expect(bottom.y).toBeCloseTo(0);

    const right = pendulumTangent(Math.PI / 2);
    expect(right.x).toBeCloseTo(0);
    expect(right.y).toBeCloseTo(-1);

    const top = pendulumTangent(Math.PI);
    expect(top.x).toBeCloseTo(-1);
    expect(top.y).toBeCloseTo(0);
    expect(Math.hypot(top.x, top.y)).toBeCloseTo(1);
  });
});

describe('pêndulo: inicialização taut', () => {
  it('preserva a velocidade tangencial e descarta a radial', () => {
    const below = pendulumStateFromPosition(
      { x: 100, y: 50 },
      { x: 100, y: 450 },
      { x: 100, y: -80 },
      400,
    );

    expect(below.theta).toBeCloseTo(0);
    expect(below.omega).toBeCloseTo(0.25);
  });

  it('calcula theta e omega na diagonal', () => {
    const diagonal = pendulumStateFromPosition(
      { x: 0, y: 0 },
      { x: 300, y: 400 },
      { x: 100, y: 0 },
      500,
    );

    expect(diagonal.theta).toBeCloseTo(Math.atan2(300, 400));
    expect(diagonal.omega).toBeCloseTo(0.16);
  });

  it('velocidade puramente radial vira omega zero', () => {
    const radial = pendulumStateFromPosition(
      { x: 0, y: 0 },
      { x: 0, y: 400 },
      { x: 0, y: 200 },
      400,
    );

    expect(radial.omega).toBeCloseTo(0);
  });

  it('acima da âncora a tangente aponta para a esquerda', () => {
    const above = pendulumStateFromPosition(
      { x: 0, y: 0 },
      { x: 0, y: -400 },
      { x: 100, y: 0 },
      400,
    );

    expect(above.theta).toBeCloseTo(Math.PI);
    expect(above.omega).toBeCloseTo(-0.25);
  });

  it('limita omega na inicialização', () => {
    const fast = pendulumStateFromPosition(
      { x: 0, y: 0 },
      { x: 0, y: 160 },
      { x: 10000, y: 0 },
      160,
    );

    expect(fast.omega).toBe(GRAPPLE.maxOmega);
  });
});

describe('pêndulo: integração', () => {
  it('tem período de pequena amplitude próximo de 2*pi*sqrt(L/g)', () => {
    const length = 400;
    const deltaSeconds = 1 / 240;
    const steps = Math.round(8 / deltaSeconds);
    const crossings: number[] = [];
    let state: PendulumState = { theta: 0.02, omega: 0 };
    let previousTheta = state.theta;
    let previousTime = 0;

    for (let index = 1; index <= steps; index += 1) {
      state = stepPendulum(state, length, 0, deltaSeconds, {
        angularDamping: 0,
      });
      const time = index * deltaSeconds;

      if (previousTheta > 0 && state.theta <= 0) {
        const fraction = previousTheta / (previousTheta - state.theta);
        crossings.push(previousTime + fraction * deltaSeconds);
      }

      previousTheta = state.theta;
      previousTime = time;
    }

    expect(crossings.length).toBeGreaterThanOrEqual(3);

    const periods: number[] = [];
    for (let index = 1; index < crossings.length; index += 1) {
      periods.push(crossings[index]! - crossings[index - 1]!);
    }

    const average =
      periods.reduce((total, period) => total + period, 0) / periods.length;

    expect(average).toBeCloseTo(smallAmplitudePeriod(length), 2);
  });

  it('conserva energia aproximadamente sem damping', () => {
    const length = 300;
    const initial: PendulumState = { theta: 1, omega: 0 };
    const initialEnergy = pendulumEnergy(initial, length);
    const final = integratePendulum(initial, length, 4, 1 / 240, 0, {
      angularDamping: 0,
    });
    const finalEnergy = pendulumEnergy(final, length);

    expect(initialEnergy).toBeGreaterThan(0);
    expect(Math.abs(finalEnergy - initialEnergy) / initialEnergy).toBeLessThan(
      0.01,
    );
  });

  it('damping reduz a amplitude e a energia', () => {
    const length = 300;
    const initial: PendulumState = { theta: 1, omega: 0 };
    const initialEnergy = pendulumEnergy(initial, length);
    const deltaSeconds = 1 / 240;
    const steps = Math.round(4 / deltaSeconds);
    let state = initial;
    let firstSecondMax = 0;
    let lastSecondMax = 0;

    for (let index = 0; index < steps; index += 1) {
      state = stepPendulum(state, length, 0, deltaSeconds, {
        angularDamping: 0.5,
      });
      const time = (index + 1) * deltaSeconds;

      if (time <= 1) {
        firstSecondMax = Math.max(firstSecondMax, Math.abs(state.theta));
      }
      if (time >= 3) {
        lastSecondMax = Math.max(lastSecondMax, Math.abs(state.theta));
      }
    }

    const finalEnergy = pendulumEnergy(state, length);
    expect(finalEnergy).toBeGreaterThan(0);
    expect(finalEnergy).toBeLessThan(initialEnergy * 0.6);
    expect(lastSecondMax).toBeLessThan(firstSecondMax);
  });

  it('A/D aplicam aceleração tangente com sinal correto', () => {
    const bottom: PendulumState = { theta: 0, omega: 0 };

    expect(
      pendulumAcceleration(bottom, 400, 1, {
        gravity: GRAPPLE.gravity,
        angularDamping: 0,
      }),
    ).toBeCloseTo(2.2);
    expect(
      pendulumAcceleration(bottom, 400, -1, {
        gravity: GRAPPLE.gravity,
        angularDamping: 0,
      }),
    ).toBeCloseTo(-2.2);
    expect(
      pendulumAcceleration({ theta: 0.5, omega: 0 }, 400, 0, {
        gravity: GRAPPLE.gravity,
        angularDamping: 0,
      }),
    ).toBeLessThan(0);

    const right = stepPendulum(bottom, 400, 1, 1 / 60, {
      angularDamping: 0,
    });
    expect(right.omega).toBeGreaterThan(0);
    expect(right.theta).toBeGreaterThan(0);

    const left = stepPendulum(bottom, 400, -1, 1 / 60, {
      angularDamping: 0,
    });
    expect(left.omega).toBeLessThan(0);
    expect(left.theta).toBeLessThan(0);

    expect(swingInput(false, true)).toBe(1);
    expect(swingInput(true, false)).toBe(-1);
    expect(swingInput(true, true)).toBe(0);
    expect(swingInput(false, false)).toBe(0);
  });

  it('limita omega por segurança nos dois sentidos', () => {
    const positive = stepPendulum({ theta: 0, omega: 100 }, 400, 0, 1 / 60, {
      gravity: 0,
      angularDamping: 0,
    });
    const negative = stepPendulum({ theta: 0, omega: -100 }, 400, 0, 1 / 60, {
      gravity: 0,
      angularDamping: 0,
    });

    expect(positive.omega).toBe(GRAPPLE.maxOmega);
    expect(negative.omega).toBe(-GRAPPLE.maxOmega);
  });

  it('calcula energia com potencial zero no ponto mais baixo', () => {
    expect(pendulumEnergy({ theta: 0, omega: 0 }, 300)).toBe(0);
    expect(pendulumEnergy({ theta: Math.PI / 2, omega: 0 }, 300)).toBeCloseTo(
      660000,
    );

    const releasedFromHorizontal = {
      theta: 0,
      omega: Math.sqrt((2 * GRAPPLE.gravity) / 300),
    };
    expect(pendulumEnergy(releasedFromHorizontal, 300)).toBeCloseTo(660000);
  });
});

describe('recolhimento do pêndulo', () => {
  it('conserva a velocidade tangencial ao encurtar (omega * L_old/L_new)', () => {
    expect(reelAngularVelocity(2, 400, 200)).toBeCloseTo(4);
    expect(reelAngularVelocity(2, 200, 400)).toBeCloseTo(1);
    expect(reelAngularVelocity(100, 400, 200)).toBe(GRAPPLE.maxOmega);
    expect(reelAngularVelocity(2, 400, 0)).toBeCloseTo(2);
  });

  it('converte o estado angular em velocidade tangencial ao soltar', () => {
    const velocity = pendulumReleaseVelocity(
      { theta: Math.PI / 4, omega: 2 },
      300,
    );

    expect(velocity.x).toBeCloseTo(600 * Math.SQRT1_2);
    expect(velocity.y).toBeCloseTo(-600 * Math.SQRT1_2);
  });
});

describe('grapplePressAction', () => {
  it('ancora em idle e nunca solta a corda com RMB/E', () => {
    expect(grapplePressAction('idle', true, false)).toBe('attach');
    expect(grapplePressAction('idle', false, false)).toBe('none');

    // Mantido depois do engate: sem nova borda.
    expect(grapplePressAction('attached', true, true)).toBe('none');
    // Soltou o botão: a corda continua presa.
    expect(grapplePressAction('attached', false, true)).toBe('none');
    // Nova borda presa: recolhe de novo, jamais solta.
    expect(grapplePressAction('attached', true, false)).toBe('none');
    expect(grapplePressAction('reeling', true, false)).toBe('none');
  });

  it('ignora a pressão durante o cooldown', () => {
    expect(grapplePressAction('cooldown', true, false)).toBe('busy');
    expect(grapplePressAction('cooldown', true, true)).toBe('none');
  });

  it('sequência completa: anexa, mantém, solta, pressiona de novo e recolhe', () => {
    let phase: 'idle' | 'attached' = 'idle';
    let wasHeld = false;

    expect(grapplePressAction(phase, true, wasHeld)).toBe('attach');
    phase = 'attached';
    wasHeld = true;

    expect(grapplePressAction(phase, true, wasHeld)).toBe('none');
    wasHeld = false;

    expect(grapplePressAction(phase, false, wasHeld)).toBe('none');
    // A borda não solta: o sistema usa `held` para reiniciar o recolhimento.
    expect(grapplePressAction(phase, true, wasHeld)).toBe('none');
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

  it('ancora no limite do alcance de 504 px', () => {
    const nearMax: SolidBounds = {
      left: 490,
      right: 500,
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
    ).toBe(490);
  });

  it('não ancora quando a parede fica além de 504 px', () => {
    const beyondRange: SolidBounds = {
      left: 530,
      right: 540,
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

describe('grapple no bloco plataforma (D1)', () => {
  /** AABB cheia do tile metal: mesma geometria que `assembleLevel` mantém em `solids`. */
  const PLATFORM: SolidBounds = { left: 480, right: 720, top: 240, bottom: 288 };

  it('ancora em metal vindo de baixo, como das outras direções', () => {
    expect(PLATFORM_TILE).toBe('metal');
    expect(canGrappleAnchor(PLATFORM_TILE)).toBe(true);

    // Mão abaixo da laje, mira para cima: a face inferior é atingida.
    const fromBelow = raycastInDirection(
      { x: 600, y: 400 },
      { x: 600, y: 100 },
      GRAPPLE.maxRange,
      [PLATFORM],
    );
    expect(fromBelow).not.toBeNull();
    expect(fromBelow?.y).toBeCloseTo(288);
    expect(fromBelow?.distance).toBeCloseTo(112);

    // Mesma laje, aproximação lateral e por cima também ancoram.
    const fromSide = raycastInDirection(
      { x: 300, y: 264 },
      { x: 900, y: 264 },
      GRAPPLE.maxRange,
      [PLATFORM],
    );
    expect(fromSide?.x).toBeCloseTo(480);

    const fromAbove = raycastInDirection(
      { x: 600, y: 100 },
      { x: 600, y: 400 },
      GRAPPLE.maxRange,
      [PLATFORM],
    );
    expect(fromAbove?.y).toBeCloseTo(240);
  });

  it('não ancora quando a origem já está dentro da laje', () => {
    expect(
      raycastInDirection(
        { x: 600, y: 264 },
        { x: 600, y: 100 },
        GRAPPLE.maxRange,
        [PLATFORM],
      ),
    ).toBeNull();
  });
});

describe('grapple na laje fina da passarela (P4/WP4.5)', () => {
  const THIN_PLATFORM = raycastBoundsForTile(480, 240, 240, 48, 'metal');

  it('ancora exatamente na face inferior visual (topo + 12 px)', () => {
    expect(PLATFORM_THICKNESS_PX).toBe(12);
    expect(THIN_PLATFORM.height).toBe(12);
    expect(THIN_PLATFORM.top).toBe(240);
    expect(THIN_PLATFORM.bottom).toBe(252);

    // Mão abaixo da laje, mira para cima: a âncora é a face de baixo da laje,
    // não o fundo do tile cheio (288).
    const fromBelow = raycastInDirection(
      { x: 600, y: 400 },
      { x: 600, y: 100 },
      GRAPPLE.maxRange,
      [THIN_PLATFORM],
    );
    expect(fromBelow).not.toBeNull();
    expect(fromBelow?.y).toBeCloseTo(252);
    expect(fromBelow?.distance).toBeCloseTo(148);

    // De cima, a superfície de caminhada não muda (y = 240).
    const fromAbove = raycastInDirection(
      { x: 600, y: 100 },
      { x: 600, y: 400 },
      GRAPPLE.maxRange,
      [THIN_PLATFORM],
    );
    expect(fromAbove?.y).toBeCloseTo(240);
  });

  it('o espaço livre abaixo da laje não produz âncora', () => {
    // Região y=288..400 estava dentro do AABB cheio; agora é vazia.
    // `raycastSolids` usa exatamente o segmento (sem extensão até maxRange).
    const hit = raycastSolids(
      { x: 600, y: 400 },
      { x: 600, y: 288 },
      [THIN_PLATFORM],
    );
    expect(hit).toBeNull();
  });
});

describe('grapple — bônus de alcance/velocidade (WP3.2)', () => {
  const boostedRange = GRAPPLE.maxRange * 1.12;

  it('initialRopeLength/wheelRopeLength aceitam alcance efetivo maior', () => {
    expect(initialRopeLength(2000)).toBe(GRAPPLE.maxRange);
    expect(initialRopeLength(2000, boostedRange)).toBeCloseTo(boostedRange, 10);
    expect(wheelRopeLength(500, 1000, boostedRange)).toBeCloseTo(boostedRange, 10);
    // Default continua 504.
    expect(initialRopeLength(2000, 10)).toBe(GRAPPLE.maxRange);
  });

  it('reelRopeLength aplica +12% de velocidade mantendo o default neutro', () => {
    expect(reelRopeLength(500, 0.1)).toBeCloseTo(442, 10);
    expect(reelRopeLength(500, 0.1, 1.12)).toBeCloseTo(435.04, 10);
    expect(reelRopeLength(500, 0.1, Number.NaN)).toBeCloseTo(442, 10);
  });
});
