import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT_UI_STATE } from '../../src/shared/gamepadMath';
import { settingsStore } from '../../src/shared/settings';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { BaseHud } from '../../src/ui/base/BaseHud';
import { makeGrid, makeInventoryState, makeItem } from './helpers';

afterEach(() => {
  settingsStore.resetPreferences();
  gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
});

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

  it('WP3.4: exibe glyphs de gamepad no modo auto e botão CONFIG abre settings', async () => {
    const user = userEvent.setup();
    const settingsEvents: boolean[] = [];
    const unsubscribe = gameBus.on('ui:settings', ({ open }) =>
      settingsEvents.push(open),
    );
    gameBus.publishInputState({
      lastInputKind: 'gamepad',
      connected: true,
      id: 'Xbox Wireless Controller',
      preset: 'xbox',
      activeButtons: [],
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
    });

    render(<BaseHud />);
    act(() => {
      gameBus.publishBaseScene({
        active: true,
        prompt: '[E] COMERCIANTE — NEGOCIAR',
      });
    });

    expect(
      screen.getByRole('status', { name: 'Interação disponível' }).textContent,
    ).toContain('(B) COMERCIANTE — NEGOCIAR');
    expect(
      screen.getByRole('button', { name: /\(START\) STASH & LOADOUT/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /\(Y\) TALENTOS/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: /\(X\) COMERCIANTE \/ BANCADA/,
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /\(RB\) INICIAR RAID/ }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /\(LB\) ARENA/ })).toBeTruthy();
    expect(document.body.textContent).toContain('STICK ESQ. MOVE');

    await user.click(
      screen.getByRole('button', { name: /\(SELECT\) CONFIG/ }),
    );
    expect(settingsEvents).toEqual([true]);
    expect(gameBus.getSettingsOpen()).toBe(true);
    unsubscribe();
  });

  it('WP3.4: promptMode força teclado/gamepad e o preset PlayStation usa (○)/(✕)', () => {
    gameBus.publishInputState({
      lastInputKind: 'gamepad',
      connected: true,
      id: 'DualSense Wireless Controller',
      preset: 'playstation',
      activeButtons: [],
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
    });
    settingsStore.setPromptMode('keyboard');
    const { rerender } = render(<BaseHud />);
    act(() => {
      gameBus.publishBaseScene({
        active: true,
        prompt: '[E] MÉDICO — ATENDIMENTO',
      });
    });
    expect(document.body.textContent).toContain('[E] MÉDICO — ATENDIMENTO');
    expect(document.body.textContent).toContain('[I] STASH & LOADOUT');

    act(() => {
      settingsStore.setPromptMode('gamepad');
    });
    rerender(<BaseHud />);
    expect(document.body.textContent).toContain('(○) MÉDICO — ATENDIMENTO');
    expect(document.body.textContent).toContain('(OPTIONS) STASH & LOADOUT');
    expect(document.body.textContent).toContain('(△) TALENTOS');
  });
});
