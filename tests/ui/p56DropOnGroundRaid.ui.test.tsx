/**
 * P5.6 — UI de largar no chão durante a raid (ItemDetails/Workspace/Overlay).
 *
 * Cobre: botão LARGAR NO CHÃO para item de grade (2 cliques), arma equipada
 * (clique único), equipamentos vestidos (clique único, exceto mochila/cinto
 * com conteúdo que exigem 2 cliques) e ausência dos botões de drop na Base.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { ItemInstance } from '../../src/shared/items';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { fixedNow, makeGrid, makeItem, makeSave } from './helpers';

const systems: InventorySystem[] = [];

afterEach(() => {
  for (const system of systems.splice(0)) {
    system.dispose();
  }
});

interface SetupOptions {
  readonly raid?: boolean;
}

function setup(
  overrides: Parameters<typeof makeSave>[0] = {},
  options: SetupOptions = {},
): {
  system: InventorySystem;
  toasts: ToastPayload[];
  dropped: ItemInstance[];
  dropCommands: GameEventMap['cmd:dropEquippedWeapon'][];
  dropEquipmentCommands: GameEventMap['cmd:dropEquippedEquipment'][];
  discardCommands: GameEventMap['cmd:discardItem'][];
} {
  const toasts: ToastPayload[] = [];
  const dropped: ItemInstance[] = [];
  const dropCommands: GameEventMap['cmd:dropEquippedWeapon'][] = [];
  const dropEquipmentCommands: GameEventMap['cmd:dropEquippedEquipment'][] = [];
  const discardCommands: GameEventMap['cmd:discardItem'][] = [];
  gameBus.on('ui:toast', (payload) => toasts.push(payload));
  gameBus.on('inventory:itemDropped', (payload) => dropped.push(payload.instance));
  gameBus.on('cmd:dropEquippedWeapon', (payload) => dropCommands.push(payload));
  gameBus.on('cmd:dropEquippedEquipment', (payload) =>
    dropEquipmentCommands.push(payload),
  );
  gameBus.on('cmd:discardItem', (payload) => discardCommands.push(payload));

  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave(overrides),
    saveSink: null,
    now: fixedNow,
  });
  systems.push(system);
  if (options.raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }

  return {
    system,
    toasts,
    dropped,
    dropCommands,
    dropEquipmentCommands,
    discardCommands,
  };
}

function detailsRegion(): HTMLElement {
  return screen.getByRole('region', { name: 'Item e detalhes' });
}

function cardIn(gridLabel: RegExp, namePattern: RegExp): HTMLElement {
  const grid = screen.getByRole('group', { name: gridLabel });
  return within(grid).getByRole('button', { name: namePattern });
}

function withExtra(
  instanceId: string,
  defId: ItemInstance['defId'],
  extra: Partial<ItemInstance>,
): ItemInstance {
  return { ...makeItem(instanceId, defId), ...extra };
}

/* -------------------------------------------------------------------------- */
/* c) arma equipada e item de grade na raid; Base mantém DESCARTAR             */
/* -------------------------------------------------------------------------- */

describe('P5.6 (c/g) — UI de arma equipada e item de grade na raid', () => {
  it('raid: arma equipada mostra DESEQUIPAR + LARGAR NO CHÃO e clique dispara cmd:dropEquippedWeapon', async () => {
    const user = userEvent.setup();
    const rifle = withExtra('ui-raid-rifle', 'weapon_rifle', {
      durability: 77,
      mods: { optic: makeItem('ui-raid-optic', 'mod_optic') },
    });
    const { system, toasts, dropped, dropCommands } = setup(
      {
        backpack: makeGrid(3, 3, []),
        loadout: {
          weapons: [rifle, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    const details = detailsRegion();
    expect(within(details).getByRole('button', { name: 'DESEQUIPAR' })).toBeTruthy();
    const dropButton = within(details).getByRole('button', {
      name: 'Largar Rifle de Assalto 7.62 no chão',
    });
    expect(dropButton.textContent).toBe('LARGAR NO CHÃO');

    await user.click(dropButton);

    expect(dropCommands).toEqual([{ slot: 0 }]);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({
      instanceId: 'ui-raid-rifle',
      defId: 'weapon_rifle',
      durability: 77,
    });
    expect(dropped[0]?.mods?.optic?.defId).toBe('mod_optic');
    expect(system.getWeaponSlots()[0]).toBeNull();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Arma largada no chão: Rifle de Assalto 7.62.',
    });
  });

  it('raid: item de grade usa LARGAR NO CHÃO com 2 cliques e emite cmd:discardItem', async () => {
    const user = userEvent.setup();
    const { system, toasts, dropped, discardCommands } = setup(
      {
        backpack: makeGrid(3, 3, [
          { instance: makeItem('ui-raid-scrap', 'loot_scrap'), x: 0, y: 0 },
        ]),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));
    const details = detailsRegion();
    expect(within(details).queryByText('LARGAR NO CHÃO // RAID')).toBeNull();
    expect(within(details).queryByText('DESCARTE // PERMANENTE')).toBeNull();
    expect(within(details).getByText('CAI NO CHÃO · MOCHILA')).toBeTruthy();

    const dropButton = within(details).getByRole('button', {
      name: 'Largar Sucata da mochila no chão',
    });
    expect(dropButton.textContent).toBe('LARGAR NO CHÃO');
    await user.click(dropButton);

    expect(discardCommands).toEqual([]);
    expect(dropped).toEqual([]);
    const confirmButton = within(details).getByRole('button', {
      name: 'Confirmar largar Sucata da mochila no chão',
    });
    expect(confirmButton.textContent).toBe('CONFIRMAR LARGAR?');
    expect(confirmButton.getAttribute('aria-pressed')).toBe('true');
    expect(
      within(details).getByText('CLIQUE DE NOVO PARA CONFIRMAR · MOCHILA · 3 S'),
    ).toBeTruthy();

    await user.click(confirmButton);

    expect(discardCommands).toEqual([
      { from: 'backpack', instanceId: 'ui-raid-scrap' },
    ]);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual({
      instanceId: 'ui-raid-scrap',
      defId: 'loot_scrap',
      quantity: 1,
    });
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Largado no chão: Sucata ×1.',
    });
  });

  it('Base: item de grade continua com DESCARTAR (2 cliques) e sem botões de drop', async () => {
    const user = userEvent.setup();
    const { system, toasts, dropped, discardCommands } = setup({
      backpack: makeGrid(3, 3, [
        { instance: makeItem('ui-base-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));
    const details = detailsRegion();
    expect(within(details).queryByText('DESCARTE // PERMANENTE')).toBeNull();
    expect(within(details).queryByText('LARGAR NO CHÃO // RAID')).toBeNull();
    expect(within(details).getByText('PERMANENTE · MOCHILA')).toBeTruthy();
    expect(within(details).queryByRole('button', { name: /Largar/i })).toBeNull();

    const discard = within(details).getByRole('button', {
      name: 'Descartar Sucata da mochila',
    });
    expect(discard.textContent).toBe('DESCARTAR');
    await user.click(discard);
    expect(discardCommands).toEqual([]);
    const confirm = within(details).getByRole('button', {
      name: 'Confirmar descarte de Sucata da mochila',
    });
    expect(confirm.textContent).toBe('CONFIRMAR DESCARTE?');
    await user.click(confirm);

    expect(discardCommands).toEqual([
      { from: 'backpack', instanceId: 'ui-base-scrap' },
    ]);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(dropped).toEqual([]);
    expect(toasts.at(-1)).toEqual({
      tone: 'success',
      message: 'Descartado: Sucata ×1.',
    });
  });
});

/* -------------------------------------------------------------------------- */
/* g) equipamentos vestidos na raid                                            */
/* -------------------------------------------------------------------------- */

describe('P5.6 (g) — UI de equipamentos vestidos na raid', () => {
  it('armadura/capacete largam com clique único', async () => {
    const user = userEvent.setup();
    const armor = withExtra('ui-raid-armor', 'equip_body_armor_basic', {
      durability: 42,
    });
    const helmet = withExtra('ui-raid-helmet', 'equip_helmet_tactical', {
      durability: 17,
    });
    const { system, toasts, dropped, dropEquipmentCommands } = setup(
      {
        backpack: makeGrid(3, 3, []),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor,
            helmet,
            belt: null,
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^ARMADURA: Colete Balístico/ }),
    );
    let details = detailsRegion();
    expect(
      within(details).getByRole('button', { name: 'DESEQUIPAR ARMADURA' }),
    ).toBeTruthy();
    const dropArmor = within(details).getByRole('button', {
      name: 'Largar ARMADURA no chão',
    });
    expect(dropArmor.textContent).toBe('LARGAR NO CHÃO');
    await user.click(dropArmor);

    expect(dropEquipmentCommands).toEqual([{ slot: 'armor' }]);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual(armor);
    expect(dropped[0]?.durability).toBe(42);
    expect(system.getEquipment().armor).toBeNull();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Equipamento largado no chão: Colete Balístico.',
    });

    await user.click(
      screen.getByRole('button', { name: /^CAPACETE: Capacete Tático/ }),
    );
    details = detailsRegion();
    const dropHelmet = within(details).getByRole('button', {
      name: 'Largar CAPACETE no chão',
    });
    await user.click(dropHelmet);

    expect(dropEquipmentCommands).toEqual([
      { slot: 'armor' },
      { slot: 'helmet' },
    ]);
    expect(dropped).toHaveLength(2);
    expect(dropped[1]).toEqual(helmet);
    expect(dropped[1]?.durability).toBe(17);
    expect(system.getEquipment().helmet).toBeNull();
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Equipamento largado no chão: Capacete Tático.',
    });
  });

  it('mochila com conteúdo exige 2 cliques: 1º não emite, 2º emite cmd:dropEquippedEquipment', async () => {
    const user = userEvent.setup();
    const { system, toasts, dropped, dropEquipmentCommands } = setup(
      {
        backpack: makeGrid(3, 3, [
          { instance: makeItem('ui-bag-scrap', 'loot_scrap'), x: 0, y: 0 },
        ]),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^MOCHILA: Pochete Improvisada/ }),
    );
    const details = detailsRegion();
    const dropButton = within(details).getByRole('button', {
      name: 'Largar MOCHILA no chão',
    });
    expect(dropButton.textContent).toBe('LARGAR NO CHÃO');

    await user.click(dropButton);
    expect(dropEquipmentCommands).toEqual([]);
    expect(dropped).toEqual([]);
    const confirmButton = within(details).getByRole('button', {
      name: 'Confirmar largar MOCHILA no chão',
    });
    expect(confirmButton.textContent).toBe('CONFIRMAR LARGAR?');
    expect(confirmButton.getAttribute('aria-pressed')).toBe('true');
    expect(
      within(details).getByText(/CLIQUE DE NOVO PARA LARGAR MOCHILA NO CHÃO/),
    ).toBeTruthy();

    await user.click(confirmButton);

    expect(dropEquipmentCommands).toEqual([{ slot: 'backpack' }]);
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(dropped).toHaveLength(2);
    expect(dropped.map((instance) => instance.defId).sort()).toEqual([
      'equip_backpack_pouch',
      'loot_scrap',
    ]);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mochila largada no chão: Pochete Improvisada.',
    });
  });

  it('mochila vazia larga com clique único (sem confirmação)', async () => {
    const user = userEvent.setup();
    const { system, toasts, dropped, dropEquipmentCommands } = setup(
      {
        backpack: makeGrid(3, 3, []),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^MOCHILA: Pochete Improvisada/ }),
    );
    const details = detailsRegion();
    const dropButton = within(details).getByRole('button', {
      name: 'Largar MOCHILA no chão',
    });
    await user.click(dropButton);

    expect(dropEquipmentCommands).toEqual([{ slot: 'backpack' }]);
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toEqual({
      instanceId: 'ui-raid-pouch',
      defId: 'equip_backpack_pouch',
      quantity: 1,
    });
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getMaxCarryWeightKg()).toBe(14);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Mochila largada no chão: Pochete Improvisada.',
    });
  });

  it('cinto com conteúdo exige 2 cliques: 1º não emite, 2º emite cmd:dropEquippedEquipment', async () => {
    const user = userEvent.setup();
    const { system, toasts, dropped, dropEquipmentCommands } = setup(
      {
        backpack: makeGrid(3, 3, []),
        belt: makeGrid(3, 1, [
          { instance: makeItem('ui-belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 },
        ]),
        loadout: {
          weapons: [null, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: makeItem('ui-raid-belt', 'equip_belt_basic'),
            backpack: makeItem('ui-raid-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^CINTO: Cinto Tático/ }),
    );
    const details = detailsRegion();
    expect(
      within(details).getByRole('button', { name: 'DESEQUIPAR CINTO' }),
    ).toBeTruthy();
    const dropButton = within(details).getByRole('button', {
      name: 'Largar CINTO no chão',
    });

    await user.click(dropButton);
    expect(dropEquipmentCommands).toEqual([]);
    expect(dropped).toEqual([]);
    const confirmButton = within(details).getByRole('button', {
      name: 'Confirmar largar CINTO no chão',
    });
    expect(confirmButton.textContent).toBe('CONFIRMAR LARGAR?');

    await user.click(confirmButton);

    expect(dropEquipmentCommands).toEqual([{ slot: 'belt' }]);
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getBeltGrid()).toBeNull();
    expect(dropped).toHaveLength(2);
    expect(dropped.map((instance) => instance.defId).sort()).toEqual([
      'ammo_9mm',
      'equip_belt_basic',
    ]);
    expect(toasts.at(-1)).toEqual({
      tone: 'info',
      message: 'Cinto largado no chão: Cinto Tático.',
    });
  });

  it('Base: botões de drop NÃO aparecem em arma, armadura, capacete, cinto ou mochila', async () => {
    const user = userEvent.setup();
    const rifle = withExtra('ui-base-rifle', 'weapon_rifle', {
      durability: 77,
      mods: { optic: makeItem('ui-base-optic', 'mod_optic') },
    });
    setup({
      backpack: makeGrid(3, 3, [
        { instance: makeItem('ui-base-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
      belt: makeGrid(3, 1, [
        { instance: makeItem('ui-base-belt-ammo', 'ammo_9mm', 12), x: 0, y: 0 },
      ]),
      loadout: {
        weapons: [rifle, null],
        activeIndex: 0,
        equipment: {
          armor: withExtra('ui-base-armor', 'equip_body_armor_basic', {
            durability: 42,
          }),
          helmet: withExtra('ui-base-helmet', 'equip_helmet_tactical', {
            durability: 17,
          }),
          belt: makeItem('ui-base-belt', 'equip_belt_basic'),
          backpack: makeItem('ui-base-pouch', 'equip_backpack_pouch'),
        },
      },
    });
    render(<InventoryOverlay />);

    // Arma ativa já selecionada na montagem: DESEQUIPAR existe, LARGAR não.
    let details = detailsRegion();
    expect(within(details).getByRole('button', { name: 'DESEQUIPAR' })).toBeTruthy();
    expect(within(details).queryByRole('button', { name: /Largar/i })).toBeNull();
    expect(within(details).queryByText('LARGAR NO CHÃO')).toBeNull();
    expect(
      within(details).queryByText('LARGAR NO CHÃO // RAID'),
    ).toBeNull();

    const equipmentCards: ReadonlyArray<{
      readonly card: RegExp;
      readonly unequip: string | null;
    }> = [
      { card: /^ARMADURA: Colete Balístico/, unequip: 'DESEQUIPAR ARMADURA' },
      { card: /^CAPACETE: Capacete Tático/, unequip: 'DESEQUIPAR CAPACETE' },
      { card: /^CINTO: Cinto Tático/, unequip: 'DESEQUIPAR CINTO' },
      { card: /^MOCHILA: Pochete Improvisada/, unequip: 'DESEQUIPAR MOCHILA' },
    ];

    for (const entry of equipmentCards) {
      await user.click(screen.getByRole('button', { name: entry.card }));
      details = detailsRegion();
      if (entry.unequip) {
        expect(
          within(details).getByRole('button', { name: entry.unequip }),
        ).toBeTruthy();
      }
      expect(
        within(details).queryByRole('button', { name: /Largar/i }),
      ).toBeNull();
      expect(within(details).queryByText('LARGAR NO CHÃO')).toBeNull();
      expect(
        within(details).queryByRole('button', { name: /CONFIRMAR LARGAR/i }),
      ).toBeNull();
    }
  });
});
