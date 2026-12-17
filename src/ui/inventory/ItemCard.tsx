import type { PointerEvent as ReactPointerEvent } from 'react';
import type { GridItem, ItemCategory, ItemDef } from '../../shared/items';
import { ItemIcon } from '../components/ItemIcon';
import {
  DEFAULT_CELL_SIZE,
  attachedModCount,
  formatWeightKg,
  itemBounds,
  itemFootprint,
} from './inventoryViewMath';

export const ITEM_CATEGORY_LABEL: Record<ItemCategory, string> = {
  weapon: 'ARMA',
  mod: 'MOD',
  ammo: 'MUN',
  consumable: 'CONS',
  explosive: 'EXPL',
  equipment: 'EQUIP',
  loot: 'LOOT',
};

export interface CategoryTone {
  readonly border: string;
  readonly text: string;
  readonly background: string;
  /** Filete vertical de categoria na borda esquerda do card. */
  readonly accent: string;
}

export const ITEM_CATEGORY_TONE: Record<ItemCategory, CategoryTone> = {
  weapon: {
    border: 'border-amber/50',
    text: 'text-amber',
    background: 'bg-amber/[0.06]',
    accent: 'bg-amber/80',
  },
  mod: {
    border: 'border-cyan/45',
    text: 'text-cyan',
    background: 'bg-cyan/[0.05]',
    accent: 'bg-cyan/75',
  },
  ammo: {
    border: 'border-olive/40',
    text: 'text-olive',
    background: 'bg-olive/[0.05]',
    accent: 'bg-olive/75',
  },
  consumable: {
    border: 'border-cyan/35',
    text: 'text-cyan/85',
    background: 'bg-cyan/[0.03]',
    accent: 'bg-cyan/50',
  },
  explosive: {
    border: 'border-rust/55',
    text: 'text-rust',
    background: 'bg-rust/[0.06]',
    accent: 'bg-rust/80',
  },
  equipment: {
    border: 'border-ink/45',
    text: 'text-ink',
    background: 'bg-ink/[0.04]',
    accent: 'bg-ink/50',
  },
  loot: {
    border: 'border-line',
    text: 'text-muted',
    background: 'bg-panel-2/60',
    accent: 'bg-line-hi/60',
  },
};

const UNKNOWN_TONE: CategoryTone = {
  border: 'border-line',
  text: 'text-muted',
  background: 'bg-panel-2/60',
  accent: 'bg-line-hi/50',
};

export interface ItemCardProps {
  item: GridItem;
  def?: ItemDef | null;
  cellSize?: number;
  selected?: boolean;
  /** Deixa o item semitransparente enquanto o ghost segue o ponteiro. */
  dragging?: boolean;
  /** Peso já resolvido pelo pai (inclui mods). */
  weightKg?: number;
  onSelect?: (item: GridItem) => void;
  /** Duplo clique; o overlay usa para acoplar mods na arma ativa. */
  onDoubleClick?: (item: GridItem) => void;
  onPointerDown?: (
    item: GridItem,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => void;
  className?: string;
}

/**
 * Item posicionado sobre a grade, no visual Tarkov × Zero Sievert.
 *
 * O botão ocupa o footprint inteiro; a arte HD 3× do catálogo preenche ~75% da
 * célula, com filete de categoria, nome curto em itens maiores, pilha `×N` e
 * badge de mods `M2`. O `aria-label`/`title` históricos são preservados porque
 * os testes de componente (e o overlay de container) dependem deles.
 */
export function ItemCard({
  item,
  def,
  cellSize = DEFAULT_CELL_SIZE,
  selected = false,
  dragging = false,
  weightKg,
  onSelect,
  onDoubleClick,
  onPointerDown,
  className,
}: ItemCardProps) {
  const footprint = itemFootprint(def);
  const bounds = itemBounds(item.x, item.y, footprint, cellSize);
  const tone = def ? ITEM_CATEGORY_TONE[def.category] : UNKNOWN_TONE;
  const name = def?.name ?? item.instance.defId;
  const category = def ? ITEM_CATEGORY_LABEL[def.category] : '?';
  const quantity = item.instance.quantity;
  const modCount = attachedModCount(item.instance);
  const weightLabel =
    weightKg !== undefined && Number.isFinite(weightKg)
      ? formatWeightKg(weightKg)
      : null;
  const smallCell = bounds.width <= cellSize * 1.5 && bounds.height <= cellSize * 1.5;
  // Nome só em itens de 2+ colunas: 1×1/1×2 ficam só com a arte e os badges.
  const showName = footprint.w >= 2;
  // 2×1 (pistola, cinto) é estreito: mostra o nome curto; tooltip/ARIA mantêm
  // o nome completo. 2×2+ tem espaço para o nome inteiro em duas linhas.
  const visibleName =
    footprint.w === 2 && footprint.h === 1 ? name.split(' ')[0] ?? name : name;
  // P5.10: itens de altura 1 usam layout compacto — nome em overlay discreto
  // no topo-esquerdo, sem categoria no rodapé, liberando a célula inteira
  // para a silhueta da arma.
  const shortHeight = footprint.h === 1;
  // Itens retangulares (armas 2×1/4×1/5×1/3×2/4×2, Medkit Tático 2×1) recebem
  // caixa retangular proporcional em vez de um quadrado esmagado.
  const rectangular = footprint.w !== footprint.h;
  const iconSize = Math.max(
    12,
    showName
      ? Math.round(Math.min(bounds.width * 0.76, (bounds.height - 18) * 0.76))
      : Math.round(Math.min(bounds.width - 4, bounds.height - 4) * 0.84),
  );
  const iconWidth = Math.max(1, Math.round(bounds.width * 0.88));
  const iconHeight = Math.max(1, Math.round(bounds.height * 0.80));

  const details = [
    name,
    `×${quantity}`,
    `${footprint.w}×${footprint.h}`,
    weightLabel,
    modCount > 0 ? `${modCount} MOD${modCount > 1 ? 'S' : ''}` : null,
    item.instance.instanceId,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ');

  return (
    <button
      type="button"
      title={details}
      aria-label={`${name}, ${category}, quantidade ${quantity}${
        weightLabel ? `, ${weightLabel}` : ''
      }${modCount > 0 ? `, ${modCount} mods` : ''}`}
      aria-pressed={selected}
      onPointerDown={(event) => {
        onPointerDown?.(item, event);
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(item);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDoubleClick?.(item);
      }}
      className={`group/item absolute touch-none select-none overflow-hidden border text-left transition-colors ${
        shortHeight ? 'p-0' : 'p-1'
      } ${
        selected
          ? 'z-[15] border-cyan bg-cyan/10 ring-1 ring-cyan'
          : `z-10 ${tone.border} ${tone.background} hover:border-ink/60 hover:bg-panel-2`
      } ${
        dragging ? 'cursor-grabbing opacity-40' : 'cursor-grab'
      } focus-visible:z-[15] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${
        className ?? ''
      }`}
      style={{
        left: bounds.left + 1,
        top: bounds.top + 1,
        width: Math.max(0, bounds.width - 2),
        height: Math.max(0, bounds.height - 2),
      }}
    >
      <span
        aria-hidden
        className={`absolute inset-y-0 left-0 w-0.5 ${tone.accent}`}
      />

      {shortHeight && showName && (
        <span className="pointer-events-none absolute left-1 top-0.5 z-[1] max-w-[calc(100%-0.75rem)] truncate text-[8px] leading-tight tracking-[0.04em] text-ink/90">
          {visibleName}
        </span>
      )}

      <span
        className={`relative flex h-full min-h-0 flex-col ${
          shortHeight ? '' : 'pl-0.5'
        }`}
      >
        {!shortHeight && showName && (
          <span
            className={`block leading-tight tracking-[0.04em] text-ink ${
              footprint.w >= 3
                ? 'truncate pr-5 text-[9px]'
                : footprint.h === 1
                  ? 'truncate pr-1 text-[8px]'
                  : 'line-clamp-2 break-words pr-4 text-[8px]'
            }`}
          >
            {visibleName}
          </span>
        )}

        <span
          className={`relative flex min-h-0 flex-1 items-center justify-center ${
            shortHeight
              ? 'h-full w-full'
              : showName
                ? ''
                : 'absolute inset-0'
          }`}
        >
          {rectangular ? (
            <ItemIcon
              defId={item.instance.defId}
              width={iconWidth}
              height={iconHeight}
              className={selected ? 'opacity-100' : 'opacity-95'}
            />
          ) : (
            <ItemIcon
              defId={item.instance.defId}
              size={iconSize}
              className={selected ? 'opacity-100' : 'opacity-95'}
            />
          )}
        </span>

        {!shortHeight && !smallCell && footprint.w >= 3 && (
          <span
            className={`mt-auto truncate text-[8px] leading-none tracking-[0.12em] ${tone.text}`}
          >
            {category}
          </span>
        )}
      </span>

      {quantity > 1 && (
        <span className="absolute bottom-0.5 right-0.5 border border-cyan/50 bg-void/92 px-1 text-[9px] leading-tight tabular-nums text-cyan">
          ×{quantity}
        </span>
      )}

      {modCount > 0 && (
        <span
          className="absolute bottom-0.5 left-1.5 text-[8px] leading-none tracking-[0.04em] text-cyan/90"
          title={`${modCount} mods acoplados`}
        >
          M{modCount}
        </span>
      )}

      {footprint.h > 1 && footprint.w > 1 && (
        <span className="pointer-events-none absolute right-0.5 top-0.5 text-[8px] leading-none text-muted/70">
          {footprint.w}×{footprint.h}
        </span>
      )}
    </button>
  );
}
