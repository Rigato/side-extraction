/**
 * v0.3.1 (WP-A) — stash travada durante a incursão.
 *
 * Cobre o contrato novo de `InventoryUiState.stashAvailable` e o enforcement
 * no backend: com `setStashAvailable(false)`, todo comando que moveria itens
 * de/para a stash é recusado com toast e sem mutação. Com `true` (default,
 * abrigo/sala de teste), o comportamento antigo permanece.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { InventorySystemOptions } from '../src/game/systems/InventorySystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { BACKPACK_GRID, STASH_GRID } from '../src/shared/items';
import type { InventoryGrid, ItemInstance } from '../src/shared/items';
import type { SaveData } from '../src/shared/persistence';
import { createDefaultSave } from '../src/shared/persistence';

function legacyStashLockSave(): SaveData {
  const base = createDefaultSave({ now: () => new Date('2026-12-09T12:00:00.000Z') });
  return {
    ...base,
    stash: {
      width: STASH_GRID.w,
      height: STASH_GRID.h,
      items: [
        {
          instance: { instanceId: 'lock-stash-pistol', defId: 'weapon_pistol', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'lock-stash-medkit', defId: 'item_medkit', quantity: 1 },
          x: 2,
          y: 0,
        },
        {
          instance: { instanceId: 'lock-stash-optic', defId: 'mod_optic', quantity: 1 },
          x: 3,
          y: 0,
        },
      ],
    },
    backpack: {
      width: BACKPACK_GRID.w,
      height: BACKPACK_GRID.h,
      items: [
        {
          instance: { instanceId: 'lock-bag-medkit', defId: 'item_medkit', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'lock-bag-ammo', defId: 'ammo_9mm', quantity: 60 },
          x: 1,
          y: 0,
        },
        {
          instance: { instanceId: 'lock-bag-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 2,
          y: 0,
        },
      ],
    },
    loadout: {
      weapons: [
        { instanceId: 'lock-weapon-smg', defId: 'weapon_smg', quantity: 1 },
        null,
      ],
      activeIndex: 0,
      equipment: {
        ...base.loadout.equipment,
        backpack: {
          instanceId: 'lock-equip-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
    },
  };
}

const LOCKED_TOAST: ToastPayload = {
  tone: 'warning',
  message: 'Stash indisponível durante a incursão.',
};

function makeSystem(options: Partial<InventorySystemOptions> = {}): {
  system: InventorySystem;
  bus: GameBus;
} {
  const bus = options.bus ?? new GameBus();
  const system = new InventorySystem({
    initialSave: legacyStashLockSave(),
    ...options,
    bus,
  });
  return { system, bus };
}

function findEntry(grid: InventoryGrid, defId: string) {
  return grid.items.find((entry) => entry.instance.defId === defId);
}

function backpackId(system: InventorySystem, defId: string): string {
  const entry = findEntry(system.getBackpack(), defId);
  if (!entry) {
    throw new Error(`Item ausente na mochila: ${defId}`);
  }
  return entry.instance.instanceId;
}

function stashId(system: InventorySystem, defId: string): string {
  const entry = findEntry(system.getStash(), defId);
  if (!entry) {
    throw new Error(`Item ausente na stash: ${defId}`);
  }
  return entry.instance.instanceId;
}

function countBackpack(system: InventorySystem, defId: string): number {
  return system
    .getBackpack()
    .items.filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function countStash(system: InventorySystem, defId: string): number {
  return system
    .getStash()
    .items.filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function captureToasts(bus: GameBus): ToastPayload[] {
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });
  return toasts;
}

/** Save mínimo com itens em posições explícitas na stash. */
function makeGridSave(
  items: Array<{ instance: ItemInstance; x: number; y: number }>,
): SaveData {
  return {
    version: 3,
    savedAt: '2026-12-09T12:00:00.000Z',
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items },
    backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
    loadout: { weapons: [null, null], activeIndex: 0 },
    raidWasActive: false,
  };
}

describe('InventorySystem — stashAvailable', () => {
  it('default é true e setStashAvailable publica inventory:state', () => {
    const { system, bus } = makeSystem();
    const listener = vi.fn();
    bus.on('inventory:state', listener);

    expect(system.getStashAvailable()).toBe(true);
    expect(bus.getInventory()?.stashAvailable).toBe(true);
    const revision = bus.getInventory()?.revision ?? 0;

    system.setStashAvailable(false);

    expect(system.getStashAvailable()).toBe(false);
    expect(bus.getInventory()?.stashAvailable).toBe(false);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(listener).toHaveBeenCalledTimes(1);

    // Repetir o mesmo valor não gera revisão/publicação nova.
    system.setStashAvailable(false);
    expect(listener).toHaveBeenCalledTimes(1);

    system.setStashAvailable(true);
    expect(bus.getInventory()?.stashAvailable).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('InventorySystem — movimentos com a stash travada', () => {
  it('recusa mochila → stash com toast e sem mutação', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const medkitId = backpackId(system, 'item_medkit');
    system.setStashAvailable(false);

    const backpackBefore = system.getBackpack().items.length;
    const stashBefore = system.getStash().items.length;
    const stashMedkitsBefore = countStash(system, 'item_medkit');

    expect(system.moveItem('backpack', 'stash', medkitId)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(system.getBackpack().items).toHaveLength(backpackBefore);
    expect(system.getStash().items).toHaveLength(stashBefore);
    expect(findEntry(system.getBackpack(), 'item_medkit')).toBeDefined();
    expect(countStash(system, 'item_medkit')).toBe(stashMedkitsBefore);
  });

  it('recusa stash → mochila com toast e sem mutação', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const pistolId = stashId(system, 'weapon_pistol');
    system.setStashAvailable(false);

    const backpackBefore = system.getBackpack().items.length;
    const stashBefore = system.getStash().items.length;

    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(system.getBackpack().items).toHaveLength(backpackBefore);
    expect(system.getStash().items).toHaveLength(stashBefore);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
  });

  it('recusa reorganizar dentro da stash', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const pistolEntry = findEntry(system.getStash(), 'weapon_pistol');
    if (!pistolEntry) {
      throw new Error('Stash padrão sem pistola');
    }
    const pistolId = pistolEntry.instance.instanceId;
    const origin = { x: pistolEntry.x, y: pistolEntry.y };
    system.setStashAvailable(false);

    expect(system.moveItem('stash', 'stash', pistolId, 10, 6)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toMatchObject(origin);
  });

  it('cmd:moveItem pelo GameBus também é recusado', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const pistolId = stashId(system, 'weapon_pistol');
    system.setStashAvailable(false);

    bus.emit('cmd:moveItem', {
      from: 'stash',
      to: 'backpack',
      instanceId: pistolId,
    });

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
  });

  it('destravada continua movendo nos dois sentidos (comportamento antigo)', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    system.setStashAvailable(false);
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(false);

    system.setStashAvailable(true);
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();

    expect(system.moveItem('backpack', 'stash', pistolId)).toBe(true);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
  });
});

describe('InventorySystem — descarte com a stash travada', () => {
  it('recusa descarte da stash e mantém o item', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const stashMedkitId = stashId(system, 'item_medkit');
    system.setStashAvailable(false);

    expect(system.discardItem('stash', stashMedkitId)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(
      system
        .getStash()
        .items.some((entry) => entry.instance.instanceId === stashMedkitId),
    ).toBe(true);
  });

  it('descarte da mochila continua permitido', () => {
    const { system } = makeSystem();
    const scrapId = backpackId(system, 'loot_scrap');
    system.setStashAvailable(false);

    expect(system.discardItem('backpack', scrapId)).toBe(true);
    expect(
      system
        .getBackpack()
        .items.some((entry) => entry.instance.instanceId === scrapId),
    ).toBe(false);
  });
});

describe('InventorySystem — loadout com a stash travada', () => {
  it('recusa equipar arma que está na stash', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const pistolId = stashId(system, 'weapon_pistol');
    system.setStashAvailable(false);

    expect(system.equipWeapon(pistolId)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
  });

  it('equipa arma que está na mochila (o loadout é do personagem)', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    // A transferência para a mochila acontece antes do travamento (abrigo).
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    system.setStashAvailable(false);

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.getWeaponSlots()[1]?.defId).toBe('weapon_pistol');
    expect(system.getActiveWeaponSlot()).toBe(1);
  });

  it('não usa a stash travada para guardar a arma substituída', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    // 42 cartões 1×1 fecham a mochila 8×6 ao lado da pistola (2 células) sem estourar o peso.
    expect(system.addLoot('item_keycard', 42)).toBe(true);
    system.setStashAvailable(false);

    expect(system.equipWeapon(pistolId, 0)).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço na mochila para guardar a arma substituída.',
    });
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeUndefined();
  });

  it('não desequipa para a stash quando a mochila está cheia', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);

    // 44 cartões 1×1 completam as 44 células livres da mochila 8×6.
    expect(system.addLoot('item_keycard', 44)).toBe(true);
    system.setStashAvailable(false);

    expect(system.unequipWeapon()).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço na mochila — use LARGAR NO CHÃO para soltar a arma.',
    });
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(countStash(system, 'weapon_smg')).toBe(0);
  });

  it('recusa acoplar mod que está na stash e aceita o da mochila', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const stashOpticId = stashId(system, 'mod_optic');
    system.setStashAvailable(false);

    expect(system.attachMod(stashOpticId, 'optic')).toBe(false);
    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(system.getAttachedMods().optic).toBeNull();
    expect(findEntry(system.getStash(), 'mod_optic')).toBeDefined();

    system.setStashAvailable(true);
    expect(system.moveItem('stash', 'backpack', stashOpticId)).toBe(true);
    system.setStashAvailable(false);

    expect(system.attachMod(stashOpticId, 'optic')).toBe(true);
    expect(system.getAttachedMods().optic?.instanceId).toBe(stashOpticId);
    expect(findEntry(system.getBackpack(), 'mod_optic')).toBeUndefined();
  });
});

describe('InventorySystem — consumo e grants com a stash travada', () => {
  it('recusa usar consumível da stash', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const stashMedkitId = stashId(system, 'item_medkit');
    const stashBefore = countStash(system, 'item_medkit');
    system.setStashAvailable(false);

    expect(system.useItem(stashMedkitId)).toBe(false);

    expect(toasts.at(-1)).toEqual(LOCKED_TOAST);
    expect(countStash(system, 'item_medkit')).toBe(stashBefore);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
  });

  it('equipamento básico não deposita excedente na stash travada', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);

    // Base 5,5 + 448×0,06 = 32,38 kg: mochila básica no teto de 32,4 kg.
    expect(system.addLoot('ammo_12g', 448)).toBe(true);
    const stashMedkitsBefore = countStash(system, 'item_medkit');
    system.setStashAvailable(false);

    system.applyBasicKit({
      equipPistol: false,
      ammo9mm: 0,
      ammo12g: 0,
      medkits: 2,
    });

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço na mochila para o equipamento básico.',
    });
    expect(countStash(system, 'item_medkit')).toBe(stashMedkitsBefore);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
  });
});

describe('InventorySystem — save com a stash travada', () => {
  it('a flag não persiste no save (é estado de sessão da UI/gameplay)', () => {
    const { system } = makeSystem({
      initialSave: makeGridSave([]),
    });

    system.setStashAvailable(false);
    const save = system.createSaveData();

    expect('stashAvailable' in save).toBe(false);
    expect(save.stash.items).toHaveLength(0);
  });
});
