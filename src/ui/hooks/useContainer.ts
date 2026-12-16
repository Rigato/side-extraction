import { useSyncExternalStore } from 'react';
import type { GameEventMap } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import type { EquipmentSlotId } from '../../shared/items';
import type {
  ContainerUiState,
  InventoryUiState,
  WeaponSlotIndex,
} from '../../shared/state';
import type { ContainerDirection } from '../container/containerViewMath';

const subscribeContainer = (onStoreChange: () => void) =>
  gameBus.on('container:state', onStoreChange);

const getContainerSnapshot = (): ContainerUiState | null => gameBus.getContainer();

/**
 * Container aberto no mundo, publicado pelo Phaser. `null` significa que
 * nenhum container está aberto (o overlay não deve aparecer).
 */
export function useContainer(): ContainerUiState | null {
  return useSyncExternalStore(
    subscribeContainer,
    getContainerSnapshot,
    getContainerSnapshot,
  );
}

/**
 * Container aberto + inventário (mochila/peso) no mesmo snapshot.
 *
 * O overlay de saque precisa das duas grades ao mesmo tempo; assinar os dois
 * eventos evita um render intermediário em que só um dos lados está atualizado.
 * O snapshot é cacheado por identidade porque `useSyncExternalStore` exige
 * valor estável entre renders.
 */
export interface ContainerView {
  readonly container: ContainerUiState | null;
  readonly inventory: InventoryUiState | null;
}

const subscribeView = (onStoreChange: () => void): (() => void) => {
  const offContainer = gameBus.on('container:state', onStoreChange);
  const offInventory = gameBus.on('inventory:state', onStoreChange);

  return () => {
    offContainer();
    offInventory();
  };
};

let cachedView: ContainerView | null = null;

const getViewSnapshot = (): ContainerView => {
  const container = gameBus.getContainer();
  const inventory = gameBus.getInventory();

  if (
    !cachedView ||
    cachedView.container !== container ||
    cachedView.inventory !== inventory
  ) {
    cachedView = { container, inventory };
  }

  return cachedView;
};

/** Estado do container aberto + mochila, sem passar por `src/game/**`. */
export function useContainerView(): ContainerView {
  return useSyncExternalStore(
    subscribeView,
    getViewSnapshot,
    getViewSnapshot,
  );
}

/**
 * Comandos de container do React para o Phaser.
 *
 * A UI de saque só emite duas intenções: mover/trocar item entre as grades
 * (bidirecional) e fechar. O backend (`Container`) valida espaço, troca
 * atômica e peso e publica os toasts.
 */
export const containerCommands = {
  moveContainerItem(
    direction: ContainerDirection,
    instanceId: string,
    x?: number,
    y?: number,
  ): void {
    const payload: GameEventMap['cmd:moveContainerItem'] = {
      direction,
      instanceId,
    };

    if (x !== undefined && y !== undefined) {
      payload.x = x;
      payload.y = y;
    }

    gameBus.emit('cmd:moveContainerItem', payload);
  },

  /** P5.7: equipa arma/vestível da caixa aberta no slot indicado. */
  equipFromContainer(
    instanceId: string,
    weaponSlot?: WeaponSlotIndex,
    equipmentSlot?: EquipmentSlotId,
  ): void {
    const payload: GameEventMap['cmd:equipFromContainer'] = { instanceId };
    if (weaponSlot !== undefined) {
      payload.weaponSlot = weaponSlot;
    }
    if (equipmentSlot !== undefined) {
      payload.equipmentSlot = equipmentSlot;
    }
    gameBus.emit('cmd:equipFromContainer', payload);
  },

  /** P5.7: desequipa arma/vestível do operador direto para a caixa aberta. */
  unequipToContainer(
    payload: GameEventMap['cmd:unequipToContainer'],
  ): void {
    gameBus.emit('cmd:unequipToContainer', payload);
  },

  closeContainer(): void {
    gameBus.emit('cmd:closeContainer', undefined);
  },
};
