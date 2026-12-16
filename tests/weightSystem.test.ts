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
  BASE_OPERATOR_CARRY_CAPACITY_KG,
  NO_BACKPACK_CARRY_CAPACITY_KG,
  computeCarryCapacityKg,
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

describe('peso P5.5 — capacidade base 14 kg, bônus +6 kg e teto ×1,2', () => {
  it('sem cinto/mochila usa 14 kg nominais e 16,8 kg de teto; kgToWeightRatio usa 14 por padrão', () => {
    expect(BASE_OPERATOR_CARRY_CAPACITY_KG).toBe(14);
    expect(NO_BACKPACK_CARRY_CAPACITY_KG).toBe(14);
    expect(effectiveNominalWeightKg()).toBe(14);
    expect(effectiveMaxWeightKg()).toBeCloseTo(16.8, 10);
    expect(kgToWeightRatio(0)).toBe(0);
    expect(kgToWeightRatio(7)).toBe(0.5);
    expect(kgToWeightRatio(14)).toBe(1);
    expect(kgToWeightRatio(16.8)).toBeCloseTo(1.2, 10);
    expect(kgToWeightRatio(20)).toBe(1.2);
    expect(weightRatioToKg(0)).toBe(0);
    expect(weightRatioToKg(0.5)).toBe(7);
    expect(weightRatioToKg(1)).toBe(14);
    expect(weightRatioToKg(1.2)).toBe(14);
  });

  it('talento logistics_capacity soma +6 kg: 14→20 nominal e 24 de teto', () => {
    expect(effectiveNominalWeightKg(14, 6)).toBe(20);
    expect(effectiveMaxWeightKg(14, 6)).toBeCloseTo(24, 10);
    expect(kgToWeightRatio(20, effectiveNominalWeightKg(14, 6))).toBe(1);
    expect(kgToWeightRatio(24, 20)).toBeCloseTo(1.2, 10);
    expect(weightRatioToKg(1, 20)).toBe(20);
    expect(weightRatioToKg(1.2, 20)).toBe(20);
  });

  it('capacidade por mochila: totais 18/22/27/34/42 kg e teto ×1,2', () => {
    const capacities: Array<[ItemId, number]> = [
      ['equip_backpack_pouch', 18],
      ['equip_backpack_small', 22],
      ['equip_backpack_basic', 27],
      ['equip_backpack_large', 34],
      ['equip_backpack_expedition', 42],
    ];
    for (const [defId, capacity] of capacities) {
      expect(getBackpackCarryCapacityKg(defId), defId).toBe(capacity);
      expect(effectiveNominalWeightKg(capacity), defId).toBe(capacity);
      expect(effectiveMaxWeightKg(capacity), defId).toBeCloseTo(capacity * 1.2, 10);
      expect(kgToWeightRatio(capacity, capacity), defId).toBe(1);
      expect(kgToWeightRatio(capacity * 1.2, capacity), defId).toBeCloseTo(1.2, 10);
    }
    // Pochete 18 kg + talento +6 = 24 kg nominais / 28,8 kg de teto.
    expect(effectiveNominalWeightKg(18, 6)).toBe(24);
    expect(effectiveMaxWeightKg(18, 6)).toBeCloseTo(28.8, 10);
  });

  it('combina base + cinto + mochila via computeCarryCapacityKg com tetos ×1,2', () => {
    const cases: Array<{
      equipment: Parameters<typeof computeCarryCapacityKg>[0];
      skill?: number;
      nominal: number;
      max: number;
    }> = [
      { equipment: null, nominal: 14, max: 16.8 },
      { equipment: { belt: { defId: 'equip_belt_basic' } }, nominal: 16, max: 19.2 },
      { equipment: { belt: { defId: 'equip_belt_t2' } }, nominal: 18, max: 21.6 },
      { equipment: { belt: { defId: 'equip_belt_t3' } }, nominal: 20, max: 24 },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_pouch' },
          belt: { defId: 'equip_belt_basic' },
        },
        nominal: 20,
        max: 24,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_small' },
          belt: { defId: 'equip_belt_t2' },
        },
        nominal: 26,
        max: 31.2,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_basic' },
          belt: { defId: 'equip_belt_t2' },
        },
        nominal: 31,
        max: 37.2,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_basic' },
          belt: { defId: 'equip_belt_t3' },
        },
        nominal: 33,
        max: 39.6,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_large' },
          belt: { defId: 'equip_belt_t3' },
        },
        nominal: 40,
        max: 48,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_expedition' },
          belt: { defId: 'equip_belt_t3' },
        },
        nominal: 48,
        max: 57.6,
      },
      {
        equipment: {
          backpack: { defId: 'equip_backpack_pouch' },
          belt: { defId: 'equip_belt_basic' },
        },
        skill: 6,
        nominal: 26,
        max: 31.2,
      },
      { equipment: null, skill: 6, nominal: 20, max: 24 },
    ];
    for (const c of cases) {
      const nominal = computeCarryCapacityKg(c.equipment, c.skill ?? 0);
      expect(nominal).toBe(c.nominal);
      expect(effectiveNominalWeightKg(nominal), 'sem duplicar talento').toBe(c.nominal);
      expect(effectiveMaxWeightKg(nominal, 0)).toBeCloseTo(c.max, 10);
      expect(kgToWeightRatio(c.nominal, nominal)).toBe(1);
      expect(kgToWeightRatio(c.max, nominal)).toBeCloseTo(1.2, 10);
    }
    // Sanitização de talento no compute: inválido/negativo/não-finito ignora.
    for (const bad of [-6, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(computeCarryCapacityKg(null, bad)).toBe(14);
    }
  });

  it('base inválida cai em 14 kg e bônus inválido/negativo é ignorado', () => {
    expect(effectiveNominalWeightKg(0)).toBe(14);
    expect(effectiveNominalWeightKg(-4)).toBe(14);
    expect(effectiveNominalWeightKg(Number.NaN)).toBe(14);
    expect(effectiveNominalWeightKg(14, -3)).toBe(14);
    expect(effectiveNominalWeightKg(14, Number.NaN)).toBe(14);
    expect(effectiveNominalWeightKg(18, Number.POSITIVE_INFINITY)).toBe(18);
    expect(kgToWeightRatio(14, 0)).toBe(1);
    expect(kgToWeightRatio(14, -10)).toBe(1);
    expect(weightRatioToKg(1, 0)).toBe(14);
    expect(effectiveMaxWeightKg(0)).toBeCloseTo(16.8, 10);
  });
});
