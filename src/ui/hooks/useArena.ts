import { useSyncExternalStore } from 'react';
import type { ArenaEndedPayload, ArenaHudState } from '../../shared/arenaMath';
import { gameBus } from '../../shared/gameBus';

const subscribeState = (onStoreChange: () => void) =>
  gameBus.on('arena:state', onStoreChange);

const getState = (): ArenaHudState => gameBus.getArenaState();

/** WP3.3: estado da sessão da Arena retido no GameBus. */
export function useArenaState(): ArenaHudState {
  return useSyncExternalStore(subscribeState, getState, getState);
}

const subscribeEnded = (onStoreChange: () => void) =>
  gameBus.on('arena:ended', onStoreChange);

const getEnded = (): ArenaEndedPayload | null => gameBus.getArenaEnded();

/** WP3.3: relatório final da Arena retido no GameBus. */
export function useArenaEnded(): ArenaEndedPayload | null {
  return useSyncExternalStore(subscribeEnded, getEnded, getEnded);
}
