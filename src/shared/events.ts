import type { CatalogReport, CatalogStatus } from './assets';
import type { GameState } from './state';

export type EquipSlot = 'muzzle' | 'optic' | 'underbarrel' | 'magazine';

export type ContainerId = 'stash' | 'backpack';

export interface GameEventMap {
  'state:snapshot': GameState;
  'catalog:status': CatalogStatus;
  'catalog:loaded': CatalogReport;

  'debug:setAimAngle': { angle: number };
  'debug:setWeightRatio': { ratio: number };
  'debug:setMarkers': { enabled: boolean };
  'debug:selectAsset': { key: string | null };
  'debug:resetRoom': undefined;

  // Reservados para etapas futuras; declarados agora para fixar o contrato.
  'cmd:startRun': undefined;
  'cmd:equip': { slot: EquipSlot; assetKey: string };
  'cmd:useConsumable': { itemKey: string };
  'cmd:moveItem': { from: ContainerId; to: ContainerId; index: number };
}

export type GameEventName = keyof GameEventMap & string;
