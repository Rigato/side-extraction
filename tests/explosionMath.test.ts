import { describe, expect, it } from 'vitest';
import {
  circleIntersectsRect,
  destructibleSolidsInExplosion,
  entitiesHitByExplosion,
  explosionDamageAt,
  GRENADE_EXPLOSION,
  GRENADE_ITEM_ID,
  isDestructibleTile,
  radialDamage,
  type ExplosionSolid,
  type ExplosionTarget,
} from '../src/shared/explosionMath';
import { GRENADE_DEF } from '../src/shared/weapons';

const CENTER = { x: 0, y: 0 };

function solid(
  x: number,
  y: number,
  width: number,
  height: number,
  tile: ExplosionSolid['tile'],
  id?: string,
): ExplosionSolid {
  return { x, y, width, height, tile, ...(id ? { id } : {}) };
}

describe('explosionMath — contrato da granada', () => {
  it('reusa GRENADE_DEF sem repetir números de balanceamento', () => {
    expect(GRENADE_EXPLOSION).toEqual({
      damage: GRENADE_DEF.damage,
      radiusPx: GRENADE_DEF.radiusPx,
    });
    expect(GRENADE_EXPLOSION.damage).toBe(60);
    expect(GRENADE_EXPLOSION.radiusPx).toBe(160);
    expect(GRENADE_ITEM_ID).toBe('item_grenade');
  });

  it('destrói apenas tiles fragile (D4)', () => {
    expect(isDestructibleTile('fragile')).toBe(true);
    for (const tile of ['metal', 'wall', 'floor', 'vault_door'] as const) {
      expect(isDestructibleTile(tile)).toBe(false);
    }
  });
});

describe('explosionMath — queda radial', () => {
  it('dá dano máximo no centro e zero no raio e além dele', () => {
    expect(radialDamage(0)).toBe(60);
    expect(radialDamage(80)).toBe(30);
    expect(radialDamage(160)).toBe(0);
    expect(radialDamage(200)).toBe(0);
  });

  it('decresce monotonicamente dentro do raio', () => {
    const samples = [0, 20, 40, 80, 120, 159].map((distance) => radialDamage(distance));
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index] as number).toBeLessThan(samples[index - 1] as number);
    }
  });

  it('trata distância negativa como centro e não finita como zero', () => {
    expect(radialDamage(-10)).toBe(60);
    expect(radialDamage(Number.NaN)).toBe(0);
    expect(radialDamage(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('aceita uma especificação customizada', () => {
    expect(radialDamage(50, { damage: 100, radiusPx: 100 })).toBe(50);
    expect(explosionDamageAt(CENTER, { x: 0, y: 50 }, { damage: 100, radiusPx: 100 })).toBe(50);
  });

  it('calcula o dano pela distância euclidiana até o alvo', () => {
    expect(explosionDamageAt(CENTER, CENTER)).toBe(60);
    expect(explosionDamageAt(CENTER, { x: 80, y: 0 })).toBe(30);
    expect(explosionDamageAt(CENTER, { x: 160, y: 0 })).toBe(0);
    expect(explosionDamageAt(CENTER, { x: 120, y: 160 })).toBe(0);
  });
});

describe('explosionMath — círculo × retângulo', () => {
  it('detecta interseção por proximidade, inclusive na borda', () => {
    const rect = { x: 100, y: -10, width: 20, height: 20 };
    expect(circleIntersectsRect(CENTER, 100, rect)).toBe(true);
    expect(circleIntersectsRect(CENTER, 99, rect)).toBe(false);
    expect(circleIntersectsRect({ x: 110, y: 0 }, 0, rect)).toBe(true);
  });

  it('cobre círculo dentro do retângulo e retângulo dentro do círculo', () => {
    expect(circleIntersectsRect({ x: 50, y: 50 }, 5, { x: 0, y: 0, width: 200, height: 200 })).toBe(
      true,
    );
    expect(circleIntersectsRect({ x: 50, y: 50 }, 200, { x: 0, y: 0, width: 20, height: 20 })).toBe(
      true,
    );
  });

  it('rejeita raio negativo ou não finito', () => {
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    expect(circleIntersectsRect(CENTER, -1, rect)).toBe(false);
    expect(circleIntersectsRect(CENTER, Number.NaN, rect)).toBe(false);
  });
});

describe('explosionMath — destruição e alvos', () => {
  it('seleciona só frágeis atingidos, na ordem recebida e sem mutar', () => {
    const solids: ExplosionSolid[] = [
      solid(-20, -10, 20, 20, 'fragile', 'a'),
      solid(300, -10, 20, 20, 'fragile', 'longe'),
      solid(20, -10, 20, 20, 'wall', 'parede'),
      solid(40, -10, 20, 20, 'metal', 'plataforma'),
      solid(60, -10, 20, 20, 'fragile', 'b'),
    ];
    const snapshot = JSON.stringify(solids);

    const destroyed = destructibleSolidsInExplosion(CENTER, solids);
    expect(destroyed.map((item) => item.id)).toEqual(['a', 'b']);
    expect(JSON.stringify(solids)).toBe(snapshot);
  });

  it('respeita especificação de raio customizada', () => {
    const solids = [solid(200, -5, 10, 10, 'fragile')];
    expect(destructibleSolidsInExplosion(CENTER, solids)).toEqual([]);
    expect(
      destructibleSolidsInExplosion(CENTER, solids, { damage: 60, radiusPx: 250 }),
    ).toEqual(solids);
  });

  it('aplica dano radial e omite alvos fora do raio', () => {
    const targets: ExplosionTarget[] = [
      { id: 'perto', x: 80, y: 0 },
      { id: 'borda', x: 160, y: 0 },
      { id: 'longe', x: 200, y: 0 },
      { id: 'meio', x: 0, y: 40 },
    ];

    expect(entitiesHitByExplosion(CENTER, targets)).toEqual([
      { id: 'perto', damage: 30 },
      { id: 'meio', damage: 45 },
    ]);
  });

  it('devolve lista vazia para entradas vazias', () => {
    expect(destructibleSolidsInExplosion(CENTER, [])).toEqual([]);
    expect(entitiesHitByExplosion(CENTER, [])).toEqual([]);
  });
});
