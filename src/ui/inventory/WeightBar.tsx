import { MAX_WEIGHT_RATIO } from '../../shared/items';
import type { InventoryUiState, WeightBand } from '../../shared/state';
import { useInventory } from '../hooks/useInventory';

interface BandStyle {
  readonly label: string;
  readonly text: string;
  readonly bar: string;
  readonly border: string;
}

const BAND_STYLE: Record<WeightBand, BandStyle> = {
  light: {
    label: 'LEVE',
    text: 'text-olive',
    bar: 'bg-olive',
    border: 'border-olive/40',
  },
  nominal: {
    label: 'NOMINAL',
    text: 'text-cyan',
    bar: 'bg-cyan',
    border: 'border-cyan/40',
  },
  heavy: {
    label: 'PESADO',
    text: 'text-amber',
    bar: 'bg-amber',
    border: 'border-amber/50',
  },
  overloaded: {
    label: 'SOBRECARGA',
    text: 'text-rust',
    bar: 'bg-rust',
    border: 'border-rust/55',
  },
};

const FALLBACK_WEIGHT: InventoryUiState['weight'] = {
  kg: 0,
  maxKg: 40,
  ratio: 0,
  band: 'light',
};

export interface WeightBarProps {
  weight?: InventoryUiState['weight'];
  className?: string;
}

/**
 * Peso da mochila com marca de 100% da capacidade. A barra representa
 * 0..1,2 para que a faixa de sobrecarga continue visível.
 */
export function WeightBar({ weight, className }: WeightBarProps) {
  const state = useInventory();
  const resolved = weight ?? state?.weight ?? FALLBACK_WEIGHT;
  const band = BAND_STYLE[resolved.band];
  const percent = Math.min(
    100,
    Math.max(0, (resolved.ratio / MAX_WEIGHT_RATIO) * 100),
  );
  const nominalMark = (1 / MAX_WEIGHT_RATIO) * 100;

  return (
    <section className={`border border-line bg-panel-2/50 p-3 ${className ?? ''}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] tracking-[0.22em] text-muted">PESO // MOCHILA</p>
        <span className={`border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${band.border} ${band.text}`}>
          {band.label}
        </span>
      </div>

      <div className="mt-2 flex items-baseline justify-between gap-2 text-[10px]">
        <span className="text-ink">
          {resolved.kg.toFixed(1)}
          <span className="text-muted"> / {resolved.maxKg.toFixed(0)} KG</span>
        </span>
        <span className={`text-[9px] ${band.text}`}>
          {(resolved.ratio * 100).toFixed(0)}%
        </span>
      </div>

      <div
        className="relative mt-1.5 h-2 overflow-hidden bg-line"
        role="meter"
        aria-label="Peso da mochila"
        aria-valuemin={0}
        aria-valuemax={MAX_WEIGHT_RATIO}
        aria-valuenow={resolved.ratio}
      >
        <div
          className={`h-full transition-[width] duration-150 ease-out ${band.bar}`}
          style={{ width: `${percent}%` }}
        />
        <div
          className="absolute inset-y-0 w-px bg-ink/50"
          style={{ left: `${nominalMark}%` }}
          title="100% da capacidade"
        />
      </div>

      <p className="mt-1 text-[8px] leading-relaxed tracking-[0.08em] text-muted/75">
        100% = {resolved.maxKg.toFixed(0)} KG · 120% = limite absoluto
      </p>
    </section>
  );
}
