/**
 * WP3.4 — Configurações persistentes do jogo (preferências + áudio).
 *
 * Contrato de persistência (duas chaves versionadas, sem fontes divergentes):
 * - `side-extraction:settings:v1` (este módulo): preferências de input/UI
 *   (`deadzone`, `aimSensitivity`, `promptMode`) e, desde o WP4.2, o campo
 *   aditivo `ambientVisibility` (0..100, padrão 40, GLOBAL — não vive nos
 *   slots de save). O store é dono da escrita dessa chave; saves antigos sem
 *   o campo são lidos em modo tolerante.
 * - `side-extraction:audio:v1` (`src/shared/audio.ts` + `AudioSystem`): FONTE
 *   ÚNICA de volumes `sfx`/`ambience` e `muted`. O `AudioSystem` escreve e
 *   publica `audio:state`; este store apenas ESPELHA o áudio em memória
 *   (`applyAudioState`) para consumidores do React e lê a chave na
 *   inicialização para já nascer sincronizado. Nenhum método daqui grava
 *   `audio:v1`.
 *
 * Toda função de parse/clamp/serialize é pura e defensiva; o `localStorage`
 * é acessado por uma porta injetável (default `localStorage` quando existe,
 * `null` em Node/SSR sem quebrar).
 */
import {
  AMBIENT_VISIBILITY_DEFAULT,
  AMBIENT_VISIBILITY_MAX,
  AMBIENT_VISIBILITY_MIN,
  clampAmbientVisibility,
} from './ambientLightingMath';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  clamp01,
  parseAudioSettings,
  serializeAudioSettings,
  type AudioChannelSettings,
} from './audio';
import {
  AIM_SENSITIVITY_DEFAULT,
  AIM_SENSITIVITY_MAX,
  AIM_SENSITIVITY_MIN,
  DEFAULT_GAME_PREFERENCES,
  GAMEPAD_DEADZONE_DEFAULT,
  GAMEPAD_DEADZONE_MAX,
  GAMEPAD_DEADZONE_MIN,
  clampAimSensitivity,
  clampDeadzone,
  normalizePromptMode,
  type GamePreferences,
  type SettingsSnapshot,
} from './gamepadMath';

export type { SettingsSnapshot };

export const SETTINGS_STORAGE_KEY = 'side-extraction:settings:v1';
export const SETTINGS_SCHEMA_VERSION = 1;

export {
  AMBIENT_VISIBILITY_DEFAULT,
  AMBIENT_VISIBILITY_MAX,
  AMBIENT_VISIBILITY_MIN,
  clampAmbientVisibility,
};
export {
  AIM_SENSITIVITY_DEFAULT,
  AIM_SENSITIVITY_MAX,
  AIM_SENSITIVITY_MIN,
  DEFAULT_GAME_PREFERENCES,
  GAMEPAD_DEADZONE_DEFAULT,
  GAMEPAD_DEADZONE_MAX,
  GAMEPAD_DEADZONE_MIN,
};

/**
 * Preferências materializadas pelo store: `ambientVisibility` é SEMPRE um
 * número válido aqui (a interface `GamePreferences` mantém o campo opcional
 * para não quebrar consumidores legados que só leem input/UI).
 */
export type StoredGamePreferences = GamePreferences & {
  readonly ambientVisibility: number;
};

/** Defaults canônicos do store (inclui o padrão 40 do WP4.2). */
export const DEFAULT_SETTINGS: StoredGamePreferences = {
  ...DEFAULT_GAME_PREFERENCES,
  ambientVisibility: AMBIENT_VISIBILITY_DEFAULT,
};

export interface SettingsStoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SettingsListener = () => void;

function defaultStorage(): SettingsStoragePort | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Parse / serialize / migração                                                */
/* -------------------------------------------------------------------------- */

/**
 * Normaliza um objeto vindo de JSON (ou de uma migração) para preferências
 * válidas. Campos inválidos caem no default individual; números são clampados
 * nas faixas documentadas.
 */
export function normalizePreferences(value: unknown): StoredGamePreferences {
  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SETTINGS;
  }

  const record = value as Record<string, unknown>;
  // Migração defensiva: formatos antigos podiam aninhar em `gamepad`.
  const nested =
    typeof record['gamepad'] === 'object' && record['gamepad'] !== null
      ? (record['gamepad'] as Record<string, unknown>)
      : null;

  const rawDeadzone = record['deadzone'] ?? nested?.['deadzone'];
  const rawSensitivity =
    record['aimSensitivity'] ??
    nested?.['aimSensitivity'] ??
    nested?.['sensitivity'];
  const rawPromptMode = record['promptMode'] ?? nested?.['promptMode'];
  // WP4.2: campo aditivo — saves v1 antigos (sem ele) caem no padrão 40.
  const rawAmbient = record['ambientVisibility'] ?? nested?.['ambientVisibility'];

  return {
    deadzone:
      typeof rawDeadzone === 'number' && Number.isFinite(rawDeadzone)
        ? clampDeadzone(rawDeadzone)
        : DEFAULT_SETTINGS.deadzone,
    aimSensitivity:
      typeof rawSensitivity === 'number' && Number.isFinite(rawSensitivity)
        ? clampAimSensitivity(rawSensitivity)
        : DEFAULT_SETTINGS.aimSensitivity,
    promptMode: normalizePromptMode(rawPromptMode),
    ambientVisibility: clampAmbientVisibility(rawAmbient),
  };
}

/**
 * Serializa no formato versionado
 * `{ v: 1, deadzone, aimSensitivity, promptMode, ambientVisibility }`.
 */
export function serializeSettings(preferences: GamePreferences): string {
  const safe = normalizePreferences(preferences);
  return JSON.stringify({
    v: SETTINGS_SCHEMA_VERSION,
    deadzone: safe.deadzone,
    aimSensitivity: safe.aimSensitivity,
    promptMode: safe.promptMode,
    ambientVisibility: safe.ambientVisibility,
  });
}

/**
 * Lê preferências de forma defensiva. JSON inválido, vazio ou não-objeto cai
 * nos defaults; chaves extras (inclusive áudio legado) são ignoradas — áudio
 * nunca é persistido aqui.
 */
export function parseSettings(
  raw: string | null | undefined,
): StoredGamePreferences {
  if (typeof raw !== 'string' || raw.length === 0) {
    return DEFAULT_SETTINGS;
  }

  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return DEFAULT_SETTINGS;
  }

  if (typeof value !== 'object' || value === null) {
    return DEFAULT_SETTINGS;
  }

  const record = value as Record<string, unknown>;
  const version = record['v'];
  // v1 é o formato atual; ausência de versão ou versões desconhecidas são
  // lidas em modo tolerante (migração de rascunhos/legado).
  if (version !== undefined && version !== SETTINGS_SCHEMA_VERSION) {
    return normalizePreferences(record);
  }

  return normalizePreferences(record);
}

/** Cópia defensiva de áudio (mesma regra de clamp do módulo `audio.ts`). */
export function normalizeAudioSettings(
  audio: Partial<AudioChannelSettings> | null | undefined,
): AudioChannelSettings {
  if (!audio || typeof audio !== 'object') {
    return DEFAULT_AUDIO_SETTINGS;
  }
  return {
    muted: audio.muted === true,
    sfx:
      typeof audio.sfx === 'number' && Number.isFinite(audio.sfx)
        ? clamp01(audio.sfx)
        : DEFAULT_AUDIO_SETTINGS.sfx,
    ambience:
      typeof audio.ambience === 'number' && Number.isFinite(audio.ambience)
        ? clamp01(audio.ambience)
        : DEFAULT_AUDIO_SETTINGS.ambience,
  };
}

function audioEqual(a: AudioChannelSettings, b: AudioChannelSettings): boolean {
  return a.muted === b.muted && a.sfx === b.sfx && a.ambience === b.ambience;
}

function prefsEqual(
  a: StoredGamePreferences,
  b: StoredGamePreferences,
): boolean {
  return (
    a.deadzone === b.deadzone &&
    a.aimSensitivity === b.aimSensitivity &&
    a.promptMode === b.promptMode &&
    a.ambientVisibility === b.ambientVisibility
  );
}

/* -------------------------------------------------------------------------- */
/* Store observável (React `useSyncExternalStore`)                             */
/* -------------------------------------------------------------------------- */

export interface SettingsStoreOptions {
  /** Default: `localStorage` quando existe; `null` desliga persistência. */
  readonly storage?: SettingsStoragePort | null;
  /** Permite injetar um estado de áudio inicial (preview/testes). */
  readonly initialAudio?: Partial<AudioChannelSettings> | null;
}

/**
 * Store de configurações com snapshot imutável para `useSyncExternalStore`.
 *
 * - Preferências: persistidas em `SETTINGS_STORAGE_KEY` a cada update.
 * - Áudio: espelho de `audio:state` via `applyAudioState`; a persistência é
 *   exclusivamente do `AudioSystem` em `AUDIO_STORAGE_KEY`.
 */
export class SettingsStore {
  private readonly storage: SettingsStoragePort | null;
  private preferences: StoredGamePreferences;
  private audio: AudioChannelSettings;
  private snapshot: SettingsSnapshot;
  private readonly listeners = new Set<SettingsListener>();

  constructor(options: SettingsStoreOptions = {}) {
    this.storage =
      options.storage === undefined ? defaultStorage() : options.storage;

    let storedPreferences = DEFAULT_SETTINGS;
    let storedAudio = DEFAULT_AUDIO_SETTINGS;
    try {
      storedPreferences = parseSettings(
        this.storage ? this.storage.getItem(SETTINGS_STORAGE_KEY) : null,
      );
      storedAudio = parseAudioSettings(
        this.storage ? this.storage.getItem(AUDIO_STORAGE_KEY) : null,
      );
    } catch {
      storedPreferences = DEFAULT_SETTINGS;
      storedAudio = DEFAULT_AUDIO_SETTINGS;
    }

    this.preferences = storedPreferences;
    this.audio = normalizeAudioSettings(options.initialAudio ?? storedAudio);
    this.snapshot = this.composeSnapshot();
  }

  subscribe = (listener: SettingsListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot(): SettingsSnapshot {
    return this.snapshot;
  }

  getPreferences(): StoredGamePreferences {
    return this.preferences;
  }

  getAudio(): AudioChannelSettings {
    return this.audio;
  }

  /** Aplica um patch de preferências com clamp, persiste e notifica. */
  updatePreferences(
    patch: Partial<StoredGamePreferences>,
  ): StoredGamePreferences {
    const next: StoredGamePreferences = {
      deadzone:
        patch.deadzone === undefined
          ? this.preferences.deadzone
          : clampDeadzone(patch.deadzone),
      aimSensitivity:
        patch.aimSensitivity === undefined
          ? this.preferences.aimSensitivity
          : clampAimSensitivity(patch.aimSensitivity),
      promptMode:
        patch.promptMode === undefined
          ? this.preferences.promptMode
          : normalizePromptMode(patch.promptMode),
      ambientVisibility:
        patch.ambientVisibility === undefined
          ? this.preferences.ambientVisibility
          : clampAmbientVisibility(patch.ambientVisibility),
    };

    if (prefsEqual(next, this.preferences)) {
      return this.preferences;
    }

    this.preferences = next;
    this.snapshot = this.composeSnapshot();
    this.persistPreferences(next);
    this.notify();
    return next;
  }

  setDeadzone(value: number): StoredGamePreferences {
    return this.updatePreferences({ deadzone: value });
  }

  setAimSensitivity(value: number): StoredGamePreferences {
    return this.updatePreferences({ aimSensitivity: value });
  }

  setPromptMode(value: unknown): StoredGamePreferences {
    return this.updatePreferences({ promptMode: normalizePromptMode(value) });
  }

  /** WP4.2: brilho/penumbra ambiente (0..100, clamp, persistência imediata). */
  setAmbientVisibility(value: number): StoredGamePreferences {
    return this.updatePreferences({ ambientVisibility: value });
  }

  /** Restaura preferências padrão (não toca no áudio/`audio:v1`). */
  resetPreferences(): StoredGamePreferences {
    return this.updatePreferences(DEFAULT_SETTINGS);
  }

  /**
   * Espelha `audio:state` vindo do mixer. NÃO persiste nada: a escrita de
   * `audio:v1` é responsabilidade exclusiva do `AudioSystem`.
   */
  applyAudioState(audio: AudioChannelSettings): void {
    const next = normalizeAudioSettings(audio);
    if (audioEqual(next, this.audio)) {
      return;
    }
    this.audio = next;
    this.snapshot = this.composeSnapshot();
    this.notify();
  }

  private composeSnapshot(): SettingsSnapshot {
    return {
      deadzone: this.preferences.deadzone,
      aimSensitivity: this.preferences.aimSensitivity,
      promptMode: this.preferences.promptMode,
      ambientVisibility: this.preferences.ambientVisibility,
      audio: this.audio,
    };
  }

  private persistPreferences(preferences: StoredGamePreferences): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(
        SETTINGS_STORAGE_KEY,
        serializeSettings(preferences),
      );
    } catch {
      // Storage cheio/bloqueado: preferências continuam em memória.
    }
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** Store global do jogo/UI (mesma instância para Phaser e React). */
export const settingsStore = new SettingsStore();

/** Serializa áudio pelo helper canônico (conveniência para testes/migração). */
export function serializeAudioMirror(audio: AudioChannelSettings): string {
  return serializeAudioSettings(normalizeAudioSettings(audio));
}
