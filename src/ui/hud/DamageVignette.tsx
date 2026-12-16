import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { gameBus } from '../../shared/gameBus';

/** Duração do fade suave da vinheta (ms). */
export const DAMAGE_VIGNETTE_FADE_MS = 320;
/** Dano de referência para intensidade máxima (proporcional, com clamp). */
const FULL_INTENSITY_DAMAGE = 40;
const MIN_INTENSITY = 0.15;
const MAX_INTENSITY = 0.85;

export interface DamageVignetteProps {
  className?: string;
}

/**
 * Vinheta vermelha nas bordas da tela quando o operador sofre dano.
 *
 * Assina `combat:hit` no Event Bus (sem Phaser/`src/game/**`): apenas
 * `targetId === 'player'` com dano finito > 0 dispara o overlay. A opacidade
 * é proporcional ao dano (com clamp) e o fade dura ~320 ms via animação CSS
 * + timer limpo no unmount. Puramente visual: `pointer-events-none`,
 * `aria-hidden` e z-index abaixo dos modais (z-20+).
 */
export function DamageVignette({ className }: DamageVignetteProps) {
  const [visual, setVisual] = useState<{ intensity: number; sequence: number }>({
    intensity: 0,
    sequence: 0,
  });
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubscribe = gameBus.on('combat:hit', (payload) => {
      if (!payload || payload.targetId !== 'player') {
        return;
      }
      const damage = payload.damage;
      if (typeof damage !== 'number' || !Number.isFinite(damage) || damage <= 0) {
        return;
      }

      const raw = damage / FULL_INTENSITY_DAMAGE;
      const intensity = Math.min(MAX_INTENSITY, Math.max(MIN_INTENSITY, raw));

      if (fadeTimerRef.current !== null) {
        clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }

      setVisual((previous) => ({
        intensity,
        sequence: previous.sequence + 1,
      }));

      fadeTimerRef.current = setTimeout(() => {
        fadeTimerRef.current = null;
        setVisual((previous) => ({ ...previous, intensity: 0 }));
      }, DAMAGE_VIGNETTE_FADE_MS);
    });

    return () => {
      unsubscribe();
      if (fadeTimerRef.current !== null) {
        clearTimeout(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
    };
  }, []);

  const style = {
    opacity: visual.intensity,
    background:
      'radial-gradient(ellipse at center, rgba(220, 38, 38, 0) 42%, rgba(220, 38, 38, 0.45) 72%, rgba(248, 113, 113, 0.9) 100%)',
    animation:
      visual.intensity > 0
        ? `damage-vignette-fade ${DAMAGE_VIGNETTE_FADE_MS}ms ease-out forwards`
        : undefined,
    '--damage-vignette-intensity': visual.intensity,
  } as CSSProperties;

  return (
    <>
      <style>
        {`@keyframes damage-vignette-fade { from { opacity: var(--damage-vignette-intensity, 0); } to { opacity: 0; } }`}
      </style>
      <div
        key={visual.sequence}
        data-testid="damage-vignette"
        data-intensity={visual.intensity}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-[15] select-none ${
          className ?? ''
        }`}
        style={style}
      />
    </>
  );
}

export default DamageVignette;
