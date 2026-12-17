/**
 * P5.4/BUG #1 — regressões de coleta, coleta parcial, IDs transacionais,
 * auto-equip de arma no chão e `tryEquipWeaponFromLoot`.
 *
 * Sem Phaser/React: cobre o `InventorySystem` real com Pochete 3×3.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID_POUCH,
  STASH_GRID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
  type SerializedEquipment,
} from '../src/shared/persistence';
import type { WeaponSlotIndex } from '../src/shared/state';

const FIXED_NOW = (): Date => new Date('2026-12-16T10:00:00.000Z');

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function entry(
  instanceId: string,
  defId: ItemInstance['defId'],
  x: number,
  y: number,
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): GridItem {
  return { instance: item(instanceId, defId, quantity, extra), x, y };
}

function gridItems(
  prefix: string,
  defId: ItemInstance['defId'],
  count: number,
  start = 0,
): GridItem[] {
  return Array.from({ length: count }, (_, index) => {
    const slot = start + index;
    return entry(
      `${prefix}-${slot}`,
      defId,
      slot % 3,
      Math.floor(slot / 3),
    );
  });
}

interface PouchSaveOptions {
  readonly backpackItems?: GridItem[];
  readonly backpackSize?: { readonly width: number; readonly height: number };
  readonly beltItems?: GridItem[];
  readonly equipment?: Partial<SerializedEquipment>;
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: WeaponSlotIndex;
  readonly stashItems?: GridItem[];
}

function pouchSave(options: PouchSaveOptions = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  const weapons: [ItemInstance | null, ItemInstance | null] =
    options.weapons ?? [item('eq-pistol', 'weapon_pistol'), null];
  return {
    ...base,
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: options.stashItems ?? [] },
    backpack: {
      width: options.backpackSize?.width ?? BACKPACK_GRID_POUCH.w,
      height: options.backpackSize?.height ?? BACKPACK_GRID_POUCH.h,
      items: options.backpackItems ?? [],
    },
    belt: { width: 3, height: 1, items: options.beltItems ?? [] },
    loadout: {
      weapons,
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: item('eq-pouch', 'equip_backpack_pouch'),
        ...options.equipment,
      },
    },
  };
}

function makeSystem(
  initialSave: SaveData,
  options: { readonly sink?: SaveSink; readonly nextInstanceId?: () => string } = {},
): { system: InventorySystem; bus: GameBus } {
  const bus = new GameBus();
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink: options.sink ?? null,
    ...(options.nextInstanceId ? { nextInstanceId: options.nextInstanceId } : {}),
    now: FIXED_NOW,
  });
  return { system, bus };
}

function countInGrid(gridValue: InventoryGrid, defId: string): number {
  return gridValue.items
    .filter((gridEntry) => gridEntry.instance.defId === defId)
    .reduce((total, gridEntry) => total + gridEntry.instance.quantity, 0);
}

function entriesOf(gridValue: InventoryGrid, defId: string): GridItem[] {
  return gridValue.items.filter((gridEntry) => gridEntry.instance.defId === defId);
}

/* -------------------------------------------------------------------------- */
/* 1× ammo_12g                                                                 */
/* -------------------------------------------------------------------------- */

describe('P5.4/BUG #1 — coleta de 1× ammo_12g na Pochete 3×3', () => {
  it('coleta em célula livre da Pochete 3×3', () => {
    const { system } = makeSystem(pouchSave());

    expect(system.getBackpack()).toMatchObject({ width: 3, height: 3 });
    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    expect(countInGrid(system.getBackpack(), 'ammo_12g')).toBe(1);
    expect(system.getBeltGrid()).toBeNull();

    // Variante parcial também completa 1× com reason null.
    const second = makeSystem(pouchSave()).system;
    expect(second.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 1,
      remaining: 0,
      reason: null,
    });
    expect(countInGrid(second.getBackpack(), 'ammo_12g')).toBe(1);
  });

  it('funde 1× em pilha parcial 38/40 sem nova célula nem consumir ID', () => {
    const nextInstanceId = vi.fn(() => 'should-not-be-used');
    const { system } = makeSystem(
      pouchSave({
        backpackItems: [
          entry('partial-stack', 'ammo_12g', 0, 0, 38),
        ],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    const stacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(stacks).toHaveLength(1);
    expect(stacks[0]?.instance.instanceId).toBe('partial-stack');
    expect(stacks[0]?.instance.quantity).toBe(39);
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('mochila cheia, cinto livre: usa o cinto como fallback', () => {
    const { system } = makeSystem(
      pouchSave({
        backpackItems: gridItems('key', 'item_keycard', 9),
        equipment: {
          belt: item('eq-belt', 'equip_belt_basic'),
        },
      }),
    );
    expect(system.getBackpack().items).toHaveLength(9);
    expect(system.getBeltGrid()?.items).toEqual([]);

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    const beltItems = system.getBeltGrid()?.items ?? [];
    expect(beltItems).toHaveLength(1);
    expect(beltItems[0]?.instance.defId).toBe('ammo_12g');
    expect(beltItems[0]?.instance.quantity).toBe(1);
    expect(system.getBackpack().items).toHaveLength(9);
  });

  it('sem mochila equipada, 1× ammo_12g vai para o cinto livre', () => {
    const { system } = makeSystem(
      pouchSave({
        equipment: {
          backpack: null,
          belt: item('eq-belt', 'equip_belt_basic'),
        },
        weapons: [null, null],
      }),
    );
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBeltGrid()?.items).toEqual([]);

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    expect(system.getBackpack().items).toEqual([]);
    expect(countInGrid(system.getBeltGrid()!, 'ammo_12g')).toBe(1);
  });

  it('sem mochila, pilha parcial no cinto funde antes de nova célula', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        equipment: {
          backpack: null,
          belt: item('eq-belt', 'equip_belt_basic'),
        },
        weapons: [null, null],
        beltItems: [{ instance: item('belt-stack', 'ammo_12g', 39), x: 0, y: 0 }],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    const stack = entriesOf(system.getBeltGrid()!, 'ammo_12g');
    expect(stack).toHaveLength(1);
    expect(stack[0]?.instance.instanceId).toBe('belt-stack');
    expect(stack[0]?.instance.quantity).toBe(40);
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('sem mochila e sem cinto: no_backpack honesto e sem mutação', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        equipment: { backpack: null, belt: null },
        weapons: [null, null],
      }),
      { nextInstanceId },
    );
    const backpackBefore = system.getBackpack();

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'no_backpack',
    });
    expect(system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_backpack',
    });
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.getBeltGrid()).toBeNull();
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('sem mochila e com cinto: item maior que 1×1 ainda é no_backpack', () => {
    const { system } = makeSystem(
      pouchSave({
        equipment: {
          backpack: null,
          belt: item('eq-belt', 'equip_belt_basic'),
        },
        weapons: [null, null],
      }),
    );

    expect(system.tryAddLoot('item_medkit_large', 1)).toEqual({
      ok: false,
      reason: 'no_backpack',
    });
    expect(system.tryAddLootPartial('item_medkit_large', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_backpack',
    });
    expect(system.getBeltGrid()?.items).toEqual([]);
  });

  it('peso excessivo bloqueia 1× ammo_12g mesmo com células livres', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        // P5.5: equipamento 9,0 + capacete 1,2 + pochete 0,25 = 10,45 kg;
        // 3 pilhas de 40mm (10,5) + 2 cartões (0,2) + 30× 9mm (0,45) = 11,15 kg;
        // total 21,6 kg exatos (teto 21,6: base 14 + pochete 4 = 18 ×1,2).
        // Ainda restam 3 células livres na Pochete 3×3.
        equipment: {
          armor: item('eq-heavy', 'equip_body_armor_heavy'),
          helmet: item('eq-helmet', 'equip_helmet_tactical'),
        },
        weapons: [null, null],
        backpackItems: [
          entry('ammo40-0', 'ammo_40mm', 0, 0, 10),
          entry('ammo40-1', 'ammo_40mm', 1, 0, 10),
          entry('ammo40-2', 'ammo_40mm', 2, 0, 10),
          ...gridItems('key', 'item_keycard', 2, 3),
          entry('ammo9', 'ammo_9mm', 2, 1, 30),
        ],
      }),
      { nextInstanceId },
    );
    expect(system.getCarriedWeightKg()).toBeCloseTo(21.6, 6);
    expect(system.getMaxCarryWeightKg()).toBe(18);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(21.6, 6);
    expect(system.getBackpack().items).toHaveLength(6);

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'overweight',
    });
    expect(countInGrid(system.getBackpack(), 'ammo_12g')).toBe(0);
    expect(system.getBackpack().items).toHaveLength(6);
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('addQuantityToGrid funde em pilha parcial antes de alocar nova célula', () => {
    const nextInstanceId = vi.fn(() => 'new-stack-id');
    const { system } = makeSystem(
      pouchSave({
        backpackItems: [entry('existing-stack', 'ammo_12g', 0, 0, 38)],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLoot('ammo_12g', 5)).toEqual({ ok: true });
    const stacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(stacks).toHaveLength(2);
    expect(stacks.map((stack) => stack.instance.quantity)).toEqual([40, 3]);
    expect(stacks[0]?.instance.instanceId).toBe('existing-stack');
    expect(stacks[1]?.instance.instanceId).toBe('new-stack-id');
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
  });
});

/* -------------------------------------------------------------------------- */
/* tryAddLootPartial                                                          */
/* -------------------------------------------------------------------------- */

describe('P5.4/BUG #1 — tryAddLootPartial', () => {
  function weightLimitedSave(): SaveData {
    // P5.5: pochete 0,25 + cinto básico 0,35 + armadura leve 2,5 = 3,1 kg;
    // 2 multitools no cinto = 0,9 kg; 8 células da Pochete = 19,8 kg
    // (4× 40mm 14,0 + sucata 1,35 + 5.56 2,25 + 7.62 2,1 + cartão 0,1).
    // Total 23,8 kg (teto 24 = base 14 + pochete 4 + cinto 2 = 20 ×1,2):
    // cabe exatamente 3× ammo_12g (0,18 kg), a 4ª unidade estouraria 24,04 kg.
    return pouchSave({
      equipment: {
        armor: item('eq-armor-light', 'equip_body_armor_light'),
        belt: item('eq-belt', 'equip_belt_basic'),
      },
      weapons: [null, null],
      backpackItems: [
        entry('ammo40-0', 'ammo_40mm', 0, 0, 10),
        entry('ammo40-1', 'ammo_40mm', 1, 0, 10),
        entry('ammo40-2', 'ammo_40mm', 2, 0, 10),
        entry('ammo40-3', 'ammo_40mm', 0, 1, 10),
        entry('scrap-full', 'loot_scrap', 1, 1, 3),
        entry('ammo556-full', 'ammo_556', 2, 1, 90),
        entry('ammo762-full', 'ammo_762', 0, 2, 60),
        entry('key', 'item_keycard', 1, 2),
      ],
      beltItems: [
        entry('belt-multi-0', 'item_multitool', 0, 0),
        entry('belt-multi-1', 'item_multitool', 1, 0),
      ],
    });
  }

  it('peso limita coleta parcial (3 de 10): commita só 3 e retorna overweight', () => {
    const nextInstanceId = vi.fn(() => 'partial-stack-id');
    const { system } = makeSystem(weightLimitedSave(), { nextInstanceId });
    const beforeWeight = system.getCarriedWeightKg();
    expect(beforeWeight).toBeCloseTo(23.8, 6);
    expect(system.getMaxCarryWeightKg()).toBe(20);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(24, 6);

    expect(system.tryAddLootPartial('ammo_12g', 10)).toEqual({
      absorbed: 3,
      remaining: 7,
      reason: 'overweight',
    });
    expect(countInGrid(system.getBackpack(), 'ammo_12g')).toBe(3);
    expect(system.getCarriedWeightKg()).toBeCloseTo(23.98, 6);
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
    expect(
      entriesOf(system.getBackpack(), 'ammo_12g')[0]?.instance.instanceId,
    ).toBe('partial-stack-id');

    // Nova tentativa não tem folga: absorbed 0, sem mutação nem novo ID.
    const snapshot = system.getBackpack();
    expect(system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'overweight',
    });
    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.getBackpack()).toEqual(snapshot);
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
  });

  it('espaço limita coleta parcial em pilha 38/40 com mochila cheia: retorna no_space', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        backpackItems: [
          ...gridItems('scrap', 'loot_scrap', 7),
          // Células restantes da Pochete 3×3: (1,2) e (2,2).
          entry('partial-stack', 'ammo_12g', 1, 2, 38),
          ...gridItems('key', 'item_keycard', 1, 8),
        ],
      }),
      { nextInstanceId },
    );
    expect(system.getBackpack().items).toHaveLength(9);

    expect(system.tryAddLootPartial('ammo_12g', 10)).toEqual({
      absorbed: 2,
      remaining: 8,
      reason: 'no_space',
    });
    const stacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(stacks).toHaveLength(1);
    expect(stacks[0]?.instance.instanceId).toBe('partial-stack');
    expect(stacks[0]?.instance.quantity).toBe(40);
    expect(nextInstanceId).not.toHaveBeenCalled();

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space',
    });
  });

  it('absorbed=0 não muta grades, usedIds/nextId e informa o motivo real', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    // no_space: 9 cartões leves enchem a Pochete dentro do peso.
    const full = makeSystem(
      pouchSave({ backpackItems: gridItems('key', 'item_keycard', 9) }),
      { nextInstanceId },
    );
    const backpackBefore = full.system.getBackpack();
    expect(full.system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space',
    });
    expect(full.system.getBackpack()).toEqual(backpackBefore);

    // overweight: peso no teto 21,6 kg com células livres (mesmo cenário acima).
    const heavy = makeSystem(
      pouchSave({
        equipment: {
          armor: item('eq-heavy', 'equip_body_armor_heavy'),
          helmet: item('eq-helmet', 'equip_helmet_tactical'),
        },
        weapons: [null, null],
        backpackItems: [
          entry('ammo40-0', 'ammo_40mm', 0, 0, 10),
          entry('ammo40-1', 'ammo_40mm', 1, 0, 10),
          entry('ammo40-2', 'ammo_40mm', 2, 0, 10),
          ...gridItems('key', 'item_keycard', 2, 3),
          entry('ammo9', 'ammo_9mm', 2, 1, 30),
        ],
      }),
      { nextInstanceId },
    );
    const heavyBefore = heavy.system.getBackpack();
    expect(heavy.system.tryAddLootPartial('ammo_12g', 10)).toEqual({
      absorbed: 0,
      remaining: 10,
      reason: 'overweight',
    });
    expect(heavy.system.getBackpack()).toEqual(heavyBefore);

    // no_backpack: sem mochila e sem cinto.
    const none = makeSystem(
      pouchSave({ equipment: { backpack: null, belt: null }, weapons: [null, null] }),
      { nextInstanceId },
    );
    expect(none.system.tryAddLootPartial('ammo_12g', 10)).toEqual({
      absorbed: 0,
      remaining: 10,
      reason: 'no_backpack',
    });
    expect(none.system.getBeltGrid()).toBeNull();
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('commita somente múltiplas pilhas absorvidas quando a grade limita', () => {
    // 8 cartões deixam apenas 1 célula livre: 100× ammo_12g cabe em 1 pilha
    // (40) e o resto falha por espaço; só 1 stack/ID deve existir.
    const nextInstanceId = vi.fn(() => 'only-stack');
    const { system } = makeSystem(
      pouchSave({
        backpackItems: gridItems('key', 'item_keycard', 8),
        weapons: [null, null],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLootPartial('ammo_12g', 100)).toEqual({
      absorbed: 40,
      remaining: 60,
      reason: 'no_space',
    });
    const stacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(stacks).toHaveLength(1);
    expect(stacks[0]?.instance.quantity).toBe(40);
    expect(stacks[0]?.instance.instanceId).toBe('only-stack');
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
  });
});

/* -------------------------------------------------------------------------- */
/* IDs transacionais                                                          */
/* -------------------------------------------------------------------------- */

describe('P5.4/BUG #1 — usedIds/nextId transacionais', () => {
  it('coletas rejeitadas não consomem nextId; próxima coleta usa o ID esperado', () => {
    const { system } = makeSystem(
      pouchSave({
        backpackItems: gridItems('key', 'item_keycard', 9),
      }),
    );

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.tryAddLoot('ammo_12g', 1000)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.tryAddLootPartial('ammo_12g', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space',
    });
    expect(system.getBackpack().items.every((gridEntry) => !gridEntry.instance.instanceId.startsWith('inv-'))).toBe(true);

    expect(system.discardItem('backpack', 'key-0')).toBe(true);
    expect(system.tryAddLoot('mod_optic', 1)).toEqual({ ok: true });
    const first = entriesOf(system.getBackpack(), 'mod_optic');
    expect(first).toHaveLength(1);
    expect(first[0]?.instance.instanceId).toBe('inv-0001');

    // Rejeição intermediária não pula a sequência (libera outra célula antes).
    expect(system.discardItem('backpack', 'key-1')).toBe(true);
    expect(system.tryAddLoot('mod_optic', 1000)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.tryAddLoot('mod_optic', 1)).toEqual({ ok: true });
    const second = entriesOf(system.getBackpack(), 'mod_optic');
    expect(second).toHaveLength(2);
    expect(second[1]?.instance.instanceId).toBe('inv-0002');
  });

  it('idFactory custom só é consumido em commits efetivados', () => {
    let sequence = 0;
    const nextInstanceId = vi.fn(() => {
      sequence += 1;
      return `gen-${sequence}`;
    });
    const { system } = makeSystem(
      pouchSave({
        backpackItems: [
          ...gridItems('key', 'item_keycard', 8),
          // 3×3 com 8 cartões: a célula (2,2) está livre.
        ],
      }),
      { nextInstanceId },
    );

    // addItem falha para Medkit Tático 2×1 (só há 1 célula livre): sem ID.
    expect(system.tryAddLoot('item_medkit_large', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.tryAddLoot('ammo_12g', 100000)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(nextInstanceId).not.toHaveBeenCalled();

    expect(system.tryAddLoot('mod_optic', 1)).toEqual({ ok: true });
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
    expect(entriesOf(system.getBackpack(), 'mod_optic')[0]?.instance.instanceId).toBe(
      'gen-1',
    );

    // Grade agora cheia: nova falha não consome o factory.
    expect(system.tryAddLoot('mod_optic', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.tryAddLootPartial('mod_optic', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space',
    });
    expect(nextInstanceId).toHaveBeenCalledTimes(1);
  });

  it('idFactory custom avança em sequência apenas em coletas bem-sucedidas', () => {
    let sequence = 0;
    const nextInstanceId = vi.fn(() => {
      sequence += 1;
      return `gen-${sequence}`;
    });
    const { system } = makeSystem(pouchSave(), { nextInstanceId });

    expect(system.tryAddLoot('ammo_12g', 100000)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(nextInstanceId).not.toHaveBeenCalled();

    expect(system.tryAddLoot('mod_optic', 1)).toEqual({ ok: true });
    expect(system.tryAddLoot('ammo_12g', 100000)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.tryAddLoot('mod_optic', 1)).toEqual({ ok: true });

    expect(
      entriesOf(system.getBackpack(), 'mod_optic').map(
        (gridEntry) => gridEntry.instance.instanceId,
      ),
    ).toEqual(['gen-1', 'gen-2']);
    expect(nextInstanceId).toHaveBeenCalledTimes(2);
  });

  it('swapBackpackGrid rejeitado não vaza nextId/usedIds em remap de colisão', () => {
    const { system } = makeSystem(
      pouchSave({
        stashItems: [entry('shared-id', 'item_keycard', 0, 0)],
        equipment: { armor: item('eq-heavy', 'equip_body_armor_heavy') },
        weapons: [null, null],
      }),
    );
    const next: InventoryGrid = {
      width: BACKPACK_GRID_POUCH.w,
      height: BACKPACK_GRID_POUCH.h,
      items: [
        entry('shared-id', 'ammo_40mm', 0, 0, 10),
        entry('next-1', 'ammo_40mm', 1, 0, 10),
        entry('next-2', 'ammo_40mm', 2, 0, 10),
        entry('next-3', 'ammo_40mm', 0, 1, 10),
        entry('next-4', 'ammo_40mm', 1, 1, 10),
      ],
    };

    // 5 pilhas de 40mm (17,5 kg) + armadura 9 + pochete 0,25 = 26,75 > 21,6: rejeitado.
    expect(system.swapBackpackGrid(next)).toBe(false);
    expect(system.getBackpack().items).toEqual([]);
    expect(
      system.getStash().items.find((gridEntry) => gridEntry.instance.instanceId === 'shared-id')
        ?.instance.defId,
    ).toBe('item_keycard');

    expect(system.tryAddLoot('loot_scrap', 1)).toEqual({ ok: true });
    expect(
      entriesOf(system.getBackpack(), 'loot_scrap')[0]?.instance.instanceId,
    ).toBe('inv-0001');
  });
});

/* -------------------------------------------------------------------------- */
/* Auto-equip de arma no chão                                                 */
/* -------------------------------------------------------------------------- */

describe('P5.4/BUG #1 — auto-equip de arma no chão', () => {
  it('tryAddLoot equipa arma 4×2 no primeiro slot livre, preserva activeIndex e persiste', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(pouchSave(), { sink });

    expect(system.tryAddLoot('weapon_shotgun', 1)).toEqual({ ok: true });
    const slots = system.getWeaponSlots();
    expect(slots[0]?.defId).toBe('weapon_pistol');
    expect(slots[1]?.defId).toBe('weapon_shotgun');
    expect(slots[1]?.quantity).toBe(1);
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(entriesOf(system.getBackpack(), 'weapon_shotgun')).toEqual([]);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(saved?.loadout.weapons[1]?.defId).toBe('weapon_shotgun');
    expect(saved?.loadout.activeIndex).toBe(0);
  });

  it('tryAddLootPartial equipa arma 5×2 e ativa o slot quando desarmado', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(
      pouchSave({ weapons: [null, null], activeIndex: 0 }),
      { sink },
    );

    expect(system.tryAddLootPartial('weapon_sniper', 1)).toEqual({
      absorbed: 1,
      remaining: 0,
      reason: null,
    });
    const slots = system.getWeaponSlots();
    expect(slots[0]?.defId).toBe('weapon_sniper');
    expect(slots[1]).toBeNull();
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_sniper');
    expect(entriesOf(system.getBackpack(), 'weapon_sniper')).toEqual([]);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.weapons[0]?.defId).toBe('weapon_sniper');
    expect(saved?.loadout.activeIndex).toBe(0);
  });

  it('arma que cabe na Pochete continua indo para a mochila sem auto-equipar', () => {
    const { system } = makeSystem(
      pouchSave({ weapons: [null, null], activeIndex: 0 }),
    );

    expect(system.tryAddLoot('weapon_pistol', 1)).toEqual({ ok: true });
    expect(countInGrid(system.getBackpack(), 'weapon_pistol')).toBe(1);
    expect(system.getWeaponSlots()).toEqual([null, null]);
  });

  it('sem slot livre: falha sem mutar slots/grades nem consumir ID', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        weapons: [
          item('eq-pistol', 'weapon_pistol'),
          item('eq-smg', 'weapon_smg'),
        ],
        activeIndex: 1,
      }),
      { sink, nextInstanceId },
    );
    const slotsBefore = system.getWeaponSlots();
    const backpackBefore = system.getBackpack();

    expect(system.tryAddLoot('weapon_shotgun', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.tryAddLootPartial('weapon_shotgun', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space',
    });
    expect(system.getWeaponSlots()).toEqual(slotsBefore);
    expect(system.getActiveWeaponSlot()).toBe(1);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(nextInstanceId).not.toHaveBeenCalled();
  });

  it('recusa por peso excessivo mesmo com slot livre, sem mutar nada', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      pouchSave({
        equipment: { armor: item('eq-heavy', 'equip_body_armor_heavy') },
        weapons: [item('eq-pistol', 'weapon_pistol'), null],
        activeIndex: 0,
        backpackItems: [
          entry('ammo40-0', 'ammo_40mm', 0, 0, 10),
          entry('ammo40-1', 'ammo_40mm', 1, 0, 10),
          entry('ammo40-2', 'ammo_40mm', 2, 0, 10),
        ],
      }),
      { sink, nextInstanceId },
    );
    const slotsBefore = system.getWeaponSlots();
    const backpackBefore = system.getBackpack();

    // Peso atual 19,75 kg (armadura 9 + pochete 0,25 + pistola 1,2 + 3×40mm 10,5)
    // + Shotgun 4,4 = 24,15 > teto 21,6.
    expect(system.tryAddLoot('weapon_shotgun', 1)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.tryAddLootPartial('weapon_shotgun', 1)).toEqual({
      absorbed: 0,
      remaining: 1,
      reason: 'overweight',
    });
    expect(system.getWeaponSlots()).toEqual(slotsBefore);
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(nextInstanceId).not.toHaveBeenCalled();
  });
});

/* -------------------------------------------------------------------------- */
/* tryEquipWeaponFromLoot                                                     */
/* -------------------------------------------------------------------------- */

describe('P5.4/BUG #1 — tryEquipWeaponFromLoot', () => {
  it('clona arma preservando durabilidade/mods, força quantity 1, preserva activeIndex e persiste', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(pouchSave(), { sink });
    const source = item('loot-shotgun-1', 'weapon_shotgun', 3, {
      durability: 77,
      mods: {
        optic: item('loot-optic-1', 'mod_optic', 2),
      },
    });

    expect(system.tryEquipWeaponFromLoot(source)).toBe(true);
    const slots = system.getWeaponSlots();
    expect(slots[0]?.defId).toBe('weapon_pistol');
    const equipped = slots[1];
    expect(equipped).toBeDefined();
    expect(equipped).not.toBe(source);
    expect(equipped?.defId).toBe('weapon_shotgun');
    expect(equipped?.instanceId).toBe('loot-shotgun-1');
    expect(equipped?.quantity).toBe(1);
    expect(equipped?.durability).toBe(77);
    expect(equipped?.mods?.optic?.defId).toBe('mod_optic');
    expect(equipped?.mods?.optic?.instanceId).toBe('loot-optic-1');
    expect(equipped?.mods?.optic).not.toBe(source.mods?.optic);
    // Instância de entrada permanece intocada.
    expect(source.quantity).toBe(3);
    expect(source.mods?.optic?.quantity).toBe(2);
    expect(system.getActiveWeaponSlot()).toBe(0);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.weapons[1]?.defId).toBe('weapon_shotgun');
    expect(saved?.loadout.weapons[1]?.durability).toBe(77);
    expect(saved?.loadout.weapons[1]?.mods?.optic?.defId).toBe('mod_optic');
    expect(saved?.loadout.activeIndex).toBe(0);
  });

  it('ativa o slot quando estava desarmado', () => {
    const { system } = makeSystem(
      pouchSave({ weapons: [null, null], activeIndex: 0 }),
    );

    expect(system.tryEquipWeaponFromLoot(item('loot-pistol', 'weapon_pistol'))).toBe(
      true,
    );
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.getActiveWeaponSlot()).toBe(0);
  });

  it('remapeia IDs colidentes (arma e mod) via idFactory preservando os originais', () => {
    let sequence = 0;
    const nextInstanceId = vi.fn(() => {
      sequence += 1;
      return `gen-${sequence}`;
    });
    const { system } = makeSystem(
      pouchSave({
        stashItems: [
          entry('shared-weapon-id', 'item_keycard', 0, 0),
          entry('shared-mod-id', 'item_keycard', 1, 0),
        ],
      }),
      { nextInstanceId },
    );
    const source = item('shared-weapon-id', 'weapon_shotgun', 1, {
      mods: { optic: item('shared-mod-id', 'mod_optic', 1) },
    });

    expect(system.tryEquipWeaponFromLoot(source)).toBe(true);
    const equipped = system.getWeaponSlots()[1];
    expect(equipped?.instanceId).toBe('gen-1');
    expect(equipped?.mods?.optic?.instanceId).toBe('gen-2');
    expect(equipped?.mods?.optic?.defId).toBe('mod_optic');
    expect(nextInstanceId).toHaveBeenCalledTimes(2);

    const stash = system.getStash();
    expect(
      stash.items.find((gridEntry) => gridEntry.instance.instanceId === 'shared-weapon-id')
        ?.instance.defId,
    ).toBe('item_keycard');
    expect(
      stash.items.find((gridEntry) => gridEntry.instance.instanceId === 'shared-mod-id')
        ?.instance.defId,
    ).toBe('item_keycard');
  });

  it('falha sem mutação/usedIds em não-arma, sem slot livre ou overpeso', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const nextInstanceId = vi.fn(() => 'unused');

    const freeSlot = makeSystem(pouchSave(), { sink, nextInstanceId });
    expect(
      freeSlot.system.tryEquipWeaponFromLoot(item('not-a-weapon', 'loot_scrap')),
    ).toBe(false);
    expect(freeSlot.system.getWeaponSlots()[1]).toBeNull();
    expect(nextInstanceId).not.toHaveBeenCalled();

    // Sem slot livre (ambos ocupados) e com arma válida.
    const fullSlots = makeSystem(
      pouchSave({
        weapons: [
          item('eq-pistol', 'weapon_pistol'),
          item('eq-smg', 'weapon_smg'),
        ],
        activeIndex: 0,
      }),
      { sink, nextInstanceId },
    );
    const fullBefore = fullSlots.system.getWeaponSlots();
    expect(
      fullSlots.system.tryEquipWeaponFromLoot(item('loot-shotgun', 'weapon_shotgun')),
    ).toBe(false);
    expect(fullSlots.system.getWeaponSlots()).toEqual(fullBefore);
    expect(nextInstanceId).not.toHaveBeenCalled();

    // Overpeso: slot livre, mas 19,75 + 4,4 > 21,6 kg.
    const heavy = makeSystem(
      pouchSave({
        equipment: { armor: item('eq-heavy', 'equip_body_armor_heavy') },
        weapons: [item('eq-pistol', 'weapon_pistol'), null],
        activeIndex: 0,
        backpackItems: [
          entry('ammo40-0', 'ammo_40mm', 0, 0, 10),
          entry('ammo40-1', 'ammo_40mm', 1, 0, 10),
          entry('ammo40-2', 'ammo_40mm', 2, 0, 10),
        ],
      }),
      { sink, nextInstanceId },
    );
    const heavySlots = heavy.system.getWeaponSlots();
    expect(
      heavy.system.tryEquipWeaponFromLoot(item('loot-shotgun', 'weapon_shotgun')),
    ).toBe(false);
    expect(heavy.system.getWeaponSlots()).toEqual(heavySlots);
    expect(heavy.system.getWeaponSlots()[1]).toBeNull();
    expect(nextInstanceId).not.toHaveBeenCalled();
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
  });
});
