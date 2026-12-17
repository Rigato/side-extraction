/**
 * P5.12 — Descarregar arma + persistência real do carregador.
 *
 * Cobre WP1/WP2: parse/serialize aditivo de `ammoInMagazine`, validação e
 * clamp por capacidade efetiva, `ammoItemIdForType`, `unloadWeapon` (equipada/
 * mochila/stash, raid/Base, parcial por espaço e peso, toasts, bus/dispose),
 * `setWeaponAmmoInMagazine`, preservação em drops/LootSystem/containers/
 * quickStack e devolução atômica do excedente de `mod_extended_mag`.
 */
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Container,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { LootSystem } from '../src/game/systems/LootSystem';
import { SaveSystem, type StorageLike } from '../src/game/systems/SaveSystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { InteractionSystem } from '../src/game/systems/InteractionSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID_BASIC,
  BACKPACK_GRID_POUCH,
  STASH_GRID,
  ammoItemIdForType,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import type { InventoryPort } from '../src/shared/ports';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
  type SaveData,
  type SaveV4,
  type SerializedEquipment,
} from '../src/shared/persistence';
import { planQuickStack } from '../src/shared/quickStack';
import { ammoItemIdForType as ammoItemIdFromWeapons } from '../src/shared/weapons';
import { SAVE_V3_FIXTURE } from './fixtures/etapa3';

const FIXED_NOW = (): Date => new Date('2026-12-17T10:00:00.000Z');
const systems: InventorySystem[] = [];
const containers: Container[] = [];
const lootSystems: LootSystem[] = [];

afterEach(() => {
  for (const loot of lootSystems.splice(0)) {
    loot.destroy();
  }
  for (const container of containers.splice(0)) {
    container.destroy();
  }
  for (const system of systems.splice(0)) {
    system.dispose();
  }
});

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function entry(instance: ItemInstance, x: number, y: number): GridItem {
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
  readonly stashItems?: GridItem[];
  readonly stashSize?: { readonly w: number; readonly h: number };
  readonly backpackItems?: GridItem[];
  readonly backpackSize?: { readonly w: number; readonly h: number };
  readonly beltItems?: GridItem[];
  readonly beltSize?: number;
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: 0 | 1;
  readonly equipment?: Partial<SerializedEquipment>;
}

function makeSave(options: SaveOptions = {}): SaveV4 {
  const base = createDefaultSave({ now: FIXED_NOW });
  const backpackWidth = options.backpackSize?.w ?? BACKPACK_GRID_BASIC.w;
  const backpackHeight = options.backpackSize?.h ?? BACKPACK_GRID_BASIC.h;
  const stashWidth = options.stashSize?.w ?? STASH_GRID.w;
  const stashHeight = options.stashSize?.h ?? STASH_GRID.h;
  return {
    ...base,
    stash: grid(stashWidth, stashHeight, options.stashItems ?? []),
    backpack: grid(backpackWidth, backpackHeight, options.backpackItems ?? []),
    belt: grid(options.beltSize ?? 3, 1, options.beltItems ?? []),
    loadout: {
      weapons: options.weapons ?? [item('eq-pistol', 'weapon_pistol'), null],
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: item('eq-backpack', 'equip_backpack_basic'),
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

function makeSystem(
  options: SaveOptions = {},
  mode: 'base' | 'raid' = 'base',
  sink: SaveSink | null = null,
): Harness {
  const bus = new GameBus();
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  bus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  const system = new InventorySystem({
    bus,
    initialSave: makeSave(options),
    saveSink: sink,
    now: FIXED_NOW,
  });
  systems.push(system);
  if (mode === 'raid') {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, bus, toasts, dropped };
}

function findInGrid(source: InventoryGrid, instanceId: string): GridItem | undefined {
  return source.items.find((gridEntry) => gridEntry.instance.instanceId === instanceId);
}

function countInGrid(source: InventoryGrid, defId: string): number {
  return source.items
    .filter((gridEntry) => gridEntry.instance.defId === defId)
    .reduce((total, gridEntry) => total + gridEntry.instance.quantity, 0);
}

function filledGrid(
  width: number,
  height: number,
  defId: string,
  skip: ReadonlyArray<readonly [number, number]> = [],
  prefix = 'fill',
): GridItem[] {
  const skipped = new Set(skip.map(([x, y]) => `${x}:${y}`));
  const items: GridItem[] = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (skipped.has(`${x}:${y}`)) {
        continue;
      }
      items.push(entry(item(`${prefix}-${defId}-${x}-${y}`, defId), x, y));
    }
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/* WP1 — persistência/parse de ammoInMagazine                                  */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP1 — ammoItemIdForType e persistência aditiva', () => {
  it('ammoItemIdForType mapeia os cinco calibres e é reexportado por weapons.ts', () => {
    const expected = {
      '9mm': 'ammo_9mm',
      '12g': 'ammo_12g',
      '5.56': 'ammo_556',
      '7.62': 'ammo_762',
      '40mm': 'ammo_40mm',
    } as const;
    for (const [ammoType, defId] of Object.entries(expected)) {
      expect(ammoItemIdForType(ammoType as keyof typeof expected)).toBe(defId);
      expect(ammoItemIdFromWeapons(ammoType as keyof typeof expected)).toBe(defId);
    }
  });

  it('save antigo sem ammoInMagazine continua válido e o campo fica ausente (sem chave)', () => {
    const legacyParsed = parseSave(SAVE_V3_FIXTURE);
    expect(legacyParsed.ok).toBe(true);
    if (!legacyParsed.ok) {
      return;
    }
    for (const weapon of legacyParsed.save.loadout.weapons) {
      if (!weapon) {
        continue;
      }
      expect(weapon.ammoInMagazine).toBeUndefined();
      expect(Object.hasOwn(weapon, 'ammoInMagazine')).toBe(false);
    }

    const defaultSave = createDefaultSave({ now: FIXED_NOW });
    expect(defaultSave.loadout.weapons[0]?.ammoInMagazine).toBeUndefined();
    expect(Object.hasOwn(defaultSave.loadout.weapons[0] ?? {}, 'ammoInMagazine')).toBe(false);
    const parsedDefault = parseSave(serializeSave(defaultSave));
    expect(parsedDefault.ok).toBe(true);
    if (!parsedDefault.ok) {
      return;
    }
    expect(parsedDefault.save).toEqual(defaultSave);
    const defaultWeapon = parsedDefault.save.loadout.weapons[0];
    expect(defaultWeapon?.ammoInMagazine).toBeUndefined();
    expect(Object.hasOwn(defaultWeapon ?? {}, 'ammoInMagazine')).toBe(false);
  });

  it('round-trip serialize/parse preserva ammoInMagazine 0 e parcial exatamente', () => {
    const base = createDefaultSave({ now: FIXED_NOW });
    const emptyPistol = {
      ...item('rt-empty-pistol', 'weapon_pistol'),
      ammoInMagazine: 0,
    };
    const partialSmg = {
      ...item('rt-partial-smg', 'weapon_smg'),
      ammoInMagazine: 7,
    };
    const stashPistol = {
      ...item('rt-stash-pistol', 'weapon_pistol'),
      ammoInMagazine: 18,
      mods: {
        magazine: item('rt-mag', 'mod_extended_mag'),
      },
    };
    const save: SaveV4 = {
      ...base,
      stash: grid(STASH_GRID.w, STASH_GRID.h, [entry(stashPistol, 0, 0)]),
      loadout: {
        ...base.loadout,
        weapons: [emptyPistol, partialSmg],
        activeIndex: 1,
      },
    };

    const json = serializeSave(save);
    const raw = JSON.parse(json) as {
      loadout: { weapons: Array<Record<string, unknown> | null> };
    };
    expect(raw.loadout.weapons[0]?.['ammoInMagazine']).toBe(0);
    expect(raw.loadout.weapons[1]?.['ammoInMagazine']).toBe(7);

    const parsed = parseSave(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.save).toEqual(save);
    const [slot0, slot1] = parsed.save.loadout.weapons;
    expect(slot0?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(slot0 ?? {}, 'ammoInMagazine')).toBe(true);
    expect(slot1?.ammoInMagazine).toBe(7);
    expect(parsed.save.stash.items[0]?.instance.ammoInMagazine).toBe(18);
  });

  it('validação rejeita negativo, fracionário, string, null, NaN/Infinity e não-arma', () => {
    const baseRaw = (): Record<string, unknown> => {
      const parsed = JSON.parse(serializeSave(createDefaultSave({ now: FIXED_NOW }))) as Record<
        string,
        unknown
      >;
      return parsed;
    };

    const withWeaponAmmo = (value: unknown): Record<string, unknown> => {
      const raw = baseRaw();
      const loadout = raw['loadout'] as {
        weapons: Array<Record<string, unknown> | null>;
      };
      const weapon = loadout.weapons[0];
      if (!weapon) {
        throw new Error('Arma padrão ausente');
      }
      weapon['ammoInMagazine'] = value;
      return raw;
    };

    for (const invalid of [-1, 1.5, '5', null, Number.NaN, Number.POSITIVE_INFINITY]) {
      const parsed = parseSave(withWeaponAmmo(invalid));
      expect(parsed.ok, String(invalid)).toBe(false);
      if (!parsed.ok) {
        expect(parsed.reason).toContain('ammoInMagazine');
      }
    }

    const rawNonWeapon = baseRaw();
    const stash = rawNonWeapon['stash'] as {
      items: Array<{ instance: Record<string, unknown>; x: number; y: number }>;
    };
    stash.items.push({
      instance: {
        instanceId: 'bad-scrap-ammo',
        defId: 'loot_scrap',
        quantity: 1,
        ammoInMagazine: 0,
      },
      x: 0,
      y: 0,
    });
    const nonWeaponParsed = parseSave(rawNonWeapon);
    expect(nonWeaponParsed.ok).toBe(false);
    if (!nonWeaponParsed.ok) {
      expect(nonWeaponParsed.reason).toContain('ammoInMagazine');
    }
  });

  it('acima da capacidade faz clamp na capacidade base (12) e com mod_extended_mag (18)', () => {
    const rawBase = (withMod: boolean, ammo: number): Record<string, unknown> => {
      const raw = JSON.parse(
        serializeSave(createDefaultSave({ now: FIXED_NOW })),
      ) as Record<string, unknown>;
      const loadout = raw['loadout'] as {
        weapons: Array<Record<string, unknown> | null>;
      };
      const weapon = loadout.weapons[0];
      if (!weapon) {
        throw new Error('Arma padrão ausente');
      }
      weapon['ammoInMagazine'] = ammo;
      if (withMod) {
        weapon['mods'] = {
          magazine: {
            instanceId: 'clamp-extended-mag',
            defId: 'mod_extended_mag',
            quantity: 1,
          },
        };
      }
      return raw;
    };

    const withoutMod = parseSave(rawBase(false, 99));
    expect(withoutMod.ok).toBe(true);
    if (withoutMod.ok) {
      expect(withoutMod.save.loadout.weapons[0]?.ammoInMagazine).toBe(12);
    }

    const withMod = parseSave(rawBase(true, 99));
    expect(withMod.ok).toBe(true);
    if (withMod.ok) {
      expect(withMod.save.loadout.weapons[0]?.ammoInMagazine).toBe(18);
    }

    const partialWithMod = parseSave(rawBase(true, 17));
    expect(partialWithMod.ok).toBe(true);
    if (partialWithMod.ok) {
      expect(partialWithMod.save.loadout.weapons[0]?.ammoInMagazine).toBe(17);
    }
  });

  it('SaveSystem grava e recarrega ammoInMagazine 0 sem coagir para ausente', () => {
    class MemoryStorage implements StorageLike {
      readonly values = new Map<string, string>();

      getItem(key: string): string | null {
        return this.values.get(key) ?? null;
      }
      setItem(key: string, value: string): void {
        this.values.set(key, value);
      }
      removeItem(key: string): void {
        this.values.delete(key);
      }
    }

    const storage = new MemoryStorage();
    const saveSystem = new SaveSystem({
      storage,
      bus: new GameBus(),
      now: FIXED_NOW,
      slot: null,
    });
    const base = createDefaultSave({ now: FIXED_NOW });
    const save: SaveV4 = {
      ...base,
      loadout: {
        ...base.loadout,
        weapons: [
          { ...item('sys-empty-pistol', 'weapon_pistol'), ammoInMagazine: 0 },
          null,
        ],
        activeIndex: 0,
      },
    };

    expect(saveSystem.saveNow(save)).toBe(true);
    const loaded = saveSystem.load();
    expect(loaded.loadout.weapons[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(loaded.loadout.weapons[0] ?? {}, 'ammoInMagazine')).toBe(true);

    // Reload real do InventorySystem a partir do save persistido.
    const reloaded = new InventorySystem({
      bus: new GameBus(),
      initialSave: loaded,
      saveSink: null,
      now: FIXED_NOW,
    });
    systems.push(reloaded);
    expect(reloaded.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(reloaded.getEquippedWeapon()?.ammoInMagazine).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* WP2 — unloadWeapon                                                         */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP2 — unloadWeapon: equipada, mochila, stash, raid/Base', () => {
  it('raid: arma ativa (slot 0) descarrega para a mochila e zera ammoInMagazine', () => {
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 8 },
          null,
        ],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);

    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(system.getWeaponSlots()[0] ?? {}, 'ammoInMagazine')).toBe(true);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(8);
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descarregado: 8× Munição 9mm.',
    });
  });

  it('raid: descarrega arma inativa no slot 1 sem trocar o slot ativo', () => {
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('slot0-pistol', 'weapon_pistol'), ammoInMagazine: 4 },
          { ...item('slot1-smg', 'weapon_smg'), ammoInMagazine: 7 },
        ],
        activeIndex: 0,
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 1 })).toBe(true);

    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(4);
    expect(system.getWeaponSlots()[1]?.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(7);
    expect(toasts.at(-1)?.message).toBe('Descarregado: 7× Munição 9mm.');
  });

  it('raid: mochila cheia usa o cinto como fallback', () => {
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 10 },
          null,
        ],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: filledGrid(3, 3, 'item_keycard'),
        beltItems: [],
        equipment: { belt: item('eq-belt', 'equip_belt_basic') },
      },
      'raid',
    );

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);

    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(system.getBeltGrid() ?? grid(0, 0), 'ammo_9mm')).toBe(10);
    expect(system.getStash().items).toHaveLength(0);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descarregado: 10× Munição 9mm.',
    });
  });

  it('raid: stash indisponível é recusada e a descarga da arma equipada nunca usa a stash', () => {
    const stashPistol = {
      ...item('stash-pistol', 'weapon_pistol'),
      ammoInMagazine: 4,
    };
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 6 },
          null,
        ],
        stashItems: [entry(stashPistol, 0, 0)],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(6);
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(0);

    const stashBefore = system.getStash();
    const failed = system.unloadWeapon({
      source: 'stash',
      instanceId: 'stash-pistol',
    });
    expect(failed).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Stash indisponível durante a incursão.',
    });
    expect(system.getStash()).toEqual(stashBefore);
    expect(findInGrid(system.getStash(), 'stash-pistol')?.instance.ammoInMagazine).toBe(4);
  });

  it('Base: arma na stash descarrega para a própria stash (stash → mochila)', () => {
    const { system, toasts } = makeSystem({
      stashItems: [
        entry(
          { ...item('stash-pistol', 'weapon_pistol'), ammoInMagazine: 6 },
          0,
          0,
        ),
      ],
      backpackSize: BACKPACK_GRID_BASIC,
    });

    expect(
      system.unloadWeapon({ source: 'stash', instanceId: 'stash-pistol' }),
    ).toBe(true);

    expect(findInGrid(system.getStash(), 'stash-pistol')?.instance.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(6);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(toasts.at(-1)?.message).toBe('Descarregado: 6× Munição 9mm.');
  });

  it('Base: arma na stash com stash lotada cai para a mochila', () => {
    const stashCells = filledGrid(
      STASH_GRID.w,
      STASH_GRID.h,
      'item_keycard',
      [
        [0, 0],
        [1, 0],
      ],
      'stash-fill',
    );
    const { system, toasts } = makeSystem({
      stashItems: [
        entry(
          { ...item('stash-pistol', 'weapon_pistol'), ammoInMagazine: 5 },
          0,
          0,
        ),
        ...stashCells,
      ],
      backpackSize: BACKPACK_GRID_BASIC,
    });

    expect(
      system.unloadWeapon({ source: 'stash', instanceId: 'stash-pistol' }),
    ).toBe(true);

    expect(findInGrid(system.getStash(), 'stash-pistol')?.instance.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(5);
    expect(toasts.at(-1)?.message).toBe('Descarregado: 5× Munição 9mm.');
  });

  it('Base: arma equipada usa mochila primeiro e depois stash quando mochila está cheia', () => {
    const fullBag = makeSystem({
      weapons: [
        { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 5 },
        null,
      ],
      backpackSize: BACKPACK_GRID_POUCH,
      backpackItems: filledGrid(3, 3, 'item_keycard'),
    });
    expect(fullBag.system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);
    expect(countInGrid(fullBag.system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(fullBag.system.getStash(), 'ammo_9mm')).toBe(5);
    expect(fullBag.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);

    const emptyBag = makeSystem({
      weapons: [
        { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 5 },
        null,
      ],
      backpackSize: BACKPACK_GRID_BASIC,
    });
    expect(emptyBag.system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);
    expect(countInGrid(emptyBag.system.getBackpack(), 'ammo_9mm')).toBe(5);
    expect(countInGrid(emptyBag.system.getStash(), 'ammo_9mm')).toBe(0);
  });

  it('Base/mochila: arma na mochila descarrega para a própria mochila', () => {
    const { system, toasts } = makeSystem({
      weapons: [null, null],
      backpackSize: BACKPACK_GRID_BASIC,
      backpackItems: [
        entry(
          { ...item('bag-pistol', 'weapon_pistol'), ammoInMagazine: 9 },
          0,
          0,
        ),
      ],
    });

    expect(
      system.unloadWeapon({ source: 'backpack', instanceId: 'bag-pistol' }),
    ).toBe(true);

    const stored = findInGrid(system.getBackpack(), 'bag-pistol');
    expect(stored).toBeDefined();
    expect(stored?.instance.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(9);
    expect(toasts.at(-1)?.message).toBe('Descarregado: 9× Munição 9mm.');
  });

  it('empilhamento maior→menor: completa primeiro a pilha de 110 e depois a de 100', () => {
    const { system } = makeSystem({
      weapons: [
        { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 15 },
        null,
      ],
      backpackSize: BACKPACK_GRID_BASIC,
      backpackItems: [
        entry(item('smaller-stack', 'ammo_9mm', 100), 0, 0),
        entry(item('larger-stack', 'ammo_9mm', 110), 1, 0),
      ],
    });

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);

    const backpack = system.getBackpack();
    expect(backpack.items).toHaveLength(2);
    expect(findInGrid(backpack, 'larger-stack')?.instance.quantity).toBe(120);
    expect(findInGrid(backpack, 'smaller-stack')?.instance.quantity).toBe(105);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
  });

  it('toast de carregador vazio e recusa sem mutar', () => {
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 0 },
          null,
        ],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );
    const before = system.createSaveData();
    const revision = system.getInventoryUiState().revision;

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Carregador já está vazio.',
    });
    expect(system.createSaveData()).toEqual(before);
    expect(system.getInventoryUiState().revision).toBe(revision);
  });
});

/* -------------------------------------------------------------------------- */
/* WP2 — descarga parcial segura por espaço e por peso                        */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP2 — descarga parcial segura (espaço e peso)', () => {
  it('parcial por espaço: grade cheia com pilha 115/120 só aceita 5 e mantém 15 no carregador', () => {
    const pouchItems: GridItem[] = [
      entry(item('bag-9mm', 'ammo_9mm', 115), 0, 0),
    ];
    let index = 0;
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        if (x === 0 && y === 0) {
          continue;
        }
        pouchItems.push(entry(item(`bag-key-${index}`, 'item_keycard'), x, y));
        index += 1;
      }
    }
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 20 },
          null,
        ],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: pouchItems,
      },
      'raid',
    );
    const before = system.getBackpack();

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);

    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(15);
    expect(findInGrid(system.getBackpack(), 'bag-9mm')?.instance.quantity).toBe(120);
    expect(system.getBackpack().items).toHaveLength(before.items.length);
    expect(countInGrid(system.getBeltGrid() ?? grid(0, 0), 'ammo_9mm')).toBe(0);
    expect(asConservedAmmo(system, 15)).toBe(20 + 115);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descarregado: 5× Munição 9mm (restam 15 no carregador).',
    });
  });

  it('parcial por peso: headroom de 0,05 kg só aceita 3 balas (0,015 kg cada)', () => {
    // Peso equipado: SMG 2,6 + Shotgun 4,4 + armadura tática 5,0 + capacete
    // 1,2 + pochete 0,25 = 13,45. Mochila: 6 pilhas de sucata ×3 = 8,1.
    // Total 21,55; teto 18 × 1,2 = 21,6 ⇒ headroom 0,05 ⇒ 3 × 0,015.
    const scraps: GridItem[] = [];
    for (let index = 0; index < 6; index += 1) {
      scraps.push(
        entry(
          item(`weight-scrap-${index}`, 'loot_scrap', 3),
          index % 3,
          Math.floor(index / 3),
        ),
      );
    }
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 20 },
          item('slot1-shotgun', 'weapon_shotgun'),
        ],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: scraps,
        equipment: {
          armor: item('eq-armor-tactical', 'equip_body_armor_tactical'),
          helmet: item('eq-helmet-tactical', 'equip_helmet_tactical'),
          backpack: item('eq-pouch', 'equip_backpack_pouch'),
        },
      },
      'raid',
    );
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(21.6, 6);
    expect(system.getCarriedWeightKg()).toBeCloseTo(21.55, 6);

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(true);

    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(17);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(3);
    expect(system.getCarriedWeightKg()).toBeLessThanOrEqual(
      system.getMaxCarryLimitKg() + 1e-9,
    );
    expect(asConservedAmmo(system, 17)).toBe(20);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descarregado: 3× Munição 9mm (restam 17 no carregador).',
    });
  });

  it('0 cabe (mochila cheia sem pilha): recusa atômica, sem mutar grades/IDs/ammo', () => {
    const { system, toasts } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 20 },
          null,
        ],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: filledGrid(3, 3, 'item_keycard'),
      },
      'raid',
    );
    const saveBefore = system.createSaveData();
    const revisionBefore = system.getInventoryUiState().revision;
    const backpackBefore = system.getBackpack();

    expect(system.unloadWeapon({ source: 'weaponSlot', slot: 0 })).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço ou peso para descarregar a munição.',
    });
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(20);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.createSaveData()).toEqual(saveBefore);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
  });
});

/** Soma balas no carregador da arma ativa + grades de munição 9mm. */
function asConservedAmmo(system: InventorySystem, activeAmmo: number): number {
  return (
    activeAmmo +
    countInGrid(system.getBackpack(), 'ammo_9mm') +
    countInGrid(system.getStash(), 'ammo_9mm') +
    (system.getBeltGrid() ? countInGrid(system.getBeltGrid() as InventoryGrid, 'ammo_9mm') : 0)
  );
}

/* -------------------------------------------------------------------------- */
/* WP2 — bus cmd:unloadWeapon, dispose e setWeaponAmmoInMagazine              */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP2 — evento cmd:unloadWeapon e setWeaponAmmoInMagazine', () => {
  it('emite via bus cmd:unloadWeapon e remove o listener no dispose', () => {
    const { system, bus } = makeSystem(
      {
        weapons: [
          { ...item('eq-smg', 'weapon_smg'), ammoInMagazine: 4 },
          null,
        ],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );

    bus.emit('cmd:unloadWeapon', { source: 'weaponSlot', slot: 0 });
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(4);

    expect(system.setWeaponAmmoInMagazine('eq-smg', 3)).toBe(true);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(3);
    system.dispose();
    bus.emit('cmd:unloadWeapon', { source: 'weaponSlot', slot: 0 });
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(3);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(4);
  });

  it('setWeaponAmmoInMagazine faz floor/clamp [0, capacidade efetiva] e persiste só em mudança', () => {
    const schedule = vi.fn();
    const reset = vi.fn();
    const { system } = makeSystem(
      {
        weapons: [
          {
            ...item('eq-pistol', 'weapon_pistol'),
            ammoInMagazine: 5,
            mods: { magazine: item('mod-mag', 'mod_extended_mag') },
          },
          null,
        ],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'base',
      { schedule, reset },
    );
    const weaponId = 'eq-pistol';

    expect(system.setWeaponAmmoInMagazine(weaponId, 99)).toBe(true);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(18);
    expect(schedule).toHaveBeenCalledTimes(1);

    // Mesmo clamp/valor não agenda novo save.
    expect(system.setWeaponAmmoInMagazine(weaponId, 18.9)).toBe(true);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(18);
    expect(schedule).toHaveBeenCalledTimes(1);

    expect(system.setWeaponAmmoInMagazine(weaponId, -3)).toBe(true);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(system.getWeaponSlots()[0] ?? {}, 'ammoInMagazine')).toBe(true);
    expect(schedule).toHaveBeenCalledTimes(2);

    expect(system.setWeaponAmmoInMagazine(weaponId, 7.8)).toBe(true);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(7);
    expect(system.getInventoryUiState().loadout.weapon?.ammoInMagazine).toBe(7);
    expect(schedule).toHaveBeenCalledTimes(3);

    expect(system.setWeaponAmmoInMagazine(weaponId, Number.NaN)).toBe(false);
    expect(system.setWeaponAmmoInMagazine('missing-id', 3)).toBe(false);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(7);
    expect(schedule).toHaveBeenCalledTimes(3);
  });
});

/* -------------------------------------------------------------------------- */
/* WP2 — anti-exploit: drops, LootSystem, containers, quickStack              */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP2 — ammoInMagazine preservado em drops/coleta/containers/quickStack', () => {
  it('dropEquippedWeapon na raid emite 0 e parcial preservados em inventory:itemDropped', () => {
    const { system, dropped } = makeSystem(
      {
        weapons: [
          { ...item('drop-empty-pistol', 'weapon_pistol'), ammoInMagazine: 0 },
          { ...item('drop-partial-smg', 'weapon_smg'), ammoInMagazine: 7 },
        ],
        activeIndex: 0,
      },
      'raid',
    );

    expect(system.dropEquippedWeapon(0)).toBe(true);
    expect(system.dropEquippedWeapon(1)).toBe(true);

    expect(dropped).toHaveLength(2);
    expect(dropped[0]?.instanceId).toBe('drop-empty-pistol');
    expect(dropped[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(dropped[0] ?? {}, 'ammoInMagazine')).toBe(true);
    expect(dropped[1]?.instanceId).toBe('drop-partial-smg');
    expect(dropped[1]?.ammoInMagazine).toBe(7);
  });

  it('LootPickup/LootSystem.collect preservam ammoInMagazine 0 no chão e na coleta', () => {
    const { scene } = createFakeScene();
    const interaction = {
      register: () => undefined,
      unregister: () => undefined,
    } as unknown as InteractionSystem;
    const { system } = makeSystem(
      {
        weapons: [null, null],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );
    const loot = new LootSystem({
      scene,
      inventory: system as unknown as InventoryPort,
      interaction,
      getSolids: () => [],
    });
    lootSystems.push(loot);

    const droppedWeapon = {
      ...item('floor-empty-pistol', 'weapon_pistol'),
      ammoInMagazine: 0,
    };
    const pickup = loot.spawnDroppedInstance(droppedWeapon, 500, 432);
    expect(pickup).not.toBeNull();
    if (!pickup) {
      return;
    }

    const floorCopy = pickup.getDroppedInstance();
    expect(floorCopy?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(floorCopy ?? {}, 'ammoInMagazine')).toBe(true);

    expect(loot.collect(pickup)).toBe(true);
    expect(loot.getPickupCount()).toBe(0);
    const stored = system
      .getBackpack()
      .items.find((gridEntry) => gridEntry.instance.defId === 'weapon_pistol');
    expect(stored?.instance.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(stored?.instance ?? {}, 'ammoInMagazine')).toBe(true);
  });

  it('tryAddLootInstance preserva 0 na mochila e no auto-equip', () => {
    const { system } = makeSystem(
      { weapons: [null, null], backpackSize: BACKPACK_GRID_BASIC },
      'raid',
    );
    expect(
      system.tryAddLootInstance({
        ...item('loot-empty-pistol', 'weapon_pistol'),
        ammoInMagazine: 0,
      }),
    ).toEqual({ ok: true });
    const stored = system
      .getBackpack()
      .items.find((gridEntry) => gridEntry.instance.defId === 'weapon_pistol');
    expect(stored?.instance.ammoInMagazine).toBe(0);

    const fullPouch = makeSystem(
      {
        weapons: [null, null],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: filledGrid(3, 3, 'item_keycard'),
      },
      'raid',
    );
    expect(
      fullPouch.system.tryAddLootInstance({
        ...item('auto-equip-empty-rifle', 'weapon_rifle'),
        ammoInMagazine: 0,
      }),
    ).toEqual({ ok: true });
    const equipped = fullPouch.system.getWeaponSlots()[0];
    expect(equipped?.defId).toBe('weapon_rifle');
    expect(equipped?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(equipped ?? {}, 'ammoInMagazine')).toBe(true);
  });

  it('Container preserva ammoInMagazine 0 em moveContainerItem, equipFromContainer e unequipToContainer', () => {
    const system = new InventorySystem({
      bus: new GameBus(),
      initialSave: makeSave({
        weapons: [null, null],
        backpackSize: BACKPACK_GRID_BASIC,
      }),
      saveSink: null,
      now: FIXED_NOW,
    });
    systems.push(system);

    const definition: ContainerDefinition = {
      id: 'p512-crate',
      title: 'Caixa P5.12',
      x: 0,
      y: 0,
      seed: 512,
      tableId: 'common_crate',
      grid: { w: 8, h: 4 },
    };
    const container = new Container(definition, { inventory: system });
    containers.push(container);
    container.loot.replaceContent(
      grid(8, 4, [
        entry(
          { ...item('box-empty-pistol', 'weapon_pistol'), ammoInMagazine: 0 },
          0,
          0,
        ),
      ]),
    );
    expect(container.open()).toBe(true);

    expect(container.moveContainerItem('toBackpack', 'box-empty-pistol')).toEqual({
      ok: true,
    });
    const inBag = findInGrid(system.getBackpack(), 'box-empty-pistol');
    expect(inBag?.instance.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(inBag?.instance ?? {}, 'ammoInMagazine')).toBe(true);

    expect(container.moveContainerItem('toContainer', 'box-empty-pistol')).toEqual({
      ok: true,
    });
    const inBox = findInGrid(container.loot.gridSnapshot(), 'box-empty-pistol');
    expect(inBox?.instance.ammoInMagazine).toBe(0);

    const equipResult = system.equipFromContainer(
      container.loot.gridSnapshot(),
      'box-empty-pistol',
      { weaponSlot: 0 },
    );
    expect(equipResult.ok).toBe(true);
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('box-empty-pistol');
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(system.getWeaponSlots()[0] ?? {}, 'ammoInMagazine')).toBe(true);

    const unequipResult = system.unequipToContainer(
      grid(8, 4, []),
      { kind: 'weapon', slot: 0 },
    );
    expect(unequipResult.ok).toBe(true);
    if (unequipResult.ok) {
      const backInBox = findInGrid(unequipResult.grid, 'box-empty-pistol');
      expect(backInBox?.instance.ammoInMagazine).toBe(0);
      expect(Object.hasOwn(backInBox?.instance ?? {}, 'ammoInMagazine')).toBe(true);
    }
  });

  it('planQuickStack e InventorySystem.quickStack preservam ammoInMagazine 0 ao mover à stash', () => {
    const stashWeapon = {
      ...item('stash-pistol', 'weapon_pistol'),
      ammoInMagazine: 5,
    };
    const backpackWeapon = {
      ...item('bag-empty-pistol', 'weapon_pistol'),
      ammoInMagazine: 0,
    };
    const plan = planQuickStack(
      grid(6, 2, [entry(stashWeapon, 0, 0)]),
      grid(6, 2, [entry(backpackWeapon, 0, 0)]),
    );
    expect(plan.changed).toBe(true);
    expect(plan.backpack.items).toHaveLength(0);
    const moved = findInGrid(plan.stash, 'bag-empty-pistol');
    expect(moved?.instance.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(moved?.instance ?? {}, 'ammoInMagazine')).toBe(true);

    const { system } = makeSystem({
      stashItems: [entry(stashWeapon, 0, 0)],
      backpackSize: BACKPACK_GRID_BASIC,
      backpackItems: [entry(backpackWeapon, 0, 0)],
      weapons: [null, null],
    });
    expect(system.quickStack()).toBe(true);
    const movedIntegrated = findInGrid(system.getStash(), 'bag-empty-pistol');
    expect(movedIntegrated?.instance.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(movedIntegrated?.instance ?? {}, 'ammoInMagazine')).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* WP2 — detachMod/dropMod: excedente de mod_extended_mag devolvido           */
/* -------------------------------------------------------------------------- */

describe('P5.12 WP2 — mod_extended_mag: excedente devolvido ao desacoplar', () => {
  function extendedPistol(ammo: number, id = 'pistol-ext'): ItemInstance {
    return {
      ...item(id, 'weapon_pistol'),
      ammoInMagazine: ammo,
      mods: { magazine: item(`${id}-mag`, 'mod_extended_mag') },
    };
  }

  it('detachMod legado (pistola 12/18): devolve 6 balas à mochila e define ammo 12', () => {
    const { system } = makeSystem({
      weapons: [extendedPistol(18), null],
      backpackSize: BACKPACK_GRID_BASIC,
    });

    expect(system.detachMod('magazine')).toBe(true);

    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(12);
    expect(weapon?.mods?.magazine).toBeUndefined();
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(6);
    expect(
      system.getBackpack().items.some(
        (gridEntry) => gridEntry.instance.defId === 'mod_extended_mag',
      ),
    ).toBe(true);
    expect((weapon?.ammoInMagazine ?? 0) + countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(18);
  });

  it('detachMod com destino explícito (stash): mod vai para a stash e 6 balas para a mochila', () => {
    const { system } = makeSystem({
      weapons: [extendedPistol(18), null],
      backpackSize: BACKPACK_GRID_BASIC,
    });

    expect(system.detachMod('magazine', 0, 'stash')).toBe(true);

    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(12);
    expect(weapon?.mods?.magazine).toBeUndefined();
    expect(
      findInGrid(system.getStash(), 'pistol-ext-mag')?.instance.defId,
    ).toBe('mod_extended_mag');
    expect(countInGrid(system.getStash(), 'ammo_9mm')).toBe(0);
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(6);
  });

  it('detachMod sem excedente mantém comportamento antigo (ammo não muda)', () => {
    const { system } = makeSystem({
      weapons: [extendedPistol(10), null],
      backpackSize: BACKPACK_GRID_BASIC,
    });

    expect(system.detachMod('magazine')).toBe(true);

    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(10);
    expect(weapon?.mods?.magazine).toBeUndefined();
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(0);
    expect(
      system.getBackpack().items.filter(
        (gridEntry) => gridEntry.instance.defId === 'mod_extended_mag',
      ),
    ).toHaveLength(1);
  });

  it('detachMod legado sem espaço/peso recusa atomicamente (mod/ammo/grades/IDs intactos)', () => {
    // 8 cartões deixam 1 célula livre: o mod cabe, mas o excedente não.
    const { system, toasts } = makeSystem(
      {
        weapons: [extendedPistol(18), null],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: filledGrid(3, 3, 'item_keycard', [[0, 0]]),
      },
      'raid',
    );
    const saveBefore = system.createSaveData();
    const revisionBefore = system.getInventoryUiState().revision;
    const backpackBefore = system.getBackpack();

    expect(system.detachMod('magazine')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço ou peso para devolver o excedente de munição (6× Munição 9mm).',
    });
    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(18);
    expect(weapon?.mods?.magazine?.defId).toBe('mod_extended_mag');
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.createSaveData()).toEqual(saveBefore);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
  });

  it('detachMod com destino explícito que cabe o mod mas não o excedente recusa atomicamente', () => {
    const fullBag = filledGrid(3, 3, 'item_keycard', [], 'bag-fill');
    const nearFullStash = filledGrid(
      STASH_GRID.w,
      STASH_GRID.h,
      'item_keycard',
      [[0, 0]],
      'stash-fill',
    );
    const { system, toasts } = makeSystem({
      weapons: [extendedPistol(18), null],
      backpackSize: BACKPACK_GRID_POUCH,
      backpackItems: fullBag,
      stashItems: nearFullStash,
    });
    const saveBefore = system.createSaveData();
    const stashBefore = system.getStash();
    const backpackBefore = system.getBackpack();
    const revisionBefore = system.getInventoryUiState().revision;

    expect(system.detachMod('magazine', 0, 'stash', 0, 0)).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço ou peso para devolver o excedente de munição (6× Munição 9mm).',
    });
    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(18);
    expect(weapon?.mods?.magazine?.defId).toBe('mod_extended_mag');
    expect(system.getStash()).toEqual(stashBefore);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.createSaveData()).toEqual(saveBefore);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
  });

  it('dropMod na raid devolve o excedente à mochila e larga o mod no chão', () => {
    const { system, dropped, toasts } = makeSystem(
      {
        weapons: [extendedPistol(18), null],
        backpackSize: BACKPACK_GRID_BASIC,
      },
      'raid',
    );

    expect(system.dropMod('magazine')).toBe(true);

    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(12);
    expect(weapon?.mods?.magazine).toBeUndefined();
    expect(countInGrid(system.getBackpack(), 'ammo_9mm')).toBe(6);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]?.defId).toBe('mod_extended_mag');
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mod largado no chão: Carregador estendido.',
    });
  });

  it('dropMod sem espaço/peso recusa atomicamente e não emite drop', () => {
    const { system, dropped, toasts } = makeSystem(
      {
        weapons: [extendedPistol(18), null],
        backpackSize: BACKPACK_GRID_POUCH,
        backpackItems: filledGrid(3, 3, 'item_keycard'),
      },
      'raid',
    );
    const saveBefore = system.createSaveData();
    const backpackBefore = system.getBackpack();
    const revisionBefore = system.getInventoryUiState().revision;

    expect(system.dropMod('magazine')).toBe(false);

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message: 'Sem espaço ou peso para devolver o excedente de munição (6× Munição 9mm).',
    });
    expect(dropped).toEqual([]);
    const weapon = system.getWeaponSlots()[0];
    expect(weapon?.ammoInMagazine).toBe(18);
    expect(weapon?.mods?.magazine?.defId).toBe('mod_extended_mag');
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.createSaveData()).toEqual(saveBefore);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore);
  });
});

/* -------------------------------------------------------------------------- */
/* Fake scene mínima para LootPickup/LootSystem                                */
/* -------------------------------------------------------------------------- */

function createFakeScene(): { scene: Phaser.Scene } {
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
      container: () => {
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
      text: () => {
        const fakeText = {
          text: '',
          visible: true,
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
        return fakeText;
      },
    },
    textures: { exists: () => false },
  };

  return { scene: scene as unknown as Phaser.Scene };
}

