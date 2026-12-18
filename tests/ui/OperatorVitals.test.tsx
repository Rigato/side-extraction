import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OperatorVitals } from '../../src/ui/inventory/OperatorVitals';

describe('OperatorVitals — bloco de HP/ESTAMINA do operador (#2)', () => {
  it('renderiza valores exatos e barras acessíveis sem título ou porcentagem redundantes', () => {
    render(
      <OperatorVitals
        vitals={{ hp: 100, maxHp: 100, stamina: 100, maxStamina: 100 }}
      />,
    );

    const region = screen.getByRole('region', { name: 'Vitais do operador' });
    expect(region).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'VITAIS DO OPERADOR' })).toBeNull();
    expect(region.textContent).not.toContain('VITAIS DO OPERADOR');
    expect(region.textContent).not.toContain('%');
    expect(screen.getByText('HP 100/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 100/100')).toBeTruthy();

    const hpBar = screen.getByRole('meter', { name: 'Vida do operador (HP)' });
    expect(hpBar.getAttribute('aria-valuenow')).toBe('100');
    expect(hpBar.getAttribute('aria-valuemin')).toBe('0');
    expect(hpBar.getAttribute('aria-valuemax')).toBe('100');

    const staminaBar = screen.getByRole('meter', {
      name: 'Estamina do operador',
    });
    expect(staminaBar.getAttribute('aria-valuenow')).toBe('100');
    expect(staminaBar.getAttribute('aria-valuemax')).toBe('100');
  });

  it('exibe valores intermediários e arredonda o texto das barras', () => {
    render(
      <OperatorVitals
        vitals={{ hp: 62.4, maxHp: 100, stamina: 35.6, maxStamina: 100 }}
      />,
    );

    expect(screen.getByText('HP 62/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 36/100')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuenow'),
    ).toBe('62');
    expect(
      screen
        .getByRole('meter', { name: 'Estamina do operador' })
        .getAttribute('aria-valuenow'),
    ).toBe('36');
  });

  it('faz clamp de HP/ESTAMINA acima do máximo e abaixo de zero', () => {
    const { rerender } = render(
      <OperatorVitals
        vitals={{ hp: 150, maxHp: 100, stamina: 250, maxStamina: 200 }}
      />,
    );

    expect(screen.getByText('HP 100/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 200/200')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuenow'),
    ).toBe('100');
    const staminaBar = screen.getByRole('meter', {
      name: 'Estamina do operador',
    });
    expect(staminaBar.getAttribute('aria-valuenow')).toBe('200');
    expect(staminaBar.getAttribute('aria-valuemax')).toBe('200');

    rerender(
      <OperatorVitals
        vitals={{ hp: -25, maxHp: 100, stamina: -1, maxStamina: 100 }}
      />,
    );
    expect(screen.getByText('HP 0/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 0/100')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuenow'),
    ).toBe('0');
    expect(
      screen
        .getByRole('meter', { name: 'Estamina do operador' })
        .getAttribute('aria-valuenow'),
    ).toBe('0');
  });

  it('faz fallback para máximo 100 quando maxHp/maxStamina é inválido e zera NaN', () => {
    const { rerender } = render(
      <OperatorVitals
        vitals={{ hp: 40, maxHp: 0, stamina: 30, maxStamina: Number.NaN }}
      />,
    );

    expect(screen.getByText('HP 40/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 30/100')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Vida do operador (HP)' })
        .getAttribute('aria-valuemax'),
    ).toBe('100');
    expect(
      screen
        .getByRole('meter', { name: 'Estamina do operador' })
        .getAttribute('aria-valuemax'),
    ).toBe('100');

    rerender(
      <OperatorVitals
        vitals={{
          hp: Number.NaN,
          maxHp: -50,
          stamina: Number.POSITIVE_INFINITY,
          maxStamina: 0,
        }}
      />,
    );
    expect(screen.getByText('HP 0/100')).toBeTruthy();
    expect(screen.getByText('ESTAMINA 0/100')).toBeTruthy();
  });
});
