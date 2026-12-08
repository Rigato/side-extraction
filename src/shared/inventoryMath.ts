/**
 * Matemática pura de inventário em grade.
 *
 * WP0 congela as assinaturas; a implementação é do WP1.
 * Nenhuma dessas funções importa Phaser ou React.
 */
import type { GridItem, InventoryGrid, ItemDef, ItemId, ItemInstance } from './items';

export interface Placement {
  readonly x: number;
  readonly y: number;
}

/** Peso de uma instância, incluindo mods acoplados. */
export function itemWeight(
  instance: ItemInstance,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  void instance;
  void defs;
  throw new Error('not implemented');
}

export function findItem(grid: InventoryGrid, instanceId: string): GridItem | undefined {
  void grid;
  void instanceId;
  throw new Error('not implemented');
}

export function canPlace(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
  ignoreInstanceId?: string,
): boolean {
  void grid;
  void item;
  void x;
  void y;
  void ignoreInstanceId;
  throw new Error('not implemented');
}

/** Coloca o item; retorna false sem efeitos colaterais se não couber. */
export function placeItem(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
): boolean {
  void grid;
  void item;
  void x;
  void y;
  throw new Error('not implemented');
}

/** Primeira posição livre em varredura linha a linha; null se não couber. */
export function autoPlace(grid: InventoryGrid, item: ItemInstance): Placement | null {
  void grid;
  void item;
  throw new Error('not implemented');
}

export function removeItem(grid: InventoryGrid, instanceId: string): ItemInstance | null {
  void grid;
  void instanceId;
  throw new Error('not implemented');
}

/** Move de forma atômica (rollback em falha). Sem x/y, usa autoPlace no destino. */
export function moveItem(
  from: InventoryGrid,
  to: InventoryGrid,
  instanceId: string,
  x?: number,
  y?: number,
): boolean {
  void from;
  void to;
  void instanceId;
  void x;
  void y;
  throw new Error('not implemented');
}

/** Soma o peso de todos os itens da grade. */
export function sumGridWeight(
  grid: InventoryGrid,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  void grid;
  void defs;
  throw new Error('not implemented');
}
