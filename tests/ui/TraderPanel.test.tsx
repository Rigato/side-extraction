import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { TraderPanel } from '../../src/ui/base/TraderPanel';
import { makeGrid, makeItem } from './helpers';

const emptyStash = () => makeGrid(12, 8);
const emptyBackpack = () => makeGrid(8, 6);

describe('TraderPanel — comerciante (WP0.4)', () => {
  it('mostra retrato com fallback geométrico quando não há catálogo', () => {
    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    expect(screen.getByRole('img', { name: 'Retrato do comerciante' })).toBeTruthy();
  });

  it('lista ofertas com preço e habilita compra conforme o saldo', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TraderPanel credits={79} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    expect(screen.getByText('Granada')).toBeTruthy();
    expect(screen.getByText('80 CR')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    rerender(
      <TraderPanel credits={80} stash={emptyStash()} backpack={emptyBackpack()} />,
    );
    expect(
      (screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it('COMPRAR publica cmd:buyItem com offerId', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:buyItem'][] = [];
    const unsubscribe = gameBus.on('cmd:buyItem', (payload) => {
      commands.push(payload);
    });

    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );
    await user.click(screen.getByRole('button', { name: /Comprar Granada/ }));

    expect(commands).toEqual([{ offerId: 'offer_item_grenade' }]);
    unsubscribe();
  });

  it('VENDER publica cmd:sellItem e mostra o valor em CR da pilha', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellItem'][] = [];
    const unsubscribe = gameBus.on('cmd:sellItem', (payload) => {
      commands.push(payload);
    });

    const stash = makeGrid(12, 8, [
      { instance: makeItem('scrap-1', 'loot_scrap'), x: 0, y: 0 },
    ]);
    render(<TraderPanel credits={500} stash={stash} backpack={emptyBackpack()} />);

    expect(screen.getByText(/10 CR · STASH/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Vender Sucata/ }));

    expect(commands).toEqual([{ instanceId: 'scrap-1', from: 'stash' }]);
    unsubscribe();
  });

  it('keycard aparece como não vendável e é preservado no VENDER TODO LOOT', () => {
    const stash = makeGrid(12, 8, [
      { instance: makeItem('loot-1', 'loot_scrap'), x: 0, y: 0 },
      { instance: makeItem('key-1', 'item_keycard'), x: 2, y: 0 },
    ]);
    render(<TraderPanel credits={500} stash={stash} backpack={emptyBackpack()} />);

    expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Vender Cartão-chave/ })).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'VENDER TODO LOOT' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it('VENDER TODO LOOT desabilitado sem loot e publica both quando há loot', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );
    expect(
      (screen.getByRole('button', { name: 'VENDER TODO LOOT' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    const commands: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsubscribe = gameBus.on('cmd:sellAllLoot', (payload) => {
      commands.push(payload);
    });
    const stash = makeGrid(12, 8, [
      { instance: makeItem('scrap-2', 'loot_scrap'), x: 0, y: 0 },
    ]);
    rerender(<TraderPanel credits={500} stash={stash} backpack={emptyBackpack()} />);

    await user.click(screen.getByRole('button', { name: 'VENDER TODO LOOT' }));
    expect(commands).toEqual([{ from: 'both' }]);
    unsubscribe();
  });
});
