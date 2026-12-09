/**
 * Contratos de persistência do stash/loadout/mochila.
 *
 * Os tipos e as chaves são congelados pelo WP0. Este módulo implementa a
 * validação defensiva, a (de)serialização e o save padrão da v0.3. Nenhuma
 * dependência de `localStorage`: o armazenamento concreto é responsabilidade
 * do `SaveSystem` (Phaser/game).
 *
 * v3 adiciona a mochila persistente (`backpack`) e a flag `raidWasActive`. A
 * chave física continua `...:v1` de propósito: saves v1/v2 são lidos, migrados
 * em memória e regravados como v3.
 */
import {
  BACKPACK_GRID,
  ITEM_DEFS,
  STASH_GRID,
  getItemDef,
} from './items';
import type { EquipSlot, GridItem, InventoryGrid, ItemId, ItemInstance } from './items';
import { addItem, autoPlace, canPlace, placeItem } from './inventoryMath';
import type { WeaponSlotIndex } from './state';
import { getModDef, getWeaponDef } from './weapons';

export const SAVE_VERSION = 3;
export const SAVE_STORAGE_KEY = 'side-extraction:save:v1';
export const SAVE_BACKUP_KEY = 'side-extraction:save:v1:backup';
export const SAVE_CORRUPT_KEY = 'side-extraction:save:v1:corrupt';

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

/** Alias de compatibilidade: o loadout gravado atualmente é o de dois slots. */
export type SerializedLoadout = SerializedLoadoutV2;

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
}

/**
 * Visão pública de leitura/escrita do save.
 *
 * `backpack`/`raidWasActive` são opcionais apenas no tipo para que o
 * `InventorySystem`/`SaveSystem` atuais (src/game, WP7) continuem compilando
 * antes da integração. `parseSave` sempre devolve os campos (v3 completo) e
 * `serializeSave` preenche os ausentes com os defaults, de modo que nenhum save
 * gravado por este módulo fica estruturalmente incompleto.
 */
export type SaveData = Omit<SaveV3, 'backpack' | 'raidWasActive'> &
  Partial<Pick<SaveV3, 'backpack' | 'raidWasActive'>>;

export type SaveParseResult =
  | { readonly ok: true; readonly save: SaveV3 }
  | { readonly ok: false; readonly reason: string };

/* -------------------------------------------------------------------------- */
/* Mochila inicial (kit padrão)                                               */
/* -------------------------------------------------------------------------- */

/**
 * Kit inicial da mochila, replicado puro a partir de `INITIAL_BACKPACK_KIT`
 * privado do `InventorySystem` (src/game): medkit ×1, 9mm ×60, sucata ×1.
 * Assim a migração v1/v2→v3 e o save padrão não dependem de src/game.
 */
export const INITIAL_BACKPACK_KIT: readonly {
  readonly defId: ItemId;
  readonly quantity: number;
}[] = [
  { defId: 'item_medkit', quantity: 1 },
  { defId: 'ammo_9mm', quantity: 60 },
  { defId: 'loot_scrap', quantity: 1 },
];

export interface DefaultBackpackOptions {
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
  /** IDs já usados em outras grades/loadout; a mochila nunca os repete. */
  readonly takenIds?: ReadonlySet<string>;
}

function buildDefaultBackpackGrid(nextId: () => string): SerializedGrid {
  const grid: InventoryGrid = {
    width: BACKPACK_GRID.w,
    height: BACKPACK_GRID.h,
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

  return buildDefaultBackpackGrid(nextId);
}

/* -------------------------------------------------------------------------- */
/* Utilitários internos de validação                                          */
/* -------------------------------------------------------------------------- */

const EQUIP_SLOTS: readonly EquipSlot[] = ['muzzle', 'optic', 'underbarrel', 'magazine'];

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

  const instance: ItemInstance = { instanceId, defId, quantity };
  if (mods) {
    instance.mods = mods;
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

function parseSaveValue(raw: unknown): Parsed<SaveV3> {
  if (!isRecord(raw)) {
    return fail('save: estrutura inválida');
  }

  const version = raw['version'];
  if (version !== 1 && version !== 2 && version !== 3) {
    if (version === undefined) {
      return fail('save: versão ausente');
    }
    return fail(`save: versão não suportada (${String(version)})`);
  }

  const savedAt = raw['savedAt'];
  if (typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))) {
    return fail('save: savedAt inválido');
  }

  const seenIds = new Set<string>();

  const stashResult = parseGrid(raw['stash'], STASH_GRID.w, STASH_GRID.h, 'save.stash', seenIds);
  if (!stashResult.ok) {
    return stashResult;
  }

  if (version === 1) {
    const legacyLoadout = parseLoadoutV1(raw['loadout'], seenIds);
    if (!legacyLoadout.ok) {
      return legacyLoadout;
    }

    return {
      ok: true,
      value: {
        version: SAVE_VERSION,
        savedAt,
        stash: stashResult.value,
        backpack: createDefaultBackpack({ takenIds: seenIds }),
        loadout: {
          weapons: [legacyLoadout.value.weapon, null],
          activeIndex: 0,
        },
        raidWasActive: false,
      },
    };
  }

  if (version === 2) {
    const legacyLoadout = parseLoadoutV2(raw['loadout'], seenIds);
    if (!legacyLoadout.ok) {
      return legacyLoadout;
    }

    return {
      ok: true,
      value: {
        version: SAVE_VERSION,
        savedAt,
        stash: stashResult.value,
        backpack: createDefaultBackpack({ takenIds: seenIds }),
        loadout: legacyLoadout.value,
        raidWasActive: false,
      },
    };
  }

  const loadoutResult = parseLoadoutV2(raw['loadout'], seenIds);
  if (!loadoutResult.ok) {
    return loadoutResult;
  }

  const rawBackpack = raw['backpack'];
  let backpack: SerializedGrid;

  if (rawBackpack === undefined) {
    // Compatibilidade com um writer v3 incompleto (InventorySystem pré-WP7).
    backpack = createDefaultBackpack({ takenIds: seenIds });
  } else {
    const backpackResult = parseGrid(
      rawBackpack,
      BACKPACK_GRID.w,
      BACKPACK_GRID.h,
      'save.backpack',
      seenIds,
    );
    if (!backpackResult.ok) {
      return backpackResult;
    }
    backpack = backpackResult.value;
  }

  const raidWasActiveResult = parseRaidWasActive(raw['raidWasActive']);
  if (!raidWasActiveResult.ok) {
    return raidWasActiveResult;
  }

  return {
    ok: true,
    value: {
      version: SAVE_VERSION,
      savedAt,
      stash: stashResult.value,
      backpack,
      loadout: loadoutResult.value,
      raidWasActive: raidWasActiveResult.value,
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
 * Writers ainda não migrados (InventorySystem/SaveSystem pré-WP7) podem omitir
 * `backpack`/`raidWasActive`; aqui os campos são preenchidos com os defaults
 * (mochila kit, `raidWasActive: false`) para que todo JSON gravado seja um v3
 * estruturalmente completo.
 */
export function serializeSave(save: SaveData): string {
  if (save.backpack !== undefined && save.raidWasActive !== undefined) {
    return JSON.stringify(save);
  }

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

  const backpack = save.backpack ?? createDefaultBackpack({ takenIds });
  const raidWasActive = save.raidWasActive ?? false;

  return JSON.stringify({ ...save, backpack, raidWasActive });
}

export interface DefaultSaveOptions {
  /** Relógio injetável para `savedAt` determinístico nos testes. */
  readonly now?: () => Date;
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
}

/**
 * Save padrão da v0.3: stash completo, SMG equipada e mochila com o kit inicial.
 */
export function createDefaultSave(options: DefaultSaveOptions = {}): SaveV3 {
  const grid: InventoryGrid = { width: STASH_GRID.w, height: STASH_GRID.h, items: [] };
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

  const add = (defId: ItemId, quantity: number): void => {
    const instance: ItemInstance = { instanceId: nextId(), defId, quantity };
    const placement = autoPlace(grid, instance);
    if (!placement || !placeItem(grid, instance, placement.x, placement.y)) {
      throw new Error(`Save padrão não comporta ${quantity}× ${defId}`);
    }
  };

  // Armas.
  add('weapon_pistol', 1);
  add('weapon_shotgun', 1);

  // Mods: um de cada.
  add('mod_suppressor', 1);
  add('mod_compensator', 1);
  add('mod_optic', 1);
  add('mod_foregrip', 1);
  add('mod_extended_mag', 1);

  // Consumíveis/explosivos.
  add('item_medkit', 1);
  add('item_medkit', 1);
  add('item_grenade', 1);

  // Munição.
  add('ammo_9mm', 120);
  add('ammo_12g', 24);

  // Loot.
  add('loot_scrap', 1);
  add('loot_scrap', 1);
  add('loot_scrap', 1);
  add('loot_scrap', 1);
  add('loot_electronics', 1);
  add('loot_electronics', 1);

  const weapon: ItemInstance = { instanceId: nextId(), defId: 'weapon_smg', quantity: 1 };
  const backpack = createDefaultBackpack({
    nextInstanceId: makeId,
    takenIds: usedIds,
  });
  const now = options.now ? options.now() : new Date();

  return {
    version: SAVE_VERSION,
    savedAt: now.toISOString(),
    stash: { width: grid.width, height: grid.height, items: grid.items },
    backpack,
    loadout: { weapons: [weapon, null], activeIndex: 0 },
    raidWasActive: false,
  };
}
