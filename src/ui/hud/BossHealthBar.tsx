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
  const percentage = Math.round((hp / maxHp) * 100);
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
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[8px] tracking-[0.24em] text-muted">
            CHEFE DE SETOR
          </p>
          <h2 className="truncate text-[11px] tracking-[0.12em] text-ink">
            {boss.name.toUpperCase()}
          </h2>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`border px-1.5 py-0.5 text-[8px] tracking-[0.16em] ${
              enraged
                ? 'border-rust/70 bg-rust/10 text-rust'
                : 'border-amber/60 text-amber'
            }`}
          >
            {enraged ? 'FÚRIA' : `FASE ${boss.phase}`}
          </span>
          {boss.telegraphing && (
            <span className="border border-rust/60 px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-rust">
              40MM TELEGRAFADO
            </span>
          )}
        </div>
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

      <div className="mt-1 flex items-baseline justify-between text-[9px] tracking-[0.12em]">
        <span className="text-muted">{percentage}%</span>
        <span className={enraged ? 'tac-digits text-rust' : 'tac-digits text-amber'}>
          {Math.ceil(hp)} / {maxHp}
        </span>
      </div>
    </section>
  );
}
