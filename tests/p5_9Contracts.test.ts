/**
 * P5.9 — Contratos de regressão das frentes de dados/UI (WP4-A).
 *
 * Cobre: tabela final das 7 armas, dois tiers de medkit (item + compra +
 * receita + cura + uso), loot (SMG, munições, medkit tático e somas),
 * empilhamento maior→menor, monotonicidade de desmontagem em todas as
 * famílias, floor props de mall/metro e retrocompatibilidade de saves.
 */
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { getBiomeDefinition } from '../src/shared/biomes';
import {
  CRAFT_RECIPES,
  disassemblyYield,
  getCraftRecipe,
  validateCraftRecipes,
} from '../src/shared/crafting';
import {
  TRADER_BUY_PRICES,
  TRADER_OFFERS,
  getTraderOffer,
  priceFor,
} from '../src/shared/economy';
import { GameBus } from '../src/shared/gameBus';
import { addItem, mergeInstanceIntoGrid } from '../src/shared/inventoryMath';
import type {
  GridItem,
  InventoryGrid,
  ItemInstance,
  ItemId,
} from '../src/shared/items';
import { ITEM_DEFS, requireItemDef } from '../src/shared/items';
import {
  LOOT_TABLES,
  validateLootTable,
  type LootTableId,
} from '../src/shared/loot';
import { createDefaultSave, parseSave } from '../src/shared/persistence';
import { planQuickStack } from '../src/shared/quickStack';
import { itemAssetEntry } from '../src/ui/inventory/itemAssetMap';
import {
  CONSUMABLE_DEFS,
  MEDKIT_HEAL_AMOUNT,
  MEDKIT_LARGE_HEAL_AMOUNT,
  WEAPON_DEFS,
  getConsumableDef,
} from '../src/shared/weapons';

const FIXED_NOW = (): Date => new Date('2026-12-17T10:00:00.000Z');

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function item(
  instanceId: string,
  defId: ItemId | string,
  quantity = 1,
): ItemInstance {
  return { instanceId, defId: defId as ItemId, quantity };
}

function entry(
  instanceId: string,
  defId: ItemId | string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return { instance: item(instanceId, defId, quantity), x, y };
}

function lootEntry(tableId: LootTableId, defId: string) {
  const found = LOOT_TABLES[tableId].entries.find((e) => e.defId === defId);
  expect(found, `${tableId} sem ${defId}`).toBeDefined();
  return found!;
}

describe('P5.9 — tabela final aprovada das 7 armas', () => {
  const EXPECTED = [
    {
      id: 'weapon_pistol',
      ammoType: '9mm',
      fireMode: 'semi',
      damage: 12,
      pellets: 1,
      totalDamage: 12,
      rpm: 190,
      magazineSize: 12,
      grid: { w: 2, h: 1 },
      projectileSpeed: 1150,
      ttlMs: 565,
      rangePx: 650,
    },
    {
      id: 'weapon_smg',
      ammoType: '9mm',
      fireMode: 'auto',
      damage: 13,
      pellets: 1,
      totalDamage: 13,
      rpm: 680,
      magazineSize: 28,
      grid: { w: 2, h: 2 },
      projectileSpeed: 1200,
      ttlMs: 717,
      rangePx: 860,
    },
    {
      id: 'weapon_shotgun',
      ammoType: '12g',
      fireMode: 'semi',
      damage: 11,
      pellets: 6,
      totalDamage: 66,
      rpm: 70,
      magazineSize: 6,
      grid: { w: 4, h: 1 },
      projectileSpeed: 1050,
      ttlMs: 686,
      rangePx: 720,
    },
    {
      id: 'weapon_carbine',
      ammoType: '5.56',
      fireMode: 'auto',
      damage: 21,
      pellets: 1,
      totalDamage: 21,
      rpm: 540,
      magazineSize: 30,
      grid: { w: 3, h: 2 },
      projectileSpeed: 1650,
      ttlMs: 879,
      rangePx: 1450,
    },
    {
      id: 'weapon_rifle',
      ammoType: '7.62',
      fireMode: 'semi',
      damage: 34,
      pellets: 1,
      totalDamage: 34,
      rpm: 280,
      magazineSize: 20,
      grid: { w: 4, h: 2 },
      projectileSpeed: 1750,
      ttlMs: 943,
      rangePx: 1650,
    },
    {
      id: 'weapon_sniper',
      ammoType: '7.62',
      fireMode: 'semi',
      damage: 130,
      pellets: 1,
      totalDamage: 130,
      rpm: 50,
      magazineSize: 5,
      grid: { w: 5, h: 1 },
      projectileSpeed: 2200,
      ttlMs: 1091,
      rangePx: 2400,
    },
    {
      id: 'weapon_grenade_launcher',
      ammoType: '40mm',
      fireMode: 'semi',
      damage: 60,
      pellets: 1,
      totalDamage: 60,
      rpm: 36,
      magazineSize: 1,
      grid: { w: 4, h: 2 },
      projectileSpeed: 850,
      ttlMs: 1082,
      rangePx: 920,
    },
  ] as const;

  it.each(EXPECTED)('$id segue exatamente dano/alcance/RPM/capacidade/grid aprovados', (expected) => {
    const def = WEAPON_DEFS[expected.id as keyof typeof WEAPON_DEFS];
    expect(def).toMatchObject({
      id: expected.id,
      ammoType: expected.ammoType,
      fireMode: expected.fireMode,
      damage: expected.damage,
      pellets: expected.pellets,
      rpm: expected.rpm,
      magazineSize: expected.magazineSize,
      projectileSpeed: expected.projectileSpeed,
      ttlMs: expected.ttlMs,
    });
    expect(def.damage * def.pellets).toBe(expected.totalDamage);
    expect(Math.round((def.projectileSpeed * def.ttlMs) / 1000)).toBe(expected.rangePx);
    expect(requireItemDef(expected.id).grid).toEqual(expected.grid);
  });

  it('Sniper tem penetração 0.8 e Lança-granadas 60 + explosão 80/130px', () => {
    expect(WEAPON_DEFS.weapon_sniper.penetration).toBe(0.8);
    expect(WEAPON_DEFS.weapon_grenade_launcher.damage).toBe(60);
    expect(WEAPON_DEFS.weapon_grenade_launcher.explosion).toEqual({
      damage: 80,
      radiusPx: 130,
    });
  });
});

describe('P5.9 — dois tiers de medkit', () => {
  it('definições: leve 1×1/stack2/0,45kg/60 CR/+35 HP e tático 2×1/stack1/1,1kg/160 CR/+75 HP', () => {
    expect(requireItemDef('item_medkit')).toMatchObject({
      category: 'consumable',
      grid: { w: 1, h: 1 },
      stackMax: 2,
      weightKg: 0.45,
      value: 60,
    });
    expect(requireItemDef('item_medkit_large')).toMatchObject({
      category: 'consumable',
      grid: { w: 2, h: 1 },
      stackMax: 1,
      weightKg: 1.1,
      value: 160,
    });
    expect(MEDKIT_HEAL_AMOUNT).toBe(35);
    expect(MEDKIT_LARGE_HEAL_AMOUNT).toBe(75);
    expect(CONSUMABLE_DEFS.item_medkit.healAmount).toBe(35);
    expect(CONSUMABLE_DEFS.item_medkit_large.healAmount).toBe(75);
    expect(getConsumableDef('item_medkit_large')?.healAmount).toBe(75);
    expect(disassemblyYield('item_medkit_large')).toBeNull();
    expect(disassemblyYield('item_medkit')).toBeNull();
  });

  it('comerciante: compra 240 CR na tabela e oferta; 37 ofertas totais', () => {
    expect(TRADER_BUY_PRICES.item_medkit).toBe(80);
    expect(TRADER_BUY_PRICES.item_medkit_large).toBe(240);
    expect(TRADER_OFFERS).toHaveLength(37);
    expect(getTraderOffer('offer_item_medkit_large')).toMatchObject({
      offerId: 'offer_item_medkit_large',
      defId: 'item_medkit_large',
      quantity: 1,
      price: 240,
    });
    expect(priceFor('item_medkit_large', 1)).toBe(240);
  });

  it('Bancada: craft_medkit_large usa 3 suprimentos + 2 sucatas e ícone icon_medkit_large', () => {
    expect(CRAFT_RECIPES).toHaveLength(17);
    expect(validateCraftRecipes(CRAFT_RECIPES)).toEqual([]);
    expect(getCraftRecipe('craft_medkit_large')).toMatchObject({
      recipeId: 'craft_medkit_large',
      outputDefId: 'item_medkit_large',
      outputQuantity: 1,
      iconKey: 'icon_medkit_large',
      station: 'workbench',
    });
    expect(getCraftRecipe('craft_medkit_large')?.ingredients).toEqual([
      { defId: 'loot_medsupplies', quantity: 3 },
      { defId: 'loot_scrap', quantity: 2 },
    ]);
  });

  it('asset map: item_medkit_large → icon_medkit_large HD 3×', () => {
    expect(itemAssetEntry('item_medkit_large')).toMatchObject({
      defId: 'item_medkit_large',
      key: 'icon_medkit_large',
      path: 'assets/ui/icons/icon_medkit_large.png',
    });
  });

  it('useItem consome item_medkit_large e entrega healAmount 75 pelo CONSUMABLE_DEFS', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    let hp = 20;
    let seenHeal: number | undefined;
    let seenDefId = '';
    const system = new InventorySystem({
      bus: new GameBus(),
      initialSave: {
        ...base,
        stash: grid(12, 8),
        backpack: grid(4, 2, [entry('large-med', 'item_medkit_large', 0, 0)]),
      },
      saveSink: null,
      now: FIXED_NOW,
      onUseItem: (_instance, def) => {
        seenDefId = def.id;
        seenHeal = getConsumableDef(def.id)?.healAmount;
        if (seenHeal !== undefined && seenHeal > 0) {
          hp += seenHeal;
          return true;
        }
        return false;
      },
    });

    expect(system.useItem('large-med')).toBe(true);
    expect(seenDefId).toBe('item_medkit_large');
    expect(seenHeal).toBe(75);
    expect(hp).toBe(95);
    expect(
      system.getBackpack().items.some((e) => e.instance.defId === 'item_medkit_large'),
    ).toBe(false);
  });

  it('kit básico conta item_medkit_large como medkit possuído (não entrega outro)', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const system = new InventorySystem({
      bus: new GameBus(),
      initialSave: {
        ...base,
        stash: grid(12, 8),
        backpack: grid(4, 2, [entry('owned-large', 'item_medkit_large', 0, 0)]),
        loadout: {
          ...base.loadout,
          weapons: [null, null],
          activeIndex: 0,
        },
      },
      saveSink: null,
      now: FIXED_NOW,
    });

    expect(system.requestBasicKit()).toBe(true);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.countAmmo('9mm')).toBe(45);
    expect(
      system.getBackpack().items.some((e) => e.instance.defId === 'item_medkit'),
    ).toBe(false);
    expect(
      system.getBackpack().items.filter((e) => e.instance.defId === 'item_medkit_large'),
    ).toHaveLength(1);
  });
});

describe('P5.9 — loot: SMG, munições 5.56/7.62, Medkit Tático e somas', () => {
  it('weapon_smg aparece nas 6 tabelas esperadas com os pesos aprovados', () => {
    const expected: ReadonlyArray<readonly [LootTableId, number]> = [
      ['common_crate', 2],
      ['rare_crate', 5],
      ['military_crate', 6],
      ['scavenger_loot', 2],
      ['corporate_loot', 5],
      ['vault_crate', 6],
    ];
    for (const [tableId, weight] of expected) {
      expect(lootEntry(tableId, 'weapon_smg')).toMatchObject({
        defId: 'weapon_smg',
        min: 1,
        max: 1,
        weight,
      });
    }
  });

  it('item_medkit_large aparece em medical, rare, vault, heavy e boss', () => {
    const tables: readonly LootTableId[] = [
      'medical_crate',
      'rare_crate',
      'vault_crate',
      'heavy_loot',
      'boss_warden_loot',
    ];
    for (const tableId of tables) {
      expect(lootEntry(tableId, 'item_medkit_large')).toMatchObject({
        defId: 'item_medkit_large',
        min: 1,
        max: 1,
      });
    }
  });

  it('ammo_556 atualizada em quantidade/peso nas tabelas da Seção 5.3 (+ mutant_brute/boss)', () => {
    const expected: ReadonlyArray<
      readonly [LootTableId, { min: number; max: number }]
    > = [
      ['common_crate', { min: 10, max: 18 }],
      ['rare_crate', { min: 12, max: 22 }],
      ['military_crate', { min: 14, max: 26 }],
      ['scavenger_loot', { min: 8, max: 14 }],
      ['corporate_loot', { min: 12, max: 22 }],
      ['vault_crate', { min: 14, max: 26 }],
      ['mutant_brute_loot', { min: 8, max: 14 }],
      ['boss_warden_loot', { min: 14, max: 26 }],
    ];
    const weights: Partial<Record<LootTableId, number>> = {
      common_crate: 10,
      rare_crate: 10,
      military_crate: 15,
      scavenger_loot: 10,
      corporate_loot: 12,
      vault_crate: 10,
    };
    for (const [tableId, qty] of expected) {
      const found = lootEntry(tableId, 'ammo_556');
      expect(found, tableId).toMatchObject(qty);
      if (weights[tableId] !== undefined) {
        expect(found.weight, tableId).toBe(weights[tableId]);
      }
    }
  });

  it('ammo_762 leve aumento em rare/military/corporate/vault', () => {
    const expected: ReadonlyArray<
      readonly [LootTableId, { min: number; max: number; weight: number }]
    > = [
      ['rare_crate', { min: 8, max: 14, weight: 8 }],
      ['military_crate', { min: 10, max: 18, weight: 10 }],
      ['corporate_loot', { min: 8, max: 16, weight: 10 }],
      ['vault_crate', { min: 10, max: 18, weight: 8 }],
    ];
    for (const [tableId, expectedEntry] of expected) {
      expect(lootEntry(tableId, 'ammo_762'), tableId).toMatchObject(expectedEntry);
    }
  });

  it('todas as tabelas somam 100, são válidas e mantêm núcleos military ≥90 / medical ≥70', () => {
    for (const [tableId, table] of Object.entries(LOOT_TABLES) as Array<
      [LootTableId, (typeof LOOT_TABLES)[LootTableId]]
    >) {
      if (tableId === 'keycard_crate') {
        // Tabela especial sem rolagens: cartão-chave garantido com peso 0.
        continue;
      }
      const total = table.entries.reduce((sum, e) => sum + e.weight, 0);
      expect(total, tableId).toBe(100);
      expect(() => validateLootTable(table), tableId).not.toThrow();
    }

    const military = LOOT_TABLES.military_crate.entries
      .filter(
        (e) =>
          e.defId.startsWith('weapon_') ||
          e.defId.startsWith('mod_') ||
          e.defId.startsWith('ammo_') ||
          e.defId === 'item_grenade' ||
          e.defId === 'item_breach_charge',
      )
      .reduce((sum, e) => sum + e.weight, 0);
    expect(military).toBeGreaterThanOrEqual(90);

    const medical = LOOT_TABLES.medical_crate.entries
      .filter((e) => e.defId === 'item_medkit' || e.defId === 'loot_medsupplies')
      .reduce((sum, e) => sum + e.weight, 0);
    expect(medical).toBeGreaterThanOrEqual(70);
  });
});

describe('P5.9 — empilhamento maior→menor antes de criar nova pilha', () => {
  it('addItem preenche maior stack primeiro e preserva a ordem da grade', () => {
    const g = grid(5, 3, [
      entry('A', 'ammo_9mm', 0, 0, 20),
      entry('B', 'ammo_9mm', 3, 1, 100),
      entry('C', 'ammo_9mm', 1, 2, 70),
    ]);
    const incoming = item('incoming', 'ammo_9mm', 150);

    expect(addItem(g, incoming)).toEqual({
      addedQuantity: 150,
      remainingQuantity: 0,
    });
    expect(g.items.map((e) => e.instance.instanceId)).toEqual(['A', 'B', 'C']);
    expect(g.items.map((e) => e.instance.quantity)).toEqual([100, 120, 120]);
  });

  it('addItem desempata stacks iguais por y asc e depois x asc', () => {
    const g = grid(3, 2, [
      entry('S1', 'ammo_9mm', 1, 1, 60),
      entry('S2', 'ammo_9mm', 2, 0, 60),
      entry('S3', 'ammo_9mm', 0, 0, 60),
    ]);

    addItem(g, item('incoming', 'ammo_9mm', 120));
    expect(g.items.map((e) => e.instance.instanceId)).toEqual(['S1', 'S2', 'S3']);
    expect(g.items.map((e) => e.instance.quantity)).toEqual([60, 120, 120]);
  });

  it('mergeInstanceIntoGrid preenche maior stack primeiro e preserva a ordem', () => {
    const g = grid(5, 3, [
      entry('A', 'ammo_9mm', 0, 0, 20),
      entry('B', 'ammo_9mm', 3, 1, 100),
      entry('C', 'ammo_9mm', 1, 2, 70),
    ]);
    const incoming = item('incoming', 'ammo_9mm', 150);

    expect(mergeInstanceIntoGrid(g, incoming)).toEqual({
      mergedQuantity: 150,
      remainingQuantity: 0,
    });
    expect(g.items.map((e) => e.instance.instanceId)).toEqual(['A', 'B', 'C']);
    expect(g.items.map((e) => e.instance.quantity)).toEqual([100, 120, 120]);
  });

  it('mergeInstanceIntoGrid desempata stacks iguais por y asc e depois x asc', () => {
    const g = grid(3, 2, [
      entry('S1', 'ammo_9mm', 1, 1, 60),
      entry('S2', 'ammo_9mm', 2, 0, 60),
      entry('S3', 'ammo_9mm', 0, 0, 60),
    ]);
    const incoming = item('incoming', 'ammo_9mm', 120);

    expect(mergeInstanceIntoGrid(g, incoming)).toEqual({
      mergedQuantity: 120,
      remainingQuantity: 0,
    });
    expect(g.items.map((e) => e.instance.instanceId)).toEqual(['S1', 'S2', 'S3']);
    expect(g.items.map((e) => e.instance.quantity)).toEqual([60, 120, 120]);
  });

  it('planQuickStack preenche maior stack primeiro e preserva a ordem da stash', () => {
    const stash = grid(5, 3, [
      entry('A', 'ammo_9mm', 0, 0, 20),
      entry('B', 'ammo_9mm', 3, 1, 100),
      entry('C', 'ammo_9mm', 1, 2, 70),
    ]);
    const backpack = grid(3, 2, [entry('P', 'ammo_9mm', 0, 0, 150)]);

    const result = planQuickStack(stash, backpack);
    expect(result.changed).toBe(true);
    expect(result.movedQuantity).toBe(150);
    expect(result.backpack.items).toEqual([]);
    expect(result.stash.items.map((e) => e.instance.instanceId)).toEqual(['A', 'B', 'C']);
    expect(result.stash.items.map((e) => e.instance.quantity)).toEqual([100, 120, 120]);
  });

  it('planQuickStack desempata stacks iguais por y asc e depois x asc', () => {
    const stash = grid(3, 2, [
      entry('S1', 'ammo_9mm', 1, 1, 60),
      entry('S2', 'ammo_9mm', 2, 0, 60),
      entry('S3', 'ammo_9mm', 0, 0, 60),
    ]);
    const backpack = grid(2, 2, [entry('P', 'ammo_9mm', 0, 0, 120)]);

    const result = planQuickStack(stash, backpack);
    expect(result.movedQuantity).toBe(120);
    expect(result.backpack.items).toEqual([]);
    expect(result.stash.items.map((e) => e.instance.instanceId)).toEqual(['S1', 'S2', 'S3']);
    expect(result.stash.items.map((e) => e.instance.quantity)).toEqual([60, 120, 120]);
  });
});

describe('P5.9 — monotonicidade de desmontagem por família', () => {
  const total = (defId: ItemId): number => {
    const y = disassemblyYield(defId);
    expect(y, defId).not.toBeNull();
    return y!.scrap + y!.electronics;
  };

  it('armaduras: tiers estritamente crescentes (Colete Balístico > Armadura Leve) e valores exatos', () => {
    expect(disassemblyYield('equip_body_armor_light')).toEqual({ scrap: 2, electronics: 1 });
    expect(disassemblyYield('equip_body_armor_basic')).toEqual({ scrap: 3, electronics: 1 });
    expect(disassemblyYield('equip_body_armor_tactical')).toEqual({ scrap: 5, electronics: 1 });
    expect(disassemblyYield('equip_body_armor_heavy')).toEqual({ scrap: 9, electronics: 1 });

    const tiers: ItemId[] = [
      'equip_body_armor_light',
      'equip_body_armor_basic',
      'equip_body_armor_tactical',
      'equip_body_armor_heavy',
    ];
    for (let i = 1; i < tiers.length; i += 1) {
      expect(total(tiers[i]!), tiers[i]).toBeGreaterThan(total(tiers[i - 1]!));
    }
    expect(total('equip_body_armor_basic')).toBeGreaterThan(
      total('equip_body_armor_light'),
    );
  });

  it('mochilas: tiers estritamente crescentes e valores exatos', () => {
    const expected: ReadonlyArray<readonly [ItemId, { scrap: number; electronics: number }]> = [
      ['equip_backpack_pouch', { scrap: 1, electronics: 0 }],
      ['equip_backpack_small', { scrap: 2, electronics: 1 }],
      ['equip_backpack_basic', { scrap: 3, electronics: 1 }],
      ['equip_backpack_large', { scrap: 4, electronics: 1 }],
      ['equip_backpack_expedition', { scrap: 8, electronics: 1 }],
    ];
    for (const [defId, expectedYield] of expected) {
      expect(disassemblyYield(defId), defId).toEqual(expectedYield);
    }
    for (let i = 1; i < expected.length; i += 1) {
      expect(total(expected[i]![0]), expected[i]![0]).toBeGreaterThan(
        total(expected[i - 1]![0]),
      );
    }
  });

  it('cintos: monotônico (básico → T2 → T3)', () => {
    const tiers: ItemId[] = ['equip_belt_basic', 'equip_belt_t2', 'equip_belt_t3'];
    expect(disassemblyYield('equip_belt_basic')).toEqual({ scrap: 1, electronics: 0 });
    expect(disassemblyYield('equip_belt_t2')).toEqual({ scrap: 2, electronics: 1 });
    expect(disassemblyYield('equip_belt_t3')).toEqual({ scrap: 3, electronics: 1 });
    for (let i = 1; i < tiers.length; i += 1) {
      expect(total(tiers[i]!), tiers[i]).toBeGreaterThanOrEqual(total(tiers[i - 1]!));
    }
  });

  it('armas: ordem por tier/preço nunca decresce (pistola → SMG → carabina → shotgun → rifle → sniper → GL)', () => {
    const tiers: ItemId[] = [
      'weapon_pistol',
      'weapon_smg',
      'weapon_carbine',
      'weapon_shotgun',
      'weapon_rifle',
      'weapon_sniper',
      'weapon_grenade_launcher',
    ];
    for (let i = 1; i < tiers.length; i += 1) {
      expect(total(tiers[i]!), tiers[i]).toBeGreaterThanOrEqual(total(tiers[i - 1]!));
    }
  });

  it('capacetes: tático → máscara de gás monotônico', () => {
    const tactical = total('equip_helmet_tactical');
    const mask = total('equip_gas_mask');
    expect(disassemblyYield('equip_helmet_tactical')).toEqual({ scrap: 3, electronics: 1 });
    expect(disassemblyYield('equip_gas_mask')).toEqual({ scrap: 4, electronics: 1 });
    expect(mask).toBeGreaterThanOrEqual(tactical);
  });

  it('mods: ordenados por valor, scrap+electronics nunca cai', () => {
    const mods = (
      [
        'mod_suppressor',
        'mod_compensator',
        'mod_optic',
        'mod_foregrip',
        'mod_extended_mag',
        'mod_stock_light',
        'mod_stock_heavy',
      ] as ItemId[]
    ).sort((a, b) => ITEM_DEFS[a]!.value - ITEM_DEFS[b]!.value);
    for (let i = 1; i < mods.length; i += 1) {
      expect(total(mods[i]!), mods[i]).toBeGreaterThanOrEqual(total(mods[i - 1]!));
    }
  });
});

describe('P5.9 — biomas: sem caixotes/luminárias falsas no chão', () => {
  it('mall não tem prop_crate nem prop_light_fixture no floorProps, mas mantém broken_glass', () => {
    const mall = getBiomeDefinition('mall');
    expect(mall.floorProps).not.toContain('prop_crate');
    expect(mall.floorProps).not.toContain('prop_light_fixture');
    expect(mall.hazards).toContain('broken_glass');
    expect(mall.ambientFxKeys).toContain('fx_mall_glass_shatter');
  });

  it('metro não tem prop_light_fixture no floorProps', () => {
    const metro = getBiomeDefinition('metro');
    expect(metro.floorProps).not.toContain('prop_light_fixture');
    expect(metro.floorProps).not.toContain('prop_crate');
  });
});

describe('P5.9 — retrocompatibilidade de saves antigos', () => {
  it('parseSave aceita dois medkits 1×2 separados em grade antiga sem forçar migração', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const legacy = {
      ...base,
      backpack: {
        width: 3,
        height: 3,
        items: [
          {
            instance: { instanceId: 'old-med-1', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
          {
            instance: { instanceId: 'old-med-2', defId: 'item_medkit', quantity: 1 },
            x: 1,
            y: 0,
          },
        ],
      },
    };

    const parsed = parseSave(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const medkits = parsed.save.backpack.items.filter(
      (e) => e.instance.defId === 'item_medkit',
    );
    expect(medkits).toHaveLength(2);
    expect(medkits.map((e) => e.instance.quantity)).toEqual([1, 1]);
  });
});
