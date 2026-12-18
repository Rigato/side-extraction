/**
 * P6.4 — Paridade total do cinto (`belt` = `backpack`) no backend e wiring:
 * useItem (medkit/granada/carga), cenas sem workaround, equip/attach,
 * desmontagem, venda, crafting, reparo, expansão da Base, Arena, keycard e
 * override. Sem Phaser/React; determinístico.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { BreachChargeSystem } from '../src/game/systems/BreachChargeSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import {
  countArenaPasses,
  type ArenaPassGridLike,
} from '../src/shared/arenaMath';
import {
  BASE_WING_COSTS,
  DRONE_SAFE_UPGRADE_COST,
  checkBaseCost,
  countDefInBaseMaterials,
} from '../src/shared/baseExpansion';
import { availableIngredients } from '../src/shared/crafting';
import {
  applyRepairScrapConsumption,
  planRepairScrapConsumption,
  repairCostScrap,
} from '../src/shared/durability';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import type {
  GridItem,
  InventoryGrid,
  ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
  type SerializedEquipment,
} from '../src/shared/persistence';
import type { BreachTarget } from '../src/shared/breachMath';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXED_NOW = (): Date => new Date('2026-12-18T12:00:00.000Z');

function item(
  instanceId: string,
  defId: string,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity: 1, ...overrides };
}

function entry(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
  quantity = 1,
  overrides: Partial<ItemInstance> = {},
): GridItem {
  return {
    instance: { instanceId, defId, quantity, ...overrides },
    x,
    y,
  };
}

function grid(
  width: number,
  height: number,
  items: readonly GridItem[] = [],
): InventoryGrid {
  return { width, height, items: [...items] };
}

function filledGrid(
  width: number,
  height: number,
  prefix: string,
  defId = 'item_keycard',
): InventoryGrid {
  const items: GridItem[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      items.push(entry(`${prefix}-${x}-${y}`, defId, x, y));
    }
  }
  return grid(width, height, items);
}

function countDef(
  source:
    | {
        readonly items: readonly {
          readonly instance: { readonly defId: string; readonly quantity: number };
        }[];
      }
    | null
    | undefined,
  defId: string,
): number {
  if (!source) {
    return 0;
  }
  return source.items
    .filter((cell) => cell.instance.defId === defId)
    .reduce((sum, cell) => sum + cell.instance.quantity, 0);
}

interface SaveOptions {
  readonly stash?: InventoryGrid;
  readonly backpack?: InventoryGrid;
  readonly belt?: InventoryGrid;
  readonly equipment?: Partial<SerializedEquipment>;
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly credits?: number;
  readonly baseWings?: SaveData['baseWings'];
  readonly petUnlocked?: boolean;
  readonly raidWasActive?: boolean;
  readonly safeGrid?: InventoryGrid;
}

function saveWith(options: SaveOptions = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  const equipment: SerializedEquipment = {
    armor: null,
    helmet: null,
    belt: item('equip-belt', 'equip_belt_basic'),
    backpack: item('equip-backpack', 'equip_backpack_basic'),
    ...options.equipment,
  };
  return {
    ...base,
    stash: options.stash ?? grid(12, 8, []),
    backpack: options.backpack ?? grid(6, 5, []),
    belt: options.belt ?? grid(3, 1, []),
    safeGrid: options.safeGrid ?? base.safeGrid,
    credits: options.credits ?? 500,
    baseWings: options.baseWings ?? base.baseWings,
    petUnlocked: options.petUnlocked ?? false,
    raidWasActive: options.raidWasActive ?? false,
    loadout: {
      weapons: options.weapons ?? [item('pistol-1', 'weapon_pistol'), null],
      activeIndex: 0,
      equipment,
    },
  };
}

function makeSystem(
  save: SaveData,
  options: {
    readonly onUseItem?: (instance: ItemInstance, def: { id: string }) => boolean;
    readonly sink?: SaveSink;
  } = {},
) {
  const bus = new GameBus();
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  const sink: SaveSink =
    options.sink ?? { schedule: vi.fn(), reset: vi.fn() };
  const system = new InventorySystem({
    bus,
    initialSave: save,
    saveSink: sink,
    now: FIXED_NOW,
    onUseItem: options.onUseItem
      ? (instance, def) => options.onUseItem!(instance, def)
      : undefined,
  });
  const goRaid = () => {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
    vi.mocked(sink.schedule).mockClear();
  };
  return { system, bus, sink, toasts, goRaid };
}

function lastSaved(sink: SaveSink): SaveData | undefined {
  return vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
}

describe('P6.4 — useItem direto do cinto', () => {
  it('consome medkit do cinto com mochila 100% cheia em raid (stashAvailable=false) e persiste', () => {
    const onUseItem = vi.fn((_instance: ItemInstance, _def: { id: string }) => true);
    const fullBackpack = filledGrid(6, 5, 'bag-full');
    const { system, bus, toasts, sink, goRaid } = makeSystem(
      saveWith({
        backpack: fullBackpack,
        belt: grid(3, 1, [entry('belt-med', 'item_medkit', 0, 0)]),
      }),
      { onUseItem },
    );
    goRaid();
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.useItem('belt-med')).toBe(true);
    expect(onUseItem).toHaveBeenCalledTimes(1);
    expect(onUseItem.mock.calls[0]?.[0]?.defId).toBe('item_medkit');
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(system.getBackpack().items).toHaveLength(30);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
    const saved = lastSaved(sink);
    expect(saved?.belt?.items).toEqual([]);
    expect(saved?.backpack?.items).toHaveLength(30);
    expect(toasts).toEqual([]);
    system.dispose();
  });

  it('sem mochila equipada: decrementa pilha e remove do cinto em chamadas sucessivas', () => {
    const onUseItem = vi.fn((_instance: ItemInstance, _def: { id: string }) => true);
    const { system, sink } = makeSystem(
      saveWith({
        backpack: grid(6, 5, []),
        belt: grid(3, 1, [entry('belt-med-stack', 'item_medkit', 0, 0, 2)]),
        equipment: { backpack: null },
      }),
      { onUseItem },
    );
    system.setStashAvailable(false);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.useItem('belt-med-stack')).toBe(true);
    expect(system.getBeltGrid()?.items).toHaveLength(1);
    expect(system.getBeltGrid()?.items[0]?.instance.quantity).toBe(1);
    expect(lastSaved(sink)?.belt?.items[0]?.instance.quantity).toBe(1);

    expect(system.useItem('belt-med-stack')).toBe(true);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    expect(onUseItem).toHaveBeenCalledTimes(2);
    system.dispose();
  });

  it('stashAvailable=false continua bloqueando consumo da stash', () => {
    const onUseItem = vi.fn((_instance: ItemInstance, _def: { id: string }) => true);
    const { system, bus, toasts, sink, goRaid } = makeSystem(
      saveWith({
        stash: grid(12, 8, [entry('stash-med', 'item_medkit', 0, 0)]),
      }),
      { onUseItem },
    );
    goRaid();
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.useItem('stash-med')).toBe(false);
    expect(onUseItem).not.toHaveBeenCalled();
    expect(countDef(system.getStash(), 'item_medkit')).toBe(1);
    expect(sink.schedule).not.toHaveBeenCalled();
    expect(bus.getInventory()?.revision).toBe(revision);
    expect(toasts.at(-1)?.tone).toBe('warning');
    system.dispose();
  });

  it('grenada é consumida do cinto com mochila cheia ou sem mochila', () => {
    for (const scenario of ['full-backpack', 'no-backpack'] as const) {
      let pendingThrow = false;
      const onUseItem = vi.fn((_instance: ItemInstance, def: { id: string }) => {
        if (def.id !== 'item_grenade') return false;
        return pendingThrow;
      });
      const { system, sink } = makeSystem(
        saveWith({
          backpack:
            scenario === 'full-backpack'
              ? filledGrid(6, 5, `bag-${scenario}`)
              : grid(6, 5, []),
          equipment:
            scenario === 'no-backpack' ? { backpack: null } : undefined,
          belt: grid(3, 1, [entry(`belt-grenade-${scenario}`, 'item_grenade', 0, 0)]),
        }),
        { onUseItem },
      );
      system.setStashAvailable(false);

      pendingThrow = false;
      expect(system.useItem(`belt-grenade-${scenario}`)).toBe(false);
      expect(system.getBeltGrid()?.items).toHaveLength(1);
      expect(sink.schedule).not.toHaveBeenCalled();

      pendingThrow = true;
      expect(system.useItem(`belt-grenade-${scenario}`)).toBe(true);
      expect(system.getBeltGrid()?.items).toEqual([]);
      expect(lastSaved(sink)?.belt?.items).toEqual([]);
      expect(onUseItem).toHaveBeenCalledTimes(2);
      system.dispose();
    }
  });

  it('carga de demolição é plantada direto do cinto via BreachChargeSystem com mochila cheia/sem mochila', () => {
    for (const scenario of ['full-backpack', 'no-backpack'] as const) {
      const targets: BreachTarget[] = [
        { id: 'fragile-0', kind: 'fragile', x: 100, y: 0, width: 48, height: 96 },
      ];
      const breach = new BreachChargeSystem({
        getPlayer: () => ({ center: { x: 90, y: 40 }, facing: 1 }),
        getTargets: () => targets,
        explode: () => ({ destroyedSolidIds: [] }),
      });
      const chargeId = `belt-charge-${scenario}`;
      const { system, sink } = makeSystem(
        saveWith({
          backpack:
            scenario === 'full-backpack'
              ? filledGrid(6, 5, `bag-${scenario}`)
              : grid(6, 5, []),
          equipment:
            scenario === 'no-backpack' ? { backpack: null } : undefined,
          belt: grid(3, 1, [entry(chargeId, 'item_breach_charge', 0, 0)]),
        }),
        {
          onUseItem: (_instance, def) =>
            def.id === 'item_breach_charge' ? breach.tryPlant().ok : false,
        },
      );
      system.setStashAvailable(false);

      expect(system.useItem(chargeId)).toBe(true);
      expect(breach.getActiveCount()).toBe(1);
      expect(system.getBeltGrid()?.items).toEqual([]);
      expect(lastSaved(sink)?.belt?.items).toEqual([]);
      expect(system.useItem(chargeId)).toBe(false);
      expect(breach.getActiveCount()).toBe(1);

      // Fora de alcance não consome a carga do cinto.
      const impossible = new BreachChargeSystem({
        getPlayer: () => ({ center: { x: 90, y: 40 }, facing: 1 }),
        getTargets: () => [],
        explode: () => ({ destroyedSolidIds: [] }),
      });
      const far = makeSystem(
        saveWith({
          belt: grid(3, 1, [entry(`far-${scenario}`, 'item_breach_charge', 0, 0)]),
        }),
        {
          onUseItem: (_instance, def) =>
            def.id === 'item_breach_charge' ? impossible.tryPlant().ok : false,
        },
      );
      far.system.setStashAvailable(false);
      expect(far.system.useItem(`far-${scenario}`)).toBe(false);
      expect(far.system.getBeltGrid()?.items).toHaveLength(1);
      far.system.dispose();
      system.dispose();
    }
  });
});

describe('P6.4 — cenas sem workaround moveItem(belt→backpack)', () => {
  const sceneFiles = [
    'src/game/scenes/RaidScene.ts',
    'src/game/scenes/ArenaScene.ts',
    'src/game/scenes/TestRoomScene.ts',
  ] as const;

  it('nenhuma cena usa o workaround antigo de mover cinto→mochila', () => {
    for (const relative of sceneFiles) {
      const source = readFileSync(resolve(ROOT, relative), 'utf8');
      expect(source, relative).not.toMatch(
        /moveItem\(\s*['"]belt['"]\s*,\s*['"]backpack['"]/,
      );
    }
  });

  it('RaidScene e ArenaScene chamam useItem diretamente para medkit/granada/carga', () => {
    const raid = readFileSync(resolve(ROOT, 'src/game/scenes/RaidScene.ts'), 'utf8');
    const arena = readFileSync(
      resolve(ROOT, 'src/game/scenes/ArenaScene.ts'),
      'utf8',
    );

    expect(raid).toContain('this.inventory.useItem(medkit.instance.instanceId);');
    expect(raid).toContain('const consumed = this.inventory.useItem(instanceId);');
    expect(raid).toContain("def.id === BREACH_CHARGE_ITEM_ID");
    expect(raid).toContain('this.breachCharges?.tryPlant()');
    expect(raid).not.toContain('SEM ESPAÇO PARA A GRANADA DO CINTO');
    expect(raid).toContain("container: 'belt'");

    expect(arena).toContain('this.inventory.useItem(medkit.instanceId);');
    expect(arena).toContain("container: 'belt'");
    expect(arena).not.toContain('SEM ESPAÇO PARA O MEDKIT');
  });
});

describe('P6.4 — equipEquipment e attachMod a partir do cinto', () => {
  it('equipa mochila vinda do cinto sem mochila equipada, em raid e persistindo', () => {
    const { system, bus, sink } = makeSystem(
      saveWith({
        backpack: grid(6, 5, []),
        equipment: { backpack: null, belt: item('belt-eq', 'equip_belt_basic') },
        belt: grid(3, 1, [entry('belt-new-bag', 'equip_backpack_basic', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);
    vi.mocked(sink.schedule).mockClear();
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.equipEquipment('belt-new-bag', 'backpack')).toBe(true);
    expect(system.getEquipment().backpack?.instanceId).toBe('belt-new-bag');
    expect(system.getBackpack()).toEqual({ width: 6, height: 5, items: [] });
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(lastSaved(sink)?.loadout?.equipment?.backpack?.instanceId).toBe(
      'belt-new-bag',
    );
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });

  it('troca de cinto pelo próprio cinto (T2) com mochila cheia devolve o anterior ao cinto', () => {
    const previousBeltId = 'belt-eq';
    const { system, sink } = makeSystem(
      saveWith({
        backpack: filledGrid(6, 5, 'bag-full'),
        equipment: { belt: item(previousBeltId, 'equip_belt_basic') },
        belt: grid(3, 1, [entry('belt-t2', 'equip_belt_t2', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);
    vi.mocked(sink.schedule).mockClear();

    expect(system.equipEquipment('belt-t2', 'belt')).toBe(true);
    expect(system.getEquipment().belt?.instanceId).toBe('belt-t2');
    expect(system.getBeltGrid()?.width).toBe(4);
    expect(system.getBeltGrid()?.items.map((cell) => cell.instance.instanceId)).toEqual([
      previousBeltId,
    ]);
    expect(system.getBackpack().items).toHaveLength(30);
    expect(system.getBackpack().items.every((cell) => cell.instance.defId === 'item_keycard')).toBe(
      true,
    );
    expect(lastSaved(sink)?.loadout?.equipment?.belt?.instanceId).toBe('belt-t2');
    expect(lastSaved(sink)?.belt?.width).toBe(4);
    system.dispose();
  });

  it('localiza armadura no cinto pelo backend (paridade de slot)', () => {
    const { system } = makeSystem(
      saveWith({
        belt: grid(3, 1, [entry('belt-armor', 'equip_body_armor_basic', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);

    expect(system.equipEquipment('belt-armor', 'armor')).toBe(true);
    expect(system.getEquipment().armor?.instanceId).toBe('belt-armor');
    expect(system.getBeltGrid()?.items).toEqual([]);
    system.dispose();
  });

  it('acopla mod vindo do cinto com mochila cheia em raid e persiste', () => {
    const { system, bus, sink } = makeSystem(
      saveWith({
        backpack: filledGrid(6, 5, 'bag-full'),
        belt: grid(3, 1, [entry('belt-optic', 'mod_optic', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);
    vi.mocked(sink.schedule).mockClear();
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.attachMod('belt-optic', 'optic')).toBe(true);
    expect(system.getAttachedMods().optic?.instanceId).toBe('belt-optic');
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(system.getBackpack().items).toHaveLength(30);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(lastSaved(sink)?.loadout.weapons[0]?.mods?.optic?.instanceId).toBe(
      'belt-optic',
    );
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });

  it('troca de mod vindo do cinto devolve o anterior ao cinto quando a mochila está cheia', () => {
    const weapon = {
      ...item('pistol-1', 'weapon_pistol'),
      mods: { optic: item('old-optic', 'mod_optic') },
    };
    const { system } = makeSystem(
      saveWith({
        weapons: [weapon, null],
        backpack: filledGrid(6, 5, 'bag-full'),
        belt: grid(3, 1, [entry('new-optic', 'mod_optic', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);

    expect(system.attachMod('new-optic', 'optic')).toBe(true);
    expect(system.getAttachedMods().optic?.instanceId).toBe('new-optic');
    const beltIds = system
      .getBeltGrid()
      ?.items.map((cell) => cell.instance.instanceId);
    expect(beltIds).toEqual(['old-optic']);
    expect(system.getBackpack().items).toHaveLength(30);
    system.dispose();
  });
});

describe('P6.4 — desmontagem com item/multitool no cinto', () => {
  it('campo: item e multitool no cinto gastam carga e entregam materiais na mochila', () => {
    const { system, sink, goRaid } = makeSystem(
      saveWith({
        belt: grid(3, 1, [
          entry('belt-mod', 'mod_compensator', 0, 0),
          entry('belt-tool', 'item_multitool', 1, 0, 1, { durability: 3 }),
        ]),
      }),
    );
    goRaid();

    expect(system.disassembleItem('belt-mod', 'belt')).toBe(true);
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(1);
    expect(system.getBeltGrid()?.items.some((cell) => cell.instance.instanceId === 'belt-mod')).toBe(
      false,
    );
    const tool = system
      .getBeltGrid()
      ?.items.find((cell) => cell.instance.instanceId === 'belt-tool');
    expect(tool?.instance.durability).toBe(2);
    expect(lastSaved(sink)?.belt?.items.find((c) => c.instance.instanceId === 'belt-tool')?.instance.durability).toBe(2);
    system.dispose();
  });

  it('campo: item no cinto e multitool na mochila também é aceito (detecção automática)', () => {
    const { system, goRaid } = makeSystem(
      saveWith({
        backpack: grid(6, 5, [
          entry('bag-tool', 'item_multitool', 0, 0, 1, { durability: 3 }),
        ]),
        belt: grid(3, 1, [entry('belt-mod-auto', 'mod_compensator', 0, 0)]),
      }),
    );
    goRaid();

    expect(system.disassembleItem('belt-mod-auto')).toBe(true);
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(1);
    expect(system.getBeltGrid()?.items).toEqual([]);
    const tool = system
      .getBackpack()
      .items.find((cell) => cell.instance.instanceId === 'bag-tool');
    expect(tool?.instance.durability).toBe(2);
    system.dispose();
  });

  it('Base: item no cinto rende +20% e materiais ficam no cinto, persistindo', () => {
    const { system, sink, toasts } = makeSystem(
      saveWith({
        belt: grid(3, 1, [entry('base-belt-mod', 'mod_compensator', 0, 0)]),
      }),
    );

    expect(system.disassembleItem('base-belt-mod', 'belt')).toBe(true);
    expect(countDef(system.getBeltGrid(), 'loot_scrap')).toBe(2);
    expect(system.getBackpack().items).toEqual([]);
    expect(system.getStash().items).toEqual([]);
    expect(system.getBeltGrid()?.items.some((cell) => cell.instance.instanceId === 'base-belt-mod')).toBe(
      false,
    );
    expect(toasts.at(-1)?.message).toContain('+20%');
    expect(toasts.at(-1)?.message).toContain('cinto');
    expect(countDef(lastSaved(sink)?.belt ?? null, 'loot_scrap')).toBe(2);
    system.dispose();
  });
});

describe('P6.4 — venda de itens do cinto', () => {
  it('sellItem from belt vende a pilha, credita CR, atualiza peso e persiste', () => {
    const { system, bus, sink, toasts } = makeSystem(
      saveWith({
        credits: 100,
        belt: grid(3, 1, [entry('belt-loot', 'loot_electronics', 0, 0, 2)]),
      }),
    );
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.sellItem('belt-loot', 'belt')).toBe(true);
    expect(system.getCredits()).toBe(170);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(bus.getInventory()?.credits).toBe(170);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(lastSaved(sink)?.credits).toBe(170);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    expect(toasts.at(-1)?.tone).toBe('success');

    // Keycard no cinto continua bloqueado para venda.
    const key = makeSystem(
      saveWith({
        belt: grid(3, 1, [entry('belt-key', 'item_keycard', 0, 0)]),
      }),
    );
    expect(key.system.sellItem('belt-key', 'belt')).toBe(false);
    expect(key.system.getBeltGrid()?.items).toHaveLength(1);
    expect(key.toasts.at(-1)?.message).toContain('Cartão-chave');
    key.system.dispose();
    system.dispose();
  });

  it('sellAllLoot belt/all contam créditos e preservam cartão-chave', () => {
    const lootSave = () =>
      saveWith({
        credits: 100,
        stash: grid(12, 8, [entry('s-scrap', 'loot_scrap', 0, 0)]),
        backpack: grid(6, 5, [entry('b-elec', 'loot_electronics', 0, 0)]),
        belt: grid(3, 1, [
          entry('c-med', 'loot_medsupplies', 0, 0),
          entry('c-key', 'item_keycard', 1, 0),
        ]),
      });

    const beltOnly = makeSystem(lootSave());
    expect(beltOnly.system.sellAllLoot('belt')).toBe(true);
    expect(beltOnly.system.getCredits()).toBe(120);
    expect(countDef(beltOnly.system.getBeltGrid(), 'loot_medsupplies')).toBe(0);
    expect(countDef(beltOnly.system.getBeltGrid(), 'item_keycard')).toBe(1);
    expect(countDef(beltOnly.system.getStash(), 'loot_scrap')).toBe(1);
    expect(countDef(beltOnly.system.getBackpack(), 'loot_electronics')).toBe(1);
    expect(lastSaved(beltOnly.sink)?.credits).toBe(120);
    beltOnly.system.dispose();

    const all = makeSystem(lootSave());
    expect(all.system.sellAllLoot('all')).toBe(true);
    expect(all.system.getCredits()).toBe(165);
    expect(countDef(all.system.getStash(), 'loot_scrap')).toBe(0);
    expect(countDef(all.system.getBackpack(), 'loot_electronics')).toBe(0);
    expect(countDef(all.system.getBeltGrid(), 'loot_medsupplies')).toBe(0);
    expect(countDef(all.system.getBeltGrid(), 'item_keycard')).toBe(1);
    expect(lastSaved(all.sink)?.credits).toBe(165);
    all.system.dispose();
  });
});

describe('P6.4 — crafting com ingredientes do cinto', () => {
  it('consome Stash → Mochila → Cinto, usa material do cinto e persiste', () => {
    const { system, sink } = makeSystem(
      saveWith({
        stash: grid(12, 8, [entry('s-scrap', 'loot_scrap', 0, 0)]),
        backpack: grid(6, 5, [entry('b-scrap', 'loot_scrap', 0, 0)]),
        belt: grid(3, 1, [
          entry('c-elec', 'loot_electronics', 0, 0),
          entry('c-scrap', 'loot_scrap', 1, 0, 2),
        ]),
      }),
    );

    expect(system.craftItem('craft_grenade')).toBe(true);
    // grenada consome 2 sucata + 1 eletrônica.
    expect(countDef(system.getStash(), 'loot_scrap')).toBe(0);
    expect(countDef(system.getBackpack(), 'loot_scrap')).toBe(0);
    expect(countDef(system.getBeltGrid(), 'loot_electronics')).toBe(0);
    // A sucata do cinto fica intacta porque Stash+Mochila fecharam os 2.
    expect(countDef(system.getBeltGrid(), 'loot_scrap')).toBe(2);
    expect(countDef(system.getStash(), 'item_grenade')).toBe(1);
    expect(countDef(lastSaved(sink)?.belt ?? null, 'loot_electronics')).toBe(0);
    expect(countDef(lastSaved(sink)?.belt ?? null, 'loot_scrap')).toBe(2);
    system.dispose();
  });

  it('recipe paga somente pelo cinto quando stash/mochila não têm materiais', () => {
    const { system, sink } = makeSystem(
      saveWith({
        belt: grid(3, 1, [entry('c-scrap-only', 'loot_scrap', 0, 0, 2)]),
      }),
    );

    expect(system.craftItem('craft_ammo_9mm')).toBe(true);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(countDef(system.getStash(), 'ammo_9mm')).toBe(30);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });
});

describe('P6.4 — reparo com sucata/alvo no cinto', () => {
  it('helpers puros planejam Stash → Mochila → Cinto sem mutar e aplicam no clone', () => {
    const stash = grid(12, 8, [entry('s1', 'loot_scrap', 0, 0, 2)]);
    const backpack = grid(6, 5, [entry('b1', 'loot_scrap', 0, 0, 3)]);
    const belt = grid(3, 1, [
      entry('c1', 'loot_scrap', 0, 0, 3),
      entry('c2', 'loot_scrap', 1, 0, 1),
    ]);
    const before = JSON.stringify({ stash, backpack, belt });

    const plan = planRepairScrapConsumption(7, stash, backpack, belt);
    expect(plan).toMatchObject({ ok: true, required: 7, available: 9, missing: 0 });
    expect(plan.steps).toEqual([
      { target: 'stash', instanceId: 's1', quantity: 2 },
      { target: 'backpack', instanceId: 'b1', quantity: 3 },
      { target: 'belt', instanceId: 'c1', quantity: 2 },
    ]);
    expect(JSON.stringify({ stash, backpack, belt })).toBe(before);

    const missing = planRepairScrapConsumption(10, stash, backpack, belt);
    expect(missing).toMatchObject({ ok: false, available: 9, missing: 1, steps: [] });
    // Retrocompatível sem belt: só Stash+Mochila (5).
    expect(planRepairScrapConsumption(7, stash, backpack)).toMatchObject({
      ok: false,
      available: 5,
      missing: 2,
    });

    const stashClone = JSON.parse(JSON.stringify(stash)) as InventoryGrid;
    const backpackClone = JSON.parse(JSON.stringify(backpack)) as InventoryGrid;
    const beltClone = JSON.parse(JSON.stringify(belt)) as InventoryGrid;
    applyRepairScrapConsumption(stashClone, backpackClone, plan.steps, beltClone);
    expect(stashClone.items).toEqual([]);
    expect(backpackClone.items).toEqual([]);
    expect(countDef(beltClone, 'loot_scrap')).toBe(2);
    expect(beltClone.items.find((c) => c.instance.instanceId === 'c1')?.instance.quantity).toBe(1);
    expect(JSON.stringify({ stash, backpack, belt })).toBe(before);
  });

  it('backend repara alvo no cinto consumindo sucata do próprio cinto e persiste', () => {
    const cost = repairCostScrap(1, 3, 1, 150);
    expect(cost).toBe(4);
    const { system, sink, toasts } = makeSystem(
      saveWith({
        credits: 0,
        belt: grid(3, 1, [
          entry('belt-tool', 'item_multitool', 0, 0, 1, { durability: 1 }),
          entry('belt-scrap-a', 'loot_scrap', 1, 0, 3),
          entry('belt-scrap-b', 'loot_scrap', 2, 0, 1),
        ]),
      }),
    );

    expect(system.repairItem('belt-tool', 'scrap')).toBe(true);
    const tool = system
      .getBeltGrid()
      ?.items.find((cell) => cell.instance.instanceId === 'belt-tool');
    expect(tool?.instance.durability).toBe(3);
    expect(countDef(system.getBeltGrid(), 'loot_scrap')).toBe(0);
    expect(system.getCredits()).toBe(0);
    expect(system.getStash().items).toEqual([]);
    expect(lastSaved(sink)?.belt?.items.find((c) => c.instance.instanceId === 'belt-tool')?.instance.durability).toBe(3);
    expect(countDef(lastSaved(sink)?.belt ?? null, 'loot_scrap')).toBe(0);
    expect(toasts.at(-1)?.message).toContain('-4× Sucata');
    system.dispose();
  });
});

describe('P6.4 — expansão da Base consumindo material do cinto', () => {
  it('helpers puros contam o cinto e preservam contrato legado sem belt', () => {
    const stash = grid(12, 8, [entry('s', 'loot_scrap', 0, 0, 2)]);
    const backpack = grid(6, 5, [entry('b', 'loot_scrap', 0, 0, 1)]);
    const belt = grid(3, 1, [entry('c', 'loot_scrap', 0, 0, 3)]);

    expect(countDefInBaseMaterials('loot_scrap', stash, backpack, belt)).toBe(6);
    expect(countDefInBaseMaterials('loot_scrap', stash, backpack)).toBe(3);

    const cost = BASE_WING_COSTS[2];
    expect(checkBaseCost(cost, 1200, stash, backpack).affordable).toBe(false);
    expect(
      checkBaseCost(
        { credits: 1200, items: [{ defId: 'loot_scrap', quantity: 6 }] },
        1200,
        stash,
        backpack,
        belt,
      ).affordable,
    ).toBe(true);
  });

  it('unlockBaseWing consome materiais do cinto (T3) atomicamente e persiste', () => {
    const { system, sink } = makeSystem(
      saveWith({
        credits: 1500,
        equipment: {
          belt: item('belt-t3-eq', 'equip_belt_t3'),
        },
        belt: grid(5, 1, [
          entry('bs-1', 'loot_scrap', 0, 0, 3),
          entry('bs-2', 'loot_scrap', 1, 0, 3),
          entry('bs-3', 'loot_scrap', 2, 0, 3),
          entry('bs-4', 'loot_scrap', 3, 0, 1),
          entry('be-1', 'loot_electronics', 4, 0, 3),
        ]),
      }),
    );

    expect(system.unlockBaseWing(2)).toBe(true);
    expect(system.getBaseWings()).toEqual({ unlocked: [1, 2] });
    expect(system.getCredits()).toBe(300);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(system.getStash().items).toEqual([]);
    expect(system.getBackpack().items).toEqual([]);
    expect(lastSaved(sink)?.baseWings).toEqual({ unlocked: [1, 2] });
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });

  it('upgradeDroneSafe consome eletrônicos do cinto e persiste o cofre 3×2', () => {
    const { system, sink } = makeSystem(
      saveWith({
        credits: 1000,
        baseWings: { unlocked: [1, 3] },
        petUnlocked: true,
        belt: grid(3, 1, [entry('belt-elec', 'loot_electronics', 0, 0, 4)]),
      }),
    );

    expect(system.upgradeDroneSafe()).toBe(true);
    expect(system.getSafeGrid()).toMatchObject({ width: 3, height: 2 });
    expect(system.getCredits()).toBe(1000 - DRONE_SAFE_UPGRADE_COST.credits);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(lastSaved(sink)?.safeGrid).toMatchObject({ width: 3, height: 2 });
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });
});

describe('P6.4 — Arena Pass, keycard e override a partir do cinto', () => {
  it('countArenaPasses soma o cinto (e mantém compatibilidade sem belt)', () => {
    const stash: ArenaPassGridLike = {
      items: [{ instance: { defId: 'item_arena_pass', quantity: 1 } }],
    };
    const backpack: ArenaPassGridLike = {
      items: [{ instance: { defId: 'item_arena_pass', quantity: 2 } }],
    };
    const belt: ArenaPassGridLike = {
      items: [
        { instance: { defId: 'item_arena_pass', quantity: 1 } },
        { instance: { defId: 'loot_scrap', quantity: 9 } },
      ],
    };
    expect(countArenaPasses(stash, backpack)).toBe(3);
    expect(countArenaPasses(stash, backpack, belt)).toBe(4);
    expect(countArenaPasses(null, null, belt)).toBe(1);
    expect(countArenaPasses(null, null)).toBe(0);
  });

  it('enterArena conta e consome passe do cinto com mochila cheia', () => {
    const { system, bus, toasts, sink } = makeSystem(
      saveWith({
        backpack: filledGrid(6, 5, 'bag-full'),
        belt: grid(3, 1, [entry('belt-pass', 'item_arena_pass', 0, 0)]),
      }),
    );
    const entered: Array<{ seed?: number }> = [];
    bus.on('arena:entered', (payload) => entered.push(payload));
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.countArenaPasses()).toBe(1);
    expect(system.enterArena(321)).toBe(true);
    expect(system.countArenaPasses()).toBe(0);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(entered).toEqual([{ seed: 321 }]);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    expect(toasts.at(-1)?.tone).toBe('success');
    system.dispose();
  });

  it('override consome eletrônicos/keycard do cinto na prioridade correta e persiste', () => {
    const { system, sink } = makeSystem(
      saveWith({
        backpack: filledGrid(6, 5, 'bag-full', 'loot_medsupplies'),
        belt: grid(3, 1, [
          entry('belt-elec', 'loot_electronics', 0, 0),
          entry('belt-key', 'item_keycard', 1, 0),
        ]),
      }),
    );
    system.setStashAvailable(false);

    expect(system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'])).toBe(
      'loot_electronics',
    );
    expect(system.getBeltGrid()?.items.map((c) => c.instance.instanceId)).toEqual([
      'belt-key',
    ]);
    expect(system.consumeItemFromAnyGridWithId(['loot_electronics', 'item_keycard'])).toBe(
      'item_keycard',
    );
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });

  it('keycard do cinto é consumido como descarte permanente sem cair no chão', () => {
    const { system, sink } = makeSystem(
      saveWith({
        belt: grid(3, 1, [entry('belt-key', 'item_keycard', 0, 0)]),
      }),
    );
    system.setStashAvailable(false);

    expect(
      system.discardItem('belt', 'belt-key', { dropOnGround: false }),
    ).toBe(true);
    expect(system.getBeltGrid()?.items).toEqual([]);
    expect(lastSaved(sink)?.belt?.items).toEqual([]);
    system.dispose();
  });
});

describe('P6.4 — módulos puros aceitam belt opcional com paridade', () => {
  it('availableIngredients soma cinto e preserva chamada legada sem belt', () => {
    const stash = grid(12, 8, [entry('s-s', 'loot_scrap', 0, 0, 1)]);
    const backpack = grid(6, 5, [entry('b-e', 'loot_electronics', 0, 0, 1)]);
    const belt = grid(3, 1, [entry('c-s', 'loot_scrap', 0, 0, 2)]);

    expect(availableIngredients(stash, backpack)).toEqual({
      loot_scrap: 1,
      loot_electronics: 1,
    });
    expect(availableIngredients(stash, backpack, belt)).toEqual({
      loot_scrap: 3,
      loot_electronics: 1,
    });
  });
});
