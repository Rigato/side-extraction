/**
 * Matemática pura de layout do inventário em grade.
 *
 * Converte célula <-> pixel, resolve o item sob um clique e calcula o espaço
 * ocupado por uma instância. Nenhum componente visual nem acesso ao Phaser:
 * tudo aqui é testável em Node.
 */
import type {
  GridItem,
  GridSize,
  InventoryGrid,
  ItemDef,
  ItemInstance,
} from '../../shared/items';

/** Lookup de definições; `ITEM_DEFS` (WP1) é a fonte em produção. */
export type ItemDefLookup = Readonly<Record<string, ItemDef>>;

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Lado de célula usado pelos overlays quando nenhum tamanho é informado. */
export const DEFAULT_CELL_SIZE = 30;

const FALLBACK_FOOTPRINT: GridSize = { w: 1, h: 1 };

function safeCellSize(cellSize: number | undefined): number {
  return cellSize !== undefined && Number.isFinite(cellSize) && cellSize > 0
    ? cellSize
    : DEFAULT_CELL_SIZE;
}

export function resolveItemDef(
  defs: ItemDefLookup | null | undefined,
  defId: string,
): ItemDef | null {
  return defs?.[defId] ?? null;
}

/**
 * Dimensão ocupada por uma instância. Sem definição conhecida assume 1×1 para
 * que o overlay continue legível enquanto o catálogo de itens não chegou.
 */
export function itemFootprint(def: ItemDef | null | undefined): GridSize {
  const w = Math.max(1, Math.trunc(def?.grid.w ?? FALLBACK_FOOTPRINT.w));
  const h = Math.max(1, Math.trunc(def?.grid.h ?? FALLBACK_FOOTPRINT.h));
  return { w, h };
}

export function cellToPx(cell: number, cellSize: number = DEFAULT_CELL_SIZE): number {
  return cell * safeCellSize(cellSize);
}

export function gridPixelSize(
  grid: Pick<InventoryGrid, 'width' | 'height'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): { width: number; height: number } {
  const size = safeCellSize(cellSize);
  return {
    width: cellToPx(Math.max(0, grid.width), size),
    height: cellToPx(Math.max(0, grid.height), size),
  };
}

/** Célula sob um ponto local à grade; `null` se estiver fora dela. */
export function pointerToCell(
  pointerX: number,
  pointerY: number,
  grid: Pick<InventoryGrid, 'width' | 'height'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): Cell | null {
  if (!Number.isFinite(pointerX) || !Number.isFinite(pointerY)) {
    return null;
  }

  const size = safeCellSize(cellSize);
  const x = Math.floor(pointerX / size);
  const y = Math.floor(pointerY / size);

  if (!isCellInside(x, y, grid.width, grid.height)) {
    return null;
  }

  return { x, y };
}

export function isCellInside(
  x: number,
  y: number,
  gridWidth: number,
  gridHeight: number,
): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < gridWidth &&
    y < gridHeight
  );
}

export function itemBounds(
  cellX: number,
  cellY: number,
  footprint: Pick<GridSize, 'w' | 'h'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): Rect {
  const size = safeCellSize(cellSize);
  return {
    left: cellToPx(cellX, size),
    top: cellToPx(cellY, size),
    width: cellToPx(Math.max(0, footprint.w), size),
    height: cellToPx(Math.max(0, footprint.h), size),
  };
}

export function findGridItem(
  grid: InventoryGrid,
  instanceId: string,
): GridItem | null {
  return grid.items.find((item) => item.instance.instanceId === instanceId) ?? null;
}

/**
 * Item sob a célula. A varredura é de trás para frente porque os itens são
 * desenhados na ordem do array: o último por cima recebe o clique.
 */
export function hitTestGrid(
  items: readonly GridItem[],
  defs: ItemDefLookup | null | undefined,
  cellX: number,
  cellY: number,
): GridItem | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) {
      continue;
    }

    const footprint = itemFootprint(resolveItemDef(defs, item.instance.defId));
    if (
      cellX >= item.x &&
      cellY >= item.y &&
      cellX < item.x + footprint.w &&
      cellY < item.y + footprint.h
    ) {
      return item;
    }
  }

  return null;
}

/** Prende o canto superior esquerdo do item dentro dos limites da grade. */
export function clampItemCell(
  x: number,
  y: number,
  itemWidth: number,
  itemHeight: number,
  gridWidth: number,
  gridHeight: number,
): Cell {
  const width = Math.max(1, Math.trunc(itemWidth));
  const height = Math.max(1, Math.trunc(itemHeight));
  const maxX = Math.max(0, Math.trunc(gridWidth) - width);
  const maxY = Math.max(0, Math.trunc(gridHeight) - height);

  return {
    x: Math.min(maxX, Math.max(0, Math.trunc(x))),
    y: Math.min(maxY, Math.max(0, Math.trunc(y))),
  };
}

/** Peso de uma instância em kg, incluindo os mods acoplados. */
export function instanceWeightKg(
  instance: ItemInstance,
  defs: ItemDefLookup | null | undefined,
): number {
  const def = resolveItemDef(defs, instance.defId);
  const quantity = Math.max(0, instance.quantity);
  let total = (def?.weightKg ?? 0) * quantity;

  for (const mod of Object.values(instance.mods ?? {})) {
    if (mod) {
      total += instanceWeightKg(mod, defs);
    }
  }

  return total;
}

export function gridWeightKg(
  grid: InventoryGrid,
  defs: ItemDefLookup | null | undefined,
): number {
  return grid.items.reduce(
    (total, item) => total + instanceWeightKg(item.instance, defs),
    0,
  );
}

/** Formata kg para leitura compacta do HUD (ponto decimal, sem separador). */
export function formatWeightKg(kg: number): string {
  if (!Number.isFinite(kg) || kg <= 0) {
    return '0.00 KG';
  }

  return `${kg < 1 ? kg.toFixed(2) : kg.toFixed(1)} KG`;
}
