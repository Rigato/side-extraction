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
  parseSave,
  serializeSave,
  type SaveData,
  type SaveV4,
  type SerializedEquipment,
} from '../src/shared/persistence';
import {
  CONTAINER_DEFINITIONS,
  createContainerContent,
} from '../src/game/entities/Container';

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
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h, [
      { instance: item('base-stash-armor', 'equip_body_armor_basic'), x: 0, y: 0 },
      { instance: item('base-stash-belt', 'equip_belt_basic'), x: 2, y: 0 },
      { instance: item('base-stash-scrap', 'loot_scrap'), x: 4, y: 0 },
    ]),
    backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
      { instance: item('base-bag-medkit', 'item_medkit'), x: 0, y: 0 },
      { instance: item('base-bag-ammo', 'ammo_9mm', 60), x: 1, y: 0 },
      { instance: item('base-bag-scrap', 'loot_scrap'), x: 2, y: 0 },
    ]),
    loadout: {
      ...base.loadout,
      weapons: [
        { instanceId: 'base-weapon-smg', defId: 'weapon_smg', quantity: 1 },
        null,
      ],
      activeIndex: 0,
      equipment: {
        ...base.loadout.equipment,
        backpack: {
          instanceId: 'base-eq-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
    },
  };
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
    // P5.3: armadura equipada conta no peso carregado (estilo Tarkov).
    expect(system.getCarriedWeightKg()).toBeCloseTo(weightBefore + 4.0, 6);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.equipment?.armor?.instanceId).toBe(armorId);
    expect(saved?.loadout.equipment?.backpack?.defId).toBe('equip_backpack_basic');
  });

  it('equipa da mochila e mantém o peso carregado (armadura vestida conta)', () => {
    const { system } = makeSystem();
    const armorId = idOf(system.getStash(), 'equip_body_armor_basic');
    expect(system.moveItem('stash', 'backpack', armorId)).toBe(true);
    // P5.9: base 5,05 kg (SMG 2,6 + básica 0,65 + medkit 0,45 + ammo 0,9 + sucata 0,45)
    // + armadura básica 4,0 kg = 9,05 kg.
    expect(system.getCarriedWeightKg()).toBeCloseTo(9.05, 6);

    expect(system.equipEquipment(armorId, 'armor')).toBe(true);

    expect(system.getEquipment().armor?.instanceId).toBe(armorId);
    expect(findEntry(system.getBackpack(), 'equip_body_armor_basic')).toBeUndefined();
    expect(system.getCarriedWeightKg()).toBeCloseTo(9.05, 6);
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
        // Cartões 1×1 (0,1 kg): grade cheia sem estourar o teto de peso.
        fullBackpack.push({
          instance: item(`full-${index}`, 'item_keycard'),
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
          instance: item(`full-${index}`, 'item_keycard'),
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
      message: 'Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO.',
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

  it('na incursão, desequipar a mochila vazia larga-a no chão e mantém a capacidade base', () => {
    const { system, bus } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: item('eq-bag-raid', 'equip_backpack_basic'),
          },
        },
      }),
    );
    const toasts = captureToasts(bus);
    const dropped: ItemInstance[] = [];
    bus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
    system.setStashAvailable(false);

    expect(system.unequipEquipment('backpack')).toBe(true);

    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mochila largada no chão: Mochila Tática.',
    });
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getMaxCarryWeightKg()).toBe(14);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({
      instanceId: 'eq-bag-raid',
      defId: 'equip_backpack_basic',
      quantity: 1,
    });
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
          { instance: item('scrap-a', 'item_keycard'), x: 0, y: 0 },
          { instance: item('scrap-b', 'item_keycard'), x: 1, y: 0 },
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
          { instance: item('medkit-large', 'item_medkit_large'), x: 0, y: 0 },
          { instance: item('scrap-a', 'loot_scrap'), x: 2, y: 0 },
        ],
        beltItems: [{ instance: item('belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 }],
      }),
    );
    const toasts = captureToasts(bus);

    expect(system.moveItem('backpack', 'belt', 'medkit-large')).toBe(false);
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
    // Mochila 1,8 (kit medkit 0,45 + ammo 0,9 + sucata 0,45) + sucata do cinto 0,45
    // + cinto equipado 0,35 + SMG 2,6 + básica 0,65 = 5,85 kg.
    expect(weight).toBeCloseTo(5.85, 6);
    expect(weight).toBeCloseTo(system.getBackpackWeightKg() + 0.45 + 0.35 + 2.6 + 0.65, 6);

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
    // P5.5: teto 34,8 kg (básica 27 + cinto básico +2 = 29 nominal ×1,2).
    // Base 3,6 (SMG 2,6 + mochila 0,65 + cinto 0,35) + 520×0,06 = 34,8 kg;
    // + sucata 0,45 kg no cinto passa do teto.
    expect(system.getMaxCarryWeightKg()).toBe(29);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(34.8, 6);
    expect(system.addLoot('ammo_12g', 520)).toBe(true);
    expect(system.moveItem('stash', 'belt', 'stash-scrap')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(findEntry(system.getStash(), 'loot_scrap')).toBeDefined();
  });

  it('equipar/remover cinto soma bônus aditivo na capacidade e no teto', () => {
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('belt-equip', 'equip_belt_basic'), x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
        loadout: {
          ...baseSave().loadout,
          weapons: [
            { instanceId: 'base-weapon-smg', defId: 'weapon_smg', quantity: 1 },
            null,
          ],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: item('base-eq-backpack', 'equip_backpack_basic'),
          },
        },
      }),
    );

    // Sem cinto: base 14 + básica +13 = 27 nominal / 32,4 teto.
    expect(system.getMaxCarryWeightKg()).toBe(27);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(32.4, 6);
    expect(system.getEquipment().belt).toBeNull();

    // Equipar cinto básico (+2 kg, 0,35 kg próprio) eleva para 29 / 34,8.
    expect(system.equipEquipment('belt-equip', 'belt')).toBe(true);
    expect(system.getMaxCarryWeightKg()).toBe(29);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(34.8, 6);
    expect(system.getInventoryUiState().weight.maxKg).toBe(29);
  });

  it('desequipar cinto valida com capacidade reduzida sem o bônus dele', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [],
        backpackItems: [
          { instance: item('heavy-ammo', 'ammo_12g', 40), x: 0, y: 0 },
        ],
        stashItems: [],
      }),
    );
    // Adiciona mais 450× 12g (27 kg): base 3,6 + 2,4 + 27 = 33,0 kg.
    expect(system.addLoot('ammo_12g', 450)).toBe(true);
    expect(system.getCarriedWeightKg()).toBeCloseTo(33.0, 6);
    expect(system.getMaxCarryWeightKg()).toBe(29);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(34.8, 6);

    // Sem stash (incursão), o cinto só pode ir para a mochila. Sem o cinto o
    // teto cai para 32,4 kg; guardar o cinto (0,35 kg) mantém 33,0 kg > 32,4,
    // então o desequipar é recusado sem mutar.
    system.setStashAvailable(false);
    expect(system.unequipEquipment('belt')).toBe(false);
    expect(system.unequipEquipment('belt')).toBe(false);
    expect(system.getEquipment().belt?.defId).toBe('equip_belt_basic');
    expect(system.getCarriedWeightKg()).toBeCloseTo(33.0, 6);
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
  it('P5.10: perde mochila/cinto, danifica armadura sobrevivente e esvazia grades (publica + salva)', () => {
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

    // Seed 1: armadura sobrevive e sofre dano (105 → 84); SMG 240 → 141.
    const penalty = system.handleDeath(1);

    expect(system.getEquipment().armor?.instanceId).toBe(armorId);
    expect(system.getEquipment().armor?.durability).toBe(84);
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().backpack).toBeNull();
    expect(penalty.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
    ]);
    expect(penalty.damaged.map((entry) => entry.slot)).toEqual([
      'armor',
      'weapon0',
    ]);
    expect(system.getWeaponSlots()[0]?.durability).toBe(141);
    expect(system.getBeltGrid()).toEqual({ width: 3, height: 1, items: [] });
    expect(system.getBackpack()).toEqual({ width: 8, height: 6, items: [] });
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(0);
    expect(findEntry(system.getStash(), 'equip_body_armor_basic')).toBeUndefined();

    expect(vi.mocked(sink.schedule).mock.calls.length).toBe(scheduleCalls + 1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.belt?.items).toHaveLength(0);
    expect(saved?.backpack?.items).toEqual([]);
    expect(saved?.loadout.equipment?.backpack).toBeNull();
    expect(saved?.loadout.equipment?.belt).toBeNull();
    expect(saved?.loadout.equipment?.armor?.durability).toBe(84);
    expect(saved?.loadout.weapons[0]?.durability).toBe(141);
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

  it('swapBackpackGrid recusa quando o peso com o cinto passa do teto de 34,8 kg', () => {
    const { system } = makeSystem(
      saveWithBelt({
        beltItems: [{ instance: item('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
        backpackItems: [],
      }),
    );
    const heavy = system.getBackpackGrid();
    // 30 pilhas de 40× 12g = 72 kg >> teto 34,8 kg (básica 27 + cinto +2).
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

/* -------------------------------------------------------------------------- */
/* WP2.1 — 5º slot (stock): acople, desacople e persistência                  */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — mod de coronha (stock) e persistência', () => {
  it('acopla coronha no slot stock, grava no save e restaura no boot', async () => {
    const { parseSave, serializeSave } = await import('../src/shared/persistence');
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          { instance: item('stock-heavy', 'mod_stock_heavy'), x: 0, y: 0 },
        ]),
      }),
    );

    expect(system.attachMod('stock-heavy', 'stock')).toBe(true);
    expect(system.getAttachedMods().stock?.defId).toBe('mod_stock_heavy');
    expect(system.getWeaponHudState()?.attachedMods.stock).toBe('Coronha Pesada');
    expect(findEntry(system.getBackpack(), 'mod_stock_heavy')).toBeUndefined();

    const saved = system.createSaveData();
    expect(saved.loadout.weapons[0]?.mods?.stock?.defId).toBe('mod_stock_heavy');

    const parsed = parseSave(JSON.parse(serializeSave(saved)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const restored = new InventorySystem({
      initialSave: parsed.save,
      now: FIXED_NOW,
    });
    expect(restored.getAttachedMods().stock?.defId).toBe('mod_stock_heavy');
    expect(restored.getWeaponHudState()?.attachedMods.stock).toBe('Coronha Pesada');
  });

  it('desacopla a coronha devolvendo o mod à mochila e atualizando o save', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          { instance: item('stock-light', 'mod_stock_light'), x: 0, y: 0 },
        ]),
      }),
    );

    expect(system.attachMod('stock-light', 'stock')).toBe(true);
    expect(system.detachMod('stock')).toBe(true);

    expect(system.getAttachedMods().stock).toBeNull();
    expect(findEntry(system.getBackpack(), 'mod_stock_light')?.instance.instanceId).toBe(
      'stock-light',
    );
    const saved = system.createSaveData();
    expect(saved.loadout.weapons[0]?.mods?.stock).toBeUndefined();
  });

  it('recusa coronha no slot errado e mantém os 5 slots vazios por padrão', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          { instance: item('stock-light', 'mod_stock_light'), x: 0, y: 0 },
        ]),
      }),
    );

    expect(Object.keys(system.getAttachedMods()).sort()).toEqual([
      'magazine',
      'muzzle',
      'optic',
      'stock',
      'underbarrel',
    ]);
    expect(system.attachMod('stock-light', 'muzzle')).toBe(false);
    expect(system.getAttachedMods().muzzle).toBeNull();
    expect(findEntry(system.getBackpack(), 'mod_stock_light')).toBeDefined();
  });

  it('aceita arma nova (lança-granadas/carbina) no save e no loadout', async () => {
    const { parseSave, serializeSave } = await import('../src/shared/persistence');
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('stash-carbine', 'weapon_carbine'), x: 0, y: 0 },
          { instance: item('stash-launcher', 'weapon_grenade_launcher'), x: 0, y: 2 },
        ]),
      }),
    );

    expect(system.equipWeapon('stash-carbine')).toBe(true);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_carbine');
    expect(system.equipWeapon('stash-launcher')).toBe(true);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_grenade_launcher');

    const parsed = parseSave(JSON.parse(serializeSave(system.createSaveData())));
    expect(parsed.ok).toBe(true);
  });
});


/* -------------------------------------------------------------------------- */
/* P2.1 — tiers de armadura/cinto/mochila, capacete e compra                   */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — capacete/máscara (P2.1)', () => {
  it('equipa capacete tático da stash, publica/salva e desequipa para a mochila', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('helm-1', 'equip_helmet_tactical'), x: 0, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    });
    const { system, bus } = makeSystem(save, sink);
    const weightBefore = system.getCarriedWeightKg();

    expect(system.equipEquipment('helm-1', 'helmet')).toBe(true);
    expect(system.getEquipment().helmet?.instanceId).toBe('helm-1');
    expect(system.getInventoryUiState().loadout.equipment?.helmet?.defId).toBe(
      'equip_helmet_tactical',
    );
    // P5.3: capacete equipado soma 1,2 kg no peso carregado.
    expect(system.getCarriedWeightKg()).toBeCloseTo(weightBefore + 1.2, 6);
    expect(bus.getInventory()?.loadout.equipment?.helmet?.defId).toBe(
      'equip_helmet_tactical',
    );

    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.equipment?.helmet?.instanceId).toBe('helm-1');

    expect(system.unequipEquipment('helmet')).toBe(true);
    expect(system.getEquipment().helmet).toBeNull();
    expect(
      findEntry(system.getBackpack(), 'equip_helmet_tactical')?.instance.instanceId,
    ).toBe('helm-1');
  });

  it('equipa máscara de gás e recusa item no slot errado sem mutar', () => {
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('mask-1', 'equip_gas_mask'), x: 0, y: 0 },
        { instance: item('armor-1', 'equip_body_armor_light'), x: 2, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    });
    const { system, bus } = makeSystem(save);
    const toasts = captureToasts(bus);

    expect(system.equipEquipment('armor-1', 'helmet')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('error');
    expect(system.getEquipment().helmet).toBeNull();

    expect(system.equipEquipment('mask-1', 'helmet')).toBe(true);
    expect(system.getEquipment().helmet?.defId).toBe('equip_gas_mask');

    expect(system.equipEquipment('mask-1', 'armor')).toBe(false);
    expect(system.getEquipment().helmet?.defId).toBe('equip_gas_mask');
    expect(system.getEquipment().armor).toBeNull();
  });

  it('troca capacete devolvendo o anterior para a mochila', () => {
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('helm-a', 'equip_helmet_tactical'), x: 0, y: 0 },
        { instance: item('mask-b', 'equip_gas_mask'), x: 2, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    });
    const { system } = makeSystem(save);

    expect(system.equipEquipment('helm-a', 'helmet')).toBe(true);
    expect(system.equipEquipment('mask-b', 'helmet')).toBe(true);
    expect(system.getEquipment().helmet?.instanceId).toBe('mask-b');
    expect(
      findEntry(system.getBackpack(), 'equip_helmet_tactical')?.instance.instanceId,
    ).toBe('helm-a');
  });

  it('P5.10: capacete sobrevivente sofre dano e recarrega o slot (seed=1); seed=0 perde', () => {
    const makeHelmetSystem = () => {
      const save = saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('helm-death', 'equip_helmet_tactical'), x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      });
      const { system } = makeSystem(save);
      expect(system.equipEquipment('helm-death', 'helmet')).toBe(true);
      return system;
    };

    // Seed 1: capacete preservado (70 → 56), save recarrega o slot.
    const surviving = makeHelmetSystem();
    surviving.handleDeath(1);
    expect(surviving.getEquipment().helmet?.instanceId).toBe('helm-death');
    expect(surviving.getEquipment().helmet?.durability).toBe(56);
    const restored = new InventorySystem({
      initialSave: surviving.createSaveData(),
      now: FIXED_NOW,
    });
    expect(restored.getEquipment().helmet?.instanceId).toBe('helm-death');
    expect(restored.getEquipment().helmet?.durability).toBe(56);

    // Seed 0: rolagem de perda < 0,45 ⇒ capacete perdido e listado.
    const lost = makeHelmetSystem();
    const penalty = lost.handleDeath(0);
    expect(lost.getEquipment().helmet).toBeNull();
    expect(penalty.lostEquipped.map((entry) => entry.defId)).toContain(
      'equip_helmet_tactical',
    );
  });
});

describe('InventorySystem — tiers de cinto (P2.1)', () => {
  it('equipar cinto T2 cria grade 4×1 preservando itens do cinto básico', () => {
    const save: SaveData = {
      ...saveWithBelt({
        beltItems: [
          { instance: item('b-scrap', 'loot_scrap'), x: 0, y: 0 },
          { instance: item('b-ammo', 'ammo_9mm', 12), x: 1, y: 0 },
          { instance: item('b-med', 'loot_medsupplies'), x: 2, y: 0 },
        ],
        backpackItems: [],
        equipment: {},
      }),
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('belt-t2', 'equip_belt_t2'), x: 0, y: 0 },
      ]),
    };
    const { system, bus } = makeSystem(save);
    const previousId = system.getEquipment().belt?.instanceId;

    expect(system.equipEquipment('belt-t2', 'belt')).toBe(true);

    expect(system.getEquipment().belt?.defId).toBe('equip_belt_t2');
    expect(system.getBeltGrid()).toMatchObject({ width: 4, height: 1 });
    expect(system.getBeltGrid()?.items).toHaveLength(3);
    expect(bus.getInventory()?.belt?.slots).toBe(4);
    expect(
      system.getBackpack().items.some((entry) => entry.instance.instanceId === previousId),
    ).toBe(true);
    expect(system.getStash().items).toHaveLength(0);
  });

  it('trocar T3 (5 slots) por T2 (4 slots) com item no 5º slot recusa sem perda', () => {
    const beltT3 = item('belt-t3-eq', 'equip_belt_t3');
    const fiveItems: GridItem[] = Array.from({ length: 5 }, (_, index) => ({
      instance: item(`t3-item-${index}`, 'loot_scrap'),
      x: index,
      y: 0,
    }));
    const save: SaveData = {
      ...baseSave(),
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('belt-t2-new', 'equip_belt_t2'), x: 0, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      belt: grid(5, 1, fiveItems),
      loadout: {
        ...baseSave().loadout,
        equipment: { ...baseSave().loadout.equipment, helmet: null, belt: beltT3, backpack: null },
      },
    };
    const { system, bus } = makeSystem(save);
    const toasts = captureToasts(bus);
    const beltBefore = JSON.stringify(system.getBeltGrid());

    expect(system.equipEquipment('belt-t2-new', 'belt')).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getEquipment().belt?.defId).toBe('equip_belt_t3');
    expect(JSON.stringify(system.getBeltGrid())).toBe(beltBefore);
    expect(system.getBeltGrid()?.items).toHaveLength(5);
    expect(findEntry(system.getStash(), 'equip_belt_t2')).toBeDefined();
  });

  it('trocar T3 por T2 com 4 itens realoca via autoPlace e preserva conteúdo', () => {
    const beltT3 = item('belt-t3-eq2', 'equip_belt_t3');
    const fourItems: GridItem[] = Array.from({ length: 4 }, (_, index) => ({
      instance: item(`t3b-item-${index}`, 'loot_scrap'),
      x: index,
      y: 0,
    }));
    const save: SaveData = {
      ...baseSave(),
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('belt-t2-new2', 'equip_belt_t2'), x: 0, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      belt: grid(5, 1, fourItems),
      loadout: {
        ...baseSave().loadout,
        equipment: { ...baseSave().loadout.equipment, helmet: null, belt: beltT3, backpack: null },
      },
    };
    const { system } = makeSystem(save);

    expect(system.equipEquipment('belt-t2-new2', 'belt')).toBe(true);
    expect(system.getBeltGrid()).toMatchObject({ width: 4, height: 1 });
    expect(system.getBeltGrid()?.items).toHaveLength(4);
    expect(system.getEquipment().belt?.defId).toBe('equip_belt_t2');
  });
});

describe('InventorySystem — tiers de mochila (P2.1)', () => {
  it('mochila grande 8×6 expande a grade preservando conteúdo e devolve a básica', () => {
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('bag-large', 'equip_backpack_large'), x: 0, y: 0 },
      ]),
      backpack: grid(6, 5, [
        { instance: item('keep-scrap', 'loot_scrap'), x: 5, y: 4 },
      ]),
    });
    const { system } = makeSystem(save);
    const previousId = system.getEquipment().backpack?.instanceId;

    expect(system.equipEquipment('bag-large', 'backpack')).toBe(true);
    expect(system.getBackpack()).toMatchObject({ width: 8, height: 6 });
    expect(
      system.getBackpack().items.some((entry) => entry.instance.instanceId === 'keep-scrap'),
    ).toBe(true);
    expect(
      system.getBackpack().items.some((entry) => entry.instance.instanceId === previousId),
    ).toBe(true);
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_large');
  });

  it('mochila compacta 5×4 recusa downgrade quando o conteúdo não cabe (sem perda)', () => {
    // 21 itens 1×1 não cabem na grade 5×4 (20 células), mesmo com autoPlace;
    // 21 × 1,2 kg + base 4,2 kg fica dentro do teto da mochila grande.
    const tooMany: GridItem[] = Array.from({ length: 21 }, (_, index) => ({
      instance: item(`far-scrap-${index}`, 'loot_scrap'),
      x: index % 8,
      y: Math.floor(index / 8),
    }));
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('bag-small', 'equip_backpack_small'), x: 0, y: 0 },
      ]),
      backpack: grid(8, 6, tooMany),
      loadout: {
        ...baseSave().loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: item('bag-large-eq', 'equip_backpack_large'),
        },
      },
    });
    const { system, bus } = makeSystem(save);
    const toasts = captureToasts(bus);
    const before = JSON.stringify(system.getBackpack());

    expect(system.equipEquipment('bag-small', 'backpack')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('Esvazie a mochila');
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_large');
    expect(JSON.stringify(system.getBackpack())).toBe(before);
    expect(system.getBackpack().items).toHaveLength(21);
    expect(findEntry(system.getStash(), 'equip_backpack_small')).toBeDefined();
  });

  it('mochila compacta 5×4 aceita downgrade quando o conteúdo cabe', () => {
    const save = saveWith({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: item('bag-small-ok', 'equip_backpack_small'), x: 0, y: 0 },
      ]),
      backpack: grid(8, 6, [
        { instance: item('near-scrap', 'loot_scrap'), x: 7, y: 5 },
      ]),
      loadout: {
        ...baseSave().loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: item('bag-large-eq2', 'equip_backpack_large'),
        },
      },
    });
    const { system } = makeSystem(save);

    expect(system.equipEquipment('bag-small-ok', 'backpack')).toBe(true);
    expect(system.getBackpack()).toMatchObject({ width: 5, height: 4 });
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'near-scrap',
      ),
    ).toBe(true);
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'bag-large-eq2',
      ),
    ).toBe(true);
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_small');
  });
});

describe('InventorySystem — compra de equipamento/capacete (P2.1)', () => {
  function shopSave(overrides: Partial<SaveData> = {}): SaveData {
    const base = createDefaultSave({ now: FIXED_NOW });
    return {
      ...base,
      // P5.3: saldo explícito para comprar itens caros no teste do catálogo.
      credits: 1000,
      stash: grid(STASH_GRID.w, STASH_GRID.h, []),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      loadout: {
        ...base.loadout,
        equipment: { ...base.loadout.equipment, helmet: null },
      },
      ...overrides,
    };
  }

  it('compra capacete e armadura de tier para a stash e equipa normalmente', () => {
    const { system } = makeSystem(shopSave());

    expect(system.buyItem('offer_equip_helmet_tactical')).toBe(true);
    expect(system.getCredits()).toBe(1000 - 420);
    expect(findEntry(system.getStash(), 'equip_helmet_tactical')).toBeDefined();

    expect(system.buyItem('offer_equip_body_armor_light')).toBe(true);
    expect(system.getCredits()).toBe(1000 - 420 - 180);
    const helmId = idOf(system.getStash(), 'equip_helmet_tactical');
    expect(system.equipEquipment(helmId, 'helmet')).toBe(true);
    expect(system.getEquipment().helmet?.defId).toBe('equip_helmet_tactical');
  });

  it('compra sem espaço não debita créditos nem altera grades', () => {
    const fullStash: GridItem[] = [];
    for (let y = 0; y < STASH_GRID.h; y += 1) {
      for (let x = 0; x < STASH_GRID.w; x += 1) {
        fullStash.push({
          instance: item(`full-s-${x}-${y}`, 'loot_scrap'),
          x,
          y,
        });
      }
    }
    const fullBag: GridItem[] = [];
    for (let y = 0; y < BACKPACK_GRID.h; y += 1) {
      for (let x = 0; x < BACKPACK_GRID.w; x += 1) {
        fullBag.push({
          instance: item(`full-b-${x}-${y}`, 'loot_scrap'),
          x,
          y,
        });
      }
    }
    const { system } = makeSystem(
      shopSave({
        credits: 5000,
        stash: grid(STASH_GRID.w, STASH_GRID.h, fullStash),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, fullBag),
      }),
    );

    expect(system.buyItem('offer_equip_body_armor_heavy')).toBe(false);
    expect(system.getCredits()).toBe(5000);
    expect(system.getStash().items).toHaveLength(STASH_GRID.w * STASH_GRID.h);
    expect(system.getBackpack().items).toHaveLength(BACKPACK_GRID.w * BACKPACK_GRID.h);
  });
});

/* -------------------------------------------------------------------------- */
/* P5.2/BUG #6 — tryAddLoot com motivo e fallback no cinto                    */
/* -------------------------------------------------------------------------- */

function fullBackpackScraps(prefix: string, defId = 'loot_scrap'): GridItem[] {
  const items: GridItem[] = [];
  for (let y = 0; y < BACKPACK_GRID.h; y += 1) {
    for (let x = 0; x < BACKPACK_GRID.w; x += 1) {
      items.push({ instance: item(`${prefix}-${x}-${y}`, defId), x, y });
    }
  }
  return items;
}

describe('InventorySystem — P5.2/BUG #6 (tryAddLoot + fallback no cinto)', () => {
  it('adiciona à mochila primeiro e retorna { ok: true }', () => {
    const { system } = makeSystem(
      saveWithBelt({ backpackItems: [], beltItems: [] }),
    );

    expect(system.tryAddLoot('loot_scrap', 2)).toEqual({ ok: true });
    expect(countInGrid(system.getBackpack(), 'loot_scrap')).toBe(2);
    expect(system.getBeltGrid()?.items).toHaveLength(0);
  });

  it('usa o beltGrid como fallback para item 1×1 (ammo_12g) com mochila cheia e cinto livre', () => {
    const { system } = makeSystem(
      saveWithBelt({
        // 48 cartões 1×1 (0,1 kg): grade cheia e peso dentro do teto de 30 kg.
        backpackItems: fullBackpackScraps('bag', 'item_keycard'),
        beltItems: [],
      }),
    );

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    const beltItems = system.getBeltGrid()?.items ?? [];
    expect(beltItems).toHaveLength(1);
    expect(beltItems[0]?.instance.defId).toBe('ammo_12g');
    expect(beltItems[0]?.instance.quantity).toBe(1);
    expect(system.getBackpack().items).toHaveLength(
      BACKPACK_GRID.w * BACKPACK_GRID.h,
    );
  });

  it('não usa o cinto para itens maiores que 1×1', () => {
    const { system } = makeSystem(
      saveWithBelt({
        // 48 cartões 1×1 leves: grade cheia e peso dentro do teto.
        backpackItems: fullBackpackScraps('bag', 'item_keycard'),
        beltItems: [],
      }),
    );

    expect(system.tryAddLoot('item_medkit_large', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(system.getBackpack().items).toHaveLength(
      BACKPACK_GRID.w * BACKPACK_GRID.h,
    );
  });

  it('retorna no_space quando mochila e cinto estão cheios, sem mutar nada', () => {
    const { system } = makeSystem(
      saveWithBelt({
        // Itens leves (0,1 kg): 51× 0,1 kg cabe no teto, isolando o no_space.
        backpackItems: fullBackpackScraps('bag', 'item_keycard'),
        beltItems: [
          { instance: item('belt-0', 'item_keycard'), x: 0, y: 0 },
          { instance: item('belt-1', 'item_keycard'), x: 1, y: 0 },
          { instance: item('belt-2', 'item_keycard'), x: 2, y: 0 },
        ],
      }),
    );
    const backpackBefore = system.getBackpack();
    const beltBefore = system.getBeltGrid();

    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.getBeltGrid()).toEqual(beltBefore);
  });

  it('retorna overweight quando há célula livre mas o peso excede o teto', () => {
    const { system } = makeSystem(
      saveWithBelt({ backpackItems: [], beltItems: [] }),
    );

    // 1201 × 0,06 kg ≈ 72,06 kg > teto 34,8 kg, mas 31 células 1×1 cabem
    // na mochila (30) + no cinto (3).
    expect(system.tryAddLoot('ammo_12g', 1201)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.getBackpack().items).toEqual([]);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(system.addLoot('ammo_12g', 1201)).toBe(false);
  });

  it('sem mochila equipada, item 1×1 cai no cinto livre (P5.4/BUG #1)', () => {
    const { system } = makeSystem(
      saveWithBelt({
        equipment: { backpack: null },
        backpackItems: [],
        beltItems: [],
      }),
    );

    expect(system.tryAddLoot('loot_scrap', 1)).toEqual({ ok: true });
    expect(system.getBackpack().items).toEqual([]);
    const beltItems = system.getBeltGrid()?.items ?? [];
    expect(beltItems).toHaveLength(1);
    expect(beltItems[0]?.instance.defId).toBe('loot_scrap');
    expect(system.addLoot('ammo_12g', 1)).toBe(true);
    expect(system.getBeltGrid()?.items).toHaveLength(2);
  });

  it('retorna no_backpack sem mochila e sem cinto equipados, sem mutar nada', () => {
    const { system } = makeSystem(
      saveWithBelt({
        equipment: { backpack: null, belt: null },
        backpackItems: [],
        beltItems: [],
      }),
    );

    expect(system.tryAddLoot('loot_scrap', 1)).toEqual({
      ok: false,
      reason: 'no_backpack',
    });
    expect(system.tryAddLoot('ammo_12g', 1)).toEqual({
      ok: false,
      reason: 'no_backpack',
    });
    expect(system.getBackpack().items).toEqual([]);
    expect(system.getBeltGrid()).toBeNull();
    expect(system.addLoot('loot_scrap', 1)).toBe(false);
  });

  it('sem mochila e com cinto, item maior que 1×1 retorna no_backpack', () => {
    const { system } = makeSystem(
      saveWithBelt({
        equipment: { backpack: null },
        backpackItems: [],
        beltItems: [],
      }),
    );

    expect(system.tryAddLoot('item_medkit_large', 1)).toEqual({
      ok: false,
      reason: 'no_backpack',
    });
    expect(system.getBackpack().items).toEqual([]);
    expect(system.getBeltGrid()?.items).toEqual([]);
  });

  it('mantém addLoot booleano em sucesso e falha', () => {
    const { system } = makeSystem(
      saveWithBelt({ backpackItems: [], beltItems: [] }),
    );

    expect(system.addLoot('loot_scrap', 1)).toBe(true);
    expect(countInGrid(system.getBackpack(), 'loot_scrap')).toBe(1);
    expect(system.addLoot('ammo_12g', 1201)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* P5.2/BUG #8 — remapeamento de IDs em swapBackpackGrid                      */
/* -------------------------------------------------------------------------- */

function collectInstanceIds(instance: ItemInstance, into: string[]): void {
  into.push(instance.instanceId);
  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        collectInstanceIds(mod, into);
      }
    }
  }
}

function allIdsOf(gridState: {
  readonly items: readonly { readonly instance: ItemInstance }[];
}): string[] {
  const ids: string[] = [];
  for (const entry of gridState.items) {
    collectInstanceIds(entry.instance, ids);
  }
  return ids;
}

describe('InventorySystem — P5.2/BUG #8 (instanceIds colidentes no swap)', () => {
  it('remapeia instanceId que colide com usedIds da stash sem alterar o original', () => {
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('shared-id', 'loot_scrap'), x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next = system.getBackpackGrid();
    next.items.push({ instance: item('shared-id', 'loot_scrap'), x: 1, y: 1 });

    expect(system.swapBackpackGrid(next)).toBe(true);
    const bagEntry = system.getBackpack().items[0];
    expect(bagEntry).toBeDefined();
    expect(bagEntry?.instance.instanceId).not.toBe('shared-id');
    expect(findEntry(system.getStash(), 'loot_scrap')?.instance.instanceId).toBe(
      'shared-id',
    );
  });

  it('remapeia mod aninhado com id colidente com usedIds, incluindo a arma preservada', () => {
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('mod-shared', 'loot_scrap'), x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next = system.getBackpackGrid();
    next.items.push({
      instance: {
        instanceId: 'weapon-ok',
        defId: 'weapon_smg',
        quantity: 1,
        mods: { muzzle: item('mod-shared', 'mod_suppressor') },
      },
      x: 0,
      y: 0,
    });

    expect(system.swapBackpackGrid(next)).toBe(true);
    const weapon = findEntry(system.getBackpack(), 'weapon_smg');
    expect(weapon?.instance.instanceId).toBe('weapon-ok');
    const mod = weapon?.instance.mods?.muzzle;
    expect(mod?.defId).toBe('mod_suppressor');
    expect(mod?.instanceId).toBeDefined();
    expect(mod?.instanceId).not.toBe('mod-shared');
    expect(findEntry(system.getStash(), 'loot_scrap')?.instance.instanceId).toBe(
      'mod-shared',
    );
  });

  it('preserva IDs já pertencentes à mochila atual ao reordenar itens e mods', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          {
            instance: {
              instanceId: 'bag-weapon',
              defId: 'weapon_smg',
              quantity: 1,
              mods: { optic: item('bag-mod', 'mod_optic') },
            },
            x: 0,
            y: 0,
          },
          { instance: item('bag-scrap', 'loot_scrap'), x: 4, y: 0 },
        ]),
      }),
    );
    const next = system.getBackpackGrid();
    const weapon = next.items.find(
      (entry) => entry.instance.instanceId === 'bag-weapon',
    );
    const scrap = next.items.find(
      (entry) => entry.instance.instanceId === 'bag-scrap',
    );
    if (weapon) {
      weapon.x = 2;
      weapon.y = 2;
    }
    if (scrap) {
      scrap.x = 0;
      scrap.y = 5;
    }
    next.items.reverse();

    expect(system.swapBackpackGrid(next)).toBe(true);
    const afterWeapon = findEntry(system.getBackpack(), 'weapon_smg');
    expect(afterWeapon?.instance.instanceId).toBe('bag-weapon');
    expect(afterWeapon?.instance.mods?.optic?.instanceId).toBe('bag-mod');
    expect(afterWeapon?.x).toBe(2);
    expect(afterWeapon?.y).toBe(2);
    expect(findEntry(system.getBackpack(), 'loot_scrap')?.instance.instanceId).toBe(
      'bag-scrap',
    );
  });

  it('remapeia IDs duplicados dentro da grade recebida', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next = system.getBackpackGrid();
    next.items.push({ instance: item('dup-id', 'loot_scrap'), x: 0, y: 0 });
    next.items.push({ instance: item('dup-id', 'loot_scrap'), x: 1, y: 0 });

    expect(system.swapBackpackGrid(next)).toBe(true);
    const ids = system.getBackpack().items.map((entry) => entry.instance.instanceId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids.filter((id) => id === 'dup-id').length).toBeLessThanOrEqual(1);
  });

  it('remapeia mods duplicados aninhados na mesma grade recebida', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next = system.getBackpackGrid();
    next.items.push({
      instance: {
        instanceId: 'weapon-a',
        defId: 'weapon_smg',
        quantity: 1,
        mods: { muzzle: item('dup-mod', 'mod_suppressor') },
      },
      x: 0,
      y: 0,
    });
    next.items.push({
      instance: {
        instanceId: 'weapon-b',
        defId: 'weapon_smg',
        quantity: 1,
        mods: { muzzle: item('dup-mod', 'mod_suppressor') },
      },
      x: 4,
      y: 0,
    });

    expect(system.swapBackpackGrid(next)).toBe(true);
    const modIds = system
      .getBackpack()
      .items.map((entry) => entry.instance.mods?.muzzle?.instanceId)
      .filter((id): id is string => typeof id === 'string');
    expect(modIds).toHaveLength(2);
    expect(new Set(modIds).size).toBe(2);
  });

  it('round-trip save/parseSave após swap com colisão não falha por duplicado', () => {
    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          { instance: item('collide-id', 'loot_scrap'), x: 0, y: 0 },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next = system.getBackpackGrid();
    next.items.push({ instance: item('collide-id', 'loot_scrap'), x: 2, y: 2 });
    expect(system.swapBackpackGrid(next)).toBe(true);

    const parsed = parseSave(JSON.parse(serializeSave(system.createSaveData())));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const stashIds = allIdsOf(parsed.save.stash);
    const backpackIds = allIdsOf(parsed.save.backpack);
    expect(stashIds).toContain('collide-id');
    expect(backpackIds).toHaveLength(1);
    expect(backpackIds[0]).not.toBe('collide-id');
    const combined = [...stashIds, ...backpackIds];
    expect(new Set(combined).size).toBe(combined.length);
  });

  it('cenário Run1/Run2: item de container que colide com a stash é remapeado preservando ambos', () => {
    const definition = CONTAINER_DEFINITIONS.find(
      (candidate) => candidate.id === 'crate_common_1',
    );
    if (!definition) {
      throw new Error('Container crate_common_1 ausente.');
    }
    const containerContent = createContainerContent(definition);
    const first = containerContent.items[0];
    if (!first) {
      throw new Error('Container crate_common_1 sem itens.');
    }

    const { system } = makeSystem(
      saveWith({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          {
            instance: structuredClone(first.instance),
            x: 0,
            y: 0,
          },
        ]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      }),
    );
    const next: InventoryGrid = {
      width: system.getBackpack().width,
      height: system.getBackpack().height,
      items: containerContent.items.map((entry) => ({
        instance: structuredClone(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };

    expect(system.swapBackpackGrid(next)).toBe(true);
    const stashEntry = findEntry(system.getStash(), first.instance.defId);
    expect(stashEntry?.instance.instanceId).toBe(first.instance.instanceId);
    const bagEntry = system
      .getBackpack()
      .items.find((entry) => entry.x === first.x && entry.y === first.y);
    expect(bagEntry?.instance.defId).toBe(first.instance.defId);
    expect(bagEntry?.instance.instanceId).not.toBe(first.instance.instanceId);

    const parsed = parseSave(JSON.parse(serializeSave(system.createSaveData())));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(
      parsed.save.stash.items.some(
        (entry) => entry.instance.instanceId === first.instance.instanceId,
      ),
    ).toBe(true);
    expect(
      parsed.save.backpack.items.some(
        (entry) => entry.instance.instanceId === bagEntry?.instance.instanceId,
      ),
    ).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* P5.2/Item #4 — mod legado incompatível ainda pode ser desacoplado          */
/* -------------------------------------------------------------------------- */

describe('InventorySystem — P5.2/Item #4 (detachMod de mod legado incompatível)', () => {
  it('desacopla mod legado incompatível e volta a recusar o reacoplamento', () => {
    const base = baseSave();
    const legacy = saveWith({
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      loadout: {
        ...base.loadout,
        weapons: [
          {
            instanceId: 'legacy-pistol',
            defId: 'weapon_pistol',
            quantity: 1,
            mods: {
              stock: item('legacy-stock', 'mod_stock_light'),
              underbarrel: item('legacy-under', 'mod_foregrip'),
            },
          },
          null,
        ],
        activeIndex: 0,
      },
    });
    const { system, bus } = makeSystem(legacy);
    const toasts = captureToasts(bus);

    expect(system.getAttachedMods().stock?.defId).toBe('mod_stock_light');
    expect(system.getAttachedMods().underbarrel?.defId).toBe('mod_foregrip');

    expect(system.detachMod('stock')).toBe(true);
    expect(system.getAttachedMods().stock).toBeNull();
    expect(findEntry(system.getBackpack(), 'mod_stock_light')?.instance.instanceId).toBe(
      'legacy-stock',
    );

    expect(system.attachMod('legacy-stock', 'stock')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'error',
      message: 'Este mod não é compatível com Pistola 9mm.',
    });
  });
});
