/**
 * Matemática pura das anomalias ambientais (WP2.2 — Anomalias Ambientais).
 *
 * Sem Phaser/React, sem RNG de plataforma e sem efeitos colaterais: só lê os
 * dados recebidos e devolve números/estados. O `AnomalySystem` consome o ciclo,
 * o dano e a luz; a `anomalyView` consome os frames/pivôs; o `LightingSystem`
 * e o `AudioSystem` consomem os pontos/intensidade.
 *
 * ## Contrato de gameplay (balanceado para i-frames de 400 ms do operador)
 *
 * - **Elétrica:** telegrafia curta (700 ms) → descarga breve (560 ms) com
 *   dano 16/tick e **paralisia/lentidão** curta (fator 0,55 por 650 ms) no
 *   acerto. Tick 460 ms > 400 ms de invulnerabilidade, então nenhum tick é
 *   engolido pelo combate; a janela active garante exatamente 1 tick.
 * - **Térmica:** telegrafia mais longa (900 ms) → active 620 ms com dano
 *   11/tick e **queimadura/DoT curto** (4/tick por 1,4 s) no acerto. Tick
 *   480 ms também respeita os i-frames (1 tick por descarga).
 *
 * O ciclo é `idle → telegraph → active → cooldown → idle`. Toda fase é
 * determinística por `seed + elapsedMs`, e o offset de fase por zona vem da
 * seed (duas zonas não disparam juntas). Nenhuma função usa `Math.random()`.
 */
import { hashSeed } from './fireMath';
import { mulberry32, randomInt, type Rng } from './rng';
import { seedForRoom } from './procgen/seedMath';
import type { SectorLayout, SectorRoom } from './sector';
import type { Vec2 } from './state';

/** Os dois tipos de anomalia (frames `fx_anomaly_<kind>_1..2`). */
export type AnomalyKind = 'electric' | 'thermal';

/** Fases do ciclo telegrafado. */
export type AnomalyPhase = 'idle' | 'telegraph' | 'active' | 'cooldown';

/** Ordem canônica do ciclo (usada pelos testes e pelo sistema). */
export const ANOMALY_PHASES: readonly AnomalyPhase[] = [
  'idle',
  'telegraph',
  'active',
  'cooldown',
];

/**
 * Dano por tick e efeitos de uma anomalia. O dano decai linearmente até zero
 * no raio; a banda vertical evita acertar quem está numa laje acima.
 */
export interface AnomalyDamageSpec {
  readonly tickDamage: number;
  readonly radiusPx: number;
  readonly verticalTolerancePx: number;
  /** Elétrica: multiplicador de velocidade durante a paralisia breve. */
  readonly slowFactor?: number;
  /** Elétrica: duração da lentidão em ms. */
  readonly slowDurationMs?: number;
  /** Térmica: duração da queimadura em ms. */
  readonly burnDurationMs?: number;
  /** Térmica: dano por tick do DoT da queimadura. */
  readonly burnTickDamage?: number;
}

/** Durações do ciclo e intervalo de tick por tipo. */
export interface AnomalyCycleSpec {
  readonly idleMs: number;
  readonly telegraphMs: number;
  readonly activeMs: number;
  readonly cooldownMs: number;
  readonly tickMs: number;
}

export const ANOMALY_CYCLES: Readonly<Record<AnomalyKind, AnomalyCycleSpec>> = {
  electric: {
    idleMs: 2600,
    telegraphMs: 700,
    // > tickMs: a descarga sempre entrega 1 tick; 2 ticks exigiriam 920 ms.
    activeMs: 560,
    cooldownMs: 2200,
    tickMs: 460,
  },
  thermal: {
    idleMs: 3000,
    telegraphMs: 900,
    activeMs: 620,
    cooldownMs: 2400,
    tickMs: 480,
  },
};

export const ANOMALY_DAMAGE: Readonly<Record<AnomalyKind, AnomalyDamageSpec>> = {
  electric: {
    tickDamage: 16,
    radiusPx: 78,
    verticalTolerancePx: 64,
    slowFactor: 0.55,
    slowDurationMs: 650,
  },
  thermal: {
    tickDamage: 11,
    radiusPx: 84,
    verticalTolerancePx: 64,
    burnDurationMs: 1400,
    burnTickDamage: 4,
  },
};

/** Tuning cosmético/estrutural compartilhado por sistema, view, luz e áudio. */
export const ANOMALY_TUNING = {
  /** Loop de 2 frames `fx_anomaly_*_1..2` a 140 ms (~7,1 FPS; faixa 6–8). */
  frameMs: 140,
  frameCount: 2,
  /** Amplitude do pulso de luz (1 − 0,16 … 1). */
  lightOscillation: 0.16,
  /** Brilho da zona em repouso (mantém a leitura visual antes da telegrafia). */
  dormantAlpha: 0.18,
  /** Deslocamento máximo de fase por seed (dessincroniza zonas vizinhas). */
  phaseOffsetMaxMs: 4000,
  /** Folga em relação a portas/extração/spawn no posicionamento. */
  doorClearancePx: 44,
  spawnClearancePx: 180,
  extractionClearancePx: 48,
  propClearancePx: 44,
  /** Teto de zonas por setor (protege fill-rate em raids longas). */
  maxZones: 10,
  /** Grade de quantização do centro (1/4 de tile). */
  gridPx: 12,
} as const;

/** Chaves do catálogo: 2 frames por família (`fx_anomaly_<kind>_1..2`). */
export const ANOMALY_FRAME_KEYS: Readonly<Record<AnomalyKind, readonly string[]>> = {
  electric: ['fx_anomaly_electric_1', 'fx_anomaly_electric_2'],
  thermal: ['fx_anomaly_thermal_1', 'fx_anomaly_thermal_2'],
};

/** Cores das duas famílias (azul frio elétrica, laranja/vermelho térmica). */
export const ANOMALY_LIGHT_TINT: Readonly<Record<AnomalyKind, number>> = {
  electric: 0x38bdf8,
  thermal: 0xff7a3c,
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/** Duração total de um ciclo completo do tipo. */
export function anomalyCycleDurationMs(kind: AnomalyKind): number {
  const cycle = ANOMALY_CYCLES[kind] ?? ANOMALY_CYCLES.electric;
  return cycle.idleMs + cycle.telegraphMs + cycle.activeMs + cycle.cooldownMs;
}

/** Estado puro de fase num instante do ciclo. */
export interface AnomalyPhaseState {
  readonly phase: AnomalyPhase;
  /** Tempo decorrido dentro da fase atual (ms). */
  readonly phaseElapsedMs: number;
  /** Tempo restante da fase atual (ms). */
  readonly phaseRemainingMs: number;
  /** Progresso 0..1 dentro da fase atual. */
  readonly progress: number;
  /** Tempo decorrido dentro do ciclo (ms). */
  readonly cycleElapsedMs: number;
  /** Índice da fase (0..3). */
  readonly index: number;
}

/**
 * Resolve a fase em `elapsedMs` (ms desde o início da raid, já somado o offset
 * da zona). Períodos inválidos/não finitos caem no início de `idle`.
 */
export function anomalyPhaseAt(kind: AnomalyKind, elapsedMs: number): AnomalyPhaseState {
  const cycle = ANOMALY_CYCLES[kind] ?? ANOMALY_CYCLES.electric;
  const duration = anomalyCycleDurationMs(kind);
  const safeDuration = Math.max(1, duration);
  const time = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const cycleElapsedMs = time % safeDuration;

  const windows: ReadonlyArray<readonly [AnomalyPhase, number]> = [
    ['idle', cycle.idleMs],
    ['telegraph', cycle.telegraphMs],
    ['active', cycle.activeMs],
    ['cooldown', cycle.cooldownMs],
  ];

  let cursor = 0;
  for (let index = 0; index < windows.length; index += 1) {
    const entry = windows[index];
    if (!entry) {
      continue;
    }
    const [phase, spanRaw] = entry;
    const span = Math.max(1, spanRaw);
    if (cycleElapsedMs < cursor + span || index === windows.length - 1) {
      const phaseElapsedMs = Math.min(span, Math.max(0, cycleElapsedMs - cursor));
      return {
        phase,
        phaseElapsedMs,
        phaseRemainingMs: Math.max(0, span - phaseElapsedMs),
        progress: clamp01(phaseElapsedMs / span),
        cycleElapsedMs,
        index,
      };
    }
    cursor += span;
  }

  // Inalcançável: as janelas sempre cobrem o ciclo.
  return {
    phase: 'idle',
    phaseElapsedMs: 0,
    phaseRemainingMs: cycle.idleMs,
    progress: 0,
    cycleElapsedMs: 0,
    index: 0,
  };
}

/** Próxima fase canônica (puramente documental/testável). */
export function anomalyNextPhase(phase: AnomalyPhase): AnomalyPhase {
  const index = ANOMALY_PHASES.indexOf(phase);
  return ANOMALY_PHASES[(index + 1) % ANOMALY_PHASES.length] ?? 'idle';
}

/** Offset de fase determinístico por seed (0..`phaseOffsetMaxMs`). */
export function anomalyPhaseOffsetMs(seed: number): number {
  return hashSeed(seed ^ 0x3a5f19d2) % (ANOMALY_TUNING.phaseOffsetMaxMs + 1);
}

/**
 * Dano de UM tick na distância horizontal `distancePx`, com queda radial
 * linear até zero no raio. Fora da zona/valores inválidos ⇒ 0.
 */
export function anomalyDamageAt(
  distancePx: number,
  spec: AnomalyDamageSpec,
): number {
  if (!Number.isFinite(distancePx)) {
    return 0;
  }
  if (!Number.isFinite(spec.tickDamage) || spec.tickDamage <= 0) {
    return 0;
  }
  if (!Number.isFinite(spec.radiusPx) || spec.radiusPx <= 0) {
    return 0;
  }
  if (distancePx <= 0) {
    return spec.tickDamage;
  }
  if (distancePx >= spec.radiusPx) {
    return 0;
  }
  return spec.tickDamage * (1 - distancePx / spec.radiusPx);
}

/** Geometria mínima de uma zona (centro no piso + raio). */
export interface AnomalyZoneShape {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

/**
 * Distância horizontal de um ponto ao centro da zona, ou `null` quando o
 * ponto está fora da banda vertical (plataforma acima da anomalia).
 */
export function anomalyZoneDistance(
  zone: AnomalyZoneShape,
  point: Vec2,
  spec: AnomalyDamageSpec,
): number | null {
  if (
    !Number.isFinite(zone.x) ||
    !Number.isFinite(zone.y) ||
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y)
  ) {
    return null;
  }
  const dy = point.y - zone.y;
  const tolerance = Number.isFinite(spec.verticalTolerancePx)
    ? Math.max(0, spec.verticalTolerancePx)
    : 0;
  if (dy < -tolerance || dy > tolerance * 0.5) {
    return null;
  }
  return Math.abs(point.x - zone.x);
}

/** Dano efetivo de um tick para um ponto, respeitando a banda vertical. */
export function anomalyDamageToPoint(
  zone: AnomalyZoneShape,
  point: Vec2,
  spec: AnomalyDamageSpec,
): number {
  const distance = anomalyZoneDistance(zone, point, spec);
  if (distance === null) {
    return 0;
  }
  return anomalyDamageAt(distance, spec);
}

/** Consome o acumulador de ticks: quantos são devidos e qual o resto. */
export function anomalyTickCount(
  accumulatorMs: number,
  tickMs: number,
): { readonly ticks: number; readonly remainderMs: number } {
  if (!Number.isFinite(accumulatorMs) || !Number.isFinite(tickMs) || tickMs <= 0) {
    return { ticks: 0, remainderMs: 0 };
  }
  const total = Math.max(0, accumulatorMs);
  const ticks = Math.floor(total / tickMs);
  return { ticks, remainderMs: total - ticks * tickMs };
}

/** Plano determinístico do loop de 2 frames (~7 FPS). */
export interface AnomalyFramePlan {
  readonly frame: number;
  readonly frameMs: number;
  readonly fps: number;
}

export function anomalyFramePlan(
  seed: number,
  elapsedMs: number,
  frameCount: number = ANOMALY_TUNING.frameCount,
  frameMs: number = ANOMALY_TUNING.frameMs,
): AnomalyFramePlan {
  const frames = Math.max(1, Math.floor(frameCount));
  const step =
    Number.isFinite(frameMs) && frameMs > 0 ? frameMs : ANOMALY_TUNING.frameMs;
  const time = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const phase = hashSeed(seed) % frames;
  return {
    frame: frames === 1 ? 0 : (Math.floor(time / step) + phase) % frames,
    frameMs: step,
    fps: 1000 / step,
  };
}

/**
 * Sem PNG real (`fx_anomaly_*_1..2`), a view cai no desenho geométrico.
 * Função pura para view/testes decidirem pelo mesmo limiar.
 */
export function shouldUseProceduralAnomalies(availableFrameCount: number): boolean {
  return !Number.isFinite(availableFrameCount) || availableFrameCount < 1;
}

/** Pulso oscilante da luz (1 − oscilação … 1), determinístico por seed. */
export function anomalyLightPulse(
  seed: number,
  elapsedMs: number,
  oscillation: number = ANOMALY_TUNING.lightOscillation,
): number {
  const seconds = (Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0) / 1000;
  const phase = (hashSeed(seed) % 6283) / 1000;
  const wobble = 0.5 + 0.5 * Math.sin(seconds * 9.2 + phase);
  const amount = Number.isFinite(oscillation)
    ? Math.min(1, Math.max(0, oscillation))
    : 0;
  return 1 - amount * wobble;
}

/**
 * Alpha de telegrafia: zona dormente fracamente visível, sobe até 1 no fim da
 * telegrafia, fica em 1 na descarga e apaga no cooldown.
 */
export function anomalyTelegraphAlpha(phase: AnomalyPhase, progress: number): number {
  const t = clamp01(progress);
  switch (phase) {
    case 'idle':
      return ANOMALY_TUNING.dormantAlpha;
    case 'telegraph':
      return ANOMALY_TUNING.dormantAlpha +
        (1 - ANOMALY_TUNING.dormantAlpha) * t;
    case 'active':
      return 1;
    case 'cooldown':
      return ANOMALY_TUNING.dormantAlpha * (1 - t);
    default:
      return 0;
  }
}

/** Alpha final da luz (telegrafia × pulso), sempre em 0..1. */
export function anomalyLightAlpha(
  phase: AnomalyPhase,
  progress: number,
  seed: number,
  elapsedMs: number,
): number {
  return clamp01(
    anomalyTelegraphAlpha(phase, progress) * anomalyLightPulse(seed, elapsedMs),
  );
}

/* -------------------------------------------------------------------------- */
/* Posicionamento determinístico a partir do layout                           */
/* -------------------------------------------------------------------------- */

/** Definição pura de uma zona (o `AnomalySystem` cria o estado mutável). */
export interface AnomalyZoneDefinition {
  readonly id: string;
  readonly roomId: string;
  readonly kind: AnomalyKind;
  /** Centro horizontal em px de mundo. */
  readonly x: number;
  /** Base no piso da sala em px de mundo. */
  readonly y: number;
  readonly radiusPx: number;
  readonly seed: number;
  /** Fase inicial dessincronizada (ms). */
  readonly phaseOffsetMs: number;
}

function quantize(value: number, min: number, max: number): number {
  const grid = ANOMALY_TUNING.gridPx;
  const snapped = Math.round(value / grid) * grid;
  return Math.min(max, Math.max(min, snapped));
}

/**
 * Teste puro de posição livre: fora de portas, extração, spawn, containers e
 * inimigos da sala, e longe de outras zonas já colocadas.
 */
export function anomalyPositionAllowed(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  radiusPx: number,
  placed: readonly { readonly x: number; readonly radiusPx: number }[] = [],
): boolean {
  if (!Number.isFinite(x)) {
    return false;
  }
  const span = Math.max(1, radiusPx);

  for (const doorway of room.doorways) {
    const center = doorway.x + doorway.width / 2;
    const limit = doorway.width / 2 + span + ANOMALY_TUNING.doorClearancePx;
    if (Math.abs(center - x) < limit) {
      return false;
    }
  }

  for (const point of layout.extractionPoints) {
    if (point.roomId !== room.id) {
      continue;
    }
    if (Math.abs(point.x - x) < span + ANOMALY_TUNING.extractionClearancePx) {
      return false;
    }
  }

  // Spawn nunca recebe anomalia (leitura limpa ao entrar na raid).
  if (
    layout.spawn.y >= room.bounds.y &&
    layout.spawn.y <= room.bounds.y + room.bounds.height &&
    Math.abs(layout.spawn.x - x) < span + ANOMALY_TUNING.spawnClearancePx
  ) {
    return false;
  }

  for (const container of layout.containers) {
    if (container.roomId !== room.id) {
      continue;
    }
    if (Math.abs(container.x - x) < span + ANOMALY_TUNING.propClearancePx) {
      return false;
    }
  }

  for (const enemy of layout.enemySpawns) {
    if (enemy.roomId !== room.id) {
      continue;
    }
    if (Math.abs(enemy.x - x) < span + ANOMALY_TUNING.propClearancePx) {
      return false;
    }
  }

  return placed.every(
    (other) => Math.abs(other.x - x) >= other.radiusPx + span + ANOMALY_TUNING.propClearancePx,
  );
}

/** Salas elegíveis (spawn/extração/poços profundos ficam limpos). */
function eligibleRoom(room: SectorRoom): boolean {
  return room.kind === 'hall' || room.kind === 'walkway' ||
    room.kind === 'vault' || room.kind === 'corridor';
}

/** Quantidade de anomalias por sala (determinística pelo tipo da sala). */
function anomalyCount(room: SectorRoom, rng: Rng): number {
  switch (room.kind) {
    case 'hall':
      return rng() < 0.35 ? 2 : 1;
    case 'walkway':
    case 'vault':
      return 1;
    case 'corridor':
      return rng() < 0.5 ? 1 : 0;
    default:
      return 0;
  }
}

/** Família da anomalia: corredores/poços favoritos da elétrica, cofres da térmica. */
function anomalyKind(room: SectorRoom, rng: Rng): AnomalyKind {
  if (room.kind === 'vault') {
    return rng() < 0.8 ? 'thermal' : 'electric';
  }
  if (room.kind === 'corridor') {
    return rng() < 0.7 ? 'electric' : 'thermal';
  }
  return rng() < 0.55 ? 'electric' : 'thermal';
}

/**
 * Plano determinístico de anomalias para todas as salas do setor.
 *
 * Usa um stream de RNG próprio (`<sala>:anomalies`) para não alterar posições
 * de props/hazards existentes. Mesma seed + mesmo layout ⇒ mesmas zonas.
 */
export function generateAnomalyZones(
  layout: SectorLayout,
  options: { readonly maxZones?: number } = {},
): AnomalyZoneDefinition[] {
  const out: AnomalyZoneDefinition[] = [];
  const cap = Math.max(0, options.maxZones ?? ANOMALY_TUNING.maxZones);

  for (const room of layout.rooms) {
    if (out.length >= cap || !eligibleRoom(room)) {
      continue;
    }

    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:anomalies`));
    const count = anomalyCount(room, rng);
    const placed: { readonly x: number; readonly radiusPx: number }[] = [];

    for (let index = 0; index < count && out.length < cap; index += 1) {
      const kind = anomalyKind(room, rng);
      const radiusPx = ANOMALY_DAMAGE[kind].radiusPx;
      const minX = room.bounds.x + ANOMALY_TUNING.gridPx + radiusPx;
      const maxX = room.bounds.x + room.bounds.width - ANOMALY_TUNING.gridPx - radiusPx;
      if (maxX < minX) {
        continue;
      }

      let chosen: number | null = null;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = quantize(minX + rng() * (maxX - minX), minX, maxX);
        if (anomalyPositionAllowed(layout, room, candidate, radiusPx, placed)) {
          chosen = candidate;
          break;
        }
      }
      if (chosen === null) {
        continue;
      }

      const seed = randomInt(0, 0xffffffff, rng);
      placed.push({ x: chosen, radiusPx });
      out.push({
        id: `anomaly-${room.id}-${index}`,
        roomId: room.id,
        kind,
        x: chosen,
        y: room.bounds.y + room.bounds.height - 48,
        radiusPx,
        seed,
        phaseOffsetMs: anomalyPhaseOffsetMs(seed),
      });
    }
  }

  return out;
}
