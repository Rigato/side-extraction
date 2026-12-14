/**
 * Escalada de perigo pelo relógio da raid (P1 / WP1.2).
 *
 * Módulo PURO: sem Phaser, sem React, sem `Math.random` e sem estado. A fase é
 * derivada do par (restante, total) e consumida por relógio, iluminação, IA,
 * áudio e HUD — todos leem o MESMO contrato daqui, sem duplicar thresholds.
 *
 * Faixas, pela fração do tempo restante:
 * - `1` ESTÁVEL: `ratio > 0.5`;
 * - `2` ALERTA DE SETOR: `0.5 >= ratio >= 0.2`;
 * - `3` COLAPSO / CRÍTICO: `ratio < 0.2`.
 *
 * Bordas: 50% exato entra na fase 2; 20% exato continua na fase 2; 0 é fase 3.
 * Entradas não finitas ou `totalMs <= 0` caem na fase 1 (sem relógio legível).
 */

export type DangerPhase = 1 | 2 | 3;

/** Fronteira superior da fase 1 / inferior da fase 2 (fração restante). */
export const DANGER_PHASE_STABLE_RATIO = 0.5;

/** Fronteira inferior inclusiva da fase 2 / início da fase 3. */
export const DANGER_PHASE_CRITICAL_RATIO = 0.2;

/** Flicker industrial determinístico por fase (luminárias fluorescentes). */
export interface FlickerTuning {
  /** Fração de luminárias que piscam; o resto fica estável em 1.0. */
  readonly ratio: number;
  /** Piso de intensidade no fundo da queda (0..1). */
  readonly min: number;
  /** Velocidade da onda de gate, em rad/s. */
  readonly speed: number;
  /** Velocidade do pulso interno da queda, em rad/s. */
  readonly pulseSpeed: number;
}

/** Contrato único de tuning de uma fase de perigo. */
export interface DangerPhaseTuning {
  /** Rótulo do HUD em português. */
  readonly label: string;
  /** Rótulo curto para chips compactos. */
  readonly shortLabel: string;
  readonly flicker: FlickerTuning;
  /** Multiplicador do raio de detecção dos inimigos (1 = base). */
  readonly detectionRange: number;
  /** Multiplicador de velocidade de patrulha/investigação/aproximação. */
  readonly aggression: number;
  /** Patrulhas errantes extras liberadas ao entrar na fase. */
  readonly extraPatrols: number;
  /** Opacidade EXTRA do overlay de escuridão (0..1). */
  readonly ambientDarken: number;
  /** Força do pulso vermelho/âmbar de emergência (0 = sem emergência). */
  readonly emergencyPulse: number;
  /** Cadência da sirene distante em ms; 0 desliga. */
  readonly sirenIntervalMs: number;
  /** Ganho do drone de tensão na ambiência (0 = camada ausente). */
  readonly droneTensionGain: number;
}

/**
 * Tuning por fase. A fase 1 reproduz o comportamento da v0.4 (flicker de ~25%
 * com piso 0.65, sem sirene e sem emergência), então o jogo continua idêntico
 * enquanto o relógio está acima da metade.
 */
export const DANGER_PHASE_TUNING: Readonly<Record<DangerPhase, DangerPhaseTuning>> = {
  1: {
    label: 'ESTÁVEL',
    shortLabel: 'ESTÁVEL',
    flicker: { ratio: 0.25, min: 0.65, speed: 2.1, pulseSpeed: 11.7 },
    detectionRange: 1,
    aggression: 1,
    extraPatrols: 0,
    ambientDarken: 0,
    emergencyPulse: 0,
    sirenIntervalMs: 0,
    droneTensionGain: 0,
  },
  2: {
    label: 'ALERTA DE SETOR',
    shortLabel: 'ALERTA',
    flicker: { ratio: 0.55, min: 0.42, speed: 3.6, pulseSpeed: 17.5 },
    detectionRange: 1.12,
    aggression: 1.08,
    extraPatrols: 1,
    ambientDarken: 0.025,
    emergencyPulse: 0,
    sirenIntervalMs: 0,
    droneTensionGain: 0.05,
  },
  3: {
    label: 'COLAPSO CRÍTICO',
    shortLabel: 'CRÍTICO',
    flicker: { ratio: 0.85, min: 0.16, speed: 6.2, pulseSpeed: 26 },
    detectionRange: 1.25,
    aggression: 1.2,
    extraPatrols: 2,
    ambientDarken: 0.055,
    emergencyPulse: 1,
    sirenIntervalMs: 18_000,
    droneTensionGain: 0.12,
  },
};

/** `true` somente para os literais 1, 2 e 3 (sem coerção de string). */
export function isDangerPhase(value: unknown): value is DangerPhase {
  return value === 1 || value === 2 || value === 3;
}

/** Normaliza qualquer entrada para uma fase válida; default 1. */
export function normalizeDangerPhase(value: unknown): DangerPhase {
  return isDangerPhase(value) ? value : 1;
}

/** Tuning da fase, já normalizado (entradas inválidas usam a fase 1). */
export function dangerPhaseTuning(value: unknown): DangerPhaseTuning {
  return DANGER_PHASE_TUNING[normalizeDangerPhase(value)];
}

/**
 * Fração restante do relógio em 0..1. Tempo cheio = 1; expirado = 0.
 * Entradas não finitas ou `totalMs <= 0` devolvem 1 (sem relógio legível, a
 * raid não entrou em escalada).
 */
export function dangerPhaseRatio(
  remainingMs: number,
  totalMs: number,
): number {
  if (
    !Number.isFinite(remainingMs) ||
    !Number.isFinite(totalMs) ||
    totalMs <= 0
  ) {
    return 1;
  }

  const ratio = remainingMs / totalMs;
  if (!Number.isFinite(ratio)) {
    return 1;
  }

  return Math.min(1, Math.max(0, ratio));
}

/**
 * Fase de perigo para um relógio. Bordas exatas:
 * `ratio > 0.5 ⇒ 1`, `0.2 <= ratio <= 0.5 ⇒ 2`, `ratio < 0.2 ⇒ 3`.
 */
export function resolveDangerPhase(
  remainingMs: number,
  totalMs: number,
): DangerPhase {
  if (
    !Number.isFinite(remainingMs) ||
    !Number.isFinite(totalMs) ||
    totalMs <= 0
  ) {
    return 1;
  }

  const ratio = dangerPhaseRatio(remainingMs, totalMs);
  if (ratio > DANGER_PHASE_STABLE_RATIO) {
    return 1;
  }
  if (ratio >= DANGER_PHASE_CRITICAL_RATIO) {
    return 2;
  }
  return 3;
}

/** Multiplicador do raio de detecção (1 = base da v0.4). */
export function detectionRangeMultiplier(value: unknown): number {
  return dangerPhaseTuning(value).detectionRange;
}

/** Multiplicador de agressão (velocidade de patrulha/investigação/aproximação). */
export function aggressionMultiplier(value: unknown): number {
  return dangerPhaseTuning(value).aggression;
}

/** Quantidade de patrulhas errantes extras liberadas pela fase. */
export function extraPatrolsForPhase(value: unknown): number {
  return dangerPhaseTuning(value).extraPatrols;
}

/** Cadência da sirene distante em ms (0 = desligada). */
export function sirenIntervalForPhase(value: unknown): number {
  return dangerPhaseTuning(value).sirenIntervalMs;
}

/**
 * Já é hora de tocar a sirene? Pura e independente de relógio real: o chamador
 * guarda o instante do último toque e passa a diferença.
 */
export function shouldPlaySiren(
  value: unknown,
  sinceLastSirenMs: number,
): boolean {
  const interval = sirenIntervalForPhase(value);
  if (interval <= 0) {
    return false;
  }
  return sinceLastSirenMs >= interval;
}

/**
 * Alpha do overlay de emergência (vermelho/âmbar) em 0..1 multiplicado pela
 * força da fase. Fases 1 e 2 devolvem 0; a fase 3 mistura um latejo lento com
 * um estrobo rápido, sem `Math.random` (puro no tempo decorrido).
 */
export function emergencyPulseAlpha(
  elapsedMs: number,
  value: unknown,
): number {
  const tuning = dangerPhaseTuning(value);
  if (tuning.emergencyPulse <= 0) {
    return 0;
  }

  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const seconds = ms / 1000;
  const throb = 0.5 + 0.5 * Math.sin(seconds * 2.4);
  const strobe = 0.5 + 0.5 * Math.sin(seconds * 9.1);

  return tuning.emergencyPulse * (0.45 * throb + 0.55 * strobe);
}

/**
 * Opacidade efetiva do overlay de escuridão: base da v0.4 mais o reforço da
 * fase, saturado em 1. A fase 1 devolve exatamente `baseAlpha`.
 */
export function emergencyDarknessAlpha(
  baseAlpha: number,
  value: unknown,
): number {
  const base = Number.isFinite(baseAlpha) ? Math.min(1, Math.max(0, baseAlpha)) : 0;
  const extra = dangerPhaseTuning(value).ambientDarken;
  return Math.min(1, base + extra);
}
