/**
 * Matemática pura do HUD tático (v0.4, D3/D5): transforma o inventário atual
 * no estado publicado via `hud:tactical`. Sem Phaser/React e sem mutação —
 * a Onda 2C/3 chama isto ao publicar o estado, usando as mesmas regras para
 * mochila e cinto (que é onde granadas e keycard podem estar).
 */
import { KEYCARD_ITEM_ID, type InventoryGrid, type ItemId } from './items';
import type { TacticalHudState } from './state';
import { GRENADE_DEF } from './weapons';

/** Soma as quantidades de uma def em todas as células da grade. */
export function countItemInGrid(grid: InventoryGrid, defId: ItemId): number {
  let total = 0;
  for (const cell of grid.items) {
    if (cell.instance.defId === defId) {
      total += cell.instance.quantity;
    }
  }
  return total;
}

/** Conta em mochila + cinto (ausente = sem cinto equipado). */
function countAcross(backpack: InventoryGrid, belt: InventoryGrid | null, defId: ItemId): number {
  return countItemInGrid(backpack, defId) + (belt ? countItemInGrid(belt, defId) : 0);
}

/**
 * Granadas disponíveis e indicador de keycard no inventário atual.
 *
 * Ambos são itens comuns: mesma leitura para mochila e cinto, sem caso
 * especial no save (D6). `vaultDoorOpen` é volátil da run e vem da cena.
 */
export function tacticalHudFromGrids(
  backpack: InventoryGrid,
  belt: InventoryGrid | null,
  vaultDoorOpen: boolean,
): TacticalHudState {
  return {
    grenadeCount: countAcross(backpack, belt, GRENADE_DEF.id),
    hasKeycard: countAcross(backpack, belt, KEYCARD_ITEM_ID) > 0,
    vaultDoorOpen,
  };
}
