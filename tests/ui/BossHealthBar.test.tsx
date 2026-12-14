import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BossHudState, RunState } from '../../src/shared/state';
import { BossHealthBar } from '../../src/ui/hud/BossHealthBar';
import { RaidStatus } from '../../src/ui/hud/RaidStatus';

function makeBoss(overrides: Partial<BossHudState> = {}): BossHudState {
  return {
    id: 'enemy-boss-main-10-0',
    name: 'Vigia de Caldeira',
    hp: 390,
    maxHp: 520,
    phase: 1,
    enraged: false,
    engaged: true,
    telegraphing: false,
    ...overrides,
  };
}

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
    enemiesAlive: 9,
    ...overrides,
  };
}

describe('BossHealthBar — HUD dedicado do chefe (WP2.2)', () => {
  it('não renderiza sem boss ou enquanto o chefe não está engajado', () => {
    const { container, rerender } = render(<BossHealthBar boss={null} />);
    expect(container.firstChild).toBeNull();

    rerender(<BossHealthBar boss={makeBoss({ engaged: false })} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByLabelText(/Chefe:/)).toBeNull();
  });

  it('mostra nome, fase, barra de vida e valores em HP', () => {
    render(<BossHealthBar boss={makeBoss()} />);

    const panel = screen.getByLabelText('Chefe: Vigia de Caldeira');
    expect(panel.textContent).toContain('VIGIA DE CALDEIRA');
    expect(panel.textContent).toContain('FASE 1');
    expect(panel.textContent).toContain('390 / 520');

    const meter = screen.getByRole('meter', {
      name: 'Vida do chefe Vigia de Caldeira',
    });
    expect(meter.getAttribute('aria-valuenow')).toBe('390');
    expect(meter.getAttribute('aria-valuemax')).toBe('520');
  });

  it('troca para FÚRIA e avisa 40MM TELEGRAFADO abaixo de 50% HP', () => {
    render(
      <BossHealthBar
        boss={makeBoss({ hp: 180, phase: 2, enraged: true, telegraphing: true })}
      />,
    );

    const panel = screen.getByLabelText('Chefe: Vigia de Caldeira');
    expect(panel.textContent).toContain('FÚRIA');
    expect(panel.textContent).toContain('40MM TELEGRAFADO');
    expect(panel.className).toContain('rust');
  });

  it('RaidStatus incorpora a barra quando o snapshot traz run.boss engajado', () => {
    render(<RaidStatus run={makeRun({ boss: makeBoss() })} />);

    expect(screen.getByLabelText('Chefe: Vigia de Caldeira')).toBeTruthy();
    expect(
      screen.getByRole('meter', { name: 'Vida do chefe Vigia de Caldeira' }),
    ).toBeTruthy();
  });

  it('RaidStatus mantém compatibilidade sem o campo opcional boss', () => {
    render(<RaidStatus run={makeRun()} />);

    expect(screen.getByRole('timer').textContent).toBe('15:00');
    expect(screen.queryByLabelText(/Chefe:/)).toBeNull();
  });
});
