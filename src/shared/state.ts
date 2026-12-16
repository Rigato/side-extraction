import type {
  AmmoType,
  EquipSlot,
  EquipmentSlotId,
  InventoryGrid,
  ItemInstance,
} from './items';
import type { BiomeId, BiomeProgress } from './biomes';
import type { DangerPhase } from './dangerPhase';
import type {
  ExtractionPhase,
  ExtractionVariant,
} from './extractionAlarm';
import type {
  SilentExtractionLockState,
  SilentTriggerKind,
} from './silentExtractionMath';
import type { BaseWings, PreRaidBuff } from './baseExpansion';
import type { ArenaHudState } from './arenaMath';
import type { Progression } from './skills';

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
  /** Calibre consumido pela arma (`ammoType` da definição). */
  ammoType?: AmmoType | null;
  ammoInMagazine: number;
  magazineSize: number;
  reserveAmmo: number;
  attachedMods: Record<EquipSlot, string | null>;
  /** WP2.1: durabilidade atual (ausente em snapshots legados/itens sem). */
  durability?: number;
  /** WP2.1: durabilidade máxima da definição (0/ausente = sem durabilidade). */
  maxDurability?: number;
}

export type WeaponSlotIndex = 0 | 1;

export interface WeaponHudState {
  activeIndex: WeaponSlotIndex;
  name: string;
  /** Calibre da arma ativa (exibido no HUD/WeaponPanel). */
  ammoType?: AmmoType | null;
  ammoInMagazine: number;
  magazineSize: number;
  reserveAmmo: number;
  reloading: boolean;
  spreadDeg: number;
  attachedMods: Record<EquipSlot, string | null>;
  /** WP2.1: durabilidade da arma ativa (ausente em snapshots legados). */
  durability?: number;
  maxDurability?: number;
  /** Estado resumido dos dois slots (0 e 1) para o HUD. */
  slots: [WeaponSlotHud, WeaponSlotHud];
}

/** Itens vestíveis equipados; cada slot é o item equipado ou `null`. */
export type EquipmentState = Record<EquipmentSlotId, ItemInstance | null>;

/** Cria um conjunto de equipamento vazio (todos os slots `null`). */
export function createEmptyEquipment(): EquipmentState {
  return { armor: null, helmet: null, belt: null, backpack: null };
}

export interface LoadoutState {
  /** Arma ativa; espelho de `weapons[activeIndex]` para conveniência da UI. */
  weapon: ItemInstance | null;
  weapons: [ItemInstance | null, ItemInstance | null];
  activeIndex: WeaponSlotIndex;
  /**
   * Armadura/capacete/cinto/mochila equipados (v0.3.2, E3 + P2.1).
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
   * WP1.4: cofre seguro do Pet/Drone (grade 2×2 persistente).
   *
   * Opcional no tipo apenas para snapshots/fixtures antigos continuarem
   * compilando (mesmo padrão de `belt`/`credits`). O `InventorySystem` publica
   * sempre; a UI lê ausência como a grade vazia (`safeStorageGrid`).
   *
   * O conteúdo NÃO conta no peso carregado e sobrevive à morte/abandono.
   */
  safeGrid?: InventoryGrid;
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
  /**
   * WP2.3: progresso de extrações/desbloqueio dos biomas. Opcional no tipo
   * para snapshots/fixtures antigos compilarem; ausência = industrial livre
   * e zero extrações (`createDefaultBiomeProgress()`).
   */
  biomeProgress?: BiomeProgress;
  /**
   * WP3.2: progressão RPG (XP, nível, pontos e talentos alocados). Opcional
   * no tipo para snapshots/fixtures antigos; ausência = progressão padrão
   * (nível 1, 0 XP, 1 ponto, nenhum talento).
   */
  progression?: Progression;
  /**
   * WP3.1: alas da Base desbloqueadas (Ala 1 sempre presente). Opcional para
   * fixtures antigas; ausência = `[1]`.
   */
  baseWings?: BaseWings;
  /** WP3.1: buff pré-raid ativo comprado no Médico (Ala 3), ou `null`. */
  preRaidBuff?: PreRaidBuff | null;
  /**
   * P5.3: Pet/Mini-Drone desbloqueado (cofre seguro 2×2). Opcional apenas
   * para snapshots/fixtures antigos; o `InventorySystem` sempre publica o
   * booleano real e a ausência é lida como `false` (bloqueado).
   */
  petUnlocked?: boolean;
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

/**
 * WP1.1: estado da extração sob pressão publicado no snapshot de 10 Hz.
 *
 * Espelha `ExtractionStatePayload` (event bus) para o HUD React ler sem
 * assinar eventos por frame. `phase` nunca é `idle` (nesse caso o campo
 * `extraction` é `null`).
 */
export interface RunExtractionState {
  readonly id: string;
  readonly variant: ExtractionVariant;
  readonly phase: Exclude<ExtractionPhase, 'idle'>;
  readonly heldMs: number;
  readonly totalMs: number;
  readonly remainingMs: number;
  readonly progress: number;
  readonly hostileWarning: boolean;
  readonly reinforcementWave: number;
  /** WP4.11: estado de trava da extração silenciosa (`silent`); opcional. */
  readonly lockState?: SilentExtractionLockState | null;
  /** WP4.11: dica atmosférica da condição sorteada na raid; opcional. */
  readonly hint?: string | null;
  /** WP4.11: tipo do gatilho secreto; opcional para snapshots legados. */
  readonly triggerKind?: SilentTriggerKind | null;
}

/**
 * WP2.2: estado do chefe de setor para o HUD dedicado.
 * Publicado apenas quando há um boss ativo/engajado; opcional no snapshot
 * para manter compatibilidade com fixtures e saves antigos.
 */
export interface BossHudState {
  readonly id: string;
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  /** 1 = fase normal; 2 = fúria (<= 50% HP). */
  readonly phase: 1 | 2;
  readonly enraged: boolean;
  readonly engaged: boolean;
  readonly telegraphing: boolean;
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
   * WP2.3/C1b: bioma da raid em andamento (`industrial|mall|metro|labs`).
   * Opcional para snapshots/fixtures legados; ausência = `industrial`.
   */
  biome?: BiomeId;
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
  /**
   * WP1.1: extração sob pressão (alarme/embarque/silenciosa) ou `null`.
   * Opcional para snapshots/fixtures antigos continuarem compilando.
   */
  extraction?: RunExtractionState | null;
  /**
   * WP1.2: fase de perigo do relógio (1 estável, 2 alerta, 3 colapso).
   *
   * Opcional para manter snapshots/fixtures antigos compilando; a leitura deve
   * tratar ausência como `1` (`normalizeDangerPhase`). O `StatePublisher` da
   * raid publica sempre o valor real.
   */
  dangerPhase?: DangerPhase;
  /**
   * WP2.2: barra de vida do chefe de setor (Vigia de Caldeira) ou `null`.
   * Opcional para retrocompatibilidade com snapshots/fixtures antigos.
   */
  boss?: BossHudState | null;
  /**
   * WP3.3: estado da sessão da Arena de Sobrevivência (opcional; ausente fora
   * da Arena ou em snapshots/saves antigos). O HUD da Arena também lê o evento
   * retido `arena:state` no GameBus.
   */
  arena?: ArenaHudState | null;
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
