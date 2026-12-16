/**
 * P5.7/WP1 — contratos aditivos de backend para drag-and-drop total.
 *
 * Cobre: `cmd:dropMod` raid/Base, `attachMod`/`detachMod` com `weaponSlot`
 * (sem trocar a arma ativa), destinos/células explícitas em
 * `unequipWeapon`/`unequipEquipment`/`detachMod`, e as transações atômicas
 * Caixa ↔ Equipamento (`equipFromContainer`/`unequipToContainer`) incluindo
 * espaço, peso, devolução do substituído e ausência de mutação em erro.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  Container,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID,
  STASH_GRID,
  type EquipmentSlotId,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import { autoPlace } from '../src/shared/inventoryMath';
import { createDefaultSave, type SaveData } from '../src/shared/persistence';
import type { WeaponSlotIndex } from '../src/shared/state';

const FIXED_NOW = (): Date => new Date('2026-12-16T12:00:00.000Z');

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function grid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

function entry(
  instanceId: string,
  defId: ItemInstance['defId'],
  x: number,
  y: number,
  extra: Partial<ItemInstance> = {},
): GridItem {
  return { instance: item(instanceId, defId, 1, extra), x, y };
}

interface LoadoutOverrides {
  weapons?: [ItemInstance | null, ItemInstance | null];
  activeIndex?: WeaponSlotIndex;
  armor?: ItemInstance | null;
  helmet?: ItemInstance | null;
  belt?: ItemInstance | null;
  backpack?: ItemInstance | null;
}

function makeSave(
  overrides: Partial<SaveData> = {},
  loadout: LoadoutOverrides = {},
): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  return {
    ...base,
    stash: grid(STASH_GRID.w, STASH_GRID.h, []),
    backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    loadout: {
      weapons: loadout.weapons ?? [null, null],
      activeIndex: loadout.activeIndex ?? 0,
      equipment: {
        armor: loadout.armor ?? null,
        helmet: loadout.helmet ?? null,
        belt: loadout.belt ?? null,
        backpack:
          loadout.backpack === undefined
            ? item('eq-bag-default', 'equip_backpack_basic')
            : loadout.backpack,
      },
    },
    petUnlocked: false,
    ...overrides,
  };
}

function makeSystem(
  save: SaveData,
  bus: GameBus = new GameBus(),
): {
  system: InventorySystem;
  bus: GameBus;
  toasts: ToastPayload[];
  dropped: ItemInstance[];
} {
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  bus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  const system = new InventorySystem({
    bus,
    initialSave: save,
    saveSink: null,
    now: FIXED_NOW,
  });
  return { system, bus, toasts, dropped };
}

function findEntry(
  source: InventoryGrid,
  instanceId: string,
): GridItem | undefined {
  return source.items.find((candidate) => candidate.instance.instanceId === instanceId);
}

/* -------------------------------------------------------------------------- */
/* dropMod                                                                    */
/* -------------------------------------------------------------------------- */

describe('P5.7/WP1 — cmd:dropMod', () => {
  it('na raid desacopla o mod da arma alvo e emite inventory:itemDropped sem trocar a arma ativa', () => {
    const mod = item('att-optic', 'mod_optic');
    const { system, bus, toasts, dropped } = makeSystem(
      makeSave(
        {},
        {
          weapons: [
            item('weapon-0', 'weapon_smg'),
            item('weapon-1', 'weapon_pistol', 1, { mods: { optic: mod } }),
          ],
          activeIndex: 0,
        },
      ),
    );
    system.setStashAvailable(false);
    system.setRaidWasActive(true);

    bus.emit('cmd:dropMod', { slot: 'optic', weaponSlot: 1 });

    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('weapon-0');
    expect(system.getWeaponSlots()[1]?.mods?.optic).toBeUndefined();
    expect(dropped).toEqual([mod]);
    expect(toasts.at(-1)).toMatchObject({ tone: 'info' });
    expect(toasts.at(-1)?.message).toContain('largado no chão');
  });

  it('na Base descarta permanentemente sem emitir inventory:itemDropped', () => {
    const mod = item('base-optic', 'mod_optic');
    const { system, bus, toasts, dropped } = makeSystem(
      makeSave(
        {},
        {
          weapons: [
            item('base-weapon', 'weapon_pistol', 1, { mods: { optic: mod } }),
            null,
          ],
          activeIndex: 0,
        },
      ),
    );

    bus.emit('cmd:dropMod', { slot: 'optic' });

    expect(system.getWeaponSlots()[0]?.mods?.optic).toBeUndefined();
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toMatchObject({ tone: 'info' });
    expect(toasts.at(-1)?.message).toContain('Descartado');
  });
});

/* -------------------------------------------------------------------------- */
/* attachMod / detachMod com weaponSlot                                       */
/* -------------------------------------------------------------------------- */

describe('P5.7/WP1 — attachMod/detachMod com weaponSlot', () => {
  it('acopla e desacopla na arma alvo sem trocar a arma ativa e posiciona na célula exata', () => {
    const { system, bus } = makeSystem(
      makeSave(
        {
          backpack: grid(8, 6, [entry('bag-optic', 'mod_optic', 0, 0)]),
        },
        {
          weapons: [
            item('smg-0', 'weapon_smg'),
            item('pistol-1', 'weapon_pistol'),
          ],
          activeIndex: 0,
        },
      ),
    );

    bus.emit('cmd:attachMod', {
      instanceId: 'bag-optic',
      slot: 'optic',
      weaponSlot: 1,
    });

    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[0]?.mods?.optic).toBeUndefined();
    expect(system.getWeaponSlots()[1]?.mods?.optic?.instanceId).toBe('bag-optic');
    expect(findEntry(system.getBackpack(), 'bag-optic')).toBeUndefined();

    bus.emit('cmd:detachMod', {
      slot: 'optic',
      weaponSlot: 1,
      to: 'backpack',
      x: 3,
      y: 4,
    });

    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[1]?.mods?.optic).toBeUndefined();
    const returned = findEntry(system.getBackpack(), 'bag-optic');
    expect(returned).toMatchObject({ x: 3, y: 4 });
    expect(returned?.instance.defId).toBe('mod_optic');
  });

  it('detachMod com célula ocupada falha sem mutar arma nem grade', () => {
    const mod = item('att-optic', 'mod_optic');
    const { system, toasts } = makeSystem(
      makeSave(
        {
          backpack: grid(8, 6, [entry('blocker', 'loot_scrap', 2, 2)]),
        },
        {
          weapons: [
            item('pistol-0', 'weapon_pistol', 1, { mods: { optic: mod } }),
            null,
          ],
          activeIndex: 0,
        },
      ),
    );

    expect(system.detachMod('optic', 0, 'backpack', 2, 2)).toBe(false);

    expect(system.getWeaponSlots()[0]?.mods?.optic?.instanceId).toBe('att-optic');
    expect(findEntry(system.getBackpack(), 'att-optic')).toBeUndefined();
    expect(toasts.at(-1)).toMatchObject({ tone: 'warning' });
  });
});

/* -------------------------------------------------------------------------- */
/* unequipWeapon / unequipEquipment com to/x/y                                */
/* -------------------------------------------------------------------------- */

describe('P5.7/WP1 — unequipWeapon/unequipEquipment com destino e célula', () => {
  it('posiciona arma e armadura desequipadas na célula exata do destino', () => {
    const { system, bus } = makeSystem(
      makeSave(
        {},
        {
          weapons: [item('eq-smg', 'weapon_smg'), null],
          activeIndex: 0,
          armor: item('eq-armor', 'equip_body_armor_basic'),
        },
      ),
    );

    bus.emit('cmd:unequipWeapon', {
      slot: 0,
      to: 'backpack',
      x: 4,
      y: 2,
    });
    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(findEntry(system.getBackpack(), 'eq-smg')).toMatchObject({ x: 4, y: 2 });

    bus.emit('cmd:unequipEquipment', {
      slot: 'armor',
      to: 'backpack',
      x: 0,
      y: 3,
    });
    expect(system.getEquipment().armor).toBeNull();
    expect(findEntry(system.getBackpack(), 'eq-armor')).toMatchObject({ x: 0, y: 3 });
  });

  it('recusa célula ocupada sem desequipar o item', () => {
    const { system, toasts } = makeSystem(
      makeSave(
        {
          backpack: grid(8, 6, [entry('blocker', 'loot_scrap', 5, 1)]),
        },
        {
          weapons: [item('eq-smg', 'weapon_smg'), null],
          activeIndex: 0,
          armor: item('eq-armor', 'equip_body_armor_basic'),
        },
      ),
    );

    expect(system.unequipWeapon(0, 'backpack', 5, 1)).toBe(false);
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('eq-smg');
    expect(toasts.at(-1)).toMatchObject({ tone: 'warning' });

    expect(
      system.unequipEquipment('armor', 'backpack', 5, 1),
    ).toBe(false);
    expect(system.getEquipment().armor?.instanceId).toBe('eq-armor');
    expect(toasts.at(-1)).toMatchObject({ tone: 'warning' });
  });
});

/* -------------------------------------------------------------------------- */
/* equipFromContainer / unequipToContainer diretos                            */
/* -------------------------------------------------------------------------- */

describe('P5.7/WP1 — equipFromContainer/unequipToContainer (transações atômicas)', () => {
  it('equipa arma/armadura da caixa devolvendo o substituído para a célula liberada', () => {
    const { system } = makeSystem(
      makeSave(
        {},
        {
          weapons: [item('old-smg', 'weapon_smg'), null],
          activeIndex: 0,
          armor: item('old-armor', 'equip_body_armor_basic'),
        },
      ),
    );
    const containerGrid = grid(8, 4, [
      entry('new-pistol', 'weapon_pistol', 0, 0),
      entry('new-armor', 'equip_body_armor_basic', 3, 0),
      entry('box-scrap', 'loot_scrap', 6, 0),
    ]);

    const armorResult = system.equipFromContainer(containerGrid, 'new-armor', {
      equipmentSlot: 'armor',
    });
    expect(armorResult.ok).toBe(true);
    if (!armorResult.ok) {
      throw new Error(armorResult.message);
    }
    expect(system.getEquipment().armor?.instanceId).toBe('new-armor');
    expect(findEntry(armorResult.grid, 'new-armor')).toBeUndefined();
    expect(findEntry(armorResult.grid, 'old-armor')).toMatchObject({ x: 3, y: 0 });

    const weaponResult = system.equipFromContainer(
      armorResult.grid,
      'new-pistol',
      { weaponSlot: 0 },
    );
    expect(weaponResult.ok).toBe(true);
    if (!weaponResult.ok) {
      throw new Error(weaponResult.message);
    }
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('new-pistol');
    expect(findEntry(weaponResult.grid, 'new-pistol')).toBeUndefined();
    expect(findEntry(weaponResult.grid, 'old-smg')).toMatchObject({ x: 0, y: 0 });
  });

  it('devolve o substituído à mochila quando não há espaço na caixa', () => {
    const { system } = makeSystem(
      makeSave(
        {},
        {
          // Armadura antiga 2×3 maior que a nova 2×2: a célula liberada não a comporta.
          armor: item('old-armor', 'equip_body_armor_heavy'),
        },
      ),
    );
    // Caixa 4×4 lotada por sucatas 1×1 exceto a célula (0,0)-(1,1) da nova armadura.
    const occupancy = new Set(['0,0', '1,0', '0,1', '1,1']);
    const items: GridItem[] = [entry('new-armor', 'equip_body_armor_basic', 0, 0)];
    let index = 0;
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        if (occupancy.has(`${x},${y}`)) {
          continue;
        }
        items.push(entry(`filler-${index}`, 'loot_scrap', x, y));
        index += 1;
      }
    }
    const containerGrid = grid(4, 4, items);

    const result = system.equipFromContainer(containerGrid, 'new-armor', {
      equipmentSlot: 'armor',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(result.message);
    }
    expect(system.getEquipment().armor?.instanceId).toBe('new-armor');
    expect(findEntry(system.getBackpack(), 'old-armor')).toBeDefined();
    expect(findEntry(result.grid, 'old-armor')).toBeUndefined();
  });

  it('falha sem mutar caixa, mochila, arma ou equipamento em erro de tipo/slot', () => {
    const { system } = makeSystem(
      makeSave(
        {
          backpack: grid(8, 6, [entry('bag-scrap', 'loot_scrap', 0, 0)]),
        },
        {
          weapons: [item('old-smg', 'weapon_smg'), null],
          activeIndex: 0,
          armor: item('old-armor', 'equip_body_armor_basic'),
        },
      ),
    );
    const containerGrid = grid(8, 4, [
      entry('new-armor', 'equip_body_armor_basic', 2, 0),
      entry('box-scrap', 'loot_scrap', 5, 0),
    ]);
    const containerBefore = structuredClone(containerGrid);
    const backpackBefore = structuredClone(system.getBackpack());
    const weaponsBefore = system.getWeaponSlots();

    const results = [
      system.equipFromContainer(containerGrid, 'missing-item', {
        weaponSlot: 0,
      }),
      system.equipFromContainer(containerGrid, 'new-armor', { weaponSlot: 0 }),
      system.equipFromContainer(containerGrid, 'box-scrap', {
        equipmentSlot: 'armor',
      }),
      system.equipFromContainer(containerGrid, 'new-armor', {
        equipmentSlot: 'helmet',
      }),
    ];

    for (const result of results) {
      expect(result.ok).toBe(false);
    }
    expect(containerGrid).toEqual(containerBefore);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.getWeaponSlots()).toEqual(weaponsBefore);
    expect(system.getEquipment().armor?.instanceId).toBe('old-armor');
  });

  it('recusa por peso excedido sem mutar caixa nem inventário', () => {
    const { system } = makeSystem(
      makeSave(
        {
          backpack: grid(8, 6, [
            entry('heavy-bag-a', 'equip_body_armor_heavy', 0, 0),
            entry('basic-bag', 'equip_body_armor_basic', 3, 0),
          ]),
        },
        {
          // Sem mochila equipada: capacidade base 14 kg (teto 16,8 kg).
          backpack: null,
        },
      ),
    );
    const containerGrid = grid(8, 4, [
      entry('heavy-box', 'equip_body_armor_heavy', 0, 0),
    ]);
    const containerBefore = structuredClone(containerGrid);
    const backpackBefore = structuredClone(system.getBackpack());

    const result = system.equipFromContainer(containerGrid, 'heavy-box', {
      equipmentSlot: 'armor',
    });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error('Esperava falha por peso');
    }
    expect(result.tone).toBe('warning');
    expect(result.message).toContain('Peso máximo');
    expect(containerGrid).toEqual(containerBefore);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(system.getEquipment().armor).toBeNull();
  });

  it('unequipToContainer posiciona na célula exata e falha em célula ocupada/sem espaço sem mutar', () => {
    const { system } = makeSystem(
      makeSave(
        {},
        {
          weapons: [item('smg-raid', 'weapon_smg'), null],
          activeIndex: 0,
          armor: item('armor-raid', 'equip_body_armor_basic'),
        },
      ),
    );
    system.setStashAvailable(false);

    const containerGrid = grid(8, 4, [
      entry('box-scrap', 'loot_scrap', 0, 0),
    ]);

    const blockedWeapon = system.unequipToContainer(containerGrid, {
      kind: 'weapon',
      slot: 0,
      x: 0,
      y: 0,
    });
    expect(blockedWeapon.ok).toBe(false);
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('smg-raid');
    expect(containerGrid.items).toHaveLength(1);

    const armorResult = system.unequipToContainer(containerGrid, {
      kind: 'equipment',
      slot: 'armor',
      x: 4,
      y: 1,
    });
    expect(armorResult.ok).toBe(true);
    if (!armorResult.ok) {
      throw new Error(armorResult.message);
    }
    expect(system.getEquipment().armor).toBeNull();
    expect(findEntry(armorResult.grid, 'armor-raid')).toMatchObject({ x: 4, y: 1 });

    const weaponResult = system.unequipToContainer(armorResult.grid, {
      kind: 'weapon',
      slot: 0,
      x: 0,
      y: 2,
    });
    expect(weaponResult.ok).toBe(true);
    if (!weaponResult.ok) {
      throw new Error(weaponResult.message);
    }
    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(findEntry(weaponResult.grid, 'smg-raid')).toMatchObject({ x: 0, y: 2 });

    // Caixa lotada sem coordenadas: recusa por espaço sem desequipar o cinto.
    const fullItems: GridItem[] = [];
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        fullItems.push(entry(`full-${x}-${y}`, 'loot_scrap', x, y));
      }
    }
    const fullGrid = grid(8, 4, fullItems);
    const fullBefore = structuredClone(fullGrid);
    const { system: beltSystem } = makeSystem(
      makeSave(
        { belt: grid(3, 1, []) },
        {
          belt: item('belt-equipped', 'equip_belt_basic'),
        },
      ),
    );
    beltSystem.setStashAvailable(false);
    const noSpace = beltSystem.unequipToContainer(fullGrid, {
      kind: 'equipment',
      slot: 'belt',
    });
    expect(noSpace.ok).toBe(false);
    if (noSpace.ok) {
      throw new Error('Esperava falha por espaço');
    }
    expect(noSpace.tone).toBe('warning');
    expect(beltSystem.getEquipment().belt?.instanceId).toBe('belt-equipped');
    expect(fullGrid).toEqual(fullBefore);
  });
});

/* -------------------------------------------------------------------------- */
/* Orquestração Container ↔ InventorySystem pelo Event Bus                    */
/* -------------------------------------------------------------------------- */

describe('P5.7/WP1 — Container aberto orquestra cmd:equipFromContainer/cmd:unequipToContainer', () => {
  const createdContainers: Container[] = [];
  const createdSystems: InventorySystem[] = [];

  beforeEach(() => {
    gameBus.clear();
  });

  afterEach(() => {
    for (const container of createdContainers.splice(0)) {
      container.destroy();
    }
    for (const system of createdSystems.splice(0)) {
      system.dispose();
    }
    gameBus.clear();
  });

  it('equipa da caixa no EquipmentStrip e devolve equipamento/arma para a caixa de forma atômica', () => {
    const save = makeSave(
      {},
      {
        weapons: [item('smg-op', 'weapon_smg'), null],
        activeIndex: 0,
      },
    );
    const toasts: ToastPayload[] = [];
    gameBus.on('ui:toast', (payload) => toasts.push(payload));
    const system = new InventorySystem({
      bus: gameBus,
      initialSave: save,
      saveSink: null,
      now: FIXED_NOW,
    });
    createdSystems.push(system);

    const definition: ContainerDefinition = {
      id: 'p57-crate',
      title: 'Caixa P5.7',
      x: 0,
      y: 0,
      seed: 4242,
      tableId: 'common_crate',
      grid: { w: 10, h: 8 },
      guaranteed: [
        { defId: 'weapon_pistol' },
        { defId: 'equip_body_armor_basic' },
      ],
    };
    const container = new Container(definition, { inventory: system });
    createdContainers.push(container);
    expect(container.open()).toBe(true);

    const opened = gameBus.getContainer();
    if (!opened) {
      throw new Error('Container não publicado');
    }
    const armorEntry = opened.grid.items.at(-1);
    const pistolEntry = opened.grid.items.at(-2);
    if (!armorEntry || !pistolEntry) {
      throw new Error('Conteúdo garantido ausente na caixa');
    }
    expect(armorEntry.instance.defId).toBe('equip_body_armor_basic');
    expect(pistolEntry.instance.defId).toBe('weapon_pistol');

    // Caixa -> EquipmentStrip (armadura e arma).
    gameBus.emit('cmd:equipFromContainer', {
      instanceId: armorEntry.instance.instanceId,
      equipmentSlot: 'armor',
    });
    expect(system.getEquipment().armor?.instanceId).toBe(
      armorEntry.instance.instanceId,
    );
    expect(
      gameBus
        .getContainer()
        ?.grid.items.some(
          (candidate) =>
            candidate.instance.instanceId === armorEntry.instance.instanceId,
        ),
    ).toBe(false);

    gameBus.emit('cmd:equipFromContainer', {
      instanceId: pistolEntry.instance.instanceId,
      weaponSlot: 1,
    });
    expect(system.getWeaponSlots()[1]?.instanceId).toBe(
      pistolEntry.instance.instanceId,
    );
    expect(
      gameBus
        .getContainer()
        ?.grid.items.some(
          (candidate) =>
            candidate.instance.instanceId === pistolEntry.instance.instanceId,
        ),
    ).toBe(false);

    // EquipmentStrip -> Caixa em célula exata livre da grade atual.
    const gridBeforeArmor = gameBus.getContainer()?.grid ?? grid(0, 0);
    const armorSpot = autoPlace(gridBeforeArmor, {
      instanceId: 'probe-armor',
      defId: 'equip_body_armor_basic',
      quantity: 1,
    });
    if (!armorSpot) {
      throw new Error('Sem célula livre para a armadura');
    }
    gameBus.emit('cmd:unequipToContainer', {
      kind: 'equipment',
      slot: 'armor',
      x: armorSpot.x,
      y: armorSpot.y,
    });
    expect(system.getEquipment().armor).toBeNull();
    expect(
      findEntry(
        gameBus.getContainer()?.grid ?? grid(0, 0),
        armorEntry.instance.instanceId,
      ),
    ).toMatchObject({ x: armorSpot.x, y: armorSpot.y });

    // Arma -> Caixa em célula exata livre da grade atual.
    const gridBeforeWeapon = gameBus.getContainer()?.grid ?? grid(0, 0);
    const weaponSpot = autoPlace(gridBeforeWeapon, {
      instanceId: 'probe-weapon',
      defId: 'weapon_pistol',
      quantity: 1,
    });
    if (!weaponSpot) {
      throw new Error('Sem célula livre para a arma');
    }
    gameBus.emit('cmd:unequipToContainer', {
      kind: 'weapon',
      slot: 1,
      x: weaponSpot.x,
      y: weaponSpot.y,
    });
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(
      findEntry(
        gameBus.getContainer()?.grid ?? grid(0, 0),
        pistolEntry.instance.instanceId,
      ),
    ).toMatchObject({ x: weaponSpot.x, y: weaponSpot.y });

    // Erro atômico: célula (0,0) está ocupada -> nada muda e toast claro.
    const containerBefore = structuredClone(
      gameBus.getContainer()?.grid ?? grid(0, 0),
    );
    const beltSlot: EquipmentSlotId = 'belt';
    gameBus.emit('cmd:equipFromContainer', {
      instanceId: 'missing',
      equipmentSlot: beltSlot,
    });
    expect(toasts.at(-1)?.message).toContain('Item não encontrado na caixa');
    expect(gameBus.getContainer()?.grid).toEqual(containerBefore);
  });
});
