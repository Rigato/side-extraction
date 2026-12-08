/**
 * Contratos de persistência do stash/loadout.
 *
 * Os tipos e as chaves são congelados pelo WP0. Este módulo implementa a
 * validação defensiva, a (de)serialização e o save padrão do v0.2. Nenhuma
 * dependência de `localStorage`: o armazenamento concreto é responsabilidade
 * do `SaveSystem` (Phaser/game).
 */
import { ITEM_DEFS, STASH_GRID, getItemDef } from './items';
import type { EquipSlot, InventoryGrid, ItemId, ItemInstance } from './items';
import { autoPlace, canPlace, placeItem } from './inventoryMath';
import type { WeaponSlotIndex } from './state';
import { getModDef, getWeaponDef } from './weapons';

/**
 * Versão lógica do save. A chave física continua `...:v1` de propósito: saves
 * existentes na v1 são lidos, migrados em memória e regravados como v2.
 */
export const SAVE_VERSION = 2;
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

export type SaveData = SaveV2;

export type SaveParseResult =
  | { readonly ok: true; readonly save: SaveData }
  | { readonly ok: false; readonly reason: string };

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

function parseSaveValue(raw: unknown): Parsed<SaveData> {
  if (!isRecord(raw)) {
    return fail('save: estrutura inválida');
  }

  const version = raw['version'];
  if (version !== 1 && version !== 2) {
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
        loadout: {
          weapons: [legacyLoadout.value.weapon, null],
          activeIndex: 0,
        },
      },
    };
  }

  const loadoutResult = parseLoadoutV2(raw['loadout'], seenIds);
  if (!loadoutResult.ok) {
    return loadoutResult;
  }

  return {
    ok: true,
    value: {
      version: SAVE_VERSION,
      savedAt,
      stash: stashResult.value,
      loadout: loadoutResult.value,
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

/** Serializa um save validado. O chamador é dono de garantir a validade. */
export function serializeSave(save: SaveData): string {
  return JSON.stringify(save);
}

export interface DefaultSaveOptions {
  /** Relógio injetável para `savedAt` determinístico nos testes. */
  readonly now?: () => Date;
  /** Gerador de instanceIds; recebe um contador 1..n. */
  readonly nextInstanceId?: (index: number) => string;
}

/**
 * Save padrão da seção 7.2 do plano: stash completo e SMG equipada sem mods.
 *
 * A mochila inicial não entra no save (regra D8); quem a monta é o
 * `InventorySystem`.
 */
export function createDefaultSave(options: DefaultSaveOptions = {}): SaveData {
  const grid: InventoryGrid = { width: STASH_GRID.w, height: STASH_GRID.h, items: [] };
  const makeId =
    options.nextInstanceId ??
    ((index: number): string => `save-${index.toString().padStart(4, '0')}`);

  let counter = 0;
  const nextId = (): string => {
    counter += 1;
    return makeId(counter);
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
  const now = options.now ? options.now() : new Date();

  return {
    version: SAVE_VERSION,
    savedAt: now.toISOString(),
    stash: { width: grid.width, height: grid.height, items: grid.items },
    loadout: { weapons: [weapon, null], activeIndex: 0 },
  };
}
