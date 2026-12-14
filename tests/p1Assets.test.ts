/**
 * Auditoria dos 7 assets P1 publicados no catálogo e da matemática usada pelo
 * Asset Lab (`src/game/scenes/LabScene.ts`): escala lógica 1/pixelDensity e
 * origem derivada do pivot — nunca do frame físico 3×.
 *
 * O catálogo é o real (`public/assets/asset_catalog.json`), lido somente aqui.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAW: unknown = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
);
const catalog: AssetCatalog = validateCatalog(RAW);

interface ExpectedP1 {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: { readonly x: number; readonly y: number };
  readonly path: string;
  /** Origem normalizada esperada no preview do Lab (pivot / tamanho lógico). */
  readonly origin: Scale2D;
}

const ICON_PIVOT = { x: 16, y: 16 } as const;
const CENTER_ORIGIN = { x: 0.5, y: 0.5 } as const;

/** As 7 chaves P1: 2 drone, 2 terminal, 3 ícones. */
const P1_KEYS: readonly ExpectedP1[] = [
  {
    key: 'pet_companion_idle',
    width: 24,
    height: 24,
    pivot: { x: 12, y: 12 },
    path: 'assets/world/props/pet_companion_idle.png',
    origin: CENTER_ORIGIN,
  },
  {
    key: 'pet_companion_move',
    width: 24,
    height: 24,
    pivot: { x: 12, y: 12 },
    path: 'assets/world/props/pet_companion_move.png',
    origin: CENTER_ORIGIN,
  },
  {
    key: 'prop_extraction_terminal_idle',
    width: 36,
    height: 56,
    pivot: { x: 18, y: 56 },
    path: 'assets/world/props/extraction_terminal_idle.png',
    origin: { x: 0.5, y: 1 },
  },
  {
    key: 'prop_extraction_terminal_active',
    width: 36,
    height: 56,
    pivot: { x: 18, y: 56 },
    path: 'assets/world/props/extraction_terminal_active.png',
    origin: { x: 0.5, y: 1 },
  },
  {
    key: 'icon_pet_safe',
    width: 32,
    height: 32,
    pivot: ICON_PIVOT,
    path: 'assets/ui/icons/icon_pet_safe.png',
    origin: CENTER_ORIGIN,
  },
  {
    key: 'icon_workbench',
    width: 32,
    height: 32,
    pivot: ICON_PIVOT,
    path: 'assets/ui/icons/icon_workbench.png',
    origin: CENTER_ORIGIN,
  },
  {
    key: 'icon_disassemble',
    width: 32,
    height: 32,
    pivot: ICON_PIVOT,
    path: 'assets/ui/icons/icon_disassemble.png',
    origin: CENTER_ORIGIN,
  },
] as const;

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Textura HD carregada: o frame físico é 3× o tamanho lógico declarado. */
function sceneWithFrame(frame: { width: number; height: number }): Pick<Phaser.Scene, 'textures'> {
  return {
    textures: { exists: () => true, getFrame: () => frame },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

/** Textura ainda não carregada: o Lab cai no fallback `pixelDensity`. */
function emptyScene(): Pick<Phaser.Scene, 'textures'> {
  return {
    textures: { exists: () => false, getFrame: () => null },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

/** Lê a dimensão física do PNG direto do cabeçalho IHDR (sem dependências). */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(ROOT, 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe('catálogo P1 — auditoria das 7 chaves', () => {
  it('catálogo válido e forward-compatible: >=160 assets (>=151 HD 3× + 9 texturas 1×)', () => {
    const entries = Object.values(catalog.assets);
    const hd3 = entries.filter((entry) => entry.pixelDensity === 3);
    const legacy = entries.filter(
      (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
    );
    // Invariante: toda entrada é HD 3× ou textura legada 1× (o lote P3 só
    // adiciona 24 entradas HD; o total passa de 160 para 184 sem quebrar).
    expect(entries.length).toBe(hd3.length + legacy.length);
    expect(entries.length).toBeGreaterThanOrEqual(160);
    expect(hd3.length).toBeGreaterThanOrEqual(151);
    expect(legacy).toHaveLength(9);
    for (const entry of entries) {
      expect(
        entry.pixelDensity === undefined || entry.pixelDensity === 3,
        `pixelDensity inesperado em ${entry.key}`,
      ).toBe(true);
    }
  });

  it('as 7 chaves existem com dimensão, density, pivot, path e available corretos', () => {
    expect(P1_KEYS).toHaveLength(7);
    for (const expected of P1_KEYS) {
      const entry = entryOf(expected.key);
      expect(entry.key, expected.key).toBe(expected.key);
      expect(entry.available, expected.key).toBe(true);
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(entry.width, expected.key).toBe(expected.width);
      expect(entry.height, expected.key).toBe(expected.height);
      expect(entry.pivot, expected.key).toEqual(expected.pivot);
      expect(entry.path, expected.key).toBe(expected.path);
    }
  });

  it('os 3 ícones ficam em assets/ui/icons com categoria ui/icons', () => {
    for (const expected of P1_KEYS.filter((item) => item.key.startsWith('icon_'))) {
      const entry = entryOf(expected.key);
      expect(entry.category, expected.key).toBe('ui/icons');
      expect(entry.path, expected.key).toMatch(/^assets\/ui\/icons\/icon_[a-z_]+\.png$/);
      expect(entry.tags, expected.key).toContain('ui');
      expect(entry.tags, expected.key).toContain('icon');
    }
  });

  it('drone e terminal ficam em assets/world/props com categoria world/props', () => {
    for (const expected of P1_KEYS.filter((item) => !item.key.startsWith('icon_'))) {
      const entry = entryOf(expected.key);
      expect(entry.category, expected.key).toBe('world/props');
      expect(entry.path, expected.key).toMatch(/^assets\/world\/props\//);
      expect(entry.tags, expected.key).toContain('ai-upgrade-pending');
    }
  });

  it('cada PNG físico existe e mede exatamente 3× o tamanho lógico', () => {
    for (const expected of P1_KEYS) {
      const entry = entryOf(expected.key);
      const physical = pngSize(entry.path);
      expect(physical.width, `largura física de ${entry.key}`).toBe(expected.width * 3);
      expect(physical.height, `altura física de ${entry.key}`).toBe(expected.height * 3);
    }
  });
});

describe('Asset Lab — escala e origem das 7 chaves P1', () => {
  it('preview com PNG carregado usa escala 1/3 e ocupa width×height lógicos', () => {
    for (const expected of P1_KEYS) {
      const entry = entryOf(expected.key);
      const physical = pngSize(entry.path);
      const scale = getCatalogDisplayScale(sceneWithFrame(physical), entry);

      expect(scale.x, `scale.x de ${entry.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `scale.y de ${entry.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.x * physical.width, `displayWidth de ${entry.key}`).toBeCloseTo(
        expected.width,
        10,
      );
      expect(scale.y * physical.height, `displayHeight de ${entry.key}`).toBeCloseTo(
        expected.height,
        10,
      );
    }
  });

  it('preview antes do load também usa 1/pixelDensity', () => {
    for (const expected of P1_KEYS) {
      const scale = getCatalogDisplayScale(emptyScene(), entryOf(expected.key));
      expect(scale.x, `fallback scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `fallback scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
    }
  });

  it('origem do preview deriva do pivot lógico — drone centro, terminal base-centro, ícones centro', () => {
    for (const expected of P1_KEYS) {
      expect(catalogPivotOrigin(entryOf(expected.key)), expected.key).toEqual(expected.origin);
    }
  });

  it('todas as 7 chaves aparecem na grade do Lab (sem filtro por categoria/tag)', () => {
    const visible = Object.values(catalog.assets).map((entry) => entry.key);
    for (const expected of P1_KEYS) {
      expect(visible, `card do Lab para ${expected.key}`).toContain(expected.key);
    }
  });
});
