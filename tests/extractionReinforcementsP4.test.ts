import { describe, expect, it } from 'vitest';
import { deriveExtractionReinforcements } from '../src/game/systems/raidPopulation';
import { visionBlockersFromSector } from '../src/game/systems/FogOfWarSystem';
import {
  BIOME_IDS,
  biomeOf,
  type BiomeId,
} from '../src/shared/biomes';
import { EXTRACTION_ALARM_CONFIG } from '../src/shared/extractionAlarm';
import {
  REINFORCEMENT_MIN_DISTANCE_PX,
  connectionDirectionForExtraction,
  inferDirectionBetween,
  isPointInViewport,
  isSpawnOccludedFromPlayer,
  normalizeDirections,
  reinforcementDistancePx,
} from '../src/shared/reinforcementPlacementMath';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type {
  DoorSide,
  SectorExtractionPoint,
  SectorLayout,
  SectorRoom,
} from '../src/shared/sector';
import type { VisionRect } from '../src/shared/visibilityMath';

const SEEDS = [1, 42, 1337, 20261209] as const;

interface Case {
  readonly label: string;
  readonly layout: SectorLayout;
  readonly point: SectorExtractionPoint;
}

function alarmPointOf(layout: SectorLayout): SectorExtractionPoint | null {
  return (
    layout.extractionPoints.find((point) => point.roomId !== undefined) ?? null
  );
}

function cases(): Case[] {
  const out: Case[] = [];
  for (const seed of SEEDS) {
    const layout = buildSector(seed, 'industrial');
    const point = alarmPointOf(layout);
    if (point) {
      out.push({ label: `industrial/${seed}`, layout, point });
    }
  }
  for (const biome of BIOME_IDS) {
    if (biome === 'industrial') {
      continue;
    }
    const layout = buildSector(42, biome);
    const point = alarmPointOf(layout);
    if (point) {
      out.push({ label: `${biome}/42`, layout, point });
    }
  }
  return out;
}

function roomContaining(
  layout: SectorLayout,
  x: number,
  y: number,
): SectorRoom | null {
  return (
    layout.rooms.find(
      (room) =>
        x >= room.bounds.x &&
        x <= room.bounds.x + room.bounds.width &&
        y >= room.bounds.y &&
        y <= room.bounds.y + room.bounds.height,
    ) ?? null
  );
}

function directionForSpawn(
  layout: SectorLayout,
  point: SectorExtractionPoint,
  x: number,
  y: number,
): DoorSide | null {
  const room = roomContaining(layout, x, y);
  if (!room) {
    return null;
  }
  for (const connection of layout.connections ?? []) {
    if (
      connection.fromRoomId === point.roomId &&
      connection.toRoomId === room.id
    ) {
      return connectionDirectionForExtraction(connection, point.roomId);
    }
    if (
      connection.toRoomId === point.roomId &&
      connection.fromRoomId === room.id
    ) {
      return connectionDirectionForExtraction(connection, point.roomId);
    }
  }
  const origin = layout.rooms.find((candidate) => candidate.id === point.roomId);
  if (!origin) {
    return null;
  }
  const originCenter = {
    x: origin.bounds.x + origin.bounds.width / 2,
    y: origin.bounds.y + origin.bounds.height / 2,
  };
  const roomCenter = {
    x: room.bounds.x + room.bounds.width / 2,
    y: room.bounds.y + room.bounds.height / 2,
  };
  return inferDirectionBetween(originCenter, roomCenter);
}

function contextFor(
  layout: SectorLayout,
  point: SectorExtractionPoint,
  options: { viewportWidth?: number; viewportHeight?: number } = {},
) {
  const player = { x: point.x, y: point.y - 16 };
  const viewport = {
    x: point.x - (options.viewportWidth ?? 960) / 2,
    y: point.y - (options.viewportHeight ?? 600) / 2,
    width: options.viewportWidth ?? 960,
    height: options.viewportHeight ?? 600,
  };
  const blockers: VisionRect[] = visionBlockersFromSector(
    layout.solids,
    layout.vaultDoor,
  );
  return { player, viewport, blockers };
}

describe('WP4.11 — reforços da extração ruidosa com contexto', () => {
  it('são determinísticos, preservam waveSizes/ids/patrol e ficam fora do viewport/LoS/distância', () => {
    for (const item of cases()) {
      const { layout, point, label } = item;
      const context = contextFor(layout, point);

      for (const wave of [1, 2] as const) {
        const first = deriveExtractionReinforcements(
          layout,
          point.id,
          wave,
          EXTRACTION_ALARM_CONFIG,
          context,
        );
        const again = deriveExtractionReinforcements(
          layout,
          point.id,
          wave,
          EXTRACTION_ALARM_CONFIG,
          context,
        );
        expect(first, `${label} wave ${wave}`).toEqual(again);
        expect(first.length, `${label} wave ${wave}`).toBe(
          EXTRACTION_ALARM_CONFIG.waveSizes[wave - 1],
        );

        const ids = new Set(first.map((spawn) => spawn.id));
        expect(ids.size, `${label} wave ${wave}`).toBe(first.length);

        for (const spawn of first) {
          const spawnLabel = `${label} wave ${wave} ${spawn.id}`;
          expect(spawn.patrolMinX).toBeLessThanOrEqual(spawn.patrolMaxX);
          expect(spawn.x).toBeGreaterThanOrEqual(spawn.patrolMinX);
          expect(spawn.x).toBeLessThanOrEqual(spawn.patrolMaxX);
          expect(Number.isFinite(spawn.y)).toBe(true);

          expect(
            isPointInViewport(spawn.x, spawn.y, context.viewport),
            `${spawnLabel}: dentro do viewport`,
          ).toBe(false);
          expect(
            isSpawnOccludedFromPlayer(
              context.player,
              context.blockers,
              spawn.x,
              spawn.y,
            ),
            `${spawnLabel}: visível para o jogador`,
          ).toBe(true);
          expect(
            reinforcementDistancePx(
              context.player.x,
              context.player.y,
              spawn.x,
              spawn.y,
            ),
            `${spawnLabel}: perto demais`,
          ).toBeGreaterThanOrEqual(REINFORCEMENT_MIN_DISTANCE_PX);

          const room = roomContaining(layout, spawn.x, spawn.y);
          expect(room, `${spawnLabel}: fora de sala`).not.toBeNull();
          expect(room?.id, `${spawnLabel}: mesma sala da extração`).not.toBe(
            point.roomId,
          );
        }
      }
    }
  });

  it('distribui os reforços entre múltiplas direções de entrada quando a onda permite', () => {
    const config = {
      ...EXTRACTION_ALARM_CONFIG,
      waveSizes: [4, 4],
    };
    let checked = 0;

    for (const seed of SEEDS) {
      const layout = buildSector(seed, 'industrial');
      const point = alarmPointOf(layout);
      if (!point) {
        continue;
      }
      const directions = normalizeDirections(point.entryDirections);
      if (directions.length < 2) {
        continue;
      }
      checked += 1;
      const context = contextFor(layout, point);
      const spawns = deriveExtractionReinforcements(
        layout,
        point.id,
        1,
        config,
        context,
      );
      expect(spawns.length, `seed ${seed}`).toBe(4);
      const used = new Set<DoorSide>();
      for (const spawn of spawns) {
        const direction = directionForSpawn(
          layout,
          point,
          spawn.x,
          spawn.y,
        );
        if (direction) {
          used.add(direction);
        }
      }
      expect(used.size, `seed ${seed} direções usadas: ${[...used]}`).toBeGreaterThanOrEqual(
        Math.min(2, directions.length),
      );
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('é estável para o mesmo layout+onda+contexto e varia com outro viewport', () => {
    const layout = buildSector(42, 'industrial');
    const point = alarmPointOf(layout);
    expect(point).not.toBeNull();
    if (!point) {
      return;
    }
    const small = contextFor(layout, point);
    const wide = contextFor(layout, point, {
      viewportWidth: 1600,
      viewportHeight: 1000,
    });

    const a = deriveExtractionReinforcements(
      layout,
      point.id,
      2,
      EXTRACTION_ALARM_CONFIG,
      small,
    );
    const aAgain = deriveExtractionReinforcements(
      layout,
      point.id,
      2,
      EXTRACTION_ALARM_CONFIG,
      small,
    );
    expect(a).toEqual(aAgain);

    const b = deriveExtractionReinforcements(
      layout,
      point.id,
      2,
      EXTRACTION_ALARM_CONFIG,
      wide,
    );
    expect(b).toHaveLength(a.length);
    for (const spawn of b) {
      expect(
        isPointInViewport(spawn.x, spawn.y, wide.viewport),
      ).toBe(false);
    }
  });

  it('setor compacto: fallback seguro nunca fica sem spawn e evita a sala da extração', () => {
    const layout = buildSector(42, 'industrial');
    const point = alarmPointOf(layout);
    expect(point).not.toBeNull();
    if (!point) {
      return;
    }
    const originRoom = layout.rooms.find((room) => room.id === point.roomId);
    const compact = {
      player: { x: point.x, y: point.y },
      viewport: {
        x: 0,
        y: 0,
        width: layout.world.width,
        height: layout.world.height,
      },
      visionBlockers: [],
      minDistancePx: 9_999,
    };

    const spawns = deriveExtractionReinforcements(
      layout,
      point.id,
      2,
      EXTRACTION_ALARM_CONFIG,
      compact,
    );
    expect(spawns).toHaveLength(EXTRACTION_ALARM_CONFIG.waveSizes[1] ?? 0);
    expect(
      deriveExtractionReinforcements(
        layout,
        point.id,
        2,
        EXTRACTION_ALARM_CONFIG,
        compact,
      ),
    ).toEqual(spawns);

    for (const spawn of spawns) {
      const room = roomContaining(layout, spawn.x, spawn.y);
      expect(room).not.toBeNull();
      expect(room?.id).not.toBe(originRoom?.id);
      expect(Number.isFinite(spawn.x)).toBe(true);
      expect(Number.isFinite(spawn.y)).toBe(true);
    }
  });

  it('devolve [] para ponto desconhecido mesmo com contexto', () => {
    const layout = buildSector(42, 'industrial');
    const point = alarmPointOf(layout);
    if (!point) {
      return;
    }
    expect(
      deriveExtractionReinforcements(
        layout,
        'extraction-inexistente',
        1,
        EXTRACTION_ALARM_CONFIG,
        contextFor(layout, point),
      ),
    ).toEqual([]);
  });

  it('mantém o determinismo legado sem contexto (compatibilidade)', () => {
    for (const biome of BIOME_IDS) {
      const layout = buildSector(42, biome as BiomeId);
      const point = alarmPointOf(layout);
      if (!point) {
        continue;
      }
      const a = deriveExtractionReinforcements(layout, point.id, 1);
      const b = deriveExtractionReinforcements(
        layout,
        point.id,
        1,
        EXTRACTION_ALARM_CONFIG,
        undefined,
      );
      expect(a).toEqual(b);
      expect(b).toHaveLength(EXTRACTION_ALARM_CONFIG.waveSizes[0] ?? 0);
      expect(biomeOf(layout)).toBe(biome);
    }
  });
});
