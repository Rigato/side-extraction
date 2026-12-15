/**
 * WP4.9 — Renderização catalog-driven dos caixotes e manutenção do contrato
 * de interação/bounds. Cena Phaser mínima (sem registry de boot): o catálogo é
 * injetado explicitamente para exercitar escala 1/3, pivot base e fallback.
 */
import type Phaser from 'phaser';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CONTAINER_SIZE,
  Container,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import { gameBus } from '../src/shared/gameBus';
import type { ItemInstance } from '../src/shared/items';
import type { InventoryPort } from '../src/shared/ports';
import { LOOT_CRATE_PROFILES } from '../src/shared/lootCrateProfile';

interface Vec {
  x: number;
  y: number;
}

interface FakeImage {
  readonly kind: 'image';
  readonly key: string;
  x: number;
  y: number;
  origin: Vec;
  scale: Vec;
  alpha: number;
  visible: boolean;
  destroyed: boolean;
  setOrigin(x: number, y: number): FakeImage;
  setScale(x: number, y: number): FakeImage;
  setDepth(): FakeImage;
  setAlpha(alpha: number): FakeImage;
  setVisible(visible: boolean): FakeImage;
  destroy(): void;
}

interface FakeRectangle {
  readonly kind: 'rectangle';
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  alpha: number;
  visible: boolean;
  destroyed: boolean;
  setStrokeStyle(): FakeRectangle;
  setDepth(): FakeRectangle;
  setAlpha(alpha: number): FakeRectangle;
  setVisible(visible: boolean): FakeRectangle;
  destroy(): void;
}

interface FakeGraphics {
  readonly kind: 'graphics';
  alpha: number;
  visible: boolean;
  destroyed: boolean;
  lineStyle(): FakeGraphics;
  strokeRect(): FakeGraphics;
  lineBetween(): FakeGraphics;
  fillStyle(): FakeGraphics;
  fillCircle(): FakeGraphics;
  setDepth(): FakeGraphics;
  setAlpha(alpha: number): FakeGraphics;
  setVisible(visible: boolean): FakeGraphics;
  destroy(): void;
}

interface FakeSceneResult {
  scene: Phaser.Scene;
  images: FakeImage[];
  rectangles: FakeRectangle[];
  graphics: FakeGraphics[];
}

function fakeScene(frames: ReadonlyMap<string, Vec>): FakeSceneResult {
  const images: FakeImage[] = [];
  const rectangles: FakeRectangle[] = [];
  const graphics: FakeGraphics[] = [];

  const image = (x: number, y: number, key: string): FakeImage => {
    const object: FakeImage = {
      kind: 'image',
      key,
      x,
      y,
      origin: { x: 0.5, y: 0.5 },
      scale: { x: 1, y: 1 },
      alpha: 1,
      visible: true,
      destroyed: false,
      setOrigin(ox, oy) {
        object.origin = { x: ox, y: oy };
        return object;
      },
      setScale(sx, sy) {
        object.scale = { x: sx, y: sy };
        return object;
      },
      setDepth() {
        return object;
      },
      setAlpha(alpha) {
        object.alpha = alpha;
        return object;
      },
      setVisible(visible) {
        object.visible = visible;
        return object;
      },
      destroy() {
        object.destroyed = true;
      },
    };
    images.push(object);
    return object;
  };

  const rectangle = (
    x: number,
    y: number,
    width: number,
    height: number,
    color: number,
  ): FakeRectangle => {
    const object: FakeRectangle = {
      kind: 'rectangle',
      x,
      y,
      width,
      height,
      color,
      alpha: 1,
      visible: true,
      destroyed: false,
      setStrokeStyle() {
        return object;
      },
      setDepth() {
        return object;
      },
      setAlpha(alpha) {
        object.alpha = alpha;
        return object;
      },
      setVisible(visible) {
        object.visible = visible;
        return object;
      },
      destroy() {
        object.destroyed = true;
      },
    };
    rectangles.push(object);
    return object;
  };

  const graphic = (): FakeGraphics => {
    const object: FakeGraphics = {
      kind: 'graphics',
      alpha: 1,
      visible: true,
      destroyed: false,
      lineStyle() {
        return object;
      },
      strokeRect() {
        return object;
      },
      lineBetween() {
        return object;
      },
      fillStyle() {
        return object;
      },
      fillCircle() {
        return object;
      },
      setDepth() {
        return object;
      },
      setAlpha(alpha) {
        object.alpha = alpha;
        return object;
      },
      setVisible(visible) {
        object.visible = visible;
        return object;
      },
      destroy() {
        object.destroyed = true;
      },
    };
    graphics.push(object);
    return object;
  };

  const scene = {
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) => (frames.get(key) ?? null) as unknown as Phaser.Textures.Frame,
    },
    add: { image, rectangle, graphics: graphic },
  } as unknown as Phaser.Scene;

  return { scene, images, rectangles, graphics };
}

function catalogEntry(key: string, width: number, height: number, color: string): AssetEntry {
  const profile = LOOT_CRATE_PROFILES[
    (Object.keys(LOOT_CRATE_PROFILES) as (keyof typeof LOOT_CRATE_PROFILES)[]).find(
      (id) => LOOT_CRATE_PROFILES[id].textureKey === key,
    ) ?? 'common'
  ];
  return {
    key,
    category: 'world/props',
    path: `assets/world/props/${key}.png`,
    width,
    height,
    pixelDensity: 3,
    pivot: { x: width / 2, y: height },
    sockets: {},
    fallback: { shape: 'rect', color, label: profile.fallbackLabel },
    tags: ['world', 'prop', 'container'],
    available: true,
  };
}

function makeCatalog(entries: readonly AssetEntry[]): AssetCatalog {
  return {
    version: 'test',
    grid: { tileSize: 48, characterHeight: 64, unit: 'px' },
    assets: Object.fromEntries(entries.map((entry) => [entry.key, entry])),
  };
}

const INVENTORY: InventoryPort = {
  countAmmo: () => 0,
  consumeAmmo: () => false,
  addLoot: () => false,
  getEquippedWeapon: () => null,
  getAttachedMods: () => ({
    muzzle: null,
    optic: null,
    underbarrel: null,
    magazine: null,
    stock: null,
  }),
  getWeaponSlots: () => [null, null],
  getActiveWeaponSlot: () => 0,
};

function definition(overrides: Partial<ContainerDefinition> = {}): ContainerDefinition {
  return {
    id: 'crate-render-test',
    title: 'CAIXA MILITAR',
    x: 1000,
    y: 500,
    seed: 23111,
    tableId: 'military_crate',
    textureKey: 'prop_crate_military',
    ...overrides,
  };
}

const created: Container[] = [];

afterEach(() => {
  for (const container of created.splice(0)) {
    container.destroy();
  }
  gameBus.publishContainer(null);
});

function create(
  def: ContainerDefinition,
  fake: FakeSceneResult,
  catalog: AssetCatalog | null,
  crateTextureKey?: string,
): Container {
  const container = new Container(def, {
    scene: fake.scene,
    inventory: INVENTORY,
    catalog: catalog ?? undefined,
    crateTextureKey,
  });
  created.push(container);
  return container;
}

describe('Container — renderização catalog-driven (WP4.9)', () => {
  it('usa pivot base e escala lógica 1/3 da entrada do catálogo', () => {
    const military = catalogEntry('prop_crate_military', 36, 28, '#4e5c44');
    const fake = fakeScene(new Map([['prop_crate_military', { x: 108, y: 84 }]]));
    const def = definition({ textureKey: 'prop_crate_military' });

    const container = create(def, fake, makeCatalog([military]));

    expect(container.bounds).toEqual({ x: 1000, y: 500, width: 48, height: 48 });
    expect(fake.rectangles).toHaveLength(0);
    expect(fake.images).toHaveLength(1);
    const image = fake.images[0];
    expect(image?.key).toBe('prop_crate_military');
    // Base no piso do AABB, centrada em x: 1000 + 24 / 500 + 48.
    expect(image?.x).toBe(def.x + CONTAINER_SIZE / 2);
    expect(image?.y).toBe(def.y + CONTAINER_SIZE);
    expect(image?.origin).toEqual({ x: 0.5, y: 1 });
    expect(image?.scale.x).toBeCloseTo(1 / 3, 10);
    expect(image?.scale.y).toBeCloseTo(1 / 3, 10);
    // O frame HD 108×84 × 1/3 = 36×28 lógicos, apoiados na base: topo em 520.
    expect(image!.y - 84 * image!.scale.y).toBe(def.y + 20);
    expect(84 * image!.scale.y).toBe(28);
    expect(108 * image!.scale.x).toBe(36);
    // Arte HD presente: sem overlay procedural legado.
    expect(fake.graphics).toHaveLength(0);
  });

  it('aplica a mesma base/pivot ao caixote comum 48×48', () => {
    const common = catalogEntry('prop_crate', 48, 48, '#6b583c');
    const fake = fakeScene(new Map([['prop_crate', { x: 144, y: 144 }]]));
    const container = create(definition({ textureKey: undefined }), fake, makeCatalog([common]));

    const image = fake.images[0];
    expect(image?.key).toBe('prop_crate');
    expect(image?.x).toBe(1024);
    expect(image?.y).toBe(548);
    expect(image?.origin).toEqual({ x: 0.5, y: 1 });
    expect(image?.scale).toEqual({ x: 1 / 3, y: 1 / 3 });
    expect(container.bounds.width).toBe(48);
  });

  it('resolve o catálogo do boot quando não há injeção explícita', () => {
    const tech = catalogEntry('prop_crate_tech', 36, 28, '#384445');
    const catalog = makeCatalog([tech]);
    const fake = fakeScene(new Map([['prop_crate_tech', { x: 108, y: 84 }]]));
    // registry mínimo, no formato de `REGISTRY_KEYS.bootData` do bootstrap.
    (fake.scene as unknown as { registry: { get(key: string): unknown } }).registry = {
      get: () => ({ catalog, fallbackKeys: [], availableKeys: ['prop_crate_tech'] }),
    };

    const container = create(
      definition({
        id: 'crate-tech-boot',
        title: 'CASE TÉCNICO',
        tableId: 'tech_crate',
        textureKey: 'prop_crate_tech',
      }),
      fake,
      null,
    );

    expect(fake.images[0]?.key).toBe('prop_crate_tech');
    expect(container.loot.toUiState().title).toBe('CASE TÉCNICO');
  });

  it('sem PNG usa fallback geométrico com a cor do catálogo e decoration', () => {
    const medical = catalogEntry('prop_crate_medical', 36, 28, '#b4bab0');
    const fake = fakeScene(new Map());
    const container = create(
      definition({
        id: 'crate-medical-fallback',
        title: 'BAÚ MÉDICO',
        tableId: 'medical_crate',
        textureKey: 'prop_crate_medical',
      }),
      fake,
      makeCatalog([medical]),
    );

    expect(fake.images).toHaveLength(0);
    expect(fake.rectangles).toHaveLength(1);
    const rectangle = fake.rectangles[0];
    expect(rectangle).toMatchObject({ x: 1024, y: 524, width: 48, height: 48 });
    expect(rectangle?.color).toBe(0xb4bab0);
    expect(fake.graphics).toHaveLength(1);
    expect(container.physicalObject).toBeNull();
    expect(container.interactionPoint).toEqual({ x: 1024, y: 524 });
  });

  it('sem catálogo e sem PNG mantém o fallback procedural legado', () => {
    const fake = fakeScene(new Map());
    create(definition(), fake, null);

    expect(fake.images).toHaveLength(0);
    expect(fake.rectangles[0]?.color).toBe(0x39463f);
    expect(fake.graphics).toHaveLength(1);
  });

  it('a definição temática prevalece sobre o crateTextureKey legado das cenas', () => {
    const tech = catalogEntry('prop_crate_tech', 36, 28, '#384445');
    const military = catalogEntry('prop_crate_military', 36, 28, '#4e5c44');
    const fake = fakeScene(
      new Map([
        ['prop_crate_tech', { x: 108, y: 84 }],
        ['prop_crate_military', { x: 108, y: 84 }],
      ]),
    );

    // RaidScene/TestRoomScene passam `crateTextureKey: 'prop_crate'`; a
    // definição com textura própria deve vencer sem editar essas cenas.
    create(
      definition({ textureKey: 'prop_crate_tech' }),
      fake,
      makeCatalog([tech, military]),
      'prop_crate_military',
    );

    expect(fake.images[0]?.key).toBe('prop_crate_tech');
  });

  it('crateTextureKey legado ainda vale quando a definição não tem chave', () => {
    const military = catalogEntry('prop_crate_military', 36, 28, '#4e5c44');
    const fake = fakeScene(new Map([['prop_crate_military', { x: 108, y: 84 }]]));

    create(definition({ textureKey: undefined }), fake, makeCatalog([military]), 'prop_crate_military');

    expect(fake.images[0]?.key).toBe('prop_crate_military');
  });

  it('profileId sem textureKey resolve a chave do perfil e vence o legado', () => {
    const medical = catalogEntry('prop_crate_medical', 36, 28, '#b4bab0');
    const fake = fakeScene(new Map([['prop_crate_medical', { x: 108, y: 84 }]]));

    create(
      definition({
        id: 'crate-profile-only',
        title: 'BAÚ MÉDICO',
        tableId: 'medical_crate',
        textureKey: undefined,
        profileId: 'medical',
      }),
      fake,
      makeCatalog([medical]),
      'prop_crate',
    );

    expect(fake.images).toHaveLength(1);
    expect(fake.images[0]?.key).toBe('prop_crate_medical');
  });

  it('mantém título/bounds/interação e nenhum corpo Arcade (passável)', () => {
    const medical = catalogEntry('prop_crate_medical', 36, 28, '#b4bab0');
    const fake = fakeScene(new Map([['prop_crate_medical', { x: 108, y: 84 }]]));
    const container = create(
      definition({
        id: 'crate-medical-ui',
        title: 'BAÚ MÉDICO',
        tableId: 'medical_crate',
        textureKey: 'prop_crate_medical',
      }),
      fake,
      makeCatalog([medical]),
    );

    expect(container.interactionId).toBe('crate-medical-ui');
    expect(container.interactionKind).toBe('container');
    expect(container.interactionPrompt).toBe('ABRIR BAÚ MÉDICO [E]');
    expect(container.physicalObject).toBeNull();
    expect(container.loot.toUiState().title).toBe('BAÚ MÉDICO');
    expect(fake.images[0]?.key).toBe('prop_crate_medical');

    container.open();
    expect(container.isOpen).toBe(true);
    expect(gameBus.getContainer()?.title).toBe('BAÚ MÉDICO');
    expect(container.interactionPrompt).toBe('FECHAR BAÚ MÉDICO [E]');
  });

  it('setFogAlpha aplica opacidade/visibilidade ao visual', () => {
    const common = catalogEntry('prop_crate', 48, 48, '#6b583c');
    const fake = fakeScene(new Map([['prop_crate', { x: 144, y: 144 }]]));
    const container = create(definition({ textureKey: 'prop_crate' }), fake, makeCatalog([common]));

    container.setFogAlpha(0.35);
    expect(fake.images[0]?.alpha).toBeCloseTo(0.35);
    expect(fake.images[0]?.visible).toBe(true);
    container.setFogAlpha(0);
    expect(fake.images[0]?.visible).toBe(false);
  });

  it('destroy remove o visual e o overlay sem deixar corpo', () => {
    const military = catalogEntry('prop_crate_military', 36, 28, '#4e5c44');
    const fake = fakeScene(new Map());
    const container = create(definition(), fake, makeCatalog([military]));
    container.destroy();

    expect(fake.rectangles[0]?.destroyed).toBe(true);
    expect(fake.graphics[0]?.destroyed).toBe(true);
    expect(container.physicalObject).toBeNull();
  });
});
