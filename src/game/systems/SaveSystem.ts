/**
 * Persistência de stash/loadout (WP5).
 *
 * O armazenamento é injetável (`StorageLike`) para testes em Node e para o
 * boot do jogo. O módulo não importa Phaser: o `GameBus` só é usado para os
 * toasts de corrupção/falha de escrita.
 */
import type { ToastPayload } from '../../shared/events';
import { GameBus, gameBus } from '../../shared/gameBus';
import {
  SAVE_BACKUP_KEY,
  SAVE_CORRUPT_KEY,
  SAVE_SLOT_IDS,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  createDefaultSave,
  parseSave,
  saveKeysForSlot,
  serializeSave,
} from '../../shared/persistence';
import type { SaveData, SaveSlotId } from '../../shared/persistence';
import { getActiveSlot } from '../../shared/saveSlots';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Contrato mínimo consumido pelo `InventorySystem` para agendar saves.
 * `SaveSystem` implementa; testes podem usar um dublê.
 */
export interface SaveSink {
  schedule(save: SaveData): void;
  reset(): void;
  flush?(): void;
}

export interface SaveSystemOptions {
  /** `null` desliga a persistência (ex.: ambiente sem storage). */
  readonly storage?: StorageLike | null;
  readonly bus?: GameBus;
  /** Debounce do autosave em ms; padrão 250. */
  readonly debounceMs?: number;
  /** Relógio injetável para o `savedAt`. */
  readonly now?: () => Date;
  /**
   * WP4.1: slot isolado (`slot-1..3`). Ausente/`null` mantém as chaves
   * legadas de chave única — contrato preservado para testes e smoke.
   */
  readonly slot?: SaveSlotId | null;
}

const DEFAULT_DEBOUNCE_MS = 250;

/**
 * Prefixos de chaves de save/estado do perfil apagadas pelo HARD RESET.
 *
 * O jogo atual grava `SAVE_STORAGE_KEY`, `SAVE_BACKUP_KEY` e `SAVE_CORRUPT_KEY`
 * (`side-extraction:save:*`). Os prefixos `run:`/`profile:` cobrem eventuais
 * chaves auxiliares de estado de run/perfil que existam no localStorage de
 * builds anteriores/futuros. Preferências de áudio (`side-extraction:audio:*`)
 * e chaves de boot (`side-extraction:boot-data`/`:mode`, no registry) ficam
 * intactas.
 */
export const HARD_RESET_KEY_PREFIXES: readonly string[] = [
  'side-extraction:save:',
  'side-extraction:run:',
  'side-extraction:profile:',
];

/**
 * Chaves auxiliares conhecidas/reservadas de save e estado de run. Removidas
 * mesmo em storages sem enumeração (`StorageLike` mínimo de testes/dublês).
 * O jogo atual não grava nenhuma delas além das três canônicas; a lista
 * documenta o contrato do HARD RESET para builds legados/futuros.
 */
export const HARD_RESET_AUXILIARY_KEYS: readonly string[] = [
  'side-extraction:run:v1',
  'side-extraction:run:v1:state',
  'side-extraction:run:v1:backup',
  'side-extraction:run:v1:corrupt',
  'side-extraction:profile:v1',
  'side-extraction:save:v1:run',
  'side-extraction:save:v1:state',
];

export interface EnumerableStorageLike extends StorageLike {
  readonly length?: number;
  key?(index: number): string | null;
}

function collectHardResetKeys(storage: StorageLike): Set<string> {
  const keys = new Set<string>([
    SAVE_STORAGE_KEY,
    SAVE_BACKUP_KEY,
    SAVE_CORRUPT_KEY,
    // WP4.1: o HARD RESET global também alcança os 3 slots isolados.
    ...SAVE_SLOT_IDS.flatMap((slot) => Object.values(saveKeysForSlot(slot))),
    ...HARD_RESET_AUXILIARY_KEYS,
  ]);
  const enumerable = storage as EnumerableStorageLike;
  try {
    const length = enumerable.length;
    if (
      typeof length === 'number' &&
      Number.isInteger(length) &&
      typeof enumerable.key === 'function'
    ) {
      for (let index = 0; index < length; index += 1) {
        const key = enumerable.key(index);
        if (
          typeof key === 'string' &&
          HARD_RESET_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
        ) {
          keys.add(key);
        }
      }
    }
  } catch {
    // Storage sem enumeração: cai nas três chaves canônicas já adicionadas.
  }
  return keys;
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }

    const probeKey = '__side_extraction_storage_probe__';
    localStorage.setItem(probeKey, '1');
    localStorage.removeItem(probeKey);
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Carrega, agenda e grava o save versionado.
 *
 * Regras:
 * - `load()` nunca lança; save corrompido/de versão desconhecida é movido
 *   para `SAVE_CORRUPT_KEY`, o backup é tentado e, se também falhar, os
 *   defaults são devolvidos com toast.
 * - Toda gravação bem-sucedida copia o save anterior válido para o backup.
 * - `REMOVE SAVE` (`reset`) limpa as três chaves.
 */
export class SaveSystem implements SaveSink {
  private readonly storage: StorageLike | null;
  private readonly bus: GameBus;
  private readonly debounceMs: number;
  private readonly now: () => Date;
  /** Chaves físicas do slot ativo (ou as legadas, quando `slot` é `null`). */
  private readonly keys: ReturnType<typeof saveKeysForSlot>;

  private pending: SaveData | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: SaveSystemOptions = {}) {
    this.storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
    this.bus = options.bus ?? gameBus;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.now = options.now ?? ((): Date => new Date());
    // `slot` ausente herda o slot ativo da sessão (WP4.1). Com `slot: null`
    // explícito o chamador força o save legado — é o padrão dos testes e das
    // rotas de QA/sem menu.
    const resolvedSlot = options.slot === undefined ? getActiveSlot() : options.slot;
    this.keys = saveKeysForSlot(resolvedSlot);
  }

  /**
   * Lê o save principal; se ele estiver ausente/corrompido, tenta o backup
   * antes de cair nos defaults. O bruto corrompido nunca é descartado.
   */
  load(): SaveData {
    if (!this.storage) {
      return this.createDefaults();
    }

    let raw: string | null;
    try {
      raw = this.storage.getItem(this.keys.main);
    } catch {
      const recovered = this.loadBackup();
      if (recovered) {
        this.toast('warning', 'Falha ao ler o save principal. Backup recuperado.');
        return recovered;
      }
      this.toast('error', 'Falha ao ler o save. Usando padrões.');
      return this.createDefaults();
    }

    if (raw === null) {
      const recovered = this.loadBackup();
      if (recovered) {
        this.toast('warning', 'Save principal ausente. Backup recuperado.');
        return recovered;
      }
      return this.createDefaults();
    }

    const parsed = parseSave(raw);
    if (parsed.ok) {
      this.persistMigrationIfNeeded(raw, parsed.save);
      return parsed.save;
    }

    this.moveToCorrupt(raw);
    const recovered = this.loadBackup();
    if (recovered) {
      this.toast(
        'warning',
        `Save principal corrompido (${parsed.reason}). Backup recuperado.`,
      );
      return recovered;
    }

    this.toast(
      'warning',
      `Save corrompido (${parsed.reason}). Backup inválido; usando padrões.`,
    );
    return this.createDefaults();
  }

  /** Agenda a gravação com debounce; chamadas novas substituem a pendente. */
  schedule(save: SaveData): void {
    this.pending = save;
    if (!this.storage) {
      return;
    }

    if (this.timer !== null) {
      clearTimeout(this.timer);
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      this.writePending();
    }, this.debounceMs);
  }

  /** Grava imediatamente o save pendente (ou o informado). */
  saveNow(save?: SaveData): boolean {
    if (save !== undefined) {
      this.pending = save;
    }
    return this.writePending();
  }

  /** Grava agora e cancela o debounce (usar em `pagehide`/reset de cena). */
  flush(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.writePending();
  }

  /**
   * HARD RESET (e RESET SAVE/RESET GERAL): limpa TODAS as chaves de save do
   * perfil — principal, backup, corrompido e chaves auxiliares sob os prefixos
   * de `HARD_RESET_KEY_PREFIXES` (quando o storage permite enumeração). O
   * áudio (`side-extraction:audio:*`) é preservado.
   */
  reset(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;

    if (!this.storage) {
      return;
    }

    let failed = false;
    for (const key of collectHardResetKeys(this.storage)) {
      try {
        this.storage.removeItem(key);
      } catch {
        failed = true;
      }
    }

    if (failed) {
      this.toast('error', 'Falha ao limpar o save.');
    }
  }

  /** Alias explícito do HARD RESET (mesmo contrato de `reset`). */
  hardReset(): void {
    this.reset();
  }

  /** Cancela timers pendentes sem gravar. */
  dispose(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending = null;
  }

  private createDefaults(): SaveData {
    return createDefaultSave({ now: this.now });
  }

  /**
   * Tenta recuperar o último backup válido. Em sucesso, o backup é republicado
   * como principal na versão atual (v1/v2 são migrados) para restaurar a
   * persistência normal.
   */
  private loadBackup(): SaveData | null {
    if (!this.storage) {
      return null;
    }

    let raw: string | null;
    try {
      raw = this.storage.getItem(this.keys.backup);
    } catch {
      return null;
    }

    if (raw === null) {
      return null;
    }

    const parsed = parseSave(raw);
    if (!parsed.ok) {
      return null;
    }

    try {
      // Backup já na versão atual é republicado byte a byte; v1/v2 são migrados.
      const payload =
        this.readSaveVersion(raw) === SAVE_VERSION ? raw : serializeSave(parsed.save);
      this.storage.setItem(this.keys.main, payload);
    } catch {
      // Recuperar em memória ainda é melhor que defaults; a próxima gravação
      // tenta restaurar a chave principal novamente.
    }

    return parsed.save;
  }

  /**
   * Lê apenas a versão lógica de um save bruto. Entradas inválidas devolvem
   * `undefined`; a validação completa continua em `parseSave`.
   */
  private readSaveVersion(raw: string): unknown {
    try {
      const value = JSON.parse(raw) as unknown;
      return typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)['version']
        : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Regrava um save antigo (v1/v2) como v3 assim que ele é lido.
   *
   * `parseSave` já migra v1→v2→v3 em memória e devolve `SAVE_VERSION` (3),
   * completando `backpack`/`raidWasActive`; aqui só o bruto antigo é
   * substituído pelo v3 serializado. A chave física é a mesma; só a versão
   * lógica muda. Falhas de escrita são ignoradas porque o próximo autosave
   * tenta novamente.
   */
  private persistMigrationIfNeeded(raw: string, save: SaveData): void {
    if (!this.storage) {
      return;
    }

    if (this.readSaveVersion(raw) === SAVE_VERSION) {
      return;
    }

    try {
      this.storage.setItem(this.keys.main, serializeSave(save));
    } catch {
      // melhor manter o save antigo válido do que perder a sessão por uma falha
      // transitória de escrita; a próxima gravação normal persiste v3.
    }
  }

  private writePending(): boolean {
    const save = this.pending;
    this.pending = null;

    if (!save || !this.storage) {
      return false;
    }

    const payload: SaveData = {
      ...save,
      version: SAVE_VERSION,
      savedAt: this.now().toISOString(),
    };
    const serialized = serializeSave(payload);

    try {
      const current = this.storage.getItem(this.keys.main);
      if (current !== null && parseSave(current).ok) {
        this.storage.setItem(this.keys.backup, current);
      }
      this.storage.setItem(this.keys.main, serialized);
      return true;
    } catch {
      this.toast('error', 'Falha ao gravar o save.');
      return false;
    }
  }

  private moveToCorrupt(raw: string): void {
    if (!this.storage) {
      return;
    }

    try {
      this.storage.setItem(this.keys.corrupt, raw);
      this.storage.removeItem(this.keys.main);
    } catch {
      // Sem storage gravável não há recuperação possível; defaults seguem.
    }
  }

  private toast(tone: ToastPayload['tone'], message: string): void {
    this.bus.emit('ui:toast', { tone, message });
  }
}
