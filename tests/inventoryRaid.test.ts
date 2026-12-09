/**
 * Integração raid ↔ InventorySystem (v0.3, WP7).
 *
 * Cobre o que mudou com a mochila persistente (save v3): boot carregando o
 * backpack do save, `raidWasActive` no save, descarte de pilha inteira e o
 * EQUIPAMENTO BÁSICO (D17), incluindo fallback de espaço para a stash.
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
  type SerializedGrid,
} from '../src/shared/persistence';

const FIXED_NOW = (): Date => new Date('2026-12-10T09:00:00.000Z');

function saveWith(overrides: Partial<SaveData> = {}): SaveData {
  return { ...createDefaultSave({ now: FIXED_NOW }), ...overrides };
}

function emptyGrid(width: number, height: number): SerializedGrid {
  return { width, height, items: [] };
}

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity: number,
): ItemInstance {
  return { instanceId, defId, quantity };
}

function makeSystem(
  initialSave: SaveData,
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

function captureToasts(bus: GameBus): ToastPayload[] {
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });
  return toasts;
}

function countInGrid(grid: InventoryGrid, defId: string): number {
  return grid.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function fullBackpackOfScrap(): SerializedGrid {
  const items: GridItem[] = [];
  let index = 0;

  for (let y = 0; y < BACKPACK_GRID.h; y += 1) {
    for (let x = 0; x < BACKPACK_GRID.w; x += 1) {
      index += 1;
      items.push({
        instance: item(`full-${index}`, 'loot_scrap', 1),
        x,
        y,
      });
    }
  }

  return { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items };
}

describe('InventorySystem v0.3 — mochila persistente', () => {
  it('carrega a mochila do save v3 em vez do kit de sessão', () => {
    const { system } = makeSystem(
      saveWith({
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [
            {
              instance: item('saved-ammo', 'ammo_9mm', 17),
              x: 0,
              y: 0,
            },
          ],
        },
      }),
    );

    const backpack = system.getBackpack();
    expect(backpack.items).toHaveLength(1);
    expect(backpack.items[0]?.instance.instanceId).toBe('saved-ammo');
    expect(system.countAmmo('9mm')).toBe(17);
  });

  it('cai no kit inicial quando o save legado não tem backpack', () => {
    const legacy: SaveData = saveWith();
    delete (legacy as { backpack?: SerializedGrid }).backpack;

    const { system } = makeSystem(legacy);

    expect(system.getBackpack().items).toHaveLength(3);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(60);
  });

  it('createSaveData inclui backpack real e raidWasActive', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(saveWith(), sink);

    expect(system.getRaidWasActive()).toBe(false);
    expect(system.createSaveData().raidWasActive).toBe(false);
    expect(system.createSaveData().backpack?.items).toHaveLength(3);

    system.setRaidWasActive(true);
    expect(system.getRaidWasActive()).toBe(true);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);

    const scheduled = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(scheduled?.raidWasActive).toBe(true);
    expect(scheduled?.backpack?.items).toHaveLength(3);

    system.setRaidWasActive(true);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
  });

  it('resetSave zera raidWasActive explicitamente e não agenda gravação', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem(saveWith(), sink);

    system.setRaidWasActive(true);
    expect(system.getRaidWasActive()).toBe(true);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);

    system.resetSave();

    expect(sink.reset).toHaveBeenCalledTimes(1);
    expect(system.getRaidWasActive()).toBe(false);
    expect(system.createSaveData().raidWasActive).toBe(false);
    // O reset limpa as chaves; quem persiste os defaults é o restart da cena.
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
  });
});

describe('InventorySystem v0.3 — descarte (D18)', () => {
  it('remove a pilha inteira da mochila, publica, persiste e confirma', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(
      saveWith({
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [
            { instance: item('bag-ammo', 'ammo_9mm', 37), x: 0, y: 0 },
            { instance: item('bag-medkit', 'item_medkit', 1), x: 1, y: 0 },
          ],
        },
      }),
      sink,
    );
    const toasts = captureToasts(bus);
    const revisions = bus.getInventory()?.revision ?? 0;

    expect(system.discardItem('backpack', 'bag-ammo')).toBe(true);

    expect(system.countAmmo('9mm')).toBe(0);
    expect(
      system.getBackpack().items.some((entry) => entry.instance.instanceId === 'bag-ammo'),
    ).toBe(false);
    expect((bus.getInventory()?.revision ?? 0)).toBeGreaterThan(revisions);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].backpack?.items).toHaveLength(1);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descartado: Munição 9mm ×37.',
    });
  });

  it('executa cmd:discardItem na stash pelo Event Bus', () => {
    const stashItem: GridItem = {
      instance: item('stash-scrap', 'loot_scrap', 1),
      x: 5,
      y: 5,
    };
    const { system, bus } = makeSystem(
      saveWith({
        stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [stashItem] },
        backpack: emptyGrid(BACKPACK_GRID.w, BACKPACK_GRID.h),
      }),
    );
    const toasts = captureToasts(bus);

    bus.emit('cmd:discardItem', { from: 'stash', instanceId: 'stash-scrap' });

    expect(system.getStash().items).toHaveLength(0);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(toasts.at(-1)?.tone).toBe('success');
  });

  it('recusa item inexistente sem alterar as grades', () => {
    const { system, bus } = makeSystem(
      saveWith({ backpack: emptyGrid(BACKPACK_GRID.w, BACKPACK_GRID.h) }),
    );
    const toasts = captureToasts(bus);

    expect(system.discardItem('backpack', 'missing')).toBe(false);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'error',
      message: 'Item não encontrado para descarte.',
    });
  });
});

describe('InventorySystem v0.3 — EQUIPAMENTO BÁSICO (D17)', () => {
  it('desarmado: equipa pistola no primeiro slot vazio e entrega 45× 9mm + medkit', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(
      saveWith({
        stash: emptyGrid(STASH_GRID.w, STASH_GRID.h),
        backpack: emptyGrid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: { weapons: [null, null], activeIndex: 0 },
      }),
      sink,
    );
    const toasts = captureToasts(bus);

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()).toEqual([
      expect.objectContaining({ defId: 'weapon_pistol' }),
      null,
    ]);
    expect(system.countAmmo('9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(1);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].loadout.weapons[0]?.defId).toBe(
      'weapon_pistol',
    );
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(toasts.at(-1)?.message).toContain('pistola');
    expect(toasts.at(-1)?.message).toContain('45× 9mm');
  });

  it('armado sem munição do tipo: entrega só 9mm, sem pistola/medkit', () => {
    const { system } = makeSystem(
      saveWith({
        stash: emptyGrid(STASH_GRID.w, STASH_GRID.h),
        backpack: emptyGrid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: {
          weapons: [item('smg-equipped', 'weapon_smg', 1), null],
          activeIndex: 0,
        },
      }),
    );

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(system.countAmmo('9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(0);
  });

  it('armado e com munição: grant vazio responde com toast info e não persiste', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem(
      saveWith({
        stash: emptyGrid(STASH_GRID.w, STASH_GRID.h),
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [{ instance: item('bag-9mm', 'ammo_9mm', 10), x: 0, y: 0 }],
        },
        loadout: {
          weapons: [item('smg-equipped', 'weapon_smg', 1), null],
          activeIndex: 0,
        },
      }),
      sink,
    );
    const toasts = captureToasts(bus);

    expect(system.requestBasicKit()).toBe(false);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.countAmmo('9mm')).toBe(10);
    expect(system.getBackpack().items).toHaveLength(1);
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Equipamento básico não necessário.',
    });
  });

  it('mochila lotada: munição/medkit caem na stash (fallback)', () => {
    const { system } = makeSystem(
      saveWith({
        stash: emptyGrid(STASH_GRID.w, STASH_GRID.h),
        backpack: fullBackpackOfScrap(),
        loadout: { weapons: [null, null], activeIndex: 0 },
      }),
    );

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(0);
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(45);
    expect(countInGrid(system.getStash(), 'item_medkit')).toBe(1);
  });

  it('executa cmd:requestBasicKit pelo Event Bus', () => {
    const { system, bus } = makeSystem(
      saveWith({
        stash: emptyGrid(STASH_GRID.w, STASH_GRID.h),
        backpack: emptyGrid(BACKPACK_GRID.w, BACKPACK_GRID.h),
        loadout: { weapons: [null, null], activeIndex: 0 },
      }),
    );

    bus.emit('cmd:requestBasicKit', undefined);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.countAmmo('9mm')).toBe(45);
  });
});
