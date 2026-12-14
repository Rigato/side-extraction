/**
 * Profundidade de cenário da raid — helpers puros e composição na cena.
 *
 * Cobre determinismo por seed de sala, pivot base-centro (painel apoiado no
 * piso), faixa de alpha, profundidade abaixo dos props e omissão de camada
 * indisponível. A cena é um dublê estrutural: não carrega Phaser.
 */
import { describe, expect, it } from 'vitest';
import type { AssetCatalog } from '../src/shared/assets';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { SectorRoom } from '../src/shared/sector';
import {
  RAID_BACKDROP_HEIGHT,
  RAID_BACKDROP_LAYERS,
  RAID_BACKDROP_OVERHANG,
  RAID_BACKDROP_PANEL,
  RAID_FLOOR_TILE_HEIGHT,
  backdropPanelForRoom,
  createRaidBackdrop,
  planRaidBackdrop,
  selectBackdropLayers,
} from '../src/game/scenes/raidBackdrop';

type SceneLike = Parameters<typeof createRaidBackdrop>[0];
type CatalogLike = Parameters<typeof createRaidBackdrop>[2];

interface FakeSprite {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly textureKey: string;
  origin: readonly [number, number] | null;
  depth: number | null;
  alpha: number | null;
  scrollFactor: readonly [number, number] | null;
  tileScale: readonly [number, number] | null;
  setOrigin(x: number, y: number): FakeSprite;
  setDepth(depth: number): FakeSprite;
  setAlpha(alpha: number): FakeSprite;
  setTint(color: number): FakeSprite;
  setScrollFactor(x: number, y: number): FakeSprite;
  setTileScale(x: number, y: number): FakeSprite;
}

function fakeScene(): { scene: SceneLike; sprites: FakeSprite[] } {
  const sprites: FakeSprite[] = [];

  const scene = {
    textures: {
      exists: (_key: string): boolean => true,
      getFrame: (): null => null,
    },
    add: {
      tileSprite(
        x: number,
        y: number,
        width: number,
        height: number,
        textureKey: string,
      ): FakeSprite {
        let sprite: FakeSprite;
        sprite = {
          x,
          y,
          width,
          height,
          textureKey,
          origin: null,
          depth: null,
          alpha: null,
          scrollFactor: null,
          tileScale: null,
          setOrigin: (ox: number, oy: number): FakeSprite => {
            sprite.origin = [ox, oy];
            return sprite;
          },
          setDepth: (depth: number): FakeSprite => {
            sprite.depth = depth;
            return sprite;
          },
          setAlpha: (alpha: number): FakeSprite => {
            sprite.alpha = alpha;
            return sprite;
          },
          setTint: (_color: number): FakeSprite => sprite,
          setScrollFactor: (sx: number, sy: number): FakeSprite => {
            sprite.scrollFactor = [sx, sy];
            return sprite;
          },
          setTileScale: (sx: number, sy: number): FakeSprite => {
            sprite.tileScale = [sx, sy];
            return sprite;
          },
        };
        sprites.push(sprite);
        return sprite;
      },
    },
  };

  return { scene: scene as unknown as SceneLike, sprites };
}

function catalogFor(keys: readonly string[], available = true): CatalogLike {
  const assets: Record<string, unknown> = {};
  for (const key of keys) {
    assets[key] = {
      key,
      category: 'world/props',
      path: `assets/world/props/${key}.png`,
      width: 216,
      height: RAID_BACKDROP_HEIGHT,
      pixelDensity: 3,
      pivot: { x: 108, y: 96 },
      sockets: {},
      fallback: { shape: 'rect', color: '#18201e' },
      tags: [],
      available,
    };
  }
  return { assets } as unknown as CatalogLike;
}

function roomFixture(kind: SectorRoom['kind'], id = 'room-x'): SectorRoom {
  return {
    id,
    kind,
    bounds: { x: 240, y: 480, width: 720, height: 336 },
    solids: [],
    doorways: [],
  };
}

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - RAID_FLOOR_TILE_HEIGHT;
}

describe('raidBackdrop — seleção determinística por seed', () => {
  it('a sala de spawn não recebe painel', () => {
    expect(selectBackdropLayers(roomFixture('spawn'), 42)).toEqual([]);
  });

  it('a camada primária segue o tipo da sala', () => {
    expect(selectBackdropLayers(roomFixture('corridor'), 42)).toEqual(['pipes']);
    expect(selectBackdropLayers(roomFixture('shaft'), 42)).toEqual(['pipes']);
    expect(selectBackdropLayers(roomFixture('hall'), 42)).toContain('machinery');
    expect(selectBackdropLayers(roomFixture('vault'), 42)).toContain('machinery');
    expect(selectBackdropLayers(roomFixture('walkway'), 42)).toEqual(['arches']);
    expect(selectBackdropLayers(roomFixture('extraction'), 42)).toEqual(['arches']);
  });

  it('a segunda camada é estável para a mesma seed e depende da seed', () => {
    const hall = roomFixture('hall');
    const first = selectBackdropLayers(hall, 123);
    const second = selectBackdropLayers(hall, 123);
    expect(first).toEqual(second);

    // A primária é sempre `machinery`; `arches` entra ou não conforme a seed.
    expect(first[0]).toBe('machinery');
    let withDeepLayer = false;
    let withoutDeepLayer = false;
    for (let seed = 0; seed < 64; seed += 1) {
      const ids = selectBackdropLayers(hall, seed);
      expect(ids).toEqual(selectBackdropLayers(hall, seed));
      if (ids.includes('arches')) {
        withDeepLayer = true;
      } else {
        withoutDeepLayer = true;
      }
    }
    expect(withDeepLayer).toBe(true);
    expect(withoutDeepLayer).toBe(true);
  });

  it('planRaidBackdrop é determinístico contra o layout real', () => {
    for (const seed of [42, 7, 20261209]) {
      const layout = buildSector(seed);
      expect(planRaidBackdrop(layout)).toEqual(planRaidBackdrop(layout));
      expect(planRaidBackdrop(layout).length).toBeGreaterThan(0);
    }
  });
});

describe('raidBackdrop — pivot base-centro', () => {
  it('backdropPanelForRoom centraliza no salão e apoia a base no piso', () => {
    const room = roomFixture('hall');
    const panel = backdropPanelForRoom(room, RAID_BACKDROP_PANEL);

    expect(panel.x).toBe(room.bounds.x + room.bounds.width / 2);
    expect(panel.originX).toBeCloseTo(0.5);
    expect(panel.originY).toBe(1);
    expect(panel.width).toBe(room.bounds.width + RAID_BACKDROP_OVERHANG);
    expect(panel.height).toBe(RAID_BACKDROP_HEIGHT);
    expect(panel.y).toBe(floorTopOf(room));
    // base = y + (1 - originY) * altura ⇒ nunca flutua acima do piso.
    expect(panel.y + (1 - panel.originY) * panel.height).toBeCloseTo(
      floorTopOf(room),
    );
  });

  it('respeita pivot diverso do canônico sem perder o apoio no piso', () => {
    const room = roomFixture('hall');
    const source = {
      width: 216,
      height: RAID_BACKDROP_HEIGHT,
      pivot: { x: 0, y: 0 },
    };
    const panel = backdropPanelForRoom(room, source);

    expect(panel.originX).toBe(0);
    expect(panel.originY).toBe(0);
    // Origem no topo ⇒ a posição recua de uma altura inteira para a base
    // continuar colada no piso.
    expect(panel.y).toBe(floorTopOf(room) - RAID_BACKDROP_HEIGHT);
    expect(panel.y + (1 - panel.originY) * panel.height).toBeCloseTo(
      floorTopOf(room),
    );
  });

  it('todo placamento do layout real usa a base no piso do seu salão', () => {
    const layout = buildSector(42);
    const plan = planRaidBackdrop(layout);

    for (const placement of plan) {
      const room = layout.rooms.find((candidate) => candidate.id === placement.roomId);
      expect(room).toBeDefined();
      if (!room) {
        continue;
      }
      expect(placement.x).toBe(room.bounds.x + room.bounds.width / 2);
      expect(placement.originX).toBeCloseTo(0.5);
      expect(placement.originY).toBe(1);
      expect(placement.y).toBeCloseTo(floorTopOf(room));
    }
  });
});

describe('raidBackdrop — alpha e profundidade', () => {
  it('mantém alpha na faixa 0.35–0.55 em todas as camadas', () => {
    expect(RAID_BACKDROP_LAYERS.length).toBeGreaterThan(0);
    for (const layer of RAID_BACKDROP_LAYERS) {
      expect(layer.alpha).toBeGreaterThanOrEqual(0.35);
      expect(layer.alpha).toBeLessThanOrEqual(0.55);
    }
  });

  it('fica atrás dos props e do operador, mas à frente da parede base', () => {
    // Parede base = -30; grid/props = -10…1.25; personagens/HUD = 1+.
    for (const layer of RAID_BACKDROP_LAYERS) {
      expect(layer.depth).toBeGreaterThan(-30);
      expect(layer.depth).toBeLessThan(0);
      expect(layer.scrollFactorX).toBeGreaterThanOrEqual(0.94);
      expect(layer.scrollFactorX).toBeLessThanOrEqual(1);
      expect(layer.scrollFactorY).toBeGreaterThanOrEqual(0.94);
      expect(layer.scrollFactorY).toBeLessThanOrEqual(1);
    }

    const plan = planRaidBackdrop(buildSector(42));
    for (const placement of plan) {
      expect(placement.depth).toBeGreaterThan(-30);
      expect(placement.depth).toBeLessThan(0);
      expect(placement.alpha).toBeGreaterThanOrEqual(0.35);
      expect(placement.alpha).toBeLessThanOrEqual(0.55);
    }
  });
});

describe('raidBackdrop — composição na cena', () => {
  it('aplica pivot, alpha e profundidade ao TileSprite', () => {
    const layout = buildSector(42);
    const plan = planRaidBackdrop(layout);
    expect(plan.length).toBeGreaterThan(0);

    const catalog = catalogFor([...new Set(plan.map((placement) => placement.key))]);
    const fake = fakeScene();
    const sprites = createRaidBackdrop(fake.scene, layout, catalog);

    expect(sprites).toHaveLength(plan.length);
    expect(fake.sprites).toHaveLength(plan.length);
    fake.sprites.forEach((sprite, index) => {
      const placement = plan[index];
      expect(placement).toBeDefined();
      if (!placement) {
        return;
      }
      expect(sprite.x).toBe(placement.x);
      expect(sprite.y).toBe(placement.y);
      expect(sprite.origin).toEqual([placement.originX, placement.originY]);
      expect(sprite.depth).toBe(placement.depth);
      expect(sprite.alpha).toBe(placement.alpha);
      expect(sprite.scrollFactor).toEqual([
        placement.scrollFactorX,
        placement.scrollFactorY,
      ]);
      // PNG físico 3× renderizado no tamanho lógico do catálogo.
      expect(sprite.tileScale).toEqual([1 / 3, 1 / 3]);
    });
  });

  it('omite camada indisponível ou ausente do catálogo', () => {
    const layout = buildSector(42);
    const plan = planRaidBackdrop(layout);
    const keys = [...new Set(plan.map((placement) => placement.key))];

    const unavailable = catalogFor(keys, false);
    const skipped = fakeScene();
    expect(createRaidBackdrop(skipped.scene, layout, unavailable)).toEqual([]);
    expect(skipped.sprites).toEqual([]);

    const empty = { assets: {} } as unknown as AssetCatalog;
    const missing = fakeScene();
    expect(createRaidBackdrop(missing.scene, layout, empty)).toEqual([]);
    expect(missing.sprites).toEqual([]);
  });
});
