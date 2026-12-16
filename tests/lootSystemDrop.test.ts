/**
 * P4/WP4.4 — integração LootSystem ↔ LootPickup com terreno.
 *
 * Usa um dublê estrutural de cena (sem carregar Phaser): o que importa é que
 * `enemy:died` produza pickups com `interactionPoint.y === floorTopY`, `x`
 * dentro do segmento livre e visuais apoiados na superfície.
 */
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LootPickup, LOOT_PICKUP_FALLBACK_BASE_Y } from '../src/game/entities/LootPickup';
import { LootSystem } from '../src/game/systems/LootSystem';
import type { InteractionSystem } from '../src/game/systems/InteractionSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import type { GridItem, InventoryGrid, ItemId, ItemInstance } from '../src/shared/items';
import { STASH_GRID } from '../src/shared/items';
import { createDefaultSave, type SaveData, type SerializedEquipment } from '../src/shared/persistence';
import type { InventoryPort } from '../src/shared/ports';
import type { SectorSolid } from '../src/shared/sector';

interface FakeGraphics {
  readonly ellipses: Array<{ x: number; y: number }>;
  readonly circles: Array<{ x: number; y: number }>;
  fillStyle(): FakeGraphics;
  fillEllipse(x: number, y: number): FakeGraphics;
  lineStyle(): FakeGraphics;
  strokeEllipse(x: number, y: number): FakeGraphics;
  fillCircle(x: number, y: number): FakeGraphics;
  strokeCircle(x: number, y: number): FakeGraphics;
  fillPoints(points: readonly { x: number; y: number }[]): FakeGraphics;
  strokePoints(points: readonly { x: number; y: number }[]): FakeGraphics;
}

interface FakeText {
  text: string;
  visible: boolean;
  x: number;
  y: number;
  setOrigin(): FakeText;
  setText(value: string): FakeText;
  setVisible(value: boolean): FakeText;
}

interface FakeSceneState {
  readonly graphics: FakeGraphics[];
  readonly containers: Array<{ x: number; y: number }>;
  readonly texts: FakeText[];
}

function createFakeScene(): { scene: Phaser.Scene; state: FakeSceneState } {
  const state: FakeSceneState = { graphics: [], containers: [], texts: [] };

  const graphics = (): FakeGraphics => {
    let instance: FakeGraphics;
    instance = {
      ellipses: [],
      circles: [],
      fillStyle: () => instance,
      lineStyle: () => instance,
      fillEllipse: (x, y) => {
        instance.ellipses.push({ x, y });
        return instance;
      },
      strokeEllipse: (x, y) => {
        instance.ellipses.push({ x, y });
        return instance;
      },
      fillCircle: (x, y) => {
        instance.circles.push({ x, y });
        return instance;
      },
      strokeCircle: (x, y) => {
        instance.circles.push({ x, y });
        return instance;
      },
      fillPoints: () => instance,
      strokePoints: () => instance,
    };
    state.graphics.push(instance);
    return instance;
  };

  const scene = {
    add: {
      container: (x: number, y: number) => {
        state.containers.push({ x, y });
        const container = {
          setDepth: () => container,
          add: () => container,
          destroy: () => undefined,
        };
        return container;
      },
      graphics,
      image: () => ({
        setOrigin: () => undefined,
        setScale: () => undefined,
        setDepth: () => undefined,
      }),
      text: (x: number, y: number, value: string) => {
        const fakeText: FakeText = {
          text: value,
          visible: true,
          x,
          y,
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
        state.texts.push(fakeText);
        return fakeText;
      },
    },
    textures: { exists: () => false },
  };

  return { scene: scene as unknown as Phaser.Scene, state };
}

const inventory = {
  addLoot: () => true,
} as unknown as InventoryPort;

const interaction = {
  register: () => undefined,
  unregister: () => undefined,
} as unknown as InteractionSystem;

const systems: LootSystem[] = [];

afterEach(() => {
  for (const system of systems.splice(0)) {
    system.destroy();
  }
});

function start(solids: readonly SectorSolid[]): LootSystem {
  const { scene } = createFakeScene();
  const system = new LootSystem({
    scene,
    inventory,
    interaction,
    getSolids: () => solids,
  });
  systems.push(system);
  return system;
}

function startWithInventory(
  inventoryOverride: InventoryPort,
  onToast?: (payload: ToastPayload) => void,
): LootSystem {
  const { scene } = createFakeScene();
  const system = new LootSystem({
    scene,
    inventory: inventoryOverride,
    interaction,
    ...(onToast ? { onToast } : {}),
  });
  systems.push(system);
  return system;
}

function spawnSinglePickup(
  system: LootSystem,
  defId: ItemId,
  quantity: number,
  seed = 501,
): LootPickup {
  gameBus.emit('enemy:died', {
    archetypeId: 'unknown-test-archetype',
    x: 500,
    y: 393,
    seed,
    extraLoot: [{ defId, quantity }],
  });
  const pickup = system.getPickups()[0];
  if (!pickup) {
    throw new Error('Pickup não criado para o teste.');
  }
  return pickup;
}

describe('LootSystem — drops assentados no terreno (WP4.4)', () => {
  it('todos os pickups pousam em floorTopY, com spread sem afundar', () => {
    const floor: SectorSolid = { x: 0, y: 432, width: 960, height: 48, tile: 'floor' };
    const system = start([floor]);

    gameBus.emit('enemy:died', {
      archetypeId: 'scavenger',
      x: 500,
      y: 393,
      seed: 4242,
      extraLoot: [
        { defId: 'ammo_9mm', quantity: 2 },
        { defId: 'loot_scrap', quantity: 3 },
        { defId: 'item_medkit', quantity: 1 },
      ],
    });

    const pickups = system.getPickups();
    expect(pickups.length).toBeGreaterThanOrEqual(3);
    for (const pickup of pickups) {
      expect(pickup.interactionPoint.y).toBe(432);
      expect(pickup.interactionPoint.x).toBeGreaterThanOrEqual(7);
      expect(pickup.interactionPoint.x).toBeLessThanOrEqual(960 - 7);
    }
  });

  it('respeita parede lateral e usa a face de uma plataforma one-way', () => {
    const solids: SectorSolid[] = [
      { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
      { x: 96, y: 384, width: 48, height: 48, tile: 'wall' },
      { x: 480, y: 240, width: 240, height: 48, tile: 'metal' },
    ];
    const system = start(solids);

    gameBus.emit('enemy:died', {
      archetypeId: 'scavenger',
      x: 110,
      y: 393,
      seed: 9,
      extraLoot: [{ defId: 'loot_scrap', quantity: 1 }],
    });
    for (const pickup of system.getPickups()) {
      expect(pickup.interactionPoint.y).toBe(432);
      expect(pickup.interactionPoint.x).toBeLessThan(96);
    }

    system.clear();
    gameBus.emit('enemy:died', {
      archetypeId: 'scavenger',
      x: 600,
      y: 201,
      seed: 10,
      extraLoot: [{ defId: 'loot_scrap', quantity: 1 }],
    });
    for (const pickup of system.getPickups()) {
      expect(pickup.interactionPoint.y).toBe(240);
    }
  });

  it('sem terreno mantém o offset legado (retrocompatibilidade)', () => {
    const system = new LootSystem({ scene: createFakeScene().scene, inventory, interaction });
    systems.push(system);

    gameBus.emit('enemy:died', {
      archetypeId: 'scavenger',
      x: 500,
      y: 393,
      seed: 11,
      extraLoot: [{ defId: 'loot_scrap', quantity: 1 }],
    });

    // Primeiro roll: índice 0 ⇒ offset 36, sem a alternância de +4.
    expect(system.getPickups()[0]?.interactionPoint.y).toBe(393 + 36);
  });
});

describe('LootSystem — feedback honesto de coleta (P5.2/BUG #6)', () => {
  it('overweight exibe toast de peso máximo e mantém o pickup no chão', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'overweight' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'loot_scrap', 1, 511);

    expect(system.collect(pickup)).toBe(false);
    expect(tryAddLoot).toHaveBeenCalledWith('loot_scrap', 1);
    expect(system.getPickupCount()).toBe(1);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Peso máximo atingido — não é possível carregar Sucata.',
      },
    ]);
  });

  it('no_space exibe toast de espaço com quantidade e mantém o pickup', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'no_space' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'ammo_12g', 3, 512);

    expect(system.collect(pickup)).toBe(false);
    expect(tryAddLoot).toHaveBeenCalledWith('ammo_12g', 3);
    expect(system.getPickupCount()).toBe(1);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Sem espaço na mochila para Munição 12g ×3.',
      },
    ]);
  });

  it('no_backpack exibe toast dedicado e mantém o pickup', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'no_backpack' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'item_medkit', 1, 513);

    expect(system.collect(pickup)).toBe(false);
    expect(system.getPickupCount()).toBe(1);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Sem mochila equipada para carregar Medkit.',
      },
    ]);
  });

  it('remove o pickup e não emite toast quando tryAddLoot aceita', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLoot = vi.fn(() => ({ ok: true as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => true),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'loot_scrap', 2, 514);

    expect(system.collect(pickup)).toBe(true);
    expect(tryAddLoot).toHaveBeenCalledWith('loot_scrap', 2);
    expect(system.getPickupCount()).toBe(0);
    expect(toasts).toEqual([]);
  });

  it('mantém compatibilidade com InventoryPort sem tryAddLoot (false ⇒ no_space)', () => {
    const toasts: ToastPayload[] = [];
    const addLoot = vi.fn(() => false);
    const legacyInventory = { addLoot } as unknown as InventoryPort;
    const system = startWithInventory(legacyInventory, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'loot_scrap', 1, 515);

    expect(system.collect(pickup)).toBe(false);
    expect(addLoot).toHaveBeenCalledWith('loot_scrap', 1);
    expect(system.getPickupCount()).toBe(1);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Sem espaço na mochila para Sucata ×1.',
      },
    ]);
  });
});

describe('LootPickup — visual apoiado na base', () => {
  it('losango de fallback termina em y = 0 e sombra não afunda', () => {
    expect(LOOT_PICKUP_FALLBACK_BASE_Y).toBe(-7);
    const { scene, state } = createFakeScene();

    new LootPickup(scene, {
      id: 'pickup-fallback',
      x: 100,
      y: 432,
      roll: { defId: 'weapon_smg', quantity: 1 },
      onCollect: () => undefined,
    });

    expect(state.containers[0]).toEqual({ x: 100, y: 432 });
    expect(state.graphics.length).toBeGreaterThanOrEqual(2);
    const diamond = state.graphics[1]!;
    expect(diamond.circles[0]).toEqual({ x: 0, y: LOOT_PICKUP_FALLBACK_BASE_Y });
    // Ponta inferior do losango: baseY + radius === 0 (superfície).
    expect(LOOT_PICKUP_FALLBACK_BASE_Y + 7).toBe(0);
    expect(state.graphics[0]!.ellipses.every((p) => p.y <= 0)).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* P5.4/BUG #1 — coleta parcial e atualização do LootPickup                    */
/* -------------------------------------------------------------------------- */

function makeItem(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
): ItemInstance {
  return { instanceId, defId, quantity };
}

function makeEntry(
  instanceId: string,
  defId: ItemInstance['defId'],
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return { instance: makeItem(instanceId, defId, quantity), x, y };
}

function makeGrid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

/** Pochete 3×3 + cinto básico com 23,8 kg carregados (teto 24 ⇒ cabem 3× 0,06 kg). */
function heavyPouchSave(): SaveData {
  const base = createDefaultSave({ now: () => new Date('2026-12-16T10:00:00.000Z') });
  const equipment: SerializedEquipment = {
    armor: makeItem('real-armor-light', 'equip_body_armor_light'),
    helmet: null,
    belt: makeItem('real-belt', 'equip_belt_basic'),
    backpack: makeItem('real-pouch', 'equip_backpack_pouch'),
  };
  return {
    ...base,
    stash: makeGrid(STASH_GRID.w, STASH_GRID.h, []),
    backpack: makeGrid(3, 3, [
      makeEntry('ammo40-0', 'ammo_40mm', 0, 0, 10),
      makeEntry('ammo40-1', 'ammo_40mm', 1, 0, 10),
      makeEntry('ammo40-2', 'ammo_40mm', 2, 0, 10),
      makeEntry('ammo40-3', 'ammo_40mm', 0, 1, 10),
      makeEntry('scrap-full', 'loot_scrap', 1, 1, 3),
      makeEntry('ammo556-full', 'ammo_556', 2, 1, 90),
      makeEntry('ammo762-full', 'ammo_762', 0, 2, 60),
      makeEntry('key', 'item_keycard', 1, 2),
    ]),
    belt: makeGrid(3, 1, [
      makeEntry('belt-multi-0', 'item_multitool', 0, 0),
      makeEntry('belt-multi-1', 'item_multitool', 1, 0),
    ]),
    loadout: {
      weapons: [null, null],
      activeIndex: 0,
      equipment,
    },
  };
}

function countDefInGrid(gridValue: InventoryGrid, defId: string): number {
  return gridValue.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

describe('LootSystem — P5.4/BUG #1 (coleta parcial)', () => {
  it('coleta parcial via mock tryAddLootPartial mantém pickup, atualiza quantidade/prompt/toRoll e emite sfx', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLootPartial = vi
      .fn()
      .mockReturnValueOnce({ absorbed: 3, remaining: 7, reason: 'overweight' })
      .mockReturnValueOnce({ absorbed: 7, remaining: 0, reason: null });
    const addLoot = vi.fn(() => false);
    const inventoryMock = {
      addLoot,
      tryAddLootPartial,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'ammo_12g', 10, 521);
    const sfx: Array<{ key: string; volume?: number; x?: number; y?: number }> = [];
    const unsubscribe = gameBus.on('audio:sfx', (payload) => sfx.push(payload));

    try {
      expect(system.collect(pickup)).toBe(true);
      expect(tryAddLootPartial).toHaveBeenNthCalledWith(1, 'ammo_12g', 10);
      expect(addLoot).not.toHaveBeenCalled();
      expect(system.getPickupCount()).toBe(1);
      expect(system.getPickups()[0]).toBe(pickup);
      expect(pickup.quantity).toBe(7);
      expect(pickup.interactionPrompt).toBe('COLETAR MUNIÇÃO 12G ×7 [E]');
      expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 7 });
      expect(pickup.interactionEnabled).toBe(true);
      expect(toasts).toEqual([]);
      expect(sfx).toHaveLength(1);
      expect(sfx[0]).toMatchObject({
        key: 'loot_pickup',
        volume: 0.7,
        x: pickup.interactionPoint.x,
        y: pickup.interactionPoint.y,
      });

      expect(system.collect(pickup)).toBe(true);
      expect(tryAddLootPartial).toHaveBeenNthCalledWith(2, 'ammo_12g', 7);
      expect(system.getPickupCount()).toBe(0);
      expect(pickup.interactionEnabled).toBe(false);
      expect(toasts).toEqual([]);
      expect(sfx).toHaveLength(2);
      expect(sfx[1]?.key).toBe('loot_pickup');
    } finally {
      unsubscribe();
    }
  });

  it('coleta parcial real: peso permite 3 de 10, pickup fica com 7; próxima coleta falha por peso', () => {
    const toasts: ToastPayload[] = [];
    const bus = new GameBus();
    const realInventory = new InventorySystem({
      bus,
      initialSave: heavyPouchSave(),
      now: () => new Date('2026-12-16T10:00:00.000Z'),
    });
    const system = startWithInventory(realInventory, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'ammo_12g', 10, 522);
    const sfx: Array<{ key: string; volume?: number }> = [];
    const unsubscribe = gameBus.on('audio:sfx', (payload) => sfx.push(payload));

    try {
      expect(realInventory.tryAddLootPartial).toBeTypeOf('function');
      expect(system.collect(pickup)).toBe(true);
      expect(realInventory.getMaxCarryLimitKg()).toBeCloseTo(24, 6);
      expect(realInventory.getCarriedWeightKg()).toBeCloseTo(23.98, 6);
      expect(countDefInGrid(realInventory.getBackpack(), 'ammo_12g')).toBe(3);
      expect(system.getPickupCount()).toBe(1);
      expect(pickup.quantity).toBe(7);
      expect(pickup.interactionPrompt).toBe('COLETAR MUNIÇÃO 12G ×7 [E]');
      expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 7 });
      expect(toasts).toEqual([]);
      expect(sfx).toHaveLength(1);
      expect(sfx[0]).toMatchObject({ key: 'loot_pickup', volume: 0.7 });

      // Sem folga de peso: a próxima coleta falha honestamente com overweight.
      expect(system.collect(pickup)).toBe(false);
      expect(system.getPickupCount()).toBe(1);
      expect(pickup.quantity).toBe(7);
      expect(toasts).toEqual([
        {
          tone: 'warning',
          message: 'Peso máximo atingido — não é possível carregar Munição 12g.',
        },
      ]);
      expect(sfx).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('coleta 1× ammo_12g real em pickup na Pochete 3×3 remove o pickup', () => {
    const toasts: ToastPayload[] = [];
    const bus = new GameBus();
    const initialSave = createDefaultSave({
      now: () => new Date('2026-12-16T10:00:00.000Z'),
    });
    const realInventory = new InventorySystem({ bus, initialSave });
    const system = startWithInventory(realInventory, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'ammo_12g', 1, 523);

    expect(system.collect(pickup)).toBe(true);
    expect(countDefInGrid(realInventory.getBackpack(), 'ammo_12g')).toBe(1);
    expect(system.getPickupCount()).toBe(0);
    expect(toasts).toEqual([]);
  });

  it('mantém fallback tudo-ou-nada para mock antigo sem tryAddLootPartial', () => {
    const toasts: ToastPayload[] = [];
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'overweight' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = startWithInventory(inventoryMock, (payload) => toasts.push(payload));
    const pickup = spawnSinglePickup(system, 'ammo_12g', 10, 524);

    expect(system.collect(pickup)).toBe(false);
    expect(tryAddLoot).toHaveBeenCalledWith('ammo_12g', 10);
    expect(system.getPickupCount()).toBe(1);
    expect(pickup.quantity).toBe(10);
    expect(toasts).toHaveLength(1);
  });
});

describe('LootPickup — setQuantity (P5.4/BUG #1)', () => {
  it('normaliza int>=0, atualiza/oculta label ×N e mantém prompt/toRoll coerentes', () => {
    const { scene, state } = createFakeScene();
    const pickup = new LootPickup(scene, {
      id: 'pickup-quantity',
      x: 100,
      y: 432,
      roll: { defId: 'ammo_12g', quantity: 5 },
      onCollect: () => undefined,
    });

    expect(pickup.quantity).toBe(5);
    expect(pickup.interactionPrompt).toBe('COLETAR MUNIÇÃO 12G ×5 [E]');
    expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 5 });
    expect(state.texts).toHaveLength(1);
    expect(state.texts[0]).toMatchObject({ text: '×5', visible: true });

    pickup.setQuantity(3.9);
    expect(pickup.quantity).toBe(3);
    expect(pickup.interactionPrompt).toBe('COLETAR MUNIÇÃO 12G ×3 [E]');
    expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 3 });
    expect(state.texts[0]).toMatchObject({ text: '×3', visible: true });

    pickup.setQuantity(1);
    expect(pickup.quantity).toBe(1);
    expect(pickup.interactionPrompt).toBe('COLETAR MUNIÇÃO 12G [E]');
    expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 1 });
    expect(state.texts[0]?.visible).toBe(false);

    pickup.setQuantity(-4);
    expect(pickup.quantity).toBe(0);
    expect(pickup.toRoll()).toEqual({ defId: 'ammo_12g', quantity: 0 });
    // Não destrói em 0: quem remove o pickup é o LootSystem.
    expect(pickup.interactionEnabled).toBe(true);
  });

  it('cria label sob demanda ao aumentar quantidade de pickup unitário', () => {
    const { scene, state } = createFakeScene();
    const pickup = new LootPickup(scene, {
      id: 'pickup-single',
      x: 100,
      y: 432,
      roll: { defId: 'ammo_12g', quantity: 1 },
      onCollect: () => undefined,
    });

    expect(state.texts).toHaveLength(0);
    pickup.setQuantity(4);
    expect(state.texts).toHaveLength(1);
    expect(state.texts[0]).toMatchObject({ text: '×4', visible: true });
    pickup.setQuantity(Number.NaN);
    expect(pickup.quantity).toBe(0);
  });
});
