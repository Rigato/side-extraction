/**
 * P6.4 — Durabilidade das armas (WP3):
 * tetos calibrados, desgaste unitário, compatibilidade de saves antigos,
 * rejeição de valores acima do novo teto e coerência dos custos de reparo.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import {
  WEAPON_DURABILITY_WEAR_PER_SHOT,
  getItemDurability,
  getItemMaxDurability,
  getRepairCosts,
  repairCostCredits,
  repairCostScrap,
} from '../src/shared/durability';
import { GameBus } from '../src/shared/gameBus';
import { ITEM_DEFS, getItemDef, type ItemInstance } from '../src/shared/items';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
} from '../src/shared/persistence';
import { SAVE_V4_FIXTURE } from './fixtures/etapa4';

const FIXED_NOW = (): Date => new Date('2026-12-18T12:00:00.000Z');

const NEW_WEAPON_CAPS: ReadonlyArray<[string, number]> = [
  ['weapon_pistol', 160],
  ['weapon_smg', 240],
  ['weapon_shotgun', 140],
  ['weapon_carbine', 210],
  ['weapon_rifle', 200],
  ['weapon_sniper', 85],
  ['weapon_grenade_launcher', 50],
];

function item(instanceId: string, defId: string, durability?: number): ItemInstance {
  return {
    instanceId,
    defId,
    quantity: 1,
    ...(durability === undefined ? {} : { durability }),
  };
}

describe('P6.4 — novos tetos de durabilidade das 7 armas', () => {
  it('declara exatamente 160/240/140/210/200/85/50 e mantém desgaste unitário 1', () => {
    expect(WEAPON_DURABILITY_WEAR_PER_SHOT).toBe(1);
    for (const [defId, cap] of NEW_WEAPON_CAPS) {
      expect(getItemDef(defId)?.maxDurability, defId).toBe(cap);
      expect(getItemMaxDurability(defId), defId).toBe(cap);
    }
    // Armaduras/capacetes/multitool permanecem nos valores atuais.
    expect(getItemMaxDurability('equip_body_armor_basic')).toBe(105);
    expect(getItemMaxDurability('equip_helmet_tactical')).toBe(70);
    expect(getItemMaxDurability('item_multitool')).toBe(3);
  });

  it('cada arma nova desgasta exatamente 1 ponto por disparo a partir do teto', () => {
    for (const [defId, cap] of NEW_WEAPON_CAPS) {
      const bus = new GameBus();
      const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
      const base = createDefaultSave({ now: FIXED_NOW });
      const system = new InventorySystem({
        bus,
        initialSave: {
          ...base,
          loadout: {
            ...base.loadout,
            weapons: [item(`w-${defId}`, defId), null],
            activeIndex: 0,
          },
        },
        saveSink: sink,
        now: FIXED_NOW,
      });

      expect(system.getEquippedWeapon()?.durability).toBeUndefined();
      expect(system.getEquippedWeapon() && getItemDurability(system.getEquippedWeapon())).toBe(
        cap,
      );
      expect(system.wearWeaponDurability(`w-${defId}`), defId).toBe(true);
      expect(system.getWeaponSlots()[0]?.durability, defId).toBe(cap - 1);
      expect(bus.getInventory()?.loadout.weapons[0]?.durability, defId).toBe(cap - 1);
      expect(
        vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].loadout.weapons[0]?.durability,
        defId,
      ).toBe(cap - 1);
      system.dispose();
    }
  });
});

describe('P6.4 — compatibilidade de saves e validação no persistence', () => {
  it('save antigo com durabilidade <= teto legado (110/160) continua carregando intacto', () => {
    const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
      loadout: { weapons: Array<Record<string, unknown> | null> };
    };
    const smg = raw.loadout.weapons[0];
    expect(smg).not.toBeNull();
    if (!smg) return;
    smg['durability'] = 110;
    raw.loadout.weapons[1] = {
      instanceId: 'legacy-pistol-110',
      defId: 'weapon_pistol',
      quantity: 1,
      durability: 110,
    };

    const parsed = parseSave(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.save.loadout.weapons[0]?.durability).toBe(110);
    expect(parsed.save.loadout.weapons[1]?.durability).toBe(110);
    expect(getItemDurability(parsed.save.loadout.weapons[0])).toBe(110);
    expect(getItemDurability(parsed.save.loadout.weapons[1])).toBe(110);
    // Campo ausente continua equivalendo ao NOVO teto cheio.
    expect(getItemDurability(item('fresh-smg', 'weapon_smg'))).toBe(240);
  });

  it('rejeita durability acima do novo teto de cada arma e aceita o teto exato', () => {
    for (const [defId, cap] of NEW_WEAPON_CAPS) {
      const makeRaw = (durability: number): Record<string, unknown> => {
        const raw = JSON.parse(JSON.stringify(SAVE_V4_FIXTURE)) as {
          loadout: { weapons: Array<Record<string, unknown> | null> };
        };
        raw.loadout.weapons[0] = {
          instanceId: `cap-${defId}`,
          defId,
          quantity: 1,
          durability,
        };
        return raw as unknown as Record<string, unknown>;
      };

      expect(parseSave(makeRaw(cap)).ok, `${defId} @ ${cap}`).toBe(true);
      const parsedAtCap = parseSave(makeRaw(cap));
      if (parsedAtCap.ok) {
        expect(parsedAtCap.save.loadout.weapons[0]?.durability, defId).toBe(cap);
      }

      const invalid = parseSave(makeRaw(cap + 1));
      expect(invalid.ok, `${defId} @ ${cap + 1}`).toBe(false);
      if (!invalid.ok) {
        expect(invalid.reason, defId).toContain('durabilidade');
      }
    }
  });

  it('round-trip de serializeSave preserva os novos tetos e valores intermediários', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    for (const [defId, cap] of NEW_WEAPON_CAPS) {
      const save = {
        ...base,
        loadout: {
          ...base.loadout,
          weapons: [item(`rt-${defId}`, defId, cap - 3), null] as [
            ItemInstance,
            null,
          ],
        },
      };
      const parsed = parseSave(JSON.parse(serializeSave(save)));
      expect(parsed.ok, defId).toBe(true);
      if (parsed.ok) {
        expect(parsed.save.loadout.weapons[0]?.durability, defId).toBe(cap - 3);
      }
    }
  });
});

describe('P6.4 — custos de reparo coerentes com os novos tetos', () => {
  it('getRepairCosts deriva créditos/sucata das fórmulas usando o teto novo', () => {
    for (const [defId, cap] of NEW_WEAPON_CAPS) {
      const def = ITEM_DEFS[defId];
      expect(def, defId).toBeDefined();
      if (!def) continue;

      for (const current of [cap - 1, Math.floor(cap / 2), 0]) {
        const view = getRepairCosts(item('w', defId, current), def);
        expect(view, `${defId} @ ${current}`).not.toBeNull();
        if (!view) continue;
        expect(view.max).toBe(cap);
        expect(view.current).toBe(current);
        expect(view.missing).toBe(cap - current);
        expect(view.percent).toBe(Math.round((current / cap) * 100));
        expect(view.creditsCost).toBe(
          repairCostCredits(current, cap, def.value ?? 0),
        );
        expect(view.scrapCost).toBe(
          repairCostScrap(current, cap, 1, def.value ?? 0),
        );
      }
      expect(getRepairCosts(item('full', defId), def)).toMatchObject({
        full: true,
        creditsCost: 0,
        scrapCost: 0,
      });
    }
  });
});
