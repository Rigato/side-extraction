import type {
  EquipSlot,
  EquipmentSlotId,
  InventoryGrid,
  ItemInstance,
} from './items';

export interface Vec2 {
  x: number;
  y: number;
}

export type Facing = -1 | 1;

export type GrapplePhase = 'idle' | 'attached' | 'reeling' | 'cooldown';

export type RunStatus = 'idle' | 'active' | 'extracted' | 'dead';

/** Faixa de peso do GDD (WeightSystem). */
export type WeightBand = 'light' | 'nominal' | 'heavy' | 'overloaded';

/** Modo de UI ativo; gameplay só é processado em `game`. */
export type UiMode = 'game' | 'inventory' | 'container' | 'dead' | 'result' | 'base';

export interface InventorySummary {
  weightKg: number;
  maxWeightKg: number;
  usedSlots: number;
  totalSlots: number;
  itemCount: number;
}

export interface WeaponSlotHud {
  name: string | null;
  ammoInMagazine: number;
  magazineSize: number;
  reserveAmmo: number;
  attachedMods: Record<EquipSlot, string | null>;
}

export type WeaponSlotIndex = 0 | 1;

export interface WeaponHudState {
  activeIndex: WeaponSlotIndex;
  name: string;
  ammoInMagazine: number;
  magazineSize: number;
  reserveAmmo: number;
  reloading: boolean;
  spreadDeg: number;
  attachedMods: Record<EquipSlot, string | null>;
  /** Estado resumido dos dois slots (0 e 1) para o HUD. */
  slots: [WeaponSlotHud, WeaponSlotHud];
}

/** Itens vestíveis equipados; cada slot é o item equipado ou `null`. */
export type EquipmentState = Record<EquipmentSlotId, ItemInstance | null>;

/** Cria um conjunto de equipamento vazio (todos os slots `null`). */
export function createEmptyEquipment(): EquipmentState {
  return { armor: null, belt: null, backpack: null };
}

export interface LoadoutState {
  /** Arma ativa; espelho de `weapons[activeIndex]` para conveniência da UI. */
  weapon: ItemInstance | null;
  weapons: [ItemInstance | null, ItemInstance | null];
  activeIndex: WeaponSlotIndex;
  /**
   * Armadura/cinto/mochila equipados (v0.3.2, E3).
   *
   * Opcional no tipo apenas para os writers/leitores de `src/game` compilarem
   * antes da integração (padrão do projeto, como `InventoryUiState.belt`).
   * Contrato-alvo: obrigatório; o `InventorySystem` (WP1) sempre publica.
   * Ausente deve ser lido como `createEmptyEquipment()`.
   */
  equipment?: EquipmentState;
}

/** Grade de armazenamento do cinto vestível (E3): uma linha de `slots` 1×1. */
export interface BeltUiState {
  grid: InventoryGrid;
  slots: number;
}

/** Estado completo da UI de inventário, publicado sob demanda. */
export interface InventoryUiState {
  revision: number;
  stash: InventoryGrid;
  backpack: InventoryGrid;
  loadout: LoadoutState;
  /**
   * Armazenamento do cinto equipado (v0.3.2, E6/E2).
   *
   * `null`/ausente = sem cinto equipado; a UI não mostra o bloco do cinto.
   * Opcional no tipo para o `InventorySystem` pré-WP1 compilar; o WP1 publica
   * sempre (default `null`).
   */
  belt?: BeltUiState | null;
  /**
   * `false` durante a incursão: a stash fica fora de alcance, a UI mostra a
   * grade como indisponível e o backend recusa qualquer comando que mova
   * itens de/para ela. Default do `InventorySystem`: `true` (abrigo, sala de
   * teste e lab).
   */
  stashAvailable: boolean;
  /**
   * WP0.4: saldo de CR publicado pelo `InventorySystem` junto do inventário.
   *
   * Opcional no tipo apenas para manter fixtures/writers antigos compilando
   * (mesmo padrão de `belt`/`equipment`). Contrato-alvo: obrigatório; o
   * backend sempre publica e a UI lê ausência como `0`.
   */
  credits?: number;
  weight: {
    kg: number;
    maxKg: number;
    ratio: number;
    band: WeightBand;
  };
}

export interface ContainerUiState {
  id: string;
  title: string;
  grid: InventoryGrid;
}

/**
 * Estado tático publicado para o HUD (v0.4, D3/D5).
 *
 * Publicado pelo sistema de granadas/explosão e pelo de interação, com
 * retenção no `GameBus` (padrão de `inventory:state`): o React pode montar
 * depois do boot do Phaser e ainda receber os valores atuais.
 */
export interface TacticalHudState {
  /** Granadas (`item_grenade`) na mochila + cinto do inventário atual. */
  readonly grenadeCount: number;
  /** `true` quando `item_keycard` está na mochila/cinto. */
  readonly hasKeycard: boolean;
  /** `true` depois que a porta do cofre foi aberta nesta run. */
  readonly vaultDoorOpen: boolean;
}

export interface PlayerState {
  position: Vec2;
  velocity: Vec2;
  grounded: boolean;
  crouching: boolean;
  facing: Facing;
  /** Graus, 0 = direita, positivo = horário na tela. */
  aimAngle: number;
  /** 0..1.2 */
  weightRatio: number;
  grapple: GrapplePhase;
}

export interface RunState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  ammo: number;
  reserveAmmo: number;
  backpackWeightKg: number;
  maxBackpackWeightKg: number;
  extractionProximity: number | null;
  /**
   * Seed da raid em andamento. Ausente/`null` fora de uma raid.
   *
   * Opcional no tipo para manter o `StatePublisher` (src/game, WP7) compilando
   * enquanto ele ainda não publica os campos da v0.3; a leitura deve tratar
   * ausência como `null`. Contrato-alvo: `raidSeed: number | null`.
   */
  raidSeed?: number | null;
  /**
   * Tempo restante do relógio da raid em ms. Ausente/`null` fora de uma raid.
   * Contrato-alvo: `raidClockMs: number | null`.
   */
  raidClockMs?: number | null;
  /**
   * Progresso do canal de extração em ms, quando houver. Ausente/`null` fora de
   * uma extração. Contrato-alvo: `extractionChannelMs: number | null`.
   */
  extractionChannelMs?: number | null;
  status: RunStatus;
  inventory: InventorySummary;
  weapon: WeaponHudState | null;
  interactPrompt: string | null;
  enemiesAlive: number;
}

export interface GameState {
  tick: number;
  player: PlayerState;
  run: RunState;
  fps: number;
}
