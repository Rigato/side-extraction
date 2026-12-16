import { useCallback, useRef } from 'react';
import { ITEM_DEFS, MAX_WEIGHT_RATIO } from '../../shared/items';
import type { ContainerUiState, InventoryUiState, WeightBand } from '../../shared/state';
import { SegmentedBar } from '../components/SegmentedBar';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { emitUiClick } from '../audio/uiSfx';
import { containerCommands, useContainerView } from '../hooks/useContainer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useGameState } from '../hooks/useGameState';
import { InventoryWorkspace } from '../inventory/InventoryWorkspace';
import type { OperatorVitalsData } from '../inventory/OperatorVitals';
import {
  hasBackpackEquipped,
  resolveItemDef,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';
import { useResponsiveCellSize } from '../inventory/useResponsiveCellSize';
import {
  containerInventoryWeightLimits,
  thinWeightView,
} from './containerViewMath';

export interface ContainerOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useContainerView()`. */
  state?: ContainerUiState | null;
  /** Override do inventário do operador para preview com fixtures. */
  inventory?: InventoryUiState | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  onClose?: () => void;
  className?: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const BAND_TONE: Record<
  WeightBand,
  { readonly tone: 'olive' | 'cyan' | 'amber' | 'rust' }
> = {
  light: { tone: 'olive' },
  nominal: { tone: 'cyan' },
  heavy: { tone: 'amber' },
  overloaded: { tone: 'rust' },
};

/** Valor estimado (CR) da grade da caixa. */
function gridValueSer(
  grid: ContainerUiState['grid'],
  defs: ItemDefLookup,
): number {
  return grid.items.reduce((total, entry) => {
    const def = resolveItemDef(defs, entry.instance.defId);
    return total + (def?.value ?? 0) * entry.instance.quantity;
  }, 0);
}

/**
 * Overlay de saque (P5.7): casca `TerminalFrame` que renderiza o
 * `InventoryWorkspace` completo do operador com a Caixa aberta integrada.
 *
 * Arraste, seleção, inspeção, fast-move e largar no chão vivem todos no
 * Workspace; aqui fica apenas o chassi, o cabeçalho/rodapé e o fechamento.
 */
export function ContainerOverlay({
  state: stateOverride,
  inventory: inventoryOverride,
  defs: defsOverride,
  cellSize,
  onClose,
  className,
}: ContainerOverlayProps) {
  const view = useContainerView();
  const state = stateOverride === undefined ? view.container : stateOverride;
  const inventory =
    inventoryOverride === undefined ? view.inventory : inventoryOverride;
  const defs = defsOverride ?? ITEM_DEFS;
  const snapshot = useGameState();
  const dialogRef = useFocusTrap<HTMLElement>(true, { initialFocus: 'container' });
  const frameRef = useRef<HTMLElement | null>(null);
  const attachFrameRef = useCallback(
    (node: HTMLElement | null) => {
      frameRef.current = node;
      dialogRef(node);
    },
    [dialogRef],
  );
  const autoCellSize = useResponsiveCellSize();
  const size =
    cellSize !== undefined && Number.isFinite(cellSize) && cellSize > 0
      ? cellSize
      : autoCellSize;

  const vitals: OperatorVitalsData = {
    hp: snapshot?.run.hp ?? 100,
    maxHp: snapshot?.run.maxHp ?? 100,
    stamina: snapshot?.run.stamina ?? 100,
    maxStamina: snapshot?.run.maxStamina ?? 100,
  };

  if (!state) {
    return null;
  }

  const openContainer = state;
  const boxValue = gridValueSer(openContainer.grid, defs);
  const weightLimits = containerInventoryWeightLimits(inventory, defs);
  const transferMaxWeightKg = weightLimits.maxCarryLimitKg;
  const weightView = thinWeightView(inventory?.weight);
  const weightTone = BAND_TONE[weightView.band];
  const backpackGrid = inventory?.backpack ?? null;

  const handleClose = () => {
    emitUiClick(0.6);
    if (onClose) {
      onClose();
      return;
    }
    containerCommands.closeContainer();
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
        ariaLabel={`Caixa ${openContainer.title}`}
        accent="amber"
        eyebrow="SIDE EXTRACTION // SAQUE"
        title={openContainer.title.toUpperCase()}
        subtitle={`CAIXA ${openContainer.grid.width}×${openContainer.grid.height} · OPERADOR E CAIXA LADO A LADO`}
        badges={
          <>
            <TerminalBadge>
              {openContainer.grid.width}×{openContainer.grid.height}
            </TerminalBadge>
            <TerminalBadge tone="ink">
              {openContainer.grid.items.length} NA CAIXA
            </TerminalBadge>
            <TerminalBadge tone="amber">{Math.round(boxValue)} CR</TerminalBadge>
            {inventory && hasBackpackEquipped(inventory.loadout) && (
              <TerminalBadge tone="cyan">
                {inventory.backpack.items.length} NA MOCHILA
              </TerminalBadge>
            )}
          </>
        }
        className="h-auto max-h-[92dvh] w-fit max-w-[min(96vw,84rem)]"
        bodyClassName="p-3"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <SegmentedBar
                label="PESO // CARGA"
                valueText={`${weightView.percent.toFixed(0)}% · ${weightView.label}`}
                hint={`LIMITE DE TRANSFERÊNCIA ${transferMaxWeightKg} KG`}
                value={weightView.ratio}
                max={MAX_WEIGHT_RATIO}
                segments={18}
                size="sm"
                tone={weightTone.tone}
                ariaLabel="Peso carregado"
                className="min-w-[12rem] max-w-[20rem]"
              />
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span className="hidden text-[8px] tracking-[0.12em] text-muted/70 sm:inline">
                ESC TAMBÉM FECHA
              </span>
              <button
                type="button"
                onClick={handleClose}
                className={`border border-amber bg-amber/15 px-5 py-2 text-[10px] tracking-[0.2em] text-amber transition-colors hover:bg-amber/25 ${FOCUS_RING}`}
              >
                FECHAR
              </button>
            </div>
          </div>
        }
      >
        {inventory ? (
          <InventoryWorkspace
            state={inventory}
            containerState={openContainer}
            defs={defs}
            cellSize={size}
            stashAvailable={false}
            vitals={vitals}
            allowUse
            frameRef={frameRef}
          />
        ) : (
          <div className="flex min-h-[18rem] flex-col items-center justify-center gap-2 border border-dashed border-line px-4 py-12 text-center">
            <p className="text-[10px] tracking-[0.2em] text-muted">
              AGUARDANDO INVENTÁRIO
            </p>
            <p className="max-w-[20rem] text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
              A mochila e o loadout do operador ainda não foram publicados.
            </p>
            {backpackGrid && (
              <p className="text-[8px] tracking-[0.12em] text-muted/70">
                {backpackGrid.width}×{backpackGrid.height} ·{' '}
                {backpackGrid.items.length} ITENS
              </p>
            )}
          </div>
        )}
      </TerminalFrame>
    </div>
  );
}
