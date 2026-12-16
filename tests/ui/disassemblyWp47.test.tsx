/**
 * WP4.7 Fase 2 — UI da desmontagem diferenciada.
 *
 * Campo (TAB/raid): sem Multitool o botão aparece desabilitado com REQUER
 * MULTITOOL; com ferramenta mostra as cargas e confirma em 2 cliques. Base:
 * Mochila E Stash oferecem desmontagem gratuita com prévia +20%, mantendo a
 * confirmação armada.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { fixedNow, makeGrid, makeInventoryState, makeItem, makeSave } from './helpers';

function cardIn(gridLabel: RegExp, name: RegExp): HTMLElement {
  const group = screen.getByRole('group', { name: gridLabel });
  return Array.from(group.querySelectorAll('button')).find((button) =>
    name.test(button.getAttribute('aria-label') ?? ''),
  ) as HTMLElement;
}

function setupRaid(backpackItems: Parameters<typeof makeGrid>[2]) {
  const system = new InventorySystem({
    bus: gameBus,
    initialSave: makeSave({ backpack: makeGrid(8, 6, backpackItems) }),
    saveSink: null,
    now: fixedNow,
  });
  system.setStashAvailable(false);
  system.setRaidWasActive(true);
  return system;
}

describe('InventoryOverlay — desmontagem em campo (WP4.7)', () => {
  it('sem Multitool: REQUER MULTITOOL desabilitado e nenhum comando', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    gameBus.on('cmd:disassembleItem', (payload) => commands.push(payload));
    setupRaid([{ instance: makeItem('raid-pistol', 'weapon_pistol'), x: 0, y: 0 }]);
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm/));
    const blocked = screen.getByRole('button', {
      name: 'REQUER MULTITOOL para desmontar Pistola 9mm',
    }) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    expect(screen.getAllByText('REQUER MULTITOOL').length).toBeGreaterThan(0);

    await user.click(blocked);
    expect(commands).toEqual([]);
  });

  it('com Multitool: mostra cargas e confirma em 2 cliques', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    gameBus.on('cmd:disassembleItem', (payload) => commands.push(payload));
    const system = setupRaid([
      { instance: makeItem('raid-pistol', 'weapon_pistol'), x: 0, y: 0 },
      { instance: makeItem('raid-tool', 'item_multitool'), x: 4, y: 0 },
    ]);
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm/));
    expect(screen.getByText(/3 CARGA\(S\) · MULTITOOL PRONTA/)).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm da mochila' }),
    );
    expect(commands).toEqual([]);
    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );

    expect(commands).toEqual([
      { instanceId: 'raid-pistol', source: 'backpack' },
    ]);
    // 2 sucatas de campo em UMA pilha (stackMax=3), carga consumida e
    // ferramenta ainda na mochila.
    const scrap = system.getBackpack().items.filter((e) => e.instance.defId === 'loot_scrap');
    expect(scrap).toHaveLength(1);
    expect(scrap.reduce((sum, e) => sum + e.instance.quantity, 0)).toBe(2);
    expect(
      system.getBackpack().items.find((e) => e.instance.defId === 'item_multitool')?.instance.durability,
    ).toBe(2);
  });

  it('sem Multitool utilizável: aviso aparece inclusive quando a ferramenta está sem carga', async () => {
    const user = userEvent.setup();
    setupRaid([
      { instance: makeItem('raid-pistol', 'weapon_pistol'), x: 0, y: 0 },
      {
        instance: { ...makeItem('empty-tool', 'item_multitool'), durability: 0 },
        x: 4,
        y: 0,
      },
    ]);
    render(<InventoryOverlay />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm/));
    expect(
      screen.getByRole('button', { name: 'REQUER MULTITOOL para desmontar Pistola 9mm' }),
    ).toBeTruthy();
  });
});

describe('BaseOverlay — desmontagem na Base (WP4.7)', () => {
  const state = makeInventoryState({
    stash: makeGrid(12, 8, [
      { instance: makeItem('stash-pistol', 'weapon_pistol'), x: 0, y: 0 },
    ]),
    backpack: makeGrid(8, 6, [
      { instance: makeItem('bag-pistol', 'weapon_pistol'), x: 0, y: 0 },
    ]),
  });

  it('Mochila: +20% na prévia, sem custo de ferramenta e confirmação de 2 cliques', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    gameBus.on('cmd:disassembleItem', (payload) => commands.push(payload));
    render(<BaseOverlay state={state} seed={null} />);

    await user.click(cardIn(/^MOCHILA,/, /^Pistola 9mm/));
    expect(screen.getByText(/3× Sucata/)).toBeTruthy();
    expect(screen.getByText(/BASE · \+20% · SEM CUSTO DE MULTITOOL/)).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm na base' }),
    );
    expect(commands).toEqual([]);
    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );
    expect(commands).toEqual([{ instanceId: 'bag-pistol', source: 'backpack' }]);
  });

  it('Stash: desmonta com +20% e origem tipada na stash', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    gameBus.on('cmd:disassembleItem', (payload) => commands.push(payload));
    render(<BaseOverlay state={state} seed={null} />);

    await user.click(cardIn(/^STASH,/, /^Pistola 9mm/));
    expect(screen.getByText(/3× Sucata/)).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm na base' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );
    expect(commands).toEqual([{ instanceId: 'stash-pistol', source: 'stash' }]);
  });
});
