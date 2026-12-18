/**
 * Testes da montagem da raid (WP4).
 *
 * `planLevelAssembly` é pura e roda contra o layout real do `buildSector`
 * (WP1) em Node. `assembleLevel` é validada com um dublê estrutural de cena
 * (sem carregar Phaser): ordem/count dos TileSprites, corpos estáticos, array
 * `solids` e spawn. O comportamento visual/colisão real fica para o QA de
 * navegador (WP8).
 */
import { describe, expect, it } from 'vitest';
import {
  CAMERA_CENTER_OFFSET_Y,
  CAMERA_DEADZONE_HEIGHT,
  CAMERA_DEADZONE_WIDTH,
  CAMERA_LERP,
  FRAGILE_MARKER_COLOR,
  FRAGILE_TILE_TINT,
  FRAGILE_TEXTURE_KEY,
  PLATFORM_ENDCAP_KEYS,
  PLATFORM_THICKNESS_PX,
  TILE_SIZE,
  TILE_TEXTURE_KEYS,
  TILE_VARIANT_KEYS,
  assembleLevel,
  planLevelAssembly,
  planPlatformEndcaps,
  planRaycastSolids,
  removeRaycastSolidRefs,
} from '../src/game/scenes/raidLevelAssembly';
import {
  RAID_BACKDROP_HEIGHT,
  RAID_BACKDROP_KEYS,
  RAID_BACKDROP_LAYERS,
  createRaidBackdrop,
  planRaidBackdrop,
} from '../src/game/scenes/raidBackdrop';
import {
  PLATFORM_VISUAL_HEIGHT,
  getOneWayPlatforms,
  solidCollisionFlags,
} from '../src/game/entities/playerPhysics';
import {
  BIOME_IDS,
  parallaxKeysForBiome,
  tileKeysForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { isPlatformTile } from '../src/shared/platformMath';
import {
  HALF_COVER_HEIGHT_PX,
  HALF_COVER_MAX_HEIGHT_PX,
  HALF_COVER_MIN_HEIGHT_PX,
} from '../src/shared/procgen/roomTemplates';
import { solidTileKind } from '../src/shared/sector';
import type { SectorLayout, SectorSolid, SectorTile } from '../src/shared/sector';

type SceneLike = Parameters<typeof assembleLevel>[0];
type CatalogLike = Parameters<typeof assembleLevel>[2];

interface FakeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FakeCollisionFlags {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

interface FakeSprite {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly textureKey: string;
  readonly body: { checkCollision: FakeCollisionFlags; updateFromGameObject(): void };
  origin: readonly [number, number] | null;
  depth: number | null;
  tint: number | null;
  alpha: number | null;
  scrollFactor: readonly [number, number] | null;
  tileScale: readonly [number, number] | null;
  setOrigin(x: number, y: number): FakeSprite;
  setTileScale(x: number, y: number): FakeSprite;
  setDepth(depth: number): FakeSprite;
  setTint(color: number): FakeSprite;
  setAlpha(alpha: number): FakeSprite;
  setScrollFactor(x: number, y?: number): FakeSprite;
  getBounds(): FakeBounds;
}

interface FakeGraphics {
  depth: number | null;
  readonly strokes: number;
  readonly lineColors: number[];
  setDepth(depth: number): FakeGraphics;
  lineStyle(width: number, color: number, alpha: number): FakeGraphics;
  strokeRect(x: number, y: number, width: number, height: number): FakeGraphics;
  lineBetween(x1: number, y1: number, x2: number, y2: number): FakeGraphics;
}

/** Image de endcap: só o suficiente para validar posição/origem/escala/depth. */
interface FakeImage {
  readonly x: number;
  readonly y: number;
  readonly textureKey: string;
  origin: readonly [number, number] | null;
  scale: readonly [number, number] | null;
  depth: number | null;
  setOrigin(x: number, y: number): FakeImage;
  setScale(x: number, y: number): FakeImage;
  setDepth(depth: number): FakeImage;
}

interface FakeScene {
  readonly scene: SceneLike;
  readonly sprites: FakeSprite[];
  readonly images: FakeImage[];
  readonly staticBodies: Array<{ sprite: FakeSprite; isStatic: boolean }>;
  readonly worldBounds: Array<{ x: number; y: number; width: number; height: number }>;
  readonly boundsRects: FakeBounds[];
  readonly graphics: FakeGraphics[];
  readonly camera: {
    bounds: { x: number; y: number; width: number; height: number } | null;
    deadzone: readonly [number, number] | null;
    center: readonly [number, number] | null;
  };
}

const SEEDS = [42, 7, 20261209] as const;

const TILE_KINDS: readonly SectorTile[] = ['floor', 'wall', 'metal'];

function isTileAligned(value: number): boolean {
  return Number.isInteger(value) && value % TILE_SIZE === 0;
}

function layoutFixture(solids: SectorSolid[]): SectorLayout {
  return {
    seed: 123,
    world: { width: 960, height: 480 },
    spawn: { x: 96, y: 240 },
    rooms: [],
    solids,
    extractionPoints: [],
    vaultRoomId: 'vault-0',
    enemySpawns: [],
    containers: [],
  };
}

function fakeCatalog(): CatalogLike {
  const assets: Record<
    string,
    {
      key: string;
      width?: number;
      height?: number;
      pixelDensity?: number;
      pivot?: { x: number; y: number };
    }
  > = {};

  for (const key of Object.values(TILE_TEXTURE_KEYS)) {
    assets[key] = { key };
  }
  for (const key of Object.values(TILE_VARIANT_KEYS)) {
    assets[key] = { key };
  }
  for (const biome of BIOME_IDS) {
    const keys = tileKeysForBiome(biome);
    for (const key of [
      keys.floor,
      keys.wall,
      keys.platform,
      ...(keys.floorVariant ? [keys.floorVariant] : []),
      ...(keys.wallVariant ? [keys.wallVariant] : []),
    ]) {
      assets[key] = { key };
    }
  }
  assets[FRAGILE_TEXTURE_KEY] = { key: FRAGILE_TEXTURE_KEY };
  assets[PLATFORM_ENDCAP_KEYS.left] = {
    key: PLATFORM_ENDCAP_KEYS.left,
    width: 6,
    height: 12,
    pixelDensity: 3,
    pivot: { x: 6, y: 0 },
  };
  assets[PLATFORM_ENDCAP_KEYS.right] = {
    key: PLATFORM_ENDCAP_KEYS.right,
    width: 6,
    height: 12,
    pixelDensity: 3,
    pivot: { x: 0, y: 0 },
  };

  return { assets } as unknown as CatalogLike;
}

function createFakeSprite(
  x: number,
  y: number,
  width: number,
  height: number,
  textureKey: string,
  boundsRects: FakeBounds[],
): FakeSprite {
  let sprite: FakeSprite;

  sprite = {
    x,
    y,
    width,
    height,
    textureKey,
    body: {
      checkCollision: { up: true, down: true, left: true, right: true },
      updateFromGameObject: () => undefined,
    },
    origin: null,
    depth: null,
    tint: null,
    alpha: null,
    scrollFactor: null,
    tileScale: null,
    setOrigin: (originX: number, originY: number): FakeSprite => {
      sprite.origin = [originX, originY];
      return sprite;
    },
    setTileScale: (scaleX: number, scaleY: number): FakeSprite => {
      sprite.tileScale = [scaleX, scaleY];
      return sprite;
    },
    setDepth: (depth: number): FakeSprite => {
      sprite.depth = depth;
      return sprite;
    },
    setTint: (color: number): FakeSprite => {
      sprite.tint = color;
      return sprite;
    },
    setAlpha: (alpha: number): FakeSprite => {
      sprite.alpha = alpha;
      return sprite;
    },
    setScrollFactor: (x: number, y = x): FakeSprite => {
      sprite.scrollFactor = [x, y];
      return sprite;
    },
    getBounds: (): FakeBounds => {
      const rect = { x, y, width, height };
      boundsRects.push(rect);
      return rect;
    },
  };

  return sprite;
}

/**
 * Dublê mínimo da cena: registra TileSprites, corpos estáticos, bounds do
 * mundo e os retângulos devolvidos por `getBounds()`. Não carrega Phaser.
 */
function createFakeScene(): FakeScene {
  const sprites: FakeSprite[] = [];
  const images: FakeImage[] = [];
  const staticBodies: Array<{ sprite: FakeSprite; isStatic: boolean }> = [];
  const worldBounds: Array<{ x: number; y: number; width: number; height: number }> =
    [];
  const boundsRects: FakeBounds[] = [];
  const graphics: FakeGraphics[] = [];
  const camera: FakeScene['camera'] = {
    bounds: null,
    deadzone: null,
    center: null,
  };

  const scene = {
    physics: {
      world: {
        setBounds: (x: number, y: number, width: number, height: number): void => {
          worldBounds.push({ x, y, width, height });
        },
      },
      add: {
        existing: (sprite: FakeSprite, isStatic: boolean): void => {
          staticBodies.push({ sprite, isStatic });
        },
      },
    },
    cameras: {
      main: {
        setBounds: (x: number, y: number, width: number, height: number): void => {
          camera.bounds = { x, y, width, height };
        },
        setDeadzone: (width: number, height: number): void => {
          camera.deadzone = [width, height];
        },
        centerOn: (x: number, y: number): void => {
          camera.center = [x, y];
        },
      },
    },
    add: {
      tileSprite: (
        x: number,
        y: number,
        width: number,
        height: number,
        textureKey: string,
      ): FakeSprite => {
        const sprite = createFakeSprite(x, y, width, height, textureKey, boundsRects);
        sprites.push(sprite);
        return sprite;
      },
      image: (x: number, y: number, textureKey: string): FakeImage => {
        let image: FakeImage;
        image = {
          x,
          y,
          textureKey,
          origin: null,
          scale: null,
          depth: null,
          setOrigin: (originX: number, originY: number): FakeImage => {
            image.origin = [originX, originY];
            return image;
          },
          setScale: (scaleX: number, scaleY: number): FakeImage => {
            image.scale = [scaleX, scaleY];
            return image;
          },
          setDepth: (depth: number): FakeImage => {
            image.depth = depth;
            return image;
          },
        };
        images.push(image);
        return image;
      },
      graphics: (): FakeGraphics => {
        let strokes = 0;
        const lineColors: number[] = [];
        const graphic: FakeGraphics = {
          depth: null,
          lineColors,
          get strokes() {
            return strokes;
          },
          setDepth: (depth: number): FakeGraphics => {
            graphic.depth = depth;
            return graphic;
          },
          lineStyle: (_width: number, color: number): FakeGraphics => {
            lineColors.push(color);
            return graphic;
          },
          strokeRect: (): FakeGraphics => {
            strokes += 1;
            return graphic;
          },
          lineBetween: (): FakeGraphics => {
            strokes += 1;
            return graphic;
          },
        };
        graphics.push(graphic);
        return graphic;
      },
    },
    textures: {
      exists: (_key: string): boolean => true,
      getFrame: (): null => null,
    },
  };

  return {
    scene: scene as unknown as SceneLike,
    sprites,
    images,
    staticBodies,
    worldBounds,
    boundsRects,
    graphics,
    camera,
  };
}

describe('planLevelAssembly — constantes de montagem', () => {
  it('usa o tile do catálogo e os parâmetros da sala de teste', () => {
    expect(TILE_SIZE).toBe(48);
    expect(TILE_TEXTURE_KEYS).toEqual({
      floor: 'tile_industrial_floor',
      wall: 'tile_industrial_wall',
      metal: 'tile_metal_platform',
    });
    expect(CAMERA_DEADZONE_WIDTH).toBe(320);
    expect(CAMERA_DEADZONE_HEIGHT).toBe(180);
    expect(CAMERA_LERP).toBe(0.12);
    expect(CAMERA_CENTER_OFFSET_Y).toBe(120);
  });
});

describe('planLevelAssembly — layout real do buildSector', () => {
  it('preserva contagem e ordem exata de layout.solids (seed 42)', () => {
    const layout = buildSector(42);
    const plan = planLevelAssembly(layout);

    expect(plan.tiles.length).toBe(layout.solids.length);
    expect(plan.tiles.length).toBeGreaterThan(0);

    layout.solids.forEach((solid, index) => {
      const tile = plan.tiles[index];
      expect(tile, `tile ${index}`).toBeDefined();
      expect(tile).toMatchObject({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
        tile: solid.tile,
      });
    });
  });

  it('resolve a textura de cada sólido pelo tipo de tile (com variações v4)', () => {
    const plan = planLevelAssembly(buildSector(42));

    for (const tile of plan.tiles) {
      expect(TILE_KINDS).toContain(tile.tile);

      const allowed = new Set<string>([TILE_TEXTURE_KEYS[tile.tile]]);
      if (tile.tile === 'floor') {
        allowed.add(TILE_VARIANT_KEYS.floorB);
        allowed.add(TILE_VARIANT_KEYS.grate);
      }
      if (tile.kind === 'fragile') {
        allowed.add(FRAGILE_TEXTURE_KEY);
      }
      if (tile.tile === 'wall') {
        allowed.add(TILE_VARIANT_KEYS.wallB);
      }
      expect(allowed).toContain(tile.textureKey);
    }
  });

  it('devolve spawn, world, bounds e centro de câmera derivados do layout', () => {
    const layout = buildSector(42);
    const plan = planLevelAssembly(layout);

    expect(plan.seed).toBe(layout.seed);
    expect(plan.spawn).toEqual({ x: layout.spawn.x, y: layout.spawn.y });
    expect(plan.world).toEqual({
      width: layout.world.width,
      height: layout.world.height,
    });
    expect(plan.cameraBounds).toEqual({
      x: 0,
      y: 0,
      width: layout.world.width,
      height: layout.world.height,
    });
    expect(plan.cameraCenter).toEqual({
      x: layout.spawn.x,
      y: layout.spawn.y - CAMERA_CENTER_OFFSET_Y,
    });
  });

  it('mantém todo sólido em múltiplos de 48 px, com dimensões positivas', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const plan = planLevelAssembly(layout);

      expect(plan.tiles.length, `seed ${seed}`).toBeGreaterThan(0);

      for (const tile of plan.tiles) {
        if (tile.halfCover === true) {
          // P6.2/WP2: meia-cobertura real preserva a altura gerada (34 px),
          // com x/width/base alinhados ao grid; sem flag o teste fica estrito.
          expect(isTileAligned(tile.x), `seed ${seed} halfCover x=${tile.x}`).toBe(true);
          expect(isTileAligned(tile.width), `seed ${seed} halfCover w=${tile.width}`).toBe(true);
          expect(
            isTileAligned(tile.y + tile.height),
            `seed ${seed} halfCover base=${tile.y + tile.height}`,
          ).toBe(true);
          expect(tile.height, `seed ${seed} halfCover h`).toBe(HALF_COVER_HEIGHT_PX);
          expect(tile.height).toBeGreaterThanOrEqual(HALF_COVER_MIN_HEIGHT_PX);
          expect(tile.height).toBeLessThanOrEqual(HALF_COVER_MAX_HEIGHT_PX);
        } else {
          expect(isTileAligned(tile.x), `seed ${seed} x=${tile.x}`).toBe(true);
          expect(isTileAligned(tile.y), `seed ${seed} y=${tile.y}`).toBe(true);
          expect(isTileAligned(tile.width), `seed ${seed} w=${tile.width}`).toBe(true);
          expect(isTileAligned(tile.height), `seed ${seed} h=${tile.height}`).toBe(true);
        }
        expect(tile.width, `seed ${seed}`).toBeGreaterThan(0);
        expect(tile.height, `seed ${seed}`).toBeGreaterThan(0);
      }
    }
  });

  it('espelha as invariantes do layout em 3 seeds (spawn dentro do mundo)', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const plan = planLevelAssembly(layout);

      expect(plan.seed).toBe(layout.seed);
      expect(plan.spawn.x).toBeGreaterThan(0);
      expect(plan.spawn.y).toBeGreaterThan(0);
      expect(plan.spawn.x).toBeLessThanOrEqual(plan.world.width);
      expect(plan.spawn.y).toBeLessThanOrEqual(plan.world.height);
      expect(plan.cameraBounds.width).toBe(plan.world.width);
      expect(plan.cameraBounds.height).toBe(plan.world.height);

      const keys = new Set(plan.tiles.map((tile) => tile.textureKey));
      const allowed = new Set([
        ...Object.values(TILE_TEXTURE_KEYS),
        ...Object.values(TILE_VARIANT_KEYS),
        FRAGILE_TEXTURE_KEY,
      ]);
      for (const key of keys) {
        expect(allowed).toContain(key);
      }
    }
  });

  it('é determinística para a mesma seed', () => {
    const first = planLevelAssembly(buildSector(42));
    const second = planLevelAssembly(buildSector(42));

    expect(first).toEqual(second);
  });
});

describe('planLevelAssembly — independência do layout', () => {
  it('não muta o layout e cria objetos de tile novos', () => {
    const layout = buildSector(42);
    const snapshot = structuredClone(layout);
    const plan = planLevelAssembly(layout);

    expect(layout).toEqual(snapshot);
    expect(plan.tiles[0]).not.toBe(layout.solids[0]);
  });

  it('mapeia um layout mínimo feito à mão', () => {
    const layout = layoutFixture([
      { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
      { x: 0, y: 0, width: 48, height: 480, tile: 'wall' },
      { x: 480, y: 240, width: 240, height: 48, tile: 'metal' },
    ]);

    const plan = planLevelAssembly(layout);

    expect(plan.tiles).toEqual([
      {
        x: 0,
        y: 432,
        width: 960,
        height: 48,
        tile: 'floor',
        kind: 'floor',
        oneWay: false,
        textureKey: 'tile_industrial_floor',
      },
      {
        x: 0,
        y: 0,
        width: 48,
        height: 480,
        tile: 'wall',
        kind: 'wall',
        oneWay: false,
        textureKey: 'tile_industrial_wall',
      },
      {
        x: 480,
        y: 240,
        width: 240,
        height: 48,
        tile: 'metal',
        kind: 'metal',
        oneWay: true,
        textureKey: 'tile_metal_platform',
      },
    ]);
    expect(plan.seed).toBe(123);
    expect(plan.spawn).toEqual({ x: 96, y: 240 });
    expect(plan.cameraCenter).toEqual({ x: 96, y: 120 });
  });

  it('aceita layout sem sólidos (lista vazia, sem lançar)', () => {
    const plan = planLevelAssembly(layoutFixture([]));

    expect(plan.tiles).toEqual([]);
    expect(plan.cameraBounds).toEqual({ x: 0, y: 0, width: 960, height: 480 });
  });
});

describe('planPlatformEndcaps — suportes HD 3× (Lote 2B)', () => {
  it('fecha as duas pontas livres de uma plataforma isolada', () => {
    const solids: SectorSolid[] = [
      { x: 96, y: 432, width: 192, height: 48, tile: 'metal' },
    ];

    expect(planPlatformEndcaps(solids)).toEqual([
      { side: 'left', key: PLATFORM_ENDCAP_KEYS.left, x: 96, y: 432 },
      { side: 'right', key: PLATFORM_ENDCAP_KEYS.right, x: 288, y: 432 },
    ]);
  });

  it('omite o suporte quando há sólido encostado naquele lado', () => {
    const solids: SectorSolid[] = [
      { x: 0, y: 432, width: 96, height: 48, tile: 'wall' },
      { x: 96, y: 432, width: 192, height: 48, tile: 'metal' },
      { x: 288, y: 432, width: 96, height: 48, tile: 'metal' },
      { x: 384, y: 432, width: 96, height: 48, tile: 'wall' },
    ];

    // A faixa metal contínua não recebe endcap no meio; as pontas já estão
    // fechadas pelas paredes.
    expect(planPlatformEndcaps(solids)).toEqual([]);
  });

  it('piso abaixo da laje não bloqueia o suporte da ponta', () => {
    const solids: SectorSolid[] = [
      { x: 96, y: 432, width: 96, height: 48, tile: 'metal' },
      { x: 0, y: 480, width: 192, height: 48, tile: 'floor' },
    ];

    expect(planPlatformEndcaps(solids).map((cap) => cap.side)).toEqual([
      'left',
      'right',
    ]);
  });
});

describe('assembleLevel — montagem na cena (dublê, sem Phaser)', () => {
  it('cria um TileSprite estático por sólido, na ordem, e devolve solids/spawn', () => {
    const layout = buildSector(42);
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, layout, fakeCatalog());

    expect(fake.sprites).toHaveLength(layout.solids.length);
    expect(result.platformObjects).toHaveLength(layout.solids.length);
    expect(result.solids).toHaveLength(layout.solids.length);
    expect(fake.staticBodies).toHaveLength(layout.solids.length);
    expect(fake.worldBounds).toEqual([
      { x: 0, y: 0, width: layout.world.width, height: layout.world.height },
    ]);
    expect(fake.camera.bounds).toEqual({
      x: 0,
      y: 0,
      width: layout.world.width,
      height: layout.world.height,
    });
    expect(fake.camera.deadzone).toEqual([CAMERA_DEADZONE_WIDTH, CAMERA_DEADZONE_HEIGHT]);
    expect(fake.camera.center).toEqual([
      layout.spawn.x,
      layout.spawn.y - CAMERA_CENTER_OFFSET_Y,
    ]);
    expect(result.spawn).toEqual(layout.spawn);

    const plan = planLevelAssembly(layout);

    layout.solids.forEach((solid, index) => {
      const sprite = fake.sprites[index];
      expect(sprite, `sprite ${index}`).toBeDefined();
      expect(sprite).toMatchObject({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
        textureKey: plan.tiles[index]?.textureKey,
      });
      expect(sprite?.origin).toEqual([0, 0]);
      expect(sprite?.depth).toBe(0);

      const registered = fake.staticBodies[index];
      expect(registered?.isStatic).toBe(true);
      expect(registered?.sprite).toBe(sprite);

      // Cada sólido é exatamente o retângulo devolvido por `getBounds()`.
      expect(result.solids[index]).toBe(fake.boundsRects[index]);
      expect(result.solids[index]).toMatchObject({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
      });
    });
  });

  it('cria endcaps visuais nas pontas livres, sem corpo estático', () => {
    const layout = buildSector(42);
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, layout, fakeCatalog());
    const expected = planPlatformEndcaps(layout.solids);

    expect(expected.length).toBeGreaterThan(0);
    expect(result.platformEndcaps).toHaveLength(expected.length);
    expect(fake.images).toHaveLength(expected.length);
    // Endcaps não entram em `staticBodies` nem em `solids`.
    expect(fake.staticBodies).toHaveLength(layout.solids.length);
    expect(result.solids).toHaveLength(layout.solids.length);

    expected.forEach((placement, index) => {
      const image = fake.images[index];
      expect(image).toMatchObject({
        x: placement.x,
        y: placement.y,
        textureKey: placement.key,
        depth: 0,
      });
      expect(image?.scale).toEqual([1 / 3, 1 / 3]);
      expect(image?.origin).toEqual(
        placement.side === 'left' ? [1, 0] : [0, 0],
      );
    });
  });

  it('lança erro claro quando o catálogo não tem a textura do tile', () => {
    const layout = layoutFixture([
      { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
    ]);
    const fake = createFakeScene();
    const emptyCatalog = { assets: {} } as unknown as CatalogLike;

    expect(() => assembleLevel(fake.scene, layout, emptyCatalog)).toThrow(
      /tile_industrial_floor.*ausente no catálogo/i,
    );
  });
});

describe('planLevelAssembly — tipos efetivos v0.4', () => {
  it('marca metal como one-way mantendo a geometria original (seed 42)', () => {
    const layout = buildSector(42);
    const plan = planLevelAssembly(layout);
    const metals = plan.tiles.filter((tile) => tile.kind === 'metal');

    expect(metals.length).toBeGreaterThan(0);
    for (const tile of metals) {
      expect(tile.oneWay).toBe(true);
      expect(tile.textureKey).toBe(TILE_TEXTURE_KEYS.metal);
      expect(tile.height).toBe(TILE_SIZE);
    }

    // A superfície de caminhada (topo da AABB) não muda.
    layout.solids.forEach((solid, index) => {
      const tile = plan.tiles[index];
      expect(tile).toMatchObject({
        x: solid.x,
        y: solid.y,
        width: solid.width,
        height: solid.height,
        kind: solid.kind ?? solid.tile,
      });
    });
  });

  it('resolve sólido frágil com a arte própria da barricada (lote v4)', () => {
    const layout = layoutFixture([
      { x: 96, y: 240, width: 96, height: 96, tile: 'wall', kind: 'fragile' },
    ]);
    const plan = planLevelAssembly(layout);

    expect(plan.tiles[0]).toMatchObject({
      tile: 'wall',
      kind: 'fragile',
      oneWay: false,
      textureKey: FRAGILE_TEXTURE_KEY,
    });
    expect(FRAGILE_TEXTURE_KEY).toBe('prop_barricade_fragile');
    expect(FRAGILE_TEXTURE_KEY).not.toBe(TILE_TEXTURE_KEYS.wall);
  });
});

describe('assembleLevel — bloco plataforma e barricada frágil (D1/D4)', () => {
  it('desliga só as faces inferior/laterais do metal e preserva o AABB em solids', () => {
    const layout = layoutFixture([
      { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
      { x: 480, y: 240, width: 240, height: 48, tile: 'metal' },
    ]);
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, layout, fakeCatalog());

    // Piso cheio: colisão normal nas quatro faces.
    expect(fake.staticBodies[0]?.sprite.body.checkCollision).toEqual({
      up: true,
      down: true,
      left: true,
      right: true,
    });
    // Plataforma: topo colide; passagem por baixo e lateral liberada.
    expect(fake.staticBodies[1]?.sprite.body.checkCollision).toEqual({
      up: true,
      down: false,
      left: false,
      right: false,
    });
    expect(solidCollisionFlags('metal')).toEqual({
      up: true,
      down: false,
      left: false,
      right: false,
    });

    // `solids` continua com a AABB CHEIA (grapple/IA/projéteis).
    expect(result.solids[1]).toMatchObject({
      x: 480,
      y: 240,
      width: 240,
      height: 48,
    });
    expect(result.oneWayPlatforms).toHaveLength(1);
    expect(result.oneWayPlatforms[0]).toMatchObject({
      kind: 'metal',
      bounds: { left: 480, right: 720, top: 240, bottom: 288 },
    });
    expect(getOneWayPlatforms(fake.scene)).toBe(result.oneWayPlatforms);

    // O drop-through alterna exclusivamente a face superior do corpo da laje.
    const platform = result.oneWayPlatforms[0];
    platform?.setTopCollision(false);
    expect(fake.staticBodies[1]?.sprite.body.checkCollision.up).toBe(false);
    platform?.setTopCollision(true);
    expect(fake.staticBodies[1]?.sprite.body.checkCollision.up).toBe(true);

    expect(PLATFORM_VISUAL_HEIGHT).toBeLessThan(TILE_SIZE);
  });

  it('usa a arte da barricada frágil, sem tint nem marcador desenhado', () => {
    const layout = layoutFixture([
      { x: 96, y: 240, width: 96, height: 96, tile: 'wall', kind: 'fragile' },
    ]);
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, layout, fakeCatalog());

    expect(fake.sprites[0]?.textureKey).toBe(FRAGILE_TEXTURE_KEY);
    expect(fake.sprites[0]?.tint).toBeNull();
    expect(fake.staticBodies[0]?.sprite.body.checkCollision).toEqual({
      up: true,
      down: true,
      left: true,
      right: true,
    });
    // A arte já traz rachaduras âmbar; nenhum Graphics extra é criado.
    expect(result.fragileMarkers).toHaveLength(0);
    expect(result.fragileMarkerBySolid.size).toBe(0);
    expect(fake.graphics).toHaveLength(0);
    expect(result.oneWayPlatforms).toHaveLength(0);
  });
});

describe('P4/WP4.5 — AABBs derivadas para grapple/projétil', () => {
  const LAYOUT = layoutFixture([
    { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
    { x: 480, y: 240, width: 240, height: 48, tile: 'metal' },
    { x: 96, y: 240, width: 96, height: 96, tile: 'wall', kind: 'fragile' },
  ]);

  it('plana lajes finas alinhadas ao topo e preserva os demais sólidos', () => {
    expect(PLATFORM_THICKNESS_PX).toBe(12);
    const solids = planRaycastSolids(LAYOUT);

    expect(solids).toHaveLength(LAYOUT.solids.length);
    expect(solids[0]).toMatchObject({
      x: 0,
      y: 432,
      width: 960,
      height: 48,
      top: 432,
      bottom: 480,
    });
    expect(solids[1]).toEqual({
      x: 480,
      y: 240,
      width: 240,
      height: 12,
      left: 480,
      right: 720,
      top: 240,
      bottom: 252,
    });
    expect(solids[2]).toMatchObject({ height: 96, top: 240, bottom: 336 });
  });

  it('mantém o topo idêntico ao de solids em todos os tiles do setor real', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const raycast = planRaycastSolids(layout);
      expect(raycast).toHaveLength(layout.solids.length);

      layout.solids.forEach((solid, index) => {
        const thin = raycast[index];
        expect(thin).toBeDefined();
        expect(thin?.top).toBe(solid.y);
        expect(thin?.x).toBe(solid.x);
        expect(thin?.width).toBe(solid.width);
        expect(thin?.height).toBe(
          isPlatformTile(solidTileKind(solid))
            ? Math.min(solid.height, PLATFORM_THICKNESS_PX)
            : solid.height,
        );
      });
    }
  });

  it('assembleLevel mantém solids cheio e expõe raycastSolids fino', () => {
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, LAYOUT, fakeCatalog());

    // Locomoção/IA/containers continuam lendo a AABB cheia (48 px de altura).
    expect(result.solids[1]).toMatchObject({
      x: 480,
      y: 240,
      width: 240,
      height: 48,
    });
    // Raycast/grapple/projétil enxergam a laje de 12 px.
    expect(result.raycastSolids).toHaveLength(LAYOUT.solids.length);
    expect(result.raycastSolids[1]).toEqual({
      x: 480,
      y: 240,
      width: 240,
      height: 12,
      left: 480,
      right: 720,
      top: 240,
      bottom: 252,
    });
    // Fora da plataforma, reutiliza o MESMO objeto de `solids`.
    expect(result.raycastSolids[0]).toBe(result.solids[0]);
    expect(result.raycastSolids[2]).toBe(result.solids[2]);
  });

  it('removeRaycastSolidRefs espelha remoções sem apagar lajes finas', () => {
    const fake = createFakeScene();
    const result = assembleLevel(fake.scene, LAYOUT, fakeCatalog());
    const thin = result.raycastSolids[1];

    removeRaycastSolidRefs(result.raycastSolids, [result.solids[2]!]);
    expect(result.raycastSolids).toHaveLength(2);
    expect(result.raycastSolids[1]).toBe(thin);
    expect(result.solids).toHaveLength(3);
  });
});

describe('planLevelAssembly — variações de tile v4 (F5)', () => {
  it('mantém fixtures sem salas nas texturas base', () => {
    const layout = layoutFixture([
      { x: 0, y: 432, width: 960, height: 48, tile: 'floor' },
      { x: 0, y: 0, width: 48, height: 480, tile: 'wall' },
    ]);
    const plan = planLevelAssembly(layout);

    expect(plan.tiles[0]?.textureKey).toBe(TILE_TEXTURE_KEYS.floor);
    expect(plan.tiles[1]?.textureKey).toBe(TILE_TEXTURE_KEYS.wall);
  });

  it('escolhe as variações por sala, de forma determinística', () => {
    for (const seed of SEEDS) {
      const first = planLevelAssembly(buildSector(seed));
      const second = planLevelAssembly(buildSector(seed));
      expect(first.tiles.map((tile) => tile.textureKey)).toEqual(
        second.tiles.map((tile) => tile.textureKey),
      );

      const keys = new Set(first.tiles.map((tile) => tile.textureKey));
      const hasVariant =
        keys.has(TILE_VARIANT_KEYS.floorB) ||
        keys.has(TILE_VARIANT_KEYS.wallB) ||
        keys.has(TILE_VARIANT_KEYS.grate);
      expect(hasVariant, `seed ${seed} sem variação`).toBe(true);
    }
  });
});

describe('WP2.3/C1b — tiles e parallax por bioma', () => {
  const BIOME_SEEDS = [42, 7, 20261209] as const;

  it('resolve as chaves de tile do bioma respeitando solid.textureKey', () => {
    for (const biome of BIOME_IDS) {
      const keys = tileKeysForBiome(biome);
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const plan = planLevelAssembly(layout);
        expect(plan.biome, `${biome}/${seed}`).toBe(biome);

        const allowed = new Set<string>([
          keys.floor,
          keys.wall,
          keys.platform,
          FRAGILE_TEXTURE_KEY,
          ...Object.values(TILE_VARIANT_KEYS),
          ...(keys.floorVariant ? [keys.floorVariant] : []),
          ...(keys.wallVariant ? [keys.wallVariant] : []),
        ]);

        layout.solids.forEach((solid, index) => {
          const tile = plan.tiles[index];
          expect(tile).toBeDefined();
          if (!tile) {
            return;
          }
          expect(allowed.has(tile.textureKey), `${biome}/${seed}: ${tile.textureKey}`).toBe(true);
          if (biome !== 'industrial') {
            expect(tile.textureKey).toBe(solid.textureKey);
          }
          if (solid.tile === 'metal') {
            expect(tile.oneWay).toBe(true);
            expect(tile.textureKey).toBe(keys.platform);
          }
        });

        const hasBiomeKey = plan.tiles.some(
          (tile) =>
            tile.textureKey === keys.floor ||
            tile.textureKey === keys.wall ||
            tile.textureKey === keys.platform,
        );
        expect(hasBiomeKey, `${biome}/${seed}`).toBe(true);
      }
    }
  });

  it('respeita textureKey explícito de um sólido mesmo em fixture manual', () => {
    const layout: SectorLayout = {
      seed: 55,
      biome: 'labs',
      world: { width: 480, height: 240 },
      spawn: { x: 96, y: 192 },
      rooms: [],
      solids: [
        { x: 0, y: 192, width: 480, height: 48, tile: 'floor', textureKey: 'tile_labs_floor' },
        { x: 0, y: 0, width: 48, height: 240, tile: 'wall', textureKey: 'tile_labs_wall' },
        { x: 240, y: 96, width: 96, height: 48, tile: 'metal', textureKey: 'tile_labs_platform' },
      ],
      extractionPoints: [],
      vaultRoomId: '',
      enemySpawns: [],
      containers: [],
    };
    const plan = planLevelAssembly(layout);
    expect(plan.tiles.map((tile) => tile.textureKey)).toEqual([
      'tile_labs_floor',
      'tile_labs_wall',
      'tile_labs_platform',
    ]);
  });

  it('assembleLevel monta os tiles do novo bioma sem quebrar colisão/plataformas', () => {
    for (const biome of ['mall', 'metro', 'labs'] as const satisfies readonly BiomeId[]) {
      const layout = buildSector(42, biome);
      const fake = createFakeScene();
      const result = assembleLevel(fake.scene, layout, fakeCatalog());
      const plan = planLevelAssembly(layout);

      expect(fake.sprites).toHaveLength(layout.solids.length);
      layout.solids.forEach((solid, index) => {
        const sprite = fake.sprites[index];
        expect(sprite?.textureKey, `${biome}/${index}`).toBe(plan.tiles[index]?.textureKey);
        if (solid.tile === 'metal') {
          expect(sprite?.body.checkCollision).toEqual({
            up: true,
            down: false,
            left: false,
            right: false,
          });
        } else {
          expect(sprite?.body.checkCollision).toEqual({
            up: true,
            down: true,
            left: true,
            right: true,
          });
        }
      });
      expect(result.platformEndcaps.length).toBe(planPlatformEndcaps(layout.solids).length);
    }
  });

  it('planRaidBackdrop seleciona a chave de parallax do bioma com pivot base-centro', () => {
    for (const biome of BIOME_IDS) {
      const parallax = parallaxKeysForBiome(biome);
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const first = planRaidBackdrop(layout);
        const second = planRaidBackdrop(layout);
        expect(first, `${biome}/${seed}`).toEqual(second);
        expect(first.length, `${biome}/${seed}`).toBeGreaterThan(0);

        const spawnIds = new Set(
          layout.rooms.filter((room) => room.kind === 'spawn').map((room) => room.id),
        );
        const expectedKeys =
          biome === 'industrial'
            ? new Set(Object.values(RAID_BACKDROP_KEYS))
            : new Set([parallax[0]]);

        for (const placement of first) {
          expect(spawnIds.has(placement.roomId)).toBe(false);
          expect(expectedKeys.has(placement.key), `${biome}/${placement.key}`).toBe(true);
          expect(placement.depth).toBeGreaterThan(-30);
          expect(placement.depth).toBeLessThan(0);
          expect(placement.alpha).toBeGreaterThanOrEqual(0.35);
          expect(placement.alpha).toBeLessThanOrEqual(0.55);
          expect(placement.originX).toBeCloseTo(0.5);
          expect(placement.originY).toBe(1);
          expect(placement.height).toBe(RAID_BACKDROP_HEIGHT);

          const room = layout.rooms.find((candidate) => candidate.id === placement.roomId);
          expect(room).toBeDefined();
          if (!room) {
            continue;
          }
          expect(placement.x).toBe(room.bounds.x + room.bounds.width / 2);
          expect(placement.width).toBe(room.bounds.width + 48);
          expect(placement.y).toBe(room.bounds.y + room.bounds.height - 48);
        }
      }
    }
  });

  it('createRaidBackdrop omite camada ausente/indisponível nos novos biomas', () => {
    const layout = buildSector(42, 'metro');
    const plan = planRaidBackdrop(layout);
    expect(plan.length).toBeGreaterThan(0);
    const key = parallaxKeysForBiome('metro')[0] ?? 'bg_metro_tunnel';
    const entry = {
      key,
      width: 216,
      height: 96,
      pixelDensity: 3,
      pivot: { x: 108, y: 96 },
      available: true,
    };
    const catalog = { assets: { [key]: entry } } as unknown as CatalogLike;
    const fake = createFakeScene();
    const sprites = createRaidBackdrop(fake.scene, layout, catalog);
    expect(sprites).toHaveLength(plan.length);
    expect(fake.sprites).toHaveLength(plan.length);
    expect(fake.sprites.every((sprite) => sprite.textureKey === key)).toBe(true);

    const unavailable = {
      assets: { [key]: { ...entry, available: false } },
    } as unknown as CatalogLike;
    const skipped = createFakeScene();
    expect(createRaidBackdrop(skipped.scene, layout, unavailable)).toEqual([]);
    expect(skipped.sprites).toEqual([]);

    const missing = createFakeScene();
    expect(
      createRaidBackdrop(missing.scene, layout, { assets: {} } as unknown as CatalogLike),
    ).toEqual([]);
  });
});

describe('planRaidBackdrop — profundidade de cenário (WP0.3)', () => {
  it('é determinístico, omite a sala de spawn e fica abaixo do piso', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const first = planRaidBackdrop(layout);
      const second = planRaidBackdrop(layout);

      expect(first).toEqual(second);
      expect(first.length, `seed ${seed}`).toBeGreaterThan(0);

      const spawnRoomIds = new Set(
        layout.rooms.filter((room) => room.kind === 'spawn').map((room) => room.id),
      );

      for (const placement of first) {
        expect(spawnRoomIds.has(placement.roomId)).toBe(false);
        expect(placement.depth).toBeLessThan(0);
        expect(placement.alpha).toBeGreaterThanOrEqual(0.35);
        expect(placement.alpha).toBeLessThanOrEqual(0.55);
        expect(placement.scrollFactorX).toBeLessThanOrEqual(1);
        expect(placement.scrollFactorY).toBeLessThanOrEqual(1);
        expect(placement.height).toBe(RAID_BACKDROP_HEIGHT);
        expect(placement.key).toBe(
          RAID_BACKDROP_KEYS[placement.id],
        );

        const room = layout.rooms.find((candidate) => candidate.id === placement.roomId);
        expect(room).toBeDefined();
        if (!room) {
          continue;
        }
        // Pivot base-centro: x no centro, y na base apoiada no topo do piso.
        expect(placement.x).toBe(room.bounds.x + room.bounds.width / 2);
        expect(placement.width).toBe(room.bounds.width + 48);
        expect(placement.y).toBe(room.bounds.y + room.bounds.height - 48);
        expect(placement.originX).toBeCloseTo(0.5);
        expect(placement.originY).toBe(1);
      }
    }
  });

  it('usa as três camadas do catálogo, com parallax sutil', () => {
    const keys = new Set(RAID_BACKDROP_LAYERS.map((layer) => layer.key));
    expect(keys).toEqual(
      new Set([
        RAID_BACKDROP_KEYS.arches,
        RAID_BACKDROP_KEYS.machinery,
        RAID_BACKDROP_KEYS.pipes,
      ]),
    );

    const depths = RAID_BACKDROP_LAYERS.map((layer) => layer.depth);
    expect(new Set(depths).size).toBe(depths.length);
    for (const layer of RAID_BACKDROP_LAYERS) {
      expect(layer.scrollFactorX).toBeGreaterThan(0.9);
      expect(layer.scrollFactorX).toBeLessThanOrEqual(1);
      expect(layer.alpha).toBeGreaterThanOrEqual(0.35);
      expect(layer.alpha).toBeLessThanOrEqual(0.55);
    }
  });

  it('createRaidBackdrop omite camada sem textura disponível', () => {
    const layout = buildSector(42);
    const plan = planRaidBackdrop(layout);
    expect(plan.length).toBeGreaterThan(0);

    const fake = createFakeScene();
    const entries = [...new Set(plan.map((placement) => placement.key))].map(
      (key) => ({
        key,
        width: 216,
        height: 96,
        pixelDensity: 3,
        pivot: { x: 108, y: 96 },
        available: true,
      }),
    );
    const available = {
      assets: Object.fromEntries(entries.map((entry) => [entry.key, entry])),
    } as unknown as CatalogLike;

    const sprites = createRaidBackdrop(fake.scene, layout, available);
    expect(sprites).toHaveLength(plan.length);
    expect(fake.sprites).toHaveLength(plan.length);
    fake.sprites.forEach((sprite, index) => {
      expect(sprite.depth).toBe(plan[index]?.depth);
      expect(sprite.alpha).toBe(plan[index]?.alpha);
      expect(sprite.origin).toEqual([plan[index]?.originX, plan[index]?.originY]);
      expect(sprite.scrollFactor).toEqual([
        plan[index]?.scrollFactorX,
        plan[index]?.scrollFactorY,
      ]);
      expect(sprite.tileScale).toEqual([1 / 3, 1 / 3]);
    });

    const unavailable = {
      assets: Object.fromEntries(
        entries.map((entry) => [entry.key, { ...entry, available: false }]),
      ),
    } as unknown as CatalogLike;

    const skipped = createFakeScene();
    expect(createRaidBackdrop(skipped.scene, layout, unavailable)).toEqual([]);
    expect(skipped.sprites).toEqual([]);
  });
});
