import { describe, expect, it } from 'vitest';
import { GRAPPLE } from '../src/game/systems/grappleMath';
import {
  resolveCrouchSpeedMultiplier,
  resolveCrouchState,
  resolveJumpVelocity,
  type CrouchStateInput,
} from '../src/game/systems/locomotionMath';
import { getWeightProfile } from '../src/game/systems/WeightSystem';

/** `LOCOMOTION.jumpVelocity` (o módulo da cena depende de Phaser). */
const BASE_JUMP_VELOCITY = -770;

const IDLE: CrouchStateInput = {
  anchored: false,
  crouching: false,
  crouchHeld: false,
  canStand: true,
};

describe('resolveCrouchState', () => {
  it('agacha enquanto S está pressionado', () => {
    expect(resolveCrouchState({ ...IDLE, crouchHeld: true })).toBe(true);
  });

  it('mantém o agachamento no ar e na aterrissagem (não depende de chão)', () => {
    // Um pulo agachado tem exatamente a mesma entrada de um agachamento no
    // chão: S segurado devolve `true`, sem estado de "no ar" para derrubar.
    const airborneCrouch: CrouchStateInput = {
      ...IDLE,
      crouching: true,
      crouchHeld: true,
    };

    expect(resolveCrouchState(airborneCrouch)).toBe(true);
  });

  it('levanta ao soltar S somente quando há espaço para o collider em pé', () => {
    expect(
      resolveCrouchState({ ...IDLE, crouching: true, canStand: true }),
    ).toBe(false);
  });

  it('continua agachado sob teto baixo mesmo sem S (sem espaço para levantar)', () => {
    expect(
      resolveCrouchState({ ...IDLE, crouching: true, canStand: false }),
    ).toBe(true);
  });

  it('nunca fica agachado ancorado no grapple, mesmo segurando S', () => {
    expect(
      resolveCrouchState({
        ...IDLE,
        anchored: true,
        crouching: true,
        crouchHeld: true,
      }),
    ).toBe(false);
    expect(
      resolveCrouchState({ ...IDLE, anchored: true, crouchHeld: true }),
    ).toBe(false);
  });

  it('não inventa agachamento quando solto e sem estado anterior', () => {
    expect(resolveCrouchState(IDLE)).toBe(false);
  });
});

describe('resolveJumpVelocity — P5.2 (pulo Opção B, -770 px/s)', () => {
  it('pulo normal leve usa os -770 px/s cheios (multiplicador 1.00)', () => {
    expect(getWeightProfile(0.2).jumpMultiplier).toBe(1);
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, false)).toBe(-770);
  });

  it('pulo normal nominal/pesado aplica o multiplicador do perfil de peso', () => {
    const nominal = getWeightProfile(0.7);
    const heavy = getWeightProfile(0.9);
    const overloaded = getWeightProfile(1.1);

    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, nominal.jumpMultiplier, false)).toBeCloseTo(
      -770 * 0.92,
      6,
    );
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, heavy.jumpMultiplier, false)).toBeCloseTo(
      -770 * 0.78,
      6,
    );
    expect(
      resolveJumpVelocity(BASE_JUMP_VELOCITY, overloaded.jumpMultiplier, false),
    ).toBeCloseTo(-770 * 0.65, 6);
  });

  it('pulo ancorado aplica o multiplicador releaseJumpMultiplier (1.05×)', () => {
    expect(GRAPPLE.releaseJumpMultiplier).toBe(1.05);
    // Valores exatos do contrato P5.7 (-770 × 1,05 = -808,5 px/s).
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, true)).toBeCloseTo(
      -808.5,
      6,
    );
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 0.78, true)).toBeCloseTo(
      -630.63,
      6,
    );
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 0.78, true)).toBeCloseTo(
      -770 * 0.78 * 1.05,
      6,
    );

    // Coerência com a constante do GRAPPLE e efeito exclusivo do hook.
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, true)).toBeCloseTo(
      BASE_JUMP_VELOCITY * GRAPPLE.releaseJumpMultiplier,
      6,
    );
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, false)).toBe(-770);

    const ratio =
      resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, true) /
      resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, false);
    expect(ratio).toBeCloseTo(GRAPPLE.releaseJumpMultiplier, 6);
  });

  it('o pulo hookado adiciona +10,25% de altura (h proporcional a v²)', () => {
    expect(GRAPPLE.releaseJumpMultiplier ** 2 - 1).toBeCloseTo(0.1025, 4);
    expect(1.05 ** 2 - 1).toBeCloseTo(0.1025, 4);
    // P5.7: bônus suave de altura, não mais redução nem o antigo 1,22.
    expect(GRAPPLE.releaseJumpMultiplier ** 2).toBeGreaterThan(1);
  });
});

describe('resolveCrouchSpeedMultiplier', () => {
  const GROUND_CROUCH = 0.5;

  it('aplica 0,5× agachado com os pés no chão', () => {
    expect(
      resolveCrouchSpeedMultiplier({
        crouching: true,
        grounded: true,
        crouchMultiplier: GROUND_CROUCH,
      }),
    ).toBe(GROUND_CROUCH);
  });

  it('usa velocidade plena no ar agachado (crouch-jump)', () => {
    expect(
      resolveCrouchSpeedMultiplier({
        crouching: true,
        grounded: false,
        crouchMultiplier: GROUND_CROUCH,
      }),
    ).toBe(1);
  });

  it('não reduz a velocidade no ar sem agachamento', () => {
    expect(
      resolveCrouchSpeedMultiplier({
        crouching: false,
        grounded: false,
        crouchMultiplier: GROUND_CROUCH,
      }),
    ).toBe(1);
  });

  it('não reduz a velocidade no chão sem agachamento', () => {
    expect(
      resolveCrouchSpeedMultiplier({
        crouching: false,
        grounded: true,
        crouchMultiplier: GROUND_CROUCH,
      }),
    ).toBe(1);
  });
});
