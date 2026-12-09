import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { makeInventoryState } from './helpers';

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

    render(<BaseOverlay state={makeInventoryState()} seed={null} />);
    const button = screen.getByRole('button', { name: 'EQUIPAMENTO BÁSICO' });
    expect((button as HTMLButtonElement).disabled).toBe(false);

    await user.click(button);

    expect(commands).toEqual([undefined]);
  });
});
