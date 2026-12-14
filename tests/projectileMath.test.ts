import { describe, expect, it } from 'vitest';
import type { RectLike } from '../src/shared/combat';
import type { SweepTarget } from '../src/shared/weapons';
import { sweepProjectile } from '../src/shared/weaponMath';
import {
  PROJECTILE_POOL_SIZE,
  Projectile,
  ProjectilePool,
} from '../src/game/entities/Projectile';
import {
  canProjectileHit,
  makeProjectileTarget,
} from '../src/game/systems/ProjectileSystem';
const BEAM_16: RectLike = { x: 20, y: -50, width: 16, height: 100 };

function makeProjectile(overrides: Partial<Projectile> = {}): Projectile {
  const projectile = new Projectile(0);
  projectile.activate({
    x: 0,
    y: 0,
    angleDeg: 0,
    speed: 2000,
    damage: 10,
    faction: 'player',
    ownerId: 'player',
    ttlMs: 1000,
  });
  Object.assign(projectile, overrides);
  return projectile;
}

function makeTarget(
  id: string,
  x: number,
  y: number,
  width = 40,
  height = 40,
): SweepTarget {
  return { id, x, y, width, height };
}

function mustAcquire(pool: ProjectilePool): Projectile {
  const projectile = pool.acquire();
  if (!projectile) {
    throw new Error('Pool sem slot livre.');
  }
  return projectile;
}

describe('varredura contínua de projétil', () => {
  it('detecta uma viga de 16 px mesmo com passo maior que a viga', () => {
    // 16 ms a 2000 px/s = 32 px de passo; a viga tem só 16 px.
    const projectile = makeProjectile();
    const step = projectile.advance(16);

    expect(step.distance).toBeCloseTo(32, 10);

    const result = sweepProjectile(step.from, step.to, [BEAM_16], []);

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(20, 10);
    expect(result.distance).toBeCloseTo(20, 10);
  });

  it('não tuneliza com um passo muito maior que a viga', () => {
    const projectile = makeProjectile({ speed: 4000 });
    const step = projectile.advance(500);

    expect(step.distance).toBeCloseTo(2000, 10);

    const result = sweepProjectile(step.from, step.to, [BEAM_16], []);

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(20, 10);
  });

  it('retorna o primeiro contato quando há dois alvos', () => {
    const near = makeTarget('near', 100, -20);
    const far = makeTarget('far', 300, -20);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      [],
      [far, near],
    );

    expect(result.hit).toBe('target');
    expect(result.targetId).toBe('near');
    expect(result.x).toBeCloseTo(100, 10);
    expect(result.distance).toBeCloseTo(100, 10);
  });

  it('devolve o destino quando não há contato', () => {
    const projectile = makeProjectile({ y: 200 });
    const step = projectile.advance(16);

    const result = sweepProjectile(step.from, step.to, [BEAM_16], []);

    expect(result).toEqual({
      hit: null,
      targetId: null,
      x: step.to.x,
      y: step.to.y,
      distance: step.distance,
      normal: null,
    });
  });

  it('para no sólido antes do alvo', () => {
    const target = makeTarget('behind-wall', 300, -20);

    const result = sweepProjectile(
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      [BEAM_16],
      [target],
    );

    expect(result.hit).toBe('solid');
    expect(result.targetId).toBeNull();
    expect(result.x).toBeCloseTo(20, 10);
  });
});

describe('alvo de projétil', () => {
  it('adapta um corpo retangular preservando id e facção', () => {
    const target = makeProjectileTarget('enemy-1', 'scavenger', {
      x: 10,
      y: 20,
      width: 28,
      height: 92,
    });

    expect(target).toEqual({
      id: 'enemy-1',
      faction: 'scavenger',
      x: 10,
      y: 20,
      width: 28,
      height: 92,
    });
  });

  it('marca alvos de cenário como neutros e os deixa elegíveis a qualquer facção', () => {
    const barrel = makeProjectileTarget(
      'hazard-barrel-hall-1-0',
      'corporate',
      { x: 0, y: 0, width: 36, height: 48 },
      true,
    );
    expect(barrel.neutral).toBe(true);
    expect(canProjectileHit('player', barrel)).toBe(true);
    expect(canProjectileHit('scavenger', barrel)).toBe(true);
    expect(canProjectileHit('corporate', barrel)).toBe(true);

    const ally = makeProjectileTarget('enemy-1', 'scavenger', {
      x: 0,
      y: 0,
      width: 20,
      height: 50,
    });
    const enemy = makeProjectileTarget('enemy-2', 'corporate', {
      x: 0,
      y: 0,
      width: 20,
      height: 50,
    });
    expect(canProjectileHit('scavenger', ally)).toBe(false);
    expect(canProjectileHit('scavenger', enemy)).toBe(true);
    expect(canProjectileHit('player', enemy)).toBe(true);
  });
});

describe('pool de projéteis', () => {
  it('tem 64 slots e recicla o slot liberado', () => {
    expect(PROJECTILE_POOL_SIZE).toBe(64);

    const pool = new ProjectilePool();
    expect(pool.all).toHaveLength(PROJECTILE_POOL_SIZE);

    const acquired: Projectile[] = [];
    for (let index = 0; index < PROJECTILE_POOL_SIZE; index += 1) {
      const projectile = mustAcquire(pool);
      projectile.activate({
        x: 0,
        y: 0,
        angleDeg: 0,
        speed: 1000,
        damage: 1,
        faction: 'player',
        ownerId: 'player',
        ttlMs: 1000,
      });
      acquired.push(projectile);
    }

    expect(pool.active()).toHaveLength(PROJECTILE_POOL_SIZE);
    expect(pool.acquire()).toBeNull();

    const released = acquired[7];
    if (!released) {
      throw new Error('Slot 7 ausente.');
    }

    pool.release(released);

    expect(pool.acquire()).toBe(released);
    expect(released.active).toBe(false);
  });

  it('releaseAll devolve todos os slots e zera o cursor', () => {
    const pool = new ProjectilePool(2);

    mustAcquire(pool).activate({
      x: 0,
      y: 0,
      angleDeg: 0,
      speed: 1000,
      damage: 1,
      faction: 'player',
      ownerId: 'player',
      ttlMs: 1000,
    });
    mustAcquire(pool).activate({
      x: 0,
      y: 0,
      angleDeg: 0,
      speed: 1000,
      damage: 1,
      faction: 'player',
      ownerId: 'player',
      ttlMs: 1000,
    });

    expect(pool.active()).toHaveLength(2);

    pool.releaseAll();

    expect(pool.active()).toHaveLength(0);
    expect(pool.acquire()).not.toBeNull();
  });
});

describe('TTL do projétil', () => {
  it('expira exatamente no fim do tempo de vida', () => {
    const projectile = makeProjectile({ remainingTtlMs: 100 });

    const before = projectile.advance(60);
    expect(before.expired).toBe(false);
    expect(projectile.remainingTtlMs).toBeCloseTo(40, 10);

    const atEnd = projectile.advance(40);
    expect(atEnd.expired).toBe(true);
    expect(projectile.remainingTtlMs).toBe(0);
    expect(projectile.isExpired).toBe(true);
  });

  it('não avança além do TTL restante', () => {
    const projectile = makeProjectile({
      speed: 1000,
      remainingTtlMs: 50,
    });

    const step = projectile.advance(500);

    expect(step.distance).toBeCloseTo(50, 10);
    expect(step.expired).toBe(true);
    expect(projectile.x).toBeCloseTo(50, 10);
  });

  it('deactivate zera o TTL e esconde o visual injetado', () => {
    const calls: string[] = [];
    const projectile = makeProjectile();

    projectile.attachVisual({
      setPosition: () => calls.push('position'),
      setRotation: () => calls.push('rotation'),
      setVisible: (visible) => calls.push(`visible:${visible}`),
      setActive: (active) => calls.push(`active:${active}`),
    });

    projectile.deactivate();

    expect(projectile.active).toBe(false);
    expect(projectile.remainingTtlMs).toBe(0);
    expect(calls).toContain('visible:false');
    expect(calls).toContain('active:false');
  });
});
