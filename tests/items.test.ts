import { describe, expect, it } from 'vitest';
import { isSellable, sellValue } from '../src/shared/economy';
import {
  BACKPACK_GRID,
  BACKPACK_GRID_BASIC,
  BACKPACK_GRID_EXPEDITION,
  BACKPACK_GRID_LARGE,
  BACKPACK_GRID_POUCH,
  BACKPACK_GRID_SMALL,
  BASE_OPERATOR_CARRY_CAPACITY_KG,
  ITEM_DEFS,
  NO_BACKPACK_CARRY_CAPACITY_KG,
  computeCarryCapacityKg,
  getBackpackCarryCapacityKg,
  getItemDef,
  isStackable,
  requireItemDef,
  type ItemId,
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
  'item_medkit_large',
  'item_multitool',
  'loot_blackbox',
  'loot_copper_coil',
  'loot_cryo_vial',
  'loot_data_tape',
  'loot_dosimeter',
  'loot_electronics',
  'loot_gold_relay',
  'loot_medsupplies',
  'loot_pressure_valve',
  'loot_ration_tin',
  'loot_scrap',
  'loot_silver_watch',
  'loot_turbine_core',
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
  it('contém exatamente os 53 itens (43 anteriores + 10 itens valiosos P5.11)', () => {
    expect(Object.keys(ITEM_DEFS).sort()).toEqual([...EXPECTED_IDS]);
  });

  it('P5.11: define os 10 itens valiosos de loot com grade/peso/pilha/valor exatos e venda a 100%', () => {
    const valuables = [
      ['loot_copper_coil', 'Bobina de Cobre Selada', { w: 1, h: 1 }, 0.35, 3, 150],
      ['loot_ration_tin', 'Ração Corporativa Lacrada', { w: 1, h: 1 }, 0.3, 4, 190],
      ['loot_dosimeter', 'Dosímetro de Bolso', { w: 1, h: 1 }, 0.25, 2, 280],
      ['loot_pressure_valve', 'Válvula de Titânio', { w: 2, h: 2 }, 2.4, 1, 340],
      ['loot_data_tape', 'Fita Magnética Criptografada', { w: 1, h: 2 }, 0.4, 3, 420],
      ['loot_silver_watch', 'Relógio Mecânico de Diretor', { w: 1, h: 1 }, 0.15, 2, 460],
      ['loot_gold_relay', 'Relé de Contatos de Ouro', { w: 1, h: 1 }, 0.2, 5, 520],
      ['loot_turbine_core', 'Rotor de Turbina Auxiliar', { w: 3, h: 3 }, 5.8, 1, 950],
      ['loot_cryo_vial', 'Ampola Criogênica Selada', { w: 1, h: 2 }, 0.5, 1, 1450],
      ['loot_blackbox', 'Caixa-Preta da Diretoria', { w: 3, h: 2 }, 3.2, 1, 2400],
    ] as const;

    for (const [defId, name, grid, weightKg, stackMax, value] of valuables) {
      const def = requireItemDef(defId);
      expect(def, defId).toMatchObject({
        id: defId,
        name,
        category: 'loot',
        grid,
        weightKg,
        stackMax,
        value,
      });
      expect(isSellable(defId), defId).toBe(true);
      expect(sellValue(defId, 1), defId).toBe(value);
      expect(sellValue(defId, 2), defId).toBe(value * 2);
    }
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
      grid: { w: 2, h: 2 },
      weightKg: 2.6,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_shotgun')).toMatchObject({
      category: 'weapon',
      grid: { w: 4, h: 1 },
      weightKg: 4.4,
      stackMax: 1,
    });
  });

  it('define as quatro novas armas do WP2.1 com calibre e porte coerentes', () => {
    expect(requireItemDef('weapon_carbine')).toMatchObject({
      category: 'weapon',
      grid: { w: 3, h: 2 },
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
      grid: { w: 5, h: 1 },
      weightKg: 5.4,
      stackMax: 1,
    });
    expect(requireItemDef('weapon_grenade_launcher')).toMatchObject({
      category: 'weapon',
      grid: { w: 4, h: 2 },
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

  it('define medkit leve/tático e granada com as categorias corretas', () => {
    expect(requireItemDef('item_medkit')).toMatchObject({
      category: 'consumable',
      grid: { w: 1, h: 1 },
      weightKg: 0.45,
      stackMax: 2,
      value: 60,
    });
    expect(requireItemDef('item_medkit_large')).toMatchObject({
      category: 'consumable',
      grid: { w: 2, h: 1 },
      weightKg: 1.1,
      stackMax: 1,
      value: 160,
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
      value: 120,
      equipment: { slot: 'armor', damageReduction: 0.25 },
    });
    expect(requireItemDef('equip_belt_basic')).toMatchObject({
      name: 'Cinto Tático',
      category: 'equipment',
      grid: { w: 1, h: 1 },
      weightKg: 0.35,
      stackMax: 1,
      value: 25,
      equipment: { slot: 'belt', beltSlots: 3, carryCapacityKg: 2 },
    });
    // P6.4: todos os tiers de cinto desequipados ocupam 1×1 no grid.
    expect(requireItemDef('equip_belt_t2')).toMatchObject({
      category: 'equipment',
      grid: { w: 1, h: 1 },
      equipment: { slot: 'belt', beltSlots: 4 },
    });
    expect(requireItemDef('equip_belt_t3')).toMatchObject({
      category: 'equipment',
      grid: { w: 1, h: 1 },
      equipment: { slot: 'belt', beltSlots: 5 },
    });
    expect(requireItemDef('equip_backpack_basic')).toMatchObject({
      name: 'Mochila Tática',
      category: 'equipment',
      grid: { w: 1, h: 1 },
      weightKg: 0.65,
      stackMax: 1,
      value: 110,
      equipment: { slot: 'backpack', backpackGrid: { w: 6, h: 5 }, carryCapacityKg: 13 },
    });
  });

  it('define os tiers de armadura (leve 20%, tática 35%, pesada 50%) com peso crescente', () => {
    expect(requireItemDef('equip_body_armor_light')).toMatchObject({
      category: 'equipment',
      weightKg: 2.5,
      stackMax: 1,
      value: 75,
      equipment: { slot: 'armor', damageReduction: 0.2 },
    });
    expect(requireItemDef('equip_body_armor_tactical')).toMatchObject({
      category: 'equipment',
      weightKg: 5.0,
      stackMax: 1,
      value: 220,
      equipment: { slot: 'armor', damageReduction: 0.35 },
    });
    expect(requireItemDef('equip_body_armor_heavy')).toMatchObject({
      category: 'equipment',
      weightKg: 9.0,
      stackMax: 1,
      value: 420,
      equipment: { slot: 'armor', damageReduction: 0.5 },
    });
    // O básico legado continua 25%, sem migração de saves.
    expect(requireItemDef('equip_body_armor_basic').equipment?.damageReduction).toBe(0.25);
  });

  it('define cintos T2/T3 (4/5 slots) com pesos e bônus de carga P5.5', () => {
    expect(requireItemDef('equip_belt_t2')).toMatchObject({
      category: 'equipment',
      weightKg: 0.45,
      equipment: { slot: 'belt', beltSlots: 4, carryCapacityKg: 4 },
    });
    expect(requireItemDef('equip_belt_t3')).toMatchObject({
      category: 'equipment',
      weightKg: 0.55,
      equipment: { slot: 'belt', beltSlots: 5, carryCapacityKg: 6 },
    });
  });

  it('P5.3/P5.5: define os 5 tiers de mochila (1×1 guardada, grades internas, bônus aditivo, peso e valor)', () => {
    const tiers = [
      {
        defId: 'equip_backpack_pouch',
        name: 'Pochete Improvisada',
        grid: { w: 3, h: 3 },
        bonus: 4,
        total: 18,
        weightKg: 0.25,
        value: 25,
      },
      {
        defId: 'equip_backpack_small',
        name: 'Mochila Compacta',
        grid: { w: 5, h: 4 },
        bonus: 8,
        total: 22,
        weightKg: 0.45,
        value: 55,
      },
      {
        defId: 'equip_backpack_basic',
        name: 'Mochila Tática',
        grid: { w: 6, h: 5 },
        bonus: 13,
        total: 27,
        weightKg: 0.65,
        value: 110,
      },
      {
        defId: 'equip_backpack_large',
        name: 'Mochila de Carga',
        grid: { w: 8, h: 6 },
        bonus: 20,
        total: 34,
        weightKg: 0.9,
        value: 190,
      },
      {
        defId: 'equip_backpack_expedition',
        name: 'Mochila de Expedição',
        grid: { w: 10, h: 7 },
        bonus: 28,
        total: 42,
        weightKg: 1.2,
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
          carryCapacityKg: tier.bonus,
        },
      });
      expect(getBackpackCarryCapacityKg(tier.defId), tier.defId).toBe(tier.total);
      expect(def.maxDurability).toBeUndefined();
    }

    expect(BACKPACK_GRID_POUCH).toEqual({ w: 3, h: 3 });
    expect(BACKPACK_GRID_SMALL).toEqual({ w: 5, h: 4 });
    expect(BACKPACK_GRID_BASIC).toEqual({ w: 6, h: 5 });
    expect(BACKPACK_GRID_LARGE).toEqual({ w: 8, h: 6 });
    expect(BACKPACK_GRID_EXPEDITION).toEqual({ w: 10, h: 7 });
    expect(BACKPACK_GRID).toEqual({ w: 8, h: 6 });
    expect(BASE_OPERATOR_CARRY_CAPACITY_KG).toBe(14);
    expect(NO_BACKPACK_CARRY_CAPACITY_KG).toBe(14);
    expect(getBackpackCarryCapacityKg(undefined)).toBe(14);
    expect(getBackpackCarryCapacityKg(null)).toBe(14);
    expect(getBackpackCarryCapacityKg('def_inexistente')).toBe(14);
    expect(getBackpackCarryCapacityKg('equip_body_armor_basic')).toBe(14);
  });

  it('computeCarryCapacityKg P5.5: base 14 + cintos + mochilas + talento sanitizado', () => {
    expect(computeCarryCapacityKg(null)).toBe(14);
    expect(computeCarryCapacityKg(undefined)).toBe(14);
    expect(computeCarryCapacityKg({})).toBe(14);

    // Cintos: bônus +2/+4/+6.
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_basic' } })).toBe(16);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_t2' } })).toBe(18);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_belt_t3' } })).toBe(20);

    // Mochilas: totais 18/22/27/34/42 (bônus +4/+8/+13/+20/+28).
    const backpacks: Array<[ItemId, number]> = [
      ['equip_backpack_pouch', 18],
      ['equip_backpack_small', 22],
      ['equip_backpack_basic', 27],
      ['equip_backpack_large', 34],
      ['equip_backpack_expedition', 42],
    ];
    for (const [defId, total] of backpacks) {
      expect(
        computeCarryCapacityKg({ backpack: { defId } }),
        defId,
      ).toBe(total);
      expect(getBackpackCarryCapacityKg(defId), defId).toBe(total);
    }

    // Combinações aditivas.
    expect(
      computeCarryCapacityKg({
        backpack: { defId: 'equip_backpack_pouch' },
        belt: { defId: 'equip_belt_basic' },
      }),
    ).toBe(20);
    expect(
      computeCarryCapacityKg({
        backpack: { defId: 'equip_backpack_basic' },
        belt: { defId: 'equip_belt_t3' },
      }),
    ).toBe(33);
    expect(
      computeCarryCapacityKg({
        backpack: { defId: 'equip_backpack_expedition' },
        belt: { defId: 'equip_belt_t3' },
      }),
    ).toBe(48);

    // Talento logistics_capacity (+6 kg) soma uma vez.
    expect(computeCarryCapacityKg(null, 6)).toBe(20);
    expect(computeCarryCapacityKg({ backpack: { defId: 'equip_backpack_pouch' } }, 6)).toBe(24);
    expect(
      computeCarryCapacityKg(
        {
          backpack: { defId: 'equip_backpack_pouch' },
          belt: { defId: 'equip_belt_basic' },
        },
        6,
      ),
    ).toBe(26);

    // Bônus de talento inválido/negativo é ignorado; defIds desconhecidos/não-cinto somam 0.
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(computeCarryCapacityKg(null, bad), String(bad)).toBe(14);
    }
    expect(computeCarryCapacityKg({ belt: { defId: 'nao_existe' } })).toBe(14);
    expect(computeCarryCapacityKg({ backpack: { defId: 'equip_body_armor_basic' } })).toBe(14);
    expect(computeCarryCapacityKg({ belt: { defId: 'equip_body_armor_basic' } })).toBe(14);
    expect(
      computeCarryCapacityKg({
        backpack: { defId: 'equip_backpack_pouch' },
        belt: null,
      }, 6),
    ).toBe(24);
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

  it('define o loot com valores da seção 7.1 e pesos/stacks P5.5', () => {
    expect(requireItemDef('loot_scrap')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.45,
      stackMax: 3,
      value: 10,
    });
    expect(requireItemDef('loot_electronics')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.2,
      stackMax: 5,
      value: 35,
    });
    expect(requireItemDef('loot_medsupplies')).toMatchObject({
      category: 'loot',
      grid: { w: 1, h: 1 },
      weightKg: 0.25,
      stackMax: 4,
      value: 20,
    });
    // Peso de pilha cheia: eletrônicos 1,0 <= sucata 1,35.
    expect(requireItemDef('loot_electronics').weightKg * requireItemDef('loot_electronics').stackMax).toBeCloseTo(1.0, 10);
    expect(requireItemDef('loot_scrap').weightKg * requireItemDef('loot_scrap').stackMax).toBeCloseTo(1.35, 10);
    expect(requireItemDef('loot_medsupplies').weightKg * requireItemDef('loot_medsupplies').stackMax).toBeCloseTo(1.0, 10);
  });

  it('só considera empilháveis os itens com stackMax > 1', () => {
    expect(isStackable(requireItemDef('ammo_9mm'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_12g'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_556'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_762'))).toBe(true);
    expect(isStackable(requireItemDef('ammo_40mm'))).toBe(true);
    expect(isStackable(requireItemDef('item_arena_pass'))).toBe(true);
    expect(isStackable(requireItemDef('loot_electronics'))).toBe(true);
    expect(isStackable(requireItemDef('loot_scrap'))).toBe(true);
    expect(isStackable(requireItemDef('loot_medsupplies'))).toBe(true);
    expect(isStackable(requireItemDef('item_medkit'))).toBe(true);
    expect(isStackable(requireItemDef('item_medkit_large'))).toBe(false);

    const stackableLootIds = new Set([
      'loot_electronics',
      'loot_scrap',
      'loot_medsupplies',
      'item_medkit',
      // P5.11: itens valiosos empilháveis (stackMax > 1).
      'loot_copper_coil',
      'loot_ration_tin',
      'loot_dosimeter',
      'loot_data_tape',
      'loot_silver_watch',
      'loot_gold_relay',
    ]);
    for (const id of EXPECTED_IDS) {
      const def = requireItemDef(id);
      if (
        def.category !== 'ammo' &&
        id !== 'item_arena_pass' &&
        !stackableLootIds.has(id)
      ) {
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
