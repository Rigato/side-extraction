import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  ITEM_DEFS,
  type GridItem,
  type GridSize,
  type ItemCategory,
} from '../../shared/items';
import type { ContainerUiState } from '../../shared/state';
import { useInventory } from '../hooks/useInventory';
import { containerCommands, useContainer } from '../hooks/useContainer';
import { DragGhost } from '../inventory/DragGhost';
import { InventoryGrid } from '../inventory/InventoryGrid';
import {
  ITEM_CATEGORY_LABEL,
  ITEM_CATEGORY_TONE,
} from '../inventory/ItemCard';
import { WeightBar } from '../inventory/WeightBar';
import {
  DEFAULT_CELL_SIZE,
  findGridItem,
  formatWeightKg,
  gridWeightKg,
  instanceWeightKg,
  itemFootprint,
  resolveItemDef,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';
import { usePointerDrag } from '../inventory/usePointerDrag';

export interface ContainerOverlayProps {
  /** Override para preview com fixtures; sem ele lê `useContainer()`. */
  state?: ContainerUiState | null;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  onClose?: () => void;
  className?: string;
}

interface ContainerDragMeta {
  readonly instanceId: string;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly footprint: GridSize;
  readonly weightLabel: string;
}

function pointInside(element: HTMLElement | null, x: number, y: number): boolean {
  if (!element) {
    return false;
  }

  const rect = element.getBoundingClientRect();
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/**
 * Painel de um container aberto. Lista o conteúdo, permite pegar item/tudo e
 * aceita arrastar um item da grade/lista para a mochila (mesmo `cmd:takeLoot`).
 * O Phaser valida espaço e peso; a UI só emite intenção.
 */
export function ContainerOverlay({
  state: stateOverride,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  onClose,
  className,
}: ContainerOverlayProps) {
  const hookState = useContainer();
  const state = stateOverride === undefined ? hookState : stateOverride;
  const inventory = useInventory();
  const defs = defsOverride ?? ITEM_DEFS;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overBackpack, setOverBackpack] = useState(false);
  const backpackZoneRef = useRef<HTMLDivElement | null>(null);
  const size =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;

  const backpackIsTarget = (x: number, y: number): boolean =>
    pointInside(backpackZoneRef.current, x, y);

  const pointerDrag = usePointerDrag<ContainerDragMeta>({
    onDrop: (session) => {
      setOverBackpack(false);
      if (!state) {
        return;
      }
      if (backpackIsTarget(session.x, session.y)) {
        containerCommands.takeLoot(state.id, session.meta.instanceId);
      }
    },
  });

  useEffect(() => {
    const session = pointerDrag.session;
    if (!session?.active) {
      setOverBackpack(false);
      return;
    }

    setOverBackpack(backpackIsTarget(session.x, session.y));
  }, [pointerDrag.session]);

  if (!state) {
    return null;
  }

  const selected = selectedId ? findGridItem(state.grid, selectedId) : null;
  const isEmpty = state.grid.items.length === 0;
  const totalWeight = gridWeightKg(state.grid, defs);

  const handleClose = () => {
    if (onClose) {
      onClose();
    } else {
      containerCommands.closeContainer();
    }
  };

  const handleTake = (instanceId: string) => {
    containerCommands.takeLoot(state.id, instanceId);
  };

  const beginItemDrag = (
    item: GridItem,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (event.button !== 0) {
      return;
    }

    const def = resolveItemDef(defs, item.instance.defId);
    const footprint = itemFootprint(def);
    const rect = event.currentTarget.getBoundingClientRect();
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
    if (pointerDrag.consumeClickSuppression()) {
      return;
    }
    setSelectedId(item.instance.instanceId);
  };

  const dragSession = pointerDrag.session;
  const dragActive = Boolean(dragSession?.active);

  return (
    <div
      className={`pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-void/85 p-4 md:p-6 ${
        dragActive ? 'select-none' : ''
      } ${className ?? ''}`}
    >
      <section
        className="flex max-h-full w-full max-w-[62rem] flex-col border border-line bg-panel/95 shadow-[0_0_0_1px_rgba(8,10,9,0.7),0_24px_80px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
        aria-label={`Container ${state.title}`}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.26em] text-muted">
              SIDE EXTRACTION // CONTAINER
            </p>
            <h2 className="mt-1 truncate text-sm tracking-[0.16em] text-ink">
              {state.title.toUpperCase()}
            </h2>
            <p className="mt-1 truncate text-[8px] tracking-[0.12em] text-muted/70">
              ID {state.id} · {state.grid.width}×{state.grid.height} ·{' '}
              {state.grid.items.length} ITENS · {formatWeightKg(totalWeight)}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="border border-line px-2 py-1 text-[9px] tracking-[0.18em] text-muted transition-colors hover:border-amber/60 hover:text-amber"
          >
            FECHAR
          </button>
        </header>

        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-4 md:grid-cols-[auto_minmax(0,1fr)]">
          <InventoryGrid
            grid={state.grid}
            defs={defs}
            cellSize={size}
            label="CONTEÚDO"
            hint="CLIQUE SELECIONA · ARRASTE PARA A MOCHILA"
            selectedInstanceId={selectedId}
            draggingInstanceId={dragSession?.meta.instanceId ?? null}
            emptyCellsInteractive={false}
            onSelectItem={handleSelectItem}
            onItemPointerDown={beginItemDrag}
            emptyMessage="CONTAINER VAZIO"
          />

          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-line pb-1.5">
              <p className="text-[10px] tracking-[0.22em] text-muted">ITENS</p>
              <span className="text-[9px] tracking-[0.12em] text-muted">
                {state.grid.items.length} · {formatWeightKg(totalWeight)}
              </span>
            </div>

            {isEmpty ? (
              <div className="mt-3 border border-dashed border-line/80 px-3 py-8 text-center">
                <p className="text-[9px] tracking-[0.18em] text-muted">VAZIO</p>
                <p className="mt-1.5 text-[8px] tracking-[0.08em] text-muted/70">
                  Nada restou neste container.
                </p>
              </div>
            ) : (
              <ul className="mt-2 max-h-[19rem] space-y-1.5 overflow-y-auto pr-1">
                {state.grid.items.map((item) => (
                  <ContainerRow
                    key={item.instance.instanceId}
                    item={item}
                    defs={defs}
                    selected={
                      selected?.instance.instanceId === item.instance.instanceId
                    }
                    dragging={
                      dragActive &&
                      dragSession?.meta.instanceId === item.instance.instanceId
                    }
                    onSelect={() => {
                      if (pointerDrag.consumeClickSuppression()) {
                        return;
                      }
                      setSelectedId(item.instance.instanceId);
                    }}
                    onPointerDown={(event) => beginItemDrag(item, event)}
                    onTake={() => handleTake(item.instance.instanceId)}
                  />
                ))}
              </ul>
            )}

            <div
              ref={backpackZoneRef}
              data-drop-grid="backpack"
              role="region"
              aria-label="Zona para soltar item na mochila"
              className={`mt-3 border-2 border-dashed px-3 py-3 transition-colors ${
                overBackpack
                  ? 'border-cyan bg-cyan/10'
                  : 'border-line bg-void/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p
                  className={`text-[9px] tracking-[0.18em] ${
                    overBackpack ? 'text-cyan' : 'text-muted'
                  }`}
                >
                  {overBackpack ? 'SOLTE PARA PEGAR' : 'MOCHILA // SOLTE AQUI'}
                </p>
                <span className="text-[8px] tracking-[0.12em] text-muted">
                  {inventory ? `${inventory.backpack.items.length} ITENS` : '—'}
                </span>
              </div>
              <p className="mt-1 text-[8px] leading-relaxed tracking-[0.08em] text-muted/75">
                Arraste um item da grade ou da lista para esta área para emitir
                PEGAR. Se não couber, o item permanece no container.
              </p>
            </div>

            <WeightBar className="mt-3" weight={inventory?.weight} />
          </div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <p className="text-[8px] leading-relaxed tracking-[0.12em] text-muted">
            PEGAR ITEM OU PEGAR TUDO · SE A MOCHILA NÃO COUBER, O ITEM FICA AQUI
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => containerCommands.takeAllLoot(state.id)}
              disabled={isEmpty}
              className="border border-olive/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-olive transition-colors hover:border-olive hover:bg-olive/10 disabled:cursor-not-allowed disabled:opacity-35"
            >
              PEGAR TUDO ({state.grid.items.length})
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="border border-amber/50 px-3 py-1.5 text-[9px] tracking-[0.18em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
            >
              FECHAR [E]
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
          kind={overBackpack ? 'move' : 'neutral'}
        />
      )}
    </div>
  );
}

function ContainerRow({
  item,
  defs,
  selected,
  dragging,
  onSelect,
  onPointerDown,
  onTake,
}: {
  item: GridItem;
  defs?: ItemDefLookup;
  selected: boolean;
  dragging: boolean;
  onSelect: () => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onTake: () => void;
}) {
  const def = resolveItemDef(defs, item.instance.defId);
  const name = def?.name ?? item.instance.defId;
  const category = def?.category ?? null;
  const tone = category ? ITEM_CATEGORY_TONE[category] : null;
  const categoryLabel = category ? ITEM_CATEGORY_LABEL[category] : '?';
  const footprint = itemFootprint(def);
  const weight = instanceWeightKg(item.instance, defs);

  return (
    <li
      className={`flex items-center gap-2 border px-2 py-1.5 ${
        selected
          ? 'border-cyan/60 bg-cyan/5'
          : `${tone?.border ?? 'border-line'} ${tone?.background ?? 'bg-void/25'}`
      } ${dragging ? 'opacity-40' : ''}`}
    >
      <button
        type="button"
        onClick={onSelect}
        onPointerDown={onPointerDown}
        className="min-w-0 flex-1 touch-none text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        aria-pressed={selected}
        aria-label={`${name}, ${categoryLabel}, quantidade ${item.instance.quantity}, ${formatWeightKg(
          weight,
        )}`}
      >
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[10px] tracking-[0.04em] text-ink">
            {name}
          </p>
          {item.instance.quantity > 1 && (
            <span className="shrink-0 border border-cyan/50 bg-void/80 px-1 text-[8px] leading-tight text-cyan">
              ×{item.instance.quantity}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[8px] tracking-[0.1em] text-muted">
          <span className={tone?.text ?? 'text-muted'}>{categoryLabel}</span> ·{' '}
          {footprint.w}×{footprint.h} · {formatWeightKg(weight)}
        </p>
      </button>

      <button
        type="button"
        onClick={onTake}
        className="shrink-0 border border-cyan/40 px-2 py-1 text-[8px] tracking-[0.16em] text-cyan transition-colors hover:border-cyan hover:bg-cyan/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-cyan"
        aria-label={`Pegar ${name}`}
      >
        PEGAR
      </button>
    </li>
  );
}
