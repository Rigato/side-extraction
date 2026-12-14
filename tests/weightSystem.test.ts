import { describe, expect, it } from 'vitest';
import {
  applyWeightToJump,
  applyWeightToSpeed,
  clampWeightRatio,
  effectiveMaxWeightKg,
  effectiveNominalWeightKg,
  getWeightBand,
  getWeightProfile,
  isGrappleAllowed,
  kgToWeightRatio,
  weightRatioToKg,
} from '../src/game/systems/WeightSystem';

const RUN_SPEED = 360;
const JUMP_VELOCITY = -1050;

describe('getWeightBand', () => {
  it('respeita os cortes de 0,5 / 0,85 / 1,0', () => {
    expect(getWeightBand(0)).toBe('light');
    expect(getWeightBand(0.49)).toBe('light');
    expect(getWeightBand(0.5)).toBe('nominal');
    expect(getWeightBand(0.7)).toBe('nominal');
    expect(getWeightBand(0.849)).toBe('nominal');
    expect(getWeightBand(0.85)).toBe('heavy');
    expect(getWeightBand(0.99)).toBe('heavy');
    expect(getWeightBand(1)).toBe('heavy');
    expect(getWeightBand(1.01)).toBe('overloaded');
    expect(getWeightBand(1.2)).toBe('overloaded');
  });

  it('normaliza ratios fora da faixa antes de classificar', () => {
    expect(getWeightBand(-1)).toBe('light');
    expect(getWeightBand(Number.NaN)).toBe('light');
    expect(getWeightBand(5)).toBe('overloaded');
  });
});

describe('getWeightProfile', () => {
  it('devolve os modificadores exatos das quatro faixas', () => {
    expect(getWeightProfile(0.2)).toEqual({
      band: 'light',
      speedMultiplier: 1,
      jumpMultiplier: 1,
      grappleEnabled: true,
      tiltDegrees: 0,
    });

    expect(getWeightProfile(0.7)).toEqual({
      band: 'nominal',
      speedMultiplier: 0.85,
      jumpMultiplier: 0.92,
      grappleEnabled: true,
      tiltDegrees: 2,
    });

    expect(getWeightProfile(0.9)).toEqual({
      band: 'heavy',
      speedMultiplier: 0.65,
      jumpMultiplier: 0.78,
      grappleEnabled: true,
      tiltDegrees: 4,
    });

    expect(getWeightProfile(1.1)).toEqual({
      band: 'overloaded',
      speedMultiplier: 0.45,
      jumpMultiplier: 0.65,
      grappleEnabled: false,
      tiltDegrees: 6,
    });
  });
});

describe('applyWeightToSpeed', () => {
  it('aplica 100 / 85 / 65 / 45% da velocidade base', () => {
    expect(applyWeightToSpeed(RUN_SPEED, 0.2)).toBe(360);
    expect(applyWeightToSpeed(RUN_SPEED, 0.5)).toBe(306);
    expect(applyWeightToSpeed(RUN_SPEED, 0.85)).toBe(234);
    expect(applyWeightToSpeed(RUN_SPEED, 1.2)).toBe(162);
  });
});

describe('applyWeightToJump', () => {
  it('aplica 100 / 92 / 78 / 65% do impulso de pulo', () => {
    expect(applyWeightToJump(JUMP_VELOCITY, 0.2)).toBe(-1050);
    expect(applyWeightToJump(JUMP_VELOCITY, 0.5)).toBe(-966);
    expect(applyWeightToJump(JUMP_VELOCITY, 0.9)).toBe(-819);
    expect(applyWeightToJump(JUMP_VELOCITY, 1.2)).toBe(-682.5);
  });
});

describe('isGrappleAllowed', () => {
  it('bloqueia somente acima de 100% de peso', () => {
    expect(isGrappleAllowed(0.2)).toBe(true);
    expect(isGrappleAllowed(0.85)).toBe(true);
    expect(isGrappleAllowed(1)).toBe(true);
    expect(isGrappleAllowed(1.0001)).toBe(false);
    expect(isGrappleAllowed(1.2)).toBe(false);
  });
});

describe('clampWeightRatio', () => {
  it('limita o ratio a 0..1,2 e trata valores inválidos', () => {
    expect(clampWeightRatio(-0.5)).toBe(0);
    expect(clampWeightRatio(0.5)).toBe(0.5);
    expect(clampWeightRatio(1.2)).toBe(1.2);
    expect(clampWeightRatio(2)).toBe(1.2);
    expect(clampWeightRatio(Number.NaN)).toBe(0);
    expect(clampWeightRatio(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('weightRatioToKg', () => {
  it('converte 1,0 em 40 kg e satura o excedente', () => {
    expect(weightRatioToKg(0)).toBe(0);
    expect(weightRatioToKg(0.5)).toBe(20);
    expect(weightRatioToKg(1)).toBe(40);
    expect(weightRatioToKg(1.2)).toBe(40);
  });

  it('respeita a capacidade nominal efetiva (+6 kg do talento)', () => {
    expect(effectiveNominalWeightKg()).toBe(40);
    expect(effectiveNominalWeightKg(6)).toBe(46);
    expect(effectiveMaxWeightKg()).toBe(48);
    expect(effectiveMaxWeightKg(6)).toBeCloseTo(55.2, 10);
    expect(weightRatioToKg(1, 46)).toBe(46);
    expect(weightRatioToKg(1.2, 46)).toBe(46);
    expect(kgToWeightRatio(46, 46)).toBe(1);
  });
});
