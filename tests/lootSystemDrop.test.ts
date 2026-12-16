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
import type { ToastPayload } from '../src/shared/events';
import { gameBus } from '../src/shared/gameBus';
import type { ItemId } from '../src/shared/items';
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

interface FakeSceneState {
  readonly graphics: FakeGraphics[];
  readonly containers: Array<{ x: number; y: number }>;
}

function createFakeScene(): { scene: Phaser.Scene; state: FakeSceneState } {
  const state: FakeSceneState = { graphics: [], containers: [] };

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
      text: () => ({ setOrigin: () => undefined }),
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
