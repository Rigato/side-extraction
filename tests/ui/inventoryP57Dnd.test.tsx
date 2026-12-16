/**
 * P5.7/WP4 — UI drag-and-drop completo (Tarkov / Zero Sievert).
 *
 * Cobre: arrastar para equipar/desequipar via EquipmentStrip, drag de mod
 * preservando a seleção da arma (clique seco <4px vs arraste ≥4px), e
 * arrastar para fora da moldura na raid (largar no chão + selo no ghost) vs
 * Base (não larga). Usa InventorySystem real + gameBus e stubs determinísticos
 * de `elementFromPoint`; `cellSize={40}` fixa as coordenadas das células.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { ItemInstance } from '../../src/shared/items';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { fixedNow, makeGrid, makeItem, makeSave } from './helpers';
import {
  itemCardInGrid,
  pointerEvent,
  requireElement,
  stubElementFromPoint,
} from './pointerDrag';

const CELL = 40;

function loadout(
  options: {
    weapons?: [ItemInstance | null, ItemInstance | null];
    armor?: ItemInstance | null;
    belt?: ItemInstance | null;
    backpack?: ItemInstance | null;
  } = {},
) {
  return {
    weapons: options.weapons ?? ([null, null] as [null, null]),
    activeIndex: 0 as const,
    equipment: {
      armor: options.armor ?? null,
      helmet: null,
      belt: options.belt ?? null,
      backpack:
        options.backpack === undefined
          ? makeItem('dnd-op-bag', 'equip_backpack_basic')
          : options.backpack,
    },
  };
}

function setup(
  overrides: Parameters<typeof makeSave>[0] = {},
  options: { raid?: boolean } = {},
) {
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  const log = {
    discard: [] as GameEventMap['cmd:discardItem'][],
    dropWeapon: [] as GameEventMap['cmd:dropEquippedWeapon'][],
    dropEquipment: [] as GameEventMap['cmd:dropEquippedEquipment'][],
    dropMod: [] as GameEventMap['cmd:dropMod'][],
    equipWeapon: [] as GameEventMap['cmd:equipWeapon'][],
    equipEquipment: [] as GameEventMap['cmd:equipEquipment'][],
    unequipWeapon: [] as GameEventMap['cmd:unequipWeapon'][],
    unequipEquipment: [] as GameEventMap['cmd:unequipEquipment'][],
    attachMod: [] as GameEventMap['cmd:attachMod'][],
    detachMod: [] as GameEventMap['cmd:detachMod'][],
  };

  gameBus.on('ui:toast', (payload) => toasts.push(payload));
  gameBus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  gameBus.on('cmd:discardItem', (payload) => log.discard.push(payload));
  gameBus.on('cmd:dropEquippedWeapon', (payload) => log.dropWeapon.push(payload));
  gameBus.on('cmd:dropEquippedEquipment', (payload) =>
    log.dropEquipment.push(payload),
  );
  gameBus.on('cmd:dropMod', (payload) => log.dropMod.push(payload));
  gameBus.on('cmd:equipWeapon', (payload) => log.equipWeapon.push(payload));
  gameBus.on('cmd:equipEquipment', (payload) => log.equipEquipment.push(payload));
  gameBus.on('cmd:unequipWeapon', (payload) => log.unequipWeapon.push(payload));
  gameBus.on('cmd:unequipEquipment', (payload) =>
    log.unequipEquipment.push(payload),
  );
  gameBus.on('cmd:attachMod', (payload) => log.attachMod.push(payload));
  gameBus.on('cmd:detachMod', (payload) => log.detachMod.push(payload));

  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave(overrides),
    saveSink: null,
    now: fixedNow,
  });
  if (options.raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, toasts, dropped, log };
}

function dragPointer(
  source: Element,
  target: Element | null | (() => Element | null),
  end: { readonly x: number; readonly y: number },
  options: {
    readonly start?: { readonly x: number; readonly y: number };
    readonly onHover?: () => void;
  } = {},
): void {
  const start = options.start ?? { x: 5, y: 5 };
  const restore = stubElementFromPoint(target);
  try {
    fireEvent(source, pointerEvent('pointerdown', start.x, start.y));
    fireEvent(window, pointerEvent('pointermove', end.x, end.y));
    options.onHover?.();
    fireEvent(window, pointerEvent('pointerup', end.x, end.y));
  } finally {
    restore();
  }
}

function ghostElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('div.fixed[aria-hidden="true"]');
}

function cellPoint(x: number, y: number): { readonly x: number; readonly y: number } {
  return { x: x * CELL + 5, y: y * CELL + 5 };
}

/* -------------------------------------------------------------------------- */
/* d) Drag para equipar/desequipar via EquipmentStrip                         */
/* -------------------------------------------------------------------------- */

describe('P5.7 UI — arrastar para equipar no EquipmentStrip', () => {
  it('equipa arma/armadura/capacete/cinto/mochila vindos da mochila ou da stash', () => {
    const cases: ReadonlyArray<{
      readonly label: string;
      readonly sourceGrid: 'backpack' | 'stash';
      readonly instanceId: string;
      readonly slotSelector: string;
      readonly save: () => Parameters<typeof makeSave>[0];
      readonly verify: (system: InventorySystem) => void;
    }> = [
      {
        label: 'arma da mochila',
        sourceGrid: 'backpack',
        instanceId: 'drag-weapon',
        slotSelector: '[data-drop-weapon-slot="0"]',
        save: () => ({
          backpack: makeGrid(8, 6, [
            { instance: makeItem('drag-weapon', 'weapon_pistol'), x: 0, y: 0 },
          ]),
          loadout: loadout(),
        }),
        verify: (system) =>
          expect(system.getWeaponSlots()[0]?.instanceId).toBe('drag-weapon'),
      },
      {
        label: 'armadura da mochila',
        sourceGrid: 'backpack',
        instanceId: 'drag-armor',
        slotSelector: '[data-drop-equipment-slot="armor"]',
        save: () => ({
          backpack: makeGrid(8, 6, [
            { instance: makeItem('drag-armor', 'equip_body_armor_basic'), x: 0, y: 0 },
          ]),
        }),
        verify: (system) =>
          expect(system.getEquipment().armor?.instanceId).toBe('drag-armor'),
      },
      {
        label: 'capacete da mochila',
        sourceGrid: 'backpack',
        instanceId: 'drag-helmet',
        slotSelector: '[data-drop-equipment-slot="helmet"]',
        save: () => ({
          backpack: makeGrid(8, 6, [
            { instance: makeItem('drag-helmet', 'equip_helmet_tactical'), x: 0, y: 0 },
          ]),
        }),
        verify: (system) =>
          expect(system.getEquipment().helmet?.instanceId).toBe('drag-helmet'),
      },
      {
        label: 'cinto da stash',
        sourceGrid: 'stash',
        instanceId: 'drag-belt',
        slotSelector: '[data-drop-equipment-slot="belt"]',
        save: () => ({
          stash: makeGrid(12, 8, [
            { instance: makeItem('drag-belt', 'equip_belt_basic'), x: 0, y: 0 },
          ]),
        }),
        verify: (system) =>
          expect(system.getEquipment().belt?.instanceId).toBe('drag-belt'),
      },
      {
        label: 'mochila da stash',
        sourceGrid: 'stash',
        instanceId: 'drag-bag',
        slotSelector: '[data-drop-equipment-slot="backpack"]',
        save: () => ({
          stash: makeGrid(12, 8, [
            { instance: makeItem('drag-bag', 'equip_backpack_large'), x: 0, y: 0 },
          ]),
        }),
        verify: (system) =>
          expect(system.getEquipment().backpack?.instanceId).toBe('drag-bag'),
      },
    ];

    for (const entry of cases) {
      gameBus.clear();
      const { system } = setup(entry.save());
      const { unmount } = render(<InventoryOverlay cellSize={CELL} />);
      const card = itemCardInGrid(entry.sourceGrid, entry.instanceId);
      const slot = requireElement(entry.slotSelector);

      dragPointer(card, slot, { x: 140, y: 140 }, {
        onHover: () => {
          expect(
            requireElement(entry.slotSelector).dataset.dropHighlight,
            entry.label,
          ).toBe('true');
        },
      });

      entry.verify(system);
      unmount();
      system.dispose();
    }
  });

  it('arrasta arma e equipamento do EquipmentStrip para mochila/stash na célula solta', () => {
    const { system, log } = setup({
      backpack: makeGrid(8, 6, []),
      stash: makeGrid(12, 8, []),
      loadout: loadout({
        weapons: [makeItem('strip-smg', 'weapon_smg'), null],
        armor: makeItem('strip-armor', 'equip_body_armor_basic'),
      }),
    });
    render(<InventoryOverlay cellSize={CELL} />);

    const bagGrid = requireElement('[data-drop-grid="backpack"]');
    const bagPoint = cellPoint(2, 1);
    dragPointer(
      requireElement('[data-drop-weapon-slot="0"]'),
      bagGrid,
      bagPoint,
      { start: { x: 100, y: 100 } },
    );

    expect(system.getWeaponSlots()[0]).toBeNull();
    const droppedWeapon = system
      .getBackpack()
      .items.find((item) => item.instance.instanceId === 'strip-smg');
    expect(droppedWeapon).toMatchObject({ x: 2, y: 1 });
    expect(log.unequipWeapon).toEqual([
      { slot: 0, to: 'backpack', x: 2, y: 1 },
    ]);

    const stashGrid = requireElement('[data-drop-grid="stash"]');
    const stashPoint = cellPoint(5, 3);
    dragPointer(
      requireElement('[data-drop-equipment-slot="armor"]'),
      stashGrid,
      stashPoint,
      { start: { x: 100, y: 100 } },
    );

    expect(system.getEquipment().armor).toBeNull();
    const droppedArmor = system
      .getStash()
      .items.find((item) => item.instance.instanceId === 'strip-armor');
    expect(droppedArmor).toMatchObject({ x: 5, y: 3 });
    expect(log.unequipEquipment).toEqual([
      { slot: 'armor', to: 'stash', x: 5, y: 3 },
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* e) Drag de mods preservando a arma selecionada                             */
/* -------------------------------------------------------------------------- */

describe('P5.7 UI — drag de mod sem desselecionar a arma', () => {
  it('arrastar mod (≥4px) até o socket compatível acopla mantendo a arma selecionada', () => {
    const { system, log } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('drag-optic', 'mod_optic'), x: 0, y: 0 },
      ]),
      loadout: loadout({
        weapons: [makeItem('dnd-pistol', 'weapon_pistol'), null],
      }),
    });
    render(<InventoryOverlay cellSize={CELL} />);
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('Pistola 9mm');
    expect(details.textContent).toContain('0/3 MODS');

    const card = itemCardInGrid('backpack', 'drag-optic');
    const socket = requireElement('[data-drop-mod-slot="optic"]');

    dragPointer(card, socket, { x: 150, y: 150 }, {
      onHover: () => {
        expect(
          requireElement('[data-drop-mod-slot="optic"]').dataset.dropHighlight,
        ).toBe('true');
        expect(
          screen.getByRole('region', { name: 'Item e detalhes' }).textContent,
        ).toContain('Pistola 9mm');
      },
    });

    expect(log.attachMod).toEqual([
      { instanceId: 'drag-optic', slot: 'optic', weaponSlot: 0 },
    ]);
    expect(system.getWeaponSlots()[0]?.mods?.optic?.defId).toBe('mod_optic');
    // A arma continua selecionada no ItemDetails/WeaponBench (não vira o mod).
    expect(
      screen.getByRole('region', { name: 'Item e detalhes' }).textContent,
    ).toContain('1/3 MODS');
    expect(screen.queryByText('ACOPLAR NA ARMA ATIVA')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remover OPTIC' })).toBeTruthy();
    expect(details.textContent).toContain('Pistola 9mm');
  });

  it('clique seco (<4px) no mod seleciona o mod normalmente para ver stats', () => {
    const { system, log } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('dry-optic', 'mod_optic'), x: 0, y: 0 },
      ]),
      loadout: loadout({
        weapons: [makeItem('dry-pistol', 'weapon_pistol'), null],
      }),
    });
    render(<InventoryOverlay cellSize={CELL} />);
    const card = itemCardInGrid('backpack', 'dry-optic');

    fireEvent(card, pointerEvent('pointerdown', 5, 5));
    fireEvent(window, pointerEvent('pointermove', 6, 6));
    fireEvent(window, pointerEvent('pointerup', 6, 6));
    fireEvent.click(card);

    expect(log.attachMod).toEqual([]);
    expect(system.getWeaponSlots()[0]?.mods?.optic).toBeUndefined();
    expect(screen.getByText('ACOPLAR NA ARMA ATIVA')).toBeTruthy();
    expect(screen.getByText('TIPO OPTIC')).toBeTruthy();
    expect(screen.queryByText('BANCADA // ARMA')).toBeNull();
  });

  it('arrastar mod de socket ocupado para a grade desacopla mantendo a arma selecionada', () => {
    const { system, log } = setup({
      backpack: makeGrid(8, 6, []),
      loadout: loadout({
        weapons: [
          {
            ...makeItem('socket-pistol', 'weapon_pistol'),
            mods: { optic: makeItem('att-optic', 'mod_optic') },
          },
          null,
        ],
      }),
    });
    render(<InventoryOverlay cellSize={CELL} />);
    const bagGrid = requireElement('[data-drop-grid="backpack"]');
    const socket = requireElement('[data-drop-mod-slot="optic"]');

    dragPointer(socket, bagGrid, cellPoint(1, 2), {
      start: { x: 100, y: 100 },
    });

    expect(log.detachMod).toEqual([
      { slot: 'optic', weaponSlot: 0, to: 'backpack', x: 1, y: 2 },
    ]);
    expect(system.getWeaponSlots()[0]?.mods?.optic).toBeUndefined();
    const detached = system
      .getBackpack()
      .items.find((item) => item.instance.instanceId === 'att-optic');
    expect(detached).toMatchObject({ x: 1, y: 2 });

    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('Pistola 9mm');
    expect(details.textContent).toContain('0/3 MODS');
    expect(screen.queryByText('ACOPLAR NA ARMA ATIVA')).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* f) Drag para fora da moldura na raid = largar no chão                      */
/* -------------------------------------------------------------------------- */

describe('P5.7 UI — arrastar para fora da moldura na raid', () => {
  it('item da mochila fora da moldura mostra o selo LARGAR NO CHÃO e emite cmd:discardItem', () => {
    const { system, log, dropped } = setup(
      {
        backpack: makeGrid(8, 6, [
          { instance: makeItem('raid-scrap', 'loot_scrap'), x: 0, y: 0 },
        ]),
        loadout: loadout(),
      },
      { raid: true },
    );
    render(<InventoryOverlay cellSize={CELL} />);
    const card = itemCardInGrid('backpack', 'raid-scrap');
    const restore = stubElementFromPoint(document.body);
    try {
      fireEvent(card, pointerEvent('pointerdown', 5, 5));
      fireEvent(window, pointerEvent('pointermove', 240, 240));

      const ghost = ghostElement();
      expect(ghost).not.toBeNull();
      expect(ghost?.textContent).toContain('LARGAR NO CHÃO');
      expect(system.getBackpack().items).toHaveLength(1);

      fireEvent(window, pointerEvent('pointerup', 240, 240));
    } finally {
      restore();
    }

    expect(log.discard).toEqual([
      { from: 'backpack', instanceId: 'raid-scrap' },
    ]);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(dropped.map((instance) => instance.instanceId)).toContain('raid-scrap');
  });

  it('item do cinto fora da moldura emite cmd:discardItem com from belt', () => {
    const { system, log, dropped } = setup(
      {
        backpack: makeGrid(8, 6, []),
        belt: makeGrid(3, 1, [
          { instance: makeItem('raid-belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 },
        ]),
        loadout: loadout({ belt: makeItem('dnd-belt', 'equip_belt_basic') }),
      },
      { raid: true },
    );
    render(<InventoryOverlay cellSize={CELL} />);
    const card = itemCardInGrid('belt', 'raid-belt-ammo');

    dragPointer(card, document.body, { x: 240, y: 240 });

    expect(log.discard).toEqual([
      { from: 'belt', instanceId: 'raid-belt-ammo' },
    ]);
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(dropped.map((instance) => instance.defId)).toContain('ammo_9mm');
  });

  it('arma e equipamento equipados fora da moldura emitem dropEquippedWeapon/dropEquippedEquipment', () => {
    const { system, log, dropped } = setup(
      {
        backpack: makeGrid(8, 6, []),
        loadout: loadout({
          weapons: [makeItem('raid-smg', 'weapon_smg'), null],
          armor: makeItem('raid-armor', 'equip_body_armor_basic'),
        }),
      },
      { raid: true },
    );
    render(<InventoryOverlay cellSize={CELL} />);

    dragPointer(
      requireElement('[data-drop-weapon-slot="0"]'),
      document.body,
      { x: 240, y: 240 },
      { start: { x: 100, y: 100 } },
    );
    expect(log.dropWeapon).toEqual([{ slot: 0 }]);
    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(dropped.map((instance) => instance.instanceId)).toContain('raid-smg');

    dragPointer(
      requireElement('[data-drop-equipment-slot="armor"]'),
      document.body,
      { x: 240, y: 240 },
      { start: { x: 100, y: 100 } },
    );
    expect(log.dropEquipment).toEqual([{ slot: 'armor' }]);
    expect(system.getEquipment().armor).toBeNull();
    expect(dropped.map((instance) => instance.instanceId)).toContain('raid-armor');
  });

  it('mod acoplado fora da moldura na raid emite cmd:dropMod e mantém a arma equipada', () => {
    const { system, log, dropped } = setup(
      {
        backpack: makeGrid(8, 6, []),
        loadout: loadout({
          weapons: [
            {
              ...makeItem('raid-pistol', 'weapon_pistol'),
              mods: { optic: makeItem('raid-optic', 'mod_optic') },
            },
            null,
          ],
        }),
      },
      { raid: true },
    );
    render(<InventoryOverlay cellSize={CELL} />);
    const socket = requireElement('[data-drop-mod-slot="optic"]');

    dragPointer(socket, document.body, { x: 240, y: 240 }, {
      start: { x: 100, y: 100 },
    });

    expect(log.dropMod).toEqual([{ slot: 'optic', weaponSlot: 0 }]);
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('raid-pistol');
    expect(system.getWeaponSlots()[0]?.mods?.optic).toBeUndefined();
    expect(dropped.map((instance) => instance.instanceId)).toContain('raid-optic');
  });

  it('na Base, soltar fora da moldura não larga item nem arma (zero comandos de drop)', () => {
    const { system, log, dropped } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('base-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
      loadout: loadout({
        weapons: [makeItem('base-smg', 'weapon_smg'), null],
      }),
    });
    render(<InventoryOverlay cellSize={CELL} />);

    const card = itemCardInGrid('backpack', 'base-scrap');
    const restore = stubElementFromPoint(document.body);
    try {
      fireEvent(card, pointerEvent('pointerdown', 5, 5));
      fireEvent(window, pointerEvent('pointermove', 240, 240));
      const ghost = ghostElement();
      expect(ghost?.textContent ?? '').not.toContain('LARGAR NO CHÃO');
      fireEvent(window, pointerEvent('pointerup', 240, 240));
    } finally {
      restore();
    }

    expect(system.getBackpack().items).toHaveLength(1);
    expect(log.discard).toEqual([]);
    expect(dropped).toEqual([]);

    dragPointer(
      requireElement('[data-drop-weapon-slot="0"]'),
      document.body,
      { x: 240, y: 240 },
      { start: { x: 100, y: 100 } },
    );
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('base-smg');
    expect(log.dropWeapon).toEqual([]);
    expect(log.dropEquipment).toEqual([]);
    expect(log.dropMod).toEqual([]);
    expect(dropped).toEqual([]);
  });
});
