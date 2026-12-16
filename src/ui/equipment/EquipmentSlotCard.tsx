import type { PointerEvent as ReactPointerEvent } from 'react';
import type { ItemDef } from '../../shared/items';
import { ItemIcon } from '../components/ItemIcon';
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
  /**
   * P5.7/WP2: pointerdown em card preenchido (botão primário), para iniciar o
   * drag a partir do EquipmentStrip. Não previne o clique normal.
   */
  onSlotPointerDown?: (
    entry: EquipmentStripEntry,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  /** P5.7/WP2: card sob hover de drop compatível (`data-drop-highlight="true"`). */
  highlighted?: boolean;
  className?: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

/** Cor de destaque por slot; a do item preenchido segue o padrão do ItemCard. */
const SLOT_ACCENT: Record<EquipmentStripEntry['id'], string> = {
  'weapon-1': 'text-amber',
  'weapon-2': 'text-amber',
  armor: 'text-ink',
  helmet: 'text-cyan',
  belt: 'text-olive',
  backpack: 'text-cyan',
};

/** Resumo do que o item vestível fornece (armadura/cinto/mochila). */
function wearableSummary(def: ItemDef | null): string | null {
  if (!def?.equipment) {
    return null;
  }
  const parts: string[] = [];
  if (def.equipment.damageReduction !== undefined) {
    parts.push(`-${(def.equipment.damageReduction * 100).toFixed(0)}% DANO`);
  }
  if (def.equipment.gasResistance !== undefined) {
    parts.push(`GÁS ${(def.equipment.gasResistance * 100).toFixed(0)}%`);
  }
  if (def.equipment.beltSlots !== undefined) {
    parts.push(`${def.equipment.beltSlots}×1`);
  }
  if (def.equipment.backpackGrid) {
    parts.push(`${def.equipment.backpackGrid.w}×${def.equipment.backpackGrid.h}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Card da faixa de equipamento: arte HD do item, nome curto, peso e o que o
 * slot fornece. Slot vazio mantém silhueta tracejada + hint. O `aria-label`
 * histórico (`MOCHILA: ...`) é contrato dos testes de componente.
 */
export function EquipmentSlotCard({
  entry,
  def = null,
  defs,
  selected = false,
  onSelect,
  onSlotPointerDown,
  highlighted = false,
  className,
}: EquipmentSlotCardProps) {
  const item = entry.item;
  const tone = def ? ITEM_CATEGORY_TONE[def.category] : null;
  const name = def?.name ?? item?.defId ?? null;
  const weight = item ? instanceWeightKg(item, defs) : 0;
  const weightLabel = item ? formatWeightKg(weight) : null;
  const mods = item ? attachedModCount(item) : 0;
  const summary = wearableSummary(def);
  const emptyHint =
    entry.slot !== null
      ? WEARABLE_SLOT_HINT[entry.slot]
      : '2 ARMAS · TROCA 1/2';
  const isWeapon = entry.kind === 'weapon';

  const state = entry.active
    ? 'ATIVO'
    : item
      ? isWeapon
        ? 'GUARD'
        : 'EQP'
      : 'VAZIO';

  const ariaLabel = item
    ? `${entry.label}: ${name}, ${weightLabel ?? '0.00 KG'}${
        mods > 0 ? `, ${mods} mods` : ''
      }${entry.active ? ', ativo' : ''}`
    : `${entry.label}: vazio`;

  return (
    <button
      type="button"
      data-drop-weapon-slot={
        entry.kind === 'weapon' && entry.weaponIndex !== null
          ? entry.weaponIndex
          : undefined
      }
      data-drop-equipment-slot={
        entry.kind === 'wearable' && entry.slot !== null
          ? entry.slot
          : undefined
      }
      data-drop-highlight={highlighted ? 'true' : undefined}
      onClick={() => onSelect?.(entry)}
      onPointerDown={(event) => {
        if (!item || event.button !== 0) {
          return;
        }
        onSlotPointerDown?.(entry, event);
      }}
      aria-pressed={selected}
      aria-label={ariaLabel}
      title={item ? `${name} · ${weightLabel}${summary ? ` · ${summary}` : ''}` : `Slot vazio — ${emptyHint}`}
      className={`group/slot relative flex min-w-0 flex-col overflow-hidden border p-1.5 text-left transition-colors ${FOCUS_RING} ${
        isWeapon ? 'min-h-[6rem]' : 'min-h-[7rem]'
      } ${
        highlighted
          ? 'border-cyan bg-cyan/[0.1] ring-2 ring-cyan'
          : selected
            ? 'border-cyan bg-cyan/[0.06] ring-1 ring-cyan'
            : item
              ? `${tone?.border ?? 'border-line'} ${
                  tone?.background ?? 'bg-void/40'
                } hover:border-ink/60`
              : 'border-dashed border-line bg-void/30 hover:border-ink/50'
      } ${entry.active && !selected && !highlighted ? 'ring-1 ring-amber/40' : ''} ${
        className ?? ''
      }`}
    >
      {item && tone && (
        <span aria-hidden className={`absolute inset-y-0 left-0 w-0.5 ${tone.accent}`} />
      )}

      <span className="flex items-center justify-between gap-1 pl-0.5">
        <span className="flex min-w-0 items-center gap-1">
          <SlotGlyph entry={entry} />
          <span
            className={`truncate text-[8px] tracking-[0.1em] ${
              entry.active ? 'text-amber' : 'text-muted'
            }`}
          >
            {entry.label}
          </span>
        </span>
        <span
          className={`shrink-0 border px-1 text-[7px] leading-tight tracking-[0.12em] ${
            entry.active
              ? 'border-amber/60 text-amber'
              : item
                ? 'border-line text-muted'
                : 'border-line/60 text-muted/60'
          }`}
        >
          {state}
        </span>
      </span>

      <span
        className={`mt-1 flex items-center justify-center ${
          isWeapon ? 'h-12' : 'h-11'
        }`}
      >
        {item ? (
          isWeapon ? (
            <ItemIcon defId={item.defId} className="h-11 w-full" />
          ) : (
            <ItemIcon defId={item.defId} size={40} />
          )
        ) : (
          <SlotGlyph entry={entry} large />
        )}
      </span>

      <span
        className={`mt-0.5 block min-h-[1.9em] break-words text-[9px] leading-tight tracking-[0.02em] ${
          item ? 'text-ink' : 'text-muted/60'
        }`}
        title={name ?? undefined}
      >
        {name ?? '— VAZIO —'}
      </span>

      <span className="mt-auto flex items-end justify-between gap-1 pt-0.5 text-[8px] leading-tight tracking-[0.06em]">
        <span
          className={`line-clamp-2 min-w-0 ${
            item ? 'text-muted' : 'uppercase text-muted/55'
          }`}
        >
          {item ? (summary ?? weightLabel) : emptyHint}
        </span>
        {item && (
          <span className="shrink-0 tabular-nums text-muted/80">
            {isWeapon ? `S${(entry.weaponIndex ?? 0) + 1}` : weightLabel}
            {isWeapon && mods > 0 ? ` · M${mods}` : ''}
          </span>
        )}
      </span>
    </button>
  );
}

/** Glifo de 12 px desenhado em SVG (slot vazio: silhueta tracejada). */
function SlotGlyph({
  entry,
  large = false,
}: {
  entry: EquipmentStripEntry;
  large?: boolean;
}) {
  const accent = SLOT_ACCENT[entry.id];

  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      width={large ? 26 : 12}
      height={large ? 26 : 12}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.15"
      strokeLinecap="square"
      strokeDasharray={large ? '2 1.6' : undefined}
      className={`shrink-0 ${accent} ${large ? 'opacity-45' : ''}`}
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
      ) : entry.id === 'helmet' ? (
        <>
          <path d="M3 9a5 5 0 0 1 10 0v3H3z" />
          <path d="M5 12v2M11 12v2" />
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
