/**
 * Matemática pura de transferência container ↔ mochila (v0.3.2, E6).
 *
 * Contrato congelado pelo WP0; implementado na Onda 1 (WP2). Este módulo não
 * importa Phaser, React nem `src/game/**`.
 *
 * ## Contrato de `moveOrSwapBetweenGrids`
 *
 * - Move a instância `instanceId` de `from` para `to` de forma **atômica**:
 *   qualquer falha devolve `{ ok: false, reason }` *sem* mutar nenhuma das
 *   duas grades (mesmo padrão de `inventoryMath.moveItem`). Todas as
 *   validações acontecem antes da primeira mutação.
 * - Sem `x`/`y`, usa `autoPlace` no destino. Com coordenadas explícitas, a
 *   colocação é validada com `canPlace` (limites + sobreposição) antes de
 *   remover a origem.
 * - **Swap atômico:** se a célula alvo estiver ocupada por exatamente uma
 *   instância e essa instância couber na posição ocupada pela origem, as duas
 *   trocam de grade/posição na mesma operação. Se o item de destino não couber
 *   na origem, falha sem mutação e informa o motivo.
 * - **Empilhamento (WP0.2):** quando a célula alvo contém uma pilha do mesmo
 *   `defId` empilhável ainda com espaço, a operação é um MERGE (não um swap):
 *   transfere `min(A.quantity, stackMax − B.quantity)` unidades. O mesmo vale
 *   para a transferência rápida sem coordenadas, que completa pilhas parciais
 *   do destino antes de alocar uma célula nova.
 * - **Peso:** quando o destino é a mochila, o chamador passa `toMaxWeightKg`
 *   (limite aceito, ex.: 48 kg = 40 kg × 1,2). O peso do destino após a
 *   operação não pode ultrapassar esse limite; o item que sai do destino em um
 *   swap desconta do peso. `fromItemsWeight` permite injetar a soma de peso de
 *   uma grade (default: `inventoryMath.sumGridWeight` com `ITEM_DEFS`),
 *   mantendo a função testável com fixtures.
 * - Quando `from === to`, a operação é um movimento simples dentro da grade
 *   (sem swap e sem limite de peso), reutilizando `inventoryMath.moveItem`.
 *
 * ## Motivos estáveis (`reason`)
 *
 * | Motivo | Significado |
 * |---|---|
 * | `'item-ausente'` | `instanceId` não existe na grade de origem. |
 * | `'sem-espaco'` | Não há posição válida no destino (limites/ocupação). |
 * | `'destino-ocupado'` | A célula alvo está ocupada e a troca não é possível. |
 * | `'peso-excedido'` | O peso do destino após a operação passaria do limite. |
 *
 * A UI deve exibir um texto de fallback quando não reconhecer o motivo; não
 * compare strings sem fallback.
 */

import {
  autoPlace,
  canPlace,
  findItem,
  itemAtCell,
  itemWeight,
  mergeInstanceIntoGrid,
  mergeStacksBetweenGrids,
  moveItem,
  removeItem,
  stackMergeRoom,
  sumGridWeight,
  totalStackRoom,
} from './inventoryMath';
import { ITEM_DEFS } from './items';
import type { GridItem, InventoryGrid, ItemInstance } from './items';

export interface MoveOrSwapBetweenGridsOptions {
  readonly from: InventoryGrid;
  readonly to: InventoryGrid;
  readonly instanceId: string;
  readonly x?: number;
  readonly y?: number;
  /** Limite de peso do destino (kg), tipicamente a mochila (48 kg). */
  readonly toMaxWeightKg?: number;
  /** Soma de peso de uma grade; default = `sumGridWeight(grid, ITEM_DEFS)`. */
  readonly fromItemsWeight?: (grid: InventoryGrid) => number;
}

export interface MoveOrSwapResult {
  readonly ok: boolean;
  /** Motivo legível/estável quando `ok === false`. */
  readonly reason?: string;
}

const WEIGHT_EPSILON = 1e-9;

function sizeOf(instance: ItemInstance): { w: number; h: number } {
  return ITEM_DEFS[instance.defId]?.grid ?? { w: 1, h: 1 };
}

/** Itens da grade cujo retângulo cruza o retângulo da instância em `x`,`y`. */
function overlappingItems(
  grid: InventoryGrid,
  instance: ItemInstance,
  x: number,
  y: number,
): GridItem[] {
  const { w, h } = sizeOf(instance);

  return grid.items.filter((entry) => {
    const size = sizeOf(entry.instance);
    return (
      x < entry.x + size.w &&
      x + w > entry.x &&
      y < entry.y + size.h &&
      y + h > entry.y
    );
  });
}

function moveWithinGrid(
  grid: InventoryGrid,
  instanceId: string,
  x: number | undefined,
  y: number | undefined,
): MoveOrSwapResult {
  const source = findItem(grid, instanceId);
  if (!source) {
    return { ok: false, reason: 'item-ausente' };
  }

  // Soltar uma pilha sobre outra do mesmo defId empilha em vez de trocar.
  if (x !== undefined && y !== undefined) {
    const occupant = itemAtCell(grid, x, y, instanceId);
    if (occupant && stackMergeRoom(source.instance, occupant.instance) > 0) {
      const merged = mergeStacksBetweenGrids({
        from: grid,
        to: grid,
        sourceInstanceId: instanceId,
        targetInstanceId: occupant.instance.instanceId,
      });
      if (merged.moved > 0) {
        return { ok: true };
      }
    }
  }

  if (!moveItem(grid, grid, instanceId, x, y)) {
    return { ok: false, reason: 'sem-espaco' };
  }

  return { ok: true };
}

/** Peso por unidade da instância (mods incluídos); usado no teto de merge. */
function unitWeight(instance: ItemInstance): number {
  return itemWeight(
    { instanceId: instance.instanceId, defId: instance.defId, quantity: 1 },
    ITEM_DEFS,
  );
}

/**
 * Unidades que o destino ainda aceita pelo limite de peso (piso).
 * Sem limite devolve infinito; unidade de peso zero também não limita.
 */
function mergeCapacity(
  toMaxWeightKg: number | undefined,
  weightOf: (grid: InventoryGrid) => number,
  to: InventoryGrid,
  instance: ItemInstance,
): number {
  if (toMaxWeightKg === undefined) {
    return Number.POSITIVE_INFINITY;
  }

  const unit = unitWeight(instance);
  if (unit <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  const headroom = toMaxWeightKg - weightOf(to);
  return Math.max(0, Math.floor((headroom + WEIGHT_EPSILON) / unit));
}

/**
 * Move (ou troca) uma instância entre duas grades de forma atômica.
 *
 * Ver o cabeçalho do módulo para o contrato completo e os motivos estáveis.
 */
export function moveOrSwapBetweenGrids(
  options: MoveOrSwapBetweenGridsOptions,
): MoveOrSwapResult {
  const { from, to, instanceId, toMaxWeightKg } = options;
  const x = options.x;
  const y = options.y;
  const weightOf =
    options.fromItemsWeight ??
    ((grid: InventoryGrid): number => sumGridWeight(grid, ITEM_DEFS));

  if (from === to) {
    return moveWithinGrid(from, instanceId, x, y);
  }

  const source = findItem(from, instanceId);
  if (!source) {
    return { ok: false, reason: 'item-ausente' };
  }

  const instance = source.instance;
  const hasTarget = x !== undefined && y !== undefined;

  let placement: { readonly x: number; readonly y: number } | null = null;
  let occupant: GridItem | null = null;

  if (hasTarget) {
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      return { ok: false, reason: 'sem-espaco' };
    }

    // MERGE (WP0.2): mesma pilha empilhável com espaço, mesmo com a célula
    // ocupada. Tem precedência sobre o swap.
    const mergeCandidate = itemAtCell(to, x, y, instanceId);
    if (mergeCandidate && stackMergeRoom(instance, mergeCandidate.instance) > 0) {
      const capacity = mergeCapacity(toMaxWeightKg, weightOf, to, instance);
      if (capacity <= 0) {
        return { ok: false, reason: 'peso-excedido' };
      }

      const merged = mergeStacksBetweenGrids({
        from,
        to,
        sourceInstanceId: instanceId,
        targetInstanceId: mergeCandidate.instance.instanceId,
        maxQuantity: capacity,
      });

      if (merged.moved > 0) {
        return { ok: true };
      }
    }

    if (canPlace(to, instance, x, y)) {
      placement = { x, y };
    } else {
      const overlapping = overlappingItems(to, instance, x, y);

      if (overlapping.length === 0) {
        // Sem sobreposição o problema é limite/definição inválida.
        return { ok: false, reason: 'sem-espaco' };
      }

      if (overlapping.length > 1) {
        return { ok: false, reason: 'destino-ocupado' };
      }

      const candidate = overlapping[0];
      if (!candidate) {
        return { ok: false, reason: 'destino-ocupado' };
      }

      // A instância precisa caber na célula alvo depois que o ocupante sair…
      if (
        !canPlace(
          to,
          instance,
          x,
          y,
          candidate.instance.instanceId,
        )
      ) {
        return { ok: false, reason: 'destino-ocupado' };
      }

      // …e o ocupante precisa caber na posição deixada pela origem.
      if (
        !canPlace(
          from,
          candidate.instance,
          source.x,
          source.y,
          instanceId,
        )
      ) {
        return { ok: false, reason: 'destino-ocupado' };
      }

      occupant = candidate;
      placement = { x, y };
    }
  } else {
    // Transferência rápida: completar pilhas parciais antes de alocar célula.
    const room = totalStackRoom(to, instance);
    if (room > 0) {
      const capacity = mergeCapacity(toMaxWeightKg, weightOf, to, instance);
      if (capacity <= 0) {
        return { ok: false, reason: 'peso-excedido' };
      }

      const originalQuantity = instance.quantity;
      const merged = mergeInstanceIntoGrid(to, instance, capacity);
      let remaining = instance.quantity;
      const wholeFitsByWeight =
        !Number.isFinite(capacity) || originalQuantity <= capacity;

      if (remaining > 0 && wholeFitsByWeight) {
        const restPlacement = autoPlace(to, instance);
        if (restPlacement) {
          removeItem(from, instanceId);
          to.items.push({
            instance,
            x: restPlacement.x,
            y: restPlacement.y,
          });
          remaining = 0;
        }
      } else if (remaining <= 0) {
        removeItem(from, instanceId);
      }

      if (merged.mergedQuantity > 0 || remaining === 0) {
        return { ok: true };
      }
    }

    placement = autoPlace(to, instance);
    if (!placement) {
      return { ok: false, reason: 'sem-espaco' };
    }
  }

  if (toMaxWeightKg !== undefined) {
    let projected = weightOf(to) + itemWeight(instance, ITEM_DEFS);
    if (occupant) {
      projected -= itemWeight(occupant.instance, ITEM_DEFS);
    }

    if (projected > toMaxWeightKg + WEIGHT_EPSILON) {
      return { ok: false, reason: 'peso-excedido' };
    }
  }

  // Só depois de todas as validações a origem/destino são mutados.
  removeItem(from, instanceId);

  if (occupant) {
    removeItem(to, occupant.instance.instanceId);
  }

  to.items.push({ instance, x: placement.x, y: placement.y });

  if (occupant) {
    from.items.push({
      instance: occupant.instance,
      x: source.x,
      y: source.y,
    });
  }

  return { ok: true };
}
