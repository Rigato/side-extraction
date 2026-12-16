import { useCallback, useEffect, useRef, useState } from 'react';
import { SAFE_GRID } from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useGameState } from '../hooks/useGameState';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from './InventoryWorkspace';
import type { OperatorVitalsData } from './OperatorVitals';
import { HardResetAction } from './HardResetAction';
import { ThinWeightBar } from './ThinWeightBar';
import { useResponsiveCellSize } from './useResponsiveCellSize';
import {
  activeLoadoutWeapon,
  beltStorageGrid,
  hasBackpackEquipped,
  hasBeltStorage,
  isPetUnlocked,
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
 * Overlay de inventário do TAB, em três colunas Tarkov × Zero Sievert.
 *
 * Chrome (chassi/header/footer) em volta do `InventoryWorkspace` compartilhado
 * com o abrigo. Na incursão a stash não existe para a UI: sem coluna, sem badge
 * e sem RESET SAVE (E1). Toda mutação sai como `cmd:*`; o overlay só renderiza
 * o `inventory:state` publicado.
 */
export function InventoryOverlay({
  state: stateOverride,
  defs,
  cellSize,
  onClose,
  className,
}: InventoryOverlayProps) {
  const hookState = useInventory();
  const state = stateOverride === undefined ? hookState : stateOverride;
  /**
   * Snapshot de gameplay publicado a 10 Hz. `useSyncExternalStore` re-renderiza
   * o overlay a cada `state:snapshot`, então HP/ESTAMINA refletem o medkit
   * logo após `cmd:useItem` sem nenhum estado local congelado.
   */
  const snapshot = useGameState();
  const dialogRef = useFocusTrap<HTMLElement>();
  const frameRef = useRef<HTMLElement | null>(null);
  const attachFrameRef = useCallback(
    (node: HTMLElement | null) => {
      frameRef.current = node;
      dialogRef(node);
    },
    [dialogRef],
  );
  const autoCellSize = useResponsiveCellSize();
  const size = cellSize ?? autoCellSize;
  const [confirmReset, setConfirmReset] = useState(false);
  const stashAvailable = state?.stashAvailable ?? true;
  /**
   * Incursão = stash travada OU run ativa. Fora dela (Abrigo) o bloco de vitais
   * não é passado ao Workspace e portanto não é renderizado.
   */
  const inRaid = !stashAvailable || snapshot?.run.status === 'active';
  const vitals: OperatorVitalsData | null = inRaid
    ? {
        hp: snapshot?.run.hp ?? 100,
        maxHp: snapshot?.run.maxHp ?? 100,
        stamina: snapshot?.run.stamina ?? 100,
        maxStamina: snapshot?.run.maxStamina ?? 100,
      }
    : null;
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

  /** P5.3: `petUnlocked` ausente/false em overrides de teste ⇒ bloqueado. */
  const petUnlocked = isPetUnlocked(state);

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
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-2 md:p-3 ${
        className ?? ''
      }`}
    >
      <TerminalFrame
        frameRef={attachFrameRef}
        role="dialog"
        ariaModal
        ariaLabel="Inventário"
        accent={stashAvailable ? 'cyan' : 'amber'}
        eyebrow={
          stashAvailable
            ? 'SIDE EXTRACTION // INVENTORY'
            : 'SIDE EXTRACTION // INCURSÃO'
        }
        title={
          stashAvailable ? 'EQUIPAMENTO E ARMAZENAMENTO' : 'OPERADOR // INCURSÃO'
        }
        subtitle={
          stashAvailable
            ? 'STASH, MOCHILA E CINTO · ARRASTE OU CLIQUE PARA MOVER'
            : 'STASH FORA DE ALCANCE · ORGANIZE MOCHILA E CINTO'
        }
        badges={
          <>
            <TerminalBadge>REV {state.revision.toString().padStart(3, '0')}</TerminalBadge>
            <TerminalBadge
              tone={activeWeapon ? 'amber' : 'ink'}
              title={activeWeaponName ?? 'Nenhuma arma ativa'}
            >
              ARMA {state.loadout.activeIndex + 1} · {activeWeaponName ?? 'VAZIA'}
            </TerminalBadge>
            {hasBackpackEquipped(state.loadout) && (
              <TerminalBadge tone="cyan">
                {state.backpack.items.length} NA MOCHILA
              </TerminalBadge>
            )}
            {hasBeltStorage(state) && beltGrid && (
              <TerminalBadge tone="olive">
                {beltGrid.items.length} NO CINTO
              </TerminalBadge>
            )}
            {/* P5.4: sem Mini-Drone não existe nenhum badge de Cofre Pet. */}
            {petUnlocked && (
              <TerminalBadge
                tone="cyan"
                title="Cofre seguro do pet: o conteúdo sobrevive à morte."
              >
                COFRE PET {state.safeGrid?.items.length ?? 0}/
                {Math.max(
                  0,
                  (state.safeGrid?.width ?? SAFE_GRID.w) *
                    (state.safeGrid?.height ?? SAFE_GRID.h),
                )}
              </TerminalBadge>
            )}
          </>
        }
        className={`h-auto max-h-[92dvh] w-fit ${
          stashAvailable
            ? 'max-w-[min(96vw,84rem)]'
            : 'max-w-[min(94vw,66rem)]'
        }`}
        bodyClassName="p-2"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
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

              {/* HARD RESET fica sempre visível, inclusive em raid com stash travada. */}
              <HardResetAction />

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
                className={`border border-amber/60 bg-amber/10 px-3 py-1.5 text-[10px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/20 ${FOCUS_RING}`}
              >
                FECHAR [TAB]
              </button>
            </div>
          </div>
        }
      >
        <InventoryWorkspace
          state={state}
          defs={defs}
          cellSize={size}
          stashAvailable={stashAvailable}
          vitals={vitals}
          allowUse
          frameRef={frameRef}
        />
      </TerminalFrame>
    </div>
  );
}
