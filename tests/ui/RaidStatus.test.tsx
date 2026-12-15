import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { gameBus } from '../../src/shared/gameBus';
import type { RunState } from '../../src/shared/state';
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
    interactPrompt: null,
    enemiesAlive: 6,
    ...overrides,
  };
}

describe('RaidStatus — fase de perigo do relógio (WP1.2)', () => {
  it('mostra RISCO 1 (estável) quando o snapshot não traz a fase', () => {
    render(<RaidStatus run={makeRun()} />);

    const chip = screen.getByLabelText('Fase de perigo 1 de 3: ESTÁVEL');
    expect(chip.textContent).toContain('RISCO 1');
    expect(chip.textContent).toContain('ESTÁVEL');
  });

  it('mostra alerta de setor na fase 2', () => {
    render(<RaidStatus run={makeRun({ dangerPhase: 2 })} />);

    const chip = screen.getByLabelText('Fase de perigo 2 de 3: ALERTA DE SETOR');
    expect(chip.textContent).toContain('RISCO 2');
  });

  it('mostra colapso crítico na fase 3', () => {
    render(<RaidStatus run={makeRun({ dangerPhase: 3 })} />);

    const chip = screen.getByLabelText(
      'Fase de perigo 3 de 3: COLAPSO CRÍTICO',
    );
    expect(chip.textContent).toContain('RISCO 3');
    expect(chip.className).toContain('rust');
  });

  it('normaliza um valor inesperado de fase para 1', () => {
    render(
      <RaidStatus
        run={makeRun({ dangerPhase: 7 as unknown as RunState['dangerPhase'] })}
      />,
    );

    expect(
      screen.getByLabelText('Fase de perigo 1 de 3: ESTÁVEL'),
    ).toBeTruthy();
  });

  it('continua mostrando relógio e distância de extração', () => {
    render(<RaidStatus run={makeRun({ dangerPhase: 2 })} />);

    expect(screen.getByRole('timer').textContent).toBe('15:00');
    expect(screen.getByText(/EXTR/)).toBeTruthy();
  });

  it('não renderiza fora de uma raid (seed ausente)', () => {
    render(<RaidStatus run={makeRun({ raidSeed: null })} />);

    expect(screen.queryByLabelText(/Fase de perigo/)).toBeNull();
  });

  it('mostra o nome do bioma da incursão e cai em industrial quando ausente', () => {
    const { unmount } = render(<RaidStatus run={makeRun({ biome: 'mall' })} />);
    expect(screen.getByLabelText('Bioma da incursão: Shopping Soterrado')).toBeTruthy();
    expect(screen.getByText('Shopping Soterrado')).toBeTruthy();
    unmount();

    render(<RaidStatus run={makeRun()} />);
    expect(screen.getByLabelText('Bioma da incursão: Complexo Industrial')).toBeTruthy();
  });
});

describe('RaidStatus — extração sob pressão (WP1.1)', () => {
  function alarmRun(
    overrides: Partial<NonNullable<RunState['extraction']>> = {},
  ): RunState {
    return makeRun({
      extractionChannelMs: 12_000,
      extraction: {
        id: 'extraction-north-0',
        variant: 'alarm',
        phase: 'alarm',
        heldMs: 6_000,
        totalMs: 18_000,
        remainingMs: 12_000,
        progress: 1 / 3,
        hostileWarning: true,
        reinforcementWave: 1,
        ...overrides,
      },
    });
  }

  it('mostra contagem, progresso e aviso de patrulha hostil no alarme', () => {
    render(<RaidStatus run={alarmRun()} />);

    const group = screen.getByRole('group', {
      name: /Extração por sinalizador: SINALIZADOR ATIVO/,
    });
    expect(group.textContent).toContain('SINALIZADOR ATIVO');
    expect(group.textContent).toContain('12s');
    expect(group.textContent).toContain('PATRULHA HOSTIL');
    expect(group.textContent).toContain('ONDA 1');

    const meter = screen.getByRole('meter', {
      name: /Progresso do sinalizador de extração/,
    });
    expect(meter.getAttribute('aria-valuenow')).toBe('33');
  });

  it('ao liberar a extração troca para EMBARCAR/ZONA e esconde a contagem', () => {
    render(
      <RaidStatus
        run={alarmRun({
          phase: 'ready',
          heldMs: 18_000,
          totalMs: 0,
          remainingMs: 0,
          progress: 1,
          hostileWarning: false,
          reinforcementWave: 0,
        })}
      />,
    );

    expect(
      screen.getByRole('group', {
        name: /Extração por sinalizador: EXTRAÇÃO LIBERADA/,
      }),
    ).toBeTruthy();
    expect(screen.getByText('EMBARCAR')).toBeTruthy();
    expect(screen.getByText('ZONA')).toBeTruthy();
    expect(screen.queryByText(/PATRULHA HOSTIL/)).toBeNull();
  });

  it('mantém o chip de EXTRAINDO na extração silenciosa, sem o banner de alarme', () => {
    render(
      <RaidStatus
        run={makeRun({
          extractionChannelMs: 1_500,
          extraction: {
            id: 'extraction-far-1',
            variant: 'silent',
            phase: 'boarding',
            heldMs: 1_500,
            totalMs: 3_000,
            remainingMs: 1_500,
            progress: 0.5,
            hostileWarning: false,
            reinforcementWave: 0,
          },
        })}
      />,
    );

    expect(screen.getByText(/EXTRAINDO/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: /Extração por sinalizador/ })).toBeNull();
    expect(screen.queryByText(/PATRULHA HOSTIL/)).toBeNull();
  });

  it('sem extração ativa continua mostrando o HUD antigo', () => {
    render(<RaidStatus run={makeRun()} />);

    expect(screen.queryByRole('group', { name: /Extração por sinalizador/ })).toBeNull();
    expect(screen.getByText(/EXTR/)).toBeTruthy();
  });
});

describe('RaidStatus — WP4.11 extração ruidosa vs silenciosa', () => {
  it('identifica explicitamente a extração ruidosa no HUD', () => {
    render(
      <RaidStatus
        run={makeRun({
          extractionChannelMs: 12_000,
          extraction: {
            id: 'extraction-north-0',
            variant: 'alarm',
            phase: 'alarm',
            heldMs: 6_000,
            totalMs: 18_000,
            remainingMs: 12_000,
            progress: 1 / 3,
            hostileWarning: true,
            reinforcementWave: 0,
          },
        })}
      />,
    );

    const group = screen.getByRole('group', {
      name: /Extração por sinalizador: SINALIZADOR ATIVO/,
    });
    expect(group.textContent).toContain('EXTRAÇÃO RUIDOSA [ALARME · DEFESA]');
  });

  it('mostra EXTRAÇÃO SILENCIOSA [TRANCADA] e a dica da condição sorteada', () => {
    gameBus.publishSilentExtraction({
      extractionId: 'extraction-far-1',
      kind: 'hacker',
      lockState: 'locked',
      hint: 'ACESSO CRIPTOGRAFADO — PROCURE TERMINAL CLANDESTINO',
    });
    render(<RaidStatus run={makeRun()} />);

    const group = screen.getByRole('group', {
      name: 'Extração silenciosa: EXTRAÇÃO SILENCIOSA [TRANCADA]',
    });
    expect(group.textContent).toContain('EXTRAÇÃO SILENCIOSA [TRANCADA]');
    expect(group.textContent).toContain('TRAVADA');
    expect(group.textContent).toContain(
      'ACESSO CRIPTOGRAFADO — PROCURE TERMINAL CLANDESTINO',
    );
  });

  it('troca para EXTRAÇÃO SILENCIOSA [LIBERADA] e esconde a dica', () => {
    gameBus.publishSilentExtraction({
      extractionId: 'extraction-far-1',
      kind: 'override',
      lockState: 'ready',
      hint: 'TRAVA DE SEGURANÇA — REQUER OVERRIDE',
    });
    render(<RaidStatus run={makeRun()} />);

    const group = screen.getByRole('group', {
      name: 'Extração silenciosa: EXTRAÇÃO SILENCIOSA [LIBERADA]',
    });
    expect(group.textContent).toContain('EXTRAÇÃO SILENCIOSA [LIBERADA]');
    expect(group.textContent).toContain('PRONTA');
    expect(group.textContent).not.toContain('REQUER OVERRIDE');
  });

  it('exibe o status silencioso junto do canal de 3 s sem banner de alarme', () => {
    gameBus.publishSilentExtraction({
      extractionId: 'extraction-far-1',
      kind: 'lever',
      lockState: 'ready',
      hint: 'CIRCUITO SEM ENERGIA — BUSQUE O DISJUNTOR',
    });
    render(
      <RaidStatus
        run={makeRun({
          extractionChannelMs: 1_500,
          extraction: {
            id: 'extraction-far-1',
            variant: 'silent',
            phase: 'boarding',
            heldMs: 1_500,
            totalMs: 3_000,
            remainingMs: 1_500,
            progress: 0.5,
            hostileWarning: false,
            reinforcementWave: 0,
            lockState: 'ready',
            hint: 'CIRCUITO SEM ENERGIA — BUSQUE O DISJUNTOR',
            triggerKind: 'lever',
          },
        })}
      />,
    );

    expect(screen.getByText(/EXTRAINDO/)).toBeTruthy();
    expect(
      screen.getByRole('group', {
        name: 'Extração silenciosa: EXTRAÇÃO SILENCIOSA [LIBERADA]',
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('group', { name: /Extração por sinalizador/ }),
    ).toBeNull();
  });
});
