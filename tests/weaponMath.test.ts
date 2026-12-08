import { describe, expect, it } from 'vitest';
import type { RectLike } from '../src/shared/combat';
import { mulberry32 } from '../src/shared/rng';
import type {
  EffectiveWeaponStats,
  SweepTarget,
  WeaponDef,
  WeaponRuntimeState,
} from '../src/shared/weapons';
import { MOD_DEFS, WEAPON_DEFS } from '../src/shared/weapons';
import {
  RECOIL_SAFE_MAX_DEG,
  applyShotRecoil,
  applyShotSpread,
  canFire,
  effectiveWeaponStats,
  finishReload,
  pelletAngles,
  registerShot,
  startReload,
  sweepProjectile,
  updateRecoil,
  updateSpread,
} from '../src/shared/weaponMath';

const BASE_WEAPON: WeaponDef = {
  id: 'weapon_test',
  ammoType: '9mm',
  fireMode: 'auto',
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
  recoilRecoveryDegPerSec: 4,
  noiseRadius: 100,
  ttlMs: 1000,
};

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
    recoilOffsetDeg: 0,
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
      'recoilRecoveryDegPerSec',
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
    expect(stats.recoilKickDeg).toBeCloseTo(2.4 * 0.9 * 0.75, 10);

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

  it('aplica dano e ruído do silenciador', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const stats = effectiveWeaponStats(pistol, {
      muzzle: MOD_DEFS.mod_suppressor,
    });

    expect(stats.damage).toBeCloseTo(16 * 0.95, 10);
    expect(stats.noiseRadius).toBeCloseTo(550 * 0.55, 10);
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
  it('soma o kick e respeita o teto seguro', () => {
    expect(RECOIL_SAFE_MAX_DEG).toBe(24);
    expect(applyShotRecoil(0, BASE_STATS)).toBe(2);
    expect(applyShotRecoil(23, BASE_STATS)).toBe(24);
    expect(applyShotRecoil(24, BASE_STATS)).toBe(24);
    expect(applyShotRecoil(-3, BASE_STATS)).toBe(0);
  });

  it('recupera linearmente por segundo e nunca fica negativo', () => {
    expect(updateRecoil(24, 1, BASE_STATS)).toBe(20);
    expect(updateRecoil(2, 1, BASE_STATS)).toBe(0);
    expect(updateRecoil(2, 0, BASE_STATS)).toBe(2);
    expect(updateRecoil(30, 1, BASE_STATS)).toBe(24);
    expect(updateRecoil(Number.NaN, 1, BASE_STATS)).toBe(0);
  });
});

describe('canFire e registerShot', () => {
  it('respeita a cadência de 600 rpm (100 ms entre tiros)', () => {
    const state = makeRuntime({ ammoInMagazine: 2 });

    expect(canFire(state, 0, BASE_STATS)).toBe(true);
    registerShot(state, 0, BASE_STATS);

    expect(state.ammoInMagazine).toBe(1);
    expect(state.nextShotAt).toBe(100);
    expect(state.spreadDeg).toBe(3);
    expect(state.recoilOffsetDeg).toBe(2);

    expect(canFire(state, 99.9, BASE_STATS)).toBe(false);
    expect(canFire(state, 100, BASE_STATS)).toBe(true);

    registerShot(state, 100, BASE_STATS);
    expect(state.ammoInMagazine).toBe(0);
    expect(state.nextShotAt).toBe(200);
    expect(canFire(state, 200, BASE_STATS)).toBe(false);
  });

  it('calcula a cadência real da SMG', () => {
    const smgStats = effectiveWeaponStats(WEAPON_DEFS.weapon_smg, {});
    const state = makeRuntime({ ammoInMagazine: smgStats.magazineSize });

    registerShot(state, 0, smgStats);

    expect(state.nextShotAt).toBeCloseTo(60_000 / 720, 10);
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
    registerShot(state, 500, BASE_STATS);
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
