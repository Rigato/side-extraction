/**
 * Auditoria das 14 chaves P4 (Seção 3 do plano P4) e do catálogo congelado.
 *
 * Diferente do teste P3 (que nasceu antes do lote de arte e precisava dos dois
 * ramos), o lote P4 já está publicado: as 14 chaves são auditadas direto do
 * catálogo real — available/density/dimensão/pivot/categoria/path, PNG físico
 * via IHDR, escala 1/3 e origem derivada do pivot lógico. O ramo de fallback é
 * exercitado com catálogos sintéticos (sem `it.skip`).
 *
 * Nenhuma arte é alterada: somente leitura de `public/assets/asset_catalog.json`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import {
  EXPECTED_CATALOG_HD3,
  EXPECTED_CATALOG_LEGACY_1X,
  EXPECTED_CATALOG_TOTAL,
} from './p3Contract';
import {
  P4_ICON_KEYS,
  P4_KEYS,
  P4_PROP_KEYS,
  catalogWithoutP4,
  p4SyntheticCatalog,
  type ExpectedP4,
} from './p4Contract';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAW: unknown = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
);
const catalog: AssetCatalog = validateCatalog(RAW);

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset P4 ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset P4 ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Lê IHDR do PNG direto do cabeçalho (sem dependências externas). */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(ROOT, 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

interface FakeFrame {
  readonly width: number;
  readonly height: number;
}

/** Cena Phaser mínima: registra frames já carregados/fallbacks gerados. */
function fakeTextureScene(frames: Map<string, FakeFrame>): Phaser.Scene {
  return {
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) =>
        (frames.get(key) ?? null) as unknown as Phaser.Textures.Frame | null,
    },
    make: {
      graphics: () => {
        const go: Record<string, unknown> = {};
        for (const method of ['fillStyle', 'fillRect', 'lineStyle', 'strokeRect']) {
          go[method] = () => go;
        }
        go.generateTexture = (key: string, width: number, height: number) => {
          frames.set(key, { width, height });
          return go;
        };
        go.destroy = () => undefined;
        return go;
      },
    },
  } as unknown as Phaser.Scene;
}

describe('P4 — catálogo congelado (P3 + P4)', () => {
  it('validateCatalog OK: 211 entradas = 202 HD 3× + 9 legadas 1×, todas available', () => {
    const entries = Object.values(catalog.assets);
    expect(entries).toHaveLength(EXPECTED_CATALOG_TOTAL);
    expect(entries.filter((entry) => entry.pixelDensity === 3)).toHaveLength(
      EXPECTED_CATALOG_HD3,
    );
    expect(
      entries.filter(
        (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
      ),
    ).toHaveLength(EXPECTED_CATALOG_LEGACY_1X);
    for (const entry of entries) {
      expect(entry.available, `available inesperado em ${entry.key}`).toBe(true);
      expect(
        entry.pixelDensity === undefined ||
          entry.pixelDensity === 1 ||
          entry.pixelDensity === 3,
        `pixelDensity inesperado em ${entry.key}`,
      ).toBe(true);
    }
  });

  it('as 14 chaves P4 do contrato da Seção 3 estão publicadas e disponíveis', () => {
    expect(P4_KEYS).toHaveLength(14);
    expect(new Set(P4_KEYS.map((expected) => expected.key)).size).toBe(14);
    expect(P4_ICON_KEYS).toHaveLength(3);
    expect(P4_PROP_KEYS).toHaveLength(11);
    for (const expected of P4_KEYS) {
      expect(catalog.assets[expected.key]?.available, expected.key).toBe(true);
      expect(catalog.assets[expected.key]?.pixelDensity, expected.key).toBe(3);
    }
  });
});

describe.each(
  P4_KEYS.map((expected) => ({
    label: `${expected.key} — P4 HD 3×`,
    expected,
  })),
)('$label', ({ expected }: { expected: ExpectedP4 }) => {
  it('available/density/dimensão/pivot/categoria/path e PNG físico 3×', () => {
    const entry = entryOf(expected.key);
    expect(entry.key, expected.key).toBe(expected.key);
    expect(entry.available, expected.key).toBe(true);
    expect(entry.pixelDensity, expected.key).toBe(3);
    expect(entry.width, expected.key).toBe(expected.width);
    expect(entry.height, expected.key).toBe(expected.height);
    expect(entry.pivot, expected.key).toEqual(expected.pivot);
    expect(entry.category, expected.key).toBe(expected.category);
    expect(entry.path, expected.key).toMatch(/^assets\/[a-zA-Z0-9_/-]+\.png$/);
    expect(entry.path, expected.key).not.toContain('..');

    const physical = pngSize(entry.path);
    expect(physical.width, `largura física de ${expected.key}`).toBe(
      expected.width * 3,
    );
    expect(physical.height, `altura física de ${expected.key}`).toBe(
      expected.height * 3,
    );
  });

  it('escala 1/3 e origem derivada do pivot lógico (nunca do frame 3×)', () => {
    const entry = entryOf(expected.key);
    const physical = pngSize(entry.path);

    expect(catalogPivotOrigin(entry), expected.key).toEqual(expected.origin);

    const beforeLoad = getCatalogDisplayScale(
      fakeTextureScene(new Map<string, FakeFrame>()),
      entry,
    );
    expect(beforeLoad.x, expected.key).toBeCloseTo(1 / 3, 10);
    expect(beforeLoad.y, expected.key).toBeCloseTo(1 / 3, 10);

    const loaded = fakeTextureScene(new Map([[entry.key, physical]]));
    const scale = getCatalogDisplayScale(loaded, entry);
    expect(scale.x, expected.key).toBeCloseTo(1 / 3, 10);
    expect(scale.y, expected.key).toBeCloseTo(1 / 3, 10);
    expect(scale.x * physical.width, expected.key).toBeCloseTo(expected.width, 10);
    expect(scale.y * physical.height, expected.key).toBeCloseTo(expected.height, 10);
  });
});

describe('P4 — forward compatibility e fallback declarado', () => {
  it('sem as 14 chaves o catálogo mantém 197 entradas e os fallbacks são declarados', () => {
    const absent = catalogWithoutP4(catalog);
    expect(Object.keys(absent.assets)).toHaveLength(
      EXPECTED_CATALOG_TOTAL - P4_KEYS.length,
    );
    for (const expected of P4_KEYS) {
      expect(absent.assets[expected.key], expected.key).toBeUndefined();
      expect(['catalogIcon', 'catalogFallback'], expected.key).toContain(
        expected.fallback,
      );
    }
  });

  it('as 14 chaves sintéticas são consumidas com escala 1/3 e origem do contrato', () => {
    const future = p4SyntheticCatalog(catalogWithoutP4(catalog));
    for (const expected of P4_KEYS) {
      const entry = future.assets[expected.key]!;
      expect(entry.available, expected.key).toBe(true);
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(catalogPivotOrigin(entry), expected.key).toEqual(expected.origin);

      const frame = {
        width: expected.width * 3,
        height: expected.height * 3,
      };
      const scale = getCatalogDisplayScale(
        fakeTextureScene(new Map([[entry.key, frame]])),
        entry,
      );
      expect(scale.x, expected.key).toBeCloseTo(1 / 3, 10);
      expect(scale.y, expected.key).toBeCloseTo(1 / 3, 10);
    }
  });
});
