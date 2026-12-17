import type { ReactNode } from 'react';
import { ITEM_DEFS, type InventoryGrid } from '../../shared/items';
import { QuickStackIcon } from '../components/CraftIcons';
import {
  formatWeightKg,
  gridUsedCells,
  gridWeightKg,
  type ItemDefLookup,
} from './inventoryViewMath';

export interface StoragePanelProps {
  /** Nome do bloco: `MOCHILA`, `CINTO` ou `STASH`. */
  title: string;
  /** Sufixo opcional do indicador de seção; padrão vazio (`MOCHILA`/`CINTO`/`STASH`). */
  suffix?: string;
  /** Grade do bloco; `null` quando o equipamento não fornece armazenamento. */
  grid?: InventoryGrid | null;
  defs?: ItemDefLookup;
  /** Tipografia menor (cinto) mantendo a mesma família visual. */
  compact?: boolean;
  /** Texto do bloco vazio (substitui a grade sem quebrar o layout). */
  emptyMessage?: string;
  /** Linha de apoio do bloco vazio. */
  emptyHint?: string;
  /** Altura mínima do bloco vazio, em classes Tailwind. */
  emptyClassName?: string;
  /** Altura mínima do bloco vazio em px (alinha ao grid equivalente). */
  emptyMinHeight?: number;
  /** A grade em si (ou qualquer conteúdo do bloco). */
  children?: ReactNode;
  /**
   * Ação `ORDENAR` no cabeçalho (WP0.2). Quando ausente, o botão não aparece.
   */
  onSort?: () => void;
  /** Desabilita o `ORDENAR` por regra externa (default: ≤ 1 item desabilita). */
  sortDisabled?: boolean;
  /**
   * WP3.1: ação `QUICK-STACK` no cabeçalho (Mochila → Stash). Quando ausente,
   * o botão não aparece; desabilitado quando não há nada a mover.
   */
  onQuickStack?: () => void;
  quickStackDisabled?: boolean;
  quickStackTitle?: string;
  /** Realce visual do bloco: `amber` (Caixa em saque) ou `cyan` (Mochila). */
  accent?: 'default' | 'amber' | 'cyan';
  /** Badge curto no cabeçalho (ex.: `SAQUE`), omitido quando ausente. */
  badge?: string;
  className?: string;
}

/**
 * Bloco de armazenamento com o indicador de seção do Layout B refinado (E2).
 *
 * O cabeçalho mostra apenas o NOME (`MOCHILA`, `CINTO`, `STASH`) com a mesma
 * família tipográfica; o cinto usa a variante `compact` (um degrau menor) para
 * hierarquia. As métricas vêm da grade para que o `InventoryGrid` interno possa
 * esconder o próprio cabeçalho e não duplicar rótulo.
 */
export function StoragePanel({
  title,
  suffix = '',
  grid = null,
  defs: defsOverride,
  compact = false,
  emptyMessage,
  emptyHint,
  emptyClassName = 'min-h-[11.25rem]',
  emptyMinHeight,
  children,
  onSort,
  sortDisabled = false,
  onQuickStack,
  quickStackDisabled = false,
  quickStackTitle,
  accent = 'default',
  badge,
  className,
}: StoragePanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const usedCells = grid ? gridUsedCells(grid, defs) : 0;
  const totalCells = grid ? grid.width * grid.height : 0;
  const weight = grid ? gridWeightKg(grid, defs) : 0;
  const canSort = grid !== null && grid.items.length > 1 && !sortDisabled;
  const accentFrame =
    accent === 'amber'
      ? 'border border-amber/60 bg-amber/[0.04] p-2.5'
      : accent === 'cyan'
        ? 'border border-cyan/35 bg-cyan/[0.03] p-2.5'
        : '';
  const titleTone =
    accent === 'amber'
      ? 'text-amber'
      : accent === 'cyan'
        ? 'text-cyan'
        : 'text-muted';
  const suffixTone =
    accent === 'amber'
      ? 'text-amber/75'
      : accent === 'cyan'
        ? 'text-ink/80'
        : 'text-muted/70';
  const badgeTone =
    accent === 'amber'
      ? 'border-amber/60 bg-amber/15 text-amber'
      : accent === 'cyan'
        ? 'border-cyan/50 bg-cyan/10 text-cyan'
        : 'border-line/80 bg-void/40 text-muted';

  return (
    <section
      className={`min-w-0 ${accentFrame} ${className ?? ''}`}
      aria-label={`${title}${suffix ? `, ${suffix.toLowerCase()}` : ''}`}
    >
      <div
        className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 ${
          compact ? 'mb-1' : 'mb-2'
        }`}
      >
        <div className="flex min-w-0 items-baseline gap-1.5">
          {badge && (
            <span
              className={`shrink-0 self-center border px-1.5 py-0.5 text-[8px] tracking-[0.18em] ${badgeTone}`}
            >
              {badge}
            </span>
          )}
          <span
            className={`truncate tracking-[0.22em] ${titleTone} ${
              compact ? 'text-[9px]' : 'text-[10px]'
            }`}
          >
            {title}
          </span>
          {suffix && (
            <>
              <span
                aria-hidden
                className={`text-line ${compact ? 'text-[9px]' : 'text-[10px]'}`}
              >
                //
              </span>
              <span
                className={`truncate tracking-[0.18em] ${suffixTone} ${
                  compact ? 'text-[8px]' : 'text-[9px]'
                }`}
              >
                {suffix}
              </span>
            </>
          )}
        </div>

        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
          {grid && (
            <div
              className={`shrink-0 text-right leading-relaxed tracking-[0.12em] text-muted ${
                compact ? 'text-[8px]' : 'text-[9px]'
              }`}
            >
              <span>
                {grid.width}×{grid.height} · {usedCells}/{totalCells} CÉL ·{' '}
                {formatWeightKg(weight)}
              </span>
            </div>
          )}

          {onQuickStack && (
            <button
              type="button"
              onClick={onQuickStack}
              disabled={quickStackDisabled}
              aria-label={`Quick-Stack ${title.toLowerCase()}: mover itens repetidos para a stash`}
              title={
                quickStackTitle ??
                (quickStackDisabled
                  ? `QUICK-STACK desabilitado: sem itens repetidos na stash ou stash indisponível.`
                  : `Move para a STASH os itens de ${title.toLowerCase()} cujo defId já existe na STASH.`)
              }
              className={`inline-flex shrink-0 items-center gap-1 border px-2 py-1 tracking-[0.16em] transition-colors ${
                compact ? 'text-[8px]' : 'text-[9px]'
              } ${
                quickStackDisabled
                  ? 'cursor-not-allowed border-line/50 text-muted/40'
                  : 'border-amber/60 bg-amber/10 text-amber hover:border-amber hover:bg-amber/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus'
              }`}
            >
              <QuickStackIcon size={14} />
              [ QUICK-STACK ]
            </button>
          )}

          {onSort && (
            <button
              type="button"
              onClick={onSort}
              disabled={!canSort}
              aria-label={`Ordenar ${title.toLowerCase()}`}
              title={
                canSort
                  ? `Consolida pilhas e reorganiza ${title} por categoria.`
                  : `ORDENAR precisa de ao menos 2 itens em ${title}.`
              }
              className={`shrink-0 border px-2 py-1 tracking-[0.16em] transition-colors ${
                compact ? 'text-[8px]' : 'text-[9px]'
              } ${
                canSort
                  ? 'border-line/80 text-muted hover:border-cyan/60 hover:bg-cyan/[0.07] hover:text-cyan focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus'
                  : 'cursor-not-allowed border-line/50 text-muted/40'
              }`}
            >
              [ ORDENAR ]
            </button>
          )}
        </div>
      </div>

      {grid ? (
        children
      ) : (
        <div
          style={emptyMinHeight === undefined ? undefined : { minHeight: emptyMinHeight }}
          className={`flex flex-col items-center justify-center gap-1.5 border border-dashed border-line/80 bg-void/30 px-3 py-6 text-center ${emptyClassName}`}
        >
          <p
            className={`tracking-[0.2em] text-rust ${
              compact ? 'text-[8px]' : 'text-[9px]'
            }`}
          >
            {emptyMessage ?? `SEM ${title} EQUIPADA`}
          </p>
          {emptyHint && (
            <p className="max-w-[16rem] text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
              {emptyHint}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
