import { useSyncExternalStore } from 'react';
import type { AssetCatalog, CatalogReport, CatalogStatus } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';

const subscribeReport = (onStoreChange: () => void) =>
  gameBus.on('catalog:loaded', onStoreChange);

const getReport = (): CatalogReport | null => gameBus.getCatalog();

const subscribeStatus = (onStoreChange: () => void) =>
  gameBus.on('catalog:status', onStoreChange);

const getStatus = (): CatalogStatus | null => gameBus.getCatalogStatus();

export interface CatalogHookResult {
  catalog: AssetCatalog | null;
  report: CatalogReport | null;
  status: CatalogStatus | null;
}

/**
 * Catálogo/status publicados pelo boot do Phaser.
 * Valores retidos no GameBus cobrem o React montando depois do boot.
 */
export function useCatalog(): CatalogHookResult {
  const report = useSyncExternalStore(subscribeReport, getReport, getReport);
  const status = useSyncExternalStore(subscribeStatus, getStatus, getStatus);

  return {
    catalog: report?.catalog ?? null,
    report,
    status,
  };
}
