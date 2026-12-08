import { useState } from 'react';
import {
  ITEM_DEFS,
  type ContainerId,
  type GridItem,
  type InventoryGrid as InventoryGridState,
} from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryGrid } from './InventoryGrid';
import { ItemDetails } from './ItemDetails';
import { LoadoutPanel } from './LoadoutPanel';
import { WeightBar } from './WeightBar';
import {
  DEFAULT_CELL_SIZE,
  clampItemCell,
  findGridItem,
  itemFootprint,
  resolveItemDef,
  type Cell,
  type ItemDefLookup,
} from './inventoryViewMath';

export interface InventoryOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useInventory()`. */
  state?: InventoryUiState | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  onClose?: () => void;
  className?: string;
}

interface Selection {
  item: GridItem;
  container: ContainerId;
}

/**
 * Overlay de inventário (stash + mochila + loadout + detalhes).
 *
 * O componente é somente apresentação: toda mutação sai como `cmd:*` no
 * GameBus e só aparece quando o Phaser publica um `inventory:state`.
 */
export function InventoryOverlay({
  state: stateOverride,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  onClose,
  className,
}: InventoryOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!state) {
    return null;
  }

  const defs = defsOverride ?? ITEM_DEFS;

  let selection: Selection | null = null;
  if (selectedId) {
    const inBackpack = findGridItem(state.backpack, selectedId);
    if (inBackpack) {
      selection = { item: inBackpack, container: 'backpack' };
    } else {
      const inStash = findGridItem(state.stash, selectedId);
      if (inStash) {
        selection = { item: inStash, container: 'stash' };
      }
    }
  }

  const selectedDef = selection
    ? resolveItemDef(defs, selection.item.instance.defId)
    : null;
  const equippedWeapon = state.loadout.weapon;
  const selectedEquipped = Boolean(
    selection && equippedWeapon?.instanceId === selection.item.instance.instanceId,
  );

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      inventoryCommands.closeUi();
    }
  };

  const handleMoveTo = (to: ContainerId) => {
    if (!selection) {
      return;
    }
    inventoryCommands.moveItem(
      selection.container,
      to,
      selection.item.instance.instanceId,
    );
  };

  const handleCellClick = (target: ContainerId, cell: Cell) => {
    if (!selection) {
      return;
    }

    const targetGrid: InventoryGridState =
      target === 'backpack' ? state.backpack : state.stash;
    const footprint = itemFootprint(selectedDef);
    const clamped = clampItemCell(
      cell.x,
      cell.y,
      footprint.w,
      footprint.h,
      targetGrid.width,
      targetGrid.height,
    );

    inventoryCommands.moveItem(
      selection.container,
      target,
      selection.item.instance.instanceId,
      clamped.x,
      clamped.y,
    );
  };

  const handleReset = () => {
    inventoryCommands.resetSave();
    setConfirmReset(false);
    setSelectedId(null);
  };

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
        className="flex max-h-full w-full max-w-[76rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.7),0_24px_80px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
        aria-label="Inventário"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="text-[10px] tracking-[0.26em] text-muted">
              SIDE EXTRACTION // INVENTORY
            </p>
            <h2 className="mt-1 text-sm tracking-[0.18em] text-ink">STASH E LOADOUT</h2>
          </div>

          <div className="flex items-center gap-2">
            <span className="border border-line px-2 py-1 text-[9px] tracking-[0.14em] text-muted">
              REV {state.revision.toString().padStart(3, '0')}
            </span>
            <span className="border border-cyan/40 px-2 py-1 text-[9px] tracking-[0.14em] text-cyan">
              {state.backpack.items.length} NA MOCHILA
            </span>
            <button
              type="button"
              onClick={handleClose}
              className="border border-line px-2 py-1 text-[9px] tracking-[0.18em] text-muted transition-colors hover:border-amber/60 hover:text-amber"
            >
              FECHAR
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid content-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              <InventoryGrid
                grid={state.stash}
                defs={defs}
                cellSize={cellSize}
                label="STASH"
                hint="PERSISTENTE · CLIQUE NA CÉLULA PARA MOVER"
                selectedInstanceId={selectedId}
                onSelectItem={(item) => setSelectedId(item.instance.instanceId)}
                onCellClick={(cell) => handleCellClick('stash', cell)}
                emptyMessage="STASH VAZIA"
              />

              <InventoryGrid
                grid={state.backpack}
                defs={defs}
                cellSize={cellSize}
                label="MOCHILA"
                hint={`${state.weight.kg.toFixed(1)} KG · PERDIDA NA MORTE`}
                selectedInstanceId={selectedId}
                onSelectItem={(item) => setSelectedId(item.instance.instanceId)}
                onCellClick={(cell) => handleCellClick('backpack', cell)}
                emptyMessage="MOCHILA VAZIA"
              />
            </div>

            <aside className="space-y-3">
              <WeightBar weight={state.weight} />

              <ItemDetails
                item={selection?.item ?? null}
                def={selectedDef}
                container={selection?.container ?? null}
                defs={defs}
                equippedWeapon={equippedWeapon}
                equipped={selectedEquipped}
                onMove={handleMoveTo}
                onEquip={() => {
                  if (selection) {
                    inventoryCommands.equipWeapon(selection.item.instance.instanceId);
                  }
                }}
                onUse={() => {
                  if (selection) {
                    inventoryCommands.useItem(selection.item.instance.instanceId);
                  }
                }}
                onAttachMod={(slot) => {
                  if (selection) {
                    inventoryCommands.attachMod(
                      selection.item.instance.instanceId,
                      slot,
                    );
                  }
                }}
                onDetachMod={
                  selectedEquipped
                    ? (slot) => inventoryCommands.detachMod(slot)
                    : undefined
                }
                onUnequip={() => inventoryCommands.unequipWeapon()}
              />

              <LoadoutPanel
                loadout={state.loadout}
                defs={defs}
                onUnequip={() => inventoryCommands.unequipWeapon()}
                onDetachMod={(slot) => inventoryCommands.detachMod(slot)}
              />
            </aside>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <p className="text-[8px] leading-relaxed tracking-[0.12em] text-muted">
            CLIQUE NO ITEM · CLIQUE NA CÉLULA DE DESTINO PARA MOVER · TAB FECHA
          </p>

          <div className="flex items-center gap-2">
            {confirmReset ? (
              <>
                <span className="text-[8px] tracking-[0.12em] text-rust">
                  APAGAR STASH E LOADOUT?
                </span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="border border-rust/60 px-2 py-1.5 text-[9px] tracking-[0.16em] text-rust transition-colors hover:bg-rust/10"
                >
                  CONFIRMAR
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-ink/50 hover:text-ink"
                >
                  CANCELAR
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-rust/60 hover:text-rust"
              >
                RESET SAVE
              </button>
            )}

            <button
              type="button"
              onClick={handleClose}
              className="border border-amber/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
            >
              FECHAR [TAB]
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
