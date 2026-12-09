import { describe, expect, it } from 'vitest';
import {
  ITEM_DEFS,
  getItemDef,
  isStackable,
  requireItemDef,
} from '../src/shared/items';

const EXPECTED_IDS = [
  'ammo_12g',
  'ammo_9mm',
  'equip_backpack_basic',
  'equip_belt_basic',
  'equip_body_armor_basic',
  'item_grenade',
  'item_keycard',
  'item_medkit',
  'loot_electronics',
  'loot_medsupplies',
  'loot_scrap',
  'mod_compensator',
  'mod_extended_mag',
  'mod_foregrip',
  'mod_optic',
  'mod_suppressor',
  'weapon_pistol',
  'weapon_shotgun',
  'weapon_smg',
] as const;

describe('ITEM_DEFS', () => {
  it('contém exatamente os 19 itens (15 da v0.2 + 3 de equipamento + keycard)', () => {
    expect(Object.keys(ITEM_DEFS).sort()).toEqual([...EXPECTED_IDS]);
  });

  it('mantém id, grade, peso, pilha e valor consistentes em todas as defs', () => {
    for (const [id, def] of Object.entries(ITEM_DEFS)) {
      expect(def.id).toBe(id);
      expect(def.name.length).toBeGreaterThan(0);
      expect(Number.isInteger(def.grid.w)).toBe(true);
      expect(Number.isInteger(def.grid.h)).toBe(true);
      expect(def.grid.w).toBeGreaterThan(0);
      expect(def.grid.h).toBeGreaterThan(0);
      expect(def.weightKg).toBeGreaterThan(0);
      expect(Number.isInteger(def.stackMax)).toBe(true);
      expect(def.stackMax).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(def.value)).toBe(true);
      expect(def.value).toBeGreaterThanOrEqual(0);
    }
  });

  it('define as três armas com grade, peso e valor', () => {
    expect(requireItemDef('weapon_pistol')).toMatchObject({
      category: 'weapon',
      grid: { w: 2, h: 1 },
      weightKg: 1.2,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_smg')).toMatchObject({
      category: 'weapon',
      grid: { w: 3, h: 2 },
      weightKg: 2.6,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_shotgun')).toMatchObject({
      category: 'weapon',
      grid: { w: 4, h: 2 },
      weightKg: 4.4,
      stackMax: 1,
    });
  });

  it('define os cinco mods como 1×1, não empilháveis', () => {
    const modIds = [
      'mod_suppressor',
      'mod_compensator',
      'mod_optic',
      'mod_foregrip',
      'mod_extended_mag',
    ] as const;

    for (const id of modIds) {
      expect(requireItemDef(id)).toMatchObject({
        category: 'mod',
        grid: { w: 1, h: 1 },
        stackMax: 1,
      });
    }

    expect(requireItemDef('mod_suppressor').weightKg).toBe(0.4);
    expect(requireItemDef('mod_compensator').weightKg).toBe(0.3);
    expect(requireItemDef('mod_optic').weightKg).toBe(0.25);
    expect(requireItemDef('mod_foregrip').weightKg).toBe(0.3);
    expect(requireItemDef('mod_extended_mag').weightKg).toBe(0.35);
  });

  it('define medkit e granada com as categorias corretas', () => {
    expect(requireItemDef('item_medkit')).toMatchObject({
      category: 'consumable',
      grid: { w: 1, h: 2 },
      weightKg: 0.9,
      stackMax: 1,
    });
    expect(requireItemDef('item_grenade')).toMatchObject({
      category: 'explosive',
      grid: { w: 1, h: 1 },
      weightKg: 0.5,
      stackMax: 1,
    });
  });

  it('define o keycard do cofre como loot comum 1×1 e peso simbólico (D5)', () => {
    const keycard = requireItemDef('item_keycard');

    expect(keycard).toMatchObject({
      id: 'item_keycard',
      name: 'Cartão-chave',
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.1,
      stackMax: 1,
      value: 40,
    });
    expect(keycard.description).toContain('cofre');
    expect(isStackable(keycard)).toBe(false);
    expect(keycard.equipment).toBeUndefined();
    expect(keycard.ammoType).toBeUndefined();
  });

  it('define as munições com pilha 120/40 e peso por unidade', () => {
    expect(requireItemDef('ammo_9mm')).toMatchObject({
      category: 'ammo',
      grid: { w: 1, h: 1 },
      weightKg: 0.01,
      stackMax: 120,
      ammoType: '9mm',
    });
    expect(requireItemDef('ammo_12g')).toMatchObject({
      category: 'ammo',
      grid: { w: 1, h: 1 },
      weightKg: 0.04,
      stackMax: 40,
      ammoType: '12g',
    });
  });

  it('define os três itens de equipamento vestível da v0.3.2', () => {
    expect(requireItemDef('equip_body_armor_basic')).toMatchObject({
      name: 'Colete Balístico',
      category: 'equipment',
      grid: { w: 2, h: 2 },
      weightKg: 4.0,
      stackMax: 1,
      value: 60,
      equipment: { slot: 'armor', damageReduction: 0.25 },
    });
    expect(requireItemDef('equip_belt_basic')).toMatchObject({
      name: 'Cinto Tático',
      category: 'equipment',
      grid: { w: 2, h: 1 },
      weightKg: 0.8,
      stackMax: 1,
      value: 25,
      equipment: { slot: 'belt', beltSlots: 3 },
    });
    expect(requireItemDef('equip_backpack_basic')).toMatchObject({
      name: 'Mochila Padrão',
      category: 'equipment',
      grid: { w: 2, h: 2 },
      weightKg: 1.0,
      stackMax: 1,
      value: 40,
      equipment: { slot: 'backpack', backpackGrid: { w: 8, h: 6 } },
    });
  });

  it('define o loot com valores da seção 7.1', () => {
    expect(requireItemDef('loot_scrap')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.5,
      stackMax: 1,
      value: 10,
    });
    expect(requireItemDef('loot_electronics')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 2 },
      weightKg: 0.8,
      stackMax: 1,
      value: 35,
    });
    expect(requireItemDef('loot_medsupplies')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.4,
      stackMax: 1,
      value: 20,
    });
  });

  it('só considera empilháveis os itens com stackMax > 1', () => {
    expect(isStackable(requireItemDef('ammo_9mm'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_12g'))).toBe(true);

    for (const id of EXPECTED_IDS) {
      const def = requireItemDef(id);
      if (def.category !== 'ammo') {
        expect(isStackable(def)).toBe(false);
      }
    }
  });
});

describe('helpers de item', () => {
  it('getItemDef devolve a def conhecida e undefined para id desconhecido', () => {
    expect(getItemDef('weapon_smg')?.name).toBe('SMG 9mm');
    expect(getItemDef('does_not_exist')).toBeUndefined();
  });

  it('requireItemDef lança erro descritivo para id desconhecido', () => {
    expect(() => requireItemDef('does_not_exist')).toThrow(/desconhecido/);
  });
});
