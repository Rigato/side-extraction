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
import {
  NO_BACKPACK_CARRY_CAPACITY_KG,
  getBackpackCarryCapacityKg,
  type ItemId,
} from '../src/shared/items';

/** Bases P5.2: walk 270 px/s e pulo -770 px/s (antes 360 / -1050). */
const RUN_SPEED = 270;
const JUMP_VELOCITY = -770;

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
  it('aplica 100 / 85 / 65 / 45% da velocidade base (walk 270)', () => {
    expect(applyWeightToSpeed(RUN_SPEED, 0.2)).toBe(270);
    expect(applyWeightToSpeed(RUN_SPEED, 0.5)).toBe(229.5);
    expect(applyWeightToSpeed(RUN_SPEED, 0.85)).toBe(175.5);
    expect(applyWeightToSpeed(RUN_SPEED, 1.2)).toBe(121.5);
  });
});

describe('applyWeightToJump', () => {
  it('aplica 100 / 92 / 78 / 65% do impulso de pulo (base -770)', () => {
    expect(applyWeightToJump(JUMP_VELOCITY, 0.2)).toBe(-770);
    expect(applyWeightToJump(JUMP_VELOCITY, 0.5)).toBeCloseTo(-708.4, 6);
    expect(applyWeightToJump(JUMP_VELOCITY, 0.9)).toBeCloseTo(-600.6, 6);
    expect(applyWeightToJump(JUMP_VELOCITY, 1.2)).toBeCloseTo(-500.5, 6);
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

describe('peso P5.3 — capacidade base 8 kg, bônus +6 kg e teto ×1,2', () => {
  it('sem mochila usa 8 kg nominais e 9,6 kg de teto; kgToWeightRatio usa 8 por padrão', () => {
    expect(NO_BACKPACK_CARRY_CAPACITY_KG).toBe(8);
    expect(effectiveNominalWeightKg()).toBe(8);
    expect(effectiveMaxWeightKg()).toBeCloseTo(9.6, 10);
    expect(kgToWeightRatio(0)).toBe(0);
    expect(kgToWeightRatio(4)).toBe(0.5);
    expect(kgToWeightRatio(8)).toBe(1);
    expect(kgToWeightRatio(9.6)).toBeCloseTo(1.2, 10);
    expect(kgToWeightRatio(20)).toBe(1.2);
    expect(weightRatioToKg(0)).toBe(0);
    expect(weightRatioToKg(0.5)).toBe(4);
    expect(weightRatioToKg(1)).toBe(8);
    expect(weightRatioToKg(1.2)).toBe(8);
  });

  it('talento logistics_capacity soma +6 kg: 8→14 nominal e 16,8 de teto', () => {
    expect(effectiveNominalWeightKg(8, 6)).toBe(14);
    expect(effectiveMaxWeightKg(8, 6)).toBeCloseTo(16.8, 10);
    expect(kgToWeightRatio(14, effectiveNominalWeightKg(8, 6))).toBe(1);
    expect(kgToWeightRatio(16.8, 14)).toBeCloseTo(1.2, 10);
    expect(weightRatioToKg(1, 14)).toBe(14);
    expect(weightRatioToKg(1.2, 14)).toBe(14);
  });

  it('capacidade por mochila: 12/18/25/33/42 kg e teto ×1,2', () => {
    const capacities: Array<[ItemId, number]> = [
      ['equip_backpack_pouch', 12],
      ['equip_backpack_small', 18],
      ['equip_backpack_basic', 25],
      ['equip_backpack_large', 33],
      ['equip_backpack_expedition', 42],
    ];
    for (const [defId, capacity] of capacities) {
      expect(getBackpackCarryCapacityKg(defId), defId).toBe(capacity);
      expect(effectiveNominalWeightKg(capacity), defId).toBe(capacity);
      expect(effectiveMaxWeightKg(capacity), defId).toBeCloseTo(capacity * 1.2, 10);
      expect(kgToWeightRatio(capacity, capacity), defId).toBe(1);
      expect(kgToWeightRatio(capacity * 1.2, capacity), defId).toBeCloseTo(1.2, 10);
    }
    // Pochete 12 kg + talento +6 = 18 kg nominais / 21,6 kg de teto.
    expect(effectiveNominalWeightKg(12, 6)).toBe(18);
    expect(effectiveMaxWeightKg(12, 6)).toBeCloseTo(21.6, 10);
  });

  it('base inválida cai em 8 kg e bônus inválido/negativo é ignorado', () => {
    expect(effectiveNominalWeightKg(0)).toBe(8);
    expect(effectiveNominalWeightKg(-4)).toBe(8);
    expect(effectiveNominalWeightKg(Number.NaN)).toBe(8);
    expect(effectiveNominalWeightKg(8, -3)).toBe(8);
    expect(effectiveNominalWeightKg(8, Number.NaN)).toBe(8);
    expect(effectiveNominalWeightKg(12, Number.POSITIVE_INFINITY)).toBe(12);
    expect(kgToWeightRatio(8, 0)).toBe(1);
    expect(kgToWeightRatio(8, -10)).toBe(1);
    expect(weightRatioToKg(1, 0)).toBe(8);
  });
});
