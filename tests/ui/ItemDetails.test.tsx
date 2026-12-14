import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { ITEM_DEFS } from '../../src/shared/items';
import { ItemDetails } from '../../src/ui/inventory/ItemDetails';
import { makeItem } from './helpers';

function details(instanceId: string, defId: 'weapon_pistol' | 'weapon_smg') {
  return (
    <ItemDetails
      item={{ instance: makeItem(instanceId, defId), x: 0, y: 0 }}
      def={ITEM_DEFS[defId]}
      container="backpack"
      disassemble
      disassemblyLabel={defId === 'weapon_pistol' ? '2× Sucata' : '4× Sucata'}
    />
  );
}

describe('ItemDetails — DESMONTAR (WP1.3)', () => {
  it('2 cliques Confirmam e emitem cmd:disassembleItem uma única vez', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    const unsubscribe = gameBus.on('cmd:disassembleItem', (payload) => {
      commands.push(payload);
    });

    render(details('details-pistol', 'weapon_pistol'));

    expect(screen.getByText('2× Sucata')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Desmontar Pistola 9mm da mochila' }),
    );
    expect(commands).toEqual([]);
    expect(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    ).toBeTruthy();

    await user.click(
      screen.getByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    );
    expect(commands).toEqual([{ instanceId: 'details-pistol' }]);
    unsubscribe();
  });

  it('funciona por teclado e desarma ao trocar a seleção', async () => {
    const user = userEvent.setup();
    const { rerender } = render(details('details-armed', 'weapon_pistol'));

    const arm = screen.getByRole('button', {
      name: 'Desmontar Pistola 9mm da mochila',
    });
    arm.focus();
    await user.keyboard('{Enter}');
    expect(arm.getAttribute('aria-pressed')).toBe('true');

    rerender(details('details-other', 'weapon_smg'));
    expect(
      screen.getByRole('button', { name: 'Desmontar SMG 9mm da mochila' }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Confirmar desmontagem de Pistola 9mm' }),
    ).toBeNull();
  });

  it('esconde a ação quando o item não é da mochila', () => {
    render(
      <ItemDetails
        item={{ instance: makeItem('stash-pistol', 'weapon_pistol'), x: 0, y: 0 }}
        def={ITEM_DEFS.weapon_pistol}
        container="stash"
        disassemble
      />,
    );

    expect(screen.queryByRole('button', { name: /Desmontar Pistola/ })).toBeNull();
  });
});
