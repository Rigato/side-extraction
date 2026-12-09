/**
 * v0.3.2 (WP1) — equipamento vestível (armadura/cinto/mochila), cinto como
 * terceira grade, peso carregado e morte E4.
 *
 * Cobre `cmd:equipEquipment`/`cmd:unequipEquipment`, a grade 3×1 do cinto
 * (somente 1×1), `moveItem` com 'belt', o writer v4 (equipment/backpack/belt
 * reais) e os métodos públicos consumidos pelo WP2
 * (`getBackpackGrid`/`swapBackpackGrid`). Sem Phaser: fake bus + SaveSink.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { BACKPACK_GRID, STASH_GRID } from '../src/shared/items';
import type {
  GridItem,
  InventoryGrid,
  ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
  type SaveV4,
  type SerializedEquipment,
} from '../src/shared/persistence';

const FIXED_NOW = (): Date => new Date('2026-12-10T09:00:00.000Z');

function item(instanceId: string, defId: string, quantity = 1): ItemInstance {
  return { instanceId, defId, quantity };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function baseSave(): SaveV4 {
  return createDefaultSave({ now: FIXED_NOW });
}

function saveWith(overrides: Partial<SaveData> = {}): SaveData {
  return { ...baseSave(), ...overrides };
}

/** Save com cinto EQUIPADO (grade 3×1 opcional) e equipamento ajustável. */
function saveWithBelt(options: {
  beltItems?: GridItem[];
  stashItems?: GridItem[];
  backpackItems?: GridItem[];
  equipment?: Partial<SerializedEquipment>;
} = {}): SaveData {
  const base = baseSave();
  return {
    ...base,
    stash: options.stashItems
      ? grid(STASH_GRID.w, STASH_GRID.h, options.stashItems)
      : base.stash,
    backpack: options.backpackItems
      ? grid(BACKPACK_GRID.w, BACKPACK_GRID.h, options.backpackItems)
      : base.backpack,
    belt: grid(3, 1, options.beltItems ?? []),
    loadout: {
      ...base.loadout,
      equipment: {
        ...base.loadout.equipment,
        belt: item('equip-belt-equipped', 'equip_belt_basic'),
        ...options.equipment,
      },
    },
  };
}

function makeSystem(
  initialSave: SaveData = saveWith(),
  sink: SaveSink | null = null,
): { system: InventorySystem; bus: GameBus } {
  const bus = new GameBus();
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink: sink,
    now: FIXED_NOW,
  });
  return { system, bus };
}

function findEntry(source: InventoryGrid, defId: string): GridItem | undefined {
  return source.items.find((entry) => entry.instance.defId === defId);
}

function idOf(source: InventoryGrid, defId: string): string {
  const entry = findEntry(source, defId);
  if (!entry) {
    throw new Error(`Item ausente: ${defId}`);
  }
  return entry.instance.instanceId;
}

function countInGrid(source: InventoryGrid, defId: string): number {
  return source.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function captureToasts(bus: GameBus): ToastPayload[] {
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });
  return toasts;
}

/* -------------------------------------------------------------------------- */
/* Equipar / desequipar                                                      */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — equipar armadura/cinto/mochila (E3)', () => {
  it('equipa a armadura da stash e publica/salva o equipamento real', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(saveWith(), sink);
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    const weightBefore = system.getCarriedWeightKg();

    expect(system.equipEquipment(armorId, 'armor')).toBe(true);

    expect(system.getEquipment().armor?.instanceId).toBe(armorId);
    expect(findEntry(system.getStash(), 'equip_body_armor_basic')).toBeUndefined();
    expect(system.getInventoryUiState().loadout.equipment?.armor?.defId).toBe(
      'equip_body_armor_basic',
    );
    // Armadura equipada não conta no peso carregado.
    expect(system.getCarriedWeightKg()).toBeCloseTo(weightBefore, 6);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.equipment?.armor?.instanceId).toBe(armorId);
    expect(saved?.loadout.equipment?.backpack?.defId).toBe('equip_backpack_basic');
  });

  it('equipa da mochila e reduz o peso carregado', () => {
    const { system } = makeSystem();
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    expect(system.moveItem('stash', 'backpack', armorId)).toBe(true);
    expect(system.getCarriedWeightKg()).toBeCloseTo(6, 6);

    expect(system.equipEquipment(armorId, 'armor')).toBe(true);

    expect(system.getEquipment().armor?.instanceId).toBe(armorId);
    expect(findEntry(system.getBackpack(), 'equip_body_armor_basic')).toBeUndefined();
    expect(system.getCarriedWeightKg()).toBeCloseTo(2, 6);
  });

  it('recusa slot incompatível e item que não é equipamento sem mutação', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    const scrapId = idOf(system.getStash(), 'loot_scrap');

    expect(system.equipEquipment(armorId, 'belt')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('error');
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(findEntry(system.getStash(), 'equip_body_armor_basic')).toBeDefined();

    expect(system.equipEquipment(scrapId, 'armor')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('error');
    expect(system.getEquipment().armor).toBeNull();
  });

  it('recusa equipar puxando da stash travada (toast de stash)', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    system.setStashAvailable(false);

    expect(system.equipEquipment(armorId, 'armor')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Stash indisponível durante a incursão.',
    });
    expect(system.getEquipment().armor).toBeNull();
  });

  it('troca a armadura devolvendo a anterior para a mochila', () => {
    const armorA = item('armor-a', 'equip_body_armor_basic');
    const armorB = item('armor-b', 'equip_body_armor_basic');
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: armorA, x: 0, y: 0 },
          { instance: armorB, x: 2, y: 0 },
        ]),
      }),
    );

    expect(system.equipEquipment('armor-a', 'armor')).toBe(true);
    expect(system.equipEquipment('armor-b', 'armor')).toBe(true);

    expect(system.getEquipment().armor?.instanceId).toBe('armor-b');
    expect(findEntry(system.getStash(), 'equip_body_armor_basic')).toBeUndefined();
    const returned = system
      .getBackpack()
      .items.find((entry) => entry.instance.instanceId === 'armor-a');
    expect(returned).toBeDefined();
  });

  it('recusa a troca atomicamente quando a mochila não comporta o item substituído', () => {
    const armorA = item('armor-a', 'equip_body_armor_basic');
    const armorB = item('armor-b', 'equip_body_armor_basic');
    const fullBackpack: GridItem[] = [];
    let index = 0;
    for (let y = 0; y < BACKPACK_GRID.h; y += 1) {
      for (let x = 0; x < BACKPACK_GRID.w; x += 1) {
        index += 1;
        fullBackpack.push({
          instance: item(`full-${index}`, 'loot_scrap'),
          x,
          y,
        });
      }
    }

    const { system, bus } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: armorA, x: 0, y: 0 },
          { instance: armorB, x: 2, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, fullBackpack),
      }),
    );
    const toasts = captureToasts(bus);
    const backpackBefore = system.getBackpack().items.length;

    expect(system.equipEquipment('armor-a', 'armor')).toBe(true);
    expect(system.equipEquipment('armor-b', 'armor')).toBe(false);

    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getEquipment().armor?.instanceId).toBe('armor-a');
    expect(findEntry(system.getStash(), 'equip_body_armor_basic')?.instance.instanceId).toBe(
      'armor-b',
    );
    expect(system.getBackpack().items).toHaveLength(backpackBefore);
  });

  it('equipar mochila preserva o conteúdo e devolve a mochila anterior à grade', () => {
    const newBackpack = item('bag-new', 'equip_backpack_basic');
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: newBackpack, x: 0, y: 0 },
        ]),
      }),
    );
    const scrapId = idOf(system.getBackpack(), 'loot_scrap');
    const previousBackpackId = system.getEquipment().backpack?.instanceId;
    if (!previousBackpackId) {
      throw new Error('Mochila padrão não equipada');
    }

    expect(system.equipEquipment('bag-new', 'backpack')).toBe(true);

    expect(system.getEquipment().backpack?.instanceId).toBe('bag-new');
    // Conteúdo preservado e mochila anterior guardada na grade.
    expect(
      system.getBackpack().items.some((entry) => entry.instance.instanceId === scrapId),
    ).toBe(true);
    expect(
      system
        .getBackpack()
        .items.some((entry) => entry.instance.instanceId === previousBackpackId),
    ).toBe(true);
    expect(findEntry(system.getStash(), 'equip_backpack_basic')).toBeUndefined();
  });

  it('recusa equipar outra mochila quando o item substituído não cabe', () => {
    const newBackpack = item('bag-new', 'equip_backpack_basic');
    const fullBackpack: GridItem[] = [];
    let index = 0;
    for (let y = 0; y < BACKPACK_GRID.h; y += 1) {
      for (let x = 0; x < BACKPACK_GRID.w; x += 1) {
        index += 1;
        fullBackpack.push({
          instance: item(`full-${index}`, 'loot_scrap'),
          x,
          y,
        });
      }
    }

    const { system, bus } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: newBackpack, x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, fullBackpack),
      }),
    );
    const toasts = captureToasts(bus);

    expect(system.equipEquipment('bag-new', 'backpack')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getEquipment().backpack?.instanceId).not.toBe('bag-new');
    expect(findEntry(system.getStash(), 'equip_backpack_basic')).toBeDefined();
    expect(system.getBackpack().items).toHaveLength(48);
  });

  it('desequipar mochila com conteúdo é recusado; vazia vai para a STASH (nunca para a grade oculta)', () => {
    const { system, bus } = makeSystem(
      saveWith({ backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h) }),
    );
    const toasts = captureToasts(bus);
    expect(system.addLoot('loot_scrap', 1)).toBe(true);

    expect(system.unequipEquipment('backpack')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Esvazie a mochila antes de desequipar.',
    });
    expect(system.getEquipment().backpack).not.toBeNull();

    const scrapId = idOf(system.getBackpack(), 'loot_scrap');
    expect(system.discardItem('backpack', scrapId)).toBe(true);

    expect(system.unequipEquipment('backpack')).toBe(true);
    expect(system.getEquipment().backpack).toBeNull();
    // F1: o item NUNCA fica na grade da mochila desequipada (invisível na UI).
    expect(findEntry(system.getStash(), 'equip_backpack_basic')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'equip_backpack_basic')).toBeUndefined();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getInventoryUiState().loadout.equipment?.backpack).toBeNull();
  });

  it('recusa desequipar a mochila na incursão (stash travada) sem mutação', () => {
    const { system, bus } = makeSystem(
      saveWith({ backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h) }),
    );
    const toasts = captureToasts(bus);
    system.setStashAvailable(false);

    expect(system.unequipEquipment('backpack')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message:
        'Só é possível desequipar a mochila no abrigo (stash indisponível durante a incursão).',
    });
    expect(system.getEquipment().backpack).not.toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('armadura sem mochila equipada e stash travada: recusa sem escrever em grade oculta', () => {
    const equippedArmor = item('armor-equipped', 'equip_body_armor_basic');
    const { system, bus } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: { armor: equippedArmor, belt: null, backpack: null },
        },
      }),
    );
    const toasts = captureToasts(bus);
    system.setStashAvailable(false);

    expect(system.unequipEquipment('armor')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message:
        'Sem espaço para guardar: mochila indisponível e stash bloqueada durante a incursão.',
    });
    expect(system.getEquipment().armor?.instanceId).toBe('armor-equipped');
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('armadura sem mochila equipada e stash disponível: vai para a stash', () => {
    const equippedArmor = item('armor-equipped', 'equip_body_armor_basic');
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: { armor: equippedArmor, belt: null, backpack: null },
        },
      }),
    );

    expect(system.unequipEquipment('armor')).toBe(true);

    expect(system.getEquipment().armor).toBeNull();
    expect(
      findEntry(system.getStash(), 'equip_body_armor_basic')?.instance.instanceId,
    ).toBe('armor-equipped');
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('cinto sem mochila equipada e stash disponível: cinto vai para a stash', () => {
    const equippedBelt = item('belt-equipped', 'equip_belt_basic');
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        belt: grid(3, 1),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: { armor: null, belt: equippedBelt, backpack: null },
        },
      }),
    );

    expect(system.unequipEquipment('belt')).toBe(true);

    expect(system.getBeltGrid()).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(
      findEntry(system.getStash(), 'equip_belt_basic')?.instance.instanceId,
    ).toBe('belt-equipped');
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('executa cmd:equipEquipment e cmd:unequipEquipment pelo GameBus', () => {
    const { system, bus } = makeSystem(
      saveWith({ backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h) }),
    );
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');

    bus.emit('cmd:equipEquipment', { instanceId: armorId, slot: 'armor' });
    expect(system.getEquipment().armor?.instanceId).toBe(armorId);

    bus.emit('cmd:unequipEquipment', { slot: 'armor' });
    expect(system.getEquipment().armor).toBeNull();
    expect(findEntry(system.getBackpack(), 'equip_body_armor_basic')).toBeDefined();
  });
});

/* -------------------------------------------------------------------------- */
/* Cinto (3ª grade)                                                          */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — cinto vestível (3ª grade)', () => {
  it('equipar o cinto cria a grade 3×1 e publica belt na UI', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(saveWith(), sink);
    const beltId = idOf(system.getStash(), 'equip_belt_basic');

    expect(system.equipEquipment(beltId, 'belt')).toBe(true);

    const beltGrid = system.getBeltGrid();
    expect(beltGrid).not.toBeNull();
    expect(beltGrid?.width).toBe(3);
    expect(beltGrid?.height).toBe(1);
    expect(beltGrid?.items).toHaveLength(0);
    expect(system.getEquipment().belt?.instanceId).toBe(beltId);

    const ui = bus.getInventory();
    expect(ui?.belt?.slots).toBe(3);
    expect(ui?.belt?.grid.width).toBe(3);
    expect(ui?.loadout.equipment?.belt?.instanceId).toBe(beltId);

    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.belt).toEqual({ width: 3, height: 1, items: [] });
  });

  it('sem cinto equipado a UI publica belt null e move envolve recusa', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    expect(bus.getInventory()?.belt).toBeNull();
    expect(system.getBeltGrid()).toBeNull();

    const scrapId = idOf(system.getBackpack(), 'loot_scrap');
    expect(system.moveItem('backpack', 'belt', scrapId)).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Nenhum cinto equipado.',
    });
  });

  it('move 1×1 da mochila para o cinto, reordena e aceita swap dentro do cinto', () => {
    const { system } = makeSystem(
      saveWithBelt({
        backpackItems: [
          { instance: item('scrap-a', 'loot_scrap'), x: 0, y: 0 },
          { instance: item('scrap-b', 'loot_scrap'), x: 1, y: 0 },
        ],
      }),
    );

    expect(system.moveItem('backpack', 'belt', 'scrap-a', 0, 0)).toBe(true);
    expect(system.moveItem('backpack', 'belt', 'scrap-b')).toBe(true);
    const belt = system.getBeltGrid();
    expect(belt?.items).toHaveLength(2);

    // Swap dentro do cinto (célula ocupada pelo outro item).
    expect(system.moveItem('belt', 'belt', 'scrap-a', 1, 0)).toBe(true);
    const after = system.getBeltGrid();
    expect(
      after?.items.find((entry) => entry.instance.instanceId === 'scrap-a'),
    ).toMatchObject({ x: 1, y: 0 });
    expect(
      after?.items.find((entry) => entry.instance.instanceId === 'scrap-b'),
    ).toMatchObject({ x: 0, y: 0 });
  });

  it('executa cmd:moveItem com belt pelo GameBus (guard temporário do WP0 removido)', () => {
    const { system, bus } = makeSystem(
      saveWithBelt({
        backpackItems: [{ instance: item('scrap-a', 'loot_scrap'), x: 0, y: 0 }],
      }),
    );

    bus.emit('cmd:moveItem', {
      from: 'backpack',
      to: 'belt',
      instanceId: 'scrap-a',
    });

    expect(system.getBeltGrid()?.items).toHaveLength(1);
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('recusa item 2×1 no cinto sem mutar e permite tirar 1×1 do cinto', () => {
    const { system, bus } = makeSystem(
      saveWithBelt({
        backpackItems: [
          { instance: item('medkit', 'item_medkit'), x: 0, y: 0 },
          { instance: item('scrap-a', 'loot_scrap'), x: 1, y: 0 },
        ],
        beltItems: [{ instance: item('belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 }],
      }),
    );
    const toasts = captureToasts(bus);

    expect(system.moveItem('backpack', 'belt', 'medkit')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'O cinto só aceita itens 1×1.',
    });
    expect(system.getBeltGrid()?.items).toHaveLength(1);

    expect(system.moveItem('belt', 'backpack', 'belt-ammo')).toBe(true);
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(12);
  });

  it('soma o conteúdo do cinto no peso carregado e no summary', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
      }),
    );
    const weight = system.getCarriedWeightKg();
    expect(weight).toBeCloseTo(system.getBackpackWeightKg() + 0.5, 6);

    const summary = system.getInventorySummary();
    expect(summary.weightKg).toBeCloseTo(weight, 6);
    expect(summary.totalSlots).toBe(51);
    expect(summary.itemCount).toBe(system.getBackpack().items.length + 1);
    expect(system.getInventoryUiState().weight.kg).toBeCloseTo(weight, 6);
  });

  it('stash → cinto respeita a stash travada e o teto de peso', () => {
    const { system, bus } = makeSystem(
      saveWithBelt({
        stashItems: [{ instance: item('stash-scrap', 'loot_scrap'), x: 0, y: 0 }],
        backpackItems: [],
      }),
    );
    const toasts = captureToasts(bus);

    system.setStashAvailable(false);
    expect(system.moveItem('stash', 'belt', 'stash-scrap')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Stash indisponível durante a incursão.',
    });

    system.setStashAvailable(true);
    // 48 kg exatos na mochila + 0,5 kg da sucata no cinto passa do teto.
    expect(system.addLoot('ammo_12g', 1200)).toBe(true);
    expect(system.moveItem('stash', 'belt', 'stash-scrap')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(findEntry(system.getStash(), 'loot_scrap')).toBeDefined();
  });

  it('descarta a pilha inteira do cinto (cmd:discardItem from belt)', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-ammo', 'ammo_9mm', 37), x: 0, y: 0 }],
      }),
      sink,
    );
    const toasts = captureToasts(bus);

    bus.emit('cmd:discardItem', { from: 'belt', instanceId: 'belt-ammo' });

    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descartado: Munição 9mm ×37.',
    });
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].belt?.items).toHaveLength(0);
  });

  it('round-trip: createSaveData grava cinto real e o boot recarrega o conteúdo', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-ammo', 'ammo_9mm', 12), x: 1, y: 0 }],
      }),
    );

    const save = system.createSaveData();
    expect(save.belt?.width).toBe(3);
    expect(save.belt?.items).toHaveLength(1);
    expect(save.loadout.equipment?.belt?.defId).toBe('equip_belt_basic');

    const restored = new InventorySystem({ initialSave: save, now: FIXED_NOW });
    const belt = restored.getBeltGrid();
    expect(belt?.items).toHaveLength(1);
    expect(belt?.items[0]?.instance.instanceId).toBe('belt-ammo');
    expect(restored.getEquipment().belt?.defId).toBe('equip_belt_basic');
  });

  it('sem cinto equipado o writer grava grade vazia 3×1 (nunca omite)', () => {
    const { system } = makeSystem();
    const save = system.createSaveData();

    expect(save.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(save.loadout.equipment?.belt).toBeNull();
  });

  it('desequipar o cinto com conteúdo é recusado; vazio libera a grade', () => {
    const { system, bus } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
      }),
    );
    const toasts = captureToasts(bus);

    expect(system.unequipEquipment('belt')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Esvazie o cinto antes de desequipar.',
    });
    expect(system.getBeltGrid()).not.toBeNull();

    expect(system.discardItem('belt', 'belt-scrap')).toBe(true);
    expect(system.unequipEquipment('belt')).toBe(true);
    expect(system.getBeltGrid()).toBeNull();
    expect(system.getInventoryUiState().belt).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(findEntry(system.getBackpack(), 'equip_belt_basic')).toBeDefined();
  });

  it('trocar por outro cinto preserva o conteúdo e devolve o anterior à mochila', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
        stashItems: [{ instance: item('belt-new', 'equip_belt_basic'), x: 0, y: 0 }],
      }),
    );
    const previousBeltId = system.getEquipment().belt?.instanceId;

    expect(system.equipEquipment('belt-new', 'belt')).toBe(true);

    expect(system.getEquipment().belt?.instanceId).toBe('belt-new');
    expect(
      system.getBeltGrid()?.items.some((entry) => entry.instance.instanceId === 'belt-scrap'),
    ).toBe(true);
    expect(
      system
        .getBackpack()
        .items.some((entry) => entry.instance.instanceId === previousBeltId),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* Morte E4                                                                   */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — morte E4', () => {
  it('mantém equipamentos, restaura o kit e ESVAZIA o cinto (publica + salva)', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
      }),
      sink,
    );
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    expect(system.equipEquipment(armorId, 'armor')).toBe(true);
    const scheduleCalls = vi.mocked(sink.schedule).mock.calls.length;

    system.handleDeath();

    expect(system.getEquipment().armor?.instanceId).toBe(armorId);
    expect(system.getEquipment().belt?.defId).toBe('equip_belt_basic');
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_basic');
    expect(system.getBeltGrid()).not.toBeNull();
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(system.getBackpack().items).toHaveLength(3);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(60);

    expect(vi.mocked(sink.schedule).mock.calls.length).toBe(scheduleCalls + 1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].belt?.items).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Contrato WP2: getBackpackGrid / swapBackpackGrid                           */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — contrato WP2 (grade da mochila)', () => {
  it('getBackpackGrid devolve cópia (mutar não altera o estado interno)', () => {
    const { system } = makeSystem();
    const returned = system.getBackpackGrid();

    returned.items.push({ instance: item('ghost', 'loot_scrap'), x: 7, y: 5 });

    expect(
      system.getBackpackGrid().items.some((entry) => entry.instance.instanceId === 'ghost'),
    ).toBe(false);
  });

  it('swapBackpackGrid aplica, publica e agenda o save', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(
      saveWith({ backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h) }),
      sink,
    );
    const revisionBefore = bus.getInventory()?.revision ?? 0;
    const next = system.getBackpackGrid();
    next.items.push({ instance: item('moved', 'loot_scrap'), x: 3, y: 3 });

    expect(system.swapBackpackGrid(next)).toBe(true);

    expect(findEntry(system.getBackpack(), 'loot_scrap')?.instance.instanceId).toBe('moved');
    expect(bus.getInventory()?.revision).toBe(revisionBefore + 1);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].backpack?.items).toHaveLength(1);
  });

  it('swapBackpackGrid recusa dimensões erradas e sobreposição sem mutar', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          { instance: item('scrap-a', 'loot_scrap'), x: 0, y: 0 },
        ]),
      }),
    );
    const before = system.getBackpack();

    expect(
      system.swapBackpackGrid(grid(BACKPACK_GRID.w + 1, BACKPACK_GRID.h)),
    ).toBe(false);

    const overlapping = system.getBackpackGrid();
    overlapping.items.push({ instance: item('scrap-b', 'loot_scrap'), x: 0, y: 0 });
    expect(system.swapBackpackGrid(overlapping)).toBe(false);

    expect(system.getBackpack()).toEqual(before);
  });

  it('swapBackpackGrid recusa quando o peso com o cinto passa de 48 kg', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
        backpackItems: [],
      }),
    );
    const heavy = system.getBackpackGrid();
    // 30 pilhas de 40× 12g = 48 kg, +0,5 kg do cinto = acima do teto.
    for (let index = 0; index < 30; index += 1) {
      heavy.items.push({
        instance: item(`heavy-${index}`, 'ammo_12g', 40),
        x: index % 8,
        y: Math.floor(index / 8),
      });
    }

    expect(system.swapBackpackGrid(heavy)).toBe(false);
    expect(system.getBackpack().items).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* Leitura para a cena (WP5)                                                 */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — getters do equipamento', () => {
  it('getEquipment/getBeltGrid devolvem cópias seguras', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
      }),
    );

    const equipment = system.getEquipment();
    if (equipment.belt) {
      equipment.belt.instanceId = 'mutated';
    }
    const belt = system.getBeltGrid();
    belt?.items.splice(0, belt.items.length);

    expect(system.getEquipment().belt?.instanceId).toBe('equip-belt-equipped');
    expect(system.getBeltGrid()?.items).toHaveLength(1);
  });
});
