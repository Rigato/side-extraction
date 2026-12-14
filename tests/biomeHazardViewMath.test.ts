/**
 * Matemática visual dos hazards de bioma (WP2.3 — C2): escala 1/3 do PNG HD
 * 3×, pivô base-centro do catálogo, loop de 2 frames (~8 FPS) e fallback
 * geométrico. Sem Phaser em runtime.
 */
import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import {
  BIOME_HAZARD_FRAME_KEYS,
  BIOME_HAZARD_LIGHT_TINTS,
  BIOME_HAZARD_TUNING,
  biomeHazardFramePlan,
  hazardLightPointFor,
  shouldUseHazardFallback,
} from '../src/shared/biomeHazardMath';
import { fitSpriteToBox } from '../src/shared/fireMath';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../src/game/assets/catalogDisplay';

const catalog = JSON.parse(
  readFileSync(
    new URL('../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
) as AssetCatalog;

const FRAME_KEYS: readonly string[] = Object.values(BIOME_HAZARD_FRAME_KEYS).flat();

function requireEntry(key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`entrada ausente no catálogo: ${key}`);
  }
  return entry;
}

function fakeScene(frame: { width: number; height: number } | null) {
  return {
    textures: {
      exists: (): boolean => frame !== null,
      getFrame: (): { width: number; height: number } | null => frame,
    },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

describe('biomeHazardView — chaves e pivôs do catálogo P2-C', () => {
  it('os 5 sprites existem, disponíveis, @3× e com dimensões aprovadas', () => {
    expect(FRAME_KEYS).toHaveLength(5);

    for (const key of BIOME_HAZARD_FRAME_KEYS.electrified_water) {
      const entry = requireEntry(key);
      expect(entry.available, key).toBe(true);
      expect(entry.width, key).toBe(64);
      expect(entry.height, key).toBe(14);
      expect(entry.pixelDensity, key).toBe(3);
      expect(entry.pivot, key).toEqual({ x: 32, y: 14 });
    }
    for (const key of BIOME_HAZARD_FRAME_KEYS.toxic_gas) {
      const entry = requireEntry(key);
      expect(entry.available, key).toBe(true);
      expect(entry.width, key).toBe(64);
      expect(entry.height, key).toBe(48);
      expect(entry.pixelDensity, key).toBe(3);
      expect(entry.pivot, key).toEqual({ x: 32, y: 48 });
    }
    const glass = requireEntry(BIOME_HAZARD_FRAME_KEYS.broken_glass[0] as string);
    expect(glass.available).toBe(true);
    expect(glass.width).toBe(32);
    expect(glass.height).toBe(16);
    expect(glass.pixelDensity).toBe(3);
    expect(glass.pivot).toEqual({ x: 16, y: 16 });
  });

  it('todos têm origem base-centro (0,5 / 1) derivada do pivot lógico', () => {
    for (const key of FRAME_KEYS) {
      expect(catalogPivotOrigin(requireEntry(key)), key).toEqual({
        x: 0.5,
        y: 1,
      });
    }
  });

  it('cada kind tem cor de luz própria (ciano, esverdeado, neutro)', () => {
    const tints = Object.values(BIOME_HAZARD_LIGHT_TINTS);
    expect(new Set(tints).size).toBe(3);
    expect(BIOME_HAZARD_LIGHT_TINTS.electrified_water).toBe(0x22d3ee);
    expect(BIOME_HAZARD_LIGHT_TINTS.toxic_gas).toBe(0xa3e635);
    expect(BIOME_HAZARD_LIGHT_TINTS.broken_glass).toBe(0xc7d8da);

    for (const kind of ['electrified_water', 'toxic_gas', 'broken_glass'] as const) {
      const point = hazardLightPointFor(
        { id: `v-${kind}`, kind, x: 120, y: 480, seed: 5, phase: 'shock' },
        900,
      );
      expect(point.color).toBe(BIOME_HAZARD_LIGHT_TINTS[kind]);
    }
  });
});

describe('biomeHazardView — escala 1/3 e caixa lógica', () => {
  it('frame real 3× e fallback sem textura resultam em escala 1/3', () => {
    for (const key of FRAME_KEYS) {
      const entry = requireEntry(key);
      const hd = getCatalogDisplayScale(
        fakeScene({ width: entry.width * 3, height: entry.height * 3 }),
        entry,
      );
      expect(hd.x, key).toBeCloseTo(1 / 3, 10);
      expect(hd.y, key).toBeCloseTo(1 / 3, 10);

      const fallback = getCatalogDisplayScale(fakeScene(null), entry);
      expect(fallback.x, key).toBeCloseTo(1 / 3, 10);
      expect(fallback.y, key).toBeCloseTo(1 / 3, 10);
    }
  });

  it('frame físico × escala lógica devolve exatamente width × height do catálogo', () => {
    for (const key of FRAME_KEYS) {
      const entry = requireEntry(key);
      const frameWidth = entry.width * 3;
      const frameHeight = entry.height * 3;
      const display = getCatalogDisplayScale(
        fakeScene({ width: frameWidth, height: frameHeight }),
        entry,
      );
      expect(frameWidth * display.x, key).toBeCloseTo(entry.width, 10);
      expect(frameHeight * display.y, key).toBeCloseTo(entry.height, 10);
    }
    expect(96 * (1 / 3)).toBeCloseTo(32, 10);
    expect(48 * (1 / 3)).toBeCloseTo(16, 10);
  });

  it('preserva proporção da água e do gás dentro da caixa da zona', () => {
    const water = requireEntry('prop_water_electrified_1');
    const waterSize = { width: 64, height: (64 * water.height) / water.width };
    expect(waterSize.height).toBeCloseTo(14, 10);

    const gas = requireEntry('fx_gas_cloud_1');
    const gasSize = fitSpriteToBox(gas.width, gas.height, 64, 48);
    expect(gasSize.width).toBeCloseTo(64, 10);
    expect(gasSize.height).toBeCloseTo(48, 10);
  });
});

describe('biomeHazardView — frames ~8 FPS e fallback', () => {
  it('loop de 2 frames a 125 ms alterna e reinicia', () => {
    const plan = biomeHazardFramePlan(13, 0, 2);
    expect(plan.frameMs).toBe(BIOME_HAZARD_TUNING.frameMs);
    expect(plan.fps).toBeCloseTo(8, 10);

    const phase = biomeHazardFramePlan(13, 0, 2).frame;
    const frames = [0, 1, 2, 3].map(
      (index) => biomeHazardFramePlan(13, index * plan.frameMs, 2).frame,
    );
    expect(frames).toEqual([phase, 1 - phase, phase, 1 - phase]);

    for (const seed of [1, 2, 3, 11, 42]) {
      for (let ms = 0; ms < 2000; ms += 61) {
        const frame = biomeHazardFramePlan(seed, ms, 2).frame;
        expect(frame).toBeGreaterThanOrEqual(0);
        expect(frame).toBeLessThan(2);
      }
    }
  });

  it('cacos usam 1 frame (shatter pontual) e não alternam', () => {
    for (let ms = 0; ms < 1000; ms += 50) {
      expect(
        biomeHazardFramePlan(
          7,
          ms,
          BIOME_HAZARD_FRAME_KEYS.broken_glass.length,
        ).frame,
      ).toBe(0);
    }
  });

  it('sem frames HD reais cai no fallback geométrico', () => {
    expect(shouldUseHazardFallback(0)).toBe(true);
    expect(shouldUseHazardFallback(1)).toBe(false);
    expect(shouldUseHazardFallback(2)).toBe(false);
  });
});
