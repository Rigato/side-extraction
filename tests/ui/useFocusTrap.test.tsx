import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { useFocusTrap } from '../../src/ui/hooks/useFocusTrap';

function Trap({
  label,
  onClose,
}: {
  label: string;
  onClose?: () => void;
}) {
  const ref = useFocusTrap<HTMLDivElement>();

  return (
    <div ref={ref} role="dialog" aria-label={label} aria-modal="true">
      <button type="button">Primeiro</button>
      <button type="button">Segundo</button>
      <button type="button">Terceiro</button>
      {onClose && (
        <button type="button" onClick={onClose}>
          Fechar
        </button>
      )}
    </div>
  );
}

function EmptyTrap() {
  const ref = useFocusTrap<HTMLDivElement>();
  return (
    <div ref={ref} role="dialog" aria-label="Sem botões">
      <p>Somente texto</p>
    </div>
  );
}

function Harness() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      <button type="button">Fora do overlay</button>
      {open && <Trap label="Caixa de teste" onClose={() => setOpen(false)} />}
    </>
  );
}

describe('useFocusTrap — T3', () => {
  it('entra no overlay ao abrir e preserva role/aria-modal', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const dialog = screen.queryByRole('dialog', { name: 'Caixa de teste' });
    expect(dialog).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    const opened = screen.getByRole('dialog', { name: 'Caixa de teste' });
    expect(opened.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Primeiro' }),
    );
  });

  it('Tab e Shift+Tab ciclam dentro do overlay sem vazar para trás', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    const first = screen.getByRole('button', { name: 'Primeiro' });
    const second = screen.getByRole('button', { name: 'Segundo' });
    const third = screen.getByRole('button', { name: 'Terceiro' });
    const close = screen.getByRole('button', { name: 'Fechar' });
    const trigger = screen.getByRole('button', { name: 'Abrir' });
    const outside = screen.getByRole('button', { name: 'Fora do overlay' });

    expect(document.activeElement).toBe(first);

    // Shift+Tab no primeiro volta ao último.
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(close);

    // Tab no último volta ao primeiro.
    await user.tab();
    expect(document.activeElement).toBe(first);

    // No meio, a navegação natural é preservada.
    await user.tab();
    expect(document.activeElement).toBe(second);
    await user.tab();
    expect(document.activeElement).toBe(third);

    expect(document.activeElement).not.toBe(trigger);
    expect(document.activeElement).not.toBe(outside);
  });

  it('puxa o foco de volta se ele escapar para fora', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Abrir' }));

    const outside = screen.getByRole('button', { name: 'Fora do overlay' });
    outside.focus();
    expect(document.activeElement).toBe(outside);

    fireEvent.keyDown(outside, { key: 'Tab' });

    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Primeiro' }),
    );
  });

  it('devolve o foco ao gatilho ao fechar', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Abrir' });

    await user.click(trigger);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Primeiro' }),
    );

    await user.click(screen.getByRole('button', { name: 'Fechar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('sem filhos focáveis, o próprio dialog recebe o foco', () => {
    render(<EmptyTrap />);
    const dialog = screen.getByRole('dialog', { name: 'Sem botões' });

    expect(document.activeElement).toBe(dialog);
    expect(dialog.tabIndex).toBe(-1);
  });
});
