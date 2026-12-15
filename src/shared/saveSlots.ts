/**
 * WP4.1 — registro dos 3 slots de save do Menu Principal.
 *
 * Módulo puro (sem Phaser/React): a UI lê resumos e escreve slots através
 * desta fachada; as cenas leem apenas o slot ativo em memória. Cada slot tem
 * três artefatos ISOLADOS no localStorage (principal/backup/corrompido),
 * derivados das chaves canônicas de `persistence`. O save legado de chave
 * única é preservado e importado automaticamente para o `slot-1` quando ele
 * está vazio — uma única vez, controlada por uma chave de marcador.
 */
import { BIOMES, type BiomeId } from './biomes';
import {
  SAVE_SLOT_IDS,
  createDefaultSave,
  isSaveSlotId,
  parseSave,
  saveKeysForSlot,
  serializeSave,
  type SaveSlotId,
  type SaveV4,
} from './persistence';

/** Contrato mínimo de storage (idêntico ao de `SaveSystem`, sem acoplamento). */
export interface SlotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Marcador de migração: evita "ressuscitar" o legado após o slot-1 ser apagado. */
export const LEGACY_MIGRATION_KEY = 'side-extraction:save:v1:legacy-migrated';

export type SlotStatus = 'empty' | 'ready' | 'corrupt';

export interface SaveSlotSummary {
  readonly slot: SaveSlotId;
  readonly label: string;
  readonly status: SlotStatus;
  readonly reason: string | null;
  readonly save: SaveV4 | null;
}

export interface SlotSaveSummary {
  readonly level: number;
  readonly xp: number;
  readonly credits: number;
  readonly extractions: number;
  readonly biome: string;
  readonly savedAt: string;
  readonly abandoned: boolean;
}

/** Slot ativo da sessão (memória). `null` = Menu Principal / save legado. */
let activeSlot: SaveSlotId | null = null;

export function getActiveSlot(): SaveSlotId | null {
  return activeSlot;
}

export function setActiveSlot(slot: SaveSlotId | null | undefined): void {
  activeSlot = isSaveSlotId(slot) ? slot : null;
}

export function clearActiveSlot(): void {
  activeSlot = null;
}

/**
 * Storage padrão do navegador. Retorna `null` fora do browser ou quando o
 * localStorage está bloqueado — os chamadores seguem em modo somente-memória.
 */
export function resolveSlotStorage(): SlotStorage | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    const probe = '__side_extraction_slot_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

function safeGet(storage: SlotStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage: SlotStorage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(storage: SlotStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Storage somente-leitura: nada a fazer.
  }
}

/**
 * Lê um slot: principal válido → backup válido → `empty`/`corrupt`.
 * O bruto corrompido NÃO é apagado aqui (política do `SaveSystem` continua
 * valendo dentro da cena); o menu apenas o sinaliza como `corrupt`.
 */
export function readSlotSummary(
  storage: SlotStorage | null,
  slot: SaveSlotId,
): SaveSlotSummary {
  const label = `SLOT ${slot.slice(-1)}`;
  if (!storage) {
    return { slot, label, status: 'empty', reason: null, save: null };
  }

  const keys = saveKeysForSlot(slot);
  const main = safeGet(storage, keys.main);
  if (main !== null) {
    const parsed = parseSave(main);
    if (parsed.ok) {
      return { slot, label, status: 'ready', reason: null, save: parsed.save };
    }
    const backup = safeGet(storage, keys.backup);
    if (backup !== null) {
      const recovered = parseSave(backup);
      if (recovered.ok) {
        return {
          slot,
          label,
          status: 'ready',
          reason: parsed.reason,
          save: recovered.save,
        };
      }
    }
    return { slot, label, status: 'corrupt', reason: parsed.reason, save: null };
  }

  const backup = safeGet(storage, keys.backup);
  if (backup !== null) {
    const recovered = parseSave(backup);
    if (recovered.ok) {
      return { slot, label, status: 'ready', reason: 'Backup recuperado', save: recovered.save };
    }
  }

  return { slot, label, status: 'empty', reason: null, save: null };
}

export function readAllSlotSummaries(
  storage: SlotStorage | null = resolveSlotStorage(),
): readonly SaveSlotSummary[] {
  return SAVE_SLOT_IDS.map((slot) => readSlotSummary(storage, slot));
}

/** Resumo exibido no card do menu; nunca lança para saves parciais/antigos. */
export function summarizeSlotSave(save: SaveV4): SlotSaveSummary {
  const unlocked = save.biomeProgress.unlocked;
  const last: BiomeId = unlocked[unlocked.length - 1] ?? 'industrial';
  return {
    level: save.progression.level,
    xp: save.progression.xp,
    credits: save.credits,
    extractions: save.biomeProgress.extractions,
    biome: BIOMES[last]?.name ?? last,
    savedAt: save.savedAt,
    abandoned: save.raidWasActive === true,
  };
}

/**
 * Migração gentil: save legado (chave única) → `slot-1` se este estiver
 * inteiramente vazio. Nunca apaga a chave legada e nunca sobrescreve um slot
 * existente. Idempotente por causa do marcador.
 */
export function migrateLegacySaveToSlot1(storage: SlotStorage | null): boolean {
  if (!storage) {
    return false;
  }
  if (safeGet(storage, LEGACY_MIGRATION_KEY) !== null) {
    return false;
  }

  const slot1 = saveKeysForSlot('slot-1');
  const occupied = [slot1.main, slot1.backup, slot1.corrupt].some(
    (key) => safeGet(storage, key) !== null,
  );
  if (occupied) {
    safeSet(storage, LEGACY_MIGRATION_KEY, '1');
    return false;
  }

  const legacy = saveKeysForSlot(null);
  const main = safeGet(storage, legacy.main);
  const parsedMain = main === null ? null : parseSave(main);
  const backup = safeGet(storage, legacy.backup);
  const parsedBackup = backup === null ? null : parseSave(backup);
  const source = parsedMain?.ok ? parsedMain.save : parsedBackup?.ok ? parsedBackup.save : null;

  if (!source) {
    return false;
  }

  const payload = serializeSave(source);
  safeSet(storage, slot1.main, payload);
  // Mantemos um backup válido para o caso de escrita parcial posterior.
  safeSet(storage, slot1.backup, payload);
  safeRemove(storage, slot1.corrupt);
  safeSet(storage, LEGACY_MIGRATION_KEY, '1');
  return true;
}

/** Cria (ou substitui) um slot com o save padrão e remove artefatos obsoletos. */
export function createSlotSave(
  storage: SlotStorage | null,
  slot: SaveSlotId,
  now: () => Date = (): Date => new Date(),
): SaveV4 | null {
  const save = createDefaultSave({ now });
  if (storage) {
    const keys = saveKeysForSlot(slot);
    safeSet(storage, keys.main, serializeSave(save));
    safeRemove(storage, keys.backup);
    safeRemove(storage, keys.corrupt);
  }
  return save;
}

/** Apaga SOMENTE os três artefatos do slot informado. */
export function deleteSlotSave(storage: SlotStorage | null, slot: SaveSlotId): void {
  if (!storage) {
    return;
  }
  const keys = saveKeysForSlot(slot);
  safeRemove(storage, keys.main);
  safeRemove(storage, keys.backup);
  safeRemove(storage, keys.corrupt);
  if (activeSlot === slot) {
    clearActiveSlot();
  }
}
