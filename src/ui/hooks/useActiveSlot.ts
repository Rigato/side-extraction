import { useSyncExternalStore } from 'react';
import { gameBus } from '../../shared/gameBus';
import type { SaveSlotId } from '../../shared/persistence';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('ui:activeSlot', onStoreChange);

const getSnapshot = (): SaveSlotId | null => gameBus.getActiveSlot();

/** WP4.1: slot em uso pela cena Phaser (`null` = Menu Principal). */
export function useActiveSlot(): SaveSlotId | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
