import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import {
  BASE_WING_COSTS,
  DRONE_SAFE_UPGRADE_COST,
  MEDIC_BUFF_COST_CR,
  PRE_RAID_BUFF_DEFS,
  baseRepairCraftCostMultiplier,
  checkBaseCost,
  createDefaultBaseWings,
  formatBaseCost,
  isArenaGateUnlocked,
  isWingUnlocked,
  resolvePreRaidBuffEffect,
} from '../src/shared/baseExpansion';
import { resolveBaseStations } from '../src/shared/baseSceneMath';
import { getItemDef } from '../src/shared/items';
import type { GameEventMap, ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import type { GridItem, InventoryGrid } from '../src/shared/items';
import { createDefaultSave, type SaveData } from '../src/shared/persistence';

const FIXED_NOW = (): Date => new Date('2026-12-12T12:00:00.000Z');

class RecordingSink implements SaveSink {
  readonly saves: SaveData[] = [];
  resets = 0;
  flushes = 0;

  schedule(save: SaveData): void {
    this.saves.push(save);
  }

  reset(): void {
    this.resets += 1;
  }

  flush(): void {
    this.flushes += 1;
  }
}

function entry(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return { instance: { instanceId, defId, quantity }, x, y };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function makeSystem(options: {
  credits?: number;
  stash?: GridItem[];
  backpack?: GridItem[];
  safeGrid?: GridItem[];
  safeWidth?: number;
  safeHeight?: number;
  baseWings?: { unlocked: (1 | 2 | 3)[] };
  preRaidBuff?: { kind: 'max_hp' | 'resistance' } | null;
  petUnlocked?: boolean;
} = {}) {
  const bus = new GameBus();
  const sink = new RecordingSink();
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  const base = createDefaultSave({ now: FIXED_NOW });
  const initialSave: SaveData = {
    ...base,
    credits: options.credits ?? 500,
    stash: grid(12, 8, options.stash ?? []),
    backpack: grid(8, 6, options.backpack ?? []),
    belt: grid(3, 1, []),
    safeGrid: grid(
      options.safeWidth ?? 2,
      options.safeHeight ?? 2,
      options.safeGrid ?? [],
    ),
    baseWings: options.baseWings ?? { unlocked: [1] },
    preRaidBuff: options.preRaidBuff ?? null,
    petUnlocked: options.petUnlocked ?? false,
    raidWasActive: false,
  };
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink: sink,
    now: FIXED_NOW,
  });
  return { system, bus, sink, toasts };
}

function totalDef(system: InventorySystem, defId: string): number {
  const count = (g: InventoryGrid) =>
    g.items
      .filter((e) => e.instance.defId === defId)
      .reduce((sum, e) => sum + e.instance.quantity, 0);
  return count(system.getStash()) + count(system.getBackpack());
}

describe('WP3.1 — custos e desbloqueio das alas (P5.3)', () => {
  it('contrato de custos congelado: Ala 2 (1.200 CR + 10 Sucata + 3 Eletrônicos) e Ala 3 (3.200 CR + 12 Sucata + 8 Eletrônicos + 6 Suprimentos)', () => {
    expect(BASE_WING_COSTS[2]).toEqual({
      credits: 1200,
      items: [
        { defId: 'loot_scrap', quantity: 10 },
        { defId: 'loot_electronics', quantity: 3 },
      ],
    });
    expect(BASE_WING_COSTS[3]).toEqual({
      credits: 3200,
      items: [
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 6 },
      ],
    });
    expect(formatBaseCost(BASE_WING_COSTS[2])).toBe(
      '1200 CR + 10× Sucata + 3× Eletrônicos',
    );
    expect(formatBaseCost(BASE_WING_COSTS[3])).toBe(
      '3200 CR + 12× Sucata + 8× Eletrônicos + 6× Suprimentos médicos',
    );
    expect(DRONE_SAFE_UPGRADE_COST).toEqual({
      credits: 900,
      items: [{ defId: 'loot_electronics', quantity: 4 }],
    });
    expect(MEDIC_BUFF_COST_CR).toBe(250);
  });

  it('Ala 1 é sempre desbloqueada; Ala 2/3 exigem flag persistida', () => {
    expect(createDefaultBaseWings()).toEqual({ unlocked: [1] });
    expect(isWingUnlocked(undefined, 1)).toBe(true);
    expect(isWingUnlocked(undefined, 2)).toBe(false);
    expect(isWingUnlocked({ unlocked: [1, 2] }, 3)).toBe(false);
    expect(isArenaGateUnlocked({ unlocked: [1, 2] })).toBe(false);
    expect(isArenaGateUnlocked({ unlocked: [1, 2, 3] })).toBe(true);
  });

  it('desbloqueia Ala 2 via bus consumindo 1.200 CR + 10 Sucata + 3 Eletrônicos (Stash + Mochila) e persiste', () => {
    const { system, bus, sink, toasts } = makeSystem({
      credits: 1500,
      stash: [
        ...Array.from({ length: 8 }, (_, i) =>
          entry(`s${i}`, 'loot_scrap', i, 0),
        ),
        ...Array.from({ length: 2 }, (_, i) =>
          entry(`e${i}`, 'loot_electronics', i, 2),
        ),
      ],
      backpack: [
        ...Array.from({ length: 2 }, (_, i) =>
          entry(`b${i}`, 'loot_scrap', i, 0),
        ),
        entry('be', 'loot_electronics', 3, 2),
        entry('med', 'item_medkit', 4, 0),
      ],
    });

    bus.emit('cmd:unlockBaseWing', { wing: 2 });

    expect(system.getBaseWings()).toEqual({ unlocked: [1, 2] });
    expect(system.getCredits()).toBe(300);
    expect(totalDef(system, 'loot_scrap')).toBe(0);
    expect(totalDef(system, 'loot_electronics')).toBe(0);
    // Item sem relação com o custo permanece intacto.
    expect(totalDef(system, 'item_medkit')).toBe(1);
    expect(system.getInventoryUiState().baseWings).toEqual({ unlocked: [1, 2] });
    expect(system.createSaveData().baseWings).toEqual({ unlocked: [1, 2] });
    expect(sink.saves.at(-1)?.baseWings).toEqual({ unlocked: [1, 2] });
    expect(toasts.at(-1)?.tone).toBe('success');
    // Estações/NPCs da Ala 2 passam a existir.
    const stationIds = resolveBaseStations(system.getBaseWings()).map((s) => s.id);
    expect(stationIds).toEqual(
      expect.arrayContaining(['npc_mechanic', 'workbench', 'weapon_rack']),
    );
    expect(stationIds).not.toContain('npc_medic');
  });

  it('falha sem saldo ou sem materiais sem debitar/consumir nada (atômico)', () => {
    const fullMaterials = [
      ...Array.from({ length: 10 }, (_, i) =>
        entry(`s${i}`, 'loot_scrap', i, 0),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 2),
      ),
    ];
    const noCredits = makeSystem({
      credits: 1199,
      stash: fullMaterials,
    });
    expect(noCredits.system.unlockBaseWing(2)).toBe(false);
    expect(noCredits.system.getCredits()).toBe(1199);
    expect(totalDef(noCredits.system, 'loot_scrap')).toBe(10);
    expect(totalDef(noCredits.system, 'loot_electronics')).toBe(3);
    expect(noCredits.system.getBaseWings()).toEqual({ unlocked: [1] });
    expect(noCredits.toasts.at(-1)?.message).toContain('Créditos insuficientes');

    const noMats = makeSystem({
      credits: 1500,
      stash: [
        ...Array.from({ length: 9 }, (_, i) =>
          entry(`s${i}`, 'loot_scrap', i, 0),
        ),
        ...Array.from({ length: 3 }, (_, i) =>
          entry(`e${i}`, 'loot_electronics', i, 2),
        ),
      ],
    });
    expect(noMats.system.unlockBaseWing(2)).toBe(false);
    expect(noMats.system.getCredits()).toBe(1500);
    expect(totalDef(noMats.system, 'loot_scrap')).toBe(9);
    expect(totalDef(noMats.system, 'loot_electronics')).toBe(3);
    expect(noMats.system.getBaseWings()).toEqual({ unlocked: [1] });
    expect(noMats.toasts.at(-1)?.message).toContain('Materiais insuficientes');
  });

  it('não permite desbloquear a mesma ala duas vezes nem ala inválida', () => {
    const { system, toasts } = makeSystem({
      credits: 5000,
      stash: [
        ...Array.from({ length: 10 }, (_, i) =>
          entry(`s${i}`, 'loot_scrap', i, 0),
        ),
        ...Array.from({ length: 3 }, (_, i) =>
          entry(`e${i}`, 'loot_electronics', i, 2),
        ),
      ],
    });
    expect(system.unlockBaseWing(2)).toBe(true);
    expect(system.getCredits()).toBe(3800);
    const creditsAfter = system.getCredits();
    const stashSnapshot = JSON.stringify(system.getStash());

    expect(system.unlockBaseWing(2)).toBe(false);
    expect(system.getCredits()).toBe(creditsAfter);
    expect(JSON.stringify(system.getStash())).toBe(stashSnapshot);
    expect(toasts.at(-1)?.message).toContain('já está desbloqueada');

    expect(system.unlockBaseWing(1)).toBe(false);
    expect(system.unlockBaseWing(9)).toBe(false);
    expect(toasts.at(-1)?.message).toContain('Ala inválida');
  });

  it('Ala 3 consome 3.200 CR + 12 Sucata + 8 Eletrônicos + 6 Suprimentos, libera NPCs/portão e emite base:arenaAccess', () => {
    const { system, bus, toasts } = makeSystem({
      credits: 3500,
      stash: [
        ...Array.from({ length: 10 }, (_, i) =>
          entry(`s${i}`, 'loot_scrap', i, 0),
        ),
        ...Array.from({ length: 5 }, (_, i) =>
          entry(`e${i}`, 'loot_electronics', i, 2),
        ),
        ...Array.from({ length: 4 }, (_, i) =>
          entry(`m${i}`, 'loot_medsupplies', i, 4),
        ),
      ],
      backpack: [
        entry('bs1', 'loot_scrap', 0, 0),
        entry('bs2', 'loot_scrap', 1, 0),
        ...Array.from({ length: 3 }, (_, i) =>
          entry(`be${i}`, 'loot_electronics', i, 2),
        ),
        ...Array.from({ length: 2 }, (_, i) =>
          entry(`bm${i}`, 'loot_medsupplies', i, 4),
        ),
      ],
    });
    const arenaEvents: GameEventMap['base:arenaAccess'][] = [];
    bus.on('base:arenaAccess', (payload) => arenaEvents.push(payload));

    bus.emit('cmd:unlockBaseWing', { wing: 3 });

    expect(system.getBaseWings()).toEqual({ unlocked: [1, 3] });
    expect(system.getCredits()).toBe(300);
    expect(totalDef(system, 'loot_scrap')).toBe(0);
    expect(totalDef(system, 'loot_electronics')).toBe(0);
    expect(totalDef(system, 'loot_medsupplies')).toBe(0);
    expect(arenaEvents).toEqual([{ unlocked: true }]);
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(system.getRepairCraftCostMultiplier()).toBe(1);

    const ids = resolveBaseStations(system.getBaseWings()).map((s) => s.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'npc_medic',
        'med_cabinet',
        'npc_pet_handler',
        'pet_station',
        'arena_gate',
      ]),
    );
    expect(ids).not.toContain('npc_mechanic');
  });

  it('checkBaseCost relata faltas de crédito e materiais', () => {
    const cost = BASE_WING_COSTS[3];
    const check = checkBaseCost(
      cost,
      400,
      grid(4, 2, [entry('e1', 'loot_electronics', 0, 0)]),
      grid(4, 2, [entry('m1', 'loot_medsupplies', 0, 0)]),
    );
    expect(check.affordable).toBe(false);
    expect(check.creditsShort).toBe(2800);
    expect(check.missing).toEqual([
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 7 },
      { defId: 'loot_medsupplies', quantity: 5 },
    ]);
  });
});

describe('WP3.1 — bônus persistente da Ala 2 (−10% reparo/crafting)', () => {
  it('multiplicador efetivo: 1 sem Ala 2, 0,9 com Ala 2 e multiplicativo com talento', () => {
    expect(baseRepairCraftCostMultiplier({ unlocked: [1] })).toBe(1);
    expect(baseRepairCraftCostMultiplier({ unlocked: [1, 2] })).toBe(0.9);
    expect(baseRepairCraftCostMultiplier({ unlocked: [1, 3] })).toBe(1);
  });

  it('craft na Bancada consome menos ingredientes com a Ala 2 (craft_medkit: 1 suprimento em vez de 2)', () => {
    const withoutWing = makeSystem({
      credits: 0,
      stash: [
        entry('m1', 'loot_medsupplies', 0, 0),
        entry('sc1', 'loot_scrap', 1, 0),
      ],
    });
    expect(withoutWing.system.craftItem('craft_medkit')).toBe(false);
    expect(totalDef(withoutWing.system, 'loot_medsupplies')).toBe(1);

    const withWing = makeSystem({
      credits: 0,
      baseWings: { unlocked: [1, 2] },
      stash: [
        entry('m1', 'loot_medsupplies', 0, 0),
        entry('sc1', 'loot_scrap', 1, 0),
      ],
    });
    expect(withWing.system.getRepairCraftCostMultiplier()).toBeCloseTo(0.9, 10);
    expect(withWing.system.craftItem('craft_medkit')).toBe(true);
    expect(totalDef(withWing.system, 'loot_medsupplies')).toBe(0);
    expect(totalDef(withWing.system, 'loot_scrap')).toBe(0);
    expect(
      withWing.system
        .getStash()
        .items.some((e) => e.instance.defId === 'item_medkit'),
    ).toBe(true);
  });

  it('reparo com créditos na Ala 2 aplica o desconto de 10%', () => {
    const damaged = {
      instance: {
        instanceId: 'rep-smg',
        defId: 'weapon_smg',
        quantity: 1,
        durability: 50,
      },
      x: 0,
      y: 0,
    };
    const { system } = makeSystem({
      credits: 500,
      baseWings: { unlocked: [1, 2] },
      stash: [damaged],
    });
    const def = getItemDef('weapon_smg');
    // P5.10: SMG (value 320, max 160) com 50 ⇒ f = 110/160 = 0,6875;
    // severity = 0,45·f + 0,85·f^1,5 ⇒ base ceil(320 × severity × 1,1) = 280 CR;
    // com o desconto de 10% da Ala 2: floor(280 × 0,9) = 252 CR.
    expect(def).toBeDefined();
    expect(system.repairItem('rep-smg', 'credits')).toBe(true);
    expect(system.getCredits()).toBe(248);
  });
});

describe('WP3.1/P5.3 — upgrade do cofre do Drone (2×2 → 3×2)', () => {
  it('bloqueia sem o Pet fabricado (petUnlocked=false), sem débito nem toast de sucesso', () => {
    const locked = makeSystem({
      credits: 5000,
      baseWings: { unlocked: [1, 3] },
      petUnlocked: false,
      stash: Array.from({ length: 4 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 0),
      ),
    });
    const before = JSON.stringify(locked.system.getStash());

    expect(locked.system.upgradeDroneSafe()).toBe(false);
    expect(locked.system.getCredits()).toBe(5000);
    expect(JSON.stringify(locked.system.getStash())).toBe(before);
    expect(locked.system.getSafeGrid()).toMatchObject({ width: 2, height: 2 });
    expect(locked.toasts.at(-1)?.tone).toBe('warning');
    expect(locked.toasts.at(-1)?.message).toContain('Mini-Drone');
  });

  it('exige Ala 3 e custo (900 CR + 4 Eletrônicos) com Pet liberado; falha = nada muda', () => {
    const noWing = makeSystem({
      credits: 1000,
      petUnlocked: true,
      stash: Array.from({ length: 4 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 0),
      ),
    });
    expect(noWing.system.upgradeDroneSafe()).toBe(false);
    expect(noWing.system.getCredits()).toBe(1000);
    expect(noWing.system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
    expect(noWing.toasts.at(-1)?.message).toContain('Ala 3');

    const noCredits = makeSystem({
      credits: 899,
      baseWings: { unlocked: [1, 3] },
      petUnlocked: true,
      stash: Array.from({ length: 4 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 0),
      ),
    });
    expect(noCredits.system.upgradeDroneSafe()).toBe(false);
    expect(noCredits.system.getCredits()).toBe(899);
    expect(totalDef(noCredits.system, 'loot_electronics')).toBe(4);

    const noMats = makeSystem({
      credits: 1000,
      baseWings: { unlocked: [1, 3] },
      petUnlocked: true,
      stash: Array.from({ length: 3 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 0),
      ),
    });
    expect(noMats.system.upgradeDroneSafe()).toBe(false);
    expect(noMats.system.getCredits()).toBe(1000);
    expect(totalDef(noMats.system, 'loot_electronics')).toBe(3);
    expect(noMats.system.getSafeGrid()).toMatchObject({ width: 2, height: 2 });
  });

  it('expande para 3×2 preservando itens, persiste e não repete o débito', () => {
    const { system, sink } = makeSystem({
      credits: 1500,
      baseWings: { unlocked: [1, 3] },
      petUnlocked: true,
      safeGrid: [
        entry('safe-armor', 'equip_body_armor_basic', 0, 0),
        entry('safe-ammo', 'ammo_9mm', 1, 1, 20),
      ],
      stash: Array.from({ length: 4 }, (_, i) =>
        entry(`e${i}`, 'loot_electronics', i, 0),
      ),
    });
    const beforeItems = system.getSafeGrid().items;

    expect(system.upgradeDroneSafe()).toBe(true);
    const upgraded = system.getSafeGrid();
    expect(upgraded.width).toBe(3);
    expect(upgraded.height).toBe(2);
    expect(upgraded.items).toEqual(beforeItems);
    expect(system.getCredits()).toBe(600);
    expect(totalDef(system, 'loot_electronics')).toBe(0);
    expect(system.createSaveData().safeGrid).toMatchObject({
      width: 3,
      height: 2,
      items: beforeItems,
    });
    expect(sink.saves.at(-1)?.safeGrid).toMatchObject({ width: 3, height: 2 });

    const creditsAfter = system.getCredits();
    expect(system.upgradeDroneSafe()).toBe(false);
    expect(system.getCredits()).toBe(creditsAfter);
  });

  it('regras de elegibilidade continuam: arma proibida, item não-arma aceito no cofre expandido', () => {
    const { system, toasts } = makeSystem({
      credits: 500,
      baseWings: { unlocked: [1, 3] },
      petUnlocked: true,
      safeWidth: 3,
      safeHeight: 2,
      backpack: [
        entry('gun', 'weapon_pistol', 0, 0),
        entry('armor', 'equip_body_armor_basic', 3, 0),
      ],
    });

    expect(system.moveSafeItem('toSafe', 'gun')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('armas');
    expect(system.moveSafeItem('toSafe', 'armor')).toBe(true);
    expect(system.getSafeGrid().items.map((e) => e.instance.instanceId)).toEqual([
      'armor',
    ]);
  });
});

describe('WP3.1 — Médico, cura total e buff pré-raid', () => {
  it('exige Ala 3 para atendimento e para comprar buff (sem débito em falha)', () => {
    const { system, toasts } = makeSystem({ credits: 500 });
    expect(system.healAtMedic()).toBe(false);
    expect(system.buyPreRaidBuff('max_hp')).toBe(false);
    expect(system.getCredits()).toBe(500);
    expect(system.getPreRaidBuff()).toBeNull();
    expect(toasts.at(-1)?.message).toContain('Ala 3');
    expect(system.buyPreRaidBuff('mana')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('inválido');
  });

  it('compra buff por 250 CR, bloqueia segundo buff e consome na raid persistindo null', () => {
    const { system, sink } = makeSystem({
      credits: 500,
      baseWings: { unlocked: [1, 3] },
    });

    expect(system.healAtMedic()).toBe(true);
    expect(system.getCredits()).toBe(500);

    expect(system.buyPreRaidBuff('max_hp')).toBe(true);
    expect(system.getCredits()).toBe(250);
    expect(system.getPreRaidBuff()).toEqual({ kind: 'max_hp' });
    expect(system.getInventoryUiState().preRaidBuff).toEqual({ kind: 'max_hp' });
    expect(system.createSaveData().preRaidBuff).toEqual({ kind: 'max_hp' });
    expect(sink.saves.at(-1)?.preRaidBuff).toEqual({ kind: 'max_hp' });

    expect(system.buyPreRaidBuff('resistance')).toBe(false);
    expect(system.getCredits()).toBe(250);

    const consumed = system.consumePreRaidBuff();
    expect(consumed).toEqual({ kind: 'max_hp' });
    expect(system.getPreRaidBuff()).toBeNull();
    expect(system.getInventoryUiState().preRaidBuff).toBeNull();
    expect(system.createSaveData().preRaidBuff).toBeNull();
    expect(sink.saves.at(-1)?.preRaidBuff).toBeNull();
    expect(system.consumePreRaidBuff()).toBeNull();
  });

  it('recusa compra sem saldo e compra resistance com saldo suficiente', () => {
    const poor = makeSystem({
      credits: 249,
      baseWings: { unlocked: [1, 3] },
    });
    expect(poor.system.buyPreRaidBuff('resistance')).toBe(false);
    expect(poor.system.getCredits()).toBe(249);
    expect(poor.system.getPreRaidBuff()).toBeNull();

    const rich = makeSystem({
      credits: 300,
      baseWings: { unlocked: [1, 3] },
    });
    expect(rich.system.buyPreRaidBuff('resistance')).toBe(true);
    expect(rich.system.getCredits()).toBe(50);
    expect(rich.system.getPreRaidBuff()).toEqual({ kind: 'resistance' });
  });

  it('efeitos puros do buff: +15 HP máximo ou dano recebido ×0,9', () => {
    expect(resolvePreRaidBuffEffect(null)).toEqual({
      maxHpBonus: 0,
      incomingDamageMultiplier: 1,
    });
    expect(resolvePreRaidBuffEffect({ kind: 'max_hp' })).toEqual({
      maxHpBonus: 15,
      incomingDamageMultiplier: 1,
    });
    expect(resolvePreRaidBuffEffect({ kind: 'resistance' })).toEqual({
      maxHpBonus: 0,
      incomingDamageMultiplier: 0.9,
    });
    expect(PRE_RAID_BUFF_DEFS.max_hp.maxHpBonus).toBe(15);
    expect(PRE_RAID_BUFF_DEFS.resistance.incomingDamageMultiplier).toBeCloseTo(
      0.9,
      10,
    );
  });
});
