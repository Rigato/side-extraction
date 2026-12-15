import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import type { GameMode } from '../../shared/routes';
import { loadCatalogOnce } from './catalogLoader';

export interface GameBootData {
  catalog: AssetCatalog;
  fallbackKeys: string[];
  availableKeys: string[];
}

export interface GameBootContext {
  mode: GameMode;
  data: GameBootData;
}

export const REGISTRY_KEYS = {
  bootData: 'side-extraction:boot-data',
  mode: 'side-extraction:mode',
} as const;

/**
 * Carrega e valida o catálogo antes do Phaser existir, separa as chaves que
 * precisam de PNG das que usam fallback e publica o status de loading com o
 * total real de assets.
 */
export async function loadGameData(): Promise<GameBootData> {
  const catalog = await loadCatalogOnce();
  const fallbackKeys: string[] = [];
  const availableKeys: string[] = [];

  for (const [key, entry] of Object.entries(catalog.assets)) {
    if (entry.available) {
      availableKeys.push(key);
    } else {
      fallbackKeys.push(key);
    }
  }

  gameBus.publishCatalogStatus({
    state: 'loading',
    total: fallbackKeys.length + availableKeys.length,
    loaded: 0,
    fallback: 0,
    failed: 0,
  });

  return {
    catalog,
    fallbackKeys,
    availableKeys,
  };
}

export function getGameBootContext(scene: Phaser.Scene): GameBootContext {
  const data = scene.registry.get(REGISTRY_KEYS.bootData) as GameBootData | undefined;
  if (!data) {
    throw new Error('GameBootData ausente no registry do Phaser.');
  }

  const rawMode = scene.registry.get(REGISTRY_KEYS.mode);
  const mode: GameMode =
    rawMode === 'menu' ||
    rawMode === 'lab' ||
    rawMode === 'test' ||
    rawMode === 'raid' ||
    rawMode === 'base' ||
    rawMode === 'arena'
      ? rawMode
      : 'menu';

  return { mode, data };
}
