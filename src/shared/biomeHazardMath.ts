/**
 * Matemática pura dos hazards exclusivos de bioma (WP2.3 — C2).
 *
 * Sem Phaser/React, sem RNG de plataforma e sem efeitos colaterais: só lê os
 * dados recebidos e devolve números/estados. O `BiomeHazardSystem` consome o
 * ciclo, o dano e a luz; a `BiomeHazardView` consome os frames/pivôs; o
 * `LightingSystem` e o áudio procedural consomem os pontos/cadência.
 *
 * ## Hazards por bioma
 *
 * - `mall` — **cacos de vidro (`broken_glass`)**: nascem intactos no piso de
 *   salões/corredores; o primeiro contato do operador quebra a peça UMA vez
 *   (`fx_mall_glass_shatter`), emite ruído alto e dano leve. Depois de
 *   quebrada, atravessar os cacos (andando ou correndo) emite ruído periódico
 *   proporcional à velocidade e ticks de dano leve. Só o operador interage com
 *   cacos (inimigos não quebram nem são feridos por eles).
 * - `metro` — **água eletrificada (`electrified_water`)**: poças com ciclo
 *   telegrafado `idle → telegraph → shock → cooldown`. A descarga aplica DoT
 *   (tick 460 ms > i-frames de 400 ms do operador) e lentidão curta opcional;
 *   atinge jogador e inimigos. Prioriza corredores e salas longas.
 * - `labs` — **gás tóxico (`toxic_gas`)**: nuvens persistentes com tick de DoT
 *   a cada 480 ms; atingem jogador e inimigos. A Máscara de Gás (`gasResistance`
 *   no capacete equipado) multiplica o dano por `(1 - resistance)` e zera o
 *   dano quando a resistência atinge o limiar de imunidade (`>= 0,8`; a máscara
 *   do catálogo tem `0,85`).
 *
 * O bioma `industrial` não recebe hazards deste módulo (barris/óleo/fogo são
 * do `FireHazardSystem`). O posicionamento usa um stream de RNG próprio por
 * sala (`<sala>:biome-hazards:<bioma>`) para não alterar props/hazards antigos.
 */
import { biomeOf, type BiomeId } from './biomes';
import { hashSeed } from './fireMath';
import { mulberry32, randomInt, type Rng } from './rng';
import { seedForRoom } from './procgen/seedMath';
import type { SectorLayout, SectorRoom } from './sector';
import type { Vec2 } from './state';

/** Hazards exclusivos dos novos biomas. */
export type BiomeHazardKind = 'broken_glass' | 'electrified_water' | 'toxic_gas';

export const BIOME_HAZARD_KINDS: readonly BiomeHazardKind[] = [
  'broken_glass',
  'electrified_water',
  'toxic_gas',
];

/** Fases do ciclo telegrafado da água eletrificada. */
export type WaterHazardPhase = 'idle' | 'telegraph' | 'shock' | 'cooldown';

export const WATER_HAZARD_PHASES: readonly WaterHazardPhase[] = [
  'idle',
  'telegraph',
  'shock',
  'cooldown',
];

/** Fase unificada para snapshots de estado/view. */
export type BiomeHazardPhase =
  | WaterHazardPhase
  | 'intact'
  | 'shattered'
  | 'persistent';

/** Tuning cosmético/estrutural compartilhado. */
export const BIOME_HAZARD_TUNING = {
  /** Loop de 2 frames dos sprites de hazard (125 ms ≈ 8 FPS). */
  frameMs: 125,
  frameCount: 2,
  /** Grade de quantização do centro (1/4 de tile). */
  gridPx: 12,
  /** Margem mínima em relação à borda da sala. */
  edgeMarginPx: 48,
  /** Folga horizontal de portas/extração/spawn/containers/inimigos. */
  doorClearancePx: 44,
  spawnClearancePx: 180,
  extractionClearancePx: 48,
  propClearancePx: 40,
  /** Teto de zonas por setor (protege fill-rate em raids longas). */
  maxZones: 12,
  /** Amplitude do pulso de luz (1 − oscilação … 1). */
  lightOscillation: 0.16,
  /** Duração do FX de estilhaço no evento de quebra. */
  shatterFxMs: 260,
} as const;

/** Chaves de sprite do catálogo por kind (já carregadas @3×). */
export const BIOME_HAZARD_FRAME_KEYS = {
  broken_glass: ['fx_mall_glass_shatter'],
  electrified_water: ['prop_water_electrified_1', 'prop_water_electrified_2'],
  toxic_gas: ['fx_gas_cloud_1', 'fx_gas_cloud_2'],
} as const satisfies Readonly<Record<BiomeHazardKind, readonly string[]>>;

/** Tints de luz/emissivos (ciano, esverdeado/lima, neutro). */
export const BIOME_HAZARD_LIGHT_TINTS: Readonly<Record<BiomeHazardKind, number>> = {
  broken_glass: 0xc7d8da,
  electrified_water: 0x22d3ee,
  toxic_gas: 0xa3e635,
};

/* -------------------------------------------------------------------------- */
/* Ciclos e dano                                                              */
/* -------------------------------------------------------------------------- */

export interface WaterHazardCycleSpec {
  readonly idleMs: number;
  readonly telegraphMs: number;
  readonly shockMs: number;
  readonly cooldownMs: number;
  readonly tickMs: number;
}

/**
 * Ciclo da água eletrificada. `shockMs` (620) comporta exatamente 1 tick de
 * 460 ms; o tick é deliberadamente maior que os 400 ms de i-frames do Player.
 */
export const WATER_HAZARD_CYCLE: WaterHazardCycleSpec = {
  idleMs: 2200,
  telegraphMs: 750,
  shockMs: 620,
  cooldownMs: 1700,
  tickMs: 460,
};

export interface BiomeHazardDamageSpec {
  /** Dano máximo por tick no centro da zona. */
  readonly tickDamage: number;
  /** Raio horizontal padrão (px) até onde o dano cessa. */
  readonly radiusPx: number;
  /** Banda vertical (px) que ainda recebe dano (evita laje acima). */
  readonly verticalTolerancePx: number;
  /** Intervalo entre ticks (> 400 ms de i-frames do operador). */
  readonly tickMs: number;
  /** Água: fator de velocidade durante a lentidão (0..1). */
  readonly slowFactor?: number;
  readonly slowDurationMs?: number;
}

export const BIOME_HAZARD_DAMAGE: Readonly<Record<BiomeHazardKind, BiomeHazardDamageSpec>> = {
  broken_glass: {
    tickDamage: 5,
    radiusPx: 32,
    verticalTolerancePx: 48,
    tickMs: 460,
  },
  electrified_water: {
    tickDamage: 14,
    radiusPx: 32,
    verticalTolerancePx: 56,
    tickMs: 460,
    slowFactor: 0.6,
    slowDurationMs: 600,
  },
  toxic_gas: {
    tickDamage: 9,
    radiusPx: 32,
    verticalTolerancePx: 72,
    tickMs: 480,
  },
};

/** Tuning específico dos cacos de vidro do shopping. */
export const GLASS_HAZARD_TUNING = {
  shatterDamage: 8,
  /** Ruído alto da quebra (uma vez), audível pelo setor. */
  shatterNoiseRadiusPx: 900,
  /** Corrida sobre cacos quebrados. */
  runNoiseRadiusPx: 520,
  /** Caminhada sobre cacos quebrados. */
  walkNoiseRadiusPx: 260,
  /** Acima desta velocidade horizontal (px/s) conta como corrida. */
  runSpeedThresholdPxPerSec: 260,
  /** Abaixo disso o operador está parado (não gera ruído/tick). */
  minMoveSpeedPxPerSec: 24,
  /** Cadência do ruído de cacos percorridos. */
  noiseCadenceMs: 380,
  minWidthPx: 48,
  maxWidthPx: 72,
  heightPx: 10,
} as const;

/** Tuning específico das poças eletrificadas do metrô. */
export const WATER_HAZARD_TUNING = {
  minWidthPx: 56,
  maxWidthPx: 80,
  heightPx: 14,
} as const;

/** Tuning específico das nuvens tóxicas dos laboratórios. */
export const GAS_HAZARD_TUNING = {
  minWidthPx: 56,
  maxWidthPx: 72,
  heightPx: 48,
  /** Resistência >= 0,8 anula o dano do gás (máscara = 0,85). */
  immunityThreshold: 0.8,
} as const;

/** Resistência a partir da qual a máscara anula totalmente o gás. */
export const GAS_IMMUNITY_THRESHOLD = GAS_HAZARD_TUNING.immunityThreshold;

/* -------------------------------------------------------------------------- */
/* Helpers numéricos                                                           */
/* -------------------------------------------------------------------------- */

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function quantize(value: number, min: number, max: number): number {
  const grid = BIOME_HAZARD_TUNING.gridPx;
  const snapped = Math.round(value / grid) * grid;
  return Math.min(max, Math.max(min, snapped));
}

/* -------------------------------------------------------------------------- */
/* Fases e ciclo da água                                                       */
/* -------------------------------------------------------------------------- */

export interface HazardPhaseState {
  readonly phase: WaterHazardPhase;
  readonly phaseElapsedMs: number;
  readonly phaseRemainingMs: number;
  readonly progress: number;
  readonly cycleElapsedMs: number;
  readonly index: number;
}

export function waterHazardCycleDurationMs(): number {
  return (
    WATER_HAZARD_CYCLE.idleMs +
    WATER_HAZARD_CYCLE.telegraphMs +
    WATER_HAZARD_CYCLE.shockMs +
    WATER_HAZARD_CYCLE.cooldownMs
  );
}

/** Offset de fase determinístico por seed (0..duração do ciclo). */
export function hazardPhaseOffsetMs(seed: number): number {
  const cycle = Math.max(1, waterHazardCycleDurationMs());
  return hashSeed(seed ^ 0x7f4a7c15) % cycle;
}

/**
 * Resolve a fase da água eletrificada em `elapsedMs` (ms desde o início da
 * raid + offset da zona). Entradas inválidas caem no início de `idle`.
 */
export function waterHazardPhaseAt(elapsedMs: number): HazardPhaseState {
  const cycle = WATER_HAZARD_CYCLE;
  const duration = Math.max(1, waterHazardCycleDurationMs());
  const time = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const cycleElapsedMs = time % duration;

  const windows: ReadonlyArray<readonly [WaterHazardPhase, number]> = [
    ['idle', cycle.idleMs],
    ['telegraph', cycle.telegraphMs],
    ['shock', cycle.shockMs],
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

  return {
    phase: 'idle',
    phaseElapsedMs: 0,
    phaseRemainingMs: cycle.idleMs,
    progress: 0,
    cycleElapsedMs: 0,
    index: 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Dano                                                                        */
/* -------------------------------------------------------------------------- */

export interface HazardZoneShape {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

/** Dano de UM tick com queda radial linear até zero no raio. */
export function hazardDamageAt(
  distancePx: number,
  tickDamage: number,
  radiusPx: number,
): number {
  if (!Number.isFinite(distancePx)) {
    return 0;
  }
  if (!Number.isFinite(tickDamage) || tickDamage <= 0) {
    return 0;
  }
  if (!Number.isFinite(radiusPx) || radiusPx <= 0) {
    return 0;
  }
  if (distancePx <= 0) {
    return tickDamage;
  }
  if (distancePx >= radiusPx) {
    return 0;
  }
  return tickDamage * (1 - distancePx / radiusPx);
}

/** Distância horizontal até a zona, ou `null` fora da banda vertical. */
export function hazardZoneDistance(
  zone: HazardZoneShape,
  point: Vec2,
  verticalTolerancePx: number,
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
  const tolerance = Number.isFinite(verticalTolerancePx)
    ? Math.max(0, verticalTolerancePx)
    : 0;
  if (dy < -tolerance || dy > tolerance * 0.5) {
    return null;
  }
  return Math.abs(point.x - zone.x);
}

/** Dano efetivo de um tick para um ponto, respeitando a banda vertical. */
export function hazardDamageToPoint(
  zone: HazardZoneShape,
  point: Vec2,
  spec: Pick<BiomeHazardDamageSpec, 'tickDamage' | 'radiusPx' | 'verticalTolerancePx'>,
): number {
  const distance = hazardZoneDistance(zone, point, spec.verticalTolerancePx);
  if (distance === null) {
    return 0;
  }
  return hazardDamageAt(distance, spec.tickDamage, spec.radiusPx);
}

/** Consome o acumulador de ticks: quantos são devidos e qual o resto. */
export function hazardTickCount(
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

/** Aplica a resistência a gás: `dano × (1 - r)`, zerado em r >= 0,8. */
export function gasDamageWithResistance(
  damage: number,
  resistance: number,
): number {
  if (!Number.isFinite(damage) || damage <= 0) {
    return 0;
  }
  const r = clamp01(resistance);
  if (r >= GAS_IMMUNITY_THRESHOLD) {
    return 0;
  }
  return damage * (1 - r);
}

/** Dano de gás por tick para um ponto, já mitigado pela resistência. */
export function gasDamageToPoint(
  zone: HazardZoneShape,
  point: Vec2,
  resistance = 0,
  spec: Pick<BiomeHazardDamageSpec, 'tickDamage' | 'radiusPx' | 'verticalTolerancePx'> = BIOME_HAZARD_DAMAGE.toxic_gas,
): number {
  return gasDamageWithResistance(
    hazardDamageToPoint(zone, point, spec),
    resistance,
  );
}

/* -------------------------------------------------------------------------- */
/* Cacos de vidro — movimento, ruído e dano                                    */
/* -------------------------------------------------------------------------- */

/** `true` quando a velocidade horizontal caracteriza corrida. */
export function glassIsRunning(speedPx: number): boolean {
  const speed = Number.isFinite(speedPx) ? Math.abs(speedPx) : 0;
  return speed >= GLASS_HAZARD_TUNING.runSpeedThresholdPxPerSec;
}

/** Raio de ruído de cacos percorridos conforme a velocidade. */
export function glassNoiseRadiusForSpeed(
  speedPx: number,
  crouching = false,
): number {
  if (crouching) {
    return GLASS_HAZARD_TUNING.walkNoiseRadiusPx * 0.7;
  }
  return glassIsRunning(speedPx)
    ? GLASS_HAZARD_TUNING.runNoiseRadiusPx
    : GLASS_HAZARD_TUNING.walkNoiseRadiusPx;
}

/** Dano leve por tick ao atravessar cacos (corrida dói um pouco mais). */
export function glassDamageForMotion(speedPx: number, crouching = false): number {
  if (crouching) {
    return Math.max(1, BIOME_HAZARD_DAMAGE.broken_glass.tickDamage * 0.5);
  }
  return glassIsRunning(speedPx)
    ? BIOME_HAZARD_DAMAGE.broken_glass.tickDamage
    : Math.max(1, BIOME_HAZARD_DAMAGE.broken_glass.tickDamage * 0.6);
}

/** Fase textual do ciclo de quebra dos cacos (quebra uma única vez). */
export function glassPhase(shattered: boolean): 'intact' | 'shattered' {
  return shattered ? 'shattered' : 'intact';
}

/** Dano do estilhaço inicial no primeiro contato. */
export function glassShatterDamage(): number {
  return GLASS_HAZARD_TUNING.shatterDamage;
}

/* -------------------------------------------------------------------------- */
/* Frames, fallback e luz                                                      */
/* -------------------------------------------------------------------------- */

export interface BiomeHazardFramePlan {
  readonly frame: number;
  readonly frameMs: number;
  readonly fps: number;
}

/** Loop determinístico dos sprites de hazard (~8 FPS, fase por seed). */
export function biomeHazardFramePlan(
  seed: number,
  elapsedMs: number,
  frameCount: number = BIOME_HAZARD_TUNING.frameCount,
  frameMs: number = BIOME_HAZARD_TUNING.frameMs,
): BiomeHazardFramePlan {
  const frames = Math.max(1, Math.floor(Number.isFinite(frameCount) ? frameCount : 1));
  const step =
    Number.isFinite(frameMs) && frameMs > 0
      ? frameMs
      : BIOME_HAZARD_TUNING.frameMs;
  const time = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const phase = hashSeed(seed) % frames;
  return {
    frame: frames === 1 ? 0 : (Math.floor(time / step) + phase) % frames,
    frameMs: step,
    fps: 1000 / step,
  };
}

/** Sem PNG real no catálogo carregado, a view usa desenho geométrico. */
export function shouldUseHazardFallback(availableFrameCount: number): boolean {
  return !Number.isFinite(availableFrameCount) || availableFrameCount < 1;
}

/** Oscilação determinística do brilho (1 − oscilação … 1). */
export function hazardLightPulse(
  seed: number,
  elapsedMs: number,
  oscillation: number = BIOME_HAZARD_TUNING.lightOscillation,
): number {
  const seconds = (Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0) / 1000;
  const phase = (hashSeed(seed) % 6283) / 1000;
  const wobble = 0.5 + 0.5 * Math.sin(seconds * 8.4 + phase);
  const amount = Number.isFinite(oscillation)
    ? clampRange(oscillation, 0, 1)
    : 0;
  return 1 - amount * wobble;
}

/** Alpha de telegrafia/pulso da poça eletrificada. */
export function waterHazardTelegraphAlpha(
  phase: WaterHazardPhase,
  progress: number,
): number {
  const t = clamp01(progress);
  switch (phase) {
    case 'idle':
      return 0.22;
    case 'telegraph':
      return 0.22 + 0.78 * t;
    case 'shock':
      return 1;
    case 'cooldown':
      return 0.22 * (1 - t);
    default:
      return 0;
  }
}

/** Alpha final da luz da água (telegrafia × pulso, em 0..1). */
export function waterHazardLightAlpha(
  phase: WaterHazardPhase,
  progress: number,
  seed: number,
  elapsedMs: number,
): number {
  return clamp01(
    waterHazardTelegraphAlpha(phase, progress) *
      hazardLightPulse(seed, elapsedMs),
  );
}

/** Alpha da nuvem tóxica persistente (esverdeado, leve oscilação). */
export function gasHazardLightAlpha(seed: number, elapsedMs: number): number {
  return clamp01(0.6 * hazardLightPulse(seed, elapsedMs));
}

/** Alpha neutro dos cacos (mais visível enquanto intacto). */
export function glassHazardLightAlpha(
  shattered: boolean,
  seed: number,
  elapsedMs: number,
): number {
  const base = shattered ? 0.16 : 0.3;
  return clamp01(base * hazardLightPulse(seed, elapsedMs));
}

export interface BiomeHazardLightPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly color: number;
  readonly alpha: number;
}

export interface HazardLightSource {
  readonly id: string;
  readonly kind: BiomeHazardKind;
  readonly x: number;
  readonly y: number;
  readonly seed: number;
  readonly phase?: WaterHazardPhase;
  readonly progress?: number;
  readonly shattered?: boolean;
}

/** Seleciona o ponto de luz colorido de uma zona (provider de iluminação). */
export function hazardLightPointFor(
  source: HazardLightSource,
  elapsedMs: number,
): BiomeHazardLightPoint {
  const color = BIOME_HAZARD_LIGHT_TINTS[source.kind];
  let alpha: number;
  if (source.kind === 'electrified_water') {
    alpha = waterHazardLightAlpha(
      source.phase ?? 'idle',
      source.progress ?? 0,
      source.seed,
      elapsedMs,
    );
  } else if (source.kind === 'toxic_gas') {
    alpha = gasHazardLightAlpha(source.seed, elapsedMs);
  } else {
    alpha = glassHazardLightAlpha(
      source.shattered === true,
      source.seed,
      elapsedMs,
    );
  }

  const yOffset =
    source.kind === 'toxic_gas' ? -22 : source.kind === 'electrified_water' ? -6 : -4;
  return {
    id: `hazard-${source.id}`,
    x: source.x,
    y: source.y + yOffset,
    color,
    alpha,
  };
}

/* -------------------------------------------------------------------------- */
/* Áudio procedural — cadência                                                 */
/* -------------------------------------------------------------------------- */

export type BiomeHazardSfxKey = 'water_shock' | 'gas_hiss' | 'glass_break';

export const BIOME_HAZARD_SFX_KEY: Readonly<
  Record<BiomeHazardKind, BiomeHazardSfxKey>
> = {
  broken_glass: 'glass_break',
  electrified_water: 'water_shock',
  toxic_gas: 'gas_hiss',
};

export const BIOME_HAZARD_SFX_CADENCE_MS: Readonly<
  Record<BiomeHazardSfxKey, number>
> = {
  water_shock: 460,
  gas_hiss: 900,
  glass_break: 280,
};

export function hazardSfxKey(kind: BiomeHazardKind): BiomeHazardSfxKey {
  return BIOME_HAZARD_SFX_KEY[kind];
}

export function hazardSfxCadenceMs(key: BiomeHazardSfxKey): number {
  return BIOME_HAZARD_SFX_CADENCE_MS[key];
}

/** `true` quando o intervalo de cadência já passou desde o último disparo. */
export function hazardSfxDue(
  lastEmitMs: number,
  nowMs: number,
  intervalMs: number,
): boolean {
  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    return false;
  }
  if (!Number.isFinite(lastEmitMs)) {
    return true;
  }
  return nowMs - lastEmitMs >= intervalMs;
}

/* -------------------------------------------------------------------------- */
/* Posicionamento determinístico a partir do layout                           */
/* -------------------------------------------------------------------------- */

export interface BiomeHazardZoneDefinition {
  readonly id: string;
  readonly biome: BiomeId;
  readonly roomId: string;
  readonly kind: BiomeHazardKind;
  /** Centro horizontal em px de mundo. */
  readonly x: number;
  /** Base no piso da sala em px de mundo. */
  readonly y: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly radiusPx: number;
  readonly seed: number;
  /** Offset de fase determinístico (ms) para ciclos telegrafados. */
  readonly phaseOffsetMs: number;
}

function kindForBiome(biome: BiomeId): BiomeHazardKind | null {
  switch (biome) {
    case 'mall':
      return 'broken_glass';
    case 'metro':
      return 'electrified_water';
    case 'labs':
      return 'toxic_gas';
    default:
      return null;
  }
}

interface RoomPriority {
  readonly room: SectorRoom;
  readonly order: number;
}

function hazardBasinFeaturesOf(room: SectorRoom) {
  return (room.features ?? []).filter(
    (feature) => feature.kind === 'hazard_basin',
  );
}

function roomPriority(room: SectorRoom, biome: BiomeId): number | null {
  switch (biome) {
    case 'mall':
      if (room.kind === 'hall') return 0;
      if (room.kind === 'corridor') return 1;
      break;
    case 'metro':
      // Prioriza corredores e salas longas antes de salas curtas.
      if (room.kind === 'corridor') return 0;
      if (room.kind === 'hall') return 1;
      if (room.kind === 'walkway') return 2;
      if (room.kind === 'vault') return 3;
      break;
    case 'labs':
      if (room.kind === 'hall') return 0;
      if (room.kind === 'corridor') return 1;
      if (room.kind === 'walkway') return 2;
      if (room.kind === 'vault') return 3;
      break;
    default:
      break;
  }
  // P6.2/WP3: salas com `hazard_basin` (ex.: bridge_hazard no mall/walkway)
  // entram na fila mesmo quando o `kind` não teria hazard de bioma.
  if (hazardBasinFeaturesOf(room).length > 0) {
    return 4;
  }
  return null;
}

function hazardCountForRoom(
  room: SectorRoom,
  biome: BiomeId,
  rng: Rng,
): number {
  switch (biome) {
    case 'mall':
      return room.kind === 'hall' ? 2 : 1;
    case 'metro': {
      const longRoom = room.bounds.width >= 480;
      if (room.kind === 'corridor') {
        return longRoom ? 2 : 1;
      }
      if (room.kind === 'hall') {
        return longRoom ? 2 : 1;
      }
      return 1;
    }
    case 'labs':
      if (room.kind === 'hall') {
        return rng() < 0.6 ? 2 : 1;
      }
      return 1;
    default:
      return 0;
  }
}

function hazardDimensions(
  kind: BiomeHazardKind,
  rng: Rng,
): { readonly widthPx: number; readonly heightPx: number; readonly radiusPx: number } {
  if (kind === 'broken_glass') {
    const span = GLASS_HAZARD_TUNING.maxWidthPx - GLASS_HAZARD_TUNING.minWidthPx;
    const widthPx =
      GLASS_HAZARD_TUNING.minWidthPx + randomInt(0, span, rng);
    return {
      widthPx,
      heightPx: GLASS_HAZARD_TUNING.heightPx,
      radiusPx: clampRange(Math.round(widthPx / 2), 24, 36),
    };
  }
  if (kind === 'electrified_water') {
    const span = WATER_HAZARD_TUNING.maxWidthPx - WATER_HAZARD_TUNING.minWidthPx;
    const widthPx =
      WATER_HAZARD_TUNING.minWidthPx + randomInt(0, span, rng);
    return {
      widthPx,
      heightPx: WATER_HAZARD_TUNING.heightPx,
      radiusPx: clampRange(Math.round(widthPx / 2), 26, 40),
    };
  }
  const span = GAS_HAZARD_TUNING.maxWidthPx - GAS_HAZARD_TUNING.minWidthPx;
  const widthPx = GAS_HAZARD_TUNING.minWidthPx + randomInt(0, span, rng);
  return {
    widthPx,
    heightPx: GAS_HAZARD_TUNING.heightPx,
    radiusPx: clampRange(Math.round(widthPx / 2), 24, 36),
  };
}

/**
 * Teste puro de posição livre: longe de portas, extração, spawn, containers,
 * inimigos e outras zonas já colocadas na mesma sala.
 */
export function biomeHazardPositionAllowed(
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
    // P6.2/WP3: escotilhas verticais (top/bottom) podem cruzar a projeção da
    // bacia (ex.: bridge_hazard); exigem folga do corpo da zona, mas não a
    // folga lateral extra de portas de piso.
    const verticalHatch =
      doorway.side === 'top' || doorway.side === 'bottom';
    const limit =
      doorway.width / 2 +
      span +
      (verticalHatch ? 0 : BIOME_HAZARD_TUNING.doorClearancePx);
    if (Math.abs(center - x) < limit) {
      return false;
    }
  }

  for (const point of layout.extractionPoints) {
    if (point.roomId !== room.id) {
      continue;
    }
    if (
      Math.abs(point.x - x) <
      span + BIOME_HAZARD_TUNING.extractionClearancePx
    ) {
      return false;
    }
  }

  // Spawn nunca recebe hazard (leitura limpa ao entrar na raid).
  if (
    layout.spawn.y >= room.bounds.y &&
    layout.spawn.y <= room.bounds.y + room.bounds.height &&
    Math.abs(layout.spawn.x - x) <
      span + BIOME_HAZARD_TUNING.spawnClearancePx
  ) {
    return false;
  }

  const floorTop = room.bounds.y + room.bounds.height - 48;
  for (const container of layout.containers) {
    if (container.roomId !== room.id) {
      continue;
    }
    if (Math.abs(container.y + 48 - floorTop) > 96) {
      continue;
    }
    if (
      Math.abs(container.x + 24 - x) <
      span + BIOME_HAZARD_TUNING.propClearancePx
    ) {
      return false;
    }
  }

  for (const enemy of layout.enemySpawns) {
    if (enemy.roomId !== room.id) {
      continue;
    }
    if (Math.abs(enemy.y - floorTop) > 96) {
      continue;
    }
    if (
      Math.abs(enemy.x - x) < span + BIOME_HAZARD_TUNING.propClearancePx
    ) {
      return false;
    }
  }

  return placed.every(
    (other) =>
      Math.abs(other.x - x) >=
      other.radiusPx + span + BIOME_HAZARD_TUNING.propClearancePx,
  );
}

/**
 * P6.2/WP3: escolhe o centro de uma zona ancorada numa feature `hazard_basin`.
 * Prefere o centro da bacia (ou a faixa interna quando o raio cabe), sempre
 * respeitando o predicado puro de portas/spawn/containers/inimigos/extração.
 */
function basinHazardPositionAllowed(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  radiusPx: number,
  placed: readonly { readonly x: number; readonly radiusPx: number }[],
): boolean {
  if (!Number.isFinite(x)) {
    return false;
  }
  const span = Math.max(1, radiusPx);

  for (const doorway of room.doorways) {
    const verticalHatch = doorway.side === 'top' || doorway.side === 'bottom';
    const center = doorway.x + doorway.width / 2;
    const limit =
      doorway.width / 2 +
      span +
      (verticalHatch ? 0 : BIOME_HAZARD_TUNING.doorClearancePx);
    if (Math.abs(center - x) < limit) {
      return false;
    }
  }

  for (const point of layout.extractionPoints) {
    if (point.roomId !== room.id) {
      continue;
    }
    if (
      Math.abs(point.x - x) <
      span + BIOME_HAZARD_TUNING.extractionClearancePx
    ) {
      return false;
    }
  }

  if (
    layout.spawn.y >= room.bounds.y &&
    layout.spawn.y <= room.bounds.y + room.bounds.height &&
    Math.abs(layout.spawn.x - x) <
      span + BIOME_HAZARD_TUNING.spawnClearancePx
  ) {
    return false;
  }

  // Enemies/containers podem ocupar a bacia (o hazard os afeta também);
  // a âncora obrigatória prioriza portas/spawn/extração e não sobrepor zonas.
  return placed.every(
    (other) =>
      Math.abs(other.x - x) >=
      other.radiusPx + span + BIOME_HAZARD_TUNING.propClearancePx,
  );
}

function pickBasinHazardX(
  layout: SectorLayout,
  room: SectorRoom,
  feature: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  radiusPx: number,
  placed: readonly { readonly x: number; readonly radiusPx: number }[],
  rng: Rng,
): number | null {
  const roomMin = room.bounds.x + BIOME_HAZARD_TUNING.edgeMarginPx;
  const roomMax =
    room.bounds.x + room.bounds.width - BIOME_HAZARD_TUNING.edgeMarginPx;
  if (roomMax < roomMin) {
    return null;
  }

  const scanMin = Math.max(roomMin, feature.x);
  const scanMax = Math.min(roomMax, feature.x + feature.width);
  if (scanMax < scanMin) {
    return null;
  }

  const values = new Set<number>();
  const add = (value: number): void => {
    values.add(quantize(value, scanMin, scanMax));
  };
  add(scanMin);
  add(scanMax);
  add((scanMin + scanMax) / 2);
  const gridStart = Math.ceil(scanMin / BIOME_HAZARD_TUNING.gridPx) * BIOME_HAZARD_TUNING.gridPx;
  for (let value = gridStart; value <= scanMax; value += BIOME_HAZARD_TUNING.gridPx) {
    add(value);
  }

  const center = feature.x + feature.width / 2;
  const scored: Array<{ x: number; distance: number }> = [];
  for (const x of values) {
    if (
      !basinHazardPositionAllowed(layout, room, x, radiusPx, placed)
    ) {
      continue;
    }
    scored.push({ x, distance: Math.abs(x - center) });
  }
  if (scored.length === 0) {
    return null;
  }
  scored.sort((a, b) => a.distance - b.distance || a.x - b.x);
  const best = scored[0];
  if (!best) {
    return null;
  }
  const pool = scored
    .filter((entry) => entry.distance <= best.distance + 12)
    .slice(0, 4);
  return (pool[randomInt(0, pool.length - 1, rng)] ?? best).x;
}

/**
 * Plano determinístico de hazards exclusivos do bioma do layout.
 *
 * Mesma seed + bioma + layout ⇒ exatamente as mesmas zonas. Retorna lista
 * vazia para `industrial` (legado) e para layouts sem bioma reconhecido.
 */
export function generateBiomeHazardZones(
  layout: SectorLayout,
): BiomeHazardZoneDefinition[] {
  const biome = biomeOf(layout);
  const kind = kindForBiome(biome);
  if (!kind) {
    return [];
  }

  const cap = Math.max(0, BIOME_HAZARD_TUNING.maxZones);
  const ordered: RoomPriority[] = [];
  for (let order = 0; order < layout.rooms.length; order += 1) {
    const room = layout.rooms[order];
    if (!room) {
      continue;
    }
    const priority = roomPriority(room, biome);
    if (priority === null) {
      continue;
    }
    ordered.push({ room, order });
  }
  ordered.sort((a, b) => {
    const pa = roomPriority(a.room, biome) ?? 99;
    const pb = roomPriority(b.room, biome) ?? 99;
    if (pa !== pb) {
      return pa - pb;
    }
    if (biome === 'metro') {
      // Salas mais largas primeiro dentro da mesma prioridade.
      const widthDiff = b.room.bounds.width - a.room.bounds.width;
      if (widthDiff !== 0) {
        return widthDiff;
      }
    }
    return a.order - b.order;
  });

  const out: BiomeHazardZoneDefinition[] = [];
  const mandatoryZonesOf = (room: SectorRoom): number =>
    hazardBasinFeaturesOf(room).length;

  for (let orderIndex = 0; orderIndex < ordered.length; orderIndex += 1) {
    if (out.length >= cap) {
      break;
    }
    const entry = ordered[orderIndex];
    if (!entry) {
      continue;
    }
    const { room } = entry;
    const basins = hazardBasinFeaturesOf(room);
    const futureMandatory = ordered
      .slice(orderIndex + 1)
      .reduce((sum, next) => sum + mandatoryZonesOf(next.room), 0);

    const rng = mulberry32(
      seedForRoom(layout.seed, `${room.id}:biome-hazards:${biome}`),
    );
    let count = hazardCountForRoom(room, biome, rng);
    if (basins.length > 0) {
      count = Math.max(count, basins.length);
    }
    // P6.2/WP3: reserva espaço no teto para as zonas obrigatórias de bacia
    // ainda não processadas, sem reordenar as demais zonas existentes.
    const maxCount = cap - out.length - futureMandatory;
    if (basins.length === 0) {
      count = Math.min(count, Math.max(0, maxCount));
    } else {
      count = Math.min(count, Math.max(basins.length, maxCount));
    }
    const placed: { readonly x: number; readonly radiusPx: number }[] = [];
    const floorTop = room.bounds.y + room.bounds.height - 48;

    for (let index = 0; index < count && out.length < cap; index += 1) {
      const dims = hazardDimensions(kind, rng);
      let chosen: number | null = null;
      if (index < basins.length) {
        const basinFeature = basins[index];
        if (basinFeature) {
          chosen = pickBasinHazardX(
            layout,
            room,
            basinFeature,
            dims.radiusPx,
            placed,
            rng,
          );
        }
      }
      if (chosen === null) {
        const half = dims.radiusPx;
        const minX =
          room.bounds.x + BIOME_HAZARD_TUNING.edgeMarginPx + half;
        const maxX =
          room.bounds.x +
          room.bounds.width -
          BIOME_HAZARD_TUNING.edgeMarginPx -
          half;
        if (maxX < minX) {
          continue;
        }

        for (let attempt = 0; attempt < 10; attempt += 1) {
          const candidate = quantize(
            minX + rng() * (maxX - minX),
            minX,
            maxX,
          );
          if (
            biomeHazardPositionAllowed(
              layout,
              room,
              candidate,
              half,
              placed,
            )
          ) {
            chosen = candidate;
            break;
          }
        }
      }
      if (chosen === null) {
        continue;
      }

      const seed = randomInt(0, 0xffffffff, rng);
      placed.push({ x: chosen, radiusPx: dims.radiusPx });
      out.push({
        id: `hazard-${kind}-${room.id}-${index}`,
        biome,
        roomId: room.id,
        kind,
        x: chosen,
        y: floorTop,
        widthPx: dims.widthPx,
        heightPx: dims.heightPx,
        radiusPx: dims.radiusPx,
        seed,
        phaseOffsetMs:
          kind === 'electrified_water' ? hazardPhaseOffsetMs(seed) : 0,
      });
    }
  }

  return out;
}
