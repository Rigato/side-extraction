import { describe, expect, it } from 'vitest';
import { GRAPPLE } from '../src/game/systems/grappleMath';
import {
  resolveCrouchSpeedMultiplier,
  resolveCrouchState,
  resolveJumpVelocity,
  type CrouchStateInput,
} from '../src/game/systems/locomotionMath';

/** `LOCOMOTION.jumpVelocity` (o módulo da cena depende de Phaser). */
const BASE_JUMP_VELOCITY = -1050;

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

describe('resolveJumpVelocity — WP0.1 (pulo pós-hook)', () => {
  it('pulo normal do chão mantém a velocidade cheia do perfil de peso', () => {
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, false)).toBe(-1050);
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 0.78, false)).toBeCloseTo(
      -819,
    );
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 0.65, false)).toBeCloseTo(
      -682.5,
    );
  });

  it('pulo ancorado aplica somente o redutor releaseJumpMultiplier', () => {
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, true)).toBeCloseTo(-756);
    expect(resolveJumpVelocity(BASE_JUMP_VELOCITY, 0.78, true)).toBeCloseTo(
      -1050 * 0.78 * 0.72,
    );

    const ratio =
      resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, true) /
      resolveJumpVelocity(BASE_JUMP_VELOCITY, 1, false);
    expect(ratio).toBeCloseTo(GRAPPLE.releaseJumpMultiplier);
  });

  it('o redutor corta ~48% da altura extra (h proporcional a v²)', () => {
    expect(1 - GRAPPLE.releaseJumpMultiplier ** 2).toBeCloseTo(0.4816, 4);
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
