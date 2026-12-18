import { describe, expect, it } from 'vitest';
import { createDefaultBaseWings } from '../src/shared/baseExpansion';
import { createDefaultBiomeProgress } from '../src/shared/biomes';
import {
  getItemDurability,
  getItemMaxDurability,
} from '../src/shared/durability';
import { STARTING_CREDITS } from '../src/shared/economy';
import type { EquipSlot, ItemInstance } from '../src/shared/items';
import {
  allocateSkill,
  applyXp,
  createDefaultProgression,
  type Progression,
} from '../src/shared/skills';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  createDefaultBackpack,
  createDefaultEquipment,
  createDefaultSave,
  createEmptyBelt,
  createEmptySafeGrid,
  parseSave,
  serializeSave,
} from '../src/shared/persistence';
import type {
  SaveData,
  SaveV1,
  SaveV2,
  SaveV3,
  SaveV4,
} from '../src/shared/persistence';
import { applyAbandonedRun } from '../src/shared/raid';
import { SAVE_V3_FIXTURE } from './fixtures/etapa3';
import { SAVE_V4_FIXTURE } from './fixtures/etapa4';

const FIXED_NOW = (): Date => new Date('2026-12-09T12:00:00.000Z');

function requireOk(raw: unknown): SaveV4 {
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

function collectSaveIds(save: SaveV4): string[] {
  const ids: string[] = [];

  for (const entry of save.stash.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const entry of save.backpack.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const entry of save.belt.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const entry of save.safeGrid.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const weapon of save.loadout.weapons) {
    if (weapon) {
      collectInstanceIds(weapon, ids);
    }
  }
  for (const instance of Object.values(save.loadout.equipment)) {
    if (instance) {
      collectInstanceIds(instance, ids);
    }
  }

  return ids;
}

function clonedFixture(): SaveV3 {
  return JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as SaveV3;
}

describe('chaves e versão do save', () => {
  it('mantém as chaves físicas da v1 e sobe apenas a versão lógica', () => {
    expect(SAVE_VERSION).toBe(4);
    expect(SAVE_STORAGE_KEY).toBe('side-extraction:save:v1');
    expect(SAVE_BACKUP_KEY).toBe('side-extraction:save:v1:backup');
    expect(SAVE_CORRUPT_KEY).toBe('side-extraction:save:v1:corrupt');
  });
});

describe('SaveV4 — defaults e round-trip', () => {
  it('createDefaultSave gera o save P5.3: stash vazia, pistola, Pochete 3×3 (12 kg), Pet bloqueado e 100 CR', () => {
    const save = createDefaultSave({ now: FIXED_NOW });

    expect(save.version).toBe(4);
    expect(save.savedAt).toBe(FIXED_NOW().toISOString());
    expect(save.raidWasActive).toBe(false);

    // Stash 100% vazia (P5.1).
    expect(save.stash).toEqual({ width: 12, height: 8, items: [] });

    // Loadout inicial: pistola no slot 0, resto vazio.
    expect(save.loadout.weapons).toHaveLength(2);
    expect(save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(save.loadout.weapons[1]).toBeNull();
    expect(save.loadout.activeIndex).toBe(0);
    expect(save.loadout.equipment.armor).toBeNull();
    expect(save.loadout.equipment.helmet).toBeNull();
    expect(save.loadout.equipment.belt).toBeNull();
    expect(save.loadout.equipment.backpack?.defId).toBe('equip_backpack_pouch');

    // Pochete 3×3 com exatamente 2 entradas (P5.9): 1 pilha de 2 medkits (1×1) + 120× 9mm (1×1) = 2/9.
    expect(save.backpack.width).toBe(3);
    expect(save.backpack.height).toBe(3);
    expect(save.backpack.items).toHaveLength(2);

    const medkitEntries = save.backpack.items.filter(
      (entry) => entry.instance.defId === 'item_medkit',
    );
    expect(medkitEntries).toHaveLength(1);
    expect(medkitEntries.map((entry) => entry.instance.quantity)).toEqual([2]);

    const ammoEntries = save.backpack.items.filter(
      (entry) => entry.instance.defId === 'ammo_9mm',
    );
    expect(ammoEntries).toHaveLength(1);
    expect(ammoEntries[0]?.instance.quantity).toBe(120);

    expect(
      save.backpack.items.map((entry) => entry.instance.defId).sort(),
    ).toEqual(['ammo_9mm', 'item_medkit']);
    expect(save.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(save.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    expect(save.credits).toBe(STARTING_CREDITS);
    expect(save.credits).toBe(100);
    expect(save.petUnlocked).toBe(false);
  });

  it('round-trip serializeSave → parseSave do save padrão P5.3 passa sem erro de stackMax', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    const parsed = parseSave(serializeSave(save));

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.save).toEqual(save);
    expect(parsed.save.stash.items).toEqual([]);
    expect(parsed.save.backpack).toEqual(save.backpack);
    expect(parsed.save.backpack.width).toBe(3);
    expect(parsed.save.backpack.height).toBe(3);
    expect(parsed.save.loadout.equipment.backpack?.defId).toBe('equip_backpack_pouch');
    expect(parsed.save.petUnlocked).toBe(false);
    expect(parsed.save.credits).toBe(100);
    expect(
      parsed.save.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([2]);
    expect(
      parsed.save.backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')
        ?.instance.quantity,
    ).toBe(120);
  });

  it('createDefaultEquipment mantém basic por default e aceita backpackDefId pouch/small', () => {
    const legacyDefault = createDefaultEquipment();
    expect(legacyDefault.backpack?.defId).toBe('equip_backpack_basic');
    expect(legacyDefault.armor).toBeNull();
    expect(legacyDefault.helmet).toBeNull();
    expect(legacyDefault.belt).toBeNull();

    const pouch = createDefaultEquipment({ backpackDefId: 'equip_backpack_pouch' });
    expect(pouch.backpack?.defId).toBe('equip_backpack_pouch');
    const small = createDefaultEquipment({ backpackDefId: 'equip_backpack_small' });
    expect(small.backpack?.defId).toBe('equip_backpack_small');
  });

  it('createDefaultBackpack mantém o grid padrão 8×6 para migração', () => {
    const backpack = createDefaultBackpack();

    expect(backpack.width).toBe(8);
    expect(backpack.height).toBe(6);
    expect(backpack.items).toHaveLength(2);
    expect(backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
    ]);
    expect(
      backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([2]);
    expect(
      backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')?.instance
        .quantity,
    ).toBe(120);
    expect(createEmptyBelt()).toEqual({ width: 3, height: 1, items: [] });
    expect(createEmptySafeGrid()).toEqual({ width: 2, height: 2, items: [] });
  });

  it('createDefaultSave não repete instanceIds entre stash, mochila, loadout e equipamento', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    const ids = collectSaveIds(save);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('faz round-trip da fixture v3 migrando para v4 com equipamento padrão', () => {
    const parsed = requireOk(serializeSave(SAVE_V3_FIXTURE));

    expect(parsed.version).toBe(4);
    expect(parsed.stash).toEqual(SAVE_V3_FIXTURE.stash);
    expect(parsed.backpack).toEqual(SAVE_V3_FIXTURE.backpack);
    expect(parsed.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(parsed.loadout.weapons).toEqual(SAVE_V3_FIXTURE.loadout.weapons);
    expect(parsed.loadout.activeIndex).toBe(SAVE_V3_FIXTURE.loadout.activeIndex);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(parsed.raidWasActive).toBe(false);
  });

  it('preserva raidWasActive=true e o equipamento no round-trip', () => {
    const active = { ...clonedFixture(), raidWasActive: true };
    const parsed = requireOk(serializeSave(active));

    expect(parsed.raidWasActive).toBe(true);
    expect(parsed.stash).toEqual(active.stash);
    expect(parsed.loadout.weapons).toEqual(active.loadout.weapons);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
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

describe('migração v1/v2/v3 → v4', () => {
  it('migra v1: arma para o slot 0, stash preservada + equipamento, mochila kit e raidWasActive=false', () => {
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

    expect(parsed.version).toBe(4);
    expect(parsed.savedAt).toBe(legacy.savedAt);
    // Migração aditiva (E5): os itens originais permanecem e entram armadura
    // e cinto básicos.
    expect(parsed.stash.items.map((entry) => entry.instance.defId)).toEqual(
      expect.arrayContaining([
        'loot_scrap',
        'weapon_pistol',
        'equip_body_armor_basic',
        'equip_belt_basic',
      ]),
    );
    expect(parsed.stash.items).toHaveLength(4);
    expect(parsed.loadout.weapons[0]?.instanceId).toBe('legacy-shotgun');
    expect(parsed.loadout.weapons[1]).toBeNull();
    expect(parsed.loadout.activeIndex).toBe(0);
    expect(parsed.raidWasActive).toBe(false);
    expect(parsed.backpack.width).toBe(8);
    expect(parsed.backpack.height).toBe(6);
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
    ]);
    expect(
      parsed.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([2]);
    expect(
      parsed.backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')
        ?.instance.quantity,
    ).toBe(120);
    expect(parsed.loadout.equipment.armor).toBeNull();
    expect(parsed.loadout.equipment.belt).toBeNull();
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');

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

    expect(parsed.version).toBe(4);
    expect(parsed.stash.items.map((entry) => entry.instance.defId)).toEqual(
      expect.arrayContaining(['equip_body_armor_basic', 'equip_belt_basic']),
    );
    expect(parsed.loadout.weapons[0]?.instanceId).toBe('v2-pistol');
    expect(parsed.loadout.weapons[1]?.instanceId).toBe('v2-shotgun');
    expect(parsed.loadout.activeIndex).toBe(1);
    expect(parsed.raidWasActive).toBe(false);
    expect(parsed.backpack.width).toBe(8);
    expect(parsed.backpack.height).toBe(6);
    expect(parsed.backpack.items).toHaveLength(2);
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
    ]);
    expect(
      parsed.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([2]);
    expect(
      parsed.backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')
        ?.instance.quantity,
    ).toBe(120);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('migra v3 completa: preserva mochila/flags e adiciona equipamento', () => {
    const parsed = requireOk(SAVE_V3_FIXTURE);

    expect(parsed.version).toBe(4);
    expect(parsed.backpack).toEqual(SAVE_V3_FIXTURE.backpack);
    // Cinto não existia antes da v0.3.2: nasce vazio.
    expect(parsed.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(parsed.loadout.activeIndex).toBe(SAVE_V3_FIXTURE.loadout.activeIndex);
    expect(parsed.stash.items).toHaveLength(SAVE_V3_FIXTURE.stash.items.length + 2);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('não duplica armadura/cinto quando a stash já os contém', () => {
    const withEquipment: SaveV3 = {
      ...clonedFixture(),
      stash: {
        ...SAVE_V3_FIXTURE.stash,
        items: [
          ...SAVE_V3_FIXTURE.stash.items,
          {
            instance: {
              instanceId: 'fixture-stash-armor',
              defId: 'equip_body_armor_basic',
              quantity: 1,
            },
            x: 3,
            y: 0,
          },
          {
            instance: {
              instanceId: 'fixture-stash-belt',
              defId: 'equip_belt_basic',
              quantity: 1,
            },
            x: 5,
            y: 0,
          },
        ],
      },
    };

    const parsed = requireOk(withEquipment);
    const defs = parsed.stash.items.map((entry) => entry.instance.defId);

    expect(defs.filter((defId) => defId === 'equip_body_armor_basic')).toHaveLength(1);
    expect(defs.filter((defId) => defId === 'equip_belt_basic')).toHaveLength(1);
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

describe('validação do equipamento no save v4', () => {
  it('faz round-trip da fixture v4 sem perder equipamento nem conteúdo do cinto', () => {
    const parsed = requireOk(serializeSave(SAVE_V4_FIXTURE));

    expect(parsed).toEqual(SAVE_V4_FIXTURE);
    expect(parsed.version).toBe(4);
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.belt.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'loot_scrap',
    ]);
  });

  it('preserva o cinto real no parse direto de v4 (sem serialize)', () => {
    const parsed = requireOk(SAVE_V4_FIXTURE);

    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
  });

  it('aceita v4 sem belt e aplica a grade vazia (tolerância de writer)', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete raw['belt'];

    const parsed = requireOk(raw);

    expect(parsed.belt).toEqual({ width: 3, height: 1, items: [] });
  });

  it('rejeita item 2×1 na grade do cinto com erro claro', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      belt: { items: unknown[] };
    };
    raw.belt.items = [
      {
        instance: { instanceId: 'belt-pistol', defId: 'weapon_pistol', quantity: 1 },
        x: 0,
        y: 0,
      },
    ];

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('apenas itens 1×1');
    }
  });

  it('rejeita sobreposição na grade do cinto', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      belt: { items: unknown[] };
    };
    raw.belt.items = [
      {
        instance: { instanceId: 'belt-a', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'belt-b', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
    ];

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('sobreposta');
    }
  });

  it('rejeita dimensões divergentes da grade do cinto', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      belt: { width: number; height: number };
    };
    raw.belt.width = 4;

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('dimensões inesperadas');
    }
  });

  it('rejeita item sem EquipmentDef no slot de equipamento', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['armor'] = {
      instanceId: 'bad-armor',
      defId: 'loot_scrap',
      quantity: 1,
    };

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('não é equipamento');
    }
  });

  it('rejeita equipamento no slot errado', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['armor'] = {
      instanceId: 'belt-in-armor',
      defId: 'equip_belt_basic',
      quantity: 1,
    };

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('loadout.equipment.armor');
    }
  });

  it('rejeita instanceId de equipamento duplicado na stash', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['armor'] = {
      instanceId: 'fixture-v4-stash-scrap',
      defId: 'equip_body_armor_basic',
      quantity: 1,
    };

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('instanceId duplicado');
    }
  });

  it('aceita v4 com equipamento ausente e aplica o default (mochila)', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    const loadout = raw['loadout'] as Record<string, unknown>;
    delete loadout['equipment'];

    const parsed = requireOk(raw);

    expect(parsed.loadout.equipment.armor).toBeNull();
    expect(parsed.loadout.equipment.helmet).toBeNull();
    expect(parsed.loadout.equipment.belt).toBeNull();
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
  });

  it('migra v4 sem helmet: campo ausente vira null e o resto fica intacto', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    delete raw.loadout.equipment['helmet'];

    const parsed = requireOk(raw);

    expect(parsed.loadout.equipment.helmet).toBeNull();
    expect(parsed.loadout.equipment.armor?.defId).toBe('equip_body_armor_basic');
    expect(parsed.loadout.equipment.belt?.defId).toBe('equip_belt_basic');
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.credits).toBe(SAVE_V4_FIXTURE.credits);
  });

  it('rejeita capacete no slot errado (mensagem aponta loadout.equipment.helmet)', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['helmet'] = {
      instanceId: 'armor-in-helmet',
      defId: 'equip_body_armor_basic',
      quantity: 1,
    };

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.reason).toContain('loadout.equipment.helmet');
    }
  });

  it('faz round-trip dos tiers: mochila 10×7, cinto 5×1 e capacete', () => {
    const save: SaveV4 = {
      ...SAVE_V4_FIXTURE,
      backpack: {
        width: 10,
        height: 7,
        items: [
          {
            instance: { instanceId: 'tier-bag-scrap', defId: 'loot_scrap', quantity: 1 },
            x: 9,
            y: 6,
          },
        ],
      },
      belt: {
        width: 5,
        height: 1,
        items: [
          {
            instance: { instanceId: 'tier-belt-ammo', defId: 'ammo_762', quantity: 10 },
            x: 4,
            y: 0,
          },
        ],
      },
      loadout: {
        ...SAVE_V4_FIXTURE.loadout,
        equipment: {
          armor: {
            instanceId: 'tier-armor',
            defId: 'equip_body_armor_heavy',
            quantity: 1,
          },
          helmet: {
            instanceId: 'tier-helmet',
            defId: 'equip_helmet_tactical',
            quantity: 1,
          },
          belt: {
            instanceId: 'tier-belt',
            defId: 'equip_belt_t3',
            quantity: 1,
          },
          backpack: {
            instanceId: 'tier-backpack',
            defId: 'equip_backpack_large',
            quantity: 1,
          },
        },
      },
    };

    const parsed = requireOk(serializeSave(save));

    expect(parsed.backpack).toEqual(save.backpack);
    expect(parsed.belt).toEqual(save.belt);
    expect(parsed.loadout.equipment.helmet?.defId).toBe('equip_helmet_tactical');
    expect(parsed.loadout.equipment.armor?.defId).toBe('equip_body_armor_heavy');
    expect(parsed.loadout.equipment.belt?.defId).toBe('equip_belt_t3');
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_large');
  });

  it('aceita cinto T2 4×1 e mochila compacta 6×5 em save v4', () => {
    const save: SaveV4 = {
      ...SAVE_V4_FIXTURE,
      backpack: { width: 6, height: 5, items: [] },
      belt: { width: 4, height: 1, items: [] },
      loadout: {
        ...SAVE_V4_FIXTURE.loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: {
            instanceId: 'tier2-belt',
            defId: 'equip_belt_t2',
            quantity: 1,
          },
          backpack: {
            instanceId: 'tier2-bag',
            defId: 'equip_backpack_small',
            quantity: 1,
          },
        },
      },
    };

    const parsed = requireOk(serializeSave(save));

    expect(parsed.belt).toEqual({ width: 4, height: 1, items: [] });
    expect(parsed.backpack).toEqual({ width: 6, height: 5, items: [] });
    expect(parsed.loadout.equipment.helmet).toBeNull();
  });
});

describe('compatibilidade de escrita (InventorySystem/SaveSystem pré-WP1)', () => {
  it('serializeSave preenche mochila kit, equipamento e raidWasActive quando o writer os omite', () => {
    const partial: SaveData = {
      version: 3,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V3_FIXTURE.stash,
      loadout: SAVE_V3_FIXTURE.loadout,
    };

    const parsed = requireOk(serializeSave(partial));

    expect(parsed.version).toBe(4);
    // serializeSave não mexe na stash: a migração aditiva é só do parse de
    // saves antigos (o jogador pode ter descartado os itens equipáveis).
    expect(parsed.stash).toEqual(partial.stash);
    expect(parsed.loadout.weapons).toEqual(partial.loadout.weapons);
    expect(parsed.loadout.activeIndex).toBe(partial.loadout.activeIndex);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
    ]);
    // A mochila básica (novo grid 6×5) é a grade usada quando o writer omite backpack.
    expect(parsed.backpack.width).toBe(6);
    expect(parsed.backpack.height).toBe(5);
    // Writer legado omite o cinto: serializeSave grava a grade vazia.
    expect(parsed.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(parsed.raidWasActive).toBe(false);

    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('parseSave aceita v3 sem os campos novos e aplica defaults', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>;
    delete raw['backpack'];
    delete raw['raidWasActive'];

    const parsed = requireOk(raw);

    expect(parsed.backpack.items).toHaveLength(2);
    expect(parsed.backpack.width).toBe(8);
    expect(parsed.backpack.height).toBe(6);
    expect(parsed.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
    ]);
    expect(
      parsed.backpack.items
        .filter((entry) => entry.instance.defId === 'item_medkit')
        .map((entry) => entry.instance.quantity),
    ).toEqual([2]);
    expect(
      parsed.backpack.items.find((entry) => entry.instance.defId === 'ammo_9mm')
        ?.instance.quantity,
    ).toBe(120);
    expect(parsed.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(parsed.raidWasActive).toBe(false);
  });

  it('createDefaultBackpack respeita IDs já usados', () => {
    const taken = new Set(['kit-0001', 'kit-0002', 'kit-0003']);
    const backpack = createDefaultBackpack({ takenIds: taken });

    const ids = backpack.items.map((entry) => entry.instance.instanceId);
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      expect(taken.has(id)).toBe(false);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('créditos (WP0.4) — migração aditiva na v4', () => {
  it('saves novos começam com STARTING_CREDITS (100 CR na P5.3)', () => {
    expect(STARTING_CREDITS).toBe(100);
    expect(createDefaultSave({ now: FIXED_NOW }).credits).toBe(STARTING_CREDITS);
  });

  it('saves antigos (v1/v3) sem credits recebem STARTING_CREDITS', () => {
    expect(requireOk(SAVE_V3_FIXTURE).credits).toBe(STARTING_CREDITS);

    const v1: SaveV1 = {
      version: 1,
      savedAt: '2026-12-07T12:00:00.000Z',
      stash: SAVE_V3_FIXTURE.stash,
      loadout: {
        weapon: { instanceId: 'legacy-gun', defId: 'weapon_pistol', quantity: 1 },
      },
    };
    expect(requireOk(v1).credits).toBe(STARTING_CREDITS);
  });

  it('preserva um saldo explícito no round-trip', () => {
    const save = { ...SAVE_V4_FIXTURE, credits: 1234 };
    const parsed = requireOk(serializeSave(save));

    expect(parsed.credits).toBe(1234);
  });

  it('writer legado que omite credits é preenchido pelo serializeSave', () => {
    const partial: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      backpack: SAVE_V4_FIXTURE.backpack,
      belt: SAVE_V4_FIXTURE.belt,
      loadout: SAVE_V4_FIXTURE.loadout,
      raidWasActive: false,
    };
    expect(requireOk(serializeSave(partial)).credits).toBe(STARTING_CREDITS);
  });

  it('rejeita credits inválido (negativo, fracionário, não-numérico)', () => {
    for (const credits of [-1, 1.5, '500', null, Number.NaN]) {
      const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
      raw['credits'] = Number.isNaN(credits as number) ? 'NaN' : credits;
      const parsed = parseSave(raw);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('credits');
      }
    }
  });
});

describe('SaveV4 — cofre do Pet / safeGrid (WP1.4)', () => {
  const EMPTY_SAFE = { width: 2, height: 2, items: [] } as const;

  it('createDefaultSave nasce com o cofre 2×2 vazio', () => {
    const save = createDefaultSave({ now: FIXED_NOW });

    expect(save.safeGrid).toEqual(EMPTY_SAFE);
    expect(save.version).toBe(4);
  });

  it('save sem safeGrid (v1..v4 antigos) é migrado para a grade 2×2 vazia', () => {
    const v1: SaveV1 = {
      version: 1,
      savedAt: '2026-12-07T12:00:00.000Z',
      stash: { width: 12, height: 8, items: [] },
      loadout: { weapon: null },
    };
    expect(requireOk(JSON.stringify(v1)).safeGrid).toEqual(EMPTY_SAFE);

    const v4 = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete v4['safeGrid'];
    expect(requireOk(v4).safeGrid).toEqual(EMPTY_SAFE);
  });

  it('faz round-trip do conteúdo do cofre com itens 1×2 e ids únicos', () => {
    const save: SaveV4 = {
      ...SAVE_V4_FIXTURE,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'safe-medkit', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
          {
            instance: { instanceId: 'safe-electronics', defId: 'loot_electronics', quantity: 1 },
            x: 1,
            y: 0,
          },
        ],
      },
    };

    const parsed = requireOk(serializeSave(save));

    expect(parsed.safeGrid).toEqual(save.safeGrid);
    const ids = collectSaveIds(parsed);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('promove um save 2×1 para 2×2 preservando os itens na mesma posição', () => {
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
    const legacy = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    legacy['safeGrid'] = { width: 2, height: 1, items: legacyItems };

    const parsed = requireOk(legacy);

    expect(parsed.safeGrid).toEqual({ width: 2, height: 2, items: legacyItems });
    // A migração é estritamente aditiva no cofre: nada mais muda no save.
    expect(parsed.stash).toEqual(SAVE_V4_FIXTURE.stash);
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.credits).toBe(SAVE_V4_FIXTURE.credits);

    // A promoção sobrevive a um novo round-trip (já gravada como 2×2).
    expect(requireOk(serializeSave(parsed)).safeGrid).toEqual(parsed.safeGrid);
  });

  it('serializeSave promove um SaveData legado 2×1 sem passar pelo parse', () => {
    const legacyItems = [
      {
        instance: { instanceId: 'safe-scrap', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
    ];
    const partial: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      backpack: SAVE_V4_FIXTURE.backpack,
      belt: SAVE_V4_FIXTURE.belt,
      safeGrid: { width: 2, height: 1, items: legacyItems },
      loadout: SAVE_V4_FIXTURE.loadout,
      raidWasActive: false,
      credits: SAVE_V4_FIXTURE.credits,
    };

    const parsed = requireOk(serializeSave(partial));

    expect(parsed.safeGrid).toEqual({ width: 2, height: 2, items: legacyItems });
  });

  it('rejeita armas no cofre e aceita itens 1×2 sem rotação', () => {
    const withWeapon = {
      ...SAVE_V4_FIXTURE,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'safe-pistol', defId: 'weapon_pistol', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    const weaponParsed = parseSave(withWeapon);
    expect(weaponParsed.ok).toBe(false);
    if (!weaponParsed.ok) {
      expect(weaponParsed.reason).toContain('arma');
    }

    const withShotgun = {
      ...SAVE_V4_FIXTURE,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'safe-shotgun', defId: 'weapon_shotgun', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    // Arma 4×2: a validação de limites barra antes da checagem de categoria.
    expect(parseSave(withShotgun).ok).toBe(false);

    const withMedkit = {
      ...SAVE_V4_FIXTURE,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'safe-medkit', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    const medkitParsed = requireOk(withMedkit);
    expect(medkitParsed.safeGrid.items.map((entry) => entry.instance.defId)).toEqual([
      'item_medkit',
    ]);
    expect(medkitParsed.safeGrid.items[0]).toMatchObject({ x: 0, y: 0 });
  });
});

describe('durabilidade no save v4 (aditiva e retrocompatível)', () => {
  it('preserva durability de arma, armadura e capacete no round-trip', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      stash: { items: Array<{ instance: Record<string, unknown> }> };
      loadout: {
        weapons: Array<Record<string, unknown> | null>;
        equipment: Record<string, Record<string, unknown> | null>;
      };
    };
    const stashArmor = raw.stash.items.find(
      (entry) => entry.instance['defId'] === 'equip_body_armor_basic',
    );
    expect(stashArmor).toBeDefined();
    if (stashArmor) {
      stashArmor.instance['durability'] = 33;
    }
    const weapon = raw.loadout.weapons[0];
    expect(weapon).not.toBeNull();
    if (weapon) {
      weapon['durability'] = 120;
    }
    const armor = raw.loadout.equipment['armor'];
    expect(armor).not.toBeNull();
    if (armor) {
      armor['durability'] = 45;
    }
    raw.loadout.equipment['helmet'] = {
      instanceId: 'fixture-v4-helmet',
      defId: 'equip_helmet_tactical',
      quantity: 1,
      durability: 45,
    };

    const parsed = requireOk(serializeSave(raw as unknown as SaveData));
    expect(parsed.loadout.weapons[0]?.durability).toBe(120);
    expect(parsed.loadout.equipment.armor?.durability).toBe(45);
    expect(parsed.loadout.equipment.helmet?.durability).toBe(45);
    expect(
      parsed.stash.items.find(
        (entry) => entry.instance.instanceId === 'fixture-v4-stash-armor',
      )?.instance.durability,
    ).toBe(33);

    // Durabilidade 0 é válida e também preservada.
    if (weapon) {
      weapon['durability'] = 0;
    }
    expect(requireOk(raw).loadout.weapons[0]?.durability).toBe(0);
  });

  it('save v4 antigo sem o campo carrega com durabilidade cheia sem alterar o objeto', () => {
    const parsed = requireOk(SAVE_V4_FIXTURE);
    expect(parsed).toEqual(SAVE_V4_FIXTURE);
    const weapon = parsed.loadout.weapons[0];
    expect(weapon?.durability).toBeUndefined();
    expect(weapon && getItemDurability(weapon)).toBe(240);
    expect(getItemMaxDurability(weapon?.defId ?? '')).toBe(240);
    expect(
      parsed.loadout.equipment.armor?.durability,
    ).toBeUndefined();
    expect(
      parsed.loadout.equipment.armor &&
        getItemDurability(parsed.loadout.equipment.armor),
    ).toBe(105);
  });

  it('rejeita durability negativa, fracionária, acima do máximo ou em item sem durabilidade', () => {
    const makeRaw = (
      target: 'weapon' | 'scrap',
      durability: unknown,
    ): Record<string, unknown> => {
      const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
        stash: { items: Array<{ instance: Record<string, unknown> }> };
        loadout: { weapons: Array<Record<string, unknown> | null> };
      };
      if (target === 'weapon') {
        const weapon = raw.loadout.weapons[0];
        if (weapon) {
          weapon['durability'] = durability;
        }
      } else {
        const scrap = raw.stash.items.find(
          (entry) => entry.instance['defId'] === 'loot_scrap',
        );
        if (scrap) {
          scrap.instance['durability'] = durability;
        }
      }
      return raw as unknown as Record<string, unknown>;
    };

    // P6.4: SMG agora tem teto 240 — 161 é válido (save antigo compatível) e
    // o limite de rejeição passa a ser > 240.
    for (const invalid of [-1, 1.5, '100', 241]) {
      const parsed = parseSave(makeRaw('weapon', invalid));
      expect(parsed.ok, String(invalid)).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('durabilidade');
      }
    }
    const legacy161 = parseSave(makeRaw('weapon', 161));
    expect(legacy161.ok).toBe(true);
    if (legacy161.ok) {
      expect(legacy161.save.loadout.weapons[0]?.durability).toBe(161);
    }

    const onScrap = parseSave(makeRaw('scrap', 1));
    expect(onScrap.ok).toBe(false);
    if (!onScrap.ok) {
      expect(onScrap.reason).toContain('sem durabilidade');
    }
  });
});

describe('compatibilidade de saves reais legados (v1–v4 P1/P2-A)', () => {
  it('abre save v4 antigo completo sem helmet/durability/stock/safeGrid 2×2 e preserva stash/loadout', () => {
    const legacy = {
      version: 4,
      savedAt: '2026-12-08T10:00:00.000Z',
      stash: {
        width: 12,
        height: 8,
        items: [
          {
            instance: {
              instanceId: 'legacy-stash-pistol',
              defId: 'weapon_pistol',
              quantity: 1,
              mods: {
                muzzle: {
                  instanceId: 'legacy-mod-sup',
                  defId: 'mod_suppressor',
                  quantity: 1,
                },
                magazine: {
                  instanceId: 'legacy-mod-mag',
                  defId: 'mod_extended_mag',
                  quantity: 1,
                },
              },
            },
            x: 0,
            y: 0,
          },
          {
            instance: {
              instanceId: 'legacy-stash-armor',
              defId: 'equip_body_armor_basic',
              quantity: 1,
            },
            x: 2,
            y: 0,
          },
          {
            instance: {
              instanceId: 'legacy-stash-belt',
              defId: 'equip_belt_basic',
              quantity: 1,
            },
            x: 4,
            y: 0,
          },
          {
            instance: {
              instanceId: 'legacy-stash-scrap',
              defId: 'loot_scrap',
              quantity: 1,
            },
            x: 6,
            y: 0,
          },
        ],
      },
      backpack: {
        width: 8,
        height: 6,
        items: [
          {
            instance: { instanceId: 'legacy-bag-med', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
      belt: {
        width: 3,
        height: 1,
        items: [
          {
            instance: { instanceId: 'legacy-belt-ammo', defId: 'ammo_9mm', quantity: 12 },
            x: 1,
            y: 0,
          },
        ],
      },
      safeGrid: {
        width: 2,
        height: 1,
        items: [
          {
            instance: { instanceId: 'legacy-safe-key', defId: 'item_keycard', quantity: 1 },
            x: 1,
            y: 0,
          },
        ],
      },
      loadout: {
        weapons: [
          {
            instanceId: 'legacy-weapon-smg',
            defId: 'weapon_smg',
            quantity: 1,
            mods: {
              optic: { instanceId: 'legacy-mod-optic', defId: 'mod_optic', quantity: 1 },
            },
          },
          {
            instanceId: 'legacy-weapon-shotgun',
            defId: 'weapon_shotgun',
            quantity: 1,
          },
        ],
        activeIndex: 1,
        equipment: {
          armor: {
            instanceId: 'legacy-eq-armor',
            defId: 'equip_body_armor_basic',
            quantity: 1,
          },
          belt: {
            instanceId: 'legacy-eq-belt',
            defId: 'equip_belt_basic',
            quantity: 1,
          },
          backpack: {
            instanceId: 'legacy-eq-bag',
            defId: 'equip_backpack_basic',
            quantity: 1,
          },
        },
      },
      raidWasActive: false,
      credits: 777,
    };

    const parsed = requireOk(legacy);

    expect(parsed.version).toBe(4);
    expect(parsed.loadout.equipment.helmet).toBeNull();
    expect(parsed.loadout.weapons[0]?.instanceId).toBe('legacy-weapon-smg');
    expect(parsed.loadout.weapons[0]?.mods?.optic?.defId).toBe('mod_optic');
    expect(parsed.loadout.weapons[1]?.instanceId).toBe('legacy-weapon-shotgun');
    expect(parsed.loadout.weapons[0]?.durability).toBeUndefined();
    expect(parsed.loadout.activeIndex).toBe(1);
    expect(parsed.loadout.equipment.armor?.instanceId).toBe('legacy-eq-armor');
    expect(parsed.loadout.equipment.belt?.instanceId).toBe('legacy-eq-belt');
    expect(parsed.loadout.equipment.backpack?.instanceId).toBe('legacy-eq-bag');
    expect(parsed.stash.items).toHaveLength(4);
    expect(parsed.stash.items[0]?.instance.mods?.muzzle?.defId).toBe('mod_suppressor');
    expect(parsed.backpack.items[0]?.instance.instanceId).toBe('legacy-bag-med');
    expect(parsed.belt.items[0]?.instance.instanceId).toBe('legacy-belt-ammo');
    expect(parsed.safeGrid).toEqual({
      width: 2,
      height: 2,
      items: [
        {
          instance: { instanceId: 'legacy-safe-key', defId: 'item_keycard', quantity: 1 },
          x: 1,
          y: 0,
        },
      ],
    });
    expect(parsed.credits).toBe(777);

    // Reabrir o JSON migrado não gera corrupção.
    expect(requireOk(serializeSave(parsed))).toEqual(parsed);
  });

  it('abre saves completos v1/v2/v3 sem os campos novos e aplica defaults aditivos', () => {
    const v1 = {
      version: 1,
      savedAt: '2026-12-06T10:00:00.000Z',
      stash: {
        width: 12,
        height: 8,
        items: [
          {
            instance: { instanceId: 'v1-scrap', defId: 'loot_scrap', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
      loadout: {
        weapon: { instanceId: 'v1-pistol', defId: 'weapon_pistol', quantity: 1 },
      },
    };
    const v2 = {
      version: 2,
      savedAt: '2026-12-07T10:00:00.000Z',
      stash: v1.stash,
      loadout: {
        weapons: [
          { instanceId: 'v2-smg', defId: 'weapon_smg', quantity: 1 },
          { instanceId: 'v2-shotgun', defId: 'weapon_shotgun', quantity: 1 },
        ],
        activeIndex: 1,
      },
    };
    const v3 = {
      version: 3,
      savedAt: '2026-12-08T10:00:00.000Z',
      stash: v1.stash,
      backpack: {
        width: 8,
        height: 6,
        items: [
          {
            instance: { instanceId: 'v3-bag-ammo', defId: 'ammo_9mm', quantity: 30 },
            x: 0,
            y: 0,
          },
        ],
      },
      loadout: {
        weapons: [
          { instanceId: 'v3-smg', defId: 'weapon_smg', quantity: 1 },
          null,
        ],
        activeIndex: 0,
      },
      raidWasActive: false,
    };

    const p1 = requireOk(v1);
    expect(p1.version).toBe(4);
    expect(p1.loadout.weapons[0]?.instanceId).toBe('v1-pistol');
    expect(p1.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(p1.loadout.equipment.helmet).toBeNull();
    expect(p1.backpack.width).toBe(8);
    expect(p1.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(p1.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    expect(p1.credits).toBe(STARTING_CREDITS);

    const p2 = requireOk(v2);
    expect(p2.loadout.weapons[0]?.instanceId).toBe('v2-smg');
    expect(p2.loadout.weapons[1]?.instanceId).toBe('v2-shotgun');
    expect(p2.loadout.activeIndex).toBe(1);
    expect(p2.stash.items.map((entry) => entry.instance.instanceId)).toContain('v1-scrap');
    expect(p2.backpack.items).toHaveLength(2);
    expect(p2.safeGrid).toEqual({ width: 2, height: 2, items: [] });

    const p3 = requireOk(v3);
    expect(p3.loadout.weapons[0]?.instanceId).toBe('v3-smg');
    expect(p3.backpack.items[0]?.instance.instanceId).toBe('v3-bag-ammo');
    expect(p3.loadout.equipment.helmet).toBeNull();
    expect(p3.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    expect(p3.credits).toBe(STARTING_CREDITS);
  });

  it('preserva grades legadas 8×6/6×5/10×7 de equipamento antigo sem encolher nem perder itens', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      backpack: { width: number; height: number; items: unknown[] };
      belt: { width: number; height: number; items: unknown[] };
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['belt'] = {
      instanceId: 'tier-belt-legacy',
      defId: 'equip_belt_t3',
      quantity: 1,
    };
    raw.loadout.equipment['backpack'] = {
      instanceId: 'tier-bag-legacy',
      defId: 'equip_backpack_large',
      quantity: 1,
    };
    // O bug antigo gravava belt 3×1 (default) e backpack 8×6 (default).
    raw.belt = {
      width: 3,
      height: 1,
      items: [
        {
          instance: { instanceId: 'tier-belt-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 2,
          y: 0,
        },
      ],
    };

    const parsed = requireOk(raw);
    // Cinto T3 continua promovido para 5×1 (lógica de cinto inalterada).
    expect(parsed.belt.width).toBe(5);
    expect(parsed.belt.height).toBe(1);
    expect(parsed.belt.items[0]?.instance.instanceId).toBe('tier-belt-scrap');
    // P5.3: a grade 8×6 legada casa com a Mochila de Carga atual e é preservada.
    expect(parsed.backpack.width).toBe(8);
    expect(parsed.backpack.height).toBe(6);
    expect(parsed.backpack.items).toHaveLength(2);

    // Mochila compacta (novo grid 5×4) em save antigo com 8×6 legado NÃO
    // encolhe: preserva 8×6 e os 2 itens (mesmo que não caibam em 5×4).
    const small = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      backpack: { width: number; height: number; items: unknown[] };
      loadout: { equipment: Record<string, unknown> };
    };
    small.loadout.equipment['backpack'] = {
      instanceId: 'tier-bag-small',
      defId: 'equip_backpack_small',
      quantity: 1,
    };
    const parsedSmall = requireOk(small);
    expect(parsedSmall.backpack).toMatchObject({ width: 8, height: 6 });
    expect(parsedSmall.backpack.items).toHaveLength(2);

    // Mochila básica (novo grid 6×5) com 10×7 legado também preserva 10×7.
    const largeLegacy = JSON.parse(JSON.stringify(small)) as {
      backpack: { width: number; height: number; items: unknown[] };
      loadout: { equipment: Record<string, unknown> };
    };
    largeLegacy.loadout.equipment['backpack'] = {
      instanceId: 'tier-bag-basic-legacy',
      defId: 'equip_backpack_basic',
      quantity: 1,
    };
    largeLegacy.backpack = {
      width: 10,
      height: 7,
      items: [
        {
          instance: { instanceId: 'legacy-large-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 9,
          y: 6,
        },
      ],
    };
    const parsedLargeLegacy = requireOk(largeLegacy);
    expect(parsedLargeLegacy.backpack).toMatchObject({ width: 10, height: 7 });
    expect(parsedLargeLegacy.backpack.items[0]?.instance.instanceId).toBe(
      'legacy-large-scrap',
    );
    expect(requireOk(serializeSave(parsedLargeLegacy)).backpack).toMatchObject({
      width: 10,
      height: 7,
    });

    // Item fora das dimensões originais (x=10 em 10×7) continua corrupção.
    const overflowLegacy = JSON.parse(JSON.stringify(largeLegacy)) as {
      backpack: { width: number; height: number; items: Array<{ x: number; y: number }> };
    };
    overflowLegacy.backpack.items.push({
      instance: { instanceId: 'overflow', defId: 'loot_scrap', quantity: 1 },
      x: 10,
      y: 0,
    } as unknown as { x: number; y: number });
    expect(parseSave(overflowLegacy).ok).toBe(false);

    // Larguras divergentes que NÃO são grades legadas conhecidas continuam corrupção.
    const wrongWidth = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      belt: { width: number };
      loadout: { equipment: Record<string, unknown> };
    };
    wrongWidth.loadout.equipment['belt'] = {
      instanceId: 'tier-belt-t3',
      defId: 'equip_belt_t3',
      quantity: 1,
    };
    wrongWidth.belt.width = 4;
    expect(parseSave(wrongWidth).ok).toBe(false);

    const unknownBackpack = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      backpack: { width: number; height: number };
    };
    unknownBackpack.backpack = { width: 12, height: 6 };
    expect(parseSave(unknownBackpack).ok).toBe(false);
  });

  it('serializeSave preenche belt/backpack ausentes com a grade do equipamento de tier', () => {
    const partial: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      loadout: {
        weapons: SAVE_V4_FIXTURE.loadout.weapons,
        activeIndex: SAVE_V4_FIXTURE.loadout.activeIndex,
        equipment: {
          armor: null,
          helmet: null,
          belt: {
            instanceId: 'partial-belt-t3',
            defId: 'equip_belt_t3',
            quantity: 1,
          },
          backpack: {
            instanceId: 'partial-bag-large',
            defId: 'equip_backpack_large',
            quantity: 1,
          },
        },
      },
      raidWasActive: false,
      credits: STARTING_CREDITS,
    };

    const parsed = requireOk(serializeSave(partial));
    expect(parsed.belt).toEqual({ width: 5, height: 1, items: [] });
    expect(parsed.backpack).toMatchObject({ width: 8, height: 6 });
    expect(parsed.backpack.items).toHaveLength(2);
    // Round-trip do que foi gravado continua válido.
    expect(requireOk(serializeSave(parsed)).backpack).toMatchObject({
      width: 8,
      height: 6,
    });
  });
});

describe('WP2.3 — biomeProgress aditivo na v4', () => {
  it('save v4 sem o campo migra para industrial livre / 0 extrações sem tocar nas grades', () => {
    const legacy = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete legacy['biomeProgress'];

    const parsed = requireOk(JSON.stringify(legacy));

    expect(parsed.version).toBe(4);
    expect(parsed.biomeProgress).toEqual(createDefaultBiomeProgress());
    expect(parsed.stash).toEqual(SAVE_V4_FIXTURE.stash);
    expect(parsed.backpack).toEqual(SAVE_V4_FIXTURE.backpack);
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.safeGrid).toEqual(SAVE_V4_FIXTURE.safeGrid);
    expect(parsed.loadout).toEqual(SAVE_V4_FIXTURE.loadout);
    expect(parsed.credits).toBe(SAVE_V4_FIXTURE.credits);
  });

  it('saves v1/v2/v3 sem o campo também recebem o progresso padrão', () => {
    const v1 = {
      version: 1,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      loadout: { weapon: SAVE_V4_FIXTURE.loadout.weapons[0] },
    };
    const parsed = requireOk(JSON.stringify(v1));
    expect(parsed.biomeProgress).toEqual(createDefaultBiomeProgress());

    const v2 = {
      version: 2,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      loadout: {
        weapons: SAVE_V4_FIXTURE.loadout.weapons,
        activeIndex: SAVE_V4_FIXTURE.loadout.activeIndex,
      },
    };
    expect(requireOk(JSON.stringify(v2)).biomeProgress).toEqual(
      createDefaultBiomeProgress(),
    );

    const v3 = JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>;
    delete v3['biomeProgress'];
    expect(requireOk(JSON.stringify(v3)).biomeProgress).toEqual(
      createDefaultBiomeProgress(),
    );
  });

  it('round-trip preserva extrações e desbloqueios e impõe a ordem canônica', () => {
    const save: SaveV4 = {
      ...SAVE_V4_FIXTURE,
      biomeProgress: {
        extractions: 3,
        unlocked: ['labs', 'mall', 'industrial', 'mall'],
      },
    };
    const parsed = requireOk(serializeSave(save));

    expect(parsed.biomeProgress).toEqual({
      extractions: 3,
      unlocked: ['industrial', 'mall', 'labs'],
    });
    expect(requireOk(serializeSave(parsed)).biomeProgress).toEqual(
      parsed.biomeProgress,
    );
  });

  it('rejeita progresso malformado sem descartar o resto do save', () => {
    const broken = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    broken['biomeProgress'] = { extractions: -1, unlocked: ['industrial'] };
    expect(parseSave(JSON.stringify(broken)).ok).toBe(false);

    const wrongBiome = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<
      string,
      unknown
    >;
    wrongBiome['biomeProgress'] = { extractions: 1, unlocked: ['nether'] };
    expect(parseSave(JSON.stringify(wrongBiome)).ok).toBe(false);
  });

  it('serializeSave sempre grava o campo, mesmo para writers antigos', () => {
    const partial: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      loadout: SAVE_V4_FIXTURE.loadout,
    };
    const raw = JSON.parse(serializeSave(partial)) as Record<string, unknown>;
    expect(raw['biomeProgress']).toEqual(createDefaultBiomeProgress());
  });
});

describe('SaveV4 — progressão RPG (WP3.2)', () => {
  it('createDefaultSave inclui progressão padrão nível 1 com 1 ponto', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    expect(save.progression).toEqual(createDefaultProgression());
  });

  it('save sem progression (v4 antigo e v1..v3) migra para o padrão preservando o resto', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete raw['progression'];
    const parsed = requireOk(raw);

    expect(parsed.progression).toEqual(createDefaultProgression());
    expect(parsed.stash).toEqual(SAVE_V4_FIXTURE.stash);
    expect(parsed.backpack).toEqual(SAVE_V4_FIXTURE.backpack);
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.loadout).toEqual(SAVE_V4_FIXTURE.loadout);
    expect(parsed.credits).toBe(SAVE_V4_FIXTURE.credits);
    expect(parsed.biomeProgress).toEqual(SAVE_V4_FIXTURE.biomeProgress);

    const legacyV3 = requireOk(SAVE_V3_FIXTURE);
    expect(legacyV3.progression).toEqual(createDefaultProgression());
  });

  it('faz round-trip de XP, nível, pontos e talentos alocados', () => {
    let progression: Progression = applyXp(createDefaultProgression(), 450).progress;
    progression = allocateSkill(progression, 'combat_reload');
    progression = allocateSkill(progression, 'combat_recoil');

    const save: SaveV4 = {
      ...SAVE_V4_FIXTURE,
      credits: 777,
      progression,
    };
    const parsed = requireOk(serializeSave(save));

    expect(parsed.progression).toEqual(progression);
    expect(parsed.credits).toBe(777);
    expect(parsed.stash).toEqual(SAVE_V4_FIXTURE.stash);
  });

  it('serializeSave normaliza progressão ausente ou parcial', () => {
    const partial: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      loadout: SAVE_V4_FIXTURE.loadout,
    };
    const raw = JSON.parse(serializeSave(partial)) as Record<string, unknown>;
    expect(raw['progression']).toEqual(createDefaultProgression());
  });

  it('rejeita progression malformada com motivo claro', () => {
    const base = () =>
      JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;

    const badCases: Record<string, unknown>[] = [
      { ...base(), progression: 'invalid' },
      { ...base(), progression: { xp: -1, level: 1, unspentPoints: 1, allocated: {} } },
      { ...base(), progression: { xp: 0, level: 0, unspentPoints: 1, allocated: {} } },
      { ...base(), progression: { xp: 0, level: 16, unspentPoints: 1, allocated: {} } },
      { ...base(), progression: { xp: 0, level: 1, unspentPoints: -1, allocated: {} } },
      { ...base(), progression: { xp: 0, level: 1, unspentPoints: 1, allocated: [] } },
      {
        ...base(),
        progression: {
          xp: 0,
          level: 1,
          unspentPoints: 1,
          allocated: { combat_reload: 2 },
        },
      },
      {
        ...base(),
        progression: {
          xp: 0,
          level: 1,
          unspentPoints: 1,
          allocated: { node_desconhecido: 1 },
        },
      },
      {
        ...base(),
        progression: {
          xp: 100,
          level: 1,
          unspentPoints: 1,
          allocated: {},
        },
      },
      {
        ...base(),
        progression: {
          xp: 0,
          level: 1,
          unspentPoints: 0,
          allocated: {},
        },
      },
      {
        ...base(),
        progression: {
          xp: 0,
          level: 1,
          unspentPoints: 1,
          allocated: { combat_reload: 1 },
        },
      },
    ];

    for (const raw of badCases) {
      const parsed = parseSave(raw);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('progression');
      }
    }
  });

  it('applyAbandonedRun preserva a progressão conquistada', () => {
    const progression = allocateSkill(
      applyXp(createDefaultProgression(), 300).progress,
      'survival_medkit',
    );
    const save = {
      ...JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)),
      raidWasActive: true,
      progression,
    };
    const abandoned = applyAbandonedRun(save);
    expect(abandoned.progression).toEqual(progression);
  });
});

describe('WP3.1 — baseWings, preRaidBuff e safeGrid 3×2 (save v4 aditivo)', () => {
  it('default save começa com Ala 1 e sem buff pré-raid', () => {
    const save = createDefaultSave();
    expect(save.baseWings).toEqual({ unlocked: [1] });
    expect(save.preRaidBuff).toBeNull();
  });

  it('save v4 sem baseWings/preRaidBuff migra para defaults preservando tudo', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete raw['baseWings'];
    delete raw['preRaidBuff'];

    const parsed = requireOk(raw);
    expect(parsed.baseWings).toEqual(createDefaultBaseWings());
    expect(parsed.preRaidBuff).toBeNull();
    expect(parsed.stash).toEqual(SAVE_V4_FIXTURE.stash);
    expect(parsed.backpack).toEqual(SAVE_V4_FIXTURE.backpack);
    expect(parsed.belt).toEqual(SAVE_V4_FIXTURE.belt);
    expect(parsed.safeGrid).toEqual(SAVE_V4_FIXTURE.safeGrid);
    expect(parsed.loadout).toEqual(SAVE_V4_FIXTURE.loadout);
    expect(parsed.credits).toBe(SAVE_V4_FIXTURE.credits);
    expect(parsed.biomeProgress).toEqual(SAVE_V4_FIXTURE.biomeProgress);
    expect(parsed.progression).toEqual(SAVE_V4_FIXTURE.progression);
  });

  it('saves v1/v2/v3 sem os campos também recebem Ala 1 e buff nulo', () => {
    expect(requireOk(JSON.parse(JSON.stringify(SAVE_V3_FIXTURE))).baseWings).toEqual({
      unlocked: [1],
    });
    expect(requireOk(JSON.parse(JSON.stringify(SAVE_V3_FIXTURE))).preRaidBuff).toBeNull();
  });

  it('faz roundtrip de alas + buff pré-raid e canonicaliza a ordem/duplicatas', () => {
    const save = {
      ...JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)),
      baseWings: { unlocked: [3, 1, 2, 2] },
      preRaidBuff: { kind: 'resistance' },
    };
    const parsed = requireOk(save);
    expect(parsed.baseWings).toEqual({ unlocked: [1, 2, 3] });
    expect(parsed.preRaidBuff).toEqual({ kind: 'resistance' });

    const roundtrip = requireOk(serializeSave(parsed));
    expect(roundtrip).toEqual(parsed);
  });

  it('rejeita baseWings/preRaidBuff malformados com motivo claro', () => {
    const base = () => JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    const badBaseWings = [
      { ...base(), baseWings: 'todas' },
      { ...base(), baseWings: { unlocked: '1' } },
      { ...base(), baseWings: { unlocked: [0, 1] } },
      { ...base(), baseWings: { unlocked: [1, 4] } },
    ];
    for (const raw of badBaseWings) {
      const parsed = parseSave(raw);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('baseWings');
      }
    }
    const badBuff = [
      { ...base(), preRaidBuff: 'hp' },
      { ...base(), preRaidBuff: { kind: 'mana' } },
      { ...base(), preRaidBuff: {} },
    ];
    for (const raw of badBuff) {
      const parsed = parseSave(raw);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('preRaidBuff');
      }
    }
  });

  it('safeGrid 3×2 é persistido, preserva itens 2×2 existentes e sobrevive ao roundtrip', () => {
    const items = [
      {
        instance: {
          instanceId: 'safe-armor',
          defId: 'equip_body_armor_basic',
          quantity: 1,
        },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'safe-ammo', defId: 'ammo_9mm', quantity: 30 },
        x: 2,
        y: 1,
      },
    ];
    const raw = {
      ...JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)),
      safeGrid: { width: 3, height: 2, items },
    };
    const parsed = requireOk(raw);
    expect(parsed.safeGrid).toEqual({ width: 3, height: 2, items });
    expect(requireOk(serializeSave(parsed)).safeGrid).toEqual({
      width: 3,
      height: 2,
      items,
    });
  });

  it('safeGrid 3×2 aceita item 3×2 (não-arma) mas continua recusando armas e itens 2×3', () => {
    const base = () => JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;

    const accepted = parseSave({
      ...base(),
      safeGrid: {
        width: 3,
        height: 2,
        items: [
          {
            instance: {
              instanceId: 'safe-large-bag',
              defId: 'equip_backpack_large',
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
    });
    expect(accepted.ok).toBe(true);

    const weapon = parseSave({
      ...base(),
      safeGrid: {
        width: 3,
        height: 2,
        items: [
          {
            instance: {
              instanceId: 'safe-gun',
              defId: 'weapon_pistol',
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
    });
    expect(weapon.ok).toBe(false);
    if (!weapon.ok) {
      expect(weapon.reason).toContain('arma');
    }

    const oversized = parseSave({
      ...base(),
      safeGrid: {
        width: 3,
        height: 2,
        items: [
          {
            instance: {
              instanceId: 'safe-heavy',
              defId: 'equip_body_armor_heavy',
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
    });
    expect(oversized.ok).toBe(false);
  });

  it('applyAbandonedRun preserva baseWings e preRaidBuff', () => {
    const save = {
      ...JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)),
      raidWasActive: true,
      baseWings: { unlocked: [1, 2, 3] },
      preRaidBuff: { kind: 'max_hp' },
    };
    const abandoned = applyAbandonedRun(save);
    expect(abandoned.baseWings).toEqual({ unlocked: [1, 2, 3] });
    expect(abandoned.preRaidBuff).toEqual({ kind: 'max_hp' });
    const roundtrip = requireOk(serializeSave(abandoned));
    expect(roundtrip.baseWings).toEqual({ unlocked: [1, 2, 3] });
    expect(roundtrip.preRaidBuff).toEqual({ kind: 'max_hp' });
    expect(roundtrip.safeGrid).toEqual(SAVE_V4_FIXTURE.safeGrid);
  });
});

describe('P5.2/Item #4 — tolerância aditiva a mods legados incompatíveis', () => {
  const LEGACY_COMBOS: ReadonlyArray<
    readonly [weaponDefId: string, slot: EquipSlot, modDefId: string]
  > = [
    ['weapon_pistol', 'stock', 'mod_stock_light'],
    ['weapon_pistol', 'underbarrel', 'mod_foregrip'],
    ['weapon_shotgun', 'magazine', 'mod_extended_mag'],
    ['weapon_sniper', 'underbarrel', 'mod_foregrip'],
    ['weapon_grenade_launcher', 'muzzle', 'mod_suppressor'],
    ['weapon_grenade_launcher', 'underbarrel', 'mod_foregrip'],
    ['weapon_grenade_launcher', 'magazine', 'mod_extended_mag'],
  ];

  it('parseSave/serializeSave preservam mod acoplado em slot hoje incompatível sem corromper', () => {
    for (const [weaponDefId, slot, modDefId] of LEGACY_COMBOS) {
      const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
        loadout: { weapons: Array<Record<string, unknown> | null> };
      };
      raw.loadout.weapons[0] = {
        instanceId: `legacy-${weaponDefId}-weapon`,
        defId: weaponDefId,
        quantity: 1,
        mods: {
          [slot]: {
            instanceId: `legacy-${weaponDefId}-${slot}-mod`,
            defId: modDefId,
            quantity: 1,
          },
        },
      };

      const parsed = parseSave(raw);
      expect(parsed.ok, `${weaponDefId}/${slot}`).toBe(true);
      if (!parsed.ok) {
        continue;
      }
      const weapon = parsed.save.loadout.weapons[0];
      expect(weapon?.defId, `${weaponDefId}/${slot}`).toBe(weaponDefId);
      expect(weapon?.mods?.[slot]?.defId, `${weaponDefId}/${slot}`).toBe(modDefId);

      // Round-trip completo: serializeSave não valida allowedModSlots e o
      // parseSave seguinte continua aceitando o save legado.
      const reparsed = parseSave(serializeSave(parsed.save));
      expect(reparsed.ok, `${weaponDefId}/${slot} round-trip`).toBe(true);
      if (!reparsed.ok) {
        continue;
      }
      expect(
        reparsed.save.loadout.weapons[0]?.mods?.[slot]?.defId,
        `${weaponDefId}/${slot} round-trip`,
      ).toBe(modDefId);
    }
  });
});

describe('P5.3 — petUnlocked: migração retrocompatível e inferência pelo cofre', () => {
  const SAFE_ITEM = {
    instance: { instanceId: 'p53-safe-key', defId: 'item_keycard', quantity: 1 },
    x: 0,
    y: 0,
  };

  function parseV1(extra: Record<string, unknown> = {}): unknown {
    return {
      version: 1,
      savedAt: '2026-12-07T12:00:00.000Z',
      stash: { width: 12, height: 8, items: [] },
      loadout: { weapon: null },
      ...extra,
    };
  }

  function parseV2(extra: Record<string, unknown> = {}): unknown {
    return {
      version: 2,
      savedAt: '2026-12-08T12:00:00.000Z',
      stash: { width: 12, height: 8, items: [] },
      loadout: { weapons: [null, null], activeIndex: 0 },
      ...extra,
    };
  }

  it('createDefaultSave nasce com petUnlocked=false, safeGrid 2×2 vazio e round-trip fiel', () => {
    const save = createDefaultSave({ now: FIXED_NOW });
    expect(save.petUnlocked).toBe(false);
    expect(save.safeGrid).toEqual({ width: 2, height: 2, items: [] });

    const raw = JSON.parse(serializeSave(save)) as Record<string, unknown>;
    expect(raw['petUnlocked']).toBe(false);
    const parsed = requireOk(raw);
    expect(parsed.petUnlocked).toBe(false);
    expect(parsed).toEqual(save);
  });

  it('petUnlocked=true explícito é preservado no round-trip mesmo com cofre vazio 2×2', () => {
    const save: SaveV4 = {
      ...JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4,
      petUnlocked: true,
    };
    const raw = JSON.parse(serializeSave(save)) as Record<string, unknown>;
    expect(raw['petUnlocked']).toBe(true);
    const parsed = requireOk(raw);
    expect(parsed.petUnlocked).toBe(true);
    expect(parsed.safeGrid).toEqual({ width: 2, height: 2, items: [] });
  });

  it('saves v1/v2/v3/v4 sem petUnlocked inferem false quando o cofre está vazio 2×2', () => {
    expect(requireOk(parseV1()).petUnlocked).toBe(false);
    expect(requireOk(parseV2()).petUnlocked).toBe(false);

    const v3 = JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>;
    expect(v3['petUnlocked']).toBeUndefined();
    expect(requireOk(v3).petUnlocked).toBe(false);

    const v4 = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete v4['petUnlocked'];
    expect(requireOk(v4).petUnlocked).toBe(false);
  });

  it('sem petUnlocked, item no safeGrid ou cofre 3×2 infere true em v3 e v4', () => {
    const v3WithItem = {
      ...(JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>),
      safeGrid: { width: 2, height: 2, items: [SAFE_ITEM] },
    };
    expect(requireOk(v3WithItem).petUnlocked).toBe(true);

    const v3Upgraded = {
      ...(JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as Record<string, unknown>),
      safeGrid: { width: 3, height: 2, items: [] },
    };
    const parsedUpgraded = requireOk(v3Upgraded);
    expect(parsedUpgraded.petUnlocked).toBe(true);
    expect(parsedUpgraded.safeGrid).toEqual({ width: 3, height: 2, items: [] });

    const v4WithItem = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete v4WithItem['petUnlocked'];
    v4WithItem['safeGrid'] = { width: 2, height: 2, items: [SAFE_ITEM] };
    expect(requireOk(v4WithItem).petUnlocked).toBe(true);

    const v4Upgraded = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    delete v4Upgraded['petUnlocked'];
    v4Upgraded['safeGrid'] = { width: 3, height: 2, items: [] };
    expect(requireOk(v4Upgraded).petUnlocked).toBe(true);
  });

  it('valor explícito false é preservado mesmo com item no cofre ou 3×2 (sem sobrescrever)', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    raw['petUnlocked'] = false;
    raw['safeGrid'] = { width: 2, height: 2, items: [SAFE_ITEM] };
    const parsed = requireOk(raw);
    expect(parsed.petUnlocked).toBe(false);
    expect(parsed.safeGrid.items).toHaveLength(1);
    expect(requireOk(serializeSave(parsed)).petUnlocked).toBe(false);

    const upgraded = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
    upgraded['petUnlocked'] = false;
    upgraded['safeGrid'] = { width: 3, height: 2, items: [] };
    expect(requireOk(upgraded).petUnlocked).toBe(false);
  });

  it('serializeSave infere petUnlocked quando o writer omite o campo', () => {
    const partialWithSafe: SaveData = {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: SAVE_V4_FIXTURE.stash,
      backpack: SAVE_V4_FIXTURE.backpack,
      belt: SAVE_V4_FIXTURE.belt,
      safeGrid: { width: 2, height: 2, items: [SAFE_ITEM] },
      loadout: SAVE_V4_FIXTURE.loadout,
      raidWasActive: false,
    };
    const rawWithSafe = JSON.parse(serializeSave(partialWithSafe)) as Record<
      string,
      unknown
    >;
    expect(rawWithSafe['petUnlocked']).toBe(true);
    expect(requireOk(rawWithSafe).petUnlocked).toBe(true);

    const partialEmpty: SaveData = {
      ...partialWithSafe,
      safeGrid: { width: 2, height: 2, items: [] },
    };
    const rawEmpty = JSON.parse(serializeSave(partialEmpty)) as Record<string, unknown>;
    expect(rawEmpty['petUnlocked']).toBe(false);
    expect(requireOk(rawEmpty).petUnlocked).toBe(false);
  });

  it('rejeita petUnlocked com tipo inválido', () => {
    for (const invalid of ['sim', 1, null]) {
      const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as Record<string, unknown>;
      raw['petUnlocked'] = invalid;
      const parsed = parseSave(raw);
      expect(parsed.ok, String(invalid)).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('petUnlocked');
      }
    }
  });

  it('v1..v3 com mochila legada 8×6/basic continuam válidos no round-trip sem encolher', () => {
    const v3 = clonedFixture();
    const first = requireOk(v3);
    expect(first.loadout.equipment.backpack?.defId).toBe('equip_backpack_basic');
    expect(first.backpack).toMatchObject({ width: 8, height: 6 });
    expect(first.backpack.items).toHaveLength(3);

    const second = requireOk(serializeSave(first));
    expect(second.backpack).toMatchObject({ width: 8, height: 6 });
    expect(second.backpack.items.map((item) => item.instance.defId).sort()).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
    ]);

    const v1 = requireOk(parseV1());
    expect(v1.backpack).toMatchObject({ width: 8, height: 6 });
    const v1RoundTrip = requireOk(serializeSave(v1));
    expect(v1RoundTrip.backpack).toMatchObject({ width: 8, height: 6 });
    expect(v1RoundTrip.backpack.items).toHaveLength(2);

    const v2 = requireOk(parseV2());
    expect(v2.backpack).toMatchObject({ width: 8, height: 6 });
    const v2RoundTrip = requireOk(serializeSave(v2));
    expect(v2RoundTrip.backpack).toMatchObject({ width: 8, height: 6 });
    expect(v2RoundTrip.backpack.items).toHaveLength(2);
  });
});

describe('P5.3 — migração de grades legadas de mochila por tier', () => {
  const CASES: ReadonlyArray<{
    defId: string;
    width: number;
    height: number;
    itemX: number;
    itemY: number;
  }> = [
    // basic novo 6×5, legado 8×6 com item fora da grade nova
    { defId: 'equip_backpack_basic', width: 8, height: 6, itemX: 7, itemY: 5 },
    // small novo 5×4, legado 6×5 com item fora da grade nova
    { defId: 'equip_backpack_small', width: 6, height: 5, itemX: 5, itemY: 4 },
    // large novo 8×6, legado 10×7 com item fora da grade nova
    { defId: 'equip_backpack_large', width: 10, height: 7, itemX: 9, itemY: 6 },
  ];

  it('preserva dimensões/itens legados ao parsear e não encolhe no serializeSave', () => {
    for (const testCase of CASES) {
      const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
        backpack: { width: number; height: number; items: unknown[] };
        loadout: { equipment: Record<string, unknown> };
      };
      delete (raw as Record<string, unknown>)['petUnlocked'];
      raw.loadout.equipment['backpack'] = {
        instanceId: `legacy-${testCase.defId}`,
        defId: testCase.defId,
        quantity: 1,
      };
      raw.backpack = {
        width: testCase.width,
        height: testCase.height,
        items: [
          {
            instance: {
              instanceId: `legacy-${testCase.defId}-item`,
              defId: 'loot_scrap',
              quantity: 1,
            },
            x: testCase.itemX,
            y: testCase.itemY,
          },
          {
            instance: {
              instanceId: `legacy-${testCase.defId}-ammo`,
              defId: 'ammo_9mm',
              quantity: 20,
            },
            x: 0,
            y: 0,
          },
        ],
      };

      const parsed = parseSave(raw);
      expect(parsed.ok, testCase.defId).toBe(true);
      if (!parsed.ok) {
        continue;
      }
      expect(parsed.save.backpack.width, testCase.defId).toBe(testCase.width);
      expect(parsed.save.backpack.height, testCase.defId).toBe(testCase.height);
      expect(parsed.save.backpack.items).toHaveLength(2);
      expect(
        parsed.save.backpack.items.some(
          (item) =>
            item.instance.instanceId === `legacy-${testCase.defId}-item` &&
            item.x === testCase.itemX &&
            item.y === testCase.itemY,
        ),
        testCase.defId,
      ).toBe(true);

      const reparsed = parseSave(serializeSave(parsed.save));
      expect(reparsed.ok, `${testCase.defId} round-trip`).toBe(true);
      if (!reparsed.ok) {
        continue;
      }
      expect(reparsed.save.backpack.width, testCase.defId).toBe(testCase.width);
      expect(reparsed.save.backpack.height, testCase.defId).toBe(testCase.height);
      expect(reparsed.save.backpack.items).toHaveLength(2);
      expect(reparsed.save.loadout.equipment.backpack?.defId).toBe(
        testCase.defId,
      );
    }
  });

  it('aceita equip_backpack_expedition com a nova grade 10×7 e preserva round-trip', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      backpack: { width: number; height: number; items: unknown[] };
      loadout: { equipment: Record<string, unknown> };
    };
    raw.loadout.equipment['backpack'] = {
      instanceId: 'expedition-eq',
      defId: 'equip_backpack_expedition',
      quantity: 1,
    };
    raw.backpack = {
      width: 10,
      height: 7,
      items: [
        {
          instance: { instanceId: 'expedition-item', defId: 'loot_scrap', quantity: 1 },
          x: 9,
          y: 6,
        },
      ],
    };
    const parsed = requireOk(raw);
    expect(parsed.backpack).toMatchObject({ width: 10, height: 7 });
    expect(parsed.backpack.items[0]?.instance.instanceId).toBe('expedition-item');
    expect(requireOk(serializeSave(parsed)).backpack).toMatchObject({
      width: 10,
      height: 7,
    });
  });
});
