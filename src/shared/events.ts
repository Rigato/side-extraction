import type { CatalogReport, CatalogStatus } from './assets';
import type { FactionId } from './combat';
import type { ContainerId, EquipSlot } from './items';
import type { RunEndCause, RunOutcome, RunStats } from './raid';
import type {
  ContainerUiState,
  GameState,
  InventoryUiState,
  UiMode,
  WeaponSlotIndex,
} from './state';

// Reexportado para manter compatibilidade com imports antigos.
export type { ContainerId, EquipSlot } from './items';

export interface ToastPayload {
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface GameEventMap {
  'state:snapshot': GameState;
  'catalog:status': CatalogStatus;
  'catalog:loaded': CatalogReport;

  'debug:setAimAngle': { angle: number };
  'debug:setWeightRatio': { ratio: number };
  'debug:setMarkers': { enabled: boolean };
  'debug:selectAsset': { key: string | null };
  'debug:resetRoom': undefined;

  // Comandos da UI para o Phaser (Etapa 2).
  'cmd:toggleInventory': undefined;
  'cmd:closeUi': undefined;
  'cmd:moveItem': {
    from: ContainerId;
    to: ContainerId;
    instanceId: string;
    x?: number;
    y?: number;
  };
  'cmd:equipWeapon': { instanceId: string; slot?: WeaponSlotIndex };
  'cmd:unequipWeapon': { slot?: WeaponSlotIndex };
  'cmd:switchWeapon': { index: WeaponSlotIndex };
  'cmd:attachMod': { instanceId: string; slot: EquipSlot };
  'cmd:detachMod': { slot: EquipSlot };
  'cmd:useItem': { instanceId: string };
  'cmd:takeLoot': { containerId: string; instanceId: string };
  'cmd:takeAllLoot': { containerId: string };
  'cmd:closeContainer': undefined;
  'cmd:resetSave': undefined;
  'cmd:simulateDeath': undefined;
  'cmd:startRun': { seed?: number };
  'cmd:discardItem': { from: ContainerId; instanceId: string };
  'cmd:requestBasicKit': undefined;
  'cmd:goToBase': undefined;

  // Estado publicado pelo Phaser para a UI.
  'inventory:state': InventoryUiState;
  'container:state': ContainerUiState | null;
  'ui:mode': { mode: UiMode };
  'ui:toast': ToastPayload;
  'run:started': { seed: number };
  'run:ended': { outcome: RunOutcome; cause: RunEndCause; stats: RunStats };
  'extraction:state': {
    extractionId: string;
    heldMs: number;
    totalMs: number;
  } | null;

  // Eventos internos de gameplay.
  'noise:emitted': { x: number; y: number; radius: number; faction: FactionId };
  'combat:shot': { x: number; y: number; faction: FactionId };
  'combat:hit': { targetId: string; damage: number; x: number; y: number };
  'enemy:died': { archetypeId: string; x: number; y: number; seed: number };
}

export type GameEventName = keyof GameEventMap & string;
