/**
 * WP2.1 — visual da Carga de Demolição: sprite `fx_breach_charge` com escala
 * lógica/pivot do catálogo, fallback geométrico proporcional quando a chave
 * falta/indisponível e LED piscante determinístico. Sem Phaser em runtime.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog } from '../src/shared/assets';
import {
  BREACH_CHARGE_TIMER_MS,
  breachBlinkIntervalMs,
} from '../src/shared/breachMath';
import {
  BREACH_CHARGE_DEPTH,
  BREACH_CHARGE_SPRITE_KEY,
  createBreachChargeVisual,
  planBreachChargeVisual,
} from '../src/game/entities/fx/breachChargeView';
import type { BreachChargeState } from '../src/game/systems/BreachChargeSystem';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
) as AssetCatalog;
const ENTRY = catalog.assets[BREACH_CHARGE_SPRITE_KEY]!;
if (!ENTRY) {
  throw new Error('fx_breach_charge ausente no catálogo');
}

interface FakeImage {
  depth: number;
  origin: { x: number; y: number };
  scale: { x: number; y: number };
  alpha: number;
  destroyed: boolean;
  setDepth(value: number): FakeImage;
  setOrigin(x: number, y: number): FakeImage;
  setScale(x: number, y: number): FakeImage;
  setAlpha(value: number): FakeImage;
  destroy(): void;
}

interface FakeRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  alpha: number;
  depth: number;
  stroke: { width: number; color: number; alpha: number } | null;
  destroyed: boolean;
  setDepth(value: number): FakeRectangle;
  setStrokeStyle(width: number, color: number, alpha?: number): FakeRectangle;
  setAlpha(value: number): FakeRectangle;
  destroy(): void;
}

interface FakeCircle {
  x: number;
  y: number;
  radius: number;
  color: number;
  alpha: number;
  depth: number;
  scale: { x: number; y: number };
  destroyed: boolean;
  setPosition(x: number, y: number): FakeCircle;
  setDepth(value: number): FakeCircle;
  setAlpha(value: number): FakeCircle;
  setScale(x: number, y?: number): FakeCircle;
  setFillStyle(color: number, alpha?: number): FakeCircle;
  destroy(): void;
}

function fakeImage(): FakeImage {
  const image: FakeImage = {
    depth: 0,
    origin: { x: 0.5, y: 0.5 },
    scale: { x: 1, y: 1 },
    alpha: 1,
    destroyed: false,
    setDepth(value) {
      this.depth = value;
      return this;
    },
    setOrigin(x, y) {
      this.origin = { x, y };
      return this;
    },
    setScale(x, y) {
      this.scale = { x, y };
      return this;
    },
    setAlpha(value) {
      this.alpha = value;
      return this;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return image;
}

function fakeRectangle(): FakeRectangle {
  const rectangle: FakeRectangle = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    color: 0,
    alpha: 1,
    depth: 0,
    stroke: null,
    destroyed: false,
    setDepth(value) {
      this.depth = value;
      return this;
    },
    setStrokeStyle(width, color, alpha = 1) {
      this.stroke = { width, color, alpha };
      return this;
    },
    setAlpha(value) {
      this.alpha = value;
      return this;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return rectangle;
}

function fakeCircle(): FakeCircle {
  const circle: FakeCircle = {
    x: 0,
    y: 0,
    radius: 0,
    color: 0,
    alpha: 1,
    depth: 0,
    scale: { x: 1, y: 1 },
    destroyed: false,
    setPosition(x, y) {
      this.x = x;
      this.y = y;
      return this;
    },
    setDepth(value) {
      this.depth = value;
      return this;
    },
    setAlpha(value) {
      this.alpha = value;
      return this;
    },
    setScale(x, y = x) {
      this.scale = { x, y };
      return this;
    },
    setFillStyle(color, alpha = 1) {
      this.color = color;
      this.alpha = alpha;
      return this;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return circle;
}

function fakeScene(textureReady: boolean): {
  scene: Phaser.Scene;
  images: FakeImage[];
  rectangles: FakeRectangle[];
  circles: FakeCircle[];
} {
  const images: FakeImage[] = [];
  const rectangles: FakeRectangle[] = [];
  const circles: FakeCircle[] = [];
  const scene = {
    textures: {
      exists: () => textureReady,
      getFrame: () => ({
        width: ENTRY.width * (ENTRY.pixelDensity ?? 1),
        height: ENTRY.height * (ENTRY.pixelDensity ?? 1),
      }),
    },
    add: {
      image: () => {
        const image = fakeImage();
        images.push(image);
        return image;
      },
      rectangle: (x: number, y: number, width: number, height: number, color: number) => {
        const rectangle = fakeRectangle();
        rectangle.x = x;
        rectangle.y = y;
        rectangle.width = width;
        rectangle.height = height;
        rectangle.color = color;
        rectangles.push(rectangle);
        return rectangle;
      },
      circle: (x: number, y: number, radius: number, color: number, alpha: number) => {
        const circle = fakeCircle();
        circle.x = x;
        circle.y = y;
        circle.radius = radius;
        circle.color = color;
        circle.alpha = alpha;
        circles.push(circle);
        return circle;
      },
    },
  } as unknown as Phaser.Scene;
  return { scene, images, rectangles, circles };
}

function charge(overrides: Partial<BreachChargeState> = {}): BreachChargeState {
  return {
    id: 'breach-0',
    targetId: 'fragile-0',
    targetKind: 'fragile',
    x: 98,
    y: 40,
    side: 'left',
    totalMs: BREACH_CHARGE_TIMER_MS,
    remainingMs: BREACH_CHARGE_TIMER_MS,
    elapsedMs: 0,
    ...overrides,
  };
}

describe('breachChargeView — plano e fallback', () => {
  it('a chave fx_breach_charge tem 16×18 lógicos, density 3 e pivot 8/9', () => {
    expect(ENTRY.key).toBe('fx_breach_charge');
    expect(ENTRY.available).toBe(true);
    expect(ENTRY.width).toBe(16);
    expect(ENTRY.height).toBe(18);
    expect(ENTRY.pixelDensity).toBe(3);
    expect(ENTRY.pivot).toEqual({ x: 8, y: 9 });
    expect(ENTRY.sockets).toEqual({});
  });

  it('usa sprite do catálogo com escala lógica 1/3 e pivot normalizado', () => {
    const { scene } = fakeScene(true);
    const plan = planBreachChargeVisual(scene, catalog);

    expect(plan.mode).toBe('sprite');
    expect(plan.key).toBe(BREACH_CHARGE_SPRITE_KEY);
    expect(plan.width).toBe(ENTRY.width);
    expect(plan.height).toBe(ENTRY.height);
    expect(plan.scale.x).toBeCloseTo(1 / 3, 10);
    expect(plan.scale.y).toBeCloseTo(1 / 3, 10);
    expect(plan.origin).toEqual({
      x: ENTRY.pivot.x / ENTRY.width,
      y: ENTRY.pivot.y / ENTRY.height,
    });

    const fake = fakeScene(true);
    createBreachChargeVisual(fake.scene, catalog, charge());
    expect(fake.images).toHaveLength(1);
    expect(fake.images[0]?.origin).toEqual(plan.origin);
    expect(fake.images[0]?.scale.x).toBeCloseTo(1 / 3, 10);
    expect(fake.images[0]?.scale.y).toBeCloseTo(1 / 3, 10);
    // Frame físico 48×54 × 1/3 = 16×18 lógicos (sem escala 3× na screen).
    expect(fake.images[0]!.scale.x * ENTRY.width * ENTRY.pixelDensity!).toBeCloseTo(16, 10);
    expect(fake.images[0]!.scale.y * ENTRY.height * ENTRY.pixelDensity!).toBeCloseTo(18, 10);
    expect(fake.images[0]?.depth).toBe(BREACH_CHARGE_DEPTH);
  });

  it('cai no fallback geométrico 16×18 quando a chave não existe no catálogo', () => {
    const { scene } = fakeScene(true);
    const withoutKey: AssetCatalog = {
      ...catalog,
      assets: { ...catalog.assets },
    };
    delete withoutKey.assets[BREACH_CHARGE_SPRITE_KEY];

    const plan = planBreachChargeVisual(scene, withoutKey);
    expect(plan.mode).toBe('fallback');
    expect(plan.key).toBeNull();
    expect(plan.width).toBe(16);
    expect(plan.height).toBe(18);
    expect(plan.origin).toEqual({ x: 0.5, y: 0.5 });

    const fallback = fakeScene(true);
    const visual = createBreachChargeVisual(fallback.scene, withoutKey, charge());
    expect(fallback.images).toHaveLength(0);
    expect(fallback.rectangles).toHaveLength(1);
    expect(fallback.rectangles[0]).toMatchObject({
      x: 98,
      y: 40,
      width: 16,
      height: 18,
      depth: BREACH_CHARGE_DEPTH,
    });
    expect(fallback.circles).toHaveLength(1);

    visual.destroy();
    expect(fallback.rectangles[0]?.destroyed).toBe(true);
    expect(fallback.circles[0]?.destroyed).toBe(true);
  });

  it('também cai no fallback com available:false ou textura ausente', () => {
    const { scene } = fakeScene(true);
    const unavailable: AssetCatalog = {
      ...catalog,
      assets: {
        ...catalog.assets,
        [BREACH_CHARGE_SPRITE_KEY]: { ...ENTRY, available: false },
      },
    };
    const planUnavailable = planBreachChargeVisual(scene, unavailable);
    expect(planUnavailable.mode).toBe('fallback');
    expect(planUnavailable.width).toBe(ENTRY.width);
    expect(planUnavailable.height).toBe(ENTRY.height);

    const noTexture = fakeScene(false);
    expect(planBreachChargeVisual(noTexture.scene, catalog).mode).toBe('fallback');
    expect(planBreachChargeVisual(noTexture.scene, null).mode).toBe('fallback');
  });
});

describe('breachChargeView — LED piscante e pulso', () => {
  it('acende/apaga pelo intervalo determinístico e muda para vermelho perto do fim', () => {
    const fake = fakeScene(true);
    const visual = createBreachChargeVisual(fake.scene, catalog, charge());
    const led = fake.circles[0]!;
    const interval = breachBlinkIntervalMs(
      BREACH_CHARGE_TIMER_MS,
      BREACH_CHARGE_TIMER_MS,
    );

    visual.update(charge({ elapsedMs: 0 }));
    expect(led.alpha).toBe(1);
    expect(led.color).toBe(0xffb347);

    visual.update(charge({ elapsedMs: interval / 2 + 1 }));
    expect(led.alpha).toBe(0.18);

    visual.update(
      charge({
        elapsedMs: 0,
        remainingMs: BREACH_CHARGE_TIMER_MS * 0.1,
      }),
    );
    expect(led.alpha).toBe(1);
    expect(led.color).toBe(0xff4d3d);
  });
});
