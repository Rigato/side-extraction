/**
 * P5.6 — Dropar itens, armas e equipamentos no chão durante a raid.
 *
 * Cobre o backend (`InventorySystem` + Event Bus), a preservação de
 * durabilidade/mods no ciclo dropar → recolher e o `LootSystem`/`LootPickup`
 * com `droppedInstance` (incluindo posição/spread e registro na interação).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LootPickup } from '../src/game/entities/LootPickup';
import type { InteractionSystem } from '../src/game/systems/InteractionSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { LootSystem } from '../src/game/systems/LootSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID_POUCH,
  STASH_GRID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
  type SerializedEquipment,
} from '../src/shared/persistence';
import type { InventoryPort } from '../src/shared/ports';
import type { SectorSolid } from '../src/shared/sector';

const FIXED_NOW = (): Date => new Date('2026-12-16T10:00:00.000Z');

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function entry(
  instance: ItemInstance,
  x: number,
  y: number,
): GridItem {
  return { instance, x, y };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

interface SaveOptions {
  readonly backpackItems?: GridItem[];
  readonly backpackSize?: { readonly width: number; readonly height: number };
  readonly beltItems?: GridItem[];
  readonly stashItems?: GridItem[];
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: 0 | 1;
  readonly equipment?: Partial<SerializedEquipment>;
}

function makeSave(options: SaveOptions = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  const backpackWidth =
    options.backpackSize?.width ?? BACKPACK_GRID_POUCH.w;
  const backpackHeight =
    options.backpackSize?.height ?? BACKPACK_GRID_POUCH.h;
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h, options.stashItems ?? []),
    backpack: grid(
      backpackWidth,
      backpackHeight,
      options.backpackItems ?? [],
    ),
    belt: grid(3, 1, options.beltItems ?? []),
    loadout: {
      weapons: options.weapons ?? [item('eq-pistol', 'weapon_pistol'), null],
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: item('eq-pouch', 'equip_backpack_pouch'),
        ...options.equipment,
      },
    },
  };
}

interface Harness {
  readonly system: InventorySystem;
  readonly bus: GameBus;
  readonly toasts: ToastPayload[];
  readonly dropped: ItemInstance[];
}

const systems: InventorySystem[] = [];

afterEach(() => {
  for (const system of systems.splice(0)) {
    system.dispose();
  }
});

function makeSystem(
  options: SaveOptions = {},
  mode: 'base' | 'raid' = 'raid',
): Harness {
  const bus = new GameBus();
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  bus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  const system = new InventorySystem({
    bus,
    initialSave: makeSave(options),
    now: FIXED_NOW,
  });
  systems.push(system);
  if (mode === 'raid') {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, bus, toasts, dropped };
}

/** Preenche as 9 células da Pochete 3×3 com cartões 1×1 (0,1 kg cada). */
function filledPouchItems(prefix = 'full-card'): GridItem[] {
  const items: GridItem[] = [];
  for (let index = 0; index < 9; index += 1) {
    items.push(
      entry(
        item(`${prefix}-${index}`, 'item_keycard'),
        index % 3,
        Math.floor(index / 3),
      ),
    );
  }
  return items;
}

function findInGrid(
  source: InventoryGrid,
  instanceId: string,
): GridItem | undefined {
  return source.items.find((gridEntry) => gridEntry.instance.instanceId === instanceId);
}

function countInGrid(source: InventoryGrid, defId: string): number {
  return source.items
    .filter((gridEntry) => gridEntry.instance.defId === defId)
    .reduce((total, gridEntry) => total + gridEntry.instance.quantity, 0);
}

/* -------------------------------------------------------------------------- */
/* Fake scene/Interaction para LootPickup/LootSystem                           */
/* -------------------------------------------------------------------------- */

interface FakeSceneState {
  readonly containers: Array<{ x: number; y: number }>;
  readonly texts: Array<{
    text: string;
    visible: boolean;
    setOrigin: () => unknown;
    setText: (value: string) => unknown;
    setVisible: (value: boolean) => unknown;
  }>;
}

function createFakeScene(): { scene: Phaser.Scene; state: FakeSceneState } {
  const state: FakeSceneState = { containers: [], texts: [] };

  const graphics = () => {
    const instance: Record<string, unknown> = {
      fillStyle: () => instance,
      lineStyle: () => instance,
      fillEllipse: () => instance,
      strokeEllipse: () => instance,
      fillCircle: () => instance,
      strokeCircle: () => instance,
      fillPoints: () => instance,
      strokePoints: () => instance,
    };
    return instance;
  };

  const scene = {
    add: {
      container: (x: number, y: number) => {
        state.containers.push({ x, y });
        const container: Record<string, unknown> = {};
        container.setDepth = () => container;
        container.add = () => container;
        container.destroy = () => undefined;
        return container;
      },
      graphics,
      image: () => ({
        setOrigin: () => undefined,
        setScale: () => undefined,
        setDepth: () => undefined,
      }),
      text: (x: number, y: number, value: string) => {
        const fakeText = {
          text: value,
          visible: true,
          x,
          y,
          setOrigin: () => fakeText,
          setText: (next: string) => {
            fakeText.text = next;
            return fakeText;
          },
          setVisible: (next: boolean) => {
            fakeText.visible = next;
            return fakeText;
          },
        };
        state.texts.push(fakeText);
        return fakeText;
      },
    },
    textures: { exists: () => false },
  };

  return { scene: scene as unknown as Phaser.Scene, state };
}

function createFakeInteraction(): {
  interaction: InteractionSystem;
  registered: Map<string, unknown>;
  unregistered: string[];
} {
  const registered = new Map<string, unknown>();
  const unregistered: string[] = [];
  const interaction = {
    register: (target: { interactionId: string }) => {
      registered.set(target.interactionId, target);
    },
    unregister: (interactionId: string) => {
      registered.delete(interactionId);
      unregistered.push(interactionId);
    },
  } as unknown as InteractionSystem;
  return { interaction, registered, unregistered };
}

const lootSystems: LootSystem[] = [];

afterEach(() => {
  for (const system of lootSystems.splice(0)) {
    system.destroy();
  }
});

/* -------------------------------------------------------------------------- */
/* a) descarte na raid vs base vs dropOnGround:false                           */
/* -------------------------------------------------------------------------- */

describe('P5.6 (a) — descarte na raid vira inventory:itemDropped; Base destrói', () => {
  it('raid: mochila e cinto emitem instância completa (durability/mods) e toast de chão', () => {
    const pistolWithMods = item('drop-pistol', 'weapon_pistol', 1, {
      durability: 37,
      mods: {
        optic: item('drop-pistol-optic', 'mod_optic'),
      },
    });
    const beltTool = item('drop-belt-tool', 'item_multitool', 1, {
      durability: 2,
    });
    const { system, toasts, dropped } = makeSystem({
      backpackItems: [entry(pistolWithMods, 0, 0)],
      beltItems: [
        entry(beltTool, 0, 0),
        entry(item('drop-belt-ammo', 'ammo_9mm', 12), 1, 0),
      ],
      equipment: { belt: item('eq-belt', 'equip_belt_basic') },
    });

    expect(system.discardItem('backpack', 'drop-pistol')).toBe(true);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual({
      instanceId: 'drop-pistol',
      defId: 'weapon_pistol',
      quantity: 1,
      durability: 37,
      mods: {
        optic: { instanceId: 'drop-pistol-optic', defId: 'mod_optic', quantity: 1 },
      },
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Largado no chão: Pistola 9mm ×1.',
    });
    expect(findInGrid(system.getBackpack(), 'drop-pistol')).toBeUndefined();

    expect(system.discardItem('belt', 'drop-belt-tool')).toBe(true);
    expect(dropped).toHaveLength(2);
    expect(dropped[1]).toEqual(beltTool);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Largado no chão: Multitool Tática ×1.',
    });
    expect(system.getBeltGrid()?.items).toHaveLength(1);

    expect(system.discardItem('belt', 'drop-belt-ammo')).toBe(true);
    expect(dropped).toHaveLength(3);
    expect(dropped[2]).toEqual({
      instanceId: 'drop-belt-ammo',
      defId: 'ammo_9mm',
      quantity: 12,
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Largado no chão: Munição 9mm ×12.',
    });
    expect(system.getBeltGrid()?.items).toHaveLength(0);
  });

  it('Base: descarte continua destruindo permanentemente e NÃO emite evento', () => {
    const { system, toasts, dropped } = makeSystem(
      {
        backpackItems: [
          entry(
            item('base-pistol', 'weapon_pistol', 1, {
              durability: 37,
              mods: { optic: item('base-optic', 'mod_optic') },
            }),
            0,
            0,
          ),
        ],
      },
      'base',
    );

    expect(system.discardItem('backpack', 'base-pistol')).toBe(true);
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descartado: Pistola 9mm ×1.',
    });
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('raid com dropOnGround:false (keycard do cofre) consome sem emitir evento', () => {
    const { system, toasts, dropped } = makeSystem({
      backpackItems: [entry(item('keycard-vault', 'item_keycard'), 0, 0)],
    });

    expect(
      system.discardItem('backpack', 'keycard-vault', { dropOnGround: false }),
    ).toBe(true);
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descartado: Cartão-chave ×1.',
    });
    expect(system.getBackpack().items).toHaveLength(0);
  });
});

/* -------------------------------------------------------------------------- */
/* b) dropEquippedWeapon                                                       */
/* -------------------------------------------------------------------------- */

describe('P5.6 (b) — dropEquippedWeapon (arma grande sem espaço na Pochete)', () => {
  it('raid: arma sai do loadout, activeIndex resolve, evento preserva mods/durability e toast correto', () => {
    const rifle = item('drop-rifle', 'weapon_rifle', 1, {
      durability: 77,
      mods: {
        muzzle: item('drop-rifle-suppressor', 'mod_suppressor'),
        optic: item('drop-rifle-optic', 'mod_optic'),
      },
    });
    const { system, toasts, dropped } = makeSystem({
      weapons: [rifle, item('slot1-pistol', 'weapon_pistol', 1, { durability: 55 })],
      activeIndex: 0,
      backpackItems: filledPouchItems('rifle-full'),
    });

    // Rifle 4×2 não cabe na Pochete cheia: DESEQUIPAR orienta a usar LARGAR NO CHÃO.
    expect(system.unequipWeapon()).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço na mochila — use LARGAR NO CHÃO para soltar a arma.',
    });
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('drop-rifle');

    const weightBefore = system.getCarriedWeightKg();
    expect(system.dropEquippedWeapon(0)).toBe(true);

    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(system.getWeaponSlots()[1]?.instanceId).toBe('slot1-pistol');
    expect(system.getActiveWeaponSlot()).toBe(1);
    expect(system.getEquippedWeapon()?.instanceId).toBe('slot1-pistol');
    expect(system.getCarriedWeightKg()).toBeLessThan(weightBefore);

    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual({
      instanceId: 'drop-rifle',
      defId: 'weapon_rifle',
      quantity: 1,
      durability: 77,
      mods: {
        muzzle: {
          instanceId: 'drop-rifle-suppressor',
          defId: 'mod_suppressor',
          quantity: 1,
        },
        optic: {
          instanceId: 'drop-rifle-optic',
          defId: 'mod_optic',
          quantity: 1,
        },
      },
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Arma largada no chão: Rifle de Assalto 7.62.',
    });
  });

  it('raid via comando no bus cmd:dropEquippedWeapon', () => {
    const { system, bus, dropped, toasts } = makeSystem({
      weapons: [
        item('cmd-rifle', 'weapon_rifle', 1, { durability: 61 }),
        null,
      ],
      activeIndex: 0,
    });

    bus.emit('cmd:dropEquippedWeapon', { slot: 0 });

    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({
      instanceId: 'cmd-rifle',
      defId: 'weapon_rifle',
      durability: 61,
    });
    expect(toasts.at(-1)?.message).toBe(
      'Arma largada no chão: Rifle de Assalto 7.62.',
    );
  });

  it('Base: dropEquippedWeapon descarta permanentemente sem evento', () => {
    const { system, toasts, dropped } = makeSystem(
      {
        weapons: [
          item('base-rifle', 'weapon_rifle', 1, {
            durability: 61,
            mods: { muzzle: item('base-suppressor', 'mod_suppressor') },
          }),
          null,
        ],
        activeIndex: 0,
      },
      'base',
    );

    expect(system.dropEquippedWeapon(0)).toBe(true);
    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Descartado: Rifle de Assalto 7.62.',
    });
  });
});

/* -------------------------------------------------------------------------- */
/* d) unequipEquipment('backpack') na raid / Base                              */
/* -------------------------------------------------------------------------- */

describe('P5.6 (d) — unequipEquipment(backpack) na raid', () => {
  it('mochila vazia larga no chão, limpa o slot e volta à capacidade base de 14 kg', () => {
    const { system, toasts, dropped } = makeSystem();

    expect(system.unequipEquipment('backpack')).toBe(true);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getMaxCarryWeightKg()).toBe(14);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(16.8, 6);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual({
      instanceId: 'eq-pouch',
      defId: 'equip_backpack_pouch',
      quantity: 1,
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mochila largada no chão: Pochete Improvisada.',
    });
  });

  it('mochila com itens recusa com a nova mensagem e sem mutação/evento', () => {
    const { system, toasts, dropped } = makeSystem({
      backpackItems: [entry(item('bag-scrap', 'loot_scrap'), 0, 0)],
    });

    expect(system.unequipEquipment('backpack')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO.',
    });
    expect(system.getEquipment().backpack?.instanceId).toBe('eq-pouch');
    expect(system.getBackpack().items).toHaveLength(1);
    expect(dropped).toEqual([]);
  });

  it('Base: mochila vazia continua indo para a stash (sem evento)', () => {
    const { system, toasts, dropped } = makeSystem({}, 'base');

    expect(system.unequipEquipment('backpack')).toBe(true);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(
      system.getStash().items.some(
        (gridEntry) => gridEntry.instance.defId === 'equip_backpack_pouch',
      ),
    ).toBe(true);
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Desequipado: Pochete Improvisada.',
    });
  });
});

/* -------------------------------------------------------------------------- */
/* wiring da RaidScene                                                         */
/* -------------------------------------------------------------------------- */

describe('P5.6 — wiring da RaidScene', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const source = readFileSync(resolve(root, 'src/game/scenes/RaidScene.ts'), 'utf8');

  it('assina inventory:itemDropped dentro de unsubscribers.push e spawna a instância no chão', () => {
    const pushAt = source.indexOf('this.unsubscribers.push(');
    const subscribeAt = source.indexOf("gameBus.on('inventory:itemDropped'");
    const cleanupAt = source.indexOf('for (const unsubscribe of this.unsubscribers)');
    expect(pushAt).toBeGreaterThan(-1);
    expect(subscribeAt).toBeGreaterThan(pushAt);
    expect(cleanupAt).toBeGreaterThan(subscribeAt);
    expect(source).toContain('this.loot.spawnDroppedInstance(');
    expect(source).toContain('payload.instance,');
  });

  it('keycard do cofre consome com dropOnGround:false (não cai no chão)', () => {
    expect(source).toContain('{ dropOnGround: false }');
  });
});

/* -------------------------------------------------------------------------- */
/* e) dropEquippedEquipment                                                    */
/* -------------------------------------------------------------------------- */

describe('P5.6 (e) — dropEquippedEquipment na raid vs Base', () => {
  it('raid: backpack cheia derruba a mochila + itens internos preservando durability/mods e limpa a grade', () => {
    const armorInBag = item('bag-armor', 'equip_body_armor_basic', 1, {
      durability: 42,
    });
    const pistolInBag = item('bag-pistol', 'weapon_pistol', 1, {
      durability: 33,
      mods: { optic: item('bag-pistol-optic', 'mod_optic') },
    });
    const { system, toasts, dropped } = makeSystem({
      backpackItems: [
        entry(armorInBag, 0, 0),
        entry(item('bag-ammo', 'ammo_9mm', 30), 2, 0),
        entry(pistolInBag, 0, 2),
        entry(item('bag-scrap', 'loot_scrap'), 2, 1),
      ],
    });

    expect(system.dropEquippedEquipment('backpack')).toBe(true);

    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(dropped).toHaveLength(5);
    expect(dropped[0]).toEqual({
      instanceId: 'eq-pouch',
      defId: 'equip_backpack_pouch',
      quantity: 1,
    });
    const byId = new Map(dropped.map((instance) => [instance.instanceId, instance]));
    expect(byId.get('bag-armor')).toEqual(armorInBag);
    expect(byId.get('bag-armor')?.durability).toBe(42);
    expect(byId.get('bag-pistol')).toEqual(pistolInBag);
    expect(byId.get('bag-pistol')?.durability).toBe(33);
    expect(byId.get('bag-pistol')?.mods?.optic?.defId).toBe('mod_optic');
    expect(byId.get('bag-ammo')?.quantity).toBe(30);
    expect(byId.get('bag-scrap')?.defId).toBe('loot_scrap');
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mochila largada no chão: Pochete Improvisada.',
    });
  });

  it('raid: belt com itens derruba o cinto + itens 1×1 e limpa beltGrid/equipment.belt', () => {
    const tool = item('belt-tool', 'item_multitool', 1, { durability: 2 });
    const { system, toasts, dropped } = makeSystem({
      beltItems: [entry(tool, 0, 0), entry(item('belt-ammo', 'ammo_12g', 5), 1, 0)],
      equipment: { belt: item('eq-belt', 'equip_belt_basic') },
    });

    expect(system.dropEquippedEquipment('belt')).toBe(true);

    expect(system.getEquipment().belt).toBeNull();
    expect(system.getBeltGrid()).toBeNull();
    expect(dropped).toHaveLength(3);
    expect(dropped[0]).toEqual({
      instanceId: 'eq-belt',
      defId: 'equip_belt_basic',
      quantity: 1,
    });
    const byId = new Map(dropped.map((instance) => [instance.instanceId, instance]));
    expect(byId.get('belt-tool')).toEqual(tool);
    expect(byId.get('belt-tool')?.durability).toBe(2);
    expect(byId.get('belt-ammo')).toEqual({
      instanceId: 'belt-ammo',
      defId: 'ammo_12g',
      quantity: 5,
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Cinto largado no chão: Cinto Tático.',
    });
  });

  it('raid: armor/helmet preservam durability exata e emitem evento individual', () => {
    const armor = item('eq-armor', 'equip_body_armor_basic', 1, { durability: 42 });
    const helmet = item('eq-helmet', 'equip_helmet_tactical', 1, { durability: 17 });
    const { system, toasts, dropped } = makeSystem({
      equipment: { armor, helmet },
    });

    expect(system.dropEquippedEquipment('armor')).toBe(true);
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().helmet).toEqual(helmet);
    expect(dropped).toEqual([armor]);
    expect(dropped[0]?.durability).toBe(42);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Equipamento largado no chão: Colete Balístico.',
    });

    expect(system.dropEquippedEquipment('helmet')).toBe(true);
    expect(system.getEquipment().helmet).toBeNull();
    expect(dropped).toHaveLength(2);
    expect(dropped[1]).toEqual(helmet);
    expect(dropped[1]?.durability).toBe(17);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Equipamento largado no chão: Capacete Tático.',
    });
  });

  it('Base: descarta equipamento e conteúdo sem emitir eventos', () => {
    const { system, toasts, dropped } = makeSystem(
      {
        backpackItems: [entry(item('base-bag-scrap', 'loot_scrap'), 0, 0)],
        beltItems: [entry(item('base-belt-ammo', 'ammo_9mm', 8), 0, 0)],
        equipment: {
          armor: item('base-armor', 'equip_body_armor_basic', 1, { durability: 42 }),
          helmet: item('base-helmet', 'equip_helmet_tactical', 1, {
            durability: 17,
          }),
          belt: item('base-belt', 'equip_belt_basic'),
        },
      },
      'base',
    );

    expect(system.dropEquippedEquipment('backpack')).toBe(true);
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Descartado: Pochete Improvisada.',
    });

    expect(system.dropEquippedEquipment('belt')).toBe(true);
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getBeltGrid()).toBeNull();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Descartado: Cinto Tático.',
    });

    expect(system.dropEquippedEquipment('armor')).toBe(true);
    expect(system.dropEquippedEquipment('helmet')).toBe(true);
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().helmet).toBeNull();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Descartado: Capacete Tático.',
    });
    expect(dropped).toEqual([]);
  });

  it('raid via comando no bus cmd:dropEquippedEquipment', () => {
    const armor = item('cmd-armor', 'equip_body_armor_basic', 1, {
      durability: 51,
    });
    const { system, bus, dropped } = makeSystem({
      equipment: { armor },
    });

    bus.emit('cmd:dropEquippedEquipment', { slot: 'armor' });

    expect(system.getEquipment().armor).toBeNull();
    expect(dropped).toEqual([armor]);
  });
});

/* -------------------------------------------------------------------------- */
/* f) preservação durability/mods no ciclo dropar -> recolher                  */
/* -------------------------------------------------------------------------- */

describe('P5.6 (f) — tryAddLootInstance preserva durability e mods', () => {
  it('item de mochila preserva durability e mods na coleta', () => {
    const { system } = makeSystem({
      weapons: [null, null],
      activeIndex: 0,
    });
    const dropped = item('loot-pistol', 'weapon_pistol', 1, {
      durability: 44,
      mods: { optic: item('loot-optic', 'mod_optic') },
    });

    expect(system.tryAddLootInstance(dropped)).toEqual({ ok: true });

    const entryStored = system.getBackpack().items.find(
      (gridEntry) => gridEntry.instance.defId === 'weapon_pistol',
    );
    expect(entryStored).toBeDefined();
    expect(entryStored?.instance.durability).toBe(44);
    expect(entryStored?.instance.mods?.optic?.defId).toBe('mod_optic');
  });

  it('item 1×1 com durability vai ao cinto quando não há mochila equipada', () => {
    const { system } = makeSystem({
      weapons: [null, null],
      activeIndex: 0,
      equipment: {
        backpack: null,
        belt: item('eq-belt', 'equip_belt_basic'),
      },
    });

    expect(
      system.tryAddLootInstance(item('loot-tool', 'item_multitool', 1, { durability: 2 })),
    ).toEqual({ ok: true });

    const belt = system.getBeltGrid();
    expect(belt?.items).toHaveLength(1);
    expect(belt?.items[0]?.instance.defId).toBe('item_multitool');
    expect(belt?.items[0]?.instance.durability).toBe(2);
  });

  it('auto-equip de arma em slot livre preserva durability/mods e mantém a arma ativa', () => {
    const { system } = makeSystem({
      weapons: [item('slot-pistol', 'weapon_pistol', 1, { durability: 55 }), null],
      activeIndex: 0,
    });
    const dropped = item('loot-rifle', 'weapon_rifle', 1, {
      durability: 77,
      mods: {
        muzzle: item('loot-rifle-suppressor', 'mod_suppressor'),
        optic: item('loot-rifle-optic', 'mod_optic'),
      },
    });

    expect(system.tryAddLootInstance(dropped)).toEqual({ ok: true });

    // Rifle 4×2 não cabe na Pochete 3×3 ⇒ auto-equip no slot livre (1).
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('slot-pistol');
    expect(system.getWeaponSlots()[1]?.defId).toBe('weapon_rifle');
    expect(system.getWeaponSlots()[1]?.durability).toBe(77);
    expect(system.getWeaponSlots()[1]?.mods?.muzzle?.defId).toBe('mod_suppressor');
    expect(system.getWeaponSlots()[1]?.mods?.optic?.defId).toBe('mod_optic');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(countInGrid(system.getBackpack(), 'weapon_rifle')).toBe(0);
  });

  it('falha é atômica: não altera grade, quantidade nem IDs', () => {
    const { system } = makeSystem({
      weapons: [item('slot-1', 'weapon_pistol'), item('slot-2', 'weapon_pistol')],
      activeIndex: 0,
      backpackItems: filledPouchItems('fail-full'),
    });
    const before = system.getBackpack();
    const revisionBefore = system.getInventoryUiState().revision;

    expect(
      system.tryAddLootInstance(item('fail-medkit', 'item_medkit', 1)),
    ).toEqual({ ok: false, reason: 'no_space' });

    expect(system.getBackpack()).toEqual(before);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
  });
});

describe('P5.6 (f) — LootPickup/LootSystem com droppedInstance', () => {
  it('LootPickup preserva cópia segura, expõe getDroppedInstance/droppedInstance e sincroniza setQuantity', () => {
    const { scene } = createFakeScene();
    const dropped = item('pickup-ammo', 'ammo_9mm', 5, { durability: 1 });
    const pickup = new LootPickup(scene, {
      id: 'pickup-dropped-ammo',
      x: 120,
      y: 432,
      roll: { defId: 'ammo_9mm', quantity: 5 },
      droppedInstance: dropped,
      onCollect: () => undefined,
    });

    expect(pickup.getDroppedInstance()).toEqual(dropped);
    expect(pickup.droppedInstance).toEqual(dropped);
    // Cópia segura: mutar o retorno não afeta o pickup.
    const copy = pickup.getDroppedInstance();
    if (copy) {
      copy.durability = 999;
    }
    expect(pickup.getDroppedInstance()?.durability).toBe(1);

    pickup.setQuantity(3);
    expect(pickup.quantity).toBe(3);
    expect(pickup.getDroppedInstance()?.quantity).toBe(3);
    expect(pickup.droppedInstance?.quantity).toBe(3);

    pickup.setQuantity(1);
    expect(pickup.getDroppedInstance()?.quantity).toBe(1);
    expect(pickup.toRoll()).toEqual({ defId: 'ammo_9mm', quantity: 1 });
  });

  it('LootSystem.collect usa tryAddLootInstance quando há droppedInstance (sem fallback antigo)', () => {
    const { scene } = createFakeScene();
    const { interaction } = createFakeInteraction();
    const toasts: ToastPayload[] = [];
    const tryAddLootInstance = vi.fn(() => ({ ok: true as const }));
    const tryAddLootPartial = vi.fn(() => ({
      absorbed: 0,
      remaining: 1,
      reason: 'no_space' as const,
    }));
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'no_space' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLootInstance,
      tryAddLootPartial,
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = new LootSystem({
      scene,
      inventory: inventoryMock,
      interaction,
      onToast: (payload) => toasts.push(payload),
    });
    lootSystems.push(system);
    const dropped = item('collect-rifle', 'weapon_rifle', 1, {
      durability: 77,
      mods: { optic: item('collect-optic', 'mod_optic') },
    });

    const pickup = system.spawnDroppedInstance(dropped, 500, 432);
    expect(pickup).not.toBeNull();
    if (!pickup) {
      throw new Error('Pickup não criado');
    }

    expect(system.collect(pickup)).toBe(true);
    expect(tryAddLootInstance).toHaveBeenCalledTimes(1);
    expect(tryAddLootInstance).toHaveBeenCalledWith({
      instanceId: 'collect-rifle',
      defId: 'weapon_rifle',
      quantity: 1,
      durability: 77,
      mods: { optic: { instanceId: 'collect-optic', defId: 'mod_optic', quantity: 1 } },
    });
    expect(tryAddLootPartial).not.toHaveBeenCalled();
    expect(tryAddLoot).not.toHaveBeenCalled();
    expect(system.getPickupCount()).toBe(0);
    expect(toasts).toEqual([]);
  });

  it('falha de tryAddLootInstance mantém pickup e quantidade sincronizada com toast', () => {
    const { scene } = createFakeScene();
    const { interaction } = createFakeInteraction();
    const toasts: ToastPayload[] = [];
    const tryAddLootInstance = vi.fn(() => ({
      ok: false as const,
      reason: 'no_space' as const,
    }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLootInstance,
    } as unknown as InventoryPort;
    const system = new LootSystem({
      scene,
      inventory: inventoryMock,
      interaction,
      onToast: (payload) => toasts.push(payload),
    });
    lootSystems.push(system);
    const pickup = system.spawnDroppedInstance(
      item('fail-rifle', 'weapon_rifle', 1, { durability: 50 }),
      500,
      432,
    );
    if (!pickup) {
      throw new Error('Pickup não criado');
    }

    expect(system.collect(pickup)).toBe(false);
    expect(system.getPickupCount()).toBe(1);
    expect(pickup.quantity).toBe(1);
    expect(pickup.getDroppedInstance()?.durability).toBe(50);
    expect(pickup.getDroppedInstance()?.quantity).toBe(1);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Sem espaço na mochila para Rifle de Assalto 7.62 ×1.',
      },
    ]);
  });

  it('fallback parcial mantém pickup no chão e sincroniza quantidade do droppedInstance', () => {
    const { scene } = createFakeScene();
    const { interaction } = createFakeInteraction();
    const toasts: ToastPayload[] = [];
    const tryAddLootPartial = vi
      .fn()
      .mockReturnValueOnce({ absorbed: 3, remaining: 7, reason: 'overweight' })
      .mockReturnValueOnce({ absorbed: 0, remaining: 7, reason: 'overweight' });
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'overweight' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLootPartial,
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = new LootSystem({
      scene,
      inventory: inventoryMock,
      interaction,
      onToast: (payload) => toasts.push(payload),
    });
    lootSystems.push(system);
    const pickup = system.spawnDroppedInstance(
      item('partial-ammo', 'ammo_9mm', 10),
      500,
      432,
    );
    if (!pickup) {
      throw new Error('Pickup não criado');
    }

    expect(system.collect(pickup)).toBe(true);
    expect(tryAddLootPartial).toHaveBeenNthCalledWith(1, 'ammo_9mm', 10);
    expect(tryAddLoot).not.toHaveBeenCalled();
    expect(system.getPickupCount()).toBe(1);
    expect(pickup.quantity).toBe(7);
    expect(pickup.getDroppedInstance()?.quantity).toBe(7);
    expect(toasts).toEqual([]);

    expect(system.collect(pickup)).toBe(false);
    expect(tryAddLootPartial).toHaveBeenNthCalledWith(2, 'ammo_9mm', 7);
    expect(system.getPickupCount()).toBe(1);
    expect(pickup.quantity).toBe(7);
    expect(pickup.getDroppedInstance()?.quantity).toBe(7);
    expect(toasts).toEqual([
      {
        tone: 'warning',
        message: 'Peso máximo atingido — não é possível carregar Munição 9mm.',
      },
    ]);
  });

  it('fallback antigo sem tryAddLootInstance/tryAddLootPartial continua usando tryAddLoot', () => {
    const { scene } = createFakeScene();
    const { interaction } = createFakeInteraction();
    const tryAddLoot = vi.fn(() => ({ ok: false as const, reason: 'overweight' as const }));
    const inventoryMock = {
      addLoot: vi.fn(() => false),
      tryAddLoot,
    } as unknown as InventoryPort;
    const system = new LootSystem({
      scene,
      inventory: inventoryMock,
      interaction,
      onToast: () => undefined,
    });
    lootSystems.push(system);
    const pickup = system.spawnDroppedInstance(
      item('legacy-weapon', 'weapon_pistol', 1, { durability: 20 }),
      500,
      432,
    );
    if (!pickup) {
      throw new Error('Pickup não criado');
    }

    expect(system.collect(pickup)).toBe(false);
    expect(tryAddLoot).toHaveBeenCalledWith('weapon_pistol', 1);
    expect(system.getPickupCount()).toBe(1);
  });

  it('spawnDroppedInstance usa resolveDropPosition, spread determinístico por lote e registra no InteractionSystem', async () => {
    const { scene } = createFakeScene();
    const { interaction, registered, unregistered } = createFakeInteraction();
    const floor: SectorSolid = {
      x: 0,
      y: 432,
      width: 960,
      height: 48,
      tile: 'floor',
    };
    const inventoryMock = {
      addLoot: vi.fn(() => true),
    } as unknown as InventoryPort;
    const system = new LootSystem({
      scene,
      inventory: inventoryMock,
      interaction,
      getSolids: () => [floor],
    });
    lootSystems.push(system);

    const pickups = [1, 2, 3, 4].map((index) => {
      const pickup = system.spawnDroppedInstance(
        item(`spread-${index}`, 'loot_scrap', index),
        500,
        432,
      );
      if (!pickup) {
        throw new Error('Pickup não criado');
      }
      return pickup;
    });

    expect(pickups.map((pickup) => pickup.interactionPoint.x)).toEqual([
      500, 516, 484, 532,
    ]);
    expect(pickups.every((pickup) => pickup.interactionPoint.y === 432)).toBe(true);
    expect(system.getPickupCount()).toBe(4);
    expect(registered.size).toBe(4);
    for (const pickup of pickups) {
      expect(registered.get(pickup.interactionId)).toBe(pickup);
    }
    expect(unregistered).toEqual([]);

    // Fim do lote síncrono: após o microtask, um drop isolado volta ao centro.
    await Promise.resolve();
    const isolated = system.spawnDroppedInstance(
      item('spread-isolated', 'loot_scrap', 1),
      500,
      432,
    );
    expect(isolated?.interactionPoint.x).toBe(500);
    expect(isolated?.interactionPoint.y).toBe(432);
    expect(registered.size).toBe(5);

    // Coleta remove o pickup e desregistra do InteractionSystem.
    if (!isolated) {
      throw new Error('Pickup isolado não criado');
    }
    expect(system.collect(isolated)).toBe(true);
    expect(unregistered).toContain(isolated.interactionId);
    expect(registered.has(isolated.interactionId)).toBe(false);
    expect(system.getPickupCount()).toBe(4);

    // Instâncias inválidas não criam pickup.
    expect(
      system.spawnDroppedInstance(item('zero-qty', 'loot_scrap', 0), 500, 432),
    ).toBeNull();
  });

  it('ciclo real dropar -> recolher preserva mods/durability de arma e equipamento', () => {
    const rifle = item('cycle-rifle', 'weapon_rifle', 1, {
      durability: 77,
      mods: {
        muzzle: item('cycle-suppressor', 'mod_suppressor'),
        optic: item('cycle-optic', 'mod_optic'),
      },
    });
    const armor = item('cycle-armor', 'equip_body_armor_basic', 1, {
      durability: 42,
    });
    const source = makeSystem({
      weapons: [rifle, null],
      activeIndex: 0,
      equipment: { armor },
    });

    expect(source.system.dropEquippedWeapon(0)).toBe(true);
    expect(source.system.dropEquippedEquipment('armor')).toBe(true);
    expect(source.dropped).toHaveLength(2);

    const target = makeSystem({
      weapons: [null, null],
      activeIndex: 0,
    });
    const { scene } = createFakeScene();
    const { interaction } = createFakeInteraction();
    const loot = new LootSystem({
      scene,
      inventory: target.system,
      interaction,
    });
    lootSystems.push(loot);

    const droppedRifle = source.dropped[0];
    const droppedArmor = source.dropped[1];
    if (!droppedRifle || !droppedArmor) {
      throw new Error('Eventos de drop ausentes');
    }
    const weaponPickup = loot.spawnDroppedInstance(droppedRifle, 500, 432);
    const armorPickup = loot.spawnDroppedInstance(droppedArmor, 500, 432);
    if (!weaponPickup || !armorPickup) {
      throw new Error('Pickups do ciclo não criados');
    }

    expect(loot.collect(weaponPickup)).toBe(true);
    const collectedWeapon = target.system.getWeaponSlots()[0];
    expect(collectedWeapon?.defId).toBe('weapon_rifle');
    expect(collectedWeapon?.durability).toBe(77);
    expect(collectedWeapon?.mods?.muzzle?.defId).toBe('mod_suppressor');
    expect(collectedWeapon?.mods?.optic?.defId).toBe('mod_optic');

    expect(loot.collect(armorPickup)).toBe(true);
    // P5.8: slot `armor` vazio ⇒ a armadura coletada é auto-equipada
    // preservando durability, em vez de ir para a mochila.
    const collectedArmor = target.system.getEquipment().armor;
    expect(collectedArmor?.defId).toBe('equip_body_armor_basic');
    expect(collectedArmor?.durability).toBe(42);
    expect(
      target.system
        .getBackpack()
        .items.some(
          (gridEntry) => gridEntry.instance.defId === 'equip_body_armor_basic',
        ),
    ).toBe(false);
    expect(loot.getPickupCount()).toBe(0);
  });
});
