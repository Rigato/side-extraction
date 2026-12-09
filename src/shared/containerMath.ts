/**
 * Matemática pura de transferência container ↔ mochila (v0.3.2, E6).
 *
 * Contrato congelado pelo WP0; a implementação é da Onda 1 (WP2). Este módulo
 * não importa Phaser, React nem `src/game/**`.
 *
 * ## Contrato de `moveOrSwapBetweenGrids`
 *
 * - Move a instância `instanceId` de `from` para `to` de forma **atômica**:
 *   qualquer falha devolve `{ ok: false, reason }` *sem* mutar nenhuma das
 *   duas grades (mesmo padrão de `inventoryMath.moveItem`).
 * - Sem `x`/`y`, usa `autoPlace` no destino. Com coordenadas explícitas, a
 *   colocação é validada com `canPlace` (limites + sobreposição) antes de
 *   remover a origem.
 * - **Swap atômico:** se a célula alvo estiver ocupada por exatamente uma
 *   instância e essa instância couber na área ocupada pela origem, as duas
 *   trocam de grade/posição na mesma operação. Se o item de destino não couber
 *   na origem, falha sem mutação e informa o motivo.
 * - **Peso:** quando o destino é a mochila, o chamador passa `toMaxWeightKg`
 *   (limite aceito, ex.: 48 kg = 40 kg × 1,2). O peso do destino após a
 *   operação não pode ultrapassar esse limite; o item que sai do destino em um
 *   swap desconta do peso. `fromItemsWeight` permite injetar a soma de peso
 *   (default: `inventoryMath.sumGridWeight` com `ITEM_DEFS`), mantendo a função
 *   testável com fixtures.
 * - O motivo (`reason`) deve ser curto e estável para toasts da UI (ex.:
 *   `'sem-espaco'`, `'peso-excedido'`, `'item-ausente'`, `'destino-ocupado'`).
 *   WP2 define os valores finais; a UI não deve comparar strings sem fallback.
 */

import type { InventoryGrid } from './items';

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

/**
 * Move (ou troca) uma instância entre duas grades de forma atômica.
 *
 * STUB do WP0: assinatura congelada para a Onda 1 (WP2) implementar. Lançar
 * aqui garante que nenhum consumidor use uma versão incompleta por engano.
 */
export function moveOrSwapBetweenGrids(
  options: MoveOrSwapBetweenGridsOptions,
): MoveOrSwapResult {
  void options;
  throw new Error(
    'containerMath.moveOrSwapBetweenGrids: not implemented (Onda 1 / WP2)',
  );
}
