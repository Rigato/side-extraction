/**
 * Matemática visual das anomalias (WP2.2): escala 1/3 do PNG HD 3×, pivô
 * centro, loop de 2 frames e fallback geométrico. Sem Phaser em runtime.
 */
import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import {
  ANOMALY_DAMAGE,
  ANOMALY_FRAME_KEYS,
  ANOMALY_LIGHT_TINT,
  anomalyFramePlan,
  shouldUseProceduralAnomalies,
} from '../src/shared/anomalyMath';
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

/** As 4 chaves (2 por família) em ordem estável. */
const FRAME_KEYS: readonly string[] = Object.values(ANOMALY_FRAME_KEYS).flat();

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

describe('anomalyView — chaves do catálogo e pivô centro', () => {
  it('os 4 frames elétricos/térmicos existem, disponíveis, 48×48 @3×', () => {
    expect(FRAME_KEYS).toHaveLength(4);
    for (const key of FRAME_KEYS) {
      const entry = requireEntry(key);
      expect(entry.available, key).toBe(true);
      expect(entry.width, key).toBe(48);
      expect(entry.height, key).toBe(48);
      expect(entry.pixelDensity, key).toBe(3);
      expect(entry.pivot, key).toEqual({ x: 24, y: 24 });
    }
  });

  it('a origem normalizada é exatamente o centro (0,5 / 0,5)', () => {
    for (const key of FRAME_KEYS) {
      expect(catalogPivotOrigin(requireEntry(key)), key).toEqual({
        x: 0.5,
        y: 0.5,
      });
    }
  });

  it('cada família tem cor emissiva própria e fallback não neutro', () => {
    expect(ANOMALY_LIGHT_TINT.electric).not.toBe(ANOMALY_LIGHT_TINT.thermal);
    for (const key of FRAME_KEYS) {
      const entry = requireEntry(key);
      expect(entry.fallback.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(entry.fallback.shape).toBe('circle');
    }
  });
});

describe('anomalyView — escala 1/3 e caixa do sprite', () => {
  it('frame real 144×144 e fallback sem textura dão escala 1/3', () => {
    for (const key of FRAME_KEYS) {
      const entry = requireEntry(key);
      const hd = getCatalogDisplayScale(
        fakeScene({ width: 144, height: 144 }),
        entry,
      );
      expect(hd.x, key).toBeCloseTo(1 / 3, 10);
      expect(hd.y, key).toBeCloseTo(1 / 3, 10);

      const fallback = getCatalogDisplayScale(fakeScene(null), entry);
      expect(fallback.x, key).toBeCloseTo(1 / 3, 10);
      expect(fallback.y, key).toBeCloseTo(1 / 3, 10);
    }
  });

  it('frame físico × escala lógica devolve 48×48', () => {
    const entry = requireEntry(FRAME_KEYS[0] as string);
    const display = getCatalogDisplayScale(
      fakeScene({ width: 144, height: 144 }),
      entry,
    );
    expect(144 * display.x).toBeCloseTo(48, 10);
    expect(144 * display.y).toBeCloseTo(48, 10);
  });

  it('a caixa quadrada preserva a proporção e não passa de 92 px', () => {
    for (const radiusPx of [
      ANOMALY_DAMAGE.electric.radiusPx,
      ANOMALY_DAMAGE.thermal.radiusPx,
    ]) {
      const size = fitSpriteToBox(48, 48, radiusPx * 1.6, 92);
      expect(size.width).toBeCloseTo(92, 10);
      expect(size.height).toBeCloseTo(92, 10);
      expect(size.width / size.height).toBeCloseTo(1, 10);

      const display = getCatalogDisplayScale(
        fakeScene({ width: 144, height: 144 }),
        requireEntry(FRAME_KEYS[0] as string),
      );
      expect(144 * ((display.x * size.width) / 48)).toBeCloseTo(size.width, 10);
    }
  });
});

describe('anomalyView — seleção de frame e fallback', () => {
  it('alterna 0→1→0 na cadência de ~7 FPS', () => {
    const step = anomalyFramePlan(7, 0).frameMs;
    const phase = anomalyFramePlan(7, 0).frame;
    const frames = [0, 1, 2, 3].map((index) =>
      anomalyFramePlan(7, index * step).frame,
    );
    expect(frames).toEqual([phase, 1 - phase, phase, 1 - phase]);

    for (const seed of [1, 2, 3, 11, 42]) {
      for (let ms = 0; ms < 2000; ms += 61) {
        const frame = anomalyFramePlan(seed, ms).frame;
        expect(frame).toBeGreaterThanOrEqual(0);
        expect(frame).toBeLessThan(2);
      }
    }
  });

  it('sem frames disponíveis cai no procedural', () => {
    expect(shouldUseProceduralAnomalies(0)).toBe(true);
    expect(shouldUseProceduralAnomalies(2)).toBe(false);
  });
});
