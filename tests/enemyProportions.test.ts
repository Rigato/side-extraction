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
import {
  ENEMY_FALLBACK_PROFILES,
  ENEMY_VISUAL_SPECS,
  enemyVisualSpecFor,
  mutantCatalogDisplayScale,
} from '../src/game/entities/enemies/enemyRigSpec';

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

describe('WP2.2 — rigs, sprites mutantes e fallback dos novos inimigos', () => {
  const assets =
    (catalogJson as { readonly assets: Record<string, Record<string, unknown>> })
      .assets;

  it('define escalas heavy ~1.10× e boss ~1.45× com 4 peças + arma', () => {
    const heavySpec = ENEMY_VISUAL_SPECS.heavy;
    const researcherSpec = ENEMY_VISUAL_SPECS.researcher;
    const bossSpec = ENEMY_VISUAL_SPECS.boss_warden;
    expect(heavySpec.kind).toBe('rig');
    expect(researcherSpec.kind).toBe('rig');
    expect(bossSpec.kind).toBe('rig');
    if (
      heavySpec.kind !== 'rig' ||
      researcherSpec.kind !== 'rig' ||
      bossSpec.kind !== 'rig'
    ) {
      throw new Error('Esperado rig modular para heavy/researcher/boss.');
    }
    expect(heavySpec.scale).toBeCloseTo(1.1, 6);
    expect(bossSpec.scale).toBeCloseTo(1.45, 6);
    expect(researcherSpec.scale).toBe(1);
    for (const spec of [heavySpec, researcherSpec, bossSpec]) {
      for (const key of [spec.body, spec.backpack, spec.foot, spec.hand, spec.weapon]) {
        expect(assets[key], `asset ausente: ${key}`).toBeDefined();
        expect(assets[key]?.available, key).toBe(true);
      }
    }
    expect(assets[heavySpec.body]).toMatchObject({ width: 36, height: 44 });
    expect(assets[bossSpec.body]).toMatchObject({ width: 52, height: 64 });
    expect(assets[bossSpec.backpack]).toMatchObject({ width: 28, height: 34 });
    expect(assets[bossSpec.foot]).toMatchObject({ width: 20, height: 14 });
    expect(assets[bossSpec.hand]).toMatchObject({ width: 14, height: 14 });
  });

  it('mutantes usam 2 frames idle/move, origem base-centro e escala de catálogo 1/3', () => {
    for (const id of ['mutant_stalker', 'mutant_brute'] as const) {
      const spec = enemyVisualSpecFor(id);
      expect(spec.kind).toBe('mutant');
      if (spec.kind !== 'mutant') {
        continue;
      }
      expect(spec.originX).toBe(0.5);
      expect(spec.originY).toBe(1);
      expect(spec.pixelDensity).toBe(3);
      for (const key of [spec.idle, spec.move]) {
        const entry = assets[key];
        expect(entry, `frame ausente: ${key}`).toBeDefined();
        expect(entry?.available, key).toBe(true);
        expect(entry?.pixelDensity, key).toBe(3);
        const pivot = entry?.pivot as { x: number; y: number };
        expect(pivot.x).toBe((entry?.width as number) / 2);
        expect(pivot.y).toBe(entry?.height);
        expect(pivot.x / (entry?.width as number)).toBeCloseTo(0.5, 6);
        expect(pivot.y / (entry?.height as number)).toBeCloseTo(1, 6);
      }
    }
    expect(assets.enemy_mutant_stalker_idle).toMatchObject({ width: 36, height: 28 });
    expect(assets.enemy_mutant_brute_move).toMatchObject({ width: 44, height: 48 });
    expect(mutantCatalogDisplayScale(3)).toBeCloseTo(1 / 3, 10);
    expect(mutantCatalogDisplayScale(1)).toBe(1);
  });

  it('tem fallback geométrico proporcional para todos os arquétipos', () => {
    for (const id of Object.keys(ENEMY_VISUAL_SPECS)) {
      const profile =
        ENEMY_FALLBACK_PROFILES[id as keyof typeof ENEMY_FALLBACK_PROFILES];
      expect(profile, id).toBeDefined();
      expect(profile.width, id).toBeGreaterThan(0);
      expect(profile.height, id).toBeGreaterThan(0);
      expect(profile.color, id).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(ENEMY_FALLBACK_PROFILES.boss_warden).toMatchObject({
      width: 52,
      height: 64,
    });
    expect(ENEMY_FALLBACK_PROFILES.mutant_stalker).toMatchObject({
      width: 36,
      height: 28,
    });
  });
});
