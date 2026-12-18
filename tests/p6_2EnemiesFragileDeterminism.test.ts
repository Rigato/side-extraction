/**
 * P6.2 — Posicionamento/facing de inimigos, espelhamento de folhas, recompensa
 * atrás de paredes frágeis, limpeza da validação e determinismo/fronteiras.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  deriveExtractionReinforcements,
  derivePopulation,
  deriveWanderingPatrols,
} from '../src/game/systems/raidPopulation';
import { generateBiomeHazardZones } from '../src/shared/biomeHazardMath';
import { getLootCrateProfile } from '../src/shared/lootCrateProfile';
import {
  planHazardProps,
  planRoomProps,
  planWispPoints,
} from '../src/game/scenes/roomProps';
import type { BiomeId } from '../src/shared/biomes';
import {
  GRID_COLUMNS,
  GRID_GAP_TILES,
  buildSectorGraph,
} from '../src/shared/procgen/graphBuilder';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { collectSurfaces, TILE_SIZE } from '../src/shared/procgen/roomTemplates';
import {
  buildRoomGraph,
  checkNavigability,
  checkPatrolsContained,
  checkRoomFeatures,
  checkRoomThemes,
  checkV04Guarantees,
  checkWorld,
  validateLayout,
  type RoomGraph,
} from '../src/shared/procgen/validation';
import {
  solidTileKind,
  type SectorLayout,
  type SectorRoom,
} from '../src/shared/sector';

const TILE = TILE_SIZE;
const SEEDS = [1, 7, 42, 20261209, 4242] as const;
const BIOMES_ALL: readonly BiomeId[] = ['industrial', 'mall', 'metro', 'labs'];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - TILE;
}

/** Replica `facingTowardRoomEntrance` de `raidPopulation` (porta mais próxima). */
function expectedNearestDoorwayFacing(
  room: SectorRoom,
  x: number,
  y: number,
): 1 | -1 {
  if (room.doorways.length === 0) {
    const centerX = room.bounds.x + room.bounds.width / 2;
    return x < centerX ? 1 : -1;
  }
  let nearest = room.doorways[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const doorway of room.doorways) {
    const centerX = doorway.x + doorway.width / 2;
    const centerY = doorway.y + doorway.height / 2;
    const dist = (centerX - x) ** 2 + (centerY - y) ** 2;
    if (
      dist < bestDist ||
      (dist === bestDist &&
        (doorway.x < nearest.x || (doorway.x === nearest.x && doorway.y < nearest.y)))
    ) {
      bestDist = dist;
      nearest = doorway;
    }
  }
  const centerX = nearest.x + nearest.width / 2;
  if (Math.abs(centerX - x) <= 0.5) {
    const roomCenterX = room.bounds.x + room.bounds.width / 2;
    return x < roomCenterX ? 1 : -1;
  }
  return x < centerX ? 1 : -1;
}

/** Facing do gerador de layout: prioriza portas de entrada no grafo. */
function expectedLayoutFacing(
  layout: SectorLayout,
  biome: BiomeId,
  room: SectorRoom,
  x: number,
  y: number,
): 1 | -1 {
  const graph = buildSectorGraph(layout.seed, biome);
  const node = graph.nodes.find((candidate) => candidate.id === room.id);
  if (!node) {
    return expectedNearestDoorwayFacing(room, x, y);
  }
  const entranceSides = new Set<string>();
  for (const edge of graph.edges) {
    let otherId: string | null = null;
    let side: string | undefined;
    if (edge.from === node.id) {
      otherId = edge.to;
      side = edge.fromSide;
    } else if (edge.to === node.id) {
      otherId = edge.from;
      side = edge.toSide;
    }
    if (!otherId || !side) {
      continue;
    }
    const other = graph.nodes.find((candidate) => candidate.id === otherId);
    if (!other) {
      continue;
    }
    if (other.depth < node.depth || otherId === node.parentId) {
      entranceSides.add(side);
    }
  }
  const allDoorways = room.doorways;
  const entranceDoorways = allDoorways.filter(
    (doorway) => doorway.side !== undefined && entranceSides.has(doorway.side),
  );
  const pool = entranceDoorways.length > 0 ? entranceDoorways : allDoorways;
  if (pool.length === 0) {
    const centerX = room.bounds.x + room.bounds.width / 2;
    return x < centerX ? 1 : -1;
  }
  let nearest = pool[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const doorway of pool) {
    const centerX = doorway.x + doorway.width / 2;
    const centerY = doorway.y + doorway.height / 2;
    const dist = (centerX - x) ** 2 + (centerY - y) ** 2;
    if (
      dist < bestDist ||
      (dist === bestDist &&
        (doorway.x < nearest.x || (doorway.x === nearest.x && doorway.y < nearest.y)))
    ) {
      bestDist = dist;
      nearest = doorway;
    }
  }
  const centerX = nearest.x + nearest.width / 2;
  if (Math.abs(centerX - x) <= 0.5) {
    const roomCenterX = room.bounds.x + room.bounds.width / 2;
    return x < roomCenterX ? 1 : -1;
  }
  return x < centerX ? 1 : -1;
}

function findRoomAt(layout: SectorLayout, x: number, y: number): SectorRoom | undefined {
  return layout.rooms.find(
    (room) =>
      x >= room.bounds.x &&
      x <= room.bounds.x + room.bounds.width &&
      y >= room.bounds.y &&
      y <= room.bounds.y + room.bounds.height,
  );
}

function bfsDistances(
  adjacency: Map<string, string[]>,
  startId: string,
): Map<string, number> {
  const distances = new Map<string, number>();
  if (!adjacency.has(startId)) {
    return distances;
  }
  distances.set(startId, 0);
  const queue = [startId];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (!current) {
      continue;
    }
    const currentDistance = distances.get(current) ?? 0;
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!distances.has(neighbor)) {
        distances.set(neighbor, currentDistance + 1);
        queue.push(neighbor);
      }
    }
  }
  return distances;
}

function fragileShortcutSaving(
  layout: SectorLayout,
  graph: RoomGraph,
  roomId: string,
): number {
  const base = bfsDistances(graph.main, graph.spawnRoomId);
  const adjacency = new Map<string, string[]>();
  for (const [id, neighbors] of graph.main) {
    if (id === roomId) {
      continue;
    }
    adjacency.set(
      id,
      neighbors.filter((neighbor) => neighbor !== roomId),
    );
  }
  const without = bfsDistances(adjacency, graph.spawnRoomId);
  let best = 0;
  for (const [id, distance] of base) {
    if (id === roomId || id === graph.spawnRoomId) {
      continue;
    }
    const alt = without.get(id) ?? -1;
    if (alt >= 0 && distance >= 0) {
      best = Math.max(best, alt - distance);
    }
  }
  return best;
}

function fragileRoomsOf(layout: SectorLayout): SectorRoom[] {
  const rooms: SectorRoom[] = [];
  for (const solid of layout.solids) {
    if (solidTileKind(solid) !== 'fragile') {
      continue;
    }
    const room = layout.rooms.find((candidate) =>
      candidate.solids.some(
        (entry) =>
          solidTileKind(entry) === 'fragile' &&
          entry.x === solid.x &&
          entry.y === solid.y &&
          entry.width === solid.width &&
          entry.height === solid.height,
      ),
    );
    if (room && !rooms.some((entry) => entry.id === room.id)) {
      rooms.push(room);
    }
  }
  return rooms;
}

describe('P6.2/WP2 — posicionamento e orientação inicial dos inimigos', () => {
  it('corporate/researcher priorizam superfícies elevadas; pressão prioriza piso', () => {
    let tacticalElevated = 0;
    let pressureFloor = 0;
    let pressureWithAnchors = 0;
    let pressureNearAnchor = 0;

    for (const biome of BIOMES_ALL) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const spawn of layout.enemySpawns) {
          const room = layout.rooms.find((candidate) => candidate.id === spawn.roomId);
          expect(room, `${biome}/${seed}/${spawn.roomId}`).toBeDefined();
          if (!room) {
            continue;
          }
          const floorTop = floorTopOf(room);
          const surfaces = collectSurfaces(room.solids, room.bounds, {
            minWidthPx: 2 * TILE,
            maxHeightPx: TILE,
          });
          const elevated = surfaces.filter((surface) => surface.y < floorTop);
          const floorSurfaces = surfaces.filter((surface) => surface.y >= floorTop);

          if (spawn.archetypeId === 'corporate' || spawn.archetypeId === 'researcher') {
            if (elevated.length > 0) {
              tacticalElevated += 1;
              expect(
                spawn.y,
                `${biome}/${seed}/${spawn.roomId}/${spawn.archetypeId}: não subiu ao overwatch`,
              ).toBeLessThan(floorTop);
            }
          } else if (
            spawn.archetypeId === 'scavenger' ||
            spawn.archetypeId === 'mutant_stalker' ||
            spawn.archetypeId === 'mutant_brute'
          ) {
            pressureFloor += 1;
            if (floorSurfaces.length > 0) {
              expect(
                floorSurfaces.some((surface) => surface.y === spawn.y),
                `${biome}/${seed}/${spawn.roomId}/${spawn.archetypeId}: fora do piso`,
              ).toBe(true);
            }
            const anchors: number[] = [];
            for (const feature of room.features ?? []) {
              if (feature.kind === 'cover' || feature.kind === 'niche') {
                anchors.push(feature.x, feature.x + feature.width);
              }
            }
            for (const doorway of room.doorways) {
              anchors.push(doorway.x, doorway.x + doorway.width);
            }
            if (anchors.length > 0) {
              pressureWithAnchors += 1;
              const distance = Math.min(
                ...anchors.map((anchor) => Math.abs(anchor - spawn.x)),
              );
              if (distance <= TILE) {
                pressureNearAnchor += 1;
              }
            }
          }
        }
      }
    }

    expect(tacticalElevated).toBeGreaterThan(0);
    expect(pressureFloor).toBeGreaterThan(0);
    expect(pressureWithAnchors).toBeGreaterThan(0);
    expect(pressureNearAnchor / pressureWithAnchors).toBeGreaterThanOrEqual(0.85);
  });

  it('facing inicial aponta para a porta de entrada mais próxima (layout e reforços de raidPopulation)', () => {
    let layoutChecked = 0;
    let extrasChecked = 0;
    let reinforcementsChecked = 0;
    let wanderChecked = 0;
    const seenFacings = new Set<number>();

    for (const biome of BIOMES_ALL) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const spawn of layout.enemySpawns) {
          const room = layout.rooms.find((candidate) => candidate.id === spawn.roomId);
          if (!room) {
            continue;
          }
          layoutChecked += 1;
          seenFacings.add(spawn.facing);
          expect(
            spawn.facing,
            `${biome}/${seed}/${spawn.roomId} layout facing`,
          ).toBe(expectedLayoutFacing(layout, biome, room, spawn.x, spawn.y));
        }

        const derived = derivePopulation(layout);
        for (let index = layout.enemySpawns.length; index < derived.enemySpawns.length; index += 1) {
          const spawn = derived.enemySpawns[index];
          if (!spawn) {
            continue;
          }
          let room: SectorRoom | undefined;
          if (spawn.id.startsWith('enemy-boss-')) {
            room = layout.rooms.find((candidate) => candidate.id === layout.vaultRoomId);
          } else if (spawn.id.startsWith('enemy-dark-')) {
            room = layout.rooms.find(
              (candidate) => spawn.id === `enemy-dark-${candidate.id}-0`,
            );
          }
          if (!room) {
            continue;
          }
          extrasChecked += 1;
          seenFacings.add(spawn.facing);
          expect(
            spawn.facing,
            `${biome}/${seed}/${spawn.id}: facing de extra`,
          ).toBe(expectedNearestDoorwayFacing(room, spawn.x, spawn.y));
        }

        for (const point of layout.extractionPoints) {
          for (const wave of [1, 2]) {
            const spawns = deriveExtractionReinforcements(layout, point.id, wave);
            for (const spawn of spawns) {
              const room = findRoomAt(layout, spawn.x, spawn.y);
              if (!room) {
                continue;
              }
              reinforcementsChecked += 1;
              seenFacings.add(spawn.facing);
              expect(
                spawn.facing,
                `${biome}/${seed}/${spawn.id}: facing de reforço`,
              ).toBe(expectedNearestDoorwayFacing(room, spawn.x, spawn.y));
            }
          }
        }

        const wanderers = deriveWanderingPatrols(layout, 3);
        for (const spawn of wanderers) {
          const room = findRoomAt(layout, spawn.x, spawn.y);
          if (!room) {
            continue;
          }
          wanderChecked += 1;
          seenFacings.add(spawn.facing);
          expect(
            spawn.facing,
            `${biome}/${seed}/${spawn.id}: facing de patrulha`,
          ).toBe(expectedNearestDoorwayFacing(room, spawn.x, spawn.y));
        }
      }
    }

    expect(layoutChecked).toBeGreaterThan(0);
    expect(extrasChecked).toBeGreaterThan(0);
    expect(reinforcementsChecked).toBeGreaterThan(0);
    expect(wanderChecked).toBeGreaterThan(0);
    expect(seenFacings.has(1)).toBe(true);
    expect(seenFacings.has(-1)).toBe(true);
  });

  it('patrulhas iniciais ficam contidas no apoio e alinhadas ao tile', () => {
    let checked = 0;
    for (const biome of BIOMES_ALL) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const spawn of layout.enemySpawns) {
          const room = layout.rooms.find((candidate) => candidate.id === spawn.roomId);
          expect(room).toBeDefined();
          if (!room) {
            continue;
          }
          checked += 1;
          expect(spawn.x % TILE, `${biome}/${seed}/${spawn.roomId} x`).toBe(0);
          expect(spawn.y % TILE, `${biome}/${seed}/${spawn.roomId} y`).toBe(0);
          expect(spawn.patrolMinX).toBeLessThanOrEqual(spawn.x);
          expect(spawn.patrolMaxX).toBeGreaterThanOrEqual(spawn.x);
          expect(spawn.patrolMinX).toBeGreaterThanOrEqual(room.bounds.x);
          expect(spawn.patrolMaxX).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
          const support = room.solids.find(
            (solid) =>
              solid.y === spawn.y &&
              solid.x <= spawn.patrolMinX &&
              solid.x + solid.width >= spawn.patrolMaxX &&
              solid.x <= spawn.x &&
              solid.x + solid.width >= spawn.x,
          );
          expect(
            support,
            `${biome}/${seed}/${spawn.roomId}: patrulha sem apoio`,
          ).toBeDefined();
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('P6.2/WP2 — espelhamento de folhas, frágeis e validação limpa', () => {
  it('espelha folhas elevadas deterministicamente por seed; cofre aparece dos dois lados e malha 2×5 é válida', () => {
    const vaultSides = new Set<string>();
    const optionalSides = new Set<string>();
    const graphSeeds = Array.from({ length: 16 }, (_, index) => 1 + index * 17);

    for (const biome of BIOMES_ALL) {
      for (const seed of graphSeeds) {
        const graph = buildSectorGraph(seed, biome);
        expect(buildSectorGraph(seed, biome), `${biome}/${seed}`).toEqual(graph);

        expect(graph.gridPlan.columns).toBe(GRID_COLUMNS);
        expect(graph.gridPlan.gapTiles).toBe(GRID_GAP_TILES);
        expect(graph.gridPlan.columnWidthsTiles).toHaveLength(GRID_COLUMNS);
        expect(graph.gridPlan.columnWidthsTiles.every((width) => width > 0)).toBe(true);

        const gridNodes = graph.nodes.filter((node) => node.grid !== undefined);
        expect(gridNodes.length, `${biome}/${seed}`).toBe(GRID_COLUMNS * 2);
        const cells = new Set(
          gridNodes.map((node) => `${node.grid?.row}:${node.grid?.col}`),
        );
        expect(cells.size).toBe(GRID_COLUMNS * 2);
        const leaves = graph.gridPlan.leaves;
        expect(leaves).toHaveLength(2);
        const vaultLeaf = leaves.find((leaf) => leaf.role === 'vault');
        const optionalLeaf = leaves.find((leaf) => leaf.role === 'optional');
        expect(vaultLeaf, `${biome}/${seed}: folha do cofre`).toBeDefined();
        expect(optionalLeaf, `${biome}/${seed}: folha opcional`).toBeDefined();
        if (!vaultLeaf || !optionalLeaf) {
          continue;
        }
        expect(vaultLeaf.side).not.toBe(optionalLeaf.side);
        vaultSides.add(vaultLeaf.side);
        optionalSides.add(optionalLeaf.side);

        for (const leaf of leaves) {
          const node = graph.nodes.find((candidate) => candidate.id === leaf.roomId);
          expect(node, `${biome}/${seed}/${leaf.roomId}`).toBeDefined();
          expect(node?.role).toBe(leaf.role === 'vault' ? 'vault' : 'optional');
          expect(node?.grid).toBeUndefined();
          expect(node?.parentId).toBe(leaf.hostRoomId);
          expect(leaf.upperLevelTiles).toBeGreaterThanOrEqual(3);
          const host = graph.nodes.find((candidate) => candidate.id === leaf.hostRoomId);
          expect(host, `${biome}/${seed}: host ${leaf.hostRoomId}`).toBeDefined();
          expect(host?.grid?.col).toBe(leaf.side === 'left' ? 0 : GRID_COLUMNS - 1);
          expect(host?.hostOf).toBe(leaf.roomId);
        }
      }
    }

    expect([...vaultSides].sort()).toEqual(['left', 'right']);
    expect([...optionalSides].sort()).toEqual(['left', 'right']);

    for (const biome of BIOMES_ALL) {
      for (const seed of [1, 7, 42, 20261209]) {
        const layout = layoutFor(seed, biome);
        // `layout.seed` é a seed efetiva da tentativa (lida pelo grafo que a
        // originou); retentativas podem diferir da seed de entrada.
        const effectiveGraph = buildSectorGraph(layout.seed, biome);
        expect(layout.vaultRoomId).toBe(
          effectiveGraph.gridPlan.leaves.find((leaf) => leaf.role === 'vault')?.roomId,
        );
        expect(validateLayout(layout).valid, `${biome}/${seed}`).toBe(true);
      }
    }
  });

  it('toda sala selada por parede frágil tem recompensa tangível; removê-la acusa v04-guarantee', () => {
    let fragileRooms = 0;
    let roomsWithRewardContainer = 0;
    let roomsWithShortcut = 0;
    let mutated: { layout: SectorLayout; roomId: string } | null = null;

    for (const biome of BIOMES_ALL) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const graph = buildRoomGraph(layout);
        const rooms = fragileRoomsOf(layout);
        expect(rooms.length, `${biome}/${seed}`).toBeGreaterThanOrEqual(2);

        for (const room of rooms) {
          fragileRooms += 1;
          const rewardContainers = layout.containers.filter(
            (container) =>
              container.roomId === room.id &&
              (container.profileId === 'military' ||
                container.profileId === 'tech' ||
                container.profileId === 'medical'),
          );
          const saving = fragileShortcutSaving(layout, graph, room.id);
          if (rewardContainers.length > 0) {
            roomsWithRewardContainer += 1;
          }
          if (saving >= 2) {
            roomsWithShortcut += 1;
          }
          expect(
            rewardContainers.length > 0 || saving >= 2,
            `${biome}/${seed}/${room.id}: sem recompensa (saving=${saving})`,
          ).toBe(true);

          if (!mutated && rewardContainers.length > 0 && saving < 2) {
            mutated = { layout, roomId: room.id };
          }
        }
      }
    }

    expect(fragileRooms).toBeGreaterThan(0);
    expect(roomsWithRewardContainer).toBeGreaterThan(0);
    expect(mutated, 'nenhuma sala frágil sem atalho para testar remoção de recompensa').not.toBeNull();
    if (!mutated) {
      return;
    }
    const clone = JSON.parse(JSON.stringify(mutated.layout)) as SectorLayout;
    const common = getLootCrateProfile('common');
    const room = clone.rooms.find((candidate) => candidate.id === mutated.roomId);
    expect(room).toBeDefined();
    for (const container of clone.containers) {
      if (
        container.roomId === mutated.roomId &&
        (container.profileId === 'military' ||
          container.profileId === 'tech' ||
          container.profileId === 'medical')
      ) {
        container.profileId = common.id;
        container.tableId = common.tableId;
        container.title = common.title;
        container.textureKey = common.textureKey;
      }
    }
    const violations = validateLayout(clone).violations.filter(
      (violation) =>
        violation.code === 'v04-guarantee' &&
        violation.message.includes(mutated.roomId),
    );
    expect(violations.length).toBeGreaterThan(0);
    expect(
      checkV04Guarantees(clone).some(
        (violation) =>
          violation.code === 'v04-guarantee' &&
          violation.message.includes(mutated.roomId),
      ),
    ).toBe(true);
  });

  it('amostra de validateLayout fica limpa em múltiplas seeds × 4 biomas (checkers individuais)', () => {
    for (const biome of BIOMES_ALL) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const label = `${biome}/${seed}`;
        const result = validateLayout(layout);
        expect(result.valid, `${label}: ${result.violations.map((v) => v.code).join(',')}`).toBe(
          true,
        );
        expect(result.violations, label).toEqual([]);
        expect(checkWorld(layout), `${label}: world`).toEqual([]);
        expect(checkRoomFeatures(layout), `${label}: room-features`).toEqual([]);
        expect(checkRoomThemes(layout), `${label}: room-themes`).toEqual([]);
        expect(checkNavigability(layout), `${label}: navigability`).toEqual([]);
        expect(checkPatrolsContained(layout), `${label}: patrulhas`).toEqual([]);
        expect(checkV04Guarantees(layout), `${label}: v04`).toEqual([]);
      }
    }
  });
});

describe('P6.2/WP3 — determinismo total e fronteiras da geração', () => {
  it('repetir grafo/setor/roomProps/hazards/wisp/zones com as mesmas seeds ⇒ deep-equal', () => {
    for (const biome of BIOMES_ALL) {
      for (const seed of [7, 42] as const) {
        const graphA = buildSectorGraph(seed, biome);
        const graphB = buildSectorGraph(seed, biome);
        expect(graphB, `${biome}/${seed}: grafo`).toEqual(graphA);

        const layoutA = buildSector(seed, biome);
        const layoutB = buildSector(seed, biome);
        expect(layoutB, `${biome}/${seed}: setor`).toEqual(layoutA);

        expect(planRoomProps(layoutB), `${biome}/${seed}: props`).toEqual(
          planRoomProps(layoutA),
        );
        expect(planHazardProps(layoutB), `${biome}/${seed}: hazards`).toEqual(
          planHazardProps(layoutA),
        );
        expect(planWispPoints(layoutB), `${biome}/${seed}: wisps`).toEqual(
          planWispPoints(layoutA),
        );
        expect(
          generateBiomeHazardZones(layoutB),
          `${biome}/${seed}: zonas de bioma`,
        ).toEqual(generateBiomeHazardZones(layoutA));
      }
    }
  });

  it('lógica de geração não usa APIs proibidas (Math.random/Date.now/performance.now/crypto/localeCompare)', () => {
    const procgenDir = join(ROOT, 'src', 'shared', 'procgen');
    const files = [
      ...readdirSync(procgenDir)
        .filter((name) => name.endsWith('.ts'))
        .map((name) => join(procgenDir, name)),
      join(ROOT, 'src', 'game', 'scenes', 'roomProps.ts'),
      join(ROOT, 'src', 'shared', 'biomeHazardMath.ts'),
      join(ROOT, 'src', 'game', 'systems', 'raidPopulation.ts'),
      join(ROOT, 'src', 'game', 'systems', 'tacticalAiMath.ts'),
      join(ROOT, 'src', 'shared', 'biomes.ts'),
    ];
    expect(files.length).toBeGreaterThanOrEqual(10);

    const forbidden: Array<[string, RegExp]> = [
      ['Math.random', /Math\.random\s*\(/],
      ['Date.now', /Date\.now\s*\(/],
      ['performance.now', /performance\.now\s*\(/],
      ['crypto', /\bcrypto\./],
      ['localeCompare', /\.localeCompare\s*\(/],
    ];
    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const [name, pattern] of forbidden) {
        if (pattern.test(source)) {
          violations.push(`${file.replace(`${ROOT}/`, '')}: ${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
