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
  /** Clique em ARMADURA/CINTO/MOCHILA: seleciona o slot nos detalhes. */
  onSelectEquipment?: (slot: EquipmentSlotId) => void;
  className?: string;
}

/**
 * Faixa de equipamento da coluna do operador.
 *
 * Armas em dois cards largos (`ARMA 1` / `ARMA 2`) e vestíveis em três cards
 * quadrados (`ARMADURA` / `CINTO` / `MOCHILA`), sempre os cinco slots. A arma
 * ativa recebe o destaque âmbar; slots vazios mostram silhueta tracejada.
 */
export function EquipmentStrip({
  loadout,
  defs: defsOverride,
  selectedEquipmentSlot = null,
  selectedWeaponIndex = null,
  onSelectWeapon,
  onSelectEquipment,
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

    return (
      <EquipmentSlotCard
        key={entry.id}
        entry={entry}
        def={def}
        defs={defs}
        selected={selected}
        onSelect={handleSelect}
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
        <span className="shrink-0 text-[8px] tracking-[0.14em] text-muted/70">
          CLIQUE PARA INSPECIONAR
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {entries.filter((entry) => entry.kind === 'weapon').map(renderEntry)}
      </div>

      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {entries.filter((entry) => entry.kind === 'wearable').map(renderEntry)}
      </div>
    </section>
  );
}
