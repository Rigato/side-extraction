import { describe, expect, it } from 'vitest';
import {
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  parseAudioSettings,
  serializeAudioSettings,
} from '../src/shared/audio';
import {
  AIM_SENSITIVITY_MAX,
  AIM_SENSITIVITY_MIN,
  DEFAULT_GAME_PREFERENCES,
  GAMEPAD_DEADZONE_MAX,
  GAMEPAD_DEADZONE_MIN,
  SETTINGS_STORAGE_KEY,
  SettingsStore,
  normalizeAudioSettings,
  normalizePreferences,
  parseSettings,
  serializeSettings,
  type SettingsStoragePort,
} from '../src/shared/settings';

class MemoryStorage implements SettingsStoragePort {
  readonly values = new Map<string, string>();
  writes: string[] = [];

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.writes.push(key);
    this.values.set(key, value);
  }
}

describe('settings — defaults, clamp, parse e serialize', () => {
  it('expõe defaults documentados', () => {
    expect(DEFAULT_GAME_PREFERENCES).toEqual({
      deadzone: 0.18,
      aimSensitivity: 1,
      promptMode: 'auto',
    });
    expect(GAMEPAD_DEADZONE_MIN).toBe(0.05);
    expect(GAMEPAD_DEADZONE_MAX).toBe(0.4);
    expect(AIM_SENSITIVITY_MIN).toBe(0.3);
    expect(AIM_SENSITIVITY_MAX).toBe(2);
  });

  it('parse defensivo de entradas inválidas cai nos defaults', () => {
    for (const raw of [
      null,
      undefined,
      '',
      'not-json',
      '[]',
      'null',
      '42',
      '"text"',
    ]) {
      expect(parseSettings(raw as string | null | undefined)).toEqual(
        DEFAULT_GAME_PREFERENCES,
      );
    }
  });

  it('clampa deadzone (0.05–0.40), sensibilidade (0.30–2.00) e normaliza promptMode', () => {
    expect(
      parseSettings(
        JSON.stringify({
          v: 1,
          deadzone: -5,
          aimSensitivity: 99,
          promptMode: 'gamepad',
        }),
      ),
    ).toEqual({
      deadzone: GAMEPAD_DEADZONE_MIN,
      aimSensitivity: AIM_SENSITIVITY_MAX,
      promptMode: 'gamepad',
    });

    expect(
      parseSettings(
        JSON.stringify({
          v: 1,
          deadzone: 5,
          aimSensitivity: -1,
          promptMode: 'invalido',
        }),
      ),
    ).toEqual({
      deadzone: GAMEPAD_DEADZONE_MAX,
      aimSensitivity: AIM_SENSITIVITY_MIN,
      promptMode: 'auto',
    });

    expect(
      normalizePreferences({
        v: 1,
        deadzone: Number.NaN,
        aimSensitivity: Number.POSITIVE_INFINITY,
        promptMode: 'keyboard',
      }),
    ).toEqual({
      deadzone: 0.18,
      aimSensitivity: 1,
      promptMode: 'keyboard',
    });
  });

  it('migra formato legado/aninhado e ignora chaves de áudio', () => {
    expect(
      parseSettings(
        JSON.stringify({
          deadzone: 0.25,
          gamepad: { sensitivity: 1.5, promptMode: 'gamepad' },
          muted: true,
          sfx: 0.1,
        }),
      ),
    ).toEqual({
      deadzone: 0.25,
      aimSensitivity: 1.5,
      promptMode: 'gamepad',
    });

    expect(
      parseSettings(
        JSON.stringify({
          v: 99,
          deadzone: 0.3,
          aimSensitivity: 0.8,
          promptMode: 'keyboard',
        }),
      ),
    ).toEqual({
      deadzone: 0.3,
      aimSensitivity: 0.8,
      promptMode: 'keyboard',
    });
  });

  it('serialize é versionado, clampa e faz roundtrip', () => {
    const stored = serializeSettings({
      deadzone: 2,
      aimSensitivity: 0.01,
      promptMode: 'gamepad',
    });
    const parsedJson = JSON.parse(stored) as Record<string, unknown>;
    expect(parsedJson).toEqual({
      v: 1,
      deadzone: 0.4,
      aimSensitivity: 0.3,
      promptMode: 'gamepad',
    });
    expect(stored).not.toContain('sfx');
    expect(stored).not.toContain('muted');
    expect(parseSettings(stored)).toEqual({
      deadzone: 0.4,
      aimSensitivity: 0.3,
      promptMode: 'gamepad',
    });

    const prefs = {
      deadzone: 0.27,
      aimSensitivity: 1.35,
      promptMode: 'keyboard' as const,
    };
    expect(parseSettings(serializeSettings(prefs))).toEqual(prefs);
  });

  it('normalizeAudioSettings clampa e aplica defaults individuais', () => {
    expect(normalizeAudioSettings({ muted: true, sfx: 2, ambience: -1 })).toEqual(
      { muted: true, sfx: 1, ambience: 0 },
    );
    expect(normalizeAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(
      normalizeAudioSettings({
        muted: false,
        sfx: Number.NaN,
        ambience: 0.4,
      }),
    ).toEqual({ muted: false, sfx: 0.8, ambience: 0.4 });
  });
});

describe('SettingsStore — persistência e sincronização com áudio', () => {
  it('persiste preferências em side-extraction:settings:v1 e recarrega', () => {
    const storage = new MemoryStorage();
    const store = new SettingsStore({ storage });
    expect(store.getSnapshot()).toMatchObject({
      ...DEFAULT_GAME_PREFERENCES,
      audio: DEFAULT_AUDIO_SETTINGS,
    });

    const notifications: number[] = [];
    const unsubscribe = store.subscribe(() => notifications.push(1));

    store.setDeadzone(0.25);
    store.setAimSensitivity(1.5);
    store.setPromptMode('gamepad');

    expect(notifications).toHaveLength(3);
    expect(storage.values.has(SETTINGS_STORAGE_KEY)).toBe(true);
    expect(parseSettings(storage.getItem(SETTINGS_STORAGE_KEY))).toEqual({
      deadzone: 0.25,
      aimSensitivity: 1.5,
      promptMode: 'gamepad',
    });

    const reloaded = new SettingsStore({ storage });
    expect(reloaded.getPreferences()).toEqual({
      deadzone: 0.25,
      aimSensitivity: 1.5,
      promptMode: 'gamepad',
    });

    store.setDeadzone(99);
    expect(store.getPreferences().deadzone).toBe(GAMEPAD_DEADZONE_MAX);
    store.resetPreferences();
    expect(store.getPreferences()).toEqual(DEFAULT_GAME_PREFERENCES);
    unsubscribe();
  });

  it('não quebra com storage nulo ou que lança erro', () => {
    const noStorage = new SettingsStore({ storage: null });
    noStorage.setPromptMode('keyboard');
    expect(noStorage.getPreferences().promptMode).toBe('keyboard');

    const broken: SettingsStoragePort = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const store = new SettingsStore({ storage: broken });
    expect(store.getPreferences()).toEqual(DEFAULT_GAME_PREFERENCES);
    expect(() => store.setDeadzone(0.3)).not.toThrow();
    expect(store.getPreferences().deadzone).toBe(0.3);
  });

  it('sincroniza áudio: lê audio:v1, espelha audio:state e NUNCA grava audio:v1', () => {
    const storage = new MemoryStorage();
    const initialAudio = { muted: true, sfx: 0.25, ambience: 0.5 };
    storage.values.set(
      AUDIO_STORAGE_KEY,
      serializeAudioSettings(initialAudio),
    );

    const store = new SettingsStore({ storage });
    expect(store.getAudio()).toEqual(initialAudio);
    expect(store.getSnapshot().audio).toEqual(initialAudio);

    // Update de preferências só grava settings:v1 (não toca audio:v1).
    store.setDeadzone(0.3);
    expect(storage.writes).toEqual([SETTINGS_STORAGE_KEY]);
    expect(parseAudioSettings(storage.getItem(AUDIO_STORAGE_KEY))).toEqual(
      initialAudio,
    );

    // Espelhar audio:state não grava áudio em settings:v1 nem audio:v1.
    const writesBefore = storage.writes.length;
    store.applyAudioState({ muted: false, sfx: 2, ambience: -1 });
    expect(store.getAudio()).toEqual({ muted: false, sfx: 1, ambience: 0 });
    expect(store.getSnapshot().audio).toEqual({
      muted: false,
      sfx: 1,
      ambience: 0,
    });
    expect(storage.writes).toHaveLength(writesBefore);
    expect(parseAudioSettings(storage.getItem(AUDIO_STORAGE_KEY))).toEqual(
      initialAudio,
    );
    expect(parseSettings(storage.getItem(SETTINGS_STORAGE_KEY))).toEqual({
      deadzone: 0.3,
      aimSensitivity: 1,
      promptMode: 'auto',
    });

    // Preferências não apagam o áudio espelhado.
    store.setPromptMode('gamepad');
    expect(store.getSnapshot().audio).toEqual({
      muted: false,
      sfx: 1,
      ambience: 0,
    });
    expect(parseAudioSettings(storage.getItem(AUDIO_STORAGE_KEY))).toEqual(
      initialAudio,
    );
  });

  it('áudio ausente/corrompido em audio:v1 cai nos defaults', () => {
    const storage = new MemoryStorage();
    storage.values.set(AUDIO_STORAGE_KEY, '{corrompido');
    const store = new SettingsStore({ storage });
    expect(store.getAudio()).toEqual(DEFAULT_AUDIO_SETTINGS);

    const custom = new SettingsStore({
      storage: null,
      initialAudio: { muted: true, sfx: 0.3, ambience: 0.4 },
    });
    expect(custom.getAudio()).toEqual({ muted: true, sfx: 0.3, ambience: 0.4 });
  });
});
