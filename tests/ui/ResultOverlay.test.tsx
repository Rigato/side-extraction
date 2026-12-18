import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { ResultOverlay } from '../../src/ui/raid/ResultOverlay';
import { RESULT_DEATH_POLICY_NOTE } from '../../src/ui/raid/resultViewMath';

const KIT_NOTICE_DEATH =
  'MOCHILA E CINTO PERDIDOS — SEM REPOSIÇÃO AUTOMÁTICA; SEM MOCHILA, O EQUIPAMENTO BÁSICO CONCEDE 1× POCHETE DE MOCHILA (ANTI-SOFTLOCK)';

const death: GameEventMap['run:ended'] = {
  outcome: 'dead',
  cause: 'killed',
  stats: {
    outcome: 'dead',
    cause: 'killed',
    seed: 42,
    elapsedMs: 185_000,
    kills: 3,
    carried: null,
    lost: [
      { defId: 'loot_scrap', name: 'Sucata', quantity: 2 },
      { defId: 'item_medkit', name: 'Medkit', quantity: 1 },
    ],
  },
};

const extraction: GameEventMap['run:ended'] = {
  outcome: 'extracted',
  cause: 'extraction',
  stats: {
    outcome: 'extracted',
    cause: 'extraction',
    seed: 42,
    elapsedMs: 242_000,
    kills: 5,
    carried: { itemCount: 7, weightKg: 12.5, value: 340 },
    lost: null,
  },
};

const deathWithGear: GameEventMap['run:ended'] = {
  ...death,
  stats: {
    ...death.stats,
    lost: [
      { defId: 'equip_backpack_basic', name: 'Mochila Tática', quantity: 1 },
      { defId: 'equip_belt_basic', name: 'Cinto Tático', quantity: 1 },
      { defId: 'equip_body_armor_basic', name: 'Colete Balístico', quantity: 1 },
    ],
  },
};

function ResultHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir resultado
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Sair do resultado
      </button>
      {open ? <ResultOverlay result={death} /> : null}
    </>
  );
}

describe('ResultOverlay — morte/extração (T1/T3)', () => {
  it('renderiza o estado de morte, a política e a carga perdida', () => {
    render(<ResultOverlay result={death} />);

    expect(screen.getByRole('heading', { name: 'OPERADOR MORTO' })).toBeTruthy();
    expect(document.body.textContent).toContain(
      'SINAL PERDIDO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO',
    );
    expect(document.body.textContent).toContain(KIT_NOTICE_DEATH);
    expect(document.body.textContent).not.toContain('KIT PADRÃO RESTAURADO');
    const policy = screen.getByRole('region', { name: 'Política de morte' });
    expect(policy.textContent).toContain(
      'POLÍTICA DE MORTE // PERDAS E DANOS',
    );
    expect(policy.textContent).toContain('MOCHILA / CINTO SEMPRE PERDIDOS');
    expect(policy.textContent).toContain(RESULT_DEATH_POLICY_NOTE);
    expect(screen.getByRole('region', { name: 'Carga perdida' })).toBeTruthy();
    expect(document.body.textContent).toContain('Sucata');
    expect(document.body.textContent).toContain('Medkit');
    expect(document.body.textContent).toContain('03:05');
  });

  it('lista mochila, cinto e armadura perdidos junto da política de morte', () => {
    render(<ResultOverlay result={deathWithGear} />);

    const lost = screen.getByRole('region', { name: 'Carga perdida' });
    expect(lost.textContent).toContain('3 TIPOS · ×3');
    expect(within(lost).getByText('Mochila Tática')).toBeTruthy();
    expect(within(lost).getByText('Cinto Tático')).toBeTruthy();
    expect(within(lost).getByText('Colete Balístico')).toBeTruthy();
    expect(lost.textContent).toContain(KIT_NOTICE_DEATH);

    const policy = screen.getByRole('region', { name: 'Política de morte' });
    expect(policy.textContent).toContain('45% DE CHANCE DE PERDA');
    expect(policy.textContent).toContain('20%–60% DE DANO');
    expect(policy.textContent).toContain('STASH E COFRE PET PRESERVADOS');
  });

  it('renderiza o estado de extração e a carga preservada', () => {
    render(<ResultOverlay result={extraction} />);

    expect(screen.getByRole('heading', { name: 'EXTRAÍDO' })).toBeTruthy();
    expect(document.body.textContent).toContain(
      'SINAL CONFIRMADO — MOCHILA PRESERVADA',
    );
    expect(
      screen.getByRole('region', { name: 'Carga preservada' }),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Carga perdida' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Política de morte' })).toBeNull();
    expect(document.body.textContent).toContain('VALOR EXTRAÍDO');
    expect(document.body.textContent).toContain('340 CR');
    expect(document.body.textContent).not.toContain('0x0000002A');
    expect(document.body.textContent).not.toContain('SEED');
    expect(document.body.textContent).not.toContain(KIT_NOTICE_DEATH);
    expect(document.body.textContent).not.toContain('POLÍTICA DE MORTE');
  });

  it('timeout exibe política, sub-cabeçalho e nota de perda de mochila/cinto', () => {
    const timeout: GameEventMap['run:ended'] = {
      ...death,
      cause: 'timeout',
      stats: { ...death.stats, cause: 'timeout' },
    };

    render(<ResultOverlay result={timeout} />);

    expect(document.body.textContent).toContain(
      'TEMPO ESGOTADO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO',
    );
    expect(document.body.textContent).toContain(KIT_NOTICE_DEATH);
    expect(document.body.textContent).not.toContain('KIT PADRÃO RESTAURADO');
    const policy = screen.getByRole('region', { name: 'Política de morte' });
    expect(policy.textContent).toContain(RESULT_DEATH_POLICY_NOTE);
  });

  it('sem resultado, mostra o placeholder acessível e recebe o foco', () => {
    render(<ResultOverlay result={null} />);
    const dialog = screen.getByRole('dialog', { name: 'Resultado da incursão' });

    expect(dialog.getAttribute('aria-busy')).toBe('true');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.body.textContent).toContain('AGUARDANDO RESULTADO...');
    expect(document.activeElement).toBe(dialog);
  });

  it('atualizar de "aguardando" para o relatório mantém o foco preso', () => {
    const { rerender } = render(<ResultOverlay result={null} />);
    const dialog = screen.getByRole('dialog', { name: 'Resultado da incursão' });
    expect(document.activeElement).toBe(dialog);

    rerender(<ResultOverlay result={death} />);

    const currentDialog = screen.getByRole('dialog', {
      name: 'Resultado da incursão',
    });
    const button = screen.getByRole('button', { name: 'IR PARA A BASE' });
    expect(currentDialog.contains(document.activeElement)).toBe(true);

    // O único botão é o primeiro e o último da ordem: Tab e Shift+Tab nele.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Tab' });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: 'Tab' });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(button, { key: 'Tab', shift: true });
    expect(document.activeElement).toBe(button);
  });

  it('foco entra, IR PARA A BASE publica cmd:goToBase e retorna ao sair', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:goToBase'][] = [];
    gameBus.on('cmd:goToBase', (payload) => {
      commands.push(payload);
    });

    render(<ResultHarness />);
    const trigger = screen.getByRole('button', { name: 'Abrir resultado' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Resultado da incursão' });
    const button = screen.getByRole('button', { name: 'IR PARA A BASE' });
    expect(document.activeElement).toBe(button);

    for (let index = 0; index < 4; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.click(button);
    expect(commands).toEqual([undefined]);

    fireEvent.click(screen.getByRole('button', { name: 'Sair do resultado' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('exibe XP ganho, level-up e pontos quando o resumo existe', () => {
    render(
      <ResultOverlay
        result={extraction}
        progression={{
          xp: 208,
          levelBefore: 1,
          levelAfter: 2,
          pointsGained: 1,
          leveledUp: true,
          source: 'run',
        }}
      />,
    );

    expect(screen.getByRole('region', { name: 'Progressão' })).toBeTruthy();
    expect(document.body.textContent).toContain('+208');
    expect(document.body.textContent).toContain('XP GANHO');
    expect(document.body.textContent).toContain('LEVEL UP · NÍVEL 2');
    expect(document.body.textContent).toContain('1 → 2');
    expect(document.body.textContent).toContain('+1');
    expect(document.body.textContent).toContain('PONTO DE TALENTO');
  });

  it('sem resumo de progressão continua retrocompatível (não mostra seção)', () => {
    render(<ResultOverlay result={extraction} progression={null} />);
    expect(screen.queryByRole('region', { name: 'Progressão' })).toBeNull();
    expect(document.body.textContent).not.toContain('XP GANHO');
  });
});
