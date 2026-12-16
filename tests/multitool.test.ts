import { describe, expect, it } from 'vitest';
import {
  MULTITOOL_GRID_PRIORITY,
  MULTITOOL_REQUIRED_LABEL,
  cloneMultitoolGrids,
  consumeMultitoolCharge,
  findUsableMultitool,
  hasUsableMultitool,
  type MultitoolGrids,
  type MultitoolLocation,
} from '../src/shared/disassemblyMath';
import { getItemDurability, getItemMaxDurability } from '../src/shared/durability';
import {
  MULTITOOL_ITEM_ID,
  getItemDef,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import { LOOT_TABLES } from '../src/shared/loot';
import { TRADER_OFFERS, getTraderOffer, priceFor } from '../src/shared/economy';

function grid(width: number, height: number, items: GridItem[] = []): InventoryGrid {
  return { width, height, items };
}

function item(
  instanceId: string,
  defId: string,
  quantity = 1,
  durability?: number,
): ItemInstance {
  const instance: ItemInstance = { instanceId, defId, quantity };
  if (durability !== undefined) {
    instance.durability = durability;
  }
  return instance;
}

function entry(instance: ItemInstance, x = 0, y = 0): GridItem {
  return { instance, x, y };
}

function tool(instanceId = 'tool', durability?: number): ItemInstance {
  return item(instanceId, MULTITOOL_ITEM_ID, 1, durability);
}

function grids(
  backpack: GridItem[] = [],
  belt: GridItem[] = [],
  safeGrid: GridItem[] = [],
): MultitoolGrids {
  return {
    backpack: grid(8, 6, backpack),
    belt: belt.length > 0 ? grid(3, 1, belt) : null,
    safeGrid: safeGrid.length > 0 ? grid(2, 2, safeGrid) : null,
  };
}

function snapshot(value: unknown): string {
  return JSON.stringify(value);
}

describe('item_multitool — dados canônicos (WP4.7)', () => {
  it('tem grade 1×1, 0,45 kg, stackMax 1, 3 cargas e ícone icon_multitool', () => {
    const def = getItemDef(MULTITOOL_ITEM_ID);
    expect(def).toMatchObject({
      id: 'item_multitool',
      name: 'Multitool Tática',
      category: 'consumable',
      grid: { w: 1, h: 1 },
      weightKg: 0.45,
      stackMax: 1,
      value: 150,
      maxDurability: 3,
      assetKey: 'icon_multitool',
    });
    expect(getItemMaxDurability(MULTITOOL_ITEM_ID)).toBe(3);
    // Ausência do campo durability em ItemInstance = carga cheia (save v4).
    expect(getItemDurability(item('fresh', MULTITOOL_ITEM_ID))).toBe(3);
    expect(getItemDurability(tool('used', 1))).toBe(1);
  });

  it('está no Comerciante ao preço da tabela P5.3 (220 CR), sem inflar def.value de venda', () => {
    expect(TRADER_OFFERS.some((offer) => offer.defId === MULTITOOL_ITEM_ID)).toBe(true);
    expect(getTraderOffer('offer_item_multitool')).toMatchObject({
      offerId: 'offer_item_multitool',
      defId: 'item_multitool',
      quantity: 1,
      price: priceFor(MULTITOOL_ITEM_ID, 1),
    });
    expect(getTraderOffer('offer_item_multitool')?.price).toBe(220);
    expect(getItemDef(MULTITOOL_ITEM_ID)?.value).toBe(150);
  });

  it('está nas tabelas de sucata/caixa técnica (common_crate e rare_crate)', () => {
    for (const tableId of ['common_crate', 'rare_crate'] as const) {
      const found = LOOT_TABLES[tableId].entries.find(
        (entry) => entry.defId === MULTITOOL_ITEM_ID,
      );
      expect(found, tableId).toBeDefined();
      expect(found?.min).toBe(1);
      expect(found?.max).toBe(1);
    }
    expect(
      LOOT_TABLES.common_crate.entries.reduce((sum, entry) => sum + entry.weight, 0),
    ).toBe(100);
    expect(
      LOOT_TABLES.rare_crate.entries.reduce((sum, entry) => sum + entry.weight, 0),
    ).toBe(100);
  });
});

describe('Multitool — localização e consumo de carga', () => {
  it('procura na ordem Mochila → Cinto → safeGrid do Pet', () => {
    expect(MULTITOOL_GRID_PRIORITY).toEqual(['backpack', 'belt', 'safeGrid']);

    const inBackpack = grids([entry(tool('bag', 2))], [entry(tool('belt', 3))], [entry(tool('safe', 3))]);
    expect(findUsableMultitool(inBackpack)?.grid).toBe('backpack');
    expect(findUsableMultitool(inBackpack)?.instanceId).toBe('bag');

    const inBelt = grids([], [entry(tool('belt', 2))], [entry(tool('safe', 3))]);
    expect(findUsableMultitool(inBelt)).toEqual<MultitoolLocation>({
      grid: 'belt',
      instanceId: 'belt',
      charges: 2,
    });

    const inSafe = grids([], [], [entry(tool('safe', 1))]);
    expect(findUsableMultitool(inSafe)?.grid).toBe('safeGrid');
    expect(hasUsableMultitool(inSafe)).toBe(true);
  });

  it('ignora ferramentas com 0 cargas e as grades ausentes', () => {
    const broken = grids([entry(tool('broken', 0))]);
    expect(findUsableMultitool(broken)).toBeNull();
    expect(hasUsableMultitool(broken)).toBe(false);

    const empty = grids([], [], []);
    expect(findUsableMultitool(empty)).toBeNull();
  });

  it('consome 1 carga, mantém a instância atualizada e não muta a entrada', () => {
    const source = grids([entry(tool('tool', 3))]);
    const before = snapshot(source);

    const result = consumeMultitoolCharge(source);

    expect(result).toMatchObject({
      ok: true,
      reason: null,
      broken: false,
      remainingCharges: 2,
    });
    expect(result.location).toEqual({ grid: 'backpack', instanceId: 'tool', charges: 3 });
    expect(result.instance).toMatchObject({ instanceId: 'tool', durability: 2 });
    expect(result.grids.backpack.items[0]?.instance.durability).toBe(2);
    expect(snapshot(source)).toBe(before);
  });

  it('gasta as 3 cargas e remove a ferramenta na última (broken)', () => {
    let state = grids([entry(tool('tool'))]);

    const first = consumeMultitoolCharge(state);
    expect(first).toMatchObject({ ok: true, remainingCharges: 2, broken: false });
    state = first.grids;

    const second = consumeMultitoolCharge(state);
    expect(second).toMatchObject({ ok: true, remainingCharges: 1, broken: false });
    state = second.grids;

    const last = consumeMultitoolCharge(state);
    expect(last).toMatchObject({ ok: true, remainingCharges: 0, broken: true });
    expect(last.instance).toBeNull();
    expect(last.grids.backpack.items).toHaveLength(0);
    expect(consumeMultitoolCharge(last.grids).reason).toBe('no-multitool');
  });

  it('consome no cinto e no cofre sem tocar nas outras grades', () => {
    const belt = grids([], [entry(tool('belt', 2))], []);
    const fromBelt = consumeMultitoolCharge(belt);
    expect(fromBelt.location?.grid).toBe('belt');
    expect(fromBelt.grids.belt?.items[0]?.instance.durability).toBe(1);
    expect(fromBelt.grids.safeGrid).toBeNull();

    const safe = grids([], [], [entry(tool('safe', 1))]);
    const fromSafe = consumeMultitoolCharge(safe);
    expect(fromSafe.location?.grid).toBe('safeGrid');
    expect(fromSafe.broken).toBe(true);
    expect(fromSafe.grids.safeGrid?.items).toHaveLength(0);
    expect(fromSafe.grids.belt).toBeNull();
  });

  it('recusa sem ferramenta e não gasta cargas em excesso', () => {
    const empty = consumeMultitoolCharge(grids());
    expect(empty).toMatchObject({ ok: false, reason: 'no-multitool', broken: false });

    const low = consumeMultitoolCharge(grids([entry(tool('tool', 1))]), 2);
    expect(low).toMatchObject({ ok: false, reason: 'depleted', remainingCharges: 1 });
    expect(low.grids.backpack.items[0]?.instance.durability).toBe(1);

    const noop = consumeMultitoolCharge(grids([entry(tool('tool', 2))]), 0);
    expect(noop).toMatchObject({ ok: true, remainingCharges: 2, broken: false });
  });

  it('cloneMultitoolGrids isola instâncias e preserva grades ausentes', () => {
    const source = grids([entry(tool('tool', 2))]);
    const clone = cloneMultitoolGrids(source);
    clone.backpack.items[0]!.instance.durability = 1;

    expect(source.backpack.items[0]?.instance.durability).toBe(2);
    expect(clone.belt).toBeNull();
    expect(clone.safeGrid).toBeNull();
  });

  it('expõe o texto canônico REQUER MULTITOOL para a UI', () => {
    expect(MULTITOOL_REQUIRED_LABEL).toBe('REQUER MULTITOOL');
  });
});
