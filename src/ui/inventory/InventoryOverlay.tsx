import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ITEM_DEFS,
  type ContainerId,
  type GridItem,
  type GridSize,
  type InventoryGrid as InventoryGridState,
  type ItemCategory,
} from '../../shared/items';
import type { InventoryUiState } from '../../shared/state';
import { inventoryCommands, useInventory } from '../hooks/useInventory';
import { DragGhost } from './DragGhost';
import { InventoryGrid, type CellPreview } from './InventoryGrid';
import { ItemDetails } from './ItemDetails';
import { LoadoutPanel } from './LoadoutPanel';
import { WeightBar } from './WeightBar';
import {
  DEFAULT_CELL_SIZE,
  activeLoadoutWeapon,
  canPlaceInstance,
  clampItemCell,
  findEquippedSlotIndex,
  findGridItem,
  formatWeightKg,
  instanceWeightKg,
  isSameCell,
  itemFootprint,
  modSlotForDef,
  pixelOffsetToCell,
  planSwapMoves,
  pointerToCell,
  probeDrop,
  resolveItemDef,
  type Cell,
  type DropProbeResult,
  type ItemDefLookup,
} from './inventoryViewMath';
import {
  usePointerDrag,
  type DragSession,
} from './usePointerDrag';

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

interface InventoryDragMeta {
  readonly instanceId: string;
  readonly source: ContainerId;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly footprint: GridSize;
  readonly weightLabel: string;
}

interface DropTarget {
  readonly container: ContainerId;
  readonly probe: DropProbeResult;
}

interface Rejection {
  readonly id: number;
  readonly message: string;
}

function gridFor(state: InventoryUiState, container: ContainerId): InventoryGridState {
  return container === 'stash' ? state.stash : state.backpack;
}

function containerLabel(container: ContainerId): string {
  return container === 'stash' ? 'STASH' : 'MOCHILA';
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

/** Grade sob o ponteiro (via `elementFromPoint`, imune ao pointer capture). */
function findGridAtPoint(
  clientX: number,
  clientY: number,
  state: InventoryUiState,
  cellSize: number,
): { container: ContainerId; cell: Cell } | null {
  const element = document.elementFromPoint(clientX, clientY);
  const gridElement =
    element instanceof Element
      ? element.closest<HTMLElement>('[data-drop-grid]')
      : null;
  const container = gridElement?.dataset.dropGrid;

  if (!gridElement || (container !== 'stash' && container !== 'backpack')) {
    return null;
  }

  const rect = gridElement.getBoundingClientRect();
  const grid = gridFor(state, container);
  const cell = pointerToCell(
    clientX - rect.left,
    clientY - rect.top,
    grid,
    cellSize,
  );

  return cell ? { container, cell } : null;
}

/**
 * Overlay de inventário (stash + mochila + loadout de duas armas + detalhes).
 *
 * O componente é somente apresentação: toda mutação sai como `cmd:*` no
 * GameBus e só aparece quando o Phaser publica um `inventory:state`. O arraste
 * usa Pointer Events nativos e a matemática pura de `inventoryViewMath`.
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
  const defs = defsOverride ?? ITEM_DEFS;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const rejectionId = useRef(0);
  const size =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
  /** v0.3.1: sem stash na incursão; o ausente/legado cai no comportamento antigo. */
  const stashAvailable = state?.stashAvailable ?? true;

  const reject = (message: string) => {
    rejectionId.current += 1;
    setRejection({ id: rejectionId.current, message });
  };

  const handleDrop = (session: DragSession<InventoryDragMeta>) => {
    setDropTarget(null);

    if (!state) {
      return;
    }

    const target = findGridAtPoint(session.x, session.y, state, size);
    if (!target) {
      return;
    }

    // Defesa extra: a grade da stash não é renderizada na incursão, mas um
    // arraste iniciado antes do travamento não pode completar o movimento.
    if (
      !stashAvailable &&
      (session.meta.source === 'stash' || target.container === 'stash')
    ) {
      reject('Stash indisponível durante a incursão.');
      return;
    }

    const sourceGrid = gridFor(state, session.meta.source);
    const targetGrid = gridFor(state, target.container);
    const sourceItem = findGridItem(sourceGrid, session.meta.instanceId);
    if (!sourceItem) {
      return;
    }

    const grabOffset = pixelOffsetToCell(
      session.grabOffsetX,
      session.grabOffsetY,
      size,
    );
    const probe = probeDrop({
      sourceGrid,
      targetGrid,
      defs,
      instance: sourceItem.instance,
      pointerCell: target.cell,
      grabOffset,
    });

    if (probe.kind === 'invalid') {
      reject('O item não cabe nessa posição.');
      return;
    }

    setSelectedId(sourceItem.instance.instanceId);

    if (probe.kind === 'move') {
      if (
        session.meta.source === target.container &&
        isSameCell(probe.cell, { x: sourceItem.x, y: sourceItem.y })
      ) {
        return;
      }

      inventoryCommands.moveItem(
        session.meta.source,
        target.container,
        sourceItem.instance.instanceId,
        probe.cell.x,
        probe.cell.y,
      );
      return;
    }

    if (!probe.targetInstanceId) {
      reject('Não há item para trocar nessa célula.');
      return;
    }

    const plan = planSwapMoves(
      sourceGrid,
      sourceItem.instance.instanceId,
      targetGrid,
      probe.targetInstanceId,
      defs,
    );

    if (!plan) {
      reject('Os dois itens não cabem trocados.');
      return;
    }

    for (const move of plan.moves) {
      const from = move.from === 'source' ? session.meta.source : target.container;
      const to = move.to === 'source' ? session.meta.source : target.container;
      inventoryCommands.moveItem(
        from,
        to,
        move.instanceId,
        move.cell.x,
        move.cell.y,
      );
    }
  };

  const pointerDrag = usePointerDrag<InventoryDragMeta>({
    onDrop: handleDrop,
  });

  useEffect(() => {
    if (!rejection) {
      return;
    }

    const timer = window.setTimeout(() => setRejection(null), 2800);
    return () => window.clearTimeout(timer);
  }, [rejection]);

  // Travar a stash esconde o RESET SAVE; desarma uma confirmação pendente.
  useEffect(() => {
    if (!stashAvailable) {
      setConfirmReset(false);
    }
  }, [stashAvailable]);

  useEffect(() => {
    const session = pointerDrag.session;
    if (!state || !session || !session.active) {
      setDropTarget(null);
      return;
    }

    const target = findGridAtPoint(session.x, session.y, state, size);
    if (!target) {
      setDropTarget(null);
      return;
    }

    const sourceGrid = gridFor(state, session.meta.source);
    const targetGrid = gridFor(state, target.container);
    const sourceItem = findGridItem(sourceGrid, session.meta.instanceId);
    if (!sourceItem) {
      setDropTarget(null);
      return;
    }

    const probe = probeDrop({
      sourceGrid,
      targetGrid,
      defs,
      instance: sourceItem.instance,
      pointerCell: target.cell,
      grabOffset: pixelOffsetToCell(
        session.grabOffsetX,
        session.grabOffsetY,
        size,
      ),
    });

    setDropTarget({ container: target.container, probe });
  }, [defs, pointerDrag.session, size, state]);

  if (!state) {
    return null;
  }

  let selection: Selection | null = null;
  if (selectedId) {
    const inBackpack = findGridItem(state.backpack, selectedId);
    if (inBackpack) {
      selection = { item: inBackpack, container: 'backpack' };
    } else if (stashAvailable) {
      const inStash = findGridItem(state.stash, selectedId);
      if (inStash) {
        selection = { item: inStash, container: 'stash' };
      }
    }
  }

  const selectedDef = selection
    ? resolveItemDef(defs, selection.item.instance.defId)
    : null;
  const activeWeapon = activeLoadoutWeapon(state.loadout);
  const selectedSlot = selection
    ? findEquippedSlotIndex(state.loadout, selection.item.instance.instanceId)
    : null;
  const selectedEquipped = selectedSlot !== null;
  const selectedMod =
    selectedDef?.category === 'mod'
      ? (selection?.item.instance ?? null)
      : null;

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      inventoryCommands.closeUi();
    }
  };

  const handleSelectItem = (item: GridItem) => {
    if (pointerDrag.consumeClickSuppression()) {
      return;
    }
    setSelectedId(item.instance.instanceId);
  };

  /** Duplo clique em mod: acopla direto no socket declarado em MOD_DEFS. */
  const handleItemDoubleClick = (item: GridItem) => {
    const def = resolveItemDef(defs, item.instance.defId);
    if (def?.category !== 'mod') {
      return;
    }

    const slot = modSlotForDef(item.instance.defId);
    if (!slot) {
      reject(`Mod sem slot conhecido: ${def.name}.`);
      return;
    }

    if (!activeWeapon) {
      reject('Equipe uma arma antes de acoplar mods.');
      return;
    }

    setSelectedId(item.instance.instanceId);
    inventoryCommands.attachMod(item.instance.instanceId, slot);
  };

  const handleItemPointerDown = (
    item: GridItem,
    source: ContainerId,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (event.button !== 0) {
      return;
    }

    const def = resolveItemDef(defs, item.instance.defId);
    const footprint = itemFootprint(def);
    const rect = event.currentTarget.getBoundingClientRect();

    pointerDrag.beginDrag(
      event,
      {
        instanceId: item.instance.instanceId,
        source,
        name: def?.name ?? item.instance.defId,
        category: def?.category ?? null,
        quantity: item.instance.quantity,
        footprint,
        weightLabel: formatWeightKg(instanceWeightKg(item.instance, defs)),
      },
      {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      },
    );
  };

  const handleMoveTo = (to: ContainerId) => {
    if (!selection) {
      return;
    }
    if (
      !stashAvailable &&
      (selection.container === 'stash' || to === 'stash')
    ) {
      reject('Stash indisponível durante a incursão.');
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
    if (
      !stashAvailable &&
      (selection.container === 'stash' || target === 'stash')
    ) {
      reject('Stash indisponível durante a incursão.');
      return;
    }

    const targetGrid = gridFor(state, target);
    const footprint = itemFootprint(selectedDef);
    const clamped = clampItemCell(
      cell.x,
      cell.y,
      footprint.w,
      footprint.h,
      targetGrid.width,
      targetGrid.height,
    );

    if (
      !canPlaceInstance(
        targetGrid,
        selection.item.instance,
        defs,
        clamped.x,
        clamped.y,
        selection.item.instance.instanceId,
      )
    ) {
      reject(`Não cabe em ${containerLabel(target)} nessa posição.`);
      return;
    }

    if (
      selection.container === target &&
      isSameCell(clamped, { x: selection.item.x, y: selection.item.y })
    ) {
      return;
    }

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

  const dragSession = pointerDrag.session;
  const dragActive = Boolean(dragSession?.active);
  const ghostKind = dropTarget?.probe.kind ?? 'neutral';

  const previewFor = (container: ContainerId): CellPreview | null => {
    if (!dropTarget || dropTarget.container !== container) {
      return null;
    }

    return {
      cell: dropTarget.probe.cell,
      footprint: dropTarget.probe.footprint,
      kind: dropTarget.probe.kind,
    };
  };

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-4 md:p-6 ${
        dragActive ? 'select-none' : ''
      } ${className ?? ''}`}
    >
      <section
        className="flex max-h-full w-full max-w-[78rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.7),0_24px_80px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
        aria-label="Inventário"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <p className="text-[10px] tracking-[0.26em] text-muted">
              {stashAvailable
                ? 'SIDE EXTRACTION // INVENTORY'
                : 'SIDE EXTRACTION // INCURSÃO'}
            </p>
            <h2 className="mt-1 text-sm tracking-[0.18em] text-ink">
              {stashAvailable ? 'STASH E LOADOUT' : 'MOCHILA // INCURSÃO'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-line px-2 py-1 text-[9px] tracking-[0.14em] text-muted">
              REV {state.revision.toString().padStart(3, '0')}
            </span>
            {!stashAvailable && (
              <span
                className="border border-rust/50 px-2 py-1 text-[9px] tracking-[0.14em] text-rust"
                title="A stash fica no abrigo. Durante a incursão só a mochila e o loadout estão acessíveis."
              >
                STASH BLOQUEADA
              </span>
            )}
            <span
              className={`max-w-[14rem] truncate border px-2 py-1 text-[9px] tracking-[0.14em] ${
                activeWeapon
                  ? 'border-amber/45 text-amber'
                  : 'border-line text-muted'
              }`}
              title={
                activeWeapon
                  ? (resolveItemDef(defs, activeWeapon.defId)?.name ??
                    activeWeapon.defId)
                  : undefined
              }
            >
              SLOT {state.loadout.activeIndex + 1} ·{' '}
              {activeWeapon
                ? (resolveItemDef(defs, activeWeapon.defId)?.name ??
                  activeWeapon.defId)
                : 'VAZIO'}
            </span>
            <span className="border border-cyan/40 px-2 py-1 text-[9px] tracking-[0.14em] text-cyan">
              {state.backpack.items.length} NA MOCHILA
            </span>
            <button
              type="button"
              onClick={handleClose}
              className={`border border-line px-2 py-1 text-[9px] tracking-[0.18em] text-muted transition-colors hover:border-amber/60 hover:text-amber ${FOCUS_RING}`}
            >
              FECHAR
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="grid content-start gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
              {stashAvailable ? (
                <InventoryGrid
                  grid={state.stash}
                  defs={defs}
                  cellSize={size}
                  label="STASH"
                  hint="PERSISTENTE · ARRASTE OU CLIQUE"
                  selectedInstanceId={selectedId}
                  draggingInstanceId={
                    dragSession?.meta.source === 'stash'
                      ? dragSession.meta.instanceId
                      : null
                  }
                  dropGridId="stash"
                  preview={previewFor('stash')}
                  onSelectItem={handleSelectItem}
                  onItemDoubleClick={handleItemDoubleClick}
                  onItemPointerDown={(item, event) =>
                    handleItemPointerDown(item, 'stash', event)
                  }
                  onCellClick={(cell) => handleCellClick('stash', cell)}
                  emptyMessage="STASH VAZIA"
                />
              ) : (
                // v0.3.1: sem stash na incursão. O placeholder ocupa o lugar da
                // grade para manter o layout; não tem `data-drop-grid`, então é
                // zona morta para arraste.
                <section
                  className="min-w-0"
                  aria-disabled="true"
                  aria-label="Stash indisponível durante a incursão"
                >
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[10px] tracking-[0.22em] text-muted">
                        STASH
                      </p>
                      <p className="mt-0.5 truncate text-[9px] tracking-[0.12em] text-muted/85">
                        FORA DE ALCANCE
                      </p>
                    </div>
                    <div className="shrink-0 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
                      <p>
                        {state.stash.width}×{state.stash.height} · BLOQUEADA
                      </p>
                    </div>
                  </div>
                  <div className="flex min-h-[12rem] flex-col items-center justify-center gap-2 border border-dashed border-line bg-void/40 px-4 py-10 text-center">
                    <p className="text-[10px] tracking-[0.22em] text-rust">
                      STASH INDISPONÍVEL NA INCURSÃO
                    </p>
                    <p className="max-w-[22rem] text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
                      A stash fica no abrigo. Extraia para reorganizar o
                      inventário — aqui só a mochila e o loadout viajam com
                      você.
                    </p>
                  </div>
                </section>
              )}

              <InventoryGrid
                grid={state.backpack}
                defs={defs}
                cellSize={size}
                label="MOCHILA"
                hint={`${formatWeightKg(state.weight.kg)} / ${state.weight.maxKg.toFixed(
                  0,
                )} KG · PERDIDA NA MORTE`}
                selectedInstanceId={selectedId}
                draggingInstanceId={
                  dragSession?.meta.source === 'backpack'
                    ? dragSession.meta.instanceId
                    : null
                }
                dropGridId="backpack"
                preview={previewFor('backpack')}
                onSelectItem={handleSelectItem}
                onItemDoubleClick={handleItemDoubleClick}
                onItemPointerDown={(item, event) =>
                  handleItemPointerDown(item, 'backpack', event)
                }
                onCellClick={(cell) => handleCellClick('backpack', cell)}
                emptyMessage="MOCHILA VAZIA"
              />
            </div>

            <aside className="space-y-3">
              <WeightBar weight={state.weight} />

              <LoadoutPanel
                loadout={state.loadout}
                defs={defs}
                selectedMod={selectedMod}
                onActivateSlot={(index) => inventoryCommands.switchWeapon(index)}
                onUnequip={(index) => inventoryCommands.unequipWeapon(index)}
                onAttachMod={(slot) => {
                  if (selectedMod) {
                    inventoryCommands.attachMod(
                      selectedMod.instanceId,
                      slot,
                    );
                  }
                }}
                onDetachMod={(slot) => inventoryCommands.detachMod(slot)}
              />

              <ItemDetails
                item={selection?.item ?? null}
                def={selectedDef}
                container={selection?.container ?? null}
                defs={defs}
                equippedWeapon={activeWeapon}
                equipped={selectedEquipped}
                equippedSlot={selectedSlot}
                activeWeaponSlot={state.loadout.activeIndex}
                onMove={stashAvailable ? handleMoveTo : undefined}
                onEquip={(slot) => {
                  if (selection) {
                    inventoryCommands.equipWeapon(
                      selection.item.instance.instanceId,
                      slot ?? state.loadout.activeIndex,
                    );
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
                onUnequip={() =>
                  inventoryCommands.unequipWeapon(
                    selectedSlot ?? state.loadout.activeIndex,
                  )
                }
              />
            </aside>
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <div className="min-w-0">
            <p className="text-[9px] leading-relaxed tracking-[0.12em] text-muted">
              {stashAvailable
                ? 'ARRASTE PARA MOVER · SOLTE EM CÉLULA OCUPADA PARA TROCAR · CLIQUE NO ITEM E NA CÉLULA COMO ALTERNATIVA'
                : 'ARRASTE PARA ORGANIZAR A MOCHILA · CLIQUE NO ITEM E NA CÉLULA COMO ALTERNATIVA'}
            </p>
            <p className="mt-0.5 text-[9px] leading-relaxed tracking-[0.12em] text-muted/85">
              {stashAvailable
                ? 'DUPLO CLIQUE EM MOD ACOPLA NA ARMA ATIVA'
                : 'STASH FORA DE ALCANCE · DUPLO CLIQUE EM MOD ACOPLA NA ARMA ATIVA'}
            </p>
            {rejection && (
              <p
                role="alert"
                className="mt-1 text-[10px] tracking-[0.12em] text-rust"
              >
                ✕ {rejection.message}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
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

      {dragActive && dragSession && (
        <DragGhost
          clientX={dragSession.x}
          clientY={dragSession.y}
          grabOffsetX={dragSession.grabOffsetX}
          grabOffsetY={dragSession.grabOffsetY}
          width={dragSession.meta.footprint.w * size}
          height={dragSession.meta.footprint.h * size}
          name={dragSession.meta.name}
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
