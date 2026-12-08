import type { ItemCategory } from '../../shared/items';
import {
  ITEM_CATEGORY_LABEL,
  ITEM_CATEGORY_TONE,
} from './ItemCard';
import type { DropKind } from './inventoryViewMath';

export interface DragGhostProps {
  readonly clientX: number;
  readonly clientY: number;
  readonly grabOffsetX: number;
  readonly grabOffsetY: number;
  readonly width: number;
  readonly height: number;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly weightLabel: string;
  readonly footprintLabel: string;
  readonly kind: DropKind | 'neutral';
}

const KIND_STYLE: Record<
  DropKind | 'neutral',
  { readonly border: string; readonly text: string; readonly tag: string }
> = {
  move: { border: 'border-cyan', text: 'text-cyan', tag: 'SOLTAR' },
  swap: { border: 'border-amber', text: 'text-amber', tag: 'TROCAR' },
  invalid: { border: 'border-rust', text: 'text-rust', tag: 'NÃO CABE' },
  neutral: { border: 'border-line', text: 'text-muted', tag: 'ARRASTAR' },
};

/**
 * Fantasma que segue o ponteiro durante o arraste. Fica fora do fluxo e é
 * `pointer-events-none` para não interferir no `elementFromPoint`.
 */
export function DragGhost({
  clientX,
  clientY,
  grabOffsetX,
  grabOffsetY,
  width,
  height,
  name,
  category,
  quantity,
  weightLabel,
  footprintLabel,
  kind,
}: DragGhostProps) {
  const style = KIND_STYLE[kind];
  const tone = category
    ? ITEM_CATEGORY_TONE[category]
    : { border: 'border-line', text: 'text-muted', background: 'bg-panel-2' };

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed z-[60] select-none border-2 border-dashed bg-panel/95 shadow-[0_12px_36px_rgba(0,0,0,0.6)] ${style.border}`}
      style={{
        left: clientX - grabOffsetX,
        top: clientY - grabOffsetY,
        width: Math.max(28, width),
        height: Math.max(28, height),
      }}
    >
      <div className={`flex h-full flex-col overflow-hidden border p-1 ${tone.border}`}>
        <div className="flex items-start justify-between gap-1">
          <span className="min-w-0 truncate text-[8px] leading-tight tracking-[0.04em] text-ink">
            {name}
          </span>
          {quantity > 1 && (
            <span className="shrink-0 border border-cyan/50 bg-void/90 px-1 text-[8px] leading-tight text-cyan">
              ×{quantity}
            </span>
          )}
        </div>

        <div className="mt-auto flex items-end justify-between gap-1 text-[7px] leading-none tracking-[0.08em]">
          <span className={`truncate ${tone.text}`}>
            {category ? ITEM_CATEGORY_LABEL[category] : '?'} · {weightLabel}
          </span>
          <span className="shrink-0 text-muted/80">{footprintLabel}</span>
        </div>

        <p className={`mt-1 border-t border-line/60 pt-0.5 text-[7px] tracking-[0.18em] ${style.text}`}>
          {style.tag}
        </p>
      </div>
    </div>
  );
}
