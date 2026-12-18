/**
 * Inventário real da Etapa 2 (WP5) com loadout de duas armas.
 *
 * Mantém stash 12×8, mochila 8×6, dois slots de arma (0/1) e mods, implementa
 * `InventoryPort` e executa os comandos `cmd:*` de inventário do Event Bus.
 *
 * Regras centrais:
 * - Peso carregado (P5.3/P5.5, estilo Tarkov) = mochila + cinto + equipamento
 *   vestido (armas/mods, armadura, capacete, cinto e mochila). O `safeGrid` é
 *   isento. Capacidade nominal aditiva = base 14 kg + cinto + mochila +
 *   talento; aceita até 1,0× (nominal) e rejeita acima de 1,2× (sem
 *   cinto/mochila: 14 kg / 16,8 kg).
 * - Loot/pickup entra por `addLoot`/`tryAddLootPartial` (funde pilhas,
 *   fallback no cinto sem mochila, auto-equip de arma em slot livre e coleta
 *   parcial); dividir usa `splitStack` na matemática pura.
 * - Morte (E4/P5.10): perde SEMPRE a mochila e o cinto equipados com seus
 *   conteúdos; armadura/capacete têm 45% de chance de perda e, se
 *   sobreviverem, sofrem 20%–60% de dano de durabilidade; armas equipadas
 *   nunca são perdidas, mas sofrem 20%–60% de dano. Stash, cofre do Pet,
 *   créditos e progressão são preservados. Determinístico por seed via
 *   `resolveDeathPenalty`.
 * - v0.3.2: equipamento vestível (armadura/cinto/mochila), cinto como terceira
 *   grade (3×1, só itens 1×1) e save v4 real (equipment/backpack/belt).
 * - v0.3.1: `setStashAvailable(false)` trava a stash durante a incursão;
 *   todo comando que moveria itens de/para ela é recusado sem mutação.
 * - WP2.3: `biomeProgress` é aditivo no save v4. Extrações bem-sucedidas
 *   (`run:ended` com `outcome: 'extracted'`) incrementam e desbloqueiam os
 *   destinos nos limiares 1/2/3; `cmd:unlockBiome` é a alternativa paga em CR.
 *
 * Não importa Phaser: o `GameBus` é a única ponte de I/O.
 */
import {
  BASE_WING_COSTS,
  BASE_WING_DEFINITIONS,
  DRONE_SAFE_UPGRADE_COST,
  MEDIC_BUFF_COST_CR,
  PRE_RAID_BUFF_DEFS,
  baseRepairCraftCostMultiplier,
  createDefaultBaseWings,
  countDefInBaseMaterials,
  formatBaseCost,
  isPreRaidBuffKind,
  isWingUnlocked,
  normalizeBaseWings,
  normalizePreRaidBuff,
  withWingUnlocked,
  type BaseCost,
  type BaseWings,
  type PreRaidBuff,
  type PreRaidBuffKind,
} from '../../shared/baseExpansion';
import {
  BIOMES,
  createDefaultBiomeProgress,
  isBiomeId,
  isBiomeUnlocked,
  normalizeBiomeProgress,
  unlockForBiome,
  withBiomeUnlocked,
  withExtractionRecorded,
  type BiomeId,
  type BiomeProgress,
} from '../../shared/biomes';
import {
  STARTING_CREDITS,
  formatCredits,
  getTraderOffer,
  isSellable,
  planBuy,
  sellValue,
  sellValueOf,
  type BuyDestination,
} from '../../shared/economy';
import {
  arenaReward,
  arenaXpFor,
  countArenaPasses as countArenaPassesPure,
  type ArenaEndedPayload,
  type ArenaRewardItem,
  type ArenaSettlementGrant,
  type ArenaSettlementInput,
  type ArenaSettlementResult,
} from '../../shared/arenaMath';
import {
  addCraftOutput,
  applyConsumptionSteps,
  formatDisassemblyYield,
  getCraftRecipe,
  planCraft,
  type CraftFailure,
} from '../../shared/crafting';
import {
  MULTITOOL_REQUIRED_LABEL,
  planBaseDisassembly,
  planFieldDisassembly,
  type BaseDisassemblyPlan,
  type FieldDisassemblyPlan,
  type MultitoolGrids,
} from '../../shared/disassemblyMath';
import {
  LOW_DURABILITY_RATIO,
  REPAIR_SCRAP_ITEM_ID,
  WEAPON_DURABILITY_WEAR_PER_SHOT,
  applyRepairScrapConsumption,
  getItemDurability,
  getItemMaxDurability,
  getRepairCosts,
  planRepairScrapConsumption,
  repairCostCredits,
  repairCostScrap,
  weaponDurabilitySpreadMultiplier,
  type RepairPayment,
} from '../../shared/durability';
import type { GameEventMap, ToastPayload } from '../../shared/events';
import { GameBus, gameBus } from '../../shared/gameBus';
import {
  ARENA_PASS_ITEM_ID,
  BACKPACK_GRID,
  BELT_GRID,
  ITEM_DEFS,
  KEYCARD_ITEM_ID,
  SAFE_GRID,
  SAFE_GRID_UPGRADED,
  ammoItemIdForType,
  computeCarryCapacityKg,
  getItemDef,
} from '../../shared/items';
import type {
  AmmoType,
  ContainerId,
  EquipSlot,
  EquipmentSlotId,
  GridItem,
  InventoryGrid,
  ItemDef,
  ItemId,
  ItemInstance,
} from '../../shared/items';
import {
  addItem,
  autoPlace,
  canPlace,
  canPlaceInBelt,
  carriedWeight,
  equippedWeightKg,
  findItem,
  itemAtCell,
  itemWeight,
  mergeInstanceIntoGrid,
  mergeStacksBetweenGrids,
  moveItem as moveGridItem,
  placeItem,
  removeItem,
  sortGrid as sortGridPure,
  stackMergeRoom,
  sumGridWeight,
  type EquippedWeightInput,
} from '../../shared/inventoryMath';
import type { SaveData } from '../../shared/persistence';
import {
  INITIAL_BACKPACK_KIT,
  SAVE_VERSION,
  createDefaultSave,
} from '../../shared/persistence';
import type {
  AddLootFailureReason,
  AddLootResult,
  InventoryPort,
} from '../../shared/ports';
import {
  BASIC_KIT,
  buildBasicKitGrant,
  resolveDeathPenalty,
  type BasicKitGrant,
  type DeathPenaltyResult,
} from '../../shared/raid';
import {
  isSafeEligibleDef,
  isSafeGridUpgraded,
  resolveSafeGridDimensions,
  safeRejectionReason,
} from '../../shared/safeContainer';
import { planQuickStack } from '../../shared/quickStack';
import {
  allocateSkill as allocateSkillPure,
  applyXp,
  canAllocate,
  createDefaultProgression,
  getSkillNode,
  isSkillNodeId,
  normalizeProgression,
  prerequisitesMet,
  respecCostCr,
  respecSkills as respecSkillsPure,
  skillModifiers,
  xpForRun,
  type Progression,
  type SkillModifiers,
  type XpApplication,
  type XpGainedSummary,
  type XpSource,
} from '../../shared/skills';
import { createEmptyEquipment } from '../../shared/state';
import type {
  BeltUiState,
  EquipmentState,
  InventorySummary,
  InventoryUiState,
  WeaponHudState,
  WeaponSlotHud,
  WeaponSlotIndex,
} from '../../shared/state';
import { getModDef, getWeaponDef } from '../../shared/weapons';
import type { ModDef, WeaponDef } from '../../shared/weapons';
import { effectiveWeaponStats } from '../../shared/weaponMath';
import type { SaveSink } from './SaveSystem';
import {
  effectiveMaxWeightKg,
  getWeightBand,
  kgToWeightRatio,
} from './WeightSystem';

const EQUIP_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];
const EQUIPMENT_SLOTS: readonly EquipmentSlotId[] = [
  'armor',
  'helmet',
  'belt',
  'backpack',
];
const WEIGHT_EPSILON = 1e-9;
const PET_SAFE_LOCKED_MESSAGE =
  'Cofre do Pet bloqueado: fabrique o Mini-Drone na Bancada.';
const PET_UPGRADE_LOCKED_MESSAGE =
  'Fabrique o Mini-Drone na Bancada antes de expandir o cofre.';

/** Overrides do estado candidato de equipamento para simulações de peso. */
interface EquippedWeightOverride {
  readonly weapons?: readonly (ItemInstance | null | undefined)[];
  readonly armor?: ItemInstance | null;
  readonly helmet?: ItemInstance | null;
  readonly belt?: ItemInstance | null;
  readonly backpack?: ItemInstance | null;
}

/**
 * Candidato aceito por `exceedsWeightLimit`/`weightLimitMessage`: objeto
 * parcial `{ backpack?, belt? }` (undefined mantém o equipamento atual; null
 * remove o slot) ou, por compatibilidade, um `ItemInstance | null` direto
 * interpretado como candidato de mochila.
 */
type CarryCapacityCandidate =
  | ItemInstance
  | null
  | {
      readonly belt?: ItemInstance | null;
      readonly backpack?: ItemInstance | null;
    };

/** Resultado aditivo das transações Caixa ↔ Equipamento (P5.7). */
export type ContainerTransferOutcome =
  | { readonly ok: true; readonly grid: InventoryGrid }
  | {
      readonly ok: false;
      readonly tone: ToastPayload['tone'];
      readonly message: string;
    };

/** Resultado aditivo de `tryAddLootPartial` (P5.4/BUG #1). */
export interface AddLootPartialResult {
  /** Unidades efetivamente absorvidas e commitadas. */
  readonly absorbed: number;
  /** Unidades que permaneceram no mundo (0 em coleta completa). */
  readonly remaining: number;
  /** `null` quando `remaining === 0`; senão o motivo que limitou a coleta. */
  readonly reason: AddLootFailureReason | null;
}

/** Opções internas de `addQuantityToGrid` (IDs deferidos na simulação). */
interface AddQuantityGridOptions {
  /** Alocador de ID chamado só quando uma pilha nova é efetivamente colocada. */
  readonly allocateId?: () => string;
  /** Registra a instância nova após a colocação (para materializar IDs no commit). */
  readonly onInstancePlaced?: (instance: ItemInstance) => void;
  /**
   * Instância-modelo (P5.6): preserva `durability` e `mods` ao materializar
   * novas pilhas no lugar da instância limpa `{ defId, quantity }`.
   */
  readonly template?: ItemInstance;
}

/** Plano não mutante de adição de loot (compartilhado por full/parcial). */
interface LootAdditionPlan {
  readonly def: ItemDef | null;
  /** Existe ao menos um destino estrutural (mochila, cinto 1×1 ou slot de arma). */
  readonly structuralDestination: boolean;
  /** Quantidade máxima que o teto de peso atual aceita. */
  readonly maxByWeight: number;
  /** Quantidade alvo da simulação: `min(quantity, maxByWeight)`. */
  readonly target: number;
  /** Quantidade absorvida na simulação (antes do commit). */
  readonly absorbed: number;
  readonly simulatedBackpack: InventoryGrid | null;
  readonly simulatedBelt: InventoryGrid | null;
  /** Instâncias novas colocadas em grade, com IDs de rascunho até o commit. */
  readonly newInstances: readonly ItemInstance[];
  /** Slot livre escolhido para auto-equip de arma (quando houve sobra). */
  readonly autoEquipSlot: WeaponSlotIndex | null;
  /**
   * P5.8/WP1: slot de equipamento vazio escolhido para auto-equip imediato
   * (mochila/armadura/capacete/cinto). `null` quando não houve auto-equip.
   */
  readonly autoEquipEquipmentSlot: EquipmentSlotId | null;
  /** `true` se já havia arma na mão antes do auto-equip (preserva o ativo). */
  readonly keepActiveWeapon: boolean;
  /** Modelo opcional (P5.6) para preservar durability/mods no commit. */
  readonly template: ItemInstance | null;
}

/** Snapshot de IDs para transações que precisam de rollback. */
interface InstanceIdSnapshot {
  readonly usedIds: Set<string>;
  readonly nextId: number;
}

function emptyWeaponSlot(): WeaponSlotHud {
  return {
    name: null,
    ammoType: null,
    ammoInMagazine: 0,
    magazineSize: 0,
    reserveAmmo: 0,
    attachedMods: {
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
      stock: null,
    },
  };
}

/** Prefere o índice pedido; se estiver vazio, cai no primeiro slot ocupado. */
function resolveActiveIndex(
  weapons: readonly [ItemInstance | null, ItemInstance | null],
  preferred: WeaponSlotIndex,
): WeaponSlotIndex {
  if (weapons[preferred]) {
    return preferred;
  }
  if (weapons[0]) {
    return 0;
  }
  if (weapons[1]) {
    return 1;
  }
  return preferred;
}

/** Dados voláteis que o WeaponSystem conhece e o HUD precisa exibir. */
export interface WeaponHudRuntime {
  readonly ammoInMagazine?: number;
  readonly magazineSize?: number;
  readonly reloading?: boolean;
  readonly spreadDeg?: number;
}

export interface InventorySystemOptions {
  readonly bus?: GameBus;
  /** Save já carregado (`SaveSystem.load()`); default = `createDefaultSave()`. */
  readonly initialSave?: SaveData;
  /** Destino do autosave do stash/loadout. */
  readonly saveSink?: SaveSink | null;
  /** Disparado sempre que o peso da mochila muda (WP9 liga no player). */
  readonly onWeightRatioChanged?: (ratio: number) => void;
  /**
   * Executa o efeito do consumível/explosivo. Devolver `false` cancela o
   * consumo (ex.: medkit com HP cheio).
   */
  readonly onUseItem?: (instance: ItemInstance, def: ItemDef) => boolean;
  readonly nextInstanceId?: () => string;
  readonly now?: () => Date;
}

function isEquipSlot(value: string): value is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(value);
}

function isWeaponSlotIndex(value: unknown): value is WeaponSlotIndex {
  return value === 0 || value === 1;
}

function cloneInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = {
    instanceId: instance.instanceId,
    defId: instance.defId,
    quantity: instance.quantity,
  };

  if (instance.mods) {
    const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
    for (const slot of EQUIP_SLOTS) {
      const mod = instance.mods[slot];
      if (mod) {
        mods[slot] = cloneInstance(mod);
      }
    }
    clone.mods = mods;
  }

  // P2.1: durabilidade só é copiada quando explícita; ausente continua
  // significando "cheia" (compatibilidade com saves/fixtures antigos).
  if (typeof instance.durability === 'number') {
    clone.durability = instance.durability;
  }

  // P5.12: mesma regra aditiva para as balas no carregador (0 é preservado;
  // ausente continua significando carregador cheio no 1º uso).
  if (typeof instance.ammoInMagazine === 'number') {
    clone.ammoInMagazine = instance.ammoInMagazine;
  }

  return clone;
}

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry): GridItem => ({
      instance: cloneInstance(entry.instance),
      x: entry.x,
      y: entry.y,
    })),
  };
}

function cloneEquipment(
  equipment: Partial<Record<EquipmentSlotId, ItemInstance | null>> | null | undefined,
): EquipmentState {
  return {
    armor: equipment?.armor ? cloneInstance(equipment.armor) : null,
    helmet: equipment?.helmet ? cloneInstance(equipment.helmet) : null,
    belt: equipment?.belt ? cloneInstance(equipment.belt) : null,
    backpack: equipment?.backpack ? cloneInstance(equipment.backpack) : null,
  };
}

function isEquipmentSlotId(value: string): value is EquipmentSlotId {
  return (EQUIPMENT_SLOTS as readonly string[]).includes(value);
}

function isContainerId(value: string): value is ContainerId {
  return value === 'stash' || value === 'backpack' || value === 'belt';
}

function sortedRewardItems(
  totals: ReadonlyMap<ItemId, number>,
): ArenaRewardItem[] {
  return [...totals.entries()]
    .filter(([, quantity]) => quantity > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([defId, quantity]) => ({ defId, quantity }));
}

/** Item elegível ao cinto: a grade do item precisa ser exatamente 1×1 (E3). */
function isBeltItem(instance: ItemInstance): boolean {
  const def = getItemDef(instance.defId);
  return def !== undefined && def.grid.w === 1 && def.grid.h === 1;
}

function emptyModSlots(): Record<EquipSlot, ItemInstance | null> {
  return {
    muzzle: null,
    optic: null,
    underbarrel: null,
    magazine: null,
    stock: null,
  };
}

export class InventorySystem implements InventoryPort {
  private readonly bus: GameBus;
  private readonly saveSink: SaveSink | null;
  private readonly onWeightRatioChanged: ((ratio: number) => void) | undefined;
  private readonly onUseItem: ((instance: ItemInstance, def: ItemDef) => boolean) | undefined;
  private readonly idFactory: (() => string) | undefined;
  private readonly now: () => Date;
  private readonly unsubscribers: (() => void)[] = [];
  private readonly usedIds = new Set<string>();

  private stash: InventoryGrid;
  private backpack: InventoryGrid;
  /**
   * v0.3.2 (E3) + P2.1: itens vestíveis equipados (armadura/capacete/cinto/mochila).
   * Sempre preenchido; `createEmptyEquipment()` como base.
   */
  private equipment: EquipmentState;
  /**
   * Conteúdo do cinto vestível (`null` sem cinto equipado). A grade só aceita
   * itens 1×1 e acompanha o `beltSlots` do `EquipmentDef` do cinto equipado.
   */
  private beltGrid: InventoryGrid | null;
  /**
   * WP1.4: cofre seguro do Pet (2×2; saves legados 2×1 são promovidos) —
   * persistente e fora do peso carregado. Diferente do cinto, NÃO é limpo na
   * morte/abandono.
   */
  private safeGrid: InventoryGrid;
  /** P5.3: Pet/Mini-Drone desbloqueado; bloqueado até fabricar na Bancada. */
  private petUnlocked = false;
  private weapons: [ItemInstance | null, ItemInstance | null];
  private activeIndex: WeaponSlotIndex;
  /** WP0.4: saldo de CR; persistido junto do inventário e publicado na UI. */
  private credits = STARTING_CREDITS;
  /**
   * WP2.3: extrações bem-sucedidas e destinos já liberados. Nasce do save v4
   * (campo aditivo); writer legado sem o campo cai no progresso padrão.
   */
  private biomeProgress: BiomeProgress = createDefaultBiomeProgress();
  /** WP3.2: progressão RPG (XP, nível, pontos e talentos alocados). */
  private progression: Progression = createDefaultProgression();
  /** WP3.1: alas desbloqueadas da Base (Ala 1 sempre presente). */
  private baseWings: BaseWings = createDefaultBaseWings();
  /** WP3.1: buff pré-raid comprado no Médico (consumido na próxima raid). */
  private preRaidBuff: PreRaidBuff | null = null;
  /**
   * WP3.2: resto fracionário do desgaste de arma (ex.: −15% ⇒ 0,85 por
   * disparo). `ItemInstance.durability` continua inteiro no save; o resíduo
   * é acumulado em memória e vira 1 ponto quando cruza o inteiro.
   */
  private readonly weaponWearCarry = new Map<string, number>();
  private revision = 0;
  private nextId = 0;
  /** `true` enquanto a run está ativa; persiste no save v3 (D14). */
  private raidWasActive = false;
  /**
   * v0.3.1: `false` durante a incursão (e ao voltar ao jogo), `true` no
   * abrigo e na sala de teste. Com a stash travada, todo comando que moveria
   * itens de/para ela é recusado antes de qualquer mutação.
   */
  private stashAvailable = true;

  constructor(options: InventorySystemOptions = {}) {
    this.bus = options.bus ?? gameBus;
    this.saveSink = options.saveSink ?? null;
    this.onWeightRatioChanged = options.onWeightRatioChanged;
    this.onUseItem = options.onUseItem;
    this.idFactory = options.nextInstanceId;
    this.now = options.now ?? ((): Date => new Date());

    const initialSave = options.initialSave ?? createDefaultSave({ now: this.now });
    this.stash = {
      width: initialSave.stash.width,
      height: initialSave.stash.height,
      items: initialSave.stash.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    this.weapons = [
      initialSave.loadout.weapons[0]
        ? cloneInstance(initialSave.loadout.weapons[0])
        : null,
      initialSave.loadout.weapons[1]
        ? cloneInstance(initialSave.loadout.weapons[1])
        : null,
    ];
    this.activeIndex = resolveActiveIndex(
      this.weapons,
      initialSave.loadout.activeIndex,
    );

    // v0.3.2 (E3): equipamento vestível. `parseSave` sempre devolve um v4
    // completo; um SaveData legado (testes/writers antigos) sem
    // `loadout.equipment` cai no conjunto vazio, nunca em `undefined`.
    const savedEquipment = initialSave.loadout.equipment;
    this.equipment = savedEquipment
      ? cloneEquipment(savedEquipment)
      : createEmptyEquipment();
    this.beltGrid = this.equipment.belt ? this.loadBeltGrid(initialSave) : null;

    // WP1.4: cofre do Pet. Parse sempre publica a grade; SaveData legado sem o
    // campo cai numa grade 2×2 vazia. `items` do formato serializado é
    // readonly — a desserialização abaixo devolve a grade mutável do sistema.
    this.safeGrid = this.loadSafeGrid(initialSave);
    this.petUnlocked = initialSave.petUnlocked ?? false;

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    for (const weapon of this.weapons) {
      if (weapon) {
        this.collectInstanceIds(weapon);
      }
    }
    for (const slot of EQUIPMENT_SLOTS) {
      const equipped = this.equipment[slot];
      if (equipped) {
        this.collectInstanceIds(equipped);
      }
    }
    if (this.beltGrid) {
      for (const entry of this.beltGrid.items) {
        this.collectInstanceIds(entry.instance);
      }
    }
    for (const entry of this.safeGrid.items) {
      this.collectInstanceIds(entry.instance);
    }

    // v0.3: a mochila é persistente. Boot carrega a grade do save (v3/v4);
    // um `SaveData` legado sem `backpack` cai no kit inicial de sessão.
    this.backpack = initialSave.backpack
      ? {
          width: initialSave.backpack.width,
          height: initialSave.backpack.height,
          items: initialSave.backpack.items.map((entry): GridItem => ({
            instance: cloneInstance(entry.instance),
            x: entry.x,
            y: entry.y,
          })),
        }
      : this.createInitialBackpack();
    this.raidWasActive = initialSave.raidWasActive ?? false;
    // WP0.4: save antigo/sem campo começa com 500 CR (o parse já migra; aqui
    // também cobre chamadores diretos que passam um SaveData legado).
    this.credits = initialSave.credits ?? STARTING_CREDITS;
    // WP2.3: save antigo/sem campo ⇒ industrial livre e 0 extrações.
    this.biomeProgress = normalizeBiomeProgress(
      initialSave.biomeProgress ?? createDefaultBiomeProgress(),
    );
    // WP3.2: save antigo/sem o campo ⇒ nível 1, 0 XP, 1 ponto e nenhum nó.
    this.progression = normalizeProgression(
      initialSave.progression ?? createDefaultProgression(),
    );
    // WP3.1: alas e buff pré-raid aditivos; ausência cai nos defaults.
    this.baseWings = normalizeBaseWings(
      initialSave.baseWings ?? createDefaultBaseWings(),
    );
    this.preRaidBuff = normalizePreRaidBuff(initialSave.preRaidBuff ?? null);

    for (const entry of this.backpack.items) {
      this.collectInstanceIds(entry.instance);
    }

    this.unsubscribers.push(
      this.bus.on('cmd:moveItem', (payload) => {
        this.moveItem(payload.from, payload.to, payload.instanceId, payload.x, payload.y);
      }),
      this.bus.on('cmd:equipWeapon', (payload) => {
        this.equipWeapon(payload.instanceId, payload.slot);
      }),
      this.bus.on('cmd:unequipWeapon', (payload) => {
        this.unequipWeapon(payload.slot, payload.to, payload.x, payload.y);
      }),
      this.bus.on('cmd:equipEquipment', (payload) => {
        this.equipEquipment(payload.instanceId, payload.slot);
      }),
      this.bus.on('cmd:unequipEquipment', (payload) => {
        this.unequipEquipment(payload.slot, payload.to, payload.x, payload.y);
      }),
      this.bus.on('cmd:switchWeapon', (payload) => {
        this.switchWeapon(payload.index);
      }),
      this.bus.on('cmd:attachMod', (payload) => {
        this.attachMod(payload.instanceId, payload.slot, payload.weaponSlot);
      }),
      this.bus.on('cmd:detachMod', (payload) => {
        this.detachMod(
          payload.slot,
          payload.weaponSlot,
          payload.to,
          payload.x,
          payload.y,
        );
      }),
      this.bus.on('cmd:dropMod', (payload) => {
        this.dropMod(payload.slot, payload.weaponSlot);
      }),
      this.bus.on('cmd:unloadWeapon', (payload) => {
        this.unloadWeapon(payload);
      }),
      this.bus.on('cmd:useItem', (payload) => {
        this.useItem(payload.instanceId);
      }),
      this.bus.on('cmd:discardItem', (payload) => {
        this.discardItem(payload.from, payload.instanceId);
      }),
      // WP1 P5.6: largar arma/equipamento equipado no chão durante a raid.
      this.bus.on('cmd:dropEquippedWeapon', (payload) => {
        this.dropEquippedWeapon(payload.slot);
      }),
      this.bus.on('cmd:dropEquippedEquipment', (payload) => {
        this.dropEquippedEquipment(payload.slot);
      }),
      this.bus.on('cmd:sortGrid', (payload) => {
        this.sortGrid(payload.target);
      }),
      this.bus.on('cmd:sellItem', (payload) => {
        this.sellItem(payload.instanceId, payload.from);
      }),
      this.bus.on('cmd:sellAllLoot', (payload) => {
        this.sellAllLoot(payload.from);
      }),
      this.bus.on('cmd:buyItem', (payload) => {
        this.buyItem(payload.offerId);
      }),
      this.bus.on('cmd:craftItem', (payload) => {
        this.craftItem(payload.recipeId);
      }),
      this.bus.on('cmd:disassembleItem', (payload) => {
        this.disassembleItem(payload.instanceId, payload.source);
      }),
      this.bus.on('cmd:repairItem', (payload) => {
        this.repairItem(payload.instanceId, payload.payment);
      }),
      this.bus.on('equipment:wear', (payload) => {
        this.wearEquippedDurability(
          payload.slot,
          payload.instanceId,
          payload.amount,
        );
      }),
      this.bus.on('cmd:moveSafeItem', (payload) => {
        this.moveSafeItem(payload.direction, payload.instanceId);
      }),
      this.bus.on('cmd:requestBasicKit', () => {
        this.requestBasicKit();
      }),
      this.bus.on('cmd:resetSave', () => {
        this.resetSave();
      }),
      this.bus.on('cmd:unlockBiome', (payload) => {
        this.unlockBiome(payload.biome);
      }),
      // WP3.2: comandos de progressão RPG.
      this.bus.on('cmd:allocateSkill', (payload) => {
        this.allocateSkill(payload?.nodeId);
      }),
      this.bus.on('cmd:respecSkills', () => {
        this.respecSkills();
      }),
      this.bus.on('cmd:grantXp', (payload) => {
        this.grantXp(payload?.amount, 'grant');
      }),
      // WP3.1: expansão da Base, Quick-Stack e Serviços do Médico/Drone.
      this.bus.on('cmd:unlockBaseWing', (payload) => {
        this.unlockBaseWing(payload?.wing);
      }),
      this.bus.on('cmd:upgradeDroneSafe', () => {
        this.upgradeDroneSafe();
      }),
      this.bus.on('cmd:quickStack', () => {
        this.quickStack();
      }),
      this.bus.on('cmd:medicHeal', () => {
        this.healAtMedic();
      }),
      this.bus.on('cmd:buyPreRaidBuff', (payload) => {
        this.buyPreRaidBuff(payload?.kind);
      }),
      // WP3.3: Arena — entrada consome passe atomicamente; extração credita
      // recompensas/XP sem disparar `run:ended`/`biomeProgress`.
      this.bus.on('cmd:enterArena', (payload) => {
        this.enterArena(payload?.seed);
      }),
      this.bus.on('cmd:extractArena', (payload) => {
        this.handleExtractArenaCommand(payload);
      }),
      // WP2.3/WP3.2: extração incrementa biomas; TODA run encerrada (extração
      // ou morte/timeout) concede XP conforme `xpForRun` e publica o resumo.
      this.bus.on('run:ended', (payload) => {
        this.handleRunEnded(payload);
      }),
    );

    this.publishInventory();
    this.notifyWeight();
  }

  /** Remove os listeners dos comandos (reset de cena/dispose). */
  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* InventoryPort                                                           */
  /* ---------------------------------------------------------------------- */

  countAmmo(type: AmmoType): number {
    let total = this.countAmmoInGrid(this.backpack, type);

    if (this.beltGrid) {
      total += this.countAmmoInGrid(this.beltGrid, type);
    }

    return total;
  }

  /**
   * Consome munição do cinto primeiro (acesso rápido tático) e o restante da
   * mochila (WP0.2). O cinto é persistido quando consumido; a mochila é de
   * sessão.
   */
  consumeAmmo(type: AmmoType, amount: number): boolean {
    if (!Number.isInteger(amount) || amount <= 0 || this.countAmmo(type) < amount) {
      return false;
    }

    let remaining = amount;
    let beltConsumed = 0;

    if (this.beltGrid) {
      beltConsumed = this.consumeAmmoFromGrid(this.beltGrid, type, remaining);
      remaining -= beltConsumed;
    }

    if (remaining > 0) {
      this.consumeAmmoFromGrid(this.backpack, type, remaining);
    }

    this.commit(true, beltConsumed > 0);
    return true;
  }

  private countAmmoInGrid(grid: InventoryGrid, type: AmmoType): number {
    let total = 0;

    for (const entry of grid.items) {
      const def = getItemDef(entry.instance.defId);
      if (def?.ammoType === type) {
        total += entry.instance.quantity;
      }
    }

    return total;
  }

  /**
   * Remove até `amount` unidades de munição `type` da grade, devolvendo quanto
   * foi efetivamente consumido. Entradas que zeram saem da grade.
   */
  private consumeAmmoFromGrid(
    grid: InventoryGrid,
    type: AmmoType,
    amount: number,
  ): number {
    if (amount <= 0) {
      return 0;
    }

    let remaining = amount;
    const nextItems: GridItem[] = [];

    for (const entry of grid.items) {
      if (remaining <= 0) {
        nextItems.push(entry);
        continue;
      }

      const def = getItemDef(entry.instance.defId);
      if (def?.ammoType !== type) {
        nextItems.push(entry);
        continue;
      }

      const taken = Math.min(entry.instance.quantity, remaining);
      entry.instance.quantity -= taken;
      remaining -= taken;

      if (entry.instance.quantity > 0) {
        nextItems.push(entry);
      }
    }

    grid.items = nextItems;
    return amount - remaining;
  }

  /**
   * Tenta adicionar loot à mochila (e, como fallback para itens 1×1, ao cinto
   * vestível; armas na sobra podem auto-equipar em slot livre), distinguindo o
   * motivo da falha (P5.2 #6 + P5.4/BUG #1). Atômico: em falha nenhuma grade,
   * `usedIds` ou `nextId` muda e nenhum save é agendado.
   */
  tryAddLoot(defId: string, quantity: number): AddLootResult {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { ok: false, reason: 'no_space' };
    }

    const def = getItemDef(defId);
    if (!def) {
      return { ok: false, reason: 'no_space' };
    }

    const plan = this.planLootAddition(defId, quantity);
    if (!plan.structuralDestination) {
      return { ok: false, reason: 'no_backpack' };
    }
    if (quantity > plan.maxByWeight) {
      return { ok: false, reason: 'overweight' };
    }
    if (plan.absorbed < quantity) {
      return { ok: false, reason: 'no_space' };
    }

    this.commitLootAddition(plan);
    return { ok: true };
  }

  /**
   * Variante parcial/aditiva de `tryAddLoot` (P5.4/BUG #1): absorve o máximo
   * possível respeitando espaço (mochila + pilhas parciais + cinto 1×1,
   * inclusive sem mochila equipada), peso (teto efetivo com equipamento
   * vestido) e auto-equip de arma em slot livre. Commita somente o absorvido;
   * em `absorbed === 0` não muta grades, `usedIds` nem `nextId`.
   */
  tryAddLootPartial(defId: string, quantity: number): AddLootPartialResult {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { absorbed: 0, remaining: 0, reason: null };
    }

    const def = getItemDef(defId);
    if (!def) {
      return { absorbed: 0, remaining: quantity, reason: 'no_space' };
    }

    const plan = this.planLootAddition(defId, quantity);
    if (!plan.structuralDestination) {
      return { absorbed: 0, remaining: quantity, reason: 'no_backpack' };
    }
    if (plan.target <= 0) {
      return { absorbed: 0, remaining: quantity, reason: 'overweight' };
    }
    if (plan.absorbed <= 0) {
      return { absorbed: 0, remaining: quantity, reason: 'no_space' };
    }

    this.commitLootAddition(plan);
    const remaining = quantity - plan.absorbed;
    const reason: AddLootFailureReason | null =
      remaining <= 0
        ? null
        : plan.absorbed < plan.target
          ? 'no_space'
          : 'overweight';
    return { absorbed: plan.absorbed, remaining, reason };
  }

  addLoot(defId: ItemId, quantity: number): boolean {
    return this.tryAddLoot(defId, quantity).ok;
  }

  /**
   * WP1 P5.6: coleta uma instância completa (ex.: item largado no chão na
   * raid) preservando `durability` e `mods` (inclusive no auto-equip de arma).
   * Mesma lógica transacional de `tryAddLoot`: valida estrutura, peso e
   * espaço no plano antes de alocar IDs/mutar grades.
   */
  tryAddLootInstance(instance: ItemInstance): AddLootResult {
    const quantity = instance?.quantity;
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { ok: false, reason: 'no_space' };
    }

    const def = getItemDef(instance.defId);
    if (!def) {
      return { ok: false, reason: 'no_space' };
    }

    const template = cloneInstance(instance);
    const plan = this.planLootAddition(def.id, quantity, template);
    if (!plan.structuralDestination) {
      return { ok: false, reason: 'no_backpack' };
    }
    if (quantity > plan.maxByWeight) {
      return { ok: false, reason: 'overweight' };
    }
    if (plan.absorbed < quantity) {
      return { ok: false, reason: 'no_space' };
    }

    this.commitLootAddition(plan);
    return { ok: true };
  }

  /**
   * P5.4/BUG #1: auto-equipa uma arma recebida de loot (container/caixa) no
   * primeiro slot livre (`weapons[0]` depois `weapons[1]`), preservando
   * durabilidade/mods e o `activeIndex` se já houver arma na mão. Valida peso
   * candidato (incluindo mochila/cinto/equipamento vestido) e só registra o
   * `instanceId` (remapando colisão com `usedIds`) no sucesso; em falha retorna
   * `false` sem tocar estado nem `usedIds`.
   */
  tryEquipWeaponFromLoot(instance: ItemInstance): boolean {
    const def = getItemDef(instance.defId);
    if (!def || def.category !== 'weapon' || !getWeaponDef(instance.defId)) {
      return false;
    }

    const slot: WeaponSlotIndex | null =
      this.weapons[0] === null ? 0 : this.weapons[1] === null ? 1 : null;
    if (slot === null) {
      return false;
    }

    const clone = cloneInstance(instance);
    clone.quantity = 1;
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      slot === 0 ? clone : this.weapons[0],
      slot === 1 ? clone : this.weapons[1],
    ];
    if (
      this.exceedsWeightLimit(
        this.carriedWeightWith(this.backpack, this.beltGrid, {
          weapons: candidateWeapons,
        }),
      )
    ) {
      return false;
    }

    // Só no sucesso: remapeia IDs colidentes (inclusive mods) e registra em
    // `usedIds`; IDs não colidentes são preservados.
    this.remapCollidingIds(clone, new Set<string>(), new Set<string>());

    this.weapons[slot] = clone;
    if (this.weapons[this.activeIndex] === null) {
      this.activeIndex = slot;
    }
    this.commit(true, true);
    return true;
  }

  /** Simula a adição sem tocar no estado real nem em `usedIds`/`nextId`. */
  private planLootAddition(
    defId: string,
    quantity: number,
    template?: ItemInstance,
  ): LootAdditionPlan {
    const emptyPlan = (
      overrides: Partial<LootAdditionPlan> = {},
    ): LootAdditionPlan => ({
      def: null,
      structuralDestination: false,
      maxByWeight: 0,
      target: 0,
      absorbed: 0,
      simulatedBackpack: null,
      simulatedBelt: null,
      newInstances: [],
      autoEquipSlot: null,
      autoEquipEquipmentSlot: null,
      keepActiveWeapon: false,
      template: template ? cloneInstance(template) : null,
      ...overrides,
    });

    const def = getItemDef(defId);
    if (!def || !Number.isInteger(quantity) || quantity <= 0) {
      return emptyPlan({ def: def ?? null });
    }

    // P5.8/WP1: equipamento com slot correspondente vazio tem precedência
    // sobre mochila/cinto (inclusive quando não há mochila equipada). A
    // simulação valida peso com o candidato vestido e o bônus de capacidade
    // do próprio equipamento; se não couber, o chamador recebe `overweight`
    // em vez de `no_backpack`.
    const autoEquipEquipmentSlot = this.resolveLootEquipmentAutoEquipSlot(def);
    if (autoEquipEquipmentSlot !== null) {
      return this.planLootEquipmentAutoEquip(
        def,
        quantity,
        autoEquipEquipmentSlot,
        template,
      );
    }

    const hasBackpack = this.equipment.backpack !== null;
    const isBeltEligible = def.grid.w === 1 && def.grid.h === 1;
    const beltApplicable = this.beltGrid !== null && isBeltEligible;
    const isWeapon =
      def.category === 'weapon' && getWeaponDef(defId) !== undefined;
    const freeSlot: WeaponSlotIndex | null = isWeapon
      ? this.weapons[0] === null
        ? 0
        : this.weapons[1] === null
          ? 1
          : null
      : null;
    const structuralDestination =
      hasBackpack || beltApplicable || freeSlot !== null;

    const headroom = this.getMaxCarryLimitKg() - this.getCarriedWeightKg();
    const maxByWeight =
      def.weightKg > 0
        ? Math.max(
            0,
            Math.floor((headroom + WEIGHT_EPSILON) / def.weightKg),
          )
        : Number.POSITIVE_INFINITY;

    if (!structuralDestination) {
      return emptyPlan({
        def,
        structuralDestination: false,
        maxByWeight,
      });
    }

    const target = Math.min(quantity, maxByWeight);
    if (target <= 0) {
      return emptyPlan({
        def,
        structuralDestination: true,
        maxByWeight,
        target: 0,
      });
    }

    const simulatedBackpack = hasBackpack ? cloneGrid(this.backpack) : null;
    const simulatedBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    const newInstances: ItemInstance[] = [];
    let draftSequence = 0;
    const draftOptions: AddQuantityGridOptions = {
      allocateId: () => `__draft-${draftSequence++}`,
      onInstancePlaced: (placed) => {
        newInstances.push(placed);
      },
      ...(template ? { template } : {}),
    };

    let remaining = target;
    // P6.5/WP2: para empilháveis 1×1 elegíveis ao cinto, completar primeiro
    // stacks existentes no cinto (maior→menor, somente merge, sem abrir slot),
    // depois stacks existentes na mochila (maior→menor), depois criar novos
    // stacks na mochila e só então usar o cinto como fallback de espaço. O
    // restante (não elegível ao cinto ou `stackMax <= 1`) mantém o fluxo
    // legado mochila → cinto. Os merges não alocam IDs nem registram
    // `newInstances`; apenas pilhas novas passam por `addQuantityToGrid`.
    const beltPriorityStack =
      isBeltEligible && simulatedBelt !== null && def.stackMax > 1;
    if (beltPriorityStack) {
      const mergeTemp: ItemInstance = {
        instanceId: '__draft-merge',
        defId: def.id,
        quantity: remaining,
      };
      if (simulatedBelt) {
        remaining = mergeInstanceIntoGrid(
          simulatedBelt,
          mergeTemp,
        ).remainingQuantity;
      }
      if (remaining > 0 && simulatedBackpack) {
        remaining = mergeInstanceIntoGrid(
          simulatedBackpack,
          mergeTemp,
        ).remainingQuantity;
      }
      if (remaining > 0 && simulatedBackpack) {
        remaining = this.addQuantityToGrid(
          simulatedBackpack,
          def.id,
          remaining,
          draftOptions,
        );
      }
      if (remaining > 0 && simulatedBelt) {
        remaining = this.addQuantityToGrid(
          simulatedBelt,
          def.id,
          remaining,
          draftOptions,
        );
      }
    } else {
      if (simulatedBackpack) {
        remaining = this.addQuantityToGrid(
          simulatedBackpack,
          def.id,
          remaining,
          draftOptions,
        );
      }
      if (remaining > 0 && simulatedBelt && isBeltEligible) {
        remaining = this.addQuantityToGrid(
          simulatedBelt,
          def.id,
          remaining,
          draftOptions,
        );
      }
    }

    let autoEquipSlot: WeaponSlotIndex | null = null;
    if (remaining > 0 && isWeapon && freeSlot !== null) {
      autoEquipSlot = freeSlot;
      remaining -= 1;
    }

    return {
      def,
      structuralDestination,
      maxByWeight,
      target,
      absorbed: target - remaining,
      simulatedBackpack,
      simulatedBelt,
      newInstances,
      autoEquipSlot,
      autoEquipEquipmentSlot: null,
      keepActiveWeapon: this.weapons[this.activeIndex] !== null,
      template: template ? cloneInstance(template) : null,
    };
  }

  /**
   * P5.8/WP1: slot de equipamento elegível para auto-equip imediato do loot,
   * ou `null` se o item não é equipamento vestível, o slot já está ocupado ou
   * a definição não fornece a estrutura necessária (grade de mochila).
   */
  private resolveLootEquipmentAutoEquipSlot(
    def: ItemDef,
  ): EquipmentSlotId | null {
    if (def.category !== 'equipment' || !def.equipment) {
      return null;
    }

    const slot = def.equipment.slot;
    if (!isEquipmentSlotId(slot) || this.equipment[slot] !== null) {
      return null;
    }

    if (slot === 'backpack') {
      const grid = def.equipment.backpackGrid;
      if (
        !grid ||
        !Number.isInteger(grid.w) ||
        !Number.isInteger(grid.h) ||
        grid.w <= 0 ||
        grid.h <= 0
      ) {
        return null;
      }
    }

    if (slot === 'belt') {
      const slots = def.equipment.beltSlots ?? BELT_GRID.w;
      if (!Number.isInteger(slots) || slots <= 0) {
        return null;
      }
    }

    return slot;
  }

  /**
   * P5.8/WP1: simula o auto-equip de equipamento vestível no slot vazio sem
   * mutar estado/IDs. A primeira unidade é absorvida pelo slot equipado; o
   * excedente (se `quantity > 1`) tenta as grades resultantes já com o bônus
   * de capacidade do equipamento candidato.
   */
  private planLootEquipmentAutoEquip(
    def: ItemDef,
    quantity: number,
    slot: EquipmentSlotId,
    template?: ItemInstance,
  ): LootAdditionPlan {
    const candidate = template
      ? cloneInstance(template)
      : { instanceId: '', defId: def.id, quantity: 1 };
    candidate.quantity = 1;

    const candidateEquipment: EquipmentState = {
      armor: slot === 'armor' ? candidate : this.equipment.armor,
      helmet: slot === 'helmet' ? candidate : this.equipment.helmet,
      belt: slot === 'belt' ? candidate : this.equipment.belt,
      backpack: slot === 'backpack' ? candidate : this.equipment.backpack,
    };

    let simulatedBackpack: InventoryGrid | null;
    if (slot === 'backpack') {
      const grid = def.equipment?.backpackGrid;
      if (!grid) {
        return {
          def,
          structuralDestination: false,
          maxByWeight: 0,
          target: 0,
          absorbed: 0,
          simulatedBackpack: null,
          simulatedBelt: null,
          newInstances: [],
          autoEquipSlot: null,
          autoEquipEquipmentSlot: null,
          keepActiveWeapon: false,
          template: template ? cloneInstance(template) : null,
        };
      }
      simulatedBackpack = { width: grid.w, height: grid.h, items: [] };
    } else if (this.equipment.backpack !== null) {
      simulatedBackpack = cloneGrid(this.backpack);
    } else {
      simulatedBackpack = null;
    }

    let simulatedBelt: InventoryGrid | null;
    if (slot === 'belt') {
      const slots = def.equipment?.beltSlots ?? BELT_GRID.w;
      simulatedBelt = { width: slots, height: 1, items: [] };
    } else {
      simulatedBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    }

    // Sem mochila equipada não há grade a preservar, mas o peso atual ainda
    // inclui `this.backpack` (mesma convenção de `getCarriedWeightKg`).
    const candidateWeight = this.carriedWeightWith(
      simulatedBackpack ?? this.backpack,
      simulatedBelt,
      candidateEquipment,
    );
    const limitKg = this.getCarryLimitKgForCandidate(candidateEquipment);
    const maxByWeight =
      candidateWeight > limitKg + WEIGHT_EPSILON
        ? 0
        : def.weightKg > 0
          ? 1 +
            Math.max(
              0,
              Math.floor(
                (limitKg - candidateWeight + WEIGHT_EPSILON) / def.weightKg,
              ),
            )
          : Number.POSITIVE_INFINITY;

    if (maxByWeight <= 0) {
      return {
        def,
        structuralDestination: true,
        maxByWeight: 0,
        target: 0,
        absorbed: 0,
        simulatedBackpack: null,
        simulatedBelt: null,
        newInstances: [],
        autoEquipSlot: null,
        autoEquipEquipmentSlot: slot,
        keepActiveWeapon: false,
        template: template ? cloneInstance(template) : null,
      };
    }

    const target = Math.min(quantity, maxByWeight);
    const newInstances: ItemInstance[] = [];
    let draftSequence = 0;
    const draftOptions: AddQuantityGridOptions = {
      allocateId: () => `__draft-${draftSequence++}`,
      onInstancePlaced: (placed) => {
        newInstances.push(placed);
      },
      ...(template ? { template } : {}),
    };

    // A primeira unidade ocupa o slot de equipamento; o restante (se houver)
    // usa as grades resultantes, já com a nova capacidade de carga.
    let remaining = target - 1;
    if (remaining > 0 && simulatedBackpack) {
      remaining = this.addQuantityToGrid(
        simulatedBackpack,
        def.id,
        remaining,
        draftOptions,
      );
    }
    if (
      remaining > 0 &&
      simulatedBelt &&
      def.grid.w === 1 &&
      def.grid.h === 1
    ) {
      remaining = this.addQuantityToGrid(
        simulatedBelt,
        def.id,
        remaining,
        draftOptions,
      );
    }

    return {
      def,
      structuralDestination: true,
      maxByWeight,
      target,
      absorbed: target - remaining,
      simulatedBackpack,
      simulatedBelt,
      newInstances,
      autoEquipSlot: null,
      autoEquipEquipmentSlot: slot,
      keepActiveWeapon: false,
      template: template ? cloneInstance(template) : null,
    };
  }

  /** Materializa IDs e aplica um plano já validado (muta estado só aqui). */
  private commitLootAddition(plan: LootAdditionPlan): void {
    if (plan.absorbed <= 0 || !plan.def) {
      return;
    }

    for (const instance of plan.newInstances) {
      instance.instanceId = this.createInstanceId();
      this.remapNestedModIds(instance);
    }

    if (plan.autoEquipSlot !== null) {
      let weapon: ItemInstance;
      if (plan.template) {
        weapon = cloneInstance(plan.template);
        weapon.instanceId = this.createInstanceId();
        weapon.quantity = 1;
        this.remapNestedModIds(weapon);
      } else {
        weapon = {
          instanceId: this.createInstanceId(),
          defId: plan.def.id,
          quantity: 1,
        };
      }
      this.weapons[plan.autoEquipSlot] = weapon;
      if (!plan.keepActiveWeapon) {
        this.activeIndex = plan.autoEquipSlot;
      }
    }

    if (plan.autoEquipEquipmentSlot !== null) {
      let equipped: ItemInstance;
      if (plan.template) {
        equipped = cloneInstance(plan.template);
        equipped.quantity = 1;
        // P5.6/WP1: preserva o ID original quando livre e remapeia colisões
        // (inclusive mods aninhados) via `createInstanceId` só no commit.
        this.remapCollidingIds(equipped, new Set<string>(), new Set<string>());
      } else {
        equipped = {
          instanceId: this.createInstanceId(),
          defId: plan.def.id,
          quantity: 1,
        };
      }
      this.equipment[plan.autoEquipEquipmentSlot] = equipped;
    }

    if (plan.simulatedBackpack && this.equipment.backpack !== null) {
      this.backpack = plan.simulatedBackpack;
    }
    if (plan.simulatedBelt) {
      this.beltGrid = plan.simulatedBelt;
    }

    const autoEquipped =
      plan.autoEquipSlot !== null || plan.autoEquipEquipmentSlot !== null;
    this.commit(true, autoEquipped);
    if (plan.autoEquipEquipmentSlot !== null) {
      this.toast('success', `Equipado: ${plan.def.name}.`);
    }
  }

  /**
   * Remapeia IDs dos mods aninhados (P5.6) depois que o ID raiz já foi
   * materializado; mods sem colisão mantêm o ID original.
   */
  private remapNestedModIds(instance: ItemInstance): void {
    if (!instance.mods) {
      return;
    }
    const seen = new Set<string>();
    for (const slot of EQUIP_SLOTS) {
      const mod = instance.mods[slot];
      if (mod) {
        this.remapCollidingIds(mod, new Set<string>(), seen);
      }
    }
  }

  getEquippedWeapon(): ItemInstance | null {
    return this.weapons[this.activeIndex];
  }

  getWeaponSlots(): readonly [ItemInstance | null, ItemInstance | null] {
    return [this.weapons[0], this.weapons[1]];
  }

  getActiveWeaponSlot(): WeaponSlotIndex {
    return this.activeIndex;
  }

  getAttachedMods(): Readonly<Record<EquipSlot, ItemInstance | null>> {
    const slots = emptyModSlots();
    const mods = this.getEquippedWeapon()?.mods;

    if (mods) {
      for (const slot of EQUIP_SLOTS) {
        slots[slot] = mods[slot] ?? null;
      }
    }

    return slots;
  }

  /* ---------------------------------------------------------------------- */
  /* Comandos de inventário                                                  */
  /* ---------------------------------------------------------------------- */

  moveItem(
    from: ContainerId,
    to: ContainerId,
    instanceId: string,
    x?: number,
    y?: number,
  ): boolean {
    if (!isContainerId(from) || !isContainerId(to)) {
      this.toast('error', 'Origem/destino de movimento inválido.');
      return false;
    }

    // v0.3.1: com a stash travada, qualquer movimento que a envolva é
    // recusado — inclusive reorganizar dentro dela — sem tocar nas grades.
    if (!this.stashAvailable && (from === 'stash' || to === 'stash')) {
      this.stashLockedToast();
      return false;
    }

    if ((from === 'belt' || to === 'belt') && !this.beltGrid) {
      this.toast('warning', 'Nenhum cinto equipado.');
      return false;
    }

    const sourceGrid = this.gridFor(from);
    const targetGrid = this.gridFor(to);
    if (!sourceGrid || !targetGrid) {
      this.toast('warning', 'Nenhum cinto equipado.');
      return false;
    }

    if (from === to) {
      // WP0.2: soltar uma pilha sobre outra do mesmo defId empilha (MERGE) em
      // vez de trocar. Tem precedência sobre o swap.
      if (x !== undefined && y !== undefined) {
        const sourceEntry = findItem(sourceGrid, instanceId);
        const mergeCandidate = itemAtCell(sourceGrid, x, y, instanceId);
        if (
          sourceEntry &&
          mergeCandidate &&
          stackMergeRoom(sourceEntry.instance, mergeCandidate.instance) > 0
        ) {
          const merged = mergeStacksBetweenGrids({
            from: sourceGrid,
            to: sourceGrid,
            sourceInstanceId: instanceId,
            targetInstanceId: mergeCandidate.instance.instanceId,
          });
          if (merged.moved > 0) {
            this.commit(false, from === 'stash' || from === 'belt');
            return true;
          }
        }
      }

      // Destino ocupado por outro item: tenta a troca atômica antes do move.
      const swap = this.simulateSwap(sourceGrid, instanceId, x, y);
      if (swap === 'no-space') {
        this.toast('warning', 'Não cabe nessa posição.');
        return false;
      }
      if (swap !== 'none') {
        this.setGrid(from, swap);
        this.commit(false, from === 'stash' || from === 'belt');
        return true;
      }

      if (!moveGridItem(sourceGrid, sourceGrid, instanceId, x, y)) {
        this.toast('warning', 'Não cabe nessa posição.');
        return false;
      }

      this.commit(false, from === 'stash' || from === 'belt');
      return true;
    }

    const entry = findItem(sourceGrid, instanceId);
    if (!entry) {
      this.toast('error', `Item não encontrado ${this.containerLabel(from)}.`);
      return false;
    }

    // Cinto só carrega itens 1×1 (guard puro `canPlaceInBelt`).
    if (to === 'belt' && !isBeltItem(entry.instance)) {
      this.toast('warning', 'O cinto só aceita itens 1×1.');
      return false;
    }

    const hasTarget = x !== undefined && y !== undefined;
    const sourceDef = getItemDef(entry.instance.defId);

    /**
     * Empilhamento entre grades (WP0.2). O teto de unidades considera o peso
     * carregado: tirar da stash aumenta mochila + cinto; entre mochila/cinto o
     * total não muda.
     */
    if (sourceDef && sourceDef.stackMax > 1) {
      const mergeCapacity = this.mergeWeightCapacity(from, to, sourceDef);

      if (hasTarget) {
        const mergeCandidate = itemAtCell(targetGrid, x, y, instanceId);
        if (
          mergeCandidate &&
          stackMergeRoom(entry.instance, mergeCandidate.instance) > 0
        ) {
          if (mergeCapacity <= 0) {
            this.toast('warning', this.weightLimitMessage());
            return false;
          }

          const merged = mergeStacksBetweenGrids({
            from: sourceGrid,
            to: targetGrid,
            sourceInstanceId: instanceId,
            targetInstanceId: mergeCandidate.instance.instanceId,
            maxQuantity: mergeCapacity,
          });

          if (merged.moved > 0) {
            this.commit(
              from === 'stash' || to === 'stash',
              from === 'stash' ||
                to === 'stash' ||
                from === 'belt' ||
                to === 'belt',
            );
            return true;
          }
        }
      } else {
        // Transferência rápida: completar pilhas parciais do destino antes de
        // alocar uma célula nova.
        const capacity = mergeCapacity;
        if (capacity <= 0) {
          this.toast('warning', this.weightLimitMessage());
          return false;
        }

        const originalQuantity = entry.instance.quantity;
        const merged = mergeInstanceIntoGrid(targetGrid, entry.instance, capacity);
        let remaining = entry.instance.quantity;
        const wholeFitsByWeight =
          !Number.isFinite(capacity) || originalQuantity <= capacity;

        if (remaining > 0 && wholeFitsByWeight) {
          const placement = autoPlace(targetGrid, entry.instance);
          if (placement) {
            removeItem(sourceGrid, instanceId);
            targetGrid.items.push({
              instance: entry.instance,
              x: placement.x,
              y: placement.y,
            });
            remaining = 0;
          }
        } else if (remaining <= 0) {
          removeItem(sourceGrid, instanceId);
        }

        if (merged.mergedQuantity > 0 || remaining === 0) {
          this.commit(
            from === 'stash' || to === 'stash',
            from === 'stash' ||
              to === 'stash' ||
              from === 'belt' ||
              to === 'belt',
          );
          return true;
        }
      }
    }

    // Tirar da stash aumenta o peso carregado (mochila + cinto). Entre
    // mochila e cinto o total não muda.
    if (from === 'stash') {
      const projectedWeight =
        this.getCarriedWeightKg() + itemWeight(entry.instance, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight)) {
        this.toast('warning', this.weightLimitMessage());
        return false;
      }
    }

    const fits =
      to === 'belt'
        ? hasTarget
          ? canPlaceInBelt(targetGrid, entry.instance, x, y)
          : autoPlace(targetGrid, entry.instance) !== null
        : hasTarget
          ? canPlace(targetGrid, entry.instance, x, y)
          : autoPlace(targetGrid, entry.instance) !== null;

    if (!fits || !moveGridItem(sourceGrid, targetGrid, instanceId, x, y)) {
      this.toast('warning', this.containerSpaceMessage(to));
      return false;
    }

    const weightChanged = from === 'stash' || to === 'stash';
    const persist = from === 'stash' || to === 'stash' || from === 'belt' || to === 'belt';
    this.commit(weightChanged, persist);
    return true;
  }

  /**
   * Unidades que o destino aceita pelo peso carregado (teto efetivo do
   * operador: base + cinto + mochila + talento) num MERGE. Só restringe quando
   * o item sai da stash para mochila/cinto; entre grades carregadas o peso
   * total não muda.
   */
  private mergeWeightCapacity(from: ContainerId, to: ContainerId, def: ItemDef): number {
    if (from !== 'stash' || to === 'stash') {
      return Number.POSITIVE_INFINITY;
    }

    if (def.weightKg <= 0) {
      return Number.POSITIVE_INFINITY;
    }

    const headroom = this.getMaxCarryLimitKg() - this.getCarriedWeightKg();
    return Math.max(0, Math.floor((headroom + WEIGHT_EPSILON) / def.weightKg));
  }

  /**
   * `ORDENAR` (WP0.2): consolida pilhas, ordena por categoria e reempacota via
   * `sortGrid`. Falha atômica: se o novo layout não couber, mantém o anterior.
   */
  sortGrid(target: 'stash' | 'backpack'): boolean {
    if (target === 'stash') {
      if (!this.stashAvailable) {
        this.stashLockedToast();
        return false;
      }

      const sorted = sortGridPure(this.stash);
      if (!sorted) {
        this.toast('warning', 'Não foi possível reorganizar a stash sem perder itens.');
        return false;
      }

      this.stash = sorted;
      this.commit(false, true);
      return true;
    }

    const sorted = sortGridPure(this.backpack);
    if (!sorted) {
      this.toast('warning', 'Não foi possível reorganizar a mochila sem perder itens.');
      return false;
    }

    this.backpack = sorted;
    // Persiste sempre que possível; dentro da raid a mochila é de sessão.
    this.commit(false, !this.raidWasActive);
    return true;
  }

  /**
   * Equipa armadura/cinto/mochila (v0.3.2, E3; P6.4: também do cinto) a partir
   * da mochila, do cinto ou da stash (respeitando `stashAvailable`).
   *
   * Regras atômicas:
   * - valida `EquipmentDef` × `slot` (item de armadura só entra em armor etc.);
   * - o item substituído volta para a mochila (`autoPlace`); sem espaço, nada
   *   muda e o comando é recusado;
   * - mochila nova só é aceita se o conteúdo ATUAL couber na grade dela
   *   (`backpackGrid`); trocar para grade menor realoca via `autoPlace`;
   * - equipar cinto cria a grade `BELT_GRID` (preservando o conteúdo atual ao
   *   trocar por um cinto de mesmo tamanho).
   */
  equipEquipment(instanceId: string, slot: EquipmentSlotId): boolean {
    if (!isEquipmentSlotId(slot)) {
      this.toast('error', `Slot de equipamento inválido: ${String(slot)}.`);
      return false;
    }

    if (this.equipment[slot]?.instanceId === instanceId) {
      return true;
    }

    const backpackEntry = findItem(this.backpack, instanceId);
    const beltEntry =
      !backpackEntry && this.beltGrid
        ? findItem(this.beltGrid, instanceId)
        : undefined;
    const stashEntry =
      !backpackEntry && !beltEntry ? findItem(this.stash, instanceId) : undefined;
    const entry = backpackEntry ?? beltEntry ?? stashEntry;

    if (!entry) {
      this.toast('error', 'Equipamento não encontrado no inventário.');
      return false;
    }

    // v0.3.1: equipar puxando da stash move o item para fora dela.
    if (!backpackEntry && !beltEntry && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'equipment' || !def.equipment) {
      this.toast('error', 'O item selecionado não é um equipamento.');
      return false;
    }

    if (def.equipment.slot !== slot) {
      this.toast('error', `${def.name} não é equipamento de ${slot}.`);
      return false;
    }

    if (slot === 'backpack' && !def.equipment.backpackGrid) {
      this.toast('error', `${def.name} não define uma grade de mochila.`);
      return false;
    }

    const weightBefore = this.getCarriedWeightKg();

    // Grade da mochila simulada, já sem o item que está sendo equipado.
    let workingBackpack = cloneGrid(this.backpack);
    let workingStash = this.stash;
    let workingBelt = this.beltGrid;

    if (backpackEntry) {
      removeItem(workingBackpack, instanceId);
    } else if (beltEntry) {
      workingBelt = cloneGrid(this.beltGrid as InventoryGrid);
      removeItem(workingBelt, instanceId);
    } else {
      const simulatedStash = cloneGrid(this.stash);
      removeItem(simulatedStash, instanceId);
      workingStash = simulatedStash;
    }

    // Equipar mochila: a nova grade precisa comportar o conteúdo atual.
    if (slot === 'backpack') {
      const targetSize = def.equipment.backpackGrid;
      if (!targetSize) {
        this.toast('error', `${def.name} não define uma grade de mochila.`);
        return false;
      }

      if (
        targetSize.w !== workingBackpack.width ||
        targetSize.h !== workingBackpack.height
      ) {
        const rebuilt = this.rebuildGrid(
          workingBackpack.items,
          targetSize.w,
          targetSize.h,
          false,
        );
        if (!rebuilt) {
          this.toast('warning', 'Esvazie a mochila antes de trocar.');
          return false;
        }
        workingBackpack = rebuilt;
      }
    }

    // O item substituído volta para a mochila, sem espaço ⇒ tenta o cinto se
    // o item veio do cinto (paridade P6.4); sem nenhum espaço, recusa atômica.
    const previous = this.equipment[slot];
    if (previous) {
      const result = addItem(workingBackpack, cloneInstance(previous));
      if (result.remainingQuantity > 0) {
        let storedInBelt = false;
        if (beltEntry && workingBelt && isBeltItem(previous)) {
          const beltResult = addItem(workingBelt, cloneInstance(previous));
          storedInBelt = beltResult.remainingQuantity <= 0;
        }
        if (!storedInBelt) {
          this.toast('warning', 'Sem espaço na mochila para o item substituído.');
          return false;
        }
      }
    }

    // Cinto: cria/preserva a grade vestível (3×1 no cinto básico).
    if (slot === 'belt') {
      const slots = def.equipment.beltSlots ?? BELT_GRID.w;
      const needsRebuild =
        !workingBelt || workingBelt.width !== slots || workingBelt.height !== 1;

      if (needsRebuild) {
        const rebuilt = this.rebuildGrid(
          workingBelt ? workingBelt.items : [],
          slots,
          1,
          true,
        );
        if (!rebuilt) {
          this.toast('warning', 'Esvazie o cinto antes de trocar.');
          return false;
        }
        workingBelt = rebuilt;
      }
    }

    const candidateEquipment: EquipmentState = {
      armor: slot === 'armor' ? entry.instance : this.equipment.armor,
      helmet: slot === 'helmet' ? entry.instance : this.equipment.helmet,
      belt: slot === 'belt' ? entry.instance : this.equipment.belt,
      backpack: slot === 'backpack' ? entry.instance : this.equipment.backpack,
    };
    if (
      this.exceedsWeightLimit(
        this.carriedWeightWith(workingBackpack, workingBelt, candidateEquipment),
        candidateEquipment,
      )
    ) {
      this.toast('warning', this.weightLimitMessage(candidateEquipment));
      return false;
    }

    this.backpack = workingBackpack;
    this.stash = workingStash;
    this.equipment[slot] = entry.instance;
    if (slot === 'belt' || beltEntry) {
      this.beltGrid = workingBelt;
    }

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    this.toast('success', `Equipado: ${def.name}.`);
    return true;
  }

  /**
   * Desequipa armadura/cinto/mochila (v0.3.2, E3). Mochila e cinto só saem
   * VAZIOS.
   *
   * Destino do item (F1 — nunca cair numa grade invisível):
   * 1. mochila — SOMENTE quando ela continua equipada (`slot !== 'backpack'`);
   * 2. stash — somente quando `stashAvailable`;
   * 3. nenhum destino ⇒ recusa com toast e sem mutação.
   *
   * Desequipar a própria mochila nunca escreve na grade dela (a UI a esconde
   * sem mochila equipada): o item vai para a stash — na incursão, a troca é
   * recusada (só no abrigo).
   */
  unequipEquipment(
    slot: EquipmentSlotId,
    to?: ContainerId,
    x?: number,
    y?: number,
  ): boolean {
    if (!isEquipmentSlotId(slot)) {
      this.toast('error', `Slot de equipamento inválido: ${String(slot)}.`);
      return false;
    }

    const item = this.equipment[slot];
    if (!item) {
      this.toast('info', 'Nenhum equipamento nesse slot.');
      return false;
    }

    if (slot === 'backpack' && this.backpack.items.length > 0) {
      this.toast(
        'warning',
        'Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO.',
      );
      return false;
    }

    if (slot === 'belt' && this.beltGrid && this.beltGrid.items.length > 0) {
      this.toast('warning', 'Esvazie o cinto antes de desequipar.');
      return false;
    }

    const def = getItemDef(item.defId);
    const name = def?.name ?? item.defId;
    const weightBefore = this.getCarriedWeightKg();
    const hasExplicitDestination =
      to !== undefined || x !== undefined || y !== undefined;

    // P5.7: destino explícito (drag para container/célula) é uma transação
    // atômica separada; sem `to/x/y` mantém integralmente o fluxo legado.
    if (hasExplicitDestination) {
      const destination: ContainerId = to ?? 'backpack';
      if (!isContainerId(destination)) {
        this.toast('error', `Destino de equipamento inválido: ${String(destination)}.`);
        return false;
      }

      if ((x === undefined) !== (y === undefined)) {
        this.toast('warning', 'Destino inválido na grade.');
        return false;
      }

      if (destination === 'stash' && !this.stashAvailable) {
        this.stashLockedToast();
        return false;
      }

      if (destination === 'belt') {
        if (slot === 'belt') {
          this.toast('warning', 'Não é possível guardar o cinto nele mesmo.');
          return false;
        }
        if (!this.beltGrid) {
          this.toast('warning', 'Nenhum cinto equipado.');
          return false;
        }
        if (!isBeltItem(item)) {
          this.toast('warning', 'O cinto só aceita itens 1×1.');
          return false;
        }
      }

      if (destination === 'backpack' && slot === 'backpack') {
        this.toast('warning', 'Não é possível guardar a mochila na própria mochila.');
        return false;
      }

      const baseGrid =
        destination === 'backpack'
          ? this.backpack
          : destination === 'stash'
            ? this.stash
            : this.beltGrid;
      if (!baseGrid) {
        this.toast('warning', 'Nenhum cinto equipado.');
        return false;
      }

      const simulated = this.placeItemCopy(
        baseGrid,
        item,
        x,
        y,
        destination === 'belt',
      );
      if (!simulated) {
        this.toast(
          'warning',
          x !== undefined && y !== undefined
            ? 'Não cabe nessa posição.'
            : this.containerSpaceMessage(destination),
        );
        return false;
      }

      if (destination !== 'stash') {
        const overrides: EquippedWeightOverride =
          slot === 'armor'
            ? { armor: null }
            : slot === 'helmet'
              ? { helmet: null }
              : slot === 'belt'
                ? { belt: null }
                : { backpack: null };
        const capacityCandidate: CarryCapacityCandidate = {
          belt: slot === 'belt' ? null : this.equipment.belt,
          backpack: slot === 'backpack' ? null : this.equipment.backpack,
        };
        const workingBackpack = destination === 'backpack' ? simulated : this.backpack;
        const workingBelt =
          slot === 'belt'
            ? null
            : destination === 'belt'
              ? simulated
              : this.beltGrid;
        const projectedWeight = this.carriedWeightWith(
          workingBackpack,
          workingBelt,
          overrides,
        );
        if (this.exceedsWeightLimit(projectedWeight, capacityCandidate)) {
          this.toast('warning', this.weightLimitMessage(capacityCandidate));
          return false;
        }
      }

      this.setGrid(destination, simulated);
      this.equipment[slot] = null;
      if (slot === 'belt') {
        this.beltGrid = null;
      }

      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      this.toast('success', `Desequipado: ${name}.`);
      return true;
    }

    // WP1 P5.6: na raid, desequipar uma mochila vazia larga-a no chão em vez
    // de recusar pela stash travada; a capacidade base volta a derivar de null.
    if (slot === 'backpack' && !this.stashAvailable) {
      const dropped = cloneInstance(item);
      this.equipment.backpack = null;
      this.backpack.items = [];
      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      this.toast('info', `Mochila largada no chão: ${name}.`);
      this.bus.emit('inventory:itemDropped', { instance: dropped });
      return true;
    }

    const canUseBackpack = slot !== 'backpack' && this.equipment.backpack !== null;
    // Capacidade candidata sem o equipamento removido (desequipar cinto tira
    // o bônus dele antes de validar o peso do item guardado).
    const capacityCandidate = {
      belt: slot === 'belt' ? null : this.equipment.belt,
      backpack:
        slot === 'backpack' ? null : this.equipment.backpack,
    };

    if (canUseBackpack) {
      const unequippedEquipment = this.getEquippedWeightInput({
        armor: slot === 'armor' ? null : this.equipment.armor,
        helmet: slot === 'helmet' ? null : this.equipment.helmet,
        belt: slot === 'belt' ? null : this.equipment.belt,
        backpack: this.equipment.backpack,
      });
      const backpackCandidate = this.storeInGrid(
        'backpack',
        item,
        this.backpack,
        unequippedEquipment,
        capacityCandidate,
      );
      if (backpackCandidate) {
        this.backpack = backpackCandidate;
        this.finishUnequip(slot, name, weightBefore);
        return true;
      }
    }

    if (this.stashAvailable) {
      const stashCandidate = this.storeInGrid(
        'stash',
        item,
        this.stash,
        undefined,
        capacityCandidate,
      );
      if (stashCandidate) {
        this.stash = stashCandidate;
        this.finishUnequip(slot, name, weightBefore);
        return true;
      }
    }

    this.toast('warning', this.unequipFailureMessage(slot, canUseBackpack));
    return false;
  }

  /**
   * Coloca uma cópia validada do item numa cópia da grade destino (célula
   * exata quando `x`/`y` informados; `autoPlace` caso contrário). Devolve a
   * grade simulada ou `null` sem mutar a original.
   */
  private placeItemCopy(
    baseGrid: InventoryGrid,
    instance: ItemInstance,
    x: number | undefined,
    y: number | undefined,
    beltOnly = false,
  ): InventoryGrid | null {
    if ((x === undefined) !== (y === undefined)) {
      return null;
    }

    const simulated = cloneGrid(baseGrid);
    const copy = cloneInstance(instance);

    if (x !== undefined && y !== undefined) {
      const fits = beltOnly
        ? canPlaceInBelt(simulated, copy, x, y)
        : canPlace(simulated, copy, x, y);
      if (!fits || !placeItem(simulated, copy, x, y)) {
        return null;
      }
      return simulated;
    }

    const placement = autoPlace(simulated, copy);
    if (!placement || !placeItem(simulated, copy, placement.x, placement.y)) {
      return null;
    }
    return simulated;
  }

  private finishUnequip(
    slot: EquipmentSlotId,
    name: string,
    weightBefore: number,
  ): void {
    this.equipment[slot] = null;
    if (slot === 'belt') {
      this.beltGrid = null;
    }
    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    this.toast('success', `Desequipado: ${name}.`);
  }

  /** Motivo da recusa ao desequipar, por caso (F1). */
  private unequipFailureMessage(
    slot: EquipmentSlotId,
    canUseBackpack: boolean,
  ): string {
    if (slot === 'backpack') {
      return this.stashAvailable
        ? 'Sem espaço na stash para guardar a mochila.'
        : 'Só é possível desequipar a mochila no abrigo (stash indisponível durante a incursão).';
    }

    if (!canUseBackpack) {
      return this.stashAvailable
        ? 'Sem espaço na stash para guardar o equipamento.'
        : 'Sem espaço para guardar: mochila indisponível e stash bloqueada durante a incursão.';
    }

    return this.stashAvailable
      ? 'Sem espaço na mochila ou na stash para guardar o equipamento.'
      : 'Sem espaço para guardar: mochila cheia e stash bloqueada durante a incursão.';
  }

  /**
   * WP1 P5.6: larga (raid) ou descarta (base) o equipamento vestível do slot.
   *
   * Na raid: armadura/capacete saem direto; mochila e cinto também esvaziam e
   * emitem cada item interno (clonado antes de limpar a grade), preservando
   * durability/mods. Eventos são emitidos após o commit. Na base: descarte
   * permanente do equipamento e, se houver, do conteúdo interno (sem drops).
   */
  dropEquippedEquipment(slot: EquipmentSlotId): boolean {
    if (!isEquipmentSlotId(slot)) {
      this.toast('error', `Slot de equipamento inválido: ${String(slot)}.`);
      return false;
    }

    const item = this.equipment[slot];
    if (!item) {
      this.toast('info', 'Nenhum equipamento nesse slot.');
      return false;
    }

    const def = getItemDef(item.defId);
    const name = def?.name ?? item.defId;
    const weightBefore = this.getCarriedWeightKg();
    const droppedItem = cloneInstance(item);
    const dropOnGround = !this.stashAvailable;
    const droppedExtras: ItemInstance[] = [];

    if (slot === 'backpack') {
      if (dropOnGround) {
        for (const entry of this.backpack.items) {
          droppedExtras.push(cloneInstance(entry.instance));
        }
      }
      this.equipment.backpack = null;
      this.backpack.items = [];
    } else if (slot === 'belt') {
      if (dropOnGround && this.beltGrid) {
        for (const entry of this.beltGrid.items) {
          droppedExtras.push(cloneInstance(entry.instance));
        }
      }
      this.equipment.belt = null;
      this.beltGrid = null;
    } else {
      this.equipment[slot] = null;
    }

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);

    if (!dropOnGround) {
      this.toast('info', `Descartado: ${name}.`);
      return true;
    }

    const toastMessage =
      slot === 'backpack'
        ? `Mochila largada no chão: ${name}.`
        : slot === 'belt'
          ? `Cinto largado no chão: ${name}.`
          : `Equipamento largado no chão: ${name}.`;
    this.toast('info', toastMessage);
    this.bus.emit('inventory:itemDropped', { instance: droppedItem });
    for (const extra of droppedExtras) {
      this.bus.emit('inventory:itemDropped', { instance: extra });
    }
    return true;
  }

  /**
   * Equipa uma arma em um dos dois slots.
   *
   * - Se a arma já estiver equipada, apenas ativa o slot dela.
   * - Sem `slot`: usa o ativo se vazio, senão o primeiro vazio, senão substitui
   *   a arma do slot ativo.
   * - A arma substituída volta para o mesmo container de origem da nova; se não
   *   couber, tenta o outro (mochila/stash) e aborta sem alterar nada se nenhum
   *   comportar.
   */
  equipWeapon(instanceId: string, slot?: WeaponSlotIndex): boolean {
    if (slot !== undefined && !isWeaponSlotIndex(slot)) {
      this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
      return false;
    }

    const equippedAt = this.findEquippedWeaponSlot(instanceId);
    if (equippedAt !== null) {
      if (this.activeIndex !== equippedAt) {
        this.activeIndex = equippedAt;
        this.commit(false, true);
      }
      return true;
    }

    const backpackEntry = findItem(this.backpack, instanceId);
    const stashEntry = backpackEntry ? undefined : findItem(this.stash, instanceId);
    const entry = backpackEntry ?? stashEntry;
    const fromBackpack = backpackEntry !== undefined;

    if (!entry) {
      this.toast('error', 'Arma não encontrada no inventário.');
      return false;
    }

    // v0.3.1: equipar puxando da stash é mover a arma para fora dela.
    if (!fromBackpack && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'weapon' || !getWeaponDef(entry.instance.defId)) {
      this.toast('error', 'O item selecionado não é uma arma.');
      return false;
    }

    const target: WeaponSlotIndex =
      slot ??
      (this.weapons[this.activeIndex] === null
        ? this.activeIndex
        : this.weapons[0] === null
          ? 0
          : this.weapons[1] === null
            ? 1
            : this.activeIndex);

    const weightBefore = this.getCarriedWeightKg();
    const previousWeapon = this.weapons[target];
    const sourceContainer: 'backpack' | 'stash' = fromBackpack ? 'backpack' : 'stash';
    const sourceGrid = fromBackpack ? this.backpack : this.stash;
    const simulatedSource = cloneGrid(sourceGrid);

    if (!removeItem(simulatedSource, instanceId)) {
      this.toast('error', 'Arma não encontrada no inventário.');
      return false;
    }

    // P5.3: a arma nova entra EQUIPADA — o estado candidato já a conta no peso
    // (e a anterior deixa de contar enquanto volta para uma grade).
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      target === 0 ? entry.instance : this.weapons[0],
      target === 1 ? entry.instance : this.weapons[1],
    ];
    const candidateEquipped = this.getEquippedWeightInput({
      weapons: candidateWeapons,
    });

    let sameGrid: InventoryGrid | null = null;
    let previousTarget: 'backpack' | 'stash' | null = null;
    let otherGrid: InventoryGrid | null = null;

    if (previousWeapon) {
      // Reatribui porque o helper devolve uma grade clonada já com a arma.
      sameGrid = this.storeWeaponIfPossible(
        sourceContainer,
        previousWeapon,
        simulatedSource,
        candidateEquipped,
      );
      if (sameGrid) {
        previousTarget = sourceContainer;
      } else {
        const fallbackContainer: 'backpack' | 'stash' = fromBackpack
          ? 'stash'
          : 'backpack';

        // Stash travada não é destino válido para a arma substituída.
        if (fallbackContainer === 'stash' && !this.stashAvailable) {
          this.toast(
            'warning',
            'Sem espaço na mochila para guardar a arma substituída.',
          );
          return false;
        }

        const fallbackGrid = fromBackpack ? this.stash : this.backpack;
        const stored = this.storeWeaponIfPossible(
          fallbackContainer,
          previousWeapon,
          fallbackGrid,
          candidateEquipped,
        );

        if (!stored) {
          this.toast(
            'warning',
            'Sem espaço na mochila ou na stash para guardar a arma substituída.',
          );
          return false;
        }

        otherGrid = stored;
        previousTarget = fallbackContainer;
      }
    }

    // Só comita depois de todas as simulações darem certo (atomicidade).
    let nextBackpack = fromBackpack ? simulatedSource : this.backpack;
    let nextStash = fromBackpack ? this.stash : simulatedSource;
    if (previousWeapon) {
      if (previousTarget === sourceContainer && sameGrid) {
        if (fromBackpack) {
          nextBackpack = sameGrid;
        } else {
          nextStash = sameGrid;
        }
      } else if (otherGrid) {
        if (fromBackpack) {
          nextStash = otherGrid;
        } else {
          nextBackpack = otherGrid;
        }
      }
    }

    if (
      this.exceedsWeightLimit(
        this.carriedWeightWith(nextBackpack, this.beltGrid, {
          weapons: candidateWeapons,
        }),
      )
    ) {
      this.toast('warning', this.weightLimitMessage());
      return false;
    }

    this.backpack = nextBackpack;
    this.stash = nextStash;
    this.weapons[target] = entry.instance;
    this.activeIndex = target;

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    return true;
  }

  /**
   * Remove a arma do slot informado (padrão: ativo) para a mochila; se não
   * couber, tenta a stash. Sem espaço nos dois, aborta e mantém o loadout.
   *
   * P5.7: `to`/`x`/`y` opcionais escolhem um destino/célula explícitos
   * (validando limites, espaço, peso e `stashAvailable`); quando omitidos o
   * fluxo legado mochila → stash permanece intacto.
   */
  unequipWeapon(
    slot?: WeaponSlotIndex,
    to?: ContainerId,
    x?: number,
    y?: number,
  ): boolean {
    if (slot !== undefined && !isWeaponSlotIndex(slot)) {
      this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
      return false;
    }

    const target = slot ?? this.activeIndex;
    const weapon = this.weapons[target];
    if (!weapon) {
      this.toast('info', 'Nenhuma arma equipada nesse slot.');
      return false;
    }

    const weightBefore = this.getCarriedWeightKg();
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      target === 0 ? null : this.weapons[0],
      target === 1 ? null : this.weapons[1],
    ];
    const candidateEquipped = this.getEquippedWeightInput({
      weapons: candidateWeapons,
    });

    const hasExplicitDestination =
      to !== undefined || x !== undefined || y !== undefined;
    if (hasExplicitDestination) {
      const destination: ContainerId = to ?? 'backpack';
      if (!isContainerId(destination)) {
        this.toast('error', `Destino de arma inválido: ${String(destination)}.`);
        return false;
      }

      if ((x === undefined) !== (y === undefined)) {
        this.toast('warning', 'Destino inválido na grade.');
        return false;
      }

      if (destination === 'stash' && !this.stashAvailable) {
        this.stashLockedToast();
        return false;
      }

      if (destination === 'belt') {
        if (!this.beltGrid) {
          this.toast('warning', 'Nenhum cinto equipado.');
          return false;
        }
        if (!isBeltItem(weapon)) {
          this.toast('warning', 'O cinto só aceita itens 1×1.');
          return false;
        }
      }

      const baseGrid =
        destination === 'backpack'
          ? this.backpack
          : destination === 'stash'
            ? this.stash
            : this.beltGrid;
      if (!baseGrid) {
        this.toast('warning', 'Nenhum cinto equipado.');
        return false;
      }

      const simulated = this.placeItemCopy(
        baseGrid,
        weapon,
        x,
        y,
        destination === 'belt',
      );
      if (!simulated) {
        this.toast(
          'warning',
          x !== undefined && y !== undefined
            ? 'Não cabe nessa posição.'
            : this.containerSpaceMessage(destination),
        );
        return false;
      }

      if (destination !== 'stash') {
        const workingBackpack = destination === 'backpack' ? simulated : this.backpack;
        const workingBelt = destination === 'belt' ? simulated : this.beltGrid;
        const projectedWeight = this.carriedWeightWith(
          workingBackpack,
          workingBelt,
          { weapons: candidateWeapons },
        );
        if (this.exceedsWeightLimit(projectedWeight)) {
          this.toast('warning', this.weightLimitMessage());
          return false;
        }
      }

      this.setGrid(destination, simulated);
      this.weapons[target] = null;
      if (this.activeIndex === target) {
        this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
      }
      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      return true;
    }

    const backpackCandidate = this.storeWeaponIfPossible(
      'backpack',
      weapon,
      this.backpack,
      candidateEquipped,
    );
    if (backpackCandidate) {
      this.backpack = backpackCandidate;
      this.weapons[target] = null;
      if (this.activeIndex === target) {
        this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
      }
      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      return true;
    }

    // v0.3.1: com a stash travada, o desequipamento só pode ir para a mochila.
    if (this.stashAvailable) {
      const stashCandidate = this.storeWeaponIfPossible(
        'stash',
        weapon,
        this.stash,
        candidateEquipped,
      );
      if (stashCandidate) {
        this.stash = stashCandidate;
        this.weapons[target] = null;
        if (this.activeIndex === target) {
          this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
        }
        const weightChanged =
          Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
        this.commit(weightChanged, true);
        return true;
      }

      this.toast(
        'warning',
        'Sem espaço na mochila ou na stash para guardar a arma.',
      );
      return false;
    }

    this.toast(
      'warning',
      'Sem espaço na mochila — use LARGAR NO CHÃO para soltar a arma.',
    );
    return false;
  }

  /**
   * WP1 P5.6: larga (raid) ou descarta (base) a arma equipada no slot,
   * preservando `durability` e todos os `mods` na instância emitida.
   */
  dropEquippedWeapon(slot: WeaponSlotIndex): boolean {
    if (!isWeaponSlotIndex(slot)) {
      this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
      return false;
    }

    const weapon = this.weapons[slot];
    if (!weapon) {
      this.toast('info', 'Nenhuma arma nesse slot.');
      return false;
    }

    const dropped = cloneInstance(weapon);
    const def = getItemDef(weapon.defId);
    const name = def?.name ?? weapon.defId;
    const weightBefore = this.getCarriedWeightKg();

    this.weapons[slot] = null;
    if (this.activeIndex === slot) {
      this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
    }

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    const dropOnGround = !this.stashAvailable;
    this.commit(weightChanged, true);

    if (dropOnGround) {
      this.toast('info', `Arma largada no chão: ${name}.`);
      this.bus.emit('inventory:itemDropped', { instance: dropped });
    } else {
      this.toast('info', `Descartado: ${name}.`);
    }
    return true;
  }

  /** Troca o slot ativo; só aceita um slot com arma. Peso e conteúdo não mudam. */
  switchWeapon(index: WeaponSlotIndex): boolean {
    if (!isWeaponSlotIndex(index)) {
      this.toast('error', `Slot de arma inválido: ${String(index)}.`);
      return false;
    }

    if (!this.weapons[index]) {
      this.toast('info', `Slot ${index + 1} está vazio.`);
      return false;
    }

    if (this.activeIndex === index) {
      return true;
    }

    this.activeIndex = index;
    this.commit(false, true);
    return true;
  }

  /**
   * Acopla um mod à arma alvo (`weaponSlot`, default arma ativa), validando
   * `allowedModSlots`/`modDef.slot`, devolvendo o mod anterior à mochila e
   * conferindo o peso com o estado candidato. Não troca a arma ativa.
   */
  attachMod(
    instanceId: string,
    slot: EquipSlot,
    weaponSlot?: WeaponSlotIndex,
  ): boolean {
    if (weaponSlot !== undefined && !isWeaponSlotIndex(weaponSlot)) {
      this.toast('error', `Slot de arma inválido: ${String(weaponSlot)}.`);
      return false;
    }

    const targetIndex = weaponSlot ?? this.activeIndex;
    const weapon = this.weapons[targetIndex];
    if (!weapon) {
      this.toast('error', 'Equipe uma arma antes de acoplar mods.');
      return false;
    }

    if (!isEquipSlot(slot)) {
      this.toast('error', `Slot de mod inválido: ${String(slot)}.`);
      return false;
    }

    const backpackEntry = findItem(this.backpack, instanceId);
    const beltEntry =
      !backpackEntry && this.beltGrid
        ? findItem(this.beltGrid, instanceId)
        : undefined;
    const stashEntry =
      !backpackEntry && !beltEntry ? findItem(this.stash, instanceId) : undefined;
    const entry = backpackEntry ?? beltEntry ?? stashEntry;
    if (!entry) {
      this.toast('error', 'Mod não encontrado no inventário.');
      return false;
    }

    // v0.3.1: acoplar um mod que está na stash o move para a arma — recusado.
    if (!backpackEntry && !beltEntry && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'mod') {
      this.toast('error', 'O item selecionado não é um mod.');
      return false;
    }

    const modDef = getModDef(entry.instance.defId);
    if (!modDef) {
      this.toast('error', `Mod desconhecido: ${entry.instance.defId}.`);
      return false;
    }

    const weaponDef = getWeaponDef(weapon.defId);
    if (weaponDef && !weaponDef.allowedModSlots.includes(slot)) {
      const weaponName = getItemDef(weapon.defId)?.name ?? weapon.defId;
      this.toast('error', `Este mod não é compatível com ${weaponName}.`);
      return false;
    }

    if (modDef.slot !== slot) {
      this.toast('error', `${def.name} não encaixa no slot ${slot}.`);
      return false;
    }

    const weightBefore = this.getCarriedWeightKg();
    const previousMod = weapon.mods?.[slot] ?? null;
    const simulated = cloneGrid(this.backpack);
    const simulatedBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;

    if (backpackEntry) {
      const removed = removeItem(simulated, instanceId);
      if (!removed) {
        return false;
      }
    } else if (beltEntry) {
      if (!simulatedBelt || !removeItem(simulatedBelt, instanceId)) {
        return false;
      }
    }

    let previousReturnedToBelt = false;
    if (previousMod) {
      const result = addItem(simulated, cloneInstance(previousMod));
      if (result.remainingQuantity > 0) {
        if (beltEntry && simulatedBelt) {
          const beltResult = addItem(simulatedBelt, cloneInstance(previousMod));
          previousReturnedToBelt = beltResult.remainingQuantity <= 0;
        }
        if (!previousReturnedToBelt) {
          this.toast('warning', 'Sem espaço para devolver o mod atual à mochila.');
          return false;
        }
      }
    }

    const candidateMods: Partial<Record<EquipSlot, ItemInstance>> = {
      ...(weapon.mods ?? {}),
      [slot]: entry.instance,
    };
    const candidateWeapon: ItemInstance = { ...weapon, mods: candidateMods };
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      targetIndex === 0 ? candidateWeapon : this.weapons[0],
      targetIndex === 1 ? candidateWeapon : this.weapons[1],
    ];
    if (
      this.exceedsWeightLimit(
        this.carriedWeightWith(simulated, simulatedBelt, {
          weapons: candidateWeapons,
        }),
      )
    ) {
      this.toast('warning', this.weightLimitMessage());
      return false;
    }

    if (stashEntry && !removeItem(this.stash, instanceId)) {
      return false;
    }
    if (beltEntry || previousReturnedToBelt) {
      if (simulatedBelt) {
        this.beltGrid = simulatedBelt;
      }
    }
    if (backpackEntry || (previousMod && !previousReturnedToBelt)) {
      this.backpack = simulated;
    }

    const mods: Partial<Record<EquipSlot, ItemInstance>> = { ...(weapon.mods ?? {}) };
    mods[slot] = entry.instance;
    weapon.mods = mods;

    // P5.3: mods acoplados contam no peso equipado — notifica só se o total
    // carregado realmente mudou (ex.: mod vindo da stash passa a contar).
    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    return true;
  }

  /**
   * Desacopla um mod da arma alvo (`weaponSlot`, default ativa).
   *
   * Sem `to/x/y` mantém o fluxo legado para a mochila. Com destino explícito
   * aceita backpack/stash/belt na célula exata ou `autoPlace`, validando
   * espaço, limites, peso e `stashAvailable`.
   */
  detachMod(
    slot: EquipSlot,
    weaponSlot?: WeaponSlotIndex,
    to?: ContainerId,
    x?: number,
    y?: number,
  ): boolean {
    if (weaponSlot !== undefined && !isWeaponSlotIndex(weaponSlot)) {
      this.toast('error', `Slot de arma inválido: ${String(weaponSlot)}.`);
      return false;
    }

    const targetIndex = weaponSlot ?? this.activeIndex;
    const weapon = this.weapons[targetIndex];
    if (!weapon) {
      this.toast('error', 'Equipe uma arma antes de remover mods.');
      return false;
    }

    if (!isEquipSlot(slot)) {
      this.toast('error', `Slot de mod inválido: ${String(slot)}.`);
      return false;
    }

    const mod = weapon.mods?.[slot];
    if (!mod) {
      this.toast('info', `Nenhum mod acoplado no slot ${slot}.`);
      return false;
    }

    const weightBefore = this.getCarriedWeightKg();
    const candidateMods: Partial<Record<EquipSlot, ItemInstance>> = {
      ...(weapon.mods ?? {}),
    };
    delete candidateMods[slot];
    const candidateWeapon: ItemInstance = { ...weapon, mods: candidateMods };
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      targetIndex === 0 ? candidateWeapon : this.weapons[0],
      targetIndex === 1 ? candidateWeapon : this.weapons[1],
    ];

    // P5.12: ao remover um mod que reduz a capacidade (ex.: carregador
    // estendido), o excedente de balas volta ao inventário em vez de evaporar.
    const weaponDef = getWeaponDef(weapon.defId);
    const rawAmmo = weapon.ammoInMagazine;
    const numericAmmo =
      typeof rawAmmo === 'number' && Number.isFinite(rawAmmo)
        ? Math.max(0, Math.floor(rawAmmo))
        : null;
    const newCapacity =
      weaponDef !== undefined
        ? this.effectiveMagazineCapacity(weaponDef, candidateWeapon)
        : null;
    const surplus =
      numericAmmo !== null &&
      newCapacity !== null &&
      numericAmmo > newCapacity
        ? numericAmmo - newCapacity
        : 0;
    const surplusAmmoDefId =
      surplus > 0 && weaponDef
        ? ammoItemIdForType(weaponDef.ammoType)
        : null;
    const surplusDef = surplusAmmoDefId
      ? getItemDef(surplusAmmoDefId)
      : undefined;
    if (surplus > 0 && !surplusDef) {
      this.toast('error', 'Munição desconhecida para o excedente do carregador.');
      return false;
    }

    const workingBackpack = cloneGrid(this.backpack);
    const workingBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    const workingStash = this.stashAvailable ? cloneGrid(this.stash) : null;
    const touched = new Set<ContainerId>();
    const newInstances: ItemInstance[] = [];

    const hasExplicitDestination =
      to !== undefined || x !== undefined || y !== undefined;
    if (hasExplicitDestination) {
      const destination: ContainerId = to ?? 'backpack';
      if (!isContainerId(destination)) {
        this.toast('error', `Destino de mod inválido: ${String(destination)}.`);
        return false;
      }

      if ((x === undefined) !== (y === undefined)) {
        this.toast('warning', 'Destino inválido na grade.');
        return false;
      }

      if (destination === 'stash' && !this.stashAvailable) {
        this.stashLockedToast();
        return false;
      }

      if (destination === 'belt') {
        if (!this.beltGrid) {
          this.toast('warning', 'Nenhum cinto equipado.');
          return false;
        }
        if (!isBeltItem(mod)) {
          this.toast('warning', 'O cinto só aceita itens 1×1.');
          return false;
        }
      }

      const destinationGrid =
        destination === 'backpack'
          ? workingBackpack
          : destination === 'stash'
            ? workingStash
            : workingBelt;
      if (!destinationGrid) {
        this.toast('warning', 'Nenhum cinto equipado.');
        return false;
      }

      const copy = cloneInstance(mod);
      if (x !== undefined && y !== undefined) {
        const fits =
          destination === 'belt'
            ? canPlaceInBelt(destinationGrid, copy, x, y)
            : canPlace(destinationGrid, copy, x, y);
        if (!fits || !placeItem(destinationGrid, copy, x, y)) {
          this.toast('warning', 'Não cabe nessa posição.');
          return false;
        }
      } else {
        const placement = autoPlace(destinationGrid, copy);
        if (
          !placement ||
          !placeItem(destinationGrid, copy, placement.x, placement.y)
        ) {
          this.toast('warning', this.containerSpaceMessage(destination));
          return false;
        }
      }
      touched.add(destination);

      if (destination !== 'stash') {
        const projectedWeight = this.carriedWeightWith(
          workingBackpack,
          workingBelt,
          { weapons: candidateWeapons },
        );
        if (this.exceedsWeightLimit(projectedWeight)) {
          this.toast('warning', this.weightLimitMessage());
          return false;
        }
      }
    } else {
      const projectedWeight =
        this.carriedWeightWith(workingBackpack, workingBelt, {
          weapons: candidateWeapons,
        }) + itemWeight(mod, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight)) {
        this.toast('warning', this.weightLimitMessage());
        return false;
      }

      const result = addItem(workingBackpack, cloneInstance(mod));
      if (result.remainingQuantity > 0) {
        this.toast('warning', 'Não há espaço na mochila para o mod.');
        return false;
      }
      touched.add('backpack');
    }

    if (surplus > 0 && surplusDef) {
      const order = this.surplusAmmoDestinationOrder();
      const delivered = this.deliverAmmoToGrids(
        surplusDef.id,
        surplus,
        order,
        { backpack: workingBackpack, belt: workingBelt, stash: workingStash },
        touched,
        newInstances,
        { weapons: candidateWeapons },
      );
      if (delivered < surplus) {
        this.toast(
          'warning',
          `Sem espaço ou peso para devolver o excedente de munição (${surplus}× ${surplusDef.name}).`,
        );
        return false;
      }
      this.materializeSimulatedInstances(newInstances);
    }

    if (touched.has('backpack')) {
      this.backpack = workingBackpack;
    }
    if (touched.has('belt') && workingBelt) {
      this.beltGrid = workingBelt;
    }
    if (touched.has('stash') && workingStash) {
      this.stash = workingStash;
    }

    const mods: Partial<Record<EquipSlot, ItemInstance>> = { ...(weapon.mods ?? {}) };
    delete mods[slot];
    weapon.mods = mods;
    if (surplus > 0 && newCapacity !== null) {
      weapon.ammoInMagazine = newCapacity;
    }

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    return true;
  }

  /**
   * P5.7: na raid (`!stashAvailable`) desacopla o mod da arma alvo e o larga
   * no chão via `inventory:itemDropped`; na Base descarta permanentemente
   * sem emitir evento. Nunca troca a arma ativa.
   */
  dropMod(slot: EquipSlot, weaponSlot?: WeaponSlotIndex): boolean {
    if (weaponSlot !== undefined && !isWeaponSlotIndex(weaponSlot)) {
      this.toast('error', `Slot de arma inválido: ${String(weaponSlot)}.`);
      return false;
    }

    const targetIndex = weaponSlot ?? this.activeIndex;
    const weapon = this.weapons[targetIndex];
    if (!weapon) {
      this.toast('error', 'Equipe uma arma antes de remover mods.');
      return false;
    }

    if (!isEquipSlot(slot)) {
      this.toast('error', `Slot de mod inválido: ${String(slot)}.`);
      return false;
    }

    const mod = weapon.mods?.[slot];
    if (!mod) {
      this.toast('info', `Nenhum mod acoplado no slot ${slot}.`);
      return false;
    }

    const dropped = cloneInstance(mod);
    const def = getItemDef(mod.defId);
    const name = def?.name ?? mod.defId;
    const weightBefore = this.getCarriedWeightKg();

    // P5.12: remover um mod que reduz a capacidade devolve o excedente de
    // balas ao inventário atomicamente; sem espaço/peso, recusa e mantém o mod.
    const candidateMods: Partial<Record<EquipSlot, ItemInstance>> = {
      ...(weapon.mods ?? {}),
    };
    delete candidateMods[slot];
    const candidateWeapon: ItemInstance = { ...weapon, mods: candidateMods };
    const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
      targetIndex === 0 ? candidateWeapon : this.weapons[0],
      targetIndex === 1 ? candidateWeapon : this.weapons[1],
    ];
    const weaponDef = getWeaponDef(weapon.defId);
    const rawAmmo = weapon.ammoInMagazine;
    const numericAmmo =
      typeof rawAmmo === 'number' && Number.isFinite(rawAmmo)
        ? Math.max(0, Math.floor(rawAmmo))
        : null;
    const newCapacity =
      weaponDef !== undefined
        ? this.effectiveMagazineCapacity(weaponDef, candidateWeapon)
        : null;
    const surplus =
      numericAmmo !== null &&
      newCapacity !== null &&
      numericAmmo > newCapacity
        ? numericAmmo - newCapacity
        : 0;

    if (surplus > 0 && weaponDef && newCapacity !== null) {
      const ammoDefId = ammoItemIdForType(weaponDef.ammoType);
      const ammoDef = getItemDef(ammoDefId);
      if (!ammoDef) {
        this.toast('error', 'Munição desconhecida para o excedente do carregador.');
        return false;
      }

      const workingBackpack = cloneGrid(this.backpack);
      const workingBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
      const workingStash = this.stashAvailable ? cloneGrid(this.stash) : null;
      const touched = new Set<ContainerId>();
      const newInstances: ItemInstance[] = [];
      const delivered = this.deliverAmmoToGrids(
        ammoDefId,
        surplus,
        this.surplusAmmoDestinationOrder(),
        { backpack: workingBackpack, belt: workingBelt, stash: workingStash },
        touched,
        newInstances,
        { weapons: candidateWeapons },
      );
      if (delivered < surplus) {
        this.toast(
          'warning',
          `Sem espaço ou peso para devolver o excedente de munição (${surplus}× ${ammoDef.name}).`,
        );
        return false;
      }

      this.materializeSimulatedInstances(newInstances);
      if (touched.has('backpack')) {
        this.backpack = workingBackpack;
      }
      if (touched.has('belt') && workingBelt) {
        this.beltGrid = workingBelt;
      }
      if (touched.has('stash') && workingStash) {
        this.stash = workingStash;
      }
      weapon.ammoInMagazine = newCapacity;
    }

    const mods: Partial<Record<EquipSlot, ItemInstance>> = { ...(weapon.mods ?? {}) };
    delete mods[slot];
    weapon.mods = mods;

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    const dropOnGround = !this.stashAvailable;
    this.commit(weightChanged, true);

    if (dropOnGround) {
      this.toast('info', `Mod largado no chão: ${name}.`);
      this.bus.emit('inventory:itemDropped', { instance: dropped });
    } else {
      this.toast('info', `Descartado: ${name}.`);
    }
    return true;
  }

  /**
   * P5.12: descarrega a munição do carregador de uma arma (equipada em slot
   * 0/1, na Mochila ou na Stash) para os destinos seguros do modo atual.
   *
   * Descarga parcial segura: move só o que cabe por espaço e peso, mantendo o
   * restante em `instance.ammoInMagazine` (inclusive quando zera). Falha total
   * não muta carregador/grades/IDs.
   */
  unloadWeapon(target: GameEventMap['cmd:unloadWeapon']): boolean {
    if (!target || typeof target !== 'object') {
      this.toast('error', 'Pedido de descarregamento inválido.');
      return false;
    }

    let weapon: ItemInstance | null = null;
    let fromStash = false;
    let sourceContainer: ContainerId | null = null;
    let sourceInstanceId: string | null = null;
    let missingMessage = 'Item não encontrado.';

    if (target.source === 'weaponSlot') {
      const slot = target.slot;
      if (!isWeaponSlotIndex(slot)) {
        this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
        return false;
      }
      weapon = this.weapons[slot];
      missingMessage = 'Nenhuma arma equipada nesse slot.';
    } else if (isContainerId(target.source)) {
      const source = target.source;
      const instanceId = target.instanceId;
      if (typeof instanceId !== 'string' || instanceId.length === 0) {
        this.toast('error', 'Item não encontrado.');
        return false;
      }
      sourceContainer = source;
      sourceInstanceId = instanceId;
      if (source === 'stash') {
        if (!this.stashAvailable) {
          this.stashLockedToast();
          return false;
        }
        fromStash = true;
        weapon = findItem(this.stash, instanceId)?.instance ?? null;
      } else if (source === 'backpack') {
        weapon = findItem(this.backpack, instanceId)?.instance ?? null;
      } else {
        if (!this.beltGrid) {
          this.toast('warning', 'Nenhum cinto equipado.');
          return false;
        }
        weapon = findItem(this.beltGrid, instanceId)?.instance ?? null;
      }
      missingMessage = `Item não encontrado ${this.containerLabel(source)}.`;
    } else {
      this.toast('error', 'Origem de descarregamento inválida.');
      return false;
    }

    if (!weapon) {
      this.toast('error', missingMessage);
      return false;
    }

    const def = getItemDef(weapon.defId);
    const weaponDef = getWeaponDef(weapon.defId);
    if (!def || def.category !== 'weapon' || !weaponDef) {
      this.toast('error', 'Este item não é uma arma descarregável.');
      return false;
    }

    const capacity = this.effectiveMagazineCapacity(weaponDef, weapon);
    const rawAmmo = weapon.ammoInMagazine;
    const currentAmmo =
      typeof rawAmmo === 'number' && Number.isFinite(rawAmmo)
        ? Math.max(0, Math.floor(rawAmmo))
        : capacity;
    if (currentAmmo <= 0) {
      this.toast('info', 'Carregador já está vazio.');
      return false;
    }

    const ammoDefId = ammoItemIdForType(weaponDef.ammoType);
    const ammoDef = getItemDef(ammoDefId);
    if (!ammoDef) {
      this.toast('error', 'Munição desconhecida para esta arma.');
      return false;
    }

    // Base com arma na Stash mantém as balas na Stash e só usa a mochila como
    // reserva; nos demais casos segue mochila → cinto → stash (raid sem stash).
    let order: ContainerId[];
    if (fromStash) {
      order = ['stash'];
      if (this.equipment.backpack !== null) {
        order.push('backpack');
      }
    } else {
      order = this.surplusAmmoDestinationOrder();
    }

    const workingBackpack = cloneGrid(this.backpack);
    const workingBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    const workingStash = this.stashAvailable ? cloneGrid(this.stash) : null;
    const touched = new Set<ContainerId>();
    const newInstances: ItemInstance[] = [];
    const unloaded = this.deliverAmmoToGrids(
      ammoDefId,
      currentAmmo,
      order,
      { backpack: workingBackpack, belt: workingBelt, stash: workingStash },
      touched,
      newInstances,
    );

    if (unloaded <= 0) {
      this.toast('warning', 'Sem espaço ou peso para descarregar a munição.');
      return false;
    }

    const remaining = Math.max(0, currentAmmo - unloaded);
    // A arma em container vive numa grade clonada: atualiza a instância
    // correspondente na grade de trabalho (e marca a origem como alterada)
    // antes de substituir `this.backpack`/`this.stash`/`this.beltGrid`.
    if (sourceContainer !== null) {
      const workingSource =
        sourceContainer === 'backpack'
          ? workingBackpack
          : sourceContainer === 'belt'
            ? workingBelt
            : workingStash;
      const storedWeapon =
        workingSource && sourceInstanceId
          ? (findItem(workingSource, sourceInstanceId)?.instance ?? null)
          : null;
      if (!storedWeapon) {
        this.toast('error', missingMessage);
        return false;
      }
      storedWeapon.ammoInMagazine = remaining;
      touched.add(sourceContainer);
    } else {
      // Arma equipada: `weapon` referencia diretamente `this.weapons[slot]`.
      weapon.ammoInMagazine = remaining;
    }

    this.materializeSimulatedInstances(newInstances);
    if (touched.has('backpack')) {
      this.backpack = workingBackpack;
    }
    if (touched.has('belt') && workingBelt) {
      this.beltGrid = workingBelt;
    }
    if (touched.has('stash') && workingStash) {
      this.stash = workingStash;
    }

    this.commit(true, true);

    if (remaining > 0) {
      this.toast(
        'success',
        `Descarregado: ${unloaded}× ${ammoDef.name} (restam ${remaining} no carregador).`,
      );
    } else {
      this.toast('success', `Descarregado: ${unloaded}× ${ammoDef.name}.`);
    }
    return true;
  }

  /**
   * P5.12: espelho persistido de `ammoInMagazine` para o WeaponSystem.
   * Localiza a arma equipada por `instanceId`, faz floor/clamp em
   * `[0, capacidade efetiva]`, grava (inclusive 0), publica e persiste.
   */
  setWeaponAmmoInMagazine(instanceId: string, ammoInMagazine: number): boolean {
    const slot = this.findEquippedWeaponSlot(instanceId);
    if (slot === null) {
      return false;
    }

    const weapon = this.weapons[slot];
    if (!weapon) {
      return false;
    }

    const weaponDef = getWeaponDef(weapon.defId);
    if (!weaponDef) {
      return false;
    }

    if (typeof ammoInMagazine !== 'number' || !Number.isFinite(ammoInMagazine)) {
      return false;
    }

    const capacity = this.effectiveMagazineCapacity(weaponDef, weapon);
    const clamped = Math.min(capacity, Math.max(0, Math.floor(ammoInMagazine)));
    if (weapon.ammoInMagazine === clamped) {
      return true;
    }

    weapon.ammoInMagazine = clamped;
    this.commit(false, true);
    return true;
  }

  /** Capacidade efetiva do carregador considerando os mods acoplados (P5.12). */
  private effectiveMagazineCapacity(
    weaponDef: WeaponDef,
    weapon: ItemInstance,
  ): number {
    const mods: Partial<Record<EquipSlot, ModDef>> = {};
    if (weapon.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = weapon.mods[slot];
        if (!mod) {
          continue;
        }
        const modDef = getModDef(mod.defId);
        if (modDef) {
          mods[slot] = modDef;
        }
      }
    }

    return Math.max(
      1,
      Math.floor(effectiveWeaponStats(weaponDef, mods).magazineSize),
    );
  }

  /**
   * Ordem segura de destinos para munição solta (descarga/excedente):
   * raid = mochila(se equipada) → cinto; Base = mochila → cinto → stash.
   * A stash nunca é usada na raid e não conta para o peso carregado.
   */
  private surplusAmmoDestinationOrder(): ContainerId[] {
    const order: ContainerId[] = [];
    if (this.equipment.backpack !== null) {
      order.push('backpack');
    }
    if (this.beltGrid !== null) {
      order.push('belt');
    }
    if (this.stashAvailable) {
      order.push('stash');
    }
    return order;
  }

  /**
   * Simula a entrega de munição nos destinos ordenados usando grades
   * clonadas e IDs de rascunho (nenhum ID real é alocado na simulação).
   * Respeita peso apenas em mochila/cinto e devolve quantas unidades couberam.
   */
  private deliverAmmoToGrids(
    ammoDefId: ItemId,
    quantity: number,
    order: readonly ContainerId[],
    working: {
      readonly backpack: InventoryGrid;
      readonly belt: InventoryGrid | null;
      readonly stash: InventoryGrid | null;
    },
    touched: Set<ContainerId>,
    newInstances: ItemInstance[],
    equippedOverrides?: EquippedWeightOverride,
  ): number {
    const def = getItemDef(ammoDefId);
    if (!def || !Number.isFinite(quantity) || quantity <= 0) {
      return 0;
    }

    let remaining = Math.floor(quantity);
    const initial = remaining;
    let draftSequence = 0;
    const draftOptions: AddQuantityGridOptions = {
      allocateId: () => `__draft-ammo-${draftSequence++}`,
      onInstancePlaced: (placed) => {
        newInstances.push(placed);
      },
    };

    for (const container of order) {
      if (remaining <= 0) {
        break;
      }

      let grid: InventoryGrid | null;
      if (container === 'backpack') {
        grid = working.backpack;
      } else if (container === 'belt') {
        if (!working.belt || def.grid.w !== 1 || def.grid.h !== 1) {
          continue;
        }
        grid = working.belt;
      } else {
        grid = working.stash;
      }
      if (!grid) {
        continue;
      }

      let allowed = remaining;
      if (container !== 'stash') {
        const weightNow = this.carriedWeightWith(
          working.backpack,
          working.belt,
          equippedOverrides,
        );
        const headroom = this.getMaxCarryLimitKg() - weightNow;
        if (def.weightKg > 0) {
          const maxByWeight = Math.max(
            0,
            Math.floor((headroom + WEIGHT_EPSILON) / def.weightKg),
          );
          allowed = Math.min(allowed, maxByWeight);
        }
      }
      if (allowed <= 0) {
        continue;
      }

      const leftover = this.addQuantityToGrid(
        grid,
        ammoDefId,
        allowed,
        draftOptions,
      );
      const added = allowed - leftover;
      if (added > 0) {
        remaining -= added;
        touched.add(container);
      }
    }

    return initial - remaining;
  }

  /** Materializa IDs reais somente no commit de simulações bem-sucedidas. */
  private materializeSimulatedInstances(
    instances: readonly ItemInstance[],
  ): void {
    for (const instance of instances) {
      instance.instanceId = this.createInstanceId();
      this.remapNestedModIds(instance);
    }
  }

  /**
   * Repõe um item substituído (arma/equipamento) preferencialmente na caixa
   * (célula liberada ou `autoPlace`), depois na mochila. `null` = sem espaço.
   * As grades de trabalho são cópias; o chamador valida o peso depois.
   */
  private returnReplacedItem(
    workingContainer: InventoryGrid,
    workingBackpack: InventoryGrid,
    previous: ItemInstance,
    preferredX: number,
    preferredY: number,
  ): 'container' | 'backpack' | null {
    const containerCopy = cloneInstance(previous);
    if (
      canPlace(workingContainer, containerCopy, preferredX, preferredY) &&
      placeItem(workingContainer, containerCopy, preferredX, preferredY)
    ) {
      return 'container';
    }

    const containerAuto = cloneInstance(previous);
    if (addItem(workingContainer, containerAuto).remainingQuantity === 0) {
      return 'container';
    }

    const backpackCopy = cloneInstance(previous);
    if (addItem(workingBackpack, backpackCopy).remainingQuantity === 0) {
      return 'backpack';
    }

    return null;
  }

  /**
   * P5.7: retira uma arma/vestível da grade da caixa aberta e equipa no slot
   * indicado (`weaponSlot`/`equipmentSlot`; sem alvo infere pelo tipo). Se o
   * slot estiver ocupado, o item anterior volta à caixa (célula liberada ou
   * espaço livre) ou à mochila como fallback. Tudo é simulado antes do commit:
   * falha devolve `{ ok:false, tone, message }` sem mutar caixa/inventário.
   */
  equipFromContainer(
    containerGrid: InventoryGrid,
    instanceId: string,
    target: {
      readonly weaponSlot?: WeaponSlotIndex;
      readonly equipmentSlot?: EquipmentSlotId;
    },
  ): ContainerTransferOutcome {
    if (!containerGrid || typeof containerGrid !== 'object') {
      return { ok: false, tone: 'error', message: 'Caixa indisponível.' };
    }

    if (
      target.weaponSlot !== undefined &&
      !isWeaponSlotIndex(target.weaponSlot)
    ) {
      return {
        ok: false,
        tone: 'error',
        message: `Slot de arma inválido: ${String(target.weaponSlot)}.`,
      };
    }
    if (
      target.equipmentSlot !== undefined &&
      !isEquipmentSlotId(target.equipmentSlot)
    ) {
      return {
        ok: false,
        tone: 'error',
        message: `Slot de equipamento inválido: ${String(target.equipmentSlot)}.`,
      };
    }
    if (target.weaponSlot !== undefined && target.equipmentSlot !== undefined) {
      return {
        ok: false,
        tone: 'error',
        message: 'Escolha apenas um slot de destino.',
      };
    }

    const sourceEntry = findItem(containerGrid, instanceId);
    if (!sourceEntry) {
      return { ok: false, tone: 'error', message: 'Item não encontrado na caixa.' };
    }

    const def = getItemDef(sourceEntry.instance.defId);
    if (!def) {
      return { ok: false, tone: 'error', message: 'Item desconhecido.' };
    }

    let weaponSlot = target.weaponSlot;
    let equipmentSlot = target.equipmentSlot;
    if (weaponSlot === undefined && equipmentSlot === undefined) {
      if (def.category === 'weapon') {
        weaponSlot =
          this.weapons[this.activeIndex] === null
            ? this.activeIndex
            : this.weapons[0] === null
              ? 0
              : this.weapons[1] === null
                ? 1
                : this.activeIndex;
      } else if (def.category === 'equipment' && def.equipment) {
        equipmentSlot = def.equipment.slot;
      } else {
        return {
          ok: false,
          tone: 'error',
          message: 'Destino inválido para o item.',
        };
      }
    }

    const sourceX = sourceEntry.x;
    const sourceY = sourceEntry.y;
    const weightBefore = this.getCarriedWeightKg();

    if (weaponSlot !== undefined) {
      if (def.category !== 'weapon' || !getWeaponDef(sourceEntry.instance.defId)) {
        return {
          ok: false,
          tone: 'error',
          message: 'O item selecionado não é uma arma.',
        };
      }

      const workingContainer = cloneGrid(containerGrid);
      const newWeapon = removeItem(workingContainer, instanceId);
      if (!newWeapon) {
        return {
          ok: false,
          tone: 'error',
          message: 'Item não encontrado na caixa.',
        };
      }

      const workingBackpack = cloneGrid(this.backpack);
      const previousWeapon = this.weapons[weaponSlot];
      if (previousWeapon) {
        const returned = this.returnReplacedItem(
          workingContainer,
          workingBackpack,
          previousWeapon,
          sourceX,
          sourceY,
        );
        if (!returned) {
          return {
            ok: false,
            tone: 'warning',
            message: 'Sem espaço na caixa ou na mochila para guardar a arma substituída.',
          };
        }
      }

      const candidateWeapons: [ItemInstance | null, ItemInstance | null] = [
        weaponSlot === 0 ? newWeapon : this.weapons[0],
        weaponSlot === 1 ? newWeapon : this.weapons[1],
      ];
      if (
        this.exceedsWeightLimit(
          this.carriedWeightWith(workingBackpack, this.beltGrid, {
            weapons: candidateWeapons,
          }),
        )
      ) {
        return {
          ok: false,
          tone: 'warning',
          message: this.weightLimitMessage(),
        };
      }

      this.backpack = workingBackpack;
      this.weapons[weaponSlot] = newWeapon;
      this.activeIndex = weaponSlot;

      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      return { ok: true, grid: workingContainer };
    }

    if (equipmentSlot === undefined) {
      return {
        ok: false,
        tone: 'error',
        message: 'Destino inválido para o item.',
      };
    }

    if (def.category !== 'equipment' || !def.equipment) {
      return {
        ok: false,
        tone: 'error',
        message: 'O item selecionado não é um equipamento.',
      };
    }

    if (def.equipment.slot !== equipmentSlot) {
      return {
        ok: false,
        tone: 'error',
        message: `${def.name} não é equipamento de ${equipmentSlot}.`,
      };
    }

    if (equipmentSlot === 'backpack' && !def.equipment.backpackGrid) {
      return {
        ok: false,
        tone: 'error',
        message: `${def.name} não define uma grade de mochila.`,
      };
    }

    const workingContainer = cloneGrid(containerGrid);
    const workingItem = removeItem(workingContainer, instanceId);
    if (!workingItem) {
      return {
        ok: false,
        tone: 'error',
        message: 'Item não encontrado na caixa.',
      };
    }

    let workingBackpack = cloneGrid(this.backpack);
    let workingBelt = this.beltGrid;

    if (equipmentSlot === 'belt') {
      const slots = def.equipment.beltSlots ?? BELT_GRID.w;
      const needsRebuild =
        !workingBelt || workingBelt.width !== slots || workingBelt.height !== 1;
      if (needsRebuild) {
        const rebuilt = this.rebuildGrid(
          workingBelt ? workingBelt.items : [],
          slots,
          1,
          true,
        );
        if (!rebuilt) {
          return {
            ok: false,
            tone: 'warning',
            message: 'Esvazie o cinto antes de trocar.',
          };
        }
        workingBelt = rebuilt;
      }
    }

    if (equipmentSlot === 'backpack') {
      const targetSize = def.equipment.backpackGrid;
      if (!targetSize) {
        return {
          ok: false,
          tone: 'error',
          message: `${def.name} não define uma grade de mochila.`,
        };
      }
      if (
        workingBackpack.width !== targetSize.w ||
        workingBackpack.height !== targetSize.h
      ) {
        const rebuilt = this.rebuildGrid(
          workingBackpack.items,
          targetSize.w,
          targetSize.h,
          false,
        );
        if (!rebuilt) {
          return {
            ok: false,
            tone: 'warning',
            message: 'Esvazie a mochila antes de trocar.',
          };
        }
        workingBackpack = rebuilt;
      }
    }

    const previous = this.equipment[equipmentSlot];
    if (previous) {
      const returned = this.returnReplacedItem(
        workingContainer,
        workingBackpack,
        previous,
        sourceX,
        sourceY,
      );
      if (!returned) {
        return {
          ok: false,
          tone: 'warning',
          message:
            'Sem espaço na caixa ou na mochila para guardar o equipamento substituído.',
        };
      }
    }

    const candidateEquipment: EquipmentState = {
      armor: equipmentSlot === 'armor' ? workingItem : this.equipment.armor,
      helmet: equipmentSlot === 'helmet' ? workingItem : this.equipment.helmet,
      belt: equipmentSlot === 'belt' ? workingItem : this.equipment.belt,
      backpack:
        equipmentSlot === 'backpack' ? workingItem : this.equipment.backpack,
    };
    const projectedWeight = this.carriedWeightWith(
      workingBackpack,
      workingBelt,
      candidateEquipment,
    );
    if (this.exceedsWeightLimit(projectedWeight, candidateEquipment)) {
      return {
        ok: false,
        tone: 'warning',
        message: this.weightLimitMessage(candidateEquipment),
      };
    }

    this.backpack = workingBackpack;
    this.equipment[equipmentSlot] = workingItem;
    if (equipmentSlot === 'belt') {
      this.beltGrid = workingBelt;
    }

    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    return { ok: true, grid: workingContainer };
  }

  /**
   * P5.7: retira arma/vestível do operador e coloca na grade da caixa aberta
   * na célula exata `x`/`y` (ou `autoPlace`). Valida regras legadas (mochila/
   * cinto com conteúdo não saem), espaço e limites; falha = nada muda.
   */
  unequipToContainer(
    containerGrid: InventoryGrid,
    request:
      | {
          readonly kind: 'weapon';
          readonly slot: WeaponSlotIndex;
          readonly x?: number;
          readonly y?: number;
        }
      | {
          readonly kind: 'equipment';
          readonly slot: EquipmentSlotId;
          readonly x?: number;
          readonly y?: number;
        },
  ): ContainerTransferOutcome {
    if (!containerGrid || typeof containerGrid !== 'object') {
      return { ok: false, tone: 'error', message: 'Caixa indisponível.' };
    }
    if (!request || typeof request !== 'object') {
      return {
        ok: false,
        tone: 'error',
        message: 'Pedido de desequipamento inválido.',
      };
    }

    const { x, y } = request;
    if ((x === undefined) !== (y === undefined)) {
      return {
        ok: false,
        tone: 'warning',
        message: 'Destino inválido na grade.',
      };
    }

    const placeInContainer = (instance: ItemInstance): InventoryGrid | null => {
      const simulated = cloneGrid(containerGrid);
      const copy = cloneInstance(instance);
      if (x !== undefined && y !== undefined) {
        if (!canPlace(simulated, copy, x, y)) {
          return null;
        }
        if (!placeItem(simulated, copy, x, y)) {
          return null;
        }
        return simulated;
      }
      const placement = autoPlace(simulated, copy);
      if (!placement || !placeItem(simulated, copy, placement.x, placement.y)) {
        return null;
      }
      return simulated;
    };

    const placementFailure = (): ContainerTransferOutcome => ({
      ok: false,
      tone: 'warning',
      message:
        x !== undefined && y !== undefined
          ? 'Não cabe nessa posição na caixa.'
          : 'Sem espaço na caixa.',
    });

    if (request.kind === 'weapon') {
      if (!isWeaponSlotIndex(request.slot)) {
        return {
          ok: false,
          tone: 'error',
          message: `Slot de arma inválido: ${String(request.slot)}.`,
        };
      }

      const weapon = this.weapons[request.slot];
      if (!weapon) {
        return {
          ok: false,
          tone: 'info',
          message: 'Nenhuma arma equipada nesse slot.',
        };
      }

      const nextContainer = placeInContainer(weapon);
      if (!nextContainer) {
        return placementFailure();
      }

      const weightBefore = this.getCarriedWeightKg();
      this.weapons[request.slot] = null;
      if (this.activeIndex === request.slot) {
        this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
      }
      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      return { ok: true, grid: nextContainer };
    }

    if (request.kind === 'equipment') {
      if (!isEquipmentSlotId(request.slot)) {
        return {
          ok: false,
          tone: 'error',
          message: `Slot de equipamento inválido: ${String(request.slot)}.`,
        };
      }

      const item = this.equipment[request.slot];
      if (!item) {
        return {
          ok: false,
          tone: 'info',
          message: 'Nenhum equipamento nesse slot.',
        };
      }

      if (request.slot === 'backpack' && this.backpack.items.length > 0) {
        return {
          ok: false,
          tone: 'warning',
          message: 'Esvazie a mochila antes de desequipar ou use LARGAR NO CHÃO.',
        };
      }

      if (
        request.slot === 'belt' &&
        this.beltGrid &&
        this.beltGrid.items.length > 0
      ) {
        return {
          ok: false,
          tone: 'warning',
          message: 'Esvazie o cinto antes de desequipar.',
        };
      }

      const nextContainer = placeInContainer(item);
      if (!nextContainer) {
        return placementFailure();
      }

      const weightBefore = this.getCarriedWeightKg();
      this.equipment[request.slot] = null;
      if (request.slot === 'belt') {
        this.beltGrid = null;
      }
      const weightChanged =
        Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
      this.commit(weightChanged, true);
      return { ok: true, grid: nextContainer };
    }

    return {
      ok: false,
      tone: 'error',
      message: 'Pedido de desequipamento inválido.',
    };
  }

  useItem(instanceId: string): boolean {
    // P6.4: paridade total do cinto — busca mochila → cinto → stash.
    const backpackEntry = findItem(this.backpack, instanceId);
    const beltEntry =
      !backpackEntry && this.beltGrid
        ? findItem(this.beltGrid, instanceId)
        : undefined;
    const stashEntry =
      !backpackEntry && !beltEntry ? findItem(this.stash, instanceId) : undefined;
    const entry = backpackEntry ?? beltEntry ?? stashEntry;
    if (!entry) {
      this.toast('error', 'Item não encontrado no inventário.');
      return false;
    }

    // v0.3.1: consumir da stash a retira de lá — recusado na incursão.
    // O cinto é sempre acessível em raid (mesmo sem mochila).
    if (!backpackEntry && !beltEntry && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || (def.category !== 'consumable' && def.category !== 'explosive')) {
      this.toast('error', 'Este item não pode ser usado.');
      return false;
    }

    if (entry.instance.defId === ARENA_PASS_ITEM_ID) {
      this.toast('warning', 'Use o Portão da Arena na Base para consumir o passe.');
      return false;
    }

    if (this.onUseItem && !this.onUseItem(entry.instance, def)) {
      return false;
    }

    const sourceGrid = backpackEntry
      ? this.backpack
      : beltEntry
        ? (this.beltGrid as InventoryGrid)
        : this.stash;

    if (entry.instance.quantity > 1) {
      entry.instance.quantity -= 1;
    } else {
      removeItem(sourceGrid, instanceId);
    }

    // P6.4: persistência/sync do cinto garantida ao consumir da grade dele.
    this.commit(
      backpackEntry !== undefined || beltEntry !== undefined,
      stashEntry !== undefined || beltEntry !== undefined,
    );
    return true;
  }

  /**
   * Descarte (D18): remove a INSTÂNCIA inteira (a pilha completa) da grade de
   * origem, publica, persiste e confirma por toast. Vale para mochila, stash e
   * cinto vestível.
   */
  discardItem(
    from: ContainerId,
    instanceId: string,
    options?: { dropOnGround?: boolean },
  ): boolean {
    if (!isContainerId(from)) {
      this.toast('error', 'Origem de descarte inválida.');
      return false;
    }

    // v0.3.1: descartar item da stash exige acesso a ela.
    if (from === 'stash' && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const grid = this.gridFor(from);
    if (!grid) {
      this.toast('warning', 'Nenhum cinto equipado.');
      return false;
    }

    const entry = findItem(grid, instanceId);
    if (!entry) {
      this.toast('error', 'Item não encontrado para descarte.');
      return false;
    }

    const removed = removeItem(grid, instanceId);
    if (!removed) {
      this.toast('error', 'Item não encontrado para descarte.');
      return false;
    }

    const def = getItemDef(removed.defId);
    const name = def?.name ?? removed.defId;
    const quantity = removed.quantity;
    // WP1 P5.6: na raid o descarte vira item no chão; na base (ou quando o
    // chamador pede descarte permanente, ex.: keycard do cofre) permanece.
    const dropOnGround = !this.stashAvailable && options?.dropOnGround !== false;

    this.commit(from !== 'stash', true);
    if (dropOnGround) {
      this.toast('info', `Largado no chão: ${name} ×${quantity}.`);
      this.bus.emit('inventory:itemDropped', { instance: cloneInstance(removed) });
    } else {
      this.toast('success', `Descartado: ${name} ×${quantity}.`);
    }
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /* Cofre seguro do Pet (WP1.4)                                             */
  /* ---------------------------------------------------------------------- */

  /**
   * Comando `cmd:moveSafeItem`: única porta de entrada/saída do cofre.
   *
   * Ordem atômica nos dois sentidos: clona mochila/cofre, aplica a transferência
   * nas cópias, valida espaço/peso e só então troca o estado real. Qualquer
   * falha preserva as duas grades exatamente como estavam.
   */
  moveSafeItem(direction: 'toSafe' | 'fromSafe', instanceId: string): boolean {
    if (!this.petUnlocked) {
      this.toast('warning', PET_SAFE_LOCKED_MESSAGE);
      return false;
    }

    if (direction === 'toSafe') {
      return this.storeInSafe(instanceId);
    }

    if (direction === 'fromSafe') {
      return this.retrieveFromSafe(instanceId);
    }

    this.toast('error', 'Direção inválida para o cofre do pet.');
    return false;
  }

  /**
   * Mochila → cofre. Só itens elegíveis (`isSafeEligibleDef`: cabe na grade
   * atual 2×2/3×2 e nunca arma) e que não estejam equipados.
   */
  private storeInSafe(instanceId: string): boolean {
    if (!this.petUnlocked) {
      this.toast('warning', PET_SAFE_LOCKED_MESSAGE);
      return false;
    }

    const entry = findItem(this.backpack, instanceId);
    if (!entry) {
      this.toast('warning', 'Só é possível guardar itens da mochila no cofre do pet.');
      return false;
    }

    if (this.isEquippedInstance(instanceId)) {
      this.toast('warning', 'Itens equipados não podem ir para o cofre do pet.');
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    const reason = safeRejectionReason(def, {
      w: this.safeGrid.width,
      h: this.safeGrid.height,
    });
    if (reason) {
      this.toast('warning', reason);
      return false;
    }

    const quantity = entry.instance.quantity;
    const simBackpack = cloneGrid(this.backpack);
    const simSafe = cloneGrid(this.safeGrid);
    const instance = removeItem(simBackpack, instanceId);
    if (!instance) {
      this.toast('error', 'Item não encontrado na mochila.');
      return false;
    }

    const result = addItem(simSafe, instance);
    if (result.remainingQuantity > 0) {
      this.toast('warning', 'Não há espaço no cofre do pet.');
      return false;
    }

    this.backpack = simBackpack;
    this.safeGrid = simSafe;
    // O cofre fica fora do peso carregado: guardar sempre alivia a mochila.
    this.commit(true, true);
    this.toast(
      'success',
      `Guardado no cofre do pet: ${def?.name ?? instanceId} ×${quantity}.`,
    );
    return true;
  }

  /**
   * Cofre → mochila. Exige mochila equipada, respeita o teto efetivo de peso
   * (capacidade total do operador × 1,2) e funde pilhas compatíveis (munição)
   * antes de alocar célula nova.
   */
  private retrieveFromSafe(instanceId: string): boolean {
    if (!this.petUnlocked) {
      this.toast('warning', PET_SAFE_LOCKED_MESSAGE);
      return false;
    }

    const entry = findItem(this.safeGrid, instanceId);
    if (!entry) {
      this.toast('error', 'Item não encontrado no cofre do pet.');
      return false;
    }

    if (!this.equipment.backpack) {
      this.toast('warning', 'Equipe uma mochila antes de retirar itens do cofre.');
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    const quantity = entry.instance.quantity;
    const simSafe = cloneGrid(this.safeGrid);
    const simBackpack = cloneGrid(this.backpack);
    const instance = removeItem(simSafe, instanceId);
    if (!instance) {
      this.toast('error', 'Item não encontrado no cofre do pet.');
      return false;
    }

    const result = addItem(simBackpack, instance);
    if (result.remainingQuantity > 0) {
      this.toast('warning', 'Não há espaço na mochila para retirar do cofre.');
      return false;
    }

    if (this.exceedsWeightLimit(this.carriedWeightWith(simBackpack, this.beltGrid))) {
      this.toast('warning', this.weightLimitMessage());
      return false;
    }

    this.safeGrid = simSafe;
    this.backpack = simBackpack;
    this.commit(true, true);
    this.toast(
      'success',
      `Retirado do cofre do pet: ${def?.name ?? instanceId} ×${quantity}.`,
    );
    return true;
  }

  /** Instância está equipada como arma ou armadura/cinto/mochila? */
  private isEquippedInstance(instanceId: string): boolean {
    return (
      this.findEquippedWeaponSlot(instanceId) !== null ||
      EQUIPMENT_SLOTS.some((slot) => this.equipment[slot]?.instanceId === instanceId)
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Economia / comerciante (WP0.4)                                          */
  /* ---------------------------------------------------------------------- */

  /**
   * Vende a PILHA INTEIRA de `instanceId` (decisão v0.1: sem venda parcial;
   * para vender parte, use o split/drag antes). Keycard é bloqueado com toast
   * dedicado — nunca entra no cálculo de CR.
   */
  sellItem(instanceId: string, from: 'stash' | 'backpack' | 'belt'): boolean {
    if (from !== 'stash' && from !== 'backpack' && from !== 'belt') {
      this.toast('error', 'Origem de venda inválida.');
      return false;
    }

    if (from === 'stash' && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const grid = this.gridFor(from);
    if (!grid) {
      this.toast('error', from === 'belt' ? 'Nenhum cinto equipado.' : 'Item não encontrado para venda.');
      return false;
    }

    const entry = findItem(grid, instanceId);
    if (!entry) {
      this.toast('error', 'Item não encontrado para venda.');
      return false;
    }

    if (entry.instance.defId === KEYCARD_ITEM_ID) {
      this.toast('warning', 'Cartão-chave não pode ser vendido.');
      return false;
    }

    if (entry.instance.defId === ARENA_PASS_ITEM_ID) {
      this.toast('warning', 'Passe da Arena não pode ser vendido.');
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || !isSellable(entry.instance.defId)) {
      this.toast('error', 'Este item não pode ser vendido.');
      return false;
    }

    const value = sellValue(
      entry.instance.defId,
      entry.instance.quantity,
      this.getSkillModifiers().sellValueMultiplier,
    );
    if (value <= 0) {
      this.toast('warning', 'Este item não tem valor de venda.');
      return false;
    }

    const name = def.name;
    const quantity = entry.instance.quantity;
    removeItem(grid, instanceId);
    this.credits += value;
    this.commit(from !== 'stash', true);
    this.toast('success', `Vendido: ${name} ×${quantity} · +${formatCredits(value)}.`);
    return true;
  }

  /**
   * Atalho `VENDER TODO LOOT`: vende só itens de categoria `loot`, de `stash`,
   * `backpack`, `belt`, `both` (legado: stash + mochila) ou `all`
   * (stash + mochila + cinto; default `both`). O `item_keycard` é preservado
   * mesmo sendo `loot` — a política do plano é explícita nesse ponto.
   *
   * Nada é debitado/creditado se não houver loot vendável.
   */
  sellAllLoot(
    from: 'stash' | 'backpack' | 'belt' | 'both' | 'all' = 'both',
  ): boolean {
    if (
      from !== 'stash' &&
      from !== 'backpack' &&
      from !== 'belt' &&
      from !== 'both' &&
      from !== 'all'
    ) {
      this.toast('error', 'Origem de venda inválida.');
      return false;
    }

    const targets: readonly ('stash' | 'backpack' | 'belt')[] =
      from === 'both'
        ? ['stash', 'backpack']
        : from === 'all'
          ? ['stash', 'backpack', 'belt']
          : [from];

    if (targets.includes('stash') && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    let sold = 0;
    let total = 0;
    let weightChanged = false;
    for (const target of targets) {
      const grid = this.gridFor(target);
      if (!grid) {
        continue;
      }

      for (const entry of [...grid.items]) {
        const def = getItemDef(entry.instance.defId);
        if (!def || def.category !== 'loot') {
          continue;
        }
        if (entry.instance.defId === KEYCARD_ITEM_ID) {
          // O cartão é loot na tabela, mas a política WP0.4 o preserva.
          continue;
        }

        const value = sellValueOf(
          entry.instance,
          this.getSkillModifiers().sellValueMultiplier,
        );
        if (value <= 0) {
          continue;
        }

        removeItem(grid, entry.instance.instanceId);
        sold += 1;
        total += value;
        if (target === 'backpack' || target === 'belt') {
          weightChanged = true;
        }
      }
    }

    if (sold === 0) {
      this.toast(
        'info',
        'Nenhum loot vendável no stash, na mochila ou no cinto.',
      );
      return false;
    }

    this.credits += total;
    this.commit(weightChanged, true);
    this.toast(
      'success',
      `Vendido ${sold}× loot · +${formatCredits(total)}. Cartão-chave preservado.`,
    );
    return true;
  }

  /**
   * Compra de uma oferta fixa. Ordem atômica: resolve oferta → `planBuy`
   * (saldo + espaço na Stash, depois Mochila, com peso) → só então debita e
   * aloca. Sem espaço, NENHUM crédito é debitado.
   */
  buyItem(offerId: string): boolean {
    const offer = getTraderOffer(offerId);
    if (!offer) {
      this.toast('error', `Oferta desconhecida: ${String(offerId)}.`);
      return false;
    }

    const destinations: BuyDestination[] = [];
    if (this.stashAvailable) {
      destinations.push({ target: 'stash', grid: this.stash });
    }
    destinations.push({
      target: 'backpack',
      grid: this.backpack,
      weightKg: this.getCarriedWeightKg(),
      maxWeightKg: this.getMaxCarryLimitKg(),
    });

    const plan = planBuy(offerId, this.credits, destinations);
    if (!plan.ok) {
      const def = getItemDef(offer.defId);
      const name = def?.name ?? offer.defId;
      if (plan.reason === 'insufficient-credits') {
        this.toast(
          'warning',
          `Créditos insuficientes: ${name} custa ${formatCredits(offer.price)}.`,
        );
      } else if (plan.reason === 'no-space') {
        this.toast('warning', 'Sem espaço na stash ou na mochila para a compra.');
      } else {
        this.toast('error', `Oferta desconhecida: ${String(offerId)}.`);
      }
      return false;
    }

    const targetGrid = plan.target === 'stash' ? this.stash : this.backpack;
    const instance: ItemInstance = {
      instanceId: this.createInstanceId(),
      defId: offer.defId,
      quantity: offer.quantity,
    };
    const result = addItem(targetGrid, instance);
    if (result.remainingQuantity > 0) {
      // Defensivo: `planBuy` já simulou o mesmo `addItem`. Nada é debitado.
      this.toast('error', 'Falha ao alocar a compra.');
      return false;
    }

    this.credits -= plan.cost;
    this.commit(plan.target === 'backpack', true);

    const def = getItemDef(offer.defId);
    this.toast(
      'success',
      `Comprado: ${def?.name ?? offer.defId} ×${offer.quantity} · -${formatCredits(plan.cost)}.`,
    );
    return true;
  }

  /* ---------------------------------------------------------------------- */
  /* Progresso de biomas (WP2.3)                                             */
  /* ---------------------------------------------------------------------- */

  /** Cópia do progresso persistido (a UI nunca muta o estado do sistema). */
  getBiomeProgress(): BiomeProgress {
    return {
      extractions: this.biomeProgress.extractions,
      unlocked: [...this.biomeProgress.unlocked],
    };
  }

  /**
   * `cmd:unlockBiome`: alternativa paga em CR para liberar um destino.
   *
   * Ordem atômica: valida bioma → já desbloqueado → custo/saldo → só então
   * debita e acrescenta ao conjunto. Qualquer falha termina sem débito, sem
   * mutação e com toast explicando o motivo.
   */
  unlockBiome(biome: BiomeId): boolean {
    if (!isBiomeId(biome)) {
      this.toast('error', `Bioma inválido: ${String(biome)}.`);
      return false;
    }

    if (isBiomeUnlocked(this.biomeProgress, biome)) {
      this.toast('info', `${BIOMES[biome].name} já está desbloqueado.`);
      return false;
    }

    const requirement = unlockForBiome(biome);
    if (requirement.mode === 'free' || requirement.costCr <= 0) {
      this.toast('error', `${BIOMES[biome].name} não possui desbloqueio pago.`);
      return false;
    }

    if (this.credits < requirement.costCr) {
      this.toast(
        'warning',
        `Créditos insuficientes: ${BIOMES[biome].name} custa ${formatCredits(requirement.costCr)} (saldo ${formatCredits(this.credits)}).`,
      );
      return false;
    }

    this.credits -= requirement.costCr;
    this.biomeProgress = withBiomeUnlocked(this.biomeProgress, biome);
    this.commit(false, true);
    this.toast(
      'success',
      `Acesso liberado: ${BIOMES[biome].name} · -${formatCredits(requirement.costCr)}.`,
    );
    return true;
  }

  /**
   * WP3.2: estado de progressão publicado na UI (cópia defensiva).
   */
  getProgression(): Progression {
    return {
      xp: this.progression.xp,
      level: this.progression.level,
      unspentPoints: this.progression.unspentPoints,
      allocated: { ...this.progression.allocated },
    };
  }

  /** Modificadores efetivos dos talentos alocados (neutros se nenhum). */
  getSkillModifiers(): SkillModifiers {
    return skillModifiers(this.progression.allocated);
  }

  /** Cópia das alas desbloqueadas da Base (Ala 1 sempre presente). */
  getBaseWings(): BaseWings {
    return { unlocked: [...this.baseWings.unlocked] };
  }

  /** Buff pré-raid ativo (cópia) ou `null`. */
  getPreRaidBuff(): PreRaidBuff | null {
    return this.preRaidBuff ? { kind: this.preRaidBuff.kind } : null;
  }

  /**
   * Multiplicador efetivo de reparo/crafting: talento `logistics_discount`
   * × bônus da Ala 2 (−10%). Usado pelo backend e replicado nos previews.
   */
  getRepairCraftCostMultiplier(): number {
    return (
      this.getSkillModifiers().repairCraftCostMultiplier *
      baseRepairCraftCostMultiplier(this.baseWings)
    );
  }

  /**
   * WP3.1: Quick-Stack (Mochila → Stash). Só com stash disponível; a regra
   * pura `planQuickStack` garante atomicidade por instância e zero perdas.
   */
  quickStack(): boolean {
    if (!this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const result = planQuickStack(this.stash, this.backpack);
    if (!result.changed) {
      this.toast('info', 'Quick-Stack: nada para mover (nenhum item repetido na stash).');
      return false;
    }

    this.stash = result.stash;
    this.backpack = result.backpack;
    this.commit(true, true);
    this.toast(
      'success',
      `Quick-Stack: ${result.movedQuantity} unidade(s) em ${result.movedInstances} item(ns) movidas para a stash.`,
    );
    return true;
  }

  /**
   * WP3.1 + P6.4: consome CR + materiais (Stash → Mochila → Cinto, nessa
   * ordem) de forma atômica. Devolve grades simuladas (incluindo o cinto, se
   * equipado) ou `null` sem mutação.
   */
  private prepareBaseCostPayment(
    cost: BaseCost,
    label: string,
  ): {
    stash: InventoryGrid;
    backpack: InventoryGrid;
    belt: InventoryGrid | null;
  } | null {
    if (this.credits < cost.credits) {
      this.toast(
        'warning',
        `Créditos insuficientes: ${label} custa ${formatCredits(cost.credits)} (saldo ${formatCredits(this.credits)}).`,
      );
      return null;
    }

    const missing: string[] = [];
    for (const item of cost.items) {
      const have = countDefInBaseMaterials(
        item.defId,
        this.stash,
        this.backpack,
        this.beltGrid,
      );
      if (have < item.quantity) {
        const name = getItemDef(item.defId)?.name ?? item.defId;
        missing.push(`${item.quantity - have}× ${name}`);
      }
    }
    if (missing.length > 0) {
      this.toast(
        'warning',
        `Materiais insuficientes para ${label}: faltam ${missing.join(', ')}.`,
      );
      return null;
    }

    const simStash = cloneGrid(this.stash);
    const simBackpack = cloneGrid(this.backpack);
    const simBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    for (const item of cost.items) {
      let remaining = item.quantity;
      remaining -= this.consumeDefFromGrid(simStash, item.defId, remaining);
      remaining -= this.consumeDefFromGrid(simBackpack, item.defId, remaining);
      if (remaining > 0 && simBelt) {
        this.consumeDefFromGrid(simBelt, item.defId, remaining);
      }
    }
    return { stash: simStash, backpack: simBackpack, belt: simBelt };
  }

  /**
   * WP3.1: desbloqueia a Ala 2 ou Ala 3 pagando CR + materiais. Valida tudo
   * antes: já desbloqueada, ala inválida, saldo e materiais; falha = nada muda.
   */
  unlockBaseWing(wing: unknown): boolean {
    if (wing !== 2 && wing !== 3) {
      this.toast('error', `Ala inválida: ${String(wing)}.`);
      return false;
    }

    const definition = BASE_WING_DEFINITIONS[wing];
    if (isWingUnlocked(this.baseWings, wing)) {
      this.toast('info', `${definition.name} já está desbloqueada.`);
      return false;
    }

    const cost = BASE_WING_COSTS[wing];
    const weightBefore = this.getCarriedWeightKg();
    const payment = this.prepareBaseCostPayment(cost, definition.name);
    if (!payment) {
      return false;
    }

    this.credits -= cost.credits;
    this.stash = payment.stash;
    this.backpack = payment.backpack;
    if (this.beltGrid && payment.belt) {
      this.beltGrid = payment.belt;
    }
    this.baseWings = withWingUnlocked(this.baseWings, wing);
    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    if (wing === 3) {
      this.bus.emit('base:arenaAccess', { unlocked: true });
    }
    this.toast(
      'success',
      `${definition.name} desbloqueada · -${formatBaseCost(cost)}.`,
    );
    return true;
  }

  /**
   * WP3.1: Especialista em Drones expande o `safeGrid` 2×2 → 3×2. Exige Ala 3
   * e custa 150 CR + 1 Eletrônico; itens existentes preservam as coordenadas.
   */
  upgradeDroneSafe(): boolean {
    // P5.3: o cofre do Pet precisa existir (Mini-Drone fabricado) antes de
    // qualquer expansão 2×2 → 3×2, mesmo com Ala 3/créditos/materiais.
    if (!this.petUnlocked) {
      this.toast('warning', PET_UPGRADE_LOCKED_MESSAGE);
      return false;
    }

    if (!isWingUnlocked(this.baseWings, 3)) {
      this.toast(
        'warning',
        'O upgrade do cofre do drone exige a Ala 3 (Especialista em Drones).',
      );
      return false;
    }

    if (
      isSafeGridUpgraded({
        w: this.safeGrid.width,
        h: this.safeGrid.height,
      })
    ) {
      this.toast('info', 'O cofre do drone já está expandido (3×2 · 6 células).');
      return false;
    }

    const label = 'Upgrade do cofre do drone (3×2)';
    const weightBefore = this.getCarriedWeightKg();
    const payment = this.prepareBaseCostPayment(
      DRONE_SAFE_UPGRADE_COST,
      label,
    );
    if (!payment) {
      return false;
    }

    this.credits -= DRONE_SAFE_UPGRADE_COST.credits;
    this.stash = payment.stash;
    this.backpack = payment.backpack;
    if (this.beltGrid && payment.belt) {
      this.beltGrid = payment.belt;
    }
    this.safeGrid = {
      width: SAFE_GRID_UPGRADED.w,
      height: SAFE_GRID_UPGRADED.h,
      items: this.safeGrid.items,
    };
    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    this.toast(
      'success',
      `Cofre do drone expandido para 3×2 (6 células) · -${formatBaseCost(DRONE_SAFE_UPGRADE_COST)}.`,
    );
    return true;
  }

  /** WP3.1: atendimento do Médico (Ala 3) — cura total sem custo. */
  healAtMedic(): boolean {
    if (!isWingUnlocked(this.baseWings, 3)) {
      this.toast('warning', 'O Médico está na Ala 3 (bloqueada).');
      return false;
    }
    this.toast(
      'success',
      'Atendimento médico concluído: HP restaurado ao máximo.',
    );
    return true;
  }

  /**
   * WP3.1: compra um buff pré-raid no Médico (Ala 3) por 120 CR. Um buff por
   * vez; falha = nada debitado.
   */
  buyPreRaidBuff(kind: unknown): boolean {
    if (!isPreRaidBuffKind(kind)) {
      this.toast('error', `Buff pré-raid inválido: ${String(kind)}.`);
      return false;
    }
    if (!isWingUnlocked(this.baseWings, 3)) {
      this.toast('warning', 'O Médico está na Ala 3 (bloqueada).');
      return false;
    }
    if (this.preRaidBuff !== null) {
      const active = PRE_RAID_BUFF_DEFS[this.preRaidBuff.kind];
      this.toast(
        'info',
        `Já existe um buff pré-raid ativo: ${active.label}.`,
      );
      return false;
    }
    if (this.credits < MEDIC_BUFF_COST_CR) {
      this.toast(
        'warning',
        `Créditos insuficientes: ${PRE_RAID_BUFF_DEFS[kind].label} custa ${formatCredits(MEDIC_BUFF_COST_CR)}.`,
      );
      return false;
    }

    this.credits -= MEDIC_BUFF_COST_CR;
    this.preRaidBuff = { kind };
    this.commit(false, true);
    this.toast(
      'success',
      `Buff pré-raid ativado: ${PRE_RAID_BUFF_DEFS[kind].label} · -${formatCredits(MEDIC_BUFF_COST_CR)}.`,
    );
    return true;
  }

  /**
   * WP3.1: consome o buff pré-raid no início da raid (RaidScene). Devolve o
   * buff aplicado e persiste `null` para valer só na próxima incursão.
   */
  consumePreRaidBuff(): PreRaidBuff | null {
    if (!this.preRaidBuff) {
      return null;
    }
    const buff: PreRaidBuff = { kind: this.preRaidBuff.kind };
    this.preRaidBuff = null;
    this.commit(false, true);
    return buff;
  }

  /**
   * `cmd:allocateSkill`: aloca 1 ponto em um nó (rank 1). Valida existência,
   * já alocado, pré-requisitos e pontos disponíveis; falha = nada muda.
   */
  allocateSkill(nodeId: string): boolean {
    if (!isSkillNodeId(nodeId)) {
      this.toast('error', `Talento desconhecido: ${String(nodeId)}.`);
      return false;
    }

    const node = getSkillNode(nodeId);
    if (!node) {
      this.toast('error', `Talento desconhecido: ${String(nodeId)}.`);
      return false;
    }

    if ((this.progression.allocated[nodeId] ?? 0) > 0) {
      this.toast('info', `${node.name} já está alocado.`);
      return false;
    }

    if (!prerequisitesMet(this.progression, nodeId)) {
      this.toast('warning', `Pré-requisito pendente para ${node.name}.`);
      return false;
    }

    if (!canAllocate(this.progression, nodeId)) {
      this.toast('warning', 'Sem pontos de talento disponíveis.');
      return false;
    }

    this.progression = allocateSkillPure(this.progression, nodeId);
    this.commit(false, true);
    this.toast('success', `Talento alocado: ${node.name}.`);
    return true;
  }

  /**
   * `cmd:respecSkills`: devolve todos os pontos alocados pagando 25 CR por
   * ponto. Validado antes de qualquer mutação (saldo + pontos alocados);
   * falha = nada muda.
   */
  respecSkills(): boolean {
    const cost = respecCostCr(this.progression);
    if (cost <= 0) {
      this.toast('info', 'Nenhum talento alocado para reembolsar.');
      return false;
    }

    if (this.credits < cost) {
      this.toast(
        'warning',
        `Créditos insuficientes: RESPEC custa ${formatCredits(cost)} (saldo ${formatCredits(this.credits)}).`,
      );
      return false;
    }

    const refunded = Object.values(this.progression.allocated).reduce(
      (sum, rank) => sum + (rank > 0 ? 1 : 0),
      0,
    );
    this.credits -= cost;
    this.progression = respecSkillsPure(this.progression);
    this.commit(false, true);
    this.toast(
      'success',
      `RESPEC concluído: ${refunded} ponto(s) reembolsado(s) · -${formatCredits(cost)}.`,
    );
    return true;
  }

  /**
   * Concede XP avulso (Arena/outros modos ou `cmd:grantXp`). Valida inteiro
   * ≥ 0; aplica nível/pontos, persiste e publica o resumo `xpGained`.
   */
  grantXp(amount: number, source: XpSource = 'grant'): boolean {
    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      !Number.isInteger(amount) ||
      amount < 0
    ) {
      this.toast('error', `XP inválido: inteiro ≥ 0 esperado (${String(amount)}).`);
      return false;
    }

    if (amount === 0) {
      return true;
    }

    const result = applyXp(this.progression, amount);
    this.progression = result.progress;
    this.commit(false, true);
    this.publishXpSummary(result, source);
    if (result.leveledUp) {
      this.toast(
        'success',
        `NÍVEL ${result.levelAfter} — +${result.pointsGained} ponto(s) de talento.`,
      );
    }
    return true;
  }

  /**
   * Processa `run:ended` uma única vez: mantém o incremento de biomas da
   * extração (WP2.3), concede XP (extração ou XP parcial na morte/timeout),
   * persiste e publica o resumo `progression:xpGained` para o ResultOverlay.
   */
  private handleRunEnded(payload: GameEventMap['run:ended']): void {
    let unlockedNow: BiomeId[] = [];
    let changed = false;

    if (payload.outcome === 'extracted') {
      const before = this.biomeProgress;
      this.biomeProgress = withExtractionRecorded(before);
      unlockedNow = this.biomeProgress.unlocked.filter(
        (biome) => !before.unlocked.includes(biome),
      );
      changed = true;
    }

    const xp = xpForRun(payload.stats);
    let xpResult: XpApplication | null = null;
    if (xp > 0) {
      xpResult = applyXp(this.progression, xp);
      this.progression = xpResult.progress;
      changed = true;
    }

    if (changed) {
      this.commit(false, true);
    }

    if (unlockedNow.length > 0) {
      this.toast(
        'success',
        `DESTINO DESBLOQUEADO: ${unlockedNow.map((biome) => BIOMES[biome].name).join(', ')}.`,
      );
    }

    if (xpResult?.leveledUp) {
      this.toast(
        'success',
        `NÍVEL ${xpResult.levelAfter} — +${xpResult.pointsGained} ponto(s) de talento.`,
      );
    }

    // Sempre publica um resumo novo por run (inclusive 0 XP) para o overlay
    // não herdar o resumo retido da incursão anterior.
    const summary: XpGainedSummary = {
      xp: xpResult?.xpGained ?? 0,
      levelBefore: xpResult?.levelBefore ?? this.progression.level,
      levelAfter: this.progression.level,
      pointsGained: xpResult?.pointsGained ?? 0,
      leveledUp: (xpResult?.pointsGained ?? 0) > 0,
      source: 'run',
    };
    this.bus.publishXpGained(summary);
  }

  /* ---------------------------------------------------------------------- */
  /* WP3.3 — Arena de Sobrevivência/Ondas                                   */
  /* ---------------------------------------------------------------------- */

  /** Passes da Arena disponíveis na Stash + Mochila + Cinto (P6.4). */
  countArenaPasses(): number {
    return countArenaPassesPure(this.stash, this.backpack, this.beltGrid);
  }

  /**
   * `cmd:enterArena`: consome 1 `item_arena_pass` da Stash, da Mochila ou do
   * Cinto (nessa ordem; P6.4: paridade total do cinto) de forma atômica e
   * persiste. Sem passe ⇒ toast, nada muda e `arena:entered` não é emitido.
   */
  enterArena(seed?: number): boolean {
    const available = this.countArenaPasses();
    if (available < 1) {
      this.toast(
        'warning',
        'Passe da Arena necessário (compre no Comerciante ou encontre em cofres/chefes).',
      );
      return false;
    }

    const simStash = cloneGrid(this.stash);
    const simBackpack = cloneGrid(this.backpack);
    const simBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    let consumed = this.consumeDefFromGrid(simStash, ARENA_PASS_ITEM_ID, 1);
    let fromBackpack = false;
    let fromBelt = false;
    if (consumed < 1) {
      const extra = this.consumeDefFromGrid(
        simBackpack,
        ARENA_PASS_ITEM_ID,
        1 - consumed,
      );
      fromBackpack = extra > 0;
      consumed += extra;
    }
    if (consumed < 1 && simBelt) {
      const extra = this.consumeDefFromGrid(
        simBelt,
        ARENA_PASS_ITEM_ID,
        1 - consumed,
      );
      fromBelt = extra > 0;
      consumed += extra;
    }
    if (consumed < 1) {
      this.toast('warning', 'Passe da Arena necessário.');
      return false;
    }

    this.stash = simStash;
    this.backpack = simBackpack;
    if (this.beltGrid && simBelt) {
      this.beltGrid = simBelt;
    }
    // Mochila e cinto alteram o peso carregado; a Stash não.
    this.commit(fromBackpack || fromBelt, true);
    this.toast(
      'success',
      'PASSE DA ARENA CONSUMIDO — SESSÃO DE SOBREVIVÊNCIA INICIADA.',
    );

    const nextSeed =
      typeof seed === 'number' && Number.isFinite(seed)
        ? Math.trunc(seed) >>> 0
        : undefined;
    this.bus.emit(
      'arena:entered',
      nextSeed === undefined ? {} : { seed: nextSeed },
    );
    return true;
  }

  /**
   * Liquida uma sessão da Arena:
   * - extração: credita CR + itens acumulados (Stash primeiro; excedente vai
   *   à Mochila respeitando peso; o que ainda não couber vira CR pelo valor de
   *   tabela — nada é perdido silenciosamente); persiste; NÃO toca
   *   `biomeProgress` nem incrementa extrações de bioma.
   * - morte: não concede prêmios; concede XP parcial de ondas/abates; não
   *   altera equipamento/mochila/stash (regra da Arena: só passa e prêmios
   *   não extraídos se perdem).
   * Em ambos os casos aplica XP com `xpForRun(arenaWaves)` e publica
   * `progression:xpGained` com `source: 'arena'`.
   */
  settleArena(input: ArenaSettlementInput): ArenaSettlementResult | null {
    if (!input || (input.outcome !== 'extracted' && input.outcome !== 'dead')) {
      return null;
    }
    const wavesCleared = input.wavesCleared;
    const kills = input.kills;
    if (
      typeof wavesCleared !== 'number' ||
      !Number.isInteger(wavesCleared) ||
      wavesCleared < 0 ||
      typeof kills !== 'number' ||
      !Number.isInteger(kills) ||
      kills < 0 ||
      typeof input.seed !== 'number' ||
      !Number.isFinite(input.seed)
    ) {
      return null;
    }

    const seed = Math.trunc(input.seed) >>> 0;
    const reward = arenaReward(wavesCleared);
    let granted: ArenaSettlementGrant | null = null;
    let weightChanged = false;

    if (input.outcome === 'extracted') {
      const simStash = cloneGrid(this.stash);
      const simBackpack = cloneGrid(this.backpack);
      const grantedTotals = new Map<ItemId, number>();
      const convertedTotals = new Map<ItemId, number>();
      let totalCredits = reward.credits;
      let carriedKg = this.carriedWeightWith(simBackpack, this.beltGrid);
      const maxCarryKg = this.getMaxCarryLimitKg();

      for (const item of reward.items) {
        const def = getItemDef(item.defId);
        if (!def) {
          continue;
        }
        let remaining = item.quantity;

        if (remaining > 0) {
          const leftover = this.addQuantityToGrid(simStash, item.defId, remaining);
          const added = remaining - leftover;
          if (added > 0) {
            grantedTotals.set(item.defId, (grantedTotals.get(item.defId) ?? 0) + added);
          }
          remaining = leftover;
        }

        if (remaining > 0) {
          let fitByWeight = remaining;
          if (def.weightKg > 0) {
            const headroom = maxCarryKg - carriedKg;
            fitByWeight = Math.max(
              0,
              Math.floor((headroom + WEIGHT_EPSILON) / def.weightKg),
            );
          }
          const attempt = Math.min(remaining, fitByWeight);
          if (attempt > 0) {
            const leftover = this.addQuantityToGrid(simBackpack, item.defId, attempt);
            const added = attempt - leftover;
            if (added > 0) {
              grantedTotals.set(
                item.defId,
                (grantedTotals.get(item.defId) ?? 0) + added,
              );
              carriedKg += def.weightKg * added;
              remaining -= added;
            }
          }
        }

        if (remaining > 0) {
          convertedTotals.set(
            item.defId,
            (convertedTotals.get(item.defId) ?? 0) + remaining,
          );
          totalCredits += Math.round(def.value * remaining);
        }
      }

      const items = sortedRewardItems(grantedTotals);
      const convertedItems = sortedRewardItems(convertedTotals);
      const convertedCredits = totalCredits - reward.credits;
      granted = {
        credits: totalCredits,
        items,
        convertedItems,
        convertedCredits,
      };

      weightChanged =
        this.carriedWeightWith(simBackpack, this.beltGrid) >
        this.carriedWeightWith(this.backpack, this.beltGrid) + WEIGHT_EPSILON;
      this.stash = simStash;
      this.backpack = simBackpack;
      this.credits += totalCredits;
    }

    const xp = arenaXpFor({
      outcome: input.outcome,
      wavesCleared,
      kills,
    });
    let xpResult: XpApplication | null = null;
    if (xp > 0) {
      xpResult = applyXp(this.progression, xp);
      this.progression = xpResult.progress;
    }

    const summary: XpGainedSummary = {
      xp: xpResult?.xpGained ?? 0,
      levelBefore: xpResult?.levelBefore ?? this.progression.level,
      levelAfter: this.progression.level,
      pointsGained: xpResult?.pointsGained ?? 0,
      leveledUp: (xpResult?.pointsGained ?? 0) > 0,
      source: 'arena',
    };

    if (input.outcome === 'extracted' || xp > 0) {
      this.commit(weightChanged, true);
    }
    this.bus.publishXpGained(summary);

    if (xpResult?.leveledUp) {
      this.toast(
        'success',
        `NÍVEL ${xpResult.levelAfter} — +${xpResult.pointsGained} ponto(s) de talento.`,
      );
    }
    if (granted) {
      const convertedNote =
        granted.convertedCredits > 0
          ? ` (sem espaço: ${granted.convertedCredits} CR convertidos)`
          : '';
      this.toast(
        'success',
        `Arena extraída: +${formatCredits(granted.credits)}${convertedNote}.`,
      );
    }

    return {
      outcome: input.outcome,
      seed,
      wavesCleared,
      kills,
      reward,
      granted,
      xp,
      xpSummary: summary,
    };
  }

  /**
   * Encerra a sessão (extração ou morte), persiste, limpa `raidWasActive` e
   * publica `arena:ended` retido no GameBus.
   */
  endArenaSession(input: ArenaSettlementInput): ArenaSettlementResult | null {
    const result = this.settleArena(input);
    if (!result) {
      return null;
    }
    const elapsedMs =
      typeof input.elapsedMs === 'number' &&
      Number.isFinite(input.elapsedMs) &&
      input.elapsedMs > 0
        ? Math.floor(input.elapsedMs)
        : 0;

    if (this.raidWasActive) {
      this.raidWasActive = false;
      this.saveSink?.schedule(this.createSaveData());
    }
    this.saveNow();

    const payload: ArenaEndedPayload = {
      outcome: result.outcome,
      seed: result.seed,
      wavesCleared: result.wavesCleared,
      kills: result.kills,
      elapsedMs,
      reward: result.reward,
      granted: result.granted,
      xp: result.xp,
      xpSummary: result.xpSummary,
    };
    this.bus.publishArenaEnded(payload);
    return result;
  }

  private handleExtractArenaCommand(
    payload: GameEventMap['cmd:extractArena'] | undefined,
  ): void {
    if (!payload || typeof payload !== 'object') {
      this.toast('error', 'Pedido de extração da Arena inválido.');
      return;
    }
    const result = this.endArenaSession({
      outcome: 'extracted',
      seed: payload.seed,
      wavesCleared: payload.wavesCleared,
      kills: payload.kills,
      elapsedMs: payload.elapsedMs,
    });
    if (!result) {
      this.toast('error', 'Pedido de extração da Arena inválido.');
    }
  }

  private publishXpSummary(result: XpApplication, source: XpSource): void {
    this.bus.publishXpGained({
      xp: result.xpGained,
      levelBefore: result.levelBefore,
      levelAfter: result.levelAfter,
      pointsGained: result.pointsGained,
      leveledUp: result.leveledUp,
      source,
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Bancada e desmontagem (WP1.3)                                           */
  /* ---------------------------------------------------------------------- */

  /**
   * FABRICAR na Bancada do Abrigo (fora de raid, stash destravada).
   *
   * Ordem atômica: clona as grades → `planCraft` (Stash + Mochila + Cinto,
   * P6.4) → aplica o plano de consumo nas CÓPIAS → entrega o produto na Stash
   * (ou Mochila se a Stash não comportar) → só então troca o estado real,
   * publica e persiste. Qualquer falha anterior deixa as grades e o save
   * intactos.
   */
  craftItem(recipeId: string): boolean {
    if (this.raidWasActive || !this.stashAvailable) {
      this.toast('warning', 'A Bancada só opera no abrigo, fora da incursão.');
      return false;
    }

    // P5.3: o Mini-Drone é único — recusa antes de qualquer validação/consumo.
    if (
      getCraftRecipe(recipeId)?.special === 'pet_drone' &&
      this.petUnlocked
    ) {
      this.toast(
        'info',
        'Mini-Drone Mula-01 já foi fabricado: Cofre Seguro 2×2 já está liberado.',
      );
      return false;
    }

    const simStash = cloneGrid(this.stash);
    const simBackpack = cloneGrid(this.backpack);
    const simBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    const plan = planCraft(recipeId, simStash, simBackpack, {
      stashAvailable: true,
      beltWeightKg: this.beltWeightKg(),
      maxWeightKg: this.getMaxCarryLimitKg(),
      costMultiplier: this.getRepairCraftCostMultiplier(),
      beltGrid: simBelt,
    });

    if (!plan.ok || !plan.recipe) {
      this.craftFailureToast(recipeId, plan.reason);
      return false;
    }

    // P5.3: receita especial do Mini-Drone ("Mula-01") — sem item novo nem
    // espaço/peso; desbloqueia o Pet e garante o cofre seguro 2×2 vazio.
    if (plan.special === 'pet_drone') {
      if (this.petUnlocked) {
        this.toast(
          'info',
          'Mini-Drone Mula-01 já foi fabricado: Cofre Seguro 2×2 já está liberado.',
        );
        return false;
      }

      applyConsumptionSteps(simStash, simBackpack, plan.steps, simBelt);
      this.petUnlocked = true;
      // O cofre já nasce 2×2 vazio no save padrão; itens/conteúdo legados
      // eventualmente presentes nunca são apagados ao liberar o Pet.
      const specialWeightChanged = plan.steps.some(
        (step) => step.target === 'backpack' || step.target === 'belt',
      );
      this.stash = simStash;
      this.backpack = simBackpack;
      if (this.beltGrid && simBelt) {
        this.beltGrid = simBelt;
      }
      this.commit(specialWeightChanged, true);
      this.toast(
        'success',
        'Mini-Drone Mula-01 fabricado: Cofre Seguro 2×2 liberado!',
      );
      return true;
    }

    if (!plan.output || !plan.target) {
      this.craftFailureToast(recipeId, plan.reason);
      return false;
    }

    applyConsumptionSteps(simStash, simBackpack, plan.steps, simBelt);

    const output = plan.output;
    const targetGrid = plan.target === 'stash' ? simStash : simBackpack;
    // `addCraftOutput` usa o mesmo particionamento por `stackMax` do
    // planejamento (um ID novo por pilha entregue).
    if (!addCraftOutput(targetGrid, output, () => this.createInstanceId())) {
      // Defensivo: `planCraft` simulou exatamente a mesma alocação.
      this.toast('error', 'Falha ao alocar o produto da Bancada.');
      return false;
    }

    const weightChanged =
      plan.target === 'backpack' ||
      plan.steps.some(
        (step) => step.target === 'backpack' || step.target === 'belt',
      );
    this.stash = simStash;
    this.backpack = simBackpack;
    if (this.beltGrid && simBelt) {
      this.beltGrid = simBelt;
    }
    this.commit(weightChanged, true);

    const name = getItemDef(output.defId)?.name ?? output.defId;
    this.toast(
      'success',
      `Fabricado: ${name} ×${output.quantity} · ${plan.target === 'stash' ? 'stash' : 'mochila'}.`,
    );
    return true;
  }

  private craftFailureToast(recipeId: string, reason: CraftFailure | null): void {
    if (reason === 'unknown-recipe') {
      this.toast('error', `Receita desconhecida: ${String(recipeId)}.`);
    } else if (reason === 'missing-ingredients') {
      this.toast(
        'warning',
        'Faltam ingredientes na stash, na mochila ou no cinto.',
      );
    } else if (reason === 'overweight') {
      this.toast('warning', this.weightLimitMessage());
    } else {
      this.toast('warning', 'Sem espaço na stash ou na mochila para o produto.');
    }
  }

  /**
   * DESMONTAGEM DIFERENCIADA (WP4.7).
   *
   * O modo é decidido AQUI, no backend: com stash destravada e fora de raid
   * (`BaseScene`) a operação é gratuita, rende +20% e entrega os materiais na
   * MESMA grade de origem (Mochila ou Stash). Durante a incursão/arena a stash
   * está travada, exige-se uma Multitool com carga em Mochila/Cinto/cofre do
   * Pet, consome-se 1 carga (a ferramenta quebra na última) e o rendimento é
   * o base de campo entregue na Mochila.
   *
   * Toda a regra vem dos planos puros de `disassemblyMath`; aqui só são
   * feitos os guardas de posse/equipamento, o commit atômico das grades
   * resultantes, a geração de IDs únicos e os toasts.
   */
  disassembleItem(
    instanceId: string,
    source?: 'backpack' | 'stash' | 'belt',
  ): boolean {
    const fromBase = this.stashAvailable && !this.raidWasActive;
    const origin: 'backpack' | 'stash' | 'belt' =
      source === 'stash' || source === 'backpack' || source === 'belt'
        ? source
        : findItem(this.backpack, instanceId)
          ? 'backpack'
          : this.beltGrid && findItem(this.beltGrid, instanceId)
            ? 'belt'
            : 'stash';

    if (
      this.findEquippedWeaponSlot(instanceId) !== null ||
      EQUIPMENT_SLOTS.some((slot) => this.equipment[slot]?.instanceId === instanceId)
    ) {
      this.toast('warning', 'Itens equipados não podem ser desmontados.');
      return false;
    }

    const options = {
      scrapBonus: this.getSkillModifiers().disassemblyScrapBonus,
      beltWeightKg: this.beltWeightKg(),
      maxWeightKg: this.getMaxCarryLimitKg(),
    };

    if (fromBase) {
      const grid =
        origin === 'stash'
          ? this.stash
          : origin === 'backpack'
            ? this.backpack
            : this.beltGrid;
      if (!grid) {
        this.toast('warning', 'Item não encontrado na mochila, na stash nem no cinto.');
        return false;
      }
      const entry = findItem(grid, instanceId);
      if (!entry) {
        this.toast('warning', 'Item não encontrado na mochila, na stash nem no cinto.');
        return false;
      }

      const name = getItemDef(entry.instance.defId)?.name ?? entry.instance.defId;
      const plan = planBaseDisassembly(
        entry.instance,
        { target: origin, grid },
        options,
      );
      if (!plan.ok || !plan.yield || !plan.grid) {
        this.baseDisassemblyFailureToast(plan, origin);
        return false;
      }

      this.remapPlannedOutputIds(plan.grid);
      if (origin === 'stash') {
        this.stash = plan.grid;
      } else if (origin === 'backpack') {
        this.backpack = plan.grid;
      } else {
        this.beltGrid = plan.grid;
      }
      this.commit(origin !== 'stash', true);
      this.toast(
        'success',
        `Desmontado na Base (+20%): ${name} → ${formatDisassemblyYield(plan.yield)} · ${
          origin === 'stash' ? 'stash' : origin === 'backpack' ? 'mochila' : 'cinto'
        }.`,
      );
      return true;
    }

    // Campo/raid: origem aceita é a Mochila ou o Cinto; a stash está travada.
    if (origin !== 'backpack' && origin !== 'belt') {
      this.toast(
        'warning',
        'Só é possível desmontar itens da mochila ou do cinto durante a incursão.',
      );
      return false;
    }
    const entry =
      origin === 'belt'
        ? this.beltGrid
          ? findItem(this.beltGrid, instanceId)
          : undefined
        : findItem(this.backpack, instanceId);
    if (!entry) {
      this.toast('warning', 'Só é possível desmontar itens da mochila ou do cinto.');
      return false;
    }

    const name = getItemDef(entry.instance.defId)?.name ?? entry.instance.defId;
    const grids = {
      backpack: this.backpack,
      belt: this.beltGrid,
      // P5.3: cofre bloqueado não fornece multitool nem é alterado.
      safeGrid: this.petUnlocked ? this.safeGrid : null,
    };
    const plan = planFieldDisassembly(entry.instance, grids, options);
    if (!plan.ok || !plan.grids || !plan.yield) {
      this.fieldDisassemblyFailureToast(plan);
      return false;
    }

    const tool = plan.tool;
    const broken = tool ? !this.gridHasInstance(plan.grids, tool.instanceId) : false;
    this.remapPlannedOutputIds(plan.grids.backpack);

    this.backpack = plan.grids.backpack;
    if (this.beltGrid) {
      this.beltGrid = plan.grids.belt;
    }
    if (this.petUnlocked) {
      this.safeGrid = plan.grids.safeGrid ?? this.safeGrid;
    }
    this.commit(true, true);

    if (broken) {
      this.toast(
        'warning',
        'Multitool quebrada: cargas esgotadas. Leve outra para desmontar em campo.',
      );
    }
    this.toast('success', `Desmontado: ${name} → ${formatDisassemblyYield(plan.yield)}.`);
    return true;
  }

  /** IDs dos planos puros são determinísticos; o backend garante unicidade. */
  private remapPlannedOutputIds(grid: InventoryGrid): void {
    for (const entry of grid.items) {
      const instanceId = entry.instance.instanceId;
      if (
        instanceId.startsWith('field-disassemble-') ||
        instanceId.startsWith('base-disassemble-')
      ) {
        entry.instance.instanceId = this.createInstanceId();
      }
    }
  }

  private gridHasInstance(grids: MultitoolGrids, instanceId: string): boolean {
    return (
      findItem(grids.backpack, instanceId) !== undefined ||
      (grids.belt !== null && findItem(grids.belt, instanceId) !== undefined) ||
      (grids.safeGrid !== null && findItem(grids.safeGrid, instanceId) !== undefined)
    );
  }

  private baseDisassemblyFailureToast(
    plan: BaseDisassemblyPlan,
    origin: 'backpack' | 'stash' | 'belt',
  ): void {
    if (plan.reason === 'not-disassemblable') {
      this.toast('warning', 'Este item não pode ser desmontado.');
    } else if (plan.reason === 'overweight') {
      this.toast('warning', this.weightLimitMessage());
    } else if (plan.reason === 'no-space') {
      this.toast(
        'warning',
        `Sem espaço na ${
          origin === 'stash' ? 'stash' : origin === 'backpack' ? 'mochila' : 'cinto'
        } para o resultado da desmontagem.`,
      );
    } else {
      this.toast('warning', 'Item não encontrado na grade de origem.');
    }
  }

  private fieldDisassemblyFailureToast(plan: FieldDisassemblyPlan): void {
    if (plan.reason === 'requires-multitool') {
      this.toast(
        'warning',
        `${MULTITOOL_REQUIRED_LABEL}: desmontagem em campo exige uma Multitool com carga na Mochila, Cinto ou Cofre do Pet.`,
      );
    } else if (plan.reason === 'not-disassemblable') {
      this.toast('warning', 'Este item não pode ser desmontado.');
    } else if (plan.reason === 'overweight') {
      this.toast('warning', this.weightLimitMessage());
    } else if (plan.reason === 'no-space') {
      this.toast('warning', 'Sem espaço na mochila para o resultado da desmontagem.');
    } else {
      this.toast('warning', 'Item não encontrado na mochila ou no cinto.');
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Durabilidade e reparo (WP2.1 / P2.1)                                    */
  /* ---------------------------------------------------------------------- */

  /**
   * Consome durabilidade da arma equipada (chamado pelo WeaponSystem a cada
   * disparo via porta opcional). Piso em 0; publica e persiste o loadout.
   */
  wearWeaponDurability(
    instanceId: string,
    amount: number = WEAPON_DURABILITY_WEAR_PER_SHOT,
  ): boolean {
    const slot = this.findEquippedWeaponSlot(instanceId);
    if (slot === null) {
      return false;
    }

    const weapon = this.weapons[slot];
    if (!weapon) {
      return false;
    }

    const def = getItemDef(weapon.defId);
    const max = getItemMaxDurability(def ?? weapon.defId);
    if (max <= 0 || !Number.isFinite(amount) || amount <= 0) {
      return false;
    }

    const current = getItemDurability(weapon, def);
    if (current <= 0) {
      this.weaponWearCarry.delete(instanceId);
      if (weapon.durability !== 0) {
        weapon.durability = 0;
        this.commit(false, true);
      }
      return false;
    }

    // WP3.2: talento de durabilidade reduz o desgaste (×0,85). O total
    // fracionário é acumulado por instância; com o multiplicador neutro (×1)
    // cada chamada de 1 ponto continua desgastando exatamente 1.
    const rawMultiplier = this.getSkillModifiers().weaponWearMultiplier;
    const multiplier =
      Number.isFinite(rawMultiplier) && rawMultiplier > 0 ? rawMultiplier : 1;
    const effectiveWear = amount * multiplier;
    const carried = (this.weaponWearCarry.get(instanceId) ?? 0) + effectiveWear;
    const wear = Math.floor(carried + 1e-9);
    const remainder = Math.max(0, carried - wear);
    if (wear <= 0) {
      this.weaponWearCarry.set(instanceId, remainder);
      return true;
    }
    this.weaponWearCarry.set(instanceId, remainder);

    const next = Math.max(0, current - wear);
    weapon.durability = next;
    if (next <= 0) {
      this.weaponWearCarry.delete(instanceId);
    }
    this.reportDurabilityChange(
      current,
      next,
      max,
      def?.name ?? weapon.defId,
      'weapon',
    );
    this.commit(false, true);
    return true;
  }

  /**
   * Consome durabilidade da armadura/capacete equipado (evento
   * `equipment:wear` publicado pelo CombatSystem após dano absorvido).
   */
  wearEquippedDurability(
    slot: EquipmentSlotId,
    instanceId: string,
    amount: number,
  ): boolean {
    if (!isEquipmentSlotId(slot)) {
      return false;
    }

    const equipped = this.equipment[slot];
    if (!equipped || equipped.instanceId !== instanceId) {
      return false;
    }

    const def = getItemDef(equipped.defId);
    const max = getItemMaxDurability(def ?? equipped.defId);
    const wear =
      Number.isFinite(amount) && amount > 0 ? Math.max(1, Math.ceil(amount)) : 0;
    if (max <= 0 || wear <= 0) {
      return false;
    }

    const current = getItemDurability(equipped, def);
    if (current <= 0) {
      return false;
    }

    const next = Math.max(0, current - wear);
    equipped.durability = next;
    this.reportDurabilityChange(
      current,
      next,
      max,
      def?.name ?? equipped.defId,
      'armor',
    );
    this.commit(false, true);
    return true;
  }

  private reportDurabilityChange(
    before: number,
    after: number,
    max: number,
    label: string,
    kind: 'weapon' | 'armor',
  ): void {
    if (max <= 0) {
      return;
    }
    if (before > 0 && after <= 0) {
      this.toast(
        'warning',
        kind === 'weapon'
          ? `Arma travada: ${label} sem durabilidade.`
          : `${label} sem durabilidade: proteção zerada.`,
      );
      return;
    }
    if (
      before / max >= LOW_DURABILITY_RATIO &&
      after / max < LOW_DURABILITY_RATIO
    ) {
      this.toast(
        'warning',
        `${label} com durabilidade baixa (${Math.round((after / max) * 100)}%).`,
      );
    }
  }

  /**
   * REPARAR (WP2.1; P6.4: paridade do cinto): restaura a durabilidade ao
   * máximo no Abrigo, fora de raid e com a stash destravada.
   *
   * Alvo: instância durável na Stash, Mochila, Cinto ou equipada (armas do
   * loadout, armadura/capacete). Custo determinístico:
   * - `credits`: `max(1, ceil(fraçãoFaltante × def.value × 0,6))` CR;
   * - `scrap`: `ceil(1 + fraçãoFaltante × 3)` × `loot_scrap` consumidas da
   *   Stash, da Mochila e do Cinto (nessa ordem via helpers puros).
   *
   * Atômico: valida pagamento antes; no caso de sucata o consumo roda em
   * grades clonadas e só é aplicado junto com a restauração. Falha = nada muda.
   */
  repairItem(instanceId: string, payment: RepairPayment): boolean {
    if (this.raidWasActive || !this.stashAvailable) {
      this.toast('warning', 'O reparo só funciona no abrigo, fora da incursão.');
      return false;
    }

    if (payment !== 'credits' && payment !== 'scrap') {
      this.toast('error', 'Forma de pagamento inválida para reparo.');
      return false;
    }

    const target = this.findRepairTarget(instanceId);
    if (!target) {
      this.toast('error', 'Item não encontrado no inventário.');
      return false;
    }

    const def = getItemDef(target.defId);
    if (!def) {
      this.toast('error', 'Item desconhecido.');
      return false;
    }

    const max = getItemMaxDurability(def);
    if (max <= 0) {
      this.toast('error', 'Este item não pode ser reparado.');
      return false;
    }

    const current = getItemDurability(target, def);
    if (current >= max) {
      this.toast('info', 'Durabilidade já está no máximo.');
      return false;
    }

    const costMultiplier = this.getRepairCraftCostMultiplier();
    const costs = getRepairCosts(target, def, costMultiplier);
    const creditsCost =
      costs?.creditsCost ??
      repairCostCredits(current, max, def.value, costMultiplier);
    const scrapCost =
      costs?.scrapCost ??
      repairCostScrap(current, max, costMultiplier, def.value);
    const name = def.name;

    if (payment === 'credits') {
      if (this.credits < creditsCost) {
        this.toast(
          'warning',
          `Créditos insuficientes: reparo de ${name} custa ${formatCredits(creditsCost)}.`,
        );
        return false;
      }

      target.durability = max;
      this.weaponWearCarry.delete(instanceId);
      this.credits -= creditsCost;
      this.commit(false, true);
      this.toast('success', `Reparado: ${name} · -${formatCredits(creditsCost)}.`);
      return true;
    }

    const weightBefore = this.getCarriedWeightKg();
    const simStash = cloneGrid(this.stash);
    const simBackpack = cloneGrid(this.backpack);
    const simBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
    const scrapPlan = planRepairScrapConsumption(
      scrapCost,
      simStash,
      simBackpack,
      simBelt,
    );
    if (!scrapPlan.ok) {
      this.toast(
        'warning',
        `Sucata insuficiente: reparo de ${name} exige ${scrapCost}× Sucata.`,
      );
      return false;
    }
    applyRepairScrapConsumption(simStash, simBackpack, scrapPlan.steps, simBelt);

    const simTarget = this.findRepairTarget(instanceId, {
      stash: simStash,
      backpack: simBackpack,
      belt: simBelt,
    });
    if (!simTarget) {
      this.toast('error', 'Item não encontrado no inventário.');
      return false;
    }

    simTarget.durability = max;
    this.weaponWearCarry.delete(instanceId);
    this.stash = simStash;
    this.backpack = simBackpack;
    if (this.beltGrid && simBelt) {
      this.beltGrid = simBelt;
    }
    const weightChanged =
      Math.abs(this.getCarriedWeightKg() - weightBefore) > WEIGHT_EPSILON;
    this.commit(weightChanged, true);
    this.toast('success', `Reparado: ${name} · -${scrapCost}× Sucata.`);
    return true;
  }

  /** Busca a instância no escopo de reparo (Stash, Mochila, Cinto, armas, equipamento). */
  private findRepairTarget(
    instanceId: string,
    grids?: {
      readonly stash: InventoryGrid;
      readonly backpack: InventoryGrid;
      readonly belt?: InventoryGrid | null;
    },
  ): ItemInstance | null {
    const stash = grids?.stash ?? this.stash;
    const backpack = grids?.backpack ?? this.backpack;
    const belt =
      grids && grids.belt !== undefined ? grids.belt : this.beltGrid;
    const fromStash = findItem(stash, instanceId);
    if (fromStash) {
      return fromStash.instance;
    }
    const fromBackpack = findItem(backpack, instanceId);
    if (fromBackpack) {
      return fromBackpack.instance;
    }
    const fromBelt = belt ? findItem(belt, instanceId) : undefined;
    if (fromBelt) {
      return fromBelt.instance;
    }
    for (const weapon of this.weapons) {
      if (weapon?.instanceId === instanceId) {
        return weapon;
      }
    }
    for (const slot of EQUIPMENT_SLOTS) {
      const equipped = this.equipment[slot];
      if (equipped?.instanceId === instanceId) {
        return equipped;
      }
    }
    return null;
  }

  /** Remove até `amount` unidades de `defId` de uma grade (consumo atômico). */
  private consumeDefFromGrid(
    grid: InventoryGrid,
    defId: ItemId,
    amount: number,
  ): number {
    if (amount <= 0) {
      return 0;
    }

    let remaining = amount;
    const nextItems: GridItem[] = [];

    for (const entry of grid.items) {
      if (remaining <= 0) {
        nextItems.push(entry);
        continue;
      }
      if (entry.instance.defId !== defId) {
        nextItems.push(entry);
        continue;
      }

      const taken = Math.min(entry.instance.quantity, remaining);
      entry.instance.quantity -= taken;
      remaining -= taken;

      if (entry.instance.quantity > 0) {
        nextItems.push(entry);
      }
    }

    grid.items = nextItems;
    return amount - remaining;
  }

  /**
   * Peso fora da mochila (cinto + equipamento vestido), usado pelas simulações
   * de craft/desmontagem.
   */
  private beltWeightKg(): number {
    return Math.max(0, this.getCarriedWeightKg() - this.getBackpackWeightKg());
  }

  /** Saldo de CR atual (espelho do campo publicado na UI/save). */
  getCredits(): number {
    return this.credits;
  }

  /**
   * WP4.11: debita `amount` CR do saldo persistente do slot ativo de forma
   * atômica. Valor inválido ou saldo insuficiente devolve `false` sem mutar
   * nada (o chamador decide toast/som). Em sucesso publica `inventory:state`
   * e agenda o save (`commit(false, true)`).
   */
  canAfford(amount: number): boolean {
    if (
      !Number.isFinite(amount) ||
      !Number.isInteger(amount) ||
      amount <= 0
    ) {
      return false;
    }
    return this.credits >= amount;
  }

  spendCredits(amount: number): boolean {
    if (!this.canAfford(amount)) {
      return false;
    }
    this.credits -= amount;
    this.commit(false, true);
    return true;
  }

  /**
   * WP4.11: consome `amount` de um item entre as grades da raid — Mochila,
   * Cinto e cofre seguro do Pet (`safeGrid`) — de forma atômica.
   *
   * `defIds` é a ordem de PRIORIDADE: o primeiro defId com quantidade total
   * suficiente é consumido antes de tentar o próximo. Dentro do defId, a
   * ordem das grades é Mochila → Cinto → safeGrid (pilhas parciais podem ser
   * combinadas). Nada é mutado/devido se nenhum candidato tiver saldo; em
   * sucesso publica UI/peso e persiste no save. Devolve o defId consumido ou
   * `null`.
   */
  consumeItemFromAnyGrid(
    defIds: ItemId | readonly ItemId[],
    amount = 1,
  ): boolean {
    return this.consumeItemFromAnyGridWithId(defIds, amount) !== null;
  }

  /**
   * Variante detalhada de `consumeItemFromAnyGrid`: devolve o `defId`
   * efetivamente consumido (ou `null`). Útil para HUD/toasts.
   */
  consumeItemFromAnyGridWithId(
    defIds: ItemId | readonly ItemId[],
    amount = 1,
  ): ItemId | null {
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
      return null;
    }
    const requested = (
      typeof defIds === 'string' ? [defIds] : [...defIds]
    ).filter((defId) => typeof defId === 'string' && defId.length > 0);
    const order = [...new Set(requested)];
    if (order.length === 0) {
      return null;
    }

    const countDefInGrid = (grid: InventoryGrid, defId: ItemId): number => {
      let total = 0;
      for (const entry of grid.items) {
        if (entry.instance.defId === defId) {
          total += entry.instance.quantity;
        }
      }
      return total;
    };

    for (const defId of order) {
      let available = countDefInGrid(this.backpack, defId);
      if (this.beltGrid) {
        available += countDefInGrid(this.beltGrid, defId);
      }
      // P5.3: cofre bloqueado não é listado nem consumido.
      if (this.petUnlocked) {
        available += countDefInGrid(this.safeGrid, defId);
      }
      if (available < amount) {
        continue;
      }

      const simulatedBackpack = cloneGrid(this.backpack);
      const simulatedBelt = this.beltGrid ? cloneGrid(this.beltGrid) : null;
      const simulatedSafe = this.petUnlocked ? cloneGrid(this.safeGrid) : null;
      let remaining = amount;

      const takenBackpack = this.consumeDefFromGrid(
        simulatedBackpack,
        defId,
        remaining,
      );
      remaining -= takenBackpack;
      let takenBelt = 0;
      if (remaining > 0 && simulatedBelt) {
        takenBelt = this.consumeDefFromGrid(simulatedBelt, defId, remaining);
        remaining -= takenBelt;
      }
      if (remaining > 0 && simulatedSafe) {
        const takenSafe = this.consumeDefFromGrid(
          simulatedSafe,
          defId,
          remaining,
        );
        remaining -= takenSafe;
      }
      if (remaining > 0) {
        continue;
      }

      this.backpack = simulatedBackpack;
      if (simulatedBelt) {
        this.beltGrid = simulatedBelt;
      }
      if (simulatedSafe) {
        this.safeGrid = simulatedSafe;
      }
      const carriedChanged = takenBackpack > 0 || takenBelt > 0;
      this.commit(carriedChanged, true);
      return defId;
    }

    return null;
  }

  /**
   * EQUIPAMENTO BÁSICO (D17 / P5.1). A decisão usa a posse GLOBAL do jogador
   * (armas no loadout/mochila/cinto/stash/safeGrid; munição e medkits em todas
   * as grades) via `buildBasicKitGrant`: só entrega com zero armas e zero
   * munição no total; medkits só se não houver nenhum em lugar algum.
   *
   * Grant vazio ⇒ toast informativo e nenhuma mutação.
   */
  requestBasicKit(): boolean {
    const grant = buildBasicKitGrant({
      hasAnyWeapon: this.hasAnyWeaponOwned(),
      totalAmmo: this.countAmmoInAllGrids(),
      totalMedkits: this.countMedkitsInAllGrids(),
      hasAnyBackpack: this.hasAnyBackpackOwned(),
    });

    const empty =
      !grant.equipPistol &&
      grant.ammo9mm <= 0 &&
      grant.ammo12g <= 0 &&
      grant.medkits <= 0 &&
      grant.equipPouch !== true;

    if (empty) {
      this.toast(
        'info',
        'Equipamento básico indisponível: você ainda possui arma ou munição.',
      );
      return false;
    }

    this.applyBasicKit(grant);
    return true;
  }

  private static safeQuantity(quantity: number): number {
    return Number.isFinite(quantity) && quantity > 0 ? quantity : 0;
  }

  private hasAnyWeaponInGrid(grid: InventoryGrid | null | undefined): boolean {
    if (!grid) {
      return false;
    }

    return grid.items.some(
      (entry) => getWeaponDef(entry.instance.defId) !== undefined,
    );
  }

  private hasAnyWeaponOwned(): boolean {
    if (
      this.weapons.some(
        (weapon) => weapon !== null && getWeaponDef(weapon.defId) !== undefined,
      )
    ) {
      return true;
    }

    return (
      this.hasAnyWeaponInGrid(this.backpack) ||
      this.hasAnyWeaponInGrid(this.beltGrid) ||
      this.hasAnyWeaponInGrid(this.stash) ||
      (this.petUnlocked && this.hasAnyWeaponInGrid(this.safeGrid))
    );
  }

  /**
   * P5.10 (anti-softlock): o jogador possui alguma mochila? Considera o slot
   * equipado E qualquer item de mochila nas grades possuídas (mochila, cinto,
   * stash e cofre do Pet quando desbloqueado). Sem nenhuma, o Equipamento
   * Básico concede uma Pochete Improvisada (`equipPouch: true`).
   */
  private hasAnyBackpackOwned(): boolean {
    if (this.equipment.backpack !== null) {
      return true;
    }

    for (const grid of this.allOwnedGrids()) {
      if (!grid) {
        continue;
      }
      for (const entry of grid.items) {
        const def = getItemDef(entry.instance.defId);
        if (
          def?.category === 'equipment' &&
          def.equipment?.slot === 'backpack'
        ) {
          return true;
        }
      }
    }

    return false;
  }

  private allOwnedGrids(): readonly (InventoryGrid | null | undefined)[] {
    return this.petUnlocked
      ? [this.backpack, this.beltGrid, this.stash, this.safeGrid]
      : [this.backpack, this.beltGrid, this.stash];
  }

  private countAmmoInAllGrids(): number {
    let total = 0;

    for (const grid of this.allOwnedGrids()) {
      if (!grid) {
        continue;
      }
      for (const entry of grid.items) {
        const def = getItemDef(entry.instance.defId);
        if (def?.ammoType !== undefined) {
          total += InventorySystem.safeQuantity(entry.instance.quantity);
        }
      }
    }

    return total;
  }

  private countMedkitsInAllGrids(): number {
    let total = 0;

    for (const grid of this.allOwnedGrids()) {
      if (!grid) {
        continue;
      }
      for (const entry of grid.items) {
        if (
          entry.instance.defId === 'item_medkit' ||
          entry.instance.defId === 'item_medkit_large'
        ) {
          total += InventorySystem.safeQuantity(entry.instance.quantity);
        }
      }
    }

    return total;
  }

  /**
   * Aplica um grant já decidido: pochete anti-softlock (P5.10) quando
   * `grant.equipPouch === true`, pistola no primeiro slot vazio (equipamento
   * lógico direto, sem comando de UI) e munição/medkits via `addQuantityToGrid`
   * na mochila, com fallback para a stash quando a mochila não comporta.
   *
   * A pochete é equipada/redimensionada ANTES dos demais itens para que
   * munição/medkits concedidos caibam na grade 3×3. Se já houver mochila
   * equipada, o passo é ignorado (nunca duplica/sobrescreve).
   */
  applyBasicKit(grant: BasicKitGrant): void {
    const granted: string[] = [];
    let partial = false;
    const weightBefore = this.getCarriedWeightKg();

    if (grant.equipPouch === true && this.equipment.backpack === null) {
      const pouchDef = getItemDef('equip_backpack_pouch');
      const pouchGrid = pouchDef?.equipment?.backpackGrid;
      if (pouchGrid) {
        this.equipment.backpack = {
          instanceId: this.createInstanceId(),
          defId: 'equip_backpack_pouch',
          quantity: 1,
        };
        this.backpack = {
          width: pouchGrid.w,
          height: pouchGrid.h,
          items: [],
        };
        granted.push('pochete');
      }
    }

    if (grant.equipPistol) {
      const emptySlot: WeaponSlotIndex | null =
        this.weapons[0] === null ? 0 : this.weapons[1] === null ? 1 : null;

      if (emptySlot !== null) {
        this.weapons[emptySlot] = {
          instanceId: this.createInstanceId(),
          defId: BASIC_KIT.pistolDefId,
          quantity: 1,
        };
        this.activeIndex = emptySlot;
        granted.push('pistola');
      } else {
        partial = true;
      }
    }

    if (grant.ammo9mm > 0) {
      const added = this.grantQuantity('ammo_9mm', grant.ammo9mm);
      if (added > 0) {
        granted.push(`${added}× 9mm`);
      }
      partial = partial || added < grant.ammo9mm;
    }

    if (grant.ammo12g > 0) {
      const added = this.grantQuantity('ammo_12g', grant.ammo12g);
      if (added > 0) {
        granted.push(`${added}× 12g`);
      }
      partial = partial || added < grant.ammo12g;
    }

    if (grant.medkits > 0) {
      const added = this.grantQuantity('item_medkit', grant.medkits);
      if (added > 0) {
        granted.push(`${added}× medkit`);
      }
      partial = partial || added < grant.medkits;
    }

    const weightChanged =
      this.getCarriedWeightKg() > weightBefore + WEIGHT_EPSILON;
    this.commit(weightChanged, true);

    if (granted.length === 0) {
      this.toast(
        'warning',
        this.stashAvailable
          ? 'Sem espaço na mochila ou na stash para o equipamento básico.'
          : 'Sem espaço na mochila para o equipamento básico.',
      );
      return;
    }

    const suffix = partial ? ' (parcial — sem espaço)' : '';
    this.toast(
      partial ? 'warning' : 'success',
      `Equipamento básico: ${granted.join(' · ')}${suffix}.`,
    );
  }

  /**
   * Marca/desmarca a run ativa no save v3 (D14) e agenda a gravação.
   * Chamado pela cena no início e no fim de cada run.
   */
  setRaidWasActive(flag: boolean): void {
    if (this.raidWasActive === flag) {
      return;
    }

    this.raidWasActive = flag;
    this.saveSink?.schedule(this.createSaveData());
  }

  getRaidWasActive(): boolean {
    return this.raidWasActive;
  }

  /**
   * v0.3.1: liga/desliga o acesso à stash. A cena chama `false` ao iniciar a
   * incursão (e ao voltar do abrigo para o jogo) e `true` ao entrar no abrigo.
   * Sala de teste e lab nunca chamam: permanece `true`, o default.
   *
   * Publica `inventory:state` quando o valor muda para a UI reagir na hora
   * (esconder a grade da stash e os movimentos que a envolvem).
   */
  setStashAvailable(available: boolean): void {
    if (this.stashAvailable === available) {
      return;
    }

    this.stashAvailable = available;
    this.publishInventory();
  }

  getStashAvailable(): boolean {
    return this.stashAvailable;
  }

  /**
   * Regra de morte P5.10 (E4): determinística pela `seed` (default 0 quando
   * omitida, preservando chamadores legados/testes; a raid passa a seed da
   * run) via `resolveDeathPenalty`.
   *
   * - Mochila e cinto EQUIPADOS são SEMPRE perdidos (`equipment.backpack` e
   *   `equipment.belt` viram `null`); seus conteúdos são esvaziados. A grade
   *   da mochila mantém dimensão segura aceita pelo save sem equipamento
   *   (8×6/6×5/10×7; caso contrário `BACKPACK_GRID` 8×6) e o cinto zerado
   *   fica 3×1. Garantias de save: grades sem itens e dimensões válidas.
   * - Armadura/capacete equipados: 45% de chance de perda cada; se
   *   sobreviverem, sofrem 20%–60% de dano na durabilidade atual.
   * - Armas equipadas: NUNCA são perdidas; sofrem 20%–60% de dano na
   *   durabilidade atual (clonadas pelo resolvedor, `activeIndex` preservado).
   * - Stash, `safeGrid` (cofre do Pet), créditos, progressão e biomas ficam
   *   intactos.
   *
   * Publica/persiste (`commit(true, true)`) e devolve o resultado da
   * penalidade (`lostEquipped`/`damaged`/estado final) para a cena montar o
   * resumo `lost[]` do `run:ended`.
   */
  handleDeath(seed: number | string = 0): DeathPenaltyResult {
    const penalty = resolveDeathPenalty({
      seed,
      equipment: {
        armor: this.equipment.armor,
        helmet: this.equipment.helmet,
        belt: this.equipment.belt,
        backpack: this.equipment.backpack,
      },
      weapons: this.weapons,
    });

    this.equipment = {
      armor: penalty.equipment.armor,
      helmet: penalty.equipment.helmet,
      belt: penalty.equipment.belt,
      backpack: penalty.equipment.backpack,
    };
    this.weapons = [penalty.weapons[0], penalty.weapons[1]];
    this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);

    const currentBackpack = this.backpack;
    const width = currentBackpack?.width;
    const height = currentBackpack?.height;
    const keepDimensions =
      (width === BACKPACK_GRID.w && height === BACKPACK_GRID.h) ||
      (width === 6 && height === 5) ||
      (width === 10 && height === 7);
    this.backpack = {
      width: keepDimensions ? width : BACKPACK_GRID.w,
      height: keepDimensions ? height : BACKPACK_GRID.h,
      items: [],
    };
    if (this.beltGrid) {
      this.beltGrid = { width: BELT_GRID.w, height: BELT_GRID.h, items: [] };
    }

    this.commit(true, true);
    return penalty;
  }

  /**
   * RESET SAVE / HARD RESET: apaga todas as chaves de save do perfil no
   * storage (via `SaveSink.reset`, incluindo auxiliares de save/run; áudio é
   * preservado) e rearma o estado em memória do zero: `STARTING_CREDITS`,
   * stash/mochila padrão (Pochete 3×3), safeGrid 2×2 vazio, Pet bloqueado e
   * loadout/equipamento default.
   */
  resetSave(): void {
    this.saveSink?.reset();
    this.usedIds.clear();
    this.nextId = 0;

    const defaults = createDefaultSave({ now: this.now });
    this.stash = {
      width: defaults.stash.width,
      height: defaults.stash.height,
      items: defaults.stash.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    this.weapons = [
      defaults.loadout.weapons[0]
        ? cloneInstance(defaults.loadout.weapons[0])
        : null,
      defaults.loadout.weapons[1]
        ? cloneInstance(defaults.loadout.weapons[1])
        : null,
    ];
    this.activeIndex = resolveActiveIndex(
      this.weapons,
      defaults.loadout.activeIndex,
    );

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    for (const weapon of this.weapons) {
      if (weapon) {
        this.collectInstanceIds(weapon);
      }
    }

    // v0.3.2: reset também rearma equipamento e cinto (defaults v4).
    this.equipment = cloneEquipment(defaults.loadout.equipment);
    this.beltGrid = defaults.loadout.equipment.belt
      ? {
          width: defaults.belt.width,
          height: defaults.belt.height,
          items: defaults.belt.items.map((entry): GridItem => ({
            instance: cloneInstance(entry.instance),
            x: entry.x,
            y: entry.y,
          })),
        }
      : null;
    for (const slot of EQUIPMENT_SLOTS) {
      const equipped = this.equipment[slot];
      if (equipped) {
        this.collectInstanceIds(equipped);
      }
    }
    if (this.beltGrid) {
      for (const entry of this.beltGrid.items) {
        this.collectInstanceIds(entry.instance);
      }
    }

    this.backpack = {
      width: defaults.backpack.width,
      height: defaults.backpack.height,
      items: defaults.backpack.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    for (const entry of this.backpack.items) {
      this.collectInstanceIds(entry.instance);
    }
    // WP1.4: RESET também esvazia o cofre do Pet (default vazio).
    this.safeGrid = {
      width: defaults.safeGrid.width,
      height: defaults.safeGrid.height,
      items: defaults.safeGrid.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    for (const entry of this.safeGrid.items) {
      this.collectInstanceIds(entry.instance);
    }
    // RESET GERAL também rearma a run: a flag v3 fica explícita aqui, em vez
    // de depender do restart da cena para zerá-la. Saldo volta ao inicial.
    this.raidWasActive = false;
    this.credits = STARTING_CREDITS;
    // WP2.3: o reset também zera extrações e desbloqueios pagos/progresso.
    this.biomeProgress = createDefaultBiomeProgress();
    // WP3.2: o reset zera XP/nível/talentos (volta ao padrão nível 1).
    this.progression = createDefaultProgression();
    // WP3.1: reset também volta à Ala 1 e limpa o buff pré-raid.
    this.baseWings = createDefaultBaseWings();
    this.preRaidBuff = null;
    // P5.3: reset rearma o Pet bloqueado (default dos saves novos).
    this.petUnlocked = defaults.petUnlocked;
    this.weaponWearCarry.clear();

    this.commit(true, false);
    this.toast(
      'success',
      `HARD RESET concluído: perfil limpo — ${formatCredits(STARTING_CREDITS)}, stash, mochila, cofre, loadout e biomas padrão restaurados.`,
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Leitura para snapshot/UI                                                */
  /* ---------------------------------------------------------------------- */

  getStash(): InventoryGrid {
    return cloneGrid(this.stash);
  }

  getBackpack(): InventoryGrid {
    return cloneGrid(this.backpack);
  }

  /**
   * Grade da mochila para consumidores externos (WP2/`containerMath`).
   *
   * Devolve uma CÓPIA — o consumidor não deve mutá-la. Para aplicar uma
   * alteração, use `swapBackpackGrid` (substituição atômica validada).
   */
  getBackpackGrid(): InventoryGrid {
    return cloneGrid(this.backpack);
  }

  /**
   * Substituição atômica da grade da mochila (contrato consumido pelo WP2).
   *
   * Valida dimensões (as da mochila equipada), limites/sobreposição de todas
   * as entradas e o peso carregado com o cinto atual. Em qualquer falha devolve
   * `false` sem tocar no estado; em sucesso publica `inventory:state` e agenda
   * o save.
   */
  swapBackpackGrid(next: InventoryGrid): boolean {
    // P5.8/WP1: nunca aceitar itens numa grade fantasma sem mochila equipada.
    if (this.equipment.backpack === null && next.items.length > 0) {
      return false;
    }

    if (
      !Number.isInteger(next.width) ||
      !Number.isInteger(next.height) ||
      next.width !== this.backpack.width ||
      next.height !== this.backpack.height
    ) {
      return false;
    }

    // P5.4/BUG #1: `buildValidatedGrid` pode gerar IDs em remap de colisão;
    // um swap rejeitado não pode deixar esses IDs registrados em `usedIds`.
    const idsBefore = this.snapshotInstanceIds();
    const validated = this.buildValidatedGrid(next);
    if (!validated) {
      this.restoreInstanceIds(idsBefore);
      return false;
    }

    if (
      this.exceedsWeightLimit(
        this.carriedWeightWith(validated, this.beltGrid),
        { backpack: this.equipment.backpack, belt: this.equipment.belt },
      )
    ) {
      this.restoreInstanceIds(idsBefore);
      return false;
    }

    this.backpack = validated;
    this.commit(true, true);
    return true;
  }

  /** Conteúdo do cinto vestível (cópia) ou `null` sem cinto equipado. */
  getBeltGrid(): InventoryGrid | null {
    return this.beltGrid ? cloneGrid(this.beltGrid) : null;
  }

  /** WP1.4: cofre seguro do Pet (cópia; sempre 2×2). */
  getSafeGrid(): InventoryGrid {
    return cloneGrid(this.safeGrid);
  }

  /** Equipamento vestível equipado (cópia; nunca `undefined`). */
  getEquipment(): EquipmentState {
    return cloneEquipment(this.equipment);
  }

  /**
   * P5.8/WP1: indica se há mochila equipada. Consumido pelo Container para
   * evitar depositar itens na grade fantasma quando o slot está vazio.
   */
  hasEquippedBackpack(): boolean {
    return this.equipment.backpack !== null;
  }

  /**
   * P5.8/WP1: indica se o slot de equipamento informado está vazio (sem
   * substituir o item equipado). Usado pelo Container para auto-equip de
   * equipamento vindo da caixa.
   */
  hasFreeEquipmentSlot(slot: EquipmentSlotId): boolean {
    return isEquipmentSlotId(slot) && this.equipment[slot] === null;
  }

  /**
   * P5.8/WP1: primeiro slot de arma livre (`weapons[0]`, depois `weapons[1]`),
   * ou `null` quando ambos estão ocupados.
   */
  getFreeWeaponSlot(): WeaponSlotIndex | null {
    return this.weapons[0] === null ? 0 : this.weapons[1] === null ? 1 : null;
  }

  /**
   * P5.3: peso do equipamento vestido (armas/mods, armadura, capacete, cinto
   * e mochila). Consumido pelo Container para espelhar a validação de peso.
   */
  getEquippedWeightKg(): number {
    return equippedWeightKg(this.getEquippedWeightInput());
  }

  /** Peso só da grade da mochila (sem o cinto). */
  getBackpackWeightKg(): number {
    return sumGridWeight(this.backpack, ITEM_DEFS);
  }

  /**
   * Monta a entrada de peso equipado para `carriedWeight` (P5.3, estilo
   * Tarkov), aplicando overrides do estado CANDIDATO quando informados.
   */
  private getEquippedWeightInput(
    overrides: EquippedWeightOverride = {},
  ): EquippedWeightInput {
    return {
      weapons: overrides.weapons ?? this.weapons,
      armor:
        overrides.armor !== undefined ? overrides.armor : this.equipment.armor,
      helmet:
        overrides.helmet !== undefined
          ? overrides.helmet
          : this.equipment.helmet,
      belt: overrides.belt !== undefined ? overrides.belt : this.equipment.belt,
      backpack:
        overrides.backpack !== undefined
          ? overrides.backpack
          : this.equipment.backpack,
    };
  }

  /** Peso carregado com estado de equipamento candidato (simulações). */
  private carriedWeightWith(
    backpack: InventoryGrid,
    beltGrid: InventoryGrid | null,
    equippedOverrides?: EquippedWeightOverride,
  ): number {
    return carriedWeight(
      backpack,
      beltGrid,
      this.getEquippedWeightInput(equippedOverrides),
    );
  }

  /**
   * Peso carregado (P5.3): mochila + cinto + equipamento vestido (armas com
   * mods, armadura, capacete, cinto e mochila equipados). `safeGrid` isento.
   */
  getCarriedWeightKg(): number {
    return this.carriedWeightWith(this.backpack, this.beltGrid);
  }

  getWeightRatio(): number {
    return kgToWeightRatio(
      this.getCarriedWeightKg(),
      this.getMaxCarryWeightKg(),
    );
  }

  /**
   * Capacidade nominal efetiva (P5.5): base 14 kg + bônus aditivo de cinto e
   * mochila (`computeCarryCapacityKg`) + bônus de talento (ex.: +6 kg
   * `logistics_capacity`) aplicado uma única vez.
   */
  getMaxCarryWeightKg(): number {
    return computeCarryCapacityKg(
      this.equipment,
      this.getSkillModifiers().maxCarryWeightBonusKg,
    );
  }

  /** Teto absoluto efetivo em kg (nominal × 1,2), sem duplicar o talento. */
  getMaxCarryLimitKg(): number {
    return effectiveMaxWeightKg(this.getMaxCarryWeightKg(), 0);
  }

  /** P5.3: `true` quando o Mini-Drone foi fabricado e o cofre 2×2 liberado. */
  isPetUnlocked(): boolean {
    return this.petUnlocked;
  }

  getInventorySummary(): InventorySummary {
    // Mantido público; o teto efetivo acompanha o talento de capacidade.
    let usedSlots = 0;
    let itemCount = this.backpack.items.length;
    let totalSlots = this.backpack.width * this.backpack.height;

    for (const entry of this.backpack.items) {
      const def = getItemDef(entry.instance.defId);
      if (def) {
        usedSlots += def.grid.w * def.grid.h;
      }
    }

    if (this.beltGrid) {
      totalSlots += this.beltGrid.width * this.beltGrid.height;
      itemCount += this.beltGrid.items.length;
      for (const entry of this.beltGrid.items) {
        const def = getItemDef(entry.instance.defId);
        if (def) {
          usedSlots += def.grid.w * def.grid.h;
        }
      }
    }

    return {
      weightKg: this.getCarriedWeightKg(),
      maxWeightKg: this.getMaxCarryWeightKg(),
      usedSlots,
      totalSlots,
      itemCount,
    };
  }

  getInventoryUiState(): InventoryUiState {
    const weightKg = this.getCarriedWeightKg();
    const maxWeightKg = this.getMaxCarryWeightKg();
    const ratio = kgToWeightRatio(weightKg, maxWeightKg);
    const weapons: [ItemInstance | null, ItemInstance | null] = [
      this.weapons[0] ? cloneInstance(this.weapons[0]) : null,
      this.weapons[1] ? cloneInstance(this.weapons[1]) : null,
    ];
    const belt: BeltUiState | null = this.beltGrid
      ? {
          grid: cloneGrid(this.beltGrid),
          slots: this.beltGrid.width * this.beltGrid.height,
        }
      : null;

    return {
      revision: this.revision,
      stash: cloneGrid(this.stash),
      backpack: cloneGrid(this.backpack),
      stashAvailable: this.stashAvailable,
      loadout: {
        weapon: weapons[this.activeIndex],
        weapons,
        activeIndex: this.activeIndex,
        // v0.3.2: sempre preenchido (`createEmptyEquipment()` como base).
        equipment: cloneEquipment(this.equipment),
      },
      belt,
      safeGrid: cloneGrid(this.safeGrid),
      credits: this.credits,
      biomeProgress: this.getBiomeProgress(),
      progression: this.getProgression(),
      baseWings: this.getBaseWings(),
      preRaidBuff: this.getPreRaidBuff(),
      petUnlocked: this.petUnlocked,
      weight: {
        kg: weightKg,
        maxKg: maxWeightKg,
        ratio,
        band: getWeightBand(ratio),
      },
    };
  }

  /**
   * HUD da arma com os dois slots reais.
   *
   * O slot ativo aplica o runtime injetado pelo WeaponSystem (munição,
   * recarga, dispersão); o inativo mostra nome, capacidade base da definição,
   * reserva e mods, sem compartilhar o runtime do ativo.
   */
  getWeaponHudState(runtime: WeaponHudRuntime = {}): WeaponHudState | null {
    const activeWeapon = this.getEquippedWeapon();
    if (!activeWeapon) {
      return null;
    }

    const slotHud = this.buildWeaponSlotHud(activeWeapon, runtime);
    const activeIndex = this.activeIndex;
    const slots: [WeaponSlotHud, WeaponSlotHud] = [
      this.buildWeaponSlotHud(this.weapons[0], activeIndex === 0 ? runtime : null),
      this.buildWeaponSlotHud(this.weapons[1], activeIndex === 1 ? runtime : null),
    ];
    const weaponDef = getWeaponDef(activeWeapon.defId);

    return {
      activeIndex,
      ...slotHud,
      name: slotHud.name ?? activeWeapon.defId,
      reloading: runtime.reloading ?? false,
      spreadDeg:
        runtime.spreadDeg ??
        (weaponDef?.spreadBaseDeg ?? 0) *
          weaponDurabilitySpreadMultiplier(activeWeapon),
      slots,
    };
  }

  private buildWeaponSlotHud(
    weapon: ItemInstance | null,
    runtime: WeaponHudRuntime | null,
  ): WeaponSlotHud {
    if (!weapon) {
      return emptyWeaponSlot();
    }

    const def = getItemDef(weapon.defId);
    const weaponDef = getWeaponDef(weapon.defId);
    const attachedMods: Record<EquipSlot, string | null> = {
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
      stock: null,
    };

    if (weapon.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = weapon.mods[slot];
        if (mod) {
          attachedMods[slot] = getItemDef(mod.defId)?.name ?? mod.defId;
        }
      }
    }

    const maxDurability = getItemMaxDurability(def ?? weapon.defId);
    return {
      name: def?.name ?? weapon.defId,
      ammoType: weaponDef?.ammoType ?? null,
      ammoInMagazine: runtime?.ammoInMagazine ?? 0,
      magazineSize: runtime?.magazineSize ?? weaponDef?.magazineSize ?? 0,
      reserveAmmo: weaponDef ? this.countAmmo(weaponDef.ammoType) : 0,
      attachedMods,
      ...(maxDurability > 0
        ? {
            durability: getItemDurability(weapon, def ?? null),
            maxDurability,
          }
        : {}),
    };
  }

  /** Publica o estado completo no GameBus (retenção para montagem tardia da UI). */
  publishInventory(): void {
    this.revision += 1;
    this.bus.publishInventory(this.getInventoryUiState());
    this.bus.emit('base:wings', this.getBaseWings());
    this.bus.emit('base:preRaidBuff', this.getPreRaidBuff());
  }

  /* ---------------------------------------------------------------------- */
  /* Save                                                                    */
  /* ---------------------------------------------------------------------- */

  /**
   * Save v4 (v0.3.2): stash + loadout com equipamento REAL + mochila + cinto +
   * flag de run ativa + cofre do Pet (WP1.4).
   *
   * `belt` é SEMPRE gravado: sem cinto equipado vai a grade vazia 3×1 (nunca
   * omite o campo, para o conteúdo persistido não ser apagado por um writer
   * incompleto — regra do WP0b). O `safeGrid` segue a mesma regra e é a única
   * grade que nunca é limpa por morte/abandono.
   */
  createSaveData(): SaveData {
    const belt = this.beltGrid
      ? {
          width: this.beltGrid.width,
          height: this.beltGrid.height,
          items: this.beltGrid.items.map((entry) => ({
            instance: cloneInstance(entry.instance),
            x: entry.x,
            y: entry.y,
          })),
        }
      : { width: BELT_GRID.w, height: BELT_GRID.h, items: [] };

    return {
      version: SAVE_VERSION,
      savedAt: this.now().toISOString(),
      stash: {
        width: this.stash.width,
        height: this.stash.height,
        items: this.stash.items.map((entry) => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      },
      backpack: {
        width: this.backpack.width,
        height: this.backpack.height,
        items: this.backpack.items.map((entry) => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      },
      belt,
      safeGrid: {
        width: this.safeGrid.width,
        height: this.safeGrid.height,
        items: this.safeGrid.items.map((entry) => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      },
      raidWasActive: this.raidWasActive,
      credits: this.credits,
      biomeProgress: this.getBiomeProgress(),
      progression: this.getProgression(),
      baseWings: this.getBaseWings(),
      preRaidBuff: this.getPreRaidBuff(),
      petUnlocked: this.petUnlocked,
      loadout: {
        weapons: [
          this.weapons[0] ? cloneInstance(this.weapons[0]) : null,
          this.weapons[1] ? cloneInstance(this.weapons[1]) : null,
        ],
        activeIndex: this.activeIndex,
        equipment: cloneEquipment(this.equipment),
      },
    };
  }

  /** Força gravação imediata (pagehide/reset), cancelando o debounce. */
  saveNow(): void {
    this.saveSink?.schedule(this.createSaveData());
    this.saveSink?.flush?.();
  }

  /* ---------------------------------------------------------------------- */
  /* Internos                                                                */
  /* ---------------------------------------------------------------------- */

  private createInitialBackpack(): InventoryGrid {
    // A grade do kit acompanha a mochila EQUIPADA (default 8×6).
    const equippedDef = this.equipment.backpack
      ? getItemDef(this.equipment.backpack.defId)
      : undefined;
    const size = equippedDef?.equipment?.backpackGrid ?? BACKPACK_GRID;
    const grid: InventoryGrid = {
      width: size.w,
      height: size.h,
      items: [],
    };

    for (const kit of INITIAL_BACKPACK_KIT) {
      this.addQuantityToGrid(grid, kit.defId, kit.quantity);
    }

    return grid;
  }

  /**
   * Grade do cinto para o boot: carrega o conteúdo persistido do save (v4) ou
   * começa vazia; as dimensões seguem o `beltSlots` do cinto equipado.
   */
  private loadBeltGrid(initialSave: SaveData): InventoryGrid {
    const saved = initialSave.belt;
    if (saved) {
      return {
        width: saved.width,
        height: saved.height,
        items: saved.items.map((entry): GridItem => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      };
    }

    return this.createEmptyBeltGrid();
  }

  private createEmptyBeltGrid(): InventoryGrid {
    const equippedDef = this.equipment.belt
      ? getItemDef(this.equipment.belt.defId)
      : undefined;
    const slots = equippedDef?.equipment?.beltSlots ?? BELT_GRID.w;
    return { width: slots, height: 1, items: [] };
  }

  /**
   * Grade do cofre do Pet para o boot (WP1.4).
   *
   * Desserializa `SerializedGrid` (cujo `items` é readonly) para a grade
   * MUTÁVEL do sistema, clonando instâncias/mods. Sem o campo no save, começa
   * vazia 2×2. Um cofre legado 2×1 é promovido a 2×2 mantendo as coordenadas
   * dos itens — o retângulo antigo cabe inteiro na grade nova.
   * `createSaveData()` faz o caminho inverso.
   */
  private loadSafeGrid(initialSave: SaveData): InventoryGrid {
    const saved = initialSave.safeGrid;
    if (!saved) {
      return { width: SAFE_GRID.w, height: SAFE_GRID.h, items: [] };
    }

    const dims = resolveSafeGridDimensions(saved.width, saved.height);

    return {
      width: dims.w,
      height: dims.h,
      items: saved.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
  }

  /**
   * Recoloca `entries` numa grade nova (grade menor, cinto novo). Devolve a
   * grade simulada ou `null` se algum item não couber (falha atômica).
   */
  private rebuildGrid(
    entries: readonly GridItem[],
    width: number,
    height: number,
    beltOnly: boolean,
  ): InventoryGrid | null {
    const grid: InventoryGrid = { width, height, items: [] };

    for (const entry of entries) {
      const instance = cloneInstance(entry.instance);
      const placement = beltOnly
        ? isBeltItem(instance)
          ? autoPlace(grid, instance)
          : null
        : autoPlace(grid, instance);

      if (!placement) {
        return null;
      }

      grid.items.push({ instance, x: placement.x, y: placement.y });
    }

    return grid;
  }

  /**
   * Cópia validada da grade informada (limites/sobreposição) ou `null`.
   * Usada por `swapBackpackGrid` para não aceitar estado inválido do WP2.
   */
  private buildValidatedGrid(source: InventoryGrid): InventoryGrid | null {
    const built: InventoryGrid = {
      width: source.width,
      height: source.height,
      items: [],
    };

    for (const entry of source.items) {
      const instance = cloneInstance(entry.instance);
      if (!canPlace(built, instance, entry.x, entry.y)) {
        return null;
      }
      built.items.push({ instance, x: entry.x, y: entry.y });
    }

    // P5.2 #8: IDs que já pertenciam à mochila atual podem ser mantidos; os
    // demais que colidem com `usedIds` ou se repetem na grade recebida são
    // remapeados (inclusive mods aninhados), antes de qualquer commit.
    const preservedIds = new Set<string>();
    for (const entry of this.backpack.items) {
      this.collectIdsInto(entry.instance, preservedIds);
    }
    const seenIds = new Set<string>();
    for (const entry of built.items) {
      this.remapCollidingIds(entry.instance, preservedIds, seenIds);
    }

    return built;
  }

  /**
   * Tenta guardar um item de equipamento numa grade (mochila valida o peso
   * carregado; stash não). Devolve a grade simulada ou `null`.
   *
   * `capacityCandidate` permite validar o peso contra o equipamento CANDIDATO
   * (ex.: desequipar cinto remove o bônus dele antes da checagem).
   */
  private storeInGrid(
    container: 'backpack' | 'stash',
    instance: ItemInstance,
    baseGrid: InventoryGrid,
    equippedOverride?: EquippedWeightInput,
    capacityCandidate?: CarryCapacityCandidate,
  ): InventoryGrid | null {
    const simulated = cloneGrid(baseGrid);
    const stored = cloneInstance(instance);

    if (container === 'backpack') {
      const equipped = equippedOverride ?? this.getEquippedWeightInput();
      const projectedWeight =
        carriedWeight(simulated, this.beltGrid, equipped) +
        itemWeight(stored, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight, capacityCandidate)) {
        return null;
      }
    }

    const result = addItem(simulated, stored);
    if (result.remainingQuantity > 0) {
      return null;
    }

    return simulated;
  }

  /** Referência viva da grade do container (mutável pelos comandos). */
  private gridFor(container: ContainerId): InventoryGrid | null {
    if (container === 'stash') {
      return this.stash;
    }
    if (container === 'backpack') {
      return this.backpack;
    }
    return this.beltGrid;
  }

  private setGrid(container: ContainerId, grid: InventoryGrid): void {
    if (container === 'stash') {
      this.stash = grid;
    } else if (container === 'backpack') {
      this.backpack = grid;
    } else if (this.beltGrid) {
      this.beltGrid = grid;
    }
  }

  private containerLabel(container: ContainerId): string {
    if (container === 'belt') {
      return 'no cinto';
    }
    if (container === 'stash') {
      return 'na stash';
    }
    return 'na mochila';
  }

  private containerSpaceMessage(container: ContainerId): string {
    if (container === 'belt') {
      return 'Não há espaço no cinto.';
    }
    if (container === 'stash') {
      return 'Não há espaço na stash.';
    }
    return 'Não há espaço na mochila.';
  }

  /** Slot 0/1 que contém a instância, ou `null`. */
  private findEquippedWeaponSlot(instanceId: string): WeaponSlotIndex | null {
    if (this.weapons[0]?.instanceId === instanceId) {
      return 0;
    }
    if (this.weapons[1]?.instanceId === instanceId) {
      return 1;
    }
    return null;
  }

  /**
   * Simula a troca do item `instanceId` com o item que ocupa a célula de
   * destino, devolvendo a grade simulada pronta para commit.
   *
   * Retorna `'none'` quando não há troca a tentar (destino vazio, fora dos
   * limites ou sobreposição de mais de um item), deixando o fluxo normal
   * seguir. `'no-space'` significa que a troca foi tentada mas um dos dois
   * itens não cabe na posição do outro; nesse caso nada é alterado.
   *
   * A simulação remove os dois itens, valida as duas colocações e só então
   * devolve a grade — sem estado parcial e sem fundir pilhas. O chamador
   * aplica via `setGrid`.
   */
  private simulateSwap(
    grid: InventoryGrid,
    instanceId: string,
    x: number | undefined,
    y: number | undefined,
  ): 'none' | 'no-space' | InventoryGrid {
    if (x === undefined || y === undefined) {
      return 'none';
    }

    const source = findItem(grid, instanceId);
    const sourceDef = source ? getItemDef(source.instance.defId) : undefined;
    if (!source || !sourceDef) {
      return 'none';
    }

    const { w, h } = sourceDef.grid;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      w <= 0 ||
      h <= 0 ||
      x < 0 ||
      y < 0 ||
      x + w > grid.width ||
      y + h > grid.height
    ) {
      return 'none';
    }

    const overlapping = grid.items.filter((entry) => {
      if (entry.instance.instanceId === instanceId) {
        return false;
      }
      const size = getItemDef(entry.instance.defId)?.grid ?? { w: 1, h: 1 };
      return (
        x < entry.x + size.w &&
        x + w > entry.x &&
        y < entry.y + size.h &&
        y + h > entry.y
      );
    });

    // Destino vazio ou sobreposição múltipla: o fluxo normal decide.
    if (overlapping.length !== 1) {
      return 'none';
    }

    const occupant = overlapping[0];
    if (!occupant) {
      return 'none';
    }

    const simulated = cloneGrid(grid);
    const sourceClone = findItem(simulated, instanceId);
    const occupantClone = findItem(simulated, occupant.instance.instanceId);
    if (!sourceClone || !occupantClone) {
      return 'none';
    }

    const sourcePosition = { x: sourceClone.x, y: sourceClone.y };
    const sourceInstance = sourceClone.instance;
    const occupantInstance = occupantClone.instance;

    removeItem(simulated, instanceId);
    removeItem(simulated, occupantInstance.instanceId);

    if (!canPlace(simulated, sourceInstance, x, y)) {
      return 'no-space';
    }
    placeItem(simulated, sourceInstance, x, y);

    if (!canPlace(simulated, occupantInstance, sourcePosition.x, sourcePosition.y)) {
      return 'no-space';
    }
    placeItem(simulated, occupantInstance, sourcePosition.x, sourcePosition.y);

    return simulated;
  }

  /**
   * Tenta guardar uma arma numa cópia da grade informada. Devolve a grade
   * simulada pronta para commit ou `null` se espaço/peso não permitirem.
   */
  private storeWeaponIfPossible(
    container: 'backpack' | 'stash',
    instance: ItemInstance,
    baseGrid: InventoryGrid,
    equippedOverride?: EquippedWeightInput,
  ): InventoryGrid | null {
    const simulated = cloneGrid(baseGrid);

    if (container === 'backpack') {
      const equipped = equippedOverride ?? this.getEquippedWeightInput();
      const projectedWeight =
        carriedWeight(simulated, this.beltGrid, equipped) +
        itemWeight(instance, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight)) {
        return null;
      }
    }

    const result = addItem(simulated, instance);
    if (result.remainingQuantity > 0) {
      return null;
    }

    return simulated;
  }

  /**
   * Adiciona `quantity` em pilhas de até `stackMax`, devolvendo o que sobrou.
   *
   * P5.4/BUG #1: o ID só é alocado quando uma pilha NOVA é efetivamente
   * colocada na grade (fusão em pilha existente ou falha de espaço não
   * consomem ID). Em simulações, `allocateId` devolve um rascunho e
   * `onInstancePlaced` registra a instância para materializar o ID real só no
   * commit — nenhuma tentativa rejeitada polui `usedIds`/`nextId`.
   */
  private addQuantityToGrid(
    grid: InventoryGrid,
    defId: ItemId,
    quantity: number,
    options: AddQuantityGridOptions = {},
  ): number {
    const def = getItemDef(defId);
    if (!def || !Number.isFinite(quantity) || quantity <= 0) {
      return quantity;
    }

    const allocateId = options.allocateId ?? (() => this.createInstanceId());
    let remaining = quantity;
    let placeholderSequence = 0;

    while (remaining > 0) {
      const chunk = Math.min(remaining, Math.max(1, def.stackMax));
      let instance: ItemInstance;
      if (options.template) {
        instance = cloneInstance(options.template);
        instance.instanceId = `__pending-${placeholderSequence}`;
        instance.quantity = chunk;
      } else {
        instance = {
          instanceId: `__pending-${placeholderSequence}`,
          defId,
          quantity: chunk,
        };
      }
      placeholderSequence += 1;

      const result = addItem(grid, instance);
      if (result.addedQuantity <= 0) {
        return remaining;
      }

      remaining -= result.addedQuantity;

      // `addItem` funde antes de alocar: a instância só está na grade quando
      // sobrou quantidade e uma célula foi encontrada.
      if (grid.items.some((entry) => entry.instance === instance)) {
        instance.instanceId = allocateId();
        options.onInstancePlaced?.(instance);
      }
    }

    return 0;
  }

  /**
   * Concede `quantity` na mochila (se o peso permitir) e o restante na stash.
   * Devolve quanto foi efetivamente concedido. Usa o mesmo `addItem` do loot,
   * então pilhas existentes são fundidas até `stackMax`.
   */
  private grantQuantity(defId: ItemId, quantity: number): number {
    const def = getItemDef(defId);
    if (!def || quantity <= 0) {
      return 0;
    }

    let remaining = quantity;
    const projected = this.getCarriedWeightKg() + def.weightKg * quantity;

    if (!this.exceedsWeightLimit(projected)) {
      remaining = this.addQuantityToGrid(this.backpack, defId, remaining);
    }

    // v0.3.1: a stash travada não recebe excedente de grant.
    if (remaining > 0 && this.stashAvailable) {
      remaining = this.addQuantityToGrid(this.stash, defId, remaining);
    }

    return quantity - remaining;
  }

  /**
   * Normaliza o candidato de capacidade: `undefined` = equipamento atual;
   * `null`/`ItemInstance` direto = candidato de mochila (cinto atual);
   * objeto parcial = backpack/belt informados, `undefined` mantém o atual.
   */
  private resolveCandidateCarryEquipment(
    candidate: CarryCapacityCandidate,
  ): {
    readonly belt?: { readonly defId: ItemId } | null;
    readonly backpack?: { readonly defId: ItemId } | null;
  } {
    if (candidate === null || 'defId' in candidate) {
      return { belt: this.equipment.belt, backpack: candidate };
    }
    return {
      belt: candidate.belt !== undefined ? candidate.belt : this.equipment.belt,
      backpack:
        candidate.backpack !== undefined
          ? candidate.backpack
          : this.equipment.backpack,
    };
  }

  private getCarryLimitKgForCandidate(
    candidate?: CarryCapacityCandidate,
  ): number {
    if (candidate === undefined) {
      return this.getMaxCarryLimitKg();
    }
    return effectiveMaxWeightKg(
      computeCarryCapacityKg(
        this.resolveCandidateCarryEquipment(candidate),
        this.getSkillModifiers().maxCarryWeightBonusKg,
      ),
      0,
    );
  }

  private weightLimitMessage(candidate?: CarryCapacityCandidate): string {
    const limit = this.getCarryLimitKgForCandidate(candidate);
    return `Peso máximo da mochila excedido (${limit} kg).`;
  }

  private exceedsWeightLimit(
    weightKg: number,
    candidate?: CarryCapacityCandidate,
  ): boolean {
    // Comparar a massa antes do clamp: kgToWeightRatio satura em 1,2 e
    // esconderia qualquer excesso acima do teto efetivo (nominal × 1,2).
    const limit = this.getCarryLimitKgForCandidate(candidate);
    return weightKg > limit + WEIGHT_EPSILON;
  }

  private commit(weightChanged: boolean, persist: boolean): void {
    this.publishInventory();
    if (weightChanged) {
      this.notifyWeight();
    }
    if (persist) {
      this.saveSink?.schedule(this.createSaveData());
    }
  }

  private notifyWeight(): void {
    this.onWeightRatioChanged?.(this.getWeightRatio());
  }

  private collectInstanceIds(instance: ItemInstance): void {
    this.collectIdsInto(instance, this.usedIds);
  }

  private collectIdsInto(
    instance: ItemInstance,
    target: Set<string>,
  ): void {
    target.add(instance.instanceId);

    if (instance.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = instance.mods[slot];
        if (mod) {
          this.collectIdsInto(mod, target);
        }
      }
    }
  }

  /**
   * P5.2 #8: mantém o ID da instância (e dos mods aninhados) apenas quando ele
   * pertencia à mochila atual e ainda não foi usado nesta grade; qualquer
   * colisão com `usedIds` ou duplicata é remapeada via `createInstanceId()`.
   * Todos os IDs finais ficam registrados em `usedIds`.
   */
  private remapCollidingIds(
    instance: ItemInstance,
    preservedIds: ReadonlySet<string>,
    seenIds: Set<string>,
  ): void {
    const id = instance.instanceId;
    if (preservedIds.has(id) && !seenIds.has(id)) {
      seenIds.add(id);
      this.usedIds.add(id);
    } else if (this.usedIds.has(id) || seenIds.has(id)) {
      const newId = this.createInstanceId();
      instance.instanceId = newId;
      seenIds.add(newId);
    } else {
      seenIds.add(id);
      this.usedIds.add(id);
    }

    if (instance.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = instance.mods[slot];
        if (mod) {
          this.remapCollidingIds(mod, preservedIds, seenIds);
        }
      }
    }
  }

  /** Snapshot transacional de `usedIds` + `nextId` (rollback em falha). */
  private snapshotInstanceIds(): InstanceIdSnapshot {
    return {
      usedIds: new Set(this.usedIds),
      nextId: this.nextId,
    };
  }

  private restoreInstanceIds(snapshot: InstanceIdSnapshot): void {
    this.usedIds.clear();
    for (const id of snapshot.usedIds) {
      this.usedIds.add(id);
    }
    this.nextId = snapshot.nextId;
  }

  private createInstanceId(): string {
    if (this.idFactory) {
      let candidate = this.idFactory();
      let attempts = 0;
      while (this.usedIds.has(candidate) && attempts < 1000) {
        candidate = this.idFactory();
        attempts += 1;
      }

      if (this.usedIds.has(candidate)) {
        throw new Error('nextInstanceId devolveu um id duplicado');
      }

      this.usedIds.add(candidate);
      return candidate;
    }

    let candidate: string;
    do {
      this.nextId += 1;
      candidate = `inv-${this.nextId.toString().padStart(4, '0')}`;
    } while (this.usedIds.has(candidate));

    this.usedIds.add(candidate);
    return candidate;
  }

  private stashLockedToast(): void {
    this.toast('warning', 'Stash indisponível durante a incursão.');
  }

  private toast(tone: ToastPayload['tone'], message: string): void {
    this.bus.emit('ui:toast', { tone, message });
  }
}
