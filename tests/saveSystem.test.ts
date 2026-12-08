import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { SaveSystem } from '../src/game/systems/SaveSystem';
import type { StorageLike } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import type { ItemInstance } from '../src/shared/items';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_STORAGE_KEY,
  createDefaultSave,
  parseSave,
  serializeSave,
} from '../src/shared/persistence';
import type { SaveData, SaveV1 } from '../src/shared/persistence';

type StashItem = SaveV1['stash']['items'][number];

const FIXED_NOW = (): Date => new Date('2026-12-07T12:00:00.000Z');

function makeSave(
  items: readonly StashItem[] = [],
  weapon: ItemInstance | null = null,
): SaveData {
  return {
    version: 1,
    savedAt: '2026-12-07T12:00:00.000Z',
    stash: { width: 12, height: 8, items },
    loadout: { weapon },
  };
}

function weapon(instanceId: string, defId = 'weapon_smg'): ItemInstance {
  return { instanceId, defId, quantity: 1 };
}

class MemoryStorage implements StorageLike {
  readonly values = new Map<string, string>();
  writes = 0;

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.writes += 1;
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

function requireOk(raw: string | null): SaveData {
  const parsed = parseSave(raw);
  if (!parsed.ok) {
    throw new Error(parsed.reason);
  }
  return parsed.save;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('parseSave / serializeSave', () => {
  it('faz round-trip do save padrão', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    const parsed = parseSave(serializeSave(save));

    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }

    expect(parsed.save).toEqual(save);
    expect(parsed.save.stash.items).toHaveLength(18);
    expect(parsed.save.loadout.weapon?.defId).toBe('weapon_smg');
  });

  it('aceita arma com mods válidos no loadout', () => {
    const withMods: ItemInstance = {
      instanceId: 'weapon-1',
      defId: 'weapon_smg',
      quantity: 1,
      mods: {
        optic: { instanceId: 'mod-1', defId: 'mod_optic', quantity: 1 },
        muzzle: { instanceId: 'mod-2', defId: 'mod_suppressor', quantity: 1 },
      },
    };
    const save = makeSave([], withMods);
    const parsed = parseSave(serializeSave(save));

    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }

    expect(parsed.save).toEqual(save);
  });

  it('nunca lança para entradas corrompidas', () => {
    expect(parseSave('{ not json').ok).toBe(false);
    expect(parseSave('').ok).toBe(false);
    expect(parseSave(null).ok).toBe(false);
    expect(parseSave(undefined).ok).toBe(false);
    expect(parseSave(42).ok).toBe(false);
    expect(parseSave([]).ok).toBe(false);
  });

  it('rejeita versão desconhecida ou ausente', () => {
    const save = makeSave();
    const raw = JSON.parse(serializeSave(save)) as Record<string, unknown>;

    raw['version'] = 2;
    const unknown = parseSave(raw);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.reason).toContain('versão não suportada');
    }

    delete raw['version'];
    const missing = parseSave(raw);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.reason).toContain('versão ausente');
    }
  });

  it('rejeita defId inexistente', () => {
    const save = makeSave([
      {
        instance: { instanceId: 'x-1', defId: 'weapon_plasma', quantity: 1 },
        x: 0,
        y: 0,
      },
    ]);
    const parsed = parseSave(save);

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('defId desconhecido');
    }
  });

  it('rejeita item fora dos limites ou sobreposto', () => {
    const outOfBounds = makeSave([
      {
        instance: { instanceId: 'w-1', defId: 'weapon_shotgun', quantity: 1 },
        x: 9,
        y: 0,
      },
    ]);
    expect(parseSave(outOfBounds).ok).toBe(false);

    const overlapping = makeSave([
      {
        instance: { instanceId: 's-1', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 's-2', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
    ]);
    const parsed = parseSave(overlapping);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('sobreposta');
    }
  });

  it('rejeita quantidade zero, fracionária ou acima do stackMax', () => {
    for (const quantity of [0, -1, 1.5, 121]) {
      const save = makeSave([
        {
          instance: { instanceId: `ammo-${String(quantity)}`, defId: 'ammo_9mm', quantity },
          x: 0,
          y: 0,
        },
      ]);
      expect(parseSave(save).ok).toBe(false);
    }
  });

  it('rejeita instanceId duplicado entre stash e loadout', () => {
    const save = makeSave(
      [
        {
          instance: { instanceId: 'dup-1', defId: 'loot_scrap', quantity: 1 },
          x: 0,
          y: 0,
        },
      ],
      { instanceId: 'dup-1', defId: 'weapon_pistol', quantity: 1 },
    );

    expect(parseSave(save).ok).toBe(false);
  });

  it('rejeita mod no slot errado, mod desconhecido e mods em item não-arma', () => {
    const wrongSlot = makeSave(
      [],
      {
        instanceId: 'w-1',
        defId: 'weapon_smg',
        quantity: 1,
        mods: { muzzle: { instanceId: 'm-1', defId: 'mod_optic', quantity: 1 } },
      },
    );
    const wrongSlotParsed = parseSave(wrongSlot);
    expect(wrongSlotParsed.ok).toBe(false);
    if (!wrongSlotParsed.ok) {
      expect(wrongSlotParsed.reason).toContain('não pertence ao slot');
    }

    const unknownMod = makeSave(
      [],
      {
        instanceId: 'w-2',
        defId: 'weapon_smg',
        quantity: 1,
        mods: { optic: { instanceId: 'm-2', defId: 'mod_unknown', quantity: 1 } },
      },
    );
    expect(parseSave(unknownMod).ok).toBe(false);

    const modsOnLoot = makeSave([
      {
        instance: {
          instanceId: 'loot-1',
          defId: 'loot_scrap',
          quantity: 1,
          mods: { optic: { instanceId: 'm-3', defId: 'mod_optic', quantity: 1 } },
        },
        x: 0,
        y: 0,
      },
    ]);
    expect(parseSave(modsOnLoot).ok).toBe(false);
  });

  it('rejeita dimensões de grade divergentes e savedAt inválido', () => {
    const save = makeSave();
    const wrongGrid: Record<string, unknown> = {
      ...save,
      stash: { ...save.stash, width: 8 },
    };
    expect(parseSave(wrongGrid).ok).toBe(false);

    const wrongDate: Record<string, unknown> = { ...save, savedAt: 'ontem' };
    expect(parseSave(wrongDate).ok).toBe(false);
  });
});

describe('SaveSystem — carga e recuperação', () => {
  it('sem save, devolve os defaults', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });

    const save = system.load();
    expect(save.stash.items).toHaveLength(18);
    expect(save.loadout.weapon?.defId).toBe('weapon_smg');
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });

  it('faz round-trip de gravação e leitura', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const save = makeSave([], weapon('w-pistol', 'weapon_pistol'));

    expect(system.saveNow(save)).toBe(true);
    const loaded = system.load();

    expect(loaded.loadout.weapon?.instanceId).toBe('w-pistol');
    expect(loaded.loadout.weapon?.defId).toBe('weapon_pistol');
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
  });

  it('save corrompido vira SAVE_CORRUPT_KEY, limpa a principal e usa defaults com toast', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const toasts: ToastPayload[] = [];
    bus.on('ui:toast', (toast) => {
      toasts.push(toast);
    });

    const corrupt = '{"version":1,"stash":';
    storage.setItem(SAVE_STORAGE_KEY, corrupt);

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.stash.items).toHaveLength(18);
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe(corrupt);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(toasts.some((toast) => toast.tone === 'warning')).toBe(true);
  });

  it('save principal corrompido com backup válido recupera e republica o backup', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const toasts: ToastPayload[] = [];
    bus.on('ui:toast', (toast) => {
      toasts.push(toast);
    });

    const corrupt = '{"version":1,"stash":';
    const backupSave = makeSave([], weapon('w-backup', 'weapon_shotgun'));
    storage.setItem(SAVE_STORAGE_KEY, corrupt);
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(backupSave));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.loadout.weapon?.instanceId).toBe('w-backup');
    expect(save.loadout.weapon?.defId).toBe('weapon_shotgun');
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe(corrupt);
    expect(requireOk(storage.getItem(SAVE_STORAGE_KEY)).loadout.weapon?.instanceId).toBe(
      'w-backup',
    );
    expect(
      toasts.some(
        (toast) => toast.tone === 'warning' && toast.message.includes('Backup recuperado'),
      ),
    ).toBe(true);
  });

  it('save principal e backup inválidos caem nos defaults preservando o bruto', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const toasts: ToastPayload[] = [];
    bus.on('ui:toast', (toast) => {
      toasts.push(toast);
    });

    const corrupt = '{"version":1,"stash":';
    storage.setItem(SAVE_STORAGE_KEY, corrupt);
    storage.setItem(SAVE_BACKUP_KEY, '{ broken backup');

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.stash.items).toHaveLength(18);
    expect(save.loadout.weapon?.defId).toBe('weapon_smg');
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe(corrupt);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(
      toasts.some(
        (toast) => toast.tone === 'warning' && toast.message.includes('padrões'),
      ),
    ).toBe(true);
  });

  it('save principal ausente com backup válido também recupera o backup', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const backupSave = makeSave([], weapon('w-backup', 'weapon_pistol'));
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(backupSave));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.loadout.weapon?.instanceId).toBe('w-backup');
    expect(requireOk(storage.getItem(SAVE_STORAGE_KEY)).loadout.weapon?.instanceId).toBe(
      'w-backup',
    );
  });

  it('versão desconhecida é tratada como corrupção', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const raw = JSON.parse(serializeSave(makeSave())) as Record<string, unknown>;
    raw['version'] = 99;
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.stash.items).toHaveLength(18);
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe(JSON.stringify(raw));
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });

  it('não lança com storage quebrado e devolve defaults', () => {
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('read');
      },
      setItem: () => {
        throw new Error('write');
      },
      removeItem: () => {
        throw new Error('remove');
      },
    };
    const bus = new GameBus();
    const system = new SaveSystem({ storage: throwing, bus, now: FIXED_NOW });

    expect(() => system.load()).not.toThrow();
    expect(system.load().stash.items).toHaveLength(18);
    expect(system.saveNow(makeSave())).toBe(false);
    expect(() => system.reset()).not.toThrow();
  });

  it('sem storage (Node/ambiente bloqueado) opera só em memória', () => {
    const system = new SaveSystem({ storage: null, bus: new GameBus(), now: FIXED_NOW });

    expect(system.load().stash.items).toHaveLength(18);
    expect(system.saveNow(makeSave())).toBe(false);
    expect(() => system.reset()).not.toThrow();
  });
});

describe('SaveSystem — debounce, backup e reset', () => {  it('agenda com debounce de 250 ms e mantém só a última versão', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const first = makeSave([], weapon('w-first', 'weapon_pistol'));
    const second = makeSave([], weapon('w-second', 'weapon_shotgun'));

    system.schedule(first);
    vi.advanceTimersByTime(200);
    system.schedule(second);

    vi.advanceTimersByTime(249);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();

    vi.advanceTimersByTime(1);
    const loaded = requireOk(storage.getItem(SAVE_STORAGE_KEY));
    expect(loaded.loadout.weapon?.instanceId).toBe('w-second');
  });

  it('flush grava imediatamente e cancela o timer', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });

    system.schedule(makeSave([], weapon('w-flush', 'weapon_pistol')));
    system.flush();

    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    vi.advanceTimersByTime(250);
    expect(storage.writes).toBe(1);
  });

  it('copia o save anterior válido para o backup antes de sobrescrever', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });

    system.saveNow(makeSave([], weapon('w-a', 'weapon_pistol')));
    system.saveNow(makeSave([], weapon('w-b', 'weapon_shotgun')));

    const backup = requireOk(storage.getItem(SAVE_BACKUP_KEY));
    expect(backup.loadout.weapon?.instanceId).toBe('w-a');

    const main = requireOk(storage.getItem(SAVE_STORAGE_KEY));
    expect(main.loadout.weapon?.instanceId).toBe('w-b');
  });

  it('não copia lixo para o backup quando a principal está corrompida', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    storage.setItem(SAVE_STORAGE_KEY, '{ broken');

    expect(system.saveNow(makeSave([], weapon('w-ok', 'weapon_pistol')))).toBe(true);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(requireOk(storage.getItem(SAVE_STORAGE_KEY)).loadout.weapon?.instanceId).toBe('w-ok');
  });

  it('RESET SAVE limpa as três chaves e o pendente', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(makeSave()));
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(makeSave()));
    storage.setItem(SAVE_CORRUPT_KEY, 'old');

    system.schedule(makeSave());
    system.reset();

    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBeNull();

    vi.advanceTimersByTime(250);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });
});

describe('Integração InventorySystem + SaveSystem', () => {
  it('preserva stash/loadout entre sessões e não persiste a mochila', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: savesA.load(),
      saveSink: savesA,
      now: FIXED_NOW,
    });

    const pistol = inventoryA
      .getStash()
      .items.find((entry) => entry.instance.defId === 'weapon_pistol');
    const shotgun = inventoryA
      .getStash()
      .items.find((entry) => entry.instance.defId === 'weapon_shotgun');
    if (!pistol || !shotgun) {
      throw new Error('Save padrão sem pistol/shotgun');
    }

    expect(inventoryA.equipWeapon(pistol.instance.instanceId)).toBe(true);
    expect(inventoryA.moveItem('stash', 'backpack', shotgun.instance.instanceId)).toBe(true);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(inventoryB.getEquippedWeapon()?.defId).toBe('weapon_pistol');

    const stashDefs = inventoryB.getStash().items.map((entry) => entry.instance.defId);
    expect(stashDefs).toContain('weapon_smg');
    expect(stashDefs).not.toContain('weapon_shotgun');

    const backpackDefs = inventoryB
      .getBackpack()
      .items.map((entry) => entry.instance.defId);
    expect(backpackDefs).toEqual(['item_medkit', 'ammo_9mm', 'loot_scrap']);
  });
});
