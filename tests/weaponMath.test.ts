import { describe, expect, it } from 'vitest';
import type { RectLike } from '../src/shared/combat';
import { mulberry32 } from '../src/shared/rng';
import {
  NEUTRAL_SKILL_MODIFIERS,
  skillModifiers,
} from '../src/shared/skills';
import type {
  EffectiveWeaponStats,
  SweepTarget,
  WeaponDef,
  WeaponRuntimeState,
} from '../src/shared/weapons';
import { MOD_DEFS, WEAPON_DEFS } from '../src/shared/weapons';
import {
  RECOIL_LATERAL_SAFE_MAX_DEG,
  RECOIL_SAFE_MAX_DEG,
  RETICLE_DISTANCE_MAX_PX,
  RETICLE_DISTANCE_MIN_PX,
  RETICLE_GAP_MAX_DEG,
  RETICLE_GAP_MIN_DEG,
  SHAKE_MAX_INTENSITY,
  applyShotRecoil,
  applyShotSpread,
  canFire,
  effectiveWeaponStats,
  finishReload,
  pelletAngles,
  recoilAimOffsetDeg,
  registerShot,
  reticleDistancePx,
  reticleGapDeg,
  reticleGapPx,
  shakeDurationMs,
  shakeIntensity,
  startReload,
  sweepProjectile,
  updateRecoil,
  updateSpread,
} from '../src/shared/weaponMath';

const BASE_WEAPON: WeaponDef = {
  id: 'weapon_test',
  ammoType: '9mm',
  fireMode: 'auto',
  allowedModSlots: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
  damage: 10,
  pellets: 1,
  rpm: 600,
  magazineSize: 10,
  reloadMs: 1000,
  projectileSpeed: 1000,
  spreadBaseDeg: 2,
  spreadPerShotDeg: 1,
  spreadMaxDeg: 6,
  spreadRecoveryDegPerSec: 2,
  recoilKickDeg: 2,
  recoilLateralDeg: 1,
  recoilRecoveryDegPerSec: 4,
  recoilLateralRecoveryDegPerSec: 3,
  noiseRadius: 100,
  ttlMs: 1000,
};

const ZERO_RECOIL = { verticalDeg: 0, lateralDeg: 0 };
const HALF_ROLL = (): number => 0.5;

const BASE_STATS = effectiveWeaponStats(BASE_WEAPON, {});

function makeRuntime(
  overrides: Partial<WeaponRuntimeState> = {},
): WeaponRuntimeState {
  return {
    instanceId: 'weapon-test-1',
    ammoInMagazine: BASE_STATS.magazineSize,
    reloadingUntil: 0,
    nextShotAt: 0,
    spreadDeg: BASE_STATS.spreadBaseDeg,
    recoil: { ...ZERO_RECOIL },
    ...overrides,
  };
}

const BEAM_16: RectLike = { x: 500, y: -100, width: 16, height: 200 };

function makeTarget(
  id: string,
  x: number,
  y: number,
  width = 40,
  height = 40,
): SweepTarget {
  return { id, x, y, width, height };
}

describe('effectiveWeaponStats', () => {
  it('sem mods devolve os atributos base sem arredondar valores', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const stats = effectiveWeaponStats(pistol, {});

    const numericKeys = [
      'damage',
      'pellets',
      'rpm',
      'magazineSize',
      'reloadMs',
      'projectileSpeed',
      'spreadBaseDeg',
      'spreadPerShotDeg',
      'spreadMaxDeg',
      'spreadRecoveryDegPerSec',
      'recoilKickDeg',
      'recoilLateralDeg',
      'recoilRecoveryDegPerSec',
      'recoilLateralRecoveryDegPerSec',
      'noiseRadius',
      'ttlMs',
    ] as const;

    for (const key of numericKeys) {
      expect(stats[key]).toBe(pistol[key]);
    }
  });

  it('ignora slots vazios', () => {
    const stats = effectiveWeaponStats(BASE_WEAPON, {
      muzzle: undefined,
      optic: undefined,
      underbarrel: undefined,
      magazine: undefined,
    });

    expect(stats.damage).toBe(BASE_WEAPON.damage);
    expect(stats.spreadBaseDeg).toBe(BASE_WEAPON.spreadBaseDeg);
  });

  it('aplica o produto de dispersão e recuo de vários mods', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const stats = effectiveWeaponStats(pistol, {
      muzzle: MOD_DEFS.mod_compensator,
      optic: MOD_DEFS.mod_optic,
      underbarrel: MOD_DEFS.mod_foregrip,
      magazine: MOD_DEFS.mod_extended_mag,
    });

    expect(stats.spreadBaseDeg).toBeCloseTo(1.2 * 0.8 * 0.85, 10);
    expect(stats.spreadPerShotDeg).toBeCloseTo(1 * 0.8 * 0.85, 10);
    expect(stats.spreadMaxDeg).toBeCloseTo(6 * 0.8 * 0.85, 10);
    expect(stats.recoilKickDeg).toBeCloseTo(
      pistol.recoilKickDeg * 0.9 * 0.75,
      10,
    );
    expect(stats.recoilLateralDeg).toBeCloseTo(
      pistol.recoilLateralDeg * 0.9 * 0.75,
      10,
    );

    // As recuperações não são penalizadas pelo multiplicador de recuo: o mod
    // reduz a amplitude do coice, não a velocidade com que a mira volta.
    expect(stats.recoilRecoveryDegPerSec).toBe(pistol.recoilRecoveryDegPerSec);
    expect(stats.recoilLateralRecoveryDegPerSec).toBe(
      pistol.recoilLateralRecoveryDegPerSec,
    );

    // Atributos sem multiplicador correspondente não mudam.
    expect(stats.damage).toBe(pistol.damage);
    expect(stats.noiseRadius).toBe(pistol.noiseRadius);
    expect(stats.rpm).toBe(pistol.rpm);
    expect(stats.pellets).toBe(pistol.pellets);
    expect(stats.projectileSpeed).toBe(pistol.projectileSpeed);
    expect(stats.ttlMs).toBe(pistol.ttlMs);

    // Carregador estendido: 12 × 1,5 = 18; recarga 1100 × 1,15.
    expect(stats.magazineSize).toBe(18);
    expect(stats.reloadMs).toBeCloseTo(1100 * 1.15, 10);
  });

  it('aplica penalidade de durabilidade (<25%) só na dispersão efetiva', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const full = effectiveWeaponStats(pistol, {}, { current: 200, max: 200 });
    const quarter = effectiveWeaponStats(pistol, {}, { current: 50, max: 200 });
    const low = effectiveWeaponStats(pistol, {}, { current: 49, max: 200 });
    const lowWithMods = effectiveWeaponStats(
      pistol,
      { optic: MOD_DEFS.mod_optic },
      { current: 10, max: 200 },
    );

    expect(quarter.spreadBaseDeg).toBeCloseTo(pistol.spreadBaseDeg, 10);
    expect(quarter.spreadBaseDeg).toBeCloseTo(full.spreadBaseDeg, 10);
    expect(low.spreadBaseDeg).toBeCloseTo(pistol.spreadBaseDeg * 1.5, 10);
    expect(low.spreadPerShotDeg).toBeCloseTo(pistol.spreadPerShotDeg * 1.5, 10);
    expect(low.spreadMaxDeg).toBeCloseTo(pistol.spreadMaxDeg * 1.5, 10);
    expect(lowWithMods.spreadBaseDeg).toBeCloseTo(
      pistol.spreadBaseDeg * 0.85 * 1.5,
      10,
    );

    // A penalidade leve não altera dano, recuo, cadência nem ruído.
    expect(low.damage).toBe(pistol.damage);
    expect(low.recoilKickDeg).toBe(pistol.recoilKickDeg);
    expect(low.rpm).toBe(pistol.rpm);
    expect(low.noiseRadius).toBe(pistol.noiseRadius);
    expect(low.magazineSize).toBe(pistol.magazineSize);
  });

  it('aplica dano e ruído do silenciador', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const stats = effectiveWeaponStats(pistol, {
      muzzle: MOD_DEFS.mod_suppressor,
    });

    expect(stats.damage).toBeCloseTo(pistol.damage * 0.95, 10);
    expect(stats.noiseRadius).toBeCloseTo(pistol.noiseRadius * 0.55, 10);
    expect(stats.spreadBaseDeg).toBe(pistol.spreadBaseDeg);
    expect(stats.recoilKickDeg).toBe(pistol.recoilKickDeg);
  });

  it('multiplica todos os mods acoplados, não só o primeiro', () => {
    const stats = effectiveWeaponStats(BASE_WEAPON, {
      muzzle: { id: 'test_a', slot: 'muzzle', damageMultiplier: 0.5 },
      optic: { id: 'test_b', slot: 'optic', damageMultiplier: 0.5 },
    });

    expect(stats.damage).toBe(2.5);
  });

  it('arredonda o carregador para baixo e garante o mínimo de 1', () => {
    const sevenRound: WeaponDef = { ...BASE_WEAPON, magazineSize: 7 };
    const floored = effectiveWeaponStats(sevenRound, {
      magazine: {
        id: 'test_mag',
        slot: 'magazine',
        magazineMultiplier: 1.3,
      },
    });
    expect(floored.magazineSize).toBe(9);

    const tiny: WeaponDef = { ...BASE_WEAPON, magazineSize: 1 };
    const minimum = effectiveWeaponStats(tiny, {
      magazine: {
        id: 'test_tiny_mag',
        slot: 'magazine',
        magazineMultiplier: 0.25,
      },
    });
    expect(minimum.magazineSize).toBe(1);
  });
});

describe('dispersão', () => {
  it('recupera linearmente e nunca fica abaixo da base', () => {
    expect(updateSpread(6, 1, BASE_STATS)).toBe(4);
    expect(updateSpread(6, 2, BASE_STATS)).toBe(2);
    expect(updateSpread(6, 5, BASE_STATS)).toBe(2);
    expect(updateSpread(2, 1, BASE_STATS)).toBe(2);
  });

  it('satura no teto e trata dt inválido', () => {
    expect(updateSpread(20, 0, BASE_STATS)).toBe(6);
    expect(updateSpread(4, 0, BASE_STATS)).toBe(4);
    expect(updateSpread(4, -1, BASE_STATS)).toBe(4);
    expect(updateSpread(Number.NaN, 1, BASE_STATS)).toBe(2);
  });

  it('soma spreadPerShotDeg e limita ao teto', () => {
    expect(applyShotSpread(2, BASE_STATS)).toBe(3);
    expect(applyShotSpread(5.5, BASE_STATS)).toBe(6);
    expect(applyShotSpread(6, BASE_STATS)).toBe(6);
    expect(applyShotSpread(6, BASE_STATS)).toBeLessThanOrEqual(
      BASE_STATS.spreadMaxDeg,
    );
  });
});

describe('recuo', () => {
  it('acumula coice vertical e jitter lateral determinístico', () => {
    const first = applyShotRecoil(ZERO_RECOIL, BASE_STATS, () => 0.75);

    expect(first.verticalDeg).toBe(2);
    expect(first.lateralDeg).toBeCloseTo(0.5, 10);

    const second = applyShotRecoil(first, BASE_STATS, () => 0);

    expect(second.verticalDeg).toBe(4);
    expect(second.lateralDeg).toBeCloseTo(-0.5, 10);
  });

  it('é determinístico com a mesma seed e simétrico nos extremos do RNG', () => {
    const rolls = [0, 0.25, 0.5, 0.75, 1];
    let index = 0;
    const sequenced = (): number => rolls[index++] ?? 0.5;
    const values = rolls.map(
      () => applyShotRecoil(ZERO_RECOIL, BASE_STATS, sequenced).lateralDeg,
    );

    expect(values).toEqual([-1, -0.5, 0, 0.5, 1]);

    const seededA = applyShotRecoil(ZERO_RECOIL, BASE_STATS, mulberry32(42));
    const seededB = applyShotRecoil(ZERO_RECOIL, BASE_STATS, mulberry32(42));
    const otherSeed = applyShotRecoil(ZERO_RECOIL, BASE_STATS, mulberry32(43));

    expect(seededA).toEqual(seededB);
    expect(otherSeed).not.toEqual(seededA);
  });

  it('recupera vertical e lateral por segundo sem cruzar zero', () => {
    expect(
      updateRecoil({ verticalDeg: 24, lateralDeg: -12 }, 2, BASE_STATS),
    ).toEqual({ verticalDeg: 16, lateralDeg: -6 });

    expect(
      updateRecoil({ verticalDeg: 2, lateralDeg: 1 }, 1, BASE_STATS),
    ).toEqual({ verticalDeg: 0, lateralDeg: 0 });

    expect(
      updateRecoil({ verticalDeg: 10, lateralDeg: -1 }, 0, BASE_STATS),
    ).toEqual({ verticalDeg: 10, lateralDeg: -1 });

    expect(
      updateRecoil({ verticalDeg: Number.NaN, lateralDeg: Number.NaN }, 1, BASE_STATS),
    ).toEqual({ verticalDeg: 0, lateralDeg: 0 });
  });

  it('clampa vertical, lateral e entradas inválidas nos dois eixos', () => {
    expect(RECOIL_SAFE_MAX_DEG).toBe(24);
    expect(RECOIL_LATERAL_SAFE_MAX_DEG).toBe(12);

    expect(
      updateRecoil({ verticalDeg: 30, lateralDeg: 20 }, 0, BASE_STATS),
    ).toEqual({ verticalDeg: 24, lateralDeg: 12 });

    expect(
      applyShotRecoil({ verticalDeg: 23.5, lateralDeg: 11.5 }, BASE_STATS, () => 1),
    ).toEqual({ verticalDeg: 24, lateralDeg: 12 });

    expect(
      applyShotRecoil(
        { verticalDeg: 23.5, lateralDeg: -11.5 },
        BASE_STATS,
        () => 0,
      ),
    ).toEqual({ verticalDeg: 24, lateralDeg: -12 });

    expect(
      applyShotRecoil({ verticalDeg: -5, lateralDeg: 0 }, BASE_STATS, HALF_ROLL),
    ).toEqual({ verticalDeg: 2, lateralDeg: 0 });

    expect(
      applyShotRecoil(ZERO_RECOIL, BASE_STATS, () => Number.NaN).lateralDeg,
    ).toBe(0);
  });

  it('diferença entre armas: SMG acumula rajada; pistola e shotgun são coices secos', () => {
    const pistol = effectiveWeaponStats(WEAPON_DEFS.weapon_pistol, {});
    const smg = effectiveWeaponStats(WEAPON_DEFS.weapon_smg, {});
    const shotgun = effectiveWeaponStats(WEAPON_DEFS.weapon_shotgun, {});
    const smgIntervalSec = 60_000 / smg.rpm / 1000;

    let smgRecoil = { ...ZERO_RECOIL };
    for (let shot = 0; shot < 10; shot += 1) {
      smgRecoil = applyShotRecoil(smgRecoil, smg, HALF_ROLL);
      smgRecoil = updateRecoil(smgRecoil, smgIntervalSec, smg);
    }

    const singleSmgKick = applyShotRecoil(ZERO_RECOIL, smg, HALF_ROLL).verticalDeg;
    expect(smgRecoil.verticalDeg).toBeGreaterThan(singleSmgKick * 2);

    const pistolShot = applyShotRecoil(ZERO_RECOIL, pistol, HALF_ROLL);
    const pistolAfter = updateRecoil(
      pistolShot,
      60_000 / pistol.rpm / 1000,
      pistol,
    );
    expect(pistolAfter.verticalDeg).toBe(0);

    const shotgunShot = applyShotRecoil(ZERO_RECOIL, shotgun, HALF_ROLL);
    const shotgunAfter = updateRecoil(
      shotgunShot,
      60_000 / shotgun.rpm / 1000,
      shotgun,
    );
    expect(shotgunAfter.verticalDeg).toBe(0);

    expect(pistolShot.verticalDeg).toBeGreaterThan(singleSmgKick);
    expect(shotgunShot.verticalDeg).toBeGreaterThan(pistolShot.verticalDeg);
  });
});

describe('recoilAimOffsetDeg', () => {
  it('sobe a mira nos dois lados e zera o vertical em ±90°', () => {
    const recoil = { verticalDeg: 4, lateralDeg: 1 };

    expect(recoilAimOffsetDeg(recoil, 0)).toBeCloseTo(-3, 10);
    expect(recoilAimOffsetDeg(recoil, 180)).toBeCloseTo(5, 10);
    expect(recoilAimOffsetDeg(recoil, 360)).toBeCloseTo(-3, 10);
    expect(recoilAimOffsetDeg(recoil, 90)).toBeCloseTo(1, 10);
    expect(recoilAimOffsetDeg(recoil, -90)).toBeCloseTo(1, 10);
  });

  it('sanitiza ângulo e componentes inválidos', () => {
    expect(recoilAimOffsetDeg({ verticalDeg: 0, lateralDeg: 2 }, Number.NaN)).toBe(
      2,
    );
    expect(
      recoilAimOffsetDeg(
        { verticalDeg: Number.NaN, lateralDeg: Number.NaN },
        0,
      ),
    ).toBe(0);
  });
});

describe('canFire e registerShot', () => {
  it('respeita a cadência de 600 rpm (100 ms entre tiros)', () => {
    const state = makeRuntime({ ammoInMagazine: 2 });

    expect(canFire(state, 0, BASE_STATS)).toBe(true);
    registerShot(state, 0, BASE_STATS, HALF_ROLL);

    expect(state.ammoInMagazine).toBe(1);
    expect(state.nextShotAt).toBe(100);
    expect(state.spreadDeg).toBe(3);
    expect(state.recoil).toEqual({ verticalDeg: 2, lateralDeg: 0 });

    expect(canFire(state, 99.9, BASE_STATS)).toBe(false);
    expect(canFire(state, 100, BASE_STATS)).toBe(true);

    registerShot(state, 100, BASE_STATS, () => 1);
    expect(state.ammoInMagazine).toBe(0);
    expect(state.nextShotAt).toBe(200);
    expect(state.recoil).toEqual({ verticalDeg: 4, lateralDeg: 1 });
    expect(canFire(state, 200, BASE_STATS)).toBe(false);
  });

  it('calcula a cadência real da SMG', () => {
    const smgStats = effectiveWeaponStats(WEAPON_DEFS.weapon_smg, {});
    const state = makeRuntime({ ammoInMagazine: smgStats.magazineSize });

    registerShot(state, 0, smgStats, HALF_ROLL);

    expect(state.nextShotAt).toBeCloseTo(60_000 / 680, 10);
  });

  it('não dispara recarregando nem com o carregador vazio', () => {
    const reloading = makeRuntime({ ammoInMagazine: 5, reloadingUntil: 1000 });
    expect(canFire(reloading, 999, BASE_STATS)).toBe(false);
    expect(canFire(reloading, 1000, BASE_STATS)).toBe(true);

    const empty = makeRuntime({ ammoInMagazine: 0 });
    expect(canFire(empty, 0, BASE_STATS)).toBe(false);
  });

  it('não agenda próximo tiro antes do relógio atual', () => {
    const state = makeRuntime();
    registerShot(state, 500, BASE_STATS, HALF_ROLL);
    expect(state.nextShotAt).toBe(600);
  });
});

describe('recarga', () => {
  it('inicia a recarga e bloqueia uma segunda tentativa', () => {
    const state = makeRuntime({ ammoInMagazine: 1 });

    expect(startReload(state, 500, BASE_STATS)).toBe(true);
    expect(state.reloadingUntil).toBe(1500);
    expect(startReload(state, 600, BASE_STATS)).toBe(false);
    expect(state.reloadingUntil).toBe(1500);

    expect(canFire(state, 1499, BASE_STATS)).toBe(false);
    expect(canFire(state, 1500, BASE_STATS)).toBe(true);
  });

  it('não inicia recarga com o carregador cheio', () => {
    const state = makeRuntime({ ammoInMagazine: BASE_STATS.magazineSize });

    expect(startReload(state, 0, BASE_STATS)).toBe(false);
    expect(state.reloadingUntil).toBe(0);
  });

  it('completa o carregador com a reserva disponível', () => {
    const state = makeRuntime({ ammoInMagazine: 2 });

    const result = finishReload(state, BASE_STATS, 20);

    expect(result).toEqual({ ammoInMagazine: 10, reserve: 12 });
    expect(state.ammoInMagazine).toBe(10);
    expect(state.reloadingUntil).toBe(0);
  });

  it('consome parcialmente a reserva quando ela é insuficiente', () => {
    const state = makeRuntime({ ammoInMagazine: 8 });

    expect(finishReload(state, BASE_STATS, 1)).toEqual({
      ammoInMagazine: 9,
      reserve: 0,
    });
  });

  it('respeita o carregador estendido ao finalizar a recarga', () => {
    const stats = effectiveWeaponStats(WEAPON_DEFS.weapon_pistol, {
      magazine: MOD_DEFS.mod_extended_mag,
    });
    expect(stats.magazineSize).toBe(18);

    const state = makeRuntime({ ammoInMagazine: 12 });

    expect(finishReload(state, stats, 20)).toEqual({
      ammoInMagazine: 18,
      reserve: 14,
    });
  });

  it('não altera a reserva se o carregador já está cheio', () => {
    const state = makeRuntime({ ammoInMagazine: 10 });

    expect(finishReload(state, BASE_STATS, 25)).toEqual({
      ammoInMagazine: 10,
      reserve: 25,
    });
  });
});

describe('pelletAngles', () => {
  it('distribui os pellets dentro do cone em torno do ângulo base', () => {
    const angles = pelletAngles(90, 10, 6, mulberry32(1234));

    expect(angles).toHaveLength(6);
    for (const angle of angles) {
      expect(angle).toBeGreaterThanOrEqual(85);
      expect(angle).toBeLessThanOrEqual(95);
    }
    expect(new Set(angles).size).toBeGreaterThan(1);
  });

  it('é determinístico com a mesma seed e muda com outra', () => {
    const first = pelletAngles(30, 8, 6, mulberry32(42));
    const same = pelletAngles(30, 8, 6, mulberry32(42));
    const other = pelletAngles(30, 8, 6, mulberry32(43));

    expect(same).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('devolve lista vazia para contagem zero ou negativa', () => {
    expect(pelletAngles(90, 10, 0, mulberry32(1))).toEqual([]);
    expect(pelletAngles(90, 10, -3, mulberry32(1))).toEqual([]);
  });

  it('não desvia com dispersão zero', () => {
    expect(pelletAngles(-45, 0, 6, mulberry32(7))).toEqual([
      -45, -45, -45, -45, -45, -45,
    ]);
  });

  it('cobre os extremos do RNG e trunca pellets fracionários', () => {
    const rolls = [0, 1];
    let index = 0;
    const angles = pelletAngles(0, 10, 2, () => rolls[index++] ?? 0);

    expect(angles).toEqual([-5, 5]);
    expect(pelletAngles(0, 10, 2.9, mulberry32(1))).toHaveLength(2);
  });
});

describe('sweepProjectile', () => {
  it('detecta uma viga de 16 px sem tunelar', () => {
    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.targetId).toBeNull();
    expect(result.x).toBeCloseTo(500, 10);
    expect(result.y).toBeCloseTo(0, 10);
    expect(result.distance).toBeCloseTo(500, 10);
  });

  it('não colide quando o segmento passa acima da viga', () => {
    const result = sweepProjectile(
      { x: 0, y: -200 },
      { x: 2000, y: -200 },
      [BEAM_16],
      [],
    );

    expect(result).toEqual({
      hit: null,
      targetId: null,
      x: 2000,
      y: -200,
      distance: 2000,
      normal: null,
    });
  });

  it('escolhe o alvo mais próximo mesmo fora de ordem', () => {
    const far = makeTarget('far', 700, -20);
    const near = makeTarget('near', 300, -20);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [far, near],
    );

    expect(result.hit).toBe('target');
    expect(result.targetId).toBe('near');
    expect(result.x).toBeCloseTo(300, 10);
    expect(result.distance).toBeCloseTo(300, 10);
  });

  it('para no sólido quando ele vem antes do alvo', () => {
    const target = makeTarget('behind-wall', 700, -20);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [target],
    );

    expect(result.hit).toBe('solid');
    expect(result.targetId).toBeNull();
    expect(result.x).toBeCloseTo(500, 10);
  });

  it('em empate de distância, o sólido vence o alvo', () => {
    const target = makeTarget('tie', 500, -20, 16);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [target],
    );

    expect(result.hit).toBe('solid');
    expect(result.targetId).toBeNull();
  });

  it('resolve uma varredura diagonal no ponto de entrada', () => {
    const solid: RectLike = { x: 50, y: 50, width: 10, height: 10 };

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      [solid],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(50, 10);
    expect(result.y).toBeCloseTo(50, 10);
    expect(result.distance).toBeCloseTo(Math.hypot(50, 50), 10);
  });

  it('detecta sólido horizontal em varredura vertical', () => {
    const beam: RectLike = { x: -100, y: 400, width: 200, height: 16 };

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 0, y: 1000 },
      [beam],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.y).toBeCloseTo(400, 10);
    expect(result.distance).toBeCloseTo(400, 10);
  });

  it('devolve distância zero quando a origem já está dentro do sólido', () => {
    const result = sweepProjectile(
      { x: 500, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.distance).toBe(0);
    expect(result.x).toBe(500);
    expect(result.y).toBe(0);
  });

  it('devolve o destino quando não há contato', () => {
    const result = sweepProjectile(
      { x: 10, y: 20 },
      { x: 110, y: 220 },
      [],
      [],
    );

    expect(result.hit).toBeNull();
    expect(result.targetId).toBeNull();
    expect(result.x).toBe(110);
    expect(result.y).toBe(220);
    expect(result.distance).toBeCloseTo(Math.hypot(100, 200), 10);
  });

  it('ignora alvos atrás da origem ou além do fim do segmento', () => {
    const behind = makeTarget('behind', -200, -20);
    const beyond = makeTarget('beyond', 300, -20);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      [],
      [behind, beyond],
    );

    expect(result.hit).toBeNull();
    expect(result.distance).toBe(100);
  });

  it('acerta um alvo e devolve seu id', () => {
    const target = makeTarget('enemy-42', 250, -20, 40, 40);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      [],
      [target],
    );

    expect(result.hit).toBe('target');
    expect(result.targetId).toBe('enemy-42');
    expect(result.x).toBeCloseTo(250, 10);
    expect(result.distance).toBeCloseTo(250, 10);
  });

  it('trata segmento degenerado fora de qualquer AABB', () => {
    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      [BEAM_16],
      [],
    );

    expect(result.hit).toBeNull();
    expect(result.distance).toBe(0);
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.normal).toBeNull();
  });
});

describe('sweepProjectile — normal de contato', () => {
  it('aponta para a origem em hit horizontal pela esquerda e pela direita', () => {
    const fromLeft = sweepProjectile(
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      [BEAM_16],
      [],
    );

    expect(fromLeft.hit).toBe('solid');
    expect(fromLeft.normal).toEqual({ x: -1, y: 0 });

    const fromRight = sweepProjectile(
      { x: 1000, y: 0 },
      { x: 0, y: 0 },
      [BEAM_16],
      [],
    );

    expect(fromRight.hit).toBe('solid');
    expect(fromRight.x).toBeCloseTo(516, 10);
    expect(fromRight.normal).toEqual({ x: 1, y: 0 });
  });

  it('aponta para a origem em hit vertical por cima e por baixo', () => {
    const beam: RectLike = { x: -100, y: 400, width: 200, height: 16 };

    const fromTop = sweepProjectile(
      { x: 0, y: 0 },
      { x: 0, y: 1000 },
      [beam],
      [],
    );

    expect(fromTop.hit).toBe('solid');
    expect(fromTop.y).toBeCloseTo(400, 10);
    expect(fromTop.normal).toEqual({ x: 0, y: -1 });

    const fromBottom = sweepProjectile(
      { x: 0, y: 1000 },
      { x: 0, y: 0 },
      [beam],
      [],
    );

    expect(fromBottom.hit).toBe('solid');
    expect(fromBottom.y).toBeCloseTo(416, 10);
    expect(fromBottom.normal).toEqual({ x: 0, y: 1 });
  });

  it('em diagonal usa o eixo de entrada e prefere X no empate', () => {
    const solid: RectLike = { x: 50, y: 50, width: 10, height: 10 };

    const tie = sweepProjectile(
      { x: 0, y: 0 },
      { x: 100, y: 100 },
      [solid],
      [],
    );
    expect(tie.hit).toBe('solid');
    expect(tie.normal).toEqual({ x: -1, y: 0 });

    const fromTop = sweepProjectile(
      { x: 55, y: 0 },
      { x: 56, y: 100 },
      [solid],
      [],
    );
    expect(fromTop.hit).toBe('solid');
    expect(fromTop.y).toBeCloseTo(50, 10);
    expect(fromTop.normal).toEqual({ x: 0, y: -1 });
  });

  it('com origem dentro do sólido devolve a direção oposta normalizada', () => {
    const straight = sweepProjectile(
      { x: 508, y: 0 },
      { x: 2000, y: 0 },
      [BEAM_16],
      [],
    );
    expect(straight.hit).toBe('solid');
    expect(straight.distance).toBe(0);
    expect(straight.normal).toEqual({ x: -1, y: 0 });

    const diagonal = sweepProjectile(
      { x: 508, y: 0 },
      { x: 608, y: 100 },
      [BEAM_16],
      [],
    );
    expect(diagonal.distance).toBe(0);
    const diagonalNormal = diagonal.normal;
    expect(diagonalNormal).not.toBeNull();
    expect(diagonalNormal?.x).toBeCloseTo(-Math.SQRT1_2, 10);
    expect(diagonalNormal?.y).toBeCloseTo(-Math.SQRT1_2, 10);

    const degenerate = sweepProjectile(
      { x: 508, y: 0 },
      { x: 508, y: 0 },
      [BEAM_16],
      [],
    );
    expect(degenerate.hit).toBe('solid');
    expect(degenerate.distance).toBe(0);
    expect(degenerate.normal).toEqual({ x: 0, y: 0 });
  });

  it('sem contato devolve normal null', () => {
    const result = sweepProjectile(
      { x: 10, y: 20 },
      { x: 110, y: 220 },
      [],
      [],
    );

    expect(result.hit).toBeNull();
    expect(result.normal).toBeNull();
  });
});

describe('recuo reforçado por calibre', () => {
  it('aplica o coice novo da pistola e da shotgun no ângulo de mira', () => {
    const pistol = effectiveWeaponStats(WEAPON_DEFS.weapon_pistol, {});
    const shotgun = effectiveWeaponStats(WEAPON_DEFS.weapon_shotgun, {});
    const pistolShot = applyShotRecoil(ZERO_RECOIL, pistol, HALF_ROLL);
    const shotgunShot = applyShotRecoil(ZERO_RECOIL, shotgun, HALF_ROLL);

    expect(pistolShot.verticalDeg).toBe(pistol.recoilKickDeg);
    expect(shotgunShot.verticalDeg).toBe(shotgun.recoilKickDeg);

    // Coice vertical vira desvio angular de mira (0° = apontando à direita).
    expect(recoilAimOffsetDeg(pistolShot, 0)).toBeCloseTo(-4.2, 10);
    expect(recoilAimOffsetDeg(shotgunShot, 0)).toBeCloseTo(-10.5, 10);
    expect(
      Math.abs(recoilAimOffsetDeg(shotgunShot, 0)),
    ).toBeGreaterThan(Math.abs(recoilAimOffsetDeg(pistolShot, 0)));
  });

  it('rajada de SMG acumula desvio perceptível e zera ao parar', () => {
    const smg = effectiveWeaponStats(WEAPON_DEFS.weapon_smg, {});
    const intervalSec = 60_000 / smg.rpm / 1000;
    let recoil = { ...ZERO_RECOIL };

    for (let shot = 0; shot < 12; shot += 1) {
      recoil = applyShotRecoil(recoil, smg, HALF_ROLL);
      recoil = updateRecoil(recoil, intervalSec, smg);
    }

    expect(recoil.verticalDeg).toBeCloseTo(7.694, 2);
    expect(recoil.verticalDeg).toBeGreaterThan(6);

    const recovered = updateRecoil(recoil, 3, smg);
    expect(recovered).toEqual({ verticalDeg: 0, lateralDeg: 0 });
  });

  it('pistola e shotgun recuperam o coice dentro do próprio ciclo', () => {
    for (const def of [
      WEAPON_DEFS.weapon_pistol,
      WEAPON_DEFS.weapon_shotgun,
    ]) {
      const stats = effectiveWeaponStats(def, {});
      const intervalSec = 60_000 / stats.rpm / 1000;
      const shot = applyShotRecoil(ZERO_RECOIL, stats, () => 1);

      expect(shot.verticalDeg).toBeGreaterThan(0);
      expect(shot.lateralDeg).toBeGreaterThan(0);

      const recovered = updateRecoil(shot, intervalSec, stats);
      expect(recovered).toEqual({ verticalDeg: 0, lateralDeg: 0 });
    }
  });
});

describe('retícula', () => {
  it('abre com a dispersão e satura nos limites', () => {
    expect(reticleGapDeg(0)).toBe(RETICLE_GAP_MIN_DEG);
    expect(reticleGapDeg(2)).toBe(RETICLE_GAP_MIN_DEG);
    expect(reticleGapDeg(4)).toBe(2);
    expect(reticleGapDeg(8)).toBe(4);
    expect(reticleGapDeg(10)).toBe(5);
    expect(reticleGapDeg(100)).toBe(RETICLE_GAP_MAX_DEG);
    expect(reticleGapDeg(-5)).toBe(RETICLE_GAP_MIN_DEG);
    expect(reticleGapDeg(Number.NaN)).toBe(RETICLE_GAP_MIN_DEG);
  });

  it('cresce de forma monotônica com o spread', () => {
    const gaps = [0, 2, 4, 6, 8, 10, 100].map(reticleGapDeg);

    for (let index = 1; index < gaps.length; index += 1) {
      expect(gaps[index]).toBeGreaterThanOrEqual(gaps[index - 1] ?? 0);
    }
  });

  it('projeta o gap em pixels e cresce com spread e distância', () => {
    const expected = 300 * Math.tan((3 * Math.PI) / 180);

    expect(reticleGapPx(6, 300)).toBeCloseTo(expected, 10);
    expect(reticleGapPx(12, 300)).toBeGreaterThan(reticleGapPx(6, 300));
    expect(reticleGapPx(6, 420)).toBeGreaterThan(reticleGapPx(6, 120));
    expect(reticleGapPx(6, Number.NaN)).toBe(0);
  });

  it('clampa a distância do ombro até a retícula em 120..420 px', () => {
    expect(RETICLE_DISTANCE_MIN_PX).toBe(120);
    expect(RETICLE_DISTANCE_MAX_PX).toBe(420);

    expect(reticleDistancePx(0)).toBe(120);
    expect(reticleDistancePx(-50)).toBe(120);
    expect(reticleDistancePx(200)).toBe(200);
    expect(reticleDistancePx(9999)).toBe(420);
    expect(reticleDistancePx(Number.NaN)).toBe(120);
  });
});

describe('screen shake', () => {
  it('mantém a hierarquia shotgun > pistola > SMG no primeiro tiro', () => {
    const pistol = effectiveWeaponStats(WEAPON_DEFS.weapon_pistol, {});
    const smg = effectiveWeaponStats(WEAPON_DEFS.weapon_smg, {});
    const shotgun = effectiveWeaponStats(WEAPON_DEFS.weapon_shotgun, {});

    const pistolShake = shakeIntensity(pistol.recoilKickDeg, 0);
    const smgShake = shakeIntensity(smg.recoilKickDeg, 0);
    const shotgunShake = shakeIntensity(shotgun.recoilKickDeg, 0);

    expect(shotgunShake).toBeGreaterThan(pistolShake);
    expect(pistolShake).toBeGreaterThan(smgShake);
    expect(pistolShake).toBeCloseTo(4.2 * 0.0016, 10);
    expect(shotgunShake).toBeLessThanOrEqual(SHAKE_MAX_INTENSITY);
  });

  it('cresce com o recuo acumulado da rajada e satura no cap', () => {
    expect(shakeIntensity(1.1, 8)).toBeGreaterThan(shakeIntensity(1.1, 0));
    expect(shakeIntensity(10.5, 11.2)).toBeLessThanOrEqual(
      SHAKE_MAX_INTENSITY,
    );
    expect(shakeIntensity(100, 1000)).toBe(SHAKE_MAX_INTENSITY);
    expect(shakeIntensity(0, 0)).toBe(0);
    expect(shakeIntensity(-4, -8)).toBe(0);
    expect(shakeIntensity(Number.NaN, Number.NaN)).toBe(0);
  });

  it('usa duração curta, crescente com o coice e limitada', () => {
    const smg = shakeDurationMs(1.1);
    const pistol = shakeDurationMs(4.2);
    const shotgun = shakeDurationMs(10.5);

    expect(smg).toBeGreaterThanOrEqual(50);
    expect(shotgun).toBeGreaterThan(pistol);
    expect(pistol).toBeGreaterThan(smg);
    expect(shotgun).toBeLessThanOrEqual(140);
    expect(shakeDurationMs(1000)).toBe(140);
    expect(shakeDurationMs(Number.NaN)).toBe(50);
  });
});

describe('WP2.1 — coronhas (5º slot), stats efetivas e lança-granadas', () => {
  it('expõe peso, aimMs, penetração e explosão nas stats efetivas', () => {
    const carbine = effectiveWeaponStats(WEAPON_DEFS.weapon_carbine, {});
    expect(carbine.weightKg).toBeCloseTo(3.1, 10);
    expect(carbine.aimMs).toBeGreaterThan(0);
    expect(carbine.penetration).toBe(0);
    expect(carbine.explosion).toBeNull();

    const sniper = effectiveWeaponStats(WEAPON_DEFS.weapon_sniper, {});
    expect(sniper.penetration).toBeGreaterThan(0.5);

    const launcher = effectiveWeaponStats(WEAPON_DEFS.weapon_grenade_launcher, {});
    expect(launcher.explosion).toEqual(WEAPON_DEFS.weapon_grenade_launcher.explosion);
    expect(launcher.magazineSize).toBe(1);
  });

  it('mod_stock_light reduz peso, tempo de mira e spread de forma real', () => {
    const rifle = WEAPON_DEFS.weapon_rifle;
    const base = effectiveWeaponStats(rifle, {});
    const light = effectiveWeaponStats(rifle, {
      stock: MOD_DEFS.mod_stock_light,
    });

    expect(light.weightKg).toBeCloseTo(base.weightKg * 0.8, 10);
    expect(light.aimMs).toBeCloseTo(base.aimMs * 0.75, 10);
    expect(light.spreadBaseDeg).toBeCloseTo(base.spreadBaseDeg * 0.9, 10);
    expect(light.spreadPerShotDeg).toBeCloseTo(base.spreadPerShotDeg * 0.9, 10);
    expect(light.spreadMaxDeg).toBeCloseTo(base.spreadMaxDeg * 0.9, 10);
    expect(light.recoilKickDeg).toBe(base.recoilKickDeg);
  });

  it('mod_stock_heavy reduz drasticamente o recuo vertical e lateral', () => {
    const rifle = WEAPON_DEFS.weapon_rifle;
    const base = effectiveWeaponStats(rifle, {});
    const heavy = effectiveWeaponStats(rifle, {
      stock: MOD_DEFS.mod_stock_heavy,
    });

    expect(heavy.recoilKickDeg).toBeCloseTo(base.recoilKickDeg * 0.55, 10);
    expect(heavy.recoilLateralDeg).toBeCloseTo(base.recoilLateralDeg * 0.55, 10);
    expect(heavy.weightKg).toBe(base.weightKg);
  });

  it('coronhas somam com compensador, empunhadura, mira e silenciador', () => {
    const rifle = WEAPON_DEFS.weapon_rifle;
    const barrelBase = {
      muzzle: MOD_DEFS.mod_compensator,
      optic: MOD_DEFS.mod_optic,
      underbarrel: MOD_DEFS.mod_foregrip,
      magazine: MOD_DEFS.mod_extended_mag,
    };

    const withHeavy = effectiveWeaponStats(rifle, {
      ...barrelBase,
      stock: MOD_DEFS.mod_stock_heavy,
    });
    expect(withHeavy.recoilKickDeg).toBeCloseTo(
      rifle.recoilKickDeg * 0.9 * 0.75 * 0.55,
      10,
    );
    expect(withHeavy.spreadBaseDeg).toBeCloseTo(
      rifle.spreadBaseDeg * 0.8 * 0.85,
      10,
    );
    // A coronha pesada não mexe em dispersão/peso.
    expect(withHeavy.spreadBaseDeg).toBe(
      effectiveWeaponStats(rifle, barrelBase).spreadBaseDeg,
    );

    const withLight = effectiveWeaponStats(rifle, {
      muzzle: MOD_DEFS.mod_suppressor,
      optic: MOD_DEFS.mod_optic,
      stock: MOD_DEFS.mod_stock_light,
    });
    expect(withLight.spreadBaseDeg).toBeCloseTo(
      rifle.spreadBaseDeg * 0.85 * 0.9,
      10,
    );
    expect(withLight.noiseRadius).toBeCloseTo(rifle.noiseRadius * 0.55, 10);
    expect(withLight.weightKg).toBeCloseTo(3.8 * 0.8, 10);
    expect(withLight.aimMs).toBeCloseTo(effectiveWeaponStats(rifle, {}).aimMs * 0.75, 10);
  });

  it('lança-granadas 40mm recarrega exatamente 1 carga por recarga', () => {
    const launcher = WEAPON_DEFS.weapon_grenade_launcher;
    const stats = effectiveWeaponStats(launcher, {});
    const state = makeRuntime({ ammoInMagazine: 0 });

    expect(startReload(state, 0, stats)).toBe(true);
    expect(state.reloadingUntil).toBe(stats.reloadMs);

    const result = finishReload(state, stats, 5);
    expect(result).toEqual({ ammoInMagazine: 1, reserve: 4 });
    expect(state.ammoInMagazine).toBe(1);
    expect(startReload(state, state.reloadingUntil, stats)).toBe(false);
  });

  it('mods de coronha em slots vazios não quebram e aliases ausentes valem 1', () => {
    const stats = effectiveWeaponStats(BASE_WEAPON, {
      stock: undefined,
      muzzle: undefined,
    });
    expect(stats.weightKg).toBe(BASE_WEAPON.weightKg ?? 0);
    expect(stats.aimMs).toBe(BASE_WEAPON.aimMs ?? 0);
    expect(stats.explosion).toBeNull();
  });

  it('sem talentos (ou com modificadores neutros) mantém os atributos base', () => {
    const base = effectiveWeaponStats(BASE_WEAPON, {});
    const neutral = effectiveWeaponStats(
      BASE_WEAPON,
      {},
      undefined,
      NEUTRAL_SKILL_MODIFIERS,
    );
    expect(neutral).toEqual(base);
  });

  it('aplica −12% recarga, −12% recuo e +10% dano dos talentos de combate', () => {
    const mods = skillModifiers({
      combat_reload: 1,
      combat_recoil: 1,
      combat_damage: 1,
    });
    const stats = effectiveWeaponStats(BASE_WEAPON, {}, undefined, mods);

    expect(stats.reloadMs).toBeCloseTo(BASE_WEAPON.reloadMs * 0.88, 10);
    expect(stats.recoilKickDeg).toBeCloseTo(BASE_WEAPON.recoilKickDeg * 0.88, 10);
    expect(stats.recoilLateralDeg).toBeCloseTo(
      BASE_WEAPON.recoilLateralDeg * 0.88,
      10,
    );
    expect(stats.damage).toBeCloseTo(BASE_WEAPON.damage * 1.1, 10);
    // Talentos não mexem em dispersão nem em cadência.
    expect(stats.spreadBaseDeg).toBe(BASE_WEAPON.spreadBaseDeg);
    expect(stats.rpm).toBe(BASE_WEAPON.rpm);
  });
});
