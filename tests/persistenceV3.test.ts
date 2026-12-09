import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../src/shared/items';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  createDefaultBackpack,
  createDefaultSave,
  parseSave,
  serializeSave,
} from '../src/shared/persistence';
import type {
  SaveData,
  SaveV1,
  SaveV2,
  SaveV3,
} from '../src/shared/persistence';
import { SAVE_V3_FIXTURE } from './fixtures/etapa3';

const FIXED_NOW = (): Date => new Date('2026-12-09T12:00:00.000Z');

function requireOk(raw: unknown): SaveV3 {
  const parsed = parseSave(raw);
  if (!parsed.ok) {
    throw new Error(parsed.reason);
  }
  return parsed.save;
}

function collectInstanceIds(instance: ItemInstance, into: string[]): void {
  into.push(instance.instanceId);

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        collectInstanceIds(mod, into);
      }
    }
  }
}

function collectSaveIds(save: SaveV3): string[] {
  const ids: string[] = [];

  for (const entry of save.stash.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const entry of save.backpack.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const weapon of save.loadout.weapons) {
    if (weapon) {
      collectInstanceIds(weapon, ids);
    }
  }

  return ids;
}

function clonedFixture(): SaveV3 {
  return JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as SaveV3;
}

describe('chaves e versão do save', () => {
  it('mantém as chaves físicas da v1 e sobe apenas a versão lógica', () => {
    expect(SAVE_VERSION).toBe(3);
    expect(SAVE_STORAGE_KEY).toBe('side-extraction:save:v1');
    expect(SAVE_BACKUP_KEY).toBe('side-extraction:save:v1:backup');
    expect(SAVE_CORRUPT_KEY).toBe('side-extraction:save:v1:corrupt');
  });
});

describe('SaveV3 — defaults e round-trip', () => {
  it('createDefaultSave gera v3 com mochila kit e raidWasActive=false', () => {
    const save = createDefaultSave({ now: FIXED_NOW });

    expect(save.version).toBe(3);
    expect(save.savedAt).toBe(FIXED_NOW().toISOString());
    expect(save.raidWasActive).toBe(false);
    expect(save.stash.items).toHaveLength(18);
    expect(save.backpack.width).toBe(8);
    expect(save.backpack.height).toBe(6);
    expect(save.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
    ]);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(save.loadout.weapons[1]).toBeNull();
    expect(save.loadout.activeIndex).toBe(0);
  });

  it('createDefaultSave não repete instanceIds entre stash, mochila e loadout', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    const ids = collectSaveIds(save);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('faz round-trip da fixture v3 sem perder campos', () => {
    const parsed = requireOk(serializeSave(SAVE_V3_FIXTURE));

    expect(parsed).toEqual(SAVE_V3_FIXTURE);
    expect(parsed.version).toBe(3);
    expect(parsed.raidWasActive).toBe(false);
  });

  it('preserva raidWasActive=true no round-trip', () => {
    const active: SaveV3 = { ...clonedFixture(), raidWasActive: true };
    const parsed = requireOk(serializeSave(active));

    expect(parsed).toEqual(active);
    expect(parsed.raidWasActive).toBe(true);
  });

  it('nunca lança para entradas corrompidas', () => {
    const inputs: unknown[] = [
      '{ not json',
      '',
      null,
      undefined,
      42,
      [],
      { version: 3 },
      { version: 3, savedAt: 'ontem', stash: SAVE_V3_FIXTURE.stash },
    ];

    for (const input of inputs) {
      expect(() => parseSave(input)).not.toThrow();
      expect(parseSave(input).ok).toBe(false);
    }
  });
});

describe('migração v1/v2 → v3', () => {
  it('migra v1: arma para o slot 0, stash preservada, mochila kit e raidWasActive=false', () => {
    const legacy: SaveV1 = {
      version: 1,
      savedAt: '2026-12-07T12:00:00.000Z',
      stash: {
        width: 12,
        height: 8,
        items: [
          {
            // Colide com o id padrão da mochila para exercitar `takenIds`.
            instance: { instanceId: 'kit-0001', defId: 'loot_scrap', quantity: 1 },
            x: 0,
            y: 0,
          },
          {
            instance: { instanceId: 'stash-pistol', defId: 'weapon_pistol', quantity: 1 },
            x: 2,
            y: 0,
          },
        ],
      },
      loadout: {
        weapon: { instanceId: 'legacy-shotgun', defId: 'weapon_shotgun', quantity: 1 },
      },
    };

    const parsed = requireOk(JSON.stringify(legacy));

    expect(parsed.version).toBe(3);
    expect(parsed.savedAt).toBe(legacy.savedAt);
    expect(parsed.stash).toEqual(legacy.stash);
    expect(parsed.loadout.weapons[0]?.instanceId).toBe('legacy-shotgun');
    expect(parsed.loadout.weapons[1]).toBeNull();
    expect(parsed.loadout.activeIndex).toBe(0);
    expect(parsed.raidWasActive).toBe(false);
    expect(parsed.backpack.width).toBe(8);
    expect(parsed.backpack.height).toBe(6);
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
    ]);

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('migra v2: preserva os dois slots e o índice ativo', () => {
    const legacy: SaveV2 = {
      version: 2,
      savedAt: '2026-12-08T12:00:00.000Z',
      stash: SAVE_V3_FIXTURE.stash,
      loadout: {
        weapons: [
          { instanceId: 'v2-pistol', defId: 'weapon_pistol', quantity: 1 },
          { instanceId: 'v2-shotgun', defId: 'weapon_shotgun', quantity: 1 },
        ],
        activeIndex: 1,
      },
    };

    const parsed = requireOk(legacy);

    expect(parsed.version).toBe(3);
    expect(parsed.stash).toEqual(legacy.stash);
    expect(parsed.loadout.weapons[0]?.instanceId).toBe('v2-pistol');
    expect(parsed.loadout.weapons[1]?.instanceId).toBe('v2-shotgun');
    expect(parsed.loadout.activeIndex).toBe(1);
    expect(parsed.raidWasActive).toBe(false);
    expect(parsed.backpack.items).toHaveLength(3);

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('validação da mochila no save v3', () => {
  it('rejeita defId inexistente na mochila', () => {
    const bad: SaveV3 = {
      ...clonedFixture(),
      backpack: {
        width: 8,
        height: 6,
        items: [
          ...SAVE_V3_FIXTURE.backpack.items,
          {
            instance: { instanceId: 'bag-bad-def', defId: 'weapon_plasma', quantity: 1 },
            x: 3,
            y: 0,
          },
        ],
      },
    };

    const parsed = parseSave(bad);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('defId desconhecido');
    }
  });

  it('rejeita sobreposição e posição fora dos limites na mochila', () => {
    const overlapping: SaveV3 = {
      ...clonedFixture(),
      backpack: {
        width: 8,
        height: 6,
        items: [
          ...SAVE_V3_FIXTURE.backpack.items,
          {
            instance: { instanceId: 'bag-overlap', defId: 'loot_scrap', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    const overlapParsed = parseSave(overlapping);
    expect(overlapParsed.ok).toBe(false);
    if (!overlapParsed.ok) {
      expect(overlapParsed.reason).toContain('sobreposta');
    }

    const outOfBounds: SaveV3 = {
      ...clonedFixture(),
      backpack: {
        width: 8,
        height: 6,
        items: [
          ...SAVE_V3_FIXTURE.backpack.items,
          {
            instance: { instanceId: 'bag-out', defId: 'loot_scrap', quantity: 1 },
            x: 8,
            y: 0,
          },
        ],
      },
    };
    expect(parseSave(outOfBounds).ok).toBe(false);
  });

  it('rejeita dimensões divergentes da mochila', () => {
    const bad: SaveV3 = {
      ...clonedFixture(),
      backpack: { width: 12, height: 6, items: [] },
    };
    const parsed = parseSave(bad);

    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('dimensões inesperadas');
    }
  });

  it('rejeita instanceId duplicado entre mochila e stash', () => {
    const bad: SaveV3 = {
      ...clonedFixture(),
      backpack: {
        width: 8,
        height: 6,
        items: [
          ...SAVE_V3_FIXTURE.backpack.items,
          {
            instance: {
              instanceId: 'fixture-stash-scrap',
              defId: 'loot_scrap',
              quantity: 1,
            },
            x: 3,
            y: 0,
          },
        ],
      },
    };

    const parsed = parseSave(bad);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('instanceId duplicado');
    }
  });

  it('rejeita raidWasActive com tipo inválido', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>;
    raw['raidWasActive'] = 'sim';

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('raidWasActive');
    }
  });
});

describe('compatibilidade de escrita (InventorySystem/SaveSystem pré-WP7)', () => {
  it('serializeSave preenche mochila kit e raidWasActive quando o writer os omite', () => {
    const partial: SaveData = {
      version: 3,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V3_FIXTURE.stash,
      loadout: SAVE_V3_FIXTURE.loadout,
    };

    const parsed = requireOk(serializeSave(partial));

    expect(parsed.version).toBe(3);
    expect(parsed.stash).toEqual(partial.stash);
    expect(parsed.loadout).toEqual(partial.loadout);
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
    ]);
    expect(parsed.raidWasActive).toBe(false);

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('parseSave aceita v3 sem os campos novos e aplica defaults', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>;
    delete raw['backpack'];
    delete raw['raidWasActive'];

    const parsed = requireOk(raw);

    expect(parsed.backpack.items).toHaveLength(3);
    expect(parsed.raidWasActive).toBe(false);
  });

  it('createDefaultBackpack respeita IDs já usados', () => {
    const taken = new Set(['kit-0001', 'kit-0002', 'kit-0003']);
    const backpack = createDefaultBackpack({ takenIds: taken });

    const ids = backpack.items.map((entry) => entry.instance.instanceId);
    expect(ids).toHaveLength(3);
    for (const id of ids) {
      expect(taken.has(id)).toBe(false);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
