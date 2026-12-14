/**
 * WP3.4 — runtime de Gamepad (Web Gamepad API) por polling.
 *
 * Não depende de eventos `gamepadconnected`/`gamepaddisconnected`: cada cena
 * chama `update(delta)` no início do seu loop (inclusive com o jogo pausado
 * por overlay/configurações), o que também funciona em iframes/portáteis onde
 * eventos chegam tarde. Sem `navigator.getGamepads` (Node/jsdom/browser sem
 * API) ou sem controles conectados, o sistema é um no-op seguro: snapshot
 * neutro, nenhum comando, teclado/mouse idênticos.
 *
 * Responsabilidades:
 * - ler o primeiro gamepad conectado e produzir `GamepadSnapshot` normalizado
 *   (deadzone/sensibilidade vêm do `settingsStore` a cada frame);
 * - manter a mira suave 360° do stick direito (`GamepadAimState`);
 * - rastrear `lastInputKind` (`keyboard` | `gamepad`) e publicar `input:state`
 *   retido no GameBus para prompts dinâmicos/painel de configurações;
 * - emitir `ui:nav` (D-pad/LB-RB/A-B) SÓ quando há overlay/modal aberto, para
 *   a UI navegar menus sem interferir no gameplay.
 */
import {
  NEUTRAL_GAMEPAD_SNAPSHOT,
  AIM_SENSITIVITY_DEFAULT,
  GAMEPAD_DEADZONE_DEFAULT,
  buildInputUiState,
  readGamepadSnapshot,
  snapshotActionDown,
  snapshotHasActivity,
  snapshotHasNewPress,
  stepAimState,
  wrapAngleDeg,
  INITIAL_GAMEPAD_AIM_STATE,
  type GamePreferences,
  type GamepadAimState,
  type GamepadButtonAction,
  type GamepadLike,
  type GamepadNavAction,
  type GamepadSnapshot,
  type InputKind,
} from '../../shared/gamepadMath';
import { gameBus, type GameBus } from '../../shared/gameBus';
import { settingsStore } from '../../shared/settings';

/** Porta mínima consumida pelos sistemas de gameplay (mira, movimento...). */
export interface GamepadInputReader {
  getSnapshot(): GamepadSnapshot;
  isDown(action: GamepadButtonAction): boolean;
  wasPressed(action: GamepadButtonAction): boolean;
  getAimState(): GamepadAimState;
  usesGamepadAim(): boolean;
  alignAimAngle(angleDeg: number): void;
}

export interface GamepadDomTarget {
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean,
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: EventListenerOptions | boolean,
  ): void;
}

export interface GamepadSystemOptions {
  readonly bus?: GameBus;
  /** Default: `settingsStore.getPreferences()` (mesma instância da UI). */
  readonly getPreferences?: () => GamePreferences;
  /** Default: `navigator.getGamepads`; `null`/ausente = sem API. */
  readonly getGamepads?: () =>
    | ArrayLike<GamepadLike | null | undefined>
    | null
    | undefined;
  /** Default: `window` (para detectar teclado/mouse); `null` desliga. */
  readonly domTarget?: GamepadDomTarget | null;
  readonly now?: () => number;
}

const UI_PUBLISH_INTERVAL_MS = 100;
const KEYBOARD_EVENTS = ['keydown', 'pointerdown', 'mousedown'] as const;

function defaultGetGamepads():
  | ArrayLike<GamepadLike | null | undefined>
  | null
  | undefined {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const nav = navigator as unknown as {
    getGamepads?: () => ArrayLike<Gamepad | null> | null;
  };
  if (typeof nav.getGamepads !== 'function') {
    return null;
  }
  try {
    return nav.getGamepads() as unknown as ArrayLike<
      GamepadLike | null | undefined
    > | null;
  } catch {
    return null;
  }
}

function defaultDomTarget(): GamepadDomTarget | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const candidate = window as unknown as Partial<GamepadDomTarget>;
  return typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function'
    ? (candidate as GamepadDomTarget)
    : null;
}

function safePreferences(
  getPreferences: () => GamePreferences,
): GamePreferences {
  try {
    const prefs = getPreferences();
    return {
      deadzone:
        typeof prefs?.deadzone === 'number' && Number.isFinite(prefs.deadzone)
          ? prefs.deadzone
          : GAMEPAD_DEADZONE_DEFAULT,
      aimSensitivity:
        typeof prefs?.aimSensitivity === 'number' &&
        Number.isFinite(prefs.aimSensitivity)
          ? prefs.aimSensitivity
          : AIM_SENSITIVITY_DEFAULT,
      promptMode: prefs?.promptMode ?? 'auto',
    };
  } catch {
    return {
      deadzone: GAMEPAD_DEADZONE_DEFAULT,
      aimSensitivity: AIM_SENSITIVITY_DEFAULT,
      promptMode: 'auto',
    };
  }
}

export class GamepadSystem implements GamepadInputReader {
  private readonly bus: GameBus;
  private readonly getPreferences: () => GamePreferences;
  private readonly getGamepads: GamepadSystemOptions['getGamepads'];
  private readonly domTarget: GamepadDomTarget | null;
  private readonly now: () => number;
  private readonly onKeyboardInput = (): void => {
    this.noteKeyboardInput();
  };

  private snapshot: GamepadSnapshot = NEUTRAL_GAMEPAD_SNAPSHOT;
  private previous: GamepadSnapshot = NEUTRAL_GAMEPAD_SNAPSHOT;
  private aimState: GamepadAimState = INITIAL_GAMEPAD_AIM_STATE;
  private lastInputKind: InputKind = 'keyboard';
  private hadActivity = false;
  private destroyed = false;

  private lastPublishedKey = '0||xbox|keyboard|';
  private lastPublishedAt = -Infinity;
  private lastPublishedState = buildInputUiState(
    NEUTRAL_GAMEPAD_SNAPSHOT,
    'keyboard',
  );

  constructor(options: GamepadSystemOptions = {}) {
    this.bus = options.bus ?? gameBus;
    this.getPreferences =
      options.getPreferences ?? (() => settingsStore.getPreferences());
    this.getGamepads = options.getGamepads ?? defaultGetGamepads;
    this.domTarget =
      options.domTarget === undefined ? defaultDomTarget() : options.domTarget;
    this.now =
      options.now ??
      ((): number =>
        typeof performance !== 'undefined' ? performance.now() : Date.now());

    if (this.domTarget) {
      for (const type of KEYBOARD_EVENTS) {
        this.domTarget.addEventListener(type, this.onKeyboardInput, {
          passive: true,
          capture: true,
        });
      }
    }
  }

  /** Lê o gamepad e avança mira/`lastInputKind`/eventos. Chamar 1×/frame. */
  update(deltaMs = 16): GamepadSnapshot {
    if (this.destroyed) {
      return this.snapshot;
    }

    const prefs = safePreferences(this.getPreferences);
    let pad: GamepadLike | null = null;
    try {
      const list = this.getGamepads?.();
      if (list) {
        for (let index = 0; index < list.length; index += 1) {
          const candidate = list[index];
          if (candidate && candidate.connected !== false) {
            pad = candidate;
            break;
          }
        }
      }
    } catch {
      pad = null;
    }

    const next = readGamepadSnapshot(pad, {
      deadzone: prefs.deadzone,
    });
    this.previous = this.snapshot;
    this.snapshot = next;

    const activity = snapshotHasActivity(next);
    const newPress = snapshotHasNewPress(this.previous, next);
    if (
      next.connected &&
      (newPress || (activity && !this.hadActivity))
    ) {
      this.setLastInputKind('gamepad', false);
    }
    this.hadActivity = activity;

    if (next.connected) {
      this.aimState = stepAimState(
        this.aimState,
        { x: next.aimX, y: next.aimY },
        prefs.aimSensitivity,
        Number.isFinite(deltaMs) ? deltaMs : 16,
      );
      this.publishIfNeeded();
      this.emitMenuNavigation();
    } else {
      this.publishIfNeeded();
    }

    return next;
  }

  getSnapshot(): GamepadSnapshot {
    return this.snapshot;
  }

  getAimState(): GamepadAimState {
    return this.aimState;
  }

  isConnected(): boolean {
    return this.snapshot.connected;
  }

  getLastInputKind(): InputKind {
    return this.lastInputKind;
  }

  /** `true` enquanto o último input veio do controle conectado. */
  usesGamepadAim(): boolean {
    return this.snapshot.connected && this.lastInputKind === 'gamepad';
  }

  isDown(action: GamepadButtonAction): boolean {
    return this.snapshot.connected && snapshotActionDown(this.snapshot, action);
  }

  wasPressed(action: GamepadButtonAction): boolean {
    return (
      this.snapshot.connected &&
      snapshotActionDown(this.snapshot, action) &&
      !snapshotActionDown(this.previous, action)
    );
  }

  /** Alinha a mira do controle ao ângulo atual do operador (troca mouse↔pad). */
  alignAimAngle(angleDeg: number): void {
    if (!Number.isFinite(angleDeg)) {
      return;
    }
    this.aimState = {
      ...this.aimState,
      angleDeg: wrapAngleDeg(angleDeg),
    };
  }

  noteInput(kind: InputKind): void {
    this.setLastInputKind(kind, true);
  }

  noteKeyboardInput(): void {
    this.setLastInputKind('keyboard', true);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    if (this.domTarget) {
      for (const type of KEYBOARD_EVENTS) {
        this.domTarget.removeEventListener(type, this.onKeyboardInput, {
          capture: true,
        });
      }
    }
  }

  private setLastInputKind(kind: InputKind, publishNow: boolean): void {
    if (this.lastInputKind === kind) {
      return;
    }
    this.lastInputKind = kind;
    if (publishNow) {
      this.publishNow();
    }
  }

  private publishIfNeeded(): void {
    const current = buildInputUiState(this.snapshot, this.lastInputKind);
    const key = [
      current.connected ? '1' : '0',
      current.id ?? '',
      current.preset,
      current.lastInputKind,
      current.activeButtons.join(','),
    ].join('|');

    if (key !== this.lastPublishedKey) {
      this.publish(current, key);
      return;
    }

    if (
      current.connected &&
      this.now() - this.lastPublishedAt >= UI_PUBLISH_INTERVAL_MS
    ) {
      const prev = this.lastPublishedState;
      if (
        prev.moveX !== current.moveX ||
        prev.moveY !== current.moveY ||
        prev.aimX !== current.aimX ||
        prev.aimY !== current.aimY
      ) {
        this.publish(current, key);
      }
    }
  }

  private publishNow(): void {
    const current = buildInputUiState(this.snapshot, this.lastInputKind);
    const key = [
      current.connected ? '1' : '0',
      current.id ?? '',
      current.preset,
      current.lastInputKind,
      current.activeButtons.join(','),
    ].join('|');
    this.publish(current, key);
  }

  private publish(
    state: ReturnType<typeof buildInputUiState>,
    key: string,
  ): void {
    this.lastPublishedState = state;
    this.lastPublishedKey = key;
    this.lastPublishedAt = this.now();
    this.bus.publishInputState(state);
  }

  private isMenuContext(): boolean {
    if (
      this.bus.getSettingsOpen() ||
      this.bus.getSkillTreeOpen() ||
      this.bus.getUiMode() !== 'game'
    ) {
      return true;
    }
    const arena = this.bus.getArenaState();
    return (
      arena.active &&
      (arena.phase === 'perk' ||
        arena.phase === 'choice' ||
        arena.phase === 'ended')
    );
  }

  private emitMenuNavigation(): void {
    if (!this.isMenuContext()) {
      return;
    }

    const edges: ReadonlyArray<readonly [GamepadButtonAction, GamepadNavAction]> =
      [
        ['up', 'up'],
        ['down', 'down'],
        ['left', 'left'],
        ['right', 'right'],
        ['menuPrev', 'prev'],
        ['menuNext', 'next'],
        ['confirm', 'confirm'],
        ['cancel', 'cancel'],
      ];

    for (const [button, nav] of edges) {
      const nowDown = snapshotActionDown(this.snapshot, button);
      const wasDown = snapshotActionDown(this.previous, button);
      if (nowDown && !wasDown) {
        this.bus.emit('ui:nav', { action: nav });
      }
    }
  }
}
