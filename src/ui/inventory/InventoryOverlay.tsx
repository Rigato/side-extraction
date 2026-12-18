import { useCallback, useRef } from 'react';
import type { InventoryUiState } from '../../shared/state';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useGameState } from '../hooks/useGameState';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { InventoryWorkspace } from './InventoryWorkspace';
import type { OperatorVitalsData } from './OperatorVitals';
import { useResponsiveCellSize } from './useResponsiveCellSize';
import {
  activeLoadoutWeapon,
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
  const activeWeapon = state ? activeLoadoutWeapon(state.loadout) : null;
  const activeWeaponName = activeWeapon
    ? (resolveItemDef(defs, activeWeapon.defId)?.name ?? activeWeapon.defId)
    : null;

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
        title={
          stashAvailable ? 'EQUIPAMENTO E ARMAZENAMENTO' : 'OPERADOR // INCURSÃO'
        }
        badges={
          <TerminalBadge
            tone={activeWeapon ? 'amber' : 'ink'}
            title={activeWeaponName ?? 'Nenhuma arma ativa'}
          >
            ARMA {state.loadout.activeIndex + 1} · {activeWeaponName ?? 'VAZIA'}
          </TerminalBadge>
        }
        className={`h-auto max-h-[92dvh] w-fit ${
          stashAvailable
            ? 'max-w-[min(96vw,84rem)]'
            : 'max-w-[min(94vw,66rem)]'
        }`}
        bodyClassName="p-2"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-[9px] leading-none tracking-[0.12em] text-muted">
              ARRASTAR · CTRL+CLIQUE · DUPLO CLIQUE · SOLTAR FORA = CHÃO
            </p>

            <button
              type="button"
              onClick={handleClose}
              className={`border border-amber/60 bg-amber/10 px-3 py-1.5 text-[10px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/20 ${FOCUS_RING}`}
            >
              FECHAR [TAB]
            </button>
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
