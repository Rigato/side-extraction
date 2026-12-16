/**
 * P5.8/WP2/WP3 — regressões de UI do `Ctrl+Clique` (fast-move) para
 * equipamentos/armas na Caixa e na Stash, incluindo a mochila voltando do
 * Container sem sumir e a recusa local sem mochila equipada.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Container,
  type ContainerDefinition,
} from '../../src/game/entities/Container';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import {
  BACKPACK_GRID_BASIC,
  STASH_GRID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../../src/shared/items';
import type { SaveData, SerializedEquipment } from '../../src/shared/persistence';
import type { WeaponSlotIndex } from '../../src/shared/state';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { ContainerOverlay } from '../../src/ui/container/ContainerOverlay';
import { fixedNow, makeGrid, makeItem, makeSave } from './helpers';
import { itemCardInGrid, modifierClick } from './pointerDrag';

interface SaveOptions {
  readonly stashItems?: GridItem[];
  readonly backpackItems?: GridItem[];
  readonly backpackSize?: { readonly width: number; readonly height: number };
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: WeaponSlotIndex;
  readonly equipment?: Partial<SerializedEquipment>;
}

function buildSave(options: SaveOptions = {}): SaveData {
  return {
    ...makeSave(),
    stash: makeGrid(STASH_GRID.w, STASH_GRID.h, options.stashItems ?? []),
    backpack: makeGrid(
      options.backpackSize?.width ?? BACKPACK_GRID_BASIC.w,
      options.backpackSize?.height ?? BACKPACK_GRID_BASIC.h,
      options.backpackItems ?? [],
    ),
    belt: makeGrid(3, 1, []),
    loadout: {
      weapons: options.weapons ?? [null, null],
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: makeItem('ui-eq-bag', 'equip_backpack_basic'),
        ...options.equipment,
      },
    },
    petUnlocked: false,
  };
}

interface CommandLog {
  readonly moveContainer: GameEventMap['cmd:moveContainerItem'][];
  readonly equipFromContainer: GameEventMap['cmd:equipFromContainer'][];
  readonly moveItem: GameEventMap['cmd:moveItem'][];
  readonly equipEquipment: GameEventMap['cmd:equipEquipment'][];
  readonly equipWeapon: GameEventMap['cmd:equipWeapon'][];
}

interface Harness {
  readonly system: InventorySystem;
  readonly toasts: ToastPayload[];
  readonly log: CommandLog;
}

const systems: InventorySystem[] = [];
const containers: Container[] = [];

afterEach(() => {
  for (const container of containers.splice(0)) {
    container.destroy();
  }
  for (const system of systems.splice(0)) {
    system.dispose();
  }
});

function setup(options: SaveOptions = {}): Harness {
  const toasts: ToastPayload[] = [];
  const log: CommandLog = {
    moveContainer: [],
    equipFromContainer: [],
    moveItem: [],
    equipEquipment: [],
    equipWeapon: [],
  };
  gameBus.on('ui:toast', (payload) => toasts.push(payload));
  gameBus.on('cmd:moveContainerItem', (payload) => log.moveContainer.push(payload));
  gameBus.on('cmd:equipFromContainer', (payload) =>
    log.equipFromContainer.push(payload),
  );
  gameBus.on('cmd:moveItem', (payload) => log.moveItem.push(payload));
  gameBus.on('cmd:equipEquipment', (payload) => log.equipEquipment.push(payload));
  gameBus.on('cmd:equipWeapon', (payload) => log.equipWeapon.push(payload));

  const system = new InventorySystem({
    bus: gameBus,
    initialSave: buildSave(options),
    saveSink: null,
    now: fixedNow,
  });
  systems.push(system);
  return { system, toasts, log };
}

function openContainer(system: InventorySystem, items: GridItem[]): Container {
  const definition: ContainerDefinition = {
    id: 'p58-ui-crate',
    title: 'Caixa P5.8',
    x: 0,
    y: 0,
    seed: 5,
    tableId: 'common_crate',
    grid: { w: 8, h: 4 },
  };
  const container = new Container(definition, { inventory: system });
  containers.push(container);
  container.loot.replaceContent(makeGrid(8, 4, items));
  if (!container.open()) {
    throw new Error('Falha ao abrir container de teste');
  }
  return container;
}

interface EquipCase {
  readonly label: string;
  readonly defId: ItemInstance['defId'];
  readonly instanceId: string;
  readonly slot?: 'armor' | 'helmet' | 'belt' | 'backpack';
  readonly weapon?: boolean;
  readonly noBackpack?: boolean;
}

const EQUIP_CASES: readonly EquipCase[] = [
  {
    label: 'armadura',
    defId: 'equip_body_armor_basic',
    instanceId: 'case-armor',
    slot: 'armor',
  },
  {
    label: 'capacete',
    defId: 'equip_helmet_tactical',
    instanceId: 'case-helmet',
    slot: 'helmet',
  },
  {
    label: 'cinto',
    defId: 'equip_belt_basic',
    instanceId: 'case-belt',
    slot: 'belt',
  },
  {
    label: 'mochila',
    defId: 'equip_backpack_basic',
    instanceId: 'case-bag',
    slot: 'backpack',
    noBackpack: true,
  },
  {
    label: 'arma',
    defId: 'weapon_pistol',
    instanceId: 'case-weapon',
    weapon: true,
  },
];

function expectEquipped(system: InventorySystem, testCase: EquipCase): void {
  if (testCase.weapon) {
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('occupied-weapon');
    expect(system.getWeaponSlots()[1]?.instanceId).toBe(testCase.instanceId);
    return;
  }

  if (testCase.slot === 'backpack') {
    expect(system.getEquipment().backpack?.instanceId).toBe(testCase.instanceId);
    expect(system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });
    return;
  }

  if (testCase.slot === 'belt') {
    expect(system.getEquipment().belt?.instanceId).toBe(testCase.instanceId);
    expect(system.getBeltGrid()).toEqual({
      width: 3,
      height: 1,
      items: [],
    });
    return;
  }

  if (testCase.slot) {
    expect(system.getEquipment()[testCase.slot]?.instanceId).toBe(
      testCase.instanceId,
    );
  }
}

/* -------------------------------------------------------------------------- */
/* ContainerOverlay — Caixa (b) e (d)                                         */
/* -------------------------------------------------------------------------- */

describe('P5.8 UI — ContainerOverlay: mochila volta ao slot e item comum é recusado sem mochila', () => {
  it('Ctrl+Clique na mochila dentro da caixa com equipment.backpack === null equipa de volta sem sumir', () => {
    const { system } = setup();
    const container = openContainer(system, []);

    gameBus.emit('cmd:unequipToContainer', {
      kind: 'equipment',
      slot: 'backpack',
    });
    expect(system.getEquipment().backpack).toBeNull();
    expect(
      container.loot
        .gridSnapshot()
        .items.some((gridEntry) => gridEntry.instance.instanceId === 'ui-eq-bag'),
    ).toBe(true);

    render(<ContainerOverlay cellSize={40} />);
    modifierClick(itemCardInGrid('container', 'ui-eq-bag'));

    expect(system.getEquipment().backpack?.instanceId).toBe('ui-eq-bag');
    expect(gameBus.getInventory()?.loadout.equipment?.backpack?.instanceId).toBe(
      'ui-eq-bag',
    );
    expect(
      gameBus
        .getContainer()
        ?.grid.items.some(
          (gridEntry) => gridEntry.instance.instanceId === 'ui-eq-bag',
        ),
    ).toBe(false);
    expect(system.getBackpackGrid()).toEqual({
      width: 6,
      height: 5,
      items: [],
    });
    expect(
      document.querySelector(
        '[data-drop-grid="container"] button[title*="ui-eq-bag"]',
      ),
    ).toBeNull();
  });

  it('Ctrl+Clique em item comum na caixa sem mochila mostra alerta local e mantém o item na caixa', () => {
    const { system, log } = setup({
      backpackSize: { width: 3, height: 3 },
      equipment: { backpack: null },
    });
    openContainer(system, [
      { instance: makeItem('crit-bag', 'equip_backpack_basic'), x: 0, y: 0 },
      { instance: makeItem('crit-scrap', 'loot_scrap'), x: 1, y: 0 },
    ]);

    render(<ContainerOverlay cellSize={40} />);
    modifierClick(itemCardInGrid('container', 'crit-scrap'));

    expect(screen.getByRole('alert').textContent).toContain(
      'Equipe uma mochila antes de guardar itens.',
    );
    expect(log.moveContainer).toEqual([]);
    expect(log.equipFromContainer).toEqual([]);
    const gridAfter = gameBus.getContainer()?.grid;
    expect(gridAfter?.items.map((gridEntry) => gridEntry.instance.instanceId)).toEqual([
      'crit-bag',
      'crit-scrap',
    ]);
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpackGrid()).toEqual({
      width: 3,
      height: 3,
      items: [],
    });
  });
});

describe('P5.8 UI (d) — ContainerOverlay: Ctrl+Clique em equipamento/arma com slot vazio auto-equipa', () => {
  it.each(EQUIP_CASES)(
    'Container: $label com slot vazio auto-equipa e a caixa perde o item',
    (testCase) => {
      const weapons: [ItemInstance | null, ItemInstance | null] = testCase.weapon
        ? [makeItem('occupied-weapon', 'weapon_pistol'), null]
        : [null, null];
      const { system } = setup({
        weapons,
        backpackSize: testCase.noBackpack ? { width: 3, height: 3 } : undefined,
        equipment: testCase.noBackpack ? { backpack: null } : {},
      });
      openContainer(system, [
        { instance: makeItem(testCase.instanceId, testCase.defId), x: 0, y: 0 },
      ]);

      render(<ContainerOverlay cellSize={40} />);
      modifierClick(itemCardInGrid('container', testCase.instanceId));

      expectEquipped(system, testCase);
      const containerIds =
        gameBus
          .getContainer()
          ?.grid.items.map((gridEntry) => gridEntry.instance.instanceId) ?? [];
      expect(containerIds).not.toContain(testCase.instanceId);
      expect(containerIds).toEqual([]);
    },
  );

  it('Container: equipamento com slot ocupado segue o fluxo normal para a mochila', () => {
    const { system, log } = setup({
      equipment: { armor: makeItem('old-armor', 'equip_body_armor_basic') },
    });
    openContainer(system, [
      { instance: makeItem('new-armor', 'equip_body_armor_basic'), x: 0, y: 0 },
    ]);

    render(<ContainerOverlay cellSize={40} />);
    modifierClick(itemCardInGrid('container', 'new-armor'));

    expect(system.getEquipment().armor?.instanceId).toBe('old-armor');
    expect(
      system
        .getBackpack()
        .items.some((gridEntry) => gridEntry.instance.instanceId === 'new-armor'),
    ).toBe(true);
    expect(
      gameBus
        .getContainer()
        ?.grid.items.some(
          (gridEntry) => gridEntry.instance.instanceId === 'new-armor',
        ),
    ).toBe(false);
    expect(log.moveContainer).toEqual([
      { direction: 'toBackpack', instanceId: 'new-armor' },
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* BaseOverlay — Stash (d)                                                    */
/* -------------------------------------------------------------------------- */

describe('P5.8 UI (d) — BaseOverlay: Ctrl+Clique em equipamento/arma da Stash com slot vazio auto-equipa', () => {
  it.each(EQUIP_CASES)(
    'Stash: $label com slot vazio auto-equipa e sai da stash',
    (testCase) => {
      const weapons: [ItemInstance | null, ItemInstance | null] = testCase.weapon
        ? [makeItem('occupied-weapon', 'weapon_pistol'), null]
        : [null, null];
      const { system } = setup({
        stashItems: [
          { instance: makeItem(testCase.instanceId, testCase.defId), x: 0, y: 0 },
        ],
        weapons,
        backpackSize: testCase.noBackpack ? { width: 3, height: 3 } : undefined,
        equipment: testCase.noBackpack ? { backpack: null } : {},
      });

      render(<BaseOverlay seed={null} />);
      modifierClick(itemCardInGrid('stash', testCase.instanceId));

      expectEquipped(system, testCase);
      const stashAfter: InventoryGrid = system.getStash();
      expect(
        stashAfter.items.some(
          (gridEntry) => gridEntry.instance.instanceId === testCase.instanceId,
        ),
      ).toBe(false);
      expect(stashAfter.items).toEqual([]);
    },
  );

  it('Stash: equipamento com slot ocupado segue o fluxo normal para a mochila', () => {
    const { system, log } = setup({
      stashItems: [
        { instance: makeItem('stash-armor', 'equip_body_armor_basic'), x: 0, y: 0 },
      ],
      equipment: { armor: makeItem('old-armor', 'equip_body_armor_basic') },
    });

    render(<BaseOverlay seed={null} />);
    modifierClick(itemCardInGrid('stash', 'stash-armor'));

    expect(system.getEquipment().armor?.instanceId).toBe('old-armor');
    expect(
      system
        .getBackpack()
        .items.some((gridEntry) => gridEntry.instance.instanceId === 'stash-armor'),
    ).toBe(true);
    expect(system.getStash().items).toEqual([]);
    expect(log.moveItem).toEqual([
      { from: 'stash', to: 'backpack', instanceId: 'stash-armor' },
    ]);
  });
});
