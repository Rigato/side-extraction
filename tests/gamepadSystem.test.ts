import { describe, expect, it } from 'vitest';
import { createInactiveArenaState } from '../src/shared/arenaMath';
import {
  NEUTRAL_GAMEPAD_SNAPSHOT,
  type GamePreferences,
  type GamepadLike,
  type GamepadNavAction,
} from '../src/shared/gamepadMath';
import { GameBus } from '../src/shared/gameBus';
import {
  GamepadSystem,
  type GamepadDomTarget,
  type GamepadSystemOptions,
} from '../src/game/systems/GamepadSystem';

function fakePad(
  id = 'Xbox Wireless Controller',
  connected = true,
): {
  pad: GamepadLike;
  buttons: Array<{ pressed: boolean; value: number }>;
  axes: number[];
  setButton: (index: number, pressed: boolean, value?: number) => void;
} {
  const buttons = Array.from({ length: 16 }, () => ({
    pressed: false,
    value: 0,
  }));
  const axes = [0, 0, 0, 0];
  const pad: GamepadLike = {
    id,
    mapping: 'standard',
    connected,
    buttons,
    axes,
  };

  return {
    pad,
    buttons,
    axes,
    setButton: (index, pressed, value = pressed ? 1 : 0) => {
      buttons[index] = { pressed, value };
    },
  };
}

const DEFAULT_PREFS: GamePreferences = {
  deadzone: 0.18,
  aimSensitivity: 1,
  promptMode: 'auto',
};

function createSystem(
  options: Partial<GamepadSystemOptions> & {
    getGamepads?: GamepadSystemOptions['getGamepads'];
  } = {},
) {
  const bus = new GameBus();
  const pads: Array<GamepadLike | null> = [];
  const prefs: { current: GamePreferences } = {
    current: { ...DEFAULT_PREFS },
  };
  const system = new GamepadSystem({
    bus,
    getPreferences: () => prefs.current,
    getGamepads: options.getGamepads ?? (() => pads),
    domTarget: null,
    now: () => 0,
    ...options,
  });
  return { bus, pads, prefs, system };
}

describe('GamepadSystem — runtime com navigator fake', () => {
  it('é no-op seguro sem API/sem controles e mantém snapshot neutro', () => {
    const bus = new GameBus();
    const system = new GamepadSystem({
      bus,
      getGamepads: () => null,
      domTarget: null,
    });

    const states: unknown[] = [];
    bus.on('input:state', (state) => states.push(state));

    expect(() => system.update(16)).not.toThrow();
    expect(system.getSnapshot()).toEqual(NEUTRAL_GAMEPAD_SNAPSHOT);
    expect(system.isConnected()).toBe(false);
    expect(system.getLastInputKind()).toBe('keyboard');
    expect(system.wasPressed('jump')).toBe(false);
    expect(system.usesGamepadAim()).toBe(false);
    expect(states).toHaveLength(0);
    system.destroy();
    expect(() => system.update(16)).not.toThrow();
  });

  it('trata getGamepads ausente (sem navigator Gamepad API) sem lançar', () => {
    const bus = new GameBus();
    const original = navigator as unknown as {
      getGamepads?: () => ArrayLike<GamepadLike | null>;
    };
    const had = Object.prototype.hasOwnProperty.call(original, 'getGamepads');
    const previous = original.getGamepads;
    try {
      delete original.getGamepads;
      const system = new GamepadSystem({ bus, domTarget: null });
      expect(system.update(16).connected).toBe(false);
      expect(system.getSnapshot()).toBe(NEUTRAL_GAMEPAD_SNAPSHOT);
    } finally {
      if (had && previous) {
        original.getGamepads = previous;
      }
    }
  });

  it('conecta, publica input:state, detecta bordas e desconecta', () => {
    const { bus, pads, system } = createSystem();
    const states: Array<{ connected: boolean; id: string | null; lastInputKind: string }> = [];
    bus.on('input:state', (state) =>
      states.push({
        connected: state.connected,
        id: state.id,
        lastInputKind: state.lastInputKind,
      }),
    );

    const fake = fakePad();
    pads[0] = fake.pad;

    const snapshot = system.update(16);
    expect(snapshot.connected).toBe(true);
    expect(snapshot.id).toBe('Xbox Wireless Controller');
    expect(snapshot.preset).toBe('xbox');
    expect(system.isConnected()).toBe(true);
    expect(system.getLastInputKind()).toBe('keyboard');
    expect(states.at(-1)).toMatchObject({
      connected: true,
      id: 'Xbox Wireless Controller',
    });

    fake.setButton(0, true); // A / Cross
    system.update(16);
    expect(system.isDown('jump')).toBe(true);
    expect(system.wasPressed('jump')).toBe(true);
    expect(system.getLastInputKind()).toBe('gamepad');
    expect(system.usesGamepadAim()).toBe(true);
    expect(states.at(-1)?.lastInputKind).toBe('gamepad');

    system.update(16); // ainda segurado: não repete borda
    expect(system.wasPressed('jump')).toBe(false);
    expect(system.isDown('jump')).toBe(true);

    fake.setButton(0, false);
    system.update(16);
    expect(system.isDown('jump')).toBe(false);

    pads[0] = null;
    const disconnected = system.update(16);
    expect(disconnected.connected).toBe(false);
    expect(system.getSnapshot()).toEqual(NEUTRAL_GAMEPAD_SNAPSHOT);
    expect(states.at(-1)?.connected).toBe(false);
    expect(system.wasPressed('jump')).toBe(false);

    system.noteKeyboardInput();
    expect(system.getLastInputKind()).toBe('keyboard');
    expect(system.usesGamepadAim()).toBe(false);
    expect(states.at(-1)?.lastInputKind).toBe('keyboard');
    system.destroy();
  });

  it('detecta PlayStation pelo id e expõe preset ao UI state', () => {
    const { bus, pads, system } = createSystem();
    const fake = fakePad('DualSense Wireless Controller (054c:0ce6)');
    pads[0] = fake.pad;
    const states: string[] = [];
    bus.on('input:state', (state) => states.push(state.preset));
    const snapshot = system.update(16);
    expect(snapshot.preset).toBe('playstation');
    expect(states.at(-1)).toBe('playstation');
    system.destroy();
  });

  it('lastInputKind volta para teclado via tecla/pointer no alvo DOM', () => {
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const domTarget: GamepadDomTarget = {
      addEventListener: (type, listener) => {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener: (type, listener) => {
        listeners.get(type)?.delete(listener);
      },
    };
    const { bus, pads, system } = createSystem({ domTarget });
    pads[0] = fakePad().pad;
    system.noteInput('gamepad');
    expect(system.getLastInputKind()).toBe('gamepad');
    const states: string[] = [];
    bus.on('input:state', (state) => states.push(state.lastInputKind));

    for (const listener of listeners.get('keydown') ?? []) {
      if (typeof listener === 'function') {
        listener(new Event('keydown'));
      } else {
        listener.handleEvent(new Event('keydown'));
      }
    }
    expect(system.getLastInputKind()).toBe('keyboard');
    expect(states.at(-1)).toBe('keyboard');

    system.update(16); // publica snapshot conectado já com lastInputKind keyboard
    expect(bus.getInputState().lastInputKind).toBe('keyboard');
    system.destroy();
  });

  it('aplica deadzone e sensibilidade das preferências a cada update', () => {
    const { pads, prefs, system } = createSystem();
    const fake = fakePad();
    pads[0] = fake.pad;
    fake.axes[2] = 0;
    fake.axes[3] = 1; // stick direito para baixo = 90°
    fake.axes[0] = 0.2;

    prefs.current = { ...DEFAULT_PREFS, deadzone: 0.4, aimSensitivity: 0.3 };
    system.update(16);
    expect(system.getSnapshot().moveX).toBe(0);
    const slowAngle = system.getAimState().angleDeg;

    const fast = createSystem();
    const fakeFast = fakePad();
    fast.pads[0] = fakeFast.pad;
    fakeFast.axes[2] = 0;
    fakeFast.axes[3] = 1;
    fakeFast.axes[0] = 0.2;

    fast.prefs.current = { ...DEFAULT_PREFS, deadzone: 0.1, aimSensitivity: 2 };
    fast.system.update(16);
    expect(fast.system.getSnapshot().moveX).toBeGreaterThan(0);
    expect(fast.system.getAimState().angleDeg).toBeGreaterThan(slowAngle);
    expect(fast.system.getAimState().distancePx).toBeGreaterThan(
      system.getAimState().distancePx,
    );
    system.destroy();
    fast.system.destroy();
  });

  it('alignAimAngle preserva a mira atual ao trocar mouse→gamepad', () => {
    const { pads, system } = createSystem();
    pads[0] = fakePad().pad;
    system.update(16);
    system.alignAimAngle(42);
    expect(system.getAimState().angleDeg).toBe(42);
    expect(system.getAimState().hasInput).toBe(false);
    system.destroy();
  });

  it('emite ui:nav (D-pad/LB-RB/A-B) só com overlay/modal aberto', () => {
    const { bus, pads, system } = createSystem();
    const fake = fakePad();
    pads[0] = fake.pad;
    system.update(16);
    const navs: GamepadNavAction[] = [];
    bus.on('ui:nav', ({ action }) => navs.push(action));
    const step = (button: number, pressed: boolean) => {
      fake.setButton(button, pressed);
      system.update(16);
    };

    // Gameplay puro: botões não viram navegação de menu.
    step(13, true);
    step(13, false);
    step(0, true);
    step(0, false);
    step(1, true);
    step(1, false);
    expect(navs).toEqual([]);

    // Overlay aberto (uiMode != game): D-pad/LB-RB/A-B viram ui:nav.
    bus.publishUiMode('inventory');
    step(13, true);
    step(13, false);
    step(14, true);
    step(14, false);
    step(4, true); // LB
    step(4, false);
    step(5, true); // RB
    step(5, false);
    step(0, true); // A confirm
    step(0, false);
    step(1, true); // B cancel
    step(1, false);
    expect(navs).toEqual([
      'down',
      'left',
      'prev',
      'next',
      'confirm',
      'cancel',
    ]);

    // Settings aberto também é contexto de menu.
    navs.length = 0;
    bus.publishUiMode('game');
    bus.publishSettingsOpen(true);
    step(12, true);
    step(12, false);
    expect(navs).toEqual(['up']);

    // Modal de perk/choice da Arena (uiMode continua 'game').
    navs.length = 0;
    bus.publishSettingsOpen(false);
    bus.publishArenaState({
      ...createInactiveArenaState(),
      active: true,
      seed: 1,
      wave: 1,
      wavesCleared: 1,
      phase: 'perk',
      hp: 100,
      maxHp: 100,
      kills: 1,
      elapsedMs: 1000,
    });
    step(0, true);
    step(0, false);
    expect(navs).toEqual(['confirm']);
    system.destroy();
  });
});
