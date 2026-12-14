import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseHud } from '../../src/ui/base/BaseHud';
import { makeGrid, makeInventoryState, makeItem } from './helpers';

describe('BaseHud — barra de atalhos da Base 2D (WP3.1)', () => {
  it('mostra os atalhos [I]/[T]/[B]/[R] e emite os comandos corretos', async () => {
    const user = userEvent.setup();
    const panels: GameEventMap['cmd:openBasePanel'][] = [];
    const unsubPanel = gameBus.on('cmd:openBasePanel', (payload) =>
      panels.push(payload),
    );

    render(<BaseHud />);

    await user.click(screen.getByRole('button', { name: /\[I\] STASH & LOADOUT/ }));
    await user.click(
      screen.getByRole('button', { name: /\[B\] COMERCIANTE \/ BANCADA/ }),
    );
    await user.click(screen.getByRole('button', { name: /\[R\] INICIAR RAID/ }));
    expect(panels).toEqual([
      { panel: 'stash' },
      { panel: 'trader' },
      { panel: 'raid' },
    ]);

    expect(gameBus.getSkillTreeOpen()).toBe(false);
    await user.click(screen.getByRole('button', { name: /\[T\] TALENTOS/ }));
    expect(gameBus.getSkillTreeOpen()).toBe(true);
    unsubPanel();
  });

  it('exibe saldo, alas, buff pré-raid e prompt de interação vindos do bus', () => {
    render(<BaseHud />);

    act(() => {
      gameBus.publishInventory(
        makeInventoryState({
          credits: 900,
          baseWings: { unlocked: [1, 2, 3] },
          preRaidBuff: { kind: 'max_hp' },
        }),
      );
      gameBus.publishBaseScene({
        active: true,
        prompt: '[E] COMERCIANTE — NEGOCIAR',
      });
    });

    expect(document.body.textContent).toContain('900 CR');
    expect(document.body.textContent).toContain('ALAS 3/3');
    expect(document.body.textContent).toContain('BUFF +15 HP');
    const prompt = screen.getByRole('status', { name: 'Interação disponível' });
    expect(prompt.textContent).toContain('[E] COMERCIANTE — NEGOCIAR');

    act(() => {
      gameBus.publishBaseScene({ active: true, prompt: null });
    });
    expect(
      screen.queryByRole('status', { name: 'Interação disponível' }),
    ).toBeNull();
  });

  it('P3.3: botão [A] ARENA fica bloqueado sem Ala 3 e emite cmd:enterArena com Ala 3 + passe', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:enterArena'][] = [];
    const unsubscribe = gameBus.on('cmd:enterArena', (payload) =>
      commands.push(payload),
    );

    const { rerender } = render(<BaseHud />);
    act(() => {
      gameBus.publishInventory(
        makeInventoryState({
          credits: 900,
          baseWings: { unlocked: [1, 2] },
          stash: makeGrid(12, 8, [
            { instance: makeItem('pass-1', 'item_arena_pass', 2), x: 0, y: 0 },
          ]),
        }),
      );
    });
    const locked = screen.getByRole('button', { name: /\[A\] ARENA/ }) as HTMLButtonElement;
    expect(locked.disabled).toBe(true);

    act(() => {
      gameBus.publishInventory(
        makeInventoryState({
          credits: 900,
          baseWings: { unlocked: [1, 2, 3] },
          stash: makeGrid(12, 8, [
            { instance: makeItem('pass-1', 'item_arena_pass', 2), x: 0, y: 0 },
          ]),
        }),
      );
    });
    rerender(<BaseHud />);
    const unlocked = screen.getByRole('button', { name: /\[A\] ARENA/ }) as HTMLButtonElement;
    expect(unlocked.disabled).toBe(false);
    expect(unlocked.textContent).toContain('2× PASSE');
    await user.click(unlocked);
    expect(commands).toEqual([{}]);
    unsubscribe();
  });
});
