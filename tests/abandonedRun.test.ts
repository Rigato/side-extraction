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

  it('esvazia a mochila sem refill de kit (P5.1)', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(backpackContents(result)).toEqual([]);
    expect(result.backpack.items).toEqual([]);
  });

  it('mantém a mochila 8×6', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(result.backpack.width).toBe(8);
    expect(result.backpack.height).toBe(6);
  });

  it('descarta o conteúdo antigo da mochila', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(backpackIds(result)).toEqual([]);
    expect(backpackIds(result)).not.toContain('fixture-bag-medkit');
    expect(backpackIds(result)).not.toContain('fixture-bag-ammo');
    expect(backpackIds(result)).not.toContain('fixture-bag-scrap');
  });

  it('preserva a stash por referência e clona o loadout (P5.10, sem mutar)', () => {
    const save = activeSave();
    const loadoutSnapshot = JSON.stringify(save.loadout);
    const result = applyAbandonedRun(save, NOW, 1);

    expect(result.stash).toBe(save.stash);
    expect(result.loadout).not.toBe(save.loadout);
    expect(result.loadout.weapons).not.toBe(save.loadout.weapons);
    expect(JSON.stringify(save.loadout)).toBe(loadoutSnapshot);
  });

  it('preserva o conteúdo do stash e mantém a arma (id) com dano de 20%–60%', () => {
    const save = activeSave();
    const stashSnapshot = JSON.stringify(save.stash);
    const weaponBefore = firstLoadoutWeapon(save);

    const result = applyAbandonedRun(save, NOW, 1);

    expect(JSON.stringify(result.stash)).toBe(stashSnapshot);
    expect(result.loadout.weapons[0]?.instanceId).toBe('fixture-weapon-smg');
    expect(result.loadout.weapons[0]?.defId).toBe('weapon_smg');
    // P6.4: SMG (max 240) começa cheia: perde 48–144, ficando com 96–192.
    const durability = result.loadout.weapons[0]?.durability;
    expect(durability).toBeDefined();
    expect(durability).toBeGreaterThanOrEqual(96);
    expect(durability).toBeLessThanOrEqual(192);
    expect(durability).toBeLessThan(240);
    // A entrada original permanece intacta e a instância retornada é clonada.
    expect(weaponBefore.durability).toBeUndefined();
    expect(result.loadout.weapons[0]).not.toBe(weaponBefore);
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

describe('applyAbandonedRun — sem geração de itens (P5.1)', () => {
  it('não cria itens na mochila e preserva o id do stash sem colisão', () => {
    const save = activeSave();
    firstStashEntry(save).instance.instanceId = 'kit-0001';

    const result = applyAbandonedRun(save, NOW);
    const ids = backpackIds(result);

    expect(ids).toEqual([]);
    expect(ids).not.toContain('kit-0001');
    expect(firstStashEntry(result).instance.instanceId).toBe('kit-0001');
  });

  it('não cria itens que colidam com o loadout e mods aninhados', () => {
    const save = activeSave();
    firstLoadoutWeapon(save).instanceId = 'kit-0001';
    firstLoadoutWeapon(save).mods = {
      optic: { instanceId: 'kit-0002', defId: 'mod_optic', quantity: 1 },
    };

    const result = applyAbandonedRun(save, NOW);
    const ids = backpackIds(result);

    expect(ids).toEqual([]);
    expect(ids).not.toContain('kit-0001');
    expect(ids).not.toContain('kit-0002');
    expect(result.loadout.weapons[0]?.mods?.optic?.instanceId).toBe('kit-0002');
  });

  it('não colide com nenhuma instância existente do stash/loadout', () => {
    const save = activeSave();
    const taken = stashAndLoadoutIds(save);

    const result = applyAbandonedRun(save, NOW);

    expect(backpackIds(result)).toEqual([]);
    for (const id of backpackIds(result)) {
      expect(taken.has(id)).toBe(false);
    }
  });
});

describe('applyAbandonedRun — casos de borda', () => {
  it('funciona com stash vazio e loadout sem armas (mochila esvaziada)', () => {
    const save: SaveV3 = {
      ...activeSave(),
      stash: { width: 12, height: 8, items: [] },
      loadout: { weapons: [null, null], activeIndex: 0 },
    };

    const result = applyAbandonedRun(save, NOW);

    expect(backpackContents(result)).toEqual([]);
    expect(result.loadout.weapons).toEqual([null, null]);
  });

  it('usa new Date() como default documentado quando now não é passado', () => {
    const result = applyAbandonedRun(activeSave());

    expect(result.raidWasActive).toBe(false);
    expect(Number.isFinite(Date.parse(result.savedAt))).toBe(true);
    expect(backpackContents(result)).toEqual([]);
  });

  it('preenche o cinto vazio 3×1 quando o save de entrada não tem belt', () => {
    const result = applyAbandonedRun(activeSave(), NOW);

    expect(result.belt).toEqual({ width: 3, height: 1, items: [] });
  });

  it('mochila compacta 5×4: equipamento é perdido e a grade vira 8×6 segura', () => {
    const base = activeSave();
    const save: SaveV3 = {
      ...base,
      backpack: { ...base.backpack, width: 5, height: 4 },
      loadout: {
        ...base.loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: {
            instanceId: 'abandon-bag-small',
            defId: 'equip_backpack_small',
            quantity: 1,
          },
        },
      },
    } as unknown as SaveV3;

    const result = applyAbandonedRun(save, NOW, 4);

    // P5.10: mochila equipada sempre perdida; 5×4 não é dimensão segura de save.
    expect(result.backpack).toEqual({ width: 8, height: 6, items: [] });
    const stored = parseSave(serializeSave(result));
    expect(stored.ok).toBe(true);
    if (stored.ok) {
      expect(stored.save.loadout.equipment.backpack).toBeNull();
      expect(stored.save.loadout.equipment.belt).toBeNull();
    }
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

  it('nova política P5.10: mochila/cinto sempre perdidos e armadura danificada (seed=1)', () => {
    const save = abandonedV4();

    const stored = parseSave(serializeSave(applyAbandonedRun(save, NOW, 1)));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    // Seed 1: armadura preservada e danificada em 20–60% (105 → 84);
    // mochila e cinto equipados sempre perdidos.
    expect(stored.save.loadout.equipment.armor?.defId).toBe(
      'equip_body_armor_basic',
    );
    expect(stored.save.loadout.equipment.armor?.durability).toBe(84);
    expect(stored.save.loadout.equipment.belt).toBeNull();
    expect(stored.save.loadout.equipment.backpack).toBeNull();
    // A arma nunca é perdida; P6.4 sofre dano (SMG 240 → 141).
    expect(stored.save.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(stored.save.loadout.weapons[0]?.durability).toBe(141);
  });

  it('a mochila abandonada fica vazia (sem refill de kit) e sem equipamento no save v4', () => {
    const stored = parseSave(
      serializeSave(applyAbandonedRun(abandonedV4(), NOW, 1)),
    );

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }

    expect(stored.save.backpack.items).toEqual([]);
    // A mochila equipada é perdida; a grade 8×6 do fixture permanece segura.
    expect(stored.save.backpack.width).toBe(8);
    expect(stored.save.backpack.height).toBe(6);
    expect(stored.save.loadout.equipment.backpack).toBeNull();
    expect(stored.save.loadout.equipment.belt).toBeNull();
    expect(stored.save.belt).toEqual({ width: 3, height: 1, items: [] });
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
    // A mochila da run continua sendo perdida (esvaziada sem refill).
    expect(stored.save.backpack.items).toEqual([]);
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


describe('applyAbandonedRun — mochila de tier P5.3', () => {
  it('esvazia a mochila na grade 8×6 equipada (sem refill; parse v4 continua válido)', () => {
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    const withLarge: SaveV4 = {
      ...source,
      raidWasActive: true,
      backpack: { width: 8, height: 6, items: [] },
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
    const recovered = applyAbandonedRun(withLarge as unknown as SaveV3, NOW, 5);
    const stored = parseSave(serializeSave(recovered));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    expect(stored.save.backpack.width).toBe(8);
    expect(stored.save.backpack.height).toBe(6);
    expect(stored.save.backpack.items).toEqual([]);
    // P5.10: mochila equipada é sempre perdida; a grade 8×6 permanece segura.
    expect(stored.save.loadout.equipment.backpack).toBeNull();
    expect(stored.save.loadout.equipment.helmet).toBeNull();
  });
});

describe('applyAbandonedRun — P2.1 grids dinâmicos e colisão de ids no cofre', () => {
  it('P5.10: danifica armas preservando ids/mods/activeIndex e zera cinto e mochila equipados', () => {
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    const withTier: SaveV4 = {
      ...source,
      raidWasActive: true,
      belt: { width: 5, height: 1, items: [] },
      safeGrid: { width: 2, height: 2, items: [] },
      loadout: {
        weapons: [
          {
            instanceId: 'abandon-weapon-0',
            defId: 'weapon_sniper',
            quantity: 1,
            durability: 44,
            mods: {
              stock: {
                instanceId: 'abandon-mod-stock',
                defId: 'mod_stock_heavy',
                quantity: 1,
              },
            },
          },
          {
            instanceId: 'abandon-weapon-1',
            defId: 'weapon_rifle',
            quantity: 1,
            durability: 91,
          },
        ],
        activeIndex: 1,
        equipment: {
          armor: null,
          helmet: null,
          belt: {
            instanceId: 'abandon-belt-t3',
            defId: 'equip_belt_t3',
            quantity: 1,
          },
          backpack: {
            instanceId: 'abandon-bag-basic',
            defId: 'equip_backpack_basic',
            quantity: 1,
          },
        },
      },
    };
    const inputSnapshot = JSON.stringify(withTier);

    const recovered = applyAbandonedRun(withTier as unknown as SaveV3, NOW, 5);
    // Mochila/cinto sempre perdidos; sem cinto equipado o save grava 3×1 vazio.
    expect(recovered).toMatchObject({
      belt: { width: 3, height: 1, items: [] },
    });
    const serialized = serializeSave(recovered);
    const stored = parseSave(serialized);

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    expect(stored.save.raidWasActive).toBe(false);
    expect(stored.save.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(stored.save.loadout.equipment.belt).toBeNull();
    expect(stored.save.loadout.equipment.backpack).toBeNull();
    expect(stored.save.loadout.weapons[0]?.instanceId).toBe('abandon-weapon-0');
    // Seed 5: sniper 44 → 23; rifle 91 → 45 (dano de 20%–60%).
    expect(stored.save.loadout.weapons[0]?.durability).toBe(23);
    expect(stored.save.loadout.weapons[0]?.mods?.stock?.defId).toBe('mod_stock_heavy');
    expect(stored.save.loadout.weapons[1]?.instanceId).toBe('abandon-weapon-1');
    expect(stored.save.loadout.weapons[1]?.durability).toBe(45);
    expect(stored.save.loadout.activeIndex).toBe(1);
    // A entrada original não é mutada.
    expect(JSON.stringify(withTier)).toBe(inputSnapshot);
  });

  it('não cria itens com id kit-0001 quando o cofre preserva esse id', () => {
    const source = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    const withSafe: SaveV4 = {
      ...source,
      raidWasActive: true,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'kit-0001', defId: 'item_keycard', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };

    const recovered = applyAbandonedRun(withSafe as unknown as SaveV3, NOW);
    const stored = parseSave(serializeSave(recovered));

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    const safeIds = stored.save.safeGrid.items.map((entry) => entry.instance.instanceId);
    const backpackIds = stored.save.backpack.items.map((entry) => entry.instance.instanceId);
    expect(safeIds).toEqual(['kit-0001']);
    expect(backpackIds).toEqual([]);
    expect(backpackIds).not.toContain('kit-0001');
    expect(new Set(backpackIds).size).toBe(backpackIds.length);
    // O cofre sobrevive intacto ao abandono.
    expect(stored.save.safeGrid.items[0]?.instance.defId).toBe('item_keycard');
  });
});

describe('applyAbandonedRun — P5.3: petUnlocked preservado', () => {
  function v4WithPet(petUnlocked: boolean): SaveV4 {
    const save = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as SaveV4;
    return {
      ...save,
      petUnlocked,
      raidWasActive: true,
    };
  }

  it('preserva petUnlocked=true ao abandonar a run e no round-trip serialize/parse', () => {
    const source = v4WithPet(true);
    const recovered = applyAbandonedRun(source as unknown as SaveV3, NOW);
    expect(recovered.petUnlocked).toBe(true);
    expect(recovered.backpack.items).toEqual([]);

    const parsed = parseSave(serializeSave(recovered as unknown as SaveV4));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.save.petUnlocked).toBe(true);
    expect(parsed.save.raidWasActive).toBe(false);
  });

  it('preserva petUnlocked=false explícito mesmo com item no cofre', () => {
    const source = v4WithPet(false);
    const locked: SaveV4 = {
      ...source,
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'abandon-safe-key', defId: 'item_keycard', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    const recovered = applyAbandonedRun(locked as unknown as SaveV3, NOW);
    expect(recovered.petUnlocked).toBe(false);
    expect(recovered.safeGrid?.items).toHaveLength(1);

    const parsed = parseSave(serializeSave(recovered as unknown as SaveV4));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.save.petUnlocked).toBe(false);
    expect(parsed.save.safeGrid.items).toHaveLength(1);
  });
});
