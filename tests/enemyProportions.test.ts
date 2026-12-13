import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ENEMY_RIG,
  HUMANOID_COLLIDER,
  HUMANOID_SCHEME,
  HUMANOID_TARGET_HEAD_COUNT,
  HUMANOID_TOTAL_HEIGHT,
  humanoidHeadCount,
  sumHumanoidSegments,
  validateHumanoidScheme,
} from '../src/game/entities/enemies/enemyProportions';

const catalogJson: unknown = JSON.parse(
  readFileSync(
    new URL('../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
);

/** Lê `grid.characterHeight` do catálogo sem assumir a forma do JSON. */
function readCharacterHeight(json: unknown): number {
  if (typeof json !== 'object' || json === null || !('grid' in json)) {
    throw new Error('Catálogo sem `grid`.');
  }

  const grid = (json as { readonly grid?: unknown }).grid;
  if (
    typeof grid !== 'object' ||
    grid === null ||
    !('characterHeight' in grid)
  ) {
    throw new Error('Catálogo sem `grid.characterHeight`.');
  }

  const height = (grid as { readonly characterHeight?: unknown }).characterHeight;
  if (typeof height !== 'number') {
    throw new Error('`grid.characterHeight` não é numérico.');
  }

  return height;
}

describe('esquema canônico Chibi 1.6H', () => {
  it('soma 52 px: cabeça 32, tronco 12 e botas/folga 8', () => {
    expect(HUMANOID_SCHEME.head).toBe(32);
    expect(HUMANOID_SCHEME.torso).toBe(12);
    expect(HUMANOID_SCHEME.legs).toBe(8);
    expect(sumHumanoidSegments()).toBe(52);
    expect(HUMANOID_TOTAL_HEIGHT).toBe(52);
  });

  it('tem 1,625 cabeças de proporção', () => {
    const heads = humanoidHeadCount();

    expect(heads.toFixed(3).replace('.', ',')).toBe('1,625');
    expect(HUMANOID_TARGET_HEAD_COUNT).toBe(1.625);
    expect(heads).toBeGreaterThan(1.6);
    expect(heads).toBeLessThan(1.65);
  });

  it('mantém todos os segmentos positivos', () => {
    for (const segment of Object.values(HUMANOID_SCHEME)) {
      expect(segment).toBeGreaterThan(0);
    }

    expect(validateHumanoidScheme().positiveSegments).toBe(true);
  });

  it('valida o esquema canônico e rejeita um esquema deformado', () => {
    const canonical = validateHumanoidScheme();

    expect(canonical.valid).toBe(true);
    expect(canonical.totalHeight).toBe(52);
    expect(canonical.matchesCanonicalHeight).toBe(true);
    expect(canonical.matchesCanonicalHeadCount).toBe(true);

    const deformed = validateHumanoidScheme({ head: 32, torso: 12, legs: 4 });
    expect(deformed.positiveSegments).toBe(true);
    expect(deformed.totalHeight).toBe(48);
    expect(deformed.matchesCanonicalHeight).toBe(false);
    expect(deformed.valid).toBe(false);
  });

  it('usa o mesmo collider do operador (24×50)', () => {
    expect(HUMANOID_COLLIDER.width).toBe(24);
    expect(HUMANOID_COLLIDER.height).toBe(50);
    expect(HUMANOID_COLLIDER.height).toBe(HUMANOID_TOTAL_HEIGHT - 2);
  });

  it('fecha a geometria do rig dentro dos 52 px', () => {
    expect(ENEMY_RIG.topY).toBe(-52);
    expect(ENEMY_RIG.bodyBaseY).toBe(-8);
    expect(ENEMY_RIG.eyeHeight).toBe(34);
    expect(ENEMY_RIG.bodyWidth).toBe(36);
    expect(ENEMY_RIG.bodyHeight).toBe(44);
    expect(ENEMY_RIG.footWidth).toBe(14);
    expect(ENEMY_RIG.footHeight).toBe(10);
    expect(ENEMY_RIG.footStanceX).toBe(5);
    expect(ENEMY_RIG.weaponAnchorX).toBe(7);
    expect(ENEMY_RIG.weaponAnchorY).toBe(-10);
    expect(ENEMY_RIG.muzzleReach).toBe(36);
  });

  it('lê characterHeight 52 do catálogo', () => {
    expect(readCharacterHeight(catalogJson)).toBe(52);
    expect(readCharacterHeight(catalogJson)).toBe(HUMANOID_TOTAL_HEIGHT);
  });
});
