import type { ItemDef } from '../../shared/items';
import { ITEM_CATEGORY_TONE } from '../inventory/ItemCard';
import {
  WEARABLE_SLOT_HINT,
  attachedModCount,
  formatWeightKg,
  instanceWeightKg,
  type EquipmentStripEntry,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';

export interface EquipmentSlotCardProps {
  entry: EquipmentStripEntry;
  def?: ItemDef | null;
  defs?: ItemDefLookup;
  selected?: boolean;
  onSelect?: (entry: EquipmentStripEntry) => void;
  className?: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

/** Cor de destaque por slot; a do item preenchido segue o padrão do ItemCard. */
const SLOT_ACCENT: Record<EquipmentStripEntry['id'], string> = {
  'weapon-1': 'text-amber',
  'weapon-2': 'text-amber',
  armor: 'text-cyan',
  belt: 'text-olive',
  backpack: 'text-ink',
};

/**
 * Card da faixa de equipamento: nome curto, peso e glifo do slot.
 *
 * Slot vazio usa borda tracejada e o hint do slot; slot preenchido herda o
 * tom de categoria do `ItemCard` (E2: mesmo padrão visual da grade).
 */
export function EquipmentSlotCard({
  entry,
  def = null,
  defs,
  selected = false,
  onSelect,
  className,
}: EquipmentSlotCardProps) {
  const item = entry.item;
  const tone = def ? ITEM_CATEGORY_TONE[def.category] : null;
  const name = def?.name ?? item?.defId ?? null;
  const weight = item ? instanceWeightKg(item, defs) : 0;
  const weightLabel = item ? formatWeightKg(weight) : null;
  const mods = item ? attachedModCount(item) : 0;
  const emptyHint =
    entry.slot !== null
      ? WEARABLE_SLOT_HINT[entry.slot]
      : '2 ARMAS · TROCA 1/2';

  const state = entry.active
    ? 'ATIVO'
    : item
      ? entry.kind === 'weapon'
        ? 'GUARDADA'
        : 'EQUIPADO'
      : 'VAZIO';

  const ariaLabel = item
    ? `${entry.label}: ${name}, ${weightLabel ?? '0.00 KG'}${
        mods > 0 ? `, ${mods} mods` : ''
      }${entry.active ? ', ativo' : ''}`
    : `${entry.label}: vazio`;

  return (
    <button
      type="button"
      onClick={() => onSelect?.(entry)}
      aria-pressed={selected}
      aria-label={ariaLabel}
      title={item ? `${name} · ${weightLabel}` : `Slot vazio — ${emptyHint}`}
      className={`group/slot flex min-w-0 flex-col border p-2 text-left transition-colors ${FOCUS_RING} ${
        selected
          ? 'border-cyan bg-cyan/[0.06] ring-1 ring-cyan'
          : item
            ? `${tone?.border ?? 'border-line'} ${
                tone?.background ?? 'bg-void/40'
              } hover:border-ink/60`
            : 'border-dashed border-line bg-void/30 hover:border-ink/50'
      } ${entry.active && !selected ? 'ring-1 ring-amber/40' : ''} ${
        className ?? ''
      }`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <SlotGlyph entry={entry} />
          <span
            className={`truncate text-[9px] tracking-[0.16em] ${
              entry.active ? 'text-amber' : 'text-muted'
            }`}
          >
            {entry.label}
          </span>
        </span>
        <span
          className={`shrink-0 border px-1 text-[8px] leading-tight tracking-[0.14em] ${
            entry.active
              ? 'border-amber/60 text-amber'
              : item
                ? 'border-line text-muted'
                : 'border-line/60 text-muted/70'
          }`}
        >
          {state}
        </span>
      </span>

      <span
        className={`mt-1.5 block truncate text-[10px] leading-tight tracking-[0.04em] ${
          item ? 'text-ink' : 'text-muted/70'
        }`}
        title={name ?? undefined}
      >
        {name ?? '— VAZIO —'}
      </span>

      <span className="mt-1 flex items-center justify-between gap-1 text-[8px] leading-none tracking-[0.12em]">
        <span className={item ? 'text-muted' : 'truncate text-muted/60 uppercase'}>
          {item ? weightLabel : emptyHint}
        </span>
        {item && entry.weaponIndex !== null && (
          <span className="shrink-0 text-muted/85">
            S{entry.weaponIndex + 1}
            {mods > 0 ? ` · M${mods}` : ''}
          </span>
        )}
      </span>
    </button>
  );
}

/** Glifo de 14 px desenhado em SVG (sem catálogo: UI é React + SVG). */
function SlotGlyph({ entry }: { entry: EquipmentStripEntry }) {
  const accent = SLOT_ACCENT[entry.id];

  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="square"
      className={`shrink-0 ${accent}`}
    >
      {entry.kind === 'weapon' ? (
        <>
          <path d="M2 5h8v3H2z" />
          <path d="M10 6h2.5M4 8v3" />
        </>
      ) : entry.id === 'armor' ? (
        <>
          <path d="M8 2 3 4v4c0 3 2.4 5 5 6 2.6-1 5-3 5-6V4z" />
          <path d="M8 5v4" />
        </>
      ) : entry.id === 'belt' ? (
        <>
          <rect x="1.5" y="6" width="13" height="4" />
          <path d="M7 6v4M9 6v4" />
        </>
      ) : (
        <>
          <path d="M3.5 6V5a2 2 0 0 1 4 0v1" />
          <rect x="2.5" y="6" width="11" height="8" />
          <path d="M2.5 9h11" />
        </>
      )}
    </svg>
  );
}
