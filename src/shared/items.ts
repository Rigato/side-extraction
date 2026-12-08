/**
 * Contratos base de itens e inventário.
 *
 * WP0 congela apenas tipos e constantes; a tabela de itens e a matemática de
 * grade são do WP1. Este módulo não importa Phaser nem React.
 */

export type ItemId = string;

export type ItemCategory =
  | 'weapon'
  | 'mod'
  | 'ammo'
  | 'consumable'
  | 'explosive'
  | 'loot';

export type AmmoType = '9mm' | '12g';

export type EquipSlot = 'muzzle' | 'optic' | 'underbarrel' | 'magazine';

export type ContainerId = 'stash' | 'backpack';

export interface GridSize {
  readonly w: number;
  readonly h: number;
}

/** Metadados visuais e de inventário de um item (sem atributos de gameplay). */
export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly category: ItemCategory;
  readonly grid: GridSize;
  /** kg por unidade; pilhas multiplicam pela quantidade. */
  readonly weightKg: number;
  readonly stackMax: number;
  readonly value: number;
  readonly assetKey?: string;
  readonly ammoType?: AmmoType;
}

/** Instância concreta de um item dentro de uma grade ou equipada. */
export interface ItemInstance {
  instanceId: string;
  defId: ItemId;
  quantity: number;
  /** Apenas armas: mods acoplados por slot. */
  mods?: Partial<Record<EquipSlot, ItemInstance>>;
}

export interface GridItem {
  instance: ItemInstance;
  x: number;
  y: number;
}

export interface InventoryGrid {
  width: number;
  height: number;
  items: GridItem[];
}

/** Mochila: grade 8×6, limite de 40 kg (ratio 1,0). */
export const BACKPACK_GRID: GridSize = { w: 8, h: 6 };

/** Stash: grade 12×8, sem limite prático de peso no v0.2. */
export const STASH_GRID: GridSize = { w: 12, h: 8 };

/** Capacidade da mochila em kg para ratio 1,0. */
export const MAX_CARRY_WEIGHT_KG = 40;

/** Ratio máximo aceito pelo WeightSystem (48 kg). */
export const MAX_WEIGHT_RATIO = 1.2;
