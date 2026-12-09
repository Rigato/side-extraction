/**
 * Matemática pura de inventário em grade.
 *
 * Sem rotação: cada item ocupa `def.grid.w × def.grid.h`. As funções de
 * colocação usam a tabela canônica `ITEM_DEFS`; as funções de peso recebem a
 * tabela por parâmetro para serem testáveis com fixtures.
 *
 * Nenhuma dessas funções importa Phaser ou React.
 */
import { ITEM_DEFS, requireItemDef } from './items';
import type { GridItem, GridSize, InventoryGrid, ItemDef, ItemId, ItemInstance } from './items';

export interface Placement {
  readonly x: number;
  readonly y: number;
}

/** Resultado de `addItem`: quantidade que entrou e quantidade que sobrou. */
export interface AddItemResult {
  /** Quantidade efetivamente absorvida pela grade (pilha fundida + célula). */
  readonly addedQuantity: number;
  /** Quantidade que não entrou; 0 quando o item foi absorvido por inteiro. */
  readonly remainingQuantity: number;
}

function sizeOf(instance: ItemInstance): GridSize {
  const def = ITEM_DEFS[instance.defId];
  return def ? def.grid : { w: 1, h: 1 };
}

function rectanglesOverlap(
  aX: number,
  aY: number,
  aW: number,
  aH: number,
  bX: number,
  bY: number,
  bW: number,
  bH: number,
): boolean {
  return aX < bX + bW && aX + aW > bX && aY < bY + bH && aY + aH > bY;
}

/** Peso de uma instância, incluindo mods acoplados. */
export function itemWeight(
  instance: ItemInstance,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  const def = requireItemDef(instance.defId, defs);
  let total = def.weightKg * instance.quantity;

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        total += itemWeight(mod, defs);
      }
    }
  }

  return total;
}

export function findItem(grid: InventoryGrid, instanceId: string): GridItem | undefined {
  return grid.items.find((item) => item.instance.instanceId === instanceId);
}

/**
 * Valida limites da grade e sobreposição.
 *
 * `ignoreInstanceId` permite validar a nova posição do próprio item (prévia de
 * arraste); as demais instâncias continuam bloqueando.
 */
export function canPlace(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
  ignoreInstanceId?: string,
): boolean {
  const def = ITEM_DEFS[item.defId];
  if (!def) {
    return false;
  }

  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return false;
  }

  const { w, h } = def.grid;
  if (w <= 0 || h <= 0) {
    return false;
  }

  if (x < 0 || y < 0 || x + w > grid.width || y + h > grid.height) {
    return false;
  }

  for (const existing of grid.items) {
    if (ignoreInstanceId !== undefined && existing.instance.instanceId === ignoreInstanceId) {
      continue;
    }

    const existingSize = sizeOf(existing.instance);
    if (
      rectanglesOverlap(
        x,
        y,
        w,
        h,
        existing.x,
        existing.y,
        existingSize.w,
        existingSize.h,
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Colocação no cinto vestível (v0.3.2, E3): só itens `grid 1×1`.
 *
 * É o guard puro usado pelo `InventorySystem` para toda movimentação que
 * envolva o cinto (drag, autoPlace, transferências e restauração). Itens 2×1
 * ou maiores são recusados pela própria definição, antes de checar células.
 */
export function canPlaceInBelt(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
): boolean {
  const def = ITEM_DEFS[item.defId];
  if (!def || def.grid.w !== 1 || def.grid.h !== 1) {
    return false;
  }

  return canPlace(grid, item, x, y);
}

/** Coloca o item; retorna false sem efeitos colaterais se não couber. */
export function placeItem(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
): boolean {
  if (!canPlace(grid, item, x, y)) {
    return false;
  }

  grid.items.push({ instance: item, x, y });
  return true;
}

/** Primeira posição livre em varredura linha a linha; null se não couber. */
export function autoPlace(grid: InventoryGrid, item: ItemInstance): Placement | null {
  const def = ITEM_DEFS[item.defId];
  if (!def) {
    return null;
  }

  const maxY = grid.height - def.grid.h;
  const maxX = grid.width - def.grid.w;

  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      if (canPlace(grid, item, x, y)) {
        return { x, y };
      }
    }
  }

  return null;
}

export function removeItem(grid: InventoryGrid, instanceId: string): ItemInstance | null {
  const index = grid.items.findIndex((item) => item.instance.instanceId === instanceId);
  if (index < 0) {
    return null;
  }

  const [removed] = grid.items.splice(index, 1);
  return removed ? removed.instance : null;
}

/**
 * Move de forma atômica (rollback em falha). Sem x/y, usa autoPlace no destino.
 *
 * A posição de destino é validada antes de remover a origem; se não couber,
 * ambas as grades permanecem exatamente como estavam.
 */
export function moveItem(
  from: InventoryGrid,
  to: InventoryGrid,
  instanceId: string,
  x?: number,
  y?: number,
): boolean {
  const source = findItem(from, instanceId);
  if (!source) {
    return false;
  }

  const instance = source.instance;
  const hasTarget = x !== undefined && y !== undefined;

  if (from === to) {
    if (hasTarget && source.x === x && source.y === y) {
      return true;
    }

    const sourceIndex = from.items.indexOf(source);
    from.items.splice(sourceIndex, 1);

    const placement: Placement | null = hasTarget
      ? canPlace(from, instance, x, y)
        ? { x, y }
        : null
      : autoPlace(from, instance);

    if (!placement) {
      from.items.splice(sourceIndex, 0, source);
      return false;
    }

    from.items.push({ instance, x: placement.x, y: placement.y });
    return true;
  }

  const placement: Placement | null = hasTarget
    ? canPlace(to, instance, x, y)
      ? { x, y }
      : null
    : autoPlace(to, instance);

  if (!placement) {
    return false;
  }

  const sourceIndex = from.items.indexOf(source);
  from.items.splice(sourceIndex, 1);
  to.items.push({ instance, x: placement.x, y: placement.y });
  return true;
}

/**
 * Adiciona uma instância à grade, fundindo pilhas compatíveis antes de buscar
 * uma célula livre.
 *
 * Só funde mesmo `defId` com `stackMax > 1`, respeitando o limite da pilha.
 * Uma pilha totalmente absorvida tem `quantity` reduzida a 0; uma pilha que
 * não couber mantém a quantidade restante para o chamador devolver à origem.
 */
export function addItem(grid: InventoryGrid, item: ItemInstance): AddItemResult {
  const def = ITEM_DEFS[item.defId];
  if (!def || item.quantity <= 0) {
    return { addedQuantity: 0, remainingQuantity: Math.max(0, item.quantity) };
  }

  const originalQuantity = item.quantity;
  let remaining = originalQuantity;

  if (def.stackMax > 1) {
    for (const existing of grid.items) {
      if (remaining <= 0) {
        break;
      }
      if (existing.instance === item || existing.instance.defId !== item.defId) {
        continue;
      }

      const room = def.stackMax - existing.instance.quantity;
      if (room <= 0) {
        continue;
      }

      const moved = Math.min(room, remaining);
      existing.instance.quantity += moved;
      remaining -= moved;
    }
  }

  if (remaining > 0) {
    item.quantity = remaining;
    const placement = autoPlace(grid, item);
    if (placement && placeItem(grid, item, placement.x, placement.y)) {
      remaining = 0;
    }
  } else {
    item.quantity = 0;
  }

  return {
    addedQuantity: originalQuantity - remaining,
    remainingQuantity: remaining,
  };
}

/**
 * Separa `quantity` unidades de uma pilha, reduzindo a origem.
 *
 * Não posiciona a nova instância: o chamador deve usar `placeItem`/`autoPlace`.
 * `newInstanceId` é injetado para manter a geração de IDs testável.
 */
export function splitStack(
  grid: InventoryGrid,
  instanceId: string,
  quantity: number,
  newInstanceId: string,
): ItemInstance | null {
  const entry = findItem(grid, instanceId);
  if (!entry) {
    return null;
  }

  const def = ITEM_DEFS[entry.instance.defId];
  if (!def || def.stackMax <= 1) {
    return null;
  }

  if (!Number.isInteger(quantity) || quantity <= 0 || quantity >= entry.instance.quantity) {
    return null;
  }

  if (newInstanceId === instanceId || findItem(grid, newInstanceId)) {
    return null;
  }

  entry.instance.quantity -= quantity;
  return {
    instanceId: newInstanceId,
    defId: entry.instance.defId,
    quantity,
  };
}

/** Soma o peso de todos os itens da grade (incluindo mods). */
export function sumGridWeight(
  grid: InventoryGrid,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  let total = 0;

  for (const item of grid.items) {
    total += itemWeight(item.instance, defs);
  }

  return total;
}

/**
 * Peso carregado (v0.3.2, E3): mochila + cinto vestível.
 *
 * Itens EQUIPADOS (armas, armadura, cinto, mochila) não entram no cálculo,
 * como já acontecia com as armas; o conteúdo do cinto conta como o da
 * mochila. `beltGrid` é `null` quando não há cinto equipado.
 */
export function carriedWeight(
  backpackGrid: InventoryGrid,
  beltGrid: InventoryGrid | null,
): number {
  const backpack = sumGridWeight(backpackGrid, ITEM_DEFS);
  const belt = beltGrid ? sumGridWeight(beltGrid, ITEM_DEFS) : 0;
  return backpack + belt;
}
