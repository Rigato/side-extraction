import { clamp } from '../../shared/math';

export type SegmentedTone = 'olive' | 'cyan' | 'amber' | 'rust' | 'ink' | 'steel';

const FILL_CLASS: Record<SegmentedTone, string> = {
  olive: 'bg-olive shadow-[0_0_6px_rgba(137,176,107,0.45)]',
  cyan: 'bg-cyan shadow-[0_0_6px_rgba(63,210,199,0.45)]',
  amber: 'bg-amber shadow-[0_0_6px_rgba(226,168,59,0.45)]',
  rust: 'bg-rust shadow-[0_0_6px_rgba(216,92,74,0.5)]',
  ink: 'bg-ink/80',
  steel: 'bg-line-hi/70',
};

const VALUE_CLASS: Record<SegmentedTone, string> = {
  olive: 'text-olive',
  cyan: 'text-cyan',
  amber: 'text-amber',
  rust: 'text-rust',
  ink: 'text-ink',
  steel: 'text-muted',
};

const HEIGHT_CLASS = {
  sm: 'h-1',
  md: 'h-1.5',
  lg: 'h-2.5',
} as const;

export interface SegmentedBarProps {
  /** Valor atual; sempre acompanhado de `max`. */
  value: number;
  max?: number;
  /** Quantidade de blocos (12–20 recomendado). */
  segments?: number;
  tone?: SegmentedTone;
  size?: keyof typeof HEIGHT_CLASS;
  /** Rótulo visível à esquerda da linha de valor. */
  label?: string;
  /** Texto do valor; sem ele usa `valor / max`. */
  valueText?: string;
  /** Linha auxiliar abaixo da barra. */
  hint?: string;
  /** Nome acessível do meter; padrão = `label`. */
  ariaLabel?: string;
  /** Pulso de perigo (HP/crítico no HUD). */
  pulse?: boolean;
  className?: string;
  /** Esconde a linha de rótulo/valor, mantendo só os blocos. */
  bare?: boolean;
}

/**
 * Barra segmentada tática (Noir Industrial).
 *
 * Substitui as barras lisas em HP, stamina, peso, carga e stats de arma sem
 * quebrar o contrato acessível: continua um `role="meter"` com
 * `aria-valuenow`/`aria-valuemin`/`aria-valuemax`. Os blocos são puramente
 * decorativos (`aria-hidden`), então leitores de tela recebem a medida exata.
 */
export function SegmentedBar({
  value,
  max = 100,
  segments = 16,
  tone = 'cyan',
  size = 'md',
  label,
  valueText,
  hint,
  ariaLabel,
  pulse = false,
  className,
  bare = false,
}: SegmentedBarProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const safeValue = Number.isFinite(value) ? value : 0;
  const total = Math.max(1, Math.trunc(segments));
  const ratio = clamp(safeValue / safeMax, 0, 1);
  const filled = Math.ceil(ratio * total);

  return (
    <div className={className}>
      {!bare && (label || valueText) && (
        <div className="flex items-baseline justify-between gap-3 text-[10px] tracking-[0.16em]">
          {label && <span className="truncate text-muted">{label}</span>}
          {valueText && (
            <span className={`shrink-0 tac-digits ${VALUE_CLASS[tone]}`}>
              {valueText}
            </span>
          )}
        </div>
      )}

      <div
        className={`${bare ? '' : 'mt-1'} flex w-full gap-[2px] ${HEIGHT_CLASS[size]} ${
          pulse ? 'animate-rust-pulse' : ''
        }`}
        role="meter"
        aria-label={ariaLabel ?? label ?? 'Medidor'}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.round(safeValue)}
      >
        {Array.from({ length: total }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={`min-w-0 flex-1 ${
              index < filled ? FILL_CLASS[tone] : 'bg-steel/55'
            }`}
          />
        ))}
      </div>

      {hint && (
        <p className="mt-1 text-[9px] leading-none tracking-[0.08em] text-muted/80">
          {hint}
        </p>
      )}
    </div>
  );
}
