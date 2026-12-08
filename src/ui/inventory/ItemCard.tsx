import type { GridItem, ItemCategory, ItemDef } from '../../shared/items';
import { itemBounds, itemFootprint } from './inventoryViewMath';

export const ITEM_CATEGORY_LABEL: Record<ItemCategory, string> = {
  weapon: 'ARMA',
  mod: 'MOD',
  ammo: 'MUN',
  consumable: 'CONS',
  explosive: 'EXPL',
  loot: 'LOOT',
};

interface CategoryTone {
  readonly border: string;
  readonly text: string;
}

const CATEGORY_TONE: Record<ItemCategory, CategoryTone> = {
  weapon: { border: 'border-amber/50', text: 'text-amber' },
  mod: { border: 'border-cyan/45', text: 'text-cyan' },
  ammo: { border: 'border-line', text: 'text-muted' },
  consumable: { border: 'border-olive/50', text: 'text-olive' },
  explosive: { border: 'border-rust/55', text: 'text-rust' },
  loot: { border: 'border-line', text: 'text-muted' },
};

const UNKNOWN_TONE: CategoryTone = { border: 'border-line', text: 'text-muted' };

export interface ItemCardProps {
  item: GridItem;
  def?: ItemDef | null;
  cellSize?: number;
  selected?: boolean;
  onSelect?: (item: GridItem) => void;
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
  onSelect,
  className,
}: ItemCardProps) {
  const footprint = itemFootprint(def);
  const bounds = itemBounds(item.x, item.y, footprint, cellSize);
  const tone = def ? CATEGORY_TONE[def.category] : UNKNOWN_TONE;
  const name = def?.name ?? item.instance.defId;
  const category = def ? ITEM_CATEGORY_LABEL[def.category] : '?';
  const quantity = item.instance.quantity;

  return (
    <button
      type="button"
      title={`${name} ×${quantity} · ${footprint.w}×${footprint.h} · ${item.instance.instanceId}`}
      aria-label={`${name}, quantidade ${quantity}`}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(item);
      }}
      className={`absolute overflow-hidden border bg-panel-2/95 p-1 text-left transition-colors ${
        selected
          ? 'z-10 border-cyan bg-cyan/10 ring-1 ring-cyan'
          : `${tone.border} hover:border-ink/50 hover:bg-panel-2`
      } ${className ?? ''}`}
      style={{
        left: bounds.left + 1,
        top: bounds.top + 1,
        width: Math.max(0, bounds.width - 2),
        height: Math.max(0, bounds.height - 2),
      }}
    >
      <span className="block truncate text-[8px] leading-tight tracking-[0.04em] text-ink">
        {name}
      </span>
      <span className="mt-0.5 flex items-center justify-between gap-1 text-[7px] leading-none tracking-[0.12em]">
        <span className={`truncate ${tone.text}`}>{category}</span>
        {quantity > 1 && <span className="shrink-0 text-cyan">{quantity}</span>}
      </span>
      {footprint.h > 1 && footprint.w > 1 && (
        <span className="pointer-events-none absolute bottom-1 right-1 text-[8px] leading-none text-muted/60">
          {footprint.w}×{footprint.h}
        </span>
      )}
    </button>
  );
}
