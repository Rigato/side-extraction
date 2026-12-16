import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../src/shared/items';
import { itemWeight, sumGridWeight } from '../src/shared/inventoryMath';
import type { ItemInstance } from '../src/shared/items';
import {
  WEIGHT_LIMITS,
  getWeightBand,
  kgToWeightRatio,
} from '../src/game/systems/WeightSystem';
import type { WeightBand as SystemWeightBand } from '../src/game/systems/WeightSystem';
import type { WeightBand as StateWeightBand } from '../src/shared/state';
import { FIXTURE_DEFS, makeGrid, makeInstance } from './fixtures/etapa2';

describe('itemWeight', () => {
  it('multiplica o peso unitário pela quantidade da pilha (pesos P5.5)', () => {
    expect(itemWeight(makeInstance('ammo_9mm', 30), ITEM_DEFS)).toBeCloseTo(0.45, 10);
    expect(itemWeight(makeInstance('ammo_9mm', 120), ITEM_DEFS)).toBeCloseTo(1.8, 10);
    expect(itemWeight(makeInstance('ammo_12g', 40), ITEM_DEFS)).toBeCloseTo(2.4, 10);
    expect(itemWeight(makeInstance('ammo_556', 90), ITEM_DEFS)).toBeCloseTo(2.25, 10);
    expect(itemWeight(makeInstance('ammo_762', 60), ITEM_DEFS)).toBeCloseTo(2.1, 10);
    expect(itemWeight(makeInstance('ammo_40mm', 10), ITEM_DEFS)).toBeCloseTo(3.5, 10);
    expect(itemWeight(makeInstance('loot_scrap'), ITEM_DEFS)).toBeCloseTo(0.45, 10);
    expect(itemWeight(makeInstance('loot_scrap', 3), ITEM_DEFS)).toBeCloseTo(1.35, 10);
    expect(itemWeight(makeInstance('loot_electronics'), ITEM_DEFS)).toBeCloseTo(0.2, 10);
    expect(itemWeight(makeInstance('loot_electronics', 5), ITEM_DEFS)).toBeCloseTo(1.0, 10);
    expect(itemWeight(makeInstance('loot_medsupplies'), ITEM_DEFS)).toBeCloseTo(0.25, 10);
    expect(itemWeight(makeInstance('loot_medsupplies', 4), ITEM_DEFS)).toBeCloseTo(1.0, 10);
  });

  it('soma os mods acoplados recursivamente', () => {
    const nestedOptic = makeInstance('mod_optic');
    const suppressor = makeInstance('mod_suppressor', 1, {
      mods: { optic: nestedOptic },
    });
    const smg = makeInstance('weapon_smg', 1, {
      mods: {
        muzzle: suppressor,
        optic: makeInstance('mod_optic'),
      },
    });

    // 2,6 (SMG) + 0,40 (silenciador) + 0,25 (mira aninhada) + 0,25 (mira).
    expect(itemWeight(smg, ITEM_DEFS)).toBeCloseTo(3.5, 10);
  });

  it('usa a tabela de defs injetada (fixtures)', () => {
    expect(itemWeight(makeInstance('fixture_rifle'), FIXTURE_DEFS)).toBeCloseTo(2.5, 10);
    expect(itemWeight(makeInstance('fixture_ammo', 30), FIXTURE_DEFS)).toBeCloseTo(0.3, 10);
  });

  it('P4.7: a Multitool pesa 0,45 kg e é não empilhável na carga', () => {
    expect(ITEM_DEFS.item_multitool?.weightKg).toBe(0.45);
    expect(itemWeight(makeInstance('item_multitool'), ITEM_DEFS)).toBeCloseTo(0.45, 10);
    expect(ITEM_DEFS.item_multitool?.stackMax).toBe(1);
  });

  it('lança para defId desconhecido em vez de esconder corrupção', () => {
    const unknown: ItemInstance = {
      instanceId: 'unknown-1',
      defId: 'does_not_exist',
      quantity: 1,
    };

    expect(() => itemWeight(unknown, ITEM_DEFS)).toThrow(/desconhecido/);
  });
});

describe('sumGridWeight', () => {
  it('soma arma, mods, munição e loot da grade', () => {
    const smg = makeInstance('weapon_smg', 1, {
      mods: {
        muzzle: makeInstance('mod_suppressor'),
        optic: makeInstance('mod_optic'),
      },
    });
    const grid = makeGrid(8, 6, [
      { instance: smg, x: 0, y: 0 },
      { instance: makeInstance('ammo_9mm', 60), x: 3, y: 0 },
      { instance: makeInstance('loot_scrap'), x: 4, y: 0 },
    ]);

    // 2,6 + 0,40 + 0,25 + 0,90 (60×0,015) + 0,45 = 4,60.
    expect(sumGridWeight(grid, ITEM_DEFS)).toBeCloseTo(4.6, 10);
  });

  it('soma zero para grade vazia e funciona com fixtures', () => {
    const empty = makeGrid(8, 6);
    expect(sumGridWeight(empty, ITEM_DEFS)).toBe(0);

    const fixtures = makeGrid(8, 6, [
      { instance: makeInstance('fixture_rifle'), x: 0, y: 0 },
      { instance: makeInstance('fixture_ammo', 30), x: 4, y: 0 },
      { instance: makeInstance('fixture_medkit'), x: 0, y: 2 },
    ]);
    expect(sumGridWeight(fixtures, FIXTURE_DEFS)).toBeCloseTo(3.7, 10);
  });
});

describe('kgToWeightRatio', () => {
  it('mapeia 0–16,8 kg (capacidade padrão 14 kg) em 0–1,2 com clamp', () => {
    expect(WEIGHT_LIMITS.maxRatio).toBe(1.2);
    expect(kgToWeightRatio(0)).toBe(0);
    expect(kgToWeightRatio(7)).toBe(0.5);
    expect(kgToWeightRatio(14)).toBe(1);
    expect(kgToWeightRatio(16.8)).toBeCloseTo(1.2, 10);
    expect(kgToWeightRatio(60)).toBe(1.2);
    expect(kgToWeightRatio(-5)).toBe(0);
  });

  it('trata NaN como 0 e satura os infinitos', () => {
    expect(kgToWeightRatio(Number.NaN)).toBe(0);
    expect(kgToWeightRatio(Number.POSITIVE_INFINITY)).toBe(1.2);
    expect(kgToWeightRatio(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('preserva os cortes de faixa existentes na capacidade padrão 14 kg', () => {
    expect(getWeightBand(kgToWeightRatio(7))).toBe('nominal'); // 0.5
    expect(getWeightBand(kgToWeightRatio(11.9))).toBe('heavy'); // 0.85
    expect(getWeightBand(kgToWeightRatio(14))).toBe('heavy'); // 1.0
    expect(getWeightBand(kgToWeightRatio(14.14))).toBe('overloaded'); // 1.01
    expect(getWeightBand(kgToWeightRatio(16.8))).toBe('overloaded');
  });
});

describe('WeightBand', () => {
  it('reconcilia o tipo reexportado com state.ts', () => {
    const fromSystem: SystemWeightBand = getWeightBand(1.1);
    const fromState: StateWeightBand = fromSystem;

    expect(fromState).toBe('overloaded');
  });
});

describe('kgToWeightRatio — capacidade efetiva P5.5', () => {
  it('usa a capacidade nominal informada (base 14 kg) e satura no teto ×1,2', () => {
    expect(kgToWeightRatio(14, 14)).toBe(1);
    expect(kgToWeightRatio(16.8, 14)).toBeCloseTo(1.2, 10);
    expect(kgToWeightRatio(40, 40)).toBe(1);
    expect(kgToWeightRatio(48, 40)).toBe(1.2);
  });

  it('com capacidade 20 (14 + 6 do talento) desloca nominal e teto', () => {
    expect(kgToWeightRatio(20, 20)).toBe(1);
    expect(kgToWeightRatio(21, 20)).toBeCloseTo(21 / 20, 10);
    expect(kgToWeightRatio(21, 20)).toBeLessThan(1.2);
    expect(kgToWeightRatio(24, 20)).toBeCloseTo(1.2, 10);
  });

  it('curva inicial da Pochete P5.5: 5,05 kg / 18 kg ≈ 28% e 9,0 kg / 18 kg = 50%', () => {
    expect(kgToWeightRatio(5.05, 18)).toBeCloseTo(0.2806, 3);
    expect(getWeightBand(kgToWeightRatio(5.05, 18))).toBe('light');
    expect(kgToWeightRatio(9.0, 18)).toBe(0.5);
    expect(getWeightBand(kgToWeightRatio(9.0, 18))).toBe('nominal');
    expect(kgToWeightRatio(18, 18)).toBe(1);
    expect(kgToWeightRatio(21.6, 18)).toBeCloseTo(1.2, 10);
  });
});
