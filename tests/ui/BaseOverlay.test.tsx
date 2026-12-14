import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { makeGrid, makeInventoryState, makeItem } from './helpers';

function ShelterHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir abrigo
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Sair do abrigo
      </button>
      {open ? <BaseOverlay state={makeInventoryState()} seed={42} /> : null}
    </>
  );
}

describe('BaseOverlay — abrigo (T1/T3)', () => {
  it('foco entra no dialog do abrigo e volta ao gatilho ao sair', async () => {
    const user = userEvent.setup();
    render(<ShelterHarness />);
    const trigger = screen.getByRole('button', { name: 'Abrir abrigo' });

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Abrigo' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    for (let index = 0; index < 8; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // fireEvent não rouba o foco: o botão externo só desmonta o overlay.
    fireEvent.click(screen.getByRole('button', { name: 'Sair do abrigo' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('preserva os rótulos ARIA existentes (seed, revision, severidade)', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={42} />);
    const dialog = screen.getByRole('dialog', { name: 'Abrigo' });

    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.textContent).toContain('SEED 0x0000002A');
    expect(document.body.textContent).toContain('REV 007');
    expect(document.body.textContent).toContain('ABRIGO // REARMAR E RETORNAR');
  });

  it('ENTRAR NA INCURSÃO publica cmd:startRun', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:startRun'][] = [];
    gameBus.on('cmd:startRun', (payload) => {
      commands.push(payload);
    });

    render(<BaseOverlay state={makeInventoryState()} seed={42} />);
    await user.click(
      screen.getByRole('button', { name: 'ENTRAR NA INCURSÃO' }),
    );

    expect(commands).toEqual([{}]);
  });

  it('EQUIPAMENTO BÁSICO publica cmd:requestBasicKit quando há grant', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:requestBasicKit'][] = [];
    gameBus.on('cmd:requestBasicKit', (payload) => {
      commands.push(payload);
    });

    // WP0.2: munição no CINTO conta como reserva. O fixture padrão tem 12× 9mm
    // no cinto, então esvaziamos o cinto para o grant continuar necessário.
    const state = makeInventoryState();
    render(
      <BaseOverlay
        state={{
          ...state,
          belt: state.belt ? { ...state.belt, grid: { ...state.belt.grid, items: [] } } : null,
        }}
        seed={null}
      />,
    );
    const button = screen.getByRole('button', { name: 'EQUIPAMENTO BÁSICO' });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    await user.click(button);

    expect(commands).toEqual([undefined]);
  });

  it('munição no cinto conta na reserva e desabilita o kit básico', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    const button = screen.getByRole('button', {
      name: 'EQUIPAMENTO BÁSICO',
    });

    // SMG (9mm) + 12× 9mm no cinto ⇒ não há grant pendente.
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('BaseOverlay — REPARAR (WP2.1)', () => {
  it('mostra durabilidade e reparo no detalhe do Abrigo e emite cmd:repairItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:repairItem'][] = [];
    const unsubscribe = gameBus.on('cmd:repairItem', (payload) => {
      commands.push(payload);
    });
    const base = makeInventoryState();
    const damagedWeapon = {
      ...makeItem('ui-weapon', 'weapon_smg'),
      durability: 50,
    };
    const state = makeInventoryState({
      loadout: {
        ...base.loadout,
        weapon: damagedWeapon,
        weapons: [damagedWeapon, null],
        activeIndex: 0,
      },
      credits: 200,
      stash: makeGrid(12, 8, [
        { instance: makeItem('rep-scrap-1', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('rep-scrap-2', 'loot_scrap'), x: 1, y: 0 },
        { instance: makeItem('rep-scrap-3', 'loot_scrap'), x: 2, y: 0 },
      ]),
      backpack: makeGrid(8, 6, []),
    });

    render(<BaseOverlay state={state} seed={null} />);

    expect(await screen.findByText('50/300 · 17%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();
    expect(screen.getByText('REPARO // ABRIGO')).toBeTruthy();

    const creditsButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com créditos (160 CR)',
    }) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com sucata (4× Sucata)',
    }) as HTMLButtonElement;
    // 200 CR cobre os 160 CR; há só 3 sucatas na Stash+Mochila para custo 4.
    expect(creditsButton.disabled).toBe(false);
    expect(scrapButton.disabled).toBe(true);

    await user.click(creditsButton);
    expect(commands).toEqual([{ instanceId: 'ui-weapon', payment: 'credits' }]);
    unsubscribe();
  });

  it('mantém REPARAR desabilitado quando o item está com durabilidade cheia', async () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    const creditsButton = (await screen.findByRole('button', {
      name: 'Reparar SMG 9mm com créditos (0 CR)',
    })) as HTMLButtonElement;
    const scrapButton = screen.getByRole('button', {
      name: 'Reparar SMG 9mm com sucata (0× Sucata)',
    }) as HTMLButtonElement;

    expect(creditsButton.disabled).toBe(true);
    expect(scrapButton.disabled).toBe(true);
    expect(screen.getByText('DURABILIDADE NO MÁXIMO')).toBeTruthy();
  });
});

describe('BaseOverlay — Bancada (WP1.3)', () => {
  it('abre a aba BANCADA com as receitas da tabela canônica', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(screen.queryByRole('tab', { name: 'BANCADA' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'LOADOUT & STASH' }).getAttribute('aria-selected')).toBe('true');

    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    expect(screen.getByRole('tab', { name: 'BANCADA' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('region', { name: 'Bancada' })).toBeTruthy();
    expect(screen.getByText(/RECURSOS: STASH \+ MOCHILA/)).toBeTruthy();
    expect(screen.getByText('Granada', { exact: false })).toBeTruthy();
    expect(screen.queryAllByRole('button', { name: /^Fabricar / })).toHaveLength(14);
  });

  it('FABRICAR desabilitado sem recursos (1 sucata no fixture)', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    // O fixture padrão tem 1× sucata na mochila; 9mm exige 2.
    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText('FALTAM 1× Sucata')).toBeTruthy();
  });

  it('FABRICAR habilitado publica cmd:craftItem com o recipeId', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:craftItem'][] = [];
    const unsubscribe = gameBus.on('cmd:craftItem', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('craft-scrap-1', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('craft-scrap-2', 'loot_scrap'), x: 1, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    const button = screen.getByRole('button', {
      name: 'Fabricar Munição 9mm ×30',
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);

    expect(commands).toEqual([{ recipeId: 'craft_ammo_9mm' }]);
    unsubscribe();
  });
});

describe('BaseOverlay — economia (WP0.4)', () => {
  it('exibe o saldo de CR permanentemente no cabeçalho', () => {
    render(<BaseOverlay state={makeInventoryState({ credits: 1234 })} seed={null} />);

    expect(screen.getByText('SALDO 1234 CR')).toBeTruthy();
  });

  it('alterna entre LOADOUT & STASH e COMERCIANTE', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(screen.getAllByText('OPERADOR').length).toBeGreaterThan(0);
    expect(screen.queryByText('CATÁLOGO DO COMERCIANTE')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByRole('tab', { name: 'COMERCIANTE' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('CATÁLOGO DO COMERCIANTE')).toBeTruthy();
    expect(screen.queryAllByText('OPERADOR')).toHaveLength(0);

    await user.click(screen.getByRole('tab', { name: 'LOADOUT & STASH' }));

    expect(screen.getAllByText('OPERADOR').length).toBeGreaterThan(0);
    expect(screen.queryByText('CATÁLOGO DO COMERCIANTE')).toBeNull();
  });

  it('desabilita COMPRAR sem saldo', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState({ credits: 0 })} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    const buy = screen.getByRole('button', { name: /Comprar Granada/ }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
  });

  it('VENDER publica cmd:sellItem com instância e origem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellItem'][] = [];
    const unsubscribe = gameBus.on('cmd:sellItem', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('sell-scrap', 'loot_scrap'), x: 0, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));
    await user.click(
      screen.getByRole('button', { name: 'Vender Sucata ×1 da stash' }),
    );

    expect(commands).toEqual([{ instanceId: 'sell-scrap', from: 'stash' }]);
    unsubscribe();
  });

  it('VENDER TODO LOOT publica both e sinaliza que o keycard é preservado', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsubscribe = gameBus.on('cmd:sellAllLoot', (payload) => {
      commands.push(payload);
    });

    const state = makeInventoryState({
      stash: makeGrid(12, 8, [
        { instance: makeItem('loot-scrap', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('loot-key', 'item_keycard'), x: 2, y: 0 },
      ]),
    });
    render(<BaseOverlay state={state} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'VENDER TODO LOOT' }));

    expect(commands).toEqual([{ from: 'both' }]);
    unsubscribe();
  });
});

describe('BaseOverlay — cofre do Pet (WP1.4)', () => {
  it('exibe a mini-grade segura no abrigo com contador de células', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);

    expect(document.body.textContent).toContain('COFRE PET (SEGURO)');
    expect(document.body.textContent).toContain('PROTEGIDO NA MORTE');
    expect(document.body.textContent).toContain('0/4 CÉLULAS');
    expect(document.body.textContent).toContain('2×2 · 0/4 CÉLULAS');
    expect(
      screen.getByRole('img', { name: 'Cofre seguro do companion' }).tagName,
    ).toBe('svg');
  });

  it('GUARDAR NO PET no abrigo publica cmd:moveSafeItem', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:moveSafeItem'][] = [];
    gameBus.on('cmd:moveSafeItem', (payload) => {
      commands.push(payload);
    });

    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('button', { name: /^Sucata,/ }));
    await user.click(screen.getByRole('button', { name: 'GUARDAR NO PET' }));

    expect(commands).toEqual([{ direction: 'toSafe', instanceId: 'ui-scrap' }]);
  });
});


describe('BaseOverlay — P2.1 tiers, capacete e novas receitas', () => {
  it('mostra o slot vazio CAPACETE na faixa de equipamento', () => {
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    expect(screen.getByRole('button', { name: 'CAPACETE: vazio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^ARMADURA:/ })).toBeTruthy();
  });

  it('mostra o capacete equipado e aceita selecionar o slot', async () => {
    const user = userEvent.setup();
    const state = makeInventoryState();
    const withHelmet = {
      ...state,
      loadout: {
        ...state.loadout,
        equipment: {
          ...state.loadout.equipment!,
          helmet: makeItem('ui-helmet', 'equip_helmet_tactical'),
        },
      },
    };
    render(<BaseOverlay state={withHelmet} seed={null} />);

    expect(
      screen.getByRole('button', { name: /^CAPACETE: Capacete Tático/ }),
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^CAPACETE: Capacete Tático/ }));
    expect(screen.getByRole('button', { name: 'DESEQUIPAR CAPACETE' })).toBeTruthy();
    expect(document.body.textContent).toContain('SLOT');
    expect(document.body.textContent).toContain('CAPACETE');
  });

  it('exibe receitas P2.1 de calibres e coronhas na Bancada', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'BANCADA' }));

    expect(screen.getByRole('button', { name: 'Fabricar Munição 5.56 ×30' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Munição 7.62 ×20' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Munição 40mm ×3' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Coronha Leve ×1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fabricar Coronha Pesada ×1' })).toBeTruthy();
  });

  it('mostra o cabeçalho de ofertas P2.1 no comerciante', async () => {
    const user = userEvent.setup();
    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    await user.click(screen.getByRole('tab', { name: 'COMERCIANTE' }));

    expect(screen.getByText('33 OFERTAS')).toBeTruthy();
    expect(screen.getByText('Máscara de Gás')).toBeTruthy();
  });
});
