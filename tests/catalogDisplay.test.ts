import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../src/game/assets/catalogDisplay';
import type { AssetEntry } from '../src/shared/assets';

function entry(overrides: Partial<AssetEntry> = {}): AssetEntry {
  return {
    key: 'char_operator_body',
    category: 'characters',
    path: 'assets/characters/operator/body.png',
    width: 36,
    height: 44,
    pivot: { x: 18, y: 44 },
    sockets: {},
    fallback: { shape: 'capsule', color: '#7b856b' },
    tags: ['player', 'rig:body'],
    available: true,
    ...overrides,
  };
}

function fakeScene(frame: { width: number; height: number } | null) {
  return {
    textures: {
      exists: (): boolean => frame !== null,
      getFrame: (): { width: number; height: number } | null => frame,
    },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

describe('getCatalogDisplayScale — sprites HD', () => {
  it('PNG HD 3× (108×132) escala para 36×44 lógicos', () => {
    const scale = getCatalogDisplayScale(fakeScene({ width: 108, height: 132 }), entry());

    expect(scale.x).toBeCloseTo(1 / 3, 10);
    expect(scale.y).toBeCloseTo(1 / 3, 10);
  });

  it('PNG 1× (36×44) mantém escala 1', () => {
    const scale = getCatalogDisplayScale(fakeScene({ width: 36, height: 44 }), entry());

    expect(scale).toEqual({ x: 1, y: 1 });
  });

  it('fallback sem textura usa pixelDensity', () => {
    const scale = getCatalogDisplayScale(
      fakeScene(null),
      entry({ pixelDensity: 3 }),
    );

    expect(scale.x).toBeCloseTo(1 / 3, 10);
    expect(scale.y).toBeCloseTo(1 / 3, 10);
  });

  it('sem textura e sem pixelDensity assume 1×', () => {
    const scale = getCatalogDisplayScale(fakeScene(null), entry());

    expect(scale).toEqual({ x: 1, y: 1 });
  });

  it('frame degenerado cai no pixelDensity', () => {
    const scale = getCatalogDisplayScale(
      fakeScene({ width: 0, height: 0 }),
      entry({ pixelDensity: 2 }),
    );

    expect(scale).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('catalogPivotOrigin — origem a partir do pivot lógico', () => {
  it('normaliza pivot/width e pivot/height', () => {
    expect(catalogPivotOrigin(entry())).toEqual({ x: 0.5, y: 1 });
    expect(
      catalogPivotOrigin(entry({ width: 16, height: 12, pivot: { x: 0, y: 6 } })),
    ).toEqual({ x: 0, y: 0.5 });
    expect(
      catalogPivotOrigin(entry({ width: 10, height: 10, pivot: { x: 10, y: 5 } })),
    ).toEqual({ x: 1, y: 0.5 });
  });

  it('limita a [0,1] e usa 0.5 em dimensões degeneradas', () => {
    expect(
      catalogPivotOrigin(entry({ width: 10, height: 10, pivot: { x: -2, y: 99 } })),
    ).toEqual({ x: 0, y: 1 });
    expect(
      catalogPivotOrigin(entry({ width: 0, height: 0, pivot: { x: 1, y: 1 } })),
    ).toEqual({ x: 0.5, y: 0.5 });
  });
});
