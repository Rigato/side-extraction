/**
 * Integração headless dos hazards exclusivos de bioma (WP2.3 — C2).
 *
 * Nenhum Phaser é carregado: o `BiomeHazardSystem` usa portas injetadas
 * (`getActors`, `applyDamage`, `getGasResistance`, `emitNoise`, `shake`).
 */
import { describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import {
  BIOME_HAZARD_DAMAGE,
  GLASS_HAZARD_TUNING,
  hazardSfxCadenceMs,
  type BiomeHazardKind,
  type BiomeHazardZoneDefinition,
} from '../src/shared/biomeHazardMath';
import type { Damageable } from '../src/shared/ports';
import type { Vec2 } from '../src/shared/state';
import {
  BiomeHazardSystem,
  type BiomeHazardActorMotion,
  type BiomeHazardEvent,
  type BiomeHazardSystemOptions,
} from '../src/game/systems/BiomeHazardSystem';

class FakeActor implements Damageable {
  readonly id: string;
  readonly faction: FactionId;
  hp = 100;
  damageReceived = 0;

  constructor(id: string, public center: Vec2, faction: FactionId = 'player') {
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

interface DamageCall {
  readonly id: string;
  readonly amount: number;
  readonly kind: BiomeHazardKind;
}

interface Harness {
  readonly system: BiomeHazardSystem;
  readonly actors: FakeActor[];
  readonly damageCalls: DamageCall[];
  readonly noises: { x: number; y: number; radius: number; faction: FactionId }[];
  readonly shakes: { intensity: number; durationMs: number }[];
  readonly slows: { id: string; durationMs: number; factor: number }[];
  readonly resistance: Map<string, number>;
  active: boolean;
  motion: BiomeHazardActorMotion | null;
}

function makeHarness(
  overrides: Partial<BiomeHazardSystemOptions> = {},
): Harness {
  const actors: FakeActor[] = [];
  const damageCalls: DamageCall[] = [];
  const noises: Harness['noises'] = [];
  const shakes: Harness['shakes'] = [];
  const slows: Harness['slows'] = [];
  const resistance = new Map<string, number>();

  const harness = {
    actors,
    damageCalls,
    noises,
    shakes,
    slows,
    resistance,
    active: true,
    motion: { grounded: true, speedPx: 360, crouching: false },
  } as unknown as Harness;

  const system = new BiomeHazardSystem({
    getActors: () => actors,
    applyDamage: (target, amount, kind) => {
      if (!target.isAlive()) {
        return false;
      }
      damageCalls.push({ id: target.id, amount, kind });
      target.takeDamage(amount, 'scavenger');
      return true;
    },
    getGasResistance: (target) => resistance.get(target.id) ?? 0,
    emitNoise: (x, y, radius, faction) => {
      noises.push({ x, y, radius, faction });
    },
    shake: (intensity, durationMs) => {
      shakes.push({ intensity, durationMs });
    },
    isGameplayActive: () => harness.active,
    getMotion: (target) =>
      target.id === 'player' ? harness.motion : null,
    applySlow: (target, durationMs, factor) => {
      slows.push({ id: target.id, durationMs, factor });
    },
    ...overrides,
  });

  (harness as { system: BiomeHazardSystem }).system = system;
  return harness;
}

function zone(
  overrides: Partial<BiomeHazardZoneDefinition> = {},
): BiomeHazardZoneDefinition {
  return {
    id: 'hazard-z1',
    biome: 'metro',
    roomId: 'corridor-1',
    kind: 'electrified_water',
    x: 300,
    y: 480,
    widthPx: 64,
    heightPx: 14,
    radiusPx: 32,
    seed: 17,
    phaseOffsetMs: 0,
    ...overrides,
  };
}

/** Avança em passos de <= 50 ms para não depender do clamp de 500 ms. */
function advanceBy(system: BiomeHazardSystem, totalMs: number): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(50, remaining);
    system.update(step);
    remaining -= step;
  }
}

function advanceTo(system: BiomeHazardSystem, targetMs: number): void {
  const delta = targetMs - system.getElapsedMs();
  if (delta > 0) {
    advanceBy(system, delta);
  }
}

function eventsOf(
  events: readonly BiomeHazardEvent[],
  type: BiomeHazardEvent['type'],
): BiomeHazardEvent[] {
  return events.filter((event) => event.type === type);
}

describe('BiomeHazardSystem — validação e cadastro', () => {
  it('aceita zona válida uma única vez e rejeita inválidas', () => {
    const { system } = makeHarness();
    expect(system.addZone(zone())).not.toBeNull();
    expect(system.addZone(zone())).toBeNull();
    expect(system.addZone(zone({ id: 'bad-x', x: Number.NaN }))).toBeNull();
    expect(system.addZone(zone({ id: 'bad-r', radiusPx: 0 }))).toBeNull();
    expect(system.getZones()).toHaveLength(1);
    expect(system.getZones()[0]?.phase).toBe('idle');
  });

  it('gás nasce persistente e cacos nascem intactos', () => {
    const { system } = makeHarness();
    system.addZone(zone({ id: 'g1', kind: 'toxic_gas', biome: 'labs' }));
    system.addZone(zone({ id: 'v1', kind: 'broken_glass', biome: 'mall' }));
    expect(system.getZones()[0]?.phase).toBe('persistent');
    expect(system.getZones()[1]?.phase).toBe('intact');
    expect(system.getZones()[1]?.shattered).toBe(false);
  });

  it('clear/destroy limpam estado de forma idempotente', () => {
    const { system } = makeHarness();
    system.addZone(zone());
    system.update(16);
    system.clear();
    expect(system.getZones()).toHaveLength(0);
    expect(system.getElapsedMs()).toBe(0);
    system.destroy();
    system.destroy();
    expect(system.addZone(zone())).toBeNull();
  });
});

describe('BiomeHazardSystem — água eletrificada (metro)', () => {
  it('telegrafa, entra em shock, aplica DoT/lentidão em player e inimigos e reseta no cooldown', () => {
    const harness = makeHarness();
    const { system, actors, damageCalls, shakes, slows } = harness;
    const water = zone();
    system.addZone(water);

    const player = new FakeActor('player', { x: 300, y: 460 }, 'player');
    const enemy = new FakeActor('scav', { x: 306, y: 460 }, 'scavenger');
    const farEnemy = new FakeActor('far', { x: 600, y: 460 }, 'scavenger');
    actors.push(player, enemy, farEnemy);

    // idle + telegraph ainda não ferem.
    advanceTo(system, 2800);
    expect(system.getZones()[0]?.phase).toBe('telegraph');
    expect(damageCalls).toHaveLength(0);
    expect(system.drainEvents().some((event) => event.type === 'waterShock')).toBe(false);

    // Entra em shock aos 2950 ms.
    advanceTo(system, 3000);
    expect(system.getZones()[0]?.phase).toBe('shock');
    const shockEvents = system.drainEvents();
    expect(eventsOf(shockEvents, 'waterShock')).toHaveLength(1);
    expect(shakes.length).toBeGreaterThan(0);

    // Tick de 460 ms dentro da janela de shock (620 ms).
    advanceTo(system, 3500);
    expect(damageCalls).toHaveLength(2);
    const playerCall = damageCalls.find((call) => call.id === 'player');
    const enemyCall = damageCalls.find((call) => call.id === 'scav');
    expect(playerCall?.kind).toBe('electrified_water');
    expect(playerCall?.amount).toBeCloseTo(BIOME_HAZARD_DAMAGE.electrified_water.tickDamage, 5);
    expect(enemyCall?.amount).toBeGreaterThan(0);
    expect(damageCalls.some((call) => call.id === 'far')).toBe(false);
    expect(slows.map((slow) => slow.id).sort()).toEqual(['player', 'scav']);
    expect(slows[0]?.durationMs).toBe(BIOME_HAZARD_DAMAGE.electrified_water.slowDurationMs);
    expect(slows[0]?.factor).toBe(BIOME_HAZARD_DAMAGE.electrified_water.slowFactor);

    // Cooldown: não há segundo tick no mesmo shock.
    advanceTo(system, 3800);
    expect(system.getZones()[0]?.phase).toBe('cooldown');
    expect(damageCalls).toHaveLength(2);

    const hitEvents = eventsOf(system.drainEvents(), 'hazardHit');
    expect(hitEvents.length).toBeGreaterThanOrEqual(2);
    expect(player.hp).toBe(100 - BIOME_HAZARD_DAMAGE.electrified_water.tickDamage);
  });

  it('targetDamageMultiplier escala água eletrificada apenas no alvo configurado', () => {
    const harness = makeHarness({
      targetDamageMultiplier: (target) => (target.id === 'player' ? 0.75 : 1),
    });
    const { system, actors } = harness;
    system.addZone(zone());
    const player = new FakeActor('player', { x: 300, y: 460 }, 'player');
    const enemy = new FakeActor('enemy', { x: 300, y: 460 }, 'scavenger');
    actors.push(player, enemy);
    advanceTo(system, 3000);
    advanceBy(system, 1000);

    const playerCall = harness.damageCalls.find((call) => call.id === 'player');
    const enemyCall = harness.damageCalls.find((call) => call.id === 'enemy');
    expect(playerCall?.amount).toBeGreaterThan(0);
    expect(enemyCall?.amount).toBeGreaterThan(0);
    expect((playerCall?.amount ?? 0) / (enemyCall?.amount ?? 1)).toBeCloseTo(
      0.75,
      10,
    );
  });

  it('update congela durante a pausa de UI (modo != game)', () => {
    const harness = makeHarness();
    const { system, actors } = harness;
    system.addZone(zone());
    actors.push(new FakeActor('player', { x: 300, y: 460 }, 'player'));
    advanceTo(system, 3000);
    expect(system.getZones()[0]?.phase).toBe('shock');

    harness.active = false;
    const elapsedBefore = system.getElapsedMs();
    advanceBy(system, 1500);
    expect(system.getElapsedMs()).toBe(elapsedBefore);
    expect(system.getZones()[0]?.phase).toBe('shock');
    expect(harness.damageCalls).toHaveLength(0);

    harness.active = true;
    advanceBy(system, 500);
    expect(harness.damageCalls.length).toBeGreaterThan(0);
  });

  it('getLightPoints devolve luz ciano com alpha de telegrafia/shock', () => {
    const harness = makeHarness();
    const { system } = harness;
    system.addZone(zone());
    advanceTo(system, 100);
    const idlePoint = system.getLightPoints()[0];
    expect(idlePoint?.color).toBe(0x22d3ee);
    expect(idlePoint?.alpha).toBeGreaterThan(0);

    advanceTo(system, 1200);
    const idleLater = system.getLightPoints()[0]?.alpha ?? 0;
    advanceTo(system, 3000);
    expect(system.getZones()[0]?.phase).toBe('shock');
    const shockPoint = system.getLightPoints()[0];
    expect(shockPoint?.alpha).toBeGreaterThan(idleLater);
    expect(shockPoint?.color).toBe(0x22d3ee);
  });
});

describe('BiomeHazardSystem — gás tóxico (labs) e máscara', () => {
  it('aplica DoT periódico a player e inimigos dentro da nuvem', () => {
    const harness = makeHarness();
    const { system, actors } = harness;
    system.addZone(zone({ id: 'g1', kind: 'toxic_gas', biome: 'labs', phaseOffsetMs: 0 }));
    actors.push(
      new FakeActor('player', { x: 300, y: 460 }, 'player'),
      new FakeActor('mutant', { x: 304, y: 462 }, 'scavenger'),
      new FakeActor('outside', { x: 520, y: 460 }, 'scavenger'),
    );

    advanceBy(system, 500);
    expect(harness.damageCalls.map((call) => call.id).sort()).toEqual([
      'mutant',
      'player',
    ]);
    for (const call of harness.damageCalls) {
      expect(call.kind).toBe('toxic_gas');
      expect(call.amount).toBeGreaterThan(0);
      expect(call.amount).toBeLessThanOrEqual(
        BIOME_HAZARD_DAMAGE.toxic_gas.tickDamage,
      );
    }
    const playerCall = harness.damageCalls.find((call) => call.id === 'player');
    expect(playerCall?.amount).toBeCloseTo(
      BIOME_HAZARD_DAMAGE.toxic_gas.tickDamage,
      5,
    );
    expect(system.getZones()[0]?.phase).toBe('persistent');

    // Próximo tick (480 ms) entrega mais dano.
    const firstCount = harness.damageCalls.length;
    advanceBy(system, 500);
    expect(harness.damageCalls.length).toBe(firstCount * 2);
  });

  it('máscara de gás (0.85) e resistência 1 anulam o dano; 0.5 reduz pela metade', () => {
    for (const [resist, expected] of [
      [0, 9],
      [0.5, 4.5],
      [0.85, 0],
      [1, 0],
    ] as const) {
      const harness = makeHarness();
      harness.resistance.set('player', resist);
      harness.system.addZone(zone({ id: 'g1', kind: 'toxic_gas', biome: 'labs' }));
      const player = new FakeActor('player', { x: 300, y: 460 }, 'player');
      harness.actors.push(player);

      advanceBy(harness.system, 500);
      const playerCalls = harness.damageCalls.filter((call) => call.id === 'player');
      if (expected === 0) {
        expect(playerCalls, `resist=${resist}`).toHaveLength(0);
        expect(player.hp).toBe(100);
      } else {
        expect(playerCalls, `resist=${resist}`).toHaveLength(1);
        expect(playerCalls[0]?.amount).toBeCloseTo(expected, 5);
      }
    }
  });

  it('emite gasHiss na cadência pura de áudio enquanto há exposição', () => {
    const harness = makeHarness();
    const { system } = harness;
    system.addZone(zone({ id: 'g1', kind: 'toxic_gas', biome: 'labs' }));
    harness.actors.push(new FakeActor('player', { x: 300, y: 460 }, 'player'));

    system.update(50);
    const first = eventsOf(system.drainEvents(), 'gasHiss');
    expect(first).toHaveLength(1);
    expect(first[0]?.kind).toBe('toxic_gas');

    // Dentro da janela de 900 ms não repete.
    advanceBy(system, 200);
    expect(eventsOf(system.drainEvents(), 'gasHiss')).toHaveLength(0);

    advanceBy(system, hazardSfxCadenceMs('gas_hiss'));
    expect(eventsOf(system.drainEvents(), 'gasHiss')).toHaveLength(1);
  });
});

describe('BiomeHazardSystem — cacos de vidro (mall)', () => {
  it('quebra uma única vez com ruído alto + dano leve no jogador', () => {
    const harness = makeHarness();
    const { system, actors, noises, damageCalls, shakes } = harness;
    system.addZone(
      zone({
        id: 'v1',
        kind: 'broken_glass',
        biome: 'mall',
        phaseOffsetMs: 0,
        widthPx: 64,
        heightPx: 10,
        radiusPx: 32,
      }),
    );
    actors.push(
      new FakeActor('player', { x: 300, y: 460 }, 'player'),
      // Inimigo sobre os cacos não quebra nem se fere.
      new FakeActor('scav', { x: 300, y: 460 }, 'scavenger'),
    );

    system.update(16);
    const zoneState = system.getZones()[0];
    expect(zoneState?.shattered).toBe(true);
    expect(zoneState?.phase).toBe('shattered');
    expect(noises).toHaveLength(1);
    expect(noises[0]?.radius).toBe(GLASS_HAZARD_TUNING.shatterNoiseRadiusPx);
    expect(noises[0]?.faction).toBe('player');
    expect(shakes).toHaveLength(1);

    expect(damageCalls).toHaveLength(1);
    expect(damageCalls[0]).toEqual({
      id: 'player',
      amount: GLASS_HAZARD_TUNING.shatterDamage,
      kind: 'broken_glass',
    });

    const events = system.drainEvents();
    expect(eventsOf(events, 'glassShattered')).toHaveLength(1);
    expect(eventsOf(events, 'glassShattered')[0]).toMatchObject({
      zoneId: 'v1',
      noiseRadiusPx: GLASS_HAZARD_TUNING.shatterNoiseRadiusPx,
    });

    // Novo update no mesmo frame/estado não quebra de novo.
    system.update(16);
    expect(eventsOf(system.drainEvents(), 'glassShattered')).toHaveLength(0);
  });

  it('só o jogador aciona os cacos (inimigo não quebra)', () => {
    const harness = makeHarness();
    const { system, actors, noises, damageCalls } = harness;
    system.addZone(zone({ id: 'v1', kind: 'broken_glass', biome: 'mall' }));
    actors.push(new FakeActor('scav', { x: 300, y: 460 }, 'scavenger'));

    advanceBy(system, 500);
    expect(system.getZones()[0]?.shattered).toBe(false);
    expect(noises).toHaveLength(0);
    expect(damageCalls).toHaveLength(0);
  });

  it('não dispara no ar (grounded=false)', () => {
    const harness = makeHarness();
    const { system, actors, noises } = harness;
    harness.motion = { grounded: false, speedPx: 360, crouching: false };
    system.addZone(zone({ id: 'v1', kind: 'broken_glass', biome: 'mall' }));
    actors.push(new FakeActor('player', { x: 300, y: 460 }, 'player'));

    advanceBy(system, 500);
    expect(system.getZones()[0]?.shattered).toBe(false);
    expect(noises).toHaveLength(0);
  });

  it('correndo sobre cacos quebrados gera ruído 520 px na cadência e tick de dano', () => {
    const harness = makeHarness();
    const { system, actors, noises, damageCalls } = harness;
    system.addZone(zone({ id: 'v1', kind: 'broken_glass', biome: 'mall' }));
    actors.push(new FakeActor('player', { x: 300, y: 460 }, 'player'));

    system.update(16); // quebra
    expect(damageCalls).toHaveLength(1);
    system.drainEvents();
    noises.length = 0;

    // 380 ms depois do shatter: ruído de cacos correndo.
    advanceBy(system, GLASS_HAZARD_TUNING.noiseCadenceMs);
    expect(noises).toHaveLength(1);
    expect(noises[0]?.radius).toBe(GLASS_HAZARD_TUNING.runNoiseRadiusPx);
    const stepped = eventsOf(system.drainEvents(), 'glassStepped');
    expect(stepped).toHaveLength(1);
    expect(stepped[0]).toMatchObject({ running: true });

    // Completa > 460 ms totais desde o shatter: segundo dano leve.
    advanceBy(system, 120);
    const shardHits = damageCalls.filter((call) => call.kind === 'broken_glass');
    expect(shardHits.length).toBeGreaterThanOrEqual(2);
    expect(shardHits[shardHits.length - 1]?.amount).toBeGreaterThan(0);
    expect(shardHits[shardHits.length - 1]?.amount).toBeLessThan(
      GLASS_HAZARD_TUNING.shatterDamage,
    );
  });

  it('andando devolve ruído menor que correndo', () => {
    const harness = makeHarness();
    const { system, actors, noises } = harness;
    harness.motion = { grounded: true, speedPx: 120, crouching: false };
    system.addZone(zone({ id: 'v1', kind: 'broken_glass', biome: 'mall' }));
    actors.push(new FakeActor('player', { x: 300, y: 460 }, 'player'));

    system.update(16);
    system.drainEvents();
    noises.length = 0;
    advanceBy(system, GLASS_HAZARD_TUNING.noiseCadenceMs);
    expect(noises).toHaveLength(1);
    expect(noises[0]?.radius).toBe(GLASS_HAZARD_TUNING.walkNoiseRadiusPx);
    const stepped = eventsOf(system.drainEvents(), 'glassStepped');
    expect(stepped[0]).toMatchObject({ running: false });
  });
});
