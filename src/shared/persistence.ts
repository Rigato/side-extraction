/**
 * Contratos de persistência do stash/loadout/mochila.
 *
 * Os tipos e as chaves são congelados pelo WP0. Este módulo implementa a
 * validação defensiva, a (de)serialização e o save padrão da v0.3. Nenhuma
 * dependência de `localStorage`: o armazenamento concreto é responsabilidade
 * do `SaveSystem` (Phaser/game).
 *
 * v3 adiciona a mochila persistente (`backpack`) e a flag `raidWasActive`.
 * v4 (v0.3.2) adiciona o equipamento vestível (`loadout.equipment`:
 * armadura/cinto/mochila) e o conteúdo do cinto (`belt`), e migra
 * v1→v2→v3→v4 de forma aditiva (armadura e cinto básicos entram na stash se
 * ausentes; mochila básica fica equipada; cinto nasce vazio). A chave física
 * continua `...:v1` de propósito: saves antigos são lidos, migrados em
 * memória e regravados como v4.
 *
 * WP0.4: `credits` é um campo ADITIVO dentro da v4 (sem bump de versão, como
 * `raidWasActive`). Saves antigos/v1..v4 sem o campo — e writers legados que
 * ainda não o gravam — recebem `STARTING_CREDITS` (500 CR) no parse/serialize.
 *
 * WP1.4: `safeGrid` (cofre do Pet/Drone, 2×2) também é ADITIVO dentro da v4.
 * Save antigo/v1..v4 sem o campo recebe uma grade 2×2 vazia; um save com a
 * forma legada 2×1 é promovido a 2×2 mantendo os itens nas mesmas posições.
 * O conteúdo é preservado na morte e no abandono (regra de exceção do cofre).
 *
 * WP2.3: `biomeProgress` é ADITIVO dentro da v4 (sem bump). Save antigo/v1..v4
 * sem o campo recebe `{ extractions: 0, unlocked: ['industrial'] }`; o campo é
 * validado e canonizado no parse e sempre gravado na serialização. Nada de
 * stash/loadout/credits/safeGrid é alterado pela migração.
 */
import {
  createDefaultBaseWings,
  isBaseWingId,
  isPreRaidBuffKind,
  normalizeBaseWings,
  normalizePreRaidBuff,
  type BaseWings,
  type PreRaidBuff,
} from './baseExpansion';
import {
  createDefaultBiomeProgress,
  isBiomeId,
  normalizeBiomeProgress,
  type BiomeId,
  type BiomeProgress,
} from './biomes';
import {
  BACKPACK_GRID,
  BACKPACK_GRID_POUCH,
  BELT_GRID,
  ITEM_DEFS,
  SAFE_GRID,
  SAFE_GRID_UPGRADED,
  STASH_GRID,
  getItemDef,
} from './items';
import type {
  EquipmentSlotId,
  EquipSlot,
  GridItem,
  GridSize,
  InventoryGrid,
  ItemId,
  ItemInstance,
} from './items';
import { STARTING_CREDITS } from './economy';
import { addItem, autoPlace, canPlace } from './inventoryMath';
import {
  isSafeEligibleDef,
  LEGACY_SAFE_GRID,
  resolveSafeGridDimensions,
} from './safeContainer';
import type { WeaponSlotIndex } from './state';
import {
  SKILL_MAX_LEVEL,
  createDefaultProgression,
  createEmptyAllocations,
  isSkillNodeId,
  levelForXp,
  normalizeProgression,
  type Progression,
  type SkillNodeId,
} from './skills';
import { getModDef, getWeaponDef, type ModDef } from './weapons';
import { effectiveWeaponStats } from './weaponMath';

export const SAVE_VERSION = 4;
export const SAVE_STORAGE_KEY = 'side-extraction:save:v1';
export const SAVE_BACKUP_KEY = 'side-extraction:save:v1:backup';
export const SAVE_CORRUPT_KEY = 'side-extraction:save:v1:corrupt';

/* -------------------------------------------------------------------------- */
/* WP4.1 — 3 slots de save independentes                                      */
/* -------------------------------------------------------------------------- */

/** Slots canônicos do Menu Principal. A chave legada permanece como `null`. */
export const SAVE_SLOT_IDS = ['slot-1', 'slot-2', 'slot-3'] as const;
export type SaveSlotId = (typeof SAVE_SLOT_IDS)[number];

export interface SaveKeys {
  readonly main: string;
  readonly backup: string;
  readonly corrupt: string;
}

/** As três chaves físicas de cada slot. `null` = save legado de chave única. */
export function saveKeysForSlot(slot: SaveSlotId | null | undefined): SaveKeys {
  if (slot === null || slot === undefined) {
    return {
      main: SAVE_STORAGE_KEY,
      backup: SAVE_BACKUP_KEY,
      corrupt: SAVE_CORRUPT_KEY,
    };
  }

  const prefix = `${SAVE_STORAGE_KEY}:${slot}`;
  return {
    main: prefix,
    backup: `${prefix}:backup`,
    corrupt: `${prefix}:corrupt`,
  };
}

export function isSaveSlotId(value: unknown): value is SaveSlotId {
  return typeof value === 'string' && (SAVE_SLOT_IDS as readonly string[]).includes(value);
}

export interface SerializedGridItem {
  readonly instance: ItemInstance;
  readonly x: number;
  readonly y: number;
}

export interface SerializedGrid {
  readonly width: number;
  readonly height: number;
  readonly items: readonly SerializedGridItem[];
}

/** Loadout da v1: uma única arma equipada. */
export interface SerializedLoadoutV1 {
  readonly weapon: ItemInstance | null;
}

/** Loadout da v2: dois slots fixos e o índice ativo. */
export interface SerializedLoadoutV2 {
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
  readonly activeIndex: WeaponSlotIndex;
}

/** Alias de compatibilidade: o loadout de dois slots (v2/v3). */
export type SerializedLoadout = SerializedLoadoutV2;

/** Equipamento vestível serializado (v0.3.2, E3 + capacete P2.1). */
export interface SerializedEquipment {
  readonly armor: ItemInstance | null;
  /** Capacete/máscara (P2.1). Ausente em saves v4 antigos ⇒ null no parse. */
  readonly helmet?: ItemInstance | null;
  readonly belt: ItemInstance | null;
  readonly backpack: ItemInstance | null;
}

/** Equipamento normalizado com todos os slots presentes. */
export interface NormalizedSerializedEquipment extends SerializedEquipment {
  readonly helmet: ItemInstance | null;
}

/** Loadout v4: dois slots de arma + equipamento vestível. */
export interface SerializedLoadoutV4 extends SerializedLoadoutV2 {
  readonly equipment: SerializedEquipment;
}

export interface SaveV1 {
  readonly version: 1;
  readonly savedAt: string;
  readonly stash: SerializedGrid;
  readonly loadout: SerializedLoadoutV1;
}

export interface SaveV2 {
  readonly version: 2;
  readonly savedAt: string;
  readonly stash: SerializedGrid;
  readonly loadout: SerializedLoadoutV2;
}

export interface SaveV3 {
  readonly version: 3;
  readonly savedAt: string;
  readonly stash: SerializedGrid;
  /** Mochila persistente (8×6). */
  readonly backpack: SerializedGrid;
  readonly loadout: SerializedLoadoutV2;
  /** `true` enquanto uma run está ativa; no boot, indica run abandonada. */
  readonly raidWasActive: boolean;
  /**
   * WP1.4: cofre do Pet (2×2; legado 2×1 é promovido no parse). Ausente em
   * saves v1..v3 antigos.
   *
   * Opcional no tipo da v3 apenas para os writers legados; `parseSave` sempre
   * devolve o campo (vazio quando ausente) e `applyAbandonedRun` o preserva.
   */
  readonly safeGrid?: SerializedGrid;
}

/**
 * Save v4 (v0.3.2): SaveV3 + `loadout.equipment` + `belt`.
 *
 * `belt` é o CONTEÚDO do cinto vestível (grade 3×1, só itens 1×1), persistido
 * como a mochila. A política de morte continua: o cinto esvazia ao morrer,
 * mas um reload no abrigo preserva o que estava nele.
 *
 * WP1.4: `safeGrid` é o cofre do Pet (2×2, até itens 1×2 e nunca armas).
 * Diferente do cinto, ele NÃO é limpo na morte/abandono.
 */
export interface SaveV4 {
  readonly version: 4;
  readonly savedAt: string;
  readonly stash: SerializedGrid;
  readonly backpack: SerializedGrid;
  /** Conteúdo do cinto vestível (3×1; vazio sem cinto equipado). */
  readonly belt: SerializedGrid;
  /** Cofre seguro do Pet (2×2; sobrevive à morte). */
  readonly safeGrid: SerializedGrid;
  readonly loadout: SerializedLoadoutV4;
  readonly raidWasActive: boolean;
  /** Saldo de créditos do comerciante (WP0.4). */
  readonly credits: number;
  /** WP2.3: progresso de extrações/desbloqueio dos biomas (aditivo na v4). */
  readonly biomeProgress: BiomeProgress;
  /** WP3.2: progressão RPG (XP, nível, pontos e talentos) — aditivo na v4. */
  readonly progression: Progression;
  /** WP3.1: alas construídas da Base (Ala 1 sempre presente) — aditivo na v4. */
  readonly baseWings: BaseWings;
  /** WP3.1: buff pré-raid do Médico (consumido ao iniciar a próxima raid). */
  readonly preRaidBuff: PreRaidBuff | null;
  /**
   * P5.3: Pet/Drone desbloqueado (cofre seguro 2×2). Aditivo na v4; ausente
   * em saves antigos ⇒ inferido pelo `safeGrid` (itens ou 3×2).
   */
  readonly petUnlocked: boolean;
}

/**
 * Visão pública de leitura/escrita do save.
 *
 * `backpack`/`belt`/`raidWasActive`/`loadout.equipment` são opcionais apenas
 * no tipo para que o `InventorySystem`/`SaveSystem` atuais (src/game, pré-WP1)
 * continuem compilando antes da integração; `version` é `number` pelo mesmo
 * motivo (writers em migração ainda carregam a versão antiga). `parseSave`
 * sempre devolve um SaveV4 completo e `serializeSave` preenche os ausentes
 * com os defaults (mochila kit, cinto vazio, equipamento básico,
 * `raidWasActive: false`, versão atual), de modo que nenhum save gravado
 * fique incompleto.
 */
export type SaveData = Omit<
  SaveV4,
  | 'version'
  | 'backpack'
  | 'belt'
  | 'safeGrid'
  | 'raidWasActive'
  | 'loadout'
  | 'credits'
  | 'biomeProgress'
  | 'progression'
  | 'baseWings'
  | 'preRaidBuff'
  | 'petUnlocked'
> & {
  readonly version: number;
  readonly backpack?: SerializedGrid;
  readonly belt?: SerializedGrid;
  /** WP1.4: ausente em saves/writers antigos ⇒ grade 2×2 vazia no parse. */
  readonly safeGrid?: SerializedGrid;
  readonly raidWasActive?: boolean;
  /** Ausente em saves/writers antigos ⇒ `STARTING_CREDITS` no parse. */
  readonly credits?: number;
  /** WP2.3: ausente em saves/writers antigos ⇒ progresso padrão no parse. */
  readonly biomeProgress?: BiomeProgress;
  /** WP3.2: ausente em saves/writers antigos ⇒ nível 1, 0 XP, 1 ponto. */
  readonly progression?: Progression;
  /** WP3.1: ausente em saves/writers antigos ⇒ Ala 1 apenas. */
  readonly baseWings?: BaseWings;
  /** WP3.1: ausente em saves/writers antigos ⇒ sem buff pré-raid. */
  readonly preRaidBuff?: PreRaidBuff | null;
  /**
   * P5.3: ausente em saves/writers antigos ⇒ inferido pelo safeGrid (itens
   * presentes ou dimensões 3×2 ⇒ `true`; senão `false`).
   */
  readonly petUnlocked?: boolean;
  readonly loadout: SerializedLoadoutV2 &
    Partial<Pick<SerializedLoadoutV4, 'equipment'>>;
};

export type SaveParseResult =
  | { readonly ok: true; readonly save: SaveV4 }
  | { readonly ok: false; readonly reason: string };

/* -------------------------------------------------------------------------- */
/* Mochila inicial (kit padrão)                                               */
/* -------------------------------------------------------------------------- */

/**
 * Kit inicial da mochila (P5.1 + P5.9): 2× `item_medkit` em UMA pilha
 * (`stackMax === 2`, ocupando só 1×1) + 120× `ammo_9mm` (uma pilha cheia).
 * Nada mais.
 */
export const INITIAL_BACKPACK_KIT: readonly {
  readonly defId: ItemId;
  readonly quantity: number;
}[] = [
  { defId: 'item_medkit', quantity: 2 },
  { defId: 'ammo_9mm', quantity: 120 },
];

export interface DefaultBackpackOptions {
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
  /** IDs já usados em outras grades/loadout; a mochila nunca os repete. */
  readonly takenIds?: ReadonlySet<string>;
  /** Tamanho da grade (default 8×6); acompanha a mochila equipada. */
  readonly grid?: GridSize;
}

function buildDefaultBackpackGrid(
  nextId: () => string,
  size: GridSize = BACKPACK_GRID,
): SerializedGrid {
  const grid: InventoryGrid = {
    width: size.w,
    height: size.h,
    items: [],
  };

  for (const kit of INITIAL_BACKPACK_KIT) {
    const instance: ItemInstance = {
      instanceId: nextId(),
      defId: kit.defId,
      quantity: kit.quantity,
    };
    const result = addItem(grid, instance);

    if (result.remainingQuantity > 0) {
      throw new Error(
        `Mochila padrão não comporta ${String(kit.quantity)}× ${kit.defId}`,
      );
    }
  }

  return { width: grid.width, height: grid.height, items: grid.items };
}

/**
 * Cria uma mochila 8×6 com o kit inicial, determinística.
 *
 * `takenIds` permite migrar sem colidir com instanceIds do stash/loadout.
 */
export function createDefaultBackpack(
  options: DefaultBackpackOptions = {},
): SerializedGrid {
  const makeId =
    options.nextInstanceId ??
    ((index: number): string => `kit-${index.toString().padStart(4, '0')}`);
  const taken = new Set<string>(options.takenIds ?? []);
  let counter = 0;

  const nextId = (): string => {
    for (;;) {
      counter += 1;
      const id = makeId(counter);
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
  };

  return buildDefaultBackpackGrid(nextId, options.grid ?? BACKPACK_GRID);
}

/* -------------------------------------------------------------------------- */
/* Cinto vestível (v0.3.2)                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Grade vazia do cinto básico (3×1). Formato idêntico ao da mochila.
 *
 * O cinto nasce vazio na migração/default (E5) e é reconstruído vazio quando
 * o writer legado o omite; o conteúdo REAL é responsabilidade do
 * `InventorySystem` (WP1).
 */
export function createEmptyBelt(width: number = BELT_GRID.w): SerializedGrid {
  return { width, height: BELT_GRID.h, items: [] };
}

/* -------------------------------------------------------------------------- */
/* Cofre seguro do Pet (WP1.4)                                                */
/* -------------------------------------------------------------------------- */

/**
 * Grade vazia do cofre do Pet (2×2). Formato idêntico ao da mochila.
 *
 * Save antigo/sem o campo é migrado para esta grade VAZIA; o conteúdo real é
 * responsabilidade do `InventorySystem` (e sobrevive à morte).
 */
export function createEmptySafeGrid(): SerializedGrid {
  return { width: SAFE_GRID.w, height: SAFE_GRID.h, items: [] };
}

/**
 * Normaliza o cofre na escrita: a forma legada 2×1 é promovida para 2×2 sem
 * tocar nas coordenadas dos itens (o retângulo antigo cabe na grade nova).
 * Dimensões desconhecidas são preservadas para que o `parseSave` seguinte as
 * rejeite como corrupção, em vez de acatar um save inventado.
 */
function normalizeSerializedSafeGrid(
  grid: SerializedGrid | undefined,
): SerializedGrid {
  if (!grid) {
    return createEmptySafeGrid();
  }

  const dims = resolveSafeGridDimensions(grid.width, grid.height);
  if (dims.w === grid.width && dims.h === grid.height) {
    return grid;
  }

  return { width: dims.w, height: dims.h, items: grid.items };
}

/* -------------------------------------------------------------------------- */
/* Equipamento vestível (v0.3.2)                                              */
/* -------------------------------------------------------------------------- */

const EQUIPMENT_SLOTS: readonly EquipmentSlotId[] = [
  'armor',
  'helmet',
  'belt',
  'backpack',
];

/** Itens devolvidos à stash na migração v1/v2/v3→v4 (E5), se ausentes. */
const MIGRATION_STASH_EQUIPMENT: readonly ItemId[] = [
  'equip_body_armor_basic',
  'equip_belt_basic',
];

export interface DefaultEquipmentOptions {
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
  /** IDs já usados em grades/loadout; o equipamento nunca os repete. */
  readonly takenIds?: ReadonlySet<string>;
  /**
   * Mochila equipada (default legado `equip_backpack_basic`). A migração
   * v1..v3→v4 e fallbacks v4 mantêm o básico; `createDefaultSave` usa
   * `equip_backpack_pouch` (P5.3).
   */
  readonly backpackDefId?: ItemId;
}

/**
 * Equipamento padrão (E5): armadura/cinto `null` e mochila básica EQUIPADA.
 *
 * A mochila equipada é apenas a instância do item (metadado); a grade 8×6
 * continua em `save.backpack`. `takenIds` evita colisão com stash/loadout.
 */
export function createDefaultEquipment(
  options: DefaultEquipmentOptions = {},
): NormalizedSerializedEquipment {
  const makeId =
    options.nextInstanceId ??
    ((index: number): string => `equip-${index.toString().padStart(4, '0')}`);
  const taken = new Set<string>(options.takenIds ?? []);
  let counter = 0;

  const nextId = (): string => {
    for (;;) {
      counter += 1;
      const id = makeId(counter);
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
  };

  return {
    armor: null,
    helmet: null,
    belt: null,
    backpack: {
      instanceId: nextId(),
      defId: options.backpackDefId ?? 'equip_backpack_basic',
      quantity: 1,
    },
  };
}

/**
 * Migração aditiva (E5): garante armadura e cinto básicos na stash.
 *
 * Só adiciona o que não existir por `defId`; se a stash estiver cheia, ignora
 * em vez de falhar (o save do usuário nunca é descartado por falta de espaço).
 * Novos `instanceId` são registrados em `seenIds` para não colidir com o
 * equipamento gerado em seguida.
 */
function ensureStashEquipment(
  stash: SerializedGrid,
  seenIds: Set<string>,
): SerializedGrid {
  const grid: InventoryGrid = {
    width: stash.width,
    height: stash.height,
    items: [...stash.items],
  };
  const taken = new Set<string>(seenIds);
  let counter = 0;

  const nextId = (): string => {
    for (;;) {
      counter += 1;
      const id = `migrate-${counter.toString().padStart(4, '0')}`;
      if (!taken.has(id)) {
        taken.add(id);
        seenIds.add(id);
        return id;
      }
    }
  };

  for (const defId of MIGRATION_STASH_EQUIPMENT) {
    if (grid.items.some((entry) => entry.instance.defId === defId)) {
      continue;
    }

    const instance: ItemInstance = { instanceId: nextId(), defId, quantity: 1 };
    const placement = autoPlace(grid, instance);
    if (placement) {
      grid.items.push({ instance, x: placement.x, y: placement.y });
    }
  }

  return { width: grid.width, height: grid.height, items: grid.items };
}

/* -------------------------------------------------------------------------- */
/* Utilitários internos de validação                                          */
/* -------------------------------------------------------------------------- */

const EQUIP_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

type Parsed<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

function fail<T>(reason: string): Parsed<T> {
  return { ok: false, reason };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEquipSlot(value: string): value is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parseItemInstance(
  raw: unknown,
  seenIds: Set<string>,
  allowMods: boolean,
  context: string,
): Parsed<ItemInstance> {
  if (!isRecord(raw)) {
    return fail(`${context}: instância de item inválida`);
  }

  const instanceId = raw['instanceId'];
  if (typeof instanceId !== 'string' || instanceId.length === 0 || instanceId.length > 128) {
    return fail(`${context}: instanceId inválido`);
  }

  if (seenIds.has(instanceId)) {
    return fail(`${context}: instanceId duplicado (${instanceId})`);
  }
  seenIds.add(instanceId);

  const defId = raw['defId'];
  if (typeof defId !== 'string' || !Object.hasOwn(ITEM_DEFS, defId)) {
    return fail(`${context}: defId desconhecido (${String(defId)})`);
  }

  const def = ITEM_DEFS[defId];
  if (!def) {
    return fail(`${context}: defId desconhecido (${defId})`);
  }

  const quantity = raw['quantity'];
  if (!isPositiveInteger(quantity) || quantity > def.stackMax) {
    return fail(`${context}: quantidade inválida (${String(quantity)})`);
  }

  // P2.1: durabilidade é aditiva e opcional; ausente equivale a cheia. Quando
  // presente, precisa ser inteira em [0, maxDurability] do próprio item.
  let durability: number | undefined;
  const rawDurability = raw['durability'];
  if (rawDurability !== undefined) {
    const maxDurability = def.maxDurability;
    if (maxDurability === undefined) {
      return fail(`${context}: item sem durabilidade não aceita durability`);
    }
    if (
      typeof rawDurability !== 'number' ||
      !Number.isInteger(rawDurability) ||
      rawDurability < 0 ||
      rawDurability > maxDurability
    ) {
      return fail(
        `${context}: durabilidade inválida (${String(rawDurability)}; esperado inteiro 0..${maxDurability})`,
      );
    }
    durability = rawDurability;
  }

  const rawMods = raw['mods'];
  let mods: Partial<Record<EquipSlot, ItemInstance>> | undefined;

  if (rawMods !== undefined) {
    if (!allowMods) {
      return fail(`${context}: mods aninhados não são permitidos`);
    }

    if (def.category !== 'weapon') {
      return fail(`${context}: apenas armas podem ter mods`);
    }

    if (!isRecord(rawMods)) {
      return fail(`${context}: mods inválidos`);
    }

    for (const key of Object.keys(rawMods)) {
      if (!isEquipSlot(key)) {
        return fail(`${context}: slot de mod inválido (${key})`);
      }
    }

    const parsedMods: Partial<Record<EquipSlot, ItemInstance>> = {};

    for (const slot of EQUIP_SLOTS) {
      const rawMod = rawMods[slot];
      if (rawMod === undefined) {
        continue;
      }

      const modResult = parseItemInstance(rawMod, seenIds, false, `${context}.mods.${slot}`);
      if (!modResult.ok) {
        return modResult;
      }

      const modDef = getModDef(modResult.value.defId);
      if (!modDef || modDef.slot !== slot) {
        return fail(`${context}: mod ${modResult.value.defId} não pertence ao slot ${slot}`);
      }

      parsedMods[slot] = modResult.value;
    }

    if (Object.keys(parsedMods).length > 0) {
      mods = parsedMods;
    }
  }

  // P5.12: `ammoInMagazine` é aditivo/opcional. Ausente preserva saves antigos
  // (carregador cheio no 1º uso); quando presente, só existe em armas, precisa
  // ser inteiro >= 0 e é limitado à capacidade efetiva com os mods parseados.
  let ammoInMagazine: number | undefined;
  const rawAmmoInMagazine = raw['ammoInMagazine'];
  if (rawAmmoInMagazine !== undefined) {
    if (def.category !== 'weapon') {
      return fail(`${context}: apenas armas podem ter ammoInMagazine`);
    }

    const weaponDef = getWeaponDef(defId);
    if (!weaponDef) {
      return fail(`${context}: arma sem definição de carregador (${defId})`);
    }

    if (
      typeof rawAmmoInMagazine !== 'number' ||
      !Number.isFinite(rawAmmoInMagazine) ||
      !Number.isInteger(rawAmmoInMagazine) ||
      rawAmmoInMagazine < 0
    ) {
      return fail(
        `${context}: ammoInMagazine inválido (${String(rawAmmoInMagazine)}; esperado inteiro >= 0)`,
      );
    }

    const appliedMods: Partial<Record<EquipSlot, ModDef>> = {};
    for (const slot of EQUIP_SLOTS) {
      const modInstance = mods?.[slot];
      const modDef = modInstance ? getModDef(modInstance.defId) : undefined;
      if (modDef) {
        appliedMods[slot] = modDef;
      }
    }

    const effectiveMagazine = Math.max(
      0,
      Math.floor(effectiveWeaponStats(weaponDef, appliedMods).magazineSize),
    );
    // Tolerância defensiva no parse: nunca rejeitar saves limítrofes/de
    // transição; apenas clampar para a capacidade efetiva (0 permanece 0).
    ammoInMagazine = Math.min(rawAmmoInMagazine, effectiveMagazine);
  }

  const instance: ItemInstance = { instanceId, defId, quantity };
  if (durability !== undefined) {
    instance.durability = durability;
  }
  if (mods) {
    instance.mods = mods;
  }
  if (ammoInMagazine !== undefined) {
    instance.ammoInMagazine = ammoInMagazine;
  }

  return { ok: true, value: instance };
}

function parseGrid(
  raw: unknown,
  width: number,
  height: number,
  context: string,
  seenIds: Set<string>,
): Parsed<SerializedGrid> {
  if (!isRecord(raw)) {
    return fail(`${context}: grade inválida`);
  }

  if (raw['width'] !== width || raw['height'] !== height) {
    return fail(
      `${context}: dimensões inesperadas (${String(raw['width'])}×${String(raw['height'])})`,
    );
  }

  const rawItems = raw['items'];
  if (!Array.isArray(rawItems)) {
    return fail(`${context}: lista de itens inválida`);
  }

  const grid: InventoryGrid = { width, height, items: [] };

  for (let index = 0; index < rawItems.length; index += 1) {
    const rawItem = rawItems[index];
    const itemContext = `${context}.items[${index}]`;

    if (!isRecord(rawItem)) {
      return fail(`${itemContext}: entrada inválida`);
    }

    const instanceResult = parseItemInstance(rawItem['instance'], seenIds, true, itemContext);
    if (!instanceResult.ok) {
      return instanceResult;
    }

    const x = rawItem['x'];
    const y = rawItem['y'];
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y)) {
      return fail(`${itemContext}: coordenadas inválidas`);
    }

    if (!canPlace(grid, instanceResult.value, x, y)) {
      return fail(`${itemContext}: posição fora dos limites ou sobreposta`);
    }

    grid.items.push({ instance: instanceResult.value, x, y });
  }

  return { ok: true, value: { width, height, items: grid.items } };
}

function gridItemsFitIn(
  items: readonly SerializedGridItem[],
  width: number,
  height: number,
): boolean {
  return items.every((entry) => {
    const def = ITEM_DEFS[entry.instance.defId];
    if (!def) {
      return false;
    }
    return (
      Number.isInteger(entry.x) &&
      Number.isInteger(entry.y) &&
      entry.x >= 0 &&
      entry.y >= 0 &&
      entry.x + def.grid.w <= width &&
      entry.y + def.grid.h <= height
    );
  });
}

/**
 * Valida a grade do cinto (v0.3.2): `width`×1, sem sobreposição e SÓ itens 1×1.
 *
 * Reusa o `parseGrid` (defIds/quantidade/limites) e acrescenta a regra de
 * colocação do cinto (E3). Mensagem dedicada para o item grande.
 *
 * Migração de grids dinâmicos (P2.1): um save gravado com largura legada
 * (3/4/5) para um cinto equipado de outro tier — por exemplo, o antigo
 * `applyAbandonedRun`/`serializeSave` omitia `belt` e caía em 3×1 mesmo com
 * cinto T2/T3 — é validado nas dimensões originais e promovido à largura do
 * cinto equipado se os itens couberem. Dimensões desconhecidas continuam
 * rejeitadas como corrupção.
 */
function parseBeltGrid(
  raw: unknown,
  seenIds: Set<string>,
  width: number = BELT_GRID.w,
): Parsed<SerializedGrid> {
  const rawWidth = isRecord(raw) ? raw['width'] : undefined;
  const rawHeight = isRecord(raw) ? raw['height'] : undefined;
  // Migração restrita à forma legada do writer que omitia `belt`: grade
  // padrão 3×1 com cinto T2/T3 equipado. Qualquer outra largura divergente
  // (ex.: 4×1 com cinto básico) continua corrupção.
  const legacyDefaultWidth = BELT_GRID.w;
  let validateWidth = width;
  if (
    rawHeight === BELT_GRID.h &&
    typeof rawWidth === 'number' &&
    Number.isInteger(rawWidth) &&
    (rawWidth === width || rawWidth === legacyDefaultWidth)
  ) {
    validateWidth = rawWidth;
  }

  const gridResult = parseGrid(raw, validateWidth, BELT_GRID.h, 'save.belt', seenIds);
  if (!gridResult.ok) {
    return gridResult;
  }

  for (let index = 0; index < gridResult.value.items.length; index += 1) {
    const entry = gridResult.value.items[index];
    const def = entry ? getItemDef(entry.instance.defId) : undefined;

    if (!def || def.grid.w !== 1 || def.grid.h !== 1) {
      const defId = entry?.instance.defId ?? '?';
      const size = def ? `${def.grid.w}×${def.grid.h}` : '?';
      return fail(
        `save.belt.items[${index}]: apenas itens 1×1 (${defId} ocupa ${size})`,
      );
    }
  }

  if (validateWidth === width) {
    return gridResult;
  }

  if (!gridItemsFitIn(gridResult.value.items, width, BELT_GRID.h)) {
    return fail(
      `save.belt: itens não cabem na grade ${width}×1 do cinto equipado`,
    );
  }

  return {
    ok: true,
    value: {
      width,
      height: BELT_GRID.h,
      items: gridResult.value.items,
    },
  };
}

/**
 * Grades de mochila gravadas por saves antigos (antes da P5.3), quando cada
 * tier tinha uma dimensão interna diferente da atual:
 * - `equip_backpack_basic`: 8×6 (padrão legado);
 * - `equip_backpack_small`: 6×5;
 * - `equip_backpack_large`: 10×7.
 *
 * Um save legado pode ter o def novo com a grade antiga (ex.: basic 8×6 vs.
 * alvo atual 6×5). Validamos os itens nas dimensões ORIGINAIS e preservamos a
 * grade sem encolher nem descartar itens; a promoção só é feita quando os
 * writers atuais gravam a grade exata do def.
 */
function isKnownLegacyBackpackGrid(width: number, height: number): boolean {
  return (
    (width === BACKPACK_GRID.w && height === BACKPACK_GRID.h) ||
    (width === 6 && height === 5) ||
    (width === 10 && height === 7)
  );
}

/**
 * Valida a mochila persistida conforme a grade da mochila equipada
 * (3×3/5×4/6×5/8×6/10×7).
 *
 * P5.3: grades legadas conhecidas (8×6, 6×5, 10×7) são aceitas mesmo que
 * difiram do `backpackGrid` atual do def (ex.: `equip_backpack_basic` legado
 * em 8×6), validadas no tamanho original e preservadas exatamente como estão
 * para round-trip seguro. Grades novas usam a dimensão do def (ex.: pouch
 * 3×3); qualquer outra dimensão divergente é rejeitada.
 */
function parseBackpackGrid(
  raw: unknown,
  seenIds: Set<string>,
  target: GridSize,
): Parsed<SerializedGrid> {
  const rawWidth = isRecord(raw) ? raw['width'] : undefined;
  const rawHeight = isRecord(raw) ? raw['height'] : undefined;
  const matchesTarget = rawWidth === target.w && rawHeight === target.h;
  let validateWidth = target.w;
  let validateHeight = target.h;
  if (
    typeof rawWidth === 'number' &&
    typeof rawHeight === 'number' &&
    Number.isInteger(rawWidth) &&
    Number.isInteger(rawHeight) &&
    (matchesTarget || isKnownLegacyBackpackGrid(rawWidth, rawHeight))
  ) {
    validateWidth = rawWidth;
    validateHeight = rawHeight;
  }

  return parseGrid(raw, validateWidth, validateHeight, 'save.backpack', seenIds);
}

/**
 * Valida a grade do cofre do Pet: 2×2, sem sobreposição e só itens elegíveis
 * (`isSafeEligibleDef`: cabe na grade e não é arma).
 *
 * Migração retrocompatível: um save com a forma legada 2×1 é validado com as
 * dimensões antigas (para detectar sobreposição/limites corretamente) e só
 * depois promovido para 2×2. Como o retângulo 2×1 cabe inteiro no 2×2, os
 * itens mantêm exatamente as mesmas coordenadas — nada é deslocado ou perdido.
 *
 * Reusa o `parseGrid` (defIds/quantidade/limites) e devolve mensagem dedicada
 * para arma/oversized, como o cinto faz.
 */
function parseSafeGrid(
  raw: unknown,
  seenIds: Set<string>,
): Parsed<SerializedGrid> {
  const rawWidth = isRecord(raw) ? raw['width'] : undefined;
  const rawHeight = isRecord(raw) ? raw['height'] : undefined;
  const legacy =
    rawWidth === LEGACY_SAFE_GRID.w && rawHeight === LEGACY_SAFE_GRID.h;
  const expanded =
    rawWidth === SAFE_GRID_UPGRADED.w && rawHeight === SAFE_GRID_UPGRADED.h;
  const width = legacy
    ? LEGACY_SAFE_GRID.w
    : expanded
      ? SAFE_GRID_UPGRADED.w
      : SAFE_GRID.w;
  const height = legacy
    ? LEGACY_SAFE_GRID.h
    : expanded
      ? SAFE_GRID_UPGRADED.h
      : SAFE_GRID.h;

  const gridResult = parseGrid(raw, width, height, 'save.safeGrid', seenIds);
  if (!gridResult.ok) {
    return gridResult;
  }

  for (let index = 0; index < gridResult.value.items.length; index += 1) {
    const entry = gridResult.value.items[index];
    const def = entry ? getItemDef(entry.instance.defId) : undefined;

    if (!isSafeEligibleDef(def, { w: width, h: height })) {
      const defId = entry?.instance.defId ?? '?';
      const kind = def ? (def.category === 'weapon' ? 'arma' : 'item grande') : 'item';
      return fail(`save.safeGrid.items[${index}]: ${kind} não pode ir no cofre (${defId})`);
    }
  }

  if (!legacy) {
    return gridResult;
  }

  const promoted = resolveSafeGridDimensions(
    gridResult.value.width,
    gridResult.value.height,
  );

  return {
    ok: true,
    value: {
      width: promoted.w,
      height: promoted.h,
      items: gridResult.value.items,
    },
  };
}

function parseWeapon(
  raw: unknown,
  seenIds: Set<string>,
  context: string,
): Parsed<ItemInstance> {
  const weaponResult = parseItemInstance(raw, seenIds, true, context);
  if (!weaponResult.ok) {
    return weaponResult;
  }

  const def = getItemDef(weaponResult.value.defId);
  if (!def || def.category !== 'weapon' || !getWeaponDef(weaponResult.value.defId)) {
    return fail(`${context}: ${weaponResult.value.defId} não é uma arma válida`);
  }

  return weaponResult;
}

function parseLoadoutV1(
  raw: unknown,
  seenIds: Set<string>,
): Parsed<SerializedLoadoutV1> {
  if (!isRecord(raw)) {
    return fail('loadout: estrutura inválida');
  }

  const rawWeapon = raw['weapon'];
  if (rawWeapon === null) {
    return { ok: true, value: { weapon: null } };
  }

  const weaponResult = parseWeapon(rawWeapon, seenIds, 'loadout.weapon');
  if (!weaponResult.ok) {
    return weaponResult;
  }

  return { ok: true, value: { weapon: weaponResult.value } };
}

function parseLoadoutV2(
  raw: unknown,
  seenIds: Set<string>,
): Parsed<SerializedLoadoutV2> {
  if (!isRecord(raw)) {
    return fail('loadout: estrutura inválida');
  }

  const rawWeapons = raw['weapons'];
  if (!Array.isArray(rawWeapons) || rawWeapons.length !== 2) {
    return fail('loadout.weapons: esperados exatamente dois slots');
  }

  const weapons: [ItemInstance | null, ItemInstance | null] = [null, null];

  for (let index = 0; index < 2; index += 1) {
    const rawWeapon = rawWeapons[index];
    if (rawWeapon === null) {
      continue;
    }

    const weaponResult = parseWeapon(
      rawWeapon,
      seenIds,
      `loadout.weapons[${index}]`,
    );
    if (!weaponResult.ok) {
      return weaponResult;
    }

    weapons[index] = weaponResult.value;
  }

  const rawActiveIndex = raw['activeIndex'];
  if (rawActiveIndex !== 0 && rawActiveIndex !== 1) {
    return fail(`loadout.activeIndex: índice inválido (${String(rawActiveIndex)})`);
  }

  // Um save estruturalmente válido pode apontar para o slot vazio com a outra
  // arma preenchida; normalizar preserva o stash em vez de descartar tudo.
  const activeIndex: WeaponSlotIndex =
    weapons[rawActiveIndex] === null && weapons[rawActiveIndex === 0 ? 1 : 0] !== null
      ? rawActiveIndex === 0
        ? 1
        : 0
      : rawActiveIndex;

  return { ok: true, value: { weapons, activeIndex } };
}

function parseEquipment(
  raw: unknown,
  seenIds: Set<string>,
  context: string,
): Parsed<NormalizedSerializedEquipment> {
  if (!isRecord(raw)) {
    return fail(`${context}: equipamento inválido`);
  }

  const slots: Record<EquipmentSlotId, ItemInstance | null> = {
    armor: null,
    helmet: null,
    belt: null,
    backpack: null,
  };

  for (const slot of EQUIPMENT_SLOTS) {
    const rawSlot = raw[slot];
    if (rawSlot === undefined || rawSlot === null) {
      continue;
    }

    const instanceResult = parseItemInstance(
      rawSlot,
      seenIds,
      false,
      `${context}.${slot}`,
    );
    if (!instanceResult.ok) {
      return instanceResult;
    }

    const def = getItemDef(instanceResult.value.defId);
    if (def?.category !== 'equipment' || def.equipment?.slot !== slot) {
      return fail(
        `${context}.${slot}: ${instanceResult.value.defId} não é equipamento de ${slot}`,
      );
    }

    slots[slot] = instanceResult.value;
  }

  return { ok: true, value: slots };
}

/** Loadout v4: valida armas/índice (v2) e o equipamento, se presente. */
function parseLoadoutV4(
  raw: unknown,
  seenIds: Set<string>,
): Parsed<SerializedLoadoutV2 & { readonly equipment?: SerializedEquipment }> {
  const baseResult = parseLoadoutV2(raw, seenIds);
  if (!baseResult.ok) {
    return baseResult;
  }

  // `parseLoadoutV2` já garantiu que `raw` é um record.
  const rawEquipment = isRecord(raw) ? raw['equipment'] : undefined;
  if (rawEquipment === undefined) {
    return { ok: true, value: baseResult.value };
  }

  const equipmentResult = parseEquipment(
    rawEquipment,
    seenIds,
    'loadout.equipment',
  );
  if (!equipmentResult.ok) {
    return equipmentResult;
  }

  return {
    ok: true,
    value: { ...baseResult.value, equipment: equipmentResult.value },
  };
}

function parseRaidWasActive(raw: unknown): Parsed<boolean> {
  if (raw === undefined) {
    // Compatibilidade com um writer v3 incompleto (InventorySystem pré-WP7).
    return { ok: true, value: false };
  }

  if (typeof raw !== 'boolean') {
    return fail(`save.raidWasActive: booleano esperado (${String(raw)})`);
  }

  return { ok: true, value: raw };
}

/**
 * Créditos (WP0.4): campo ausente vira `STARTING_CREDITS` em qualquer versão
 * (migração retrocompatível). Um valor inválido é corrupção, não é clampado —
 * o mesmo rigor usado para `raidWasActive`/quantidades.
 */
function parseCredits(raw: unknown): Parsed<number> {
  if (raw === undefined) {
    return { ok: true, value: STARTING_CREDITS };
  }

  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) {
    return fail(`save.credits: inteiro ≥ 0 esperado (${String(raw)})`);
  }

  return { ok: true, value: raw };
}

/**
 * WP2.3: progresso de biomas é aditivo em TODAS as versões. Ausente ⇒ default
 * (`industrial` livre, zero extrações). Um valor presente mas malformado é
 * corrupção — o mesmo rigor de `credits`/`raidWasActive`. A normalização
 * garante `industrial` presente, sem duplicatas e com os limiares refletidos.
 */
function parseBiomeProgress(raw: unknown): Parsed<BiomeProgress> {
  if (raw === undefined) {
    return { ok: true, value: createDefaultBiomeProgress() };
  }

  if (!isRecord(raw)) {
    return fail('save.biomeProgress: estrutura inválida');
  }

  const extractions = raw['extractions'];
  if (
    typeof extractions !== 'number' ||
    !Number.isInteger(extractions) ||
    extractions < 0
  ) {
    return fail(`save.biomeProgress.extractions: inteiro ≥ 0 esperado (${String(extractions)})`);
  }

  const rawUnlocked = raw['unlocked'];
  if (!Array.isArray(rawUnlocked)) {
    return fail('save.biomeProgress.unlocked: lista esperada');
  }

  const unlocked: BiomeId[] = [];
  for (const candidate of rawUnlocked) {
    if (!isBiomeId(candidate)) {
      return fail(`save.biomeProgress.unlocked: bioma inválido (${String(candidate)})`);
    }
    if (!unlocked.includes(candidate)) {
      unlocked.push(candidate);
    }
  }

  // `normalizeBiomeProgress` impõe a ordem canônica, inclui `industrial` e
  // reflete os limiares já atingidos por `extractions`.
  return { ok: true, value: normalizeBiomeProgress({ extractions, unlocked }) };
}

/**
 * WP3.2: progressão RPG é aditiva em TODAS as versões. Ausente ⇒ nível 1,
 * 0 XP, 1 ponto e `allocated` vazio. Presente mas malformada (tipos, rank
 * fora de 0/1, nó desconhecido, nível/unspent incoerentes com o XP/alocados)
 * é corrupção — não é silenciosamente corrigida no parse.
 */
function parseProgression(raw: unknown): Parsed<Progression> {
  if (raw === undefined) {
    return { ok: true, value: createDefaultProgression() };
  }

  if (!isRecord(raw)) {
    return fail('save.progression: estrutura inválida');
  }

  const xp = raw['xp'];
  if (typeof xp !== 'number' || !Number.isInteger(xp) || xp < 0) {
    return fail(`save.progression.xp: inteiro ≥ 0 esperado (${String(xp)})`);
  }

  const level = raw['level'];
  if (
    typeof level !== 'number' ||
    !Number.isInteger(level) ||
    level < 1 ||
    level > SKILL_MAX_LEVEL
  ) {
    return fail(
      `save.progression.level: inteiro 1..${SKILL_MAX_LEVEL} esperado (${String(level)})`,
    );
  }

  const unspentPoints = raw['unspentPoints'];
  if (
    typeof unspentPoints !== 'number' ||
    !Number.isInteger(unspentPoints) ||
    unspentPoints < 0
  ) {
    return fail(
      `save.progression.unspentPoints: inteiro ≥ 0 esperado (${String(unspentPoints)})`,
    );
  }

  const rawAllocated = raw['allocated'];
  if (!isRecord(rawAllocated)) {
    return fail('save.progression.allocated: estrutura inválida');
  }

  const allocated = createEmptyAllocations();
  for (const [key, value] of Object.entries(rawAllocated)) {
    if (!isSkillNodeId(key)) {
      return fail(`save.progression.allocated: talento desconhecido (${key})`);
    }
    if (value !== 0 && value !== 1) {
      return fail(
        `save.progression.allocated.${key}: rank deve ser 0 ou 1 (${String(value)})`,
      );
    }
    allocated[key as SkillNodeId] = value;
  }

  const expectedLevel = levelForXp(xp);
  if (level !== expectedLevel) {
    return fail(
      `save.progression.level: incoerente com xp (${level} ≠ ${expectedLevel})`,
    );
  }

  const spent = Object.values(allocated).reduce((sum, rank) => sum + rank, 0);
  if (spent > level) {
    return fail(
      `save.progression.allocated: ${spent} pontos alocados acima do nível ${level}`,
    );
  }

  const expectedUnspent = level - spent;
  if (unspentPoints !== expectedUnspent) {
    return fail(
      `save.progression.unspentPoints: incoerente com nível/alocados (${unspentPoints} ≠ ${expectedUnspent})`,
    );
  }

  return {
    ok: true,
    value: { xp, level, unspentPoints, allocated },
  };
}

/**
 * WP3.1: alas da Base são aditivas em TODAS as versões. Ausente ⇒ apenas a
 * Ala 1 (Abrigo Inicial). Presente mas malformada (estrutura inválida, `wing`
 * fora de 1..3 ou lista de alas não-array) é corrupção.
 */
function parseBaseWings(raw: unknown): Parsed<BaseWings> {
  if (raw === undefined) {
    return { ok: true, value: createDefaultBaseWings() };
  }
  if (!isRecord(raw)) {
    return fail('save.baseWings: estrutura inválida');
  }
  const rawUnlocked = raw['unlocked'];
  if (!Array.isArray(rawUnlocked)) {
    return fail('save.baseWings.unlocked: lista esperada');
  }
  for (const candidate of rawUnlocked) {
    if (!isBaseWingId(candidate)) {
      return fail(`save.baseWings.unlocked: ala inválida (${String(candidate)})`);
    }
  }
  return { ok: true, value: normalizeBaseWings({ unlocked: rawUnlocked }) };
}

/**
 * WP3.1: buff pré-raid do Médico é aditivo em TODAS as versões. Ausente/null
 * ⇒ sem buff. Presente mas com `kind` desconhecido ou estrutura inválida é
 * corrupção.
 */
function parsePreRaidBuff(raw: unknown): Parsed<PreRaidBuff | null> {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (!isRecord(raw)) {
    return fail('save.preRaidBuff: estrutura inválida');
  }
  const kind = raw['kind'];
  if (!isPreRaidBuffKind(kind)) {
    return fail(`save.preRaidBuff.kind: buff inválido (${String(kind)})`);
  }
  return { ok: true, value: { kind } };
}

/**
 * P5.3: inferência de `petUnlocked` para saves/writers legados sem o campo.
 * Jogadores antigos que já usavam o cofre (itens salvos) ou o expandiram
 * (3×2) não podem ser trancados; os demais nascem bloqueados.
 */
function inferPetUnlockedFromSafeGrid(safeGrid: SerializedGrid | undefined): boolean {
  if (!safeGrid) {
    return false;
  }
  if (safeGrid.items.length > 0) {
    return true;
  }
  return (
    safeGrid.width === SAFE_GRID_UPGRADED.w &&
    safeGrid.height === SAFE_GRID_UPGRADED.h
  );
}

/**
 * P5.3: `petUnlocked` é aditivo em TODAS as versões. Campo ausente ⇒ infere
 * pelo `safeGrid` já parseado; presente precisa ser booleano (corrupção caso
 * contrário). Valor explícito é sempre preservado.
 */
function parsePetUnlocked(
  raw: unknown,
  safeGrid: SerializedGrid,
): Parsed<boolean> {
  if (raw === undefined) {
    return { ok: true, value: inferPetUnlockedFromSafeGrid(safeGrid) };
  }
  if (typeof raw !== 'boolean') {
    return fail(`save.petUnlocked: booleano esperado (${String(raw)})`);
  }
  return { ok: true, value: raw };
}

/**
 * Migração v1/v2/v3→v4 (E5): stash aditiva + equipamento padrão.
 *
 * A mochila básica entra EQUIPADA (preserva a experiência 8×6), armadura/
 * cinto básicos entram na stash para o jogador equipar e o cinto nasce vazio
 * (não existia antes da v0.3.2). `seenIds` continua sendo preenchido para que
 * o equipamento gerado não colida.
 */
function buildMigratedSave(
  savedAt: string,
  stash: SerializedGrid,
  backpack: SerializedGrid,
  safeGrid: SerializedGrid,
  loadout: SerializedLoadoutV2,
  raidWasActive: boolean,
  credits: number,
  biomeProgress: BiomeProgress,
  progression: Progression,
  baseWings: BaseWings,
  preRaidBuff: PreRaidBuff | null,
  petUnlocked: boolean,
  seenIds: Set<string>,
): SaveV4 {
  const migratedStash = ensureStashEquipment(stash, seenIds);
  const equipment = createDefaultEquipment({ takenIds: seenIds });

  return {
    version: SAVE_VERSION,
    savedAt,
    stash: migratedStash,
    backpack,
    belt: createEmptyBelt(),
    safeGrid,
    loadout: { weapons: loadout.weapons, activeIndex: loadout.activeIndex, equipment },
    raidWasActive,
    credits,
    biomeProgress,
    progression,
    baseWings,
    preRaidBuff,
    petUnlocked,
  };
}

function parseSaveValue(raw: unknown): Parsed<SaveV4> {
  if (!isRecord(raw)) {
    return fail('save: estrutura inválida');
  }

  const version = raw['version'];
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4) {
    if (version === undefined) {
      return fail('save: versão ausente');
    }
    return fail(`save: versão não suportada (${String(version)})`);
  }

  const savedAt = raw['savedAt'];
  if (typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) {
    return fail('save: savedAt inválido');
  }

  // WP0.4: créditos são aditivos em TODAS as versões; validar cedo mantém uma
  // única mensagem de erro para saves v1..v4 corrompidos nesse campo.
  const creditsResult = parseCredits(raw['credits']);
  if (!creditsResult.ok) {
    return creditsResult;
  }

  // WP2.3: progresso de biomas é aditivo em TODAS as versões; ausente ⇒ default.
  const biomeProgressResult = parseBiomeProgress(raw['biomeProgress']);
  if (!biomeProgressResult.ok) {
    return biomeProgressResult;
  }

  // WP3.2: progressão RPG é aditiva em TODAS as versões; ausente ⇒ default.
  const progressionResult = parseProgression(raw['progression']);
  if (!progressionResult.ok) {
    return progressionResult;
  }

  // WP3.1: alas e buff pré-raid são aditivos em TODAS as versões.
  const baseWingsResult = parseBaseWings(raw['baseWings']);
  if (!baseWingsResult.ok) {
    return baseWingsResult;
  }

  const preRaidBuffResult = parsePreRaidBuff(raw['preRaidBuff']);
  if (!preRaidBuffResult.ok) {
    return preRaidBuffResult;
  }

  const seenIds = new Set<string>();

  const stashResult = parseGrid(raw['stash'], STASH_GRID.w, STASH_GRID.h, 'save.stash', seenIds);
  if (!stashResult.ok) {
    return stashResult;
  }

  // WP1.4: cofre do Pet é aditivo em TODAS as versões. Ausente ⇒ 2×2 vazia;
  // a forma legada 2×1 é promovida pelo `parseSafeGrid`.
  let safeGrid = createEmptySafeGrid();
  const rawSafeGrid = raw['safeGrid'];
  if (rawSafeGrid !== undefined) {
    const safeResult = parseSafeGrid(rawSafeGrid, seenIds);
    if (!safeResult.ok) {
      return safeResult;
    }
    safeGrid = safeResult.value;
  }

  // P5.3: `petUnlocked` é aditivo em todas as versões; a inferência depende
  // do `safeGrid` já parseado (itens presentes ou 3×2 ⇒ true).
  const petUnlockedResult = parsePetUnlocked(raw['petUnlocked'], safeGrid);
  if (!petUnlockedResult.ok) {
    return petUnlockedResult;
  }

  if (version === 1) {
    const legacyLoadout = parseLoadoutV1(raw['loadout'], seenIds);
    if (!legacyLoadout.ok) {
      return legacyLoadout;
    }

    return {
      ok: true,
      value: buildMigratedSave(
        savedAt,
        stashResult.value,
        createDefaultBackpack({ takenIds: seenIds }),
        safeGrid,
        { weapons: [legacyLoadout.value.weapon, null], activeIndex: 0 },
        false,
        creditsResult.value,
        biomeProgressResult.value,
        progressionResult.value,
        baseWingsResult.value,
        preRaidBuffResult.value,
        petUnlockedResult.value,
        seenIds,
      ),
    };
  }

  if (version === 2) {
    const legacyLoadout = parseLoadoutV2(raw['loadout'], seenIds);
    if (!legacyLoadout.ok) {
      return legacyLoadout;
    }

    return {
      ok: true,
      value: buildMigratedSave(
        savedAt,
        stashResult.value,
        createDefaultBackpack({ takenIds: seenIds }),
        safeGrid,
        legacyLoadout.value,
        false,
        creditsResult.value,
        biomeProgressResult.value,
        progressionResult.value,
        baseWingsResult.value,
        preRaidBuffResult.value,
        petUnlockedResult.value,
        seenIds,
      ),
    };
  }

  const loadoutResult: Parsed<
    SerializedLoadoutV2 & { readonly equipment?: SerializedEquipment }
  > =
    version === 4
      ? parseLoadoutV4(raw['loadout'], seenIds)
      : parseLoadoutV2(raw['loadout'], seenIds);
  if (!loadoutResult.ok) {
    return loadoutResult;
  }

  // P2.1: a grade persistida acompanha a mochila equipada (6×5/8×6/10×7).
  // Saves antigos (v3/básico/equipamento ausente) continuam em 8×6.
  const equippedBackpackDef = loadoutResult.value.equipment?.backpack
    ? getItemDef(loadoutResult.value.equipment.backpack.defId)
    : undefined;
  const backpackSize: GridSize =
    equippedBackpackDef?.equipment?.backpackGrid ?? BACKPACK_GRID;
  const rawBackpack = raw['backpack'];
  let backpack: SerializedGrid;

  if (rawBackpack === undefined) {
    // Compatibilidade com um writer legado incompleto (pré-WP7/pré-WP1).
    backpack = createDefaultBackpack({ takenIds: seenIds, grid: backpackSize });
  } else {
    const backpackResult = parseBackpackGrid(rawBackpack, seenIds, backpackSize);
    if (!backpackResult.ok) {
      return backpackResult;
    }
    backpack = backpackResult.value;
  }

  const equippedBeltDef = loadoutResult.value.equipment?.belt
    ? getItemDef(loadoutResult.value.equipment.belt.defId)
    : undefined;
  const beltSlots = equippedBeltDef?.equipment?.beltSlots ?? BELT_GRID.w;
  let belt = createEmptyBelt(beltSlots);
  if (version === 4) {
    const rawBelt = raw['belt'];
    if (rawBelt !== undefined) {
      const beltResult = parseBeltGrid(rawBelt, seenIds, beltSlots);
      if (!beltResult.ok) {
        return beltResult;
      }
      belt = beltResult.value;
    }
  }

  const raidWasActiveResult = parseRaidWasActive(raw['raidWasActive']);
  if (!raidWasActiveResult.ok) {
    return raidWasActiveResult;
  }

  if (version === 3) {
    return {
      ok: true,
      value: buildMigratedSave(
        savedAt,
        stashResult.value,
        backpack,
        safeGrid,
        loadoutResult.value,
        raidWasActiveResult.value,
        creditsResult.value,
        biomeProgressResult.value,
        progressionResult.value,
        baseWingsResult.value,
        preRaidBuffResult.value,
        petUnlockedResult.value,
        seenIds,
      ),
    };
  }

  // v4: equipamento ausente (writer em migração) cai no default, depois de a
  // mochila já ter reservado os ids para não haver colisão.
  const equipment =
    loadoutResult.value.equipment ??
    createDefaultEquipment({ takenIds: seenIds });

  return {
    ok: true,
    value: {
      version: SAVE_VERSION,
      savedAt,
      stash: stashResult.value,
      backpack,
      belt,
      safeGrid,
      loadout: {
        weapons: loadoutResult.value.weapons,
        activeIndex: loadoutResult.value.activeIndex,
        equipment,
      },
      raidWasActive: raidWasActiveResult.value,
      credits: creditsResult.value,
      biomeProgress: biomeProgressResult.value,
      progression: progressionResult.value,
      baseWings: baseWingsResult.value,
      preRaidBuff: preRaidBuffResult.value,
      petUnlocked: petUnlockedResult.value,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* API pública                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Valida um save bruto (string JSON ou objeto já parseado).
 *
 * Nunca lança: qualquer entrada corrompida vira `{ ok: false, reason }`.
 */
export function parseSave(raw: unknown): SaveParseResult {
  try {
    const value = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw;
    const result = parseSaveValue(value);
    return result.ok ? { ok: true, save: result.value } : { ok: false, reason: result.reason };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: `save: JSON inválido (${reason})` };
  }
}

function collectInstance(instance: ItemInstance, into: Set<string>): void {
  into.add(instance.instanceId);

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        collectInstance(mod, into);
      }
    }
  }
}

function collectGridIds(grid: SerializedGrid, into: Set<string>): void {
  for (const entry of grid.items) {
    collectInstance(entry.instance, into);
  }
}

/**
 * Serializa um save validado. O chamador é dono de garantir a validade.
 *
 * Writers ainda não migrados (InventorySystem/SaveSystem pré-WP1) podem omitir
 * `backpack`/`belt`/`safeGrid`/`raidWasActive`/`loadout.equipment`; aqui os
 * campos ausentes são preenchidos com os defaults (mochila kit, cinto VAZIO,
 * cofre do Pet VAZIO, equipamento padrão com a mochila básica equipada,
 * `raidWasActive: false`, `credits: STARTING_CREDITS` e versão atual) para que
 * todo JSON gravado por este módulo seja um v4
 * estruturalmente completo. A stash NÃO é alterada aqui: adicionar
 * armadura/cinto é exclusivo da migração de saves antigos (o jogador pode
 * tê-los descartado legitimamente). O `belt`/`safeGrid` fornecidos são
 * preservados — apenas a ausência vira grade vazia (não regenera conteúdo).
 */
export function serializeSave(save: SaveData): string {
  const takenIds = new Set<string>();
  collectGridIds(save.stash, takenIds);
  for (const weapon of save.loadout.weapons) {
    if (weapon) {
      collectInstance(weapon, takenIds);
    }
  }
  if (save.backpack) {
    collectGridIds(save.backpack, takenIds);
  }
  if (save.belt) {
    collectGridIds(save.belt, takenIds);
  }
  if (save.safeGrid) {
    collectGridIds(save.safeGrid, takenIds);
  }

  const equipment = save.loadout.equipment;
  if (equipment) {
    for (const slot of EQUIPMENT_SLOTS) {
      const instance = equipment[slot];
      if (instance) {
        collectInstance(instance, takenIds);
      }
    }
  }

  const resolvedEquipment: NormalizedSerializedEquipment = equipment
    ? { ...equipment, helmet: equipment.helmet ?? null }
    : createDefaultEquipment({ takenIds });

  // P2.1: mochila/cinto têm grade dinâmica conforme o equipamento. Um writer
  // legado que omitia `backpack`/`belt` (ex.: applyAbandonedRun sem o cinto)
  // precisa gerar a grade na dimensão do item EQUIPADO — senão o próximo
  // parse rejeita o save como corrompido por dimensões divergentes.
  const equippedBackpackDef = resolvedEquipment.backpack
    ? getItemDef(resolvedEquipment.backpack.defId)
    : undefined;
  const backpackSize: GridSize =
    equippedBackpackDef?.equipment?.backpackGrid ?? BACKPACK_GRID;
  const equippedBeltDef = resolvedEquipment.belt
    ? getItemDef(resolvedEquipment.belt.defId)
    : undefined;
  const beltSlots = equippedBeltDef?.equipment?.beltSlots ?? BELT_GRID.w;

  const normalizeBelt = (grid: SerializedGrid): SerializedGrid => {
    if (grid.width === beltSlots && grid.height === BELT_GRID.h) {
      return grid;
    }
    if (
      grid.height !== BELT_GRID.h ||
      grid.width !== BELT_GRID.w ||
      !gridItemsFitIn(grid.items, beltSlots, BELT_GRID.h)
    ) {
      return grid;
    }
    return { width: beltSlots, height: BELT_GRID.h, items: grid.items };
  };

  // P5.3: a grade da mochila é preservada exatamente como recebida — inclusive
  // grades legadas (8×6/6×5/10×7) diferentes do alvo atual do def. Encolher
  // aqui quebraria o round-trip de saves antigos com itens fora da grade nova.
  const backpack = save.backpack
    ? save.backpack
    : createDefaultBackpack({ takenIds, grid: backpackSize });
  const belt = save.belt ? normalizeBelt(save.belt) : createEmptyBelt(beltSlots);
  const safeGrid = normalizeSerializedSafeGrid(save.safeGrid);
  const raidWasActive = save.raidWasActive ?? false;
  const credits = save.credits ?? STARTING_CREDITS;
  const biomeProgress = normalizeBiomeProgress(
    save.biomeProgress ?? createDefaultBiomeProgress(),
  );
  const progression = normalizeProgression(
    save.progression ?? createDefaultProgression(),
  );
  const baseWings = normalizeBaseWings(
    save.baseWings ?? createDefaultBaseWings(),
  );
  const preRaidBuff = normalizePreRaidBuff(save.preRaidBuff);
  // P5.3: writers legados sem `petUnlocked` herdam a mesma inferência do
  // parse (itens no safeGrid ou 3×2 ⇒ true); valor explícito é preservado.
  const petUnlocked =
    save.petUnlocked ?? inferPetUnlockedFromSafeGrid(safeGrid);

  return JSON.stringify({
    ...save,
    version: SAVE_VERSION,
    backpack,
    belt,
    safeGrid,
    loadout: { ...save.loadout, equipment: resolvedEquipment },
    raidWasActive,
    credits,
    biomeProgress,
    progression,
    baseWings,
    preRaidBuff,
    petUnlocked,
  });
}

export interface DefaultSaveOptions {
  /** Relógio injetável para `savedAt` determinístico nos testes. */
  readonly now?: () => Date;
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
}

/**
 * Save padrão (P5.3): stash VAZIA, pistola equipada, Pochete Improvisada
 * (`equip_backpack_pouch`, grade 3×3, 12 kg) com o kit inicial (2× medkit +
 * 120× 9mm), cinto e cofre do Pet vazios, Pet bloqueado (`petUnlocked: false`)
 * e créditos iniciais.
 */
export function createDefaultSave(options: DefaultSaveOptions = {}): SaveV4 {
  const makeId =
    options.nextInstanceId ??
    ((index: number): string => `save-${index.toString().padStart(4, '0')}`);
  const usedIds = new Set<string>();
  let counter = 0;

  const nextId = (): string => {
    for (;;) {
      counter += 1;
      const id = makeId(counter);
      if (!usedIds.has(id)) {
        usedIds.add(id);
        return id;
      }
    }
  };

  const weapon: ItemInstance = { instanceId: nextId(), defId: 'weapon_pistol', quantity: 1 };
  const backpack = createDefaultBackpack({
    nextInstanceId: makeId,
    takenIds: usedIds,
    grid: BACKPACK_GRID_POUCH,
  });
  // `createDefaultBackpack` usa uma cópia interna de `takenIds`; registre os
  // ids do kit antes de gerar o equipamento para não haver colisão.
  for (const entry of backpack.items) {
    usedIds.add(entry.instance.instanceId);
  }
  const equipment = createDefaultEquipment({
    nextInstanceId: makeId,
    takenIds: usedIds,
    backpackDefId: 'equip_backpack_pouch',
  });
  const now = options.now ? options.now() : new Date();

  return {
    version: SAVE_VERSION,
    savedAt: now.toISOString(),
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
    backpack,
    belt: createEmptyBelt(),
    safeGrid: createEmptySafeGrid(),
    loadout: { weapons: [weapon, null], activeIndex: 0, equipment },
    raidWasActive: false,
    credits: STARTING_CREDITS,
    biomeProgress: createDefaultBiomeProgress(),
    progression: createDefaultProgression(),
    baseWings: createDefaultBaseWings(),
    preRaidBuff: null,
    petUnlocked: false,
  };
}
