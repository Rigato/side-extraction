import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { gameBus } from '../../src/shared/gameBus';
import DamageVignetteDefault, {
  DAMAGE_VIGNETTE_FADE_MS,
  DamageVignette,
} from '../../src/ui/hud/DamageVignette';

function emitHit(
  targetId: string,
  damage: number,
  x = 10,
  y = 20,
): void {
  act(() => {
    gameBus.emit('combat:hit', { targetId, damage, x, y });
  });
}

describe('P5.5 (#9) — DamageVignette', () => {
  it('expõe componente nomeado/default e renderiza overlay não interativo/acessível oculto', () => {
    expect(DamageVignetteDefault).toBe(DamageVignette);
    expect(DAMAGE_VIGNETTE_FADE_MS).toBe(320);

    render(<DamageVignette />);
    const overlay = screen.getByTestId('damage-vignette');
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.getAttribute('data-intensity')).toBe('0');
    expect(overlay.className).toContain('pointer-events-none');
    expect(overlay.className).toContain('absolute');
    expect(overlay.className).toContain('inset-0');
    expect(overlay.className).toContain('z-[15]');
    expect(overlay.className).toContain('select-none');
    expect(overlay.style.opacity).toBe('0');
    expect(overlay.style.background).toContain('radial-gradient');
    expect(overlay.style.animation).toBe('');
  });

  it('combat:hit no player dispara intensidade proporcional com clamp e estilo vermelho', () => {
    render(<DamageVignette />);

    emitHit('player', 20);
    const overlay = screen.getByTestId('damage-vignette');
    expect(overlay.getAttribute('data-intensity')).toBe('0.5');
    expect(overlay.style.opacity).toBe('0.5');
    expect(overlay.style.background).toContain('radial-gradient');
    expect(overlay.style.background).toContain('rgba(220, 38, 38');
    expect(overlay.style.animation).toContain('damage-vignette-fade');
    expect(overlay.style.animation).toContain(`${DAMAGE_VIGNETTE_FADE_MS}ms`);

    // Dano maior → intensidade maior até o teto 0.85.
    emitHit('player', 100);
    expect(
      screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
    ).toBe('0.85');
    expect(screen.getByTestId('damage-vignette').style.opacity).toBe('0.85');

    // Dano mínimo → piso 0.15.
    emitHit('player', 1);
    expect(
      screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
    ).toBe('0.15');
  });

  it('ignora alvos que não são o player e dano inválido/zero/negativo', () => {
    render(<DamageVignette />);

    for (const [targetId, damage] of [
      ['scav_1', 30],
      ['player', 0],
      ['player', -10],
      ['player', Number.NaN],
      ['player', Number.POSITIVE_INFINITY],
    ] as const) {
      emitHit(targetId, damage);
      const overlay = screen.getByTestId('damage-vignette');
      expect(
        overlay.getAttribute('data-intensity'),
        `${targetId}:${String(damage)}`,
      ).toBe('0');
      expect(overlay.style.animation).toBe('');
    }

    // Evento válido posterior ainda funciona normalmente.
    emitHit('player', 20);
    expect(
      screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
    ).toBe('0.5');
  });

  it('fade dura ~320ms, reinicia em novo hit e limpa a intensidade ao final', () => {
    vi.useFakeTimers();
    try {
      render(<DamageVignette />);
      emitHit('player', 20);
      expect(
        screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
      ).toBe('0.5');

      act(() => {
        vi.advanceTimersByTime(DAMAGE_VIGNETTE_FADE_MS - 1);
      });
      expect(
        screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
      ).toBe('0.5');

      // Novo hit cancela o timer anterior e recomeça a janela de fade.
      emitHit('player', 40);
      expect(
        screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
      ).toBe('0.85');
      act(() => {
        vi.advanceTimersByTime(DAMAGE_VIGNETTE_FADE_MS - 1);
      });
      expect(
        screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
      ).toBe('0.85');

      act(() => {
        vi.advanceTimersByTime(1);
      });
      const faded = screen.getByTestId('damage-vignette');
      expect(faded.getAttribute('data-intensity')).toBe('0');
      expect(faded.style.opacity).toBe('0');
      expect(faded.style.animation).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('unmount cancela timer e remove o listener de combat:hit', () => {
    vi.useFakeTimers();
    const originalOn = gameBus.on.bind(gameBus);
    const unsubSpies: Array<ReturnType<typeof vi.fn>> = [];
    const onSpy = vi.spyOn(gameBus, 'on').mockImplementation(
      ((event: string, handler: (payload: unknown) => void) => {
        const inner = originalOn(event as never, handler as never) as () => void;
        const spy = vi.fn(() => {
          inner();
        });
        unsubSpies.push(spy);
        return spy;
      }) as unknown as typeof gameBus.on,
    );
    try {
      const { unmount } = render(<DamageVignette />);
      expect(onSpy).toHaveBeenCalledWith('combat:hit', expect.any(Function));
      expect(unsubSpies).toHaveLength(1);

      emitHit('player', 20);
      expect(vi.getTimerCount()).toBe(1);
      expect(
        screen.getByTestId('damage-vignette').getAttribute('data-intensity'),
      ).toBe('0.5');

      unmount();
      expect(unsubSpies[0]).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      // Emitir depois do unmount não lança nem agenda timer residual.
      expect(() => emitHit('player', 80)).not.toThrow();
      expect(vi.getTimerCount()).toBe(0);
      expect(screen.queryByTestId('damage-vignette')).toBeNull();
    } finally {
      onSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('App.tsx monta a vinheta nas ramas de raid e arena', () => {
    const root = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../..',
    );
    const appSource = readFileSync(resolve(root, 'src/ui/App.tsx'), 'utf8');
    expect(appSource).toContain(
      "import { DamageVignette } from './hud/DamageVignette';",
    );
    expect(appSource.split('<DamageVignette />').length - 1).toBe(2);
    // Presente nas ramas de arena e raid (não no menu/lab/base).
    const arenaBranch = appSource.slice(
      appSource.indexOf('arena.active ?'),
      appSource.indexOf('baseScene.active ?'),
    );
    expect(arenaBranch).toContain('<DamageVignette />');
    const raidBranch = appSource.slice(appSource.indexOf('<DamageVignette />', appSource.indexOf('baseScene.active ?')));
    expect(raidBranch).toContain('<DebugHud />');
  });
});
