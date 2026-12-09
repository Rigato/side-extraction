import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { makeInventoryState, OverlayHarness } from './helpers';

describe('InventoryOverlay — TAB (T1/T3)', () => {
  it('entra no dialog, cicla com Tab e devolve o foco ao fechar', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <OverlayHarness render={(close) => (
        <InventoryOverlay
          state={makeInventoryState()}
          onClose={() => {
            onClose();
            close();
          }}
        />
      )} />,
    );

    const trigger = screen.getByRole('button', { name: 'Abrir overlay' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Inventário' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Nenhum Tab sai do overlay e o gatilho permanece sem foco.
    for (let index = 0; index < 12; index += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.click(screen.getByRole('button', { name: /FECHAR \[TAB\]/ }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('sem onClose, FECHAR publica cmd:closeUi pelo barramento', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:closeUi'][] = [];
    gameBus.on('cmd:closeUi', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: /FECHAR \[TAB\]/ }));

    expect(commands).toEqual([undefined]);
  });

  it('na incursão esconde a coluna da stash e o RESET SAVE', () => {
    render(
      <InventoryOverlay
        state={makeInventoryState({ stashAvailable: false })}
      />,
    );

    expect(document.body.textContent).toContain('OPERADOR // INCURSÃO');
    expect(screen.queryByRole('button', { name: 'RESET SAVE' })).toBeNull();
    expect(screen.queryByText('STASH')).toBeNull();
  });

  it('seleciona a mochila equipada e pede o desequipamento pelo slot', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:unequipEquipment'][] = [];
    gameBus.on('cmd:unequipEquipment', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(screen.getByRole('button', { name: /^MOCHILA:/ }));

    await user.click(
      screen.getByRole('button', { name: 'DESEQUIPAR MOCHILA' }),
    );

    expect(commands).toEqual([{ slot: 'backpack' }]);
  });

  it('seleciona um colete na stash e pede o equipamento no slot armor', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:equipEquipment'][] = [];
    gameBus.on('cmd:equipEquipment', (payload) => {
      commands.push(payload);
    });

    render(<InventoryOverlay state={makeInventoryState()} />);
    await user.click(
      screen.getByRole('button', { name: /^Colete Balístico,/ }),
    );
    await user.click(
      screen.getByRole('button', { name: /^Equipar ARMADURA$/i }),
    );

    expect(commands).toEqual([
      { instanceId: 'ui-stash-armor', slot: 'armor' },
    ]);
  });
});
