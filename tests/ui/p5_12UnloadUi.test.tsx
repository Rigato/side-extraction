/**
 * P5.12 WP3 — UI de inspeção/descarga do carregador.
 *
 * Cobre `ItemDetails` (contador CARREGADOR: X / Y, botão DESCARREGAR e estado
 * vazio desabilitado) e o fluxo real em `InventoryOverlay`/`ContainerOverlay`
 * com `InventorySystem` + gameBus: arma ativa/inativa, na mochila, na stash e
 * na Caixa (sem botão).
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Container,
  type ContainerDefinition,
} from '../../src/game/entities/Container';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import {
  ITEM_DEFS,
  type InventoryGrid,
  type ItemInstance,
} from '../../src/shared/items';
import type { SaveData } from '../../src/shared/persistence';
import { ContainerOverlay } from '../../src/ui/container/ContainerOverlay';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { ItemDetails } from '../../src/ui/inventory/ItemDetails';
import {
  fixedNow,
  makeGrid,
  makeItem,
  makeSave,
} from './helpers';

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

function weaponItem(
  instanceId: string,
  defId: ItemInstance['defId'],
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { ...makeItem(instanceId, defId), ...extra };
}

function detailsRegion(): HTMLElement {
  return screen.getByRole('region', { name: 'Item e detalhes' });
}

function cardIn(gridLabel: RegExp, namePattern: RegExp): HTMLElement {
  const grid = screen.getByRole('group', { name: gridLabel });
  return within(grid).getByRole('button', { name: namePattern });
}

function countAmmoIn(grid: InventoryGrid, defId: string): number {
  return grid.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

interface SetupOptions {
  readonly raid?: boolean;
}

interface SetupResult {
  readonly system: InventorySystem;
  readonly toasts: ToastPayload[];
  readonly commands: GameEventMap['cmd:unloadWeapon'][];
}

function setup(
  overrides: Partial<SaveData> = {},
  options: SetupOptions = {},
): SetupResult {
  const toasts: ToastPayload[] = [];
  const commands: GameEventMap['cmd:unloadWeapon'][] = [];
  gameBus.on('ui:toast', (payload) => toasts.push(payload));
  gameBus.on('cmd:unloadWeapon', (payload) => commands.push(payload));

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
  return { system, toasts, commands };
}

/* -------------------------------------------------------------------------- */
/* ItemDetails isolado                                                        */
/* -------------------------------------------------------------------------- */

describe('P5.12 UI — ItemDetails: CARREGADOR e botão DESCARREGAR', () => {
  it('mostra CARREGADOR: X / Y, botão DESCARREGAR com aria e dispara callback', async () => {
    const user = userEvent.setup();
    const onUnload = vi.fn();
    const weapon = weaponItem('ui-detail-pistol', 'weapon_pistol', {
      ammoInMagazine: 5,
    });
    const { container } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="backpack"
        onUnloadWeapon={onUnload}
      />,
    );

    expect(container.textContent).toContain('CARREGADOR: 5 / 12');
    expect(screen.getByText('MUNIÇÃO NO CARREGADOR')).toBeTruthy();
    const button = screen.getByRole('button', {
      name: 'Descarregar 5 munições 9mm do carregador',
    });
    expect(button.textContent).toBe('DESCARREGAR (5× 9mm)');
    await user.click(button);
    expect(onUnload).toHaveBeenCalledTimes(1);
  });

  it('com ammoInMagazine 0 mostra CARREGADOR VAZIO desabilitado e não chama callback', async () => {
    const user = userEvent.setup();
    const onUnload = vi.fn();
    const weapon = weaponItem('ui-detail-empty', 'weapon_pistol', {
      ammoInMagazine: 0,
    });
    const { container } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="backpack"
        onUnloadWeapon={onUnload}
      />,
    );

    expect(container.textContent).toContain('CARREGADOR: 0 / 12');
    const empty = screen.getByRole('button', {
      name: 'Carregador vazio',
    }) as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    expect(empty.textContent).toBe('CARREGADOR VAZIO');
    await user.click(empty);
    expect(onUnload).not.toHaveBeenCalled();
  });

  it('sem callback (caixa/cofre/cinto) mostra só o contador e nenhum botão', () => {
    const weapon = weaponItem('ui-detail-no-cb', 'weapon_pistol', {
      ammoInMagazine: 5,
    });
    const { container } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="stash"
      />,
    );

    expect(container.textContent).toContain('CARREGADOR: 5 / 12');
    expect(screen.queryByRole('button', { name: /Descarregar/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Carregador vazio' })).toBeNull();
    expect(container.textContent).not.toContain('MUNIÇÃO NO CARREGADOR');
  });

  it('mod_extended_mag mostra a capacidade efetiva no contador e no botão', () => {
    const weapon = weaponItem('ui-detail-ext', 'weapon_pistol', {
      ammoInMagazine: 15,
      mods: { magazine: makeItem('ui-detail-ext-mod', 'mod_extended_mag') },
    });
    const { container } = render(
      <ItemDetails
        item={{ instance: weapon, x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="backpack"
        onUnloadWeapon={vi.fn()}
      />,
    );

    expect(container.textContent).toContain('CARREGADOR: 15 / 18');
    const button = screen.getByRole('button', {
      name: 'Descarregar 15 munições 9mm do carregador',
    });
    expect(button.textContent).toBe('DESCARREGAR (15× 9mm)');
  });
});

/* -------------------------------------------------------------------------- */
/* InventoryOverlay real com InventorySystem                                  */
/* -------------------------------------------------------------------------- */

describe('P5.12 UI — InventoryOverlay real: ativa, inativa, mochila e stash', () => {
  it('arma ativa (slot 0, raid): clique descarrega, atualiza para 0 / 12 e mostra CARREGADOR VAZIO', async () => {
    const user = userEvent.setup();
    const weapon = weaponItem('ui-eq-pistol', 'weapon_pistol', {
      ammoInMagazine: 4,
    });
    const { system, commands } = setup(
      {
        stash: makeGrid(12, 8, []),
        backpack: makeGrid(3, 3, []),
        belt: makeGrid(3, 1, []),
        loadout: {
          weapons: [weapon, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-eq-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    const details = detailsRegion();
    expect(details.textContent).toContain('CARREGADOR: 4 / 12');
    const unload = within(details).getByRole('button', {
      name: 'Descarregar 4 munições 9mm do carregador',
    });
    expect(unload.textContent).toBe('DESCARREGAR (4× 9mm)');

    await user.click(unload);

    expect(commands).toEqual([{ source: 'weaponSlot', slot: 0 }]);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(0);
    expect(countAmmoIn(system.getBackpack(), 'ammo_9mm')).toBe(4);
    await waitFor(() => {
      expect(details.textContent).toContain('CARREGADOR: 0 / 12');
    });
    const empty = within(details).getByRole('button', {
      name: 'Carregador vazio',
    }) as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    expect(empty.textContent).toBe('CARREGADOR VAZIO');

    await user.click(empty);
    expect(commands).toHaveLength(1);
  });

  it('arma no slot 1 (inativo → selecionado): emite payload {slot: 1} e preserva o slot 0', async () => {
    const user = userEvent.setup();
    const slot0 = weaponItem('ui-slot0-pistol', 'weapon_pistol', {
      ammoInMagazine: 5,
    });
    const slot1 = weaponItem('ui-slot1-smg', 'weapon_smg', {
      ammoInMagazine: 7,
    });
    const { system, commands } = setup({
      stash: makeGrid(12, 8, []),
      backpack: makeGrid(6, 5, []),
      belt: makeGrid(3, 1, []),
      loadout: {
        weapons: [slot0, slot1],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ui-bag-basic', 'equip_backpack_basic'),
        },
      },
    });
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^ARMA 2: SMG 9mm/ }),
    );
    const details = detailsRegion();
    await waitFor(() => {
      expect(details.textContent).toContain('CARREGADOR: 7 / 28');
    });
    await user.click(
      within(details).getByRole('button', {
        name: 'Descarregar 7 munições 9mm do carregador',
      }),
    );

    expect(commands).toEqual([{ source: 'weaponSlot', slot: 1 }]);
    expect(system.getWeaponSlots()[0]?.ammoInMagazine).toBe(5);
    expect(system.getWeaponSlots()[1]?.ammoInMagazine).toBe(0);
    expect(countAmmoIn(system.getBackpack(), 'ammo_9mm')).toBe(7);
  });

  it('arma na mochila (Base): emite {source: backpack, instanceId} e atualiza contador/grade', async () => {
    const user = userEvent.setup();
    const bagWeapon = weaponItem('ui-bag-pistol', 'weapon_pistol', {
      ammoInMagazine: 6,
    });
    const { system, commands } = setup({
      stash: makeGrid(12, 8, []),
      backpack: makeGrid(6, 5, [
        { instance: bagWeapon, x: 0, y: 0 },
      ]),
      belt: makeGrid(3, 1, []),
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ui-bag-basic', 'equip_backpack_basic'),
        },
      },
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm, ARMA/));
    const details = detailsRegion();
    expect(details.textContent).toContain('CARREGADOR: 6 / 12');
    await user.click(
      within(details).getByRole('button', {
        name: 'Descarregar 6 munições 9mm do carregador',
      }),
    );

    expect(commands).toEqual([
      { source: 'backpack', instanceId: 'ui-bag-pistol' },
    ]);
    expect(
      system
        .getBackpack()
        .items.find((entry) => entry.instance.instanceId === 'ui-bag-pistol')
        ?.instance.ammoInMagazine,
    ).toBe(0);
    expect(countAmmoIn(system.getBackpack(), 'ammo_9mm')).toBe(6);
    await waitFor(() => {
      expect(details.textContent).toContain('CARREGADOR: 0 / 12');
    });
  });

  it('arma na stash (Base): emite {source: stash, instanceId} e adiciona munição à stash', async () => {
    const user = userEvent.setup();
    const stashWeapon = weaponItem('ui-stash-pistol', 'weapon_pistol', {
      ammoInMagazine: 5,
    });
    const { system, commands } = setup({
      stash: makeGrid(12, 8, [
        { instance: stashWeapon, x: 0, y: 0 },
      ]),
      backpack: makeGrid(6, 5, []),
      belt: makeGrid(3, 1, []),
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ui-bag-basic', 'equip_backpack_basic'),
        },
      },
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^STASH,/, /^Pistola 9mm, ARMA/));
    const details = detailsRegion();
    expect(details.textContent).toContain('CARREGADOR: 5 / 12');
    await user.click(
      within(details).getByRole('button', {
        name: 'Descarregar 5 munições 9mm do carregador',
      }),
    );

    expect(commands).toEqual([
      { source: 'stash', instanceId: 'ui-stash-pistol' },
    ]);
    expect(
      system
        .getStash()
        .items.find((entry) => entry.instance.instanceId === 'ui-stash-pistol')
        ?.instance.ammoInMagazine,
    ).toBe(0);
    expect(countAmmoIn(system.getStash(), 'ammo_9mm')).toBe(5);
    await waitFor(() => {
      expect(details.textContent).toContain('CARREGADOR: 0 / 12');
    });
    expect(
      within(details).getByRole('button', { name: 'Carregador vazio' }),
    ).toBeTruthy();
  });

  it('arma com ammoInMagazine 0 já na seleção inicial não emite comando', async () => {
    const user = userEvent.setup();
    const weapon = weaponItem('ui-eq-empty', 'weapon_pistol', {
      ammoInMagazine: 0,
    });
    const { commands } = setup(
      {
        stash: makeGrid(12, 8, []),
        backpack: makeGrid(3, 3, []),
        belt: makeGrid(3, 1, []),
        loadout: {
          weapons: [weapon, null],
          activeIndex: 0,
          equipment: {
            armor: null,
            helmet: null,
            belt: null,
            backpack: makeItem('ui-eq-pouch', 'equip_backpack_pouch'),
          },
        },
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    const details = detailsRegion();
    expect(details.textContent).toContain('CARREGADOR: 0 / 12');
    const empty = within(details).getByRole('button', {
      name: 'Carregador vazio',
    }) as HTMLButtonElement;
    expect(empty.disabled).toBe(true);
    await user.click(empty);
    expect(commands).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* Caixa — sem botão DESCARREGAR                                              */
/* -------------------------------------------------------------------------- */

describe('P5.12 UI — ContainerOverlay (Caixa) mostra contador sem DESCARREGAR', () => {
  it('arma selecionada na caixa exibe CARREGADOR: X / Y e nenhum botão de descarga', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      stash: makeGrid(12, 8, []),
      backpack: makeGrid(6, 5, []),
      belt: makeGrid(3, 1, []),
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ui-bag-basic', 'equip_backpack_basic'),
        },
      },
    });

    const definition: ContainerDefinition = {
      id: 'p512-ui-crate',
      title: 'Caixa P5.12',
      x: 0,
      y: 0,
      seed: 512,
      tableId: 'common_crate',
      grid: { w: 8, h: 4 },
    };
    const container = new Container(definition, { inventory: system });
    containers.push(container);
    const boxWeapon = weaponItem('ui-box-pistol', 'weapon_pistol', {
      ammoInMagazine: 7,
    });
    container.loot.replaceContent({
      width: 8,
      height: 4,
      items: [{ instance: boxWeapon, x: 0, y: 0 }],
    });
    expect(container.open()).toBe(true);

    render(<ContainerOverlay />);
    const boxGrid = screen.getByRole('group', { name: /^CAIXA, grade 8 por 4/ });
    await user.click(
      within(boxGrid).getByRole('button', { name: /^Pistola 9mm, ARMA/ }),
    );

    const details = detailsRegion();
    expect(details.textContent).toContain('CARREGADOR: 7 / 12');
    expect(
      within(details).queryByRole('button', { name: /Descarregar/i }),
    ).toBeNull();
    expect(
      within(details).queryByRole('button', { name: 'Carregador vazio' }),
    ).toBeNull();
    expect(details.textContent).not.toContain('MUNIÇÃO NO CARREGADOR');
  });
});
