/**
 * P5.11 — 10 novos itens valiosos de loot (venda 100% CR) e pacote A de arte.
 *
 * Cobre os critérios de aceite do plano `docs/plano-p5-11-itens-valiosos-loot.md`:
 * dados canônicos, venda a 100% (incluindo `VENDER TODO LOOT` e `cmd:sellItem`),
 * alcançabilidade/raridade nas `LOOT_TABLES`, cofre do Pet/cinto, e o contrato
 * de arte `itemAssetMap` + `asset_catalog.json`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import {
  baseDisassemblyYield,
} from '../src/shared/disassemblyMath';
import {
  CRAFT_RECIPES,
  disassemblyYield,
} from '../src/shared/crafting';
import {
  isSellable,
  roundCredits,
  sellValue,
} from '../src/shared/economy';
import { GameBus } from '../src/shared/gameBus';
import { canPlaceInBelt } from '../src/shared/inventoryMath';
import {
  SAFE_GRID,
  SAFE_GRID_UPGRADED,
  requireItemDef,
  type GridItem,
  type InventoryGrid,
  type ItemId,
  type ItemInstance,
} from '../src/shared/items';
import {
  LOOT_TABLES,
  rollLootTable,
  validateLootTable,
  type LootTable,
  type LootTableId,
} from '../src/shared/loot';
import { createDefaultSave } from '../src/shared/persistence';
import { mulberry32 } from '../src/shared/rng';
import {
  fitsSafeGrid,
  isSafeEligibleDef,
  safeRejectionReason,
} from '../src/shared/safeContainer';
import {
  ITEM_ASSET_MAP,
  itemAssetEntry,
} from '../src/ui/inventory/itemAssetMap';

const FIXED_NOW = (): Date => new Date('2026-12-17T10:00:00.000Z');

interface ValuableSpec {
  readonly defId: ItemId;
  readonly name: string;
  readonly grid: { readonly w: number; readonly h: number };
  readonly weightKg: number;
  readonly stackMax: number;
  readonly value: number;
  readonly iconKey: string;
}

const VALUABLES: readonly ValuableSpec[] = [
  {
    defId: 'loot_copper_coil',
    name: 'Bobina de Cobre Selada',
    grid: { w: 1, h: 1 },
    weightKg: 0.35,
    stackMax: 3,
    value: 150,
    iconKey: 'icon_loot_copper_coil',
  },
  {
    defId: 'loot_ration_tin',
    name: 'Ração Corporativa Lacrada',
    grid: { w: 1, h: 1 },
    weightKg: 0.3,
    stackMax: 4,
    value: 190,
    iconKey: 'icon_loot_ration_tin',
  },
  {
    defId: 'loot_dosimeter',
    name: 'Dosímetro de Bolso',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 2,
    value: 280,
    iconKey: 'icon_loot_dosimeter',
  },
  {
    defId: 'loot_pressure_valve',
    name: 'Válvula de Titânio',
    grid: { w: 2, h: 2 },
    weightKg: 2.4,
    stackMax: 1,
    value: 340,
    iconKey: 'icon_loot_pressure_valve',
  },
  {
    defId: 'loot_data_tape',
    name: 'Fita Magnética Criptografada',
    grid: { w: 1, h: 2 },
    weightKg: 0.4,
    stackMax: 3,
    value: 420,
    iconKey: 'icon_loot_data_tape',
  },
  {
    defId: 'loot_silver_watch',
    name: 'Relógio Mecânico de Diretor',
    grid: { w: 1, h: 1 },
    weightKg: 0.15,
    stackMax: 2,
    value: 460,
    iconKey: 'icon_loot_silver_watch',
  },
  {
    defId: 'loot_gold_relay',
    name: 'Relé de Contatos de Ouro',
    grid: { w: 1, h: 1 },
    weightKg: 0.2,
    stackMax: 5,
    value: 520,
    iconKey: 'icon_loot_gold_relay',
  },
  {
    defId: 'loot_turbine_core',
    name: 'Rotor de Turbina Auxiliar',
    grid: { w: 3, h: 3 },
    weightKg: 5.8,
    stackMax: 1,
    value: 950,
    iconKey: 'icon_loot_turbine_core',
  },
  {
    defId: 'loot_cryo_vial',
    name: 'Ampola Criogênica Selada',
    grid: { w: 1, h: 2 },
    weightKg: 0.5,
    stackMax: 1,
    value: 1450,
    iconKey: 'icon_loot_cryo_vial',
  },
  {
    defId: 'loot_blackbox',
    name: 'Caixa-Preta da Diretoria',
    grid: { w: 3, h: 2 },
    weightKg: 3.2,
    stackMax: 1,
    value: 2400,
    iconKey: 'icon_loot_blackbox',
  },
];

const VALUABLE_IDS = VALUABLES.map((spec) => spec.defId);

const EXPECTED_TABLES: Readonly<Record<string, readonly LootTableId[]>> = {
  loot_copper_coil: ['common_crate', 'scavenger_loot'],
  loot_ration_tin: ['common_crate', 'scavenger_loot'],
  loot_dosimeter: ['common_crate', 'researcher_loot', 'tech_crate'],
  loot_pressure_valve: ['common_crate', 'heavy_loot', 'military_crate'],
  loot_data_tape: ['corporate_loot', 'researcher_loot', 'tech_crate'],
  loot_silver_watch: ['corporate_loot', 'rare_crate'],
  loot_gold_relay: ['rare_crate', 'tech_crate', 'vault_crate'],
  loot_turbine_core: ['boss_warden_loot', 'heavy_loot', 'vault_crate'],
  loot_cryo_vial: [
    'boss_warden_loot',
    'medical_crate',
    'researcher_loot',
    'vault_crate',
  ],
  loot_blackbox: ['boss_warden_loot', 'vault_crate'],
};

function grid(width: number, height: number, items: GridItem[] = []): InventoryGrid {
  return { width, height, items };
}

function item(instanceId: string, defId: ItemId | string, quantity = 1): ItemInstance {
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

function makeSave(options: {
  stash?: InventoryGrid;
  backpack?: InventoryGrid;
  safeGrid?: InventoryGrid;
  petUnlocked?: boolean;
  credits?: number;
}) {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    credits: options.credits ?? 100,
    stash: options.stash ?? grid(12, 8),
    backpack: options.backpack ?? grid(6, 5),
    belt: grid(3, 1),
    safeGrid: options.safeGrid ?? {
      width: SAFE_GRID.w,
      height: SAFE_GRID.h,
      items: [],
    },
    petUnlocked: options.petUnlocked ?? false,
  };
}

function captureToasts(bus: GameBus) {
  const toasts: Array<{ tone: string; message: string }> = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  return toasts;
}

describe('P5.11 — definições canônicas dos 10 itens valiosos', () => {
  it('ITEM_DEFS registra categoria loot, nome, grade, peso, pilha e valor exatos', () => {
    for (const spec of VALUABLES) {
      const def = requireItemDef(spec.defId);
      expect(def, spec.defId).toMatchObject({
        id: spec.defId,
        name: spec.name,
        category: 'loot',
        grid: spec.grid,
        weightKg: spec.weightKg,
        stackMax: spec.stackMax,
        value: spec.value,
      });
      expect(def.equipment, spec.defId).toBeUndefined();
      expect(def.maxDurability, spec.defId).toBeUndefined();
    }
  });

  it('vendem a 100% de value (sellValue/isSellable) e aplicam multiplicador de venda', () => {
    for (const spec of VALUABLES) {
      expect(isSellable(spec.defId), spec.defId).toBe(true);
      expect(sellValue(spec.defId, 1), spec.defId).toBe(spec.value);
      expect(sellValue(spec.defId, 2), spec.defId).toBe(spec.value * 2);
      // Loot é 100%: multiplicador de talento incide sobre o valor cheio.
      expect(sellValue(spec.defId, 1, 1.15), spec.defId).toBe(
        roundCredits(spec.value * 1.15),
      );
      expect(sellValue(spec.defId, 1, 0.85), spec.defId).toBe(
        roundCredits(spec.value * 0.85),
      );
    }
  });

  it('não são desmontáveis (campo/Base) nem participam de receitas de crafting', () => {
    for (const defId of VALUABLE_IDS) {
      expect(disassemblyYield(defId), defId).toBeNull();
      expect(baseDisassemblyYield(defId), defId).toBeNull();

      for (const recipe of CRAFT_RECIPES) {
        expect(recipe.outputDefId, `${recipe.recipeId} output`).not.toBe(defId);
        expect(
          recipe.ingredients.some((ingredient) => ingredient.defId === defId),
          `${recipe.recipeId} ingrediente ${defId}`,
        ).toBe(false);
      }
    }
  });
});

describe('P5.11 — loot pool, raridade e alcançabilidade', () => {
  function tablesContaining(defId: string): LootTableId[] {
    return (
      Object.entries(LOOT_TABLES) as Array<[LootTableId, LootTable]>
    )
      .filter(([, table]) =>
        table.entries.some((item) => item.defId === defId) ||
        (table.guaranteed ?? []).some((item) => item.defId === defId),
      )
      .map(([tableId]) => tableId)
      .sort();
  }

  it('os 10 existem em LOOT_TABLES, somente nas tabelas temáticas esperadas', () => {
    for (const defId of VALUABLE_IDS) {
      expect(tablesContaining(defId), defId).toEqual(
        [...EXPECTED_TABLES[defId]!].sort(),
      );
    }
    expect(tablesContaining('loot_blackbox')).toEqual([
      'boss_warden_loot',
      'vault_crate',
    ]);
    expect(tablesContaining('loot_turbine_core')).toEqual([
      'boss_warden_loot',
      'heavy_loot',
      'vault_crate',
    ]);
    expect(tablesContaining('loot_cryo_vial')).toEqual([
      'boss_warden_loot',
      'medical_crate',
      'researcher_loot',
      'vault_crate',
    ]);
  });

  it('todas as tabelas somam 100, são válidas e os pesos dos valiosos são positivos/raros', () => {
    for (const [tableId, table] of Object.entries(LOOT_TABLES) as Array<
      [LootTableId, LootTable]
    >) {
      expect(() => validateLootTable(table), tableId).not.toThrow();
      if (tableId === 'keycard_crate') continue;
      const sum = table.entries.reduce((total, item) => total + item.weight, 0);
      expect(sum, tableId).toBe(100);

      for (const item of table.entries) {
        if (!VALUABLE_IDS.includes(item.defId)) continue;
        expect(item.weight, `${tableId}/${item.defId}`).toBeGreaterThan(0);
        expect(item.weight, `${tableId}/${item.defId}`).toBeLessThanOrEqual(4);
      }
    }

    const vault = new Map(
      LOOT_TABLES.vault_crate.entries.map((item) => [item.defId, item]),
    );
    // Ordem de raridade no cofre: blackbox (mítico, 2400 CR) mais raro que
    // cryo/turbine (950–1450 CR), que são mais raros que gold_relay (520 CR).
    expect(vault.get('loot_blackbox')?.weight).toBe(1);
    expect(vault.get('loot_blackbox')!.weight).toBeLessThan(
      vault.get('loot_cryo_vial')!.weight,
    );
    expect(vault.get('loot_cryo_vial')!.weight).toBeLessThan(
      vault.get('loot_gold_relay')!.weight,
    );
    expect(vault.get('loot_blackbox')!.max).toBe(1);
    expect(vault.get('loot_cryo_vial')!.max).toBe(1);
    expect(vault.get('loot_turbine_core')!.max).toBe(1);

    const boss = new Map(
      LOOT_TABLES.boss_warden_loot.entries.map((item) => [item.defId, item]),
    );
    expect(boss.get('loot_blackbox')?.weight).toBeLessThanOrEqual(2);
    expect(boss.get('loot_blackbox')!.weight).toBeLessThan(
      boss.get('loot_electronics')!.weight,
    );
  });

  it('rolagens determinísticas por seed alcançam todos os 10 itens valiosos', () => {
    const seen = new Set<string>();
    const tableIds = [
      'common_crate',
      'rare_crate',
      'military_crate',
      'medical_crate',
      'tech_crate',
      'scavenger_loot',
      'corporate_loot',
      'heavy_loot',
      'researcher_loot',
      'boss_warden_loot',
      'vault_crate',
    ] as const;
    for (let seed = 0; seed < 1000; seed += 1) {
      for (const tableId of tableIds) {
        const rolls = rollLootTable(LOOT_TABLES[tableId], mulberry32(seed));
        for (const roll of rolls) {
          if (VALUABLE_IDS.includes(roll.defId)) {
            seen.add(roll.defId);
          }
        }
      }
    }
    expect([...seen].sort()).toEqual([...VALUABLE_IDS].sort());
  });
});

describe('P5.11 — VENDER TODO LOOT e venda individual a 100%', () => {
  it('cmd:sellAllLoot vende os valiosos a 100%, remove-os e preserva o cartão-chave', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const system = new InventorySystem({
      bus,
      initialSave: makeSave({
        credits: 100,
        stash: grid(12, 8, [
          entry('bb', 'loot_blackbox', 0, 0),
          entry('gold', 'loot_gold_relay', 4, 0, 2),
          entry('key', 'item_keycard', 5, 0),
        ]),
        backpack: grid(6, 5, [
          entry('cryo', 'loot_cryo_vial', 0, 0),
          entry('med', 'item_medkit', 2, 0),
        ]),
      }),
      now: FIXED_NOW,
    });

    bus.emit('cmd:sellAllLoot', { from: 'both' });

    // 2400 + 2×520 (1040) + 1450 = 4890 CR.
    expect(system.getCredits()).toBe(100 + 4890);
    expect(system.getStash().items.map((e) => e.instance.defId)).toEqual([
      'item_keycard',
    ]);
    expect(system.getBackpack().items.map((e) => e.instance.defId)).toEqual([
      'item_medkit',
    ]);
    expect(toasts.at(-1)?.message).toContain('Cartão-chave preservado');
  });

  it('cmd:sellItem individual credita 100% do value e não vende não-loot', () => {
    const bus = new GameBus();
    const system = new InventorySystem({
      bus,
      initialSave: makeSave({
        credits: 100,
        stash: grid(12, 8, [
          entry('gold-1', 'loot_gold_relay', 0, 0, 1),
          entry('silver-1', 'loot_silver_watch', 1, 0, 1),
        ]),
      }),
      now: FIXED_NOW,
    });

    bus.emit('cmd:sellItem', { instanceId: 'gold-1', from: 'stash' });

    expect(system.getCredits()).toBe(100 + 520);
    expect(system.getStash().items.map((e) => e.instance.instanceId)).toEqual([
      'silver-1',
    ]);

    bus.emit('cmd:sellItem', { instanceId: 'silver-1', from: 'stash' });

    expect(system.getCredits()).toBe(100 + 520 + 460);
    expect(system.getStash().items).toEqual([]);
  });
});

describe('P5.11 — Cofre do Pet e cinto', () => {
  it('fitsSafeGrid/isSafeEligibleDef: 1×2 e 2×2 cabem no cofre 2×2; 3×2 só no upgrade 3×2; 3×3 nunca', () => {
    expect(fitsSafeGrid(requireItemDef('loot_cryo_vial'), SAFE_GRID)).toBe(true);
    expect(fitsSafeGrid(requireItemDef('loot_data_tape'), SAFE_GRID)).toBe(true);
    expect(fitsSafeGrid(requireItemDef('loot_pressure_valve'), SAFE_GRID)).toBe(true);
    for (const defId of [
      'loot_cryo_vial',
      'loot_data_tape',
      'loot_pressure_valve',
    ]) {
      expect(isSafeEligibleDef(requireItemDef(defId), SAFE_GRID), defId).toBe(true);
    }

    const blackbox = requireItemDef('loot_blackbox');
    expect(fitsSafeGrid(blackbox, SAFE_GRID)).toBe(false);
    expect(isSafeEligibleDef(blackbox, SAFE_GRID)).toBe(false);
    expect(safeRejectionReason(blackbox, SAFE_GRID)).toContain('2×2');
    expect(fitsSafeGrid(blackbox, SAFE_GRID_UPGRADED)).toBe(true);
    expect(isSafeEligibleDef(blackbox, SAFE_GRID_UPGRADED)).toBe(true);
    expect(safeRejectionReason(blackbox, SAFE_GRID_UPGRADED)).toBeNull();

    const turbine = requireItemDef('loot_turbine_core');
    expect(fitsSafeGrid(turbine, SAFE_GRID)).toBe(false);
    expect(fitsSafeGrid(turbine, SAFE_GRID_UPGRADED)).toBe(false);
    expect(isSafeEligibleDef(turbine, SAFE_GRID)).toBe(false);
    expect(isSafeEligibleDef(turbine, SAFE_GRID_UPGRADED)).toBe(false);
  });

  it('InventorySystem.moveSafeItem aceita cryo/data_tape/válvula no cofre 2×2 com petUnlocked', () => {
    for (const defId of [
      'loot_cryo_vial',
      'loot_data_tape',
      'loot_pressure_valve',
    ]) {
      const system = new InventorySystem({
        initialSave: makeSave({
          petUnlocked: true,
          backpack: grid(6, 5, [entry('van', defId, 0, 0)]),
          safeGrid: { width: SAFE_GRID.w, height: SAFE_GRID.h, items: [] },
        }),
        now: FIXED_NOW,
      });
      expect(system.moveSafeItem('toSafe', 'van'), defId).toBe(true);
      expect(system.getSafeGrid().items, defId).toHaveLength(1);
      expect(system.getSafeGrid().items[0]?.instance.defId, defId).toBe(defId);
      expect(system.getBackpack().items, defId).toEqual([]);
    }
  });

  it('moveSafeItem recusa blackbox 3×2 no cofre 2×2 mas aceita no upgrade 3×2', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const small = new InventorySystem({
      bus,
      initialSave: makeSave({
        petUnlocked: true,
        backpack: grid(6, 5, [entry('bb', 'loot_blackbox', 0, 0)]),
        safeGrid: { width: SAFE_GRID.w, height: SAFE_GRID.h, items: [] },
      }),
      now: FIXED_NOW,
    });

    expect(small.moveSafeItem('toSafe', 'bb')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('2×2');
    expect(small.getSafeGrid().items).toEqual([]);
    expect(small.getBackpack().items.map((e) => e.instance.instanceId)).toEqual([
      'bb',
    ]);

    const upgraded = new InventorySystem({
      initialSave: makeSave({
        petUnlocked: true,
        backpack: grid(6, 5, [entry('bb', 'loot_blackbox', 0, 0)]),
        safeGrid: {
          width: SAFE_GRID_UPGRADED.w,
          height: SAFE_GRID_UPGRADED.h,
          items: [],
        },
      }),
      now: FIXED_NOW,
    });

    expect(upgraded.moveSafeItem('toSafe', 'bb')).toBe(true);
    expect(upgraded.getSafeGrid().width).toBe(3);
    expect(upgraded.getSafeGrid().height).toBe(2);
    expect(upgraded.getSafeGrid().items[0]?.instance.defId).toBe('loot_blackbox');
  });

  it('moveSafeItem recusa o Rotor 3×3 mesmo no cofre expandido 3×2', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const system = new InventorySystem({
      bus,
      initialSave: makeSave({
        petUnlocked: true,
        backpack: grid(6, 5, [entry('turbine', 'loot_turbine_core', 0, 0)]),
        safeGrid: {
          width: SAFE_GRID_UPGRADED.w,
          height: SAFE_GRID_UPGRADED.h,
          items: [],
        },
      }),
      now: FIXED_NOW,
    });

    expect(system.moveSafeItem('toSafe', 'turbine')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('3×2');
    expect(system.getSafeGrid().items).toEqual([]);
    expect(system.getBackpack().items).toHaveLength(1);
  });

  it('canPlaceInBelt aceita os novos 1×1 e recusa 1×2, 2×2, 3×2 e 3×3', () => {
    const belt = grid(3, 1);
    const placeable: ItemId[] = [
      'loot_copper_coil',
      'loot_ration_tin',
      'loot_dosimeter',
      'loot_silver_watch',
      'loot_gold_relay',
    ];
    const rejected: ItemId[] = [
      'loot_pressure_valve',
      'loot_data_tape',
      'loot_turbine_core',
      'loot_cryo_vial',
      'loot_blackbox',
    ];

    for (const defId of placeable) {
      expect(canPlaceInBelt(belt, item('belt-ok', defId), 0, 0), defId).toBe(true);
    }
    for (const defId of rejected) {
      expect(canPlaceInBelt(belt, item('belt-no', defId), 0, 0), defId).toBe(false);
    }
  });
});

describe('P5.11 — contrato de arte itemAssetMap + catálogo real', () => {
  interface CatalogAsset {
    key: string;
    path: string;
    pixelDensity?: number;
    width: number;
    height: number;
    available: boolean;
  }
  const catalog = JSON.parse(
    readFileSync(
      new URL('../public/assets/asset_catalog.json', import.meta.url),
      'utf8',
    ),
  ) as { assets: Record<string, CatalogAsset> };

  it('os 10 defIds mapeiam para icon_loot_* presentes no catálogo com pixelDensity 3', () => {
    for (const spec of VALUABLES) {
      const expectedPath = `assets/ui/icons/${spec.iconKey}.png`;
      expect(ITEM_ASSET_MAP[spec.defId], spec.defId).toMatchObject({
        defId: spec.defId,
        key: spec.iconKey,
        path: expectedPath,
      });
      expect(itemAssetEntry(spec.defId), spec.defId).toMatchObject({
        defId: spec.defId,
        key: spec.iconKey,
        path: expectedPath,
      });

      const asset = catalog.assets[spec.iconKey];
      expect(asset, spec.iconKey).toBeDefined();
      expect(asset!.available, spec.iconKey).toBe(true);
      expect(asset!.pixelDensity, spec.iconKey).toBe(3);
      expect(asset!.width, spec.iconKey).toBe(32);
      expect(asset!.height, spec.iconKey).toBe(32);
      expect(asset!.path, spec.iconKey).toBe(expectedPath);
    }
  });
});
