/**
 * Mixer de áudio do Side Extraction v0.1 (Web Audio API).
 *
 * Grafo:
 *
 *   sfx ──────────────┐
 *                     ├─ master ─ compressor ─ destination
 *   ambience ─ duck ──┘
 *
 * - `sfx` e `ambience` são os dois barramentos controlados pela UI;
 * - `duck` fica ENTRE ambiência e master: abaixar overlays nunca sobrescreve o
 *   slider do jogador (lição do skill `audio-design`);
 * - `master` só carrega o mute;
 * - o compressor no master é rede de segurança contra picos, não mixer.
 *
 * Conformidade com autoplay: NENHUM `AudioContext` é criado no topo do módulo
 * nem no construtor. O contexto nasce no primeiro gesto real (pointerdown/
 * keydown capturados na janela) via `unlock()`. Antes disso `play()` devolve
 * `false` em silêncio. Sem `AudioContext` (jsdom/testes/SSR) o sistema é um
 * no-op seguro.
 *
 * Toda a matemática de volume/ducking/variação vem de `src/shared/audio.ts`;
 * a síntese vem de `src/game/audio/proceduralSfx.ts`. Este arquivo é a única
 * fronteira com a API de áudio do navegador.
 */
import {
  AUDIO_STORAGE_KEY,
  DUCK_RELEASE_MS,
  DUCK_ATTACK_MS,
  clamp01,
  duckTargetForMode,
  parseAudioSettings,
  serializeAudioSettings,
  sliderToGain,
  anomalySfxIntervalMs,
  anomalySfxKey,
  variationForKey,
  type AudioBusId,
  type AudioChannelSettings,
  type SfxKey,
} from '../../shared/audio';
import type { GameEventMap, ToastPayload } from '../../shared/events';
import { gameBus, type GameBus } from '../../shared/gameBus';
import {
  dangerPhaseTuning,
  normalizeDangerPhase,
  shouldPlaySiren,
  sirenIntervalForPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import {
  EXTRACTION_ALARM_CONFIG,
  type ExtractionPhase,
} from '../../shared/extractionAlarm';
import {
  silentTriggerCueFor,
  silentTriggerCueIntervalMs,
  silentTriggerCueVolume,
} from '../../shared/silentExtractionMath';
import type { GameState, UiMode } from '../../shared/state';
import { playProceduralSfx } from '../audio/proceduralSfx';

/** Armazenamento mínimo aceito (o `localStorage` real satisfaz). */
export interface AudioStoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Alvo de gestos de desbloqueio (a `window` real satisfaz). */
export interface AudioGestureTarget {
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

export interface AudioSystemOptions {
  readonly bus?: GameBus;
  /** Default: `localStorage` quando existe; `null` desliga a persistência. */
  readonly storage?: AudioStoragePort | null;
  /** Default: `window.AudioContext`; devolver `null` deixa o sistema mudo. */
  readonly createContext?: () => AudioContext | null;
  /** Fonte de aleatoriedade para variação/crepitar (injetável nos testes). */
  readonly random?: () => number;
  /** Relógio em ms para throttles (injetável nos testes). */
  readonly now?: () => number;
  /** Alvo dos listeners de gesto; `null` desliga o auto-unlock. */
  readonly gestureTarget?: AudioGestureTarget | null;
  /** Override de configurações (testes/preview). */
  readonly initialSettings?: Partial<AudioChannelSettings>;
}

/** Visão observável do mixer (debug/HUD/testes). */
export interface AudioMixState {
  readonly contextState: AudioContextState | 'none';
  readonly muted: boolean;
  readonly sfxSlider: number;
  readonly ambienceSlider: number;
  readonly masterGain: number;
  readonly sfxGain: number;
  readonly ambienceGain: number;
  readonly duckGain: number;
  readonly ambienceActive: boolean;
}

interface AmbienceHandle {
  readonly fade: GainNode;
  readonly sources: AudioScheduledSourceNode[];
  /**
   * WP1.2: barramento do drone de tensão (inicia mudo e sobe por fase). `null`
   * quando o contexto fake não expõe os nós necessários.
   */
  readonly tension: GainNode | null;
}

type AudioContextConstructor = new () => AudioContext;

const GESTURE_EVENTS = ['pointerdown', 'keydown'] as const;
const FIRE_CRACKLE_MIN_INTERVAL_MS = 95;
const HURT_MIN_INTERVAL_MS = 190;
const BEACON_HUM_MAX_DISTANCE_PX = 620;
const EXTRACTION_PULSE_BUCKET_MS = 700;

/**
 * Gate por chave: 6 pellets da shotgun no mesmo alvo não podem virar 6
 * impactos sobrepostos. O primeiro toca; o resto cai dentro da janela.
 */
const SFX_MIN_INTERVAL_MS: Partial<Record<SfxKey, number>> = {
  impact_flesh: 45,
  impact_metal: 42,
  footstep_light: 90,
  footstep_heavy: 100,
  water_shock: 160,
  gas_hiss: 500,
  glass_break: 120,
};

function defaultCreateContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const candidate = window as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  const Ctor = candidate.AudioContext ?? candidate.webkitAudioContext;
  if (!Ctor) {
    return null;
  }

  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function defaultStorage(): AudioStoragePort | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function mergeSettings(
  base: AudioChannelSettings,
  override: Partial<AudioChannelSettings> | undefined,
): AudioChannelSettings {
  if (!override) {
    return base;
  }

  return {
    muted:
      typeof override.muted === 'boolean' ? override.muted : base.muted,
    sfx:
      typeof override.sfx === 'number'
        ? clamp01(override.sfx)
        : base.sfx,
    ambience:
      typeof override.ambience === 'number'
        ? clamp01(override.ambience)
        : base.ambience,
  };
}

/** Sobe/desce um `AudioParam` com um ramp curto (sem clique). */
function rampParam(param: AudioParam, value: number, now: number, seconds = 0.02): void {
  try {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + seconds);
  } catch {
    param.value = value;
  }
}

export class AudioSystem {
  private readonly bus: GameBus;
  private readonly storage: AudioStoragePort | null;
  private readonly createContext: () => AudioContext | null;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly gestureTarget: AudioGestureTarget | null;
  private readonly unsubscribers: Array<() => void> = [];
  private readonly onGesture = (): void => {
    void this.unlock();
  };

  private settings: AudioChannelSettings;
  private context: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private duckBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;

  private gestureSeen = false;
  private ambienceRequested = false;
  private ambience: AmbienceHandle | null = null;
  private disposed = false;

  private duckLevel: number;
  private lastFireAt = -Infinity;
  private lastHurtAt = -Infinity;
  private lastBeaconHumAt = -Infinity;
  private lastExtractionId: string | null = null;
  private lastExtractionBucket = -1;
  /** WP1.1: última fase de extração publicada (transições de áudio). */
  private lastExtractionPhase: ExtractionPhase | null = null;
  /** WP2.2: gate por família/fase para zumbido e descarga de anomalias. */
  private readonly lastAnomalyAt = new Map<string, number>();
  /** WP1.2: fase de perigo corrente e instante da última sirene distante. */
  private dangerPhase: DangerPhase = 1;
  private lastSirenAt = -Infinity;
  /** WP4.11: último instante da pista sonora do gatilho secreto. */
  private lastSilentTriggerAt = -Infinity;
  private readonly lastPlayAt = new Map<SfxKey, number>();

  constructor(options: AudioSystemOptions = {}) {
    this.bus = options.bus ?? gameBus;
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.createContext = options.createContext ?? defaultCreateContext;
    this.random = options.random ?? Math.random;
    this.now =
      options.now ??
      ((): number =>
        typeof performance !== 'undefined' ? performance.now() : Date.now());
    this.gestureTarget =
      options.gestureTarget === undefined
        ? typeof window !== 'undefined'
          ? window
          : null
        : options.gestureTarget;

    let stored: AudioChannelSettings;
    try {
      stored = parseAudioSettings(
        this.storage ? this.storage.getItem(AUDIO_STORAGE_KEY) : null,
      );
    } catch {
      stored = parseAudioSettings(null);
    }
    this.settings = mergeSettings(stored, options.initialSettings);
    this.duckLevel = duckTargetForMode(this.bus.getUiMode());

    if (this.gestureTarget) {
      for (const type of GESTURE_EVENTS) {
        this.gestureTarget.addEventListener(type, this.onGesture, {
          passive: true,
          capture: true,
        });
      }
    }

    this.subscribe();
    this.bus.publishAudio(this.settings);
  }

  /* ---------------------------------------------------------------------- */
  /* API pública                                                             */
  /* ---------------------------------------------------------------------- */

  getSettings(): AudioChannelSettings {
    return { ...this.settings };
  }

  /** Fase de perigo atual do mixer (WP1.2). */
  getDangerPhase(): DangerPhase {
    return this.dangerPhase;
  }

  /**
   * WP1.2: aplica a fase de perigo ao drone de tensão. Idempotente: só mexe no
   * áudio quando a fase realmente muda. A sirene distante é disparada pelo
   * snapshot (cadência em `DANGER_PHASE_TUNING[3].sirenIntervalMs`).
   */
  setDangerPhase(value: unknown): void {
    if (this.disposed) {
      return;
    }
    const phase = normalizeDangerPhase(value);
    if (phase === this.dangerPhase) {
      return;
    }
    this.dangerPhase = phase;
    this.applyDangerTension();
  }

  getMixState(): AudioMixState {
    return {
      contextState: this.context?.state ?? 'none',
      muted: this.settings.muted,
      sfxSlider: this.settings.sfx,
      ambienceSlider: this.settings.ambience,
      masterGain: this.masterBus?.gain.value ?? 0,
      sfxGain: this.sfxBus?.gain.value ?? 0,
      ambienceGain: this.ambienceBus?.gain.value ?? 0,
      duckGain: this.duckBus?.gain.value ?? this.duckLevel,
      ambienceActive: this.ambience !== null,
    };
  }

  /**
   * Cria/retoma o `AudioContext`. Chamado pelos listeners de gesto; também é
   * público para smoke tests. Devolve `true` quando o contexto está rodando.
   */
  async unlock(): Promise<boolean> {
    if (this.disposed) {
      return false;
    }

    this.gestureSeen = true;
    const context = this.ensureContext();
    if (!context) {
      return false;
    }

    try {
      if (context.state === 'suspended') {
        await context.resume();
      }
    } catch {
      return false;
    }

    if (context.state !== 'running') {
      return false;
    }

    this.applyGains();
    if (this.ambienceRequested) {
      this.startAmbience();
    }
    return true;
  }

  /**
   * Toca uma chave do catálogo. Devolve `false` (sem lançar) quando o áudio
   * ainda não foi liberado, está mutado ou o contexto não existe.
   */
  play(
    key: SfxKey,
    options: {
      volume?: number;
      pitch?: number;
      pan?: number;
      x?: number;
      y?: number;
    } = {},
  ): boolean {
    if (this.disposed || this.settings.muted) {
      return false;
    }

    const minInterval = SFX_MIN_INTERVAL_MS[key];
    if (minInterval !== undefined) {
      const now = this.now();
      const last = this.lastPlayAt.get(key) ?? -Infinity;
      if (now - last < minInterval) {
        return false;
      }
      this.lastPlayAt.set(key, now);
    }

    const context = this.ensureContext();
    if (!context) {
      return false;
    }
    if (context.state !== 'running') {
      void this.resumeQuietly(context);
      return false;
    }

    const variation = variationForKey(key, this.random);
    const spatial = this.spatialMix(options.x, options.y);
    const volume =
      clamp01(options.volume ?? 1) *
      variation.volume *
      (spatial ? spatial.volume : 1);
    if (volume <= 0) {
      return false;
    }
    const pitch =
      typeof options.pitch === 'number' &&
      Number.isFinite(options.pitch) &&
      options.pitch > 0
        ? options.pitch
        : variation.pitch;
    const explicitPan =
      typeof options.pan === 'number' && Number.isFinite(options.pan)
        ? Math.min(1, Math.max(-1, options.pan))
        : null;
    const pan = explicitPan ?? spatial?.pan ?? variation.pan;

    const duration = playProceduralSfx({
      context,
      destination: this.sfxBus ?? context.destination,
      key,
      pitch,
      volume,
      pan,
    });

    return duration > 0;
  }

  /** Inicia o drone industrial (idempotente). */
  startAmbience(): void {
    if (this.disposed) {
      return;
    }
    this.ambienceRequested = true;

    if (this.ambience) {
      return;
    }

    const context = this.ensureContext();
    if (!context || context.state !== 'running' || !this.ambienceBus) {
      return;
    }

    try {
      this.ambience = this.buildAmbience(context, this.ambienceBus);
      this.applyDangerTension();
    } catch {
      this.ambience = null;
    }
  }

  /** Para o drone com fade curto (idempotente). */
  stopAmbience(): void {
    this.ambienceRequested = false;
    const handle = this.ambience;
    if (!handle || !this.context) {
      this.ambience = null;
      return;
    }

    const context = this.context;
    const now = context.currentTime;
    try {
      rampParam(handle.fade.gain, 0.0001, now, 0.4);
    } catch {
      // Fade é cosmético; o stop abaixo garante o silêncio.
    }

    for (const source of handle.sources) {
      try {
        source.stop(now + 0.45);
      } catch {
        // Fonte já parada/descartada pelo navegador.
      }
    }

    this.ambience = null;
  }

  setMuted(muted: boolean): void {
    if (this.disposed || this.settings.muted === muted) {
      return;
    }
    this.settings = { ...this.settings, muted };
    this.applyGains();
    this.persist();
    this.bus.publishAudio(this.settings);
  }

  setBusVolume(bus: AudioBusId, volume: number): void {
    if (this.disposed) {
      return;
    }
    const next = clamp01(volume);
    const current = bus === 'sfx' ? this.settings.sfx : this.settings.ambience;
    if (current === next) {
      return;
    }

    this.settings =
      bus === 'sfx'
        ? { ...this.settings, sfx: next }
        : { ...this.settings, ambience: next };
    this.applyGains();
    this.persist();
    this.bus.publishAudio(this.settings);
  }

  /** Desliga listeners, fontes e o contexto (idempotente). */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers.length = 0;

    if (this.gestureTarget) {
      for (const type of GESTURE_EVENTS) {
        this.gestureTarget.removeEventListener(type, this.onGesture, {
          capture: true,
        });
      }
    }

    this.stopAmbience();

    const context = this.context;
    for (const node of [
      this.masterBus,
      this.sfxBus,
      this.duckBus,
      this.ambienceBus,
    ]) {
      try {
        node?.disconnect();
      } catch {
        // Nó já desconectado.
      }
    }

    this.masterBus = null;
    this.sfxBus = null;
    this.duckBus = null;
    this.ambienceBus = null;
    this.context = null;

    if (context) {
      try {
        void context.close().catch(() => undefined);
      } catch {
        // Contexto já fechado.
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Grafo                                                                   */
  /* ---------------------------------------------------------------------- */

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.context) {
      return this.context;
    }
    // Sem gesto do usuário não criamos contexto (política de autoplay).
    if (!this.gestureSeen) {
      return null;
    }

    try {
      const context = this.createContext();
      if (!context) {
        return null;
      }
      this.context = context;
      this.buildGraph(context);
      return context;
    } catch {
      this.context = null;
      return null;
    }
  }

  private buildGraph(context: AudioContext): void {
    const master = context.createGain();
    let tail: AudioNode = master;

    if (typeof context.createDynamicsCompressor === 'function') {
      try {
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.18;
        master.connect(compressor);
        tail = compressor;
      } catch {
        tail = master;
      }
    }

    tail.connect(context.destination);

    const sfx = context.createGain();
    sfx.connect(master);

    const duck = context.createGain();
    duck.connect(master);

    const ambience = context.createGain();
    ambience.connect(duck);

    this.masterBus = master;
    this.sfxBus = sfx;
    this.duckBus = duck;
    this.ambienceBus = ambience;

    const now = context.currentTime;
    duck.gain.setValueAtTime(this.duckLevel, now);
    this.applyGains();
  }

  private applyGains(): void {
    const context = this.context;
    if (!context) {
      return;
    }

    const now = context.currentTime;
    if (this.masterBus) {
      rampParam(this.masterBus.gain, this.settings.muted ? 0 : 1, now);
    }
    if (this.sfxBus) {
      rampParam(this.sfxBus.gain, sliderToGain(this.settings.sfx), now);
    }
    if (this.ambienceBus) {
      rampParam(this.ambienceBus.gain, sliderToGain(this.settings.ambience), now);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Ambiência industrial                                                    */
  /* ---------------------------------------------------------------------- */

  private buildAmbience(context: AudioContext, destination: GainNode): AmbienceHandle {
    const now = context.currentTime;
    const fade = context.createGain();
    fade.gain.setValueAtTime(0.0001, now);
    fade.gain.linearRampToValueAtTime(0.9, now + 1.6);
    fade.connect(destination);

    const sources: AudioScheduledSourceNode[] = [];

    // Ventilação metálica: ruído filtrado bem baixo, textura contínua.
    const noise = this.createAmbienceNoise(context);
    if (noise) {
      const low = context.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 330;
      low.Q.value = 0.7;
      const lowGain = context.createGain();
      lowGain.gain.value = 0.09;

      const band = context.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1180;
      band.Q.value = 1.1;
      const bandGain = context.createGain();
      bandGain.gain.value = 0.018;

      noise.connect(low);
      low.connect(lowGain);
      lowGain.connect(fade);
      noise.connect(band);
      band.connect(bandGain);
      bandGain.connect(fade);

      noise.start(now);
      sources.push(noise);
    }

    // Zumbido elétrico: 55/110 Hz + lâmpada fluorescente em 120 Hz.
    const hums: readonly { readonly freq: number; readonly gain: number }[] = [
      { freq: 55, gain: 0.05 },
      { freq: 110, gain: 0.022 },
      { freq: 120, gain: 0.008 },
      { freq: 240, gain: 0.004 },
    ];

    for (const hum of hums) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = hum.freq;
      gain.gain.value = hum.gain;
      oscillator.connect(gain);
      gain.connect(fade);
      oscillator.start(now);
      sources.push(oscillator);
    }

    // WP1.2: camada de tensão da fase de perigo. Nasce muda; `applyDangerTension`
    // sobe o ganho conforme o relógio entra em alerta/colapso.
    let tension: GainNode | null = null;
    try {
      tension = context.createGain();
      tension.gain.setValueAtTime(0, now);
      tension.connect(fade);

      const tensionVoices: readonly {
        readonly wave: OscillatorType;
        readonly freq: number;
        readonly gain: number;
      }[] = [
        { wave: 'sine', freq: 41.2, gain: 0.6 },
        { wave: 'triangle', freq: 61.7, gain: 0.28 },
        { wave: 'sine', freq: 82.4, gain: 0.12 },
      ];

      for (const voice of tensionVoices) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = voice.wave;
        oscillator.frequency.value = voice.freq;
        gain.gain.value = voice.gain;
        oscillator.connect(gain);
        gain.connect(tension);
        oscillator.start(now);
        sources.push(oscillator);
      }
    } catch {
      tension = null;
    }

    return { fade, sources, tension };
  }

  /**
   * Rampa o drone de tensão para o ganho da fase corrente. Sem ambiência ou
   * sem contexto, é no-op: o mixer continua válido antes do primeiro gesto.
   */
  private applyDangerTension(): void {
    const context = this.context;
    const handle = this.ambience;
    if (!context || !handle?.tension) {
      return;
    }

    const target = dangerPhaseTuning(this.dangerPhase).droneTensionGain;
    rampParam(handle.tension.gain, target, context.currentTime, 1.4);
  }

  private createAmbienceNoise(context: AudioContext): AudioBufferSourceNode | null {
    try {
      const seconds = 4;
      const length = Math.max(1, Math.floor(context.sampleRate * seconds));
      const buffer = context.createBuffer(1, length, context.sampleRate);
      const data = buffer.getChannelData(0);
      let previous = 0;
      for (let index = 0; index < data.length; index += 1) {
        const white = Math.random() * 2 - 1;
        // Ruído levemente "marrom": mais corpo, menos chiado.
        previous = (previous + 0.02 * white) / 1.02;
        data[index] = previous * 3.5 + white * 0.35;
      }

      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = 0.85;
      return source;
    } catch {
      return null;
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Eventos do jogo                                                         */
  /* ---------------------------------------------------------------------- */

  private subscribe(): void {
    this.unsubscribers.push(
      this.bus.on('audio:sfx', (payload) => {
        this.play(payload.key, payload);
      }),
      this.bus.on('audio:fire', (payload) => {
        this.handleFireIntensity(payload.intensity);
      }),
      this.bus.on('audio:anomaly', (payload) => {
        this.handleAnomaly(payload);
      }),
      this.bus.on('audio:silent-trigger', (payload) => {
        this.handleSilentTrigger(payload);
      }),
      this.bus.on('cmd:audio:setMute', (payload) => {
        this.setMuted(payload.muted);
      }),
      this.bus.on('cmd:audio:setBusVolume', (payload) => {
        this.setBusVolume(payload.bus, payload.volume);
      }),
      this.bus.on('ui:mode', (payload) => {
        this.handleUiMode(payload.mode);
      }),
      this.bus.on('run:started', () => {
        // WP1.2: run nova sempre recomeça na fase estável.
        this.dangerPhase = 1;
        this.lastSirenAt = -Infinity;
        this.lastSilentTriggerAt = -Infinity;
        this.startAmbience();
      }),
      this.bus.on('run:ended', () => {
        this.dangerPhase = 1;
        this.stopAmbience();
      }),
      this.bus.on('extraction:state', (state) => {
        this.handleExtractionState(state);
      }),
      this.bus.on('state:snapshot', (state) => {
        this.handleSnapshot(state);
      }),
      this.bus.on('combat:hit', (payload) => {
        if (payload.targetId === 'player') {
          this.handlePlayerHurt(payload.damage);
        }
      }),
      this.bus.on('combat:explosion', (payload) => {
        this.play('explosion', { volume: 0.95, x: payload.x, y: payload.y });
      }),
      this.bus.on('enemy:died', (payload) => {
        this.play('enemy_death', { volume: 0.8, x: payload.x, y: payload.y });
      }),
      this.bus.on('ui:toast', (payload) => {
        this.handleToast(payload);
      }),
    );
  }

  private handleUiMode(mode: UiMode): void {
    const target = duckTargetForMode(mode);
    this.duckLevel = target;

    const context = this.context;
    if (!context || !this.duckBus) {
      return;
    }

    const now = context.currentTime;
    const tauMs = target < 1 ? DUCK_ATTACK_MS : DUCK_RELEASE_MS;
    try {
      this.duckBus.gain.cancelScheduledValues(now);
      this.duckBus.gain.setTargetAtTime(target, now, tauMs / 3000);
    } catch {
      this.duckBus.gain.value = target;
    }
  }

  private handleFireIntensity(intensity: number): void {
    const value = clamp01(intensity);
    if (value <= 0 || this.disposed) {
      return;
    }

    const now = this.now();
    if (now - this.lastFireAt < FIRE_CRACKLE_MIN_INTERVAL_MS) {
      return;
    }
    this.lastFireAt = now;

    this.play('fire_crackle', {
      volume: 0.35 + value * 0.5,
      pitch: 0.85 + this.random() * 0.45,
    });
  }

  /**
   * WP2.2: zumbido/crepitar na telegrafia e repouso, descarga/estouro no
   * instante `active`. O gate por família evita que várias zonas sobrepostas
   * virem uma parede de som; `x`/`y` passam pela atenuação espacial de `play`.
   */
  private handleAnomaly(payload: GameEventMap['audio:anomaly']): void {
    if (this.disposed) {
      return;
    }
    const intensity = clamp01(payload.intensity);
    const burst = payload.phase === 'active';
    if (!burst && intensity <= 0) {
      return;
    }

    const gateKey = `${payload.kind}:${burst ? 'active' : 'ambient'}`;
    const now = this.now();
    const last = this.lastAnomalyAt.get(gateKey) ?? Number.NEGATIVE_INFINITY;
    if (now - last < anomalySfxIntervalMs(payload.phase)) {
      return;
    }
    this.lastAnomalyAt.set(gateKey, now);

    const key = anomalySfxKey(payload.kind, payload.phase);
    const variation = 0.04 * (this.random() * 2 - 1);
    this.play(key, {
      volume: burst ? 0.55 + intensity * 0.4 : 0.3 + intensity * 0.5,
      pitch: 1 + variation,
      x: payload.x,
      y: payload.y,
    });
  }

  /**
   * WP4.11: pista sonora sutil de proximidade do gatilho secreto. O pulso
   * mínimo cresce ao aproximar e é throttled por distância, sem spam.
   */
  private handleSilentTrigger(
    payload: GameEventMap['audio:silent-trigger'],
  ): void {
    if (this.disposed || this.bus.getUiMode() !== 'game') {
      return;
    }
    let distance = payload.distancePx;
    if (typeof distance !== 'number' || !Number.isFinite(distance)) {
      const player = this.bus.getSnapshot()?.player.position;
      if (!player) {
        return;
      }
      distance = Math.hypot(payload.x - player.x, payload.y - player.y);
    }
    const interval = silentTriggerCueIntervalMs(distance);
    if (!Number.isFinite(interval)) {
      return;
    }
    const now = this.now();
    if (now - this.lastSilentTriggerAt < interval) {
      return;
    }
    const volume = silentTriggerCueVolume(distance);
    if (volume <= 0) {
      return;
    }
    this.lastSilentTriggerAt = now;
    const cue = silentTriggerCueFor(payload.kind);
    this.play(cue.key, {
      volume,
      pitch: cue.pitch,
      x: payload.x,
      y: payload.y,
    });
  }

  private handlePlayerHurt(damage: number): void {
    const now = this.now();
    if (now - this.lastHurtAt < HURT_MIN_INTERVAL_MS) {
      return;
    }
    this.lastHurtAt = now;

    const severity = Number.isFinite(damage)
      ? Math.min(1, Math.max(0, damage / 55))
      : 0.4;
    this.play('player_hurt', { volume: 0.5 + severity * 0.45 });
  }

  private handleExtractionState(
    state: GameEventMap['extraction:state'],
  ): void {
    if (state === null) {
      this.lastExtractionId = null;
      this.lastExtractionBucket = -1;
      this.lastExtractionPhase = null;
      return;
    }

    if (state.phase === 'idle') {
      this.lastExtractionBucket = -1;
      this.lastExtractionPhase = 'idle';
      return;
    }

    if (state.extractionId !== this.lastExtractionId) {
      this.lastExtractionId = state.extractionId;
      this.lastExtractionBucket = -1;
      this.lastExtractionPhase = null;
    }

    const previousPhase = this.lastExtractionPhase;
    this.lastExtractionPhase = state.phase;

    // WP1.1: sinalizador = sirene local na cadência pura do módulo de extração.
    if (state.variant === 'alarm') {
      if (state.phase === 'alarm') {
        const cadence = Math.max(1, EXTRACTION_ALARM_CONFIG.sirenCadenceMs);
        const bucket = Math.floor(Math.max(0, state.heldMs) / cadence);
        if (bucket !== this.lastExtractionBucket) {
          this.lastExtractionBucket = bucket;
          const progress = clamp01(state.progress);
          this.play('siren_alarm', {
            volume: 0.58 + progress * 0.18,
            pitch: 0.97 + progress * 0.05,
            pan: this.random() < 0.5 ? -0.18 : 0.18,
          });
        }
        return;
      }

      if (state.phase === 'ready' && previousPhase === 'alarm') {
        // Extração liberada: confirmação curta acima do zumbido de fundo.
        this.play('beacon_pulse', { volume: 0.72, pitch: 1.16 });
        return;
      }

      if (state.phase === 'boarding' && previousPhase !== 'boarding') {
        this.play('beacon_hum', { volume: 0.32, pitch: 1.06 });
      }
      return;
    }

    // Modo silencioso (v0.4): pulsos do beacon acompanham o canal de 3 s.
    const bucket = Math.floor(
      Math.max(0, state.heldMs) / EXTRACTION_PULSE_BUCKET_MS,
    );
    if (bucket === this.lastExtractionBucket) {
      return;
    }
    this.lastExtractionBucket = bucket;

    const progress = clamp01(state.heldMs / Math.max(1, state.totalMs));
    this.play('beacon_pulse', {
      volume: 0.45 + progress * 0.4,
      pitch: 0.92 + progress * 0.22,
    });
  }

  /**
   * Beacon próximo faz um zumbido pulsado (10 Hz de snapshot). O canal ativo
   * já tem os pulsos próprios, então o hum fica em silêncio durante a extração.
   *
   * WP1.2: o mesmo snapshot carrega `run.dangerPhase`; é daqui que saem o drone
   * de tensão e a sirene distante (cadência própria, independente do beacon).
   */
  private handleSnapshot(state: GameState): void {
    this.setDangerPhase(state.run.dangerPhase);
    this.handleDangerSiren();

    if (state.run.status !== 'active') {
      return;
    }
    const proximity = state.run.extractionProximity;
    if (
      proximity === null ||
      !Number.isFinite(proximity) ||
      proximity > BEACON_HUM_MAX_DISTANCE_PX ||
      state.run.extractionChannelMs !== null
    ) {
      return;
    }

    const now = this.now();
    const closeness = 1 - clamp01(proximity / BEACON_HUM_MAX_DISTANCE_PX);
    const interval = 1500 - closeness * 550;
    if (now - this.lastBeaconHumAt < interval) {
      return;
    }
    this.lastBeaconHumAt = now;

    this.play('beacon_hum', {
      volume: 0.18 + closeness * 0.5,
      pitch: 0.9 + closeness * 0.22,
    });
  }

  /**
   * Sirene distante periódica do colapso (fase 3). A cadência vem do tuning
   * puro; overlays de UI pausam o aviso porque o relógio da raid também pausa.
   */
  private handleDangerSiren(): void {
    if (this.disposed || this.bus.getUiMode() !== 'game') {
      return;
    }
    if (sirenIntervalForPhase(this.dangerPhase) <= 0) {
      return;
    }

    const now = this.now();
    if (!shouldPlaySiren(this.dangerPhase, now - this.lastSirenAt)) {
      return;
    }
    this.lastSirenAt = now;

    this.play('siren_distant', {
      volume: 0.5,
      pan: this.random() < 0.5 ? -0.32 : 0.32,
      pitch: 0.94 + this.random() * 0.12,
    });
  }

  /** A economia fala pela UI (`ui:toast`); o som confirma a transação. */
  private handleToast(payload: ToastPayload): void {
    const message = payload.message;

    if (message.includes('Créditos insuficientes')) {
      this.play('trade_denied', { volume: 0.7 });
      return;
    }
    if (message.startsWith('Vendido')) {
      this.play('trade_sell', { volume: 0.8 });
      return;
    }
    if (message.startsWith('Comprado')) {
      this.play('trade_buy', { volume: 0.8 });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Infra                                                                   */
  /* ---------------------------------------------------------------------- */

  /**
   * Atenuação/pan simples a partir do snapshot de 10 Hz. Não é HRTF: é o
   * suficiente para um tiro do outro lado da sala soar longe e à esquerda.
   */
  private spatialMix(
    x: number | undefined,
    y: number | undefined,
  ): { readonly volume: number; readonly pan: number } | null {
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return null;
    }

    const player = this.bus.getSnapshot()?.player.position;
    if (!player) {
      return null;
    }

    const dx = x - player.x;
    const dy = y - player.y;
    const distance = Math.hypot(dx, dy);
    if (!Number.isFinite(distance)) {
      return null;
    }

    return {
      // Piso de 0,2: explosão distante continua audível como aviso tático.
      volume: 0.2 + 0.8 * (1 - Math.min(1, distance / 1500)),
      pan: Math.max(-0.55, Math.min(0.55, dx / 760)),
    };
  }

  private async resumeQuietly(context: AudioContext): Promise<void> {
    try {
      await context.resume();
    } catch {
      // Bloqueado até um novo gesto; o unlock da janela tentará de novo.
    }
  }

  private persist(): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(AUDIO_STORAGE_KEY, serializeAudioSettings(this.settings));
    } catch {
      // Storage cheio/bloqueado: o áudio continua em memória.
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Host global                                                                 */
/* -------------------------------------------------------------------------- */

let audioHost: AudioSystem | null = null;

/**
 * Instancia (uma vez) o mixer global do App Phaser. Chamado por `createGame`;
 * o `dispose` correspondente é `stopAudioHost` no destroy do jogo.
 */
export function startAudioHost(options: AudioSystemOptions = {}): AudioSystem {
  if (!audioHost) {
    audioHost = new AudioSystem(options);
  }
  return audioHost;
}

export function getAudioHost(): AudioSystem | null {
  return audioHost;
}

export function stopAudioHost(): void {
  audioHost?.dispose();
  audioHost = null;
}
