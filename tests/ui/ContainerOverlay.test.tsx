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
import {
  fixedNow,
  makeGrid,
  makeInventoryState,
  makeItem,
  makeSave,
  OverlayHarness,
} from './helpers';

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

    await user.click(screen.getByRole('button', { name: 'FECHAR' }));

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
    await user.click(screen.getByRole('button', { name: 'FECHAR' }));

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
    expect(screen.getByText(display)).toBeTruthy();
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
        name: 'Detalhes do item selecionado',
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
      expect(details.textContent).toContain('SEM SELEÇÃO');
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
        name: 'Detalhes do item selecionado',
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
      expect(details.textContent).toContain('SEM SELEÇÃO');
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
        name: 'Detalhes do item selecionado',
      });

      await user.click(within(boxGrid).getByRole('button', { name: /^Sucata, LOOT/ }));
      await user.click(
        within(boxGrid).getByRole('button', {
          name: /linha 1, coluna 5, vazia/,
        }),
      );
      expect(details.textContent).toContain('SEM SELEÇÃO');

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
