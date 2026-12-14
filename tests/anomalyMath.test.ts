import { describe, expect, it } from 'vitest';
import {
  ANOMALY_CYCLES,
  ANOMALY_DAMAGE,
  ANOMALY_LIGHT_TINT,
  ANOMALY_PHASES,
  ANOMALY_TUNING,
  anomalyCycleDurationMs,
  anomalyDamageAt,
  anomalyDamageToPoint,
  anomalyFramePlan,
  anomalyLightAlpha,
  anomalyLightPulse,
  anomalyNextPhase,
  anomalyPhaseAt,
  anomalyPhaseOffsetMs,
  anomalyPositionAllowed,
  anomalyTelegraphAlpha,
  anomalyTickCount,
  anomalyZoneDistance,
  generateAnomalyZones,
  shouldUseProceduralAnomalies,
  type AnomalyKind,
} from '../src/shared/anomalyMath';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';

function room(
  id: string,
  kind: SectorRoom['kind'],
  x: number,
  y: number,
  width: number,
  height: number,
): SectorRoom {
  const floorTop = y + height - 48;
  return {
    id,
    kind,
    bounds: { x, y, width, height },
    solids: [{ x, y: floorTop, width, height: 48, tile: 'floor' }],
    // Portas laterais de piso (meio da parede esquerda/direita).
    doorways: [
      { x, y: floorTop - 96, width: 48, height: 96 },
      { x: x + width - 48, y: floorTop - 96, width: 48, height: 96 },
    ],
  };
}

function layout(seed = 42): SectorLayout {
  return {
    seed,
    world: { width: 2400, height: 960 },
    spawn: { x: 120, y: 480 },
    rooms: [
      room('spawn', 'spawn', 0, 0, 576, 480),
      room('hall-a', 'hall', 600, 0, 960, 480),
      room('walkway-b', 'walkway', 1584, 0, 816, 480),
      room('extraction-c', 'extraction', 0, 480, 576, 480),
      room('vault-d', 'vault', 600, 480, 960, 480),
      room('corridor-e', 'corridor', 1584, 480, 816, 480),
    ],
    solids: [],
    extractionPoints: [{ id: 'exit-1', roomId: 'extraction-c', x: 280, y: 912 }],
    vaultRoomId: 'vault-d',
    enemySpawns: [
      {
        roomId: 'hall-a',
        archetypeId: 'scavenger',
        x: 1000,
        y: 432,
        facing: 1,
        patrolMinX: 900,
        patrolMaxX: 1100,
        deathSeed: 7,
      },
    ],
    containers: [
      {
        id: 'crate-1',
        roomId: 'vault-d',
        title: 'Caixa',
        x: 800,
        y: 912,
        seed: 3,
        tableId: 'common_crate',
      },
    ],
  };
}

const KINDS: readonly AnomalyKind[] = ['electric', 'thermal'];

describe('anomalyMath — frustras por seed/layout', () => {
  it('é determinístico para a mesma seed e muda com outra seed', () => {
    const first = generateAnomalyZones(layout(42));
    const second = generateAnomalyZones(layout(42));
    const other = generateAnomalyZones(layout(99));

    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThan(0);
    expect(first).not.toEqual(other);
  });

  it('nunca coloca anomalias na sala de spawn nem perto do spawn', () => {
    const generated = generateAnomalyZones(layout());
    for (const zone of generated) {
      expect(zone.roomId).not.toBe('spawn');
      const spawn = layout().spawn;
      expect(Math.abs(zone.x - spawn.x)).toBeGreaterThanOrEqual(
        ANOMALY_TUNING.spawnClearancePx,
      );
    }
  });

  it('respeita portas, extração, containers, inimigos e zonas já postas', () => {
    const generatedLayout = layout();
    const generated = generateAnomalyZones(generatedLayout);
    expect(generated.length).toBeGreaterThan(0);

    for (const zone of generated) {
      const host = generatedLayout.rooms.find((entry) => entry.id === zone.roomId);
      expect(host).toBeDefined();
      if (!host) {
        continue;
      }
      for (const doorway of host.doorways) {
        const center = doorway.x + doorway.width / 2;
        expect(Math.abs(center - zone.x)).toBeGreaterThanOrEqual(
          doorway.width / 2 + zone.radiusPx + ANOMALY_TUNING.doorClearancePx,
        );
      }
    }

    // Teste direto do helper com um ponto deliberadamente sobre a porta.
    const hall = generatedLayout.rooms.find((entry) => entry.id === 'hall-a');
    expect(hall).toBeDefined();
    if (hall) {
      expect(anomalyPositionAllowed(generatedLayout, hall, 624, 78)).toBe(false);
      expect(anomalyPositionAllowed(generatedLayout, hall, 1000, 78)).toBe(false);
      expect(anomalyPositionAllowed(generatedLayout, hall, 1200, 78)).toBe(true);
      expect(
        anomalyPositionAllowed(generatedLayout, hall, 1200, 78, [
          { x: 1240, radiusPx: 78 },
        ]),
      ).toBe(false);
    }
  });

  it('respeita o teto de zonas e atribui raios/cores por família', () => {
    const capped = generateAnomalyZones(layout(), { maxZones: 2 });
    expect(capped).toHaveLength(2);
    for (const zone of capped) {
      expect(zone.radiusPx).toBe(ANOMALY_DAMAGE[zone.kind].radiusPx);
      expect(ANOMALY_LIGHT_TINT[zone.kind]).toBeGreaterThan(0);
      expect(zone.phaseOffsetMs).toBeGreaterThanOrEqual(0);
      expect(zone.phaseOffsetMs).toBeLessThanOrEqual(ANOMALY_TUNING.phaseOffsetMaxMs);
    }
  });
});

describe('anomalyMath — ciclo telegrafado', () => {
  for (const kind of KINDS) {
    it(`${kind}: idle → telegraph → active → cooldown → idle`, () => {
      const cycle = ANOMALY_CYCLES[kind];
      const boundaries = [
        [0, 'idle'],
        [cycle.idleMs, 'telegraph'],
        [cycle.idleMs + cycle.telegraphMs, 'active'],
        [cycle.idleMs + cycle.telegraphMs + cycle.activeMs, 'cooldown'],
        [anomalyCycleDurationMs(kind), 'idle'],
      ] as const;
      const seen: string[] = [];
      for (const [time, expected] of boundaries) {
        const state = anomalyPhaseAt(kind, time);
        expect(state.phase, `${kind}@${time}`).toBe(expected);
        seen.push(state.phase);
      }
      expect(new Set(seen.slice(0, 4)).size).toBe(4);
      expect(anomalyNextPhase('idle')).toBe('telegraph');
      expect(anomalyNextPhase('telegraph')).toBe('active');
      expect(anomalyNextPhase('active')).toBe('cooldown');
      expect(anomalyNextPhase('cooldown')).toBe('idle');
    });
  }

  it('é estável para o mesmo tempo e periódico', () => {
    for (const kind of KINDS) {
      const duration = anomalyCycleDurationMs(kind);
      expect(anomalyPhaseAt(kind, 1234)).toEqual(anomalyPhaseAt(kind, 1234));
      expect(anomalyPhaseAt(kind, 1234).phase).toBe(
        anomalyPhaseAt(kind, 1234 + duration * 3).phase,
      );
      // Entradas inválidas caem no início de idle, nunca em NaN.
      expect(anomalyPhaseAt(kind, Number.NaN).phase).toBe('idle');
      expect(anomalyPhaseAt(kind, -50).phase).toBe('idle');
    }
    expect(ANOMALY_PHASES).toHaveLength(4);
  });

  it('telegrafia cresce, active brilha e cooldown apaga', () => {
    expect(anomalyTelegraphAlpha('idle', 0)).toBeCloseTo(ANOMALY_TUNING.dormantAlpha);
    const t0 = anomalyTelegraphAlpha('telegraph', 0);
    const t1 = anomalyTelegraphAlpha('telegraph', 0.5);
    const t2 = anomalyTelegraphAlpha('telegraph', 1);
    expect(t1).toBeGreaterThan(t0);
    expect(t2).toBeGreaterThan(t1);
    expect(t2).toBeCloseTo(1, 10);
    expect(anomalyTelegraphAlpha('active', 0.3)).toBe(1);
    expect(anomalyTelegraphAlpha('cooldown', 1)).toBeCloseTo(0, 10);
  });

  it('o pulso de luz fica em (0..1] e a alpha é determinística', () => {
    for (const seed of [0, 1, 42, 999]) {
      for (let ms = 0; ms < 4000; ms += 37) {
        const pulse = anomalyLightPulse(seed, ms);
        expect(pulse).toBeGreaterThan(0);
        expect(pulse).toBeLessThanOrEqual(1);
        const alpha = anomalyLightAlpha('telegraph', 0.5, seed, ms);
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThanOrEqual(1);
      }
    }
    expect(anomalyLightAlpha('active', 0.5, 7, 100)).toBe(
      anomalyLightAlpha('active', 0.5, 7, 100),
    );
  });
});

describe('anomalyMath — dano por distância e tick', () => {
  for (const kind of KINDS) {
    it(`${kind}: queda radial linear até zero no raio`, () => {
      const spec = ANOMALY_DAMAGE[kind];
      expect(anomalyDamageAt(0, spec)).toBe(spec.tickDamage);
      expect(anomalyDamageAt(-20, spec)).toBe(spec.tickDamage);
      expect(anomalyDamageAt(spec.radiusPx / 2, spec)).toBeCloseTo(
        spec.tickDamage / 2,
        10,
      );
      expect(anomalyDamageAt(spec.radiusPx, spec)).toBe(0);
      expect(anomalyDamageAt(spec.radiusPx + 1, spec)).toBe(0);
      expect(anomalyDamageAt(Number.NaN, spec)).toBe(0);
    });
  }

  it('respeita a banda vertical (não acerta laje acima)', () => {
    const spec = ANOMALY_DAMAGE.electric;
    const zone = { x: 300, y: 480, radiusPx: spec.radiusPx };
    expect(anomalyZoneDistance(zone, { x: 310, y: 455 }, spec)).toBe(10);
    expect(anomalyDamageToPoint(zone, { x: 310, y: 455 }, spec)).toBeGreaterThan(0);
    // 73 px acima do piso: fora da banda (tolerância 64).
    expect(anomalyZoneDistance(zone, { x: 300, y: 407 }, spec)).toBeNull();
    expect(anomalyDamageToPoint(zone, { x: 300, y: 407 }, spec)).toBe(0);
  });

  it('tick count não perde ticks em frames longos e clampa inválidos', () => {
    expect(anomalyTickCount(460, 460)).toEqual({ ticks: 1, remainderMs: 0 });
    expect(anomalyTickCount(1000, 460)).toEqual({ ticks: 2, remainderMs: 80 });
    expect(anomalyTickCount(0, 460)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(anomalyTickCount(Number.NaN, 460)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(anomalyTickCount(1000, 0)).toEqual({ ticks: 0, remainderMs: 0 });
  });

  it('os ticks são maiores que os i-frames de 400 ms do operador', () => {
    for (const kind of KINDS) {
      expect(ANOMALY_CYCLES[kind].tickMs).toBeGreaterThan(400);
    }
  });
});

describe('anomalyMath — frames do loop e fallback', () => {
  it('dois frames a 140 ms (~7 FPS, faixa 6–8)', () => {
    const plan = anomalyFramePlan(42, 0);
    expect(plan.frameMs).toBe(ANOMALY_TUNING.frameMs);
    expect(plan.fps).toBeCloseTo(1000 / 140, 10);
    expect(plan.fps).toBeGreaterThanOrEqual(6);
    expect(plan.fps).toBeLessThanOrEqual(8);
  });

  it('percorre 0→1→0 e dessincroniza por seed', () => {
    const step = anomalyFramePlan(7, 0).frameMs;
    const phase = anomalyFramePlan(7, 0).frame;
    const frames = [0, 1, 2, 3].map((i) => anomalyFramePlan(7, i * step).frame);
    expect(frames.slice(0, 2)).toEqual([phase, 1 - phase]);
    expect(frames[2]).toBe(frames[0]);
    expect(frames[3]).toBe(frames[1]);
    for (const frame of frames) {
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(2);
    }

    const phases = new Set([1, 2, 3, 4, 5, 6].map((s) => anomalyFramePlan(s, 0).frame));
    expect(phases.size).toBeGreaterThan(1);
    expect(anomalyFramePlan(11, 999, 1).frame).toBe(0);
    expect(anomalyFramePlan(11, Number.NaN).frame).toBe(
      anomalyFramePlan(11, 0).frame,
    );
  });

  it('cai no procedural quando nenhum frame real carregou', () => {
    expect(shouldUseProceduralAnomalies(0)).toBe(true);
    expect(shouldUseProceduralAnomalies(-1)).toBe(true);
    expect(shouldUseProceduralAnomalies(Number.NaN)).toBe(true);
    expect(shouldUseProceduralAnomalies(2)).toBe(false);
  });

  it('offset de fase é determinístico e depende da seed', () => {
    expect(anomalyPhaseOffsetMs(42)).toBe(anomalyPhaseOffsetMs(42));
    const offsets = new Set([1, 2, 3, 4, 5, 6].map(anomalyPhaseOffsetMs));
    expect(offsets.size).toBeGreaterThan(1);
  });
});
