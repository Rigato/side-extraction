import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap, ToastPayload } from '../../src/shared/events';
import type { GridItem, ItemInstance } from '../../src/shared/items';
import { gameBus } from '../../src/shared/gameBus';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { InventoryWorkspace } from '../../src/ui/inventory/InventoryWorkspace';
import { fixedNow, makeGrid, makeInventoryState, makeItem, makeSave } from './helpers';

function setup(
  overrides: Parameters<typeof makeSave>[0] = {},
  options: { raid?: boolean } = {},
) {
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
  // O backend decide o modo: incursão = stash travada + run ativa.
  if (options.raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }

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

    expect(toasts.at(-1)?.message).toBe(
      'Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO.',
    );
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
    // P5.3: o kit inicial agora usa a Pochete Improvisada (3×3 / 12 kg).
    expect(
      system.getStash().items.some(
        (entry) => entry.instance.defId === 'equip_backpack_pouch',
      ),
    ).toBe(true);
  });

  it('WP3.1: Quick-Stack no cabeçalho da Mochila move itens repetidos para a Stash e desabilita depois', async () => {
    const user = userEvent.setup();
    const { system, toasts } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-ammo', 'ammo_9mm', 50), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('b-ammo', 'ammo_9mm', 100), x: 0, y: 0 },
        { instance: makeItem('b-med', 'item_medkit'), x: 1, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    const quickStack = screen.getByRole('button', {
      name: /Quick-Stack mochila/i,
    }) as HTMLButtonElement;
    expect(quickStack.disabled).toBe(false);
    // Fallback SVG de icon_quick_stack quando o catálogo não está publicado.
    expect(within(quickStack).getByRole('img', { name: 'Quick-Stack' })).toBeTruthy();

    await user.click(quickStack);

    expect(system.getBackpack().items.some((e) => e.instance.defId === 'ammo_9mm')).toBe(false);
    expect(
      system
        .getStash()
        .items.filter((e) => e.instance.defId === 'ammo_9mm')
        .map((e) => e.instance.quantity)
        .sort((a, b) => a - b),
    ).toEqual([30, 120]);
    // Medkit sem par na stash permanece na mochila.
    expect(system.getBackpack().items.some((e) => e.instance.defId === 'item_medkit')).toBe(true);
    expect(toasts.at(-1)?.message).toContain('Quick-Stack');
    expect(
      (screen.getByRole('button', { name: /Quick-Stack mochila/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('WP3.1: Quick-Stack fica desabilitado sem par na Stash e com a Stash indisponível (raid)', () => {
    const noPair = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-med', 'item_medkit'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('b-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);
    expect(
      (screen.getByRole('button', { name: /Quick-Stack mochila/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    noPair.system.dispose();
  });

  it('WP3.1: Quick-Stack em raid (stash indisponível) não é renderizado', () => {
    const { system } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-ammo', 'ammo_9mm', 50), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('b-ammo', 'ammo_9mm', 40), x: 0, y: 0 },
      ]),
    });
    system.setStashAvailable(false);
    render(<InventoryOverlay />);
    expect(
      screen.queryByRole('button', { name: /Quick-Stack/i }),
    ).toBeNull();
    expect(document.body.textContent).not.toContain('QUICK-STACK');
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

    // P5.3: `equip_backpack_basic` agora se chama Mochila Tática.
    await user.click(itemCard(/^Mochila Tática, EQUIP, quantidade 1/));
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

  it('mid-raid: stash some, desequipar mochila vazia larga no chão e sem MOVER PARA STASH', async () => {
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
      tone: 'info',
      message: 'Mochila largada no chão: Pochete Improvisada.',
    });
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getMaxCarryWeightKg()).toBe(14);
  });

  it('cinto só aceita 1×1: clique no vazio deseleciona (sem recusa) e o botão MOVER PARA CINTO move a sucata', async () => {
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
        { instance: makeItem('workspace-medkit-large', 'item_medkit_large'), x: 0, y: 0 },
        { instance: makeItem('workspace-scrap', 'loot_scrap'), x: 2, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });
    render(<InventoryOverlay />);

    // 2×1: sem destino CINTO no painel.
    await user.click(cardIn(/^MOCHILA,/, /^Medkit Tático, CONS/));
    expect(
      screen.queryByRole('button', { name: 'MOVER PARA CINTO' }),
    ).toBeNull();

    // P5.5: clicar na célula vazia do cinto APENAS deseleciona — sem reject
    // ("O cinto só aceita itens 1×1."), sem sfx de recusa e sem comando.
    const beltGrid = screen.getByRole('group', { name: /^CINTO, grade 3 por 1$/ });
    await user.click(
      within(beltGrid).getByRole('button', { name: /CINTO linha 1, coluna 1/ }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Item e detalhes' })).getByText(
        'SELECIONE UM ITEM',
      ),
    ).toBeTruthy();
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(commands).toEqual([]);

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

  it('P5.5: clique numa célula vazia da mochila só deseleciona, sem cmd:moveItem', async () => {
    const user = userEvent.setup();
    const { system } = setup({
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
    expect(
      screen.getByRole('region', { name: 'Item e detalhes' }).textContent,
    ).toContain('Sucata');

    const bagGrid = screen.getByRole('group', {
      name: /^MOCHILA, grade 8 por 6$/,
    });
    await user.click(
      within(bagGrid).getByRole('button', {
        name: /MOCHILA linha 1, coluna 3/,
      }),
    );

    expect(commands).toEqual([]);
    expect(
      screen.getByRole('region', { name: 'Item e detalhes' }).textContent,
    ).toContain('SELECIONE UM ITEM');
    // A sucata permanece na célula original — nada foi movido ou mesclado.
    expect(
      system.getBackpack().items.some(
        (entry) =>
          entry.instance.instanceId === 'move-scrap' &&
          entry.x === 0 &&
          entry.y === 0,
      ),
    ).toBe(true);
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
    const { system } = setup(
      {
        backpack: makeGrid(8, 6, [
          { instance: makeItem('bag-pistol', 'weapon_pistol'), x: 0, y: 0 },
          // WP4.7: campo exige Multitool com carga na própria mochila.
          { instance: makeItem('bag-multitool', 'item_multitool'), x: 4, y: 0 },
        ]),
      },
      { raid: true },
    );
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm, ARMA/));
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm da mochila' }),
    );
    expect(system.getBackpack().items).toHaveLength(2);

    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );

    // WP1: `loot_scrap` agora empilha até 3 — as 2 sucatas cabem numa pilha
    // única (antes eram 2 instâncias). O contrato é o rendimento total.
    expect(
      system
        .getBackpack()
        .items.some((entry) => entry.instance.defId === 'weapon_pistol'),
    ).toBe(false);
    expect(
      system
        .getBackpack()
        .items.filter((entry) => entry.instance.defId === 'loot_scrap')
        .reduce((total, entry) => total + entry.instance.quantity, 0),
    ).toBe(2);
    // A Multitool permanece, agora com 2 das 3 cargas.
    expect(
      system.getBackpack().items.find((entry) => entry.instance.defId === 'item_multitool')
        ?.instance.durability,
    ).toBe(2);
  });

  it('desmonta 2 armaduras leves iguais via 2 cliques cada na mesma run', async () => {
    const user = userEvent.setup();
    const reserved = new Set([
      '4,0', '5,0', '4,1', '5,1',
      '0,0', '1,0', '0,1', '1,1',
      '2,0',
    ]);
    const items: GridItem[] = [];
    let card = 0;
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        if (reserved.has(`${x},${y}`)) {
          continue;
        }
        card += 1;
        items.push({
          instance: makeItem(`card-${card}`, 'item_keycard'),
          x,
          y,
        });
      }
    }
    items.push({
      instance: makeItem('ui-armor-first', 'equip_body_armor_light'),
      x: 4,
      y: 0,
    });
    items.push({
      instance: makeItem('ui-armor-second', 'equip_body_armor_light'),
      x: 0,
      y: 0,
    });
    // A ferramenta ocupa a célula extra reservada em (2,0); o rendimento de
    // campo (2 sucatas + 1 eletrônico, agora 1×1 e empilhável) cabe nas
    // células liberadas.
    items.push({
      instance: makeItem('ui-multitool', 'item_multitool'),
      x: 2,
      y: 0,
    });
    const { system } = setup({ backpack: makeGrid(8, 6, items) }, { raid: true });
    render(<InventoryOverlay />);
    const bag = () => screen.getByRole('group', { name: /^MOCHILA/ });
    const armorCards = () =>
      within(bag()).getAllByRole('button', { name: /^Armadura Leve, EQUIP/ });

    await user.click(armorCards()[0]!);
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Armadura Leve da mochila' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Armadura Leve' }),
    );
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'ui-armor-first',
      ),
    ).toBe(false);

    // A segunda instância idêntica precisa rearmar e confirmar do zero.
    await user.click(armorCards()[0]!);
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Armadura Leve da mochila' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Armadura Leve' }),
    );
    expect(
      system.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'ui-armor-second',
      ),
    ).toBe(false);
    expect(
      system.getBackpack().items.every(
        (entry) => entry.instance.defId !== 'equip_body_armor_light',
      ),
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

describe('InventoryWorkspace — reparo só no Abrigo (WP2.1)', () => {
  it('InventoryOverlay do TAB não mostra REPARAR mesmo com arma danificada', async () => {
    const damaged = { ...makeItem('ws-damaged', 'weapon_smg'), durability: 100 };
    const { system } = setup({
      loadout: {
        weapons: [damaged, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: makeItem('ws-bag', 'equip_backpack_basic'),
        },
      },
    });
    render(<InventoryOverlay />);

    expect(await screen.findByText('DURABILIDADE')).toBeTruthy();
    // P6.4: SMG 300 → 240; 100/240 = 42%.
    expect(screen.getByText('100/240 · 42%')).toBeTruthy();
    expect(screen.queryByText('REPARO // ABRIGO')).toBeNull();
    expect(screen.queryByRole('button', { name: /Reparar/ })).toBeNull();
    expect(system.getEquippedWeapon()?.durability).toBe(100);
  });
});

describe('InventoryWorkspace — WP2.1 5º slot stock e arma 7.62', () => {
  it('mostra 5 sockets no arma, acopla e desacopla coronha pela UI', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: {
        weapons: [makeItem('workspace-rifle', 'weapon_rifle'), null],
        activeIndex: 0,
        equipment: {
          armor: null,
          belt: makeItem('workspace-belt', 'equip_belt_basic'),
          backpack: makeItem('workspace-backpack', 'equip_backpack_basic'),
        },
      },
      belt: makeGrid(3, 1, []),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('workspace-stock', 'mod_stock_light'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^ARMA 1: Rifle de Assalto 7.62/ }),
    );
    expect(screen.getByText('7.62')).toBeTruthy();
    expect(screen.getByText('0/5 MODS')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Acoplar em / })).toHaveLength(5);

    // Seleciona a coronha na mochila e acopla no socket CORONHA.
    await user.click(cardIn(/^MOCHILA,/, /Coronha Leve, MOD/));
    const attachStock = screen.getByRole('button', {
      name: 'Acoplar em CORONHA',
    }) as HTMLButtonElement;
    expect(attachStock.disabled).toBe(false);
    await user.click(attachStock);

    expect(system.getAttachedMods().stock?.defId).toBe('mod_stock_light');
    await user.click(
      screen.getByRole('button', { name: /^ARMA 1: Rifle de Assalto 7.62/ }),
    );
    expect(screen.getByText('1/5 MODS')).toBeTruthy();
    const detachStock = screen.getByRole('button', { name: 'Remover CORONHA' });
    await user.click(detachStock);
    expect(system.getAttachedMods().stock).toBeNull();
  });

  it('exibe calibre 40mm e ícone com fallback para o lança-granadas', async () => {
    const user = userEvent.setup();
    setup({
      loadout: {
        weapons: [makeItem('workspace-launcher', 'weapon_grenade_launcher'), null],
        activeIndex: 0,
        equipment: {
          armor: null,
          belt: makeItem('workspace-belt', 'equip_belt_basic'),
          backpack: makeItem('workspace-backpack', 'equip_backpack_basic'),
        },
      },
      belt: makeGrid(3, 1, []),
      backpack: makeGrid(8, 6, []),
    });
    const { container } = render(<InventoryOverlay />);

    await user.click(
      screen.getByRole('button', { name: /^ARMA 1: Lança-Granadas 40mm/ }),
    );
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('CALIBRE');
    expect(details.textContent).toContain('40mm');

    const imgs = details.querySelectorAll('img');
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      fireEvent.error(img);
    }
    expect(details.querySelector('img')).toBeNull();
    expect(details.querySelector('svg')).not.toBeNull();
    expect(details.textContent).toContain('40mm');
    expect(container.textContent).toContain('CINTO');
  });
});


describe('InventoryWorkspace — P2.1 capacete, tiers e ícones', () => {
  it('equipa e desequipa capacete tático pelo slot CAPACETE', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('ws-helmet', 'equip_helmet_tactical'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    render(<InventoryOverlay />);

    expect(screen.getByRole('button', { name: 'CAPACETE: vazio' })).toBeTruthy();
    await user.click(cardIn(/^STASH,/, /^Capacete Tático, EQUIP/));
    await user.click(screen.getByRole('button', { name: /^Equipar CAPACETE$/i }));

    expect(system.getEquipment().helmet?.defId).toBe('equip_helmet_tactical');
    const helmetCard = screen.getByRole('button', {
      name: /^CAPACETE: Capacete Tático/,
    });
    await user.click(helmetCard);
    await user.click(screen.getByRole('button', { name: 'DESEQUIPAR CAPACETE' }));
    expect(system.getEquipment().helmet).toBeNull();
  });

  it('máscara de gás mostra resistência a gás no detalhe', async () => {
    const user = userEvent.setup();
    setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('ws-mask', 'equip_gas_mask'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^STASH,/, /^Máscara de Gás, EQUIP/));
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('GÁS');
    expect(details.textContent).toContain('85% RESIST.');
    expect(screen.getByRole('button', { name: /^Equipar CAPACETE$/i })).toBeTruthy();
  });

  it('cinto T2 equipado pela UI cresce a grade para 4×1', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('ws-belt-t2', 'equip_belt_t2'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^STASH,/, /^Cinto Reforçado, EQUIP/));
    await user.click(screen.getByRole('button', { name: /^Equipar CINTO$/i }));

    expect(system.getEquipment().belt?.defId).toBe('equip_belt_t2');
    expect(screen.getByRole('group', { name: /^CINTO, grade 4 por 1$/ })).toBeTruthy();
  });

  it('armadura pesada usa ícone do catálogo e cai em SVG no erro', async () => {
    const user = userEvent.setup();
    setup({
      stash: makeGrid(12, 8, [
        { instance: makeItem('ws-heavy', 'equip_body_armor_heavy'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    const { container } = render(<InventoryOverlay />);

    await user.click(cardIn(/^STASH,/, /^Armadura Pesada, EQUIP/));
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('50% DANO');

    const imgs = details.querySelectorAll('img');
    expect(imgs.length).toBeGreaterThan(0);
    expect(imgs[0]?.getAttribute('src')).toContain('assets/ui/icons/icon_armor_heavy.png');
    for (const img of imgs) {
      fireEvent.error(img);
    }
    expect(details.querySelector('img')).toBeNull();
    expect(details.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toContain('STASH');
  });
});

describe('InventoryWorkspace — WP2.1 carga de demolição em raid', () => {
  it('mostra PLANTAR na mochila e emite cmd:useItem por teclado/ponteiro', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('ws-breach', 'item_breach_charge'), x: 0, y: 0 },
      ]),
    });
    system.setStashAvailable(false);

    const commands: GameEventMap['cmd:useItem'][] = [];
    const unsubscribe = gameBus.on('cmd:useItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<InventoryOverlay />);
      await user.click(cardIn(/^MOCHILA,/, /^Carga de Demolição, EXPL/));

      const details = screen.getByRole('region', { name: 'Item e detalhes' });
      expect(details.textContent).toContain('TEMPORIZADOR');
      expect(details.textContent).toContain('4,0 s');

      const plant = screen.getByRole('button', { name: 'PLANTAR' });
      plant.focus();
      await user.keyboard('{Enter}');

      expect(commands).toEqual([{ instanceId: 'ws-breach' }]);
      expect(system.getBackpack().items).toHaveLength(0);
    } finally {
      unsubscribe();
    }
  });

  it('clicar em PLANTAR também envia o comando da carga', async () => {
    const user = userEvent.setup();
    setup({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('ws-breach-click', 'item_breach_charge'), x: 0, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:useItem'][] = [];
    const unsubscribe = gameBus.on('cmd:useItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<InventoryOverlay />);
      await user.click(cardIn(/^MOCHILA,/, /^Carga de Demolição, EXPL/));
      await user.click(screen.getByRole('button', { name: 'PLANTAR' }));
      expect(commands).toEqual([{ instanceId: 'ws-breach-click' }]);
    } finally {
      unsubscribe();
    }
  });
});


describe('InventoryWorkspace — slots de mod por arma (P5.2 #4)', () => {
  function pistolLoadout(weaponMods?: ItemInstance['mods']) {
    return {
      weapons: [
        {
          ...makeItem('ws-pistol', 'weapon_pistol'),
          ...(weaponMods ? { mods: weaponMods } : {}),
        },
        null,
      ] as [ReturnType<typeof makeItem>, null],
      activeIndex: 0 as const,
      equipment: {
        armor: null,
        helmet: null,
        belt: makeItem('ws-pistol-belt', 'equip_belt_basic'),
        backpack: makeItem('ws-pistol-backpack', 'equip_backpack_basic'),
      },
    };
  }

  it('pistola omite CORONHA/UNDERBARREL (zero N/A) e não emite attach em duplo clique incompatível', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: pistolLoadout(),
      belt: makeGrid(3, 1, []),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('ws-mod-grip', 'mod_foregrip'), x: 0, y: 0 },
        { instance: makeItem('ws-mod-stock', 'mod_stock_light'), x: 1, y: 0 },
        { instance: makeItem('ws-mod-optic', 'mod_optic'), x: 2, y: 0 },
      ]),
    });
    const attachCommands: GameEventMap['cmd:attachMod'][] = [];
    gameBus.on('cmd:attachMod', (payload) => {
      attachCommands.push(payload);
    });

    render(<InventoryOverlay />);
    await user.click(
      screen.getByRole('button', { name: /^ARMA 1: Pistola 9mm/ }),
    );

    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(within(details).getByText('0/3 MODS')).toBeTruthy();
    expect(
      within(details).queryByRole('button', {
        name: 'Slot CORONHA indisponível nesta arma',
      }),
    ).toBeNull();
    expect(
      within(details).queryByRole('button', {
        name: 'Slot UNDERBARREL indisponível nesta arma',
      }),
    ).toBeNull();
    expect(within(details).queryByText('N/A')).toBeNull();
    expect(
      within(details).queryByRole('button', { name: 'Acoplar em CORONHA' }),
    ).toBeNull();
    expect(
      within(details).queryByRole('button', { name: 'Acoplar em UNDERBARREL' }),
    ).toBeNull();
    for (const label of ['MUZZLE', 'OPTIC', 'MAGAZINE']) {
      expect(
        within(details).getByRole('button', { name: `Acoplar em ${label}` }),
      ).toBeTruthy();
    }
    expect(
      within(details).getAllByRole('button', { name: /^Acoplar em / }),
    ).toHaveLength(3);

    // Painel ACOPLAR NA ARMA ATIVA do mod em mãos filtra só slots suportados.
    await user.click(cardIn(/^MOCHILA,/, /^Coronha Leve, MOD/));
    expect(
      within(details).queryByRole('button', {
        name: 'N/A · CORONHA não suportado por Pistola 9mm',
      }),
    ).toBeNull();
    expect(within(details).queryByText('N/A')).toBeNull();
    const modPanelButtons = within(details).getAllByRole('button', {
      name: /^(Acoplar em|Incompatível:)/,
    });
    expect(modPanelButtons).toHaveLength(3);
    for (const button of modPanelButtons) {
      fireEvent.click(button);
    }
    expect(attachCommands).toEqual([]);

    // Duplo clique em mod de slot incompatível recusa sem emitir cmd:attachMod.
    await user.dblClick(cardIn(/^MOCHILA,/, /^Coronha Leve, MOD/));
    expect(attachCommands).toEqual([]);
    expect(screen.getByRole('alert').textContent).toContain(
      'Slot CORONHA não suportado pela arma ativa.',
    );
    expect(system.getAttachedMods().stock).toBeNull();

    // Slot suportado continua acoplando normalmente (OPTIC da pistola).
    await user.click(cardIn(/^MOCHILA,/, /^Mira óptica, MOD/));
    const attachOptic = within(details).getByRole('button', {
      name: 'Acoplar em OPTIC',
    }) as HTMLButtonElement;
    expect(attachOptic.disabled).toBe(false);
    await user.click(attachOptic);
    expect(attachCommands).toEqual([
      { instanceId: 'ws-mod-optic', slot: 'optic' },
    ]);
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');
    expect(screen.getByText('1/3 MODS')).toBeTruthy();
  });

  it('mod legado acoplado em slot incompatível aparece com REMOVER e pode ser removido', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: pistolLoadout({
        stock: makeItem('ws-legacy-stock', 'mod_stock_light'),
        underbarrel: makeItem('ws-legacy-grip', 'mod_foregrip'),
      }),
      belt: makeGrid(3, 1, []),
      backpack: makeGrid(8, 6, []),
    });

    render(<InventoryOverlay />);
    await user.click(
      screen.getByRole('button', { name: /^ARMA 1: Pistola 9mm/ }),
    );
    expect(screen.getByText('2/3 MODS')).toBeTruthy();

    const removeStock = screen.getByRole('button', {
      name: 'Remover CORONHA',
    }) as HTMLButtonElement;
    const removeUnderbarrel = screen.getByRole('button', {
      name: 'Remover UNDERBARREL',
    }) as HTMLButtonElement;
    expect(removeStock.disabled).toBe(false);
    expect(removeUnderbarrel.disabled).toBe(false);

    await user.click(removeStock);
    expect(system.getAttachedMods().stock).toBeNull();
    expect(system.getAttachedMods().underbarrel?.defId).toBe('mod_foregrip');

    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(
      within(details).queryByRole('button', {
        name: 'Slot CORONHA indisponível nesta arma',
      }),
    ).toBeNull();
    expect(within(details).queryByText('N/A')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Remover UNDERBARREL' }),
    ).toBeTruthy();
  });
});

describe('InventoryWorkspace — vitais do operador em incursão (#2)', () => {
  it('só renderiza o bloco quando vitals é fornecido, entre OperatorPreview e EquipmentStrip', () => {
    const state = makeInventoryState();
    const { rerender } = render(
      <InventoryWorkspace state={state} cellSize={30} />,
    );
    expect(
      screen.queryByRole('region', { name: 'Vitais do operador' }),
    ).toBeNull();

    rerender(
      <InventoryWorkspace
        state={state}
        cellSize={30}
        vitals={{ hp: 73, maxHp: 100, stamina: 44, maxStamina: 100 }}
      />,
    );
    const preview = screen.getByRole('region', {
      name: 'Pré-visualização do operador',
    });
    const vitals = screen.getByRole('region', { name: 'Vitais do operador' });
    const strip = screen.getByRole('region', {
      name: 'Equipamento do operador',
    });

    expect(vitals.textContent).not.toContain('VITAIS DO OPERADOR');
    expect(vitals.textContent).not.toContain('%');
    expect(vitals.textContent).toContain('HP 73/100');
    expect(vitals.textContent).toContain('ESTAMINA 44/100');
    expect(
      preview.compareDocumentPosition(vitals) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      vitals.compareDocumentPosition(strip) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('InventoryWorkspace — Cofre Pet oculto quando bloqueado (P5.4)', () => {
  function backpackWithScrap() {
    return makeGrid(3, 3, [
      { instance: makeItem('p5-scrap', 'loot_scrap'), x: 0, y: 0 },
    ]);
  }

  const PET_TEXTS = [
    'COFRE PET', 'COFRE PET BLOQUEADO', 'COFRE DO PET BLOQUEADO',
    'PET_SAFE_LOCKED_REASON', 'PROTEGIDO NA MORTE', 'GUARDAR NO PET',
    'RETIRAR DO PET', 'COFRE SEGURO 2×2', 'Cofre seguro do companion',
  ];

  it('sem petUnlocked: nenhum painel/botão/badge do cofre e nenhum comando', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveSafeItem', (payload) =>
      commands.push(payload),
    );
    setup({
      petUnlocked: false,
      backpack: backpackWithScrap(),
      safeGrid: makeGrid(2, 2, [
        { instance: makeItem('p5-safe-key', 'item_keycard'), x: 0, y: 0 },
      ]),
    });
    render(<InventoryOverlay />);

    for (const text of PET_TEXTS) {
      expect(document.body.textContent, text).not.toContain(text);
    }
    expect(screen.queryByRole('img', { name: 'Cofre seguro do companion' })).toBeNull();
    expect(document.querySelector('[data-pet-locked]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'RETIRAR DO PET' })).toBeNull();

    await user.click(cardIn(/^MOCHILA,/, /^Sucata,/));
    expect(commands).toEqual([]);
    unsubscribe();
  });

  it('com petUnlocked: guardar no cofre volta a funcionar', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveSafeItem', (payload) =>
      commands.push(payload),
    );
    setup({ petUnlocked: true, backpack: backpackWithScrap() });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Sucata,/));
    const button = screen.getByRole('button', {
      name: 'GUARDAR NO PET',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'p5-scrap' }]);
    unsubscribe();
  });
});

describe('InventoryWorkspace — P5.5: clique no vazio deseleciona', () => {
  function p55Loadout() {
    return {
      weapons: [null, null] as [null, null],
      activeIndex: 0 as const,
      equipment: {
        armor: null,
        helmet: null,
        belt: makeItem('p55-equipped-belt', 'equip_belt_basic'),
        backpack: makeItem('p55-equipped-bag', 'equip_backpack_basic'),
      },
    };
  }

  it('célula vazia em Stash, Mochila e Cinto só limpa a seleção — sem comando, sem mover/merge', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: p55Loadout(),
      stash: makeGrid(12, 8, [
        { instance: makeItem('p55-stash-ammo', 'ammo_9mm', 20), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('p55-bag-scrap', 'loot_scrap'), x: 2, y: 0 },
      ]),
      belt: makeGrid(3, 1, [
        { instance: makeItem('p55-belt-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<InventoryOverlay />);
      const details = () => screen.getByRole('region', { name: 'Item e detalhes' });
      expect(details().textContent).toContain('SELECIONE UM ITEM');

      const cases = [
        {
          card: () => cardIn(/^STASH,/, /^Munição 9mm/),
          grid: /^STASH, grade 12 por 8$/,
          cell: /STASH linha 1, coluna 5/,
        },
        {
          card: () => cardIn(/^MOCHILA,/, /^Sucata, LOOT/),
          grid: /^MOCHILA, grade 8 por 6$/,
          cell: /MOCHILA linha 1, coluna 6/,
        },
        {
          card: () => cardIn(/^CINTO,/, /^Sucata, LOOT/),
          grid: /^CINTO, grade 3 por 1$/,
          cell: /CINTO linha 1, coluna 3/,
        },
      ];

      for (const entry of cases) {
        await user.click(entry.card());
        expect(details().textContent).not.toContain('SELECIONE UM ITEM');
        await user.click(
          within(screen.getByRole('group', { name: entry.grid })).getByRole(
            'button',
            { name: entry.cell },
          ),
        );
        expect(details().textContent).toContain('SELECIONE UM ITEM');
      }

      expect(commands).toEqual([]);
      expect(
        system.getStash().items.some(
          (e) => e.instance.instanceId === 'p55-stash-ammo' && e.x === 0 && e.y === 0,
        ),
      ).toBe(true);
      expect(
        system.getBackpack().items.some(
          (e) => e.instance.instanceId === 'p55-bag-scrap' && e.x === 2 && e.y === 0,
        ),
      ).toBe(true);
      expect(
        system.getBeltGrid()?.items.some(
          (e) => e.instance.instanceId === 'p55-belt-scrap' && e.x === 0 && e.y === 0,
        ),
      ).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('seleciona a arma ativa só na montagem; após clicar no vazio, updates não a re-selecionam', async () => {
    const user = userEvent.setup();
    setup({
      loadout: {
        weapons: [makeItem('p55-weapon', 'weapon_smg'), null],
        activeIndex: 0,
        equipment: p55Loadout().equipment,
      },
      backpack: makeGrid(8, 6, [
        { instance: makeItem('p55-bag-scrap-2', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    const { rerender } = render(<InventoryOverlay />);
    const details = () => screen.getByRole('region', { name: 'Item e detalhes' });

    // Montagem inicial: arma ativa vem selecionada na bancada.
    expect(details().textContent).toContain('SMG 9mm');

    await user.click(cardIn(/^MOCHILA,/, /^Sucata, LOOT/));
    expect(details().textContent).toContain('Sucata');

    const bagGrid = screen.getByRole('group', { name: /^MOCHILA, grade 8 por 6$/ });
    await user.click(
      within(bagGrid).getByRole('button', {
        name: /MOCHILA linha 1, coluna 4/,
      }),
    );
    expect(details().textContent).toContain('SELECIONE UM ITEM');

    // Re-render/update com a mesma arma ativa: nada de auto-reseleção.
    rerender(<InventoryOverlay />);
    expect(details().textContent).toContain('SELECIONE UM ITEM');
  });

  it('clicar em célula ocupada continua selecionando o item, sem mover nem emitir comando', async () => {
    const user = userEvent.setup();
    const { system } = setup({
      loadout: p55Loadout(),
      stash: makeGrid(12, 8, [
        { instance: makeItem('p55-occ-stash', 'item_medkit'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('p55-occ-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<InventoryOverlay />);
      const details = () => screen.getByRole('region', { name: 'Item e detalhes' });
      await user.click(cardIn(/^STASH,/, /^Medkit, CONS/));
      expect(details().textContent).toContain('Medkit');

      // Célula OCUPADA da mochila (botão de fundo, não o card do item).
      const bagGrid = screen.getByRole('group', { name: /^MOCHILA, grade 8 por 6$/ });
      await user.click(
        within(bagGrid).getByRole('button', {
          name: /MOCHILA linha 1, coluna 1, Sucata/,
        }),
      );
      expect(details().textContent).toContain('Sucata');
      expect(commands).toEqual([]);
      expect(
        system.getStash().items.some((e) => e.instance.instanceId === 'p55-occ-stash'),
      ).toBe(true);
      expect(
        system.getBackpack().items.some((e) => e.instance.instanceId === 'p55-occ-scrap'),
      ).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('drag-and-drop continua movendo item entre grades com cmd:moveItem coordenado', () => {
    const { system } = setup({
      loadout: p55Loadout(),
      stash: makeGrid(12, 8, [
        { instance: makeItem('p55-drag-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });
    const commands: GameEventMap['cmd:moveItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<InventoryOverlay />);
      const stashGrid = document.querySelector<HTMLElement>(
        '[data-drop-grid="stash"]',
      );
      const bagGrid = document.querySelector<HTMLElement>(
        '[data-drop-grid="backpack"]',
      );
      const card = stashGrid?.querySelector<HTMLButtonElement>(
        'button[title*="p55-drag-scrap"]',
      );
      if (!stashGrid || !bagGrid || !card) {
        throw new Error('Grade/card de origem não renderizado');
      }

      const pointer = (type: string, clientX: number, clientY: number): Event => {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
        });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        return event;
      };
      const originalElementFromPoint = document.elementFromPoint;
      document.elementFromPoint = () => bagGrid;
      try {
        fireEvent(card, pointer('pointerdown', 100, 100));
        fireEvent(window, pointer('pointermove', 5, 5));
        fireEvent(window, pointer('pointerup', 5, 5));
      } finally {
        document.elementFromPoint = originalElementFromPoint;
      }

      expect(commands).toEqual([
        {
          from: 'stash',
          to: 'backpack',
          instanceId: 'p55-drag-scrap',
          x: 0,
          y: 0,
        },
      ]);
      expect(
        system.getBackpack().items.some(
          (e) => e.instance.instanceId === 'p55-drag-scrap',
        ),
      ).toBe(true);
    } finally {
      unsubscribe();
    }
  });
});
