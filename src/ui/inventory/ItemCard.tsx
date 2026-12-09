import type { PointerEvent as ReactPointerEvent } from 'react';
import type { GridItem, ItemCategory, ItemDef } from '../../shared/items';
import {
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
}

export const ITEM_CATEGORY_TONE: Record<ItemCategory, CategoryTone> = {
  weapon: {
    border: 'border-amber/50',
    text: 'text-amber',
    background: 'bg-amber/[0.06]',
  },
  mod: {
    border: 'border-cyan/45',
    text: 'text-cyan',
    background: 'bg-cyan/[0.05]',
  },
  ammo: {
    border: 'border-olive/40',
    text: 'text-olive',
    background: 'bg-olive/[0.05]',
  },
  consumable: {
    border: 'border-cyan/35',
    text: 'text-cyan/85',
    background: 'bg-cyan/[0.03]',
  },
  explosive: {
    border: 'border-rust/55',
    text: 'text-rust',
    background: 'bg-rust/[0.06]',
  },
  equipment: {
    border: 'border-ink/45',
    text: 'text-ink',
    background: 'bg-ink/[0.04]',
  },
  loot: {
    border: 'border-line',
    text: 'text-muted',
    background: 'bg-panel-2/60',
  },
};

const UNKNOWN_TONE: CategoryTone = {
  border: 'border-line',
  text: 'text-muted',
  background: 'bg-panel-2/60',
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
 * Item posicionado sobre a grade. O botão ocupa o footprint inteiro da
 * instância; cliques não vazam para o hit test de célula da grade.
 */
export function ItemCard({
  item,
  def,
  cellSize = 30,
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
      className={`absolute touch-none select-none overflow-hidden border p-1 text-left transition-colors ${
        selected
          ? 'z-10 border-cyan bg-cyan/10 ring-1 ring-cyan'
          : `${tone.border} ${tone.background} hover:border-ink/60 hover:bg-panel-2`
      } ${
        dragging ? 'cursor-grabbing opacity-40' : 'cursor-grab'
      } focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${
        className ?? ''
      }`}
      style={{
        left: bounds.left + 1,
        top: bounds.top + 1,
        width: Math.max(0, bounds.width - 2),
        height: Math.max(0, bounds.height - 2),
      }}
    >
      <span className="block truncate pr-5 text-[9px] leading-tight tracking-[0.04em] text-ink">
        {name}
      </span>

      <span className="mt-0.5 flex items-center justify-between gap-1 text-[8px] leading-none tracking-[0.12em]">
        <span className={`truncate ${tone.text}`}>{category}</span>
        {weightLabel && footprint.w >= 3 && (
          <span className="shrink-0 text-muted">{weightLabel}</span>
        )}
      </span>

      {quantity > 1 && (
        <span className="absolute right-0.5 top-0.5 border border-cyan/50 bg-void/90 px-1 text-[8px] leading-tight text-cyan">
          ×{quantity}
        </span>
      )}

      {modCount > 0 && (
        <span
          className="absolute bottom-0.5 left-1 text-[8px] leading-none text-cyan/90"
          title={`${modCount} mods acoplados`}
        >
          M{modCount}
        </span>
      )}

      {footprint.h > 1 && footprint.w > 1 && (
        <span className="pointer-events-none absolute bottom-1 right-1 text-[9px] leading-none text-muted/85">
          {footprint.w}×{footprint.h}
        </span>
      )}
    </button>
  );
}
