import { describe, expect, it } from 'vitest';
import {
  angleDeltaDeg,
  applyArmorReduction,
  applyGasResistance,
  canDamage,
  clampReduction,
  combineDamageReduction,
  MAX_PLAYER_DAMAGE_REDUCTION,
  coneContains,
  ENEMY_ARCHETYPES,
  FACTION_RELATIONS,
  getEnemyArchetype,
  getRelation,
  hasLineOfSight,
  normalizeAngleDeg,
  segmentIntersectsRect,
  type FactionId,
  type Relation,
} from '../src/shared/combat';

const FACTIONS: readonly FactionId[] = ['player', 'scavenger', 'corporate', 'mutant'];

const EXPECTED_RELATIONS: Readonly<Record<FactionId, Readonly<Record<FactionId, Relation>>>> = {
  player: { player: 'friendly', scavenger: 'hostile', corporate: 'hostile', mutant: 'hostile' },
  scavenger: { player: 'hostile', scavenger: 'friendly', corporate: 'hostile', mutant: 'hostile' },
  corporate: { player: 'hostile', scavenger: 'hostile', corporate: 'friendly', mutant: 'hostile' },
  mutant: { player: 'hostile', scavenger: 'hostile', corporate: 'hostile', mutant: 'friendly' },
};

describe('relações de facção', () => {
  it('cobre a matriz 4×4 completa', () => {
    for (const source of FACTIONS) {
      for (const target of FACTIONS) {
        const label = `${source} -> ${target}`;
        expect(getRelation(source, target), label).toBe(EXPECTED_RELATIONS[source][target]);
        expect(FACTION_RELATIONS[source][target], label).toBe(EXPECTED_RELATIONS[source][target]);
      }
    }
  });

  it('mesma facção é amigável e as demais são hostis', () => {
    for (const faction of FACTIONS) {
      expect(getRelation(faction, faction)).toBe('friendly');
      expect(canDamage(faction, faction)).toBe(false);
    }

    expect(getRelation('player', 'scavenger')).toBe('hostile');
    expect(getRelation('player', 'corporate')).toBe('hostile');
    expect(getRelation('scavenger', 'corporate')).toBe('hostile');
    expect(getRelation('corporate', 'scavenger')).toBe('hostile');
    for (const faction of ['player', 'scavenger', 'corporate'] as const) {
      expect(getRelation(faction, 'mutant')).toBe('hostile');
      expect(getRelation('mutant', faction)).toBe('hostile');
    }
    expect(getRelation('mutant', 'mutant')).toBe('friendly');
  });

  it('canDamage só permite dano entre facções hostis', () => {
    for (const source of FACTIONS) {
      for (const target of FACTIONS) {
        const expected = EXPECTED_RELATIONS[source][target] === 'hostile';
        expect(canDamage(source, target), `${source} -> ${target}`).toBe(expected);
      }
    }
  });
});

describe('ENEMY_ARCHETYPES', () => {
  it('traz os stats exatos do sucateiro', () => {
    expect(ENEMY_ARCHETYPES.scavenger).toEqual({
      id: 'scavenger',
      name: 'Sucateiro',
      faction: 'scavenger',
      hp: 60,
      speed: 70,
      sightRange: 420,
      sightConeDeg: 140,
      fireRange: 360,
      damage: 5,
      pellets: 4,
      rpm: 120,
      burst: 1,
      spreadDeg: 10,
      projectileSpeed: 900,
      lootTableId: 'scavenger_loot',
    });
  });

  it('traz os stats exatos do soldado corporativo', () => {
    expect(ENEMY_ARCHETYPES.corporate).toEqual({
      id: 'corporate',
      name: 'Soldado Corporativo',
      faction: 'corporate',
      hp: 98,
      speed: 95,
      sightRange: 560,
      sightConeDeg: 120,
      fireRange: 480,
      damage: 10,
      rpm: 500,
      burst: 3,
      spreadDeg: 2.5,
      projectileSpeed: 1100,
      lootTableId: 'corporate_loot',
    });
  });

  it('getEnemyArchetype resolve ids conhecidos e rejeita desconhecidos', () => {
    expect(getEnemyArchetype('scavenger')).toBe(ENEMY_ARCHETYPES.scavenger);
    expect(getEnemyArchetype('corporate')).toBe(ENEMY_ARCHETYPES.corporate);
    for (const id of [
      'heavy',
      'researcher',
      'mutant_stalker',
      'mutant_brute',
      'boss_warden',
    ] as const) {
      expect(getEnemyArchetype(id), id).toBe(ENEMY_ARCHETYPES[id]);
    }
    expect(getEnemyArchetype('player')).toBeNull();
    expect(getEnemyArchetype('')).toBeNull();
  });

  it('documenta os stats P2.2 e as regras de facção/armadura/melee', () => {
    expect(ENEMY_ARCHETYPES.heavy).toMatchObject({
      faction: 'corporate',
      hp: 190,
      damageReduction: 0.35,
      lootTableId: 'heavy_loot',
    });
    expect(ENEMY_ARCHETYPES.researcher).toMatchObject({
      faction: 'corporate',
      behavior: 'evasive',
      lootTableId: 'researcher_loot',
    });
    expect(ENEMY_ARCHETYPES.mutant_stalker).toMatchObject({
      faction: 'mutant',
      behavior: 'melee',
      reactToLight: true,
      lootTableId: 'mutant_stalker_loot',
    });
    expect(ENEMY_ARCHETYPES.mutant_brute.melee).toMatchObject({
      damage: 18,
      knockbackPx: 340,
      chargeSpeedFactor: 2,
    });
    expect(ENEMY_ARCHETYPES.boss_warden.boss).toMatchObject({
      telegraphMs: 950,
      enragedTelegraphMs: 650,
      enrageThreshold: 0.5,
      explosionRadiusPx: 120,
    });
  });
});

describe('coneContains', () => {
  const origin = { x: 100, y: 100 };

  function atAngle(deg: number, distance = 100): { x: number; y: number } {
    const radians = (deg * Math.PI) / 180;
    return {
      x: origin.x + Math.cos(radians) * distance,
      y: origin.y + Math.sin(radians) * distance,
    };
  }

  it('aceita alvo na frente e rejeita atrás', () => {
    expect(coneContains(origin, 0, 90, atAngle(0))).toBe(true);
    expect(coneContains(origin, 0, 90, atAngle(40))).toBe(true);
    expect(coneContains(origin, 0, 90, atAngle(-40))).toBe(true);
    expect(coneContains(origin, 0, 90, atAngle(91))).toBe(false);
    expect(coneContains(origin, 0, 90, atAngle(180))).toBe(false);
  });

  it('é inclusivo nas bordas exatas do cone', () => {
    expect(coneContains(origin, 0, 90, atAngle(45))).toBe(true);
    expect(coneContains(origin, 0, 90, atAngle(-45))).toBe(true);
    expect(coneContains(origin, 0, 90, atAngle(45.001))).toBe(false);

    expect(coneContains(origin, 0, 140, atAngle(70))).toBe(true);
    expect(coneContains(origin, 0, 140, atAngle(-70))).toBe(true);
    expect(coneContains(origin, 0, 140, atAngle(70.001))).toBe(false);
  });

  it('normaliza ângulos na fronteira de 360°', () => {
    expect(coneContains(origin, 350, 20, atAngle(0))).toBe(true);
    expect(coneContains(origin, -10, 20, atAngle(0))).toBe(true);
    expect(coneContains(origin, 350, 20, atAngle(45))).toBe(false);
    expect(coneContains(origin, 0, 40, atAngle(355))).toBe(true);
    expect(coneContains(origin, 0, 40, atAngle(-5))).toBe(true);
  });

  it('trata cone total de 360° e alvo coincidente com a origem', () => {
    expect(coneContains(origin, 123, 360, atAngle(0))).toBe(true);
    expect(coneContains(origin, 123, 360, atAngle(180))).toBe(true);
    expect(coneContains(origin, 0, 90, { x: origin.x, y: origin.y })).toBe(true);
  });

  it('rejeita cone negativo ou ângulo não finito', () => {
    expect(coneContains(origin, 0, -10, atAngle(0))).toBe(false);
    expect(coneContains(origin, Number.NaN, 90, atAngle(0))).toBe(false);
    expect(coneContains(origin, 0, Number.POSITIVE_INFINITY, atAngle(0))).toBe(false);
  });
});

describe('normalizeAngleDeg / angleDeltaDeg', () => {
  it('normaliza para [0, 360)', () => {
    expect(normalizeAngleDeg(0)).toBe(0);
    expect(normalizeAngleDeg(360)).toBe(0);
    expect(normalizeAngleDeg(-90)).toBe(270);
    expect(normalizeAngleDeg(450)).toBe(90);
    expect(normalizeAngleDeg(-450)).toBe(270);
    expect(normalizeAngleDeg(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('devolve a menor diferença assinada', () => {
    expect(angleDeltaDeg(350, 10)).toBe(-20);
    expect(angleDeltaDeg(10, 350)).toBe(20);
    expect(Math.abs(angleDeltaDeg(0, 180))).toBe(180);
    expect(angleDeltaDeg(45, 45)).toBe(0);
  });
});

describe('hasLineOfSight', () => {
  const wall = { x: 40, y: 0, width: 20, height: 100 };

  it('é livre sem sólidos e quando o sólido está fora do caminho', () => {
    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 100, y: 50 }, [])).toBe(true);
    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 100, y: 50 }, [wall])).toBe(false);
    expect(hasLineOfSight({ x: 0, y: 150 }, { x: 100, y: 150 }, [wall])).toBe(true);
    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 30, y: 50 }, [wall])).toBe(true);
    expect(
      hasLineOfSight(
        { x: 0, y: 50 },
        { x: 100, y: 50 },
        [{ x: 200, y: 0, width: 20, height: 100 }],
      ),
    ).toBe(true);
  });

  it('bloqueia por viga fina de 16 px, inclusive na diagonal', () => {
    const thinBeam = { x: 48, y: 0, width: 16, height: 200 };

    expect(hasLineOfSight({ x: 0, y: 100 }, { x: 128, y: 100 }, [thinBeam])).toBe(false);
    expect(hasLineOfSight({ x: 0, y: 0 }, { x: 128, y: 200 }, [thinBeam])).toBe(false);
    expect(hasLineOfSight({ x: 0, y: 210 }, { x: 128, y: 210 }, [thinBeam])).toBe(true);
  });

  it('considera a ponta final dentro do sólido como bloqueada', () => {
    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 50, y: 50 }, [wall])).toBe(false);
  });

  it('trata segmento de comprimento zero', () => {
    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 0, y: 50 }, [wall])).toBe(true);
    expect(hasLineOfSight({ x: 50, y: 50 }, { x: 50, y: 50 }, [wall])).toBe(false);
  });

  it('usa o primeiro sólido bloqueante entre vários', () => {
    const solids = [
      { x: 200, y: 0, width: 20, height: 100 },
      { x: 60, y: 0, width: 20, height: 100 },
      { x: 120, y: 0, width: 20, height: 100 },
    ];

    expect(hasLineOfSight({ x: 0, y: 50 }, { x: 100, y: 50 }, solids)).toBe(false);
    expect(hasLineOfSight({ x: 0, y: 120 }, { x: 300, y: 120 }, solids)).toBe(true);
  });
});

describe('applyArmorReduction (v0.3.2)', () => {
  it('reduz o dano pela fração do EquipmentDef', () => {
    expect(applyArmorReduction(100, 0.25)).toBe(75);
    expect(applyArmorReduction(10, 0.25)).toBe(7.5);
    expect(applyArmorReduction(10, 0)).toBe(10);
  });

  it('faz clamp em 0 e tolera reduções fora de [0, 1]', () => {
    expect(applyArmorReduction(10, 1)).toBe(0);
    expect(applyArmorReduction(10, 2)).toBe(0);
    expect(applyArmorReduction(0, 0.25)).toBe(0);
    expect(applyArmorReduction(10, -0.5)).toBe(15);
  });
});

describe('segmentIntersectsRect', () => {
  const rect = { x: 10, y: 10, width: 20, height: 20 };

  it('detecta travessia, interior e toque de canto', () => {
    expect(segmentIntersectsRect({ x: 0, y: 20 }, { x: 40, y: 20 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 20, y: 20 }, { x: 25, y: 25 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 5, y: 5 }, rect)).toBe(false);
    expect(segmentIntersectsRect({ x: 0, y: 0 }, { x: 10, y: 10 }, rect)).toBe(true);
  });

  it('detecta travessia vertical e horizontal', () => {
    expect(segmentIntersectsRect({ x: 20, y: 0 }, { x: 20, y: 40 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 20 }, { x: 40, y: 20 }, rect)).toBe(true);
    expect(segmentIntersectsRect({ x: 0, y: 5 }, { x: 40, y: 5 }, rect)).toBe(false);
  });
});


describe('redução combinada armadura + capacete (P2.1)', () => {
  it('soma reduções e aplica clamp no teto de 0,65', () => {
    expect(MAX_PLAYER_DAMAGE_REDUCTION).toBe(0.65);
    expect(combineDamageReduction(0.35, 0.08)).toBeCloseTo(0.43, 10);
    expect(combineDamageReduction(0.5, 0.08)).toBeCloseTo(0.58, 10);
    expect(combineDamageReduction(0.55, 0.4)).toBe(0.65);
    expect(combineDamageReduction(0.8, 0.2)).toBe(0.65);
    expect(combineDamageReduction(-0.2, 0.1)).toBeCloseTo(0.1, 10);
    expect(combineDamageReduction(Number.NaN, 0.1)).toBeCloseTo(0.1, 10);
  });

  it('aplica a fração uma vez com penetração linear', () => {
    const combined = combineDamageReduction(0.35, 0.08);
    const penetrated = combined * (1 - 0.5);
    expect(applyArmorReduction(20, penetrated)).toBeCloseTo(15.7, 10);
    expect(clampReduction(2)).toBe(1);
    expect(clampReduction(-1)).toBe(0);
  });

  it('resistência a gás reduz dano sem ficar negativo', () => {
    expect(applyGasResistance(20, 0.85)).toBeCloseTo(3, 10);
    expect(applyGasResistance(20, 0)).toBe(20);
    expect(applyGasResistance(20, 1)).toBe(0);
    expect(applyGasResistance(20, 5)).toBe(0);
  });
});
