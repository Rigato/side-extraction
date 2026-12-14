/**
 * Integração headless das anomalias (WP2.2): ciclo, dano por tick, efeitos,
 * pausa, eventos, luz e view. Nenhum Phaser é carregado.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  ANOMALY_CYCLES,
  ANOMALY_DAMAGE,
  ANOMALY_LIGHT_TINT,
  anomalyCycleDurationMs,
  generateAnomalyZones,
  type AnomalyKind,
  type AnomalyZoneDefinition,
} from '../src/shared/anomalyMath';
import type { FactionId } from '../src/shared/combat';
import type { Damageable } from '../src/shared/ports';
import type { Vec2 } from '../src/shared/state';
import {
  AnomalySystem,
  type AnomalyDamagePort,
  type AnomalyEffectPort,
  type AnomalyEvent,
  type AnomalySystemOptions,
} from '../src/game/systems/AnomalySystem';

class FakeActor implements Damageable {
  hp = 100;
  readonly hits: number[] = [];

  constructor(
    readonly id: string,
    public center: Vec2,
    readonly faction: FactionId = 'player',
  ) {}

  takeDamage(amount: number): void {
    this.hits.push(amount);
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

class FakeDamagePort implements AnomalyDamagePort {
  readonly calls: { id: string; amount: number }[] = [];
  blocked = false;

  applyAnomalyDamage(target: Damageable, amount: number): boolean {
    if (this.blocked) {
      return false;
    }
    this.calls.push({ id: target.id, amount });
    target.takeDamage(amount, 'player');
    return true;
  }
}

function zone(
  id: string,
  x: number,
  kind: AnomalyKind = 'electric',
  seed = 7,
): AnomalyZoneDefinition {
  return {
    id,
    roomId: 'hall-a',
    kind,
    x,
    y: 480,
    radiusPx: ANOMALY_DAMAGE[kind].radiusPx,
    seed,
    phaseOffsetMs: 0,
  };
}

function advance(system: AnomalySystem, totalMs: number): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(100, remaining);
    system.update(step);
    remaining -= step;
  }
}

interface Harness {
  readonly system: AnomalySystem;
  readonly damage: FakeDamagePort;
  readonly effects: {
    slow: { id: string; durationMs: number; factor: number }[];
    burn: { id: string; durationMs: number; tickDamage: number }[];
  };
  readonly actors: FakeActor[];
}

function makeHarness(overrides: Partial<AnomalySystemOptions> = {}): Harness {
  const damage = new FakeDamagePort();
  const actors: FakeActor[] = [];
  const slow: { id: string; durationMs: number; factor: number }[] = [];
  const burn: { id: string; durationMs: number; tickDamage: number }[] = [];
  const effects: AnomalyEffectPort = {
    applySlow(target, durationMs, factor) {
      slow.push({ id: target.id, durationMs, factor });
    },
    applyBurn(target, durationMs, tickDamage) {
      burn.push({ id: target.id, durationMs, tickDamage });
    },
  };

  const system = new AnomalySystem({
    getActors: () => actors,
    damage,
    effects,
    ...overrides,
  });
  return { system, damage, effects: { slow, burn }, actors };
}

/** Tempo até o início da active (offset 0). */
function untilActive(kind: AnomalyKind): number {
  const cycle = ANOMALY_CYCLES[kind];
  return cycle.idleMs + cycle.telegraphMs;
}

describe('AnomalySystem — ciclo e eventos', () => {
  it('idle → telegraph → active → cooldown com eventos drenáveis', () => {
    const { system } = makeHarness();
    expect(system.addZone(zone('z1', 300))).not.toBeNull();
    expect(system.getZones()[0]?.phase).toBe('idle');
    expect(system.drainEvents()).toEqual([]);

    advance(system, ANOMALY_CYCLES.electric.idleMs + 10);
    expect(system.getZones()[0]?.phase).toBe('telegraph');

    advance(system, ANOMALY_CYCLES.electric.telegraphMs);
    expect(system.getZones()[0]?.phase).toBe('active');

    advance(system, ANOMALY_CYCLES.electric.activeMs + 10);
    expect(system.getZones()[0]?.phase).toBe('cooldown');

    const events = system.drainEvents();
    const kinds = events.map((event) => event.type);
    expect(kinds).toContain('anomalyArmed');
    expect(kinds).toContain('anomalyDischarged');
    expect(kinds).toContain('anomalyCooldown');
    expect(system.drainEvents()).toEqual([]);

    const discharge = events.find(
      (event): event is Extract<AnomalyEvent, { type: 'anomalyDischarged' }> =>
        event.type === 'anomalyDischarged',
    );
    expect(discharge?.zoneId).toBe('z1');
    expect(discharge?.kind).toBe('electric');
    expect(discharge?.x).toBe(300);
  });

  it('rejeita zonas duplicadas/inválidas e é idempotente em clear/destroy', () => {
    const { system } = makeHarness();
    expect(system.addZone(zone('z1', 300))).not.toBeNull();
    expect(system.addZone(zone('z1', 400))).toBeNull();
    expect(system.addZone(zone('bad', Number.NaN))).toBeNull();
    expect(system.getZones()).toHaveLength(1);

    system.clear();
    expect(system.getZones()).toHaveLength(0);
    expect(system.getElapsedMs()).toBe(0);
    system.destroy();
    system.destroy();
    expect(system.addZone(zone('z2', 300))).toBeNull();
    expect(system.update(100)).toBeUndefined();
  });
});

describe('AnomalySystem — dano, ticks e efeitos', () => {
  it('fere jogador e inimigos no raio, com falloff, e ignora quem está fora', () => {
    const { system, damage, actors } = makeHarness();
    const player = new FakeActor('near', { x: 305, y: 455 });
    const enemy = new FakeActor('enemyNear', { x: 330, y: 455 }, 'scavenger');
    const far = new FakeActor('far', { x: 1200, y: 455 }, 'scavenger');
    actors.push(player, enemy, far);
    system.addZone(zone('z1', 300));

    advance(system, untilActive('electric') + ANOMALY_CYCLES.electric.tickMs);
    expect(player.hp).toBeLessThan(100);
    expect(enemy.hp).toBeLessThan(100);
    expect(far.hp).toBe(100);
    expect(player.hits[0]).toBeGreaterThan(enemy.hits[0] ?? 0);
    expect(damage.calls.some((call) => call.id === 'near')).toBe(true);
    expect(damage.calls.some((call) => call.id === 'enemyNear')).toBe(true);
  });

  it('targetDamageMultiplier escala o dano por alvo (×0,75 no jogador)', () => {
    const { system, actors } = makeHarness({
      targetDamageMultiplier: (target) => (target.id === 'player' ? 0.75 : 1),
    });
    const player = new FakeActor('player', { x: 300, y: 455 });
    const enemy = new FakeActor('enemy', { x: 300, y: 455 }, 'scavenger');
    actors.push(player, enemy);
    system.addZone(zone('z1', 300));

    advance(system, untilActive('electric') + ANOMALY_CYCLES.electric.tickMs);
    expect(player.hits[0]).toBeGreaterThan(0);
    expect(enemy.hits[0]).toBeGreaterThan(0);
    expect((player.hits[0] ?? 0) / (enemy.hits[0] ?? 1)).toBeCloseTo(0.75, 10);
  });

  it('aplica no máximo um tick por janela e respeita o port de dano', () => {
    const { system, damage, actors } = makeHarness();
    const player = new FakeActor('player', { x: 300, y: 455 });
    actors.push(player);
    system.addZone(zone('z1', 300));

    // Bloqueio do combate (i-frame) não conta como acerto nem dispara efeito.
    damage.blocked = true;
    advance(system, untilActive('electric') + ANOMALY_CYCLES.electric.tickMs);
    expect(player.hits).toHaveLength(0);

    // Um ciclo depois, com o port liberado, exatamente um tick é entregue.
    damage.blocked = false;
    advance(system, anomalyCycleDurationMs('electric'));
    expect(player.hits).toHaveLength(1);
  });

  it('elétrica aplica lentidão e térmica aplica queimadura/DoT', () => {
    const electric = makeHarness();
    electric.actors.push(new FakeActor('player', { x: 300, y: 455 }));
    electric.system.addZone(zone('electric', 300, 'electric'));
    advance(electric.system, untilActive('electric') + ANOMALY_CYCLES.electric.tickMs);
    expect(electric.effects.slow).toHaveLength(1);
    expect(electric.effects.slow[0]?.id).toBe('player');
    expect(electric.effects.slow[0]?.factor).toBe(
      ANOMALY_DAMAGE.electric.slowFactor,
    );
    expect(electric.effects.burn).toHaveLength(0);

    const thermal = makeHarness();
    thermal.actors.push(new FakeActor('player', { x: 300, y: 455 }));
    thermal.system.addZone(zone('thermal', 300, 'thermal'));
    advance(thermal.system, untilActive('thermal') + ANOMALY_CYCLES.thermal.tickMs);
    expect(thermal.effects.burn).toHaveLength(1);
    expect(thermal.effects.burn[0]?.tickDamage).toBe(
      ANOMALY_DAMAGE.thermal.burnTickDamage,
    );
    expect(thermal.effects.slow).toHaveLength(0);
  });

  it('não empilha dano de duas zonas sobrepostas no mesmo alvo', () => {
    const { system, actors } = makeHarness();
    const player = new FakeActor('player', { x: 300, y: 455 });
    actors.push(player);
    system.addZone(zone('z1', 300, 'electric', 11));
    system.addZone(zone('z2', 304, 'electric', 12));
    expect(system.getZones()).toHaveLength(2);

    advance(system, untilActive('electric') + ANOMALY_CYCLES.electric.tickMs);
    expect(player.hits.length).toBe(1);
  });
});

describe('AnomalySystem — pausa, luz, view e intensidade', () => {
  it('pausa congela relógio, fase e dano quando isGameplayActive é falso', () => {
    let active = true;
    const { system, actors } = makeHarness({ isGameplayActive: () => active });
    const player = new FakeActor('player', { x: 300, y: 455 });
    actors.push(player);
    system.addZone(zone('z1', 300));

    advance(system, ANOMALY_CYCLES.electric.idleMs + 100);
    const elapsed = system.getElapsedMs();
    const phase = system.getZones()[0]?.phase;
    // A telegrafia já armada aconteceu ANTES da pausa; limpa a fila.
    system.drainEvents();

    active = false;
    advance(system, 5000);
    expect(system.getElapsedMs()).toBe(elapsed);
    expect(system.getZones()[0]?.phase).toBe(phase);
    expect(player.hits).toHaveLength(0);
    expect(system.drainEvents()).toEqual([]);

    active = true;
    advance(system, 100);
    expect(system.getElapsedMs()).toBeGreaterThan(elapsed);
  });

  it('expõe pontos de luz coloridos e snapshots de view com frame 0/1', () => {
    const { system } = makeHarness();
    system.addZone(zone('electric', 300, 'electric', 5));
    system.addZone(zone('thermal', 600, 'thermal', 6));

    const lights = system.getLightPoints();
    expect(lights).toHaveLength(2);
    expect(lights[0]?.color).toBe(ANOMALY_LIGHT_TINT.electric);
    expect(lights[1]?.color).toBe(ANOMALY_LIGHT_TINT.thermal);
    for (const light of lights) {
      expect(light.alpha).toBeGreaterThan(0);
      expect(light.alpha).toBeLessThanOrEqual(1);
    }

    const views = system.getViewZones();
    expect(views).toHaveLength(2);
    expect(new Set(views.map((entry) => entry.frame)).size).toBeGreaterThanOrEqual(1);
    for (const entry of views) {
      expect(entry.frame).toBeGreaterThanOrEqual(0);
      expect(entry.frame).toBeLessThan(2);
      expect(entry.fps).toBeGreaterThanOrEqual(6);
      expect(entry.fps).toBeLessThanOrEqual(8);
    }
  });

  it('a intensidade agregada sobe na telegrafia/descarga e zera sem zonas', () => {
    const { system } = makeHarness();
    expect(system.getAnomalyIntensity()).toBe(0);
    system.addZone(zone('z1', 300));
    expect(system.getAnomalyIntensity()).toBeGreaterThanOrEqual(0);
    advance(system, ANOMALY_CYCLES.electric.idleMs + 100);
    expect(system.getAnomalyIntensity()).toBeCloseTo(1 / 3, 10);
  });

  it('integra com o planejador puro: mesmas zonas em duas instâncias', () => {
    const defs = generateAnomalyZones({
      seed: 42,
      world: { width: 2400, height: 960 },
      spawn: { x: 120, y: 480 },
      rooms: [
        {
          id: 'hall-a',
          kind: 'hall',
          bounds: { x: 0, y: 0, width: 960, height: 480 },
          solids: [],
          doorways: [],
        },
      ],
      solids: [],
      extractionPoints: [],
      vaultRoomId: 'vault-a',
      enemySpawns: [],
      containers: [],
    });
    expect(defs.length).toBeGreaterThan(0);

    const run = () => {
      const harness = makeHarness();
      for (const def of defs) {
        harness.system.addZone(def);
      }
      advance(harness.system, 1000);
      return harness.system.getZones().map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        phase: entry.phase,
        x: entry.x,
      }));
    };
    expect(run()).toEqual(run());
  });
});

describe('AnomalySystem — callback de shake', () => {
  it('dispara shake leve na descarga', () => {
    const shake = vi.fn();
    const { system } = makeHarness({ shake });
    system.addZone(zone('z1', 300));
    advance(system, untilActive('electric') + 10);
    expect(shake).toHaveBeenCalledTimes(1);
    expect(shake.mock.calls[0]?.[0]).toBeGreaterThan(0);
  });
});
