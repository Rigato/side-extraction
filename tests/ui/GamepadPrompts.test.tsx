import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  NEUTRAL_INPUT_UI_STATE,
  type InputUiState,
} from '../../src/shared/gamepadMath';
import { gameBus } from '../../src/shared/gameBus';
import { settingsStore } from '../../src/shared/settings';
import type { GameState, RunState } from '../../src/shared/state';
import { useGamepadMenuNav } from '../../src/ui/hooks/useGamepadMenuNav';
import { AudioControls } from '../../src/ui/hud/AudioControls';
import { DebugHud } from '../../src/ui/hud/DebugHud';
import { RaidStatus } from '../../src/ui/hud/RaidStatus';

function makeRun(overrides: Partial<RunState> = {}): RunState {
  return {
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    ammo: 12,
    reserveAmmo: 45,
    backpackWeightKg: 8,
    maxBackpackWeightKg: 48,
    extractionProximity: 240,
    raidSeed: 42,
    raidClockMs: 900_000,
    extractionChannelMs: null,
    status: 'active',
    inventory: {
      weightKg: 8,
      maxWeightKg: 48,
      usedSlots: 3,
      totalSlots: 48,
      itemCount: 3,
    },
    weapon: null,
    interactPrompt: 'ABRIR CAIXA [E]',
    enemiesAlive: 2,
    ...overrides,
  };
}

function makeState(run: RunState = makeRun()): GameState {
  return {
    tick: 1,
    fps: 60,
    player: {
      position: { x: 100, y: 100 },
      velocity: { x: 0, y: 0 },
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.2,
      grapple: 'idle',
    },
    run,
  };
}

const GAMEPAD_INPUT: InputUiState = {
  lastInputKind: 'gamepad',
  connected: true,
  id: 'Xbox Wireless Controller',
  preset: 'xbox',
  activeButtons: [],
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
};

afterEach(() => {
  settingsStore.resetPreferences();
  gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
  gameBus.publishSettingsOpen(false);
});

describe('Prompts dinâmicos no HUD da raid (DebugHud)', () => {
  it('alterna [E] ↔ (B) conforme lastInputKind e promptMode', async () => {
    const user = userEvent.setup();
    render(<DebugHud />);
    await user.click(
      screen.getByRole('button', { name: 'Abrir console de debug' }),
    );
    act(() => {
      gameBus.publishState(makeState());
    });
    expect(document.body.textContent).toContain('ABRIR CAIXA [E]');
    expect(document.body.textContent).toContain('A/D mover');

    act(() => {
      gameBus.publishInputState(GAMEPAD_INPUT);
    });
    expect(document.body.textContent).toContain('ABRIR CAIXA (B)');
    expect(document.body.textContent).not.toContain('ABRIR CAIXA [E]');
    expect(document.body.textContent).toContain('STICK ESQ.');
    expect(document.body.textContent).toContain('STICK DIR.');

    act(() => {
      settingsStore.setPromptMode('keyboard');
    });
    expect(document.body.textContent).toContain('ABRIR CAIXA [E]');

    act(() => {
      gameBus.publishInputState(NEUTRAL_INPUT_UI_STATE);
      settingsStore.setPromptMode('gamepad');
    });
    expect(document.body.textContent).toContain('ABRIR CAIXA (B)');
  });
});

describe('Botões discretos de configurações no HUD', () => {
  it('AudioControls e o ponto único CONFIG do DebugHud abrem ui:settings; RaidStatus não duplica o botão', async () => {
    const user = userEvent.setup();
    const audioView = render(<AudioControls />);
    await user.click(
      screen.getByRole('button', { name: 'Abrir configurações' }),
    );
    expect(gameBus.getSettingsOpen()).toBe(true);
    audioView.unmount();

    act(() => {
      gameBus.publishSettingsOpen(false);
    });

    const raidStatus = render(<RaidStatus run={makeRun()} />);
    expect(
      screen.queryByRole('button', { name: 'Abrir configurações' }),
    ).toBeNull();
    raidStatus.unmount();

    render(<DebugHud />);
    await user.click(
      screen.getByRole('button', { name: 'Abrir configurações' }),
    );
    expect(gameBus.getSettingsOpen()).toBe(true);
  });
});

function NavHost() {
  useGamepadMenuNav();
  const [clicks, setClicks] = useState(0);
  const [tab, setTab] = useState<'a' | 'b'>('a');
  return (
    <div role="dialog" aria-modal="true" aria-label="Menu de teste">
      <button type="button" onClick={() => setClicks((value) => value + 1)}>
        Confirmar ação
      </button>
      <div role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'a'}
          onClick={() => setTab('a')}
        >
          Aba A
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'b'}
          onClick={() => setTab('b')}
        >
          Aba B
        </button>
      </div>
      <output data-testid="clicks">{clicks}</output>
      <output data-testid="tab">{tab}</output>
    </div>
  );
}

describe('Menu por gamepad (ui:nav)', () => {
  it('D-pad move foco, A confirma clique, LB/RB trocam aba e B fecha overlay', () => {
    render(<NavHost />);
    const dialog = screen.getByRole('dialog', { name: 'Menu de teste' });

    act(() => {
      gameBus.emit('ui:nav', { action: 'down' });
    });
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Confirmar ação' }),
    );

    act(() => {
      gameBus.emit('ui:nav', { action: 'confirm' });
    });
    expect(screen.getByTestId('clicks').textContent).toBe('1');

    act(() => {
      gameBus.emit('ui:nav', { action: 'next' });
    });
    expect(screen.getByTestId('tab').textContent).toBe('b');
    expect(document.activeElement).toBe(
      screen.getByRole('tab', { name: 'Aba B' }),
    );

    act(() => {
      gameBus.emit('ui:nav', { action: 'prev' });
    });
    expect(screen.getByTestId('tab').textContent).toBe('a');

    // Cancelar com settings aberto fecha o painel; com uiMode != game emite cmd:closeUi.
    const closeUi: unknown[] = [];
    const unsubscribe = gameBus.on('cmd:closeUi', (payload) =>
      closeUi.push(payload),
    );
    gameBus.publishSettingsOpen(true);
    act(() => {
      gameBus.emit('ui:nav', { action: 'cancel' });
    });
    expect(gameBus.getSettingsOpen()).toBe(false);

    gameBus.publishUiMode('inventory');
    act(() => {
      gameBus.emit('ui:nav', { action: 'cancel' });
    });
    expect(closeUi).toEqual([undefined]);
    gameBus.publishUiMode('game');
    unsubscribe();
    fireEvent.keyDown(dialog, { key: 'Tab' });
  });
});
