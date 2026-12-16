import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { gameBus } from '../../src/shared/gameBus';
import type { GameState, RunState } from '../../src/shared/state';
import { DebugHud } from '../../src/ui/hud/DebugHud';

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
    interactPrompt: null,
    enemiesAlive: 2,
    ...overrides,
  };
}

function makeState(run: RunState = makeRun(), weightRatio = 0.2): GameState {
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
      weightRatio,
      grapple: 'idle',
    },
    run,
  };
}

/** Publica o snapshot antes da montagem (o hook lê o retido no GameBus). */
function renderWithState(state: GameState) {
  act(() => {
    gameBus.publishState(state);
  });
  return render(<DebugHud />);
}

describe('DebugHud — estamina real (P5.2)', () => {
  it('exibe stamina 42/100 e a barra viva no cluster de vitais', () => {
    renderWithState(makeState(makeRun({ stamina: 42, maxStamina: 100 })));

    const vitals = screen.getByLabelText('Vitais do operador');
    expect(vitals.textContent).toContain('STAMINA');
    expect(vitals.textContent).toContain('42/100');

    const meter = within(vitals).getByRole('meter', { name: 'Stamina' });
    expect(meter.getAttribute('aria-valuenow')).toBe('42');
    expect(meter.getAttribute('aria-valuemax')).toBe('100');
  });

  it('atualiza a estamina em tempo real com novos snapshots do gameBus', () => {
    renderWithState(makeState(makeRun({ stamina: 42, maxStamina: 100 })));
    expect(screen.getByLabelText('Vitais do operador').textContent).toContain(
      '42/100',
    );

    act(() => {
      gameBus.publishState(makeState(makeRun({ stamina: 17, maxStamina: 100 })));
    });
    expect(screen.getByLabelText('Vitais do operador').textContent).toContain(
      '17/100',
    );
    expect(
      within(screen.getByLabelText('Vitais do operador'))
        .getByRole('meter', { name: 'Stamina' })
        .getAttribute('aria-valuenow'),
    ).toBe('17');
  });

  it('usa maxStamina 100 como fallback em snapshots legados sem o campo', () => {
    const legacy = {
      ...makeRun({ stamina: 33 }),
      maxStamina: undefined,
    } as unknown as RunState;
    renderWithState(makeState(legacy));

    expect(screen.getByLabelText('Vitais do operador').textContent).toContain(
      '33/100',
    );
    expect(
      within(screen.getByLabelText('Vitais do operador'))
        .getByRole('meter', { name: 'Stamina' })
        .getAttribute('aria-valuemax'),
    ).toBe('100');
  });
});

describe('DebugHud — aviso de sprint bloqueado por peso (≥95%)', () => {
  it('com weightRatio 0.95 mostra o aviso e pinta a barra de estamina em rust', () => {
    renderWithState(makeState(makeRun({ stamina: 30 }), 0.95));

    const vitals = screen.getByLabelText('Vitais do operador');
    const warning = within(vitals).getByRole('status');
    expect(warning.textContent).toContain('SPRINT BLOQUEADO (PESO ≥95%)');

    const meter = within(vitals).getByRole('meter', { name: 'Stamina' });
    expect(meter.querySelectorAll('.bg-rust').length).toBeGreaterThan(0);
    expect(meter.querySelectorAll('.bg-cyan').length).toBe(0);
  });

  it('com peso 0.8 não mostra aviso e mantém a barra em cyan', () => {
    renderWithState(makeState(makeRun({ stamina: 30 }), 0.8));

    const vitals = screen.getByLabelText('Vitais do operador');
    expect(within(vitals).queryByText(/SPRINT BLOQUEADO/)).toBeNull();

    const meter = within(vitals).getByRole('meter', { name: 'Stamina' });
    expect(meter.querySelectorAll('.bg-cyan').length).toBeGreaterThan(0);
    expect(meter.querySelectorAll('.bg-rust').length).toBe(0);
  });

  it('o aviso desaparece quando o peso volta abaixo do limiar', () => {
    renderWithState(makeState(makeRun({ stamina: 30 }), 0.96));
    expect(
      within(screen.getByLabelText('Vitais do operador')).getByText(
        /SPRINT BLOQUEADO/,
      ),
    ).toBeTruthy();

    act(() => {
      gameBus.publishState(makeState(makeRun({ stamina: 30 }), 0.94));
    });
    expect(
      within(screen.getByLabelText('Vitais do operador')).queryByText(
        /SPRINT BLOQUEADO/,
      ),
    ).toBeNull();
  });
});
