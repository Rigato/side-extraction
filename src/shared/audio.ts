/**
 * Contrato de áudio do v0.1 — compartilhado entre a UI e o motor do Phaser.
 *
 * Este módulo é PURO: sem `AudioContext`, sem Phaser, sem React e sem
 * `localStorage`. A síntese concreta vive em `src/game/audio/proceduralSfx.ts`
 * e o mixer em `src/game/systems/AudioSystem.ts`; aqui ficam apenas a união
 * fechada de chaves (`SfxKey`), o formato persistido de volume e a matemática
 * testável de curvas (slider → ganho/dB, ducking e variação determinística).
 *
 * Regra do skill `audio-design`: o slider 0..1 é quadrado antes de virar
 * ganho, porque um slider linear de amplitude concentra quase toda a mudança
 * audível no último quinto do curso.
 */
import type { UiMode } from './state';

export const SFX_KEYS = [
  // Combate.
  'pistol_shot',
  'smg_shot',
  'shotgun_shot',
  'pistol_shot_suppressed',
  'smg_shot_suppressed',
  'shotgun_shot_suppressed',
  'dry_fire',
  'reload',
  'impact_flesh',
  'impact_metal',
  'player_hurt',
  'enemy_death',
  'player_death',
  // Mobilidade e ambiente.
  'footstep_light',
  'footstep_heavy',
  'jump',
  'land',
  'grapple_fire',
  'grapple_attach',
  'grapple_reel',
  'explosion',
  'fire_crackle',
  // WP2.2: anomalias ambientais (zumbido/crepitar + descarga/estouro).
  'anomaly_electric_hum',
  'anomaly_electric_discharge',
  'anomaly_thermal_crackle',
  'anomaly_thermal_burst',
  // WP2.3/C2: hazards exclusivos de bioma (metrô, laboratórios, shopping).
  'water_shock',
  'gas_hiss',
  'glass_break',
  // Extração.
  'beacon_pulse',
  'beacon_hum',
  // WP1.2: sirene distante do colapso do relógio (fase 3).
  'siren_distant',
  // WP1.1: sirene local do sinalizador de extração (alarme de 18 s).
  'siren_alarm',
  // UI e economia.
  'ui_click',
  'ui_drag',
  'ui_drop',
  'ui_sort',
  'ui_denied',
  'trade_buy',
  'trade_sell',
  'trade_denied',
  'vault_open',
  'loot_pickup',
] as const;

export type SfxKey = (typeof SFX_KEYS)[number];

/** Os dois barramentos controláveis pela UI (master é só mute). */
export type AudioBusId = 'sfx' | 'ambience';

/**
 * Estado de áudio publicado no Event Bus (`audio:state`) e persistido.
 *
 * `sfx`/`ambience` são posições de slider 0..1 (NÃO ganhos lineares); quem
 * converte é `sliderToGain`. `muted` é o interruptor mestre.
 */
export interface AudioChannelSettings {
  readonly muted: boolean;
  readonly sfx: number;
  readonly ambience: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioChannelSettings = {
  muted: false,
  sfx: 0.8,
  ambience: 0.7,
};

/** Chave física do `localStorage` (versionada para migração futura). */
export const AUDIO_STORAGE_KEY = 'side-extraction:audio:v1';

/**
 * Ducking da ambiência sob overlays: −10 dB fica na faixa pedida (−8 a −12)
 * e é audível sem parecer que o jogo "sumiu".
 */
export const DUCK_DB = -10;
export const DUCK_ATTACK_MS = 120;
export const DUCK_RELEASE_MS = 480;

/** Pedido tipado de SFX (`audio:sfx`). `pitch` é razão de frequência. */
export interface SfxRequest {
  readonly key: SfxKey;
  readonly volume?: number;
  readonly pitch?: number;
  readonly pan?: number;
}

/** Ajuste de variação por chave (semitone, dB e pan máximos, simétricos). */
export interface SfxVariationConfig {
  readonly semitones: number;
  readonly volumeDb: number;
  readonly pan: number;
}

export interface SfxVariation {
  /** Razão de frequência (1 = sem variação). */
  readonly pitch: number;
  /** Escala linear de volume (1 = sem variação). */
  readonly volume: number;
  readonly pan: number;
}

/**
 * Variação por família de som: tiro precisa de ±1,5 semitom para não virar
 * metralhadora de sample único; passo aceita mais; UI quase nenhuma.
 */
export const SFX_VARIATION: Readonly<Record<SfxKey, SfxVariationConfig>> = {
  pistol_shot: { semitones: 1.2, volumeDb: 1.6, pan: 0.12 },
  smg_shot: { semitones: 1.6, volumeDb: 1.4, pan: 0.14 },
  shotgun_shot: { semitones: 0.9, volumeDb: 1.5, pan: 0.1 },
  pistol_shot_suppressed: { semitones: 1.0, volumeDb: 1.2, pan: 0.08 },
  smg_shot_suppressed: { semitones: 1.4, volumeDb: 1.1, pan: 0.1 },
  shotgun_shot_suppressed: { semitones: 0.8, volumeDb: 1.2, pan: 0.08 },
  dry_fire: { semitones: 0.6, volumeDb: 1.0, pan: 0.04 },
  reload: { semitones: 0.4, volumeDb: 1.0, pan: 0.05 },
  impact_flesh: { semitones: 2.0, volumeDb: 2.0, pan: 0.2 },
  impact_metal: { semitones: 3.0, volumeDb: 2.4, pan: 0.24 },
  player_hurt: { semitones: 1.2, volumeDb: 1.4, pan: 0.05 },
  enemy_death: { semitones: 1.5, volumeDb: 1.6, pan: 0.18 },
  player_death: { semitones: 0.5, volumeDb: 0.8, pan: 0 },
  footstep_light: { semitones: 2.2, volumeDb: 3.0, pan: 0.18 },
  footstep_heavy: { semitones: 1.8, volumeDb: 2.6, pan: 0.2 },
  jump: { semitones: 1.3, volumeDb: 1.6, pan: 0.12 },
  land: { semitones: 1.4, volumeDb: 2.0, pan: 0.14 },
  grapple_fire: { semitones: 1.5, volumeDb: 1.6, pan: 0.16 },
  grapple_attach: { semitones: 2.0, volumeDb: 1.6, pan: 0.16 },
  grapple_reel: { semitones: 2.4, volumeDb: 2.0, pan: 0.14 },
  explosion: { semitones: 1.4, volumeDb: 1.8, pan: 0.1 },
  fire_crackle: { semitones: 3.5, volumeDb: 4.0, pan: 0.32 },
  anomaly_electric_hum: { semitones: 1.6, volumeDb: 2.0, pan: 0.16 },
  anomaly_electric_discharge: { semitones: 2.2, volumeDb: 2.6, pan: 0.22 },
  anomaly_thermal_crackle: { semitones: 3.2, volumeDb: 3.4, pan: 0.2 },
  anomaly_thermal_burst: { semitones: 1.8, volumeDb: 2.2, pan: 0.18 },
  water_shock: { semitones: 2.4, volumeDb: 2.4, pan: 0.24 },
  gas_hiss: { semitones: 1.6, volumeDb: 2.6, pan: 0.28 },
  glass_break: { semitones: 2.8, volumeDb: 3.0, pan: 0.26 },
  beacon_pulse: { semitones: 0, volumeDb: 1.0, pan: 0.08 },
  beacon_hum: { semitones: 0, volumeDb: 0.8, pan: 0.1 },
  siren_distant: { semitones: 0.6, volumeDb: 1.2, pan: 0.3 },
  siren_alarm: { semitones: 0.5, volumeDb: 1.0, pan: 0.18 },
  ui_click: { semitones: 0.4, volumeDb: 0.6, pan: 0.05 },
  ui_drag: { semitones: 1.4, volumeDb: 1.2, pan: 0.12 },
  ui_drop: { semitones: 1.0, volumeDb: 1.0, pan: 0.1 },
  ui_sort: { semitones: 0.3, volumeDb: 0.6, pan: 0.04 },
  ui_denied: { semitones: 0.3, volumeDb: 0.8, pan: 0.04 },
  trade_buy: { semitones: 0.4, volumeDb: 0.8, pan: 0.06 },
  trade_sell: { semitones: 0.4, volumeDb: 0.8, pan: 0.06 },
  trade_denied: { semitones: 0.3, volumeDb: 0.8, pan: 0.04 },
  vault_open: { semitones: 0.4, volumeDb: 1.0, pan: 0.08 },
  loot_pickup: { semitones: 1.2, volumeDb: 1.2, pan: 0.14 },
};

/* -------------------------------------------------------------------------- */
/* Curvas de volume                                                            */
/* -------------------------------------------------------------------------- */

export function clamp01(value: number): number {
  // NaN não tem posição no slider; ±∞ ainda é um excesso que satura nos limites.
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** Slider 0..1 → ganho linear (quadrático, como recomenda o skill de áudio). */
export function sliderToGain(slider: number): number {
  const value = clamp01(slider);
  return value * value;
}

/** Ganho linear → dB. Ganho ≤ 0 vira `-Infinity` (silêncio). */
export function gainToDb(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 0) {
    return -Infinity;
  }
  return 20 * Math.log10(gain);
}

export function dbToGain(db: number): number {
  if (!Number.isFinite(db)) {
    return db === -Infinity ? 0 : 1;
  }
  return 10 ** (db / 20);
}

/** dB de uma posição de slider (usado nos tooltips da UI). */
export function sliderToDb(slider: number): number {
  return gainToDb(sliderToGain(slider));
}

/** Formata o dB de um slider para a UI (ex.: `-12.0 dB` ou `-∞ dB`). */
export function formatSliderDb(slider: number, digits = 1): string {
  const db = sliderToDb(slider);
  if (!Number.isFinite(db)) {
    return '-∞ dB';
  }
  return `${db.toFixed(digits)} dB`;
}

/* -------------------------------------------------------------------------- */
/* Ducking                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Ganho-alvo do barramento de ambiência por modo de UI.
 *
 * `game` é o único modo sem overlay; todos os demais (inventário, container,
 * morte, resultado, abrigo) abaixam a ambiência para o diálogo e os cliques
 * da interface ficarem legíveis.
 */
export function duckTargetForMode(mode: UiMode): number {
  return mode === 'game' ? 1 : dbToGain(DUCK_DB);
}

/** Constante de tempo (ms) do ducking: ataque curto, release longo. */
export function duckTauMs(targetGain: number): number {
  return targetGain < 1 ? DUCK_ATTACK_MS : DUCK_RELEASE_MS;
}

/**
 * Aproximação exponencial sem overshoot (mesma curva de
 * `AudioParam.setTargetAtTime`). Pura para testar a suavidade do ducking.
 */
export function approachGain(
  current: number,
  target: number,
  dtMs: number,
  tauMs: number,
): number {
  const from = Number.isFinite(current) ? current : target;
  const to = Number.isFinite(target) ? target : from;
  const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
  const tau = Number.isFinite(tauMs) && tauMs > 0 ? tauMs : 1;
  return to + (from - to) * Math.exp(-dt / tau);
}

/**
 * Um passo de ducking para um modo: escolhe ataque/release pela direção e
 * devolve o ganho suavizado. Usado nos testes e disponível para qualquer
 * mixer baseado em frames (o AudioSystem usa `setTargetAtTime` equivalente).
 */
export function smoothDuckGain(
  current: number,
  target: number,
  dtMs: number,
): number {
  return approachGain(current, target, dtMs, duckTauMs(target));
}

/* -------------------------------------------------------------------------- */
/* Variação determinística de SFX                                              */
/* -------------------------------------------------------------------------- */

/** Razão de frequência de um desvio em semitons (12 semitons = 1 oitava). */
export function pitchRatioFromSemitones(semitones: number): number {
  if (!Number.isFinite(semitones) || semitones === 0) {
    return 1;
  }
  return 2 ** (semitones / 12);
}

/** Escala linear de volume a partir de um desvio em dB. */
export function volumeScaleFromDb(db: number): number {
  return dbToGain(db);
}

export type RandomSource = () => number;

/**
 * Variação de pitch/volume/pan para uma chave, determinística para um dado
 * `rng` (mesma seed ⇒ mesmo resultado). Sempre consome 3 amostras para que a
 * sequência do RNG não dependa da configuração da chave.
 */
export function variationForKey(
  key: SfxKey,
  rng: RandomSource,
): SfxVariation {
  const cfg = SFX_VARIATION[key];
  const rollPitch = rng() * 2 - 1;
  const rollVolume = rng() * 2 - 1;
  const rollPan = rng() * 2 - 1;

  return {
    pitch: pitchRatioFromSemitones(rollPitch * cfg.semitones),
    volume: volumeScaleFromDb(rollVolume * cfg.volumeDb),
    pan: Math.min(1, Math.max(-1, rollPan * cfg.pan)),
  };
}

/* -------------------------------------------------------------------------- */
/* WP2.2 — Áudio das anomalias                                                 */
/* -------------------------------------------------------------------------- */

/** Família de uma anomalia do ponto de vista do áudio. */
export type AnomalyAudioKind = 'electric' | 'thermal';

/**
 * Chave procedural para uma fase: zumbido/crepitar na telegrafia e repouso,
 * descarga/estouro no instante `active`. Fases fora da união caem no zumbido.
 */
export function anomalySfxKey(
  kind: AnomalyAudioKind,
  phase: string,
): SfxKey {
  const burst = phase === 'active';
  if (kind === 'thermal') {
    return burst ? 'anomaly_thermal_burst' : 'anomaly_thermal_crackle';
  }
  return burst ? 'anomaly_electric_discharge' : 'anomaly_electric_hum';
}

/**
 * Cadência mínima (ms) por evento: a descarga é pontual e curta; o zumbido
 * de fundo tem gate longo para não virar drone contínuo.
 */
export function anomalySfxIntervalMs(phase: string): number {
  return phase === 'active' ? 220 : 800;
}

/* -------------------------------------------------------------------------- */
/* Persistência                                                                */
/* -------------------------------------------------------------------------- */

/** JSON gravado no `localStorage`; `v` permite migrar o formato depois. */
interface StoredAudioSettings {
  readonly v: 1;
  readonly muted: boolean;
  readonly sfx: number;
  readonly ambience: number;
}

export function serializeAudioSettings(settings: AudioChannelSettings): string {
  const stored: StoredAudioSettings = {
    v: 1,
    muted: settings.muted === true,
    sfx: clamp01(settings.sfx),
    ambience: clamp01(settings.ambience),
  };
  return JSON.stringify(stored);
}

/**
 * Lê configurações persistidas de forma defensiva. Qualquer campo inválido
 * cai no default correspondente; valores fora de 0..1 são clampados.
 */
export function parseAudioSettings(raw: string | null | undefined): AudioChannelSettings {
  if (typeof raw !== 'string' || raw.length === 0) {
    return DEFAULT_AUDIO_SETTINGS;
  }

  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return DEFAULT_AUDIO_SETTINGS;
  }

  if (typeof value !== 'object' || value === null) {
    return DEFAULT_AUDIO_SETTINGS;
  }

  const record = value as Record<string, unknown>;
  const muted =
    typeof record['muted'] === 'boolean'
      ? record['muted']
      : DEFAULT_AUDIO_SETTINGS.muted;
  const sfx =
    typeof record['sfx'] === 'number' && Number.isFinite(record['sfx'])
      ? clamp01(record['sfx'])
      : DEFAULT_AUDIO_SETTINGS.sfx;
  const ambience =
    typeof record['ambience'] === 'number' && Number.isFinite(record['ambience'])
      ? clamp01(record['ambience'])
      : DEFAULT_AUDIO_SETTINGS.ambience;

  return { muted, sfx, ambience };
}
