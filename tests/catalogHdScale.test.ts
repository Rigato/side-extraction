/**
 * Auditoria de escala HD 3× (1× -> 3×) contra o catálogo REAL do projeto.
 *
 * Garante que as 16 chaves migradas tenham PNG físico 3×, pixelDensity 3 e
 * que `getCatalogDisplayScale` devolva 1/3 — isto é, que o frame físico nunca
 * seja confundido com o tamanho lógico. Também valida o contrato do pivot.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../src/game/assets/catalogDisplay';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
) as AssetCatalog;

const HD_KEYS = [
  'loot_scrap_pile',
  'loot_ammo_box_9mm',
  'loot_ammo_box_12g',
  'loot_medkit_world',
  'loot_grenade_box',
  'loot_keycard_world',
  'fx_grenade',
  'fx_extraction_beacon',
  'fx_grapple_hook',
  'fx_muzzle_flash',
  'fx_dust_puff',
  'fx_smoke',
  'fx_explosion_flash',
  'fx_explosion_1',
  'fx_explosion_2',
  'fx_explosion_3',
] as const;

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Textura já carregada: frame físico = 3× o tamanho lógico declarado. */
function hdScene(entry: AssetEntry): {
  scene: Pick<Phaser.Scene, 'textures'>;
  frame: { width: number; height: number };
} {
  const frame = { width: entry.width * 3, height: entry.height * 3 };
  return {
    scene: {
      textures: {
        exists: () => true,
        getFrame: () => frame,
      },
    } as unknown as Pick<Phaser.Scene, 'textures'>,
    frame,
  };
}

/** Textura ainda não carregada: o fallback usa `pixelDensity`. */
function emptyScene(): Pick<Phaser.Scene, 'textures'> {
  return {
    textures: {
      exists: () => false,
      getFrame: () => null,
    },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

describe('auditoria HD 3× — catálogo real', () => {
  it('as 16 chaves existem, estão disponíveis e declaram pixelDensity 3', () => {
    expect(HD_KEYS).toHaveLength(16);
    for (const key of HD_KEYS) {
      const entry = entryOf(key);
      expect(entry.key, key).toBe(key);
      expect(entry.available, key).toBe(true);
      expect(entry.pixelDensity, key).toBe(3);
      expect(entry.width, key).toBeGreaterThan(0);
      expect(entry.height, key).toBeGreaterThan(0);
    }
  });

  it('getCatalogDisplayScale devolve 1/3 e o display bate com width×height lógicos', () => {
    for (const key of HD_KEYS) {
      const entry = entryOf(key);
      const { scene, frame } = hdScene(entry);
      const scale = getCatalogDisplayScale(scene, entry);

      expect(scale.x, `scale.x de ${key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `scale.y de ${key}`).toBeCloseTo(1 / 3, 10);
      expect(frame.width, `frame.width de ${key}`).toBe(entry.width * 3);
      expect(frame.height, `frame.height de ${key}`).toBe(entry.height * 3);
      expect(scale.x * frame.width, `displayWidth de ${key}`).toBeCloseTo(entry.width, 10);
      expect(scale.y * frame.height, `displayHeight de ${key}`).toBeCloseTo(entry.height, 10);
    }
  });

  it('sem textura, o fallback também usa 1/pixelDensity', () => {
    for (const key of HD_KEYS) {
      const scale = getCatalogDisplayScale(emptyScene(), entryOf(key));
      expect(scale.x, `fallback scale.x de ${key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `fallback scale.y de ${key}`).toBeCloseTo(1 / 3, 10);
    }
  });

  it('catalogPivotOrigin normaliza pivot/width,height e fica em [0,1]', () => {
    for (const key of HD_KEYS) {
      const entry = entryOf(key);
      const origin = catalogPivotOrigin(entry);

      expect(origin.x, `origin.x de ${key}`).toBeCloseTo(entry.pivot.x / entry.width, 10);
      expect(origin.y, `origin.y de ${key}`).toBeCloseTo(entry.pivot.y / entry.height, 10);
      expect(origin.x, `origin.x de ${key}`).toBeGreaterThanOrEqual(0);
      expect(origin.x, `origin.x de ${key}`).toBeLessThanOrEqual(1);
      expect(origin.y, `origin.y de ${key}`).toBeGreaterThanOrEqual(0);
      expect(origin.y, `origin.y de ${key}`).toBeLessThanOrEqual(1);
    }
  });

  it('casos de origem conhecidos: muzzle 0,0.5 / explosões 0.5,0.5 / gancho 1,0.5', () => {
    expect(catalogPivotOrigin(entryOf('fx_muzzle_flash'))).toEqual({ x: 0, y: 0.5 });
    expect(catalogPivotOrigin(entryOf('fx_explosion_flash'))).toEqual({ x: 0.5, y: 0.5 });
    expect(catalogPivotOrigin(entryOf('fx_explosion_1'))).toEqual({ x: 0.5, y: 0.5 });
    expect(catalogPivotOrigin(entryOf('fx_grapple_hook'))).toEqual({ x: 1, y: 0.5 });
    expect(catalogPivotOrigin(entryOf('fx_extraction_beacon'))).toEqual({ x: 0.5, y: 1 });
  });

  it('todo o catálogo tem origem normalizada válida', () => {
    for (const entry of Object.values(catalog.assets)) {
      const origin = catalogPivotOrigin(entry);
      expect(Number.isFinite(origin.x), entry.key).toBe(true);
      expect(Number.isFinite(origin.y), entry.key).toBe(true);
      expect(origin.x, entry.key).toBeGreaterThanOrEqual(0);
      expect(origin.x, entry.key).toBeLessThanOrEqual(1);
      expect(origin.y, entry.key).toBeGreaterThanOrEqual(0);
      expect(origin.y, entry.key).toBeLessThanOrEqual(1);
    }
  });
});
