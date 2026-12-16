/**
 * WP3.4 — matemática pura de Gamepad (Web Gamepad API) e prompts dinâmicos.
 *
 * Nenhum acesso a `navigator`, Phaser, React ou DOM aqui: o runtime
 * (`src/game/systems/GamepadSystem.ts`) faz o polling e os sistemas de
 * gameplay/UI consomem estes helpers puros.
 *
 * Mapeamento padrão W3C (`Gamepad.mapping === 'standard'`), compartilhado por
 * Xbox, PlayStation, Steam Deck e ROG Ally em navegadores modernos:
 *
 *   0 A/Cross · 1 B/Circle · 2 X/Square · 3 Y/Triangle
 *   4 LB/L1 · 5 RB/R1 · 6 LT/L2 · 7 RT/R2
 *   8 Back/Select/Share · 9 Start/Menu/Options
 *   10 L3 · 11 R3 · 12 D-pad ↑ · 13 ↓ · 14 ← · 15 →
 *   eixos 0/1 = stick esquerdo (x, y↓) · eixos 2/3 = stick direito
 *
 * Decisões do contrato:
 * - Stick esquerdo: `moveX` move e `moveY >= 0.5` (para baixo) agacha/desce
 *   plataforma, equivalente a `S`.
 * - Stick direito: mira 360° (absoluta, com suavização exponencial e
 *   sensibilidade configurável 0.3–2.0) + distância de retícula assistida.
 * - RT/R2 atira (held; semi-auto usa a borda de pressão).
 * - LT/L2 **ou** RB/R1 aciona o grappling hook (disparo + reel-in held).
 *   Soltar o gatilho/bumper NÃO solta a corda; soltar é o pulo `A`/Cross,
 *   exatamente como `Espaço` no teclado.
 * - A/Cross pula / solta hook; X/Square recarrega; Y/Triangle troca arma;
 *   B/Circle interage (`E`) ou fecha overlay; LB/L1 usa item rápido
 *   (medkit quando HP < 60% e houver medkit; senão granada; senão medkit);
 *   Start abre inventário; Select abre configurações; D-pad/LB-RB navegam
 *   menus principais quando há overlay/modal aberto.
 */
import { AMBIENT_VISIBILITY_DEFAULT } from './ambientLightingMath';
import type { AudioChannelSettings } from './audio';

export type InputKind = 'keyboard' | 'gamepad';
export type PromptMode = 'auto' | 'keyboard' | 'gamepad';
export type GamepadPreset = 'xbox' | 'playstation';

export type GamepadButtonAction =
  | 'jump'
  | 'sprint'
  | 'fire'
  | 'reload'
  | 'swap'
  | 'interact'
  | 'quickUse'
  | 'grapple'
  | 'menu'
  | 'select'
  | 'menuPrev'
  | 'menuNext'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'cancel';

export type GamepadNavAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'prev'
  | 'next'
  | 'confirm'
  | 'cancel';

export type PromptAction =
  | 'interact'
  | 'jump'
  | 'fire'
  | 'aim'
  | 'reload'
  | 'swap'
  | 'grapple'
  | 'quickUse'
  | 'inventory'
  | 'settings'
  | 'close'
  | 'confirm'
  | 'cancel'
  | 'baseStash'
  | 'baseTalents'
  | 'baseTrader'
  | 'baseRaid'
  | 'baseArena';

/* -------------------------------------------------------------------------- */
/* Índices e constantes                                                        */
/* -------------------------------------------------------------------------- */

export const GAMEPAD_BUTTON_INDEX = {
  jump: 0,
  interact: 1,
  reload: 2,
  swap: 3,
  quickUse: 4,
  bumperRight: 5,
  triggerLeft: 6,
  triggerRight: 7,
  select: 8,
  menu: 9,
  stickLeft: 10,
  stickRight: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

export const GAMEPAD_AXIS_INDEX = {
  moveX: 0,
  moveY: 1,
  aimX: 2,
  aimY: 3,
} as const;

export const GAMEPAD_DEADZONE_MIN = 0.05;
export const GAMEPAD_DEADZONE_MAX = 0.4;
export const GAMEPAD_DEADZONE_DEFAULT = 0.18;
export const AIM_SENSITIVITY_MIN = 0.3;
export const AIM_SENSITIVITY_MAX = 2;
export const AIM_SENSITIVITY_DEFAULT = 1;

export const GAMEPAD_TRIGGER_THRESHOLD = 0.35;
export const GAMEPAD_CROUCH_AXIS_THRESHOLD = 0.5;

/** Distância da retícula assistida (mesma faixa de `reticleDistancePx`). */
export const AIM_DISTANCE_MIN_PX = 120;
export const AIM_DISTANCE_MAX_PX = 420;
export const AIM_DISTANCE_DEFAULT_PX = 260;
/** Base + curso do stick; a sensibilidade multiplica o alcance. */
export const AIM_DISTANCE_BASE_PX = 200;
export const AIM_DISTANCE_PER_STICK_PX = 120;
/** Velocidade angular base (1/s) do acompanhamento suave; × sensibilidade. */
export const AIM_TURN_RESPONSE_PER_SEC = 18;

export const QUICK_HEAL_HP_RATIO = 0.6;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

export function clampDeadzone(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return GAMEPAD_DEADZONE_DEFAULT;
  }
  return clamp(value, GAMEPAD_DEADZONE_MIN, GAMEPAD_DEADZONE_MAX);
}

export function clampAimSensitivity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return AIM_SENSITIVITY_DEFAULT;
  }
  return clamp(value, AIM_SENSITIVITY_MIN, AIM_SENSITIVITY_MAX);
}

/* -------------------------------------------------------------------------- */
/* Deadzone / leitura do Gamepad                                               */
/* -------------------------------------------------------------------------- */

export interface StickVector {
  readonly x: number;
  readonly y: number;
  /** Magnitude normalizada 0..1 após a deadzone radial. */
  readonly magnitude: number;
}

/**
 * Deadzone radial com reescala: abaixo da deadzone = zero; acima, a direção é
 * preservada e a magnitude cresce suavemente de 0 a 1. Isso evita o "degrau"
 * de cortar o vetor sem reescalar e funciona igual nos dois eixos.
 */
export function applyStickDeadzone(
  x: number,
  y: number,
  deadzone: number = GAMEPAD_DEADZONE_DEFAULT,
): StickVector {
  const dz = clampDeadzone(deadzone);
  const safeX = Number.isFinite(x) ? clamp(x, -1, 1) : 0;
  const safeY = Number.isFinite(y) ? clamp(y, -1, 1) : 0;
  const magnitude = Math.hypot(safeX, safeY);
  if (magnitude <= dz || magnitude === 0) {
    return { x: 0, y: 0, magnitude: 0 };
  }

  const scaled = Math.min(1, (magnitude - dz) / (1 - dz));
  return {
    x: (safeX / magnitude) * scaled,
    y: (safeY / magnitude) * scaled,
    magnitude: scaled,
  };
}

export interface GamepadLikeButton {
  readonly pressed?: boolean;
  readonly touched?: boolean;
  readonly value?: number;
}

export interface GamepadLike {
  readonly id?: string;
  readonly index?: number;
  readonly connected?: boolean;
  readonly mapping?: string;
  readonly axes?: readonly (number | undefined)[];
  readonly buttons?: readonly (GamepadLikeButton | null | undefined)[];
}

export interface GamepadReadOptions {
  readonly deadzone?: number;
  readonly preset?: GamepadPreset;
}

export interface GamepadSnapshot {
  readonly connected: boolean;
  readonly id: string;
  readonly mapping: string;
  readonly preset: GamepadPreset;
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly crouch: boolean;
  readonly sprint: boolean;
  readonly jump: boolean;
  readonly fire: boolean;
  readonly fireValue: number;
  readonly reload: boolean;
  readonly swap: boolean;
  readonly interact: boolean;
  readonly quickUse: boolean;
  readonly grapple: boolean;
  readonly menu: boolean;
  readonly select: boolean;
  readonly menuPrev: boolean;
  readonly menuNext: boolean;
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
}

export const NEUTRAL_GAMEPAD_SNAPSHOT: GamepadSnapshot = Object.freeze({
  connected: false,
  id: '',
  mapping: '',
  preset: 'xbox',
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  crouch: false,
  sprint: false,
  jump: false,
  fire: false,
  fireValue: 0,
  reload: false,
  swap: false,
  interact: false,
  quickUse: false,
  grapple: false,
  menu: false,
  select: false,
  menuPrev: false,
  menuNext: false,
  up: false,
  down: false,
  left: false,
  right: false,
});

/** Detecta o layout pelo id do controle; padrão Xbox (glyphs neutros). */
export function detectGamepadPreset(id: string | null | undefined): GamepadPreset {
  if (typeof id !== 'string') {
    return 'xbox';
  }
  // Xbox primeiro: alguns controles genéricos usam "Wireless Controller" no id.
  if (/xbox|xinput|microsoft|045e/i.test(id)) {
    return 'xbox';
  }
  return /playstation|dualshock|dualsense|dual\s*sense|sony|054c|wireless controller|ps[3-5]/i.test(
    id,
  )
    ? 'playstation'
    : 'xbox';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readButton(
  buttons: readonly (GamepadLikeButton | null | undefined)[] | undefined,
  index: number,
): GamepadLikeButton | undefined {
  if (!buttons) {
    return undefined;
  }
  const button = buttons[index];
  return button ?? undefined;
}

function isDigitalPressed(button: GamepadLikeButton | undefined): boolean {
  if (!button) {
    return false;
  }
  if (button.pressed === true) {
    return true;
  }
  return isFiniteNumber(button.value) && button.value >= 0.5;
}

function readTriggerValue(button: GamepadLikeButton | undefined): number {
  if (!button) {
    return 0;
  }
  const raw = isFiniteNumber(button.value) ? clamp(button.value, 0, 1) : 0;
  if (button.pressed === true) {
    return Math.max(raw, 1);
  }
  return raw;
}

/**
 * Converte um `Gamepad` (ou fake) em snapshot imutável normalizado.
 * Sem controle/conectado=false devolve o snapshot neutro (todos os botões
 * soltos, eixos zero) — o chamador nunca precisa de branch.
 */
export function readGamepadSnapshot(
  pad: GamepadLike | null | undefined,
  options: GamepadReadOptions = {},
): GamepadSnapshot {
  if (!pad || pad.connected === false) {
    return NEUTRAL_GAMEPAD_SNAPSHOT;
  }

  const id = typeof pad.id === 'string' ? pad.id : '';
  const mapping = typeof pad.mapping === 'string' ? pad.mapping : '';
  const preset = options.preset ?? detectGamepadPreset(id);
  const deadzone = options.deadzone ?? GAMEPAD_DEADZONE_DEFAULT;
  const axes = pad.axes;
  const left = applyStickDeadzone(
    axes?.[GAMEPAD_AXIS_INDEX.moveX] ?? 0,
    axes?.[GAMEPAD_AXIS_INDEX.moveY] ?? 0,
    deadzone,
  );
  const right = applyStickDeadzone(
    axes?.[GAMEPAD_AXIS_INDEX.aimX] ?? 0,
    axes?.[GAMEPAD_AXIS_INDEX.aimY] ?? 0,
    deadzone,
  );

  const buttons = pad.buttons;
  const at = (index: number): GamepadLikeButton | undefined =>
    readButton(buttons, index);

  const lb = isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.quickUse));
  const rb = isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.bumperRight));
  const lt = readTriggerValue(at(GAMEPAD_BUTTON_INDEX.triggerLeft));
  const rt = readTriggerValue(at(GAMEPAD_BUTTON_INDEX.triggerRight));
  const fire = rt >= GAMEPAD_TRIGGER_THRESHOLD;
  const grapple =
    lt >= GAMEPAD_TRIGGER_THRESHOLD || rb;

  return {
    connected: true,
    id,
    mapping,
    preset,
    moveX: left.x,
    moveY: left.y,
    aimX: right.x,
    aimY: right.y,
    crouch: left.y >= GAMEPAD_CROUCH_AXIS_THRESHOLD,
    sprint: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.stickLeft)),
    jump: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.jump)),
    fire,
    fireValue: rt,
    reload: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.reload)),
    swap: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.swap)),
    interact: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.interact)),
    quickUse: lb,
    grapple,
    menu: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.menu)),
    select: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.select)),
    menuPrev: lb,
    menuNext: rb,
    up: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.up)),
    down: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.down)),
    left: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.left)),
    right: isDigitalPressed(at(GAMEPAD_BUTTON_INDEX.right)),
  };
}

/** Resolve um botão lógico (aliases confirm→A, cancel→B). */
export function snapshotActionDown(
  snapshot: GamepadSnapshot,
  action: GamepadButtonAction,
): boolean {
  switch (action) {
    case 'jump':
    case 'confirm':
      return snapshot.jump;
    case 'sprint':
      return snapshot.sprint;
    case 'interact':
    case 'cancel':
      return snapshot.interact;
    case 'fire':
      return snapshot.fire;
    case 'reload':
      return snapshot.reload;
    case 'swap':
      return snapshot.swap;
    case 'quickUse':
      return snapshot.quickUse;
    case 'grapple':
      return snapshot.grapple;
    case 'menu':
      return snapshot.menu;
    case 'select':
      return snapshot.select;
    case 'menuPrev':
      return snapshot.menuPrev;
    case 'menuNext':
      return snapshot.menuNext;
    case 'up':
      return snapshot.up;
    case 'down':
      return snapshot.down;
    case 'left':
      return snapshot.left;
    case 'right':
      return snapshot.right;
  }
}

const ACTIVE_ACTION_ORDER: readonly GamepadButtonAction[] = [
  'jump',
  'sprint',
  'interact',
  'reload',
  'swap',
  'quickUse',
  'fire',
  'grapple',
  'menu',
  'select',
  'up',
  'down',
  'left',
  'right',
];

/** Botões lógicos pressionados no frame (para o indicador de mapeamento). */
export function activeGamepadActions(
  snapshot: GamepadSnapshot,
): GamepadButtonAction[] {
  return ACTIVE_ACTION_ORDER.filter((action) =>
    snapshotActionDown(snapshot, action),
  );
}

/** Há alguma atividade analógica/digital do controle neste snapshot? */
export function snapshotHasActivity(snapshot: GamepadSnapshot): boolean {
  if (!snapshot.connected) {
    return false;
  }
  if (activeGamepadActions(snapshot).length > 0) {
    return true;
  }
  if (snapshot.fireValue >= GAMEPAD_TRIGGER_THRESHOLD) {
    return true;
  }
  return (
    Math.hypot(snapshot.moveX, snapshot.moveY) > 0 ||
    Math.hypot(snapshot.aimX, snapshot.aimY) > 0
  );
}

/** `true` quando existe um botão lógico recém-pressionado (borda 0→1). */
export function snapshotHasNewPress(
  previous: GamepadSnapshot,
  next: GamepadSnapshot,
): boolean {
  const actions: readonly GamepadButtonAction[] = [
    'jump',
    'sprint',
    'interact',
    'reload',
    'swap',
    'quickUse',
    'fire',
    'grapple',
    'menu',
    'select',
    'menuPrev',
    'menuNext',
    'up',
    'down',
    'left',
    'right',
  ];
  return actions.some(
    (action) =>
      snapshotActionDown(next, action) && !snapshotActionDown(previous, action),
  );
}

/* -------------------------------------------------------------------------- */
/* Mira 360° suavizada com sensibilidade                                       */
/* -------------------------------------------------------------------------- */

export interface GamepadAimState {
  readonly angleDeg: number;
  /** Distância da retícula em px a partir do ombro do operador. */
  readonly distancePx: number;
  /** `true` enquanto o stick direito estiver fora da deadzone. */
  readonly hasInput: boolean;
}

export const INITIAL_GAMEPAD_AIM_STATE: GamepadAimState = {
  angleDeg: 0,
  distancePx: AIM_DISTANCE_DEFAULT_PX,
  hasInput: false,
};

/** Normaliza para (-180, 180]. */
export function wrapAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) {
    return 0;
  }
  let value = deg % 360;
  if (value > 180) {
    value -= 360;
  } else if (value <= -180) {
    value += 360;
  }
  return value;
}

/** Menor diferença angular assinada de `from` até `to`, em graus. */
export function shortestAngleDeltaDeg(from: number, to: number): number {
  return wrapAngleDeg(to - from);
}

/** Direção absoluta do stick direito em graus; `null` se neutro. */
export function stickAimAngleDeg(x: number, y: number): number | null {
  const safeX = isFiniteNumber(x) ? x : 0;
  const safeY = isFiniteNumber(y) ? y : 0;
  if (Math.hypot(safeX, safeY) <= 1e-6) {
    return null;
  }
  return Math.atan2(safeY, safeX) * (180 / Math.PI);
}

/**
 * Um passo da mira assistida: o alvo angular é a direção do stick direito e o
 * ângulo atual persegue o alvo exponencialmente (resposta ∝ sensibilidade).
 * A distância da retícula cresce com a magnitude do stick e com a
 * sensibilidade, presa à faixa [120, 420] px de `reticleDistancePx`.
 */
export function stepAimState(
  current: GamepadAimState,
  stick: { readonly x: number; readonly y: number },
  sensitivity: number = AIM_SENSITIVITY_DEFAULT,
  deltaMs: number = 16,
): GamepadAimState {
  const sens = clampAimSensitivity(sensitivity);
  const x = isFiniteNumber(stick.x) ? clamp(stick.x, -1, 1) : 0;
  const y = isFiniteNumber(stick.y) ? clamp(stick.y, -1, 1) : 0;
  const magnitude = Math.hypot(x, y);

  if (magnitude <= 1e-4) {
    return {
      angleDeg: wrapAngleDeg(current.angleDeg),
      distancePx: current.distancePx,
      hasInput: false,
    };
  }

  const target = Math.atan2(y, x) * (180 / Math.PI);
  const delta = shortestAngleDeltaDeg(current.angleDeg, target);
  const dtMs = isFiniteNumber(deltaMs) ? clamp(deltaMs, 0, 250) : 0;
  const response = AIM_TURN_RESPONSE_PER_SEC * sens;
  const alpha = dtMs <= 0 ? 0 : 1 - Math.exp(-response * (dtMs / 1000));
  const angleDeg = wrapAngleDeg(current.angleDeg + delta * alpha);
  const distancePx = clamp(
    AIM_DISTANCE_BASE_PX + magnitude * AIM_DISTANCE_PER_STICK_PX * sens,
    AIM_DISTANCE_MIN_PX,
    AIM_DISTANCE_MAX_PX,
  );

  return { angleDeg, distancePx, hasInput: true };
}

/* -------------------------------------------------------------------------- */
/* Item rápido (LB/L1)                                                         */
/* -------------------------------------------------------------------------- */

export type QuickUseKind = 'medkit' | 'grenade' | 'none';

export interface QuickUseContext {
  /** HP atual / máximo (0..1; ausente/inválido = cheio). */
  readonly hpRatio: number;
  readonly hasMedkit: boolean;
  readonly hasGrenade: boolean;
}

/**
 * LB/L1 — decisão por contexto:
 * 1. HP abaixo de 60% e há medkit → medkit (cura primeiro);
 * 2. senão, há granada → granada;
 * 3. senão, há medkit → medkit;
 * 4. nada → `none`.
 */
export function resolveQuickUse(context: QuickUseContext): QuickUseKind {
  const ratio = isFiniteNumber(context.hpRatio)
    ? clamp(context.hpRatio, 0, 1)
    : 1;
  if (context.hasMedkit && ratio < QUICK_HEAL_HP_RATIO) {
    return 'medkit';
  }
  if (context.hasGrenade) {
    return 'grenade';
  }
  if (context.hasMedkit) {
    return 'medkit';
  }
  return 'none';
}

/* -------------------------------------------------------------------------- */
/* Prompts dinâmicos                                                           */
/* -------------------------------------------------------------------------- */

export interface PromptOptions {
  readonly promptMode?: PromptMode;
  readonly preset?: GamepadPreset;
}

const KEYBOARD_PROMPTS: Readonly<Record<PromptAction, string>> = {
  interact: '[E]',
  jump: '[ESPAÇO]',
  fire: '[CLIQUE]',
  aim: '[MOUSE]',
  reload: '[R]',
  swap: '[1/2]',
  grapple: '[RMB/E]',
  quickUse: '[G]',
  inventory: '[TAB]',
  settings: '[F10]',
  close: '[ESC]',
  confirm: '[ENTER]',
  cancel: '[ESC]',
  baseStash: '[I]',
  baseTalents: '[T]',
  baseTrader: '[B]',
  baseRaid: '[R]',
  baseArena: '[A]',
};

const GAMEPAD_PROMPTS: Readonly<
  Record<GamepadPreset, Readonly<Record<PromptAction, string>>>
> = {
  xbox: {
    interact: '(B)',
    jump: '(A)',
    fire: '(RT)',
    aim: '(RS)',
    reload: '(X)',
    swap: '(Y)',
    grapple: '(LT/RB)',
    quickUse: '(LB)',
    inventory: '(START)',
    settings: '(SELECT)',
    close: '(B)',
    confirm: '(A)',
    cancel: '(B)',
    baseStash: '(START)',
    baseTalents: '(Y)',
    baseTrader: '(X)',
    baseRaid: '(RB)',
    baseArena: '(LB)',
  },
  playstation: {
    interact: '(○)',
    jump: '(✕)',
    fire: '(R2)',
    aim: '(RS)',
    reload: '(□)',
    swap: '(△)',
    grapple: '(L2/R1)',
    quickUse: '(L1)',
    inventory: '(OPTIONS)',
    settings: '(CREATE)',
    close: '(○)',
    confirm: '(✕)',
    cancel: '(○)',
    baseStash: '(OPTIONS)',
    baseTalents: '(△)',
    baseTrader: '(□)',
    baseRaid: '(R1)',
    baseArena: '(L1)',
  },
};

/** Modo de prompts `auto` segue o último input; os demais forçam o tipo. */
export function resolvePromptKind(
  mode: PromptMode,
  lastInputKind: InputKind,
): InputKind {
  if (mode === 'keyboard' || mode === 'gamepad') {
    return mode;
  }
  return lastInputKind;
}

/** Rótulo curto do botão/tecla para uma ação, conforme último input/preset. */
export function promptLabel(
  action: PromptAction,
  lastInputKind: InputKind,
  options: PromptOptions = {},
): string {
  const kind = resolvePromptKind(
    options.promptMode ?? 'auto',
    lastInputKind,
  );
  if (kind === 'keyboard') {
    return KEYBOARD_PROMPTS[action];
  }
  const preset = options.preset ?? 'xbox';
  return GAMEPAD_PROMPTS[preset][action];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Converte prompts textuais existentes (ex.: `[E] COMERCIANTE — NEGOCIAR`,
 * `ABRIR CAIXA [E]`) para os glyphs do controle quando o modo resolvido é
 * gamepad. No modo teclado devolve a string original intacta (testes e fluxos
 * existentes permanecem idênticos).
 */
export function transformPrompt(
  prompt: string,
  lastInputKind: InputKind,
  options: PromptOptions = {},
): string {
  const kind = resolvePromptKind(
    options.promptMode ?? 'auto',
    lastInputKind,
  );
  if (kind === 'keyboard') {
    return prompt;
  }

  const preset = options.preset ?? 'xbox';
  const replacements: ReadonlyArray<readonly [string, PromptAction]> = [
    ['[E]', 'interact'],
    ['[TAB]', 'inventory'],
    ['[F10]', 'settings'],
    ['[ESC]', 'close'],
    ['[ESPAÇO]', 'jump'],
  ];

  let result = prompt;
  for (const [token, action] of replacements) {
    const glyph = promptLabel(action, 'gamepad', { preset });
    result = result.replace(new RegExp(escapeRegExp(token), 'g'), glyph);
  }
  return result;
}

/* -------------------------------------------------------------------------- */
/* Estado UI retido no GameBus                                                 */
/* -------------------------------------------------------------------------- */

export interface InputUiState {
  readonly lastInputKind: InputKind;
  readonly connected: boolean;
  readonly id: string | null;
  readonly preset: GamepadPreset;
  readonly activeButtons: readonly GamepadButtonAction[];
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
}

export const NEUTRAL_INPUT_UI_STATE: InputUiState = Object.freeze({
  lastInputKind: 'keyboard',
  connected: false,
  id: null,
  preset: 'xbox',
  activeButtons: [],
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
});

function round2(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

export function buildInputUiState(
  snapshot: GamepadSnapshot,
  lastInputKind: InputKind,
): InputUiState {
  return {
    lastInputKind,
    connected: snapshot.connected,
    id: snapshot.connected && snapshot.id.length > 0 ? snapshot.id : null,
    preset: snapshot.preset,
    activeButtons: activeGamepadActions(snapshot),
    moveX: round2(snapshot.moveX),
    moveY: round2(snapshot.moveY),
    aimX: round2(snapshot.aimX),
    aimY: round2(snapshot.aimY),
  };
}

/* -------------------------------------------------------------------------- */
/* Configurações combinadas (preferências + áudio sincronizado)                */
/* -------------------------------------------------------------------------- */

export interface GamePreferences {
  readonly deadzone: number;
  readonly aimSensitivity: number;
  readonly promptMode: PromptMode;
  /**
   * WP4.2 — brilho/penumbra ambiente (0..100, padrão 40). Opcional aqui por
   * compatibilidade com consumidores legados que constroem `GamePreferences`
   * só com input/UI; o `SettingsStore` SEMPRE materializa o valor (40 quando
   * ausente/inválido). Global, independente dos slots de save.
   */
  readonly ambientVisibility?: number;
}

export const DEFAULT_GAME_PREFERENCES: GamePreferences = {
  deadzone: GAMEPAD_DEADZONE_DEFAULT,
  aimSensitivity: AIM_SENSITIVITY_DEFAULT,
  promptMode: 'auto',
  ambientVisibility: AMBIENT_VISIBILITY_DEFAULT,
};

export interface SettingsSnapshot extends GamePreferences {
  /** WP4.2: sempre presente no snapshot do store (clamp 0..100). */
  readonly ambientVisibility: number;
  /** Espelho sincronizado do `audio:state`; fonte persistida = `audio:v1`. */
  readonly audio: AudioChannelSettings;
}

export const PROMPT_MODES: readonly PromptMode[] = [
  'auto',
  'keyboard',
  'gamepad',
] as const;

export function normalizePromptMode(value: unknown): PromptMode {
  return value === 'keyboard' || value === 'gamepad' || value === 'auto'
    ? value
    : DEFAULT_GAME_PREFERENCES.promptMode;
}
