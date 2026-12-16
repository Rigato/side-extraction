import { describe, expect, it } from 'vitest';
import {
  BACKPACK_GRID,
  BACKPACK_GRID_BASIC,
  BACKPACK_GRID_EXPEDITION,
  BACKPACK_GRID_LARGE,
  BACKPACK_GRID_POUCH,
  BACKPACK_GRID_SMALL,
  ITEM_DEFS,
  NO_BACKPACK_CARRY_CAPACITY_KG,
  getBackpackCarryCapacityKg,
  getItemDef,
  isStackable,
  requireItemDef,
} from '../src/shared/items';

const EXPECTED_IDS = [
  'ammo_12g',
  'ammo_40mm',
  'ammo_556',
  'ammo_762',
  'ammo_9mm',
  'equip_backpack_basic',
  'equip_backpack_expedition',
  'equip_backpack_large',
  'equip_backpack_pouch',
  'equip_backpack_small',
  'equip_belt_basic',
  'equip_belt_t2',
  'equip_belt_t3',
  'equip_body_armor_basic',
  'equip_body_armor_heavy',
  'equip_body_armor_light',
  'equip_body_armor_tactical',
  'equip_gas_mask',
  'equip_helmet_tactical',
  'item_arena_pass',
  'item_breach_charge',
  'item_grenade',
  'item_keycard',
  'item_medkit',
  'item_multitool',
  'loot_electronics',
  'loot_medsupplies',
  'loot_scrap',
  'mod_compensator',
  'mod_extended_mag',
  'mod_foregrip',
  'mod_optic',
  'mod_stock_heavy',
  'mod_stock_light',
  'mod_suppressor',
  'weapon_carbine',
  'weapon_grenade_launcher',
  'weapon_pistol',
  'weapon_rifle',
  'weapon_shotgun',
  'weapon_smg',
  'weapon_sniper',
] as const;

describe('ITEM_DEFS', () => {
  it('contém exatamente os 42 itens (40 anteriores + Pochete e Expedição P5.3)', () => {
    expect(Object.keys(ITEM_DEFS).sort()).toEqual([...EXPECTED_IDS]);
  });

  it('P3.3: define o Passe da Arena 1×1, empilhável até 5, consumível de alto valor', () => {
    expect(requireItemDef('item_arena_pass')).toMatchObject({
      id: 'item_arena_pass',
      category: 'consumable',
      grid: { w: 1, h: 1 },
      stackMax: 5,
      value: 350,
      assetKey: 'icon_arena_pass',
    });
    expect(requireItemDef('item_arena_pass').description).toContain('Arena');
  });

  it('P4.7: define a Multitool Tática 1×1, 0,45 kg, sem pilha e com 3 cargas', () => {
    const tool = requireItemDef('item_multitool');

    expect(tool).toMatchObject({
      id: 'item_multitool',
      name: 'Multitool Tática',
      category: 'consumable',
      grid: { w: 1, h: 1 },
      weightKg: 0.45,
      stackMax: 1,
      maxDurability: 3,
      assetKey: 'icon_multitool',
    });
    expect(tool.description).toContain('3 cargas');
    expect(isStackable(tool)).toBe(false);
    // O schema não inventa campo `durability` na def: a carga atual é de
    // ItemInstance.durabilidade; ausente = cheia (3) via getItemDurability.
    expect(tool.equipment).toBeUndefined();
    expect(tool.ammoType).toBeUndefined();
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

  it('define as quatro novas armas do WP2.1 com calibre e porte coerentes', () => {
    expect(requireItemDef('weapon_carbine')).toMatchObject({
      category: 'weapon',
      grid: { w: 4, h: 2 },
      weightKg: 3.1,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_rifle')).toMatchObject({
      category: 'weapon',
      grid: { w: 4, h: 2 },
      weightKg: 3.8,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_sniper')).toMatchObject({
      category: 'weapon',
      grid: { w: 5, h: 2 },
      weightKg: 5.4,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_grenade_launcher')).toMatchObject({
      category: 'weapon',
      grid: { w: 5, h: 2 },
      weightKg: 6.8,
      stackMax: 1,
    });
  });

  it('define os sete mods como 1×1, não empilháveis, incluindo as coronhas', () => {
    const modIds = [
      'mod_suppressor',
      'mod_compensator',
      'mod_optic',
      'mod_foregrip',
      'mod_extended_mag',
      'mod_stock_light',
      'mod_stock_heavy',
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
    expect(requireItemDef('mod_stock_light').weightKg).toBe(0.25);
    expect(requireItemDef('mod_stock_heavy').weightKg).toBe(0.55);
  });

  it('define a carga de demolição como explosivo 1×1 não empilhável', () => {
    expect(requireItemDef('item_breach_charge')).toMatchObject({
      category: 'explosive',
      grid: { w: 1, h: 1 },
      weightKg: 0.8,
      stackMax: 1,
      value: 120,
    });
    expect(requireItemDef('item_breach_charge').description).toContain(
      'detonação temporizada',
    );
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

  it('define as munições com pilhas, pesos e valores por calibre', () => {
    expect(requireItemDef('ammo_9mm')).toMatchObject({
      category: 'ammo',
      grid: { w: 1, h: 1 },
      weightKg: 0.015,
      stackMax: 120,
      ammoType: '9mm',
    });
    expect(requireItemDef('ammo_12g')).toMatchObject({
      category: 'ammo',
      grid: { w: 1, h: 1 },
      weightKg: 0.06,
      stackMax: 40,
      ammoType: '12g',
    });
    expect(requireItemDef('ammo_556')).toMatchObject({
      category: 'ammo',
      weightKg: 0.025,
      stackMax: 90,
      ammoType: '5.56',
    });
    expect(requireItemDef('ammo_762')).toMatchObject({
      category: 'ammo',
      weightKg: 0.035,
      stackMax: 60,
      ammoType: '7.62',
    });
    expect(requireItemDef('ammo_40mm')).toMatchObject({
      category: 'ammo',
      weightKg: 0.35,
      stackMax: 10,
      ammoType: '40mm',
    });
    // 40mm é raro e mais caro que os calibres convencionais.
    expect(requireItemDef('ammo_40mm').value).toBeGreaterThan(
      requireItemDef('ammo_762').value,
    );
    expect(requireItemDef('ammo_40mm').value).toBeGreaterThan(
      requireItemDef('ammo_12g').value,
    );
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
      name: 'Mochila Tática',
      category: 'equipment',
      grid: { w: 1, h: 1 },
      weightKg: 1.1,
      stackMax: 1,
      value: 40,
      equipment: { slot: 'backpack', backpackGrid: { w: 6, h: 5 }, carryCapacityKg: 25 },
    });
  });

  it('define os tiers de armadura (leve 20%, tática 35%, pesada 50%) com peso crescente', () => {
    expect(requireItemDef('equip_body_armor_light')).toMatchObject({
      category: 'equipment',
      weightKg: 2.5,
      stackMax: 1,
      equipment: { slot: 'armor', damageReduction: 0.2 },
    });
    expect(requireItemDef('equip_body_armor_tactical')).toMatchObject({
      category: 'equipment',
      weightKg: 5.0,
      stackMax: 1,
      equipment: { slot: 'armor', damageReduction: 0.35 },
    });
    expect(requireItemDef('equip_body_armor_heavy')).toMatchObject({
      category: 'equipment',
      weightKg: 9.0,
      stackMax: 1,
      equipment: { slot: 'armor', damageReduction: 0.5 },
    });
    // O básico legado continua 25%, sem migração de saves.
    expect(requireItemDef('equip_body_armor_basic').equipment?.damageReduction).toBe(0.25);
  });

  it('define cintos T2/T3 (4/5 slots)', () => {
    expect(requireItemDef('equip_belt_t2')).toMatchObject({
      category: 'equipment',
      equipment: { slot: 'belt', beltSlots: 4 },
    });
    expect(requireItemDef('equip_belt_t3')).toMatchObject({
      category: 'equipment',
      equipment: { slot: 'belt', beltSlots: 5 },
    });
  });

  it('P5.3: define os 5 tiers de mochila (1×1 guardada, grades internas, capacidade, peso e valor)', () => {
    const tiers = [
      {
        defId: 'equip_backpack_pouch',
        name: 'Pochete Improvisada',
        grid: { w: 3, h: 3 },
        capacity: 12,
        weightKg: 0.4,
        value: 35,
      },
      {
        defId: 'equip_backpack_small',
        name: 'Mochila Compacta',
        grid: { w: 5, h: 4 },
        capacity: 18,
        weightKg: 0.7,
        value: 30,
      },
      {
        defId: 'equip_backpack_basic',
        name: 'Mochila Tática',
        grid: { w: 6, h: 5 },
        capacity: 25,
        weightKg: 1.1,
        value: 40,
      },
      {
        defId: 'equip_backpack_large',
        name: 'Mochila de Carga',
        grid: { w: 8, h: 6 },
        capacity: 33,
        weightKg: 1.6,
        value: 190,
      },
      {
        defId: 'equip_backpack_expedition',
        name: 'Mochila de Expedição',
        grid: { w: 10, h: 7 },
        capacity: 42,
        weightKg: 2.2,
        value: 400,
      },
    ] as const;

    for (const tier of tiers) {
      const def = requireItemDef(tier.defId);
      expect(def, tier.defId).toMatchObject({
        name: tier.name,
        category: 'equipment',
        grid: { w: 1, h: 1 },
        weightKg: tier.weightKg,
        stackMax: 1,
        value: tier.value,
        equipment: {
          slot: 'backpack',
          backpackGrid: tier.grid,
          carryCapacityKg: tier.capacity,
        },
      });
      expect(getBackpackCarryCapacityKg(tier.defId), tier.defId).toBe(tier.capacity);
      expect(def.maxDurability).toBeUndefined();
    }

    expect(BACKPACK_GRID_POUCH).toEqual({ w: 3, h: 3 });
    expect(BACKPACK_GRID_SMALL).toEqual({ w: 5, h: 4 });
    expect(BACKPACK_GRID_BASIC).toEqual({ w: 6, h: 5 });
    expect(BACKPACK_GRID_LARGE).toEqual({ w: 8, h: 6 });
    expect(BACKPACK_GRID_EXPEDITION).toEqual({ w: 10, h: 7 });
    expect(BACKPACK_GRID).toEqual({ w: 8, h: 6 });
    expect(NO_BACKPACK_CARRY_CAPACITY_KG).toBe(8);
    expect(getBackpackCarryCapacityKg(undefined)).toBe(8);
    expect(getBackpackCarryCapacityKg(null)).toBe(8);
    expect(getBackpackCarryCapacityKg('def_inexistente')).toBe(8);
    expect(getBackpackCarryCapacityKg('equip_body_armor_basic')).toBe(8);
  });

  it('define capacete tático e máscara de gás no slot helmet com gasResistance', () => {
    expect(requireItemDef('equip_helmet_tactical')).toMatchObject({
      category: 'equipment',
      stackMax: 1,
      equipment: { slot: 'helmet', damageReduction: 0.08 },
    });
    expect(requireItemDef('equip_helmet_tactical').equipment?.gasResistance).toBeUndefined();

    const mask = requireItemDef('equip_gas_mask');
    expect(mask).toMatchObject({
      category: 'equipment',
      stackMax: 1,
      equipment: { slot: 'helmet', damageReduction: 0.05, gasResistance: 0.85 },
    });
    expect(mask.equipment?.gasResistance).toBeGreaterThan(
      mask.equipment?.damageReduction ?? 0,
    );
  });

  it('define o loot com valores da seção 7.1 e pesos recalibrados P5.3', () => {
    expect(requireItemDef('loot_scrap')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 1.2,
      stackMax: 1,
      value: 10,
    });
    expect(requireItemDef('loot_electronics')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 2 },
      weightKg: 1.4,
      stackMax: 1,
      value: 35,
    });
    expect(requireItemDef('loot_medsupplies')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.8,
      stackMax: 1,
      value: 20,
    });
  });

  it('só considera empilháveis os itens com stackMax > 1', () => {
    expect(isStackable(requireItemDef('ammo_9mm'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_12g'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_556'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_762'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_40mm'))).toBe(true);
    expect(isStackable(requireItemDef('item_arena_pass'))).toBe(true);

    for (const id of EXPECTED_IDS) {
      const def = requireItemDef(id);
      if (def.category !== 'ammo' && id !== 'item_arena_pass') {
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
