/**
 * WP4.6 — Ctrl/Cmd+Clique (fast move).
 *
 * Caixa ↔ Mochila no overlay de saque; Stash ↔ Mochila e Cinto → Stash no
 * Abrigo; nenhum movimento no TAB da incursão. O comando vai SEM coordenadas:
 * o backend consolida pilhas primeiro e só depois usa o 1º espaço livre,
 * revalidando peso/espaço com toast claro em caso de falha.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CONTAINER_DEFINITIONS, Container } from '../../src/game/entities/Container';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import type { GridItem } from '../../src/shared/items';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { ContainerOverlay } from '../../src/ui/container/ContainerOverlay';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { usePointerDrag } from '../../src/ui/inventory/usePointerDrag';
import {
  fixedNow,
  makeGrid,
  makeInventoryState,
  makeItem,
  makeSave,
} from './helpers';

/**
 * jsdom não constrói PointerEvent com modificadores: usamos um MouseEvent com
 * `pointerId` definido, o mesmo artifício dos testes de arraste existentes.
 */
function pointerEvent(
  type: string,
  options: { ctrlKey?: boolean; metaKey?: boolean; pointerId?: number } = {},
): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: 8,
    clientY: 8,
    button: 0,
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
  });
  Object.defineProperty(event, 'pointerId', { value: options.pointerId ?? 1 });
  return event;
}

function modifierClick(element: HTMLElement, key: 'ctrlKey' | 'metaKey' = 'ctrlKey') {
  const options = { [key]: true, pointerId: 1 };
  fireEvent(element, pointerEvent('pointerdown', options));
  fireEvent(element, pointerEvent('click', options));
}

function cardIn(gridLabel: RegExp, name: RegExp): HTMLElement {
  return within(screen.getByRole('group', { name: gridLabel })).getByRole('button', {
    name,
  });
}

function count(grid: { items: GridItem[] } | null | undefined, defId: string): number {
  return (grid?.items ?? [])
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function setupInventory(overrides: Parameters<typeof makeSave>[0] = {}, raid = false) {
  const toasts: Array<{ tone: string; message: string }> = [];
  gameBus.on('ui:toast', (payload) => toasts.push(payload));
  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave(overrides),
    saveSink: null,
    now: fixedNow,
  });
  if (raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, toasts };
}

function openCrate(overrides: Parameters<typeof makeSave>[0] = {}) {
  const definition = CONTAINER_DEFINITIONS.find((entry) => entry.id === 'crate_common_1');
  if (!definition) {
    throw new Error('Definição de container ausente');
  }
  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave(overrides),
    saveSink: null,
    now: fixedNow,
  });
  const container = new Container(definition, { inventory: system });
  if (!container.open()) {
    throw new Error('Falha ao abrir a caixa');
  }
  return { system, container };
}

function containerCard(defId: string): { element: HTMLElement; instanceId: string } {
  const entry = gameBus.getContainer()?.grid.items.find(
    (item) => item.instance.defId === defId,
  );
  if (!entry) {
    throw new Error(`Item ${defId} ausente na caixa`);
  }
  const element = document.querySelector<HTMLElement>(
    `[data-drop-grid="container"] button[title*="${entry.instance.instanceId}"]`,
  );
  if (!element) {
    throw new Error('Card do item da caixa não renderizado');
  }
  return { element, instanceId: entry.instance.instanceId };
}

function backpackCard(instanceId: string): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    `[data-drop-grid="backpack"] button[title*="${instanceId}"]`,
  );
  if (!element) {
    throw new Error('Card da mochila não renderizado');
  }
  return element;
}

describe('ContainerOverlay — fast move Caixa ↔ Mochila (WP4.6)', () => {
  it('Ctrl+Clique na caixa move o item para a mochila sem coordenadas', () => {
    const commands: GameEventMap['cmd:moveContainerItem'][] = [];
    gameBus.on('cmd:moveContainerItem', (payload) => commands.push(payload));
    openCrate({ backpack: makeGrid(8, 6, []) });
    render(<ContainerOverlay />);

    const card = containerCard('ammo_9mm');
    modifierClick(card.element);

    expect(commands).toEqual([
      { direction: 'toBackpack', instanceId: card.instanceId },
    ]);
    expect(gameBus.getContainer()?.grid.items.some((e) => e.instance.instanceId === card.instanceId)).toBe(false);
    expect(gameBus.getInventory()?.backpack.items.some((e) => e.instance.instanceId === card.instanceId)).toBe(true);
  });

  it('Meta+Clique na mochila devolve o item para a caixa', () => {
    openCrate({ backpack: makeGrid(8, 6, []) });
    render(<ContainerOverlay />);

    modifierClick(containerCard('ammo_9mm').element);
    const moved = gameBus.getInventory()?.backpack.items.find(
      (entry) => entry.instance.defId === 'ammo_9mm',
    );
    if (!moved) {
      throw new Error('Item não chegou à mochila');
    }

    modifierClick(backpackCard(moved.instance.instanceId), 'metaKey');

    expect(gameBus.getContainer()?.grid.items.some((e) => e.instance.instanceId === moved.instance.instanceId)).toBe(true);
    expect(gameBus.getInventory()?.backpack.items.some((e) => e.instance.instanceId === moved.instance.instanceId)).toBe(false);
  });

  it('consolida pilhas do mesmo defId antes de alocar um espaço novo', () => {
    openCrate({
      backpack: makeGrid(8, 6, [
        { instance: makeItem('bag-partial', 'ammo_9mm', 5), x: 0, y: 0 },
      ]),
    });
    render(<ContainerOverlay />);

    const card = containerCard('ammo_9mm');
    const incoming = gameBus.getContainer()?.grid.items.find(
      (entry) => entry.instance.instanceId === card.instanceId,
    );
    modifierClick(card.element);

    const stacks = gameBus.getInventory()?.backpack.items.filter(
      (entry) => entry.instance.defId === 'ammo_9mm',
    );
    expect(stacks).toHaveLength(1);
    expect(count(gameBus.getInventory()?.backpack, 'ammo_9mm')).toBe(
      5 + (incoming?.instance.quantity ?? 0),
    );
  });

  it('destino acima do limite de peso gera rejeição local clara', () => {
    const items: GridItem[] = [];
    for (let i = 0; i < 6; i += 1) {
      items.push({
        instance: makeItem(`heavy-${i}`, 'equip_body_armor_heavy'),
        x: (i % 4) * 2,
        y: Math.floor(i / 4) * 3,
      });
    }
    const inventory = makeInventoryState({
      backpack: makeGrid(8, 6, items),
      belt: null,
      loadout: {
        weapon: makeItem('inv-heavy-weapon', 'weapon_smg'),
        weapons: [makeItem('inv-heavy-weapon', 'weapon_smg'), null],
        activeIndex: 0,
        equipment: {
          // P5.8: com o slot `armor` ocupado o item pesado não auto-equipa e
          // segue o fluxo normal Caixa → Mochila, validando a rejeição de peso.
          armor: makeItem('inv-heavy-armor', 'equip_body_armor_basic'),
          helmet: null,
          belt: null,
          backpack: makeItem('inv-heavy-backpack', 'equip_backpack_basic'),
        },
      },
      weight: { kg: 54, maxKg: 48, ratio: 54 / 48, band: 'overloaded' },
    });
    render(
      <ContainerOverlay
        state={{
          id: 'crate_heavy',
          title: 'Caixa Pesada',
          grid: makeGrid(2, 1, [
            { instance: makeItem('box-heavy', 'equip_body_armor_heavy'), x: 0, y: 0 },
          ]),
        }}
        inventory={inventory}
      />,
    );

    const card = document.querySelector<HTMLElement>(
      '[data-drop-grid="container"] button[title*="box-heavy"]',
    );
    if (!card) {
      throw new Error('Card da caixa não renderizado');
    }
    modifierClick(card);
    expect(screen.getByRole('alert')?.textContent).toContain('Peso máximo');
  });
});

describe('BaseOverlay — fast move Stash ↔ Mochila / Cinto → Stash (WP4.6)', () => {
  it('Stash → Mochila consolida pilha e o comando não tem coordenadas', () => {
    const commands: GameEventMap['cmd:moveItem'][] = [];
    gameBus.on('cmd:moveItem', (payload) => commands.push(payload));
    setupInventory({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-ammo', 'ammo_9mm', 45), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('b-ammo', 'ammo_9mm', 12), x: 0, y: 0 },
      ]),
    });
    render(<BaseOverlay seed={null} />);

    modifierClick(cardIn(/^STASH,/, /^Munição 9mm/));

    expect(commands).toEqual([{ from: 'stash', to: 'backpack', instanceId: 's-ammo' }]);
    expect(gameBus.getInventory()?.backpack.items.filter((e) => e.instance.defId === 'ammo_9mm')).toHaveLength(1);
    expect(count(gameBus.getInventory()?.backpack, 'ammo_9mm')).toBe(57);
    expect(count(gameBus.getInventory()?.stash, 'ammo_9mm')).toBe(0);
  });

  it('Mochila → Stash e Cinto → Stash movem imediatamente', () => {
    setupInventory({
      stash: makeGrid(12, 8, []),
      backpack: makeGrid(8, 6, [
        { instance: makeItem('b-med', 'item_medkit'), x: 0, y: 0 },
      ]),
      belt: {
        width: 3,
        height: 1,
        items: [{ instance: makeItem('belt-scrap', 'loot_scrap'), x: 0, y: 0 }],
      },
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: makeItem('belt-equip', 'equip_belt_basic'),
          backpack: makeItem('bp-equip', 'equip_backpack_basic'),
        },
      },
    });
    render(<BaseOverlay seed={null} />);

    modifierClick(cardIn(/^MOCHILA,/, /^Medkit/));
    expect(count(gameBus.getInventory()?.stash, 'item_medkit')).toBe(1);

    modifierClick(cardIn(/^CINTO,/, /^Sucata/));
    expect(count(gameBus.getInventory()?.stash, 'loot_scrap')).toBe(1);
  });

  it('avisa claramente quando o destino excede o limite de peso', () => {
    const heavy: GridItem[] = [];
    for (let i = 0; i < 8; i += 1) {
      heavy.push({
        instance: makeItem(`heavy-${i}`, 'equip_body_armor_heavy'),
        x: (i % 4) * 2,
        y: Math.floor(i / 4) * 3,
      });
    }
    const { toasts } = setupInventory({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-heavy', 'equip_body_armor_heavy'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, heavy),
    });
    render(<BaseOverlay seed={null} />);

    modifierClick(cardIn(/^STASH,/, /^Armadura Pesada/));
    expect(toasts.at(-1)?.message).toContain('Peso máximo');
  });

  it('avisa claramente quando o destino está cheio', () => {
    const full: GridItem[] = [];
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        full.push({ instance: makeItem(`key-${x}-${y}`, 'item_keycard'), x, y });
      }
    }
    const { toasts } = setupInventory({
      stash: makeGrid(12, 8, [
        { instance: makeItem('s-med', 'item_medkit'), x: 0, y: 0 },
      ]),
      backpack: makeGrid(8, 6, full),
    });
    render(<BaseOverlay seed={null} />);

    modifierClick(cardIn(/^STASH,/, /^Medkit/));
    expect(toasts.some((t) => t.message.toLowerCase().includes('não há espaço'))).toBe(true);
  });
});

describe('InventoryOverlay em raid — Ctrl+Clique não faz nada (WP4.6)', () => {
  it('Ctrl e Meta não movem item nem emitem comando', () => {
    const commands: GameEventMap['cmd:moveItem'][] = [];
    gameBus.on('cmd:moveItem', (payload) => commands.push(payload));
    setupInventory(
      {
        stash: makeGrid(12, 8, []),
        backpack: makeGrid(8, 6, [
          { instance: makeItem('raid-scrap', 'loot_scrap'), x: 0, y: 0 },
        ]),
      },
      true,
    );
    render(<InventoryOverlay />);

    const card = cardIn(/^MOCHILA,/, /^Sucata/);
    modifierClick(card, 'ctrlKey');
    modifierClick(card, 'metaKey');

    expect(commands).toEqual([]);
    expect(
      gameBus.getInventory()?.backpack.items.some((e) => e.instance.instanceId === 'raid-scrap'),
    ).toBe(true);
  });
});

describe('usePointerDrag — Ctrl/Meta bloqueiam o início do arraste (WP4.6)', () => {
  function Harness() {
    const { session, beginDrag } = usePointerDrag<{ id: string }>({});
    return (
      <>
        <button
          type="button"
          data-testid="item"
          onPointerDown={(event) => beginDrag(event, { id: 'x' }, { x: 0, y: 0 })}
        >
          arraste
        </button>
        <span data-testid="session">{session ? (session.active ? 'active' : 'idle') : 'none'}</span>
      </>
    );
  }

  it('com Ctrl ou Meta a sessão permanece nula; sem modificador ela nasce', () => {
    render(<Harness />);
    const item = screen.getByTestId('item');
    const session = () => screen.getByTestId('session').textContent;

    fireEvent(item, pointerEvent('pointerdown', { ctrlKey: true, pointerId: 1 }));
    expect(session()).toBe('none');
    fireEvent(item, pointerEvent('pointerdown', { metaKey: true, pointerId: 2 }));
    expect(session()).toBe('none');
    fireEvent(item, pointerEvent('pointerdown', { pointerId: 3 }));
    expect(session()).toBe('idle');
  });
});
