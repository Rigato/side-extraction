/**
 * Montagem espacial do setor procedural (v0.3 → P4-B/WP4.8).
 *
 * Recebe a seed, constrói o grafo (`graphBuilder`) e materializa a malha 2×5
 * com corredores de costura, escotilhas verticais e folhas laterais. O grafo
 * tem ciclos reais (3–5 colunas com ligação vertical) e cada câmara de extração
 * expõe sua topologia e direções de entrada no layout.
 *
 * ## Garantias
 *
 * - `buildSector(seed)` é **total**: tenta até `MAX_SECTOR_ATTEMPTS` seeds
 *   derivadas (`seedForAttempt`) e só lança erro depois disso.
 * - Determinístico: mesma seed + bioma ⇒ layout deep-equal, arrays em ordem
 *   estável, nenhum `localeCompare`.
 * - Nenhuma fonte de aleatoriedade além de `mulberry32`/`fnv1a`.
 * - O layout devolvido passa em `validateLayout`.
 */
import type { BiomeId } from '../biomes';
import { tileKeysForBiome } from '../biomes';
import { KEYCARD_LOOT_TABLE_ID } from '../loot';
import { getLootCrateProfile, profileForLootTable } from '../lootCrateProfile';
import { solidTileKind } from '../sector';
import type {
  DoorSide,
  RoomKind,
  SectorConnection,
  SectorContainer,
  SectorDoorway,
  SectorEnemySpawn,
  SectorExtractionPoint,
  SectorLayout,
  SectorRoom,
  SectorRoomFeature,
  SectorSolid,
  SectorTile,
} from '../sector';
import {
  buildSectorGraph,
  MAX_CONTAINERS,
  nodeById,
  type ContainerPlan,
  type GridLeafPlan,
  type SectorGraph,
  type SectorGraphEdge,
  type SectorGraphNode,
} from './graphBuilder';
import {
  collectSurfaces,
  HALF_COVER_HEIGHT_PX,
  instantiateRoom,
  instantiateStitch,
  TILE_SIZE,
  tileRectToPx,
  WORLD_MARGIN_TILES,
  WORLD_MAX_HEIGHT,
  WORLD_MAX_WIDTH,
  type InstantiatedRoom,
  type RoomDoorSpec,
  type StitchDoorSpec,
} from './roomTemplates';
import {
  deriveRoomTheme,
  deriveStitchProfile,
  fragileRewardProfileIdForTheme,
} from './roomTheme';
import {
  mulberry32,
  randomInt,
  seedForAttempt,
  seedForBiome,
  seedForContainer,
  seedForEnemy,
  seedForRoom,
  type Rng,
} from './seedMath';
import {
  analyzeRoomSurfaces,
  buildRoomGraph,
  isOptionalMainRoom,
  KEYCARD_MIN_GRAPH_DISTANCE,
  MAX_FRAGILE_WALLS,
  MIN_FRAGILE_WALLS,
  STITCH_ID_PREFIX,
  mainDistances,
  validateLayout,
} from './validation';

export type { BiomeId } from '../biomes';
export {
  biomeOf,
  lootProfileForBiome,
  parallaxKeysForBiome,
  populationProfileForBiome,
  propsForBiome,
  tileKeysForBiome,
} from '../biomes';

/* -------------------------------------------------------------------------- */
/* Constantes                                                                 */
/* -------------------------------------------------------------------------- */

export const MAX_SECTOR_ATTEMPTS = 64;
export const MAX_PLACEMENT_TRIALS = 40_000;

/** Largura do corredor de costura lateral, em tiles. */
export const STITCH_FLAT_WIDTH_TILES = 4;
export const STITCH_STAIR_WIDTH_TILES = 4;
export const STITCH_EXTRA_HEIGHT_TILES = 4;
export const STACK_GAP_TILES = 1;
export const PLACEMENT_OFFSETS_TILES = [0] as const;
export const HOST_UPPER_LEVELS = [6, 9, 12] as const;
export const ROOM_SIZE_BIAS = 0.5;

export const CONTENT_MAX_WIDTH_PX = WORLD_MAX_WIDTH - 2 * WORLD_MARGIN_TILES * TILE_SIZE;
export const CONTENT_MAX_HEIGHT_PX = WORLD_MAX_HEIGHT - 2 * WORLD_MARGIN_TILES * TILE_SIZE;

const TILE = TILE_SIZE;
const GRID_GAP_TILES = 4;
const LEAF_STITCH_TILES = 4;

const VAULT_CONTAINER_TITLE = 'Cofre Protegido';
const KEYCARD_CONTAINER_TITLE = 'Caixa de Acesso';
const CONTAINER_SIZE = TILE;

/* -------------------------------------------------------------------------- */
/* Tipos internos                                                             */
/* -------------------------------------------------------------------------- */

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface RoomPlacement {
  readonly nodeId: string;
  readonly templateId: SectorGraphNode['templateId'];
  readonly kind: RoomKind;
  readonly widthTiles: number;
  readonly heightTiles: number;
  x: number;
  y: number;
  doors: RoomDoorSpec[];
}

interface StitchPlacement {
  readonly id: string;
  readonly edgeId: string;
  readonly x: number;
  readonly y: number;
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly doors: StitchDoorSpec[];
}

interface ConnectionDraft {
  readonly edgeId: string;
  readonly fromRoomId: string;
  readonly toRoomId: string;
  readonly stitchRoomId: string | null;
  readonly kind: 'floor' | 'vertical' | 'upper';
  readonly fromSide: DoorSide;
  readonly toSide: DoorSide;
  readonly fromLevelTiles: number;
  readonly toLevelTiles: number;
}

interface Sketch {
  readonly graph: SectorGraph;
  readonly rooms: RoomPlacement[];
  readonly stitches: StitchPlacement[];
  readonly connections: ConnectionDraft[];
  readonly spawnPoint: { x: number; y: number };
}

class PlacementFailure extends Error {}

/* -------------------------------------------------------------------------- */
/* Utilidades geométricas                                                     */
/* -------------------------------------------------------------------------- */

function floorTopOf(room: { y: number; heightTiles: number }): number {
  return room.y + (room.heightTiles - 1) * TILE;
}

function compareIdsBinary(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function textureKeyForTile(tile: SectorTile, biome: BiomeId): string {
  const keys = tileKeysForBiome(biome);
  switch (tile) {
    case 'floor':
      return keys.floor;
    case 'wall':
      return keys.wall;
    case 'metal':
      return keys.platform;
  }
}

function sortDoors(doors: readonly RoomDoorSpec[]): RoomDoorSpec[] {
  const order: Record<DoorSide, number> = { left: 0, right: 1, top: 2, bottom: 3 };
  return [...doors].sort(
    (a, b) =>
      order[a.side] - order[b.side] ||
      a.levelTiles - b.levelTiles ||
      (a.columnTiles ?? 0) - (b.columnTiles ?? 0),
  );
}

function addDoor(room: RoomPlacement, door: RoomDoorSpec): void {
  room.doors.push(door);
}

function findDoorway(
  room: SectorRoom,
  side: DoorSide,
  levelTiles: number,
  columnTiles?: number,
): SectorDoorway | undefined {
  return room.doorways.find(
    (doorway) =>
      doorway.side === side &&
      (doorway.levelTiles ?? 0) === levelTiles &&
      (columnTiles === undefined || (doorway.columnTiles ?? -1) === columnTiles),
  );
}

/* -------------------------------------------------------------------------- */
/* Sketch da malha 2×5 + folhas                                               */
/* -------------------------------------------------------------------------- */

function hostSideByRoom(graph: SectorGraph): Map<string, 'left' | 'right'> {
  const map = new Map<string, 'left' | 'right'>();
  for (const leaf of graph.gridPlan.leaves) {
    map.set(leaf.hostRoomId, leaf.side);
  }
  return map;
}

function chooseVerticalDoorColumn(
  widthTiles: number,
  hostSide: 'left' | 'right' | undefined,
  rng: Rng,
): number {
  const maxColumn = widthTiles - 3;
  if (maxColumn < 1) {
    return 1;
  }
  if (hostSide === 'left') {
    // A escada da porta elevada ocupa a borda esquerda; a escotilha fica do
    // centro para a direita para não conflitar com o patamar.
    const landingEdge = Math.min(4, Math.max(2, widthTiles - 2));
    const min = Math.min(maxColumn, landingEdge + 1);
    return randomInt(Math.max(1, min), maxColumn, rng);
  }
  if (hostSide === 'right') {
    // Idem, espelhado: deixa livre a faixa do patamar da direita.
    const landingEdge = Math.min(4, Math.max(2, widthTiles - 2));
    const safeMax = Math.max(1, widthTiles - landingEdge - 3);
    const max = Math.min(maxColumn, safeMax);
    return randomInt(1, Math.max(1, max), rng);
  }
  return randomInt(1, maxColumn, rng);
}

function sketchSector(graph: SectorGraph, seed: number, biome: BiomeId): Sketch {
  const columnWidths = graph.gridPlan.columnWidthsTiles;
  const columnX: number[] = [];
  let cursor = 0;
  for (let col = 0; col < graph.gridPlan.columns; col += 1) {
    columnX.push(cursor);
    cursor += (columnWidths[col] ?? 12) + GRID_GAP_TILES;
  }

  const rooms = new Map<string, RoomPlacement>();
  const byGrid = new Map<string, RoomPlacement>();
  const baseFloor = 0;

  for (const node of graph.nodes) {
    if (!node.grid) {
      continue;
    }
    const widthTiles = node.widthTiles ?? 12;
    const heightTiles = node.heightTiles ?? 8;
    const x = (columnX[node.grid.col] ?? 0) * TILE;
    if (node.grid.row === 'bottom') {
      const y = baseFloor - (heightTiles - 1) * TILE;
      const placement: RoomPlacement = {
        nodeId: node.id,
        templateId: node.templateId,
        kind: node.kind,
        widthTiles,
        heightTiles,
        x,
        y,
        doors: [],
      };
      rooms.set(node.id, placement);
      byGrid.set(`${node.grid.col}:${node.grid.row}`, placement);
    } else {
      const bottom = byGrid.get(`${node.grid.col}:bottom`);
      if (!bottom) {
        throw new PlacementFailure(`sketchSector: coluna ${node.grid.col} sem módulo inferior.`);
      }
      const y = bottom.y - heightTiles * TILE;
      const placement: RoomPlacement = {
        nodeId: node.id,
        templateId: node.templateId,
        kind: node.kind,
        widthTiles,
        heightTiles,
        x,
        y,
        doors: [],
      };
      rooms.set(node.id, placement);
      byGrid.set(`${node.grid.col}:${node.grid.row}`, placement);
    }
  }

  // Folhas laterais (fora da malha).
  const hostSides = hostSideByRoom(graph);
  for (const leaf of graph.gridPlan.leaves) {
    const node = nodeById(graph, leaf.roomId);
    const host = rooms.get(leaf.hostRoomId);
    if (!node || !host) {
      throw new PlacementFailure(`sketchSector: folha ${leaf.roomId} sem host.`);
    }
    const widthTiles = node.widthTiles ?? 12;
    const heightTiles = node.heightTiles ?? 8;
    const hostFloor = floorTopOf(host);
    const leafFloor = hostFloor - leaf.upperLevelTiles * TILE;
    const x =
      leaf.side === 'left'
        ? host.x - LEAF_STITCH_TILES * TILE - widthTiles * TILE
        : host.x + host.widthTiles * TILE + LEAF_STITCH_TILES * TILE;
    const y = leafFloor - (heightTiles - 1) * TILE;
    rooms.set(node.id, {
      nodeId: node.id,
      templateId: node.templateId,
      kind: node.kind,
      widthTiles,
      heightTiles,
      x,
      y,
      doors: [],
    });
  }

  const stitches: StitchPlacement[] = [];
  const connections: ConnectionDraft[] = [];

  for (const edge of graph.edges) {
    if (edge.placement === 'horizontal') {
      const from = rooms.get(edge.from);
      const to = rooms.get(edge.to);
      if (!from || !to) {
        throw new PlacementFailure(`sketchSector: aresta ${edge.id} sem salas.`);
      }
      addDoor(from, { side: 'right', levelTiles: 0 });
      addDoor(to, { side: 'left', levelTiles: 0 });

      const stitchX = from.x + from.widthTiles * TILE;
      const fromFloor = floorTopOf(from);
      const toFloor = floorTopOf(to);
      const stitchFloor = Math.max(fromFloor, toFloor);
      const offsetTiles = Math.abs(toFloor - fromFloor) / TILE;
      const heightTiles = Math.max(STITCH_EXTRA_HEIGHT_TILES, offsetTiles + STITCH_EXTRA_HEIGHT_TILES);
      stitches.push({
        id: `stitch-${edge.id}`,
        edgeId: edge.id,
        x: stitchX,
        y: stitchFloor - (heightTiles - 1) * TILE,
        widthTiles: Math.max(4, GRID_GAP_TILES),
        heightTiles,
        doors: [
          { side: 'left', levelTiles: (stitchFloor - fromFloor) / TILE },
          { side: 'right', levelTiles: (stitchFloor - toFloor) / TILE },
        ],
      });
      connections.push({
        edgeId: edge.id,
        fromRoomId: edge.from,
        toRoomId: edge.to,
        stitchRoomId: `stitch-${edge.id}`,
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
      });
      continue;
    }

    if (edge.placement === 'vertical') {
      const bottom = rooms.get(edge.from);
      const top = rooms.get(edge.to);
      if (!bottom || !top) {
        throw new PlacementFailure(`sketchSector: aresta vertical ${edge.id} sem salas.`);
      }
      const columnTiles = chooseVerticalDoorColumn(
        bottom.widthTiles,
        hostSides.get(bottom.nodeId) ?? hostSides.get(top.nodeId),
        mulberry32(seedForRoom(seed, `vdoor:${edge.id}`)),
      );
      addDoor(bottom, { side: 'top', levelTiles: 0, columnTiles });
      addDoor(top, { side: 'bottom', levelTiles: 0, columnTiles });
      connections.push({
        edgeId: edge.id,
        fromRoomId: edge.from,
        toRoomId: edge.to,
        stitchRoomId: null,
        kind: 'vertical',
        fromSide: 'top',
        toSide: 'bottom',
        fromLevelTiles: 0,
        toLevelTiles: 0,
      });
      continue;
    }

    if (edge.placement === 'upper') {
      const host = rooms.get(edge.from);
      const leaf = rooms.get(edge.to);
      if (!host || !leaf) {
        throw new PlacementFailure(`sketchSector: folha ${edge.to} sem host.`);
      }
      const plan = graph.gridPlan.leaves.find((entry) => entry.roomId === edge.to);
      if (!plan) {
        throw new PlacementFailure(`sketchSector: plano da folha ${edge.to} ausente.`);
      }
      const hostSide = plan.side;
      const leafSide: DoorSide = hostSide === 'left' ? 'right' : 'left';
      const stitchX =
        hostSide === 'left'
          ? host.x - LEAF_STITCH_TILES * TILE
          : host.x + host.widthTiles * TILE;
      const leafFloor = leaf.y + (leaf.heightTiles - 1) * TILE;
      addDoor(host, { side: hostSide, levelTiles: plan.upperLevelTiles });
      addDoor(leaf, { side: leafSide, levelTiles: 0 });
      stitches.push({
        id: `stitch-${edge.id}`,
        edgeId: edge.id,
        x: stitchX,
        y: leafFloor - (LEAF_STITCH_TILES - 1) * TILE,
        widthTiles: LEAF_STITCH_TILES,
        heightTiles: LEAF_STITCH_TILES,
        doors: [
          { side: 'left', levelTiles: 0 },
          { side: 'right', levelTiles: 0 },
        ],
      });
      connections.push({
        edgeId: edge.id,
        fromRoomId: edge.from,
        toRoomId: edge.to,
        stitchRoomId: `stitch-${edge.id}`,
        kind: 'upper',
        fromSide: hostSide,
        toSide: leafSide,
        fromLevelTiles: plan.upperLevelTiles,
        toLevelTiles: 0,
      });
    }
  }

  const spawnNode = nodeById(graph, graph.gridPlan.spawnCellId);
  const spawnRoom = rooms.get(graph.gridPlan.spawnCellId);
  if (!spawnNode || !spawnRoom) {
    throw new PlacementFailure('sketchSector: sala de spawn ausente.');
  }

  const spawnPoint = {
    x: spawnRoom.x + Math.floor(spawnRoom.widthTiles / 2) * TILE,
    y: floorTopOf(spawnRoom),
  };

  return {
    graph,
    rooms: graph.nodes
      .map((node) => rooms.get(node.id))
      .filter((room): room is RoomPlacement => Boolean(room)),
    stitches,
    connections,
    spawnPoint,
  };
}

/* -------------------------------------------------------------------------- */
/* Instanciação em px                                                         */
/* -------------------------------------------------------------------------- */

function stripCoversOnMetal(room: SectorRoom): void {
  const removedRects = new Set<string>();
  const keyOf = (rect: { x: number; y: number; width: number; height: number }): string =>
    `${rect.x}:${rect.y}:${rect.width}:${rect.height}`;

  room.solids = room.solids.filter((solid) => {
    const coverLike =
      solid.halfCover === true ||
      (solidTileKind(solid) === 'wall' &&
        solid.x !== room.bounds.x &&
        solid.x + solid.width !== room.bounds.x + room.bounds.width &&
        solid.y !== room.bounds.y);
    if (!coverLike) {
      return true;
    }
    const base = solid.y + solid.height;
    const restsOnMetal = room.solids.some(
      (metal) =>
        metal !== solid &&
        solidTileKind(metal) === 'metal' &&
        metal.halfCover !== true &&
        metal.width > 0 &&
        metal.height > 0 &&
        metal.y === base &&
        solid.x < metal.x + metal.width &&
        solid.x + solid.width > metal.x,
    );
    if (restsOnMetal) {
      removedRects.add(keyOf(solid));
      return false;
    }
    return true;
  });

  if (removedRects.size > 0 && room.features) {
    room.features = room.features.filter(
      (feature) =>
        !(
          feature.kind === 'cover' &&
          removedRects.has(keyOf(feature))
        ),
    );
  }
}

function instantiateRoomPx(
  placement: RoomPlacement,
  seed: number,
  offsetX: number,
  offsetY: number,
  biome: BiomeId,
): { room: SectorRoom; instantiated: InstantiatedRoom } {
  const rng = mulberry32(seedForRoom(seed, `${placement.nodeId}:content`));
  const instantiated = instantiateRoom(
    placement.templateId,
    placement.widthTiles,
    placement.heightTiles,
    sortDoors(placement.doors),
    rng,
    biome,
  );

  const originX = placement.x + offsetX;
  const originY = placement.y + offsetY;

  const solids: SectorSolid[] = instantiated.solids.map((solid) => {
    const px = tileRectToPx(solid, originX, originY);
    if (solid.halfCover) {
      // P6.2/WP2: meia-cobertura real — base no piso (grid), topo 34 px acima.
      const bottom = px.y + px.height;
      const height = HALF_COVER_HEIGHT_PX;
      return {
        x: px.x,
        y: bottom - height,
        width: px.width,
        height,
        tile: solid.tile,
        halfCover: true,
        ...(biome === 'industrial' ? {} : { textureKey: textureKeyForTile(solid.tile, biome) }),
      };
    }
    return {
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
      tile: solid.tile,
      ...(biome === 'industrial' ? {} : { textureKey: textureKeyForTile(solid.tile, biome) }),
    };
  });

  const doorways: SectorDoorway[] = instantiated.doorways.map((doorway) => {
    const px = tileRectToPx(doorway.rect, originX, originY);
    return {
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
      side: doorway.side,
      levelTiles: doorway.levelTiles,
      ...(doorway.columnTiles === undefined ? {} : { columnTiles: doorway.columnTiles }),
    };
  });

  const features: SectorRoomFeature[] | undefined = instantiated.features?.map((feature) => {
    const px = tileRectToPx(feature, originX, originY);
    if (feature.halfCover) {
      const bottom = px.y + px.height;
      const height = HALF_COVER_HEIGHT_PX;
      return {
        kind: feature.kind,
        x: px.x,
        y: bottom - height,
        width: px.width,
        height,
        halfCover: true,
      };
    }
    return {
      kind: feature.kind,
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
    };
  });

  const room: SectorRoom = {
    id: placement.nodeId,
    kind: placement.kind,
    templateId: placement.templateId,
    theme: deriveRoomTheme(seed, placement.nodeId, placement.templateId, biome),
    bounds: {
      x: originX,
      y: originY,
      width: placement.widthTiles * TILE,
      height: placement.heightTiles * TILE,
    },
    solids,
    doorways,
    ...(features && features.length > 0 ? { features } : {}),
  };
  // P6.5/WP1: defesa em profundidade na materialização px — nunca aceitar
  // cobertura sólida gerada sobre plataforma one-way `metal`.
  stripCoversOnMetal(room);
  return { room, instantiated };
}

function instantiateStitchPx(
  stitch: StitchPlacement,
  seed: number,
  offsetX: number,
  offsetY: number,
  biome: BiomeId,
): SectorRoom {
  const instantiated = instantiateStitch(stitch.widthTiles, stitch.heightTiles, stitch.doors);
  const originX = stitch.x + offsetX;
  const originY = stitch.y + offsetY;
  const stitchProfile = deriveStitchProfile(seed, stitch.id);

  const solids: SectorSolid[] = instantiated.solids.map((solid) => {
    const px = tileRectToPx(solid, originX, originY);
    return {
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
      tile: solid.tile,
      ...(biome === 'industrial' ? {} : { textureKey: textureKeyForTile(solid.tile, biome) }),
    };
  });

  const features: SectorRoomFeature[] = [];

  // P6.2/WP3: "passagem tática" — meia-cobertura real (34 px) validada pelo
  // contrato `halfCover`/feature `cover`. Fica numa faixa lateral interna,
  // deixando sempre a outra faixa livre de porta a porta (sem bloquear a
  // navegabilidade do corredor).
  if (stitchProfile === 'tactical') {
    const widthTiles = stitch.widthTiles;
    const laneHash = seedForRoom(seed, `${stitch.id}:cover-lane`);
    const interiorColumn =
      widthTiles >= 6 ? 2 + (laneHash & 1) : 1 + (laneHash & 1);
    const floorTop = originY + (stitch.heightTiles - 1) * TILE;
    const x = originX + interiorColumn * TILE;
    const y = floorTop - HALF_COVER_HEIGHT_PX;
    solids.push({
      x,
      y,
      width: TILE,
      height: HALF_COVER_HEIGHT_PX,
      tile: 'wall',
      halfCover: true,
      ...(biome === 'industrial' ? {} : { textureKey: textureKeyForTile('wall', biome) }),
    });
    features.push({
      kind: 'cover',
      x,
      y,
      width: TILE,
      height: HALF_COVER_HEIGHT_PX,
      halfCover: true,
    });
  }

  const doorways: SectorDoorway[] = instantiated.doorways.map((doorway) => {
    const px = tileRectToPx(doorway.rect, originX, originY);
    return {
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
      side: doorway.side,
      levelTiles: doorway.levelTiles,
    };
  });

  const room: SectorRoom = {
    id: stitch.id,
    kind: 'corridor',
    theme: deriveRoomTheme(seed, stitch.id, 'stitch', biome),
    stitchProfile,
    bounds: {
      x: originX,
      y: originY,
      width: stitch.widthTiles * TILE,
      height: stitch.heightTiles * TILE,
    },
    solids,
    doorways,
    ...(features.length > 0 ? { features } : {}),
  };
  stripCoversOnMetal(room);
  return room;
}

/* -------------------------------------------------------------------------- */
/* População                                                                  */
/* -------------------------------------------------------------------------- */

function floorSegmentsOf(room: SectorRoom): Array<{ x: number; y: number; width: number }> {
  const floorTop = room.bounds.y + room.bounds.height - TILE;
  return room.solids
    .filter((solid) => solid.tile === 'floor' && solid.y === floorTop && solid.width >= TILE)
    .map((solid) => ({ x: solid.x, y: solid.y, width: solid.width }))
    .sort((a, b) => b.width - a.width || a.x - b.x);
}

function chooseFloorX(
  room: SectorRoom,
  index: number,
  occupiedX: readonly number[],
  rng: Rng,
): number {
  const segments = floorSegmentsOf(room);
  if (segments.length === 0) {
    return room.bounds.x + TILE;
  }

  for (let attempt = 0; attempt < 16; attempt += 1) {
    const segment = segments[attempt % segments.length];
    if (!segment) {
      continue;
    }
    const slots = Math.max(1, Math.floor(segment.width / TILE));
    const slot = randomInt(0, Math.max(0, slots - 1), rng);
    const candidate = segment.x + slot * TILE;
    if (occupiedX.every((other) => Math.abs(other - candidate) >= 2 * TILE)) {
      return candidate;
    }
  }

  const segment = segments[index % segments.length] ?? segments[0];
  return segment ? segment.x + Math.min(TILE, segment.width - TILE) : room.bounds.x + TILE;
}

interface ContainerSpot {
  readonly x: number;
  readonly y: number;
  readonly surfaceY: number;
  readonly kind: 'floor' | 'niche' | 'elevated';
}

interface RectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function rectsOverlap(a: RectLike, b: RectLike): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function containerRect(x: number, y: number): RectLike {
  return { x, y, width: CONTAINER_SIZE, height: CONTAINER_SIZE };
}

function containerSupport(
  room: SectorRoom,
  x: number,
  y: number,
): SectorSolid | undefined {
  return room.solids.find(
    (solid) =>
      (solid.tile === 'floor' || solid.tile === 'metal') &&
      solidTileKind(solid) !== 'fragile' &&
      solid.halfCover !== true &&
      solid.height <= TILE &&
      solid.y === y + CONTAINER_SIZE &&
      x >= solid.x &&
      x + CONTAINER_SIZE <= solid.x + solid.width,
  );
}

function isValidContainerSpot(
  room: SectorRoom,
  x: number,
  y: number,
  extractionPoints: readonly SectorExtractionPoint[],
): boolean {
  const rect = containerRect(x, y);
  if (
    rect.x < room.bounds.x ||
    rect.y < room.bounds.y ||
    rect.x + rect.width > room.bounds.x + room.bounds.width ||
    rect.y + rect.height > room.bounds.y + room.bounds.height
  ) {
    return false;
  }

  if (!containerSupport(room, x, y)) {
    return false;
  }

  if (room.solids.some((solid) => rectsOverlap(rect, solid))) {
    return false;
  }

  if (room.doorways.some((doorway) => rectsOverlap(rect, doorway))) {
    return false;
  }

  for (const point of extractionPoints) {
    if (point.roomId !== room.id) {
      continue;
    }
    if (
      rectsOverlap(rect, {
        x: point.x - TILE,
        y: point.y - 2 * TILE,
        width: 2 * TILE,
        height: 2 * TILE,
      })
    ) {
      return false;
    }
  }

  for (const feature of room.features ?? []) {
    if (
      feature.kind === 'hazard_basin' &&
      rect.y + rect.height === feature.y &&
      rect.x < feature.x + feature.width &&
      rect.x + rect.width > feature.x
    ) {
      return false;
    }
  }

  return true;
}

function spotKindFor(
  room: SectorRoom,
  x: number,
  y: number,
  surfaceY: number,
  floorTop: number,
): ContainerSpot['kind'] {
  if (surfaceY < floorTop) {
    return 'elevated';
  }
  const rect = containerRect(x, y);
  const inNiche = (room.features ?? []).some(
    (feature) => feature.kind === 'niche' && rectsOverlap(rect, feature),
  );
  return inNiche ? 'niche' : 'floor';
}

/**
 * WP4.9: pontos determinísticos e alcançáveis de piso/plataforma para
 * containers. Usa o mesmo grafo de superfícies da validação de navegabilidade,
 * garante apoio real 48×48 sem sobrepor sólidos/portas/extração/hazards e
 * marca nichos (`features kind='niche'`) e superfícies elevadas (mezaninos,
 * pontes e `container_anchor`).
 */
function containerSpotsOf(
  room: SectorRoom,
  extractionPoints: readonly SectorExtractionPoint[],
): ContainerSpot[] {
  const analysis = analyzeRoomSurfaces(room);
  const floorTop = room.bounds.y + room.bounds.height - TILE;
  const spots = new Map<string, ContainerSpot>();

  for (const surface of analysis.reachable) {
    if (surface.width < CONTAINER_SIZE) {
      continue;
    }
    const y = surface.y - CONTAINER_SIZE;
    const start = Math.ceil(surface.x / TILE) * TILE;
    const end = Math.floor((surface.x + surface.width - CONTAINER_SIZE) / TILE) * TILE;
    for (let x = start; x <= end; x += TILE) {
      if (!isValidContainerSpot(room, x, y, extractionPoints)) {
        continue;
      }
      const key = `${x},${y}`;
      if (!spots.has(key)) {
        spots.set(key, {
          x,
          y,
          surfaceY: surface.y,
          kind: spotKindFor(room, x, y, surface.y, floorTop),
        });
      }
    }
  }

  return [...spots.values()].sort(
    (a, b) => a.y - b.y || a.x - b.x || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0),
  );
}

function chooseContainerSpot(
  spots: readonly ContainerSpot[],
  occupiedRects: readonly RectLike[],
  rng: Rng,
): ContainerSpot | null {
  const available = spots.filter((spot) => {
    const rect = containerRect(spot.x, spot.y);
    return occupiedRects.every((occupied) => !rectsOverlap(rect, occupied));
  });
  if (available.length === 0) {
    return null;
  }

  const niche = available.filter((spot) => spot.kind === 'niche');
  const elevated = available.filter((spot) => spot.kind === 'elevated');
  const special = available.filter((spot) => spot.kind !== 'floor');
  let pool: readonly ContainerSpot[] = available;

  if (special.length > 0) {
    const roll = rng();
    if (niche.length > 0 && roll < 0.35) {
      pool = niche;
    } else if (elevated.length > 0 && roll < 0.75) {
      pool = elevated;
    } else if (roll < 0.75) {
      pool = special;
    }
  }

  return pool[randomInt(0, pool.length - 1, rng)] ?? available[0] ?? null;
}

function resolvePlanMetadata(
  container: ContainerPlan,
): {
  readonly profileId?: SectorContainer['profileId'];
  readonly title: string;
  readonly textureKey?: string;
} {
  const isVaultCrate = container.tableId === 'vault_crate';
  const profile = isVaultCrate
    ? null
    : container.profileId !== undefined
      ? getLootCrateProfile(container.profileId)
      : profileForLootTable(container.tableId);

  const title =
    container.title ?? (isVaultCrate ? VAULT_CONTAINER_TITLE : profile?.title ?? container.tableId);
  const textureKey =
    container.textureKey ?? (isVaultCrate ? undefined : profile?.textureKey);

  return {
    ...(profile && !isVaultCrate
      ? {
          profileId: profile.id,
          ...(textureKey ? { textureKey } : {}),
        }
      : {}),
    title,
  };
}

/** P6.2/WP2: arquétipos ranged/táticos priorizam overwatch; CQB prioriza piso. */
const TACTICAL_ENEMY_ARCHETYPES: ReadonlySet<string> = new Set([
  'corporate',
  'researcher',
]);
const PRESSURE_ENEMY_ARCHETYPES: ReadonlySet<string> = new Set([
  'scavenger',
  'mutant_stalker',
  'mutant_brute',
]);

function doorwayCenter(doorway: SectorDoorway): { x: number; y: number } {
  return {
    x: doorway.x + doorway.width / 2,
    y: doorway.y + doorway.height / 2,
  };
}

/**
 * P6.2/WP2: `facing` inicial aponta para a porta de entrada mais próxima,
 * priorizando a entrada no grafo (aresta para o nó pai/menor profundidade).
 */
function facingTowardRoomEntrance(
  room: SectorRoom,
  node: SectorGraphNode,
  graph: SectorGraph,
  x: number,
  y: number,
): 1 | -1 {
  const entranceSides = new Set<DoorSide>();
  for (const edge of graph.edges) {
    let otherId: string | null = null;
    let side: DoorSide | undefined;
    if (edge.from === node.id) {
      otherId = edge.to;
      side = edge.fromSide as DoorSide | undefined;
    } else if (edge.to === node.id) {
      otherId = edge.from;
      side = edge.toSide as DoorSide | undefined;
    }
    if (!otherId || !side) {
      continue;
    }
    const otherNode = graph.nodes.find((candidate) => candidate.id === otherId);
    if (!otherNode) {
      continue;
    }
    if (otherNode.depth < node.depth || otherId === node.parentId) {
      entranceSides.add(side);
    }
  }

  const allDoorways = room.doorways;
  const entranceDoorways =
    entranceSides.size > 0
      ? allDoorways.filter(
          (doorway) =>
            doorway.side !== undefined && entranceSides.has(doorway.side),
        )
      : [];
  const pool = entranceDoorways.length > 0 ? entranceDoorways : allDoorways;
  if (pool.length === 0) {
    const centerX = room.bounds.x + room.bounds.width / 2;
    return x < centerX ? 1 : -1;
  }

  let nearest = pool[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const doorway of pool) {
    const center = doorwayCenter(doorway);
    const dist = (center.x - x) ** 2 + (center.y - y) ** 2;
    if (
      dist < bestDist ||
      (dist === bestDist &&
        (doorway.x < nearest.x || (doorway.x === nearest.x && doorway.y < nearest.y)))
    ) {
      bestDist = dist;
      nearest = doorway;
    }
  }
  const center = doorwayCenter(nearest);
  if (Math.abs(center.x - x) <= 0.5) {
    const roomCenterX = room.bounds.x + room.bounds.width / 2;
    return x < roomCenterX ? 1 : -1;
  }
  return x < center.x ? 1 : -1;
}

/**
 * P6.2/WP2: divide um segmento caminhável nas faixas livres de meia-cobertura
 * (os sólidos `halfCover` continuam bloqueando o corpo/patrulha, mas não a
 * análise de piso). Segmentos menores que 1 tile são descartados.
 */
function patrolSegmentsForSurface(
  room: SectorRoom,
  surface: { x: number; y: number; width: number },
): Array<{ x: number; y: number; width: number }> {
  const start = surface.x;
  const end = surface.x + surface.width;
  const blockers = room.solids
    .filter(
      (solid) =>
        solid.halfCover === true &&
        solid.y + solid.height === surface.y &&
        solid.x < end &&
        solid.x + solid.width > start,
    )
    .map((solid) => ({
      start: Math.max(start, solid.x),
      end: Math.min(end, solid.x + solid.width),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (blockers.length === 0) {
    return [surface];
  }
  const segments: Array<{ x: number; y: number; width: number }> = [];
  let cursor = start;
  const consider = (segStart: number, segEnd: number): void => {
    const width = segEnd - segStart;
    if (width >= 2 * TILE) {
      segments.push({ x: segStart, y: surface.y, width });
    }
  };
  for (const blocker of blockers) {
    consider(cursor, blocker.start);
    cursor = Math.max(cursor, blocker.end);
  }
  consider(cursor, end);
  return segments;
}

/** Ponto alinhado mais próximo de cobertura/porta para arquétipos CQB. */
function preferredPressureX(
  room: SectorRoom,
  surface: { x: number; y: number; width: number },
  alignedMin: number,
  alignedMax: number,
): number | null {
  if (alignedMax < alignedMin) {
    return null;
  }
  const center = surface.x + surface.width / 2;
  let target: number | null = null;
  let best = Number.POSITIVE_INFINITY;
  const consider = (anchorX: number): void => {
    const dist = Math.abs(anchorX - center);
    if (dist < best) {
      best = dist;
      target = anchorX;
    }
  };
  for (const feature of room.features ?? []) {
    if (feature.kind === 'cover' || feature.kind === 'niche') {
      consider(feature.x + feature.width / 2);
    }
  }
  for (const doorway of room.doorways) {
    consider(doorway.x + doorway.width / 2);
  }
  if (target === null) {
    return null;
  }
  const snapped = Math.round(target / TILE) * TILE;
  return Math.min(alignedMax, Math.max(alignedMin, snapped));
}

/** Proximidade de um segmento de piso a coberturas e portas (menor = melhor). */
function floorSurfaceProximity(
  surface: { x: number; y: number; width: number },
  room: SectorRoom,
): number {
  const centerX = surface.x + surface.width / 2;
  let best = Number.POSITIVE_INFINITY;
  for (const feature of room.features ?? []) {
    if (feature.kind !== 'cover' && feature.kind !== 'niche') {
      continue;
    }
    best = Math.min(best, Math.abs(centerX - (feature.x + feature.width / 2)));
  }
  for (const doorway of room.doorways) {
    best = Math.min(best, Math.abs(centerX - (doorway.x + doorway.width / 2)));
  }
  return best;
}

function buildPopulation(
  graph: SectorGraph,
  roomsById: Map<string, SectorRoom>,
  seed: number,
  extractionPoints: readonly SectorExtractionPoint[],
): { enemies: SectorEnemySpawn[]; containers: SectorContainer[] } {
  const enemies: SectorEnemySpawn[] = [];
  const containers: SectorContainer[] = [];

  for (const node of graph.nodes) {
    const room = roomsById.get(node.id);
    const plan = graph.population.find((entry) => entry.roomId === node.id);
    if (!room || !plan) {
      continue;
    }

    const rng = mulberry32(seedForRoom(seed, `${node.id}:pop`));
    const rawSurfaces = collectSurfaces(room.solids, room.bounds, {
      minWidthPx: 2 * TILE,
      maxHeightPx: TILE,
    });
    const splitSurfaces = rawSurfaces.flatMap((surface) =>
      patrolSegmentsForSurface(room, surface),
    );
    const surfaces = splitSurfaces.length > 0 ? splitSurfaces : rawSurfaces;
    const orderedSurfaces = [...surfaces].sort((a, b) => a.y - b.y || a.x - b.x);
    const floorTop = room.bounds.y + room.bounds.height - TILE;
    const floorSurfaces = orderedSurfaces.filter((surface) => surface.y >= floorTop);
    const elevatedSurfaces = orderedSurfaces.filter((surface) => surface.y < floorTop);
    const pressureFloorSurfaces = [...floorSurfaces].sort(
      (a, b) =>
        floorSurfaceProximity(a, room) - floorSurfaceProximity(b, room) ||
        a.x - b.x ||
        a.y - b.y,
    );
    let tacticalSurfaceIndex = 0;
    let pressureSurfaceIndex = 0;

    const spots = containerSpotsOf(room, extractionPoints);
    const occupiedRects: Array<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }> = [];
    const occupiedX: number[] = [];
    const placedContainers: SectorContainer[] = [];

    plan.containers.forEach((container, index) => {
      const spot = chooseContainerSpot(spots, occupiedRects, rng);
      const x = spot?.x ?? chooseFloorX(room, index, occupiedX, rng);
      const y = spot?.y ?? floorTop - TILE;
      // BUG #8: a seed/contentSeed entra no id de forma determinística para
      // que runs com seeds diferentes não colidam nos `instanceId` dos itens.
      const id = `container-${node.id}-${index}-${(seed >>> 0).toString(36)}`;
      const guaranteed = container.guaranteed;
      const metadata = resolvePlanMetadata(container);
      const isVaultRoom = node.kind === 'vault' || node.id === graph.vaultRoomId;

      placedContainers.push({
        id,
        roomId: node.id,
        title: metadata.title,
        x,
        y,
        seed: seedForContainer(seed, id),
        tableId: container.tableId,
        ...(metadata.profileId !== undefined ? { profileId: metadata.profileId } : {}),
        ...(metadata.textureKey !== undefined ? { textureKey: metadata.textureKey } : {}),
        ...(guaranteed ? { guaranteed } : {}),
        ...(isVaultRoom ? { isVaultRoom: true } : {}),
      });
      occupiedRects.push(containerRect(x, y));
      occupiedX.push(x);
    });

    containers.push(...placedContainers);

    plan.enemies.forEach((enemy, index) => {
      const fallbackSurface = {
        x: room.bounds.x + TILE,
        y: floorTop,
        width: Math.max(TILE, room.bounds.width - 2 * TILE),
      };
      let surface = orderedSurfaces[index % Math.max(1, orderedSurfaces.length)];
      if (
        TACTICAL_ENEMY_ARCHETYPES.has(enemy.archetypeId) &&
        elevatedSurfaces.length > 0
      ) {
        surface =
          elevatedSurfaces[tacticalSurfaceIndex % elevatedSurfaces.length] ??
          surface;
        tacticalSurfaceIndex += 1;
      } else if (
        PRESSURE_ENEMY_ARCHETYPES.has(enemy.archetypeId) &&
        pressureFloorSurfaces.length > 0
      ) {
        surface =
          pressureFloorSurfaces[
            pressureSurfaceIndex % pressureFloorSurfaces.length
          ] ?? surface;
        pressureSurfaceIndex += 1;
      }
      const chosen = surface ?? fallbackSurface;
      const margin = Math.min(TILE, Math.max(0, (chosen.width - TILE) / 2));
      const patrolMinX = chosen.x + margin;
      const patrolMaxX = chosen.x + chosen.width - margin;
      const alignedMin = Math.ceil(patrolMinX / TILE) * TILE;
      const alignedMax = Math.floor(patrolMaxX / TILE) * TILE;
      const spanTiles =
        alignedMax >= alignedMin ? Math.floor((alignedMax - alignedMin) / TILE) : 0;
      let x = alignedMax >= alignedMin ? alignedMin : patrolMinX;
      const pressurePreferred = PRESSURE_ENEMY_ARCHETYPES.has(enemy.archetypeId)
        ? preferredPressureX(room, chosen, alignedMin, alignedMax)
        : null;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const candidate =
          attempt === 0 && pressurePreferred !== null
            ? pressurePreferred
            : alignedMax >= alignedMin
              ? alignedMin + randomInt(0, spanTiles, rng) * TILE
              : patrolMinX;
        const free = occupiedX.every((other) => Math.abs(other - candidate) >= 2 * TILE);
        const collidesWithHalfCover = room.solids.some(
          (solid) =>
            solid.halfCover === true &&
            solid.y + solid.height === chosen.y &&
            candidate >= solid.x &&
            candidate < solid.x + solid.width,
        );
        x = candidate;
        if (free && !collidesWithHalfCover) {
          break;
        }
      }

      occupiedX.push(x);

      enemies.push({
        roomId: node.id,
        archetypeId: enemy.archetypeId,
        x,
        y: chosen.y,
        facing: facingTowardRoomEntrance(room, node, graph, x, chosen.y),
        patrolMinX,
        patrolMaxX,
        deathSeed: seedForEnemy(seed, `${node.id}:${index}`),
      });
    });
  }

  return { enemies, containers };
}

/* -------------------------------------------------------------------------- */
/* Conteúdo v0.4 + P4-B                                                       */
/* -------------------------------------------------------------------------- */

export const VAULT_DOOR_ID = 'vault-door';

function isFloorDoorway(room: SectorRoom, doorway: SectorDoorway): boolean {
  return doorway.y + doorway.height === room.bounds.y + room.bounds.height - TILE;
}

function mainReachableWithout(
  graph: ReturnType<typeof buildRoomGraph>,
  removed: ReadonlySet<string>,
  fromId: string,
): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const [id, neighbors] of graph.main) {
    if (removed.has(id)) {
      continue;
    }
    adjacency.set(
      id,
      neighbors.filter((neighbor) => !removed.has(neighbor)),
    );
  }
  const seen = new Set<string>();
  if (!adjacency.has(fromId)) {
    return seen;
  }
  const queue = [fromId];
  seen.add(fromId);
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (!current) {
      continue;
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!seen.has(neighbor)) {
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return seen;
}

function chooseKeycardContainer(
  layout: SectorLayout,
  seed: number,
  allowedOptionalRoomIds: ReadonlySet<string>,
): SectorContainer | null {
  const graph = buildRoomGraph(layout);
  const vault = layout.rooms.find((room) => room.id === layout.vaultRoomId);
  const spawn = layout.rooms.find((room) => room.kind === 'spawn');
  if (!vault || !spawn) {
    return null;
  }

  // Garantia sem granada: o keycard precisa continuar alcançável mesmo que
  // TODOS os ramos opcionais (onde ficam as paredes frágeis) sejam selados.
  const safeRoomIds = mainReachableWithout(graph, allowedOptionalRoomIds, spawn.id);
  const distances = mainDistances(graph, vault.id);
  const sorted = layout.containers
    .filter((container) => container.profileId !== undefined)
    .filter((container) => {
      const room = layout.rooms.find((candidate) => candidate.id === container.roomId);
      return (
        room !== undefined &&
        safeRoomIds.has(room.id) &&
        room.kind !== 'vault' &&
        room.kind !== 'extraction' &&
        room.kind !== 'spawn' &&
        !room.id.startsWith(STITCH_ID_PREFIX) &&
        (distances.get(container.roomId) ?? -1) >= KEYCARD_MIN_GRAPH_DISTANCE
      );
    })
    .sort((a, b) => compareIdsBinary(a.id, b.id));

  const pool =
    sorted.length > 0
      ? sorted
      : layout.containers
          .filter(
            (container) =>
              container.profileId !== undefined &&
              safeRoomIds.has(container.roomId) &&
              container.roomId !== vault.id &&
              container.roomId !== spawn.id,
          )
          .sort((a, b) => {
            const byDistance = (distances.get(b.roomId) ?? -1) - (distances.get(a.roomId) ?? -1);
            return byDistance || compareIdsBinary(a.id, b.id);
          });

  if (pool.length === 0) {
    return null;
  }

  const rng = mulberry32(seedForRoom(seed, 'v04:keycard'));
  const index = randomInt(0, pool.length - 1, rng);
  return pool[index] ?? null;
}

function ordinaryContainersInRoom(
  layout: SectorLayout,
  roomId: string,
): SectorContainer[] {
  return layout.containers
    .filter(
      (container) =>
        container.roomId === roomId &&
        container.profileId !== undefined &&
        container.tableId !== 'vault_crate' &&
        container.tableId !== KEYCARD_LOOT_TABLE_ID,
    )
    .sort((a, b) => compareIdsBinary(a.id, b.id));
}

function hasTangibleRewardProfile(container: SectorContainer): boolean {
  return (
    container.profileId === 'military' ||
    container.profileId === 'tech' ||
    container.profileId === 'medical'
  );
}

function applyRewardProfile(
  container: SectorContainer,
  profileId: ReturnType<typeof fragileRewardProfileIdForTheme>,
): void {
  const profile = getLootCrateProfile(profileId);
  container.tableId = profile.tableId;
  container.title = profile.title;
  container.profileId = profile.id;
  container.textureKey = profile.textureKey;
  delete container.guaranteed;
}

function findFragileRewardSpot(
  layout: SectorLayout,
  room: SectorRoom,
  seed: number,
): ContainerSpot | null {
  if (layout.containers.length >= MAX_CONTAINERS) {
    return null;
  }
  const spots = containerSpotsOf(room, layout.extractionPoints);
  const occupied = layout.containers.map((container) =>
    containerRect(container.x, container.y),
  );
  const rng = mulberry32(seedForRoom(seed, `${room.id}:fragile-reward`));
  return chooseContainerSpot(spots, occupied, rng);
}

function canHostFragileReward(
  layout: SectorLayout,
  room: SectorRoom,
  seed: number,
): boolean {
  if (ordinaryContainersInRoom(layout, room.id).length > 0) {
    return true;
  }
  return findFragileRewardSpot(layout, room, seed) !== null;
}

/**
 * P6.2/WP2 (item 5): toda sala selada por parede frágil precisa de recompensa
 * tangível. Preferimos garantir um container temático não-comum
 * (`military`/`tech`/`medical`) na sala: reaproveitamos um ordinário existente
 * ou adicionamos um dentro das cotas/template quando há vaga livre.
 */
function ensureFragileReward(
  layout: SectorLayout,
  room: SectorRoom,
  seed: number,
): boolean {
  const ordinary = ordinaryContainersInRoom(layout, room.id);
  const rewardProfile = fragileRewardProfileIdForTheme(room.theme);
  if (ordinary.length > 0) {
    const target =
      ordinary.find((container) => hasTangibleRewardProfile(container)) ??
      ordinary[0];
    if (!target) {
      return false;
    }
    if (!hasTangibleRewardProfile(target)) {
      applyRewardProfile(target, rewardProfile);
    }
    return true;
  }

  const spot = findFragileRewardSpot(layout, room, seed);
  if (!spot) {
    return false;
  }
  const existingIds = new Set(layout.containers.map((container) => container.id));
  let index = layout.containers.filter((container) => container.roomId === room.id).length;
  let id = `container-${room.id}-${index}-${(seed >>> 0).toString(36)}`;
  while (existingIds.has(id)) {
    index += 1;
    id = `container-${room.id}-${index}-${(seed >>> 0).toString(36)}`;
  }
  const profile = getLootCrateProfile(rewardProfile);
  layout.containers.push({
    id,
    roomId: room.id,
    title: profile.title,
    x: spot.x,
    y: spot.y,
    seed: seedForContainer(seed, id),
    tableId: profile.tableId,
    profileId: profile.id,
    textureKey: profile.textureKey,
  });
  return true;
}

function addFragileWalls(
  layout: SectorLayout,
  seed: number,
  keycardRoomId: string,
  biome: BiomeId,
  allowedOptionalRoomIds: ReadonlySet<string>,
): void {
  const graph = buildRoomGraph(layout);
  const rng = mulberry32(seedForRoom(seed, 'v04:fragile'));

  const eligibleByGraph = layout.rooms.filter((room): room is SectorRoom => {
    if (
      !allowedOptionalRoomIds.has(room.id) ||
      room.id.startsWith(STITCH_ID_PREFIX) ||
      room.id === keycardRoomId ||
      room.kind === 'spawn' ||
      room.kind === 'vault' ||
      room.kind === 'extraction'
    ) {
      return false;
    }
    if (!room.doorways.some((doorway) => isFloorDoorway(room, doorway))) {
      return false;
    }
    return isOptionalMainRoom(layout, graph, room.id);
  });
  const eligible = eligibleByGraph.filter((room) => canHostFragileReward(layout, room, seed));

  if (eligible.length === 0) {
    return;
  }

  const pool = [...eligible];
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = randomInt(0, index, rng);
    const current = pool[index];
    const other = pool[swap];
    if (current && other) {
      pool[index] = other;
      pool[swap] = current;
    }
  }

  const max = Math.min(MAX_FRAGILE_WALLS, pool.length);
  const count = randomInt(Math.min(MIN_FRAGILE_WALLS, max), max, rng);
  const chosen = pool.slice(0, count).sort((a, b) => compareIdsBinary(a.id, b.id));

  for (const room of chosen) {
    const doorway = [...room.doorways]
      .filter((entry) => isFloorDoorway(room, entry))
      .sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!doorway) {
      throw new PlacementFailure(`addFragileWalls: sala "${room.id}" sem porta de piso.`);
    }
    if (!ensureFragileReward(layout, room, seed)) {
      continue;
    }

    room.solids.push({
      x: doorway.x,
      y: doorway.y,
      width: doorway.width,
      height: doorway.height,
      tile: 'wall',
      kind: 'fragile',
      ...(biome === 'industrial'
        ? {}
        : { textureKey: tileKeysForBiome(biome).wall }),
    });
  }
}

function setVaultDoor(layout: SectorLayout): void {
  const vault = layout.rooms.find((room) => room.id === layout.vaultRoomId);
  if (!vault || vault.kind !== 'vault') {
    throw new PlacementFailure('setVaultDoor: sala do cofre ausente.');
  }

  const doorway =
    [...vault.doorways]
      .filter((entry) => isFloorDoorway(vault, entry))
      .sort((a, b) => a.y - b.y || a.x - b.x)[0] ?? vault.doorways[0];
  if (!doorway) {
    throw new PlacementFailure('setVaultDoor: cofre sem entrada.');
  }

  layout.vaultDoor = {
    id: VAULT_DOOR_ID,
    roomId: vault.id,
    x: doorway.x,
    y: doorway.y,
    width: doorway.width,
    height: doorway.height,
  };
}

function placeV04Content(
  layout: SectorLayout,
  seed: number,
  biome: BiomeId,
  allowedOptionalRoomIds: ReadonlySet<string>,
): void {
  const keycard = chooseKeycardContainer(layout, seed, allowedOptionalRoomIds);
  if (!keycard) {
    throw new PlacementFailure('placeV04Content: nenhum container elegível para o keycard.');
  }

  keycard.tableId = KEYCARD_LOOT_TABLE_ID;
  keycard.title = KEYCARD_CONTAINER_TITLE;
  delete keycard.profileId;
  delete keycard.textureKey;
  delete keycard.guaranteed;

  addFragileWalls(layout, seed, keycard.roomId, biome, allowedOptionalRoomIds);
  layout.solids = layout.rooms.flatMap((room) => room.solids);
  setVaultDoor(layout);
}

/* -------------------------------------------------------------------------- */
/* Metadados de conexões/ciclos/extração                                      */
/* -------------------------------------------------------------------------- */

const SIDE_ORDER: Readonly<Record<DoorSide, number>> = {
  left: 0,
  right: 1,
  top: 2,
  bottom: 3,
};

function sortedDirections(directions: Iterable<DoorSide>): DoorSide[] {
  return [...new Set(directions)].sort((a, b) => SIDE_ORDER[a] - SIDE_ORDER[b]);
}

function adjacentMain(
  connections: readonly SectorConnection[],
  mainIds: ReadonlySet<string>,
): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const id of mainIds) {
    adjacency.set(id, []);
  }
  for (const connection of connections) {
    if (mainIds.has(connection.fromRoomId) && mainIds.has(connection.toRoomId)) {
      const from = adjacency.get(connection.fromRoomId);
      const to = adjacency.get(connection.toRoomId);
      if (from && !from.includes(connection.toRoomId)) {
        from.push(connection.toRoomId);
      }
      if (to && !to.includes(connection.fromRoomId)) {
        to.push(connection.fromRoomId);
      }
    }
  }
  for (const list of adjacency.values()) {
    list.sort();
  }
  return adjacency;
}

function connectedWithout(
  adjacency: Map<string, string[]>,
  from: string,
  to: string,
  removedConnectionId: string,
  connectionsByPair: Map<string, string>,
): boolean {
  const queue = [from];
  const seen = new Set(queue);
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (!current) {
      continue;
    }
    if (current === to) {
      return true;
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      const pairKey = current < neighbor ? `${current}|${neighbor}` : `${neighbor}|${current}`;
      if (connectionsByPair.get(pairKey) === removedConnectionId) {
        continue;
      }
      if (!seen.has(neighbor)) {
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return seen.has(to);
}

function buildConnectionMetadata(
  graph: SectorGraph,
  rooms: readonly SectorRoom[],
  drafts: readonly ConnectionDraft[],
): {
  connections: SectorConnection[];
  cycles: { count: number; connectionIds: string[] };
  adjacency: Map<string, string[]>;
} {
  const roomsById = new Map(rooms.map((room) => [room.id, room] as const));
  const mainIds = new Set(rooms.filter((room) => !room.id.startsWith(STITCH_ID_PREFIX)).map((room) => room.id));
  const connections: SectorConnection[] = [];

  for (const draft of drafts) {
    const fromRoom = roomsById.get(draft.fromRoomId);
    const toRoom = roomsById.get(draft.toRoomId);
    if (!fromRoom || !toRoom) {
      continue;
    }
    const fromDoor = findDoorway(fromRoom, draft.fromSide, draft.fromLevelTiles);
    const toDoor = findDoorway(toRoom, draft.toSide, draft.toLevelTiles);
    if (!fromDoor || !toDoor) {
      continue;
    }
    connections.push({
      id: `connection-${draft.edgeId}`,
      edgeId: draft.edgeId,
      fromRoomId: draft.fromRoomId,
      toRoomId: draft.toRoomId,
      stitchRoomId: draft.stitchRoomId,
      kind: draft.kind,
      fromSide: draft.fromSide,
      toSide: draft.toSide,
      fromLevelTiles: draft.fromLevelTiles,
      toLevelTiles: draft.toLevelTiles,
      cycle: false,
    });
  }

  const adjacency = adjacentMain(connections, mainIds);
  const pairToConnection = new Map<string, string>();
  for (const connection of connections) {
    const key =
      connection.fromRoomId < connection.toRoomId
        ? `${connection.fromRoomId}|${connection.toRoomId}`
        : `${connection.toRoomId}|${connection.fromRoomId}`;
    pairToConnection.set(key, connection.id);
  }

  const cycleIds: string[] = [];
  const annotated = connections.map((connection) => {
    const cycle =
      mainIds.has(connection.fromRoomId) &&
      mainIds.has(connection.toRoomId) &&
      connectedWithout(
        adjacency,
        connection.fromRoomId,
        connection.toRoomId,
        connection.id,
        pairToConnection,
      );
    if (cycle) {
      cycleIds.push(connection.id);
    }
    return { ...connection, cycle };
  });

  const count = Math.max(0, annotated.length - mainIds.size + 1);
  return {
    connections: annotated,
    cycles: { count, connectionIds: cycleIds.sort(compareIdsBinary) },
    adjacency,
  };
}

/* -------------------------------------------------------------------------- */
/* Layout                                                                     */
/* -------------------------------------------------------------------------- */

function buildLayoutFromSketch(
  sketch: Sketch,
  seed: number,
  biome: BiomeId,
  layoutSeed: number = seed,
): SectorLayout {
  const rects: Rect[] = [
    ...sketch.rooms.map((room) => ({
      x: room.x,
      y: room.y,
      width: room.widthTiles * TILE,
      height: room.heightTiles * TILE,
    })),
    ...sketch.stitches.map((stitch) => ({
      x: stitch.x,
      y: stitch.y,
      width: stitch.widthTiles * TILE,
      height: stitch.heightTiles * TILE,
    })),
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }

  const offsetX = WORLD_MARGIN_TILES * TILE - minX;
  const offsetY = WORLD_MARGIN_TILES * TILE - minY;

  const roomsById = new Map<string, SectorRoom>();
  for (const placement of sketch.rooms) {
    const { room } = instantiateRoomPx(placement, seed, offsetX, offsetY, biome);
    roomsById.set(placement.nodeId, room);
  }

  const stitches = [...sketch.stitches].sort((a, b) => compareIdsBinary(a.id, b.id));
  for (const stitch of stitches) {
    roomsById.set(stitch.id, instantiateStitchPx(stitch, seed, offsetX, offsetY, biome));
  }

  const roomOrder = [
    ...sketch.graph.nodes.map((node) => node.id),
    ...stitches.map((stitch) => stitch.id),
  ];
  const rooms = roomOrder
    .map((id) => roomsById.get(id))
    .filter((room): room is SectorRoom => Boolean(room));

  const worldWidth = maxX - minX + 2 * WORLD_MARGIN_TILES * TILE;
  const worldHeight = maxY - minY + 2 * WORLD_MARGIN_TILES * TILE;
  if (worldWidth > WORLD_MAX_WIDTH || worldHeight > WORLD_MAX_HEIGHT) {
    throw new PlacementFailure(`buildLayout: mundo ${worldWidth}×${worldHeight} excede o teto.`);
  }

  const extractionPlans = sketch.graph.gridPlan.extractionPlans;
  const extractionPoints: SectorExtractionPoint[] = extractionPlans.map((plan, index) => {
    const room = roomsById.get(plan.roomId);
    if (!room) {
      throw new PlacementFailure(`buildLayout: câmara de extração ${plan.roomId} ausente.`);
    }
    const floorTop = room.bounds.y + room.bounds.height - TILE;
    const segments = floorSegmentsOf(room);
    const segment = segments[0];
    const x = segment
      ? segment.x + Math.max(0, Math.floor(segment.width / TILE / 2)) * TILE
      : room.bounds.x + Math.floor(room.bounds.width / TILE / 2) * TILE;
    const entryDirections = sortedDirections(
      room.doorways
        .map((doorway) => doorway.side)
        .filter((side): side is DoorSide => Boolean(side)),
    );
    return {
      id: `extraction-${plan.roomId}-${index}`,
      roomId: plan.roomId,
      x,
      y: floorTop,
      topology: plan.topology,
      entryDirections,
      adjacentRoomIds: [],
      connectionIds: [],
    };
  });

  const spawn = {
    x: sketch.spawnPoint.x + offsetX,
    y: sketch.spawnPoint.y + offsetY,
  };

  const optionalLeaf = sketch.graph.gridPlan.leaves.find((leaf) => leaf.role === 'optional');
  const allowedOptionalRoomIds = new Set<string>([
    ...sketch.graph.gridPlan.optionalGridRoomIds,
    ...(optionalLeaf ? [optionalLeaf.roomId] : []),
  ]);

  const population = buildPopulation(sketch.graph, roomsById, seed, extractionPoints);

  const layout: SectorLayout = {
    seed: layoutSeed,
    ...(biome === 'industrial' ? {} : { biome }),
    world: { width: worldWidth, height: worldHeight },
    spawn,
    rooms,
    solids: rooms.flatMap((room) => room.solids),
    extractionPoints,
    vaultRoomId: sketch.graph.vaultRoomId,
    enemySpawns: population.enemies,
    containers: population.containers,
  };

  const metadata = buildConnectionMetadata(sketch.graph, rooms, sketch.connections);
  layout.connections = metadata.connections;
  layout.cycles = metadata.cycles;

  for (const room of rooms) {
    const mainNeighbors = metadata.adjacency.get(room.id);
    if (mainNeighbors) {
      room.adjacentRoomIds = [...mainNeighbors];
    } else {
      const related = metadata.connections.filter(
        (connection) =>
          connection.fromRoomId === room.id || connection.toRoomId === room.id || connection.stitchRoomId === room.id,
      );
      const adjacent = new Set<string>();
      for (const connection of related) {
        if (connection.fromRoomId !== room.id) {
          adjacent.add(connection.fromRoomId);
        }
        if (connection.toRoomId !== room.id) {
          adjacent.add(connection.toRoomId);
        }
      }
      room.adjacentRoomIds = [...adjacent].sort(compareIdsBinary);
    }
    room.connectionIds = metadata.connections
      .filter(
        (connection) =>
          connection.fromRoomId === room.id ||
          connection.toRoomId === room.id ||
          connection.stitchRoomId === room.id,
      )
      .map((connection) => connection.id);
  }

  for (const point of extractionPoints) {
    const room = roomsById.get(point.roomId);
    if (!room) {
      continue;
    }
    point.adjacentRoomIds = [...(room.adjacentRoomIds ?? [])];
    point.connectionIds = [...(room.connectionIds ?? [])];
  }

  placeV04Content(layout, seed, biome, allowedOptionalRoomIds);
  return layout;
}

/* -------------------------------------------------------------------------- */
/* API pública                                                                */
/* -------------------------------------------------------------------------- */

export function buildSector(seed: number, biome: BiomeId = 'industrial'): SectorLayout {
  const input = seed >>> 0;
  let lastViolations: string[] = [];

  for (let attempt = 0; attempt < MAX_SECTOR_ATTEMPTS; attempt += 1) {
    const attemptSeed = seedForAttempt(input, attempt);
    const contentSeed = seedForBiome(attemptSeed, biome);

    try {
      const sketch = sketchSector(buildSectorGraph(attemptSeed, biome), contentSeed, biome);
      const layout = buildLayoutFromSketch(sketch, contentSeed, biome, attemptSeed);
      const result = validateLayout(layout);

      if (result.valid) {
        return layout;
      }

      lastViolations = result.violations.map((violation) => `${violation.code}: ${violation.message}`);
    } catch (error) {
      lastViolations = [error instanceof Error ? error.message : String(error)];
    }
  }

  throw new Error(
    `buildSector(${biome}): nenhum setor válido para a seed ${input} em ${MAX_SECTOR_ATTEMPTS} tentativas. Últimas violações: ${lastViolations.slice(0, 3).join(' | ')}`,
  );
}

/** Exposto para testes: monta sem retentativa (pode lançar em seed ruim). */
export function buildSectorAttempt(seed: number, biome: BiomeId = 'industrial'): SectorLayout {
  const attemptSeed = seed >>> 0;
  const contentSeed = seedForBiome(attemptSeed, biome);
  const sketch = sketchSector(buildSectorGraph(attemptSeed, biome), contentSeed, biome);
  return buildLayoutFromSketch(sketch, contentSeed, biome, attemptSeed);
}
