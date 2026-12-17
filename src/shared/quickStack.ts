/**
 * WP3.1 — Quick-Stack puro (Mochila → Stash).
 *
 * Regra documentada (e testada):
 * - Só entram itens cujo `defId` JÁ exista na Stash no início da operação
 *   (`stashDefIds` snapshot). Itens sem par na Stash ficam intactos.
 * - Para `stackMax > 1`: completa primeiro pilhas parciais da Stash até o
 *   `stackMax`; se sobrar quantidade, tenta alocar a sobra como nova pilha em
 *   célula livre. Se não houver célula, a parte já consolidada permanece e a
 *   sobra fica na Mochila (sem perda).
 * - Para `stackMax === 1` (e itens não empilháveis com par na Stash): tenta
 *   mover a instância inteira para uma célula livre da Stash; sem espaço, fica
 *   intacta na Mochila.
 * - A operação é atômica por instância: nunca descarta nem duplica unidades.
 *   Instâncias que não entram permanecem na Mochila nas mesmas coordenadas.
 *   Se nada pôde ser movido, as grades devolvidas são cópias idênticas.
 * - Não muta as grades de entrada.
 */
import {
  autoPlace,
  placeItem,
} from './inventoryMath';
import { ITEM_DEFS } from './items';
import type { GridItem, InventoryGrid, ItemInstance } from './items';

export interface QuickStackResult {
  readonly stash: InventoryGrid;
  readonly backpack: InventoryGrid;
  /** Entradas da Mochila que saíram por inteiro (pilha completa ou instância). */
  readonly movedInstances: number;
  /** Unidades efetivamente transferidas para a Stash. */
  readonly movedQuantity: number;
  /** `true` quando ao menos 1 unidade mudou de grade. */
  readonly changed: boolean;
}

function cloneInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = {
    instanceId: instance.instanceId,
    defId: instance.defId,
    quantity: instance.quantity,
  };
  if (instance.mods) {
    const mods: NonNullable<ItemInstance['mods']> = {};
    for (const [slot, mod] of Object.entries(instance.mods)) {
      if (mod) {
        mods[slot as keyof NonNullable<ItemInstance['mods']>] = cloneInstance(mod);
      }
    }
    clone.mods = mods;
  }
  if (typeof instance.durability === 'number') {
    clone.durability = instance.durability;
  }
  // P5.12: preserva `ammoInMagazine` (inclusive 0) ao mover armas à Stash.
  if (typeof instance.ammoInMagazine === 'number') {
    clone.ammoInMagazine = instance.ammoInMagazine;
  }
  return clone;
}

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry): GridItem => ({
      instance: cloneInstance(entry.instance),
      x: entry.x,
      y: entry.y,
    })),
  };
}

export function planQuickStack(
  stash: InventoryGrid,
  backpack: InventoryGrid,
): QuickStackResult {
  const simStash = cloneGrid(stash);
  const nextBackpackItems: GridItem[] = [];
  const stashDefIds = new Set(
    simStash.items.map((entry) => entry.instance.defId),
  );

  let movedInstances = 0;
  let movedQuantity = 0;

  for (const entry of backpack.items) {
    const instance = entry.instance;
    const def = ITEM_DEFS[instance.defId];
    const shouldMove = stashDefIds.has(instance.defId);

    if (!shouldMove) {
      nextBackpackItems.push(entry);
      continue;
    }

    if (def && def.stackMax > 1) {
      let remaining = instance.quantity;
      const originalQuantity = instance.quantity;

      // P5.9: preenche primeiro os maior stacks parciais da Stash (quantity
      // desc, y/x asc) sem mutar a ordem de `simStash.items`.
      const eligibleStashStacks = simStash.items
        .filter(
          (stashEntry) =>
            stashEntry.instance.defId === instance.defId &&
            stashEntry.instance.quantity < def.stackMax,
        )
        .sort((a, b) => {
          const quantityDelta = b.instance.quantity - a.instance.quantity;
          if (quantityDelta !== 0) {
            return quantityDelta;
          }
          if (a.y !== b.y) {
            return a.y - b.y;
          }
          return a.x - b.x;
        });

      for (const stashEntry of eligibleStashStacks) {
        if (remaining <= 0) {
          break;
        }
        const room = def.stackMax - stashEntry.instance.quantity;
        if (room <= 0) {
          continue;
        }
        const moved = Math.min(room, remaining);
        stashEntry.instance.quantity += moved;
        remaining -= moved;
      }

      if (remaining > 0) {
        const candidate: ItemInstance = {
          ...cloneInstance(instance),
          quantity: remaining,
        };
        const placement = autoPlace(simStash, candidate);
        if (placement && placeItem(simStash, candidate, placement.x, placement.y)) {
          remaining = 0;
        }
      }

      const movedFromThis = originalQuantity - remaining;
      movedQuantity += movedFromThis;

      if (remaining === 0) {
        movedInstances += 1;
      } else if (movedFromThis > 0) {
        // Parte consolidada em pilhas existentes; a sobra permanece na Mochila.
        const kept = cloneInstance(instance);
        kept.quantity = remaining;
        nextBackpackItems.push({ instance: kept, x: entry.x, y: entry.y });
      } else {
        nextBackpackItems.push(entry);
      }
      continue;
    }

    // Item não empilhável (stackMax === 1 ou def desconhecida) com par na Stash.
    const candidate = cloneInstance(instance);
    const placement = autoPlace(simStash, candidate);
    if (placement && placeItem(simStash, candidate, placement.x, placement.y)) {
      movedInstances += 1;
      movedQuantity += instance.quantity;
    } else {
      nextBackpackItems.push(entry);
    }
  }

  return {
    stash: simStash,
    backpack: {
      width: backpack.width,
      height: backpack.height,
      items: nextBackpackItems,
    },
    movedInstances,
    movedQuantity,
    changed: movedQuantity > 0,
  };
}
