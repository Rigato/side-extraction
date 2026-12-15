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
  it('multiplica o peso unitário pela quantidade da pilha', () => {
    expect(itemWeight(makeInstance('ammo_9mm', 30), ITEM_DEFS)).toBeCloseTo(0.3, 10);
    expect(itemWeight(makeInstance('ammo_9mm', 120), ITEM_DEFS)).toBeCloseTo(1.2, 10);
    expect(itemWeight(makeInstance('ammo_12g', 40), ITEM_DEFS)).toBeCloseTo(1.6, 10);
    expect(itemWeight(makeInstance('loot_scrap'), ITEM_DEFS)).toBeCloseTo(0.5, 10);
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

    // 2,6 + 0,40 + 0,25 + 0,60 + 0,50.
    expect(sumGridWeight(grid, ITEM_DEFS)).toBeCloseTo(4.35, 10);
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
  it('mapeia 0–48 kg em 0–1,2 com clamp', () => {
    expect(kgToWeightRatio(0)).toBe(0);
    expect(kgToWeightRatio(20)).toBe(0.5);
    expect(kgToWeightRatio(WEIGHT_LIMITS.maxKg)).toBe(1);
    expect(kgToWeightRatio(48)).toBe(1.2);
    expect(kgToWeightRatio(60)).toBe(1.2);
    expect(kgToWeightRatio(-5)).toBe(0);
  });

  it('trata NaN como 0 e satura os infinitos', () => {
    expect(kgToWeightRatio(Number.NaN)).toBe(0);
    expect(kgToWeightRatio(Number.POSITIVE_INFINITY)).toBe(1.2);
    expect(kgToWeightRatio(Number.NEGATIVE_INFINITY)).toBe(0);
  });

  it('preserva os cortes de faixa existentes', () => {
    expect(getWeightBand(kgToWeightRatio(20))).toBe('nominal');
    expect(getWeightBand(kgToWeightRatio(34))).toBe('heavy');
    expect(getWeightBand(kgToWeightRatio(40))).toBe('heavy');
    expect(getWeightBand(kgToWeightRatio(40.4))).toBe('overloaded');
    expect(getWeightBand(kgToWeightRatio(48))).toBe('overloaded');
  });
});

describe('WeightBand', () => {
  it('reconcilia o tipo reexportado com state.ts', () => {
    const fromSystem: SystemWeightBand = getWeightBand(1.1);
    const fromState: StateWeightBand = fromSystem;

    expect(fromState).toBe('overloaded');
  });
});

describe('kgToWeightRatio — capacidade efetiva (WP3.2)', () => {
  it('sem bônus mantém 40 kg nominais e 48 kg de teto', () => {
    expect(kgToWeightRatio(40, 40)).toBe(1);
    expect(kgToWeightRatio(48, 40)).toBe(1.2);
  });

  it('com +6 kg (capacidade 46) desloca nominal e teto', () => {
    expect(kgToWeightRatio(46, 46)).toBe(1);
    expect(kgToWeightRatio(48, 46)).toBeCloseTo(48 / 46, 10);
    expect(kgToWeightRatio(48, 46)).toBeLessThan(1.2);
    expect(kgToWeightRatio(55.2, 46)).toBeCloseTo(1.2, 10);
  });
});
