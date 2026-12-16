import { beforeEach, describe, expect, it } from 'vitest';
import { SaveSystem } from '../src/game/systems/SaveSystem';
import { GameBus } from '../src/shared/gameBus';
import {
  LEGACY_MIGRATION_KEY,
  clearActiveSlot,
  createSlotSave,
  deleteSlotSave,
  getActiveSlot,
  migrateLegacySaveToSlot1,
  readAllSlotSummaries,
  readSlotSummary,
  resolveSlotStorage,
  setActiveSlot,
  summarizeSlotSave,
  type SlotStorage,
} from '../src/shared/saveSlots';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_SLOT_IDS,
  SAVE_STORAGE_KEY,
  createDefaultSave,
  parseSave,
  saveKeysForSlot,
  serializeSave,
} from '../src/shared/persistence';
import type { SaveV4 } from '../src/shared/persistence';
import { createEmptyAllocations } from '../src/shared/skills';

const NOW = new Date('2026-12-15T10:00:00.000Z');

class MemoryStorage implements SlotStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

function makeSave(overrides: Partial<SaveV4> = {}): SaveV4 {
  return { ...createDefaultSave({ now: () => NOW }), ...overrides };
}

function creditsOf(raw: string | null): number | null {
  const parsed = parseSave(raw);
  return parsed.ok ? parsed.save.credits : null;
}

beforeEach(() => {
  clearActiveSlot();
});

describe('WP4.1 — chaves dos 3 slots', () => {
  it('são isoladas e derivadas da chave canônica', () => {
    expect(SAVE_SLOT_IDS).toEqual(['slot-1', 'slot-2', 'slot-3']);
    expect(saveKeysForSlot(null)).toEqual({
      main: SAVE_STORAGE_KEY,
      backup: SAVE_BACKUP_KEY,
      corrupt: SAVE_CORRUPT_KEY,
    });
    const one = saveKeysForSlot('slot-1');
    const two = saveKeysForSlot('slot-2');
    expect(one.main).toBe(`${SAVE_STORAGE_KEY}:slot-1`);
    expect(one.backup).toBe(`${SAVE_STORAGE_KEY}:slot-1:backup`);
    expect(one.corrupt).toBe(`${SAVE_STORAGE_KEY}:slot-1:corrupt`);
    expect(new Set([one.main, one.backup, one.corrupt, ...Object.values(two)]).size).toBe(6);
  });
});

describe('WP4.1 — migração gentil do save legado', () => {
  it('importa o legado para o slot-1 sem apagar a chave antiga', () => {
    const storage = new MemoryStorage();
    const legacy = makeSave({ credits: 777 });
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(legacy));

    expect(migrateLegacySaveToSlot1(storage)).toBe(true);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBe(serializeSave(legacy));

    const slot1 = readSlotSummary(storage, 'slot-1');
    expect(slot1.status).toBe('ready');
    expect(slot1.save?.credits).toBe(777);
    expect(storage.getItem(LEGACY_MIGRATION_KEY)).toBe('1');
  });

  it('é idempotente e não ressuscita o legado após apagar o slot-1', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(makeSave()));

    expect(migrateLegacySaveToSlot1(storage)).toBe(true);
    expect(migrateLegacySaveToSlot1(storage)).toBe(false);

    deleteSlotSave(storage, 'slot-1');
    expect(migrateLegacySaveToSlot1(storage)).toBe(false);
    expect(readSlotSummary(storage, 'slot-1').status).toBe('empty');
  });

  it('não sobrescreve um slot-1 já ocupado', () => {
    const storage = new MemoryStorage();
    const own = makeSave({ credits: 111 });
    storage.setItem(saveKeysForSlot('slot-1').main, serializeSave(own));
    storage.setItem(SAVE_STORAGE_KEY, serializeSave(makeSave({ credits: 999 })));

    expect(migrateLegacySaveToSlot1(storage)).toBe(false);
    expect(readSlotSummary(storage, 'slot-1').save?.credits).toBe(111);
  });

  it('recupera o legado pelo backup quando a principal está corrompida', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, '{ broken');
    storage.setItem(SAVE_BACKUP_KEY, serializeSave(makeSave({ credits: 321 })));

    expect(migrateLegacySaveToSlot1(storage)).toBe(true);
    expect(readSlotSummary(storage, 'slot-1').save?.credits).toBe(321);
  });

  it('não migrate nada quando não há legado válido', () => {
    const storage = new MemoryStorage();
    storage.setItem(SAVE_STORAGE_KEY, '{ broken');

    expect(migrateLegacySaveToSlot1(storage)).toBe(false);
    expect(storage.getItem(LEGACY_MIGRATION_KEY)).toBeNull();
  });
});

describe('WP4.1 — leitura, criação e apagamento de slots', () => {
  it('reporta VAZIO / íntegro / corrompido por slot', () => {
    const storage = new MemoryStorage();
    expect(readAllSlotSummaries(storage).map((s) => s.status)).toEqual([
      'empty',
      'empty',
      'empty',
    ]);

    createSlotSave(storage, 'slot-2', () => NOW);
    storage.setItem(saveKeysForSlot('slot-3').main, '{ broken');

    const all = readAllSlotSummaries(storage);
    expect(all.map((s) => s.status)).toEqual(['empty', 'ready', 'corrupt']);
    expect(all[1]?.label).toBe('SLOT 2');
  });

  it('APAGAR limpa somente os três artefatos do slot escolhido', () => {
    const storage = new MemoryStorage();
    createSlotSave(storage, 'slot-1', () => NOW);
    createSlotSave(storage, 'slot-2', () => NOW);
    setActiveSlot('slot-2');
    storage.setItem(saveKeysForSlot('slot-1').backup, 'backup-1');
    storage.setItem(saveKeysForSlot('slot-1').corrupt, 'corrupt-1');

    deleteSlotSave(storage, 'slot-1');

    const keys1 = Object.values(saveKeysForSlot('slot-1'));
    expect(keys1.map((key) => storage.getItem(key))).toEqual([null, null, null]);
    expect(readSlotSummary(storage, 'slot-2').status).toBe('ready');
    // Apagar um slot diferente do ativo não altera o slot em uso.
    expect(getActiveSlot()).toBe('slot-2');
  });

  it('apagar o slot ativo limpa a seleção em memória', () => {
    const storage = new MemoryStorage();
    createSlotSave(storage, 'slot-3', () => NOW);
    setActiveSlot('slot-3');
    deleteSlotSave(storage, 'slot-3');
    expect(getActiveSlot()).toBeNull();
  });

  it('resumo inclui nível/XP, CR, extrações, bioma, data e abandono', () => {
    const save = makeSave({
      progression: { xp: 450, level: 4, unspentPoints: 3, allocated: createEmptyAllocations() },
      credits: 1234,
      biomeProgress: { extractions: 7, unlocked: ['industrial', 'mall'] },
      raidWasActive: true,
    });
    const summary = summarizeSlotSave(save);

    expect(summary).toEqual({
      level: 4,
      xp: 450,
      credits: 1234,
      extractions: 7,
      biome: 'Shopping Soterrado',
      savedAt: NOW.toISOString(),
      abandoned: true,
    });
  });

  it('resolveSlotStorage devolve null fora do navegador', () => {
    expect(resolveSlotStorage()).toBeNull();
  });
});

describe('WP4.1 — SaveSystem com slot isolado', () => {
  it('grava/relê apenas as chaves do slot informado', () => {
    const storage = new MemoryStorage();
    const saveA = new SaveSystem({
      storage,
      bus: new GameBus(),
      now: () => NOW,
      slot: 'slot-1',
    });
    const saveB = new SaveSystem({
      storage,
      bus: new GameBus(),
      now: () => NOW,
      slot: 'slot-2',
    });
    const save = makeSave({ credits: 55 });

    expect(saveA.saveNow(save)).toBe(true);
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();
    expect(creditsOf(storage.getItem(saveKeysForSlot('slot-1').main))).toBe(55);
    expect(storage.getItem(saveKeysForSlot('slot-2').main)).toBeNull();

    const defaultSave = saveB.load();
    expect(defaultSave.stash.items).toEqual([]); // default P5.1, sem herdar o slot-1
    expect(defaultSave.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(defaultSave.backpack?.items).toHaveLength(3);
    expect(saveA.load().credits).toBe(55);
  });

  it('sem slot explícito herda o slot ativo, e com slot:null força o legado', () => {
    const storage = new MemoryStorage();
    setActiveSlot('slot-3');
    const inherited = new SaveSystem({ storage, bus: new GameBus(), now: () => NOW });
    inherited.saveNow(makeSave({ credits: 42 }));

    expect(storage.getItem(saveKeysForSlot('slot-3').main)).not.toBeNull();
    expect(storage.getItem(SAVE_STORAGE_KEY)).toBeNull();

    const legacy = new SaveSystem({
      storage,
      bus: new GameBus(),
      now: () => NOW,
      slot: null,
    });
    legacy.saveNow(makeSave({ credits: 9 }));
    expect(creditsOf(storage.getItem(SAVE_STORAGE_KEY))).toBe(9);
  });

  it('o HARD RESET global também limpa os artefatos dos slots', () => {
    const storage = new MemoryStorage();
    const system = new SaveSystem({
      storage,
      bus: new GameBus(),
      now: () => NOW,
      slot: 'slot-2',
    });
    system.saveNow(makeSave());
    expect(storage.getItem(saveKeysForSlot('slot-2').main)).not.toBeNull();

    system.hardReset();

    expect(Object.values(saveKeysForSlot('slot-2')).map((key) => storage.getItem(key))).toEqual([
      null,
      null,
      null,
    ]);
  });
});
