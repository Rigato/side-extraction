import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../../src/shared/assets';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { TraderPanel } from '../../src/ui/base/TraderPanel';
import { makeGrid, makeItem } from './helpers';

const emptyStash = () => makeGrid(12, 8);
const emptyBackpack = () => makeGrid(8, 6);

/** Entrada real do catálogo: 96×112 lógicos, PNG físico 288×336 (3×). */
function traderPortrait(overrides: Partial<AssetEntry> = {}): AssetEntry {
  return {
    key: 'ui_portrait_trader',
    category: 'ui/icons',
    path: 'assets/ui/icons/portrait_trader.png',
    width: 96,
    height: 112,
    pixelDensity: 3,
    pivot: { x: 48, y: 112 },
    sockets: {},
    fallback: { shape: 'capsule', color: '#8b6f47', label: 'TRADER' },
    tags: ['ui', 'portrait', 'trader'],
    available: true,
    ...overrides,
  };
}

function publishTraderCatalog(entry: AssetEntry | null): void {
  const catalog: AssetCatalog = {
    version: '0.2.0',
    grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
    assets: entry ? { [entry.key]: entry } : {},
  };
  gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
}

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

    // P5.3: Granada subiu de 80 para 110 CR (80 CR agora é o Medkit).
    expect(screen.getByText('Granada')).toBeTruthy();
    expect(screen.getByText('110 CR')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    rerender(
      <TraderPanel credits={110} stash={emptyStash()} backpack={emptyBackpack()} />,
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

describe('TraderPanel — retrato do catálogo', () => {
  it('usa o path do catálogo nas dimensões lógicas 96×112 (não 288×336)', () => {
    publishTraderCatalog(traderPortrait());

    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    const img = screen.getByRole('img', {
      name: 'Retrato do comerciante',
    }) as HTMLImageElement;
    expect(img.tagName.toLowerCase()).toBe('img');
    expect(img.getAttribute('src')).toContain('assets/ui/icons/portrait_trader.png');
    expect(img.getAttribute('width')).toBe('96');
    expect(img.getAttribute('height')).toBe('112');
    expect(img.style.width).toBe('96px');
    expect(img.style.height).toBe('112px');
    expect(img.className).toContain('object-contain');
  });

  it('usa o path da entrada mesmo quando ele é diferente do padrão', () => {
    publishTraderCatalog(
      traderPortrait({ path: 'assets/ui/icons/portrait_trader_alt.png' }),
    );

    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    expect(
      (screen.getByRole('img', { name: 'Retrato do comerciante' }) as HTMLImageElement)
        .getAttribute('src'),
    ).toContain('assets/ui/icons/portrait_trader_alt.png');
  });

  it('cai no fallback proporcional quando a entrada está indisponível', () => {
    publishTraderCatalog(traderPortrait({ available: false }));

    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    expect(screen.queryByAltText('Retrato do comerciante')).toBeNull();
    const svg = document.querySelector(
      'svg[aria-label="Retrato do comerciante"]',
    );
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 96 112');
    expect(svg?.getAttribute('width')).toBe('96');
    expect(svg?.getAttribute('height')).toBe('112');
  });
});


describe('TraderPanel — catálogo P2.1 (tiers e capacetes)', () => {
  it('lista armaduras, cintos, mochilas, capacetes e novos calibres com preço', () => {
    render(
      <TraderPanel credits={1000} stash={emptyStash()} backpack={emptyBackpack()} />,
    );

    for (const name of [
      'Armadura Leve',
      'Armadura Tática',
      'Armadura Pesada',
      'Cinto Reforçado',
      'Cinto de Assalto',
      'Mochila Compacta',
      'Mochila de Carga',
      'Capacete Tático',
      'Máscara de Gás',
      'Munição 5.56 ×45',
      'Munição 7.62 ×30',
      'Munição 40mm ×5',
      'Coronha Leve',
      'Coronha Pesada',
    ]) {
      expect(screen.getByText(name), name).toBeTruthy();
    }
    expect(screen.getByText('37 OFERTAS')).toBeTruthy();
    expect(screen.getByText('420 CR')).toBeTruthy();
    expect(screen.getByText('190 CR')).toBeTruthy();
    // P5.3: Pochete Improvisada entra no catálogo; Expedição não é vendida.
    expect(screen.getByText('Pochete Improvisada')).toBeTruthy();
    expect(screen.getByText('60 CR')).toBeTruthy();
    // P5.9: Medkit Tático vendido por 240 CR.
    expect(screen.getByText('Medkit Tático')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Comprar Medkit Tático ×1 por 240 CR' }),
    ).toBeTruthy();
    expect(screen.queryByText('Mochila de Expedição')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Comprar Pochete Improvisada ×1 por 60 CR' }),
    ).toBeTruthy();
  });

  it('COMPRAR capacete publica cmd:buyItem com offerId do capacete', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:buyItem'][] = [];
    const unsubscribe = gameBus.on('cmd:buyItem', (payload) => {
      commands.push(payload);
    });

    render(
      <TraderPanel credits={500} stash={emptyStash()} backpack={emptyBackpack()} />,
    );
    await user.click(
      screen.getByRole('button', { name: /Comprar Capacete Tático/ }),
    );
    expect(commands).toEqual([{ offerId: 'offer_equip_helmet_tactical' }]);
    unsubscribe();
  });
});

describe('TraderPanel — P5.11 itens valiosos', () => {
  it('lista os novos valiosos a 100%, preserva o cartão-chave e emite VENDER TODO LOOT both', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsubscribe = gameBus.on('cmd:sellAllLoot', (payload) => {
      commands.push(payload);
    });
    const stash = makeGrid(12, 8, [
      { instance: makeItem('bb-1', 'loot_blackbox'), x: 0, y: 0 },
      { instance: makeItem('key-1', 'item_keycard'), x: 4, y: 0 },
    ]);
    const backpack = makeGrid(8, 6, [
      { instance: makeItem('cryo-1', 'loot_cryo_vial'), x: 0, y: 0 },
    ]);

    render(
      <TraderPanel credits={500} stash={stash} backpack={backpack} />,
    );

    expect(screen.getByText('Caixa-Preta da Diretoria')).toBeTruthy();
    expect(screen.getByText('2400 CR · STASH')).toBeTruthy();
    expect(screen.getByText('Ampola Criogênica Selada')).toBeTruthy();
    expect(screen.getByText('1450 CR · MOCHILA')).toBeTruthy();
    expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Vender Cartão-chave/ })).toBeNull();

    const sellAll = screen.getByRole('button', {
      name: 'VENDER TODO LOOT',
    }) as HTMLButtonElement;
    expect(sellAll.disabled).toBe(false);
    expect(sellAll.title).toContain('2× loot');
    await user.click(sellAll);
    expect(commands).toEqual([{ from: 'both' }]);
    unsubscribe();
  });
});
