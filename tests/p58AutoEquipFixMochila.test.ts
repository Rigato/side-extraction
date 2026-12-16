/**
 * P5.8/WP3 — regressões de backend do auto-equip de equipamentos do chão e da
 * blindagem contra a mochila/grade fantasma.
 *
 * Cobre:
 * (a) dropar mochila equipada na raid e coletar a mesma/outra mochila do chão
 *     (auto-equip no slot vazio, grade redimensionada, bônus de peso, durability)
 *     + armadura/capacete/cinto do chão sem mochila equipada e slot ocupado;
 * (b) Container real + InventorySystem: mochila arrastada para a caixa volta ao
 *     slot com Ctrl+Clique/fast-move; item comum sem mochila é recusado sem sumir;
 * (c) `swapBackpackGrid` nunca aceita itens quando `equipment.backpack === null`.
 */
import type Phaser from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTAINER_DEFINITIONS,
  Container,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import type { InteractionSystem } from '../src/game/systems/InteractionSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { LootSystem } from '../src/game/systems/LootSystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import {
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

const FIXED_NOW = (): Date => new Date('2026-12-16T12:00:00.000Z');

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function entry(
  instanceId: string,
  defId: ItemInstance['defId'],
  x: number,
  y: number,
  extra: Partial<ItemInstance> = {},
): GridItem {
  return { instance: item(instanceId, defId, 1, extra), x, y };
}

interface SaveOptions {
  readonly backpackItems?: GridItem[];
  readonly backpackSize?: { readonly width: number; readonly height: number };
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: WeaponSlotIndex;
  readonly equipment?: Partial<SerializedEquipment>;
}

function makeSave(options: SaveOptions = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h, []),
    backpack: grid(
      options.backpackSize?.width ?? 6,
      options.backpackSize?.height ?? 5,
      options.backpackItems ?? [],
    ),
    belt: grid(3, 1, []),
    loadout: {
      weapons: options.weapons ?? [null, null],
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: item('eq-bag-default', 'equip_backpack_basic'),
        ...options.equipment,
      },
    },
    petUnlocked: false,
  };
}

interface Harness {
  readonly system: InventorySystem;
  readonly bus: GameBus;
  readonly toasts: ToastPayload[];
  readonly dropped: ItemInstance[];
}

const systems: InventorySystem[] = [];
const containers: Container[] = [];
const lootSystems: LootSystem[] = [];

beforeEach(() => {
  gameBus.clear();
});

afterEach(() => {
  for (const loot of lootSystems.splice(0)) {
    loot.destroy();
  }
  for (const container of containers.splice(0)) {
    container.destroy();
  }
  for (const system of systems.splice(0)) {
    system.dispose();
  }
  gameBus.publishContainer(null);
  gameBus.clear();
});

function makeSystem(
  save: SaveData,
  options: {
    readonly bus?: GameBus;
    readonly sink?: SaveSink;
    readonly raid?: boolean;
  } = {},
): Harness {
  const bus = options.bus ?? new GameBus();
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  bus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  const system = new InventorySystem({
    bus,
    initialSave: save,
    saveSink: options.sink ?? null,
    now: FIXED_NOW,
  });
  systems.push(system);
  if (options.raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, bus, toasts, dropped };
}

function countInGrid(source: InventoryGrid, defId: string): number {
  return source.items
    .filter((gridEntry) => gridEntry.instance.defId === defId)
    .reduce((total, gridEntry) => total + gridEntry.instance.quantity, 0);
}

/* -------------------------------------------------------------------------- */
/* Fake scene/Interaction para LootSystem.collect real                        */
/* -------------------------------------------------------------------------- */

function createFakeScene(): Phaser.Scene {
  const graphics = () => {
    const instance: Record<string, unknown> = {
      fillStyle: () => instance,
      lineStyle: () => instance,
      fillEllipse: () => instance,
      strokeEllipse: () => instance,
      fillCircle: () => instance,
      strokeCircle: () => instance,
      fillPoints: () => instance,
      strokePoints: () => instance,
    };
    return instance;
  };

  const scene = {
    add: {
      container: () => {
        const container: Record<string, unknown> = {};
        container.setDepth = () => container;
        container.add = () => container;
        container.destroy = () => undefined;
        return container;
      },
      graphics,
      image: () => ({
        setOrigin: () => undefined,
        setScale: () => undefined,
        setDepth: () => undefined,
      }),
      text: (_x: number, _y: number, value: string) => {
        const fakeText = {
          text: value,
          visible: true,
          setOrigin: () => fakeText,
          setText: (next: string) => {
            fakeText.text = next;
            return fakeText;
          },
          setVisible: (next: boolean) => {
            fakeText.visible = next;
            return fakeText;
          },
        };
        return fakeText;
      },
    },
    textures: { exists: () => false },
  };

  return scene as unknown as Phaser.Scene;
}

function createFakeInteraction(): InteractionSystem {
  return {
    register: () => undefined,
    unregister: () => undefined,
  } as unknown as InteractionSystem;
}

function collectFromGround(
  system: InventorySystem,
  instance: ItemInstance,
  toasts: ToastPayload[],
): { readonly collected: boolean; readonly initialPickupCount: number; readonly finalPickupCount: number } {
  const loot = new LootSystem({
    scene: createFakeScene(),
    inventory: system,
    interaction: createFakeInteraction(),
    onToast: (payload) => toasts.push(payload),
  });
  lootSystems.push(loot);
  const pickup = loot.spawnDroppedInstance(instance, 500, 432);
  if (!pickup) {
    throw new Error('Pickup do teste não criado');
  }
  const initialPickupCount = loot.getPickupCount();
  const collected = loot.collect(pickup);
  return { collected, initialPickupCount, finalPickupCount: loot.getPickupCount() };
}

function definition(): ContainerDefinition {
  const found = CONTAINER_DEFINITIONS.find((candidate) => candidate.id === 'crate_common_1');
  if (!found) {
    throw new Error('Container de teste ausente');
  }
  return found;
}

function openContainer(
  system: InventorySystem,
  items: GridItem[],
  toasts: ToastPayload[],
): Container {
  const container = new Container(definition(), {
    inventory: system,
    onToast: (payload) => toasts.push(payload),
  });
  containers.push(container);
  container.loot.replaceContent(grid(8, 4, items));
  if (!container.open()) {
    throw new Error('Falha ao abrir container de teste');
  }
  return container;
}

/* -------------------------------------------------------------------------- */
/* (a) Auto-equip ao coletar do chão                                          */
/* -------------------------------------------------------------------------- */

describe('P5.8/WP1 (a) — auto-equip de equipamento coletado do chão', () => {
  it('dropar a mochila equipada na raid e coletar a mesma mochila do chão equipa no slot vazio e redimensiona a grade', () => {
    const source = makeSystem(
      makeSave({
        backpackSize: { width: 6, height: 5 },
        equipment: { backpack: item('drop-bag', 'equip_backpack_basic') },
      }),
      { raid: true },
    );

    expect(source.system.dropEquippedEquipment('backpack')).toBe(true);
    expect(source.system.getEquipment().backpack).toBeNull();
    expect(source.dropped).toEqual([
      item('drop-bag', 'equip_backpack_basic'),
    ]);

    const droppedBag = source.dropped[0];
    if (!droppedBag) {
      throw new Error('Mochila dropada ausente');
    }

    const target = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: { backpack: null },
      }),
    );
    expect(target.system.getEquipment().backpack).toBeNull();
    expect(target.system.getBackpackGrid()).toEqual({
      width: 3,
      height: 3,
      items: [],
    });

    const collected = collectFromGround(target.system, droppedBag, target.toasts);
    expect(collected.collected).toBe(true);
    expect(collected.initialPickupCount).toBe(1);
    expect(collected.finalPickupCount).toBe(0);

    const equipped = target.system.getEquipment().backpack;
    expect(equipped?.instanceId).toBe('drop-bag');
    expect(equipped?.defId).toBe('equip_backpack_basic');
    expect(target.system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });
    expect(target.system.getMaxCarryWeightKg()).toBe(27);
    expect(target.toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Equipado: Mochila Tática.',
    });
  });

  it('outra mochila do chão (maior) também auto-equipa no slot vazio e redimensiona a grade vazia', () => {
    const target = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: { backpack: null },
      }),
    );

    const collected = collectFromGround(
      target.system,
      item('ground-large-bag', 'equip_backpack_large'),
      target.toasts,
    );

    expect(collected.collected).toBe(true);
    expect(target.system.getEquipment().backpack?.instanceId).toBe('ground-large-bag');
    expect(target.system.getEquipment().backpack?.defId).toBe('equip_backpack_large');
    expect(target.system.getBackpackGrid()).toEqual({
      width: 8,
      height: 6,
      items: [],
    });
    expect(target.toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Equipado: Mochila de Carga.',
    });
  });

  it('valida o peso usando o bônus de capacidade da mochila candidata', () => {
    const harness = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        weapons: [
          item('heavy-sniper', 'weapon_sniper'),
          item('heavy-pistol', 'weapon_pistol'),
        ],
        equipment: {
          backpack: null,
          armor: item('heavy-armor', 'equip_body_armor_heavy'),
          helmet: item('heavy-helmet', 'equip_helmet_tactical'),
        },
      }),
    );

    // 9 (armadura) + 1,2 (capacete) + 5,4 + 1,2 = 16,8 kg, teto sem mochila
    // = 14 × 1,2 = 16,8 kg. A mochila básica pesa 0,65 kg e só cabe porque o
    // bônus de +13 kg eleva o teto para (14 + 13) × 1,2 = 32,4 kg.
    expect(harness.system.getCarriedWeightKg()).toBeCloseTo(16.8, 5);
    expect(harness.system.getMaxCarryLimitKg()).toBeCloseTo(16.8, 5);

    expect(
      harness.system.tryAddLootInstance(item('bonus-bag', 'equip_backpack_basic')),
    ).toEqual({ ok: true });

    expect(harness.system.getEquipment().backpack?.instanceId).toBe('bonus-bag');
    expect(harness.system.getMaxCarryWeightKg()).toBe(27);
    expect(harness.system.getMaxCarryLimitKg()).toBeCloseTo(32.4, 5);
    expect(harness.system.getCarriedWeightKg()).toBeCloseTo(17.45, 5);
    expect(harness.system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });
  });

  it('armadura, capacete e cinto do chão auto-equipam em slot vazio sem mochila equipada e preservam durability', () => {
    const harness = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: { backpack: null, belt: null },
      }),
    );

    expect(
      harness.system.tryAddLootInstance(
        item('ground-armor', 'equip_body_armor_basic', 1, { durability: 33 }),
      ),
    ).toEqual({ ok: true });
    expect(harness.system.getEquipment().armor?.instanceId).toBe('ground-armor');
    expect(harness.system.getEquipment().armor?.durability).toBe(33);

    expect(harness.system.tryAddLoot('equip_helmet_tactical', 1)).toEqual({ ok: true });
    expect(harness.system.getEquipment().helmet?.defId).toBe('equip_helmet_tactical');

    expect(
      harness.system.tryAddLootInstance(item('ground-belt', 'equip_belt_basic')),
    ).toEqual({ ok: true });
    expect(harness.system.getEquipment().belt?.instanceId).toBe('ground-belt');
    expect(harness.system.getBeltGrid()).toEqual({
      width: 3,
      height: 1,
      items: [],
    });
    expect(harness.system.getBackpackGrid().items).toEqual([]);
    expect(harness.toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Equipado: Cinto Tático.',
    });
  });

  it('com slot ocupado o equipamento segue para a mochila; sem mochila e slot ocupado falha sem mutar', () => {
    const withBag = makeSystem(
      makeSave({
        backpackSize: { width: 6, height: 5 },
        equipment: { armor: item('worn-armor', 'equip_body_armor_basic') },
      }),
    );

    expect(
      withBag.system.tryAddLootInstance(item('spare-armor', 'equip_body_armor_basic')),
    ).toEqual({ ok: true });
    expect(withBag.system.getEquipment().armor?.instanceId).toBe('worn-armor');
    const storedArmor = withBag.system
      .getBackpack()
      .items.find(
        (gridEntry) =>
          gridEntry.instance.defId === 'equip_body_armor_basic' &&
          gridEntry.instance.instanceId !== 'worn-armor',
      );
    expect(storedArmor?.instance.defId).toBe('equip_body_armor_basic');
    expect(storedArmor?.x).toBe(0);
    expect(storedArmor?.y).toBe(0);

    const noBag = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: {
          backpack: null,
          armor: item('worn-armor', 'equip_body_armor_basic'),
        },
      }),
    );
    const backpackBefore = noBag.system.getBackpack();
    const equippedBefore = noBag.system.getEquipment().armor;
    const revisionBefore = noBag.system.getInventoryUiState().revision;

    expect(
      noBag.system.tryAddLootInstance(item('lost-armor', 'equip_body_armor_basic')),
    ).toEqual({ ok: false, reason: 'no_backpack' });

    expect(noBag.system.getEquipment().armor).toEqual(equippedBefore);
    expect(noBag.system.getBackpack()).toEqual(backpackBefore);
    expect(noBag.system.getInventoryUiState().revision).toBe(revisionBefore);
    expect(countInGrid(noBag.system.getBackpack(), 'equip_body_armor_basic')).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* (b) Container.moveContainerItem — mochila volta a equipar                  */
/* -------------------------------------------------------------------------- */

describe('P5.8/WP1 (b) — Container: mochila na caixa volta ao slot e item comum sem mochila é recusado', () => {
  it('mochila arrastada para o Container e movida via toBackpack equipa de volta sem ficar no limbo', () => {
    const harness = makeSystem(
      makeSave({
        backpackSize: { width: 6, height: 5 },
        equipment: { backpack: item('box-return-bag', 'equip_backpack_basic') },
      }),
      { bus: gameBus },
    );
    const container = openContainer(harness.system, [], harness.toasts);

    gameBus.emit('cmd:unequipToContainer', {
      kind: 'equipment',
      slot: 'backpack',
    });
    expect(harness.system.getEquipment().backpack).toBeNull();
    expect(
      container.loot
        .gridSnapshot()
        .items.some((gridEntry) => gridEntry.instance.instanceId === 'box-return-bag'),
    ).toBe(true);
    // A grade oculta continua em memória (mesmas dimensões), mas vazia.
    expect(harness.system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });

    expect(container.moveContainerItem('toBackpack', 'box-return-bag')).toEqual({
      ok: true,
    });

    expect(harness.system.getEquipment().backpack?.instanceId).toBe('box-return-bag');
    expect(harness.system.getEquipment().backpack?.defId).toBe('equip_backpack_basic');
    expect(
      container.loot
        .gridSnapshot()
        .items.some((gridEntry) => gridEntry.instance.instanceId === 'box-return-bag'),
    ).toBe(false);
    expect(
      gameBus
        .getContainer()
        ?.grid.items.some(
          (gridEntry) => gridEntry.instance.instanceId === 'box-return-bag',
        ),
    ).toBe(false);
    expect(harness.system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });
  });

  it('mochila na caixa + item comum com equipment.backpack === null é recusado com toast claro e mantém tudo na caixa', () => {
    const harness = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: { backpack: null },
      }),
      { bus: gameBus },
    );
    const container = openContainer(
      harness.system,
      [
        entry('box-bag', 'equip_backpack_basic', 0, 0),
        entry('box-scrap', 'loot_scrap', 1, 0),
      ],
      harness.toasts,
    );

    const result = container.moveContainerItem('toBackpack', 'box-scrap');

    expect(result).toEqual({ ok: false, reason: 'sem-mochila' });
    expect(harness.toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Equipe uma mochila antes de guardar itens.',
    });
    expect(harness.system.getEquipment().backpack).toBeNull();
    expect(harness.system.getBackpackGrid()).toEqual({
      width: 3,
      height: 3,
      items: [],
    });
    const ids = container.loot
      .gridSnapshot()
      .items.map((gridEntry) => gridEntry.instance.instanceId);
    expect(ids).toEqual(['box-bag', 'box-scrap']);
    expect(
      gameBus
        .getContainer()
        ?.grid.items.map((gridEntry) => gridEntry.instance.instanceId),
    ).toEqual(['box-bag', 'box-scrap']);
  });
});

/* -------------------------------------------------------------------------- */
/* (c) swapBackpackGrid sem mochila equipada                                  */
/* -------------------------------------------------------------------------- */

describe('P5.8/WP1 (c) — swapBackpackGrid recusa itens em grade fantasma', () => {
  it('retorna false sem mutar grade/estado/publicar quando equipment.backpack === null e há itens', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const bus = new GameBus();
    const harness = makeSystem(
      makeSave({
        backpackSize: { width: 3, height: 3 },
        equipment: { backpack: null },
      }),
      { bus, sink },
    );
    const backpackBefore = harness.system.getBackpack();
    const revisionBefore = harness.system.getInventoryUiState().revision;

    const ghost = harness.system.getBackpackGrid();
    ghost.items.push({ instance: item('ghost-item', 'loot_scrap'), x: 0, y: 0 });

    expect(harness.system.swapBackpackGrid(ghost)).toBe(false);
    expect(harness.system.getBackpack()).toEqual(backpackBefore);
    expect(harness.system.getInventoryUiState().revision).toBe(revisionBefore);
    expect(bus.getInventory()?.revision).toBe(revisionBefore);
    expect(sink.schedule).not.toHaveBeenCalled();

    // Grade vazia com dimensões válidas continua sendo um swap seguro (sem itens).
    expect(
      harness.system.swapBackpackGrid({ width: 3, height: 3, items: [] }),
    ).toBe(true);
    expect(harness.system.getBackpackGrid()).toEqual({
      width: 3,
      height: 3,
      items: [],
    });
  });
});
