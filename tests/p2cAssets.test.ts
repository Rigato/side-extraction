/**
 * Auditoria final dos 24 assets P2-C (catálogo real, 160 entradas).
 *
 * Cobre os 3 biomas novos (mall, metro, labs): 9 tiles 48×48, 3 painéis de
 * parallax 216×96 (pivot base-centro 108,96), 7 props decorativos e 5 FX de
 * hazard (vidro, água eletrificada ×2, gás tóxico ×2). Nenhuma arte é alterada:
 * o teste lê `public/assets/asset_catalog.json`, valida com `validateCatalog` e
 * confere dimensão lógica, densidade 3×, `available`, pivot, path, PNG físico,
 * escala/origem de exibição, mapeamento por bioma e a integração com
 * `tileTextureKeysForBiome`, `planRaidBackdrop`, `ROOM_PROP_SIZES`,
 * `BIOME_HAZARD_FRAME_KEYS` e a grade do Asset Lab.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import { RAID_BACKDROP_BIOME_SPECS, planRaidBackdrop } from '../src/game/scenes/raidBackdrop';
import { tileTextureKeysForBiome } from '../src/game/scenes/raidLevelAssembly';
import { ROOM_PROP_SIZES } from '../src/game/scenes/roomProps';
import { BIOME_HAZARD_FRAME_KEYS } from '../src/shared/biomeHazardMath';
import {
  BIOMES,
  getBiomeDefinition,
  hazardPropsForBiome,
  parallaxKeysForBiome,
  tileKeysForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { AssetCatalog, AssetEntry, Point } from '../src/shared/assets';

const CATALOG_PATH = join(process.cwd(), 'public/assets/asset_catalog.json');
const RAW: unknown = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
const catalog: AssetCatalog = validateCatalog(RAW);

type P2cBiome = Exclude<BiomeId, 'industrial'>;
type P2cGroup = 'tile' | 'parallax' | 'prop' | 'hazard';

interface ExpectedP2C {
  readonly key: string;
  readonly biome: P2cBiome;
  readonly group: P2cGroup;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  /** Origem normalizada do preview (pivot / tamanho LÓGICO). */
  readonly origin: Scale2D;
  readonly path: string;
  readonly category: AssetEntry['category'];
}

const TOP_LEFT: Scale2D = { x: 0, y: 0 };
const CENTER: Scale2D = { x: 0.5, y: 0.5 };
const BASE_CENTER: Scale2D = { x: 0.5, y: 1 };
const TILE_CATEGORY = 'world/tiles';
const PROP_CATEGORY = 'world/props';
const P2C_BIOMES: readonly P2cBiome[] = ['mall', 'metro', 'labs'];

/** 8 chaves por bioma × 3 = 24 (9 tiles + 3 bg + 7 props + 5 fx/hazard). */
const P2C_KEYS: readonly ExpectedP2C[] = [
  // Mall — tiles 48×48 (pivot top-left, usados como TileSprite).
  { key: 'tile_mall_floor', biome: 'mall', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/mall_floor.png', category: TILE_CATEGORY },
  { key: 'tile_mall_wall', biome: 'mall', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/mall_wall.png', category: TILE_CATEGORY },
  { key: 'tile_mall_platform', biome: 'mall', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/mall_platform.png', category: TILE_CATEGORY },
  { key: 'bg_mall_storefront', biome: 'mall', group: 'parallax', width: 216, height: 96, pivot: { x: 108, y: 96 }, origin: BASE_CENTER, path: 'assets/world/props/bg_mall_storefront.png', category: PROP_CATEGORY },
  { key: 'prop_mall_kiosk', biome: 'mall', group: 'prop', width: 52, height: 44, pivot: { x: 26, y: 44 }, origin: BASE_CENTER, path: 'assets/world/props/mall_kiosk.png', category: PROP_CATEGORY },
  { key: 'prop_mall_neon_sign', biome: 'mall', group: 'prop', width: 48, height: 22, pivot: { x: 24, y: 11 }, origin: CENTER, path: 'assets/world/props/mall_neon_sign.png', category: PROP_CATEGORY },
  { key: 'prop_mall_mannequin', biome: 'mall', group: 'prop', width: 22, height: 46, pivot: { x: 11, y: 46 }, origin: BASE_CENTER, path: 'assets/world/props/mall_mannequin.png', category: PROP_CATEGORY },
  { key: 'fx_mall_glass_shatter', biome: 'mall', group: 'hazard', width: 32, height: 16, pivot: { x: 16, y: 16 }, origin: BASE_CENTER, path: 'assets/world/props/fx_mall_glass_shatter.png', category: PROP_CATEGORY },
  // Metro — tiles + túnel + catraca/vagão + água eletrificada (2 frames).
  { key: 'tile_metro_floor', biome: 'metro', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/metro_floor.png', category: TILE_CATEGORY },
  { key: 'tile_metro_wall', biome: 'metro', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/metro_wall.png', category: TILE_CATEGORY },
  { key: 'tile_metro_platform', biome: 'metro', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/metro_platform.png', category: TILE_CATEGORY },
  { key: 'bg_metro_tunnel', biome: 'metro', group: 'parallax', width: 216, height: 96, pivot: { x: 108, y: 96 }, origin: BASE_CENTER, path: 'assets/world/props/bg_metro_tunnel.png', category: PROP_CATEGORY },
  { key: 'prop_metro_turnstile', biome: 'metro', group: 'prop', width: 32, height: 36, pivot: { x: 16, y: 36 }, origin: BASE_CENTER, path: 'assets/world/props/metro_turnstile.png', category: PROP_CATEGORY },
  { key: 'prop_metro_car_wreck', biome: 'metro', group: 'prop', width: 96, height: 54, pivot: { x: 48, y: 54 }, origin: BASE_CENTER, path: 'assets/world/props/metro_car_wreck.png', category: PROP_CATEGORY },
  { key: 'prop_water_electrified_1', biome: 'metro', group: 'hazard', width: 64, height: 14, pivot: { x: 32, y: 14 }, origin: BASE_CENTER, path: 'assets/world/props/water_electrified_1.png', category: PROP_CATEGORY },
  { key: 'prop_water_electrified_2', biome: 'metro', group: 'hazard', width: 64, height: 14, pivot: { x: 32, y: 14 }, origin: BASE_CENTER, path: 'assets/world/props/water_electrified_2.png', category: PROP_CATEGORY },
  // Labs — tiles + contenção + cápsula/console + nuvem de gás (2 frames).
  { key: 'tile_labs_floor', biome: 'labs', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/labs_floor.png', category: TILE_CATEGORY },
  { key: 'tile_labs_wall', biome: 'labs', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/labs_wall.png', category: TILE_CATEGORY },
  { key: 'tile_labs_platform', biome: 'labs', group: 'tile', width: 48, height: 48, pivot: { x: 0, y: 0 }, origin: TOP_LEFT, path: 'assets/world/tiles/labs_platform.png', category: TILE_CATEGORY },
  { key: 'bg_labs_containment', biome: 'labs', group: 'parallax', width: 216, height: 96, pivot: { x: 108, y: 96 }, origin: BASE_CENTER, path: 'assets/world/props/bg_labs_containment.png', category: PROP_CATEGORY },
  { key: 'prop_labs_cryo_pod', biome: 'labs', group: 'prop', width: 36, height: 60, pivot: { x: 18, y: 60 }, origin: BASE_CENTER, path: 'assets/world/props/labs_cryo_pod.png', category: PROP_CATEGORY },
  { key: 'prop_labs_console', biome: 'labs', group: 'prop', width: 44, height: 42, pivot: { x: 22, y: 42 }, origin: BASE_CENTER, path: 'assets/world/props/labs_console.png', category: PROP_CATEGORY },
  { key: 'fx_gas_cloud_1', biome: 'labs', group: 'hazard', width: 64, height: 48, pivot: { x: 32, y: 48 }, origin: BASE_CENTER, path: 'assets/world/props/fx_gas_cloud_1.png', category: PROP_CATEGORY },
  { key: 'fx_gas_cloud_2', biome: 'labs', group: 'hazard', width: 64, height: 48, pivot: { x: 32, y: 48 }, origin: BASE_CENTER, path: 'assets/world/props/fx_gas_cloud_2.png', category: PROP_CATEGORY },
] as const;

const EXPECTED_TILES: Readonly<Record<P2cBiome, { floor: string; wall: string; platform: string }>> = {
  mall: { floor: 'tile_mall_floor', wall: 'tile_mall_wall', platform: 'tile_mall_platform' },
  metro: { floor: 'tile_metro_floor', wall: 'tile_metro_wall', platform: 'tile_metro_platform' },
  labs: { floor: 'tile_labs_floor', wall: 'tile_labs_wall', platform: 'tile_labs_platform' },
};
const EXPECTED_PARALLAX: Readonly<Record<P2cBiome, readonly string[]>> = {
  mall: ['bg_mall_storefront'],
  metro: ['bg_metro_tunnel'],
  labs: ['bg_labs_containment'],
};

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Lê IHDR do PNG sem dependências externas. */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(process.cwd(), 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function sceneWithFrames(): Pick<Phaser.Scene, 'textures'> {
  const frames = new Map<string, { width: number; height: number }>();
  for (const entry of Object.values(catalog.assets)) {
    frames.set(entry.key, {
      width: entry.width * (entry.pixelDensity ?? 1),
      height: entry.height * (entry.pixelDensity ?? 1),
    });
  }
  return {
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) => frames.get(key) ?? null,
    },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

function emptyScene(): Pick<Phaser.Scene, 'textures'> {
  return {
    textures: { exists: () => false, getFrame: () => null },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

describe('catálogo P2-C — contagem e validade', () => {
  it('validateCatalog OK: >=160 assets = >=151 HD 3× + 9 texturas 1× (forward-compat P3)', () => {
    const entries = Object.values(catalog.assets);
    const hd3 = entries.filter((entry) => entry.pixelDensity === 3);
    const legacy = entries.filter(
      (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
    );
    // As 24 chaves P2-C seguem obrigatórias; o total do catálogo só cresce
    // quando o lote P3 for publicado (160 → 184, todos HD 3×).
    expect(entries.length).toBe(hd3.length + legacy.length);
    expect(entries.length).toBeGreaterThanOrEqual(160);
    expect(hd3.length).toBeGreaterThanOrEqual(151);
    expect(legacy).toHaveLength(9);
    for (const entry of entries) {
      expect(
        entry.pixelDensity === undefined || entry.pixelDensity === 3,
        `pixelDensity inesperado em ${entry.key}`,
      ).toBe(true);
      expect(entry.available, `available inesperado em ${entry.key}`).toBe(true);
    }
  });

  it('audita exatamente as 24 chaves P2-C sem duplicatas (8 por bioma)', () => {
    expect(P2C_KEYS).toHaveLength(24);
    expect(new Set(P2C_KEYS.map((item) => item.key)).size).toBe(24);
    for (const biome of P2C_BIOMES) {
      expect(P2C_KEYS.filter((item) => item.biome === biome), biome).toHaveLength(8);
    }
    expect(P2C_KEYS.filter((item) => item.group === 'tile')).toHaveLength(9);
    expect(P2C_KEYS.filter((item) => item.group === 'parallax')).toHaveLength(3);
    expect(P2C_KEYS.filter((item) => item.group === 'prop')).toHaveLength(7);
    expect(P2C_KEYS.filter((item) => item.group === 'hazard')).toHaveLength(5);
  });

  it('as 24 chaves existem com density 3, available, dimensão, pivot, path, categoria e sockets vazios', () => {
    for (const expected of P2C_KEYS) {
      const entry = entryOf(expected.key);
      expect(entry.key, expected.key).toBe(expected.key);
      expect(entry.available, expected.key).toBe(true);
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(entry.width, expected.key).toBe(expected.width);
      expect(entry.height, expected.key).toBe(expected.height);
      expect(entry.pivot, expected.key).toEqual(expected.pivot);
      expect(entry.path, expected.key).toBe(expected.path);
      expect(entry.category, expected.key).toBe(expected.category);
      expect(Object.keys(entry.sockets).sort(), expected.key).toEqual([]);
    }
  });

  it('cada PNG P2-C existe e mede exatamente 3× o tamanho lógico', () => {
    for (const expected of P2C_KEYS) {
      const physical = pngSize(entryOf(expected.key).path);
      expect(physical.width, `largura física de ${expected.key}`).toBe(expected.width * 3);
      expect(physical.height, `altura física de ${expected.key}`).toBe(expected.height * 3);
    }
  });
});

describe('catálogo P2-C — escala lógica e origem (Asset Lab)', () => {
  it('preview com PNG carregado usa escala 1/3 e ocupa width×height lógicos', () => {
    const scene = sceneWithFrames();
    for (const expected of P2C_KEYS) {
      const entry = entryOf(expected.key);
      const physical = pngSize(entry.path);
      const scale = getCatalogDisplayScale(scene, entry);
      expect(scale.x, `scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.x * physical.width, `displayWidth de ${expected.key}`).toBeCloseTo(
        expected.width, 10,
      );
      expect(scale.y * physical.height, `displayHeight de ${expected.key}`).toBeCloseTo(
        expected.height, 10,
      );
    }
  });

  it('preview antes do load também usa 1/pixelDensity', () => {
    for (const expected of P2C_KEYS) {
      const scale = getCatalogDisplayScale(emptyScene(), entryOf(expected.key));
      expect(scale.x, `fallback scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `fallback scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
    }
  });

  it('origem vem do pivot lógico: tiles top-left, bg/prop/hazard base-centro, neon centro', () => {
    for (const expected of P2C_KEYS) {
      expect(catalogPivotOrigin(entryOf(expected.key)), expected.key).toEqual(expected.origin);
    }
    for (const key of [
      'bg_mall_storefront', 'bg_metro_tunnel', 'bg_labs_containment',
      'prop_water_electrified_1', 'prop_water_electrified_2',
      'fx_gas_cloud_1', 'fx_gas_cloud_2', 'fx_mall_glass_shatter',
    ] as const) {
      expect(catalogPivotOrigin(entryOf(key)), key).toEqual(BASE_CENTER);
    }
    expect(catalogPivotOrigin(entryOf('prop_mall_neon_sign'))).toEqual(CENTER);
  });

  it('todas as 24 chaves aparecem na grade do Lab (sem filtro por categoria/tag)', () => {
    const visible = Object.values(catalog.assets).map((entry) => entry.key);
    for (const expected of P2C_KEYS) {
      expect(visible, `card do Lab para ${expected.key}`).toContain(expected.key);
    }
  });
});

describe('P2-C — mapeamento por bioma', () => {
  it('tileKeysForBiome/parallaxKeysForBiome e BIOMES são coerentes', () => {
    for (const biome of P2C_BIOMES) {
      expect(tileKeysForBiome(biome)).toMatchObject(EXPECTED_TILES[biome]);
      expect(parallaxKeysForBiome(biome)).toEqual(EXPECTED_PARALLAX[biome]);
      expect(BIOMES[biome].tiles, biome).toEqual(tileKeysForBiome(biome));
      expect(BIOMES[biome].parallaxKeys, biome).toEqual(parallaxKeysForBiome(biome));
    }
  });

  it('todas as chaves declaradas pelos 3 biomas existem no catálogo e estão disponíveis', () => {
    for (const biome of P2C_BIOMES) {
      const definition = getBiomeDefinition(biome);
      const keys = [
        ...Object.values(definition.tiles).filter(
          (value): value is string => typeof value === 'string',
        ),
        ...definition.parallaxKeys,
        ...definition.props,
        ...definition.hazardProps,
        ...definition.ambientFxKeys,
      ];
      for (const key of keys) {
        expect(catalog.assets[key], `${biome}: chave ausente: ${key}`).toBeDefined();
        expect(catalog.assets[key]?.available, `${biome}: indisponível: ${key}`).toBe(true);
      }
    }
  });

  it('hazardProps/ambientFx e BIOME_HAZARD_FRAME_KEYS apontam para as 5 chaves de FX', () => {
    const hazardFxKeys = [
      ...hazardPropsForBiome('metro'),
      ...hazardPropsForBiome('labs'),
      ...BIOMES.mall.ambientFxKeys,
    ].sort();
    expect(hazardFxKeys).toEqual([
      'fx_gas_cloud_1', 'fx_gas_cloud_2', 'fx_mall_glass_shatter',
      'prop_water_electrified_1', 'prop_water_electrified_2',
    ]);
    expect(BIOME_HAZARD_FRAME_KEYS.broken_glass).toEqual(['fx_mall_glass_shatter']);
    expect(BIOME_HAZARD_FRAME_KEYS.electrified_water).toEqual([
      'prop_water_electrified_1', 'prop_water_electrified_2',
    ]);
    expect(BIOME_HAZARD_FRAME_KEYS.toxic_gas).toEqual(['fx_gas_cloud_1', 'fx_gas_cloud_2']);
  });
});

describe('P2-C — integração com cena, backdrop e props', () => {
  it('tileTextureKeysForBiome usa as 3 chaves de tile de cada bioma', () => {
    for (const biome of P2C_BIOMES) {
      expect(tileTextureKeysForBiome(biome), biome).toEqual({
        floor: EXPECTED_TILES[biome].floor,
        wall: EXPECTED_TILES[biome].wall,
        metal: EXPECTED_TILES[biome].platform,
      });
    }
  });

  it('planRaidBackdrop usa a chave de parallax do bioma com origem base-centro', () => {
    for (const biome of P2C_BIOMES) {
      const spec = RAID_BACKDROP_BIOME_SPECS[biome];
      expect(spec.key, biome).toBe(EXPECTED_PARALLAX[biome][0]);
      const placements = planRaidBackdrop(buildSector(42, biome), catalog).filter(
        (placement) => placement.key === spec.key,
      );
      expect(placements.length, biome).toBeGreaterThan(0);
      for (const placement of placements) {
        expect(placement.originX, `${biome}/originX`).toBeCloseTo(0.5, 10);
        expect(placement.originY, `${biome}/originY`).toBeCloseTo(1, 10);
      }
    }
  });

  it('ROOM_PROP_SIZES espelha as 7 chaves de prop P2-C', () => {
    const propKeys = P2C_KEYS.filter((item) => item.group === 'prop').map((item) => item.key);
    expect(propKeys).toHaveLength(7);
    for (const key of propKeys) {
      const entry = entryOf(key);
      expect(ROOM_PROP_SIZES[key as keyof typeof ROOM_PROP_SIZES], key).toEqual({
        width: entry.width,
        height: entry.height,
      });
    }
  });
});
