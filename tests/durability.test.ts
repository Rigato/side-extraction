import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombatSystem } from '../src/game/systems/CombatSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { FactionId } from '../src/shared/combat';
import {
  ARMOR_WEAR_PER_ABSORBED_DAMAGE,
  LOW_DURABILITY_RATIO,
  LOW_DURABILITY_SPREAD_MULTIPLIER,
  WEAPON_DURABILITY_WEAR_PER_SHOT,
  canFireWithDurability,
  computeEquipmentWear,
  durabilityRatio,
  durabilitySpreadMultiplier,
  getItemDurability,
  getItemMaxDurability,
  getRepairCosts,
  isDurabilityLow,
  isItemBroken,
  repairCostCredits,
  repairCostScrap,
  type WeaponDurabilityPort,
} from '../src/shared/durability';
import type { ToastPayload } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID,
  ITEM_DEFS,
  STASH_GRID,
  getItemDef,
  type GridItem,
  type ItemInstance,
} from '../src/shared/items';
import type { SaveData } from '../src/shared/persistence';
import { createDefaultSave, parseSave, serializeSave } from '../src/shared/persistence';
import type { Damageable } from '../src/shared/ports';
import type { InventoryUiState, Vec2 } from '../src/shared/state';
import { effectiveWeaponStats } from '../src/shared/weaponMath';
import { WEAPON_DEFS } from '../src/shared/weapons';

const FIXED_NOW = (): Date => new Date('2026-12-14T12:00:00.000Z');

function item(
  instanceId: string,
  defId: string,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity: 1, ...overrides };
}

function grid(
  width: number,
  height: number,
  items: readonly GridItem[] = [],
): SaveData['stash'] {
  return { width, height, items: [...items] };
}

function baseSave(overrides: Partial<SaveData> = {}): SaveData {
  const defaults = createDefaultSave({ now: FIXED_NOW });
  return {
    ...defaults,
    stash: grid(STASH_GRID.w, STASH_GRID.h),
    backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h),
    belt: grid(3, 1),
    loadout: {
      weapons: [item('w-smg', 'weapon_smg'), null],
      activeIndex: 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: maybeBackpack(),
      },
    },
    raidWasActive: false,
    credits: 0,
    ...overrides,
  };
}

function maybeBackpack(): ItemInstance {
  return item('w-backpack', 'equip_backpack_basic');
}

function makeSystem(options: {
  save?: SaveData;
  bus?: GameBus;
  sink?: SaveSink;
} = {}): {
  system: InventorySystem;
  bus: GameBus;
  sink: SaveSink;
  toasts: ToastPayload[];
} {
  const bus = options.bus ?? new GameBus();
  const sink = options.sink ?? { schedule: vi.fn(), reset: vi.fn() };
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  const system = new InventorySystem({
    bus,
    initialSave: options.save ?? baseSave(),
    saveSink: sink,
    now: FIXED_NOW,
  });
  return { system, bus, sink, toasts };
}

class FakeTarget implements Damageable {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;
  hp: number;
  damageTaken = 0;

  constructor(id: string, faction: FactionId, hp = 100) {
    this.id = id;
    this.faction = faction;
    this.center = { x: 0, y: 0 };
    this.hp = hp;
  }

  takeDamage(amount: number): void {
    this.damageTaken += amount;
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

describe('Durabilidade — dados canônicos (WP2.1)', () => {
  it('define maxDurability por classe para todas as armas', () => {
    const expected: Record<keyof typeof WEAPON_DEFS, number> = {
      weapon_pistol: 160,
      weapon_smg: 240,
      weapon_shotgun: 140,
      weapon_carbine: 210,
      weapon_rifle: 200,
      weapon_sniper: 85,
      weapon_grenade_launcher: 50,
    };

    for (const [defId, max] of Object.entries(expected)) {
      expect(getItemDef(defId)?.maxDurability, defId).toBe(max);
      expect(getItemMaxDurability(defId), defId).toBe(max);
    }
  });

  it('define durabilidade em armaduras e capacetes, e nenhuma em itens não duráveis', () => {
    expect(ITEM_DEFS.equip_body_armor_basic?.maxDurability).toBe(105);
    expect(ITEM_DEFS.equip_body_armor_light?.maxDurability).toBe(85);
    expect(ITEM_DEFS.equip_body_armor_tactical?.maxDurability).toBe(135);
    expect(ITEM_DEFS.equip_body_armor_heavy?.maxDurability).toBe(180);
    expect(ITEM_DEFS.equip_helmet_tactical?.maxDurability).toBe(70);
    expect(ITEM_DEFS.equip_gas_mask?.maxDurability).toBe(60);

    for (const defId of [
      'mod_optic',
      'ammo_9mm',
      'loot_scrap',
      'equip_belt_basic',
      'equip_backpack_basic',
      'item_medkit',
    ]) {
      expect(getItemMaxDurability(defId), defId).toBe(0);
      expect(ITEM_DEFS[defId]?.maxDurability).toBeUndefined();
    }
  });

  it('campo durability ausente carrega como durabilidade cheia e valores são clampados', () => {
    const full = item('w-pistol', 'weapon_pistol');
    expect(getItemDurability(full)).toBe(160);

    expect(getItemDurability(item('w-pistol', 'weapon_pistol', { durability: 75 }))).toBe(75);
    expect(getItemDurability(item('w-pistol', 'weapon_pistol', { durability: 999 }))).toBe(160);
    expect(getItemDurability(item('w-pistol', 'weapon_pistol', { durability: -5 }))).toBe(0);
    expect(getItemDurability(item('scrap', 'loot_scrap'))).toBe(0);
    expect(durabilityRatio(0, 0)).toBe(1);
  });
});

describe('Durabilidade — funções puras de desgaste, penalidade e custo', () => {
  it('penalidade de dispersão só vale abaixo de 25% e é ×1,5', () => {
    expect(LOW_DURABILITY_RATIO).toBe(0.25);
    expect(LOW_DURABILITY_SPREAD_MULTIPLIER).toBe(1.5);
    expect(durabilitySpreadMultiplier(300, 300)).toBe(1);
    expect(durabilitySpreadMultiplier(75, 300)).toBe(1); // 25% exatos
    expect(durabilitySpreadMultiplier(74, 300)).toBe(1.5);
    expect(durabilitySpreadMultiplier(0, 300)).toBe(1.5);
    expect(isDurabilityLow(75, 300)).toBe(false);
    expect(isDurabilityLow(74, 300)).toBe(true);
    expect(isDurabilityLow(0, 300)).toBe(true);
    expect(isDurabilityLow(0, 0)).toBe(false);

    const stats = effectiveWeaponStats(WEAPON_DEFS.weapon_pistol, {}, {
      current: 49,
      max: 300,
    });
    expect(stats.spreadBaseDeg).toBeCloseTo(
      WEAPON_DEFS.weapon_pistol.spreadBaseDeg * 1.5,
      10,
    );
  });

  it('em 0 a arma trava (clique seco) e não dispara', () => {
    expect(canFireWithDurability(item('w', 'weapon_pistol'))).toBe(true);
    expect(canFireWithDurability(item('w', 'weapon_pistol', { durability: 1 }))).toBe(true);
    expect(canFireWithDurability(item('w', 'weapon_pistol', { durability: 0 }))).toBe(false);
    expect(canFireWithDurability(null)).toBe(false);
    expect(canFireWithDurability(item('scrap', 'loot_scrap'))).toBe(true);
    expect(isItemBroken(item('w', 'weapon_pistol', { durability: 0 }))).toBe(true);
    expect(isItemBroken(item('w', 'weapon_pistol', { durability: 1 }))).toBe(false);
  });

  it('desgaste de armadura é proporcional ao dano absorvido (×1,6) e rateado entre peças', () => {
    expect(ARMOR_WEAR_PER_ABSORBED_DAMAGE).toBe(1.6);
    expect(
      computeEquipmentWear({
        absorbedDamage: 5,
        pieces: [{ slot: 'armor', instanceId: 'a', effectiveReduction: 0.25 }],
      }),
    ).toEqual([{ slot: 'armor', instanceId: 'a', amount: 8 }]);

    // 0.35 de armadura + 0.04 de capacete (metade de 0.08), absorvido 7.8.
    // Armadura: ceil(7.0 × 1,6) = ceil(11,2) = 12; capacete: ceil(0.8 × 1,6) = ceil(1,28) = 2.
    const wear = computeEquipmentWear({
      absorbedDamage: 7.8,
      pieces: [
        { slot: 'armor', instanceId: 'a', effectiveReduction: 0.35 },
        { slot: 'helmet', instanceId: 'h', effectiveReduction: 0.04 },
      ],
    });
    expect(wear).toEqual([
      { slot: 'armor', instanceId: 'a', amount: 12 },
      { slot: 'helmet', instanceId: 'h', amount: 2 },
    ]);

    expect(
      computeEquipmentWear({
        absorbedDamage: 10,
        pieces: [{ slot: 'armor', instanceId: 'a', effectiveReduction: 0 }],
      }),
    ).toEqual([]);
    expect(computeEquipmentWear({ absorbedDamage: 0, pieces: [] })).toEqual([]);
  });

  it('custos de reparo seguem as fórmulas convexas exatas de CR e sucata', () => {
    // Pistola: value 180, max 200, faltando 100 (f=0.5):
    // severity = 0,45·0,5 + 0,85·0,5^1,5 ≈ 0,52552; ceil(180×0,52552×1,1)=105.
    expect(repairCostCredits(100, 200, 180)).toBe(105);
    // Launcher: value 750, max 80, faltando 1: ceil(750×severity(1/80)×1,1)=6.
    expect(repairCostCredits(79, 80, 750)).toBe(6);
    // Piso de 5 CR quando falta qualquer coisa em item barato.
    expect(repairCostCredits(199, 200, 1)).toBe(5);
    expect(repairCostCredits(200, 200, 180)).toBe(0);

    // Sucata (value default 0 ⇒ tier 1): ceil((0,6+4,4·f^1,35)×1).
    expect(repairCostScrap(100, 200)).toBe(3); // f=0.5 → ceil(2,326)=3
    expect(repairCostScrap(199, 200)).toBe(1); // f=0.005 → ceil(0,603)=1
    expect(repairCostScrap(0, 200)).toBe(5); // f=1 → ceil(5)=5
    expect(repairCostScrap(200, 200)).toBe(0);

    const view = getRepairCosts(item('w', 'weapon_smg', { durability: 150 }));
    // P6.4: SMG (value 320, max 240), faltando 90/240 = 0,375.
    expect(view).toMatchObject({
      current: 150,
      max: 240,
      missing: 90,
      fraction: 90 / 240,
      percent: 63,
      full: false,
      creditsCost: 129,
      scrapCost: 3,
    });
    expect(view?.creditsCost).toBe(
      repairCostCredits(150, 240, ITEM_DEFS.weapon_smg?.value ?? 0),
    );
    expect(view?.scrapCost).toBe(
      repairCostScrap(150, 240, 1, ITEM_DEFS.weapon_smg?.value ?? 0),
    );
    expect(getRepairCosts(item('scrap', 'loot_scrap'))).toBeNull();
    expect(getRepairCosts(item('w', 'weapon_pistol'))).toMatchObject({
      full: true,
      creditsCost: 0,
      scrapCost: 0,
    });
  });
});

describe('Durabilidade — desgaste por disparo no InventorySystem', () => {
  it('consome 1 de durabilidade por disparo, persiste, publica e não passa de 0', () => {
    const { system, bus, sink, toasts } = makeSystem({
      save: baseSave({
        loadout: {
          weapons: [item('w-pistol', 'weapon_pistol', { durability: 2 }), null],
          activeIndex: 0,
          equipment: { armor: null, helmet: null, belt: null, backpack: null },
        },
      }),
    });
    const port = system as InventorySystem & WeaponDurabilityPort;
    const revision = bus.getInventory()?.revision ?? 0;

    expect(port.wearWeaponDurability?.('w-pistol')).toBe(true);
    expect(system.getEquippedWeapon()?.durability).toBe(1);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].loadout.weapons[0]?.durability).toBe(1);

    // Cruza para 0: trava e avisa uma vez.
    expect(port.wearWeaponDurability?.('w-pistol', WEAPON_DURABILITY_WEAR_PER_SHOT)).toBe(true);
    expect(system.getEquippedWeapon()?.durability).toBe(0);
    expect(toasts.at(-1)?.message).toContain('Arma travada');
    expect(canFireWithDurability(system.getEquippedWeapon())).toBe(false);

    // Já em 0: não fica negativo nem persiste de novo.
    const schedules = vi.mocked(sink.schedule).mock.calls.length;
    expect(port.wearWeaponDurability?.('w-pistol', 10)).toBe(false);
    expect(system.getEquippedWeapon()?.durability).toBe(0);
    expect(vi.mocked(sink.schedule).mock.calls.length).toBe(schedules);

    // Instância fora do loadout equipado é recusada.
    expect(port.wearWeaponDurability?.('unknown')).toBe(false);
  });

  it('arma ausente de durabilidade (save legado) começa cheia e desgasta a partir do máximo', () => {
    const { system } = makeSystem({
      save: baseSave({
        loadout: {
          weapons: [item('legacy-smg', 'weapon_smg'), null],
          activeIndex: 0,
          equipment: { armor: null, helmet: null, belt: null, backpack: null },
        },
      }),
    });

    expect(system.getEquippedWeapon()?.durability).toBeUndefined();
    expect(system.getEquippedWeapon() && getItemDurability(system.getEquippedWeapon())).toBe(240);
    expect(system.wearWeaponDurability('legacy-smg')).toBe(true);
    expect(system.getEquippedWeapon()?.durability).toBe(239);
  });

  it('cruzando 25% emite aviso de durabilidade baixa', () => {
    const { system, toasts } = makeSystem({
      save: baseSave({
        loadout: {
          // P6.4: SMG max 240 ⇒ 25% = 60; 61 → 60 ainda não é baixo, 59 é.
          weapons: [item('w-smg', 'weapon_smg', { durability: 61 }), null],
          activeIndex: 0,
          equipment: { armor: null, helmet: null, belt: null, backpack: null },
        },
      }),
    });

    expect(system.wearWeaponDurability('w-smg')).toBe(true);
    expect(system.getEquippedWeapon()?.durability).toBe(60);
    expect(toasts).toEqual([]);

    expect(system.wearWeaponDurability('w-smg')).toBe(true);
    expect(system.getEquippedWeapon()?.durability).toBe(59);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('durabilidade baixa');
  });
});

describe('Durabilidade — armadura/capacete no CombatSystem', () => {
  it('dano absorvido desgasta a armadura equipada e persiste/publica via evento', () => {
    const armor = item('armor-1', 'equip_body_armor_basic', { durability: 105 });
    const wearEvents: Array<{ slot: string; instanceId: string; amount: number }> = [];
    gameBus.clear();
    gameBus.on('equipment:wear', (payload) => wearEvents.push(payload));
    const inventory = new InventorySystem({
      bus: gameBus,
      initialSave: baseSave({
        loadout: {
          weapons: [item('w-pistol', 'weapon_pistol'), null],
          activeIndex: 0,
          equipment: { armor, helmet: null, belt: null, backpack: null },
        },
      }),
      saveSink: null,
      now: FIXED_NOW,
    });

    try {
      const combat = new CombatSystem();
      const player = new FakeTarget('player', 'player', 100);
      combat.register(player);

      expect(combat.applyDamage(player, 20, 'scavenger')).toBe(true);
      expect(player.damageTaken).toBeCloseTo(15, 10);
      expect(wearEvents).toEqual([
        { slot: 'armor', instanceId: 'armor-1', amount: 8 },
      ]);
      expect(inventory.getEquipment().armor?.durability).toBe(97);
      expect(
        gameBus.getInventory()?.loadout.equipment?.armor?.durability,
      ).toBe(97);

      // Persistência aditiva no save: o valor atual sobrevive a round-trip.
      const saved = parseSave(serializeSave(inventory.createSaveData()));
      expect(saved.ok).toBe(true);
      if (saved.ok) {
        expect(saved.save.loadout.equipment?.armor?.durability).toBe(97);
      }
    } finally {
      inventory.dispose();
      gameBus.clear();
    }
  });

  it('redução cai linearmente com a durabilidade; em 0 não reduz nem desgasta', () => {
    const armor = item('armor-half', 'equip_body_armor_basic', { durability: 52 });
    const wearEvents: unknown[] = [];
    gameBus.clear();
    gameBus.on('equipment:wear', (payload) => wearEvents.push(payload));
    const inventory = new InventorySystem({
      bus: gameBus,
      initialSave: baseSave({
        loadout: {
          weapons: [item('w-pistol', 'weapon_pistol'), null],
          activeIndex: 0,
          equipment: { armor, helmet: null, belt: null, backpack: null },
        },
      }),
      saveSink: null,
      now: FIXED_NOW,
    });

    try {
      const combat = new CombatSystem();
      const player = new FakeTarget('player', 'player', 100);
      combat.register(player);

      // 25% × (52/105) ≈ 12,38% → dano ≈ 17,524, absorvido ≈ 2,476 → desgaste ceil(2,476 × 1,6) = 4.
      const expectedReduction = 0.25 * (52 / 105);
      const expectedAbsorbed = 20 * expectedReduction;
      const expectedWear = Math.ceil(expectedAbsorbed * 1.6);
      combat.applyDamage(player, 20, 'scavenger');
      expect(player.damageTaken).toBeCloseTo(20 * (1 - expectedReduction), 10);
      expect(wearEvents).toHaveLength(1);
      expect(expectedWear).toBe(4);
      expect(inventory.getEquipment().armor?.durability).toBe(52 - expectedWear);

      // Zera a durabilidade: redução 0%, dano cheio, sem novo desgaste.
      const brokenState: InventoryUiState = {
        ...inventory.getInventoryUiState(),
        loadout: {
          ...inventory.getInventoryUiState().loadout,
          equipment: {
            armor: item('armor-zero', 'equip_body_armor_basic', { durability: 0 }),
            helmet: null,
            belt: null,
            backpack: null,
          },
        },
      };
      const brokenCombat = new CombatSystem({ getInventory: () => brokenState });
      wearEvents.length = 0;
      const target = new FakeTarget('player', 'player', 100);
      brokenCombat.register(target);
      brokenCombat.applyDamage(target, 20, 'scavenger');
      expect(target.damageTaken).toBe(20);
      expect(wearEvents).toEqual([]);
    } finally {
      inventory.dispose();
      gameBus.clear();
    }
  });
});

describe('Durabilidade — reparo no Abrigo', () => {
  beforeEach(() => {
    gameBus.clear();
  });

  it('repara com créditos pelo custo exato, debita e persiste', () => {
    const { system, bus, sink, toasts } = makeSystem({
      save: baseSave({
        stash: grid(12, 8, [
          {
            instance: item('pistol-damaged', 'weapon_pistol', { durability: 100 }),
            x: 0,
            y: 0,
          },
        ]),
        credits: 500,
      }),
    });
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.repairItem('pistol-damaged', 'credits')).toBe(true);

    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(system.getCredits()).toBe(427); // 500 - 73 (curva convexa, f=60/160, value 180)
    expect(bus.getInventory()?.credits).toBe(427);
    expect(system.getStash().items[0]?.instance.durability).toBe(160);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.stash.items[0]?.instance.durability).toBe(160);
    expect(saved?.credits).toBe(427);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Reparado: Pistola 9mm · -73 CR.',
    });
  });

  it('repara com sucata consumindo Stash+Mochila e depois o Cinto (P6.4) preservando o resto', () => {
    const { system, sink, toasts } = makeSystem({
      save: baseSave({
        stash: grid(12, 8, [
          { instance: item('scrap-s1', 'loot_scrap'), x: 0, y: 0 },
          { instance: item('scrap-s2', 'loot_scrap'), x: 1, y: 0 },
        ]),
        backpack: grid(8, 6, [
          { instance: item('scrap-b1', 'loot_scrap'), x: 0, y: 0 },
          { instance: item('medkit-b', 'item_medkit'), x: 2, y: 0 },
        ]),
        belt: grid(3, 1, [
          { instance: item('scrap-belt', 'loot_scrap'), x: 0, y: 0 },
        ]),
        loadout: {
          weapons: [item('w-smg', 'weapon_smg', { durability: 90 }), null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: item('belt-eq', 'equip_belt_basic'),
            backpack: item('bag-eq', 'equip_backpack_basic'),
          },
        },
        credits: 0,
      }),
    });

    expect(system.repairItem('w-smg', 'scrap')).toBe(true);

    // P6.4: SMG 90/240 ⇒ f = 150/240 = 0,625 ⇒ 4× Sucata (2 Stash + 1 Mochila + 1 Cinto).
    expect(system.getEquippedWeapon()?.durability).toBe(240);
    expect(system.getCredits()).toBe(0);
    expect(system.getStash().items.map((e) => e.instance.instanceId)).toEqual([]);
    expect(system.getBackpack().items).toHaveLength(1);
    expect(system.getBackpack().items[0]?.instance.defId).toBe('item_medkit');
    expect(system.getBackpack().items[0]?.x).toBe(2);
    expect(system.getBeltGrid()?.items.map((e) => e.instance.instanceId)).toEqual([]);
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(saved?.loadout.weapons[0]?.durability).toBe(240);
    expect(saved?.backpack?.items).toHaveLength(1);
    expect(saved?.belt?.items).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Reparado: SMG 9mm · -4× Sucata.',
    });
  });

  it('repara item equipado (armadura) e item da mochila', () => {
    const { system } = makeSystem({
      save: baseSave({
        backpack: grid(8, 6, [
          {
            instance: item('armor-bag', 'equip_body_armor_light', { durability: 75 }),
            x: 0,
            y: 0,
          },
        ]),
        loadout: {
          weapons: [item('w-pistol', 'weapon_pistol'), null],
          activeIndex: 0,
          equipment: {
            armor: item('armor-eq', 'equip_body_armor_basic', { durability: 90 }),
            helmet: null,
            belt: null,
            backpack: null,
          },
        },
        credits: 100,
      }),
    });

    // Armadura equipada: basic max 105, valor 120, faltando 15/105 (f=1/7) → 15 CR.
    expect(system.repairItem('armor-eq', 'credits')).toBe(true);
    expect(system.getEquipment().armor?.durability).toBe(105);
    expect(system.getCredits()).toBe(85);

    // Armadura na mochila: light max 85, valor 75, faltando 10/85 → 8 CR.
    expect(system.repairItem('armor-bag', 'credits')).toBe(true);
    expect(system.getBackpack().items[0]?.instance.durability).toBe(85);
    expect(system.getCredits()).toBe(77);
  });

  it('item cheio, inválido, desconhecido ou não durável é recusado sem mutação', () => {
    const { system, bus, sink, toasts } = makeSystem({
      save: baseSave({
        stash: grid(12, 8, [
          { instance: item('full-pistol', 'weapon_pistol'), x: 0, y: 0 },
          { instance: item('scrap-item', 'loot_scrap'), x: 2, y: 0 },
        ]),
        credits: 500,
      }),
    });
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.repairItem('unknown', 'credits')).toBe(false);
    expect(toasts.at(-1)?.message).toBe('Item não encontrado no inventário.');

    expect(system.repairItem('scrap-item', 'credits')).toBe(false);
    expect(toasts.at(-1)?.message).toBe('Este item não pode ser reparado.');

    expect(system.repairItem('full-pistol', 'credits')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Durabilidade já está no máximo.',
    });
    expect(system.repairItem('full-pistol', 'scrap')).toBe(false);

    expect(bus.getInventory()?.revision).toBe(revision);
    expect(system.getCredits()).toBe(500);
    expect(system.getStash().items).toHaveLength(2);
    expect(system.getStash().items[0]?.instance.durability).toBeUndefined();
    expect(vi.mocked(sink.schedule)).not.toHaveBeenCalled();
  });

  it('sem créditos ou sem sucata suficientes nada muda (atômico)', () => {
    const { system, bus, toasts } = makeSystem({
      save: baseSave({
        stash: grid(12, 8, [
          {
            instance: item('pistol', 'weapon_pistol', { durability: 100 }),
            x: 0,
            y: 0,
          },
          { instance: item('scrap-1', 'loot_scrap'), x: 2, y: 0 },
        ]),
        belt: grid(3, 1, [
          { instance: item('scrap-belt', 'loot_scrap'), x: 0, y: 0 },
        ]),
        loadout: {
          weapons: [item('w-smg', 'weapon_smg', { durability: 90 }), null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: item('belt-eq', 'equip_belt_basic'),
            backpack: item('bag-eq', 'equip_backpack_basic'),
          },
        },
        credits: 9,
      }),
    });
    const revision = bus.getInventory()?.revision ?? 0;

    // Pistola 100/160: 73 CR; tem 9.
    expect(system.repairItem('pistol', 'credits')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Créditos insuficientes: reparo de Pistola 9mm custa 73 CR.',
    });

    // SMG 90/240: 4 sucatas; há 1 na stash + 1 no cinto (2 < 4).
    expect(system.repairItem('w-smg', 'scrap')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sucata insuficiente: reparo de SMG 9mm exige 4× Sucata.',
    });

    expect(bus.getInventory()?.revision).toBe(revision);
    expect(system.getStash().items.map((e) => e.instance.instanceId)).toEqual([
      'pistol',
      'scrap-1',
    ]);
    expect(system.getStash().items[0]?.instance.durability).toBe(100);
    expect(system.getEquippedWeapon()?.durability).toBe(90);
    expect(system.getBeltGrid()?.items).toHaveLength(1);
    expect(system.getCredits()).toBe(9);
  });

  it('só opera no abrigo: recusa em raid e com stash travada', () => {
    const runSave = (): SaveData =>
      baseSave({
        stash: grid(12, 8, [
          {
            instance: item('pistol', 'weapon_pistol', { durability: 100 }),
            x: 0,
            y: 0,
          },
        ]),
        credits: 500,
      });

    const raid = makeSystem({ save: { ...runSave(), raidWasActive: true } });
    expect(raid.system.repairItem('pistol', 'credits')).toBe(false);
    expect(raid.toasts.at(-1)?.message).toBe(
      'O reparo só funciona no abrigo, fora da incursão.',
    );
    expect(raid.system.getStash().items[0]?.instance.durability).toBe(100);
    expect(raid.system.getCredits()).toBe(500);

    const locked = makeSystem({ save: runSave() });
    locked.system.setStashAvailable(false);
    expect(locked.system.repairItem('pistol', 'credits')).toBe(false);
    expect(locked.toasts.at(-1)?.message).toBe(
      'O reparo só funciona no abrigo, fora da incursão.',
    );
    expect(locked.system.getStash().items[0]?.instance.durability).toBe(100);
    expect(locked.system.getCredits()).toBe(500);

    // Pagamento inválido em runtime também é recusado.
    const valid = makeSystem({ save: runSave() });
    expect(
      valid.system.repairItem('pistol', 'gold' as unknown as 'credits'),
    ).toBe(false);
    expect(valid.toasts.at(-1)?.message).toBe('Forma de pagamento inválida para reparo.');
  });

  it('cmd:repairItem no GameBus executa o reparo tipado', () => {
    const { system, bus } = makeSystem({
      save: baseSave({
        stash: grid(12, 8, [
          {
            instance: item('pistol', 'weapon_pistol', { durability: 100 }),
            x: 0,
            y: 0,
          },
        ]),
        credits: 100,
      }),
    });

    bus.emit('cmd:repairItem', { instanceId: 'pistol', payment: 'credits' });
    expect(system.getCredits()).toBe(27);
    expect(system.getStash().items[0]?.instance.durability).toBe(160);
  });
});

describe('Durabilidade — desconto de custo de reparo (WP3.2)', () => {
  it('aplica multiplicador 0,85 em créditos e sucata sem alterar o neutro ×1', () => {
    const def = getItemDef('weapon_smg');
    const damaged = item('w-smg', 'weapon_smg', { durability: 0 });
    // SMG value 320, f=1: créditos 458; sucata tier 2 = 7.
    expect(getRepairCosts(damaged, def)).toMatchObject({
      creditsCost: 458,
      scrapCost: 7,
    });
    // Desconto incide sobre o inteiro final: floor(458×0,85)=389; floor(7×0,85)=5.
    expect(getRepairCosts(damaged, def, 0.85)).toMatchObject({
      creditsCost: 389,
      scrapCost: 5,
    });
    expect(repairCostCredits(0, 300, 320)).toBe(458);
    expect(repairCostCredits(0, 300, 320, 0.85)).toBe(389);
    expect(repairCostScrap(0, 300)).toBe(5);
    expect(repairCostScrap(0, 300, 0.85)).toBe(4);
    // Nunca desce abaixo de 1 unidade/CR quando há fração faltante.
    expect(repairCostScrap(199, 200, 0.85)).toBe(1);
    expect(repairCostCredits(199, 200, 1, 0.85)).toBe(4);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
