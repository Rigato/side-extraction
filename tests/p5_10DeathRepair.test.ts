/**
 * P5.10 — Regressões de backend da nova política de morte, anti-softlock de
 * mochila (`equipPouch`) e curva convexa de reparo (CR e sucata).
 *
 * Testes puros/backend: `durability.ts`, `raid.ts` e `InventorySystem`. Sem
 * Phaser/React; determinísticos por seed.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import {
  DEATH_ARMOR_LOSS_CHANCE,
  DEATH_DURABILITY_DAMAGE_MAX,
  DEATH_DURABILITY_DAMAGE_MIN,
  applyAbandonedRun,
  buildBasicKitGrant,
  computeLost,
  resolveDeathPenalty,
  type BasicKitGrant,
  type DeathPenaltyEquipmentSnapshot,
} from '../src/shared/raid';
import {
  getItemDurability,
  getItemMaxDurability,
  getRepairCosts,
  repairCostCredits,
  repairCostScrap,
} from '../src/shared/durability';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID,
  STASH_GRID,
  getItemDef,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  type SaveData,
  type SaveV3,
  type SaveV4,
  type SerializedGrid,
} from '../src/shared/persistence';

const FIXED_NOW = (): Date => new Date('2026-12-17T12:00:00.000Z');
const NEW_TIME = new Date('2026-12-17T13:00:00.000Z');

function inst(
  instanceId: string,
  defId: string,
  durability?: number,
): ItemInstance {
  return {
    instanceId,
    defId,
    quantity: 1,
    ...(durability === undefined ? {} : { durability }),
  };
}

function stack(
  instanceId: string,
  defId: string,
  quantity: number,
): ItemInstance {
  return { instanceId, defId, quantity };
}

function grid(
  width: number,
  height: number,
  items: readonly GridItem[] = [],
): InventoryGrid & SerializedGrid {
  return { width, height, items: [...items] };
}

function countInGrid(source: InventoryGrid, defId: string): number {
  return source.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

/* -------------------------------------------------------------------------- */
/* 1. Curva convexa de reparo (CR e sucata)                                   */
/* -------------------------------------------------------------------------- */

interface RepairCase {
  readonly label: string;
  readonly value: number;
  readonly cr: { readonly 20: number; readonly 25: number; readonly 50: number; readonly 100: number };
  readonly scrap: { readonly 20: number; readonly 25: number; readonly 50: number; readonly 100: number };
}

// Valores sem desconto derivados das fórmulas do plano (fração faltante f).
const REPAIR_CASES: readonly RepairCase[] = [
  {
    label: 'Pistola (180)',
    value: 180,
    cr: { 20: 33, 25: 44, 50: 105, 100: 258 },
    scrap: { 20: 2, 25: 2, 50: 3, 100: 7 },
  },
  {
    label: 'SMG (320)',
    value: 320,
    cr: { 20: 59, 25: 77, 50: 185, 100: 458 },
    scrap: { 20: 2, 25: 2, 50: 3, 100: 7 },
  },
  {
    label: 'Carabina (380)',
    value: 380,
    cr: { 20: 70, 25: 92, 50: 220, 100: 544 },
    scrap: { 20: 2, 25: 2, 50: 4, 100: 8 },
  },
  {
    label: 'Rifle (520)',
    value: 520,
    cr: { 20: 95, 25: 126, 50: 301, 100: 744 },
    scrap: { 20: 2, 25: 2, 50: 4, 100: 8 },
  },
  {
    label: 'Sniper (680)',
    value: 680,
    cr: { 20: 125, 25: 164, 50: 394, 100: 973 },
    scrap: { 20: 2, 25: 3, 50: 5, 100: 9 },
  },
  {
    label: 'Colete Balístico (120)',
    value: 120,
    cr: { 20: 22, 25: 29, 50: 70, 100: 172 },
    scrap: { 20: 2, 25: 2, 50: 3, 100: 5 },
  },
  {
    label: 'Armadura Tática (220)',
    value: 220,
    cr: { 20: 41, 25: 53, 50: 128, 100: 315 },
    scrap: { 20: 2, 25: 2, 50: 3, 100: 7 },
  },
  {
    label: 'Armadura Pesada (420)',
    value: 420,
    cr: { 20: 77, 25: 102, 50: 243, 100: 601 },
    scrap: { 20: 2, 25: 2, 50: 4, 100: 8 },
  },
] as const;

function currentForDamagePercent(max: number, damagePercent: number): number {
  return max - Math.round((max * damagePercent) / 100);
}

describe('P5.10 — curva convexa de reparo (CR e sucata)', () => {
  it('segue a fórmula exata para os 8 itens em 20/25/50/100% de dano', () => {
    const max = 200;
    for (const item of REPAIR_CASES) {
      for (const pct of [20, 25, 50, 100] as const) {
        const current = currentForDamagePercent(max, pct);
        const credits = repairCostCredits(current, max, item.value);
        const scrap = repairCostScrap(current, max, 1, item.value);
        expect(credits, `${item.label} CR ${pct}%`).toBe(item.cr[pct]);
        expect(scrap, `${item.label} sucata ${pct}%`).toBe(item.scrap[pct]);
      }
    }
  });

  it('aplica a fórmula explícita (sem tabela) para créditos e sucata', () => {
    for (const item of REPAIR_CASES) {
      for (const pct of [20, 25, 50, 100] as const) {
        const f = pct / 100;
        const current = currentForDamagePercent(200, pct);
        const severity = 0.45 * f + 0.85 * Math.pow(f, 1.5);
        const expectedCredits = Math.max(
          5,
          Math.ceil(item.value * severity * 1.1),
        );
        const tierFactor = 1 + Math.floor(item.value / 180);
        const expectedScrap = Math.max(
          1,
          Math.ceil(
            (0.6 + 4.4 * Math.pow(f, 1.35)) * (0.75 + 0.25 * tierFactor),
          ),
        );
        expect(repairCostCredits(current, 200, item.value), item.label).toBe(
          expectedCredits,
        );
        expect(repairCostScrap(current, 200, 1, item.value), item.label).toBe(
          expectedScrap,
        );
      }
    }
  });

  it('cresce de forma convexa: o incremento percentual aumenta com o dano', () => {
    const max = 200;
    for (const item of REPAIR_CASES) {
      const cost = (pct: number): number =>
        repairCostCredits(currentForDamagePercent(max, pct), max, item.value);
      const slope = (a: number, b: number): number =>
        (cost(b) - cost(a)) / (b - a);

      expect(slope(20, 25), `${item.label} 20→25`).toBeLessThan(
        slope(25, 50),
      );
      expect(slope(25, 50), `${item.label} 25→50`).toBeLessThan(
        slope(50, 100),
      );
      expect(cost(100), `${item.label} 100%`).toBeGreaterThan(2 * cost(50));
      expect(cost(50), `${item.label} 50%`).toBeGreaterThan(2 * cost(25));
    }

    // Sucata: nos itens reais o ceil suaviza a curva; a convexidade estrita
    // aparece no valor contínuo (tier alto, value 18000).
    const highTier = (current: number): number =>
      repairCostScrap(current, 100, 1, 18000);
    const v25 = highTier(75);
    const v50 = highTier(50);
    const v75 = highTier(25);
    const v100 = highTier(0);
    expect([v25, v50, v75, v100]).toEqual([34, 61, 94, 130]);
    expect(v50 - v25).toBeGreaterThan(0);
    expect((v75 - v50) / 25).toBeGreaterThan((v50 - v25) / 25);
    expect((v100 - v75) / 25).toBeGreaterThan((v75 - v50) / 25);
  });

  it('escala a sucata por tier/value e mantém o value opcional retrocompatível', () => {
    expect(repairCostScrap(0, 200, 1, 0)).toBe(5); // tier 1
    expect(repairCostScrap(0, 200, 1, 120)).toBe(5); // tier 1
    expect(repairCostScrap(0, 200, 1, 179)).toBe(5); // tier 1
    expect(repairCostScrap(0, 200, 1, 180)).toBe(7); // tier 2
    expect(repairCostScrap(0, 200, 1, 359)).toBe(7); // tier 2
    expect(repairCostScrap(0, 200, 1, 360)).toBe(8); // tier 3
    expect(repairCostScrap(0, 200, 1, 539)).toBe(8); // tier 3
    expect(repairCostScrap(0, 200, 1, 540)).toBe(9); // tier 4
    expect(repairCostScrap(0, 200, 1, 720)).toBe(10); // tier 5

    // 4º argumento opcional: sem value/inválido equivale a tier 1.
    expect(repairCostScrap(0, 200)).toBe(5);
    expect(repairCostScrap(0, 200, 1)).toBe(5);
    expect(repairCostScrap(0, 200, 1, -180)).toBe(5);
    expect(repairCostScrap(0, 200, 1, Number.NaN)).toBe(5);
    expect(repairCostScrap(0, 200, 1, 680)).toBe(9);
    // Ordem dos parâmetros: (current, max, costMultiplier?, value?).
    expect(repairCostScrap(0, 200, 0.85)).toBe(4);
    expect(repairCostScrap(0, 200, 0.85, 680)).toBe(7);
  });

  it('aplica descontos Ala 2 ×0,9 e logistics ×0,85 sobre o inteiro final (floor, mín 1)', () => {
    // Pistola 100%: base 258 CR; ×0,9=232; ×0,85=219; combinado 0,765=197.
    expect(repairCostCredits(0, 200, 180)).toBe(258);
    expect(repairCostCredits(0, 200, 180, 0.9)).toBe(232);
    expect(repairCostCredits(0, 200, 180, 0.85)).toBe(219);
    expect(repairCostCredits(0, 200, 180, 0.9 * 0.85)).toBe(197);

    // Sucata Pistola (tier 2) 100%: base 7; ×0,9=6; ×0,85=5; combinado=5.
    expect(repairCostScrap(0, 200, 1, 180)).toBe(7);
    expect(repairCostScrap(0, 200, 0.9, 180)).toBe(6);
    expect(repairCostScrap(0, 200, 0.85, 180)).toBe(5);
    expect(repairCostScrap(0, 200, 0.9 * 0.85, 180)).toBe(5);

    // Piso 1 nunca é violado, nem com desconto.
    expect(repairCostScrap(199, 200, 0.85, 0)).toBe(1);
    expect(repairCostScrap(199, 200, 0.9, 0)).toBe(1);
    expect(repairCostCredits(199, 200, 1, 0.85)).toBe(4);
  });

  it('getRepairCosts passa o value do item e o multiplicador para as duas moedas', () => {
    const smgDef = getItemDef('weapon_smg');
    const smgFull = getRepairCosts(inst('smg', 'weapon_smg', 0), smgDef);
    expect(smgFull).toMatchObject({
      current: 0,
      max: getItemMaxDurability('weapon_smg'),
      fraction: 1,
      creditsCost: 458,
      scrapCost: 7, // tier 2 (value 320), não tier 1 (5)
    });
    const heavy = getRepairCosts(
      inst('armor', 'equip_body_armor_heavy', 0),
      getItemDef('equip_body_armor_heavy'),
    );
    expect(heavy).toMatchObject({ creditsCost: 601, scrapCost: 8 });

    const discounted = getRepairCosts(
      inst('smg', 'weapon_smg', 0),
      smgDef,
      0.9 * 0.85,
    );
    expect(discounted).toMatchObject({ creditsCost: 350, scrapCost: 5 });
    // Sem `def` explícito o helper resolve o ItemDef pelo defId da instância.
    expect(getRepairCosts(inst('smg', 'weapon_smg', 0))).toMatchObject({
      creditsCost: 458,
      scrapCost: 7,
    });
  });
});

/* -------------------------------------------------------------------------- */
/* 2. Política de morte determinística (resolveDeathPenalty)                  */
/* -------------------------------------------------------------------------- */

function fullEquipment(
  armorDurability = 80,
  helmetDurability = 60,
): DeathPenaltyEquipmentSnapshot {
  return {
    armor: inst('armor', 'equip_body_armor_basic', armorDurability),
    helmet: inst('helmet', 'equip_helmet_tactical', helmetDurability),
    belt: inst('belt', 'equip_belt_basic'),
    backpack: inst('bag', 'equip_backpack_basic'),
  };
}

function twoWeapons(): [ItemInstance, ItemInstance] {
  return [
    inst('w0', 'weapon_pistol', 110),
    inst('w1', 'weapon_smg', 100),
  ];
}

describe('P5.10 — resolveDeathPenalty determinística', () => {
  it('expõe as constantes da política', () => {
    expect(DEATH_ARMOR_LOSS_CHANCE).toBe(0.45);
    expect(DEATH_DURABILITY_DAMAGE_MIN).toBe(0.2);
    expect(DEATH_DURABILITY_DAMAGE_MAX).toBe(0.6);
  });

  it('mesma seed (número ou string) produz o mesmo resultado e não muta a entrada', () => {
    const equipment = fullEquipment();
    const weapons = twoWeapons();
    const weapon0 = weapons[0];
    weapon0.mods = { optic: inst('mod-optic', 'mod_optic') };
    const input = { seed: 5, equipment, weapons };
    const snapshot = JSON.stringify(input);

    const numericA = resolveDeathPenalty(input);
    const numericB = resolveDeathPenalty(input);
    expect(numericA).toEqual(numericB);

    const stringA = resolveDeathPenalty({ seed: 'raid-alpha', equipment, weapons });
    const stringB = resolveDeathPenalty({ seed: 'raid-alpha', equipment, weapons });
    expect(stringA).toEqual(stringB);

    expect(JSON.stringify(input)).toBe(snapshot);
    expect(numericA.equipment).not.toBe(equipment);
    expect(numericA.equipment.armor).not.toBe(equipment.armor);
    expect(numericA.weapons[0]).not.toBe(weapon0);
    expect(numericA.weapons[0]?.mods).not.toBe(weapon0.mods);
    expect(numericA.weapons[0]?.mods?.optic).not.toBe(weapon0.mods.optic);
    expect(numericA.weapons[0]?.mods?.optic?.instanceId).toBe('mod-optic');
  });

  it('seed 0: mochila e cinto sempre perdidos; armadura e capacete perdidos entram em lostEquipped na ordem', () => {
    const result = resolveDeathPenalty({
      seed: 0,
      equipment: fullEquipment(),
      weapons: twoWeapons(),
    });

    expect(result.equipment).toEqual({
      armor: null,
      helmet: null,
      belt: null,
      backpack: null,
    });
    expect(result.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
      'equip_body_armor_basic',
      'equip_helmet_tactical',
    ]);
    expect(result.lostEquipped.every((entry) => entry.quantity === 1)).toBe(true);
    expect(result.lostEquipped[0]).toEqual({
      defId: 'equip_backpack_basic',
      name: getItemDef('equip_backpack_basic')?.name,
      quantity: 1,
    });
    // Sem rolagem de dano para peças perdidas; armas usam as rolagens 3 e 4.
    expect(result.damaged).toEqual([
      {
        slot: 'weapon0',
        instanceId: 'w0',
        defId: 'weapon_pistol',
        before: 110,
        after: 78,
        loss: 32,
      },
      {
        slot: 'weapon1',
        instanceId: 'w1',
        defId: 'weapon_smg',
        before: 100,
        after: 74,
        loss: 26,
      },
    ]);
    expect(result.weapons[0]).toMatchObject({ instanceId: 'w0', durability: 78 });
    expect(result.weapons[1]).toMatchObject({ instanceId: 'w1', durability: 74 });
  });

  it('seed 5: peças sobreviventes sofrem dano 20–60% e damaged segue a ordem fixa', () => {
    const result = resolveDeathPenalty({
      seed: 5,
      equipment: fullEquipment(),
      weapons: twoWeapons(),
    });

    expect(result.equipment.armor).toMatchObject({
      instanceId: 'armor',
      durability: 57,
    });
    expect(result.equipment.helmet).toMatchObject({
      instanceId: 'helmet',
      durability: 33,
    });
    expect(result.equipment.belt).toBeNull();
    expect(result.equipment.backpack).toBeNull();
    expect(result.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
    ]);
    expect(result.damaged.map((entry) => entry.slot)).toEqual([
      'armor',
      'helmet',
      'weapon0',
      'weapon1',
    ]);
    expect(result.damaged.map((entry) => [entry.before, entry.after, entry.loss])).toEqual([
      [80, 57, 23],
      [60, 33, 27],
      [110, 84, 26],
      [100, 56, 44],
    ]);
    expect(result.weapons[0]?.durability).toBe(84);
    expect(result.weapons[1]?.durability).toBe(56);
  });

  it('seed 1: capacete perdido e armadura preservada; armas nunca são perdidas', () => {
    const result = resolveDeathPenalty({
      seed: 1,
      equipment: fullEquipment(),
      weapons: twoWeapons(),
    });

    expect(result.equipment.armor).toMatchObject({ durability: 47 });
    expect(result.equipment.helmet).toBeNull();
    expect(result.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
      'equip_helmet_tactical',
    ]);
    expect(result.damaged.map((entry) => entry.slot)).toEqual([
      'armor',
      'weapon0',
      'weapon1',
    ]);
    expect(result.weapons[0]?.durability).toBe(45);
    expect(result.weapons[1]?.durability).toBe(41);
    expect(result.lostEquipped.map((entry) => entry.defId)).not.toContain(
      'weapon_pistol',
    );
    expect(result.lostEquipped.map((entry) => entry.defId)).not.toContain(
      'weapon_smg',
    );
  });

  it('mochila e cinto são sempre perdidos sem consumir rolagem 45%, em qualquer seed', () => {
    for (let seed = 0; seed < 25; seed += 1) {
      const result = resolveDeathPenalty({
        seed,
        equipment: {
          belt: inst('belt', 'equip_belt_basic'),
          backpack: inst('bag', 'equip_backpack_basic'),
        },
        weapons: [],
      });
      expect(result.equipment.backpack, `seed ${seed}`).toBeNull();
      expect(result.equipment.belt, `seed ${seed}`).toBeNull();
      expect(result.lostEquipped.map((entry) => entry.defId)).toEqual([
        'equip_backpack_basic',
        'equip_belt_basic',
      ]);
      expect(result.damaged).toEqual([]);
    }
  });

  it('armadura/capacete têm taxa determinística de ~45% em N=200 seeds e dano na faixa 20%–60%', () => {
    const N = 200;
    let armorLost = 0;
    let helmetLost = 0;
    let armorDamaged = 0;
    let helmetDamaged = 0;

    for (let seed = 0; seed < N; seed += 1) {
      const result = resolveDeathPenalty({
        seed,
        equipment: {
          armor: inst('armor', 'equip_body_armor_basic', 100),
          helmet: inst('helmet', 'equip_helmet_tactical', 70),
        },
      });
      if (result.equipment.armor === null) armorLost += 1;
      if (result.equipment.helmet === null) helmetLost += 1;

      for (const damage of result.damaged) {
        if (damage.slot === 'armor') armorDamaged += 1;
        if (damage.slot === 'helmet') helmetDamaged += 1;
        const minLoss = Math.max(
          1,
          Math.round(damage.before * DEATH_DURABILITY_DAMAGE_MIN),
        );
        const maxLoss = Math.max(
          1,
          Math.round(damage.before * DEATH_DURABILITY_DAMAGE_MAX),
        );
        expect(damage.loss, `seed ${seed} ${damage.slot}`).toBeGreaterThanOrEqual(
          minLoss,
        );
        expect(damage.loss, `seed ${seed} ${damage.slot}`).toBeLessThanOrEqual(
          maxLoss,
        );
        expect(damage.after).toBe(Math.max(0, damage.before - damage.loss));
      }
    }

    // Margem segura e determinística em volta de 45% (N fixo = 200).
    expect(armorLost / N).toBeGreaterThanOrEqual(0.4);
    expect(armorLost / N).toBeLessThanOrEqual(0.5);
    expect(helmetLost / N).toBeGreaterThanOrEqual(0.4);
    expect(helmetLost / N).toBeLessThanOrEqual(0.5);
    expect(armorLost).toBeGreaterThan(0);
    expect(armorLost).toBeLessThan(N);
    expect(helmetLost).toBeGreaterThan(0);
    expect(helmetLost).toBeLessThan(N);
    expect(armorDamaged).toBe(N - armorLost);
    expect(helmetDamaged).toBe(N - helmetLost);
  });

  it('armas existentes nunca são perdidas e sempre recebem dano dentro da faixa; entradas ausentes são seguras', () => {
    for (let seed = 0; seed < 50; seed += 1) {
      const result = resolveDeathPenalty({
        seed,
        weapons: [inst('a', 'weapon_pistol', 90), inst('b', 'weapon_sniper', 40)],
      });
      expect(result.weapons[0]?.instanceId, `seed ${seed}`).toBe('a');
      expect(result.weapons[1]?.instanceId, `seed ${seed}`).toBe('b');
      expect(result.lostEquipped).toEqual([]);
      for (const [weapon, slot] of [
        [result.weapons[0], 'weapon0'],
        [result.weapons[1], 'weapon1'],
      ] as const) {
        expect(weapon, `seed ${seed} ${slot}`).not.toBeNull();
        const damage = result.damaged.find((entry) => entry.slot === slot);
        expect(damage, `seed ${seed} ${slot}`).toBeDefined();
        expect(damage?.before).toBe(slot === 'weapon0' ? 90 : 40);
        expect(damage?.after).toBeLessThan(damage?.before ?? 0);
        expect(damage?.loss).toBeGreaterThanOrEqual(
          Math.max(1, Math.round((damage?.before ?? 0) * 0.2)),
        );
        expect(damage?.loss).toBeLessThanOrEqual(
          Math.max(1, Math.round((damage?.before ?? 0) * 0.6)),
        );
      }
    }

    // Sem equipamento/armas: tupla vazia de armas, sem lançar.
    expect(resolveDeathPenalty({ seed: 0 })).toEqual({
      equipment: { armor: null, helmet: null, belt: null, backpack: null },
      weapons: [null, null],
      lostEquipped: [],
      damaged: [],
    });

    // Durabilidade ausente = cheia; item sem durabilidade é clonado sem dano;
    // durabilidade 0 não gera entrada em damaged.
    const full = resolveDeathPenalty({
      seed: 5,
      weapons: [inst('full', 'weapon_pistol')],
    });
    // Sem armadura/capacete, a 1ª rolagem vai para a arma: P6.4 160 → 84.
    expect(full.weapons[0]?.durability).toBe(84);
    expect(full.damaged[0]).toMatchObject({ before: 160, after: 84, loss: 76 });

    const nonDurable = resolveDeathPenalty({
      seed: 5,
      weapons: [inst('scrap', 'loot_scrap')],
    });
    expect(nonDurable.weapons[0]).toEqual(inst('scrap', 'loot_scrap'));
    expect(nonDurable.damaged).toEqual([]);

    const broken = resolveDeathPenalty({
      seed: 5,
      weapons: [inst('broken', 'weapon_pistol', 0)],
    });
    expect(broken.weapons[0]?.durability).toBe(0);
    expect(broken.damaged).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. applyAbandonedRun                                                       */
/* -------------------------------------------------------------------------- */

function makeAbandonedSave(overrides: Partial<SaveV4> = {}): SaveV4 {
  const base = createDefaultSave({ now: FIXED_NOW });
  const weapon0: ItemInstance = {
    ...inst('save-w0', 'weapon_pistol', 110),
    mods: { optic: inst('save-optic', 'mod_optic') },
  };
  const stash = grid(STASH_GRID.w, STASH_GRID.h, [
    { instance: inst('stash-scrap', 'loot_scrap'), x: 0, y: 0 },
    { instance: inst('stash-bag', 'equip_backpack_basic'), x: 2, y: 0 },
  ]);
  const safeGrid = grid(2, 2, [
    { instance: inst('safe-key', 'item_keycard'), x: 0, y: 0 },
  ]);
  return {
    ...base,
    savedAt: '2026-12-17T11:00:00.000Z',
    raidWasActive: true,
    credits: 432,
    petUnlocked: true,
    stash,
    backpack: grid(8, 6, [
      { instance: inst('bag-med', 'item_medkit'), x: 0, y: 0 },
      { instance: stack('bag-ammo', 'ammo_9mm', 1), x: 1, y: 0 },
    ]),
    belt: grid(3, 1, [
      { instance: inst('belt-scrap', 'loot_scrap'), x: 0, y: 0 },
    ]),
    safeGrid,
    loadout: {
      weapons: [weapon0, inst('save-w1', 'weapon_smg', 100)],
      activeIndex: 1,
      equipment: {
        armor: inst('save-armor', 'equip_body_armor_basic', 80),
        helmet: inst('save-helmet', 'equip_helmet_tactical', 60),
        belt: inst('save-belt', 'equip_belt_basic'),
        backpack: inst('save-bag', 'equip_backpack_basic'),
      },
    },
    ...overrides,
  };
}

describe('P5.10 — applyAbandonedRun aplica a política de morte determinística', () => {
  it('seed 5: perde mochila/cinto, danifica sobreviventes e preserva stash/safe/credits/progressão', () => {
    const save = makeAbandonedSave();
    const snapshot = JSON.stringify(save);
    const result = applyAbandonedRun(
      save as unknown as SaveV3,
      NEW_TIME,
      5,
    ) as unknown as SaveV4;

    // Entrada original intacta; retorno não é o mesmo objeto.
    expect(JSON.stringify(save)).toBe(snapshot);
    expect(result).not.toBe(save);

    expect(result.version).toBe(4);
    expect(result.raidWasActive).toBe(false);
    expect(result.savedAt).toBe(NEW_TIME.toISOString());
    expect(result.backpack).toEqual({ width: 8, height: 6, items: [] });
    expect(result.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(result.loadout.activeIndex).toBe(1);
    expect(result.loadout.equipment).toEqual({
      armor: expect.objectContaining({
        instanceId: 'save-armor',
        defId: 'equip_body_armor_basic',
        durability: 57,
      }),
      helmet: expect.objectContaining({
        instanceId: 'save-helmet',
        defId: 'equip_helmet_tactical',
        durability: 33,
      }),
      belt: null,
      backpack: null,
    });
    expect(result.loadout.weapons[0]).toMatchObject({
      instanceId: 'save-w0',
      defId: 'weapon_pistol',
      durability: 84,
    });
    expect(result.loadout.weapons[0]?.mods?.optic?.instanceId).toBe('save-optic');
    expect(result.loadout.weapons[1]).toMatchObject({
      instanceId: 'save-w1',
      defId: 'weapon_smg',
      durability: 56,
    });

    // Stash, cofre, créditos e progressão preservados.
    expect(result.stash).toEqual(save.stash);
    expect(result.stash).toBe(save.stash);
    expect(result.safeGrid).toEqual(save.safeGrid);
    expect(result.safeGrid).toBe(save.safeGrid);
    expect(result.credits).toBe(432);
    expect(result.petUnlocked).toBe(true);
    expect(result.biomeProgress).toEqual(save.biomeProgress);
    expect(result.progression).toEqual(save.progression);
    expect(result.baseWings).toEqual(save.baseWings);
    expect(result.preRaidBuff).toBe(save.preRaidBuff);

    // Round-trip de save v4 continua válido.
    const stored = parseSave(serializeSave(result));
    expect(stored.ok).toBe(true);
    if (stored.ok) {
      expect(stored.save.raidWasActive).toBe(false);
      expect(stored.save.backpack).toEqual({ width: 8, height: 6, items: [] });
      expect(stored.save.belt).toEqual({ width: 3, height: 1, items: [] });
      expect(stored.save.loadout.equipment.backpack).toBeNull();
      expect(stored.save.loadout.equipment.belt).toBeNull();
      expect(stored.save.loadout.equipment.armor?.durability).toBe(57);
      expect(stored.save.loadout.weapons[0]?.durability).toBe(84);
      expect(stored.save.loadout.weapons[1]?.durability).toBe(56);
    }
  });

  it('seed 0: perde também armadura e capacete, listando-os no estado resultante', () => {
    const save = makeAbandonedSave();
    const stored = parseSave(
      serializeSave(
        applyAbandonedRun(save as unknown as SaveV3, NEW_TIME, 0),
      ) as unknown as SaveV3,
    );

    expect(stored.ok).toBe(true);
    if (!stored.ok) {
      return;
    }
    expect(stored.save.loadout.equipment.armor).toBeNull();
    expect(stored.save.loadout.equipment.helmet).toBeNull();
    expect(stored.save.loadout.equipment.belt).toBeNull();
    expect(stored.save.loadout.equipment.backpack).toBeNull();
    expect(stored.save.loadout.weapons[0]?.durability).toBe(78);
    expect(stored.save.loadout.weapons[1]?.durability).toBe(74);
  });

  it('é determinística com seed explícita e com fallback derivado de savedAt|now', () => {
    const save = makeAbandonedSave();
    const withExplicitA = applyAbandonedRun(save as unknown as SaveV3, NEW_TIME, 5);
    const withExplicitB = applyAbandonedRun(save as unknown as SaveV3, NEW_TIME, 5);
    expect(withExplicitA).toEqual(withExplicitB);

    const fallbackA = applyAbandonedRun(save as unknown as SaveV3, NEW_TIME);
    const fallbackB = applyAbandonedRun(save as unknown as SaveV3, NEW_TIME);
    expect(fallbackA).toEqual(fallbackB);
    const fallbackSeed = `${save.savedAt}|${NEW_TIME.getTime()}`;
    expect(fallbackA).toEqual(
      applyAbandonedRun(save as unknown as SaveV3, NEW_TIME, fallbackSeed),
    );
  });

  it('clona loadout/equipamento/instâncias modificadas sem compartilhar referência com o input', () => {
    const save = makeAbandonedSave();
    const result = applyAbandonedRun(
      save as unknown as SaveV3,
      NEW_TIME,
      5,
    ) as unknown as SaveV4;

    expect(result.backpack).not.toBe(save.backpack);
    expect(result.belt).not.toBe(save.belt);
    expect(result.loadout).not.toBe(save.loadout);
    expect(result.loadout.weapons).not.toBe(save.loadout.weapons);
    expect(result.loadout.weapons[0]).not.toBe(save.loadout.weapons[0]);
    expect(result.loadout.weapons[0]?.mods?.optic).not.toBe(
      save.loadout.weapons[0]?.mods?.optic,
    );
    expect(result.loadout.equipment).not.toBe(save.loadout.equipment);
    expect(result.loadout.equipment.armor).not.toBe(
      save.loadout.equipment.armor,
    );

    // Mutar o retorno não contamina a entrada.
    const mutableWeapon = result.loadout.weapons[0];
    expect(mutableWeapon).not.toBeNull();
    if (mutableWeapon) {
      mutableWeapon.durability = 1;
      if (mutableWeapon.mods?.optic) {
        mutableWeapon.mods.optic.quantity = 99;
      }
    }
    const mutableArmor = result.loadout.equipment.armor;
    if (mutableArmor) {
      mutableArmor.durability = 1;
    }
    (result.backpack.items as unknown as GridItem[]).push({
      instance: inst('mutated', 'loot_scrap'),
      x: 0,
      y: 0,
    });

    expect(save.loadout.weapons[0]?.durability).toBe(110);
    expect(save.loadout.weapons[0]?.mods?.optic?.quantity).toBe(1);
    expect(save.loadout.equipment.armor?.durability).toBe(80);
    expect(save.backpack.items).toHaveLength(2);
  });

  it('SaveV3 sem equipment segue suportado: só armas danificam e grades zeram', () => {
    const save: SaveV3 = {
      version: 3,
      savedAt: '2026-12-17T11:00:00.000Z',
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: inst('v3-stash', 'loot_scrap'), x: 0, y: 0 },
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
        { instance: inst('v3-med', 'item_medkit'), x: 0, y: 0 },
      ]),
      loadout: {
        weapons: [inst('v3-smg', 'weapon_smg'), null],
        activeIndex: 0,
      },
      raidWasActive: true,
    };
    const snapshot = JSON.stringify(save);

    const result = applyAbandonedRun(save, NEW_TIME, 1);

    expect(JSON.stringify(save)).toBe(snapshot);
    expect(result.raidWasActive).toBe(false);
    expect('equipment' in result.loadout).toBe(false);
    expect(result.backpack).toEqual({ width: 8, height: 6, items: [] });
    expect(result.belt).toEqual({ width: 3, height: 1, items: [] });
    expect(result.loadout.weapons[0]?.instanceId).toBe('v3-smg');
    // Sem armor/helmet, o seed 1 consome a primeira rolagem na arma: P6.4 240 → 132.
    expect(result.loadout.weapons[0]?.durability).toBe(132);
    expect(result.stash.items).toHaveLength(1);
    expect(result.stash.items[0]?.instance.defId).toBe('loot_scrap');
  });
});

/* -------------------------------------------------------------------------- */
/* 4. InventorySystem.handleDeath(seed) e equivalência/combinação de perdas    */
/* -------------------------------------------------------------------------- */

function makeInventorySave(overrides: Partial<SaveV4> = {}): SaveV4 {
  const base = createDefaultSave({ now: FIXED_NOW });
  const weapon0: ItemInstance = {
    ...inst('inv-w0', 'weapon_pistol', 110),
    mods: { optic: inst('inv-optic', 'mod_optic') },
  };
  return {
    ...base,
    credits: 432,
    petUnlocked: true,
    stash: grid(STASH_GRID.w, STASH_GRID.h, [
      { instance: inst('inv-stash-scrap', 'loot_scrap'), x: 0, y: 0 },
    ]),
    backpack: grid(8, 6, [
      { instance: inst('inv-med', 'item_medkit'), x: 0, y: 0 },
      { instance: stack('inv-ammo', 'ammo_9mm', 60), x: 1, y: 0 },
      { instance: inst('inv-scrap', 'loot_scrap'), x: 2, y: 0 },
    ]),
    belt: grid(3, 1, [
      { instance: inst('inv-belt-scrap', 'loot_scrap'), x: 0, y: 0 },
    ]),
    safeGrid: grid(2, 2, [
      { instance: inst('inv-safe-key', 'item_keycard'), x: 0, y: 0 },
    ]),
    loadout: {
      weapons: [weapon0, inst('inv-w1', 'weapon_smg', 100)],
      activeIndex: 1,
      equipment: {
        armor: inst('inv-armor', 'equip_body_armor_basic', 80),
        helmet: inst('inv-helmet', 'equip_helmet_tactical', 60),
        belt: inst('inv-belt', 'equip_belt_basic'),
        backpack: inst('inv-bag', 'equip_backpack_basic'),
      },
    },
    ...overrides,
  };
}

function makeInventorySystem(
  initialSave: SaveData,
): {
  system: InventorySystem;
  bus: GameBus;
  sink: SaveSink;
} {
  const bus = new GameBus();
  const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink: sink,
    now: FIXED_NOW,
  });
  return { system, bus, sink };
}

describe('P5.10 — InventorySystem.handleDeath(seed)', () => {
  it('aplica resolveDeathPenalty: equipamento/armas/grades/lostEquipped e publica/persiste', () => {
    const save = makeInventorySave();
    const { system, sink } = makeInventorySystem(save);
    const expected = resolveDeathPenalty({
      seed: 5,
      equipment: save.loadout.equipment,
      weapons: save.loadout.weapons,
    });

    // Mesma captura de conteúdos que o RaidScene faz antes de handleDeath.
    const beltBefore = system.getBeltGrid();
    const contentLosses: GridItem[] = [
      ...system.getBackpack().items,
      ...(beltBefore ? beltBefore.items : []),
    ];

    const penalty = system.handleDeath(5);

    expect(penalty).toEqual(expected);
    expect(penalty.equipment).toEqual({
      armor: expect.objectContaining({ durability: 57 }),
      helmet: expect.objectContaining({ durability: 33 }),
      belt: null,
      backpack: null,
    });
    expect(penalty.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
    ]);
    expect(penalty.damaged.map((entry) => entry.slot)).toEqual([
      'armor',
      'helmet',
      'weapon0',
      'weapon1',
    ]);

    // Estado interno reflete o resultado.
    expect(system.getEquipment().armor?.durability).toBe(57);
    expect(system.getEquipment().helmet?.durability).toBe(33);
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getWeaponSlots()[0]).toMatchObject({
      instanceId: 'inv-w0',
      durability: 84,
    });
    expect(system.getWeaponSlots()[0]?.mods?.optic?.instanceId).toBe('inv-optic');
    expect(system.getWeaponSlots()[1]).toMatchObject({
      instanceId: 'inv-w1',
      durability: 56,
    });
    expect(system.getActiveWeaponSlot()).toBe(1);
    expect(system.getBackpack()).toEqual({ width: 8, height: 6, items: [] });
    expect(system.getBeltGrid()).toEqual({ width: 3, height: 1, items: [] });
    expect(system.getStash().items.map((e) => e.instance.instanceId)).toEqual([
      'inv-stash-scrap',
    ]);
    expect(system.getSafeGrid().items.map((e) => e.instance.instanceId)).toEqual([
      'inv-safe-key',
    ]);
    expect(system.getCredits()).toBe(432);

    // resumo `lost[]` combinando conteúdos + equipados perdidos.
    const equippedLosses = penalty.lostEquipped.map((entry) => ({
      instance: {
        instanceId: '',
        defId: entry.defId,
        quantity: entry.quantity,
      },
      x: 0,
      y: 0,
    }));
    const lost = computeLost([...contentLosses, ...equippedLosses]);
    expect(lost).toEqual([
      { defId: 'ammo_9mm', name: 'Munição 9mm', quantity: 60 },
      { defId: 'equip_backpack_basic', name: 'Mochila Tática', quantity: 1 },
      { defId: 'equip_belt_basic', name: 'Cinto Tático', quantity: 1 },
      { defId: 'item_medkit', name: 'Medkit', quantity: 1 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 2 },
    ]);

    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.backpack?.items).toEqual([]);
    expect(saved?.belt?.items).toEqual([]);
    expect(saved?.loadout.equipment?.backpack).toBeNull();
    expect(saved?.loadout.equipment?.belt).toBeNull();
    expect(saved?.loadout.equipment?.armor?.durability).toBe(57);
    expect(saved?.loadout.weapons[0]?.durability).toBe(84);
    expect(saved?.credits).toBe(432);
  });

  it('seed 0: mochila/cinto/armadura/capacete perdidos entram em lostEquipped e no lost combinado', () => {
    const save = makeInventorySave();
    const { system } = makeInventorySystem(save);
    const contentLosses: GridItem[] = [...system.getBackpack().items];

    const penalty = system.handleDeath(0);

    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().helmet).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().backpack).toBeNull();
    expect(penalty.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_basic',
      'equip_belt_basic',
      'equip_body_armor_basic',
      'equip_helmet_tactical',
    ]);
    const equippedLosses = penalty.lostEquipped.map((entry) => ({
      instance: {
        instanceId: '',
        defId: entry.defId,
        quantity: entry.quantity,
      },
      x: 0,
      y: 0,
    }));
    const lost = computeLost([...contentLosses, ...equippedLosses]);
    expect(lost.map((entry) => entry.defId)).toEqual([
      'ammo_9mm',
      'equip_backpack_basic',
      'equip_belt_basic',
      'equip_body_armor_basic',
      'equip_helmet_tactical',
      'item_medkit',
      'loot_scrap',
    ]);
    expect(lost.find((e) => e.defId === 'equip_body_armor_basic')?.name).toBe(
      'Colete Balístico',
    );
    expect(lost.find((e) => e.defId === 'equip_helmet_tactical')?.name).toBe(
      'Capacete Tático',
    );
  });

  it('seed 0 com grade 5×4 normaliza para 8×6; armas nunca são perdidas', () => {
    const save = makeInventorySave({
      backpack: grid(5, 4, [
        { instance: inst('bag-med', 'item_medkit'), x: 0, y: 0 },
      ]),
    });
    const { system } = makeInventorySystem(save);
    const penalty = system.handleDeath(0);

    expect(system.getBackpack()).toEqual({ width: 8, height: 6, items: [] });
    expect(system.getBeltGrid()).toEqual({ width: 3, height: 1, items: [] });
    expect(penalty.weapons[0]?.instanceId).toBe('inv-w0');
    expect(penalty.weapons[1]?.instanceId).toBe('inv-w1');
    expect(penalty.lostEquipped.map((entry) => entry.defId)).not.toContain(
      'weapon_pistol',
    );
    expect(penalty.lostEquipped.map((entry) => entry.defId)).not.toContain(
      'weapon_smg',
    );
  });

  it('applyAbandonedRun e handleDeath com a mesma seed produzem o mesmo estado de armas/equipamento', () => {
    for (const seed of [0, 1, 5]) {
      const save = makeInventorySave({ raidWasActive: true });
      const { system } = makeInventorySystem(save);
      const penalty = system.handleDeath(seed);
      const abandoned = parseSave(
        serializeSave(
          applyAbandonedRun(
            save as unknown as SaveV3,
            NEW_TIME,
            seed,
          ) as unknown as SaveData,
        ),
      );
      expect(abandoned.ok, `seed ${seed}`).toBe(true);
      if (!abandoned.ok) {
        continue;
      }
      const abandonedLoadout = abandoned.save.loadout;

      expect(penalty.weapons[0]?.durability, `seed ${seed} w0`).toBe(
        abandonedLoadout.weapons[0]?.durability,
      );
      expect(penalty.weapons[1]?.durability, `seed ${seed} w1`).toBe(
        abandonedLoadout.weapons[1]?.durability,
      );
      expect(penalty.weapons[0]?.instanceId).toBe(
        abandonedLoadout.weapons[0]?.instanceId,
      );
      expect(penalty.weapons[1]?.instanceId).toBe(
        abandonedLoadout.weapons[1]?.instanceId,
      );
      expect(penalty.equipment.armor?.durability ?? null, `seed ${seed} armor`).toBe(
        abandonedLoadout.equipment.armor?.durability ?? null,
      );
      expect(
        penalty.equipment.helmet?.durability ?? null,
        `seed ${seed} helmet`,
      ).toBe(abandonedLoadout.equipment.helmet?.durability ?? null);
      expect(penalty.equipment.belt).toBeNull();
      expect(penalty.equipment.backpack).toBeNull();
      expect(abandonedLoadout.equipment.belt).toBeNull();
      expect(abandonedLoadout.equipment.backpack).toBeNull();
      expect(abandoned.save.backpack).toEqual({
        width: 8,
        height: 6,
        items: [],
      });
      expect(abandoned.save.belt).toEqual({ width: 3, height: 1, items: [] });
      expect(system.getActiveWeaponSlot()).toBe(
        abandonedLoadout.activeIndex,
      );
      expect(system.getEquipment().armor?.durability ?? null).toBe(
        abandonedLoadout.equipment.armor?.durability ?? null,
      );
      expect(system.getEquipment().helmet?.durability ?? null).toBe(
        abandonedLoadout.equipment.helmet?.durability ?? null,
      );
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 5. Anti-softlock: equipPouch (grant + InventorySystem)                     */
/* -------------------------------------------------------------------------- */

const EMPTY_GRANT: BasicKitGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 0,
  medkits: 0,
};

function saveNoBackpack(overrides: Partial<SaveData> = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h),
    backpack: grid(8, 6),
    belt: grid(3, 1),
    safeGrid: grid(2, 2),
    loadout: {
      weapons: [null, null],
      activeIndex: 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: null,
      },
    },
    ...overrides,
  };
}

describe('P5.10 — anti-softlock equipPouch', () => {
  it('buildBasicKitGrant retorna equipPouch:true com hasAnyBackpack:false, mesmo com arma/munição', () => {
    expect(
      buildBasicKitGrant({
        hasAnyWeapon: false,
        totalAmmo: 0,
        totalMedkits: 0,
        hasAnyBackpack: false,
      }),
    ).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
      equipPouch: true,
    });

    expect(
      buildBasicKitGrant({
        hasAnyWeapon: false,
        totalAmmo: 0,
        totalMedkits: 2,
        hasAnyBackpack: false,
      }),
    ).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
      equipPouch: true,
    });

    // Com arma preservada e sem mochila: campos normais zerados + pochete.
    expect(
      buildBasicKitGrant({
        hasAnyWeapon: true,
        totalAmmo: 0,
        totalMedkits: 0,
        hasAnyBackpack: false,
      }),
    ).toEqual({ ...EMPTY_GRANT, equipPouch: true });

    expect(
      buildBasicKitGrant({
        hasAnyWeapon: false,
        totalAmmo: 45,
        totalMedkits: 1,
        hasAnyBackpack: false,
      }),
    ).toEqual({ ...EMPTY_GRANT, equipPouch: true });
  });

  it('buildBasicKitGrant mantém o contrato legado (sem a chave equipPouch) quando omitido ou true', () => {
    const legacy = buildBasicKitGrant({
      hasAnyWeapon: false,
      totalAmmo: 0,
      totalMedkits: 0,
    });
    expect(legacy).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
    expect('equipPouch' in legacy).toBe(false);

    const owned = buildBasicKitGrant({
      hasAnyWeapon: true,
      totalAmmo: 10,
      totalMedkits: 0,
      hasAnyBackpack: true,
    });
    expect(owned).toEqual(EMPTY_GRANT);
    expect('equipPouch' in owned).toBe(false);
  });

  it('requestBasicKit sem nenhuma mochila equipa a pochete 3×3 e entrega o kit', () => {
    const { system, sink } = makeInventorySystem(saveNoBackpack());

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');
    expect(system.getBackpack().width).toBe(3);
    expect(system.getBackpack().height).toBe(3);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.countAmmo('9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(1);
    expect(countInGrid(system.getBackpack(), 'ammo_12g')).toBe(0);
    for (const entry of system.getBackpack().items) {
      expect(entry.x).toBeGreaterThanOrEqual(0);
      expect(entry.y).toBeGreaterThanOrEqual(0);
      expect(entry.x).toBeLessThan(3);
      expect(entry.y).toBeLessThan(3);
    }
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
  });

  it('pós-morte com arma preservada e sem mochila: concede apenas a pochete', () => {
    const save = saveNoBackpack({
      loadout: {
        weapons: [inst('kept-pistol', 'weapon_pistol'), null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: null,
        },
      },
    });
    const { system, bus } = makeInventorySystem(save);
    const toasts: string[] = [];
    bus.on('ui:toast', (payload) => toasts.push(payload.message));

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');
    expect(system.getBackpack()).toEqual({ width: 3, height: 3, items: [] });
    // Arma preservada, sem nova pistola/munição/medkit.
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('kept-pistol');
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.countAmmo('9mm')).toBe(0);
    expect(system.countAmmo('12g')).toBe(0);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(0);
    expect(toasts.at(-1)).toContain('pochete');
  });

  it('com mochila na stash (sem equipada) não concede pochete', () => {
    const save = saveNoBackpack({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        { instance: inst('stash-bag', 'equip_backpack_basic'), x: 0, y: 0 },
      ]),
    });
    const { system } = makeInventorySystem(save);

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().width).toBe(8);
    expect(system.getBackpack().height).toBe(6);
    expect(system.getBackpack().items.some((e) => e.instance.defId === 'equip_backpack_pouch')).toBe(false);
    expect(system.getStash().items.map((e) => e.instance.defId)).toEqual([
      'equip_backpack_basic',
    ]);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(1);
  });

  it('com mochila equipada não concede nem troca a pochete', () => {
    const save = saveNoBackpack({
      backpack: grid(6, 5),
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: inst('owned-bag', 'equip_backpack_basic'),
        },
      },
    });
    const { system } = makeInventorySystem(save);

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquipment().backpack?.instanceId).toBe('owned-bag');
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_basic');
    expect(system.getBackpack().width).toBe(6);
    expect(system.getBackpack().height).toBe(5);
    expect(system.getBackpack().items.some((e) => e.instance.defId === 'equip_backpack_pouch')).toBe(false);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
  });

  it('mochila no cofre do Pet desbloqueado conta como mochila possuída', () => {
    const save = saveNoBackpack({
      petUnlocked: true,
      safeGrid: grid(2, 2, [
        { instance: inst('safe-bag', 'equip_backpack_basic'), x: 0, y: 0 },
      ]),
    });
    const { system } = makeInventorySystem(save);

    expect(system.requestBasicKit()).toBe(true);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items.some((e) => e.instance.defId === 'equip_backpack_pouch')).toBe(false);
    expect(system.getSafeGrid().items.map((e) => e.instance.defId)).toEqual([
      'equip_backpack_basic',
    ]);
  });

  it('applyBasicKit direto com equipPouch:true equipa 3×3 antes de conceder os itens', () => {
    const { system } = makeInventorySystem(saveNoBackpack());
    const grant: BasicKitGrant = {
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
      equipPouch: true,
    };

    system.applyBasicKit(grant);

    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');
    expect(system.getBackpack().width).toBe(3);
    expect(system.getBackpack().height).toBe(3);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.countAmmo('9mm')).toBe(45);
    expect(countInGrid(system.getBackpack(), 'item_medkit')).toBe(1);
  });

  it('não duplica a pochete se já houver mochila equipada (applyBasicKit direto)', () => {
    const save = saveNoBackpack({
      backpack: grid(6, 5, [
        { instance: inst('keep-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: inst('existing-bag', 'equip_backpack_basic'),
        },
      },
    });
    const { system } = makeInventorySystem(save);

    system.applyBasicKit({
      equipPistol: false,
      ammo9mm: 10,
      ammo12g: 0,
      medkits: 0,
      equipPouch: true,
    });

    expect(system.getEquipment().backpack?.instanceId).toBe('existing-bag');
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_basic');
    expect(system.getBackpack().width).toBe(6);
    expect(system.getBackpack().height).toBe(5);
    expect(system.getBackpack().items.map((e) => e.instance.defId)).toEqual([
      'loot_scrap',
      'ammo_9mm',
    ]);
    expect(
      system.getStash().items.some((e) => e.instance.defId === 'equip_backpack_pouch'),
    ).toBe(false);
  });
});
