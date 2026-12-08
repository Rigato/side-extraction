/**
 * Contratos de loot. WP0 congela os tipos; tabelas e rolagem são do WP3.
 */
import type { ItemId } from './items';

export interface LootEntry {
  readonly defId: ItemId;
  readonly min: number;
  readonly max: number;
  readonly weight: number;
}

export interface LootTable {
  readonly id: string;
  readonly rolls: number;
  readonly entries: readonly LootEntry[];
  readonly guaranteed?: readonly LootEntry[];
}

export interface LootRoll {
  readonly defId: ItemId;
  readonly quantity: number;
}
