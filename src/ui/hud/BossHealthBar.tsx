import type { BossHudState } from '../../shared/state';
import { SegmentedBar } from '../components/SegmentedBar';

export interface BossHealthBarProps {
  readonly boss?: BossHudState | null;
  readonly className?: string;
}

/**
 * WP2.2: barra de vida dedicada do chefe de setor (Noir Industrial).
 * Aparece apenas quando o boss está engajado/ativo no snapshot.
 */
export function BossHealthBar({ boss, className }: BossHealthBarProps) {
  if (!boss || !boss.engaged) {
    return null;
  }

  const maxHp = Number.isFinite(boss.maxHp) && boss.maxHp > 0 ? boss.maxHp : 1;
  const hp = Math.max(0, Math.min(maxHp, Number.isFinite(boss.hp) ? boss.hp : 0));
  const enraged = boss.enraged || boss.phase === 2;

  return (
    <section
      aria-label={`Chefe: ${boss.name}`}
      className={`tac-hud pointer-events-auto absolute left-1/2 top-[8.25rem] w-[17.5rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 border px-3 py-2 sm:top-[8.5rem] sm:w-[19.5rem] ${
        enraged
          ? 'border-rust/80 bg-panel/95 animate-rust-pulse'
          : 'border-amber/60 bg-panel/95'
      } ${className ?? ''}`}
    >
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-0.5 ${
          enraged ? 'bg-rust/90' : 'bg-amber/80'
        }`}
      />
      <div className="flex items-center gap-1.5">
        <h2
          className="min-w-0 flex-1 truncate text-[10px] font-semibold tracking-[0.1em] text-ink"
          title={boss.name}
        >
          {boss.name.toUpperCase()}
        </h2>
        <span
          className={`shrink-0 border px-1 py-0.5 text-[8px] tracking-[0.12em] ${
            enraged
              ? 'border-rust/70 bg-rust/10 text-rust'
              : 'border-amber/60 text-amber'
          }`}
        >
          {enraged ? 'FÚRIA' : `FASE ${boss.phase}`}
        </span>
        <span
          className={`tac-digits shrink-0 text-[10px] font-bold ${
            enraged ? 'text-rust' : 'text-amber'
          }`}
        >
          {Math.ceil(hp)} / {maxHp}
        </span>
      </div>

      <SegmentedBar
        className="mt-1.5"
        bare
        size="lg"
        segments={20}
        tone={enraged ? 'rust' : 'amber'}
        value={hp}
        max={maxHp}
        pulse={enraged || boss.telegraphing}
        ariaLabel={`Vida do chefe ${boss.name}`}
      />

      {boss.telegraphing && (
        <p className="mt-1 text-[8px] tracking-[0.14em] text-rust">
          40MM TELEGRAFADO
        </p>
      )}
    </section>
  );
}
