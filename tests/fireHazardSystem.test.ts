/**
 * Integração headless do WP0.3: barris, óleo, fogo (DoT), luz e cadeia.
 *
 * Nenhum Phaser é carregado: o `FireHazardSystem` usa portas injetadas e o
 * `ExplosionSystem` roda exatamente como na cena (mesmo pipeline de dano).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import type { Damageable } from '../src/shared/ports';
import type { Vec2 } from '../src/shared/state';
import {
  BARREL_EXPLOSION,
  BARREL_HP,
  FIRE_TUNING,
  chainDelayMs,
  oilIgnitionDelayMs,
} from '../src/shared/fireMath';
import {
  ExplosionSystem,
  type ExplosionDamagePort,
  type ExplosionNoisePort,
} from '../src/game/systems/ExplosionSystem';
import {
  FireHazardSystem,
  type FireBarrelDefinition,
  type FireExplosionPort,
  type FireHazardSystemOptions,
} from '../src/game/systems/FireHazardSystem';

class FakeActor implements Damageable {
  readonly id: string;
  readonly faction: FactionId;
  hp = 100;
  damageReceived = 0;

  constructor(
    id: string,
    public center: Vec2,
    faction: FactionId = 'player',
  ) {
    this.id = id;
    this.faction = faction;
  }

  takeDamage(amount: number): void {
    this.damageReceived += amount;
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

class FakeDamagePort {
  readonly calls: { id: string; amount: number }[] = [];

  applyFireDamage(target: Damageable, amount: number): boolean {
    this.calls.push({ id: target.id, amount });
    target.takeDamage(amount, 'player');
    return true;
  }
}

function barrel(
  id: string,
  x: number,
  seed: number,
  y = 480,
): FireBarrelDefinition {
  return { id, roomId: 'hall-1', x, y, width: 36, height: 48, seed };
}

function oil(id: string, x: number, seed: number, y = 480) {
  return { id, roomId: 'hall-1', x, y, width: 64, height: 12, seed };
}

/** Avança em passos de no máximo 500 ms (o sistema clampa o delta). */
function advance(system: FireHazardSystem, totalMs: number): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(500, remaining);
    system.update(step);
    remaining -= step;
  }
}

interface Harness {
  readonly system: FireHazardSystem;
  readonly damage: FakeDamagePort;
  readonly actors: FakeActor[];
  readonly explosions: { x: number; y: number; radiusPx: number }[];
}

function makeHarness(
  overrides: Partial<FireHazardSystemOptions> = {},
): Harness {
  const damage = new FakeDamagePort();
  const actors: FakeActor[] = [];
  const explosions: { x: number; y: number; radiusPx: number }[] = [];
  const explode: FireExplosionPort = (center, spec) => {
    explosions.push({ x: center.x, y: center.y, radiusPx: spec.radiusPx });
  };

  const system = new FireHazardSystem({
    getActors: () => actors,
    damage,
    explode,
    ...overrides,
  });

  return { system, damage, actors, explosions };
}

beforeEach(() => {
  gameBus.clear();
});

describe('FireHazardSystem — barris explosivos', () => {
  it('leva 2 tiros de pistola, detona com dano menor que a granada e cria fogo', () => {
    const { system, explosions, damage } = makeHarness();
    const b = system.addBarrel(barrel('b1', 300, 11));
    expect(b).not.toBeNull();
    if (!b) {
      return;
    }

    expect(system.hitBarrel('desconhecido', 10)).toBe(false);
    expect(system.hitBarrel('b1', 16)).toBe(true);
    expect(b.status).toBe('idle');
    expect(b.hp).toBe(BARREL_HP - 16);

    system.hitBarrel('b1', 16);
    expect(b.status).toBe('triggered');
    expect(b.fuseMs).toBe(0);

    system.update(1);
    expect(b.status).toBe('destroyed');
    expect(explosions).toHaveLength(1);
    expect(explosions[0]).toEqual({ x: 300, y: 480, radiusPx: BARREL_EXPLOSION.radiusPx });

    const zones = system.getFireZones();
    expect(zones).toHaveLength(1);
    expect(zones[0]?.kind).toBe('barrel');
    expect(zones[0]?.radiusPx).toBe(FIRE_TUNING.barrelFireRadiusPx);

    const events = system.drainEvents();
    expect(events.some((event) => event.type === 'barrelExploded')).toBe(true);

    // O fogo ainda não tickou; dano só depois de `tickMs`.
    expect(damage.calls).toHaveLength(0);
  });

  it('adiciona barris duplicados/inválidos uma única vez', () => {
    const { system } = makeHarness();
    expect(system.addBarrel(barrel('b1', 300, 1))).not.toBeNull();
    expect(system.addBarrel(barrel('b1', 400, 2))).toBeNull();
    expect(system.addBarrel(barrel('b2', Number.NaN, 3))).toBeNull();
    expect(system.getBarrels()).toHaveLength(1);
  });

  it('reação em cadeia agenda vizinhos em 180–250 ms, determinística', () => {
    const run = () => {
      const { system, explosions } = makeHarness();
      system.addBarrel(barrel('b1', 300, 11));
      system.addBarrel(barrel('b2', 400, 22));
      system.addBarrel(barrel('b3', 700, 33));

      system.hitBarrel('b1', BARREL_HP);
      system.update(1);

      const b2 = system.getBarrels().find((entry) => entry.id === 'b2');
      const b3 = system.getBarrels().find((entry) => entry.id === 'b3');
      expect(b2?.status).toBe('triggered');
      expect(b3?.status).toBe('idle');

      // O 1º frame do update já consome 1 ms do fusível recém-agendado.
      const delay = b2?.fuseMs ?? 0;
      expect(delay).toBe(chainDelayMs(22, 0) - 1);
      expect(delay).toBeGreaterThanOrEqual(FIRE_TUNING.chainMinDelayMs - 1);
      expect(delay).toBeLessThanOrEqual(FIRE_TUNING.chainMaxDelayMs);

      system.update(delay - 1);
      expect(b2?.status).toBe('triggered');
      system.update(1);
      expect(b2?.status).toBe('destroyed');
      expect(explosions).toHaveLength(2);
      return { delay, explosions: explosions.map((entry) => ({ ...entry })) };
    };

    const first = run();
    const second = run();
    expect(first).toEqual(second);
    expect(first.delay).toBeGreaterThanOrEqual(FIRE_TUNING.chainMinDelayMs - 1);
    expect(first.delay).toBeLessThanOrEqual(FIRE_TUNING.chainMaxDelayMs);
  });
});

describe('FireHazardSystem — poças de óleo e propagação', () => {
  it('acende com atraso, propaga para poça adjacente e apaga ao fim da duração', () => {
    const { system } = makeHarness();
    system.addOilPool(oil('o1', 300, 5));
    system.addOilPool(oil('o2', 350, 6));

    expect(system.igniteOilAt({ x: 300, y: 480 }, 8)).toBe(1);
    expect(system.igniteOilAt({ x: 300, y: 480 }, 8)).toBe(0);

    const o1 = system.getOilPools()[0];
    const o2 = system.getOilPools()[1];
    expect(o1?.pendingIgniteMs).toBe(oilIgnitionDelayMs(5));

    advance(system, oilIgnitionDelayMs(5));
    expect(o1?.burning).toBe(true);
    expect(system.getFireZones()).toHaveLength(1);
    expect(o2?.burning).toBe(false);

    // Um tick de fogo propaga para a poça vizinha sobreposta.
    advance(system, FIRE_TUNING.tickMs);
    expect(o2?.pendingIgniteMs).not.toBeNull();

    advance(system, oilIgnitionDelayMs(6));
    expect(o2?.burning).toBe(true);
    expect(system.getFireZones()).toHaveLength(2);
    expect(o1?.burnDurationMs).toBeGreaterThanOrEqual(6000);
    expect(o1?.burnDurationMs).toBeLessThanOrEqual(8000);

    advance(system, 9000);
    expect(system.getFireZones()).toHaveLength(0);
    expect(o1?.burning).toBe(false);
    expect(o2?.burning).toBe(false);
    expect(system.getLightPoints()).toHaveLength(0);
  });

  it('não acende poças fora do raio', () => {
    const { system } = makeHarness();
    system.addOilPool(oil('o1', 300, 5));
    system.addOilPool(oil('o2', 900, 6));

    expect(system.igniteOilAt({ x: 300, y: 480 }, 10)).toBe(1);
    expect(system.getOilPools()[1]?.pendingIgniteMs).toBeNull();
  });
});

describe('FireHazardSystem — dano contínuo (DoT)', () => {
  it('fere jogador/inimigo no raio a cada tick, com falloff e banda vertical', () => {
    const { system, actors, damage } = makeHarness();
    const near = new FakeActor('near', { x: 300, y: 455 });
    const enemyNear = new FakeActor('enemyNear', { x: 310, y: 455 }, 'scavenger');
    const platform = new FakeActor('platform', { x: 300, y: 407 }, 'scavenger');
    const far = new FakeActor('far', { x: 1200, y: 455 }, 'scavenger');
    actors.push(near, enemyNear, platform, far);

    system.addOilPool(oil('o1', 300, 5));
    system.igniteOilAt({ x: 300, y: 480 }, 5);
    advance(system, oilIgnitionDelayMs(5) + FIRE_TUNING.tickMs);

    expect(near.damageReceived).toBeGreaterThan(0);
    // Fogo amigo tático: inimigos também queimam.
    expect(enemyNear.damageReceived).toBeGreaterThan(0);
    expect(platform.damageReceived).toBe(0);
    expect(far.damageReceived).toBe(0);
    const first = near.damageReceived;

    advance(system, FIRE_TUNING.tickMs);
    expect(near.damageReceived).toBeGreaterThan(first);
    // O port de dano é o único caminho: nada aplicado diretamente.
    expect(damage.calls.some((call) => call.id === 'near')).toBe(true);
  });

  it('targetDamageMultiplier escala apenas o alvo configurado (×0,75)', () => {
    const { system, actors } = makeHarness({
      targetDamageMultiplier: (target) => (target.id === 'player' ? 0.75 : 1),
    });
    const player = new FakeActor('player', { x: 300, y: 455 });
    const enemy = new FakeActor('enemy', { x: 300, y: 455 }, 'scavenger');
    actors.push(player, enemy);
    system.addOilPool(oil('o1', 300, 5));
    system.igniteOilAt({ x: 300, y: 480 }, 5);
    advance(system, oilIgnitionDelayMs(5) + FIRE_TUNING.tickMs);

    expect(player.damageReceived).toBeGreaterThan(0);
    expect(enemy.damageReceived).toBeGreaterThan(0);
    expect(player.damageReceived / enemy.damageReceived).toBeCloseTo(0.75, 10);
  });

  it('queima barris dentro da zona (fogo detona barril)', () => {
    const { system } = makeHarness();
    const b = system.addBarrel(barrel('b1', 320, 9));
    system.addOilPool(oil('o1', 300, 5));

    system.igniteOilAt({ x: 300, y: 480 }, 5);
    advance(system, oilIgnitionDelayMs(5) + FIRE_TUNING.tickMs);
    expect(b?.hp).toBeLessThan(BARREL_HP);

    // Fogo continuado destrói e detona o barril.
    advance(system, FIRE_TUNING.tickMs * 12);
    expect(b?.status).toBe('destroyed');
  });
});

describe('FireHazardSystem — luz, projéteis e explosões', () => {
  it('expõe intensidade 0..1 para o crepitar procedural (áudio)', () => {
    const { system } = makeHarness();
    expect(system.getFireIntensity()).toBe(0);

    const a = system.addOilPool(oil('o1', 200, 31));
    const b = system.addOilPool(oil('o2', 400, 32));
    expect(a && b).toBeTruthy();

    system.igniteOilAt({ x: 200, y: 480 }, 400);
    advance(system, 400);

    const zones = system.getFireZones();
    expect(zones.length).toBeGreaterThan(0);
    expect(system.getFireIntensity()).toBeCloseTo(
      Math.min(1, zones.length / 3),
      10,
    );
  });

  it('expõe pontos de luz âmbar oscilantes enquanto o fogo queima', () => {
    const { system } = makeHarness();
    system.addOilPool(oil('o1', 300, 5));
    system.igniteOilAt({ x: 300, y: 480 }, 5);
    advance(system, oilIgnitionDelayMs(5));
    // Espera o fade-in da chama/luz (600 ms) antes de medir o pulso.
    advance(system, 700);

    const first = system.getLightPoints();
    expect(first).toHaveLength(1);
    expect(first[0]?.x).toBe(300);
    expect(first[0]?.alpha).toBeGreaterThan(0.8);
    expect(first[0]?.alpha).toBeLessThanOrEqual(1);

    const alphas = new Set<number>();
    for (const step of [100, 100, 100, 100, 100]) {
      system.update(step);
      alphas.add(system.getLightPoints()[0]?.alpha ?? 0);
    }
    expect(alphas.size).toBeGreaterThan(1);
  });

  it('expõe AABB neutra do barril para projéteis de qualquer facção', () => {
    const { system } = makeHarness();
    system.addBarrel(barrel('b1', 300, 1));

    expect(system.getProjectileTargets()).toEqual([
      {
        id: 'b1',
        faction: 'corporate',
        neutral: true,
        x: 282,
        y: 432,
        width: 36,
        height: 48,
      },
    ]);

    system.hitBarrel('b1', BARREL_HP);
    system.update(1);
    expect(system.getProjectileTargets()).toEqual([]);
  });

  it('explosão real (granada) danifica o barril e dispara a cadeia pelo pipeline existente', () => {
    let explosion: ExplosionSystem | null = null;
    const damage = new FakeDamagePort();
    const actor = new FakeActor('player', { x: 2000, y: 400 });
    const explosions: { x: number; y: number; radiusPx: number }[] = [];
    const combatCalls: { id: string; amount: number }[] = [];

    const combat: ExplosionDamagePort = {
      applyExplosionDamage(target: Damageable, amount: number): boolean {
        combatCalls.push({ id: target.id, amount });
        target.takeDamage(amount, 'player');
        return true;
      },
    };
    const noise: ExplosionNoisePort = {
      emitExplosion(): void {
        // ruído validado em outro teste; aqui só evita o default do sistema
      },
    };

    const system = new FireHazardSystem({
      getActors: () => [actor],
      damage,
      explode: (center, spec, faction) =>
        explosion?.detonatePoint(center, spec, { faction })?.destroyedSolidIds ?? [],
    });

    system.addBarrel(barrel('b1', 300, 11));
    system.addBarrel(barrel('b2', 400, 22));
    system.addOilPool(oil('o1', 340, 7));

    explosion = new ExplosionSystem({
      combat,
      noise,
      getTargets: () => system.getExplosionTargets(),
      getSolids: () => [],
    });

    const eventRadii: number[] = [];
    gameBus.on('combat:explosion', (event) => eventRadii.push(event.radiusPx));

    explosion.detonatePoint({ x: 300, y: 456 }, { damage: 60, radiusPx: 160 });

    const b1 = system.getBarrels().find((entry) => entry.id === 'b1');
    const b2 = system.getBarrels().find((entry) => entry.id === 'b2');
    expect(b1?.status).toBe('triggered');
    expect(b2?.hp).toBeLessThan(BARREL_HP);

    system.update(1);
    expect(b1?.status).toBe('destroyed');
    expect(eventRadii).toContain(BARREL_EXPLOSION.radiusPx);
    // Óleo vizinho da detonação foi agendado.
    expect(system.getOilPools()[0]?.pendingIgniteMs).not.toBeNull();

    advance(system, FIRE_TUNING.chainMaxDelayMs + 1);
    expect(b2?.status).toBe('destroyed');
    expect(combatCalls.some((call) => call.id === 'b1')).toBe(true);
    expect(combatCalls.some((call) => call.id === 'b2')).toBe(true);

    explosion.destroy();
  });

  it('clear/destroy são idempotentes', () => {
    const { system } = makeHarness();
    system.addBarrel(barrel('b1', 300, 1));
    system.clear();
    expect(system.getBarrels()).toHaveLength(0);
    expect(system.getOilPools()).toHaveLength(0);
    system.destroy();
    system.destroy();
    expect(system.addBarrel(barrel('b2', 300, 2))).toBeNull();
    expect(system.hitBarrel('b1', 1)).toBe(false);
  });
});
