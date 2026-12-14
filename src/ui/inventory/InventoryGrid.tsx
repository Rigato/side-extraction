import { useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ITEM_DEFS,
  type GridItem,
  type GridSize,
  type InventoryGrid as InventoryGridState,
} from '../../shared/items';
import {
  DEFAULT_CELL_SIZE,
  formatWeightKg,
  gridPixelSize,
  gridUsedCells,
  gridWeightKg,
  hitTestGrid,
  instanceWeightKg,
  isCellInside,
  itemBounds,
  itemFootprint,
  resolveItemDef,
  type Cell,
  type DropKind,
  type ItemDefLookup,
} from './inventoryViewMath';
import { ItemCard } from './ItemCard';

export interface CellPreview {
  readonly cell: Cell;
  readonly footprint: GridSize;
  readonly kind: DropKind;
}

export interface InventoryGridProps {
  grid: InventoryGridState;
  defs?: ItemDefLookup;
  cellSize?: number;
  label?: string;
  hint?: string;
  selectedInstanceId?: string | null;
  /** Item que está sendo arrastado; fica esmaecido na grade de origem. */
  draggingInstanceId?: string | null;
  /** Identifica a grade sob o ponteiro durante um arraste. */
  dropGridId?: string;
  /** Prévia da queda: footprint válido, troca ou rejeição. */
  preview?: CellPreview | null;
  onSelectItem?: (item: GridItem) => void;
  /** Duplo clique no item; o overlay usa para acoplar mods direto. */
  onItemDoubleClick?: (item: GridItem) => void;
  /** Clique (ou Enter) em uma célula vazia — fallback de movimentação. */
  onCellClick?: (cell: Cell) => void;
  /** Células vazias aceitam destino? Em grades somente leitura, desligue. */
  emptyCellsInteractive?: boolean;
  onItemPointerDown?: (
    item: GridItem,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => void;
  emptyMessage?: string;
  /**
   * Cabeçalho próprio (label/hint/métricas). O inventário v0.3.2 desenha o
   * indicador de seção no `StoragePanel` e desliga este bloco para não
   * duplicar o rótulo; o overlay de container mantém o padrão ligado.
   */
  showHeader?: boolean;
  className?: string;
}

const PREVIEW_STYLE: Record<DropKind, { readonly box: string; readonly tag: string }> =
  {
    move: {
      box: 'border-cyan bg-cyan/15',
      tag: 'text-cyan',
    },
    swap: {
      box: 'border-amber bg-amber/15',
      tag: 'text-amber',
    },
    merge: {
      box: 'border-olive bg-olive/15',
      tag: 'text-olive',
    },
    invalid: {
      box: 'border-rust bg-rust/15',
      tag: 'text-rust',
    },
  };

const PREVIEW_TAG: Record<DropKind, string> = {
  move: 'SOLTAR',
  swap: 'TROCAR',
  merge: 'EMPILHAR',
  invalid: 'NÃO CABE',
};

/**
 * Grade visual interativa. A colocação continua sendo do Phaser; aqui só
 * desenhamos o snapshot, traduzimos clique/célula em intenção e expomos o
 * destino do arraste para o overlay.
 */
export function InventoryGrid({
  grid,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  label,
  hint,
  selectedInstanceId,
  draggingInstanceId,
  dropGridId,
  preview,
  onSelectItem,
  onItemDoubleClick,
  onCellClick,
  emptyCellsInteractive = true,
  onItemPointerDown,
  emptyMessage,
  showHeader = true,
  className,
}: InventoryGridProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const size =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
  const pixels = gridPixelSize(grid, size);
  const totalCells = Math.max(0, grid.width * grid.height);
  const usedCells = gridUsedCells(grid, defs);
  const totalWeight = gridWeightKg(grid, defs);
  const previewBounds = preview
    ? itemBounds(preview.cell.x, preview.cell.y, preview.footprint, size)
    : null;
  const [focusIndex, setFocusIndex] = useState(0);
  const safeFocusIndex = focusIndex >= 0 && focusIndex < totalCells ? focusIndex : 0;
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusCell = (index: number) => {
    const target = cellRefs.current[index];
    if (target) {
      target.focus();
      setFocusIndex(index);
    }
  };

  const handleCellKeyDown = (
    index: number,
    event: ReactKeyboardEvent<HTMLButtonElement>,
  ) => {
    if (totalCells === 0) {
      return;
    }

    const x = index % grid.width;
    const y = Math.floor(index / grid.width);
    let nextX = x;
    let nextY = y;

    switch (event.key) {
      case 'ArrowRight':
        nextX = Math.min(grid.width - 1, x + 1);
        break;
      case 'ArrowLeft':
        nextX = Math.max(0, x - 1);
        break;
      case 'ArrowDown':
        nextY = Math.min(grid.height - 1, y + 1);
        break;
      case 'ArrowUp':
        nextY = Math.max(0, y - 1);
        break;
      case 'Home':
        nextX = 0;
        nextY = 0;
        break;
      case 'End':
        nextX = grid.width - 1;
        nextY = grid.height - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    if (isCellInside(nextX, nextY, grid.width, grid.height)) {
      focusCell(nextY * grid.width + nextX);
    }
  };

  const activateCell = (cell: Cell) => {
    const hit = hitTestGrid(grid.items, defs, cell.x, cell.y);
    if (hit) {
      onSelectItem?.(hit);
      return;
    }

    onCellClick?.(cell);
  };

  const cellLabel = (cell: Cell): string => {
    const hit = hitTestGrid(grid.items, defs, cell.x, cell.y);
    const position = `${label ?? 'Grade'} linha ${cell.y + 1}, coluna ${cell.x + 1}`;

    if (!hit) {
      return `${position}, vazia`;
    }

    const def = resolveItemDef(defs, hit.instance.defId);
    const name = def?.name ?? hit.instance.defId;
    const quantity = hit.instance.quantity;
    return `${position}, ${name}, quantidade ${quantity}`;
  };

  return (
    <section className={`min-w-0 ${className ?? ''}`}>
      {showHeader && (
        <div className="mb-2 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {label && (
              <p className="truncate text-[10px] tracking-[0.22em] text-muted">{label}</p>
            )}
            {hint && (
              <p className="mt-0.5 truncate text-[9px] tracking-[0.12em] text-muted/85">
                {hint}
              </p>
            )}
          </div>
          <div className="shrink-0 text-right text-[9px] leading-relaxed tracking-[0.12em] text-muted">
            <p>
              {grid.width}×{grid.height} · {usedCells}/{totalCells} CÉL
            </p>
            <p className="text-muted/85">
              {grid.items.length} ITENS · {formatWeightKg(totalWeight)}
            </p>
          </div>
        </div>
      )}

      <div className="overflow-x-auto pb-1">
        <div
          className="relative shrink-0 select-none overflow-hidden border border-line bg-void/60"
          style={{ width: pixels.width, height: pixels.height }}
          role="group"
          aria-label={`${label ?? 'Inventário'}, grade ${grid.width} por ${grid.height}`}
          data-drop-grid={dropGridId}
        >
          <div
            className="absolute inset-0 grid"
            style={{
              gridTemplateColumns: `repeat(${grid.width}, ${size}px)`,
              gridAutoRows: `${size}px`,
            }}
          >
            {Array.from({ length: totalCells }, (_, index) => {
              const x = index % grid.width;
              const y = Math.floor(index / grid.width);
              const cell = { x, y };
              const hit = hitTestGrid(grid.items, defs, x, y);

              return (
                <button
                  key={`${x}-${y}`}
                  ref={(element) => {
                    cellRefs.current[index] = element;
                  }}
                  type="button"
                  tabIndex={index === safeFocusIndex ? 0 : -1}
                  aria-label={cellLabel(cell)}
                  data-cell-index={index}
                  onFocus={() => setFocusIndex(index)}
                  onKeyDown={(event) => handleCellKeyDown(index, event)}
                  onClick={() => activateCell(cell)}
                  className={`group/cell relative z-0 border-b border-r border-line/50 transition-colors focus-visible:z-[2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus ${
                    emptyCellsInteractive
                      ? 'cursor-pointer hover:bg-ink/[0.07]'
                      : 'cursor-default'
                  }`}
                >
                  {!hit && emptyCellsInteractive && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute left-1/2 top-1/2 h-0.5 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-ink/35 transition-colors group-hover/cell:bg-cyan/70"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {grid.items.map((item) => (
            <ItemCard
              key={item.instance.instanceId}
              item={item}
              def={resolveItemDef(defs, item.instance.defId)}
              cellSize={size}
              selected={selectedInstanceId === item.instance.instanceId}
              dragging={draggingInstanceId === item.instance.instanceId}
              weightKg={instanceWeightKg(item.instance, defs)}
              onSelect={onSelectItem}
              onDoubleClick={onItemDoubleClick}
              onPointerDown={onItemPointerDown}
            />
          ))}

          {preview && previewBounds && (
            <div
              aria-hidden
              className={`pointer-events-none absolute z-20 flex items-start justify-start border-2 border-dashed ${PREVIEW_STYLE[preview.kind].box}`}
              style={{
                left: previewBounds.left,
                top: previewBounds.top,
                width: previewBounds.width,
                height: previewBounds.height,
              }}
            >
              <span
                className={`px-1 py-0.5 text-[8px] tracking-[0.18em] ${
                  PREVIEW_STYLE[preview.kind].tag
                }`}
              >
                {PREVIEW_TAG[preview.kind]}
              </span>
            </div>
          )}

          {grid.items.length === 0 && emptyMessage && (
            <p className="pointer-events-none absolute inset-0 z-[1] flex items-center justify-center px-4 text-center text-[10px] tracking-[0.16em] text-muted/85">
              {emptyMessage}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
