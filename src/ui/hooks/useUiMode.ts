import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import type { UiMode } from '../../shared/state';

const subscribe = (onStoreChange: () => void) => gameBus.on('ui:mode', onStoreChange);

const getSnapshot = (): UiMode => gameBus.getUiMode();

/**
 * Modo de UI corrente publicado pelo Phaser (`game`, `inventory`, `container`
 * ou `dead`). O valor retido no GameBus cobre o React montando depois do boot.
 */
export function useUiMode(): UiMode {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
