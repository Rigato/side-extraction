/**
 * Visual da Carga de Demolição plantada (`fx_breach_charge` + LED piscante).
 *
 * O sprite vem do catálogo (`getCatalogDisplayScale` + `catalogPivotOrigin`),
 * nunca de dimensões hardcoded. Sem a chave, com `available: false` ou sem a
 * textura carregada, cai num fallback geométrico proporcional (corpo + LED)
 * usando as dimensões/cor do catálogo quando existirem.
 *
 * O módulo só importa `Phaser` como TIPO em runtime: os testes node usam uma
 * cena falsa mínima (sem canvas), como `grenadeFx`.
 */
import type Phaser from 'phaser';
import {
  breachBlinkIntervalMs,
  breachProgress,
  isBreachLedLit,
} from '../../../shared/breachMath';
import type { AssetCatalog } from '../../../shared/assets';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../../assets/catalogDisplay';
import type {
  BreachChargeState,
  BreachChargeVisual,
} from '../../systems/BreachChargeSystem';

/** Chave do sprite da carga no catálogo. */
export const BREACH_CHARGE_SPRITE_KEY = 'fx_breach_charge';

/** Profundidade acima dos sólidos/tiles, junto aos outros FX. */
export const BREACH_CHARGE_DEPTH = 7;

const DEFAULT_WIDTH = 16;
const DEFAULT_HEIGHT = 18;
const DEFAULT_COLOR = 0xd97706;
const LED_BASE_COLOR = 0xffb347;
const LED_DANGER_COLOR = 0xff4d3d;

/** Plano de render resolvido para sprite real ou fallback geométrico. */
export interface BreachChargeVisualPlan {
  readonly mode: 'sprite' | 'fallback';
  readonly key: string | null;
  readonly width: number;
  readonly height: number;
  readonly origin: Scale2D;
  readonly scale: Scale2D;
  readonly color: number;
}

function parseColor(value: string | undefined, fallback: number): number {
  if (!value) {
    return fallback;
  }
  const parsed = Number.parseInt(value.replace('#', ''), 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

/**
 * Decide entre sprite do catálogo e fallback geométrico. `available: false`
 * ou entrada ausente nunca usam o PNG; ainda assim o fallback preserva a
 * proporção lógica declarada (ou 16×18 quando o catálogo não tem a chave).
 */
export function planBreachChargeVisual(
  scene: Pick<Phaser.Scene, 'textures'>,
  catalog: AssetCatalog | null | undefined,
): BreachChargeVisualPlan {
  const entry = catalog?.assets?.[BREACH_CHARGE_SPRITE_KEY];
  const color = parseColor(entry?.fallback?.color, DEFAULT_COLOR);
  const width = positive(entry?.width, DEFAULT_WIDTH);
  const height = positive(entry?.height, DEFAULT_HEIGHT);

  if (
    entry &&
    entry.available !== false &&
    scene.textures?.exists(entry.key)
  ) {
    return {
      mode: 'sprite',
      key: entry.key,
      width,
      height,
      origin: catalogPivotOrigin(entry),
      scale: getCatalogDisplayScale(scene, entry),
      color,
    };
  }

  return {
    mode: 'fallback',
    key: null,
    width,
    height,
    origin: { x: 0.5, y: 0.5 },
    scale: { x: 1, y: 1 },
    color,
  };
}

interface LedLike {
  setPosition(x: number, y: number): LedLike;
  setDepth(depth: number): LedLike;
  setAlpha(alpha: number): LedLike;
  setScale(x: number, y?: number): LedLike;
  setFillStyle(color: number, alpha?: number): LedLike;
  destroy(): void;
}

interface BodyLike {
  setDepth(depth: number): BodyLike;
  setStrokeStyle?(lineWidth: number, color: number, alpha?: number): BodyLike;
  setAlpha(alpha: number): BodyLike;
  destroy(): void;
}

function ledColorForProgress(progress: number): number {
  return progress >= 0.7 ? LED_DANGER_COLOR : LED_BASE_COLOR;
}

/**
 * Cria o visual completo da carga. Em modo sprite usa escala lógica/pivot do
 * catálogo; em modo fallback desenha um retângulo proporcional e o LED.
 * Ambos recebem o mesmo LED piscante que acelera perto da detonação.
 */
export function createBreachChargeVisual(
  scene: Phaser.Scene,
  catalog: AssetCatalog | null | undefined,
  charge: BreachChargeState,
): BreachChargeVisual {
  const plan = planBreachChargeVisual(scene, catalog);
  const ledRadius = Math.max(1.5, plan.height * 0.09);
  const ledOffsetY = -plan.height * 0.32;
  let body: BodyLike;

  if (plan.mode === 'sprite' && plan.key) {
    body = scene.add
      .image(charge.x, charge.y, plan.key)
      .setDepth(BREACH_CHARGE_DEPTH)
      .setOrigin(plan.origin.x, plan.origin.y)
      .setScale(plan.scale.x, plan.scale.y) as unknown as BodyLike;
  } else {
    const rectangle = scene.add
      .rectangle(charge.x, charge.y, plan.width, plan.height, plan.color, 1)
      .setDepth(BREACH_CHARGE_DEPTH);
    rectangle.setStrokeStyle(1, 0x1c1917, 0.9);
    body = rectangle as unknown as BodyLike;
  }

  const led = scene.add
    .circle(
      charge.x,
      charge.y + ledOffsetY,
      ledRadius,
      LED_BASE_COLOR,
      1,
    )
    .setDepth(BREACH_CHARGE_DEPTH + 0.1) as unknown as LedLike;

  let disposed = false;

  return {
    update(state: BreachChargeState): void {
      if (disposed) {
        return;
      }
      const progress = breachProgress(state.remainingMs, state.totalMs);
      const lit = isBreachLedLit(state.elapsedMs, state.remainingMs, state.totalMs);
      const interval = breachBlinkIntervalMs(state.remainingMs, state.totalMs);

      led.setFillStyle(ledColorForProgress(progress), 1);
      led.setAlpha(lit ? 1 : 0.18);
      led.setScale((0.85 + 0.35 * progress) * (lit ? 1 : 0.72));

      // Pulso sutil do corpo acompanha o LED; o intervalo encolhe com o fuse.
      const pulse = ledIntervalPulse(interval, state.elapsedMs, progress);
      body.setAlpha(0.82 + 0.18 * pulse);
    },
    destroy(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      body.destroy();
      led.destroy();
    },
  };
}

/** 0..1 determinístico para o pulso do corpo (período = intervalo do LED). */
function ledIntervalPulse(
  intervalMs: number,
  elapsedMs: number,
  progress: number,
): number {
  const safeInterval = intervalMs > 0 ? intervalMs : 140;
  const wave = 0.5 + 0.5 * Math.cos((elapsedMs / safeInterval) * Math.PI * 2);
  return wave * (0.55 + 0.45 * progress);
}
