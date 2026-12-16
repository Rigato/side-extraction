import type { PointerEvent as ReactPointerEvent } from 'react';
import type { EquipmentSlotId, ItemDef } from '../../shared/items';
import type { WeaponSlotIndex } from '../../shared/state';
import { ITEM_DEFS } from '../../shared/items';
import {
  equipmentStripEntries,
  resolveItemDef,
  type EquipmentStripEntry,
  type ItemDefLookup,
  type LoadoutEquipmentView,
} from '../inventory/inventoryViewMath';
import { EquipmentSlotCard } from './EquipmentSlotCard';

/** P5.7/WP2: slot do EquipmentStrip sob hover de drop compatível. */
export type EquipmentDropHighlight =
  | { readonly kind: 'weapon'; readonly slot: WeaponSlotIndex }
  | { readonly kind: 'equipment'; readonly slot: EquipmentSlotId };

export interface EquipmentStripProps {
  loadout: LoadoutEquipmentView | null;
  defs?: ItemDefLookup;
  /** Slot vestível selecionado nos detalhes. */
  selectedEquipmentSlot?: EquipmentSlotId | null;
  /** Slot de arma selecionado nos detalhes. */
  selectedWeaponIndex?: WeaponSlotIndex | null;
  /**
   * Clique em ARMA 1/2: ativa o slot (semântica antiga de troca 1/2) e o
   * overlay decide se seleciona a arma nos detalhes.
   */
  onSelectWeapon?: (index: WeaponSlotIndex) => void;
  /** Clique em ARMADURA/CAPACETE/CINTO/MOCHILA: seleciona o slot nos detalhes. */
  onSelectEquipment?: (slot: EquipmentSlotId) => void;
  /**
   * P5.7/WP2: pointerdown em card preenchido (botão primário), para iniciar o
   * drag de arma/vestível a partir do EquipmentStrip. Clique normal (select)
   * continua intacto.
   */
  onSlotPointerDown?: (
    entry: EquipmentStripEntry,
    event: ReactPointerEvent<HTMLElement>,
  ) => void;
  /**
   * P5.7/WP2: slot sob hover de drag compatível; o card correspondente recebe
   * `data-drop-highlight="true"` e destaque ciano.
   */
  dropHighlight?: EquipmentDropHighlight | null;
  className?: string;
}

/**
 * Faixa de equipamento da coluna do operador.
 *
 * Armas em dois cards largos (`ARMA 1` / `ARMA 2`) e vestíveis em quatro cards
 * (`ARMADURA` / `CAPACETE` / `CINTO` / `MOCHILA`), sempre os seis slots. A arma
 * ativa recebe o destaque âmbar; slots vazios mostram silhueta tracejada.
 */
export function EquipmentStrip({
  loadout,
  defs: defsOverride,
  selectedEquipmentSlot = null,
  selectedWeaponIndex = null,
  onSelectWeapon,
  onSelectEquipment,
  onSlotPointerDown,
  dropHighlight = null,
  className,
}: EquipmentStripProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const entries = equipmentStripEntries(loadout);

  const handleSelect = (entry: EquipmentStripEntry) => {
    if (entry.kind === 'weapon' && entry.weaponIndex !== null) {
      onSelectWeapon?.(entry.weaponIndex);
      return;
    }

    if (entry.slot) {
      onSelectEquipment?.(entry.slot);
    }
  };

  const renderEntry = (entry: EquipmentStripEntry) => {
    const def: ItemDef | null = entry.item
      ? resolveItemDef(defs, entry.item.defId)
      : null;
    const selected =
      entry.kind === 'weapon'
        ? entry.weaponIndex !== null && selectedWeaponIndex === entry.weaponIndex
        : entry.slot !== null && selectedEquipmentSlot === entry.slot;
    const highlighted =
      dropHighlight !== null &&
      (dropHighlight.kind === 'weapon'
        ? entry.kind === 'weapon' && entry.weaponIndex === dropHighlight.slot
        : entry.kind === 'wearable' && entry.slot === dropHighlight.slot);

    return (
      <EquipmentSlotCard
        key={entry.id}
        entry={entry}
        def={def}
        defs={defs}
        selected={selected}
        highlighted={highlighted}
        onSelect={handleSelect}
        onSlotPointerDown={onSlotPointerDown}
      />
    );
  };

  return (
    <section
      className={`min-w-0 ${className ?? ''}`}
      aria-label="Equipamento do operador"
    >
      <div className="mb-1.5 flex items-baseline gap-2">
        <span className="text-[10px] tracking-[0.22em] text-muted">
          EQUIPAMENTO
        </span>
        <span aria-hidden className="text-[10px] text-line">
          //
        </span>
        <span className="text-[9px] tracking-[0.18em] text-muted/70">
          OPERADOR
        </span>
        <span aria-hidden className="h-px flex-1 bg-line/50" />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {entries.filter((entry) => entry.kind === 'weapon').map(renderEntry)}
      </div>

      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        {entries.filter((entry) => entry.kind === 'wearable').map(renderEntry)}
      </div>
    </section>
  );
}
