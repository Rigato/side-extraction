/**
 * P4-B/WP4.8 — level design não linear.
 *
 * Cobre: expansão de templates, ciclos reais, variação de topologia das
 * extrações, navegabilidade sem grapple, micro-variação determinística e
 * metadados de conexões/adjacência/entradas para a Onda P4-C.
 */
import { describe, expect, it } from 'vitest';
import {
  buildRoomGraph,
  checkConnections,
  checkNavigability,
  formatViolations,
  mainDistances,
  validateLayout,
} from '../src/shared/procgen/validation';
import {
  buildSector,
} from '../src/shared/procgen/sectorBuilder';
import {
  BIOME_IDS,
  type BiomeId,
} from '../src/shared/biomes';
import {
  DOORWAY_TILES,
  ROOM_TEMPLATES,
  TILE_SIZE,
  getRoomTemplate,
  instantiateRoom,
  type RoomDoorSpec,
  type RoomTemplateId,
} from '../src/shared/procgen/roomTemplates';
import { mulberry32, seedForRoom } from '../src/shared/procgen/seedMath';
import { buildSectorGraph, graphAdjacency } from '../src/shared/procgen/graphBuilder';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';

const TILE = TILE_SIZE;
const TEMPLATE_IDS = Object.keys(ROOM_TEMPLATES) as RoomTemplateId[];
const SEEDS = [1, 7, 14, 29, 42, 101, 4242, 20261209] as const;

const LAYOUTS = new Map<string, SectorLayout>();
function layoutFor(seed: number, biome: BiomeId): SectorLayout {
  const key = `${seed}:${biome}`;
  const cached = LAYOUTS.get(key);
  if (cached) {
    return cached;
  }
  const layout = buildSector(seed, biome);
  LAYOUTS.set(key, layout);
  return layout;
}

function roomOf(layout: SectorLayout, id: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === id);
  if (!room) {
    throw new Error(`sala ${id} ausente`);
  }
  return room;
}

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - TILE;
}

function doorsForTemplate(
  templateId: RoomTemplateId,
  widthTiles: number,
  heightTiles: number,
): RoomDoorSpec[] {
  const template = getRoomTemplate(templateId);
  const doors: RoomDoorSpec[] = [];
  if (template.floorDoorSides.includes('left')) {
    doors.push({ side: 'left', levelTiles: 0 });
  }
  if (template.floorDoorSides.includes('right')) {
    doors.push({ side: 'right', levelTiles: 0 });
  }
  if (template.upperDoorSides.includes('left')) {
    const level = Math.max(3, template.upperDoorLevels.min);
    if (level <= heightTiles - 4) {
      doors.push({ side: 'left', levelTiles: level });
    }
  }
  const column = Math.min(Math.max(1, Math.floor((widthTiles - DOORWAY_TILES) / 2)), widthTiles - 3);
  if (template.verticalDoorSides.includes('top')) {
    doors.push({ side: 'top', levelTiles: 0, columnTiles: column });
  }
  if (template.verticalDoorSides.includes('bottom')) {
    doors.push({ side: 'bottom', levelTiles: 0, columnTiles: column });
  }
  return doors;
}

describe('P4-B — catálogo de templates irregulares', () => {
  it('tem 20+ templates e todos instanciam em todos os biomas', () => {
    expect(TEMPLATE_IDS.length).toBeGreaterThanOrEqual(20);

    for (const templateId of TEMPLATE_IDS) {
      for (const biome of BIOME_IDS) {
        const template = getRoomTemplate(templateId, biome);
        const width = template.widthTiles.min;
        const height = template.heightTiles.max;
        const doors = doorsForTemplate(templateId, width, height);
        const first = instantiateRoom(
          templateId,
          width,
          height,
          doors,
          mulberry32(seedForRoom(42, `${templateId}:${biome}`)),
          biome,
        );
        const second = instantiateRoom(
          templateId,
          width,
          height,
          doors,
          mulberry32(seedForRoom(42, `${templateId}:${biome}`)),
          biome,
        );
        expect(second, `${biome}/${templateId}`).toEqual(first);
        expect(first.solids.length, `${biome}/${templateId}`).toBeGreaterThan(0);
        expect(first.doorways.length, `${biome}/${templateId}`).toBeGreaterThan(0);

        for (const solid of first.solids) {
          for (const value of [solid.x, solid.y, solid.width, solid.height]) {
            expect(Number.isInteger(value), `${biome}/${templateId}`).toBe(true);
          }
          expect(solid.x, `${biome}/${templateId}`).toBeGreaterThanOrEqual(0);
          expect(solid.y, `${biome}/${templateId}`).toBeGreaterThanOrEqual(0);
          expect(solid.x + solid.width, `${biome}/${templateId}`).toBeLessThanOrEqual(width * TILE);
          expect(solid.y + solid.height, `${biome}/${templateId}`).toBeLessThanOrEqual(height * TILE);
        }
        for (const doorway of first.doorways) {
          expect(Math.max(doorway.rect.width, doorway.rect.height)).toBeGreaterThanOrEqual(DOORWAY_TILES);
        }
      }
    }
  });

  it('varia a geometria interna determinística por seed', () => {
    let varied = 0;
    for (const templateId of TEMPLATE_IDS) {
      const template = getRoomTemplate(templateId);
      const width = template.widthTiles.max;
      const height = template.heightTiles.max;
      const doors = doorsForTemplate(templateId, width, height);
      const a = instantiateRoom(
        templateId,
        width,
        height,
        doors,
        mulberry32(seedForRoom(1, `${templateId}:micro`)),
      );
      const b = instantiateRoom(
        templateId,
        width,
        height,
        doors,
        mulberry32(seedForRoom(2, `${templateId}:micro`)),
      );
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        varied += 1;
      }
    }
    expect(varied, `templates com micro-variação: ${varied}/${TEMPLATE_IDS.length}`).toBeGreaterThanOrEqual(
      Math.floor(TEMPLATE_IDS.length * 0.5),
    );
  });

  it('exibe as novas famílias e tags de level design', () => {
    const tags = new Set(TEMPLATE_IDS.flatMap((id) => ROOM_TEMPLATES[id].tags));
    for (const expected of [
      'atrium',
      'stacked_walkways',
      'multi_level',
      'broken_floor',
      'pillars',
      'ambush',
      'mezzanine',
      'hatch',
      'bridge',
      'hazard_basin',
      'niches',
      'columns',
      'well',
      'skylight',
      'sublevel',
    ]) {
      expect(tags.has(expected), expected).toBe(true);
    }
  });
});

describe('P4-B — grafo com ciclos reais', () => {
  it('gera pelo menos 2 ciclos em todos os biomas/seeds amostrados', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        expect(layout.cycles?.count, `${biome}/${seed}`).toBeGreaterThanOrEqual(2);
        expect(
          layout.connections?.filter((connection) => connection.cycle).length,
          `${biome}/${seed}`,
        ).toBeGreaterThanOrEqual(2);

        const graph = buildRoomGraph(layout);
        const mainRooms = layout.rooms.filter((room) => !room.id.startsWith('stitch-'));
        const edgeCount = [...graph.main.values()].reduce((sum, list) => sum + list.length, 0) / 2;
        const cycleRank = edgeCount - mainRooms.length + 1;
        expect(cycleRank, `${biome}/${seed}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('expõe caminhos alternativos entre salas conectadas por aresta de ciclo', () => {
    const layout = layoutFor(42, 'industrial');
    const cycleConnections = (layout.connections ?? []).filter((connection) => connection.cycle);
    expect(cycleConnections.length).toBeGreaterThanOrEqual(2);

    const graph = buildRoomGraph(layout);
    for (const connection of cycleConnections.slice(0, 2)) {
      const adjacency = new Map<string, string[]>();
      for (const [id, neighbors] of graph.main) {
        adjacency.set(id, [...neighbors]);
      }
      // Remove apenas esta aresta: o par continua alcançável pela rota alternativa.
      adjacency.set(
        connection.fromRoomId,
        (adjacency.get(connection.fromRoomId) ?? []).filter(
          (neighbor) => neighbor !== connection.toRoomId,
        ),
      );
      adjacency.set(
        connection.toRoomId,
        (adjacency.get(connection.toRoomId) ?? []).filter(
          (neighbor) => neighbor !== connection.fromRoomId,
        ),
      );
      const distances = mainDistances({ ...graph, main: adjacency }, connection.fromRoomId);
      expect(distances.get(connection.toRoomId) ?? -1).toBeGreaterThanOrEqual(1);
    }
  });

  it('expõe adjacência e ids de conexão coerentes em cada sala', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of [1, 42]) {
        const layout = layoutFor(seed, biome);
        const graph = buildRoomGraph(layout);
        const connections = layout.connections ?? [];

        for (const room of layout.rooms.filter((candidate) => !candidate.id.startsWith('stitch-'))) {
          expect(room.adjacentRoomIds, `${biome}/${seed}/${room.id}`).toEqual(
            graph.main.get(room.id),
          );
          const expected = connections
            .filter(
              (connection) =>
                connection.fromRoomId === room.id || connection.toRoomId === room.id,
            )
            .map((connection) => connection.id)
            .sort();
          expect([...(room.connectionIds ?? [])].sort(), `${biome}/${seed}/${room.id}`).toEqual(expected);
        }
        expect(checkConnections(layout)).toEqual([]);
      }
    }
  });

  it('mantém o grafo determinístico por (seed, bioma)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of [7, 42]) {
        const first = buildSectorGraph(seed, biome);
        const second = buildSectorGraph(seed, biome);
        expect(second).toEqual(first);
        expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      }
    }
  });
});

describe('P4-B — topologias de extração', () => {
  it('observa as 3 variantes em cada bioma e mantém o beacon no piso', () => {
    const seeds = Array.from({ length: 16 }, (_, index) => 1 + index * 37);
    const directions = new Set<string>();
    for (const biome of BIOME_IDS) {
      const topologies = new Set<string>();

      for (const seed of seeds) {
        const layout = layoutFor(seed, biome);
        expect(layout.extractionPoints).toHaveLength(2);
        for (const point of layout.extractionPoints) {
          expect(point.topology, `${biome}/${seed}`).toBeDefined();
          topologies.add(point.topology ?? '');
          const room = roomOf(layout, point.roomId);
          expect(point.y, `${biome}/${seed}/${point.id}`).toBe(floorTopOf(room));
          expect(point.x % TILE, `${biome}/${seed}/${point.id}`).toBe(0);
          const realDirections = new Set(
            room.doorways.map((doorway) => doorway.side).filter((side): side is NonNullable<typeof side> => Boolean(side)),
          );
          for (const direction of point.entryDirections ?? []) {
            directions.add(`${point.topology}:${direction}`);
            expect(realDirections.has(direction), `${biome}/${seed}/${point.id}`).toBe(true);
          }
          expect(point.adjacentRoomIds, `${biome}/${seed}/${point.id}`).toEqual(
            room.adjacentRoomIds,
          );
          expect(point.connectionIds, `${biome}/${seed}/${point.id}`).toEqual(
            room.connectionIds,
          );

          if (point.topology === 'open_passage') {
            expect(point.entryDirections).toEqual(expect.arrayContaining(['left', 'right']));
          }
          if (point.topology === 'well') {
            expect(point.entryDirections).toContain('top');
          }
          if (point.topology === 'sublevel') {
            expect(point.entryDirections).toContain('bottom');
          }
        }
      }

      expect([...topologies].sort(), biome).toEqual([
        'open_passage',
        'sublevel',
        'well',
      ]);
    }
    expect([...directions].length).toBeGreaterThanOrEqual(6);
  });

  it('é determinística por (seed, bioma)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of [1, 42, 4242]) {
        const first = buildSector(seed, biome);
        const second = buildSector(seed, biome);
        expect(
          second.extractionPoints.map((point) => [point.roomId, point.topology, point.entryDirections]),
        ).toEqual(
          first.extractionPoints.map((point) => [point.roomId, point.topology, point.entryDirections]),
        );
      }
    }
  });
});

describe('P4-B — navegabilidade e validação', () => {
  it('valida todos os biomas sem soft-lock (sem grapple obrigatório)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const result = validateLayout(layout);
        expect(result.valid, `${biome}/${seed}: ${formatViolations(result)}`).toBe(true);
        expect(checkNavigability(layout), `${biome}/${seed}`).toEqual([]);
        expect(checkConnections(layout), `${biome}/${seed}`).toEqual([]);
      }
    }
  });

  it('mantém spawn, extrações, cofre e keycard alcançáveis em todas as seeds', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const graph = buildRoomGraph(layout);
        const spawn = layout.rooms.find((room) => room.kind === 'spawn');
        expect(spawn, `${biome}/${seed}`).toBeDefined();
        if (!spawn) {
          continue;
        }
        const distances = mainDistances(graph, spawn.id);
        for (const room of layout.rooms.filter((candidate) => !candidate.id.startsWith('stitch-'))) {
          expect(distances.get(room.id) ?? -1, `${biome}/${seed}/${room.id}`).toBeGreaterThanOrEqual(0);
        }
        for (const point of layout.extractionPoints) {
          expect(distances.get(point.roomId) ?? -1, `${biome}/${seed}`).toBeGreaterThanOrEqual(3);
        }
        expect(distances.get(layout.vaultRoomId) ?? -1, `${biome}/${seed}`).toBeGreaterThanOrEqual(1);
        expect(
          layout.containers.some((container) => container.tableId === 'keycard_crate'),
          `${biome}/${seed}`,
        ).toBe(true);
      }
    }
  });

  it('mantém 12 salas principais e as arestas de ciclo no grafo de portas', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const main = layout.rooms.filter((room) => !room.id.startsWith('stitch-'));
        expect(main, `${biome}/${seed}`).toHaveLength(12);
        const cycleEdges = (layout.connections ?? []).filter((connection) => connection.cycle);
        expect(cycleEdges.length, `${biome}/${seed}`).toBeGreaterThanOrEqual(2);
        const adjacency = graphAdjacency(buildSectorGraph(seed, biome));
        expect(adjacency.size, `${biome}/${seed}`).toBe(12);
      }
    }
  });
});
