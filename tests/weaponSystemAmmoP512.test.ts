/**
 * P5.12 WP2 — sincronização `WeaponSystem` ↔ `ItemInstance.ammoInMagazine`.
 *
 * Usa mock mínimo de Phaser (o ambiente node não carrega Canvas) e um
 * `InventorySystem` real como `InventoryPort`, com cena/player/sons falsos.
 * Cobre createRuntime persistido, escrita após tiro (inclusive 0), recarga
 * concluída vs rollback, reconciliação externa (unload/setWeaponAmmoInMagazine)
 * cancelando recarga e o `lastPersistedAmmo` diante de porta espiã.
 */
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';

const phaserState = vi.hoisted(() => ({ reloadJustDown: false }));

vi.mock('phaser', () => ({
  default: {
    Input: {
      Keyboard: {
        KeyCodes: { R: 82 },
        JustDown: () => {
          if (phaserState.reloadJustDown) {
            phaserState.reloadJustDown = false;
            return true;
          }
          return false;
        },
      },
    },
  },
}));

import type { Player } from '../src/game/entities/Player';
import type { NoiseSystem } from '../src/game/systems/NoiseSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { WeaponSystem } from '../src/game/systems/WeaponSystem';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID_BASIC,
  STASH_GRID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import type {
  InventoryPort,
  ProjectileSpawnOptions,
  ProjectileSpawner,
  UiModePort,
} from '../src/shared/ports';
import {
  createDefaultSave,
  type SaveV4,
} from '../src/shared/persistence';

const FIXED_NOW = (): Date => new Date('2026-12-17T10:00:00.000Z');
const weaponSystems: WeaponSystem[] = [];
const inventories: InventorySystem[] = [];
const buses: GameBus[] = [];

afterEach(() => {
  for (const weaponSystem of weaponSystems.splice(0)) {
    weaponSystem.destroy();
  }
  for (const inventory of inventories.splice(0)) {
    inventory.dispose();
  }
  for (const bus of buses.splice(0)) {
    bus.clear();
  }
  phaserState.reloadJustDown = false;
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
  readonly weapon: ItemInstance | null;
  readonly backpackItems?: GridItem[];
}

function makeSave(options: SaveOptions): SaveV4 {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h, []),
    backpack: grid(
      BACKPACK_GRID_BASIC.w,
      BACKPACK_GRID_BASIC.h,
      options.backpackItems ?? [],
    ),
    belt: grid(3, 1, []),
    loadout: {
      weapons: [options.weapon, null],
      activeIndex: 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: item('eq-backpack', 'equip_backpack_basic'),
      },
    },
  };
}

interface Harness {
  readonly system: InventorySystem;
  readonly weaponSystem: WeaponSystem;
  readonly spawns: ProjectileSpawnOptions[];
  readonly writes: Array<{ instanceId: string; ammo: number }>;
  readonly shake: ReturnType<typeof vi.fn>;
  readonly setNow: (value: number) => void;
  readonly setPointerDown: (value: boolean) => void;
  readonly setUiActive: (value: boolean) => void;
}

interface HarnessOptions {
  readonly save: SaveV4;
  readonly now?: number;
  /**
   * Porta opcional: recebe o InventorySystem real e devolve o port consumido
   * pelo WeaponSystem (permite simular falha de consumeAmmo/espião).
   */
  readonly port?: (
    system: InventorySystem,
  ) => InventoryPort & {
    setWeaponAmmoInMagazine?: (instanceId: string, ammo: number) => boolean;
  };
}

function createHarness(options: HarnessOptions): Harness {
  let now = options.now ?? 1000;
  let pointerDown = false;
  let uiActive = true;

  const bus = new GameBus();
  buses.push(bus);
  const system = new InventorySystem({
    bus,
    initialSave: options.save,
    saveSink: null,
    now: FIXED_NOW,
  });
  inventories.push(system);

  const shake = vi.fn();
  const scene = {
    time: {
      get now() {
        return now;
      },
      set now(value: number) {
        now = value;
      },
    },
    input: {
      keyboard: {
        addKey: () => ({ keyCode: 82 }),
        removeKey: () => undefined,
      },
      on: () => undefined,
      off: () => undefined,
      activePointer: {
        leftButtonDown: () => pointerDown,
      },
    },
    cameras: { main: { shake } },
  } as unknown as Phaser.Scene;

  const player = {
    aimAngle: 0,
    rig: {
      setWeaponVisual: vi.fn(),
      setWeaponMods: vi.fn(),
      getMuzzleWorldPoint: () => ({ x: 120, y: 80 }),
      flashMuzzle: vi.fn(),
    },
  } as unknown as Player;

  const spawns: ProjectileSpawnOptions[] = [];
  const spawner: ProjectileSpawner = {
    spawn: (spawnOptions) => {
      spawns.push(spawnOptions);
    },
  };
  const uiModePort: UiModePort = {
    isGameplayActive: () => uiActive,
  };
  const noiseSystem = { emitShot: vi.fn() } as unknown as NoiseSystem;

  const writes: Array<{ instanceId: string; ammo: number }> = [];
  let port: InventoryPort;
  if (options.port) {
    port = options.port(system);
  } else {
    port = {
      countAmmo: (type) => system.countAmmo(type),
      consumeAmmo: (type, amount) => system.consumeAmmo(type, amount),
      addLoot: (defId, quantity) => system.addLoot(defId, quantity),
      getEquippedWeapon: () => system.getEquippedWeapon(),
      getAttachedMods: () => system.getAttachedMods(),
      getWeaponSlots: () => system.getWeaponSlots(),
      getActiveWeaponSlot: () => system.getActiveWeaponSlot(),
      setWeaponAmmoInMagazine: (instanceId, ammo) => {
        writes.push({ instanceId, ammo });
        return system.setWeaponAmmoInMagazine(instanceId, ammo);
      },
    } as InventoryPort & {
      setWeaponAmmoInMagazine: (instanceId: string, ammo: number) => boolean;
    };
  }

  const weaponSystem = new WeaponSystem(
    scene,
    player,
    port,
    spawner,
    uiModePort,
    noiseSystem,
  );
  weaponSystems.push(weaponSystem);

  return {
    system,
    weaponSystem,
    spawns,
    writes,
    shake,
    setNow: (value: number) => {
      now = value;
    },
    setPointerDown: (value: boolean) => {
      pointerDown = value;
    },
    setUiActive: (value: boolean) => {
      uiActive = value;
    },
  };
}

function smg(ammoInMagazine?: number): ItemInstance {
  return ammoInMagazine === undefined
    ? item('eq-smg', 'weapon_smg')
    : { ...item('eq-smg', 'weapon_smg'), ammoInMagazine };
}

/* -------------------------------------------------------------------------- */
/* createRuntime e HUD                                                        */
/* -------------------------------------------------------------------------- */

describe('P5.12 WeaponSystem — createRuntime/buildSlotHud usam ammoInMagazine persistido', () => {
  it('inicia com 0/parcial/ausente e faz clamp na capacidade sem abastecer', () => {
    const cases: ReadonlyArray<{
      readonly label: string;
      readonly weapon: ItemInstance;
      readonly expectedAmmo: number;
      readonly expectedCapacity: number;
    }> = [
      { label: 'zerado', weapon: smg(0), expectedAmmo: 0, expectedCapacity: 28 },
      { label: 'parcial', weapon: smg(7), expectedAmmo: 7, expectedCapacity: 28 },
      { label: 'ausente (cheio)', weapon: smg(), expectedAmmo: 28, expectedCapacity: 28 },
      { label: 'acima da capacidade', weapon: smg(99), expectedAmmo: 28, expectedCapacity: 28 },
    ];

    for (const testCase of cases) {
      const harness = createHarness({ save: makeSave({ weapon: testCase.weapon }) });
      const beforeSync = harness.weaponSystem.getHudState();
      expect(beforeSync?.ammoInMagazine, testCase.label).toBe(testCase.expectedAmmo);
      expect(beforeSync?.magazineSize, testCase.label).toBe(testCase.expectedCapacity);

      harness.setPointerDown(false);
      harness.weaponSystem.update(16);
      const afterSync = harness.weaponSystem.getHudState();
      expect(afterSync?.ammoInMagazine, testCase.label).toBe(testCase.expectedAmmo);
      expect(afterSync?.magazineSize, testCase.label).toBe(testCase.expectedCapacity);
      expect(harness.spawns, testCase.label).toHaveLength(0);
    }
  });

  it('capacidade efetiva com mod_extended_mag preserva 18 e clampeia a base sem mod em 12', () => {
    const withMod = createHarness({
      save: makeSave({
        weapon: {
          ...item('eq-pistol', 'weapon_pistol'),
          ammoInMagazine: 18,
          mods: { magazine: item('mod-mag', 'mod_extended_mag') },
        },
      }),
    });
    withMod.weaponSystem.update(16);
    expect(withMod.weaponSystem.getHudState()?.magazineSize).toBe(18);
    expect(withMod.weaponSystem.getHudState()?.ammoInMagazine).toBe(18);

    const withoutMod = createHarness({
      save: makeSave({
        weapon: { ...item('eq-pistol', 'weapon_pistol'), ammoInMagazine: 18 },
      }),
    });
    withoutMod.weaponSystem.update(16);
    expect(withoutMod.weaponSystem.getHudState()?.magazineSize).toBe(12);
    expect(withoutMod.weaponSystem.getHudState()?.ammoInMagazine).toBe(12);
  });
});

/* -------------------------------------------------------------------------- */
/* Tiro e recarga                                                             */
/* -------------------------------------------------------------------------- */

describe('P5.12 WeaponSystem — escrita após tiro e recarga/rollback', () => {
  it('cada tiro decrementa runtime e grava na instância até chegar a 0 sem duplicar', () => {
    const harness = createHarness({ save: makeSave({ weapon: smg(2) }) });
    harness.setPointerDown(true);

    harness.setNow(1000);
    harness.weaponSystem.update(16);
    expect(harness.spawns).toHaveLength(1);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(1);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(1);

    harness.setNow(1200);
    harness.weaponSystem.update(16);
    expect(harness.spawns).toHaveLength(2);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(Object.hasOwn(harness.system.getWeaponSlots()[0] ?? {}, 'ammoInMagazine')).toBe(
      true,
    );
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(0);

    // Continua pressionado além da cadência: sem munição, não dispara nem
    // reabastece o runtime/instância.
    harness.setNow(2200);
    harness.weaponSystem.update(16);
    harness.setNow(3400);
    harness.weaponSystem.update(16);
    expect(harness.spawns).toHaveLength(2);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(0);
  });

  it('recarga concluída consome reserva e grava o carregador final na instância', () => {
    const harness = createHarness({
      save: makeSave({
        weapon: smg(2),
        backpackItems: [entry(item('reserve-9mm', 'ammo_9mm', 10), 0, 0)],
      }),
    });
    harness.setPointerDown(false);
    harness.weaponSystem.update(16);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(2);

    harness.setNow(1000);
    phaserState.reloadJustDown = true;
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.isReloading()).toBe(true);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(2);
    expect(harness.system.countAmmo('9mm')).toBe(10);

    // SMG reloadMs = 1600: ao cruzar o deadline completa a recarga (2 + 10 = 12).
    harness.setNow(2600);
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.isReloading()).toBe(false);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(12);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(12);
    expect(harness.system.countAmmo('9mm')).toBe(0);
  });

  it('rollback de recarga quando consumeAmmo falha não grava ammoInMagazine', () => {
    const writes: number[] = [];
    const harness = createHarness({
      save: makeSave({
        weapon: smg(2),
        backpackItems: [entry(item('reserve-9mm', 'ammo_9mm', 10), 0, 0)],
      }),
      port: (system) => ({
        countAmmo: (type) => system.countAmmo(type),
        consumeAmmo: () => false,
        addLoot: () => false,
        getEquippedWeapon: () => system.getEquippedWeapon(),
        getAttachedMods: () => system.getAttachedMods(),
        getWeaponSlots: () => system.getWeaponSlots(),
        getActiveWeaponSlot: () => system.getActiveWeaponSlot(),
        setWeaponAmmoInMagazine: (_instanceId, ammo) => {
          writes.push(ammo);
          return true;
        },
      }),
    });
    harness.setPointerDown(false);
    harness.weaponSystem.update(16);

    harness.setNow(1000);
    phaserState.reloadJustDown = true;
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.isReloading()).toBe(true);

    harness.setNow(2600);
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.isReloading()).toBe(false);
    expect(writes).toEqual([]);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(2);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(2);
    expect(harness.system.countAmmo('9mm')).toBe(10);
  });
});

/* -------------------------------------------------------------------------- */
/* Reconciliação externa e porta espiã                                        */
/* -------------------------------------------------------------------------- */

describe('P5.12 WeaponSystem — reconciliação externa e cancelamento de recarga', () => {
  it('unloadWeapon externo + refreshEquipment zera runtime, cancela recarga e não duplica munição', () => {
    const harness = createHarness({
      save: makeSave({
        weapon: smg(10),
        backpackItems: [entry(item('reserve-9mm', 'ammo_9mm', 50), 0, 0)],
      }),
    });
    harness.setPointerDown(false);
    harness.setNow(1000);
    harness.weaponSystem.update(16);

    phaserState.reloadJustDown = true;
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.isReloading()).toBe(true);

    expect(
      harness.system.unloadWeapon({ source: 'weaponSlot', slot: 0 }),
    ).toBe(true);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(harness.system.countAmmo('9mm')).toBe(60);

    harness.weaponSystem.refreshEquipment();
    expect(harness.weaponSystem.isReloading()).toBe(false);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(0);

    // Avançar além do deadline da recarga não completa recarga nem consome reserva.
    harness.setNow(3200);
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(0);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(harness.system.countAmmo('9mm')).toBe(60);

    // Tiro subsequente com carregador vazio não dispara nem restaura munição.
    harness.setPointerDown(true);
    harness.setNow(3600);
    harness.weaponSystem.update(16);
    expect(harness.spawns).toHaveLength(0);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
  });

  it('setWeaponAmmoInMagazine externo é reconciliado no update e o tiro seguinte é consistente', () => {
    const harness = createHarness({ save: makeSave({ weapon: smg(8) }) });
    harness.setPointerDown(false);
    harness.setNow(1000);
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(8);

    expect(harness.system.setWeaponAmmoInMagazine('eq-smg', 3)).toBe(true);
    harness.weaponSystem.update(16);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(3);

    harness.setPointerDown(true);
    harness.setNow(1200);
    harness.weaponSystem.update(16);
    expect(harness.spawns).toHaveLength(1);
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(2);
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(2);
  });

  it('lastPersistedAmmo evita reversão quando a porta espiã grava sem mutar a instância', () => {
    const writes: number[] = [];
    const harness = createHarness({
      save: makeSave({ weapon: smg(5) }),
      port: (system) => ({
        countAmmo: (type) => system.countAmmo(type),
        consumeAmmo: () => false,
        addLoot: () => false,
        getEquippedWeapon: () => system.getEquippedWeapon(),
        getAttachedMods: () => system.getAttachedMods(),
        getWeaponSlots: () => system.getWeaponSlots(),
        getActiveWeaponSlot: () => system.getActiveWeaponSlot(),
        setWeaponAmmoInMagazine: (_instanceId, ammo) => {
          writes.push(ammo);
          return true;
        },
      }),
    });
    harness.setPointerDown(false);
    harness.setNow(1000);
    harness.weaponSystem.update(16);

    harness.setPointerDown(true);
    harness.setNow(1200);
    harness.weaponSystem.update(16);
    expect(writes).toEqual([4]);
    // A porta espiã não mutou a instância real (continua 5 no ItemInstance).
    expect(harness.system.getWeaponSlots()[0]?.ammoInMagazine).toBe(5);

    harness.setPointerDown(false);
    harness.setNow(1400);
    harness.weaponSystem.update(16);
    // O runtime permanece em 4 em vez de ser revertido para o valor antigo 5.
    expect(harness.weaponSystem.getHudState()?.ammoInMagazine).toBe(4);
  });
});
