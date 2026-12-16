import { useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ITEM_DEFS,
  MAX_WEIGHT_RATIO,
  type GridItem,
  type GridSize,
  type InventoryGrid as InventoryGridState,
  type ItemCategory,
} from '../../shared/items';
import type {
  ContainerUiState,
  InventoryUiState,
  WeightBand,
} from '../../shared/state';
import { ItemIcon } from '../components/ItemIcon';
import { SegmentedBar } from '../components/SegmentedBar';
import { TerminalBadge, TerminalFrame } from '../components/TerminalFrame';
import { emitUiClick, emitUiSfx } from '../audio/uiSfx';
import { containerCommands, useContainerView } from '../hooks/useContainer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { DragGhost } from '../inventory/DragGhost';
import { InventoryGrid } from '../inventory/InventoryGrid';
import {
  ITEM_CATEGORY_LABEL,
  ITEM_CATEGORY_TONE,
} from '../inventory/ItemCard';
import {
  findGridItem,
  formatWeightKg,
  gridWeightKg,
  hitTestGrid,
  instanceWeightKg,
  itemFootprint,
  pixelOffsetToCell,
  pointerToCell,
  resolveItemDef,
  type Cell,
  type DropKind,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';
import { usePointerDrag, type DragSession } from '../inventory/usePointerDrag';
import { useResponsiveCellSize } from '../inventory/useResponsiveCellSize';
import {
  BACKPACK_DROP_GRID_ID,
  CONTAINER_DROP_GRID_ID,
  CONTAINER_MOVE_LABEL,
  CONTAINER_ZONE_LABEL,
  containerDirectionFor,
  containerInventoryWeightLimits,
  containerMoveCommand,
  dropPreviewFor,
  dropRejectionMessage,
  parseDropGridId,
  planFastContainerMove,
  resolveContainerDrop,
  targetZoneFor,
  thinWeightView,
  type ContainerDirection,
  type ContainerDropPlan,
  type ContainerZone,
} from './containerViewMath';

export interface ContainerOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useContainerView()`. */
  state?: ContainerUiState | null;
  /** Override da mochila para preview com fixtures. */
  inventory?: InventoryUiState | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  onClose?: () => void;
  className?: string;
}

interface ContainerDragMeta {
  readonly instanceId: string;
  readonly source: ContainerZone;
  readonly defId: string;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly footprint: GridSize;
  readonly weightLabel: string;
}

interface Selection {
  readonly item: GridItem;
  readonly zone: ContainerZone;
}

interface HoverState {
  readonly zone: ContainerZone;
  readonly plan: ContainerDropPlan | null;
  readonly footprint: GridSize;
}

interface Rejection {
  readonly id: number;
  readonly message: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const DETAIL_ACTION = `border border-cyan/60 px-3 py-1.5 text-[10px] tracking-[0.14em] text-cyan transition-colors hover:bg-cyan/10 ${FOCUS_RING}`;

const BAND_TONE: Record<WeightBand, { readonly text: string; readonly tone: 'olive' | 'cyan' | 'amber' | 'rust' }> = {
  light: { text: 'text-olive', tone: 'olive' },
  nominal: { text: 'text-cyan', tone: 'cyan' },
  heavy: { text: 'text-amber', tone: 'amber' },
  overloaded: { text: 'text-rust', tone: 'rust' },
};

/** Grade sob o ponteiro durante um arraste (imune ao pointer capture). */
function findDropZoneAtPoint(
  clientX: number,
  clientY: number,
  containerGrid: InventoryGridState,
  backpackGrid: InventoryGridState | null,
  cellSize: number,
): { zone: ContainerZone; cell: Cell } | null {
  const element = document.elementFromPoint(clientX, clientY);
  const gridElement =
    element instanceof Element
      ? element.closest<HTMLElement>('[data-drop-grid]')
      : null;
  const zone = parseDropGridId(gridElement?.dataset.dropGrid);

  if (!gridElement || !zone) {
    return null;
  }

  const grid = zone === 'container' ? containerGrid : backpackGrid;
  if (!grid) {
    return null;
  }

  const rect = gridElement.getBoundingClientRect();
  const cell = pointerToCell(
    clientX - rect.left,
    clientY - rect.top,
    grid,
    cellSize,
  );

  return cell ? { zone, cell } : null;
}

function ghostKindFor(hover: HoverState | null): DropKind | 'neutral' {
  if (!hover?.plan) {
    return 'neutral';
  }

  if (hover.plan.kind === 'auto') {
    return hover.plan.reason ? 'invalid' : 'move';
  }

  return hover.plan.kind;
}

/** Valor estimado (CR) da grade da caixa. */
function gridValueSer(
  grid: InventoryGridState,
  defs: ItemDefLookup,
): number {
  return grid.items.reduce((total, entry) => {
    const def = resolveItemDef(defs, entry.instance.defId);
    return total + (def?.value ?? 0) * entry.instance.quantity;
  }, 0);
}

/**
 * Overlay de saque (v0.3.2, E6): caixa ⟷ mochila, lado a lado.
 *
 * Chassi `TerminalFrame`, arte HD 3× nas duas grades, valor total em CR no
 * cabeçalho e inspeção compacta. A grade continua sendo a única interface:
 * arrastar move/troca e clique simples seleciona. Toda mutação sai como
 * `cmd:moveContainerItem`; o backend valida espaço, troca atômica e peso.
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const rejectionId = useRef(0);
  /** Suprime o clique de seleção que segue um fast-move (mesmo gesto). */
  const fastMoveAtRef = useRef(0);
  const dialogRef = useFocusTrap<HTMLElement>(true, { initialFocus: 'container' });
  const autoCellSize = useResponsiveCellSize();
  const size =
    cellSize !== undefined && Number.isFinite(cellSize) && cellSize > 0
      ? cellSize
      : autoCellSize;

  const reject = (message: string) => {
    rejectionId.current += 1;
    setRejection({ id: rejectionId.current, message });
    emitUiSfx('ui_denied', 0.5);
  };

  // P5.3: teto pela mochila equipada (8 kg sem mochila) + talento × 1,2,
  // descontando o equipamento vestido e a grade do cinto — espelho do backend.
  const weightLimits = containerInventoryWeightLimits(inventory, defs);
  const transferMaxWeightKg = weightLimits.maxCarryLimitKg;

  const planDrop = (
    direction: ContainerDirection,
    instanceId: string,
    pointerCell: Cell | null,
    grabOffset: Cell,
  ): ContainerDropPlan | null => {
    if (!state || !inventory) {
      return null;
    }

    return resolveContainerDrop({
      direction,
      instanceId,
      container: state.grid,
      backpack: inventory.backpack,
      pointerCell,
      grabOffset,
      // O backend valida grade da mochila + grade do cinto + equipamento
      // vestido contra o teto; `weight.kg` é só para a barra do rodapé.
      backpackWeightKg: gridWeightKg(inventory.backpack, defs),
      beltWeightKg: weightLimits.beltWeightKg,
      equippedWeightKg: weightLimits.equippedWeightKg,
      backpackMaxWeightKg: transferMaxWeightKg,
      defs,
    });
  };

  /** WP4.6: consome o clique de seleção gerado pelo mesmo gesto do fast-move. */
  const consumeFastMoveClick = (): boolean => {
    const elapsed = Date.now() - fastMoveAtRef.current;
    if (elapsed >= 0 && elapsed < 400) {
      fastMoveAtRef.current = 0;
      return true;
    }
    return false;
  };

  /**
   * WP4.6: `Ctrl/Cmd + Clique` move a pilha inteira na direção natural da
   * grade (Caixa → Mochila ou Mochila → Caixa). O comando vai SEM coordenadas:
   * o backend consolida pilhas empilháveis primeiro e usa `autoPlace` para o
   * restante, revalidando espaço/peso com toast próprio em caso de falha.
   */
  const handleFastMove = (source: ContainerZone, instanceId: string) => {
    if (!state || !inventory) {
      reject('Mochila indisponível: aguardando o inventário.');
      return;
    }

    const direction = containerDirectionFor(source);
    const plan = planFastContainerMove({
      direction,
      instanceId,
      container: state.grid,
      backpack: inventory.backpack,
      backpackWeightKg: gridWeightKg(inventory.backpack, defs),
      beltWeightKg: weightLimits.beltWeightKg,
      equippedWeightKg: weightLimits.equippedWeightKg,
      backpackMaxWeightKg: transferMaxWeightKg,
      defs,
    });

    if (plan.kind === 'invalid' || (plan.kind === 'auto' && plan.reason)) {
      reject(dropRejectionMessage(plan.reason, transferMaxWeightKg));
      return;
    }

    fastMoveAtRef.current = Date.now();
    setSelectedId(instanceId);
    containerCommands.moveContainerItem(direction, instanceId);
    emitUiSfx('ui_drop', 0.72);
  };

  const handleDrop = (session: DragSession<ContainerDragMeta>) => {
    setHover(null);

    if (!state) {
      return;
    }

    const direction = containerDirectionFor(session.meta.source);
    const zone = findDropZoneAtPoint(
      session.x,
      session.y,
      state.grid,
      inventory?.backpack ?? null,
      size,
    );

    // Soltou de volta na grade de origem: desiste da transferência.
    if (zone && zone.zone === session.meta.source) {
      return;
    }

    if (!inventory) {
      reject('Mochila indisponível: aguardando o inventário.');
      return;
    }

    const pointerCell = zone?.cell ?? null;
    const grabOffset = pointerCell
      ? pixelOffsetToCell(session.grabOffsetX, session.grabOffsetY, size)
      : { x: 0, y: 0 };
    const plan = planDrop(
      direction,
      session.meta.instanceId,
      pointerCell,
      grabOffset,
    );

    if (!plan) {
      return;
    }

    if (plan.kind === 'invalid') {
      reject(dropRejectionMessage(plan.reason, transferMaxWeightKg));
      return;
    }

    setSelectedId(session.meta.instanceId);
    const command = containerMoveCommand(
      direction,
      session.meta.instanceId,
      plan,
    );
    containerCommands.moveContainerItem(
      command.direction,
      command.instanceId,
      command.x,
      command.y,
    );
    emitUiSfx('ui_drop', 0.72);
  };

  const pointerDrag = usePointerDrag<ContainerDragMeta>({
    onDrop: handleDrop,
  });

  useEffect(() => {
    const session = pointerDrag.session;

    if (!state || !session?.active) {
      setHover(null);
      return;
    }

    const direction = containerDirectionFor(session.meta.source);
    const zone = findDropZoneAtPoint(
      session.x,
      session.y,
      state.grid,
      inventory?.backpack ?? null,
      size,
    );

    if (zone && zone.zone === session.meta.source) {
      setHover({
        zone: zone.zone,
        plan: null,
        footprint: session.meta.footprint,
      });
      return;
    }

    const pointerCell = zone?.cell ?? null;
    const grabOffset = pointerCell
      ? pixelOffsetToCell(session.grabOffsetX, session.grabOffsetY, size)
      : { x: 0, y: 0 };
    const plan = planDrop(
      direction,
      session.meta.instanceId,
      pointerCell,
      grabOffset,
    );

    setHover({
      zone: zone?.zone ?? targetZoneFor(direction),
      plan,
      footprint: session.meta.footprint,
    });
    // `planDrop` é derivado de state/inventory/defs; as identidades bastam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defs, inventory, pointerDrag.session, size, state]);

  useEffect(() => {
    if (!rejection) {
      return;
    }

    const timer = window.setTimeout(() => setRejection(null), 2800);
    return () => window.clearTimeout(timer);
  }, [rejection]);

  if (!state) {
    return null;
  }

  const openContainer = state;
  const backpackGrid = inventory?.backpack ?? null;
  const selection: Selection | null = selectedId
    ? (() => {
        const inContainer = findGridItem(openContainer.grid, selectedId);
        if (inContainer) {
          return { item: inContainer, zone: 'container' };
        }

        const inBackpack = backpackGrid
          ? findGridItem(backpackGrid, selectedId)
          : null;
        return inBackpack ? { item: inBackpack, zone: 'backpack' } : null;
      })()
    : null;
  const selectionDef = selection
    ? resolveItemDef(defs, selection.item.instance.defId)
    : null;
  const selectionDirection: ContainerDirection | null = selection
    ? containerDirectionFor(selection.zone)
    : null;
  const selectionWeight = selection
    ? instanceWeightKg(selection.item.instance, defs)
    : 0;
  const selectionFootprint = itemFootprint(selectionDef);
  const weightView = thinWeightView(inventory?.weight);
  const weightTone = BAND_TONE[weightView.band];
  const boxValue = gridValueSer(openContainer.grid, defs);

  const handleClose = () => {
    emitUiClick(0.6);
    if (onClose) {
      onClose();
      return;
    }
    containerCommands.closeContainer();
  };

  const beginItemDrag = (
    item: GridItem,
    source: ContainerZone,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (event.button !== 0) {
      return;
    }

    // WP4.6: Ctrl/Cmd não inicia arraste — é fast-move imediato.
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      handleFastMove(source, item.instance.instanceId);
      return;
    }

    const def = resolveItemDef(defs, item.instance.defId);
    const footprint = itemFootprint(def);
    const rect = event.currentTarget.getBoundingClientRect();
    emitUiSfx('ui_drag', 0.5);
    const grabX = Math.min(
      footprint.w * size,
      Math.max(0, event.clientX - rect.left),
    );
    const grabY = Math.min(
      footprint.h * size,
      Math.max(0, event.clientY - rect.top),
    );

    pointerDrag.beginDrag(
      event,
      {
        instanceId: item.instance.instanceId,
        source,
        defId: def?.id ?? item.instance.defId,
        name: def?.name ?? item.instance.defId,
        category: def?.category ?? null,
        quantity: item.instance.quantity,
        footprint,
        weightLabel: formatWeightKg(instanceWeightKg(item.instance, defs)),
      },
      { x: grabX, y: grabY },
    );
  };

  const handleSelectItem = (item: GridItem) => {
    if (pointerDrag.consumeClickSuppression() || consumeFastMoveClick()) {
      return;
    }
    emitUiClick(0.55);
    setSelectedId(item.instance.instanceId);
  };

  /** WP2/P5.5: clicar em célula vazia apenas limpa a seleção — nunca move. */
  const handleEmptyCellClick = () => {
    if (pointerDrag.consumeClickSuppression() || consumeFastMoveClick()) {
      return;
    }
    setSelectedId(null);
  };

  const moveSelection = () => {
    if (!selection || !selectionDirection) {
      return;
    }

    // Alternativa ao arraste: sem coordenadas, o backend encaixa no 1º espaço.
    containerCommands.moveContainerItem(
      selectionDirection,
      selection.item.instance.instanceId,
    );
    emitUiSfx('ui_drop', 0.7);
  };

  /**
   * Enter numa célula focada: o primeiro Enter seleciona o item; com o item já
   * selecionado, Enter executa a ação do mini-painel (mover para a outra
   * grade). Botões do painel seguem o comportamento nativo.
   */
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    const target = event.target;
    if (!(target instanceof HTMLElement) || target.dataset.cellIndex === undefined) {
      return;
    }

    if (!selection) {
      return;
    }

    const gridElement = target.closest<HTMLElement>('[data-drop-grid]');
    const zone = parseDropGridId(gridElement?.dataset.dropGrid);
    if (!zone) {
      return;
    }

    const grid = zone === 'container' ? openContainer.grid : backpackGrid;
    if (!grid) {
      return;
    }

    const index = Number(target.dataset.cellIndex);
    if (!Number.isInteger(index) || index < 0) {
      return;
    }

    const cell = { x: index % grid.width, y: Math.floor(index / grid.width) };
    const hit = hitTestGrid(grid.items, defs, cell.x, cell.y);

    if (!hit || hit.instance.instanceId !== selection.item.instance.instanceId) {
      return;
    }

    event.preventDefault();
    moveSelection();
  };

  const dragSession = pointerDrag.session;
  const dragActive = Boolean(dragSession?.active);
  const ghostKind = ghostKindFor(hover);

  const previewFor = (zone: ContainerZone) =>
    hover && hover.zone === zone
      ? dropPreviewFor(hover.plan, hover.footprint)
      : null;

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-2 md:p-3 ${
        dragActive ? 'select-none' : ''
      } ${className ?? ''}`}
    >
      <TerminalFrame
        frameRef={dialogRef}
        role="dialog"
        ariaModal
        ariaLabel={`Caixa ${openContainer.title}`}
        accent="amber"
        eyebrow="SIDE EXTRACTION // SAQUE"
        title={openContainer.title.toUpperCase()}
        subtitle={`CAIXA ${openContainer.grid.width}×${openContainer.grid.height} · TRANSFIRA PARA A MOCHILA`}
        badges={
          <>
            <TerminalBadge>
              {openContainer.grid.width}×{openContainer.grid.height}
            </TerminalBadge>
            <TerminalBadge tone="ink">
              {openContainer.grid.items.length} NA CAIXA
            </TerminalBadge>
            <TerminalBadge tone="amber">{Math.round(boxValue)} CR</TerminalBadge>
            {backpackGrid && (
              <TerminalBadge tone="cyan">
                {backpackGrid.items.length} NA MOCHILA
              </TerminalBadge>
            )}
          </>
        }
        className="h-auto max-h-[92dvh] w-fit max-w-[min(95vw,76rem)]"
        bodyClassName="p-3"
        onKeyDown={handleKeyDown}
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
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-center md:gap-5">
          <InventoryGrid
            grid={openContainer.grid}
            defs={defs}
            cellSize={size}
            label="CAIXA"
            hint={`ARRASTE OU CTRL+CLIQUE PARA A MOCHILA · LIMITE ${transferMaxWeightKg} KG`}
            selectedInstanceId={selectedId}
            draggingInstanceId={
              dragSession?.meta.source === 'container'
                ? dragSession.meta.instanceId
                : null
            }
            dropGridId={CONTAINER_DROP_GRID_ID}
            preview={previewFor('container')}
            emptyCellsInteractive
            onSelectItem={handleSelectItem}
            onCellClick={handleEmptyCellClick}
            onItemPointerDown={(item, event) =>
              beginItemDrag(item, 'container', event)
            }
            emptyMessage="CAIXA VAZIA"
          />

          <div
            aria-hidden
            className="hidden shrink-0 flex-col items-center justify-center gap-2 self-stretch md:flex"
          >
            <span className="w-px flex-1 bg-line/70" />
            <span className="text-[10px] tracking-[0.2em] text-muted">⟷</span>
            <span className="w-px flex-1 bg-line/70" />
          </div>

          {backpackGrid ? (
            <InventoryGrid
              grid={backpackGrid}
              defs={defs}
              cellSize={size}
              label="MOCHILA"
              hint="ARRASTE OU CTRL+CLIQUE PARA A CAIXA · SOLTE EM CÉLULA OCUPADA PARA TROCAR"
              selectedInstanceId={selectedId}
              draggingInstanceId={
                dragSession?.meta.source === 'backpack'
                  ? dragSession.meta.instanceId
                  : null
              }
              dropGridId={BACKPACK_DROP_GRID_ID}
              preview={previewFor('backpack')}
              emptyCellsInteractive
              onSelectItem={handleSelectItem}
              onCellClick={handleEmptyCellClick}
              onItemPointerDown={(item, event) =>
                beginItemDrag(item, 'backpack', event)
              }
              emptyMessage="MOCHILA VAZIA"
            />
          ) : (
            <section className="min-w-0" aria-disabled="true">
              <div className="mb-2">
                <p className="text-[10px] tracking-[0.22em] text-muted">MOCHILA</p>
                <p className="mt-0.5 text-[9px] tracking-[0.12em] text-muted/85">
                  AGUARDANDO INVENTÁRIO
                </p>
              </div>
              <div className="flex h-[12rem] w-[15rem] items-center justify-center border border-dashed border-line bg-void/40 px-4 text-center">
                <p className="text-[9px] tracking-[0.16em] text-muted">
                  MOCHILA INDISPONÍVEL
                </p>
              </div>
            </section>
          )}
        </div>

        <section
          className="mt-4 flex min-h-[9.5rem] flex-col border border-line/80 bg-panel-2/50 p-3"
          role="region"
          aria-label="Detalhes do item selecionado"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line pb-1.5">
            <p className="text-[9px] tracking-[0.22em] text-muted">
              ITEM // DETALHES
            </p>
            <span className="shrink-0 text-[9px] tracking-[0.14em] text-muted">
              {selection
                ? `${CONTAINER_ZONE_LABEL[selection.zone]} · ${
                    selectionDef ? ITEM_CATEGORY_LABEL[selectionDef.category] : '?'
                  }`
                : 'SEM SELEÇÃO'}
            </span>
          </div>

          {selection && selectionDirection ? (
            <div className="mt-2 flex min-h-0 flex-1 items-center gap-3">
              <div
                className={`tac-grid relative flex h-16 w-16 shrink-0 items-center justify-center border ${
                  selectionDef
                    ? ITEM_CATEGORY_TONE[selectionDef.category].border
                    : 'border-line'
                }`}
              >
                <ItemIcon defId={selection.item.instance.defId} size={54} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 truncate text-[12px] tracking-[0.06em] text-ink">
                    {selectionDef?.name ?? selection.item.instance.defId}
                  </p>
                  <span className="shrink-0 text-[9px] tabular-nums tracking-[0.1em] text-muted">
                    ×{selection.item.instance.quantity}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[9px] tracking-[0.08em] text-muted/85">
                  {selectionFootprint.w}×{selectionFootprint.h} ·{' '}
                  {formatWeightKg(selectionWeight)} ·{' '}
                  {((selectionDef?.value ?? 0) * selection.item.instance.quantity).toFixed(0)} CR
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={moveSelection}
                    className={DETAIL_ACTION}
                  >
                    {CONTAINER_MOVE_LABEL[selectionDirection]}
                  </button>
                  <span className="text-[8px] tracking-[0.08em] text-muted/75">
                    ENTER NA CÉLULA TAMBÉM MOVE
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex min-h-0 flex-1 items-center justify-center border border-dashed border-line/70">
              <p className="text-[9px] tracking-[0.14em] text-muted">
                CLIQUE NA GRADE PARA INSPECIONAR E MOVER
              </p>
            </div>
          )}
        </section>

        <p
          role="alert"
          className="mt-2 min-h-[1rem] text-[9px] tracking-[0.12em] text-rust"
        >
          {rejection ? `✕ ${rejection.message}` : ''}
        </p>
      </TerminalFrame>

      {dragActive && dragSession && (
        <DragGhost
          clientX={dragSession.x}
          clientY={dragSession.y}
          grabOffsetX={dragSession.grabOffsetX}
          grabOffsetY={dragSession.grabOffsetY}
          width={dragSession.meta.footprint.w * size}
          height={dragSession.meta.footprint.h * size}
          name={dragSession.meta.name}
          defId={dragSession.meta.defId}
          category={dragSession.meta.category}
          quantity={dragSession.meta.quantity}
          weightLabel={dragSession.meta.weightLabel}
          footprintLabel={`${dragSession.meta.footprint.w}×${dragSession.meta.footprint.h}`}
          kind={ghostKind}
        />
      )}
    </div>
  );
}
