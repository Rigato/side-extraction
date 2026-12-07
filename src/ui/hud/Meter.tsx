import { clamp } from '../../shared/math';

export type MeterTone = 'olive' | 'cyan' | 'amber' | 'rust';

const BAR_CLASS: Record<MeterTone, string> = {
  olive: 'bg-olive',
  cyan: 'bg-cyan',
  amber: 'bg-amber',
  rust: 'bg-rust',
};

const VALUE_CLASS: Record<MeterTone, string> = {
  olive: 'text-olive',
  cyan: 'text-cyan',
  amber: 'text-amber',
  rust: 'text-rust',
};

interface MeterProps {
  label: string;
  value: number;
  max?: number;
  tone?: MeterTone;
  valueText?: string;
  hint?: string;
  className?: string;
}

/**
 * Barra vertical de leitura rápida do HUD: label em maiúsculas, valor à
 * direita e trilho de 1 px de altura sobre o fundo do painel.
 */
export function Meter({
  label,
  value,
  max = 100,
  tone = 'cyan',
  valueText,
  hint,
  className,
}: MeterProps) {
  const safeMax = max > 0 ? max : 1;
  const percent = clamp((value / safeMax) * 100, 0, 100);

  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3 text-[10px] tracking-[0.18em]">
        <span className="text-muted">{label}</span>
        <span className={VALUE_CLASS[tone]}>{valueText ?? value.toFixed(0)}</span>
      </div>
      <div
        className="mt-1.5 h-1.5 w-full overflow-hidden bg-line"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.round(value)}
      >
        <div
          className={`h-full transition-[width] duration-150 ease-out ${BAR_CLASS[tone]}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      {hint && <p className="mt-1 text-[9px] leading-none text-muted/80">{hint}</p>}
    </div>
  );
}
