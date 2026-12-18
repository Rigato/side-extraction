import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CONTAINER_DEFINITIONS, Container } from '../../src/game/entities/Container';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import {
  LOOT_CRATE_PROFILES,
  LOOT_CRATE_PROFILE_IDS,
} from '../../src/shared/lootCrateProfile';
import type { ContainerUiState } from '../../src/shared/state';
import { ContainerOverlay } from '../../src/ui/container/ContainerOverlay';
import { autoPlace } from '../../src/shared/inventoryMath';
import {
  fixedNow,
  makeGrid,
  makeInventoryState,
  makeItem,
  makeSave,
  OverlayHarness,
} from './helpers';
import {
  itemCardInGrid,
  modifierClick,
  pointerEvent,
  requireElement,
  stubElementFromPoint,
} from './pointerDrag';

const box: ContainerUiState = {
  id: 'crate_test',
  title: 'Caixa de Suprimentos',
  grid: makeGrid(8, 4, [
    { instance: makeItem('box-scrap', 'loot_scrap'), x: 0, y: 0 },
  ]),
};

function cardIn(gridLabel: RegExp, namePattern: RegExp): HTMLElement {
  return within(screen.getByRole('group', { name: gridLabel })).getByRole(
    'button',
    { name: namePattern },
  );
}

describe('ContainerOverlay — caixa (T1/T3)', () => {
  it('entra no dialog, cicla com Tab e devolve o foco ao fechar', async () => {
    const user = userEvent.setup();
    render(
      <OverlayHarness
        render={(close) => (
          <ContainerOverlay
            state={box}
            inventory={makeInventoryState()}
            onClose={close}
          />
        )}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Abrir overlay' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', {
      name: 'Caixa Caixa de Suprimentos',
    });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    for (let index = 0; index < 10; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.click(screen.getByRole('button', { name: 'FECHAR [ESC]' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('FECHAR sem onClose publica cmd:closeContainer', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:closeContainer'][] = [];
    gameBus.on('cmd:closeContainer', (payload) => {
      commands.push(payload);
    });

    render(<ContainerOverlay state={box} inventory={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: 'FECHAR [ESC]' }));

    expect(commands).toEqual([undefined]);
  });

  it('seleção por clique pede a transferência toBackpack pelo barramento', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveContainerItem'][] = [];
    gameBus.on('cmd:moveContainerItem', (payload) => {
      commands.push(payload);
    });

    render(<ContainerOverlay state={box} inventory={makeInventoryState()} />);

    const boxGrid = screen.getByRole('group', { name: /^CAIXA, grade 8 por 4$/ });
    await user.click(
      within(boxGrid).getByRole('button', { name: /linha 1, coluna 1/ }),
    );
    await user.click(
      screen.getByRole('button', { name: 'MOVER PARA MOCHILA' }),
    );

    expect(commands).toEqual([
      { direction: 'toBackpack', instanceId: 'box-scrap' },
    ]);
  });

  it('arraste para célula ocupada faz swap atômico caixa ↔ mochila', () => {
    // Integração real pela ponte tipada: UI emite cmd:moveContainerItem e o
    // Container + InventorySystem validam e commits nas duas grades juntas.
    const system = new InventorySystem({
      bus: gameBus,
      initialSave: makeSave({
        backpack: makeGrid(8, 6, [
          { instance: makeItem('bag-scrap', 'loot_scrap'), x: 0, y: 0 },
        ]),
      }),
      saveSink: null,
      now: fixedNow,
    });
    const definition = CONTAINER_DEFINITIONS.find(
      (entry) => entry.id === 'crate_common_1',
    );
    if (!definition) {
      throw new Error('Definição de container ausente');
    }
    const container = new Container(definition, { inventory: system });
    expect(container.open()).toBe(true);

    render(<ContainerOverlay />);

    const opened = gameBus.getContainer();
    const first = opened?.grid.items.find(
      (entry) => entry.x === 0 && entry.y === 0,
    );
    if (!opened || !first) {
      throw new Error('Container aberto sem item em (0,0)');
    }

    const boxGrid = document.querySelector<HTMLElement>(
      '[data-drop-grid="container"]',
    );
    const bagGrid = document.querySelector<HTMLElement>(
      '[data-drop-grid="backpack"]',
    );
    const card = boxGrid?.querySelector<HTMLButtonElement>(
      `button[title*="${first.instance.instanceId}"]`,
    );
    if (!boxGrid || !bagGrid || !card) {
      throw new Error('Grade/card do container não renderizado');
    }

    // jsdom não implementa hit-testing de layout: o.drop usa
    // document.elementFromPoint, que apontamos para a grade da mochila.
    // jsdom não constrói PointerEvent com clientX/pointerId: usamos um
    // MouseEvent com `pointerId` definido para exercitar o pointer drag real.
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

    const containerAfter = gameBus.getContainer()?.grid;
    const backpackAfter = gameBus.getInventory()?.backpack;
    const boxId = first.instance.instanceId;

    expect(containerAfter?.items.some((entry) => entry.instance.instanceId === boxId)).toBe(
      false,
    );
    expect(
      backpackAfter?.items.some((entry) => entry.instance.instanceId === boxId),
    ).toBe(true);
    expect(
      containerAfter?.items.some(
        (entry) => entry.instance.instanceId === 'bag-scrap',
      ),
    ).toBe(true);
    expect(
      backpackAfter?.items.some(
        (entry) => entry.instance.instanceId === 'bag-scrap',
      ),
    ).toBe(false);
  });
});

describe('ContainerOverlay — regressão do 1º item (WP0.2)', () => {
  it('abre com foco no dialog (sem célula falsamente selecionada) e arrasta o 1º item no primeiro gesto', () => {
    const system = new InventorySystem({
      bus: gameBus,
      initialSave: makeSave({
        backpack: makeGrid(8, 6, []),
      }),
      saveSink: null,
      now: fixedNow,
    });
    const definition = CONTAINER_DEFINITIONS.find(
      (entry) => entry.id === 'crate_common_1',
    );
    if (!definition) {
      throw new Error('Definição de container ausente');
    }
    const container = new Container(definition, { inventory: system });
    expect(container.open()).toBe(true);

    render(<ContainerOverlay />);

    const dialog = screen.getByRole('dialog');
    // O foco inicial é o próprio dialog: nenhuma célula ganha foco visível
    // enganoso e o card do item segue clicável no primeiro gesto.
    expect(document.activeElement).toBe(dialog);

    const opened = gameBus.getContainer();
    if (!opened || opened.grid.items.length === 0) {
      throw new Error('Container aberto sem itens');
    }
    const first = opened.grid.items[0];
    if (!first) {
      throw new Error('Container sem o primeiro item');
    }

    const boxGrid = document.querySelector<HTMLElement>(
      '[data-drop-grid="container"]',
    );
    const bagGrid = document.querySelector<HTMLElement>(
      '[data-drop-grid="backpack"]',
    );
    const cell = boxGrid?.querySelector<HTMLElement>('[data-cell-index="0"]');
    const card = boxGrid?.querySelector<HTMLButtonElement>(
      `button[title*="${first.instance.instanceId}"]`,
    );
    if (!boxGrid || !bagGrid || !cell || !card) {
      throw new Error('Grade/card do container não renderizado');
    }

    // Hierarquia de stacking: célula de fundo abaixo do card do item.
    expect(cell.className).toContain('z-0');
    expect(cell.className).toContain('focus-visible:z-[2]');
    expect(card.className).toContain('z-10');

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

    const backpackAfter = gameBus.getInventory()?.backpack;
    expect(
      backpackAfter?.items.some(
        (entry) => entry.instance.instanceId === first.instance.instanceId,
      ),
    ).toBe(true);
  });
});

describe('ContainerOverlay — títulos temáticos WP4.9', () => {
  const TITLES = [
    ...LOOT_CRATE_PROFILE_IDS.map((id) => ({
      id,
      title: LOOT_CRATE_PROFILES[id].title,
      display: LOOT_CRATE_PROFILES[id].title.toUpperCase(),
    })),
    { id: 'keycard', title: 'Caixa de Acesso', display: 'CAIXA DE ACESSO' },
    { id: 'vault', title: 'Cofre Protegido', display: 'COFRE PROTEGIDO' },
  ];

  it.each(TITLES)('exibe "$title" no cabeçalho/dialog', ({ id, title, display }) => {
    const state: ContainerUiState = {
      id: `crate-${id}`,
      title,
      grid: makeGrid(8, 4, []),
    };
    render(<ContainerOverlay state={state} inventory={makeInventoryState()} />);

    expect(screen.getByRole('dialog', { name: `Caixa ${title}` })).toBeTruthy();
    // Cabeçalho h2 do dialog (título em maiúsculas).
    expect(screen.getByRole('heading', { name: display })).toBeTruthy();
    // P5.9: o título real também aparece no sufixo do painel CAIXA.
    expect(screen.getAllByText(title).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(display).length).toBeGreaterThanOrEqual(1);
  });
});

describe('ContainerOverlay — P5.5: clique no vazio deseleciona sem mover', () => {
  it('célula vazia da caixa limpa selectedId (SEM SELEÇÃO) e não emite cmd:moveContainerItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveContainerItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveContainerItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<ContainerOverlay state={box} inventory={makeInventoryState()} />);
      const details = screen.getByRole('region', {
        name: 'Item e detalhes',
      });
      const boxGrid = screen.getByRole('group', {
        name: /^CAIXA, grade 8 por 4$/,
      });

      // Seleção por clique no item da caixa continua funcionando.
      await user.click(within(boxGrid).getByRole('button', { name: /^Sucata, LOOT/ }));
      expect(details.textContent).toContain('Sucata');
      expect(
        screen.getByRole('button', { name: 'MOVER PARA MOCHILA' }),
      ).toBeTruthy();

      // P5.5: clicar no vazio só deseleciona — nenhum movimento é disparado.
      await user.click(
        within(boxGrid).getByRole('button', {
          name: /linha 1, coluna 5, vazia/,
        }),
      );
      expect(details.textContent).toContain('SELECIONE UM ITEM');
      expect(
        screen.queryByRole('button', { name: 'MOVER PARA MOCHILA' }),
      ).toBeNull();
      expect(commands).toEqual([]);
      expect(
        box.grid.items.some((e) => e.instance.instanceId === 'box-scrap'),
      ).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('célula vazia da mochila também deseleciona, sem transferência', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveContainerItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveContainerItem', (payload) => {
      commands.push(payload);
    });

    const inventory = makeInventoryState();
    try {
      render(<ContainerOverlay state={box} inventory={inventory} />);
      const details = screen.getByRole('region', {
        name: 'Item e detalhes',
      });

      await user.click(
        cardIn(/^MOCHILA, grade 8 por 6$/, /^Sucata, LOOT/),
      );
      expect(details.textContent).toContain('Sucata');

      const bagGrid = screen.getByRole('group', {
        name: /^MOCHILA, grade 8 por 6$/,
      });
      await user.click(
        within(bagGrid).getByRole('button', {
          name: /linha 1, coluna 6, vazia/,
        }),
      );
      expect(details.textContent).toContain('SELECIONE UM ITEM');
      expect(commands).toEqual([]);
      expect(
        inventory.backpack.items.some((e) => e.instance.instanceId === 'ui-scrap'),
      ).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('após deselecionar, re-seleção volta a mover pelo botão', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveContainerItem'][] = [];
    const unsubscribe = gameBus.on('cmd:moveContainerItem', (payload) => {
      commands.push(payload);
    });

    try {
      render(<ContainerOverlay state={box} inventory={makeInventoryState()} />);
      const boxGrid = screen.getByRole('group', {
        name: /^CAIXA, grade 8 por 4$/,
      });
      const details = screen.getByRole('region', {
        name: 'Item e detalhes',
      });

      await user.click(within(boxGrid).getByRole('button', { name: /^Sucata, LOOT/ }));
      await user.click(
        within(boxGrid).getByRole('button', {
          name: /linha 1, coluna 5, vazia/,
        }),
      );
      expect(details.textContent).toContain('SELECIONE UM ITEM');

      // Re-seleção pelo card: botão MOVER segue emitindo.
      await user.click(within(boxGrid).getByRole('button', { name: /^Sucata, LOOT/ }));
      await user.click(screen.getByRole('button', { name: 'MOVER PARA MOCHILA' }));
      expect(commands.at(-1)).toEqual({
        direction: 'toBackpack',
        instanceId: 'box-scrap',
      });
    } finally {
      unsubscribe();
    }
  });
});

/* -------------------------------------------------------------------------- */
/* P5.7 — ContainerOverlay como Workspace completo + Caixa lado a lado         */
/* -------------------------------------------------------------------------- */

function openTestCrate(
  save: ReturnType<typeof makeSave>,
  guaranteed: NonNullable<ConstructorParameters<typeof Container>[0]['guaranteed']> = [],
): { system: InventorySystem; container: Container } {
  const system = new InventorySystem({
    bus: gameBus,
    initialSave: save,
    saveSink: null,
    now: fixedNow,
  });
  const definition = {
    id: 'p57-ui-crate',
    title: 'Caixa P5.7',
    x: 0,
    y: 0,
    seed: 77,
    tableId: 'common_crate' as const,
    grid: { w: 10, h: 8 },
    guaranteed,
  };
  const container = new Container(definition, { inventory: system });
  expect(container.open()).toBe(true);
  return { system, container };
}

function operatorSave(
  overrides: Parameters<typeof makeSave>[0] = {},
  options: {
    weapons?: [ReturnType<typeof makeItem> | null, ReturnType<typeof makeItem> | null];
    backpack?: ReturnType<typeof makeItem> | null;
    armor?: ReturnType<typeof makeItem> | null;
    belt?: ReturnType<typeof makeItem> | null;
  } = {},
): ReturnType<typeof makeSave> {
  return makeSave({
    backpack: makeGrid(8, 6, []),
    loadout: {
      weapons: options.weapons ?? [null, null],
      activeIndex: 0,
      equipment: {
        armor: options.armor ?? null,
        helmet: null,
        belt: options.belt ?? null,
        backpack:
          options.backpack === undefined
            ? makeItem('p57-op-bag', 'equip_backpack_basic')
            : options.backpack,
      },
    },
    ...overrides,
  });
}

describe('ContainerOverlay — P5.7 Workspace completo e Caixa integrada', () => {
  it('renderiza Vitais, EquipmentStrip, Mochila, Cinto, Cofre Pet e ItemDetails junto da CAIXA', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ContainerOverlay state={box} inventory={makeInventoryState()} cellSize={40} />,
    );

    expect(screen.getByRole('region', { name: 'Vitais do operador' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Pré-visualização do operador' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Equipamento do operador' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'CINTO' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'MOCHILA' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Cofre pet (seguro)' })).toBeTruthy();
    expect(screen.getByRole('region', { name: /^CAIXA, caixa de suprimentos$/ })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Item e detalhes' })).toBeTruthy();
    expect(document.querySelector('[data-drop-grid="container"]')).toBeTruthy();
    expect(document.querySelector('[data-drop-grid="backpack"]')).toBeTruthy();
    expect(document.querySelector('[data-drop-grid="stash"]')).toBeNull();

    // Item da caixa inspecionado no ItemDetails unificado.
    const boxGrid = screen.getByRole('group', { name: /^CAIXA, grade 8 por 4$/ });
    await user.click(within(boxGrid).getByRole('button', { name: /^Sucata, LOOT/ }));
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    expect(details.textContent).toContain('Sucata');
    expect(details.textContent).toContain('EM CAIXA');
    expect(
      within(details).getByRole('button', { name: 'MOVER PARA MOCHILA' }),
    ).toBeTruthy();

    // Cofre Pet fica oculto quando bloqueado.
    rerender(
      <ContainerOverlay
        state={box}
        inventory={makeInventoryState({ petUnlocked: false })}
        cellSize={40}
      />,
    );
    expect(screen.queryByRole('region', { name: 'Cofre pet (seguro)' })).toBeNull();
    expect(document.body.textContent).not.toContain('COFRE PET');
  });

  it('P5.9: CAIXA (âmbar/SAQUE) fica acima do divisor SEU EQUIPAMENTO e da MOCHILA (ciano)', () => {
    render(
      <ContainerOverlay state={box} inventory={makeInventoryState()} cellSize={40} />,
    );

    const caixa = screen.getByRole('region', { name: /^CAIXA, caixa de suprimentos$/ });
    const mochila = screen.getByRole('region', { name: 'MOCHILA' });
    const divisor = screen.getByRole('separator', { name: 'Seu equipamento' });

    // Ordem visual: CAIXA → divisor → MOCHILA.
    expect(caixa.compareDocumentPosition(divisor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(divisor.compareDocumentPosition(mochila) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(divisor).getByText('SEU EQUIPAMENTO')).toBeTruthy();

    // Realce âmbar + badge SAQUE na caixa; ciano na mochila.
    expect(caixa.className).toContain('border-amber/60');
    expect(caixa.className).toContain('bg-amber/[0.04]');
    expect(within(caixa).getByText('SAQUE')).toBeTruthy();
    expect(within(caixa).getByText('CAIXA').className).toContain('text-amber');
    expect(within(caixa).getByText('Caixa de Suprimentos')).toBeTruthy();

    expect(mochila.className).toContain('border-cyan/35');
    expect(within(mochila).getByText('MOCHILA').className).toContain('text-cyan');
  });

  it('P5.9: item_medkit_large renderiza card e ícone HD 3× no painel da CAIXA', () => {
    const largeBox: ContainerUiState = {
      id: 'crate_large_medkit',
      title: 'Caixa Médica',
      grid: makeGrid(8, 4, [
        { instance: makeItem('box-medkit-large', 'item_medkit_large'), x: 0, y: 0 },
      ]),
    };
    render(
      <ContainerOverlay state={largeBox} inventory={makeInventoryState()} cellSize={40} />,
    );

    const boxGrid = screen.getByRole('group', { name: /^CAIXA, grade 8 por 4$/ });
    expect(within(boxGrid).getByRole('button', { name: /^Medkit Tático, CONS/ })).toBeTruthy();
    const img = boxGrid.querySelector('img');
    expect(img?.getAttribute('src')).toContain('assets/ui/icons/icon_medkit_large.png');
  });

  it('arrasta arma e armadura da caixa para o EquipmentStrip e equipamento de volta para a caixa', () => {
    const { system } = openTestCrate(operatorSave(), [
      { defId: 'weapon_pistol' },
      { defId: 'equip_body_armor_basic' },
    ]);
    render(<ContainerOverlay cellSize={40} />);

    const opened = gameBus.getContainer();
    if (!opened) {
      throw new Error('Container não publicado');
    }
    const armorEntry = opened.grid.items.at(-1);
    const pistolEntry = opened.grid.items.at(-2);
    if (!armorEntry || !pistolEntry) {
      throw new Error('Itens garantidos ausentes');
    }
    const pistolId = pistolEntry.instance.instanceId;
    const armorId = armorEntry.instance.instanceId;

    const drag = (
      source: Element,
      target: Element,
      end: { readonly x: number; readonly y: number },
      hover?: () => void,
    ) => {
      const restore = stubElementFromPoint(target);
      try {
        fireEvent(source, pointerEvent('pointerdown', 5, 5));
        fireEvent(window, pointerEvent('pointermove', end.x, end.y));
        hover?.();
        fireEvent(window, pointerEvent('pointerup', end.x, end.y));
      } finally {
        restore();
      }
    };

    // Caixa -> EquipmentStrip (arma).
    drag(
      itemCardInGrid('container', pistolId),
      requireElement('[data-drop-weapon-slot="0"]'),
      { x: 120, y: 120 },
      () => {
        expect(
          requireElement('[data-drop-weapon-slot="0"]').dataset.dropHighlight,
        ).toBe('true');
      },
    );
    expect(system.getWeaponSlots()[0]?.instanceId).toBe(pistolId);
    expect(
      gameBus.getContainer()?.grid.items.some(
        (entry) => entry.instance.instanceId === pistolId,
      ),
    ).toBe(false);

    // Caixa -> EquipmentStrip (armadura).
    drag(
      itemCardInGrid('container', armorId),
      requireElement('[data-drop-equipment-slot="armor"]'),
      { x: 120, y: 120 },
    );
    expect(system.getEquipment().armor?.instanceId).toBe(armorId);

    // EquipmentStrip -> Caixa na célula exata livre.
    const gridNow = gameBus.getContainer()?.grid;
    if (!gridNow) {
      throw new Error('Grade da caixa indisponível');
    }
    const spot = autoPlace(gridNow, {
      instanceId: 'probe-armor',
      defId: 'equip_body_armor_basic',
      quantity: 1,
    });
    if (!spot) {
      throw new Error('Sem célula livre para a armadura');
    }
    const boxGrid = requireElement('[data-drop-grid="container"]');
    const restore = stubElementFromPoint(boxGrid);
    try {
      fireEvent(
        requireElement('[data-drop-equipment-slot="armor"]'),
        pointerEvent('pointerdown', 100, 100),
      );
      fireEvent(
        window,
        pointerEvent('pointermove', spot.x * 40 + 5, spot.y * 40 + 5),
      );
      fireEvent(
        window,
        pointerEvent('pointerup', spot.x * 40 + 5, spot.y * 40 + 5),
      );
    } finally {
      restore();
    }

    expect(system.getEquipment().armor).toBeNull();
    const returned = gameBus
      .getContainer()
      ?.grid.items.find((entry) => entry.instance.instanceId === armorId);
    expect(returned).toMatchObject({ x: spot.x, y: spot.y });
  });

  it('USAR Medkit na caixa mantém o container aberto (allowUse)', async () => {
    const user = userEvent.setup();
    const { system } = openTestCrate(
      operatorSave({
        backpack: makeGrid(8, 6, [
          { instance: makeItem('p57-medkit', 'item_medkit'), x: 0, y: 0 },
        ]),
      }),
    );
    const useCommands: GameEventMap['cmd:useItem'][] = [];
    gameBus.on('cmd:useItem', (payload) => useCommands.push(payload));
    render(<ContainerOverlay cellSize={40} />);

    await user.click(itemCardInGrid('backpack', 'p57-medkit'));
    const details = screen.getByRole('region', { name: 'Item e detalhes' });
    await user.click(within(details).getByRole('button', { name: 'USAR' }));

    expect(useCommands).toEqual([{ instanceId: 'p57-medkit' }]);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(gameBus.getContainer()).not.toBeNull();
    expect(screen.getByRole('dialog', { name: 'Caixa Caixa P5.7' })).toBeTruthy();
  });

  it('Ctrl/Meta+Clique alterna item Caixa ↔ Mochila na UI completa', () => {
    openTestCrate(operatorSave());
    render(<ContainerOverlay cellSize={40} />);

    const opened = gameBus.getContainer();
    const first = opened?.grid.items[0];
    if (!first) {
      throw new Error('Caixa sem itens');
    }
    const boxId = first.instance.instanceId;

    modifierClick(itemCardInGrid('container', boxId), 'ctrlKey');
    expect(
      gameBus.getInventory()?.backpack.items.some(
        (entry) => entry.instance.instanceId === boxId,
      ),
    ).toBe(true);
    expect(
      gameBus.getContainer()?.grid.items.some(
        (entry) => entry.instance.instanceId === boxId,
      ),
    ).toBe(false);

    modifierClick(itemCardInGrid('backpack', boxId), 'metaKey');
    expect(
      gameBus.getContainer()?.grid.items.some(
        (entry) => entry.instance.instanceId === boxId,
      ),
    ).toBe(true);
    expect(
      gameBus.getInventory()?.backpack.items.some(
        (entry) => entry.instance.instanceId === boxId,
      ),
    ).toBe(false);
  });
});
