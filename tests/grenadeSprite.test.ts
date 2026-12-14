/**
 * Integração do sprite `fx_grenade`: escala lógica 1/3, origem pelo pivot e
 * preservação do fallback procedural. Usa fakes — nenhum Phaser em runtime.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { GrenadeVisual } from '../src/game/entities/Grenade';
import {
  createGrenadeSpriteVisual,
  GRENADE_SPRITE_KEY,
  withGrenadeSprite,
} from '../src/game/entities/fx/grenadeFx';
import type { AssetCatalog } from '../src/shared/assets';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
) as AssetCatalog;
const ENTRY = catalog.assets[GRENADE_SPRITE_KEY]!;
if (!ENTRY) {
  throw new Error('fx_grenade ausente no catálogo');
}

interface FakeImage {
  scale: { x: number; y: number };
  origin: { x: number; y: number };
  position: { x: number; y: number };
  depth: number;
  visible: boolean;
  active: boolean;
  destroyed: boolean;
  setDepth(value: number): FakeImage;
  setOrigin(x: number, y: number): FakeImage;
  setScale(x: number, y: number): FakeImage;
  setVisible(value: boolean): FakeImage;
  setActive(value: boolean): FakeImage;
  setPosition(x: number, y: number): FakeImage;
  setRotation(radians: number): FakeImage;
  destroy(): void;
}

function fakeImage(): FakeImage {
  const image: FakeImage = {
    scale: { x: 1, y: 1 },
    origin: { x: 0.5, y: 0.5 },
    position: { x: 0, y: 0 },
    depth: 0,
    visible: true,
    active: true,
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
    setVisible(value) {
      this.visible = value;
      return this;
    },
    setActive(value) {
      this.active = value;
      return this;
    },
    setPosition(x, y) {
      this.position = { x, y };
      return this;
    },
    setRotation() {
      return this;
    },
    destroy() {
      this.destroyed = true;
    },
  };
  return image;
}

function fakeScene(textureReady: boolean): {
  scene: Phaser.Scene;
  image: FakeImage;
} {
  const image = fakeImage();
  const scene = {
    textures: {
      exists: () => textureReady,
      getFrame: () => ({
        width: ENTRY.width * 3,
        height: ENTRY.height * 3,
      }),
    },
    registry: { get: () => ({ data: { catalog } }) },
    add: { image: () => image },
  } as unknown as Phaser.Scene;
  return { scene, image };
}

function fakeFallback(scene: Phaser.Scene | null): GrenadeVisual & {
  scene: Phaser.Scene | null;
  destroyed: boolean;
  visible: boolean;
} {
  return {
    scene,
    destroyed: false,
    visible: true,
    setPosition() {},
    setRotation() {},
    setVisible(value) {
      this.visible = value;
    },
    setActive() {},
    destroy() {
      this.destroyed = true;
    },
  };
}

describe('fx_grenade — sprite com escala lógica e fallback', () => {
  it('usa escala 1/3 e origem do pivot (centro) com PNG disponível', () => {
    const { scene, image } = fakeScene(true);
    const visual = createGrenadeSpriteVisual(scene, catalog);

    expect(visual).not.toBeNull();
    expect(image.scale.x).toBeCloseTo(1 / 3, 10);
    expect(image.scale.y).toBeCloseTo(1 / 3, 10);
    expect(image.origin).toEqual({ x: 0.5, y: 0.5 });
    expect(image.depth).toBe(6);

    visual?.setPosition(12, 34);
    visual?.setVisible(true);
    expect(image.position).toEqual({ x: 12, y: 34 });
    expect(image.visible).toBe(true);
    visual?.destroy?.();
    expect(image.destroyed).toBe(true);
  });

  it('mantém o fallback quando a textura não existe', () => {
    const { scene } = fakeScene(false);
    expect(createGrenadeSpriteVisual(scene, catalog)).toBeNull();

    const fallback = fakeFallback(scene);
    expect(withGrenadeSprite(fallback)).toBe(fallback);
  });

  it('promove o fallback injetado e libera os dois visuais no dispose', () => {
    const { scene, image } = fakeScene(true);
    const fallback = fakeFallback(scene);
    const visual = withGrenadeSprite(fallback, catalog);

    expect(visual).not.toBe(fallback);
    expect(fallback.visible).toBe(false);
    expect(image.scale.x).toBeCloseTo(1 / 3, 10);

    visual?.setPosition(50, 60);
    expect(image.position).toEqual({ x: 50, y: 60 });
    visual?.setVisible(true);
    expect(image.visible).toBe(true);

    visual?.destroy?.();
    expect(image.destroyed).toBe(true);
    expect(fallback.destroyed).toBe(true);
  });

  it('sem cena no fallback, devolve o próprio fallback (testes node)', () => {
    const fallback = fakeFallback(null);
    expect(withGrenadeSprite(fallback)).toBe(fallback);
  });
});
