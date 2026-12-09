import { useEffect, useState } from 'react';
import type { InventoryUiState } from '../../shared/state';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from './InventoryWorkspace';
import { ThinWeightBar } from './ThinWeightBar';
import {
  DEFAULT_CELL_SIZE,
  activeLoadoutWeapon,
  beltStorageGrid,
  hasBackpackEquipped,
  hasBeltStorage,
  resolveItemDef,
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

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

/**
 * Overlay de inventário do TAB (Layout B refinado, E2).
 *
 * Chrome (cabeçalho/rodapé) em volta do `InventoryWorkspace` compartilhado com
 * o abrigo. Na incursão a stash não existe para a UI: sem coluna, sem badge e
 * sem RESET SAVE (E1) — o layout se reorganiza em duas colunas. Toda mutação
 * sai como `cmd:*`; o overlay só renderiza o `inventory:state` publicado.
 */
export function InventoryOverlay({
  state: stateOverride,
  defs,
  cellSize = DEFAULT_CELL_SIZE,
  onClose,
  className,
}: InventoryOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const dialogRef = useFocusTrap<HTMLElement>();
  const [confirmReset, setConfirmReset] = useState(false);
  const stashAvailable = state?.stashAvailable ?? true;
  const beltGrid = state ? beltStorageGrid(state) : null;
  const activeWeapon = state ? activeLoadoutWeapon(state.loadout) : null;
  const activeWeaponName = activeWeapon
    ? (resolveItemDef(defs, activeWeapon.defId)?.name ?? activeWeapon.defId)
    : null;

  // Travar a stash esconde o RESET SAVE; desarma uma confirmação pendente.
  useEffect(() => {
    if (!stashAvailable) {
      setConfirmReset(false);
    }
  }, [stashAvailable]);

  if (!state) {
    return null;
  }

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      inventoryCommands.closeUi();
    }
  };

  const handleReset = () => {
    inventoryCommands.resetSave();
    setConfirmReset(false);
  };

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-4 md:p-6 ${
        className ?? ''
      }`}
    >
      <section
        ref={dialogRef}
        className="flex max-h-full w-full max-w-[78rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.7),0_24px_80px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
        aria-label="Inventário"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.26em] text-muted">
              {stashAvailable
                ? 'SIDE EXTRACTION // INVENTORY'
                : 'SIDE EXTRACTION // INCURSÃO'}
            </p>
            <h2 className="mt-1 text-sm tracking-[0.18em] text-ink">
              {stashAvailable ? 'EQUIPAMENTO E ARMAZENAMENTO' : 'OPERADOR // INCURSÃO'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-line px-2 py-1 text-[9px] tracking-[0.14em] text-muted">
              REV {state.revision.toString().padStart(3, '0')}
            </span>
            <span
              className={`max-w-[14rem] truncate border px-2 py-1 text-[9px] tracking-[0.14em] ${
                activeWeapon
                  ? 'border-amber/45 text-amber'
                  : 'border-line text-muted'
              }`}
              title={activeWeaponName ?? undefined}
            >
              ARMA {state.loadout.activeIndex + 1} ·{' '}
              {activeWeaponName ?? 'VAZIA'}
            </span>
            {hasBackpackEquipped(state.loadout) && (
              <span className="border border-cyan/40 px-2 py-1 text-[9px] tracking-[0.14em] text-cyan">
                {state.backpack.items.length} NA MOCHILA
              </span>
            )}
            {hasBeltStorage(state) && beltGrid && (
              <span className="border border-olive/40 px-2 py-1 text-[9px] tracking-[0.14em] text-olive">
                {beltGrid.items.length} NO CINTO
              </span>
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <InventoryWorkspace
            state={state}
            defs={defs}
            cellSize={cellSize}
            stashAvailable={stashAvailable}
            allowUse
          />
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
              {stashAvailable
                ? 'ARRASTE PARA MOVER · CLIQUE NO ITEM E NA CÉLULA COMO ALTERNATIVA'
                : 'ARRASTE PARA ORGANIZAR A MOCHILA · CLIQUE NO ITEM E NA CÉLULA COMO ALTERNATIVA'}
            </p>
            <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
              SELECIONE UM MOD E USE ACOPLAR NA ARMA ATIVA · DUPLO CLIQUE TAMBÉM
              ACOPLA
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThinWeightBar weight={state.weight} />

            {/* O reset apaga a stash: só faz sentido com ela acessível. */}
            {stashAvailable &&
              (confirmReset ? (
                <>
                  <span className="text-[8px] tracking-[0.12em] text-rust">
                    APAGAR STASH E LOADOUT?
                  </span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className={`border border-rust/60 px-2 py-1.5 text-[9px] tracking-[0.16em] text-rust transition-colors hover:bg-rust/10 ${FOCUS_RING}`}
                  >
                    CONFIRMAR
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className={`border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-ink/50 hover:text-ink ${FOCUS_RING}`}
                  >
                    CANCELAR
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className={`border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-rust/60 hover:text-rust ${FOCUS_RING}`}
                >
                  RESET SAVE
                </button>
              ))}

            <button
              type="button"
              onClick={handleClose}
              className={`border border-amber/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/10 ${FOCUS_RING}`}
            >
              FECHAR [TAB]
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
