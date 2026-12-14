/**
 * Síntese procedural de SFX (Web Audio) do Side Extraction v0.1.
 *
 * A arquitetura separa DADOS (receitas declarativas, puras e testáveis) de
 * RENDERIZAÇÃO (osciladores/ruído/filtros/envelopes). Trocar uma chave por um
 * arquivo `.ogg/.mp3` no futuro é só registrar um buffer no `AudioSystem`:
 * a API `play(key)` e o catálogo `SfxKey` não mudam.
 *
 * Nenhum `AudioContext` é criado no topo do módulo; tudo recebe o contexto por
 * parâmetro. O som é montado em uma única voz (ganho + pan opcional), então
 * cada play é descartado sozinho quando as fontes terminam.
 */
import type { SfxKey } from '../../shared/audio';

/** Camada tonal: oscilador com envelope e varredura de frequência. */
export interface ToneLayer {
  readonly wave: OscillatorType;
  readonly freqStart: number;
  readonly freqEnd: number;
  readonly duration: number;
  readonly peak: number;
  readonly delay: number;
  readonly attack: number;
  readonly release: number;
}

/** Camada de ruído filtrado (impactos, tiros, vento, passos). */
export interface NoiseLayer {
  readonly filter: BiquadFilterType;
  readonly freqStart: number;
  readonly freqEnd: number;
  readonly q: number;
  readonly duration: number;
  readonly peak: number;
  readonly delay: number;
  readonly attack: number;
  readonly release: number;
}

export interface SfxRecipe {
  readonly tones: readonly ToneLayer[];
  readonly noises: readonly NoiseLayer[];
}

export interface SfxRenderOptions {
  readonly context: AudioContext;
  readonly destination: AudioNode;
  readonly key: SfxKey;
  /** Razão de frequência (1 = receita original). */
  readonly pitch?: number;
  /** Escala linear de volume (1 = receita original). */
  readonly volume?: number;
  /** −1..1; ignorado quando o contexto não suporta `StereoPannerNode`. */
  readonly pan?: number;
  /** Deslocamento inicial em segundos (default: `context.currentTime`). */
  readonly startAt?: number;
}

function tone(
  wave: OscillatorType,
  freqStart: number,
  freqEnd: number,
  duration: number,
  peak: number,
  delay = 0,
  attack = 0.004,
  release = Math.min(0.08, duration * 0.45),
): ToneLayer {
  return {
    wave,
    freqStart,
    freqEnd,
    duration,
    peak,
    delay,
    attack,
    release,
  };
}

function noise(
  duration: number,
  peak: number,
  freqStart: number,
  freqEnd = freqStart,
  options: {
    readonly filter?: BiquadFilterType;
    readonly q?: number;
    readonly delay?: number;
    readonly attack?: number;
    readonly release?: number;
  } = {},
): NoiseLayer {
  return {
    filter: options.filter ?? 'lowpass',
    freqStart,
    freqEnd,
    q: options.q ?? 0.9,
    duration,
    peak,
    delay: options.delay ?? 0,
    attack: options.attack ?? 0.003,
    release: options.release ?? Math.min(0.1, duration * 0.45),
  };
}

/**
 * Receitas do catálogo v0.1.
 *
 * Picos ficam abaixo de ~0,8 por camada; a soma de camadas de um único som
 * fica na casa de 1,0 e o compressor do master absorve picos de rajada.
 */
export const SFX_RECIPES = {
  /* ------------------------------- Combate ------------------------------- */
  pistol_shot: {
    tones: [
      tone('triangle', 210, 58, 0.16, 0.5),
      tone('sine', 120, 42, 0.2, 0.32),
    ],
    noises: [
      noise(0.05, 0.5, 5200, 2800, { filter: 'highpass', q: 0.7 }),
      noise(0.23, 0.6, 2600, 300, { q: 0.8 }),
    ],
  },
  smg_shot: {
    tones: [
      tone('triangle', 250, 72, 0.1, 0.36),
      tone('sine', 130, 50, 0.13, 0.24),
    ],
    noises: [
      noise(0.035, 0.4, 5600, 3200, { filter: 'highpass', q: 0.7 }),
      noise(0.14, 0.44, 3000, 420, { q: 0.85 }),
    ],
  },
  shotgun_shot: {
    tones: [
      tone('triangle', 150, 40, 0.28, 0.6),
      tone('sine', 90, 30, 0.32, 0.5),
    ],
    noises: [
      noise(0.07, 0.55, 6000, 3000, { filter: 'highpass', q: 0.7 }),
      noise(0.42, 0.72, 2400, 180, { q: 0.75 }),
      noise(0.5, 0.18, 900, 140, { delay: 0.05, q: 0.6 }),
    ],
  },
  pistol_shot_suppressed: {
    tones: [tone('triangle', 170, 80, 0.09, 0.2)],
    noises: [
      noise(0.09, 0.32, 1300, 520, { filter: 'bandpass', q: 1.4 }),
      noise(0.18, 0.14, 700, 300, { q: 0.8, delay: 0.02 }),
    ],
  },
  smg_shot_suppressed: {
    tones: [tone('triangle', 190, 90, 0.07, 0.18)],
    noises: [
      noise(0.075, 0.28, 1500, 600, { filter: 'bandpass', q: 1.5 }),
      noise(0.13, 0.11, 800, 320, { q: 0.8, delay: 0.015 }),
    ],
  },
  shotgun_shot_suppressed: {
    tones: [tone('triangle', 140, 60, 0.16, 0.28)],
    noises: [
      noise(0.16, 0.4, 1100, 340, { filter: 'bandpass', q: 1.2 }),
      noise(0.28, 0.16, 600, 200, { q: 0.7, delay: 0.03 }),
    ],
  },
  dry_fire: {
    tones: [tone('square', 1900, 900, 0.035, 0.16)],
    noises: [noise(0.03, 0.2, 4200, 2600, { filter: 'highpass', q: 1 })],
  },
  reload: {
    tones: [
      tone('square', 900, 620, 0.03, 0.1),
      tone('square', 760, 520, 0.03, 0.09, 0.24),
      tone('square', 640, 420, 0.035, 0.1, 0.6),
      tone('square', 1100, 700, 0.03, 0.09, 0.86),
    ],
    noises: [
      noise(0.05, 0.22, 2600, 1800, { filter: 'bandpass', q: 2.4 }),
      noise(0.06, 0.2, 2200, 1500, { filter: 'bandpass', q: 2.2, delay: 0.24 }),
      noise(0.07, 0.26, 3000, 2200, { filter: 'bandpass', q: 2.6, delay: 0.6 }),
      noise(0.05, 0.18, 3400, 2600, { filter: 'bandpass', q: 2.6, delay: 0.86 }),
    ],
  },
  impact_flesh: {
    tones: [tone('sine', 130, 62, 0.11, 0.3)],
    noises: [
      noise(0.12, 0.34, 700, 180, { q: 0.8 }),
      noise(0.05, 0.12, 1800, 900, { filter: 'bandpass', q: 1.2 }),
    ],
  },
  impact_metal: {
    tones: [
      tone('square', 2300, 1500, 0.05, 0.14),
      tone('sine', 900, 380, 0.13, 0.12),
    ],
    noises: [
      noise(0.08, 0.28, 3800, 2600, { filter: 'bandpass', q: 3 }),
      noise(0.14, 0.12, 1400, 700, { q: 0.9, delay: 0.01 }),
    ],
  },
  player_hurt: {
    tones: [
      tone('sawtooth', 190, 88, 0.28, 0.34, 0, 0.012, 0.12),
      tone('sine', 95, 60, 0.22, 0.18),
    ],
    noises: [noise(0.18, 0.24, 900, 300, { q: 0.8, attack: 0.005 })],
  },
  enemy_death: {
    tones: [
      tone('sawtooth', 210, 55, 0.5, 0.32, 0, 0.01, 0.2),
      tone('triangle', 140, 45, 0.55, 0.2, 0.03),
    ],
    noises: [noise(0.34, 0.22, 800, 140, { q: 0.7 })],
  },
  player_death: {
    tones: [
      tone('sawtooth', 150, 34, 1.1, 0.36, 0, 0.01, 0.4),
      tone('sine', 62, 24, 1.0, 0.3, 0.04),
    ],
    noises: [
      noise(0.85, 0.26, 520, 80, { q: 0.6 }),
      noise(0.4, 0.1, 1600, 500, { filter: 'bandpass', q: 0.8, delay: 0.02 }),
    ],
  },

  /* ----------------------------- Mobilidade ------------------------------ */
  footstep_light: {
    tones: [tone('sine', 128, 82, 0.05, 0.1)],
    noises: [
      noise(0.075, 0.2, 1200, 520, { filter: 'bandpass', q: 1.1 }),
    ],
  },
  footstep_heavy: {
    tones: [tone('sine', 96, 56, 0.09, 0.24)],
    noises: [noise(0.12, 0.32, 820, 240, { q: 0.8 })],
  },
  jump: {
    tones: [tone('sine', 220, 330, 0.09, 0.1, 0, 0.01, 0.05)],
    noises: [
      noise(0.15, 0.16, 700, 1800, { filter: 'bandpass', q: 0.9 }),
    ],
  },
  land: {
    tones: [tone('sine', 105, 44, 0.15, 0.32)],
    noises: [
      noise(0.16, 0.36, 620, 150, { q: 0.75 }),
      noise(0.08, 0.12, 1800, 900, { filter: 'bandpass', q: 1.1 }),
    ],
  },
  grapple_fire: {
    tones: [
      tone('square', 900, 300, 0.08, 0.16, 0, 0.003, 0.04),
      tone('triangle', 320, 180, 0.14, 0.12, 0.02),
    ],
    noises: [
      noise(0.2, 0.2, 1500, 3000, { filter: 'bandpass', q: 1.1 }),
    ],
  },
  grapple_attach: {
    tones: [
      tone('triangle', 720, 430, 0.07, 0.18),
      tone('sine', 1600, 1200, 0.1, 0.09),
    ],
    noises: [
      noise(0.1, 0.24, 2900, 2200, { filter: 'bandpass', q: 3 }),
    ],
  },
  grapple_reel: {
    tones: [tone('square', 420, 390, 0.04, 0.05)],
    noises: [
      noise(0.05, 0.12, 3200, 2600, { filter: 'bandpass', q: 4 }),
    ],
  },

  /* ------------------------------- Ambiente ------------------------------ */
  explosion: {
    tones: [
      tone('sine', 88, 28, 0.78, 0.62, 0, 0.005, 0.3),
      tone('triangle', 150, 40, 0.5, 0.3),
    ],
    noises: [
      noise(0.9, 0.72, 1300, 120, { q: 0.7 }),
      noise(1.2, 0.2, 520, 80, { q: 0.55, delay: 0.08, release: 0.5 }),
    ],
  },
  fire_crackle: {
    tones: [],
    noises: [
      noise(0.03, 0.12, 2200, 1600, { filter: 'highpass', q: 1.2 }),
      noise(0.025, 0.1, 3200, 2400, {
        filter: 'highpass',
        q: 1.2,
        delay: 0.11,
      }),
      noise(0.045, 0.13, 900, 500, {
        filter: 'bandpass',
        q: 1.4,
        delay: 0.2,
      }),
    ],
  },

  /* ---------------------- WP2.2: anomalias ambientais ------------------- */
  /** Zumbido elétrico: 60/120 Hz + chiado em banda, severo mas contínuo. */
  anomaly_electric_hum: {
    tones: [
      tone('sine', 120, 116, 0.7, 0.07, 0, 0.18, 0.24),
      tone('triangle', 240, 232, 0.7, 0.035, 0, 0.2, 0.25),
      tone('sine', 60, 58, 0.7, 0.05, 0, 0.2, 0.25),
    ],
    noises: [
      noise(0.7, 0.02, 1900, 1500, {
        filter: 'bandpass',
        q: 1.6,
        attack: 0.2,
        release: 0.25,
      }),
    ],
  },
  /** Descarga elétrica: estalo agudo + cauda de arco voltaico. */
  anomaly_electric_discharge: {
    tones: [
      tone('square', 1800, 420, 0.12, 0.16, 0, 0.003, 0.07),
      tone('sawtooth', 620, 180, 0.2, 0.12, 0.01, 0.004, 0.12),
    ],
    noises: [
      noise(0.09, 0.3, 5200, 2600, { filter: 'highpass', q: 1.1 }),
      noise(0.24, 0.18, 2400, 700, { filter: 'bandpass', q: 1.4, delay: 0.02 }),
    ],
  },
  /** Crepitar térmico: estalos secos e quentes, sem tom musical. */
  anomaly_thermal_crackle: {
    tones: [],
    noises: [
      noise(0.04, 0.14, 1400, 700, { filter: 'bandpass', q: 1.6 }),
      noise(0.03, 0.12, 2400, 1300, {
        filter: 'highpass',
        q: 1.1,
        delay: 0.13,
      }),
      noise(0.05, 0.1, 800, 420, { filter: 'bandpass', q: 1.4, delay: 0.27 }),
    ],
  },
  /** Estouro térmico: whoosh grave + corpo de ruído quente. */
  anomaly_thermal_burst: {
    tones: [tone('sine', 110, 42, 0.5, 0.28, 0, 0.008, 0.24)],
    noises: [
      noise(0.55, 0.34, 1000, 180, { q: 0.8, attack: 0.01, release: 0.3 }),
      noise(0.2, 0.12, 2600, 900, { filter: 'bandpass', q: 1.2, delay: 0.02 }),
    ],
  },

  /* ------------------ WP2.3/C2: hazards de bioma ------------------------- */
  /** Descarga da água eletrificada: estalo elétrico agudo + baque úmido. */
  water_shock: {
    tones: [
      tone('square', 1600, 320, 0.14, 0.18, 0, 0.003, 0.08),
      tone('sawtooth', 520, 140, 0.24, 0.14, 0.012, 0.004, 0.14),
      tone('sine', 96, 48, 0.2, 0.12, 0, 0.006, 0.1),
    ],
    noises: [
      noise(0.08, 0.3, 5200, 2400, { filter: 'highpass', q: 1.1 }),
      noise(0.26, 0.18, 2200, 600, { filter: 'bandpass', q: 1.3, delay: 0.02 }),
    ],
  },
  /** Chiado de vazamento de gás: ruído agudo contínuo com cauda curta. */
  gas_hiss: {
    tones: [tone('sine', 340, 300, 0.55, 0.025, 0, 0.12, 0.3)],
    noises: [
      noise(0.5, 0.16, 2600, 3200, {
        filter: 'highpass',
        q: 0.9,
        attack: 0.06,
        release: 0.28,
      }),
      noise(0.42, 0.07, 760, 900, {
        filter: 'bandpass',
        q: 1.6,
        delay: 0.03,
        attack: 0.08,
        release: 0.24,
      }),
    ],
  },
  /** Quebra de vitrine: estalo + estilhaços metálicos em sequência curta. */
  glass_break: {
    tones: [
      tone('triangle', 2400, 1700, 0.08, 0.14, 0, 0.002, 0.05),
      tone('sine', 3100, 2600, 0.1, 0.09, 0.05, 0.002, 0.06),
      tone('triangle', 1900, 1400, 0.12, 0.08, 0.11, 0.002, 0.08),
      tone('sine', 2750, 2200, 0.09, 0.06, 0.17, 0.002, 0.06),
    ],
    noises: [
      noise(0.06, 0.34, 6400, 3600, { filter: 'highpass', q: 1.2 }),
      noise(0.22, 0.2, 5200, 2100, {
        filter: 'bandpass',
        q: 1.5,
        delay: 0.03,
      }),
      noise(0.16, 0.1, 3200, 1400, {
        filter: 'highpass',
        q: 1.1,
        delay: 0.12,
      }),
    ],
  },

  /* ------------------------------- Extração ------------------------------ */
  beacon_pulse: {
    tones: [
      tone('sine', 880, 840, 0.16, 0.16, 0, 0.006, 0.1),
      tone('sine', 1320, 1260, 0.1, 0.06, 0.02, 0.004, 0.07),
    ],
    noises: [],
  },
  beacon_hum: {
    tones: [
      tone('sine', 110, 108, 1.25, 0.085, 0, 0.3, 0.4),
      tone('sine', 220, 216, 1.25, 0.04, 0, 0.3, 0.4),
      tone('sine', 60, 58, 1.25, 0.07, 0, 0.25, 0.4),
    ],
    noises: [
      noise(1.1, 0.025, 950, 780, {
        filter: 'bandpass',
        q: 0.8,
        attack: 0.3,
        release: 0.35,
      }),
    ],
  },
  /**
   * WP1.2: sirene distante de colapso. Duas vozes defasadas (tom alto-abafado
   * com vibrato lento) e uma cauda de ruído filtrado dão a leitura de "veio de
   * outro corredor" sem asset novo.
   */
  siren_distant: {
    tones: [
      tone('sine', 520, 430, 1.6, 0.11, 0, 0.5, 0.7),
      tone('sine', 700, 610, 1.35, 0.055, 0.12, 0.4, 0.6),
      tone('triangle', 260, 214, 1.7, 0.05, 0, 0.6, 0.7),
    ],
    noises: [
      noise(1.5, 0.035, 520, 320, {
        filter: 'lowpass',
        q: 0.7,
        attack: 0.5,
        release: 0.7,
      }),
    ],
  },
  /**
   * WP1.1: sirene LOCAL do sinalizador de extração. Diferente da distante,
   * sobe e desce com presença (sawtooth + square uma oitava acima) e tem um
   * estalo de relé no ataque — o alarme vem do terminal ao lado, não do fundo.
   */
  siren_alarm: {
    tones: [
      tone('sawtooth', 380, 760, 0.42, 0.2, 0, 0.03, 0.12),
      tone('sawtooth', 760, 500, 0.55, 0.11, 0.42, 0.03, 0.2),
      tone('square', 190, 380, 0.42, 0.08, 0, 0.03, 0.12),
      tone('sine', 950, 620, 0.55, 0.06, 0.42, 0.04, 0.2),
    ],
    noises: [
      noise(0.07, 0.12, 2800, 1400, {
        filter: 'bandpass',
        q: 1.8,
      }),
      noise(0.5, 0.03, 1100, 600, {
        filter: 'lowpass',
        q: 0.8,
        attack: 0.08,
        release: 0.3,
      }),
    ],
  },

  /* --------------------------------- UI ---------------------------------- */
  ui_click: {
    tones: [tone('square', 1700, 1500, 0.03, 0.09)],
    noises: [noise(0.02, 0.05, 3600, 2600, { filter: 'highpass', q: 1 })],
  },
  ui_drag: {
    tones: [],
    noises: [
      noise(0.05, 0.05, 1400, 1100, { filter: 'bandpass', q: 1.5 }),
    ],
  },
  ui_drop: {
    tones: [tone('sine', 520, 230, 0.05, 0.12)],
    noises: [noise(0.045, 0.07, 1200, 600, { q: 0.9 })],
  },
  ui_sort: {
    tones: [
      tone('square', 1500, 1400, 0.03, 0.07),
      tone('square', 1650, 1500, 0.03, 0.06, 0.06),
      tone('square', 1800, 1650, 0.03, 0.06, 0.12),
    ],
    noises: [],
  },
  ui_denied: {
    tones: [
      tone('square', 230, 190, 0.1, 0.1),
      tone('square', 175, 145, 0.12, 0.09, 0.11),
    ],
    noises: [],
  },
  trade_buy: {
    tones: [
      tone('sine', 660, 880, 0.09, 0.12, 0, 0.004, 0.05),
      tone('sine', 990, 1180, 0.1, 0.09, 0.08, 0.004, 0.06),
    ],
    noises: [noise(0.025, 0.04, 4200, 3000, { filter: 'highpass', q: 1 })],
  },
  trade_sell: {
    tones: [
      tone('sine', 880, 660, 0.09, 0.12, 0, 0.004, 0.05),
      tone('sine', 590, 520, 0.1, 0.09, 0.08, 0.004, 0.06),
    ],
    noises: [noise(0.025, 0.04, 3000, 2200, { filter: 'highpass', q: 1 })],
  },
  trade_denied: {
    tones: [
      tone('sawtooth', 140, 118, 0.2, 0.13, 0, 0.006, 0.08),
      tone('square', 105, 94, 0.2, 0.08, 0.06, 0.006, 0.08),
    ],
    noises: [],
  },
  vault_open: {
    tones: [
      tone('sawtooth', 72, 148, 0.52, 0.16, 0, 0.06, 0.2),
      tone('square', 1750, 880, 0.06, 0.1, 0.46),
    ],
    noises: [
      noise(0.58, 0.11, 500, 1250, {
        filter: 'bandpass',
        q: 0.9,
        attack: 0.08,
        release: 0.2,
      }),
      noise(0.09, 0.2, 2600, 1800, {
        filter: 'bandpass',
        q: 2.4,
        delay: 0.46,
      }),
    ],
  },
  loot_pickup: {
    tones: [
      tone('triangle', 700, 1040, 0.08, 0.09, 0.02, 0.004, 0.05),
    ],
    noises: [
      noise(0.06, 0.08, 2400, 3200, { filter: 'bandpass', q: 1.2 }),
    ],
  },
} as const satisfies Readonly<Record<SfxKey, SfxRecipe>>;

/** Receita de uma chave (dados imutáveis; nunca mutar). */
export function getSfxRecipe(key: SfxKey): SfxRecipe {
  return SFX_RECIPES[key];
}

/** Duração total (s) da receita, incluindo delays das camadas. */
export function getSfxDuration(key: SfxKey): number {
  const recipe = SFX_RECIPES[key];
  let longest = 0;

  for (const layer of recipe.tones) {
    longest = Math.max(longest, layer.delay + layer.duration);
  }
  for (const layer of recipe.noises) {
    longest = Math.max(longest, layer.delay + layer.duration);
  }

  return longest;
}

/* -------------------------------------------------------------------------- */
/* Renderização                                                                */
/* -------------------------------------------------------------------------- */

const NOISE_BUFFER_CACHE = new WeakMap<AudioContext, AudioBuffer>();

function noiseBuffer(context: AudioContext): AudioBuffer | null {
  const cached = NOISE_BUFFER_CACHE.get(context);
  if (cached) {
    return cached;
  }

  try {
    const seconds = 2;
    const length = Math.max(1, Math.floor(context.sampleRate * seconds));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      data[index] = Math.random() * 2 - 1;
    }
    NOISE_BUFFER_CACHE.set(context, buffer);
    return buffer;
  } catch {
    return null;
  }
}

function createPanner(
  context: AudioContext,
  destination: AudioNode,
  pan: number | undefined,
): AudioNode {
  if (
    pan === undefined ||
    Math.abs(pan) < 0.001 ||
    typeof context.createStereoPanner !== 'function'
  ) {
    return destination;
  }

  try {
    const panner = context.createStereoPanner();
    panner.pan.value = Math.min(1, Math.max(-1, pan));
    panner.connect(destination);
    return panner;
  } catch {
    return destination;
  }
}

/**
 * Aplica um envelope linear sem cliques: 0 → pico → release → 0.
 * Linear (e não exponencial) para funcionar igual em contextos fake de teste.
 */
function applyEnvelope(
  param: AudioParam,
  start: number,
  duration: number,
  peak: number,
  attack: number,
  release: number,
): void {
  const safeAttack = Math.min(Math.max(attack, 0.001), duration * 0.6);
  const safeRelease = Math.min(
    Math.max(release, 0.005),
    Math.max(0.005, duration - safeAttack),
  );
  const holdEnd = Math.max(start + safeAttack, start + duration - safeRelease);

  param.setValueAtTime(0, start);
  param.linearRampToValueAtTime(peak, start + safeAttack);
  param.linearRampToValueAtTime(peak * 0.8, holdEnd);
  param.linearRampToValueAtTime(0.0001, start + duration);
}

function renderTone(
  context: AudioContext,
  output: AudioNode,
  layer: ToneLayer,
  start: number,
  pitch: number,
  volume: number,
): OscillatorNode | null {
  try {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const layerStart = start + layer.delay;
    const duration = Math.max(0.01, layer.duration);

    oscillator.type = layer.wave;
    const startHz = Math.max(1, layer.freqStart * pitch);
    const endHz = Math.max(1, layer.freqEnd * pitch);
    oscillator.frequency.setValueAtTime(startHz, layerStart);
    if (Math.abs(endHz - startHz) > 0.01) {
      oscillator.frequency.linearRampToValueAtTime(endHz, layerStart + duration);
    }

    applyEnvelope(
      gain.gain,
      layerStart,
      duration,
      Math.max(0.0001, layer.peak * volume),
      layer.attack,
      layer.release,
    );

    oscillator.connect(gain);
    gain.connect(output);
    oscillator.start(layerStart);
    oscillator.stop(layerStart + duration + 0.02);
    return oscillator;
  } catch {
    return null;
  }
}

function renderNoise(
  context: AudioContext,
  output: AudioNode,
  layer: NoiseLayer,
  start: number,
  pitch: number,
  volume: number,
): AudioBufferSourceNode | null {
  const buffer = noiseBuffer(context);
  if (!buffer) {
    return null;
  }

  try {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    const layerStart = start + layer.delay;
    const duration = Math.max(0.01, layer.duration);

    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.setValueAtTime(Math.max(0.25, pitch), layerStart);

    filter.type = layer.filter;
    filter.Q.value = layer.q;
    const startHz = Math.max(20, layer.freqStart * pitch);
    const endHz = Math.max(20, layer.freqEnd * pitch);
    filter.frequency.setValueAtTime(startHz, layerStart);
    if (Math.abs(endHz - startHz) > 0.1) {
      filter.frequency.linearRampToValueAtTime(endHz, layerStart + duration);
    }

    applyEnvelope(
      gain.gain,
      layerStart,
      duration,
      Math.max(0.0001, layer.peak * volume),
      layer.attack,
      layer.release,
    );

    source.connect(filter);
    filter.connect(gain);
    gain.connect(output);
    source.start(layerStart);
    source.stop(layerStart + duration + 0.02);
    return source;
  } catch {
    return null;
  }
}

/**
 * Renderiza uma receita em nós Web Audio. Devolve a duração em segundos.
 *
 * Nunca lança: um contexto/fake incompleto simplesmente produz 0 nós e o
 * chamador segue sem áudio (mesmo contrato tolerante do `AudioSystem`).
 */
export function playProceduralSfx(options: SfxRenderOptions): number {
  const { context, destination, key } = options;
  const recipe = SFX_RECIPES[key];
  const pitch =
    typeof options.pitch === 'number' &&
    Number.isFinite(options.pitch) &&
    options.pitch > 0
      ? options.pitch
      : 1;
  const volume =
    typeof options.volume === 'number' && Number.isFinite(options.volume)
      ? Math.min(1, Math.max(0, options.volume))
      : 1;

  if (volume <= 0) {
    return 0;
  }

  const start =
    typeof options.startAt === 'number' && Number.isFinite(options.startAt)
      ? options.startAt
      : context.currentTime;

  const output = createPanner(context, destination, options.pan);

  for (const layer of recipe.tones) {
    renderTone(context, output, layer, start, pitch, volume);
  }
  for (const layer of recipe.noises) {
    renderNoise(context, output, layer, start, pitch, volume);
  }

  return getSfxDuration(key);
}
