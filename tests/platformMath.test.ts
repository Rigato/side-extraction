import { describe, expect, it } from 'vitest';
import {
  PLATFORM_TILE,
  canDropThrough,
  canGrappleAnchor,
  canPassFromBelow,
  collidesVertically,
  isPlatformTile,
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
