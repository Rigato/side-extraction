/**
 * Extração sob pressão (P1 / WP1.1) — regras puras do alarme e das variantes.
 *
 * Módulo PURO: sem Phaser, sem React, sem `Math.random`, sem estado. É a fonte
 * única de tempos, raios, ondas e cadência da sirene para `ExtractionSystem`,
 * `AudioSystem`, `LightingSystem`, `raidPopulation` e HUD.
 *
 * Variantes (decisão documentada no relatório do WP1.1):
 * - `silent` (Extração Silenciosa): mantém o canal de 3 s segurando `E` dentro
 *   do raio de 64 px (`tickChannel` em `raid.ts`), cancelável por dano/saída.
 *   Fica restrita ao ponto mais distante do spawn (a opção rara/arriscada de
 *   atravessar o setor inteiro sem alertar o complexo).
 * - `alarm` (Sinalizador / Alarme): variante PADRÃO dos demais pontos e única
 *   quando há um único ponto. Ativar o terminal dispara a contagem regressiva
 *   (`alarmDurationMs`), sirene, luz pulsante, ruído de grande alcance e ondas
 *   determinísticas de reforço. Dano e saída da zona NÃO cancelam o alarme.
 *
 * Fases de uma extração:
 * - `idle`: nada ativo;
 * - `alarm`: contagem regressiva do sinalizador (15–20 s);
 * - `ready`: contagem terminou, extração liberada — entrar na zona inicia o
 *   embarque curto;
 * - `boarding`: canal curto de embarque (alarme: automático ao ficar na zona,
 *   dano não cancela; silencioso: `E` mantido, dano cancela).
 */
import { MAX_TICK_DELTA_MS, RAID_CONFIG } from './raid';
import type { Vec2 } from './state';

export type ExtractionVariant = 'silent' | 'alarm';

export type ExtractionPhase = 'idle' | 'alarm' | 'ready' | 'boarding';

/** Contrato único de tuning da extração sob pressão. */
export interface ExtractionAlarmConfig {
  /** Duração da contagem regressiva do sinalizador (15–20 s). */
  readonly alarmDurationMs: number;
  /** Canal curto de embarque depois da extração liberada / no modo silencioso. */
  readonly boardingChannelMs: number;
  /** Quantidade de ondas de reforço (1 a 2). */
  readonly waveCount: number;
  /** Instantes (ms desde a ativação) em que cada onda é liberada. */
  readonly waveMarksMs: readonly number[];
  /** Inimigos por onda, na ordem. */
  readonly waveSizes: readonly number[];
  /** Cadência da sirene/luz de alarme em ms. */
  readonly sirenCadenceMs: number;
  /** Raio do ruído de grande alcance emitido ao ativar/cada onda. */
  readonly noiseRadiusPx: number;
  /** Distância máxima (centro do jogador → base) para ativar o terminal. */
  readonly activationRadiusPx: number;
  /** Raio máximo para buscar salas de origem dos reforços (proxy de conexão). */
  readonly reinforcementSourceRadiusPx: number;
  /** Teto de salas candidatas a origem de uma onda. */
  readonly reinforcementSourceRooms: number;
}

export const EXTRACTION_ALARM_CONFIG: ExtractionAlarmConfig = {
  alarmDurationMs: 18_000,
  boardingChannelMs: 1_200,
  waveCount: 2,
  waveMarksMs: [5_000, 11_000],
  waveSizes: [1, 2],
  sirenCadenceMs: 2_600,
  noiseRadiusPx: 1_500,
  activationRadiusPx: 120,
  reinforcementSourceRadiusPx: 1_000,
  reinforcementSourceRooms: 3,
};

/** Rótulos em português para HUD/debug. */
export const EXTRACTION_VARIANT_LABEL: Readonly<Record<ExtractionVariant, string>> = {
  silent: 'SILENCIOSA',
  alarm: 'SINALIZADOR',
};

/** Estado puro de uma extração em andamento (alarme, embarque ou silenciosa). */
export interface ExtractionRunState {
  readonly extractionId: string | null;
  readonly variant: ExtractionVariant | null;
  readonly phase: ExtractionPhase;
  /** Tempo decorrido na fase corrente (ms), sempre em `[0, totalMs]`. */
  readonly elapsedMs: number;
  /** Duração total da fase corrente (ms); 0 em `idle`/`ready`. */
  readonly totalMs: number;
  /** Ondas de reforço já liberadas (0..waveCount). */
  readonly wave: number;
}

export const IDLE_EXTRACTION_RUN_STATE: ExtractionRunState = {
  extractionId: null,
  variant: null,
  phase: 'idle',
  elapsedMs: 0,
  totalMs: 0,
  wave: 0,
};

export interface ExtractionVariantAssignment {
  readonly id: string;
  readonly variant: ExtractionVariant;
}

export interface ExtractionAnchorLike {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

function clampDeltaMs(deltaMs: number): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
    return 0;
  }
  return Math.min(deltaMs, MAX_TICK_DELTA_MS);
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Atribui a variante de cada ponto de forma determinística.
 *
 * Contrato: com 2+ pontos, o MAIS DISTANTE do spawn é `silent` (opção rara);
 * todos os demais são `alarm`. Com 0/1 ponto, o único ponto é `alarm` (o
 * sinalizador é a variante padrão de alto risco). Empates de distância mantêm
 * o primeiro ponto da ordem do layout; `spawn` ausente/não finito trata todos
 * como distância 0 e escolhe o último ponto como `silent`.
 */
export function assignExtractionVariants(
  points: readonly ExtractionAnchorLike[],
  spawn: Vec2 | null,
): ExtractionVariantAssignment[] {
  if (points.length === 0) {
    return [];
  }

  const origin: Vec2 | null =
    spawn !== null &&
    Number.isFinite(spawn.x) &&
    Number.isFinite(spawn.y)
      ? spawn
      : null;

  if (points.length === 1) {
    const only = points[0];
    return only ? [{ id: only.id, variant: 'alarm' }] : [];
  }

  let silentIndex = 0;
  let bestDistance = Number.NEGATIVE_INFINITY;

  if (origin !== null) {
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      if (!point) {
        continue;
      }
      const dx = point.x - origin.x;
      const dy = point.y - origin.y;
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared > bestDistance) {
        bestDistance = distanceSquared;
        silentIndex = index;
      }
    }
  } else {
    // Sem spawn válido, escolhe o último ponto de forma explícita.
    silentIndex = points.length - 1;
  }

  return points.map(
    (point, index): ExtractionVariantAssignment => ({
      id: point.id,
      variant: index === silentIndex ? 'silent' : 'alarm',
    }),
  );
}

/** Estado inicial do alarme no instante da ativação do terminal. */
export function startAlarmState(
  extractionId: string,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
): ExtractionRunState {
  const total = Number.isFinite(config.alarmDurationMs)
    ? Math.max(0, config.alarmDurationMs)
    : 0;
  return {
    extractionId,
    variant: 'alarm',
    phase: total > 0 ? 'alarm' : 'ready',
    elapsedMs: 0,
    totalMs: total > 0 ? total : 0,
    wave: 0,
  };
}

/** Estado inicial do canal silencioso (segurar `E` dentro do raio). */
export function startSilentState(extractionId: string): ExtractionRunState {
  return {
    extractionId,
    variant: 'silent',
    phase: 'boarding',
    elapsedMs: 0,
    totalMs: RAID_CONFIG.extractionChannelMs,
    wave: 0,
  };
}

/** Quantas ondas já devem ter sido liberadas em um instante do alarme. */
export function wavesReleased(
  elapsedMs: number,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return 0;
  }

  const maxWaves = Math.min(
    Math.max(0, Math.trunc(config.waveCount)),
    config.waveMarksMs.length,
  );
  let released = 0;
  for (let index = 0; index < maxWaves; index += 1) {
    const mark = config.waveMarksMs[index];
    if (mark !== undefined && elapsedMs >= mark) {
      released += 1;
    }
  }
  return released;
}

/**
 * Avança a fase corrente em até `MAX_TICK_DELTA_MS` (anti-salto, igual ao
 * relógio e ao canal do WP2). Não muta `state`.
 *
 * - `alarm`: acumula `elapsedMs`, atualiza `wave` e vira `ready` ao atingir o
 *   total (zerando a duração da fase).
 * - `boarding`: acumula até saturar no total; a conclusão é verificada por
 *   `isExtractionComplete` no chamador.
 * - `idle`/`ready`: inalterados (devolve o próprio `state`).
 */
export function advanceExtraction(
  state: ExtractionRunState,
  deltaMs: number,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
): ExtractionRunState {
  if (state.phase !== 'alarm' && state.phase !== 'boarding') {
    return state;
  }

  const delta = clampDeltaMs(deltaMs);
  const total = Number.isFinite(state.totalMs) && state.totalMs > 0 ? state.totalMs : 0;
  const previousElapsed = Number.isFinite(state.elapsedMs)
    ? Math.max(0, state.elapsedMs)
    : 0;
  const elapsed = Math.min(total, previousElapsed + delta);

  if (state.phase === 'alarm') {
    const wave = wavesReleased(elapsed, config);
    if (total <= 0 || elapsed >= total) {
      return {
        extractionId: state.extractionId,
        variant: 'alarm',
        phase: 'ready',
        elapsedMs: 0,
        totalMs: 0,
        wave: Math.max(wave, Math.min(config.waveCount, config.waveMarksMs.length)),
      };
    }
    return { ...state, elapsedMs: elapsed, wave };
  }

  return { ...state, elapsedMs: elapsed };
}

/** `ready` → `boarding` (alarme): o embarque curto começa ao entrar na zona. */
export function beginBoarding(
  state: ExtractionRunState,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
): ExtractionRunState {
  if (state.phase !== 'ready' || state.variant !== 'alarm') {
    return state;
  }
  const total = Number.isFinite(config.boardingChannelMs)
    ? Math.max(0, config.boardingChannelMs)
    : 0;
  return {
    ...state,
    phase: 'boarding',
    elapsedMs: 0,
    totalMs: total,
  };
}

/** Cancela o embarque do alarme voltando para `ready` (ex.: saiu da zona). */
export function cancelAlarmBoarding(state: ExtractionRunState): ExtractionRunState {
  if (state.phase !== 'boarding' || state.variant !== 'alarm') {
    return state;
  }
  return { ...state, phase: 'ready', elapsedMs: 0, totalMs: 0 };
}

/** Conclusão: embarque do alarme ou canal silencioso saturou no total. */
export function isExtractionComplete(state: ExtractionRunState): boolean {
  return (
    state.phase === 'boarding' &&
    (state.totalMs <= 0 || state.elapsedMs >= state.totalMs)
  );
}

/** Progresso da fase corrente em `[0, 1]` (para barras de HUD). */
export function extractionProgress(state: ExtractionRunState): number {
  if (state.phase === 'idle') {
    return 0;
  }
  if (state.phase === 'ready') {
    return 1;
  }
  if (!Number.isFinite(state.totalMs) || state.totalMs <= 0) {
    return isExtractionComplete(state) ? 1 : 0;
  }
  return clamp01(state.elapsedMs / state.totalMs);
}

/** Tempo restante da fase corrente em ms (`ready` = 0). */
export function extractionRemainingMs(state: ExtractionRunState): number {
  if (state.phase === 'alarm' || state.phase === 'boarding') {
    if (!Number.isFinite(state.totalMs) || state.totalMs <= 0) {
      return 0;
    }
    return Math.max(0, state.totalMs - Math.max(0, state.elapsedMs));
  }
  return 0;
}

/**
 * Pulso da luz/sirene de alarme em `[0.35, 1]`, determinístico no tempo
 * decorrido e sincronizado com a cadência. Entradas inválidas caem no piso.
 */
export function alarmPulseAlpha(
  elapsedMs: number,
  cadenceMs: number = EXTRACTION_ALARM_CONFIG.sirenCadenceMs,
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return 0.35;
  }
  if (!Number.isFinite(cadenceMs) || cadenceMs <= 0) {
    return 0.35;
  }
  const phase = (elapsedMs % cadenceMs) / cadenceMs;
  const wave = Math.sin(phase * Math.PI * 2);
  return 0.35 + 0.65 * (0.5 + 0.5 * wave);
}
