import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('ui:baseScene', onStoreChange);

const getSnapshot = (): { active: boolean; prompt: string | null } =>
  gameBus.getBaseScene();

/** WP3.1: estado ativo/prompt da BaseScene retido no GameBus. */
export function useBaseScene(): { active: boolean; prompt: string | null } {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
