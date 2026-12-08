import type { MouseEvent } from 'react';
import {
  ITEM_DEFS,
  type GridItem,
  type InventoryGrid as InventoryGridState,
} from '../../shared/items';
import {
  DEFAULT_CELL_SIZE,
  gridPixelSize,
  hitTestGrid,
  pointerToCell,
  resolveItemDef,
  type Cell,
  type ItemDefLookup,
} from './inventoryViewMath';
import { ItemCard } from './ItemCard';

export interface InventoryGridProps {
  grid: InventoryGridState;
  defs?: ItemDefLookup;
  cellSize?: number;
  label?: string;
  hint?: string;
  selectedInstanceId?: string | null;
  onSelectItem?: (item: GridItem) => void;
  /** Clique em uma célula (inclusive vazia) — usado para mover o item selecionado. */
  onCellClick?: (cell: Cell) => void;
  emptyMessage?: string;
  className?: string;
}

/**
 * Grade visual somente leitura. A colocação continua sendo do Phaser; aqui só
 * desenhamos o snapshot e traduzimos clique em célula.
 */
export function InventoryGrid({
  grid,
  defs: defsOverride,
  cellSize = DEFAULT_CELL_SIZE,
  label,
  hint,
  selectedInstanceId,
  onSelectItem,
  onCellClick,
  emptyMessage,
  className,
}: InventoryGridProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const size =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
  const pixels = gridPixelSize(grid, size);

  const handleGridClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!onCellClick && !onSelectItem) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const cell = pointerToCell(
      event.clientX - rect.left,
      event.clientY - rect.top,
      grid,
      size,
    );

    if (!cell) {
      return;
    }

    // Defensivo: se o clique chegou ao container mesmo sobre um item, ele
    // seleciona em vez de tentar mover para uma célula ocupada.
    const hit = hitTestGrid(grid.items, defs, cell.x, cell.y);
    if (hit) {
      onSelectItem?.(hit);
      return;
    }

    onCellClick?.(cell);
  };

  return (
    <section className={`min-w-0 ${className ?? ''}`}>
      <div className="mb-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          {label && (
            <p className="truncate text-[10px] tracking-[0.22em] text-muted">{label}</p>
          )}
          {hint && (
            <p className="mt-0.5 truncate text-[8px] tracking-[0.12em] text-muted/70">
              {hint}
            </p>
          )}
        </div>
        <span className="shrink-0 text-[9px] tracking-[0.12em] text-muted">
          {grid.width}×{grid.height} · {grid.items.length}
        </span>
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          className="relative shrink-0 overflow-hidden border border-line bg-void/60"
          style={{ width: pixels.width, height: pixels.height }}
          onClick={handleGridClick}
          aria-label={label ?? 'Grade de inventário'}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-40"
            style={{
              backgroundImage:
                'linear-gradient(to right, var(--color-line) 1px, transparent 1px), linear-gradient(to bottom, var(--color-line) 1px, transparent 1px)',
              backgroundSize: `${size}px ${size}px`,
            }}
          />

          {grid.items.map((item) => (
            <ItemCard
              key={item.instance.instanceId}
              item={item}
              def={resolveItemDef(defs, item.instance.defId)}
              cellSize={size}
              selected={selectedInstanceId === item.instance.instanceId}
              onSelect={onSelectItem}
            />
          ))}

          {grid.items.length === 0 && emptyMessage && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-[9px] tracking-[0.16em] text-muted/70">
              {emptyMessage}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
