import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import { GameBus } from '../src/shared/gameBus';
import type { GridItem, InventoryGrid } from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
} from '../src/shared/persistence';

const NOW = new Date('2026-12-15T12:00:00.000Z');

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function item(instanceId: string, defId: string, quantity = 1) {
  return { instanceId, defId, quantity };
}

function place(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return {
    instance: item(instanceId, defId, quantity),
    x,
    y,
  };
}

function makeSave(options: {
  credits?: number;
  backpack?: GridItem[];
  belt?: GridItem[];
  safe?: GridItem[];
} = {}): SaveData {
  const base = createDefaultSave({ now: () => NOW });
  return {
    ...base,
    petUnlocked: (options.safe?.length ?? 0) > 0 ? true : base.petUnlocked,
    credits: options.credits ?? 500,
    backpack: grid(8, 6, options.backpack ?? []),
    safeGrid: grid(2, 2, options.safe ?? []),
    belt: grid(3, 1, options.belt ?? []),
    loadout: {
      ...base.loadout,
      equipment: {
        armor: null,
        helmet: null,
        belt: item('eq-belt', 'equip_belt_basic'),
        backpack: item('eq-backpack', 'equip_backpack_basic'),
      },
    },
  };
}

function makeSystem(save: SaveData) {
  const bus = new GameBus();
  const saved: SaveData[] = [];
  const sink: SaveSink = {
    schedule: vi.fn((data: SaveData) => {
      saved.push(data);
    }),
    reset: vi.fn(),
    flush: vi.fn(),
  };
  const ratios: number[] = [];
  const system = new InventorySystem({
    bus,
    initialSave: save,
    saveSink: sink,
    onWeightRatioChanged: (ratio) => ratios.push(ratio),
    now: () => NOW,
  });
  const published: number[] = [];
  bus.on('inventory:state', (state) => {
    published.push(state.revision);
  });
  return { system, bus, sink, saved, ratios, published };
}

function countDef(gridValue: InventoryGrid | null, defId: string): number {
  if (!gridValue) {
    return 0;
  }
  return gridValue.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

describe('InventorySystem — WP4.11 spendCredits', () => {
  it('debita exatamente 150 CR, publica na UI e persiste no save', () => {
    const { system, bus, saved, published } = makeSystem(
      makeSave({ credits: 500 }),
    );

    expect(system.spendCredits(150)).toBe(true);
    expect(system.getCredits()).toBe(350);
    expect(bus.getInventory()?.credits).toBe(350);
    expect(system.createSaveData().credits).toBe(350);
    expect(saved.at(-1)?.credits).toBe(350);
    expect(published).toHaveLength(1);
  });

  it('saldo insuficiente devolve false sem mutar, publicar ou agendar save', () => {
    const { system, bus, saved, published } = makeSystem(
      makeSave({ credits: 149 }),
    );

    expect(system.spendCredits(150)).toBe(false);
    expect(system.getCredits()).toBe(149);
    expect(bus.getInventory()?.credits).toBe(149);
    expect(saved).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('rejeita valores inválidos (0, negativo, fração, NaN)', () => {
    const { system, saved } = makeSystem(makeSave({ credits: 500 }));

    for (const value of [0, -10, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(system.spendCredits(value)).toBe(false);
    }
    expect(system.getCredits()).toBe(500);
    expect(saved).toHaveLength(0);
  });
});

describe('InventorySystem — WP4.11 consumeItemFromAnyGrid', () => {
  it('prioriza loot_electronics antes de item_keycard, mesmo se o eletrônico estiver no safeGrid', () => {
    const { system, bus, saved, published, ratios } = makeSystem(
      makeSave({
        backpack: [place('bag-keycard', 'item_keycard', 0, 0)],
        belt: [place('belt-keycard', 'item_keycard', 0, 0)],
        safe: [place('safe-electronics', 'loot_electronics', 0, 0)],
      }),
    );
    const beforeRatios = ratios.length;

    expect(
      system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'], 1),
    ).toBe('loot_electronics');

    expect(countDef(system.getSafeGrid(), 'loot_electronics')).toBe(0);
    expect(countDef(system.getBackpack(), 'item_keycard')).toBe(1);
    expect(countDef(system.getBeltGrid(), 'item_keycard')).toBe(1);
    expect(system.getCredits()).toBe(500);
    expect(published).toHaveLength(1);
    expect(saved.at(-1)).toBeDefined();
    expect(
      saved
        .at(-1)
        ?.safeGrid?.items.some(
          (entry) => entry.instance.defId === 'loot_electronics',
        ),
    ).toBe(false);
    // O safeGrid não conta no peso carregado.
    expect(ratios.length).toBe(beforeRatios);

    // Sem eletrônico, cai para o keycard na ordem Mochila → Cinto → safeGrid.
    expect(
      system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'], 1),
    ).toBe('item_keycard');
    expect(countDef(system.getBackpack(), 'item_keycard')).toBe(0);
    expect(countDef(system.getBeltGrid(), 'item_keycard')).toBe(1);
    expect(countDef(system.getSafeGrid(), 'item_keycard')).toBe(0);
    expect(bus.getInventory()).not.toBeNull();

    expect(
      system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'], 1),
    ).toBe('item_keycard');
    expect(countDef(system.getBeltGrid(), 'item_keycard')).toBe(0);
  });

  it('consome da mochila, atualiza peso/UI e persiste; aceita defId único', () => {
    const { system, bus, saved, published, ratios } = makeSystem(
      makeSave({
        backpack: [
          place('bag-electronics', 'loot_electronics', 0, 0),
          place('bag-keycard', 'item_keycard', 2, 0),
        ],
      }),
    );
    const beforeRatios = ratios.length;
    const beforeWeight = system.getCarriedWeightKg();
    const beforePublish = published.length;

    expect(system.consumeItemFromAnyGridWithId('loot_electronics', 1)).toBe(
      'loot_electronics',
    );
    expect(countDef(system.getBackpack(), 'loot_electronics')).toBe(0);
    expect(countDef(system.getBackpack(), 'item_keycard')).toBe(1);
    expect(system.getCarriedWeightKg()).toBeLessThan(beforeWeight);
    expect(ratios.length).toBe(beforeRatios + 1);
    expect(published.length).toBe(beforePublish + 1);
    expect(bus.getInventory()?.backpack.items).toHaveLength(1);
    expect(
      saved
        .at(-1)
        ?.backpack?.items.some(
          (entry) => entry.instance.defId === 'loot_electronics',
        ),
    ).toBe(false);
  });

  it('consome do cinto equipado e persiste a grade do cinto', () => {
    const { system, saved } = makeSystem(
      makeSave({
        belt: [place('belt-keycard', 'item_keycard', 1, 0)],
      }),
    );
    expect(
      system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'], 1),
    ).toBe('item_keycard');
    expect(countDef(system.getBeltGrid(), 'item_keycard')).toBe(0);
    expect(saved.at(-1)?.belt?.items).toHaveLength(0);
  });

  it('falha atômica sem item: devolve null sem mutar, publicar ou agendar save', () => {
    const { system, bus, saved, published } = makeSystem(
      makeSave({
        backpack: [place('bag-scrap', 'loot_scrap', 0, 0)],
      }),
    );

    expect(
      system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'], 1),
    ).toBeNull();
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(1);
    expect(saved).toHaveLength(0);
    expect(published).toHaveLength(0);
    expect(bus.getInventory()?.backpack.items).toHaveLength(1);
  });

  it('expõe o wrapper booleano consumeItemFromAnyGrid(true/false)', () => {
    const { system } = makeSystem(
      makeSave({
        backpack: [place('bag-electronics', 'loot_electronics', 0, 0)],
      }),
    );
    expect(system.consumeItemFromAnyGrid('loot_electronics', 1)).toBe(true);
    expect(system.consumeItemFromAnyGrid('loot_electronics', 1)).toBe(false);
    expect(
      system.consumeItemFromAnyGrid(['loot_electronics', 'item_keycard'], 1),
    ).toBe(false);
    expect(system.canAfford(150)).toBe(true);
    expect(system.canAfford(0)).toBe(false);
  });

  it('rejeita quantidade/defIds inválidos sem efeitos colaterais', () => {
    const { system, saved } = makeSystem(
      makeSave({
        backpack: [place('bag-electronics', 'loot_electronics', 0, 0)],
      }),
    );

    for (const amount of [0, -1, 1.5, Number.NaN]) {
      expect(
        system.consumeItemFromAnyGridWithId(['loot_electronics'], amount),
      ).toBeNull();
    }
    expect(system.consumeItemFromAnyGridWithId([], 1)).toBeNull();
    expect(countDef(system.getBackpack(), 'loot_electronics')).toBe(1);
    expect(saved).toHaveLength(0);
  });
});
