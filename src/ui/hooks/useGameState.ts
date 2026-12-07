import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import type { GameState } from '../../shared/state';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('state:snapshot', onStoreChange);

const getSnapshot = (): GameState | null => gameBus.getSnapshot();

/**
 * Estado de gameplay publicado pelo Phaser a 10 Hz.
 * O primeiro render já lê o snapshot retido no GameBus.
 */
export function useGameState(): GameState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
