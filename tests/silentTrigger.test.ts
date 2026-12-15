import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import {
  SILENT_TRIGGER_KINDS,
  SILENT_TRIGGER_SPRITES,
  type SilentTriggerKind,
} from '../src/shared/silentExtractionMath';
import { SilentTrigger } from '../src/game/entities/SilentTrigger';
import {
  InteractionSystem,
  type Interactable,
} from '../src/game/systems/InteractionSystem';

class FakeGraphics {
  visible = true;
  alpha = 1;
  cleared = 0;

  fillStyle(): this {
    return this;
  }
  lineStyle(): this {
    return this;
  }
  fillRect(): this {
    return this;
  }
  strokeRect(): this {
    return this;
  }
  fillCircle(): this {
    return this;
  }
  fillEllipse(): this {
    return this;
  }
  strokeEllipse(): this {
    return this;
  }
  beginPath(): this {
    return this;
  }
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  strokePath(): this {
    return this;
  }
  clear(): this {
    this.cleared += 1;
    return this;
  }
  setVisible(value: boolean): this {
    this.visible = value;
    return this;
  }
  setAlpha(value: number): this {
    this.alpha = value;
    return this;
  }
  destroy(): void {}
}

class FakeImage extends FakeGraphics {
  readonly key: string;
  originX = 0.5;
  originY = 0.5;
  scaleX = 1;
  scaleY = 1;

  constructor(key: string) {
    super();
    this.key = key;
  }

  setOrigin(x: number, y = x): this {
    this.originX = x;
    this.originY = y;
    return this;
  }
  setScale(x: number, y = x): this {
    this.scaleX = x;
    this.scaleY = y;
    return this;
  }
  setTint(): this {
    return this;
  }
  setDepth(): this {
    return this;
  }
}

class FakeContainer {
  readonly children: unknown[] = [];

  setDepth(): this {
    return this;
  }
  add(child: unknown): this {
    this.children.push(child);
    return this;
  }
  destroy(): void {}
}

interface FakeScene {
  readonly scene: Phaser.Scene;
  readonly images: FakeImage[];
  readonly graphics: FakeGraphics[];
  readonly frames: Map<string, { width: number; height: number }>;
}

function makeScene(
  frames: Map<string, { width: number; height: number }> = new Map(),
  options: { withMake?: boolean } = {},
): FakeScene {
  const images: FakeImage[] = [];
  const graphics: FakeGraphics[] = [];
  const scene = {
    add: {
      container: () => new FakeContainer(),
      graphics: () => {
        const g = new FakeGraphics();
        graphics.push(g);
        return g;
      },
      image: (_x: number, _y: number, key: string) => {
        const image = new FakeImage(key);
        images.push(image);
        return image;
      },
    },
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) => frames.get(key) ?? null,
    },
    ...(options.withMake
      ? {
          make: {
            graphics: () => {
              const g: Record<string, unknown> = {
                fillStyle: () => g,
                lineStyle: () => g,
                fillRect: () => g,
                strokeRect: () => g,
                fillRoundedRect: () => g,
                strokeRoundedRect: () => g,
                fillCircle: () => g,
                strokeCircle: () => g,
                fillPoints: () => g,
                strokePoints: () => g,
                lineBetween: () => g,
                generateTexture: (key: string, width: number, height: number) => {
                  frames.set(key, { width, height });
                  return g;
                },
                destroy: () => undefined,
              };
              return g;
            },
          },
        }
      : {}),
  } as unknown as Phaser.Scene;
  return { scene, images, graphics, frames };
}

const SPRITE_DIMS: Record<
  string,
  { width: number; height: number; pivot: { x: number; y: number } }
> = {
  prop_silent_lever_off: { width: 28, height: 36, pivot: { x: 14, y: 36 } },
  prop_silent_lever_on: { width: 28, height: 36, pivot: { x: 14, y: 36 } },
  prop_hacker_terminal_idle: { width: 36, height: 42, pivot: { x: 18, y: 42 } },
  prop_hacker_terminal_done: { width: 36, height: 42, pivot: { x: 18, y: 42 } },
  prop_override_panel_locked: { width: 28, height: 38, pivot: { x: 14, y: 38 } },
  prop_override_panel_open: { width: 28, height: 38, pivot: { x: 14, y: 38 } },
};

function entryOf(key: string): AssetEntry {
  const dims = SPRITE_DIMS[key];
  if (!dims) {
    throw new Error(`dimensões ausentes para ${key}`);
  }
  return {
    key,
    category: 'world/props',
    path: `assets/world/props/${key}.png`,
    width: dims.width,
    height: dims.height,
    pixelDensity: 3,
    pivot: dims.pivot,
    sockets: {},
    fallback: { shape: 'rect', color: '#6b6b6b', label: key.toUpperCase() },
    tags: ['p4'],
    available: true,
  };
}

function catalogWithTriggers(): AssetCatalog {
  const assets: Record<string, AssetEntry> = {};
  for (const kind of SILENT_TRIGGER_KINDS) {
    const sprites = SILENT_TRIGGER_SPRITES[kind];
    assets[sprites.inactive] = entryOf(sprites.inactive);
    assets[sprites.active] = entryOf(sprites.active);
  }
  return {
    version: 'test',
    grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
    assets,
  };
}

function framesForTriggers(): Map<string, { width: number; height: number }> {
  const frames = new Map<string, { width: number; height: number }>();
  for (const kind of SILENT_TRIGGER_KINDS) {
    const sprites = SILENT_TRIGGER_SPRITES[kind];
    for (const key of [sprites.inactive, sprites.active]) {
      const dims = SPRITE_DIMS[key]!;
      frames.set(key, {
        width: dims.width * 3,
        height: dims.height * 3,
      });
    }
  }
  return frames;
}

function makeTrigger(
  kind: SilentTriggerKind,
  fake: FakeScene,
  options: {
    catalog?: AssetCatalog;
    onActivate?: () => boolean;
    x?: number;
    y?: number;
  } = {},
) {
  const onActivate = vi.fn(options.onActivate ?? (() => true));
  const trigger = new SilentTrigger(fake.scene, {
    id: `silent-trigger-${kind}-room`,
    kind,
    roomId: 'room',
    x: options.x ?? 300,
    y: options.y ?? 400,
    catalog: options.catalog,
    onActivate,
  });
  return { trigger, onActivate };
}

describe('SilentTrigger — renderização catalog-driven e fallback', () => {
  it('usa os sprites P4 corretos com pivot base-centro e escala lógica 1/3', () => {
    const fake = makeScene(framesForTriggers());
    const catalog = catalogWithTriggers();

    for (const kind of SILENT_TRIGGER_KINDS) {
      const before = fake.images.length;
      const { trigger } = makeTrigger(kind, fake, { catalog });
      const sprites = SILENT_TRIGGER_SPRITES[kind];
      const dims = SPRITE_DIMS[sprites.inactive]!;

      expect(trigger.getInactiveSpriteKey()).toBe(sprites.inactive);
      expect(trigger.getActiveSpriteKey()).toBe(sprites.active);
      expect(trigger.isUsingFallback()).toBe(false);
      expect(trigger.isActivated()).toBe(false);
      expect(trigger.isActiveVisualVisible()).toBe(false);

      const images = fake.images.slice(before);
      expect(images.map((image) => image.key)).toEqual([
        sprites.inactive,
        sprites.active,
      ]);
      expect(images[0]?.originX).toBeCloseTo(dims.pivot.x / dims.width, 8);
      expect(images[0]?.originY).toBeCloseTo(dims.pivot.y / dims.height, 8);
      expect(images[0]?.scaleX).toBeCloseTo(1 / 3, 8);
      expect(images[0]?.scaleY).toBeCloseTo(1 / 3, 8);
      expect(images[1]?.scaleX).toBeCloseTo(1 / 3, 8);
      trigger.destroy();
    }
  });

  it('sem catálogo/texturas usa fallback geométrico e ativa sem lançar', () => {
    const fake = makeScene();
    const { trigger, onActivate } = makeTrigger('lever', fake);
    expect(trigger.isUsingFallback()).toBe(true);
    expect(trigger.getInactiveSpriteKey()).toBe('prop_silent_lever_off');
    expect(trigger.getActiveSpriteKey()).toBe('prop_silent_lever_on');

    expect(() => trigger.interact()).not.toThrow();
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(trigger.isActivated()).toBe(true);
    expect(trigger.isActiveVisualVisible()).toBe(false);
    trigger.destroy();
  });

  it('gera fallback declarado via catálogo quando a textura ainda não existe', () => {
    const frames = new Map<string, { width: number; height: number }>();
    const fake = makeScene(frames, { withMake: true });
    const catalog = catalogWithTriggers();

    const { trigger } = makeTrigger('hacker', fake, { catalog });
    expect(trigger.isUsingFallback()).toBe(false);
    expect(frames.has('prop_hacker_terminal_idle')).toBe(true);
    expect(frames.has('prop_hacker_terminal_done')).toBe(true);
    expect(frames.get('prop_hacker_terminal_idle')).toEqual({
      width: 36,
      height: 42,
    });
    trigger.destroy();
  });
});

describe('SilentTrigger — interação e troca de estado', () => {
  it('onActivate=true troca sprite/prompt, desativa interação e reduz luz', () => {
    const fake = makeScene(framesForTriggers());
    const catalog = catalogWithTriggers();
    const { trigger, onActivate } = makeTrigger('hacker', fake, { catalog });

    const lockedLight = trigger.getLightPoint();
    expect(lockedLight.alpha).toBeGreaterThan(0.5);
    expect(trigger.interactionPrompt).toBe('PAGAR 150 CR [E]');
    expect(trigger.interactionEnabled).toBe(true);

    trigger.interact();
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(trigger.isActivated()).toBe(true);
    expect(trigger.isActiveVisualVisible()).toBe(true);
    expect(trigger.interactionPrompt).toBe('TERMINAL CLANDESTINO ATIVO');
    expect(trigger.interactionEnabled).toBe(false);

    const activeLight = trigger.getLightPoint();
    expect(activeLight.alpha ?? 1).toBeLessThan(lockedLight.alpha ?? 0);
    expect(activeLight.color).toBe(0x22d3ee);

    // Segunda interação é ignorada.
    trigger.interact();
    expect(onActivate).toHaveBeenCalledTimes(1);
    trigger.destroy();
  });

  it('onActivate=false (CR/item insuficiente) mantém gatilho inativo', () => {
    const fake = makeScene(framesForTriggers());
    const catalog = catalogWithTriggers();
    const { trigger, onActivate } = makeTrigger('override', fake, {
      catalog,
      onActivate: () => false,
    });

    trigger.interact();
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(trigger.isActivated()).toBe(false);
    expect(trigger.isActiveVisualVisible()).toBe(false);
    expect(trigger.interactionEnabled).toBe(true);
    expect(trigger.interactionPrompt).toBe('USAR ELETRÔNICO/KEYCARD [E]');
    trigger.destroy();
  });

  it('funciona como Interactable no InteractionSystem (ray 72 px e prompt)', () => {
    const fake = makeScene(framesForTriggers());
    const catalog = catalogWithTriggers();
    const { trigger } = makeTrigger('lever', fake, {
      catalog,
      x: 300,
      y: 400,
    });
    let feet = { x: 300, y: 400 };
    const interaction = new InteractionSystem({
      getPlayerPosition: () => feet,
      isGameplayActive: () => true,
    });
    interaction.register(trigger as Interactable);

    interaction.update();
    expect(interaction.hasTarget()).toBe(true);
    expect(interaction.getPrompt()).toBe('ACIONAR DISJUNTOR [E]');
    interaction.interact();
    expect(trigger.isActivated()).toBe(true);

    interaction.update();
    expect(interaction.hasTarget()).toBe(false);

    const far = makeTrigger('lever', makeScene(framesForTriggers()), {
      catalog,
      x: 500,
      y: 400,
    });
    feet = { x: 300, y: 400 };
    const farInteraction = new InteractionSystem({
      getPlayerPosition: () => feet,
      isGameplayActive: () => true,
    });
    farInteraction.register(far.trigger);
    farInteraction.update();
    expect(farInteraction.hasTarget()).toBe(false);

    interaction.destroy();
    farInteraction.destroy();
    trigger.destroy();
    far.trigger.destroy();
  });
});
