/**
 * Onda 2C — sistema de explosão (D3/D4): dano radial, auto-dano, remoção
 * consistente de frágeis, ruído forte e evento de clarão. Sistemas e entidades
 * são engines-free: todos os fakes abaixo rodam em Vitest/node.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import type { InventoryGrid, ItemId } from '../src/shared/items';
import type { Damageable } from '../src/shared/ports';
import type { Vec2 } from '../src/shared/state';
import { GRENADE_THROW } from '../src/shared/weapons';
import { CombatSystem } from '../src/game/systems/CombatSystem';
import {
  ExplosionSystem,
  publishTacticalHud,
  removeMatchingRenderObjects,
  removeRectsFromArray,
  resolveExplosion,
  type ExplosionDamagePort,
  type ExplosionNoisePort,
  type ExplosionRenderObject,
  type ExplosionWorld,
  type FragileSolidRef,
} from '../src/game/systems/ExplosionSystem';
import { fixtureInventoryState } from './fixtures/etapa2';
import { ARMOR_INSTANCE } from './fixtures/etapa4';

class FakeTarget implements Damageable {
  hp: number;
  damageTaken = 0;
  lastSource: FactionId | null = null;

  constructor(
    readonly id: string,
    readonly faction: FactionId,
    readonly center: Vec2,
    hp = 100,
  ) {
    this.hp = hp;
  }

  takeDamage(amount: number, source: FactionId): void {
    this.damageTaken += amount;
    this.lastSource = source;
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

class FakeDamage implements ExplosionDamagePort {
  readonly calls: { id: string; damage: number }[] = [];

  applyExplosionDamage(target: Damageable, amount: number): boolean {
    this.calls.push({ id: target.id, damage: amount });
    return true;
  }
}

class FakeNoise implements ExplosionNoisePort {
  readonly calls: { x: number; y: number; faction: FactionId; radius: number }[] = [];

  emitExplosion(x: number, y: number, faction: FactionId, radius: number): void {
    this.calls.push({ x, y, faction, radius });
  }
}

class FakeRender implements ExplosionRenderObject {
  destroyed = false;

  constructor(
    readonly x: number,
    readonly y: number,
    readonly width: number,
    readonly height: number,
  ) {}

  destroy(): void {
    this.destroyed = true;
  }
}

function makeSolid(
  id: string,
  tile: FragileSolidRef['tile'],
  x: number,
  y: number,
  width = 20,
  height = 20,
): FragileSolidRef {
  const rect = { x, y, width, height };
  return { id, tile, ...rect, worldRect: rect };
}

function grid(defIds: readonly ItemId[]): InventoryGrid {
  return {
    width: 8,
    height: 6,
    items: defIds.map((defId, index) => ({
      instance: { instanceId: `i-${index}`, defId, quantity: 1 },
      x: index % 8,
      y: Math.floor(index / 8),
    })),
  };
}

function withArmor(armor: typeof ARMOR_INSTANCE | null) {
  const base = fixtureInventoryState();
  return {
    ...base,
    loadout: {
      ...base.loadout,
      equipment: { armor, helmet: null, belt: null, backpack: null },
    },
  };
}

const explosions: { x: number; y: number; radiusPx: number }[] = [];

beforeEach(() => {
  gameBus.clear();
  explosions.length = 0;
  gameBus.on('combat:explosion', (payload) => {
    explosions.push({ ...payload });
  });
});

describe('resolveExplosion — resolução pura', () => {
  it('aplica queda radial mantendo a ordem dos alvos e omite os mortos', () => {
    const targets = [
      new FakeTarget('player', 'player', { x: 0, y: 0 }),
      new FakeTarget('near', 'scavenger', { x: 80, y: 0 }),
      new FakeTarget('far', 'corporate', { x: 200, y: 0 }),
      new FakeTarget('dead', 'scavenger', { x: 0, y: 0 }, 0),
    ];
    const fragile = makeSolid('barrier', 'fragile', -10, -10);
    const wall = makeSolid('wall', 'wall', -10, 30);

    const result = resolveExplosion(
      { x: 0, y: 0 },
      targets,
      [fragile, wall],
    );

    expect(result.hits).toEqual([
      { id: 'player', damage: 60 },
      { id: 'near', damage: 30 },
    ]);
    expect(result.destroyed).toEqual([fragile]);
  });

  it('não destrói wall/floor/metal/vault_door mesmo dentro do raio', () => {
    const solids = [
      makeSolid('fragile', 'fragile', 0, 0),
      makeSolid('wall', 'wall', 0, 0),
      makeSolid('floor', 'floor', 0, 0),
      makeSolid('metal', 'metal', 0, 0),
      makeSolid('door', 'vault_door', 0, 0),
    ];

    expect(resolveExplosion({ x: 0, y: 0 }, [], solids).destroyed.map((s) => s.id)).toEqual([
      'fragile',
    ]);
  });
});

describe('remoção mutável e null-safe', () => {
  it('remove sólidos por identidade, preservando a ordem restante', () => {
    const a = { x: 0, y: 0, width: 1, height: 1 };
    const b = { x: 1, y: 0, width: 1, height: 1 };
    const c = { x: 2, y: 0, width: 1, height: 1 };
    const solids = [a, b, c];

    expect(removeRectsFromArray(solids, [b])).toBe(1);
    expect(solids).toEqual([a, c]);
    expect(removeRectsFromArray(null, [a])).toBe(0);
    expect(removeRectsFromArray(undefined, [a])).toBe(0);
  });

  it('destrói o render pela AABB e é null-safe', () => {
    const gone = new FakeRender(0, 0, 20, 20);
    const kept = new FakeRender(100, 0, 20, 20);
    const objects = [gone, kept];

    expect(removeMatchingRenderObjects(objects, [{ x: 0, y: 0, width: 20, height: 20 }])).toBe(
      1,
    );
    expect(objects).toEqual([kept]);
    expect(gone.destroyed).toBe(true);
    expect(kept.destroyed).toBe(false);
    expect(removeMatchingRenderObjects(null, [kept])).toBe(0);
  });
});

describe('ExplosionSystem — detonação completa', () => {
  it('danifica alvos, derruba frágil de solids/aiSolids/render e emite eventos', () => {
    const fragileRect = { x: -10, y: -10, width: 20, height: 20 };
    const wallRect = { x: 100, y: -10, width: 20, height: 20 };
    const solids = [fragileRect, wallRect];
    const aiSolids = [...solids];
    const fragileRender = new FakeRender(-10, -10, 20, 20);
    const wallRender = new FakeRender(100, -10, 20, 20);
    const world: ExplosionWorld = {
      solids,
      aiSolids,
      renderObjects: [fragileRender, wallRender],
    };

    const player = new FakeTarget('player', 'player', { x: 0, y: 0 });
    const near = new FakeTarget('near', 'scavenger', { x: 80, y: 0 });
    const far = new FakeTarget('far', 'corporate', { x: 200, y: 0 });
    const damage = new FakeDamage();
    const noise = new FakeNoise();
    const system = new ExplosionSystem({
      combat: damage,
      noise,
      getTargets: () => [player, near, far],
      getSolids: () => solids,
      world,
    });

    system.registerFragile(fragileRect, 'barrier-1');
    expect(system.getRegisteredFragileCount()).toBe(1);
    const grenade = system.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });

    const detonation = system.detonateNow(grenade as NonNullable<typeof grenade>);
    expect(detonation).toEqual({
      x: 0,
      y: 0,
      radiusPx: 160,
      hits: [
        { id: 'player', damage: 60 },
        { id: 'near', damage: 30 },
      ],
      destroyedSolidIds: ['barrier-1'],
    });
    expect(damage.calls).toEqual([
      { id: 'player', damage: 60 },
      { id: 'near', damage: 30 },
    ]);
    expect(solids).toEqual([wallRect]);
    expect(aiSolids).toEqual([wallRect]);
    expect(world.renderObjects).toEqual([wallRender]);
    expect(fragileRender.destroyed).toBe(true);
    expect(wallRender.destroyed).toBe(false);
    expect(noise.calls).toEqual([
      { x: 0, y: 0, faction: 'player', radius: GRENADE_THROW.noiseRadiusPx },
    ]);
    expect(explosions).toEqual([{ x: 0, y: 0, radiusPx: 160 }]);
    expect(system.getRegisteredFragileCount()).toBe(0);
    expect(system.getActiveCount()).toBe(0);

    // A segunda explosão no mesmo ponto não tenta destruir a parede de novo.
    const second = system.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });
    const secondDetonation = system.detonateNow(second as NonNullable<typeof second>);
    expect(secondDetonation?.destroyedSolidIds).toEqual([]);
  });

  it('detona pelo fusível via update e não detona em clear/destroy', () => {
    const system = new ExplosionSystem({
      combat: new FakeDamage(),
      noise: new FakeNoise(),
      getTargets: () => [],
      getSolids: () => [],
    });
    system.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });

    expect(system.getActiveCount()).toBe(1);
    expect(system.update(99)).toEqual([]);
    expect(system.update(1)).toHaveLength(1);
    expect(system.getActiveCount()).toBe(0);
    expect(explosions).toHaveLength(1);

    system.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });
    system.clear();
    expect(system.getActiveCount()).toBe(0);
    expect(explosions).toHaveLength(1);
    system.destroy();
    expect(system.throwGrenade({ x: 0, y: 0, aimX: 1, aimY: 0 })).toBeNull();
  });

  it('recicla a granada mais antiga quando excede o teto ativo', () => {
    const system = new ExplosionSystem({
      combat: new FakeDamage(),
      noise: new FakeNoise(),
      getTargets: () => [],
      getSolids: () => [],
      maxActiveGrenades: 1,
    });
    system.throwGrenade({ x: 0, y: 0, aimX: 10, aimY: 0 });
    system.throwGrenade({ x: 0, y: 0, aimX: 20, aimY: 0 });

    expect(system.getActiveCount()).toBe(1);
    expect(explosions).toEqual([]);
  });

  it('registra cada retângulo uma única vez', () => {
    const system = new ExplosionSystem({
      combat: new FakeDamage(),
      noise: new FakeNoise(),
      getTargets: () => [],
      getSolids: () => [],
    });
    const rect = { x: 0, y: 0, width: 20, height: 20 };
    system.registerFragile(rect, 'a');
    system.registerFragile(rect, 'b');
    expect(system.getRegisteredFragileCount()).toBe(1);
    system.clearFragiles();
    expect(system.getRegisteredFragileCount()).toBe(0);
  });
});

describe('auto-dano e armadura (decisão v0.4)', () => {
  it('o operador leva o dano da própria granada e o colete reduz 25%', () => {
    const combat = new CombatSystem({ getInventory: () => withArmor(ARMOR_INSTANCE) });
    const player = new FakeTarget('player', 'player', { x: 0, y: 0 });
    const enemy = new FakeTarget('scav', 'scavenger', { x: 80, y: 0 });
    const hits: { targetId: string; damage: number }[] = [];
    gameBus.on('combat:hit', (payload) => {
      hits.push({ targetId: payload.targetId, damage: payload.damage });
    });

    const system = new ExplosionSystem({
      combat,
      noise: new FakeNoise(),
      getTargets: () => [player, enemy],
      getSolids: () => [],
    });
    const grenade = system.throwGrenade({ x: 0, y: 0, aimX: 100, aimY: 0, fuseMs: 100 });
    system.detonateNow(grenade as NonNullable<typeof grenade>);

    expect(player.damageTaken).toBeCloseTo(45, 10);
    expect(enemy.damageTaken).toBeCloseTo(30, 10);
    // As entidades repetem canDamage internamente: a explosão entra como dano
    // ambiental hostil para atravessar essa guarda.
    expect(player.lastSource).toBe('scavenger');
    expect(enemy.lastSource).toBe('player');
    expect(hits).toEqual([
      { targetId: 'player', damage: 45 },
      { targetId: 'scav', damage: 30 },
    ]);
  });

  it('sem colete o auto-dano é cheio e alvos mortos são ignorados', () => {
    const combat = new CombatSystem({ getInventory: () => withArmor(null) });
    const player = new FakeTarget('player', 'player', { x: 0, y: 0 });
    const dead = new FakeTarget('dead', 'scavenger', { x: 0, y: 0 }, 0);

    expect(combat.applyExplosionDamage(dead, 60)).toBe(false);
    expect(combat.applyExplosionDamage(player, Number.NaN)).toBe(false);
    expect(combat.applyExplosionDamage(player, 60)).toBe(true);
    expect(player.damageTaken).toBe(60);
  });
});

describe('ExplosionSystem — detonatePoint (WP0.3)', () => {
  it('reutiliza o pipeline da granada com dano/raio próprios do barril', () => {
    const near = new FakeTarget('near', 'scavenger', { x: 50, y: 0 });
    const far = new FakeTarget('far', 'corporate', { x: 400, y: 0 });
    const damage = new FakeDamage();
    const noise = new FakeNoise();
    const fragileRect = { x: -10, y: -10, width: 20, height: 20 };
    const fragileRender = new FakeRender(-10, -10, 20, 20);
    const solids = [fragileRect];
    const aiSolids = [fragileRect];
    const system = new ExplosionSystem({
      combat: damage,
      noise,
      getTargets: () => [near, far],
      getSolids: () => solids,
      world: { solids, aiSolids, renderObjects: [fragileRender] },
    });
    system.registerFragile(fragileRect, 'barricade-1');

    const detonation = system.detonatePoint(
      { x: 0, y: 0 },
      { damage: 38, radiusPx: 120 },
      { faction: 'player', noiseRadiusPx: 300 },
    );

    expect(detonation).toEqual({
      x: 0,
      y: 0,
      radiusPx: 120,
      hits: [{ id: 'near', damage: 38 * (1 - 50 / 120) }],
      destroyedSolidIds: ['barricade-1'],
    });
    expect(damage.calls).toEqual([
      { id: 'near', damage: 38 * (1 - 50 / 120) },
    ]);
    expect(noise.calls).toEqual([
      { x: 0, y: 0, faction: 'player', radius: 300 },
    ]);
    expect(explosions).toEqual([{ x: 0, y: 0, radiusPx: 120 }]);
    expect(solids).toEqual([]);
    expect(aiSolids).toEqual([]);
    expect(fragileRender.destroyed).toBe(true);
    expect(system.getLastDetonation()).toBe(detonation);

    expect(system.detonatePoint({ x: Number.NaN, y: 0 })).toBeNull();
    system.destroy();
    expect(system.detonatePoint({ x: 0, y: 0 })).toBeNull();
  });
});

describe('publishTacticalHud — API deixada para a Onda 3', () => {
  it('publica a contagem de tacticalHudMath sem reimplementar a regra', () => {
    const state = publishTacticalHud(
      grid(['item_grenade', 'item_keycard']),
      grid(['item_grenade']),
      false,
    );

    expect(state).toEqual({ grenadeCount: 2, hasKeycard: true, vaultDoorOpen: false });
    expect(gameBus.getTacticalHud()).toEqual(state);
  });
});
