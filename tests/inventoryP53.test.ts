/**
 * P5.3 — Peso estilo Tarkov, 5 tiers de mochilas (1×1 guardadas), Pet
 * craftável/cofre bloqueado e durabilidade/reparo agressivos.
 *
 * Testes de integração do InventorySystem sobre os contratos P5.3, sem Phaser
 * nem React.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import { GameBus } from '../src/shared/gameBus';
import type { ToastPayload } from '../src/shared/events';
import {
  BACKPACK_GRID_BASIC,
  BACKPACK_GRID_EXPEDITION,
  BACKPACK_GRID_LARGE,
  BACKPACK_GRID_POUCH,
  BACKPACK_GRID_SMALL,
  STASH_GRID,
  getBackpackCarryCapacityKg,
  getItemDef,
  type GridItem,
  type InventoryGrid,
  type ItemId,
  type ItemInstance,
} from '../src/shared/items';
import { addItem } from '../src/shared/inventoryMath';
import {
  ARMOR_WEAR_PER_ABSORBED_DAMAGE,
  computeEquipmentWear,
  getItemMaxDurability,
} from '../src/shared/durability';
import {
  createDefaultSave,
  type SaveData,
  type SerializedGrid,
} from '../src/shared/persistence';
import {
  allocateSkill,
  applyXp,
  createDefaultProgression,
  type Progression,
  type SkillNodeId,
} from '../src/shared/skills';

const FIXED_NOW = (): Date => new Date('2026-12-16T10:00:00.000Z');

const SAFE_LOCKED_MESSAGE =
  'Cofre do Pet bloqueado: fabrique o Mini-Drone na Bancada.';
const SAFE_UPGRADE_LOCKED_MESSAGE =
  'Fabrique o Mini-Drone na Bancada antes de expandir o cofre.';
const PET_CRAFTED_MESSAGE =
  'Mini-Drone Mula-01 fabricado: Cofre Seguro 2×2 liberado!';
const PET_ALREADY_CRAFTED_MESSAGE =
  'Mini-Drone Mula-01 já foi fabricado: Cofre Seguro 2×2 já está liberado.';

function baseSave(overrides: Partial<SaveData> = {}): SaveData {
  return {
    ...createDefaultSave({ now: FIXED_NOW }),
    ...overrides,
  };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): SerializedGrid {
  return { width, height, items };
}

function entry(
  instanceId: string,
  defId: string,
  x = 0,
  y = 0,
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): GridItem {
  return {
    instance: { instanceId, defId, quantity, ...extra },
    x,
    y,
  };
}

function captureToasts(bus: GameBus): ToastPayload[] {
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });
  return toasts;
}

function makeSystem(
  initialSave: SaveData,
  saveSink: SaveSink | null = null,
): { system: InventorySystem; bus: GameBus; toasts: ToastPayload[] } {
  const bus = new GameBus();
  const toasts = captureToasts(bus);
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink,
    now: FIXED_NOW,
  });
  return { system, bus, toasts };
}

function stashWithMaterials(
  materials: ReadonlyArray<{ defId: ItemId; quantity: number }>,
): SerializedGrid {
  const working: InventoryGrid = { width: STASH_GRID.w, height: STASH_GRID.h, items: [] };
  let sequence = 0;
  for (const material of materials) {
    for (let index = 0; index < material.quantity; index += 1) {
      sequence += 1;
      const result = addItem(working, {
        instanceId: `mat-${sequence.toString().padStart(3, '0')}`,
        defId: material.defId,
        quantity: 1,
      });
      if (result.remainingQuantity > 0) {
        throw new Error(`Fixture não comportou ${material.defId}`);
      }
    }
  }
  return { width: working.width, height: working.height, items: working.items };
}

function countDef(gridValue: InventoryGrid, defId: string): number {
  return gridValue.items
    .filter((item) => item.instance.defId === defId)
    .reduce((total, item) => total + item.instance.quantity, 0);
}

function findDef(
  gridValue: InventoryGrid,
  defId: string,
): GridItem | undefined {
  return gridValue.items.find((item) => item.instance.defId === defId);
}

function progressionWithXp(
  xp: number,
  nodes: readonly SkillNodeId[],
): Progression {
  let progress = applyXp(createDefaultProgression(), xp).progress;
  for (const node of nodes) {
    progress = allocateSkill(progress, node);
  }
  return progress;
}

/* -------------------------------------------------------------------------- */
/* Peso Tarkov (P5.3)                                                         */
/* -------------------------------------------------------------------------- */

describe('P5.3 — peso estilo Tarkov', () => {
  it('save inicial P5.9: 4,15 kg / 18 kg (teto 21,6) com pochete 0,25 + pistola 1,2 + kit 2,7', () => {
    const { system } = makeSystem(createDefaultSave({ now: FIXED_NOW }));

    expect(system.getBackpackWeightKg()).toBeCloseTo(2.7, 6);
    expect(system.getCarriedWeightKg()).toBeCloseTo(4.15, 6);
    expect(system.getMaxCarryWeightKg()).toBe(18);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(21.6, 6);
    expect(system.getWeightRatio()).toBeCloseTo(4.15 / 18, 6);
    const uiWeight = system.getInventoryUiState().weight;
    expect(uiWeight.kg).toBeCloseTo(4.15, 6);
    expect(uiWeight.maxKg).toBe(18);
    expect(uiWeight.band).toBe('light');
  });

  it('safeGrid do Pet fica isento do peso carregado', () => {
    const { system } = makeSystem({
      ...createDefaultSave({ now: FIXED_NOW }),
      petUnlocked: true,
    });
    const medkit = findDef(system.getBackpack(), 'item_medkit');
    expect(medkit).toBeDefined();
    const before = system.getCarriedWeightKg();

    expect(
      system.moveSafeItem('toSafe', medkit?.instance.instanceId ?? ''),
    ).toBe(true);

    // A pilha inteira de 2 medkits (2 × 0,45 = 0,9 kg) foi ao cofre e não soma.
    expect(system.getCarriedWeightKg()).toBeCloseTo(before - 0.9, 6);
    expect(system.getSafeGrid().items).toHaveLength(1);
    expect(system.getSafeGrid().items[0]?.instance.quantity).toBe(2);
    expect(countDef(system.getBackpack(), 'item_medkit')).toBe(0);
  });

  it('soma armas equipadas (com mods recursivos), armadura, capacete, cinto e mochila', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const equippedSmg: ItemInstance = {
      instanceId: 'eq-smg',
      defId: 'weapon_smg',
      quantity: 1,
      mods: {
        muzzle: { instanceId: 'eq-muzzle', defId: 'mod_suppressor', quantity: 1 },
        optic: { instanceId: 'eq-optic', defId: 'mod_optic', quantity: 1 },
        underbarrel: { instanceId: 'eq-under', defId: 'mod_foregrip', quantity: 1 },
        magazine: { instanceId: 'eq-mag', defId: 'mod_extended_mag', quantity: 1 },
        stock: { instanceId: 'eq-stock', defId: 'mod_stock_light', quantity: 1 },
      },
    };
    const equippedPistol: ItemInstance = {
      instanceId: 'eq-pistol',
      defId: 'weapon_pistol',
      quantity: 1,
      mods: {
        optic: { instanceId: 'eq-pistol-optic', defId: 'mod_optic', quantity: 1 },
      },
    };
    const save = baseSave({
      petUnlocked: true,
      stash: grid(STASH_GRID.w, STASH_GRID.h),
      backpack: grid(6, 5),
      belt: grid(3, 1),
      safeGrid: grid(2, 2, [entry('safe-scrap', 'loot_scrap')]),
      loadout: {
        ...base.loadout,
        weapons: [equippedSmg, equippedPistol],
        activeIndex: 0,
        equipment: {
          armor: { instanceId: 'eq-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          helmet: { instanceId: 'eq-helmet', defId: 'equip_helmet_tactical', quantity: 1 },
          belt: { instanceId: 'eq-belt', defId: 'equip_belt_basic', quantity: 1 },
          backpack: { instanceId: 'eq-bag', defId: 'equip_backpack_basic', quantity: 1 },
        },
      },
    });

    const { system } = makeSystem(save);
    // SMG 2,6 + mods 1,55 = 4,15; pistola 1,2 + óptica 0,25 = 1,45;
    // armadura 4,0 + capacete 1,2 + cinto 0,35 + mochila 0,65 = 6,2.
    // Total equipado 11,8 kg; a sucata de 0,45 kg no safeGrid é isenta.
    expect(system.getCarriedWeightKg()).toBeCloseTo(11.8, 6);
    expect(system.getInventorySummary().weightKg).toBeCloseTo(11.8, 6);
  });

  it('capacidade nominal total por mochila (18/22/27/34/42) e sem mochila (14)', () => {
    expect(getBackpackCarryCapacityKg('equip_backpack_pouch')).toBe(18);
    expect(getBackpackCarryCapacityKg('equip_backpack_small')).toBe(22);
    expect(getBackpackCarryCapacityKg('equip_backpack_basic')).toBe(27);
    expect(getBackpackCarryCapacityKg('equip_backpack_large')).toBe(34);
    expect(getBackpackCarryCapacityKg('equip_backpack_expedition')).toBe(42);
    expect(getBackpackCarryCapacityKg(null)).toBe(14);
    expect(getBackpackCarryCapacityKg(undefined)).toBe(14);
    expect(getBackpackCarryCapacityKg('loot_scrap')).toBe(14);

    for (const [defId, capacity] of [
      ['equip_backpack_pouch', 18],
      ['equip_backpack_small', 22],
      ['equip_backpack_basic', 27],
      ['equip_backpack_large', 34],
      ['equip_backpack_expedition', 42],
    ] as const) {
      const base = createDefaultSave({ now: FIXED_NOW });
      const { system } = makeSystem(
        baseSave({
          loadout: {
            ...base.loadout,
            weapons: [null, null],
            equipment: {
              armor: null,
              helmet: null,
              belt: null,
              backpack: { instanceId: `eq-${defId}`, defId, quantity: 1 },
            },
          },
          backpack: grid(3, 3),
          stash: grid(STASH_GRID.w, STASH_GRID.h),
        }),
      );

      expect(system.getMaxCarryWeightKg(), defId).toBe(capacity);
      expect(system.getMaxCarryLimitKg(), defId).toBeCloseTo(capacity * 1.2, 6);
      expect(system.getInventoryUiState().weight.maxKg, defId).toBe(capacity);
    }
  });

  it('sem mochila: 14 kg nominal e 16,8 kg de teto; logistics_capacity soma +6 kg', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const withoutBackpack = baseSave({
      loadout: {
        ...base.loadout,
        weapons: [null, null],
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: null,
        },
      },
      backpack: grid(3, 3),
      stash: grid(STASH_GRID.w, STASH_GRID.h),
    });

    const plain = makeSystem(withoutBackpack).system;
    expect(plain.getMaxCarryWeightKg()).toBe(14);
    expect(plain.getMaxCarryLimitKg()).toBeCloseTo(16.8, 6);

    const talented = makeSystem({
      ...withoutBackpack,
      progression: progressionWithXp(5950, ['logistics_capacity']),
    }).system;
    expect(talented.getMaxCarryWeightKg()).toBe(20);
    expect(talented.getMaxCarryLimitKg()).toBeCloseTo(24, 6);

    // Com mochila: bônus soma sobre a capacidade total do tier (18 + 6 = 24).
    const pouchTalented = makeSystem({
      ...baseSave(),
      loadout: {
        ...base.loadout,
        weapons: [null, null],
        equipment: { ...base.loadout.equipment },
      },
      progression: progressionWithXp(5950, ['logistics_capacity']),
    }).system;
    expect(pouchTalented.getMaxCarryWeightKg()).toBe(24);
    expect(pouchTalented.getMaxCarryLimitKg()).toBeCloseTo(28.8, 6);
  });

  it('bloqueia overweight considerando o peso equipado (armadura vestida)', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const { system } = makeSystem(
      baseSave({
        backpack: grid(3, 3),
        loadout: {
          ...base.loadout,
          weapons: [
            { instanceId: 'eq-pistol', defId: 'weapon_pistol', quantity: 1 },
            null,
          ],
          equipment: {
            ...base.loadout.equipment,
            armor: { instanceId: 'eq-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          },
        },
      }),
    );

    // Peso equipado: pistola 1,2 + pochete 0,25 + armadura 4,0 = 5,45 kg.
    expect(system.getCarriedWeightKg()).toBeCloseTo(5.45, 6);
    expect(system.getMaxCarryWeightKg()).toBe(18);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(21.6, 6);

    // 40× 40mm = 14,0 kg → 19,45 kg (aceito; 4 pilhas de 10 encaixam na Pochete 3×3).
    expect(system.tryAddLoot('ammo_40mm', 40)).toEqual({ ok: true });
    expect(system.getCarriedWeightKg()).toBeCloseTo(19.45, 6);

    // +10× 40mm = 3,5 kg → 22,95 kg > 21,6 kg: recusa por peso sem mutar.
    expect(system.tryAddLoot('ammo_40mm', 10)).toEqual({
      ok: false,
      reason: 'overweight',
    });
    expect(system.countAmmo('40mm')).toBe(40);
    expect(system.getCarriedWeightKg()).toBeCloseTo(19.45, 6);
  });

  it('trocar a mochila recalcula peso carregado, capacidade nominal e teto', () => {
    const { system } = makeSystem(
      baseSave({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          entry('bag-small', 'equip_backpack_small', 0, 0),
        ]),
      }),
    );
    expect(system.getMaxCarryWeightKg()).toBe(18);
    expect(system.getCarriedWeightKg()).toBeCloseTo(4.15, 6);

    expect(system.equipEquipment('bag-small', 'backpack')).toBe(true);

    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_small');
    expect(system.getBackpack()).toMatchObject({ width: 5, height: 4 });
    expect(system.getMaxCarryWeightKg()).toBe(22);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(26.4, 6);
    expect(system.getInventoryUiState().weight.maxKg).toBe(22);
    // Kit 2,7 + pochete devolvida 0,25 na mochila + pistola 1,2 + compacta 0,45 = 4,6.
    expect(system.getCarriedWeightKg()).toBeCloseTo(4.6, 6);
    expect(countDef(system.getBackpack(), 'equip_backpack_pouch')).toBe(1);
  });

  it('P5.5: loot empilha na mochila (sucata 3, eletrônicos 5, médicos 4) respeitando stackMax', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const save = baseSave({
      stash: grid(STASH_GRID.w, STASH_GRID.h),
      backpack: grid(3, 3),
      loadout: {
        ...base.loadout,
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: {
            instanceId: 'eq-pouch-loot-stack',
            defId: 'equip_backpack_pouch',
            quantity: 1,
          },
        },
      },
    });
    const { system } = makeSystem(save);
    const quantitiesOf = (defId: ItemId): number[] =>
      system
        .getBackpack()
        .items.filter((gridEntry) => gridEntry.instance.defId === defId)
        .map((gridEntry) => gridEntry.instance.quantity)
        .sort((a, b) => a - b);

    expect(system.tryAddLoot('loot_scrap', 4)).toEqual({ ok: true });
    expect(quantitiesOf('loot_scrap')).toEqual([1, 3]);
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(4);
    expect(system.getCarriedWeightKg()).toBeCloseTo(0.25 + 4 * 0.45, 6);

    // +2 completa a pilha parcial 1/3 → [3, 3] sem nova célula.
    expect(system.tryAddLoot('loot_scrap', 2)).toEqual({ ok: true });
    expect(quantitiesOf('loot_scrap')).toEqual([3, 3]);
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(6);
    expect(system.getCarriedWeightKg()).toBeCloseTo(0.25 + 6 * 0.45, 6);

    expect(system.tryAddLoot('loot_electronics', 6)).toEqual({ ok: true });
    expect(quantitiesOf('loot_electronics')).toEqual([1, 5]);
    expect(countDef(system.getBackpack(), 'loot_electronics')).toBe(6);

    expect(system.tryAddLoot('loot_medsupplies', 5)).toEqual({ ok: true });
    expect(quantitiesOf('loot_medsupplies')).toEqual([1, 4]);
    expect(countDef(system.getBackpack(), 'loot_medsupplies')).toBe(5);

    // 2 + 2 + 2 pilhas 1×1 = 6 células na Pochete 3×3; peso total coerente.
    expect(system.getBackpack().items).toHaveLength(6);
    expect(system.getCarriedWeightKg()).toBeCloseTo(
      0.25 + 6 * 0.45 + 6 * 0.2 + 5 * 0.25,
      6,
    );
  });
});

/* -------------------------------------------------------------------------- */
/* 5 tiers de mochilas                                                         */
/* -------------------------------------------------------------------------- */

describe('P5.3 — 5 tiers de mochilas (guardadas 1×1)', () => {
  const TIERS: ReadonlyArray<{
    defId: ItemId;
    stored: { w: number; h: number };
    internal: { w: number; h: number };
    bonus: number;
    capacity: number;
  }> = [
    {
      defId: 'equip_backpack_pouch',
      stored: BACKPACK_GRID_POUCH,
      internal: { w: 3, h: 3 },
      bonus: 4,
      capacity: 18,
    },
    {
      defId: 'equip_backpack_small',
      stored: BACKPACK_GRID_SMALL,
      internal: { w: 5, h: 4 },
      bonus: 8,
      capacity: 22,
    },
    {
      defId: 'equip_backpack_basic',
      stored: BACKPACK_GRID_BASIC,
      internal: { w: 6, h: 5 },
      bonus: 13,
      capacity: 27,
    },
    {
      defId: 'equip_backpack_large',
      stored: BACKPACK_GRID_LARGE,
      internal: { w: 8, h: 6 },
      bonus: 20,
      capacity: 34,
    },
    {
      defId: 'equip_backpack_expedition',
      stored: BACKPACK_GRID_EXPEDITION,
      internal: { w: 10, h: 7 },
      bonus: 28,
      capacity: 42,
    },
  ];

  it('todas as mochilas ocupam 1×1 guardadas e declaram grid interno/capacidade corretos', () => {
    for (const tier of TIERS) {
      const def = getItemDef(tier.defId);
      expect(def, tier.defId).toBeDefined();
      expect(def?.grid, tier.defId).toEqual({ w: 1, h: 1 });
      expect(def?.equipment?.backpackGrid, tier.defId).toEqual(tier.internal);
      expect(def?.equipment?.carryCapacityKg, tier.defId).toBe(tier.bonus);
    }
  });

  it('equipar cada mochila gera a grade interna correta e a capacidade correspondente', () => {
    for (const tier of TIERS) {
      const base = createDefaultSave({ now: FIXED_NOW });
      const save = baseSave({
        stash: grid(STASH_GRID.w, STASH_GRID.h, [
          entry(`bag-${tier.defId}`, tier.defId, 0, 0),
        ]),
        backpack: grid(3, 3),
        loadout: {
          ...base.loadout,
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: null,
          },
        },
      });
      const { system } = makeSystem(save);

      expect(system.equipEquipment(`bag-${tier.defId}`, 'backpack'), tier.defId).toBe(
        true,
      );
      expect(system.getEquipment().backpack?.defId, tier.defId).toBe(tier.defId);
      expect(system.getBackpack(), tier.defId).toMatchObject({
        width: tier.internal.w,
        height: tier.internal.h,
        items: [],
      });
      expect(system.getMaxCarryWeightKg(), tier.defId).toBe(tier.capacity);
      expect(system.getMaxCarryLimitKg(), tier.defId).toBeCloseTo(
        tier.capacity * 1.2,
        6,
      );
      expect(system.getInventorySummary().totalSlots, tier.defId).toBe(
        tier.internal.w * tier.internal.h,
      );
    }
  });

  it('craft_backpack_expedition consome 14 sucata + 10 eletrônicos + 6 médicos e entrega a mochila', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 14 },
        { defId: 'loot_electronics', quantity: 10 },
        { defId: 'loot_medsupplies', quantity: 6 },
      ]),
      backpack: grid(6, 5),
      loadout: {
        ...createDefaultSave({ now: FIXED_NOW }).loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: { instanceId: 'eq-basic', defId: 'equip_backpack_basic', quantity: 1 },
        },
      },
    });
    const { system, toasts } = makeSystem(save, sink);

    // P5.5: materiais já estão em pilhas (sucata stackMax 3, eletrônicos 5,
    // médicos 4) e o craft consome por quantidade acumulada nessas pilhas.
    const scrapStacks = system
      .getStash()
      .items.filter((gridEntry) => gridEntry.instance.defId === 'loot_scrap');
    const electronicsStacks = system
      .getStash()
      .items.filter((gridEntry) => gridEntry.instance.defId === 'loot_electronics');
    const medStacks = system
      .getStash()
      .items.filter((gridEntry) => gridEntry.instance.defId === 'loot_medsupplies');
    expect(scrapStacks).toHaveLength(5);
    expect(scrapStacks.map((gridEntry) => gridEntry.instance.quantity).sort((a, b) => a - b)).toEqual([
      2, 3, 3, 3, 3,
    ]);
    expect(electronicsStacks.map((gridEntry) => gridEntry.instance.quantity)).toEqual([5, 5]);
    expect(medStacks.map((gridEntry) => gridEntry.instance.quantity).sort((a, b) => a - b)).toEqual([
      2, 4,
    ]);

    expect(system.craftItem('craft_backpack_expedition')).toBe(true);

    expect(countDef(system.getStash(), 'loot_scrap')).toBe(0);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(0);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(0);
    const crafted = findDef(system.getStash(), 'equip_backpack_expedition');
    expect(crafted?.instance.quantity).toBe(1);
    expect(system.getStash().items).toHaveLength(1);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(toasts.at(-1)?.message).toContain('Mochila de Expedição');
  });

  it('craft_backpack_expedition sem materiais falha atomicamente sem consumo nem entrega', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 14 },
        { defId: 'loot_electronics', quantity: 10 },
        { defId: 'loot_medsupplies', quantity: 5 },
      ]),
    });
    const { system, bus } = makeSystem(save, sink);
    const toasts = captureToasts(bus);

    expect(system.craftItem('craft_backpack_expedition')).toBe(false);

    expect(countDef(system.getStash(), 'loot_scrap')).toBe(14);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(10);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(5);
    expect(findDef(system.getStash(), 'equip_backpack_expedition')).toBeUndefined();
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('Faltam ingredientes');
  });
});

/* -------------------------------------------------------------------------- */
/* Pet: bloqueio, craft e cofre                                                */
/* -------------------------------------------------------------------------- */

describe('P5.3 — Pet bloqueado até fabricar o Mini-Drone', () => {
  it('default save petUnlocked=false bloqueia cofre (store/retrieve) sem mutar', () => {
    const { system, toasts } = makeSystem(createDefaultSave({ now: FIXED_NOW }));
    expect(system.isPetUnlocked()).toBe(false);

    const medkit = findDef(system.getBackpack(), 'item_medkit');
    expect(medkit).toBeDefined();
    const backpackBefore = JSON.stringify(system.getBackpack());

    expect(
      system.moveSafeItem('toSafe', medkit?.instance.instanceId ?? ''),
    ).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: SAFE_LOCKED_MESSAGE,
    });
    expect(system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
    expect(JSON.stringify(system.getBackpack())).toBe(backpackBefore);

    // Cofre legado com item mas petUnlocked=false também recusa retirada.
    const lockedRetrieveSave = baseSave({
      petUnlocked: false,
      safeGrid: grid(2, 2, [
        entry('safe-scrap', 'loot_scrap', 0, 0),
      ]),
      backpack: grid(3, 3),
    });
    const retrieve = makeSystem(lockedRetrieveSave);
    const safeBefore = JSON.stringify(retrieve.system.getSafeGrid());
    expect(retrieve.system.moveSafeItem('fromSafe', 'safe-scrap')).toBe(false);
    expect(retrieve.toasts.at(-1)).toEqual({
      tone: 'warning',
      message: SAFE_LOCKED_MESSAGE,
    });
    expect(JSON.stringify(retrieve.system.getSafeGrid())).toBe(safeBefore);
    expect(retrieve.system.getBackpack().items).toEqual([]);
    expect(retrieve.system.createSaveData().petUnlocked).toBe(false);
  });

  it('upgradeDroneSafe recusa sem Pet mesmo com Ala 3, créditos e materiais (sem débito)', () => {
    const save = baseSave({
      petUnlocked: false,
      baseWings: { unlocked: [1, 2, 3] },
      credits: 1000,
      stash: stashWithMaterials([{ defId: 'loot_electronics', quantity: 4 }]),
    });
    const { system, toasts } = makeSystem(save);
    const revisionBefore = system.getInventoryUiState().revision;

    expect(system.upgradeDroneSafe()).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: SAFE_UPGRADE_LOCKED_MESSAGE,
    });
    expect(system.getCredits()).toBe(1000);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(4);
    expect(system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
  });

  it('craft_pet_drone funciona sem Ala 2 consumindo 12/8/4 atomicamente e libera o cofre', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ]),
    });
    const { system, bus, toasts } = makeSystem(save, sink);
    expect(system.getBaseWings()).toEqual({ unlocked: [1] });

    expect(system.craftItem('craft_pet_drone')).toBe(true);

    expect(countDef(system.getStash(), 'loot_scrap')).toBe(0);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(0);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(0);
    expect(system.getStash().items).toEqual([]);
    expect(system.getBaseWings()).toEqual({ unlocked: [1] });
    expect(system.isPetUnlocked()).toBe(true);
    expect(system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
    expect(system.getInventoryUiState().petUnlocked).toBe(true);
    expect(bus.getInventory()?.petUnlocked).toBe(true);
    expect(system.createSaveData().petUnlocked).toBe(true);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(
      vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].petUnlocked,
    ).toBe(true);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: PET_CRAFTED_MESSAGE,
    });
  });

  it('craft_pet_drone consome ingredientes também da mochila preservando o kit', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ]),
    });
    const { system } = makeSystem(save, sink);

    const med = findDef(system.getStash(), 'loot_medsupplies');
    expect(med).toBeDefined();
    expect(med?.instance.quantity).toBe(4);
    expect(
      system.moveItem('stash', 'backpack', med?.instance.instanceId ?? ''),
    ).toBe(true);
    expect(countDef(system.getBackpack(), 'loot_medsupplies')).toBe(4);

    expect(system.craftItem('craft_pet_drone')).toBe(true);

    expect(countDef(system.getStash(), 'loot_scrap')).toBe(0);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(0);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(0);
    expect(countDef(system.getBackpack(), 'loot_medsupplies')).toBe(0);
    // Kit inicial intacto na Pochete 3×3 (medkit em pilha de 2 + ammo = 2 entradas).
    expect(countDef(system.getBackpack(), 'item_medkit')).toBe(2);
    expect(countDef(system.getBackpack(), 'ammo_9mm')).toBe(120);
    expect(system.getBackpack().items).toHaveLength(2);
    expect(system.isPetUnlocked()).toBe(true);
  });

  it('craft_pet_drone preserva itens legados já presentes no cofre 2×2 ao liberar', () => {
    const save = baseSave({
      petUnlocked: false,
      safeGrid: grid(2, 2, [entry('legacy-safe-scrap', 'loot_scrap', 0, 0)]),
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ]),
    });
    const { system } = makeSystem(save);

    expect(system.craftItem('craft_pet_drone')).toBe(true);
    expect(system.isPetUnlocked()).toBe(true);
    expect(system.getSafeGrid()).toMatchObject({ width: 2, height: 2 });
    expect(system.getSafeGrid().items.map((item) => item.instance.instanceId)).toEqual([
      'legacy-safe-scrap',
    ]);
  });

  it('repetir craft_pet_drone é recusado sem consumir materiais', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      petUnlocked: true,
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ]),
    });
    const { system, bus } = makeSystem(save, sink);
    const toasts = captureToasts(bus);

    expect(system.craftItem('craft_pet_drone')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: PET_ALREADY_CRAFTED_MESSAGE,
    });
    expect(countDef(system.getStash(), 'loot_scrap')).toBe(12);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(8);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(4);
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
  });

  it('faltando materiais: craft_pet_drone recusa sem mutação nem rollback parcial', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const save = baseSave({
      stash: stashWithMaterials([
        { defId: 'loot_scrap', quantity: 11 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ]),
    });
    const { system, bus } = makeSystem(save, sink);
    const toasts = captureToasts(bus);
    const snapshot = JSON.stringify(system.createSaveData());

    expect(system.craftItem('craft_pet_drone')).toBe(false);

    expect(JSON.stringify(system.createSaveData())).toBe(snapshot);
    expect(countDef(system.getStash(), 'loot_scrap')).toBe(11);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(8);
    expect(countDef(system.getStash(), 'loot_medsupplies')).toBe(4);
    expect(system.isPetUnlocked()).toBe(false);
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('Faltam ingredientes');
  });

  it('após liberar o Pet: cofre guarda/retira e upgrade 3×2 (Ala 3 + 900 CR + 4 eletrônicos) funciona', () => {
    const save = baseSave({
      petUnlocked: true,
      baseWings: { unlocked: [1, 2, 3] },
      credits: 1000,
      stash: stashWithMaterials([{ defId: 'loot_electronics', quantity: 4 }]),
    });
    const { system, toasts } = makeSystem(save);

    const medkit = findDef(system.getBackpack(), 'item_medkit');
    expect(medkit).toBeDefined();
    const medkitId = medkit?.instance.instanceId ?? '';
    expect(system.moveSafeItem('toSafe', medkitId)).toBe(true);
    expect(system.getSafeGrid().items.map((item) => item.instance.defId)).toEqual([
      'item_medkit',
    ]);
    expect(system.moveSafeItem('fromSafe', medkitId)).toBe(true);
    expect(system.getSafeGrid().items).toEqual([]);
    expect(countDef(system.getBackpack(), 'item_medkit')).toBe(2);

    // Guarda novamente para verificar preservação no upgrade 3×2.
    expect(system.moveSafeItem('toSafe', medkitId)).toBe(true);
    expect(system.upgradeDroneSafe()).toBe(true);

    expect(system.getCredits()).toBe(1000 - 900);
    expect(countDef(system.getStash(), 'loot_electronics')).toBe(0);
    expect(system.getSafeGrid()).toMatchObject({ width: 3, height: 2 });
    expect(system.getSafeGrid().items.map((item) => item.instance.instanceId)).toEqual([
      medkitId,
    ]);
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(toasts.at(-1)?.message).toContain('3×2');
    // Expansão já ativa é idempotente/recusada sem novo débito.
    expect(system.upgradeDroneSafe()).toBe(false);
    expect(system.getCredits()).toBe(100);
  });
});

/* -------------------------------------------------------------------------- */
/* Durabilidade / reparo agressivos                                            */
/* -------------------------------------------------------------------------- */

describe('P5.3 — durabilidade agressiva, desgaste de armadura e reparo', () => {
  it('declara os novos maxDurability de armas, armaduras e capacetes', () => {
    const expected: ReadonlyArray<[string, number]> = [
      ['weapon_pistol', 160],
      ['weapon_smg', 240],
      ['weapon_shotgun', 140],
      ['weapon_carbine', 210],
      ['weapon_rifle', 200],
      ['weapon_sniper', 85],
      ['weapon_grenade_launcher', 50],
      ['equip_body_armor_light', 85],
      ['equip_body_armor_basic', 105],
      ['equip_body_armor_tactical', 135],
      ['equip_body_armor_heavy', 180],
      ['equip_helmet_tactical', 70],
      ['equip_gas_mask', 60],
    ];
    for (const [defId, max] of expected) {
      expect(getItemMaxDurability(defId), defId).toBe(max);
    }
  });

  it('reparo continua ancorado em def.value e restaura a nova maxDurability (SMG 50/240)', () => {
    const save = baseSave({
      credits: 500,
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        entry('worn-smg', 'weapon_smg', 0, 0, 1, { durability: 50 }),
      ]),
    });
    const { system } = makeSystem(save);

    expect(system.repairItem('worn-smg', 'credits')).toBe(true);
    // P6.4: faltante 190/240 (f = 0,791666…), value 320 ⇒ base convexa 337 CR.
    expect(system.getCredits()).toBe(500 - 337);
    expect(findDef(system.getStash(), 'weapon_smg')?.instance.durability).toBe(240);

    // Já no máximo: recusa sem novo débito.
    expect(system.repairItem('worn-smg', 'credits')).toBe(false);
    expect(system.getCredits()).toBe(163);
  });

  it('ARMOR_WEAR_PER_ABSORBED_DAMAGE=1,6 desgasta âncoras proporcionais com ceil', () => {
    expect(ARMOR_WEAR_PER_ABSORBED_DAMAGE).toBe(1.6);

    const wear = computeEquipmentWear({
      absorbedDamage: 10,
      pieces: [
        { slot: 'armor', instanceId: 'armor-1', effectiveReduction: 0.5 },
        { slot: 'helmet', instanceId: 'helmet-1', effectiveReduction: 0.1 },
      ],
    });

    // Total 0,6: armadura 5/6 → 10×(5/6)×1,6 = 13,33 → ceil 14;
    // capacete 1/6 → 10×(1/6)×1,6 = 2,66 → ceil 3.
    expect(wear).toEqual([
      { slot: 'armor', instanceId: 'armor-1', amount: 14 },
      { slot: 'helmet', instanceId: 'helmet-1', amount: 3 },
    ]);
  });

  it('equipment:wear do evento reduz a durabilidade equipada respeitando o piso 0', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const { system, bus } = makeSystem(
      baseSave({
        loadout: {
          ...base.loadout,
          equipment: {
            ...base.loadout.equipment,
            armor: { instanceId: 'eq-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          },
        },
      }),
    );

    bus.emit('equipment:wear', {
      slot: 'armor',
      instanceId: 'eq-armor',
      amount: 5,
    });
    expect(system.getEquipment().armor?.durability).toBe(100);
    expect(system.createSaveData().loadout.equipment?.armor?.durability).toBe(100);
  });
});
