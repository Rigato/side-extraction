/**
 * Matemática pura dos hazards exclusivos de bioma (WP2.3 — C2).
 *
 * Sem Phaser em runtime: geração determinística por (seed, bioma, layout),
 * ciclo/dano/frames, mitigação de gás pela máscara, cacos e água.
 */
import { describe, expect, it } from 'vitest';
import {
  BIOME_HAZARD_DAMAGE,
  BIOME_HAZARD_FRAME_KEYS,
  BIOME_HAZARD_KINDS,
  BIOME_HAZARD_LIGHT_TINTS,
  BIOME_HAZARD_SFX_CADENCE_MS,
  BIOME_HAZARD_TUNING,
  GAS_IMMUNITY_THRESHOLD,
  GLASS_HAZARD_TUNING,
  WATER_HAZARD_CYCLE,
  biomeHazardFramePlan,
  biomeHazardPositionAllowed,
  gasDamageToPoint,
  gasDamageWithResistance,
  generateBiomeHazardZones,
  glassDamageForMotion,
  glassHazardLightAlpha,
  glassIsRunning,
  glassNoiseRadiusForSpeed,
  glassPhase,
  glassShatterDamage,
  hazardDamageAt,
  hazardDamageToPoint,
  hazardLightPointFor,
  hazardLightPulse,
  hazardPhaseOffsetMs,
  hazardSfxCadenceMs,
  hazardSfxDue,
  hazardSfxKey,
  hazardTickCount,
  hazardZoneDistance,
  shouldUseHazardFallback,
  waterHazardCycleDurationMs,
  waterHazardLightAlpha,
  waterHazardPhaseAt,
  waterHazardTelegraphAlpha,
  type BiomeHazardZoneDefinition,
} from '../src/shared/biomeHazardMath';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { SectorLayout } from '../src/shared/sector';

const SEEDS = [42, 7, 20261209] as const;

function expectValidZone(layout: SectorLayout, zone: BiomeHazardZoneDefinition) {
  const room = layout.rooms.find((candidate) => candidate.id === zone.roomId);
  expect(room, zone.id).toBeDefined();
  if (!room) {
    return;
  }
  expect(zone.x).toBeGreaterThanOrEqual(room.bounds.x);
  expect(zone.x).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
  expect(zone.y).toBe(room.bounds.y + room.bounds.height - 48);
  expect(zone.widthPx).toBeGreaterThan(0);
  expect(zone.heightPx).toBeGreaterThan(0);
  expect(zone.radiusPx).toBeGreaterThan(0);
  for (const doorway of room.doorways) {
    const center = doorway.x + doorway.width / 2;
    expect(Math.abs(center - zone.x)).toBeGreaterThan(doorway.width / 2);
  }
}

describe('biomeHazardMath — geração determinística por bioma', () => {
  it('industrial/legado não recebe hazards de bioma', () => {
    for (const seed of SEEDS) {
      expect(generateBiomeHazardZones(buildSector(seed))).toEqual([]);
      expect(generateBiomeHazardZones(buildSector(seed, 'industrial'))).toEqual([]);
    }
  });

  it('mall gera cacos (broken_glass) apenas em salões/corredores, determinísticos', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed, 'mall');
      const zones = generateBiomeHazardZones(layout);
      expect(zones.length).toBeGreaterThan(0);
      expect(generateBiomeHazardZones(layout)).toEqual(zones);

      for (const zone of zones) {
        expect(zone.biome).toBe('mall');
        expect(zone.kind).toBe('broken_glass');
        expect(zone.phaseOffsetMs).toBe(0);
        expect(zone.heightPx).toBe(GLASS_HAZARD_TUNING.heightPx);
        expectValidZone(layout, zone);
        const room = layout.rooms.find((candidate) => candidate.id === zone.roomId);
        // P6.2/WP3: `walkway` com `hazard_basin` (ex.: bridge_hazard) também
        // recebe a zona de cacos ancorada na bacia.
        const hasBasin = (room?.features ?? []).some(
          (feature) => feature.kind === 'hazard_basin',
        );
        expect(
          ['hall', 'corridor'].includes(room?.kind ?? '') || hasBasin,
          `mall/${seed}/${zone.roomId}: ${room?.kind}`,
        ).toBe(true);
      }
    }
  });

  it('metro gera água eletrificada e prioriza corredores/salas longas', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed, 'metro');
      const zones = generateBiomeHazardZones(layout);
      expect(zones.length).toBeGreaterThan(0);
      expect(generateBiomeHazardZones(layout)).toEqual(zones);
      expect(zones.every((zone) => zone.kind === 'electrified_water')).toBe(true);
      expect(zones.every((zone) => zone.biome === 'metro')).toBe(true);
      expect(zones.every((zone) => zone.phaseOffsetMs >= 0)).toBe(true);

      const roomOrder = zones.map((zone) => zone.roomId);
      const firstCorridorOrHall = layout.rooms.find(
        (room) =>
          room.id === roomOrder[0] &&
          (room.kind === 'corridor' || room.kind === 'hall'),
      );
      expect(firstCorridorOrHall).toBeDefined();

      for (const zone of zones) {
        expectValidZone(layout, zone);
        expect(zone.phaseOffsetMs).toBeLessThan(waterHazardCycleDurationMs());
        const room = layout.rooms.find((candidate) => candidate.id === zone.roomId);
        expect(['corridor', 'hall', 'walkway', 'vault']).toContain(room?.kind);
      }
    }
  });

  it('labs gera nuvens de gás persistentes, determinísticas', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed, 'labs');
      const zones = generateBiomeHazardZones(layout);
      expect(zones.length).toBeGreaterThan(0);
      expect(generateBiomeHazardZones(layout)).toEqual(zones);
      expect(zones.every((zone) => zone.kind === 'toxic_gas')).toBe(true);
      expect(zones.every((zone) => zone.biome === 'labs')).toBe(true);
      expect(zones.every((zone) => zone.phaseOffsetMs === 0)).toBe(true);
      for (const zone of zones) {
        expectValidZone(layout, zone);
      }
    }
  });

  it('não sobrepõe zonas da mesma sala e respeita portas/spawn', () => {
    for (const biome of ['mall', 'metro', 'labs'] as const) {
      const layout = buildSector(42, biome);
      const zones = generateBiomeHazardZones(layout);
      for (let a = 0; a < zones.length; a += 1) {
        for (let b = a + 1; b < zones.length; b += 1) {
          const first = zones[a];
          const second = zones[b];
          if (!first || !second || first.roomId !== second.roomId) {
            continue;
          }
          expect(Math.abs(first.x - second.x)).toBeGreaterThanOrEqual(
            first.radiusPx + second.radiusPx,
          );
        }
      }
    }
  });

  it('posição perto de porta/spawn é rejeitada pelo predicado puro', () => {
    const layout = buildSector(42, 'mall');
    const room = layout.rooms.find((candidate) => candidate.kind === 'hall');
    expect(room).toBeDefined();
    if (!room) {
      return;
    }
    const doorway = room.doorways[0];
    if (doorway) {
      expect(
        biomeHazardPositionAllowed(layout, room, doorway.x + doorway.width / 2, 24),
      ).toBe(false);
    }
    if (
      layout.spawn.x >= room.bounds.x &&
      layout.spawn.x <= room.bounds.x + room.bounds.width &&
      layout.spawn.y >= room.bounds.y &&
      layout.spawn.y <= room.bounds.y + room.bounds.height
    ) {
      expect(biomeHazardPositionAllowed(layout, room, layout.spawn.x, 24)).toBe(false);
    }
    expect(biomeHazardPositionAllowed(layout, room, Number.NaN, 24)).toBe(false);
  });

  it('maxZones limita a quantidade quando o layout é grande', () => {
    const layout = buildSector(42, 'metro');
    const zones = generateBiomeHazardZones(layout);
    expect(zones.length).toBeLessThanOrEqual(BIOME_HAZARD_TUNING.maxZones);
  });
});

describe('biomeHazardMath — ciclo telegrafado da água eletrificada', () => {
  it('percorre idle → telegraph → shock → cooldown e reinicia', () => {
    const cycle = waterHazardCycleDurationMs();
    expect(cycle).toBe(
      WATER_HAZARD_CYCLE.idleMs +
        WATER_HAZARD_CYCLE.telegraphMs +
        WATER_HAZARD_CYCLE.shockMs +
        WATER_HAZARD_CYCLE.cooldownMs,
    );

    expect(waterHazardPhaseAt(0).phase).toBe('idle');
    expect(waterHazardPhaseAt(WATER_HAZARD_CYCLE.idleMs).phase).toBe('telegraph');
    expect(
      waterHazardPhaseAt(
        WATER_HAZARD_CYCLE.idleMs + WATER_HAZARD_CYCLE.telegraphMs,
      ).phase,
    ).toBe('shock');
    expect(
      waterHazardPhaseAt(
        WATER_HAZARD_CYCLE.idleMs +
          WATER_HAZARD_CYCLE.telegraphMs +
          WATER_HAZARD_CYCLE.shockMs,
      ).phase,
    ).toBe('cooldown');
    expect(waterHazardPhaseAt(cycle).phase).toBe('idle');

    for (let ms = 0; ms < cycle * 2; ms += 97) {
      const state = waterHazardPhaseAt(ms);
      expect(state.progress).toBeGreaterThanOrEqual(0);
      expect(state.progress).toBeLessThanOrEqual(1);
      expect(state.phaseRemainingMs).toBeGreaterThanOrEqual(0);
    }
    expect(waterHazardPhaseAt(Number.NaN).phase).toBe('idle');
    expect(waterHazardPhaseAt(-100).phase).toBe('idle');
  });

  it('tickMs fica acima dos 400 ms de i-frames do operador', () => {
    expect(BIOME_HAZARD_DAMAGE.electrified_water.tickMs).toBeGreaterThan(400);
    expect(BIOME_HAZARD_DAMAGE.toxic_gas.tickMs).toBeGreaterThan(400);
    expect(BIOME_HAZARD_DAMAGE.broken_glass.tickMs).toBeGreaterThan(400);
  });

  it('telegrafia sobe até 1 e a descarga é a mais brilhante', () => {
    const idle = waterHazardTelegraphAlpha('idle', 0);
    const midTelegraph = waterHazardTelegraphAlpha('telegraph', 0.5);
    const endTelegraph = waterHazardTelegraphAlpha('telegraph', 1);
    const shock = waterHazardTelegraphAlpha('shock', 0.2);
    const cooldownEnd = waterHazardTelegraphAlpha('cooldown', 1);

    expect(idle).toBeGreaterThan(0);
    expect(midTelegraph).toBeGreaterThan(idle);
    expect(endTelegraph).toBeGreaterThan(midTelegraph);
    expect(shock).toBe(1);
    expect(cooldownEnd).toBeLessThanOrEqual(idle + 1e-9);

    expect(
      waterHazardLightAlpha('shock', 0, 7, 0),
    ).toBeGreaterThan(waterHazardLightAlpha('idle', 0, 7, 0));

    for (const phase of ['idle', 'telegraph', 'shock', 'cooldown'] as const) {
      for (let ms = 0; ms < 1200; ms += 73) {
        const alpha = waterHazardLightAlpha(phase, 0.4, 11, ms);
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThanOrEqual(1);
      }
    }
  });

  it('offset de fase é determinístico e cai dentro do ciclo', () => {
    const cycle = waterHazardCycleDurationMs();
    for (const seed of [1, 2, 3, 42, 9999]) {
      const offset = hazardPhaseOffsetMs(seed);
      expect(offset).toBe(hazardPhaseOffsetMs(seed));
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset).toBeLessThan(cycle);
    }
  });
});

describe('biomeHazardMath — dano, ticks e gás com máscara', () => {
  it('dano decai linearmente com a distância e zera no raio', () => {
    expect(hazardDamageAt(0, 10, 40)).toBe(10);
    expect(hazardDamageAt(20, 10, 40)).toBeCloseTo(5, 10);
    expect(hazardDamageAt(40, 10, 40)).toBe(0);
    expect(hazardDamageAt(80, 10, 40)).toBe(0);
    expect(hazardDamageAt(-5, 10, 40)).toBe(10);
    expect(hazardDamageAt(Number.NaN, 10, 40)).toBe(0);
    expect(hazardDamageAt(10, 0, 40)).toBe(0);
    expect(hazardDamageAt(10, 10, 0)).toBe(0);
  });

  it('respeita a banda vertical (laje acima não recebe dano)', () => {
    const zone = { x: 100, y: 480, radiusPx: 40 };
    const spec = BIOME_HAZARD_DAMAGE.toxic_gas;

    expect(hazardZoneDistance(zone, { x: 100, y: 450 }, spec.verticalTolerancePx)).toBe(0);
    expect(hazardZoneDistance(zone, { x: 100, y: 480 - 120 }, spec.verticalTolerancePx)).toBeNull();
    expect(hazardDamageToPoint(zone, { x: 100, y: 450 }, spec)).toBe(spec.tickDamage);
    expect(hazardDamageToPoint(zone, { x: 100, y: 480 - 120 }, spec)).toBe(0);
  });

  it('acumulador de ticks devolve ticks inteiros e resto', () => {
    expect(hazardTickCount(1000, 460)).toEqual({ ticks: 2, remainderMs: 80 });
    expect(hazardTickCount(459, 460)).toEqual({ ticks: 0, remainderMs: 459 });
    expect(hazardTickCount(-10, 460)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(hazardTickCount(1000, 0)).toEqual({ ticks: 0, remainderMs: 0 });
    expect(hazardTickCount(Number.NaN, 460)).toEqual({ ticks: 0, remainderMs: 0 });
  });

  it('máscara de gás: 0 → dano cheio, 0.5 → metade, >=0.8 → anulado', () => {
    expect(GAS_IMMUNITY_THRESHOLD).toBeGreaterThan(0.7);
    expect(GAS_IMMUNITY_THRESHOLD).toBeLessThanOrEqual(0.85);

    expect(gasDamageWithResistance(10, 0)).toBe(10);
    expect(gasDamageWithResistance(10, 0.5)).toBeCloseTo(5, 10);
    expect(gasDamageWithResistance(10, 0.85)).toBe(0);
    expect(gasDamageWithResistance(10, 1)).toBe(0);
    expect(gasDamageWithResistance(10, -1)).toBe(10);
    expect(gasDamageWithResistance(10, 2)).toBe(0);
    expect(gasDamageWithResistance(0, 0)).toBe(0);
    expect(gasDamageWithResistance(Number.NaN, 0)).toBe(0);

    const zone = { x: 0, y: 480, radiusPx: 30 };
    const spec = BIOME_HAZARD_DAMAGE.toxic_gas;
    expect(gasDamageToPoint(zone, { x: 0, y: 460 }, 0, spec)).toBe(spec.tickDamage);
    expect(gasDamageToPoint(zone, { x: 0, y: 460 }, 0.85, spec)).toBe(0);
    expect(gasDamageToPoint(zone, { x: 0, y: 460 }, 1, spec)).toBe(0);
  });
});

describe('biomeHazardMath — cacos de vidro (ruído e dano por movimento)', () => {
  it('correr gera mais ruído e dano que andar; agachado é mais discreto', () => {
    expect(glassIsRunning(GLASS_HAZARD_TUNING.runSpeedThresholdPxPerSec)).toBe(true);
    expect(glassIsRunning(80)).toBe(false);
    expect(glassIsRunning(Number.NaN)).toBe(false);

    const runNoise = glassNoiseRadiusForSpeed(360);
    const walkNoise = glassNoiseRadiusForSpeed(120);
    const crouchNoise = glassNoiseRadiusForSpeed(120, true);
    expect(runNoise).toBe(GLASS_HAZARD_TUNING.runNoiseRadiusPx);
    expect(walkNoise).toBe(GLASS_HAZARD_TUNING.walkNoiseRadiusPx);
    expect(runNoise).toBeGreaterThan(walkNoise);
    expect(crouchNoise).toBeLessThan(walkNoise);

    expect(glassDamageForMotion(360)).toBeGreaterThan(glassDamageForMotion(120));
    expect(glassDamageForMotion(120)).toBeGreaterThan(0);
    expect(glassDamageForMotion(120, true)).toBeLessThan(glassDamageForMotion(120));
    expect(glassShatterDamage()).toBeGreaterThan(0);
  });

  it('ciclo de quebra é único (intact → shattered)', () => {
    expect(glassPhase(false)).toBe('intact');
    expect(glassPhase(true)).toBe('shattered');
  });
});

describe('biomeHazardMath — frames (~8 FPS), luz e áudio', () => {
  it('loop de 2 frames a 125 ms (8 FPS) alterna e é determinístico por seed', () => {
    const plan = biomeHazardFramePlan(7, 0, 2);
    expect(plan.frameMs).toBe(BIOME_HAZARD_TUNING.frameMs);
    expect(plan.fps).toBeCloseTo(8, 10);

    const phase = biomeHazardFramePlan(7, 0, 2).frame;
    const frames = [0, 1, 2, 3].map(
      (index) => biomeHazardFramePlan(7, index * plan.frameMs, 2).frame,
    );
    expect(frames).toEqual([phase, 1 - phase, phase, 1 - phase]);

    for (const seed of [1, 42, 999]) {
      for (let ms = 0; ms < 2000; ms += 61) {
        expect(biomeHazardFramePlan(seed, ms, 2).frame).toBe(biomeHazardFramePlan(seed, ms, 2).frame);
        expect(biomeHazardFramePlan(seed, ms, 2).frame).toBeLessThan(2);
      }
    }
    expect(biomeHazardFramePlan(1, 500, 1).frame).toBe(0);
    expect(biomeHazardFramePlan(1, Number.NaN, 2).frame).toBeGreaterThanOrEqual(0);
  });

  it('fallback geométrico é acionado quando não há frame real carregado', () => {
    expect(shouldUseHazardFallback(0)).toBe(true);
    expect(shouldUseHazardFallback(Number.NaN)).toBe(true);
    expect(shouldUseHazardFallback(1)).toBe(false);
    expect(shouldUseHazardFallback(2)).toBe(false);
  });

  it('cada kind tem chave de sprite, tint e luz próprios', () => {
    expect(BIOME_HAZARD_KINDS).toEqual(['broken_glass', 'electrified_water', 'toxic_gas']);
    expect(BIOME_HAZARD_FRAME_KEYS.broken_glass).toEqual(['fx_mall_glass_shatter']);
    expect(BIOME_HAZARD_FRAME_KEYS.electrified_water).toEqual([
      'prop_water_electrified_1',
      'prop_water_electrified_2',
    ]);
    expect(BIOME_HAZARD_FRAME_KEYS.toxic_gas).toEqual([
      'fx_gas_cloud_1',
      'fx_gas_cloud_2',
    ]);

    const tints = new Set(Object.values(BIOME_HAZARD_LIGHT_TINTS));
    expect(tints.size).toBe(3);

    for (const kind of BIOME_HAZARD_KINDS) {
      const point = hazardLightPointFor(
        {
          id: `z-${kind}`,
          kind,
          x: 100,
          y: 480,
          seed: 9,
          phase: 'shock',
          progress: 0.5,
          shattered: true,
        },
        1234,
      );
      expect(point.id).toBe(`hazard-z-${kind}`);
      expect(point.color).toBe(BIOME_HAZARD_LIGHT_TINTS[kind]);
      expect(point.alpha).toBeGreaterThanOrEqual(0);
      expect(point.alpha).toBeLessThanOrEqual(1);
      expect(point.y).toBeLessThan(480);
    }

    for (let ms = 0; ms < 3000; ms += 97) {
      const pulse = hazardLightPulse(42, ms);
      expect(pulse).toBeGreaterThanOrEqual(0.8);
      expect(pulse).toBeLessThanOrEqual(1);
    }
    expect(glassHazardLightAlpha(false, 42, 500)).toBeGreaterThan(
      glassHazardLightAlpha(true, 42, 500),
    );
  });

  it('mapeia key e cadência de áudio por kind sem intervalo inválido', () => {
    expect(hazardSfxKey('electrified_water')).toBe('water_shock');
    expect(hazardSfxKey('toxic_gas')).toBe('gas_hiss');
    expect(hazardSfxKey('broken_glass')).toBe('glass_break');

    for (const key of ['water_shock', 'gas_hiss', 'glass_break'] as const) {
      expect(hazardSfxCadenceMs(key)).toBe(BIOME_HAZARD_SFX_CADENCE_MS[key]);
      expect(hazardSfxCadenceMs(key)).toBeGreaterThan(0);
    }

    expect(hazardSfxDue(Number.NEGATIVE_INFINITY, 0, 900)).toBe(true);
    expect(hazardSfxDue(0, 500, 900)).toBe(false);
    expect(hazardSfxDue(0, 900, 900)).toBe(true);
    expect(hazardSfxDue(0, 100, 0)).toBe(false);
    expect(hazardSfxDue(0, Number.NaN, 900)).toBe(false);
  });
});
