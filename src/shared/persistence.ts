/**
 * Contratos de persistência do stash/loadout.
 * WP0 congela os tipos; validação e (de)serialização são do WP5.
 */
import type { ItemInstance } from './items';

export const SAVE_VERSION = 1;
export const SAVE_STORAGE_KEY = 'side-extraction:save:v1';
export const SAVE_BACKUP_KEY = 'side-extraction:save:v1:backup';
export const SAVE_CORRUPT_KEY = 'side-extraction:save:v1:corrupt';

export interface SerializedGridItem {
  readonly instance: ItemInstance;
  readonly x: number;
  readonly y: number;
}

export interface SerializedGrid {
  readonly width: number;
  readonly height: number;
  readonly items: readonly SerializedGridItem[];
}

export interface SerializedLoadout {
  readonly weapon: ItemInstance | null;
}

export interface SaveV1 {
  readonly version: 1;
  readonly savedAt: string;
  readonly stash: SerializedGrid;
  readonly loadout: SerializedLoadout;
}

export type SaveData = SaveV1;

export type SaveParseResult =
  | { readonly ok: true; readonly save: SaveData }
  | { readonly ok: false; readonly reason: string };
