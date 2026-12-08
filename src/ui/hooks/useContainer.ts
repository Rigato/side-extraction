import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import type { ContainerUiState } from '../../shared/state';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('container:state', onStoreChange);

const getSnapshot = (): ContainerUiState | null => gameBus.getContainer();

/**
 * Container aberto no mundo, publicado pelo Phaser. `null` significa que
 * nenhum container está aberto (o overlay não deve aparecer).
 */
export function useContainer(): ContainerUiState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Comandos de container do React para o Phaser. */
export const containerCommands = {
  takeLoot(containerId: string, instanceId: string): void {
    gameBus.emit('cmd:takeLoot', { containerId, instanceId });
  },

  takeAllLoot(containerId: string): void {
    gameBus.emit('cmd:takeAllLoot', { containerId });
  },

  closeContainer(): void {
    gameBus.emit('cmd:closeContainer', undefined);
  },
};
