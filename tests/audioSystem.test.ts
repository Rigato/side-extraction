import { describe, expect, it, vi } from 'vitest';
import {
  AUDIO_STORAGE_KEY,
  SFX_KEYS,
  anomalySfxIntervalMs,
  anomalySfxKey,
  dbToGain,
  parseAudioSettings,
} from '../src/shared/audio';
import { GameBus } from '../src/shared/gameBus';
import type { GameState } from '../src/shared/state';
import {
  AudioSystem,
  type AudioGestureTarget,
  type AudioStoragePort,
} from '../src/game/systems/AudioSystem';
import { DANGER_PHASE_TUNING } from '../src/shared/dangerPhase';
import { EXTRACTION_ALARM_CONFIG } from '../src/shared/extractionAlarm';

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

function snapshotWithPhase(
  dangerPhase: 1 | 2 | 3 | undefined,
  options: { proximity?: number | null; channelMs?: number | null } = {},
): GameState {
  return {
    tick: 1,
    fps: 60,
    player: {
      position: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.2,
      grapple: 'idle',
    },
    run: {
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      ammo: 12,
      reserveAmmo: 45,
      backpackWeightKg: 8,
      maxBackpackWeightKg: 48,
      extractionProximity: options.proximity ?? null,
      raidSeed: 42,
      raidClockMs: 120_000,
      extractionChannelMs: options.channelMs ?? null,
      dangerPhase,
      status: 'active',
      inventory: {
        weightKg: 8,
        maxWeightKg: 48,
        usedSlots: 3,
        totalSlots: 48,
        itemCount: 3,
      },
      weapon: null,
      interactPrompt: null,
      enemiesAlive: 6,
    },
  };
}

describe('AudioSystem — escalada de perigo (WP1.2)', () => {
  it('aplica a fase ao drone de tensão sem lançar', async () => {
    const harness = setup();
    await harness.audio.unlock();
    harness.audio.startAmbience();

    expect(harness.audio.getDangerPhase()).toBe(1);
    expect(() => harness.audio.setDangerPhase(3)).not.toThrow();
    expect(harness.audio.getDangerPhase()).toBe(3);
    expect(harness.audio.getMixState().ambienceActive).toBe(true);

    // Fase inválida volta para 1; idempotência não toca em nada.
    harness.audio.setDangerPhase(99);
    expect(harness.audio.getDangerPhase()).toBe(1);

    harness.audio.dispose();
  });

  it('toca a sirene distante só na fase 3 e respeita a cadência', async () => {
    const harness = setup();
    await harness.audio.unlock();

    const before = harness.context.createdNodes.length;
    harness.bus.publishState(snapshotWithPhase(2));
    expect(harness.context.createdNodes.length).toBe(before);

    harness.bus.publishState(snapshotWithPhase(3));
    const firstSiren = harness.context.createdNodes.length;
    expect(firstSiren).toBeGreaterThan(before);

    // Snapshot seguinte, ainda dentro dos 18 s: cadência bloqueia.
    harness.bus.publishState(snapshotWithPhase(3));
    expect(harness.context.createdNodes.length).toBe(firstSiren);

    harness.clock.advance(DANGER_PHASE_TUNING[3].sirenIntervalMs);
    harness.bus.publishState(snapshotWithPhase(3));
    expect(harness.context.createdNodes.length).toBeGreaterThan(firstSiren);

    harness.audio.dispose();
  });

  it('não toca a sirene com overlay de UI aberto (relógio pausado)', async () => {
    const harness = setup();
    await harness.audio.unlock();

    const before = harness.context.createdNodes.length;
    harness.bus.publishUiMode('inventory');
    harness.bus.publishState(snapshotWithPhase(3));
    expect(harness.context.createdNodes.length).toBe(before);

    harness.bus.publishUiMode('game');
    harness.bus.publishState(snapshotWithPhase(3));
    expect(harness.context.createdNodes.length).toBeGreaterThan(before);

    harness.audio.dispose();
  });
});

describe('AudioSystem — extração sob pressão (WP1.1)', () => {
  function alarmState(heldMs: number, phase: 'alarm' | 'ready' | 'boarding' = 'alarm') {
    const totalMs =
      phase === 'alarm'
        ? EXTRACTION_ALARM_CONFIG.alarmDurationMs
        : phase === 'boarding'
          ? EXTRACTION_ALARM_CONFIG.boardingChannelMs
          : 0;
    return {
      extractionId: 'extraction-alarm',
      variant: 'alarm' as const,
      phase,
      heldMs,
      totalMs,
      remainingMs: Math.max(0, totalMs - heldMs),
      progress: totalMs > 0 ? Math.min(1, heldMs / totalMs) : 1,
      hostileWarning: phase === 'alarm',
      reinforcementWave: 0,
    };
  }

  it('toca a sirene local na cadência e não repete no mesmo bucket', async () => {
    const harness = setup();
    await harness.audio.unlock();

    const before = harness.context.createdNodes.length;
    harness.bus.emit('extraction:state', alarmState(0));
    const first = harness.context.createdNodes.length;
    expect(first).toBeGreaterThan(before);

    harness.bus.emit('extraction:state', alarmState(120));
    expect(harness.context.createdNodes.length).toBe(first);

    harness.clock.advance(EXTRACTION_ALARM_CONFIG.sirenCadenceMs);
    harness.bus.emit(
      'extraction:state',
      alarmState(EXTRACTION_ALARM_CONFIG.sirenCadenceMs),
    );
    expect(harness.context.createdNodes.length).toBeGreaterThan(first);

    harness.audio.dispose();
  });

  it('confirma a extração liberada e o embarque com o canal curto', async () => {
    const harness = setup();
    await harness.audio.unlock();

    harness.bus.emit('extraction:state', alarmState(0));
    const afterAlarm = harness.context.createdNodes.length;

    harness.bus.emit('extraction:state', alarmState(0, 'ready'));
    expect(harness.context.createdNodes.length).toBeGreaterThan(afterAlarm);

    const afterReady = harness.context.createdNodes.length;
    harness.bus.emit('extraction:state', alarmState(200, 'boarding'));
    expect(harness.context.createdNodes.length).toBeGreaterThan(afterReady);

    harness.audio.dispose();
  });

  it('silencioso continua usando os pulsos do beacon e aceita null', async () => {
    const harness = setup();
    await harness.audio.unlock();

    const before = harness.context.createdNodes.length;
    harness.bus.emit('extraction:state', {
      extractionId: 'extraction-silent',
      variant: 'silent',
      phase: 'boarding',
      heldMs: 0,
      totalMs: 3_000,
      remainingMs: 3_000,
      progress: 0,
      hostileWarning: false,
      reinforcementWave: 0,
    });
    expect(harness.context.createdNodes.length).toBeGreaterThan(before);

    expect(() => {
      harness.bus.emit('extraction:state', null);
    }).not.toThrow();

    harness.audio.dispose();
  });
});

describe('WP2.2 — áudio das anomalias', () => {
  it('mapeia família/fase para a chave procedural certa', () => {
    expect(anomalySfxKey('electric', 'telegraph')).toBe('anomaly_electric_hum');
    expect(anomalySfxKey('electric', 'idle')).toBe('anomaly_electric_hum');
    expect(anomalySfxKey('electric', 'active')).toBe('anomaly_electric_discharge');
    expect(anomalySfxKey('thermal', 'telegraph')).toBe('anomaly_thermal_crackle');
    expect(anomalySfxKey('thermal', 'active')).toBe('anomaly_thermal_burst');
    expect(anomalySfxKey('thermal', 'desconhecida')).toBe('anomaly_thermal_crackle');
    expect(anomalySfxIntervalMs('active')).toBeLessThan(
      anomalySfxIntervalMs('idle'),
    );
  });

  it('é no-op seguro sem AudioContext', () => {
    const harness = setup({ context: null });
    expect(() => {
      harness.bus.emit('audio:anomaly', {
        kind: 'electric',
        phase: 'active',
        intensity: 0.8,
        x: 300,
        y: 460,
      });
      harness.bus.emit('audio:anomaly', {
        kind: 'thermal',
        phase: 'telegraph',
        intensity: 0,
      });
    }).not.toThrow();
    expect(harness.audio.getMixState().contextState).toBe('none');
    harness.audio.dispose();
  });

  it('toca descarga com posição e respeita a cadência por fase', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const before = harness.context.createdNodes.length;

    const emit = (phase: 'idle' | 'telegraph' | 'active' | 'cooldown', intensity = 0.7) =>
      harness.bus.emit('audio:anomaly', {
        kind: 'electric',
        phase,
        intensity,
        x: 300,
        y: 460,
      });

    emit('active');
    const first = harness.context.createdNodes.length;
    expect(first).toBeGreaterThan(before);

    // Mesma fase dentro da janela: gate bloqueia.
    emit('active');
    expect(harness.context.createdNodes.length).toBe(first);

    harness.clock.advance(anomalySfxIntervalMs('active'));
    emit('active');
    expect(harness.context.createdNodes.length).toBeGreaterThan(first);

    // Intensidade zero em repouso não gera zumbido.
    const afterBursts = harness.context.createdNodes.length;
    emit('idle', 0);
    expect(harness.context.createdNodes.length).toBe(afterBursts);

    harness.audio.dispose();
  });

  it('todas as chaves de anomalia têm receita renderizável', async () => {
    const harness = setup();
    await harness.audio.unlock();
    for (const key of [
      'anomaly_electric_hum',
      'anomaly_electric_discharge',
      'anomaly_thermal_crackle',
      'anomaly_thermal_burst',
    ] as const) {
      expect(harness.audio.play(key), key).toBe(true);
    }
    harness.audio.dispose();
  });
});

describe('WP2.3/C2 — áudio dos hazards de bioma via audio:sfx', () => {
  const NEW_KEYS = ['water_shock', 'gas_hiss', 'glass_break'] as const;

  it('é no-op seguro sem AudioContext', () => {
    const harness = setup({ context: null });
    expect(() => {
      for (const key of NEW_KEYS) {
        harness.bus.emit('audio:sfx', { key, volume: 0.7, x: 100, y: 200 });
      }
    }).not.toThrow();
    expect(harness.audio.getMixState().contextState).toBe('none');
    harness.audio.dispose();
  });

  it('toca as 3 chaves procedurais pelo evento existente audio:sfx', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const before = harness.context.createdNodes.length;

    for (const key of NEW_KEYS) {
      harness.bus.emit('audio:sfx', { key, volume: 0.8, x: 320, y: 460 });
    }

    expect(harness.context.createdNodes.length).toBeGreaterThan(before + 3);
    harness.audio.dispose();
  });

  it('play() direto devolve true para as novas chaves', async () => {
    const harness = setup();
    await harness.audio.unlock();
    for (const key of NEW_KEYS) {
      expect(harness.audio.play(key), key).toBe(true);
    }
    harness.audio.dispose();
  });
});

describe('WP4.11 — pista sonora de proximidade do gatilho secreto', () => {
  it('toca zumbido/faísca baixo ao aproximar e respeita throttle por bucket de distância', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const spy = vi.spyOn(harness.audio, 'play');

    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 80,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBe('anomaly_electric_hum');
    const nearOptions = spy.mock.calls[0]?.[1];
    expect(nearOptions?.volume).toBeGreaterThan(0);
    expect(nearOptions?.volume).toBeLessThanOrEqual(0.3);
    expect(nearOptions?.x).toBe(300);
    expect(nearOptions?.y).toBe(400);

    // Mesmo bucket: não repete.
    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 80,
    });
    expect(spy).toHaveBeenCalledTimes(1);

    // Passou o intervalo mínimo da distância: toca de novo.
    harness.clock.advance(200);
    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 80,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    harness.clock.advance(900);
    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 80,
    });
    expect(spy).toHaveBeenCalledTimes(2);

    // Fora do alcance: silêncio total (sem chamar play).
    const callsBeforeFar = spy.mock.calls.length;
    harness.clock.advance(5000);
    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 400,
    });
    expect(spy.mock.calls.length).toBe(callsBeforeFar);

    // Em overlay de UI: silêncio.
    harness.bus.publishUiMode('inventory');
    harness.bus.emit('audio:silent-trigger', {
      kind: 'lever',
      x: 300,
      y: 400,
      distancePx: 80,
    });
    expect(spy.mock.calls.length).toBe(callsBeforeFar);

    harness.audio.dispose();
  });

  it('quanto mais perto, maior o volume da pista (atenuação por distância)', async () => {
    const near = setup();
    await near.audio.unlock();
    const nearSpy = vi.spyOn(near.audio, 'play');
    near.bus.emit('audio:silent-trigger', {
      kind: 'hacker',
      x: 100,
      y: 100,
      distancePx: 30,
    });
    expect(nearSpy).toHaveBeenCalledTimes(1);
    expect(nearSpy.mock.calls[0]?.[0]).toBe('beacon_hum');
    const nearVolume = nearSpy.mock.calls[0]?.[1]?.volume ?? 0;

    const far = setup();
    await far.audio.unlock();
    const farSpy = vi.spyOn(far.audio, 'play');
    far.bus.emit('audio:silent-trigger', {
      kind: 'hacker',
      x: 100,
      y: 100,
      distancePx: 300,
    });
    expect(farSpy).toHaveBeenCalledTimes(1);
    const farVolume = farSpy.mock.calls[0]?.[1]?.volume ?? 0;

    expect(nearVolume).toBeGreaterThan(farVolume);
    expect(farVolume).toBeGreaterThan(0);
    expect(nearVolume).toBeLessThanOrEqual(0.3);

    near.audio.dispose();
    far.audio.dispose();
  });

  it('sem distancePx deriva do snapshot do jogador e ignora sem snapshot', async () => {
    const harness = setup();
    await harness.audio.unlock();
    const spy = vi.spyOn(harness.audio, 'play');

    harness.bus.emit('audio:silent-trigger', {
      kind: 'override',
      x: 300,
      y: 400,
    });
    expect(spy).not.toHaveBeenCalled();

    const snapshot = snapshotWithPhase(1);
    snapshot.player.position = { x: 300, y: 400 };
    harness.bus.publishState(snapshot);
    harness.bus.emit('audio:silent-trigger', {
      kind: 'override',
      x: 340,
      y: 400,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBe('anomaly_electric_hum');
    harness.audio.dispose();
  });
});
