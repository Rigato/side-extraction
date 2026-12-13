import type { CatalogReport, CatalogStatus } from './assets';
import type { FactionId } from './combat';
import type { ContainerId, EquipmentSlotId, EquipSlot } from './items';
import type { RunEndCause, RunOutcome, RunStats } from './raid';
import type {
  ContainerUiState,
  GameState,
  InventoryUiState,
  TacticalHudState,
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
  // Comandos da UI para o Phaser (Etapa 2).
  'debug:selectAsset': { key: string | null };
  'debug:setFaction': { faction: 'operator' | 'scavenger' | 'corporate' };
  'debug:setWeaponMods': {
    mods: Partial<Record<'muzzle' | 'optic' | 'underbarrel' | 'magazine', string>>;
  };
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
  /**
   * Equipa armadura/cinto/mochila de um item da mochila/stash (v0.3.2, E3).
   * O backend valida o `EquipmentDef` e a `stashAvailable`.
   */
  'cmd:equipEquipment': { instanceId: string; slot: EquipmentSlotId };
  /** Desequipa o item vestível do slot, devolvendo-o à mochila (WP1). */
  'cmd:unequipEquipment': { slot: EquipmentSlotId };
  'cmd:attachMod': { instanceId: string; slot: EquipSlot };
  'cmd:detachMod': { slot: EquipSlot };
  'cmd:useItem': { instanceId: string };
  /**
   * Transferência container ↔ mochila nas duas direções, com swap atômico na
   * célula ocupada (E6). `x`/`y` opcionais: sem eles, o backend usa autoPlace.
   */
  'cmd:moveContainerItem': {
    direction: 'toBackpack' | 'toContainer';
    instanceId: string;
    x?: number;
    y?: number;
  };
  'cmd:closeContainer': undefined;
  'cmd:resetSave': undefined;
  'cmd:simulateDeath': undefined;
  'cmd:startRun': { seed?: number };
  'cmd:discardItem': { from: ContainerId; instanceId: string };
  'cmd:requestBasicKit': undefined;
  'cmd:goToBase': undefined;
  /**
   * v0.4/D3: arremesso de granada. Decisão de contrato: o evento EXISTE no
   * barramento (e não fica só na cena) para que teclado (`G`), UI e testes de
   * smoke usem o mesmo caminho; a cena assina e delega ao sistema de granada.
   * `x`/`y` são o ponto de mira em coordenadas de mundo (px).
   */
  'cmd:throwGrenade': { x: number; y: number };
  /**
   * v0.4/D5: interação com a porta do cofre perto dela (`E`). O backend
   * procura `item_keycard` no inventário, consome-o e abre; sem chave, toast.
   */
  'cmd:openVaultDoor': { doorId: string };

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
  /** HUD tático v0.4: granadas, keycard e estado da porta do cofre. */
  'hud:tactical': TacticalHudState;

  // Eventos internos de gameplay.
  'noise:emitted': { x: number; y: number; radius: number; faction: FactionId };
  /** Clarão âmbar/efeitos da explosão (D3); `noise:emitted` é separado. */
  'combat:explosion': { x: number; y: number; radiusPx: number };
  'combat:shot': { x: number; y: number; faction: FactionId };
  'combat:hit': { targetId: string; damage: number; x: number; y: number };
  'enemy:died': { archetypeId: string; x: number; y: number; seed: number };
}

export type GameEventName = keyof GameEventMap & string;
