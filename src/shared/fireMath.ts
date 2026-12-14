/**
 * Matemática pura do ambiente inflamável (WP0.3, estilo *Noita*).
 *
 * Sem Phaser/React, sem RNG de plataforma e sem efeitos colaterais: só lê os
 * dados recebidos e devolve números. As constantes de dano são consumidas pelo
 * `FireHazardSystem`, pela `ExplosionSystem` (detonação do barril) e pela
 * camada de render (frames de chama, pulso de luz e densidade de partículas).
 *
 * As durações/atrasos são determinísticos por seed (`hashSeed`) para que uma
 * mesma raid reproduza exatamente a mesma reação em cadeia.
 */
import type { Vec2 } from './state';

/** Parâmetros de uma zona de fogo (dano periódico com queda radial). */
export interface FireDamageSpec {
  /** Dano máximo por tick no centro da zona. */
  readonly tickDamage: number;
  /** Raio horizontal em px a partir do qual o dano cessa. */
  readonly radiusPx: number;
  /**
   * Banda vertical (px acima do piso) que ainda recebe dano. Impede que uma
   * poça em chamas queime quem está numa laje 48 px acima.
   */
  readonly verticalTolerancePx: number;
}

/** Geometria mínima de uma zona de fogo (piso + raio). */
export interface FireZoneShape {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

/**
 * Dano do fogo por tick. O tick (420 ms) é deliberadamente MAIOR que a janela
 * de invulnerabilidade do operador (`PLAYER_COMBAT.invulnerabilityMs = 400`)
 * para que nenhum tick seja engolido pelos i-frames do combate existente.
 */
export const FIRE_DAMAGE_SPEC: FireDamageSpec = {
  tickDamage: 10,
  radiusPx: 84,
  verticalTolerancePx: 64,
};

/** Tuning cosmético/estrutural do fogo, dos barris e das poças de óleo. */
export const FIRE_TUNING = {
  /** Intervalo entre ticks de dano; > 400 ms (i-frames do jogador). */
  tickMs: 420,
  /** Duração de queima de uma poça de óleo (spec: 6–8 s). */
  oilBurnMinMs: 6000,
  oilBurnMaxMs: 8000,
  /** Pequeno atraso antes de a poça pegar fogo (leitura visual). */
  oilIgnitionMinDelayMs: 80,
  oilIgnitionMaxDelayMs: 160,
  /** Reação em cadeia entre barris (spec: 180–250 ms). */
  chainMinDelayMs: 180,
  chainMaxDelayMs: 250,
  /** Raio de propagação da cadeia entre barris. */
  chainRadiusPx: 140,
  /** Teto de zonas ativas para proteger o fill-rate em raids longas. */
  maxZones: 48,
  /** Amplitude do pulso de luz âmbar (1 − 0.18 … 1). */
  lightOscillation: 0.18,
  /** Troca de frame das chamas `fx_fire_1..3`. */
  fireFrameMs: 110,
  /** Fogo residual criado pela detonação de um barril. */
  barrelFireRadiusPx: 60,
  barrelFireDurationMs: 6000,
  /** Fade de entrada/saída das chamas e da luz. */
  lifecycleFadeMs: 600,
} as const;

/**
 * HP do barril: 2 tiros de pistola (16) ou 3 com supressor (15,2). Uma
 * explosão de barril próxima (dano 38 no centro) também o destrói.
 */
export const BARREL_HP = 32;

/**
 * Explosão do barril: MAIS FRACA que a granada (60 de dano / 160 px de raio).
 * Mantida como `{ damage, radiusPx }` para ser aceita por `ExplosionSpec`.
 */
export const BARREL_EXPLOSION = {
  damage: 38,
  radiusPx: 120,
} as const;

/** Feedback de câmera da detonação do barril (menor que o de granada). */
export const BARREL_EXPLOSION_FX = {
  shakeIntensity: 0.0075,
  shakeDurationMs: 240,
  lightRadiusPx: 180,
} as const;

/** Mistura estável de 32 bits (FNV-1a) usada só para derivar tempos. */
export function hashSeed(seed: number): number {
  const base = Number.isFinite(seed) ? seed >>> 0 : 0;
  let hash = (0x811c9dc5 ^ base) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 0x01000193);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  return hash >>> 0;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Dano de UM tick de fogo na distância horizontal `distancePx`, com queda
 * radial linear até zero no raio. Fora da zona ou valores não finitos ⇒ 0.
 * Distâncias negativas contam como centro.
 */
export function fireDamageAt(
  distancePx: number,
  spec: FireDamageSpec = FIRE_DAMAGE_SPEC,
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

/**
 * Distância horizontal de um ponto a uma zona de piso, ou `null` quando o
 * ponto está fora da banda vertical (ex.: plataforma acima das chamas).
 *
 * O centro do corpo fica ~25 px acima dos pés; a tolerância padrão de 64 px
 * cobre o operador em pé (25 px) e ignora a laje de 48 px (73 px acima).
 */
export function fireZoneDistance(
  zone: FireZoneShape,
  point: Vec2,
  spec: FireDamageSpec = FIRE_DAMAGE_SPEC,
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
export function fireDamageToPoint(
  zone: FireZoneShape,
  point: Vec2,
  spec: FireDamageSpec = FIRE_DAMAGE_SPEC,
): number {
  const distance = fireZoneDistance(zone, point, spec);
  if (distance === null) {
    return 0;
  }
  return fireDamageAt(distance, spec);
}

/**
 * Consome o acumulador de ticks: quantos ticks são devidos e qual o resto.
 * Usado pelo sistema para não perder ticks em frames longos.
 */
export function fireTickCount(
  accumulatorMs: number,
  tickMs: number = FIRE_TUNING.tickMs,
): { readonly ticks: number; readonly remainderMs: number } {
  if (!Number.isFinite(accumulatorMs) || !Number.isFinite(tickMs) || tickMs <= 0) {
    return { ticks: 0, remainderMs: 0 };
  }

  const total = Math.max(0, accumulatorMs);
  const ticks = Math.floor(total / tickMs);
  return { ticks, remainderMs: total - ticks * tickMs };
}

/** Duração determinística de queima de uma poça (6000–8000 ms). */
export function oilBurnDurationMs(seed: number): number {
  const span = FIRE_TUNING.oilBurnMaxMs - FIRE_TUNING.oilBurnMinMs;
  return FIRE_TUNING.oilBurnMinMs + (hashSeed(seed) % (span + 1));
}

/** Atraso determinístico antes de a poça incendiar (80–160 ms). */
export function oilIgnitionDelayMs(seed: number): number {
  const span =
    FIRE_TUNING.oilIgnitionMaxDelayMs - FIRE_TUNING.oilIgnitionMinDelayMs;
  return FIRE_TUNING.oilIgnitionMinDelayMs + (hashSeed(seed ^ 0x51ed270b) % (span + 1));
}

/** Atraso determinístico da reação em cadeia entre barris (180–250 ms). */
export function chainDelayMs(seed: number, index = 0): number {
  const span = FIRE_TUNING.chainMaxDelayMs - FIRE_TUNING.chainMinDelayMs;
  const mixed = hashSeed(seed ^ Math.imul(index + 1, 0x9e3779b1));
  return FIRE_TUNING.chainMinDelayMs + (mixed % (span + 1));
}

/** Intensidade oscilante da luz âmbar de uma fonte de fogo (0,82–1). */
export function fireLightPulse(
  seed: number,
  elapsedMs: number,
  oscillation: number = FIRE_TUNING.lightOscillation,
): number {
  const seconds = (Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0) / 1000;
  const phase = (hashSeed(seed) % 6283) / 1000;
  const wobble = 0.5 + 0.5 * Math.sin(seconds * 8.4 + phase);
  const localOscillation = Number.isFinite(oscillation)
    ? clampRange(oscillation, 0, 1)
    : 0;
  return 1 - localOscillation * wobble;
}

/** Prefixo/alpha de ciclo de vida: sobe no nascimento e cai no fim. */
export function fireLifecycleAlpha(
  remainingMs: number,
  totalMs: number,
  fadeMs: number = FIRE_TUNING.lifecycleFadeMs,
): number {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
    return 0;
  }
  if (!Number.isFinite(totalMs) || totalMs <= 0) {
    return 0;
  }

  const total = Math.max(1, totalMs);
  const remaining = Math.min(total, remainingMs);
  const fade = Number.isFinite(fadeMs) && fadeMs > 0 ? fadeMs : 1;
  const inAlpha = Math.min(1, (total - remaining) / fade);
  const outAlpha = Math.min(1, remaining / fade);
  return clamp01(Math.min(inAlpha, outAlpha));
}

/** Frame determinístico do loop `fx_fire_1..3` (ou do fallback procedural). */
export function fireAnimationFrame(
  seed: number,
  elapsedMs: number,
  frameCount = 3,
  frameMs: number = FIRE_TUNING.fireFrameMs,
): number {
  const frames = Math.max(1, Math.floor(frameCount));
  if (frames === 1) {
    return 0;
  }

  const step = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : 1;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const phase = hashSeed(seed) % frames;
  return (Math.floor(elapsed / step) + phase) % frames;
}

/** Entrada mínima para derivar a origem de um sprite (catálogo/AssetEntry). */
export interface PivotSpec {
  readonly width: number;
  readonly height: number;
  readonly pivot: { readonly x: number; readonly y: number };
}

/**
 * Origem normalizada (0–1) de um sprite a partir do pivot LÓGICO do catálogo.
 *
 * O pivot é declarado no mesmo espaço de `width × height` (ex.: barril 36×48
 * com pivot 18,48 = base-centro). O Phaser quer frações, então 18/36 = 0.5 e
 * 48/48 = 1: a base do sprite cai exatamente em `y` e o eixo horizontal no
 * centro. Entradas inválidas caem no fallback (padrão: base-centro).
 */
export function originFromPivot(
  entry: PivotSpec | null | undefined,
  fallback: Vec2 = { x: 0.5, y: 1 },
): Vec2 {
  const fallbackX = Number.isFinite(fallback.x) ? clamp01(fallback.x) : 0.5;
  const fallbackY = Number.isFinite(fallback.y) ? clamp01(fallback.y) : 1;
  if (!entry || !Number.isFinite(entry.width) || !Number.isFinite(entry.height)) {
    return { x: fallbackX, y: fallbackY };
  }

  const { width, height } = entry;
  const pivot = entry.pivot;
  const pivotX = pivot && Number.isFinite(pivot.x) ? pivot.x : null;
  const pivotY = pivot && Number.isFinite(pivot.y) ? pivot.y : null;

  return {
    x: width > 0 && pivotX !== null ? clamp01(pivotX / width) : fallbackX,
    y: height > 0 && pivotY !== null ? clamp01(pivotY / height) : fallbackY,
  };
}

/** Plano de animação das chamas: frame atual, passo e FPS efetivo. */
export interface FireFramePlan {
  /** Índice do frame em `[0, frameCount)`. */
  readonly frame: number;
  /** Passo entre frames (ms). */
  readonly frameMs: number;
  /** Taxa efetiva do loop (`1000 / frameMs`). */
  readonly fps: number;
}

/**
 * Plano determinístico do loop `fx_fire_1..3`. A fase vem da seed (duas zonas
 * não piscam juntas) e o passo é o `fireFrameMs` do tuning (110 ms ≈ 9,1 FPS).
 */
export function fireFramePlan(
  seed: number,
  elapsedMs: number,
  frameCount = 3,
  frameMs: number = FIRE_TUNING.fireFrameMs,
): FireFramePlan {
  const step =
    Number.isFinite(frameMs) && frameMs > 0 ? frameMs : FIRE_TUNING.fireFrameMs;
  return {
    frame: fireAnimationFrame(seed, elapsedMs, frameCount, step),
    frameMs: step,
    fps: 1000 / step,
  };
}

/**
 * Sem PNG real (`fx_fire_1..3`), as chamas caem no desenho procedural em
 * triângulos. Função pura para a view e os testes decidirem pelo mesmo limiar.
 */
export function shouldUseProceduralFlames(availableFrameCount: number): boolean {
  return !Number.isFinite(availableFrameCount) || availableFrameCount < 1;
}

/** Tamanho exibido de um sprite (unidades lógicas do Phaser). */
export interface Size2D {
  readonly width: number;
  readonly height: number;
}

/**
 * Encaixa (contain) o sprite de tamanho base numa caixa, preservando a
 * proporção da arte — nunca estica a textura HD 3× em um eixo só. Dimensões
 * não finitas/não positivas são normalizadas para 1; caixa inválida em um eixo
 * significa "sem limite" naquele eixo.
 */
export function fitSpriteToBox(
  baseWidth: number,
  baseHeight: number,
  boxWidth: number,
  boxHeight: number,
): Size2D {
  const width = Number.isFinite(baseWidth) && baseWidth > 0 ? baseWidth : 1;
  const height = Number.isFinite(baseHeight) && baseHeight > 0 ? baseHeight : 1;
  const maxWidth = Number.isFinite(boxWidth) && boxWidth > 0 ? boxWidth : null;
  const maxHeight = Number.isFinite(boxHeight) && boxHeight > 0 ? boxHeight : null;
  if (maxWidth === null && maxHeight === null) {
    return { width, height };
  }

  const byWidth = maxWidth === null ? Number.POSITIVE_INFINITY : maxWidth / width;
  const byHeight =
    maxHeight === null ? Number.POSITIVE_INFINITY : maxHeight / height;
  const scale = Math.min(byWidth, byHeight);
  return { width: width * scale, height: height * scale };
}

/** Variante de `fitSpriteToBox` que só limita a largura (ex.: poça de óleo). */
export function fitSpriteToWidth(
  baseWidth: number,
  baseHeight: number,
  targetWidth: number,
): Size2D {
  return fitSpriteToBox(baseWidth, baseHeight, targetWidth, Number.POSITIVE_INFINITY);
}

/** Nº de chamas procedurais do fallback, proporcional ao raio (1–8). */
export function flameDensity(radiusPx: number, maxFlames = 8): number {
  if (!Number.isFinite(radiusPx) || radiusPx <= 0) {
    return 1;
  }
  const cap = Math.max(1, Math.floor(maxFlames));
  return Math.min(cap, Math.max(1, Math.round(radiusPx / 24)));
}

/** Raio de fogo de uma poça a partir da largura da arte (36–96 px). */
export function fireSpreadRadiusForPool(widthPx: number): number {
  const width = Number.isFinite(widthPx) ? Math.max(0, widthPx) : 0;
  return Math.min(96, Math.max(36, Math.round(width / 2) + 8));
}

/** Teste circular barato (bordas inclusivas); usado por cadeia e óleo. */
export function withinRadius(a: Vec2, b: Vec2, radiusPx: number): boolean {
  if (!Number.isFinite(radiusPx) || radiusPx < 0) {
    return false;
  }
  return Math.hypot(a.x - b.x, a.y - b.y) <= radiusPx;
}

/**
 * Atraso da cadeia para todos os barris dentro de `chainRadiusPx`, na ordem
 * recebida. Função pura: devolve índices, o chamador agenda as detonações.
 */
export function barrelsInChainRange(
  center: Vec2,
  barrels: readonly { readonly id: string; readonly center: Vec2 }[],
  radiusPx: number = FIRE_TUNING.chainRadiusPx,
): readonly string[] {
  const ids: string[] = [];
  for (const barrel of barrels) {
    if (withinRadius(center, barrel.center, radiusPx)) {
      ids.push(barrel.id);
    }
  }
  return ids;
}
