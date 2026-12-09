import { MAX_WEIGHT_RATIO } from '../../shared/items';
import type { InventoryUiState, WeightBand } from '../../shared/state';
import { useInventory } from '../hooks/useInventory';

interface ThinBandStyle {
  readonly label: string;
  readonly text: string;
  readonly bar: string;
}

const THIN_BAND: Record<WeightBand, ThinBandStyle> = {
  light: { label: 'LEVE', text: 'text-olive', bar: 'bg-olive' },
  nominal: { label: 'NOMINAL', text: 'text-cyan', bar: 'bg-cyan' },
  heavy: { label: 'PESADO', text: 'text-amber', bar: 'bg-amber' },
  overloaded: { label: 'SOBRECARGA', text: 'text-rust', bar: 'bg-rust' },
};

const FALLBACK_WEIGHT: InventoryUiState['weight'] = {
  kg: 0,
  maxKg: 40,
  ratio: 0,
  band: 'light',
};

export interface ThinWeightBarProps {
  weight?: InventoryUiState['weight'];
  className?: string;
}

/**
 * Peso em barra fina de rodapé (E2): mantém carga, limite e faixa visíveis sem
 * disputar protagonismo com as grades. Substitui o bloco de peso grande que
 * ficava na lateral do inventário; o overlay de container decide o próprio
 * rodapé.
 */
export function ThinWeightBar({ weight, className }: ThinWeightBarProps) {
  const state = useInventory();
  const resolved = weight ?? state?.weight ?? FALLBACK_WEIGHT;
  const band = THIN_BAND[resolved.band];
  const percent = Math.min(
    100,
    Math.max(0, (resolved.ratio / MAX_WEIGHT_RATIO) * 100),
  );
  const nominalMark = (1 / MAX_WEIGHT_RATIO) * 100;

  return (
    <div className={`min-w-[12rem] max-w-[20rem] flex-1 ${className ?? ''}`}>
      <div className="flex items-baseline justify-between gap-2 text-[8px] tracking-[0.14em]">
        <span className="text-muted">
          PESO{' '}
          <span className="text-ink">
            {resolved.kg.toFixed(1)}
            <span className="text-muted"> / {resolved.maxKg.toFixed(0)} KG</span>
          </span>
        </span>
        <span className={`${band.text} shrink-0`}>
          {band.label} · {(resolved.ratio * 100).toFixed(0)}%
        </span>
      </div>

      <div
        className="relative mt-1 h-1 overflow-hidden bg-line/70"
        role="meter"
        aria-label="Peso carregado (mochila e cinto)"
        aria-valuemin={0}
        aria-valuemax={MAX_WEIGHT_RATIO}
        aria-valuenow={resolved.ratio}
      >
        <div
          className={`h-full transition-[width] duration-150 ease-out ${band.bar}`}
          style={{ width: `${percent}%` }}
        />
        <div
          aria-hidden
          className="absolute inset-y-0 w-px bg-ink/40"
          style={{ left: `${nominalMark}%` }}
          title="100% da capacidade"
        />
      </div>
    </div>
  );
}
