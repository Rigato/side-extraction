import { useSyncExternalStore } from 'react';
import type { BiomeId } from '../../shared/biomes';
import type { RepairPayment } from '../../shared/durability';
import type { PreRaidBuffKind } from '../../shared/baseExpansion';
import type { BasePanelId } from '../../shared/baseSceneMath';
import type { GameEventMap } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import type {
  ContainerId,
  EquipmentSlotId,
  EquipSlot,
} from '../../shared/items';
import type { InventoryUiState, WeaponSlotIndex } from '../../shared/state';

const subscribe = (onStoreChange: () => void) =>
  gameBus.on('inventory:state', onStoreChange);

const getSnapshot = (): InventoryUiState | null => gameBus.getInventory();

/**
 * Estado de inventário publicado pelo Phaser. O primeiro render já lê o valor
 * retido no GameBus, mesmo que o React monte depois do boot.
 */
export function useInventory(): InventoryUiState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Comandos de inventário do React para o Phaser. São funções estáveis, sem
 * estado local: componentes podem chamá-las diretamente.
 */
export const inventoryCommands = {
  moveItem(
    from: ContainerId,
    to: ContainerId,
    instanceId: string,
    x?: number,
    y?: number,
  ): void {
    const payload: GameEventMap['cmd:moveItem'] = { from, to, instanceId };
    if (x !== undefined && y !== undefined) {
      payload.x = x;
      payload.y = y;
    }
    gameBus.emit('cmd:moveItem', payload);
  },

  equipWeapon(instanceId: string, slot?: WeaponSlotIndex): void {
    const payload: GameEventMap['cmd:equipWeapon'] = { instanceId };
    if (slot !== undefined) {
      payload.slot = slot;
    }
    gameBus.emit('cmd:equipWeapon', payload);
  },

  unequipWeapon(slot?: WeaponSlotIndex): void {
    const payload: GameEventMap['cmd:unequipWeapon'] = {};
    if (slot !== undefined) {
      payload.slot = slot;
    }
    gameBus.emit('cmd:unequipWeapon', payload);
  },

  /**
   * WP1 P5.6: larga a arma equipada no chão durante a raid (ou descarta na
   * base). A instância completa vai para o backend preservando mods/durability.
   */
  dropEquippedWeapon(slot: WeaponSlotIndex): void {
    gameBus.emit('cmd:dropEquippedWeapon', { slot });
  },

  switchWeapon(index: WeaponSlotIndex): void {
    gameBus.emit('cmd:switchWeapon', { index });
  },

  /**
   * Equipa armadura/cinto/mochila de um item da mochila ou da stash (E3).
   * O backend valida o `EquipmentDef` do item contra o slot pedido.
   */
  equipEquipment(instanceId: string, slot: EquipmentSlotId): void {
    gameBus.emit('cmd:equipEquipment', { instanceId, slot });
  },

  /** Desequipa o item vestível do slot; o backend devolve para a mochila. */
  unequipEquipment(slot: EquipmentSlotId): void {
    gameBus.emit('cmd:unequipEquipment', { slot });
  },

  /**
   * WP1 P5.6: larga o equipamento vestível no chão durante a raid (ou descarta
   * na base). Mochila/cinto com conteúdo derrubam também os itens internos.
   */
  dropEquippedEquipment(slot: EquipmentSlotId): void {
    gameBus.emit('cmd:dropEquippedEquipment', { slot });
  },

  attachMod(instanceId: string, slot: EquipSlot): void {
    gameBus.emit('cmd:attachMod', { instanceId, slot });
  },

  detachMod(slot: EquipSlot): void {
    gameBus.emit('cmd:detachMod', { slot });
  },

  useItem(instanceId: string): void {
    gameBus.emit('cmd:useItem', { instanceId });
  },

  /**
   * WP2.1: repara arma/armadura no Abrigo pagando com créditos ou sucata.
   * O backend valida a origem, o custo e a atomicidade.
   */
  repairItem(instanceId: string, payment: RepairPayment): void {
    gameBus.emit('cmd:repairItem', { instanceId, payment });
  },

  /**
   * WP1.4: guarda um item da mochila no cofre do Pet (ou retira de volta).
   * O backend valida regra de tamanho/arma e o peso na volta.
   */
  moveSafeItem(
    direction: 'toSafe' | 'fromSafe',
    instanceId: string,
  ): void {
    gameBus.emit('cmd:moveSafeItem', { direction, instanceId });
  },

  /**
   * WP0.2: reorganiza a grade (consolida pilhas + ordena por categoria).
   * O backend mantém o layout anterior se algo não couber.
   */
  sortGrid(target: 'stash' | 'backpack'): void {
    gameBus.emit('cmd:sortGrid', { target });
  },

  /**
   * WP2.3: libera um bioma pagando o custo em CR. O backend valida e só debita
   * em sucesso; a UI atualiza quando `inventory:state` é republicado.
   */
  unlockBiome(biome: BiomeId): void {
    gameBus.emit('cmd:unlockBiome', { biome });
  },

  /** WP3.2: aloca 1 ponto de talento em um nó da árvore. */
  allocateSkill(nodeId: string): void {
    gameBus.emit('cmd:allocateSkill', { nodeId });
  },

  /** WP3.2: RESPEC pago em CR — devolve todos os pontos alocados. */
  respecSkills(): void {
    gameBus.emit('cmd:respecSkills', undefined);
  },

  /** WP3.1: desbloqueia Ala 2 ou Ala 3 pagando CR + materiais. */
  unlockBaseWing(wing: 2 | 3): void {
    gameBus.emit('cmd:unlockBaseWing', { wing });
  },

  /** WP3.1: Especialista em Drones expande o cofre 2×2 → 3×2. */
  upgradeDroneSafe(): void {
    gameBus.emit('cmd:upgradeDroneSafe', undefined);
  },

  /** WP3.1: Quick-Stack — move da Mochila para a Stash itens com par na Stash. */
  quickStack(): void {
    gameBus.emit('cmd:quickStack', undefined);
  },

  /** WP3.1: atendimento do Médico (cura total). */
  medicHeal(): void {
    gameBus.emit('cmd:medicHeal', undefined);
  },

  /** WP3.1: compra um buff pré-raid no Médico. */
  buyPreRaidBuff(kind: PreRaidBuffKind): void {
    gameBus.emit('cmd:buyPreRaidBuff', { kind });
  },

  /** WP3.1: atalho/HUD pede um painel do BaseOverlay à BaseScene. */
  openBasePanel(panel: BasePanelId): void {
    gameBus.emit('cmd:openBasePanel', { panel });
  },

  resetSave(): void {
    gameBus.emit('cmd:resetSave', undefined);
  },

  /**
   * HARD RESET: mesmo comando do reset de save; o backend apaga todas as
   * chaves de save/run do perfil (preservando áudio) e restaura os defaults.
   */
  hardReset(): void {
    gameBus.emit('cmd:resetSave', undefined);
  },

  closeUi(): void {
    gameBus.emit('cmd:closeUi', undefined);
  },
};
