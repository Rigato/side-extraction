import { afterEach, describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { SaveSystem } from '../src/game/systems/SaveSystem';
import type { StorageLike } from '../src/game/systems/SaveSystem';
import { createDefaultBaseWings } from '../src/shared/baseExpansion';
import { createDefaultBiomeProgress } from '../src/shared/biomes';
import { STARTING_CREDITS } from '../src/shared/economy';
import { createDefaultProgression } from '../src/shared/skills';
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
    biomeProgress: createDefaultBiomeProgress(),
    progression: createDefaultProgression(),
    baseWings: createDefaultBaseWings(),
    preRaidBuff: null,
    petUnlocked: false,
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

/**
 * Fixture explícita P5.1 para testes de persistência que precisam de duas
 * armas na stash, SMG equipada e kit legado 8×6 (o default novo é vazio/6×5).
 */
function legacyIntegrationSave(): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: {
      width: 12,
      height: 8,
      items: [
        {
          instance: { instanceId: 'int-stash-pistol', defId: 'weapon_pistol', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'int-stash-shotgun', defId: 'weapon_shotgun', quantity: 1 },
          x: 2,
          y: 0,
        },
      ],
    },
    backpack: {
      width: 8,
      height: 6,
      items: [
        {
          instance: { instanceId: 'int-bag-medkit', defId: 'item_medkit', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'int-bag-ammo', defId: 'ammo_9mm', quantity: 60 },
          x: 1,
          y: 0,
        },
        {
          instance: { instanceId: 'int-bag-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 2,
          y: 0,
        },
      ],
    },
    loadout: {
      weapons: [
        { instanceId: 'int-weapon-smg', defId: 'weapon_smg', quantity: 1 },
        null,
      ],
      activeIndex: 0,
      equipment: {
        ...base.loadout.equipment,
        backpack: {
          instanceId: 'int-eq-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
    },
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

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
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
    expect(parsed.save.stash.items).toEqual([]);
    // P5.3: Pochete 3×3, Pet bloqueado e 100 CR.
    expect(parsed.save.backpack).toMatchObject({ width: 3, height: 3 });
    expect(parsed.save.backpack.items).toHaveLength(3);
    expect(parsed.save.petUnlocked).toBe(false);
    expect(parsed.save.credits).toBe(STARTING_CREDITS);
    expect(
      parsed.save.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([1, 1]);
    expect(
      parsed.save.backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')
        ?.instance.quantity,
    ).toBe(120);
    expect(parsed.save.raidWasActive).toBe(false);
    expect(parsed.save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(parsed.save.loadout.weapons[1]).toBeNull();
    expect(parsed.save.loadout.activeIndex).toBe(0);
    expect(loadoutEquipBackpack(parsed.save)).toBe('equip_backpack_pouch');
  });

  it('round-trip do save padrão P5.3 não viola stackMax de medkit', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    const parsed = parseSave(serializeSave(save));

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.save).toEqual(save);
    expect(parsed.save.backpack.items).toHaveLength(3);
    expect(
      parsed.save.backpack.items.filter(
        (entry) => entry.instance.defId === 'item_medkit',
      ),
    ).toHaveLength(2);
    expect(
      parsed.save.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .every((entry) => entry.instance.quantity === 1),
    ).toBe(true);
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
    expect(save.stash.items).toEqual([]);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(save.loadout.weapons[1]).toBeNull();
    expect(save.loadout.activeIndex).toBe(0);
    expect(loadoutEquipBackpack(save)).toBe('equip_backpack_pouch');
    expect(save.backpack?.width).toBe(3);
    expect(save.backpack?.height).toBe(3);
    expect(save.backpack?.items).toHaveLength(3);
    expect(save.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(save.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    expect(save.credits).toBe(STARTING_CREDITS);
    expect(save.credits).toBe(100);
    expect(save.petUnlocked).toBe(false);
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

    expect(save.stash.items).toEqual([]);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(save.backpack?.items).toHaveLength(3);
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

    expect(save.stash.items).toEqual([]);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(save.backpack?.items).toHaveLength(3);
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

    expect(save.stash.items).toEqual([]);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(save.backpack?.items).toHaveLength(3);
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
    expect(system.load().stash.items).toEqual([]);
    expect(system.saveNow(makeSave())).toBe(false);
    expect(() => system.reset()).not.toThrow();
  });

  it('sem storage (Node/ambiente bloqueado) opera só em memória', () => {
    const system = new SaveSystem({ storage: null, bus: new GameBus(), now: FIXED_NOW });

    expect(system.load().stash.items).toEqual([]);
    expect(system.load().loadout.weapons[0]?.defId).toBe('weapon_pistol');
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
    expect(savesA.saveNow(legacyIntegrationSave())).toBe(true);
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
    expect(savesA.saveNow(legacyIntegrationSave())).toBe(true);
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
    expect(inventoryA.getCredits()).toBe(STARTING_CREDITS - 80);
    inventoryA.saveNow();

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: savesB.load(),
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(inventoryB.getCredits()).toBe(STARTING_CREDITS - 80);
    expect(inventoryB.getInventoryUiState().credits).toBe(STARTING_CREDITS - 80);
  });
});

describe('SaveSystem — cofre do Pet entre sessões (WP1.4)', () => {
  it('persiste o safeGrid no localStorage e o devolve na sessão seguinte', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      // P5.3: Pet liberado no perfil de teste (o bloqueio tem cobertura própria).
      initialSave: { ...savesA.load(), petUnlocked: true },
      saveSink: savesA,
      now: FIXED_NOW,
    });

    const medkit = inventoryA
      .getBackpack()
      .items.find((entry) => entry.instance.defId === 'item_medkit');
    expect(medkit).toBeDefined();

    expect(
      inventoryA.moveSafeItem('toSafe', medkit?.instance.instanceId ?? ''),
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
    ).toEqual(['item_medkit']);
    expect(inventoryB.isPetUnlocked()).toBe(true);
    expect(inventoryB.createSaveData().petUnlocked).toBe(true);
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
    expect(loaded.petUnlocked).toBe(false);
    const raw = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(raw['safeGrid']).toEqual({ width: 2, height: 2, items: [] });
    expect(raw['petUnlocked']).toBe(false);
  });

  it('persiste itens 1×2 no cofre 2×2 entre sessões', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: { ...savesA.load(), petUnlocked: true },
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
    // Save antigo não tinha `petUnlocked`: precisa ser inferido pelo cofre.
    delete raw['petUnlocked'];
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));

    const loaded = system.load();

    // P5.3: save antigo com itens no cofre (sem `petUnlocked`) infere Pet liberado.
    expect(loaded.safeGrid).toEqual({ width: 2, height: 2, items: legacyItems });
    expect(loaded.petUnlocked).toBe(true);
    expect(system.saveNow(loaded)).toBe(true);

    const stored = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored['safeGrid']).toEqual({ width: 2, height: 2, items: legacyItems });
    expect(stored['petUnlocked']).toBe(true);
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

describe('HARD RESET — todas as chaves de save/run, defaults e áudio preservado', () => {
  it('reset/hardReset remove principal, backup, corrompido, auxiliares save/run/profile e mantém áudio', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(makeSave()));
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(makeSave()));
    storage.setItem(SAVE_CORRUPT_KEY, '{ corrupt');
    storage.setItem('side-extraction:save:v2', 'legacy');
    storage.setItem('side-extraction:run:v1', 'run-state');
    storage.setItem('side-extraction:profile:v1', 'profile-state');
    storage.setItem('side-extraction:audio:v1', '{"muted":true}');

    const system = new SaveSystem({ storage, bus: new GameBus(), now: FIXED_NOW });
    system.hardReset();

    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBeNull();
    expect(storage.getItem('side-extraction:save:v2')).toBeNull();
    expect(storage.getItem('side-extraction:run:v1')).toBeNull();
    expect(storage.getItem('side-extraction:profile:v1')).toBeNull();
    expect(storage.getItem('side-extraction:audio:v1')).toBe('{"muted":true}');
  });

  it('InventorySystem.resetSave limpa todas as chaves e recria o perfil default no abrigo e na raid', () => {
    for (const inRaid of [false, true]) {
      const storage = new MemoryStorage();
      const bus = new GameBus();
      const toasts: ToastPayload[] = [];
      bus.on('ui:toast', (toast) => toasts.push(toast));

      const saves = new SaveSystem({ storage, bus, now: FIXED_NOW });
      const initial = makeSave(
        [],
        [weapon('old-w0', 'weapon_smg'), weapon('old-w1', 'weapon_pistol')],
        1,
      );
      storage.setItem(SAVE_STORAGE_KEY, serializeSave(initial));
      storage.setItem(SAVE_BACKUP_KEY, serializeSave(initial));
      storage.setItem(SAVE_CORRUPT_KEY, '{ corrupt');
      storage.setItem('side-extraction:run:v1', 'run-state');
      storage.setItem('side-extraction:audio:v1', '{"volume":0.5}');

      const inventory = new InventorySystem({
        bus,
        initialSave: saves.load(),
        saveSink: saves,
        now: FIXED_NOW,
      });
      expect(inventory.buyItem('offer_item_medkit')).toBe(true);
      expect(inventory.getCredits()).toBe(STARTING_CREDITS - 80);
      if (inRaid) {
        inventory.setStashAvailable(false);
        inventory.setRaidWasActive(true);
      }

      inventory.resetSave();

      expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
      expect(storage.getItem(SAVE_BACKUP_KEY)).toBeNull();
      expect(storage.getItem(SAVE_CORRUPT_KEY)).toBeNull();
      expect(storage.getItem('side-extraction:run:v1')).toBeNull();
      expect(storage.getItem('side-extraction:audio:v1')).toBe('{"volume":0.5}');

      expect(inventory.getCredits()).toBe(STARTING_CREDITS);
      expect(inventory.getStash().items).toEqual([]);
      expect(inventory.getBackpack().items).toHaveLength(3);
      expect(inventory.getBackpack().width).toBe(3);
      expect(inventory.getBackpack().height).toBe(3);
      expect(inventory.getBackpack().items.map((entry) => entry.instance.defId).sort()).toEqual([
        'ammo_9mm',
        'item_medkit',
        'item_medkit',
      ]);
      expect(inventory.getBeltGrid()).toBeNull();
      expect(inventory.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
      expect(inventory.isPetUnlocked()).toBe(false);
      expect(inventory.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
      expect(inventory.getWeaponSlots()[1]).toBeNull();
      expect(inventory.getActiveWeaponSlot()).toBe(0);
      expect(inventory.getEquipment().armor).toBeNull();
      expect(inventory.getEquipment().helmet).toBeNull();
      expect(inventory.getEquipment().belt).toBeNull();
      expect(inventory.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');
      expect(inventory.getRaidWasActive()).toBe(false);
      expect(toasts.at(-1)).toMatchObject({ tone: 'success' });
      expect(toasts.at(-1)?.message).toContain('HARD RESET');

      // Reabrir sem save recria o perfil default do zero (sem aviso de corrupção).
      const reloadBus = new GameBus();
      const reloadToasts: ToastPayload[] = [];
      reloadBus.on('ui:toast', (toast) => reloadToasts.push(toast));
      const reloaded = new SaveSystem({
        storage,
        bus: reloadBus,
        now: FIXED_NOW,
      }).load();
      expect(reloaded.credits).toBe(STARTING_CREDITS);
      expect(reloaded.stash.items).toEqual([]);
      expect(reloaded.backpack).toMatchObject({ width: 3, height: 3 });
      expect(reloaded.backpack?.items).toHaveLength(3);
      expect(reloaded.safeGrid).toEqual({ width: 2, height: 2, items: [] });
      expect(reloaded.petUnlocked).toBe(false);
      expect(reloaded.loadout.weapons[0]?.defId).toBe('weapon_pistol');
      expect(reloaded.loadout.weapons[1]).toBeNull();
      expect(reloaded.loadout.equipment?.backpack?.defId).toBe('equip_backpack_pouch');
      expect(reloadToasts).toHaveLength(0);
    }
  });
});

describe('F1 — loadout equipado no Abrigo sobrevive ao flush + nova run', () => {
  it('preserva os dois slots, activeIndex, mods e durabilidade no restart (sem cair em backup/default)', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const sniper: ItemInstance = {
      instanceId: 'base-new-sniper',
      defId: 'weapon_sniper',
      quantity: 1,
      durability: 50, // P5.3: maxDurability do sniper é 60
      mods: {
        stock: { instanceId: 'base-mod-stock', defId: 'mod_stock_light', quantity: 1 },
      },
    };
    const rifle: ItemInstance = {
      instanceId: 'base-new-rifle',
      defId: 'weapon_rifle',
      quantity: 1,
      durability: 33,
      mods: {
        optic: { instanceId: 'base-mod-optic', defId: 'mod_optic', quantity: 1 },
      },
    };
    const baseSave = makeSave(
      [
        { instance: sniper, x: 0, y: 0 },
        { instance: rifle, x: 6, y: 0 },
      ],
      [weapon('old-slot0', 'weapon_smg'), weapon('old-slot1', 'weapon_pistol')],
      0,
    );
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(baseSave));
    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: savesA.load(),
      saveSink: savesA,
      now: FIXED_NOW,
    });

    expect(inventoryA.equipWeapon('base-new-sniper', 0)).toBe(true);
    expect(inventoryA.equipWeapon('base-new-rifle', 1)).toBe(true);
    expect(inventoryA.switchWeapon(0)).toBe(true);
    // Simula `restartRun`: flush síncrono antes do scene.restart e descarte.
    inventoryA.saveNow();
    inventoryA.dispose();
    savesA.dispose();

    const busB = new GameBus();
    const toastsB: ToastPayload[] = [];
    busB.on('ui:toast', (toast) => toastsB.push(toast));
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const loaded = savesB.load();
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: loaded,
      saveSink: savesB,
      now: FIXED_NOW,
    });

    expect(toastsB).toHaveLength(0);
    expect(inventoryB.getActiveWeaponSlot()).toBe(0);
    const [slot0, slot1] = inventoryB.getWeaponSlots();
    expect(slot0?.instanceId).toBe('base-new-sniper');
    expect(slot0?.defId).toBe('weapon_sniper');
    expect(slot0?.durability).toBe(50);
    expect(slot0?.mods?.stock?.defId).toBe('mod_stock_light');
    expect(slot1?.instanceId).toBe('base-new-rifle');
    expect(slot1?.defId).toBe('weapon_rifle');
    expect(slot1?.durability).toBe(33);
    expect(slot1?.mods?.optic?.defId).toBe('mod_optic');
    // As armas antigas voltaram para a stash, não para o loadout.
    const stashIds = inventoryB.getStash().items.map((entry) => entry.instance.instanceId);
    expect(stashIds).toEqual(expect.arrayContaining(['old-slot0', 'old-slot1']));
    expect(stashIds).not.toContain('base-new-sniper');
    expect(stashIds).not.toContain('base-new-rifle');
  });

  it('save v4 P1 legado abre sem toast de corrupção e preserva stash/loadout', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const toasts: ToastPayload[] = [];
    bus.on('ui:toast', (toast) => toasts.push(toast));
    const legacy = {
      version: 4,
      savedAt: '2026-12-08T10:00:00.000Z',
      stash: {
        width: 12,
        height: 8,
        items: [
          {
            instance: {
              instanceId: 'p1-stash-pistol',
              defId: 'weapon_pistol',
              quantity: 1,
              mods: {
                muzzle: {
                  instanceId: 'p1-mod-sup',
                  defId: 'mod_suppressor',
                  quantity: 1,
                },
              },
            },
            x: 0,
            y: 0,
          },
        ],
      },
      backpack: {
        width: 8,
        height: 6,
        items: [
          {
            instance: { instanceId: 'p1-bag-med', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
      belt: { width: 3, height: 1, items: [] },
      safeGrid: {
        width: 2,
        height: 1,
        items: [
          {
            instance: { instanceId: 'p1-safe-ammo', defId: 'ammo_9mm', quantity: 15 },
            x: 1,
            y: 0,
          },
        ],
      },
      loadout: {
        weapons: [
          {
            instanceId: 'p1-weapon-smg',
            defId: 'weapon_smg',
            quantity: 1,
            mods: {
              optic: {
                instanceId: 'p1-mod-optic',
                defId: 'mod_optic',
                quantity: 1,
              },
            },
          },
          { instanceId: 'p1-weapon-shotgun', defId: 'weapon_shotgun', quantity: 1 },
        ],
        activeIndex: 1,
        equipment: {
          armor: { instanceId: 'p1-eq-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          belt: { instanceId: 'p1-eq-belt', defId: 'equip_belt_basic', quantity: 1 },
          backpack: {
            instanceId: 'p1-eq-bag',
            defId: 'equip_backpack_basic',
            quantity: 1,
          },
        },
      },
      raidWasActive: false,
      credits: 900,
    };
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const loaded = system.load();

    expect(toasts).toHaveLength(0);
    expect(storage.getItem(SAVE_CORRUPT_KEY)).toBeNull();
    expect(loaded.version).toBe(4);
    expect(loaded.credits).toBe(900);
    expect(loaded.loadout.weapons[0]?.instanceId).toBe('p1-weapon-smg');
    expect(loaded.loadout.weapons[0]?.mods?.optic?.defId).toBe('mod_optic');
    expect(loaded.loadout.weapons[1]?.instanceId).toBe('p1-weapon-shotgun');
    expect(loaded.loadout.activeIndex).toBe(1);
    expect(loaded.loadout.equipment?.helmet).toBeNull();
    expect(loaded.safeGrid).toEqual({
      width: 2,
      height: 2,
      items: [
        {
          instance: { instanceId: 'p1-safe-ammo', defId: 'ammo_9mm', quantity: 15 },
          x: 1,
          y: 0,
        },
      ],
    });
    // P5.3: save antigo com itens no cofre e sem petUnlocked infere liberado.
    expect(loaded.petUnlocked).toBe(true);
  });
});

describe('saveSystem — progressão RPG entre sessões (WP3.2)', () => {
  it('save v4 sem progression carrega com o padrão e regrava o campo', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const legacy = JSON.parse(
      serializeSave(createDefaultSave({ now: FIXED_NOW })),
    ) as Record<string, unknown>;
    delete legacy['progression'];
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const loaded = system.load();

    expect(loaded.progression).toEqual(createDefaultProgression());
    system.saveNow(loaded);
    const stored = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored['progression']).toEqual(createDefaultProgression());
  });

  it('persiste XP e talentos alocados após reload do InventorySystem', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const saves = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const inventory = new InventorySystem({
      bus,
      saveSink: saves,
      now: FIXED_NOW,
    });

    bus.emit('cmd:grantXp', { amount: 450 });
    bus.emit('cmd:allocateSkill', { nodeId: 'combat_reload' });
    inventory.saveNow();
    inventory.dispose();
    saves.dispose();

    const loaded = new SaveSystem({ storage, bus, now: FIXED_NOW }).load();
    const reloaded = new InventorySystem({
      bus,
      initialSave: loaded,
      saveSink: null,
      now: FIXED_NOW,
    });
    expect(reloaded.getProgression()).toMatchObject({
      xp: 450,
      level: 4,
      unspentPoints: 3,
    });
    expect(reloaded.getProgression().allocated.combat_reload).toBe(1);
  });
});

describe('saveSystem — Base 2D: alas, cofre 3×2 e buff (WP3.1)', () => {
  it('persiste alas, cofre 3×2 e preRaidBuff entre sessões', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const saves = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const base = createDefaultSave({ now: FIXED_NOW });
    // P5.3: custos novos (Ala2 10 scrap+3 elec; Ala3 12 scrap+8 elec+6 med;
    // upgrade 4 elec: total 22 scrap, 15 elec, 6 med; CR 1.200+3.200+900+250=5.550).
    const resources: StashItem[] = [];
    for (let index = 0; index < 22; index += 1) {
      resources.push({
        instance: { instanceId: `s-scrap-${index}`, defId: 'loot_scrap', quantity: 1 },
        x: index % 12,
        y: Math.floor(index / 12),
      });
    }
    for (let index = 0; index < 15; index += 1) {
      resources.push({
        instance: { instanceId: `s-elec-${index}`, defId: 'loot_electronics', quantity: 1 },
        x: index < 12 ? index : index - 12,
        y: index < 12 ? 2 : 4,
      });
    }
    for (let index = 0; index < 6; index += 1) {
      resources.push({
        instance: { instanceId: `s-med-${index}`, defId: 'loot_medsupplies', quantity: 1 },
        x: index,
        y: 6,
      });
    }
    const initial = {
      ...base,
      petUnlocked: true,
      credits: 6000,
      stash: {
        width: 12,
        height: 8,
        items: resources,
      },
      backpack: { width: 6, height: 5, items: [] },
    };
    const inventory = new InventorySystem({
      bus,
      initialSave: initial,
      saveSink: saves,
      now: FIXED_NOW,
    });

    expect(
      inventory
        .getStash()
        .items.filter((entry) => entry.instance.defId === 'loot_scrap'),
    ).toHaveLength(22);
    expect(inventory.unlockBaseWing(2)).toBe(true);
    expect(inventory.unlockBaseWing(3)).toBe(true);
    expect(inventory.upgradeDroneSafe()).toBe(true);
    expect(inventory.buyPreRaidBuff('resistance')).toBe(true);
    inventory.saveNow();
    inventory.dispose();
    saves.dispose();

    const loaded = new SaveSystem({ storage, bus, now: FIXED_NOW }).load();
    expect(loaded.baseWings).toEqual({ unlocked: [1, 2, 3] });
    expect(loaded.preRaidBuff).toEqual({ kind: 'resistance' });
    expect(loaded.safeGrid).toMatchObject({ width: 3, height: 2 });
    expect(loaded.petUnlocked).toBe(true);
    expect(loaded.credits).toBe(6000 - 1200 - 3200 - 900 - 250);

    const reloaded = new InventorySystem({
      bus,
      initialSave: loaded,
      saveSink: null,
      now: FIXED_NOW,
    });
    expect(reloaded.getBaseWings()).toEqual({ unlocked: [1, 2, 3] });
    expect(reloaded.getSafeGrid()).toMatchObject({ width: 3, height: 2 });
    expect(reloaded.isPetUnlocked()).toBe(true);
    expect(reloaded.getPreRaidBuff()).toEqual({ kind: 'resistance' });
    expect(reloaded.consumePreRaidBuff()).toEqual({ kind: 'resistance' });
    expect(reloaded.createSaveData().preRaidBuff).toBeNull();
  });

  it('save v4 legado sem baseWings/preRaidBuff carrega defaults e regrava os campos', () => {
    const storage = new MemoryStorage();
    const bus = new GameBus();
    const legacy = JSON.parse(
      serializeSave(createDefaultSave({ now: FIXED_NOW })),
    ) as Record<string, unknown>;
    delete legacy['baseWings'];
    delete legacy['preRaidBuff'];
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(legacy));

    const system = new SaveSystem({ storage, bus, now: FIXED_NOW });
    const loaded = system.load();
    expect(loaded.baseWings).toEqual(createDefaultBaseWings());
    expect(loaded.preRaidBuff).toBeNull();

    system.saveNow(loaded);
    const stored = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(stored['baseWings']).toEqual({ unlocked: [1] });
    expect(stored['preRaidBuff']).toBeNull();
  });
});

describe('P5.3 — craft_pet_drone e persistência do petUnlocked entre sessões', () => {
  it('fabrica o Mini-Drone no abrigo, grava petUnlocked=true e o cofre funciona após reload', () => {
    const storage = new MemoryStorage();
    const busA = new GameBus();
    const savesA = new SaveSystem({ storage, bus: busA, now: FIXED_NOW });
    const materials: StashItem[] = [];
    for (let index = 0; index < 12; index += 1) {
      materials.push({
        instance: {
          instanceId: `pet-scrap-${index}`,
          defId: 'loot_scrap',
          quantity: 1,
        },
        x: index,
        y: 0,
      });
    }
    for (let index = 0; index < 8; index += 1) {
      materials.push({
        instance: {
          instanceId: `pet-elec-${index}`,
          defId: 'loot_electronics',
          quantity: 1,
        },
        x: index,
        y: 1,
      });
    }
    for (let index = 0; index < 4; index += 1) {
      materials.push({
        instance: {
          instanceId: `pet-med-${index}`,
          defId: 'loot_medsupplies',
          quantity: 1,
        },
        x: index,
        y: 3,
      });
    }
    const initial: SaveData = {
      ...createDefaultSave({ now: FIXED_NOW }),
      stash: { width: 12, height: 8, items: materials },
    };

    const inventoryA = new InventorySystem({
      bus: busA,
      initialSave: initial,
      saveSink: savesA,
      now: FIXED_NOW,
    });
    expect(inventoryA.isPetUnlocked()).toBe(false);
    expect(inventoryA.craftItem('craft_pet_drone')).toBe(true);
    expect(inventoryA.isPetUnlocked()).toBe(true);
    expect(inventoryA.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
    inventoryA.saveNow();
    inventoryA.dispose();
    savesA.dispose();

    const raw = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(raw['petUnlocked']).toBe(true);
    expect(raw['safeGrid']).toEqual({ width: 2, height: 2, items: [] });

    const busB = new GameBus();
    const savesB = new SaveSystem({ storage, bus: busB, now: FIXED_NOW });
    const loaded = savesB.load();
    expect(loaded.petUnlocked).toBe(true);
    const inventoryB = new InventorySystem({
      bus: busB,
      initialSave: loaded,
      saveSink: savesB,
      now: FIXED_NOW,
    });
    expect(inventoryB.isPetUnlocked()).toBe(true);
    const medkit = inventoryB
      .getBackpack()
      .items.find((item) => item.instance.defId === 'item_medkit');
    expect(medkit).toBeDefined();
    expect(
      inventoryB.moveSafeItem('toSafe', medkit?.instance.instanceId ?? ''),
    ).toBe(true);
    expect(inventoryB.getSafeGrid().items).toHaveLength(1);
    inventoryB.dispose();
    savesB.dispose();
  });
});
