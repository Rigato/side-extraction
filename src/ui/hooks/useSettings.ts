/**
 * WP3.4 — hooks React para configurações, input dinâmico e áudio.
 *
 * A UI nunca importa o `GamepadSystem`/Phaser: lê o estado retido no GameBus
 * (`ui:settings`, `input:state`, `audio:state`) e o `settingsStore` puro.
 */
import { useSyncExternalStore } from 'react';
import type { AudioChannelSettings } from '../../shared/audio';
import {
  promptLabel,
  resolvePromptKind,
  transformPrompt,
  type GamepadPreset,
  type InputKind,
  type InputUiState,
  type PromptAction,
} from '../../shared/gamepadMath';
import { gameBus } from '../../shared/gameBus';
import { settingsStore, type SettingsSnapshot } from '../../shared/settings';

const subscribeSettingsOpen = (onStoreChange: () => void) =>
  gameBus.on('ui:settings', onStoreChange);
const getSettingsOpen = (): boolean => gameBus.getSettingsOpen();

/** Estado de abertura do `SettingsOverlay` retido no GameBus. */
export function useSettingsOpen(): boolean {
  return useSyncExternalStore(
    subscribeSettingsOpen,
    getSettingsOpen,
    getSettingsOpen,
  );
}

export function openSettings(): void {
  gameBus.publishSettingsOpen(true);
}

export function closeSettings(): void {
  gameBus.publishSettingsOpen(false);
}

export function toggleSettings(): void {
  gameBus.publishSettingsOpen(!gameBus.getSettingsOpen());
}

const subscribeSettings = (onStoreChange: () => void) =>
  settingsStore.subscribe(onStoreChange);
const getSettingsSnapshot = (): SettingsSnapshot => settingsStore.getSnapshot();

/** Preferências + espelho de áudio (snapshot imutável do `SettingsStore`). */
export function useSettingsSnapshot(): SettingsSnapshot {
  return useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getSettingsSnapshot,
  );
}

/**
 * WP4.2 — brilho/penumbra ambiente global (0..100, padrão 40).
 * Deriva do mesmo snapshot imutável; mudanças em runtime (inclusive vindas da
 * UI) propagam para todos os overlays montados sem recriar cenas.
 */
export function useAmbientVisibility(): number {
  return useSettingsSnapshot().ambientVisibility;
}

const subscribeInput = (onStoreChange: () => void) =>
  gameBus.on('input:state', onStoreChange);
const getInputState = (): InputUiState => gameBus.getInputState();

/** Último input conhecido + gamepad conectado/botões ativos (retido no bus). */
export function useInputState(): InputUiState {
  return useSyncExternalStore(subscribeInput, getInputState, getInputState);
}

const subscribeAudio = (onStoreChange: () => void) =>
  gameBus.on('audio:state', onStoreChange);
const getAudioState = (): AudioChannelSettings => gameBus.getAudio();

/** Espelho do mixer (`audio:state`) — usado pelo painel de configurações. */
export function useAudioSettings(): AudioChannelSettings {
  return useSyncExternalStore(subscribeAudio, getAudioState, getAudioState);
}

/** Tipo efetivo de prompts após aplicar `promptMode` (auto/teclado/gamepad). */
export function useEffectivePromptKind(): InputKind {
  const settings = useSettingsSnapshot();
  const input = useInputState();
  return resolvePromptKind(settings.promptMode, input.lastInputKind);
}

export interface PromptPresentation {
  readonly kind: InputKind;
  readonly preset: GamepadPreset;
  readonly format: (prompt: string) => string;
  readonly label: (action: PromptAction) => string;
}

/**
 * Prompts dinâmicos para HUD/overlays: devolve `format` para textos existentes
 * (`[E] ...` ↔ `(B) ...`) e `label` para atalhos novos, respeitando o modo de
 * prompts configurado e o último input.
 */
export function usePromptPresentation(): PromptPresentation {
  const settings = useSettingsSnapshot();
  const input = useInputState();
  const kind = resolvePromptKind(settings.promptMode, input.lastInputKind);
  const preset = input.preset;
  return {
    kind,
    preset,
    format: (prompt: string) => transformPrompt(prompt, kind, { preset }),
    label: (action: PromptAction) => promptLabel(action, kind, { preset }),
  };
}
