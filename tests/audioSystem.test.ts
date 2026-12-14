import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_STORAGE_KEY,
  SFX_KEYS,
  dbToGain,
  parseAudioSettings,
} from '../src/shared/audio';
import { GameBus } from '../src/shared/gameBus';
import {
  AudioSystem,
  type AudioGestureTarget,
  type AudioStoragePort,
} from '../src/game/systems/AudioSystem';

/* -------------------------------------------------------------------------- */
/* Fake Web Audio                                                             */
/* -------------------------------------------------------------------------- */

class FakeParam {
  value = 0;

  setValueAtTime(value: number): this {
    this.value = value;
    return this;
  }

  linearRampToValueAtTime(value: number): this {
    this.value = value;
    return this;
  }

  exponentialRampToValueAtTime(value: number): this {
    this.value = value;
    return this;
  }

  cancelScheduledValues(): this {
    return this;
  }

  setTargetAtTime(value: number): this {
    this.value = value;
    return this;
  }
}

class FakeNode {
  connected: number[] = [];
  disconnected = false;

  connect(destination: FakeNode): FakeNode {
    this.connected.push(1);
    void destination;
    return this;
  }

  disconnect(): void {
    this.disconnected = true;
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly started: number[] = [];
  readonly stopped: number[] = [];

  start(when = 0): void {
    this.started.push(when);
  }

  stop(when = 0): void {
    this.stopped.push(when);
  }
}

class FakeBufferSource extends FakeNode {
  buffer: AudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam();
  readonly started: number[] = [];
  readonly stopped: number[] = [];

  start(when = 0): void {
    this.started.push(when);
  }

  stop(when = 0): void {
    this.stopped.push(when);
  }
}

class FakeFilter extends FakeNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
}

class FakePanner extends FakeNode {
  readonly pan = new FakeParam();
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
}

class FakeAudioContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly sampleRate = 48_000;
  readonly destination = new FakeNode();
  readonly createdNodes: FakeNode[] = [];
  readonly resumes: number[] = [];
  closed = false;

  private track<T extends FakeNode>(node: T): T {
    this.createdNodes.push(node);
    return node;
  }

  createGain(): GainNode {
    return this.track(new FakeGain()) as unknown as GainNode;
  }

  createOscillator(): OscillatorNode {
    return this.track(new FakeOscillator()) as unknown as OscillatorNode;
  }

  createBufferSource(): AudioBufferSourceNode {
    return this.track(new FakeBufferSource()) as unknown as AudioBufferSourceNode;
  }

  createBiquadFilter(): BiquadFilterNode {
    return this.track(new FakeFilter()) as unknown as BiquadFilterNode;
  }

  createStereoPanner(): StereoPannerNode {
    return this.track(new FakePanner()) as unknown as StereoPannerNode;
  }

  createDynamicsCompressor(): DynamicsCompressorNode {
    return this.track(new FakeCompressor()) as unknown as DynamicsCompressorNode;
  }

  createBuffer(
    channels: number,
    length: number,
    sampleRate: number,
  ): AudioBuffer {
    const data = new Float32Array(length);
    return {
      numberOfChannels: channels,
      length,
      sampleRate,
      duration: length / sampleRate,
      getChannelData: (): Float32Array => data,
    } as unknown as AudioBuffer;
  }

  resume(): Promise<void> {
    this.state = 'running';
    this.resumes.push(1);
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.state = 'closed';
    this.closed = true;
    return Promise.resolve();
  }
}

class MemoryStorage implements AudioStoragePort {
  readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

class FakeGestureTarget implements AudioGestureTarget {
  readonly listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
  ): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: Event): void {
    for (const listener of this.listeners.get(type) ?? []) {
      if (typeof listener === 'function') {
        listener(event);
      } else {
        listener.handleEvent(event);
      }
    }
  }

  count(): number {
    let total = 0;
    for (const set of this.listeners.values()) {
      total += set.size;
    }
    return total;
  }
}

function createClock(start = 0): { now: () => number; advance: (ms: number) => void } {
  let value = start;
  return {
    now: () => value,
    advance: (ms: number) => {
      value += ms;
    },
  };
}

interface Harness {
  readonly audio: AudioSystem;
  readonly bus: GameBus;
  readonly context: FakeAudioContext;
  readonly storage: MemoryStorage;
  readonly clock: ReturnType<typeof createClock>;
  readonly gesture: FakeGestureTarget;
  readonly createContext: ReturnType<typeof vi.fn>;
}

function setup(
  overrides: {
    readonly context?: FakeAudioContext | null;
    readonly storage?: MemoryStorage;
    readonly initialSettings?: Partial<{
      muted: boolean;
      sfx: number;
      ambience: number;
    }>;
    readonly withGesture?: boolean;
  } = {},
): Harness {
  const bus = new GameBus();
  const context = overrides.context === undefined ? new FakeAudioContext() : overrides.context;
  const storage = overrides.storage ?? new MemoryStorage();
  const clock = createClock();
  const gesture = new FakeGestureTarget();
  const createContext = vi.fn(() =>
    context ? (context as unknown as AudioContext) : null,
  );

  const audio = new AudioSystem({
    bus,
    storage,
    createContext,
    random: () => 0.5,
    now: clock.now,
    gestureTarget: overrides.withGesture ? gesture : null,
    initialSettings: overrides.initialSettings,
  });

  return {
    audio,
    bus,
    context: context ?? new FakeAudioContext(),
    storage,
    clock,
    gesture,
    createContext,
  };
}

/* -------------------------------------------------------------------------- */
/* Testes                                                                     */
/* -------------------------------------------------------------------------- */

describe('AudioSystem — no-op seguro sem AudioContext', () => {
  it('não cria contexto, não toca e não lança', async () => {
    const harness = setup({ context: null });

    expect(await harness.audio.unlock()).toBe(false);
    expect(harness.audio.play('pistol_shot')).toBe(false);
    expect(() => {
      harness.audio.startAmbience();
      harness.audio.stopAmbience();
      harness.audio.setMuted(true);
      harness.audio.setBusVolume('sfx', 0.2);
      harness.bus.emit('audio:sfx', { key: 'ui_click' });
      harness.bus.emit('audio:fire', { intensity: 0.8 });
      harness.bus.emit('combat:hit', {
        targetId: 'player',
        damage: 12,
        x: 0,
        y: 0,
      });
    }).not.toThrow();

    expect(harness.audio.getMixState().contextState).toBe('none');
    expect(harness.audio.getMixState().ambienceActive).toBe(false);
    expect(() => harness.audio.dispose()).not.toThrow();
  });

  it('não instancia o contexto antes de um gesto/desbloqueio', () => {
    const harness = setup();

    expect(harness.createContext).not.toHaveBeenCalled();
    expect(harness.audio.play('ui_click')).toBe(false);
    expect(harness.createContext).not.toHaveBeenCalled();
  });
});

describe('AudioSystem — grafo, volumes e mute', () => {
  it('desbloqueia e aplica a curva quadrática nos barramentos', async () => {
    const harness = setup({ initialSettings: { sfx: 0.5, ambience: 0.5 } });

    expect(await harness.audio.unlock()).toBe(true);
    const mix = harness.audio.getMixState();

    expect(mix.contextState).toBe('running');
    expect(mix.masterGain).toBeCloseTo(1, 6);
    expect(mix.sfxGain).toBeCloseTo(0.25, 6);
    expect(mix.ambienceGain).toBeCloseTo(0.25, 6);
    expect(mix.duckGain).toBeCloseTo(1, 6);
  });

  it('mute zera o master e desmute restaura, persistindo a escolha', async () => {
    const harness = setup();
    await harness.audio.unlock();

    harness.audio.setMuted(true);
    expect(harness.audio.getMixState().masterGain).toBeCloseTo(0, 6);
    expect(harness.audio.play('pistol_shot')).toBe(false);

    harness.audio.setMuted(false);
    expect(harness.audio.getMixState().masterGain).toBeCloseTo(1, 6);

    const stored = parseAudioSettings(harness.storage.getItem(AUDIO_STORAGE_KEY));
    expect(stored.muted).toBe(false);
  });

  it('setBusVolume clampa, aplica e publica audio:state', async () => {
    const harness = setup();
    const states: number[] = [];
    harness.bus.on('audio:state', (state) => states.push(state.sfx));
    await harness.audio.unlock();

    harness.audio.setBusVolume('sfx', 2);
    expect(harness.audio.getMixState().sfxGain).toBeCloseTo(1, 6);

    harness.audio.setBusVolume('ambience', -1);
    expect(harness.audio.getMixState().ambienceGain).toBeCloseTo(0, 6);

    expect(states.at(-1)).toBe(1);
    expect(harness.bus.getAudio().ambience).toBe(0);
    expect(
      parseAudioSettings(harness.storage.getItem(AUDIO_STORAGE_KEY)).ambience,
    ).toBe(0);
  });

  it('respeita os comandos cmd:audio:* do Event Bus', async () => {
    const harness = setup();
    await harness.audio.unlock();

    harness.bus.emit('cmd:audio:setMute', { muted: true });
    expect(harness.audio.getSettings().muted).toBe(true);

    harness.bus.emit('cmd:audio:setBusVolume', { bus: 'sfx', volume: 0.3 });
    expect(harness.audio.getMixState().sfxGain).toBeCloseTo(0.09, 6);
  });
});

describe('AudioSystem — ducking', () => {
  it('abre e fecha o duck nos overlays sem tocar no slider da ambiência', async () => {
    const harness = setup({ initialSettings: { ambience: 0.6 } });
    await harness.audio.unlock();

    harness.bus.publishUiMode('inventory');
    const ducked = harness.audio.getMixState();
    expect(ducked.duckGain).toBeCloseTo(dbToGain(-10), 6);
    expect(ducked.ambienceGain).toBeCloseTo(0.36, 6);

    harness.bus.publishUiMode('base');
    expect(harness.audio.getMixState().duckGain).toBeCloseTo(dbToGain(-10), 6);

    harness.bus.publishUiMode('game');
    expect(harness.audio.getMixState().duckGain).toBeCloseTo(1, 6);
    expect(harness.audio.getMixState().ambienceGain).toBeCloseTo(0.36, 6);
  });
});

describe('AudioSystem — SFX, ambiência e descarte', () => {
  it('toca via audio:sfx e direto, com gate de impacto', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const before = harness.context.createdNodes.length;

    harness.bus.emit('audio:sfx', { key: 'pistol_shot' });
    expect(harness.context.createdNodes.length).toBeGreaterThan(before);

    expect(harness.audio.play('ui_click')).toBe(true);
    expect(harness.audio.play('impact_flesh')).toBe(true);
    expect(harness.audio.play('impact_flesh')).toBe(false);

    harness.clock.advance(60);
    expect(harness.audio.play('impact_flesh')).toBe(true);
  });

  it('renderiza todas as receitas do catálogo sem lançar', async () => {
    const harness = setup();
    await harness.audio.unlock();

    for (const key of SFX_KEYS) {
      expect(harness.audio.play(key), key).toBe(true);
    }

    expect(harness.context.createdNodes.length).toBeGreaterThan(SFX_KEYS.length);
  });

  it('inicia/para o drone industrial e o descarta', async () => {
    const harness = setup();
    await harness.audio.unlock();

    harness.audio.startAmbience();
    expect(harness.audio.getMixState().ambienceActive).toBe(true);

    harness.audio.startAmbience();
    expect(harness.audio.getMixState().ambienceActive).toBe(true);

    harness.audio.stopAmbience();
    expect(harness.audio.getMixState().ambienceActive).toBe(false);

    harness.audio.startAmbience();
    expect(harness.audio.getMixState().ambienceActive).toBe(true);
  });

  it('run:started/run:ended controlam a ambiência', async () => {
    const harness = setup();
    await harness.audio.unlock();

    harness.bus.emit('run:started', { seed: 1 });
    expect(harness.audio.getMixState().ambienceActive).toBe(true);

    harness.bus.emit('run:ended', {
      outcome: 'extracted',
      cause: 'extraction',
      stats: {
        outcome: 'extracted',
        cause: 'extraction',
        seed: 1,
        elapsedMs: 1,
        kills: 0,
        carried: { itemCount: 0, weightKg: 0, value: 0 },
        lost: null,
      },
    });
    expect(harness.audio.getMixState().ambienceActive).toBe(false);
  });

  it('reage a fogo, dano, morte e toasts de economia sem erros', async () => {
    const harness = setup();
    await harness.audio.unlock();

    expect(() => {
      harness.bus.emit('audio:fire', { intensity: 0.7 });
      harness.bus.emit('combat:explosion', { x: 0, y: 0, radiusPx: 160 });
      harness.bus.emit('combat:hit', {
        targetId: 'player',
        damage: 25,
        x: 0,
        y: 0,
      });
      harness.bus.emit('enemy:died', {
        archetypeId: 'scavenger',
        x: 10,
        y: 10,
        seed: 7,
      });
      harness.bus.emit('ui:toast', {
        tone: 'success',
        message: 'Comprado: Medkit ×1 · -120 CR.',
      });
      harness.bus.emit('ui:toast', {
        tone: 'success',
        message: 'Vendido: Sucata ×1 · +30 CR.',
      });
      harness.bus.emit('ui:toast', {
        tone: 'warning',
        message: 'Créditos insuficientes: 400 CR necessários.',
      });
    }).not.toThrow();
  });

  it('dispose fecha o contexto e remove listeners (sem vazamento)', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const nodesBefore = harness.context.createdNodes.length;

    harness.audio.dispose();

    expect(harness.context.closed).toBe(true);
    harness.bus.emit('audio:sfx', { key: 'pistol_shot' });
    expect(harness.context.createdNodes.length).toBe(nodesBefore);
    expect(harness.audio.play('pistol_shot')).toBe(false);

    harness.audio.dispose();
  });

  it('carrega as configurações persistidas na nova instância', async () => {
    const storage = new MemoryStorage();
    const first = setup({ storage });
    await first.audio.unlock();
    first.audio.setBusVolume('sfx', 0.4);
    first.audio.setBusVolume('ambience', 0.6);
    first.audio.setMuted(true);
    first.audio.dispose();

    const second = setup({ storage });
    expect(second.audio.getSettings()).toEqual({
      muted: true,
      sfx: 0.4,
      ambience: 0.6,
    });
    expect(second.bus.getAudio().muted).toBe(true);
    second.audio.dispose();
  });

  it('auto-desbloqueia no gesto e remove os listeners no dispose', () => {
    const harness = setup({ withGesture: true });
    expect(harness.gesture.count()).toBe(2);

    harness.gesture.dispatch('pointerdown', {} as unknown as Event);
    expect(harness.createContext).toHaveBeenCalledTimes(1);

    harness.audio.dispose();
    expect(harness.gesture.count()).toBe(0);
  });
});
