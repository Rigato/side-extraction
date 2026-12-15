import { describe, expect, it } from 'vitest';
import {
  PLATFORM_THICKNESS_PX,
  PLATFORM_TILE,
  canDropThrough,
  canGrappleAnchor,
  canPassFromBelow,
  collidesVertically,
  isPlatformTile,
  raycastBoundsForTile,
} from '../src/shared/platformMath';
import type { SectorTileKind } from '../src/shared/sector';

const ALL_TILES: readonly SectorTileKind[] = ['floor', 'wall', 'metal', 'fragile', 'vault_door'];

describe('platformMath — bloco plataforma (D1)', () => {
  it('reconhece apenas metal como plataforma', () => {
    expect(PLATFORM_TILE).toBe('metal');
    expect(isPlatformTile('metal')).toBe(true);
    for (const tile of ALL_TILES.filter((item) => item !== 'metal')) {
      expect(isPlatformTile(tile)).toBe(false);
    }
  });

  it('atravessa de baixo para cima apenas em plataformas (vy < 0)', () => {
    expect(canPassFromBelow('metal', -400)).toBe(true);
    expect(canPassFromBelow('metal', 0)).toBe(false);
    expect(canPassFromBelow('metal', 400)).toBe(false);
    for (const tile of ALL_TILES.filter((item) => item !== 'metal')) {
      expect(canPassFromBelow(tile, -400)).toBe(false);
    }
  });

  it('colide descendo e em repouso sobre a plataforma', () => {
    expect(collidesVertically('metal', 300)).toBe(true);
    expect(collidesVertically('metal', 0)).toBe(true);
    expect(collidesVertically('metal', -300)).toBe(false);
    expect(collidesVertically('wall', -300)).toBe(true);
    expect(collidesVertically('fragile', -300)).toBe(true);
  });

  it('S derruba somente em cima de plataforma (sem agachar sobre ela)', () => {
    expect(canDropThrough('metal')).toBe(true);
    for (const tile of ALL_TILES.filter((item) => item !== 'metal')) {
      expect(canDropThrough(tile)).toBe(false);
    }
  });

  it('grapple ancora em qualquer sólido, inclusive na plataforma por baixo', () => {
    for (const tile of ALL_TILES) {
      expect(canGrappleAnchor(tile)).toBe(true);
    }
  });
});

describe('platformMath — espessura real da laje (P4/WP4.5)', () => {
  it('usa 12 px como constante canônica', () => {
    expect(PLATFORM_THICKNESS_PX).toBe(12);
  });

  it('metal vira laje fina alinhada ao TOPO do tile', () => {
    const aabb = raycastBoundsForTile(480, 240, 240, 48, 'metal');
    expect(aabb).toEqual({
      x: 480,
      y: 240,
      width: 240,
      height: 12,
      left: 480,
      right: 720,
      top: 240,
      bottom: 252,
    });
    // Topo inalterado: andar por cima continua em y = 240.
    expect(aabb.top).toBe(240);
    // Face inferior visual: 240 + 12 = 252 (não 288 do AABB cheio).
    expect(aabb.bottom).toBe(240 + PLATFORM_THICKNESS_PX);
  });

  it('mantém a AABB cheia para todos os outros sólidos', () => {
    for (const tile of ALL_TILES.filter((item) => item !== 'metal')) {
      expect(raycastBoundsForTile(0, 100, 48, 48, tile)).toEqual({
        x: 0,
        y: 100,
        width: 48,
        height: 48,
        left: 0,
        right: 48,
        top: 100,
        bottom: 148,
      });
    }
  });

  it('nunca excede a altura real do sólido', () => {
    expect(raycastBoundsForTile(0, 0, 48, 6, 'metal').height).toBe(6);
  });
});
