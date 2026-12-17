import type { ItemCategory } from '../../shared/items';
import { ItemIcon } from '../components/ItemIcon';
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
  readonly defId?: string | null;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly weightLabel: string;
  readonly footprintLabel: string;
  /**
   * P5.10: footprint lógico do item (células). Necessário para distinguir
   * itens de altura 1 (layout compacto) e retangulares (ícone proporcional)
   * independentemente do tamanho em px; ausente preserva o comportamento
   * legado quadrado.
   */
  readonly footprint?: { readonly w: number; readonly h: number };
  readonly kind: DropKind | 'neutral';
  /**
   * P5.7: ponteiro fora da moldura durante a raid — o drop vira "largar no
   * chão". O ghost troca a tag/borda para o aviso âmbar/vermelho.
   */
  readonly dropToGround?: boolean;
}

const KIND_STYLE: Record<
  DropKind | 'neutral',
  { readonly border: string; readonly text: string; readonly tag: string }
> = {
  move: { border: 'border-cyan', text: 'text-cyan', tag: 'SOLTAR' },
  swap: { border: 'border-amber', text: 'text-amber', tag: 'TROCAR' },
  merge: { border: 'border-olive', text: 'text-olive', tag: 'EMPILHAR' },
  invalid: { border: 'border-rust', text: 'text-rust', tag: 'NÃO CABE' },
  neutral: { border: 'border-line', text: 'text-muted', tag: 'ARRASTAR' },
};

/**
 * Fantasma que segue o ponteiro durante o arraste.
 *
 * Agora carrega a arte HD real do item (`<ItemIcon />`) além de nome, pilha e
 * footprint. Fica fora do fluxo e é `pointer-events-none` para não interferir
 * no `elementFromPoint`.
 */
export function DragGhost({
  clientX,
  clientY,
  grabOffsetX,
  grabOffsetY,
  width,
  height,
  name,
  defId = null,
  category,
  quantity,
  weightLabel,
  footprintLabel,
  footprint,
  kind,
  dropToGround = false,
}: DragGhostProps) {
  const style = dropToGround
    ? { border: 'border-rust', text: 'text-amber', tag: 'LARGAR NO CHÃO' }
    : KIND_STYLE[kind];
  const tone = category
    ? ITEM_CATEGORY_TONE[category]
    : { border: 'border-line', text: 'text-muted', background: 'bg-panel-2', accent: 'bg-line-hi/50' };
  const ghostWidth = Math.max(28, width);
  const ghostHeight = Math.max(28, height);
  // P5.10: retangular quando o footprint lógico difere entre eixos (ou, sem a
  // prop estruturada, quando width/height em px diferem). Itens de altura 1
  // usam layout compacto com nome em overlay e sem categoria no rodapé.
  const rectangular = footprint
    ? footprint.w !== footprint.h
    : ghostWidth !== ghostHeight;
  const compact = footprint?.h === 1;
  const iconSize = Math.max(
    18,
    Math.min(44, Math.min(ghostWidth, ghostHeight) - 24),
  );
  const iconWidth = Math.max(1, Math.round(ghostWidth * 0.88));
  const iconHeight = Math.max(1, Math.round(ghostHeight * 0.80));

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed z-[60] select-none border-2 border-dashed bg-panel/95 shadow-[0_12px_36px_rgba(0,0,0,0.6)] ${style.border}`}
      style={{
        left: clientX - grabOffsetX,
        top: clientY - grabOffsetY,
        width: ghostWidth,
        height: ghostHeight,
      }}
    >
      <div className={`relative flex h-full flex-col overflow-hidden border ${compact ? 'p-0.5' : 'p-1'} ${tone.border}`}>
        <span aria-hidden className={`absolute inset-y-0 left-0 w-0.5 ${tone.accent}`} />

        {compact ? (
          <>
            <span className="pointer-events-none absolute left-1 top-0.5 z-[1] max-w-[calc(100%-2.75rem)] truncate text-[8px] leading-none tracking-[0.04em] text-ink">
              {name}
            </span>
            {quantity > 1 && (
              <span className="absolute right-0.5 top-0.5 z-[1] border border-cyan/50 bg-void/90 px-1 text-[8px] leading-tight text-cyan">
                ×{quantity}
              </span>
            )}

            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              {rectangular ? (
                <ItemIcon
                  defId={defId}
                  width={iconWidth}
                  height={iconHeight}
                />
              ) : (
                <ItemIcon defId={defId} size={iconSize} />
              )}
            </div>

            {!dropToGround && (
              <div className="absolute inset-x-0.5 bottom-0.5 z-[1] flex items-end justify-between gap-1 bg-void/70 px-0.5 text-[7px] leading-none tracking-[0.06em]">
                <span className={`min-w-0 truncate ${style.text}`}>
                  {style.tag} · {weightLabel}
                </span>
                <span className="shrink-0 text-muted">{footprintLabel}</span>
              </div>
            )}
            {dropToGround && (
              <div className="absolute inset-x-0.5 bottom-0.5 z-[1] flex items-end justify-between gap-1 bg-void/70 px-0.5 text-[7px] leading-none tracking-[0.06em]">
                <span className={`truncate ${tone.text}`}>{weightLabel}</span>
                <span className="shrink-0 text-muted">{footprintLabel}</span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="relative z-[1] flex items-start justify-between gap-1 pl-0.5">
              <span className="min-w-0 truncate text-[9px] leading-tight tracking-[0.04em] text-ink">
                {name}
              </span>
              {quantity > 1 && (
                <span className="shrink-0 border border-cyan/50 bg-void/90 px-1 text-[8px] leading-tight text-cyan">
                  ×{quantity}
                </span>
              )}
            </div>

            <div
              className={`relative flex min-h-0 flex-1 items-center justify-center ${
                rectangular ? 'absolute inset-0' : ''
              }`}
            >
              {rectangular ? (
                <ItemIcon
                  defId={defId}
                  width={iconWidth}
                  height={iconHeight}
                />
              ) : (
                <ItemIcon defId={defId} size={iconSize} />
              )}
            </div>

            <div className="relative z-[1] mt-auto flex items-end justify-between gap-1 text-[8px] leading-none tracking-[0.08em]">
              <span className={`truncate ${tone.text}`}>
                {category ? ITEM_CATEGORY_LABEL[category] : '?'} · {weightLabel}
              </span>
              <span className="shrink-0 text-muted">{footprintLabel}</span>
            </div>

            {!dropToGround && (
              <p className={`mt-1 border-t border-line/70 pt-0.5 text-[8px] tracking-[0.18em] ${style.text}`}>
                {style.tag}
              </p>
            )}
          </>
        )}
      </div>

      {dropToGround && (
        <span
          className={`pointer-events-none absolute -bottom-5 left-0 whitespace-nowrap border border-rust bg-void/95 px-1.5 py-0.5 text-[8px] leading-none tracking-[0.16em] shadow-[0_2px_8px_rgba(0,0,0,0.6)] ${style.text}`}
        >
          {style.tag}
        </span>
      )}
    </div>
  );
}
