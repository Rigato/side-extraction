import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { fixedNow, makeGrid, makeItem, makeSave } from './helpers';

function setup(overrides: Parameters<typeof makeSave>[0] = {}) {
  const toasts: ToastPayload[] = [];
  gameBus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });

  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave(overrides),
    saveSink: null,
    now: fixedNow,
  });

  return { system, toasts };
}

function itemCard(namePattern: RegExp): HTMLElement {
  return screen.getByRole('button', { name: namePattern });
}

/** Card de item dentro de uma grade específica (evita nomes repetidos). */
function cardIn(gridLabel: RegExp, namePattern: RegExp): HTMLElement {
  const grid = screen.getByRole('group', { name: gridLabel });
  return within(grid).getByRole('button', { name: namePattern });
}

describe('InventoryWorkspace — fluxos do major v0.3.2 (T1)', () => {
  it('desequipar mochila com conteúdo é recusado; vazia volta à stash', async () => {
    const user = userEvent.setup();
    const { system, toasts } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('bag-only-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    await user.click(itemCard(/^MOCHILA:/));
    await user.click(screen.getByRole('button', { name: 'DESEQUIPAR MOCHILA' }));

    expect(toasts.at(-1)?.message).toBe('Esvazie a mochila antes de desequipar.');
    expect(system.getEquipment().backpack).not.toBeNull();

    // A recusa muda a seleção para o equipamento: reseleciona a sucata.
    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));

    // Descarta a sucata com confirmação de 2 cliques e tenta de novo.
    const discard = screen.getByRole('button', {
      name: /Descartar Sucata da mochila/i,
    });
    await user.click(discard);
    expect(
      screen.getByRole('button', { name: /Confirmar descarte de Sucata/i }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: /Confirmar descarte de Sucata/i }),
    );

    expect(system.getBackpack().items).toHaveLength(0);

    await user.click(itemCard(/^MOCHILA:/));
    await user.click(
      screen.getByRole('button', { name: 'DESEQUIPAR MOCHILA' }),
    );

    expect(system.getEquipment().backpack).toBeNull();
    expect(
      system.getStash().items.some(
        (entry) => entry.instance.defId === 'equip_backpack_basic',
      ),
    ).toBe(true);
  });

  it('equipar mochila da stash preserva o conteúdo da mochila atual', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('stash-new-bag', 'equip_backpack_basic'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('bag-keep-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    const previousId = system.getEquipment().backpack?.instanceId;
    render(<InventoryOverlay />);

    await user.click(itemCard(/^Mochila Padrão, EQUIP, quantidade 1/));
    await user.click(screen.getByRole('button', { name: /^Equipar MOCHILA$/i }));

    expect(system.getEquipment().backpack?.instanceId).toBe('stash-new-bag');
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'bag-keep-scrap',
      ),
    ).toBe(true);
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === previousId,
      ),
    ).toBe(true);
  });

  it('mid-raid: stash some, desequipar mochila recusado e sem MOVER PARA STASH', async () => {
    const user = userEvent.setup();
    const { system, toasts } = setup({
      backpack: makeGrid(8, 6, []),
    });
    system.setStashAvailable(false);
    render(<InventoryOverlay />);

    expect(screen.queryByText('STASH')).toBeNull();
    expect(screen.queryByRole('button', { name: 'MOVER PARA STASH' })).toBeNull();

    await user.click(itemCard(/^MOCHILA:/));
    await user.click(screen.getByRole('button', { name: 'DESEQUIPAR MOCHILA' }));

    expect(toasts.at(-1)).toEqual({
      tone: 'warning',
      message:
        'Só é possível desequipar a mochila no abrigo (stash indisponível durante a incursão).',
    });
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_basic');
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('cinto só aceita 1×1: recusa medkit 2×1 e move sucata por clique', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: {
        weapons: [makeItem('workspace-weapon', 'weapon_smg'), null],
        activeIndex: 0,
        equipment: {
          armor: null,
          belt: makeItem('workspace-belt', 'equip_belt_basic'),
          backpack: makeItem('workspace-backpack', 'equip_backpack_basic'),
        },
      },
      belt: makeGrid(3, 1, []),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('workspace-medkit', 'item_medkit'), x: 0, y: 0 },
        { instance: makeItem('workspace-scrap', 'loot_scrap'), x: 2, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay />);

    // 2×1: sem destino CINTO no painel; clique na célula vazia recusa.
    await user.click(cardIn(/^MOCHILA,/, /^Medkit, CONS/));
    expect(
      screen.queryByRole('button', { name: 'MOVER PARA CINTO' }),
    ).toBeNull();

    const beltGrid = screen.getByRole('group', { name: /^CINTO, grade 3 por 1$/ });
    await user.click(
      within(beltGrid).getByRole('button', { name: /CINTO linha 1, coluna 1/ }),
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'O cinto só aceita itens 1×1.',
    );
    expect(system.getBeltGrid()?.items).toHaveLength(0);

    // 1×1: botão disponível; o comando chega ao backend e a grade muda.
    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));
    await user.click(screen.getByRole('button', { name: 'MOVER PARA CINTO' }));

    expect(commands.at(-1)).toEqual({
      from: 'backpack',
      to: 'belt',
      instanceId: 'workspace-scrap',
    });
    expect(
      system.getBeltGrid()?.items.some(
        (entry) => entry.instance.instanceId === 'workspace-scrap',
      ),
    ).toBe(true);
  });

  it('clique numa célula da mochila emite moveItem com coordenadas', async () => {
    const user = userEvent.setup();
    setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('move-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));
    const bagGrid = screen.getByRole('group', {
      name: /^MOCHILA, grade 8 por 6$/,
    });
    await user.click(
      within(bagGrid).getByRole('button', {
        name: /MOCHILA linha 1, coluna 3/,
      }),
    );

    expect(commands.at(-1)).toEqual({
      from: 'backpack',
      to: 'backpack',
      instanceId: 'move-scrap',
      x: 2,
      y: 0,
    });
  });
});

describe('InventoryWorkspace — ORDENAR (WP0.2)', () => {
  it('publica cmd:sortGrid da stash e da mochila pelo cabeçalho', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('sort-ammo-a', 'ammo_9mm', 50), x: 2, y: 2 },
        { instance: makeItem('sort-ammo-b', 'ammo_9mm', 40), x: 0, y: 3 },
        { instance: makeItem('sort-scrap', 'loot_scrap'), x: 5, y: 5 },
      ]),
    });
    const commands: GameEventMap['cmd:sortGrid'][] = [];
    gameBus.on('cmd:sortGrid', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay />);

    const stashPanel = screen.getByRole('region', { name: /^STASH/ });
    const stashSort = within(stashPanel).getByRole('button', {
      name: 'Ordenar stash',
    });
    expect((stashSort as HTMLButtonElement).disabled).toBe(false);
    await user.click(stashSort);

    expect(commands).toEqual([{ target: 'stash' }]);
    const stash = system.getStash();
    expect(
      stash.items.filter((entry) => entry.instance.defId === 'ammo_9mm'),
    ).toHaveLength(1);

    const bagPanel = screen.getByRole('region', { name: /^MOCHILA/ });
    await user.click(
      within(bagPanel).getByRole('button', { name: 'Ordenar mochila' }),
    );
    expect(commands.at(-1)).toEqual({ target: 'backpack' });
    expect(system.getBackpack().items[0]?.instance.defId).toBe('ammo_9mm');
  });

  it('ORDENAR fica desabilitado com 0 ou 1 item na grade', () => {
    setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('only-stash', 'loot_scrap'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('only-bag', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    const stashSort = within(
      screen.getByRole('region', { name: /^STASH/ }),
    ).getByRole('button', { name: 'Ordenar stash' });
    const bagSort = within(
      screen.getByRole('region', { name: /^MOCHILA/ }),
    ).getByRole('button', { name: 'Ordenar mochila' });

    expect((stashSort as HTMLButtonElement).disabled).toBe(true);
    expect((bagSort as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('InventoryWorkspace — desmontagem em campo (WP1.3)', () => {
  it('DESMONTAR da mochila converte a pistola em sucata após 2 cliques', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('bag-pistol', 'weapon_pistol'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm, ARMA/));
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm da mochila' }),
    );
    expect(system.getBackpack().items).toHaveLength(1);

    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );

    expect(system.getBackpack().items).toHaveLength(2);
    expect(
      system.getBackpack().items.every((entry) => entry.instance.defId === 'loot_scrap'),
    ).toBe(true);
  });

  it('itens da stash não oferecem DESMONTAR', async () => {
    const user = userEvent.setup();
    setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('stash-pistol', 'weapon_pistol'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^STASH,/, /^Pistola 9mm, ARMA/));
    expect(screen.queryByRole('button', { name: /Desmontar Pistola/ })).toBeNull();
  });
});
