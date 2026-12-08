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

describe('esquema canônico dos humanoides', () => {
  it('soma 80 px: cabeça 26, tronco 28 e pernas 26', () => {
    expect(HUMANOID_SCHEME.head).toBe(26);
    expect(HUMANOID_SCHEME.torso).toBe(28);
    expect(HUMANOID_SCHEME.legs).toBe(26);
    expect(sumHumanoidSegments()).toBe(80);
    expect(HUMANOID_TOTAL_HEIGHT).toBe(80);
  });

  it('tem 3,08 cabeças de proporção', () => {
    const heads = humanoidHeadCount();

    expect(heads.toFixed(2).replace('.', ',')).toBe('3,08');
    expect(HUMANOID_TARGET_HEAD_COUNT).toBe(3.08);
    expect(heads).toBeGreaterThan(3.07);
    expect(heads).toBeLessThan(3.09);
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
    expect(canonical.totalHeight).toBe(80);
    expect(canonical.matchesCanonicalHeight).toBe(true);
    expect(canonical.matchesCanonicalHeadCount).toBe(true);

    const deformed = validateHumanoidScheme({ head: 26, torso: 28, legs: 20 });
    expect(deformed.positiveSegments).toBe(true);
    expect(deformed.totalHeight).toBe(74);
    expect(deformed.matchesCanonicalHeight).toBe(false);
    expect(deformed.valid).toBe(false);
  });

  it('usa o mesmo collider do operador (20×78)', () => {
    expect(HUMANOID_COLLIDER.width).toBe(20);
    expect(HUMANOID_COLLIDER.height).toBe(78);
    expect(HUMANOID_COLLIDER.height).toBe(HUMANOID_TOTAL_HEIGHT - 2);
  });

  it('fecha a geometria do rig dentro dos 80 px', () => {
    expect(ENEMY_RIG.hipY).toBe(-26);
    expect(ENEMY_RIG.neckY).toBe(-54);
    expect(ENEMY_RIG.topY).toBe(-80);
    expect(ENEMY_RIG.eyeHeight).toBe(67);
    expect(ENEMY_RIG.torsoWidth).toBe(30);
    expect(ENEMY_RIG.legWidth).toBe(10);
    expect(ENEMY_RIG.legStanceX).toBe(4);
    expect(ENEMY_RIG.shoulderY).toBe(-49);
    expect(ENEMY_RIG.shoulderX).toBe(9);
    expect(ENEMY_RIG.armUpperLength + ENEMY_RIG.armLowerLength).toBe(22);
    expect(ENEMY_RIG.muzzleReach).toBe(42);
  });

  it('lê characterHeight 80 do catálogo', () => {
    expect(readCharacterHeight(catalogJson)).toBe(80);
    expect(readCharacterHeight(catalogJson)).toBe(HUMANOID_TOTAL_HEIGHT);
  });
});
