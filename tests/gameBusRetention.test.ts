import { describe, expect, it, vi } from 'vitest';
import { GameBus } from '../src/shared/gameBus';
import type {
  ContainerUiState,
  InventoryUiState,
  UiMode,
} from '../src/shared/state';

function inventoryState(revision: number): InventoryUiState {
  return {
    revision,
    stash: { width: 12, height: 8, items: [] },
    backpack: { width: 8, height: 6, items: [] },
    loadout: { weapon: null, weapons: [null, null], activeIndex: 0 },
    weight: {
      kg: revision,
      maxKg: 40,
      ratio: revision / 40,
      band: revision === 0 ? 'light' : 'nominal',
    },
  };
}

function containerState(id: string): ContainerUiState {
  return {
    id,
    title: `Container ${id}`,
    grid: { width: 4, height: 3, items: [] },
  };
}

describe('GameBus — retenção de inventário, container e modo de UI', () => {
  it('retém e substitui o último inventory:state', () => {
    const bus = new GameBus();
    const listener = vi.fn();
    const unsubscribe = bus.on('inventory:state', listener);

    expect(bus.getInventory()).toBeNull();

    const first = inventoryState(1);
    bus.publishInventory(first);
    expect(bus.getInventory()).toBe(first);

    const second = inventoryState(2);
    bus.publishInventory(second);
    expect(bus.getInventory()).toBe(second);
    expect(listener).toHaveBeenNthCalledWith(1, first);
    expect(listener).toHaveBeenNthCalledWith(2, second);

    unsubscribe();
    bus.publishInventory(inventoryState(3));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('retém container:state e aceita null para fechar a UI', () => {
    const bus = new GameBus();
    const listener = vi.fn();
    bus.on('container:state', listener);

    expect(bus.getContainer()).toBeNull();

    const state = containerState('crate-a');
    bus.publishContainer(state);
    expect(bus.getContainer()).toBe(state);
    expect(listener).toHaveBeenLastCalledWith(state);

    bus.publishContainer(null);
    expect(bus.getContainer()).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(null);
  });

  it('retém ui:mode, começa em game e publica o payload {mode}', () => {
    const bus = new GameBus();
    const modes: UiMode[] = [];
    bus.on('ui:mode', ({ mode }) => {
      modes.push(mode);
    });

    expect(bus.getUiMode()).toBe('game');

    bus.publishUiMode('inventory');
    bus.publishUiMode('container');
    bus.publishUiMode('result');
    bus.publishUiMode('base');

    expect(bus.getUiMode()).toBe('base');
    expect(modes).toEqual(['inventory', 'container', 'result', 'base']);
  });

  it('mantém inventário/container/ui:mode independentes entre si', () => {
    const bus = new GameBus();
    const inventory = inventoryState(7);
    const container = containerState('crate-b');

    bus.publishInventory(inventory);
    bus.publishContainer(container);
    bus.publishUiMode('container');

    expect(bus.getInventory()).toBe(inventory);
    expect(bus.getContainer()).toBe(container);
    expect(bus.getUiMode()).toBe('container');
  });

  it('clear descarta os três valores retidos e remove os listeners', () => {
    const bus = new GameBus();
    const inventoryListener = vi.fn();
    const containerListener = vi.fn();
    const uiModeListener = vi.fn();
    bus.on('inventory:state', inventoryListener);
    bus.on('container:state', containerListener);
    bus.on('ui:mode', uiModeListener);

    bus.publishInventory(inventoryState(1));
    bus.publishContainer(containerState('crate-c'));
    bus.publishUiMode('dead');

    bus.clear();

    expect(bus.getInventory()).toBeNull();
    expect(bus.getContainer()).toBeNull();
    expect(bus.getUiMode()).toBe('game');

    bus.publishInventory(inventoryState(2));
    bus.publishContainer(containerState('crate-d'));
    bus.publishUiMode('inventory');

    expect(inventoryListener).toHaveBeenCalledTimes(1);
    expect(containerListener).toHaveBeenCalledTimes(1);
    expect(uiModeListener).toHaveBeenCalledTimes(1);
    expect(bus.getInventory()?.revision).toBe(2);
    expect(bus.getContainer()?.id).toBe('crate-d');
    expect(bus.getUiMode()).toBe('inventory');
  });
});
