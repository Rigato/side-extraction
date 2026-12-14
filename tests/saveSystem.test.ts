import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { SaveSystem } from '../src/game/systems/SaveSystem';
import type { StorageLike } from '../src/game/systems/SaveSystem';
import { STARTING_CREDITS } from '../src/shared/economy';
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
import type { SaveData, SaveV1, SaveV2 } from '../src/shared/persistence';

type StashItem = SaveV2['stash']['items'][number];

const FIXED_NOW = (): Date => new Date('2026-12-07T12:00:00.000Z');

function makeSave(
  items: readonly StashItem[] = [],
  weapons: [ItemInstance | null, ItemInstance | null] = [null, null],
  activeIndex: 0 | 1 = 0,
): SaveData {
  const slots: [ItemInstance | null, ItemInstance | null] = [
    weapons[0],
    weapons[1],
  ];

  return {
    version: 4,
    savedAt: '2026-12-07T12:00:00.000Z',
    stash: { width: 12, height: 8, items },
    backpack: { width: 8, height: 6, items: [] },
    belt: { width: 3, height: 1, items: [] },
    safeGrid: { width: 2, height: 2, items: [] },
    loadout: {
      weapons: slots,
      activeIndex,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: {
          instanceId: 'w-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
    },
    raidWasActive: false,
    credits: STARTING_CREDITS,
  };
}

function makeV1Save(
  items: readonly StashItem[] = [],
  weapon: ItemInstance | null = null,
): SaveV1 {
  return {
    version: 1,
    savedAt: '2026-12-07T12:00:00.000Z',
    stash: { width: 12, height: 8, items },
    loadout: { weapon },
  };
}

function activeWeaponOf(save: SaveData): ItemInstance | null {
  return save.loadout.weapons[save.loadout.activeIndex];
}

/** defId da mochila equipada, quando o writer/parser a inclui. */
function loadoutEquipBackpack(save: SaveData): string | undefined {
  return save.loadout.equipment?.backpack?.defId;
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
    expect(parsed.save.version).toBe(4);
    expect(parsed.save.stash.items).toHaveLength(20);
    expect(parsed.save.backpack.items).toHaveLength(3);
    expect(parsed.save.raidWasActive).toBe(false);
    expect(parsed.save.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(parsed.save.loadout.weapons[1]).toBeNull();
    expect(parsed.save.loadout.activeIndex).toBe(0);
    expect(loadoutEquipBackpack(parsed.save)).toBe('equip_backpack_basic');
  });

  it('faz round-trip de dois slots com o índice ativo preservado', () => {
    const save = makeSave(
      [],
      [weapon('w-smg', 'weapon_smg'), weapon('w-shotgun', 'weapon_shotgun')],
      1,
    );
    const parsed = parseSave(serializeSave(save));

    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }

    expect(parsed.save).toEqual(save);
    expect(activeWeaponOf(parsed.save)?.instanceId).toBe('w-shotgun');
  });

  it('migra SaveV1 para v4 levando a arma para o slot 0 e preservando a stash', () => {
    const stashItems: StashItem[] = [
      {
        instance: { instanceId: 'loot-1', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'pistol-stash', defId: 'weapon_pistol', quantity: 1 },
        x: 2,
        y: 0,
      },
    ];
    const legacy = makeV1Save(stashItems, weapon('w-legacy', 'weapon_shotgun'));
    const parsed = parseSave(JSON.stringify(legacy));

    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }

    expect(parsed.save.version).toBe(4);
    // 2 itens originais + armadura + cinto básicos (migração aditiva E5).
    expect(parsed.save.stash.items).toHaveLength(4);
    expect(parsed.save.stash.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'equip_belt_basic',
      'equip_body_armor_basic',
      'loot_scrap',
      'weapon_pistol',
    ]);
    expect(parsed.save.backpack.items).toHaveLength(3);
    expect(parsed.save.raidWasActive).toBe(false);
    expect(parsed.save.loadout.weapons[0]?.instanceId).toBe('w-legacy');
    expect(parsed.save.loadout.weapons[1]).toBeNull();
    expect(parsed.save.loadout.activeIndex).toBe(0);
  });

  it('normaliza activeIndex quando o slot ativo está vazio', () => {
    const save = makeSave([], [null, weapon('w-slot-1', 'weapon_pistol')], 0);
    const parsed = parseSave(save);

    if (!parsed.ok) {
      throw new Error(parsed.reason);
    }

    expect(parsed.save.loadout.activeIndex).toBe(1);
    expect(activeWeaponOf(parsed.save)?.instanceId).toBe('w-slot-1');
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
    const save = makeSave([], [withMods, null]);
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

    raw['version'] = 99;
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
      [{ instanceId: 'dup-1', defId: 'weapon_pistol', quantity: 1 }, null],
    );

    expect(parseSave(save).ok).toBe(false);
  });

  it('rejeita os dois slots com a mesma arma ou array de tamanho errado', () => {
    const duplicated = makeSave(
      [],
      [
        weapon('w-same', 'weapon_smg'),
        weapon('w-same', 'weapon_smg'),
      ],
    );
    expect(parseSave(duplicated).ok).toBe(false);

    const shortArray = makeSave();
    const raw = JSON.parse(serializeSave(shortArray)) as Record<string, unknown>;
    raw['loadout'] = {
      weapons: [{ instanceId: 'w-only', defId: 'weapon_smg', quantity: 1 }],
      activeIndex: 0,
    };
    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('dois slots');
    }
  });

  it('rejeita activeIndex fora de 0/1 e arma inválida no slot', () => {
    const invalidIndex = makeSave();
    const rawIndex = JSON.parse(serializeSave(invalidIndex)) as Record<string, unknown>;
    rawIndex['loadout'] = {
      weapons: [null, null],
      activeIndex: 2,
    };
    const indexParsed = parseSave(rawIndex);
    expect(indexParsed.ok).toBe(false);
    if (!indexParsed.ok) {
      expect(indexParsed.reason).toContain('activeIndex');
    }

    const invalidWeapon = makeSave();
    const rawWeapon = JSON.parse(serializeSave(invalidWeapon)) as Record<string, unknown>;
    rawWeapon['loadout'] = {
      weapons: [
        { instanceId: 'w-bad', defId: 'loot_scrap', quantity: 1 },
        null,
      ],
      activeIndex: 0,
    };
    expect(parseSave(rawWeapon).ok).toBe(false);
  });

  it('rejeita mod no slot errado, mod desconhecido e mods em item não-arma', () => {
    const wrongSlot = makeSave(
      [],
      [
        {
          instanceId: 'w-1',
          defId: 'weapon_smg',
          quantity: 1,
          mods: { muzzle: { instanceId: 'm-1', defId: 'mod_optic', quantity: 1 } },
        },
        null,
      ],
    );
    const wrongSlotParsed = parseSave(wrongSlot);
    expect(wrongSlotParsed.ok).toBe(false);
    if (!wrongSlotParsed.ok) {
      expect(wrongSlotParsed.reason).toContain('não pertence ao slot');
    }

    const unknownMod = makeSave(
      [],
      [
        {
          instanceId: 'w-2',
          defId: 'weapon_smg',
          quantity: 1,
          mods: { optic: { instanceId: 'm-2', defId: 'mod_unknown', quantity: 1 } },
        },
        null,
      ],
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
    expect(save.stash.items).toHaveLength(20);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(save.loadout.weapons[1]).toBeNull();
    expect(save.loadout.activeIndex).toBe(0);
    expect(loadoutEquipBackpack(save)).toBe('equip_backpack_basic');
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
  });

  it('faz round-trip de gravação e leitura', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const save = makeSave([], [weapon('w-pistol', 'weapon_pistol'), null]);

    expect(system.saveNow(save)).toBe(true);
    const loaded = system.load();

    expect(activeWeaponOf(loaded)?.instanceId).toBe('w-pistol');
    expect(activeWeaponOf(loaded)?.defId).toBe('weapon_pistol');
    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    expect(requireOk(storage.getItem(SAVE_STORAGE_KEY)).version).toBe(4);
  });

  it('lê save v1 da mesma chave, migra para v4 e regrava na versão nova', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const legacy = makeV1Save(
      [
        {
          instance: { instanceId: 'loot-v1', defId: 'loot_scrap', quantity: 1 },
          x: 0,
          y: 0,
        },
      ],
      weapon('w-v1', 'weapon_shotgun'),
    );
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));

    const loaded = system.load();
    expect(loaded.version).toBe(4);
    // 1 item original + armadura + cinto básicos (migração aditiva E5).
    expect(loaded.stash.items).toHaveLength(3);
    expect(loaded.loadout.weapons[0]?.instanceId).toBe('w-v1');
    expect(loaded.loadout.weapons[1]).toBeNull();
    expect(loaded.loadout.activeIndex).toBe(0);
    expect(loaded.backpack).toBeDefined();
    expect(loaded.backpack?.items).toHaveLength(3);
    expect(loadoutEquipBackpack(loaded)).toBe('equip_backpack_basic');
    expect(loaded.raidWasActive).toBe(false);

    // A migração é persistida já na carga (mesma chave física).
    const migratedRaw = storage.getItem(SAVE_STORAGE_KEY);
    expect(migratedRaw).not.toBeNull();
    const migrated = JSON.parse(migratedRaw ?? '{}') as Record<string, unknown>;
    expect(migrated['version']).toBe(4);

    expect(system.saveNow(loaded)).toBe(true);
    const persisted = storage.getItem(SAVE_STORAGE_KEY);
    expect(persisted).not.toBeNull();
    const raw = JSON.parse(persisted ?? '{}') as Record<string, unknown>;
    expect(raw['version']).toBe(4);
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

    expect(save.stash.items).toHaveLength(20);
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
    const backupSave = makeSave([], [weapon('w-backup', 'weapon_shotgun'), null]);
    storage.setItem(SAVE_STORAGE_KEY, corrupt);
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(backupSave));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(activeWeaponOf(save)?.instanceId).toBe('w-backup');
    expect(activeWeaponOf(save)?.defId).toBe('weapon_shotgun');
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBe(corrupt);
    expect(activeWeaponOf(requireOk(storage.getItem(SAVE_STORAGE_KEY)))?.instanceId).toBe(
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

    expect(save.stash.items).toHaveLength(20);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_smg');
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
    const backupSave = makeSave([], [weapon('w-backup', 'weapon_pistol'), null]);
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(backupSave));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(activeWeaponOf(save)?.instanceId).toBe('w-backup');
    expect(activeWeaponOf(requireOk(storage.getItem(SAVE_STORAGE_KEY)))?.instanceId).toBe(
      'w-backup',
    );
  });

  it('migra backup v1 ao recuperar e repõe a principal já em v4', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const legacy = makeV1Save([], weapon('w-backup-v1', 'weapon_pistol'));
    storage.setItem(SAVE_STORAGE_KEY, '{ broken');
    storage.setItem(SAVE_BACKUP_KEY, JSON.stringify(legacy));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.version).toBe(4);
    expect(save.backpack).toBeDefined();
    expect(save.backpack?.items).toHaveLength(3);
    expect(loadoutEquipBackpack(save)).toBe('equip_backpack_basic');
    expect(save.raidWasActive).toBe(false);
    expect(activeWeaponOf(save)?.instanceId).toBe('w-backup-v1');
    const mainRaw = storage.getItem(SAVE_STORAGE_KEY);
    expect(mainRaw).not.toBeNull();
    const raw = JSON.parse(mainRaw ?? '{}') as Record<string, unknown>;
    expect(raw['version']).toBe(4);
  });

  it('versão desconhecida é tratada como corrupção', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const raw = JSON.parse(serializeSave(makeSave())) as Record<string, unknown>;
    raw['version'] = 99;
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const save = system.load();

    expect(save.stash.items).toHaveLength(20);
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
    expect(system.load().stash.items).toHaveLength(20);
    expect(system.saveNow(makeSave())).toBe(false);
    expect(() => system.reset()).not.toThrow();
  });

  it('sem storage (Node/ambiente bloqueado) opera só em memória', () => {
    const system = new SaveSystem({ storage: null, bus: new GameBus(), now: FIXED_NOW });

    expect(system.load().stash.items).toHaveLength(20);
    expect(system.saveNow(makeSave())).toBe(false);
    expect(() => system.reset()).not.toThrow();
  });
});

describe('SaveSystem — debounce, backup e reset', () => {  it('agenda com debounce de 250 ms e mantém só a última versão', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const first = makeSave([], [weapon('w-first', 'weapon_pistol'), null]);
    const second = makeSave([], [weapon('w-second', 'weapon_shotgun'), null]);

    system.schedule(first);
    vi.advanceTimersByTime(200);
    system.schedule(second);

    vi.advanceTimersByTime(249);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();

    vi.advanceTimersByTime(1);
    const loaded = requireOk(storage.getItem(SAVE_STORAGE_KEY));
    expect(activeWeaponOf(loaded)?.instanceId).toBe('w-second');
  });

  it('flush grava imediatamente e cancela o timer', () => {
    vi.useFakeTimers();
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });

    system.schedule(makeSave([], [weapon('w-flush', 'weapon_pistol'), null]));
    system.flush();

    expect(storage.getItem(SAVE_STORAGE_KEY)).not.toBeNull();
    vi.advanceTimersByTime(250);
    expect(storage.writes).toBe(1);
  });

  it('copia o save anterior válido para o backup antes de sobrescrever', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });

    system.saveNow(makeSave([], [weapon('w-a', 'weapon_pistol'), null]));
    system.saveNow(makeSave([], [weapon('w-b', 'weapon_shotgun'), null]));

    const backup = requireOk(storage.getItem(SAVE_BACKUP_KEY));
    expect(activeWeaponOf(backup)?.instanceId).toBe('w-a');

    const main = requireOk(storage.getItem(SAVE_STORAGE_KEY));
    expect(activeWeaponOf(main)?.instanceId).toBe('w-b');
  });

  it('não copia lixo para o backup quando a principal está corrompida', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    storage.setItem(SAVE_STORAGE_KEY, '{ broken');

    expect(system.saveNow(makeSave([], [weapon('w-ok', 'weapon_pistol'), null]))).toBe(true);
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(activeWeaponOf(requireOk(storage.getItem(SAVE_STORAGE_KEY)))?.instanceId).toBe('w-ok');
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
  it('preserva stash/loadout/mochila entre sessões (save v3)', () => {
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
    expect(inventoryB.getActiveWeaponSlot()).toBe(1);
    expect(inventoryB.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(inventoryB.getWeaponSlots()[1]?.defId).toBe('weapon_pistol');

    const stashDefs = inventoryB.getStash().items.map((entry) => entry.instance.defId);
    expect(stashDefs).not.toContain('weapon_smg');
    expect(stashDefs).not.toContain('weapon_pistol');
    expect(stashDefs).not.toContain('weapon_shotgun');

    const backpackDefs = inventoryB
      .getBackpack()
      .items.map((entry) => entry.instance.defId);
    expect(backpackDefs).toEqual([
      'item_medkit',
      'ammo_9mm',
      'loot_scrap',
      'weapon_shotgun',
    ]);
  });

  it('persiste o slot ativo entre sessões', () => {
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
    if (!pistol) {
      throw new Error('Save padrão sem pistol');
    }

    expect(inventoryA.equipWeapon(pistol.instance.instanceId)).toBe(true);
    expect(inventoryA.getActiveWeaponSlot()).toBe(1);
    expect(inventoryA.switchWeapon(0)).toBe(true);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(inventoryB.getActiveWeaponSlot()).toBe(0);
    expect(inventoryB.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(inventoryB.getWeaponSlots()[1]?.defId).toBe('weapon_pistol');
  });

  it('persiste o saldo de CR entre sessões após venda e compra (WP0.4)', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: savesA.load(),
      saveSink: savesA,
      now: FIXED_NOW,
    });

    expect(inventoryA.getCredits()).toBe(STARTING_CREDITS);
    expect(inventoryA.buyItem('offer_item_medkit')).toBe(true);
    expect(inventoryA.getCredits()).toBe(STARTING_CREDITS - 60);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(inventoryB.getCredits()).toBe(STARTING_CREDITS - 60);
    expect(inventoryB.getInventoryUiState().credits).toBe(STARTING_CREDITS - 60);
  });
});

describe('SaveSystem — cofre do Pet entre sessões (WP1.4)', () => {
  it('persiste o safeGrid no localStorage e o devolve na sessão seguinte', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: savesA.load(),
      saveSink: savesA,
      now: FIXED_NOW,
    });

    const scrap = inventoryA
      .getBackpack()
      .items.find((entry) => entry.instance.defId === 'loot_scrap');
    expect(scrap).toBeDefined();

    expect(
      inventoryA.moveSafeItem('toSafe', scrap?.instance.instanceId ?? ''),
    ).toBe(true);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(
      inventoryB.getSafeGrid().items.map((entry) => entry.instance.defId),
    ).toEqual(['loot_scrap']);
    expect(inventoryB.createSaveData().safeGrid?.width).toBe(2);
    expect(inventoryB.createSaveData().safeGrid?.height).toBe(2);

    inventoryA.dispose();
    inventoryB.dispose();
  });

  it('save antigo na mesma chave migra e regrava com safeGrid vazio', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(makeV1Save()));

    const loaded = system.load();

    expect(loaded.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    const raw = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(raw['safeGrid']).toEqual({ width: 2, height: 2, items: [] });
  });

  it('persiste itens 1×2 no cofre 2×2 entre sessões', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: savesA.load(),
      saveSink: savesA,
      now: FIXED_NOW,
    });

    const medkitId = inventoryA
      .getBackpack()
      .items.find((entry) => entry.instance.defId === 'item_medkit')?.instance
      .instanceId;
    expect(medkitId).toBeDefined();
    expect(inventoryA.moveSafeItem('toSafe', medkitId ?? '')).toBe(true);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(inventoryB.getSafeGrid()).toEqual({
      width: 2,
      height: 2,
      items: [
        {
          instance: { instanceId: medkitId, defId: 'item_medkit', quantity: 1 },
          x: 0,
          y: 0,
        },
      ],
    });

    inventoryA.dispose();
    inventoryB.dispose();
  });

  it('migra um save 2×1 com itens e regrava o cofre como 2×2', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    const legacyItems = [
      {
        instance: { instanceId: 'safe-keycard', defId: 'item_keycard', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'safe-ammo', defId: 'ammo_9mm', quantity: 20 },
        x: 1,
        y: 0,
      },
    ];
    const raw = JSON.parse(serializeSave(makeSave())) as Record<string, unknown>;
    raw['safeGrid'] = { width: 2, height: 1, items: legacyItems };
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));

    const loaded = system.load();

    // A promoção acontece no parse (a versão lógica já é 4, então o SaveSystem
    // não regrava imediatamente); o próximo save persiste a grade 2×2.
    expect(loaded.safeGrid).toEqual({ width: 2, height: 2, items: legacyItems });
    expect(system.saveNow(loaded)).toBe(true);

    const stored = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored['safeGrid']).toEqual({ width: 2, height: 2, items: legacyItems });
  });
});


describe('saveSystem — capacete (P2.1)', () => {
  it('faz round-trip do capacete equipado e migra v4 sem helmet para null', () => {
    const base = makeSave();
    const withHelmet: SaveData = {
      ...base,
      loadout: {
        ...base.loadout,
        equipment: {
          ...(base.loadout.equipment ?? {
            armor: null,
            helmet: null,
            belt: null,
            backpack: null,
          }),
          helmet: {
            instanceId: 'helmet-save',
            defId: 'equip_helmet_tactical',
            quantity: 1,
          },
        },
      },
    };

    const parsed = requireOk(serializeSave(withHelmet));
    expect(parsed.loadout.equipment?.helmet?.defId).toBe('equip_helmet_tactical');

    const raw = JSON.parse(serializeSave(base)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    delete raw.loadout.equipment['helmet'];
    const legacy = requireOk(JSON.stringify(raw));
    expect(legacy.loadout.equipment?.helmet).toBeNull();
  });
});

describe('saveSystem — durabilidade (WP2.1)', () => {
  it('persiste durabilidade de arma/armadura no storage e preserva no load', () => {
    const storage = new MemoryStorage();
    const saveSystem = new SaveSystem({ storage, now: FIXED_NOW });
    const base = makeSave();
    const withDurability: SaveData = {
      ...base,
      loadout: {
        ...base.loadout,
        weapons: [
          {
            instanceId: 'w-dura',
            defId: 'weapon_pistol',
            quantity: 1,
            durability: 77,
          },
          null,
        ],
        equipment: {
          ...(base.loadout.equipment ?? {
            armor: null,
            helmet: null,
            belt: null,
            backpack: null,
          }),
          armor: {
            instanceId: 'armor-dura',
            defId: 'equip_body_armor_basic',
            quantity: 1,
            durability: 44,
          },
        },
      },
    };

    expect(saveSystem.saveNow(withDurability)).toBe(true);
    const loaded = saveSystem.load();
    expect(loaded.loadout.weapons[0]?.durability).toBe(77);
    expect(loaded.loadout.equipment?.armor?.durability).toBe(44);

    // Save legado sem o campo continua válido e carrega como cheio (undefined).
    const raw = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as {
      loadout: {
        weapons: Array<Record<string, unknown>>;
        equipment: { armor: Record<string, unknown> };
      };
    };
    const rawWeapon = raw.loadout.weapons[0];
    if (rawWeapon) {
      delete rawWeapon['durability'];
    }
    const rawArmor = raw.loadout.equipment.armor;
    if (rawArmor) {
      delete rawArmor['durability'];
    }
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));

    const legacy = saveSystem.load();
    expect(legacy.loadout.weapons[0]?.durability).toBeUndefined();
    expect(legacy.loadout.equipment?.armor?.durability).toBeUndefined();
  });
});
