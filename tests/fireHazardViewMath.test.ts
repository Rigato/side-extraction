import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { getCatalogDisplayScale } from '../src/game/assets/catalogDisplay';
import {
  FIRE_TUNING,
  fireFramePlan,
  fitSpriteToBox,
  fitSpriteToWidth,
  originFromPivot,
  shouldUseProceduralFlames,
} from '../src/shared/fireMath';
import type { AssetEntry } from '../src/shared/assets';

interface CatalogFile {
  readonly assets: Record<string, AssetEntry>;
}

const catalog = JSON.parse(
  readFileSync(new URL('../public/assets/asset_catalog.json', import.meta.url), 'utf8'),
) as CatalogFile;

/** Chaves do WP0.3 que passaram a ter PNG HD 3× (pivot base-centro). */
const FIRE_VIEW_KEYS = [
  'prop_barrel_explosive',
  'prop_oil_pool',
  'fx_fire_1',
  'fx_fire_2',
  'fx_fire_3',
] as const;

function requireEntry(key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`Entrada "${key}" ausente no catálogo real.`);
  }
  return entry;
}

/** Cena mínima: `getCatalogDisplayScale` só usa `textures`. */
function fakeScene(frame: { width: number; height: number } | null) {
  return {
    textures: {
      exists: (): boolean => frame !== null,
      getFrame: (): { width: number; height: number } | null => frame,
    },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

const SEEDS = Array.from({ length: 24 }, (_value, index) => index * 7919 + 3);

describe('originFromPivot — pivot base-centro do catálogo', () => {
  it('barril, poça e os 3 frames de fogo têm origem (0,5, 1)', () => {
    for (const key of FIRE_VIEW_KEYS) {
      const entry = requireEntry(key);
      expect(originFromPivot(entry), key).toEqual({ x: 0.5, y: 1 });
    }
  });

  it('deriva a fração do pivot lógico, não do frame físico 3×', () => {
    const barrel = requireEntry('prop_barrel_explosive');
    expect(barrel.pivot).toEqual({ x: 18, y: 48 });
    expect(originFromPivot(barrel)).toEqual({
      x: 18 / barrel.width,
      y: 48 / barrel.height,
    });

    const oil = requireEntry('prop_oil_pool');
    expect(oil.pivot).toEqual({ x: 32, y: 12 });
    expect(originFromPivot(oil)).toEqual({ x: 0.5, y: 1 });
  });

  it('cai no fallback base-centro para entrada inválida/não finita', () => {
    expect(originFromPivot(null)).toEqual({ x: 0.5, y: 1 });
    expect(originFromPivot(undefined)).toEqual({ x: 0.5, y: 1 });
    expect(
      originFromPivot({ width: 0, height: 0, pivot: { x: 10, y: 20 } }),
    ).toEqual({ x: 0.5, y: 1 });
    expect(
      originFromPivot({ width: Number.NaN, height: 48, pivot: { x: 18, y: 48 } }),
    ).toEqual({ x: 0.5, y: 1 });
  });

  it('normaliza pivôs fora da caixa e aceita fallback customizado', () => {
    expect(
      originFromPivot({ width: 32, height: 36, pivot: { x: 0, y: 0 } }),
    ).toEqual({ x: 0, y: 0 });
    expect(
      originFromPivot({ width: 32, height: 36, pivot: { x: 64, y: 72 } }),
    ).toEqual({ x: 1, y: 1 });
    expect(originFromPivot(null, { x: 0.25, y: 0.5 })).toEqual({
      x: 0.25,
      y: 0.5,
    });
  });
});

describe('escala lógica das 5 chaves HD 3× (catálogo real)', () => {
  it('declara pixelDensity 3 e frame real de width×3 / height×3', () => {
    for (const key of FIRE_VIEW_KEYS) {
      const entry = requireEntry(key);
      expect(entry.pixelDensity, key).toBe(3);
      expect(originFromPivot(entry).y, key).toBe(1);
    }
  });

  it('escala 1/3 com PNG real 3× e no fallback sem textura', () => {
    for (const key of FIRE_VIEW_KEYS) {
      const entry = requireEntry(key);
      const hd = fakeScene({
        width: entry.width * 3,
        height: entry.height * 3,
      });
      const fromFrame = getCatalogDisplayScale(hd, entry);
      expect(fromFrame.x, key).toBeCloseTo(1 / 3, 10);
      expect(fromFrame.y, key).toBeCloseTo(1 / 3, 10);

      const fallback = getCatalogDisplayScale(fakeScene(null), entry);
      expect(fallback.x, key).toBeCloseTo(1 / 3, 10);
      expect(fallback.y, key).toBeCloseTo(1 / 3, 10);
    }
  });

  it('frame físico × escala devolve exatamente o tamanho lógico', () => {
    for (const key of FIRE_VIEW_KEYS) {
      const entry = requireEntry(key);
      const frameWidth = entry.width * 3;
      const frameHeight = entry.height * 3;
      const display = getCatalogDisplayScale(
        fakeScene({ width: frameWidth, height: frameHeight }),
        entry,
      );

      const size = fitSpriteToBox(
        entry.width,
        entry.height,
        entry.width,
        entry.height,
      );
      const scaleX = (display.x * size.width) / entry.width;
      const scaleY = (display.y * size.height) / entry.height;

      expect(frameWidth * scaleX, key).toBeCloseTo(entry.width, 10);
      expect(frameHeight * scaleY, key).toBeCloseTo(entry.height, 10);
    }
  });
});

describe('fireFramePlan — loop fx_fire_1..3 determinístico', () => {
  it('roda 3 frames em 8–10 FPS (110 ms por frame)', () => {
    const plan = fireFramePlan(42, 0, 3);
    expect(plan.frameMs).toBe(110);
    expect(plan.fps).toBeCloseTo(1000 / 110, 10);
    expect(plan.fps).toBeGreaterThanOrEqual(8);
    expect(plan.fps).toBeLessThanOrEqual(10);
    expect(FIRE_TUNING.fireFrameMs).toBeGreaterThanOrEqual(100);
    expect(FIRE_TUNING.fireFrameMs).toBeLessThanOrEqual(125);
  });

  it('percorre exatamente 1→2→3 e reinicia a cada 3 passos', () => {
    const step = fireFramePlan(7, 0, 3).frameMs;
    const frames = [0, 1, 2, 3].map((index) => fireFramePlan(7, index * step, 3).frame);
    expect(new Set(frames.slice(0, 3)).size).toBe(3);
    expect(frames[3]).toBe(frames[0]);
    for (const frame of frames) {
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(3);
    }
  });

  it('é determinístico e muda de fase por seed', () => {
    for (const seed of SEEDS) {
      for (let ms = 0; ms < 2000; ms += 37) {
        expect(fireFramePlan(seed, ms, 3)).toEqual(fireFramePlan(seed, ms, 3));
      }
    }

    const phaseAtZero = new Set(SEEDS.map((seed) => fireFramePlan(seed, 0, 3).frame));
    expect(phaseAtZero.size).toBeGreaterThan(1);
    expect(phaseAtZero.size).toBeLessThanOrEqual(3);
  });

  it('respeita frameMs customizado e frameCount degenerado', () => {
    const slow = fireFramePlan(11, 0, 3, 125);
    expect(slow.frameMs).toBe(125);
    expect(slow.fps).toBeCloseTo(8, 10);

    expect(fireFramePlan(11, 999, 1).frame).toBe(0);
    expect(fireFramePlan(11, Number.NaN, 3).frame).toBe(fireFramePlan(11, 0, 3).frame);
    // Passo inválido cai no tuning (nunca divide por zero).
    expect(fireFramePlan(11, 0, 3, 0).frameMs).toBe(FIRE_TUNING.fireFrameMs);
  });
});

describe('shouldUseProceduralFlames — fallback sem textura real', () => {
  it('cai no procedural quando nenhum frame real carregou', () => {
    expect(shouldUseProceduralFlames(0)).toBe(true);
    expect(shouldUseProceduralFlames(-1)).toBe(true);
    expect(shouldUseProceduralFlames(Number.NaN)).toBe(true);
  });

  it('usa os sprites reais com 1–3 frames disponíveis', () => {
    expect(shouldUseProceduralFlames(1)).toBe(false);
    expect(shouldUseProceduralFlames(3)).toBe(false);
  });
});

describe('fitSpriteToBox / fitSpriteToWidth — proporção preservada', () => {
  it('poça 64×12 aceita só a largura e mantém a proporção', () => {
    expect(fitSpriteToWidth(64, 12, 64)).toEqual({ width: 64, height: 12 });
    expect(fitSpriteToWidth(64, 12, 128)).toEqual({ width: 128, height: 24 });
    expect(fitSpriteToWidth(64, 12, Number.NaN)).toEqual({
      width: 64,
      height: 12,
    });
  });

  it('chama 32×36 cabe na caixa sem esticar (limite de altura)', () => {
    expect(fitSpriteToBox(32, 36, 48, 96)).toEqual({ width: 48, height: 54 });

    const capped = fitSpriteToBox(32, 36, 120, 96);
    expect(capped.height).toBeCloseTo(96, 10);
    expect(capped.width / capped.height).toBeCloseTo(32 / 36, 10);
  });

  it('barril 36×48 ocupa exatamente a caixa lógica do estado', () => {
    expect(fitSpriteToBox(36, 48, 36, 48)).toEqual({ width: 36, height: 48 });
    expect(fitSpriteToBox(36, 48, 0, 0)).toEqual({ width: 36, height: 48 });
  });
});
