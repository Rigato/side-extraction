import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { DeathOverlay } from '../../src/ui/hud/DeathOverlay';

function DeathHarness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir morte
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Sair da morte
      </button>
      {open ? <DeathOverlay /> : null}
    </>
  );
}

describe('DeathOverlay — morte (T3)', () => {
  it('foco entra, fica preso no dialog e volta ao gatilho ao fechar', async () => {
    const user = userEvent.setup();
    render(<DeathHarness />);
    const trigger = screen.getByRole('button', { name: 'Abrir morte' });

    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Operador morto' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const respawn = screen.getByRole('button', { name: 'RESPAWN [BACKSPACE]' });
    expect(document.activeElement).toBe(respawn);

    for (let index = 0; index < 4; index += 1) {
      await user.tab();
      expect(document.activeElement).toBe(respawn);
    }
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(respawn);

    fireEvent.click(screen.getByRole('button', { name: 'Sair da morte' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('RESPAWN publica debug:resetRoom', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['debug:resetRoom'][] = [];
    gameBus.on('debug:resetRoom', (payload) => {
      commands.push(payload);
    });

    render(<DeathOverlay />);
    await user.click(screen.getByRole('button', { name: 'RESPAWN [BACKSPACE]' }));

    expect(commands).toEqual([undefined]);
  });
});
