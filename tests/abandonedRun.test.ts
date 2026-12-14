import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../src/shared/items';
import type {
  SaveV3,
  SaveV4,
  SerializedGridItem,
} from '../src/shared/persistence';
import { parseSave, serializeSave } from '../src/shared/persistence';
import { applyAbandonedRun } from '../src/shared/raid';
import { SAVE_V3_FIXTURE } from './fixtures/etapa3';
import { SAVE_V4_FIXTURE } from './fixtures/etapa4';

const NOW = new Date('2026-12-10T08:30:00.000Z');
const OLD_SAVED_AT = SAVE_V3_FIXTURE.savedAt;

const KIT_CONTENTS = [
  { defId: 'item_medkit', quantity: 1 },
  { defId: 'ammo_9mm', quantity: 60 },
  { defId: 'loot_scrap', quantity: 1 },
];

function cloneFixture(): SaveV3 {
  return JSON.parse(JSON.stringify(SAVE_V3_FIXTURE)) as SaveV3;
}

function activeSave(): SaveV3 {
  return { ...cloneFixture(), raidWasActive: true };
}

function firstStashEntry(save: SaveV3): SerializedGridItem {
  const entry = save.stash.items[0];
  if (!entry) {
    throw new Error('fixture sem item no stash');
  }
  return entry;
}

function firstLoadoutWeapon(save: SaveV3): ItemInstance {
  const weapon = save.loadout.weapons[0];
  if (!weapon) {
    throw new Error('fixture sem arma no loadout');
  }
  return weapon;
}

function collectInstanceIds(instance: ItemInstance, into: Set<string>): void {
  into.add(instance.instanceId);

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        collectInstanceIds(mod, into);
      }
    }
  }
}

function backpackContents(save: SaveV3): { defId: string; quantity: number }[] {
  return save.backpack.items.map((entry) => ({
    defId: entry.instance.defId,
    quantity: entry.instance.quantity,
  }));
}

function backpackIds(save: SaveV3): string[] {
  return save.backpack.items.map((entry) => entry.instance.instanceId);
}

function stashAndLoadoutIds(save: SaveV3): Set<string> {
  const ids = new Set<string>();

  for (const entry of save.stash.items) {
    collectInstanceIds(entry.instance, ids);
  }
  for (const weapon of save.loadout.weapons) {
    if (weapon) {
      collectInstanceIds(weapon, ids);
    }
  }

  return ids;
}

describe('applyAbandonedRun — run abandonada por reload', () => {
  it('zera raidWasActive e versão permanece 3', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(result.version).toBe(3);
    expect(result.raidWasActive).toBe(false);
  });

  it('renova savedAt com o relógio injetado', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(result.savedAt).toBe(NOW.toISOString());
    expect(result.savedAt).not.toBe(OLD_SAVED_AT);
  });

  it('reseta a mochila para o kit inicial (medkit, 60× 9mm, sucata)', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(backpackContents(result)).toEqual(KIT_CONTENTS);
  });

  it('mantém a mochila 8×6', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(result.backpack.width).toBe(8);
    expect(result.backpack.height).toBe(6);
  });

  it('descarta o conteúdo antigo da mochila', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(backpackIds(result)).not.toContain('fixture-bag-medkit');
    expect(backpackIds(result)).not.toContain('fixture-bag-ammo');
    expect(backpackIds(result)).not.toContain('fixture-bag-scrap');
  });

  it('preserva stash e loadout por referência (sem clonar nem mutar)', () => {
    const save = activeSave();
    const result = applyAbandonedRun(save, NOW);

    expect(result.stash).toBe(save.stash);
    expect(result.loadout).toBe(save.loadout);
  });

  it('preserva o conteúdo do stash e do loadout', () => {
    const save = activeSave();
    const stashSnapshot = JSON.stringify(save.stash);
    const loadoutSnapshot = JSON.stringify(save.loadout);

    const result = applyAbandonedRun(save, NOW);

    expect(JSON.stringify(result.stash)).toBe(stashSnapshot);
    expect(JSON.stringify(result.loadout)).toBe(loadoutSnapshot);
    expect(result.loadout.weapons[0]?.instanceId).toBe('fixture-weapon-smg');
  });
});

describe('applyAbandonedRun — sem flag de run ativa', () => {
  it('devolve o mesmo save, sem trocar savedAt nem mochila', () => {
    const save = cloneFixture();
    const result = applyAbandonedRun(save, NOW);

    expect(save.raidWasActive).toBe(false);
    expect(result).toBe(save);
    expect(result.savedAt).toBe(OLD_SAVED_AT);
    expect(backpackContents(result)).toEqual([
      { defId: 'item_medkit', quantity: 1 },
      { defId: 'ammo_9mm', quantity: 30 },
      { defId: 'loot_scrap', quantity: 1 },
    ]);
  });
});

describe('applyAbandonedRun — imutabilidade', () => {
  it('não muta o save de entrada', () => {
    const save = activeSave();
    const snapshot = JSON.stringify(save);

    const result = applyAbandonedRun(save, NOW);

    expect(JSON.stringify(save)).toBe(snapshot);
    expect(save.raidWasActive).toBe(true);
    expect(save.savedAt).toBe(OLD_SAVED_AT);
    expect(result).not.toBe(save);
    expect(result.backpack).not.toBe(save.backpack);
  });

  it('não reutiliza a lista de itens da mochila antiga', () => {
    const save = activeSave();
    const result = applyAbandonedRun(save, NOW);

    expect(result.backpack.items).not.toBe(save.backpack.items);
  });
});

describe('applyAbandonedRun — instanceIds sem colisão', () => {
  it('evita ids do stash', () => {
    const save = activeSave();
    firstStashEntry(save).instance.instanceId = 'kit-0001';

    const result = applyAbandonedRun(save, NOW);
    const ids = backpackIds(result);

    expect(ids).toHaveLength(3);
    expect(ids).not.toContain('kit-0001');
    expect(new Set(ids).size).toBe(3);
  });

  it('evita ids do loadout e dos mods aninhados', () => {
    const save = activeSave();
    firstLoadoutWeapon(save).instanceId = 'kit-0001';
    firstLoadoutWeapon(save).mods = {
      optic: { instanceId: 'kit-0002', defId: 'mod_optic', quantity: 1 },
    };

    const result = applyAbandonedRun(save, NOW);
    const ids = backpackIds(result);

    expect(ids).not.toContain('kit-0001');
    expect(ids).not.toContain('kit-0002');
    expect(new Set(ids).size).toBe(3);
  });

  it('não colide com nenhuma instância existente do stash/loadout', () => {
    const save = activeSave();
    const taken = stashAndLoadoutIds(save);

    const result = applyAbandonedRun(save, NOW);

    for (const id of backpackIds(result)) {
      expect(taken.has(id)).toBe(false);
    }
  });
});

describe('applyAbandonedRun — casos de borda', () => {
  it('funciona com stash vazio e loadout sem armas', () => {
    const save: SaveV3 = {
      ...activeSave(),
      stash: { width: 12, height: 8, items: [] },
      loadout: { weapons: [null, null], activeIndex: 0 },
    };

    const result = applyAbandonedRun(save, NOW);

    expect(backpackContents(result)).toEqual(KIT_CONTENTS);
    expect(result.loadout.weapons).toEqual([null, null]);
  });

  it('usa new Date() como default documentado quando now não é passado', () => {
    const result = applyAbandonedRun(activeSave());

    expect(result.raidWasActive).toBe(false);
    expect(Number.isFinite(Date.parse(result.savedAt))).toBe(true);
    expect(backpackContents(result)).toEqual(KIT_CONTENTS);
  });
});

describe('applyAbandonedRun — save v4 (WP5/5B)', () => {
  /**
   * Reload no meio da raid com save v4: o `RaidScene` converte o `SaveData`
   * para o shell v3 exigido pela política (`toCompleteSave`) e o retorno NÃO
   * carrega `belt` — o `serializeSave` seguinte grava um cinto VAZIO. O
   * equipamento (armadura/cinto/mochila) vem por referência no `loadout` e
   * sobrevive; só o CONTEÚDO do cinto (da run) se perde.
   */
  function cloneV4(): SaveV4 {
    return JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
  }

  /** Shell v3 com o `belt` v4 anexado (o que o `toCompleteSave` entrega). */
  type AbandonedV4 = SaveV3 & { readonly belt: SaveV4['belt'] };

  function abandonedV4(): AbandonedV4 {
    const save = { ...cloneV4(), version: 3 as const, raidWasActive: true };
    return save;
  }

  it('preserva o saldo de CR da v4 ao abandonar a run (WP0.4)', () => {
    const save = { ...abandonedV4(), credits: 1234 };
    const recovered = applyAbandonedRun(save, NOW);

    expect(recovered.credits).toBe(1234);

    const stored = parseSave(serializeSave(recovered));
    expect(stored.ok).toBe(true);
    if (stored.ok) {
      expect(stored.save.credits).toBe(1234);
    }
  });

  it('o cinto cheio da run é zerado no save gravado', () => {
    const save = abandonedV4();
    expect(save.belt.items.length).toBeGreaterThan(0);

    const stored = parseSave(serializeSave(applyAbandonedRun(save, NOW)));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    expect(stored.save.version).toBe(4);
    expect(stored.save.raidWasActive).toBe(false);
    expect(stored.save.belt.items).toEqual([]);
    expect(stored.save.belt.width).toBe(3);
    expect(stored.save.belt.height).toBe(1);
  });

  it('EQUIPAMENTO preservado: armadura/cinto/mochila continuam equipados', () => {
    const save = abandonedV4();

    const stored = parseSave(serializeSave(applyAbandonedRun(save, NOW)));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    expect(stored.save.loadout.equipment.armor?.defId).toBe(
      'equip_body_armor_basic',
    );
    expect(stored.save.loadout.equipment.belt?.defId).toBe('equip_belt_basic');
    expect(stored.save.loadout.equipment.backpack?.defId).toBe(
      'equip_backpack_basic',
    );
  });

  it('a mochila abandonada volta ao kit dentro do save v4', () => {
    const stored = parseSave(
      serializeSave(applyAbandonedRun(abandonedV4(), NOW)),
    );

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    expect(
      stored.save.backpack.items.map((entry) => ({
        defId: entry.instance.defId,
        quantity: entry.instance.quantity,
      })),
    ).toEqual(KIT_CONTENTS);
  });
});

describe('applyAbandonedRun — cofre do Pet (WP1.4)', () => {
  /** Shell v3 com o cofre preenchido: o que o `toCompleteSave` entrega. */
  function v4WithSafe(): SaveV3 {
    const save = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    return {
      version: 3,
      savedAt: save.savedAt,
      stash: save.stash,
      backpack: save.backpack,
      loadout: save.loadout,
      raidWasActive: true,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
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
          {
            instance: { instanceId: 'safe-scrap', defId: 'loot_scrap', quantity: 1 },
            x: 0,
            y: 1,
          },
          {
            instance: { instanceId: 'safe-meds', defId: 'loot_medsupplies', quantity: 1 },
            x: 1,
            y: 1,
          },
        ],
      },
    };
  }

  it('abandonar a run preserva o conteúdo do cofre no save gravado', () => {
    const save = v4WithSafe();
    const recovered = applyAbandonedRun(save, NOW);

    expect(recovered.safeGrid).toEqual(save.safeGrid);

    const stored = parseSave(serializeSave(recovered));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    expect(stored.save.raidWasActive).toBe(false);
    expect(
      stored.save.safeGrid.items.map((entry) => entry.instance.instanceId),
    ).toEqual(['safe-keycard', 'safe-ammo', 'safe-scrap', 'safe-meds']);
    // A mochila da run continua sendo perdida/restaurada pelo kit.
    expect(stored.save.backpack.items.map((entry) => entry.instance.defId).sort()).toEqual(
      KIT_CONTENTS.map((item) => item.defId).sort(),
    );
  });

  it('save v4 sem safeGrid mantém a migração para a grade vazia', () => {
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    // Shell v3 sem `safeGrid`: simula um writer/save antigo.
    const save: SaveV3 = {
      version: 3,
      savedAt: source.savedAt,
      stash: source.stash,
      backpack: source.backpack,
      loadout: source.loadout,
      raidWasActive: true,
    };

    const stored = parseSave(serializeSave(applyAbandonedRun(save, NOW)));

    expect(stored.ok).toBe(true);
    if (stored.ok) {
      expect(stored.save.safeGrid).toEqual({ width: 2, height: 2, items: [] });
    }
  });

  it('cofre legado 2×1 sobrevive ao abandono e é promovido a 2×2 ao regravar', () => {
    const legacyItems = [
      {
        instance: { instanceId: 'legacy-safe-keycard', defId: 'item_keycard', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'legacy-safe-ammo', defId: 'ammo_9mm', quantity: 15 },
        x: 1,
        y: 0,
      },
    ];
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    const save: SaveV3 = {
      version: 3,
      savedAt: source.savedAt,
      stash: source.stash,
      backpack: source.backpack,
      loadout: source.loadout,
      raidWasActive: true,
      safeGrid: { width: 2, height: 1, items: legacyItems },
    };

    const recovered = applyAbandonedRun(save, NOW);
    // A política preserva o campo por referência; a promoção acontece na
    // persistência, sem perder conteúdo nem posições.
    expect(recovered.safeGrid).toEqual(save.safeGrid);

    const stored = parseSave(serializeSave(recovered));

    expect(stored.ok).toBe(true);
    if (stored.ok) {
      expect(stored.save.safeGrid).toEqual({ width: 2, height: 2, items: legacyItems });
    }
  });
});


describe('applyAbandonedRun — mochila de tier P2.1', () => {
  it('recria o kit na grade da mochila grande 10×7 equipada (parse v4 continua válido)', () => {
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    const withLarge: SaveV4 = {
      ...source,
      raidWasActive: true,
      backpack: { width: 10, height: 7, items: [] },
      loadout: {
        ...source.loadout,
        equipment: {
          ...source.loadout.equipment,
          helmet: null,
          backpack: {
            instanceId: 'large-bag-eq',
            defId: 'equip_backpack_large',
            quantity: 1,
          },
        },
      },
    };
    const recovered = applyAbandonedRun(withLarge as unknown as SaveV3, NOW);
    const stored = parseSave(serializeSave(recovered));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    expect(stored.save.backpack.width).toBe(10);
    expect(stored.save.backpack.height).toBe(7);
    expect(
      stored.save.backpack.items.map((entry) => entry.instance.defId).sort(),
    ).toEqual(['ammo_9mm', 'item_medkit', 'loot_scrap']);
    expect(stored.save.loadout.equipment.backpack?.defId).toBe('equip_backpack_large');
    expect(stored.save.loadout.equipment.helmet).toBeNull();
  });
});
