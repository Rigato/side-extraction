import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import { ExtractionPoint } from '../src/game/entities/ExtractionPoint';

class FakeGraphics {
  visible = true;
  alpha = 1;
  fillStyle(): this { return this; }
  lineStyle(): this { return this; }
  fillRect(): this { return this; }
  strokeRect(): this { return this; }
  fillCircle(): this { return this; }
  fillEllipse(): this { return this; }
  strokeEllipse(): this { return this; }
  beginPath(): this { return this; }
  moveTo(): this { return this; }
  lineTo(): this { return this; }
  strokePath(): this { return this; }
  clear(): this { return this; }
  setVisible(value: boolean): this { this.visible = value; return this; }
  setAlpha(value: number): this { this.alpha = value; return this; }
  destroy(): void {}
}

class FakeImage extends FakeGraphics {
  readonly key: string;
  originX = 0.5;
  originY = 0.5;
  scaleX = 1;
  scaleY = 1;
  constructor(key = '') { super(); this.key = key; }
  setOrigin(x: number, y = x): this { this.originX = x; this.originY = y; return this; }
  setScale(x: number, y = x): this { this.scaleX = x; this.scaleY = y; return this; }
  setTint(): this { return this; }
  setDepth(): this { return this; }
}

class FakeContainer {
  readonly children: unknown[] = [];
  setDepth(): this { return this; }
  add(child: unknown): this { this.children.push(child); return this; }
  destroy(): void {}
}

class FakeTween { remove(): void {} }

function makeScene(frames: Map<string, { width: number; height: number }>) {
  const images: FakeImage[] = [];
  const scene = {
    add: {
      container: () => new FakeContainer(),
      graphics: () => new FakeGraphics(),
      image: (_x: number, _y: number, key?: string) => {
        const image = new FakeImage(key);
        images.push(image);
        return image;
      },
    },
    tweens: { add: () => new FakeTween() },
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) => frames.get(key) ?? null,
    },
  } as unknown as Phaser.Scene;
  return { scene, images };
}

function entryFor(key: string, width: number, height: number): AssetEntry {
  return {
    key,
    category: 'world/props',
    path: `assets/world/props/${key}.png`,
    width,
    height,
    pixelDensity: 3,
    pivot: { x: width / 2, y: height },
    sockets: {},
    fallback: { shape: 'rect', color: '#6b6b6b', label: 'TERM' },
    tags: ['extraction'],
    available: true,
  };
}

function framesFor(...keys: string[]): Map<string, { width: number; height: number }> {
  const map = new Map<string, { width: number; height: number }>();
  for (const key of keys) {
    map.set(key, { width: 108, height: 168 });
  }
  return map;
}

function catalogFor(...entries: AssetEntry[]): AssetCatalog {
  const assets: Record<string, AssetEntry> = {};
  for (const entry of entries) {
    assets[entry.key] = entry;
  }
  return {
    version: 'test',
    grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
    assets,
  };
}

describe('ExtractionPoint — WP4.11 sprites P4 silenciosos (locked/ready)', () => {
  it('usa prop_extraction_silent_locked ↔ ready via catálogo, pivot base-centro e escala 1/3', () => {
    const lockedKey = 'prop_extraction_silent_locked';
    const readyKey = 'prop_extraction_silent_ready';
    const frames = framesFor(lockedKey, readyKey);
    const fake = makeScene(frames);
    const catalog = catalogFor(
      entryFor(lockedKey, 36, 56),
      entryFor(readyKey, 36, 56),
    );

    const point = new ExtractionPoint(fake.scene, {
      id: 'extraction-silent',
      x: 800,
      y: 400,
      variant: 'silent',
      catalog,
    });

    expect(point.getInactiveSpriteKey()).toBe(lockedKey);
    expect(point.getActiveSpriteKey()).toBe(readyKey);
    expect(point.isUsingFallback()).toBe(false);
    expect(point.isLocked()).toBe(true);
    expect(point.isTerminalActive()).toBe(false);

    const images = fake.images.filter((image) =>
      [lockedKey, readyKey].includes(image.key),
    );
    expect(images.map((image) => image.key)).toEqual([lockedKey, readyKey]);
    for (const image of images) {
      expect(image.originX).toBeCloseTo(0.5, 8);
      expect(image.originY).toBeCloseTo(1, 8);
      expect(image.scaleX).toBeCloseTo(1 / 3, 8);
      expect(image.scaleY).toBeCloseTo(1 / 3, 8);
    }

    point.setLocked(false);
    expect(point.isLocked()).toBe(false);
    expect(point.isTerminalActive()).toBe(true);
    expect(images[0]?.visible).toBe(false);
    expect(images[1]?.visible).toBe(true);
    expect(point.interactionPrompt).toContain('EXTRAÇÃO SILENCIOSA [LIBERADA]');
    point.destroy();
  });

  it('mantém alarme em prop_extraction_terminal_idle/active', () => {
    const idleKey = 'prop_extraction_terminal_idle';
    const activeKey = 'prop_extraction_terminal_active';
    const fake = makeScene(framesFor(idleKey, activeKey));
    const catalog = catalogFor(
      entryFor(idleKey, 36, 56),
      entryFor(activeKey, 36, 56),
    );
    const point = new ExtractionPoint(fake.scene, {
      id: 'extraction-alarm',
      x: 200,
      y: 400,
      variant: 'alarm',
      catalog,
    });
    expect(point.getInactiveSpriteKey()).toBe(idleKey);
    expect(point.getActiveSpriteKey()).toBe(activeKey);
    expect(point.getLabel()).toBe('EXTRAÇÃO RUIDOSA [ALARME · DEFESA]');
    expect(point.isLocked()).toBe(false);
    point.setPhase('alarm');
    expect(point.isTerminalActive()).toBe(true);
    point.destroy();
  });
});
