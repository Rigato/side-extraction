/**
 * Montagem espacial do setor procedural (v0.3, WP1).
 *
 * Recebe a seed, constrói o grafo (`graphBuilder`) e empacota as salas sem
 * sobreposição numa grade coarse com jitter determinístico. As ligações entre
 * salas são **corredores de costura** de 4–6 tiles: retos quando os pisos estão
 * no mesmo nível, ou um poço estreito com escada quando há desnível. Todas as
 * portas são laterais e ficam no piso de cada sala; salas empilhadas usam o poço
 * lateral, o que evita buracos de teto/piso, quedas de mão única e falta de
 * altura livre.
 *
 * ## Garantias
 *
 * - `buildSector(seed)` é **total**: tenta até `MAX_SECTOR_ATTEMPTS` seeds
 *   derivadas (`seedForAttempt`) e só lança erro depois disso.
 * - Determinístico: mesma seed ⇒ layout deep-equal, arrays em ordem estável.
 * - Nenhuma fonte de aleatoriedade além de `mulberry32` com seeds derivadas.
 * - O layout devolvido passa em `validateLayout`.
 *
 * ## Convenções de posição (documentadas para WP4/WP6)
 *
 * - `spawn` = pés do jogador no piso da sala de spawn.
 * - `enemySpawns[].x/y` = pés do inimigo no topo do sólido; `patrolMinX` e
 *   `patrolMaxX` ficam no mesmo sólido.
 * - `containers[].x/y` = canto superior esquerdo do corpo 48×48, apoiado no
 *   sólido (`y + 48` = topo do sólido).
 * - `extractionPoints[].x/y` = base do beacon no piso da câmara.
 * - Toda posição e todo sólido são múltiplos de 48 px.
 */
import type { BiomeId } from '../biomes';
import { tileKeysForBiome } from '../biomes';
import { KEYCARD_LOOT_TABLE_ID, type LootTableId } from '../loot';
import type {
  RoomKind,
  SectorContainer,
  SectorEnemySpawn,
  SectorExtractionPoint,
  SectorLayout,
  SectorRoom,
  SectorSolid,
  SectorTile,
} from '../sector';
import {
  buildSectorGraph,
  nodeById,
  type SectorGraph,
  type SectorGraphEdge,
  type SectorGraphNode,
} from './graphBuilder';
import {
  collectSurfaces,
  getRoomTemplate,
  instantiateRoom,
  instantiateStitch,
  SPAWN_CLEARANCE_PX,
  TILE_SIZE,
  tileRectToPx,
  WORLD_MARGIN_TILES,
  WORLD_MAX_HEIGHT,
  WORLD_MAX_WIDTH,
  type InstantiatedRoom,
  type RoomDoorSpec,
  type Side,
  type StitchDoorSpec,
  type Surface,
} from './roomTemplates';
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

/** Limite de retentativas determinísticas de `buildSector`. */
export const MAX_SECTOR_ATTEMPTS = 64;

/** Orçamento de colocações por tentativa (proteção contra explosão do DFS). */
export const MAX_PLACEMENT_TRIALS = 40_000;

/** Largura do corredor de costura reto, em tiles. */
export const STITCH_FLAT_WIDTH_TILES = 4;

/** Largura do poço de costura com escada, em tiles. */
export const STITCH_STAIR_WIDTH_TILES = 6;

/** Altura do corredor de costura em função do desnível: `d + 4`. */
export const STITCH_EXTRA_HEIGHT_TILES = 4;

/** Folga vertical entre salas empilhadas, em tiles. */
export const STACK_GAP_TILES = 1;

/** Desníveis testados para ligações horizontais, em tiles. */
export const PLACEMENT_OFFSETS_TILES = [-12, -9, -6, -3, 0, 3, 6, 9, 12] as const;

/** Níveis aceitos para porta elevada (varanda do salão/passarela). */
export const HOST_UPPER_LEVELS = [6, 9, 12] as const;

/** Fração superior da faixa de dimensões usada no empacotamento. */
export const ROOM_SIZE_BIAS = 0.5;

/** Capacidade máxima de conteúdo antes das margens do mundo. */
export const CONTENT_MAX_WIDTH_PX = WORLD_MAX_WIDTH - 2 * WORLD_MARGIN_TILES * TILE_SIZE;
export const CONTENT_MAX_HEIGHT_PX = WORLD_MAX_HEIGHT - 2 * WORLD_MARGIN_TILES * TILE_SIZE;

const TILE = TILE_SIZE;

const CONTAINER_TITLES: Readonly<Record<'common_crate' | 'rare_crate' | 'vault_crate', string>> = {
  common_crate: 'Caixa de Suprimentos',
  rare_crate: 'Caixa Blindada',
  vault_crate: 'Cofre Protegido',
};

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
  readonly doors: RoomDoorSpec[];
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

interface Candidate {
  readonly childRoom: RoomPlacement;
  readonly stitch: StitchPlacement | null;
  readonly parentDoor: RoomDoorSpec | null;
  readonly upperDoor: RoomDoorSpec | null;
  readonly rects: readonly Rect[];
  readonly score: number;
  readonly key: number;
}

interface Sketch {
  readonly graph: SectorGraph;
  readonly rooms: RoomPlacement[];
  readonly stitches: StitchPlacement[];
  readonly dims: Map<string, { widthTiles: number; heightTiles: number }>;
  readonly upperLevels: Map<string, number>;
  readonly spawnPoint: { x: number; y: number };
}

class PlacementFailure extends Error {}

/* -------------------------------------------------------------------------- */
/* Geometria auxiliar                                                         */
/* -------------------------------------------------------------------------- */

function roomRect(room: RoomPlacement): Rect {
  return {
    x: room.x,
    y: room.y,
    width: room.widthTiles * TILE,
    height: room.heightTiles * TILE,
  };
}

function stitchRect(stitch: StitchPlacement): Rect {
  return {
    x: stitch.x,
    y: stitch.y,
    width: stitch.widthTiles * TILE,
    height: stitch.heightTiles * TILE,
  };
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function pointToRectDistance(point: { x: number; y: number }, rect: Rect): number {
  const dx = Math.max(rect.x - point.x, 0, point.x - (rect.x + rect.width));
  const dy = Math.max(rect.y - point.y, 0, point.y - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boundsOf(rects: readonly Rect[]): Bounds {
  if (rects.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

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

  return { minX, minY, maxX, maxY };
}

function boundsArea(bounds: Bounds): number {
  return (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
}

function floorTopOf(room: { y: number; heightTiles: number }): number {
  return room.y + (room.heightTiles - 1) * TILE;
}

/* -------------------------------------------------------------------------- */
/* Dimensões e níveis                                                         */
/* -------------------------------------------------------------------------- */

function chooseDimensions(
  node: SectorGraphNode,
  rng: Rng,
  biome: BiomeId,
): { widthTiles: number; heightTiles: number } {
  const template = getRoomTemplate(node.templateId, biome);
  const widthHigh = Math.min(
    template.widthTiles.max,
    template.widthTiles.min +
      Math.floor((template.widthTiles.max - template.widthTiles.min) * ROOM_SIZE_BIAS),
  );
  const heightHigh = Math.min(
    template.heightTiles.max,
    template.heightTiles.min +
      Math.floor((template.heightTiles.max - template.heightTiles.min) * ROOM_SIZE_BIAS),
  );

  const widthTiles = randomInt(template.widthTiles.min, Math.max(template.widthTiles.min, widthHigh), rng);
  const heightTiles = randomInt(
    template.heightTiles.min,
    Math.max(template.heightTiles.min, heightHigh),
    rng,
  );

  return { widthTiles, heightTiles };
}

function chooseUpperLevel(
  node: SectorGraphNode,
  heightTiles: number,
  biome: BiomeId,
): number {
  const template = getRoomTemplate(node.templateId, biome);
  const maxAllowed = Math.min(template.upperDoorLevels.max, heightTiles - 4);
  const allowed = HOST_UPPER_LEVELS.filter((level) => level <= maxAllowed);
  return allowed[allowed.length - 1] ?? 0;
}

/* -------------------------------------------------------------------------- */
/* Geração de candidatos                                                      */
/* -------------------------------------------------------------------------- */

interface FloorSidesState {
  readonly used: Set<Side>;
}

function freeFloorSide(state: FloorSidesState, side: Side): boolean {
  return !state.used.has(side);
}

function stitchHeightFor(offsetTiles: number): number {
  return Math.abs(offsetTiles) + STITCH_EXTRA_HEIGHT_TILES;
}

function stitchWidthFor(offsetTiles: number): number {
  return offsetTiles === 0 ? STITCH_FLAT_WIDTH_TILES : STITCH_STAIR_WIDTH_TILES;
}

/**
 * Ligação horizontal (lados opostos) ou empilhada (mesmo lado) entre duas
 * salas. O corredor de costura fica sempre no meio e absorve o desnível.
 */
function makeChainCandidates(
  parent: RoomPlacement,
  parentSides: FloorSidesState,
  child: SectorGraphNode,
  childDims: { widthTiles: number; heightTiles: number },
  edgeId: string,
  rng: Rng,
): Candidate[] {
  const parentFloor = floorTopOf(parent);
  const parentRight = parent.x + parent.widthTiles * TILE;
  const parentBottom = parent.y + parent.heightTiles * TILE;
  const candidates: Candidate[] = [];

  const add = (
    childX: number,
    childFloor: number,
    stitchX: number,
    stitchFloor: number,
    stitchWidth: number,
    stitchDoors: StitchDoorSpec[],
    parentDoor: RoomDoorSpec,
    childDoor: RoomDoorSpec,
    offsetTiles: number,
  ): void => {
    const stitchHeight = stitchHeightFor(offsetTiles);
    const stitch: StitchPlacement = {
      id: `stitch-${edgeId}`,
      edgeId,
      x: stitchX,
      y: stitchFloor - (stitchHeight - 1) * TILE,
      widthTiles: stitchWidth,
      heightTiles: stitchHeight,
      doors: stitchDoors,
    };
    const childRoom: RoomPlacement = {
      nodeId: child.id,
      templateId: child.templateId,
      kind: child.kind,
      widthTiles: childDims.widthTiles,
      heightTiles: childDims.heightTiles,
      x: childX,
      y: childFloor - (childDims.heightTiles - 1) * TILE,
      doors: [childDoor],
    };

    candidates.push({
      childRoom,
      stitch,
      parentDoor,
      upperDoor: null,
      rects: [roomRect(childRoom), stitchRect(stitch)],
      score: 0,
      key: rng(),
    });
  };

  for (const side of ['right', 'left'] as const) {
    if (!freeFloorSide(parentSides, side)) {
      continue;
    }

    for (const offsetTiles of PLACEMENT_OFFSETS_TILES) {
      const childFloor = parentFloor + offsetTiles * TILE;
      const stitchWidth = stitchWidthFor(offsetTiles);
      const stitchFloor = Math.max(parentFloor, childFloor);

      if (side === 'right') {
        const stitchX = parentRight;
        const childX = parentRight + stitchWidth * TILE;
        const leftLevel = (stitchFloor - parentFloor) / TILE;
        const rightLevel = (stitchFloor - childFloor) / TILE;
        add(
          childX,
          childFloor,
          stitchX,
          stitchFloor,
          stitchWidth,
          [
            { side: 'left', levelTiles: leftLevel },
            { side: 'right', levelTiles: rightLevel },
          ],
          { side: 'right', levelTiles: 0 },
          { side: 'left', levelTiles: 0 },
          offsetTiles,
        );
      } else {
        const stitchX = parent.x - stitchWidth * TILE;
        const childX = stitchX - childDims.widthTiles * TILE;
        const rightLevel = (stitchFloor - parentFloor) / TILE;
        const leftLevel = (stitchFloor - childFloor) / TILE;
        add(
          childX,
          childFloor,
          stitchX,
          stitchFloor,
          stitchWidth,
          [
            { side: 'left', levelTiles: leftLevel },
            { side: 'right', levelTiles: rightLevel },
          ],
          { side: 'left', levelTiles: 0 },
          { side: 'right', levelTiles: 0 },
          offsetTiles,
        );
      }
    }
  }

  // Salas empilhadas: mesmo lado para as duas, corredor-poço ao lado.
  for (const side of ['right', 'left'] as const) {
    if (!freeFloorSide(parentSides, side)) {
      continue;
    }

    for (const direction of ['above', 'below'] as const) {
      for (const gap of [STACK_GAP_TILES, STACK_GAP_TILES + 1]) {
        const childX =
          side === 'right' ? parentRight - childDims.widthTiles * TILE : parent.x;
        const childY =
          direction === 'above'
            ? parent.y - gap * TILE - childDims.heightTiles * TILE
            : parentBottom + gap * TILE;
        const childFloor = childY + (childDims.heightTiles - 1) * TILE;
        const stitchWidth = STITCH_STAIR_WIDTH_TILES;
        const stitchFloor = Math.max(parentFloor, childFloor);
        const offsetTiles = Math.abs(childFloor - parentFloor) / TILE;
        const stitchHeight = stitchHeightFor(offsetTiles);
        const stitchX = side === 'right' ? parentRight : parent.x - stitchWidth * TILE;
        const stitchY = stitchFloor - (stitchHeight - 1) * TILE;
        const parentLevel = (stitchFloor - parentFloor) / TILE;
        const childLevel = (stitchFloor - childFloor) / TILE;
        const doorSide = side;
        const stitchDoorSide: Side = side === 'right' ? 'left' : 'right';

        const childRoom: RoomPlacement = {
          nodeId: child.id,
          templateId: child.templateId,
          kind: child.kind,
          widthTiles: childDims.widthTiles,
          heightTiles: childDims.heightTiles,
          x: childX,
          y: childY,
          doors: [{ side: doorSide, levelTiles: 0 }],
        };
        const stitch: StitchPlacement = {
          id: `stitch-${edgeId}`,
          edgeId,
          x: stitchX,
          y: stitchY,
          widthTiles: stitchWidth,
          heightTiles: stitchHeight,
          doors: [
            { side: stitchDoorSide, levelTiles: parentLevel },
            { side: stitchDoorSide, levelTiles: childLevel },
          ],
        };

        candidates.push({
          childRoom,
          stitch,
          parentDoor: { side: doorSide, levelTiles: 0 },
          upperDoor: null,
          rects: [roomRect(childRoom), stitchRect(stitch)],
          score: 0,
          key: rng(),
        });
      }
    }
  }

  return candidates;
}

function makeUpperCandidates(
  host: RoomPlacement,
  hostLevel: number,
  leaf: SectorGraphNode,
  leafDims: { widthTiles: number; heightTiles: number },
  edgeId: string,
  rng: Rng,
): Candidate[] {
  const hostFloor = floorTopOf(host);
  const upperFloor = hostFloor - hostLevel * TILE;
  const candidates: Candidate[] = [];

  for (const side of ['right', 'left'] as const) {
    const width = STITCH_FLAT_WIDTH_TILES;
    const stitchX = side === 'right' ? host.x + host.widthTiles * TILE : host.x - width * TILE;
    const leafX =
      side === 'right'
        ? stitchX + width * TILE
        : stitchX - leafDims.widthTiles * TILE;
    const leafSide: Side = side === 'right' ? 'left' : 'right';
    const leafRoom: RoomPlacement = {
      nodeId: leaf.id,
      templateId: leaf.templateId,
      kind: leaf.kind,
      widthTiles: leafDims.widthTiles,
      heightTiles: leafDims.heightTiles,
      x: leafX,
      y: upperFloor - (leafDims.heightTiles - 1) * TILE,
      doors: [{ side: leafSide, levelTiles: 0 }],
    };
    const stitch: StitchPlacement = {
      id: `stitch-${edgeId}`,
      edgeId,
      x: stitchX,
      y: upperFloor - 3 * TILE,
      widthTiles: width,
      heightTiles: STITCH_EXTRA_HEIGHT_TILES,
      doors: [
        { side: 'left', levelTiles: 0 },
        { side: 'right', levelTiles: 0 },
      ],
    };

    candidates.push({
      childRoom: leafRoom,
      stitch,
      parentDoor: null,
      upperDoor: { side, levelTiles: hostLevel },
      rects: [roomRect(leafRoom), stitchRect(stitch)],
      score: 0,
      key: rng(),
    });
  }

  return candidates;
}

/* -------------------------------------------------------------------------- */
/* Sketch (posicionamento)                                                    */
/* -------------------------------------------------------------------------- */

function childrenByParent(graph: SectorGraph): Map<string, SectorGraphEdge[]> {
  const map = new Map<string, SectorGraphEdge[]>();
  for (const node of graph.nodes) {
    map.set(node.id, []);
  }
  for (const edge of graph.edges) {
    map.get(edge.from)?.push(edge);
  }
  return map;
}

function tryFit(
  candidate: Candidate,
  rooms: readonly Rect[],
  stitches: readonly Rect[],
  spawnPoint: { x: number; y: number },
): boolean {
  const all = [...rooms, ...stitches];

  for (const rect of candidate.rects) {
    for (const existing of all) {
      if (overlaps(rect, existing)) {
        return false;
      }
    }
  }

  // Folga estrutural do spawn: as salas ficam a >= 480 px do ponto de spawn.
  const childRect = candidate.rects[0];
  if (childRect && pointToRectDistance(spawnPoint, childRect) < SPAWN_CLEARANCE_PX) {
    return false;
  }

  const bounds = boundsOf([...all, ...candidate.rects]);
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  return width <= CONTENT_MAX_WIDTH_PX && height <= CONTENT_MAX_HEIGHT_PX;
}

function chooseSortedCandidates(candidates: Candidate[]): Candidate[] {
  return [...candidates].sort((a, b) => a.score - b.score || a.key - b.key);
}

function withScore(candidates: Candidate[], rooms: readonly Rect[], stitches: readonly Rect[]): Candidate[] {
  return candidates.map((candidate) => {
    const bounds = boundsOf([...rooms, ...stitches, ...candidate.rects]);
    const offset = candidate.stitch
      ? Math.abs(candidate.stitch.heightTiles - STITCH_EXTRA_HEIGHT_TILES)
      : 0;
    return {
      ...candidate,
      score: boundsArea(bounds) + offset * 30_000,
    };
  });
}

interface SketchState {
  readonly rooms: RoomPlacement[];
  readonly stitches: StitchPlacement[];
  readonly roomRects: Rect[];
  readonly stitchRects: Rect[];
  readonly floorSides: Map<string, FloorSidesState>;
  readonly journal: Array<() => void>;
  trials: number;
}

function sketchSector(graph: SectorGraph, seed: number, biome: BiomeId): Sketch {
  const dims = new Map<string, { widthTiles: number; heightTiles: number }>();
  const upperLevels = new Map<string, number>();

  for (const node of graph.nodes) {
    const rng = mulberry32(seedForRoom(seed, node.id));
    const size = chooseDimensions(node, rng, biome);
    dims.set(node.id, size);

    if (node.hostOf) {
      upperLevels.set(node.id, chooseUpperLevel(node, size.heightTiles, biome));
    }
  }

  const root = nodeById(graph, graph.rootId);
  const rootDims = dims.get(graph.rootId);
  if (!root || !rootDims) {
    throw new PlacementFailure('sketchSector: sala raiz ausente.');
  }

  const spawnRoom: RoomPlacement = {
    nodeId: root.id,
    templateId: root.templateId,
    kind: root.kind,
    widthTiles: rootDims.widthTiles,
    heightTiles: rootDims.heightTiles,
    x: 0,
    y: 0,
    doors: [],
  };
  const spawnPoint = {
    x: (rootDims.widthTiles / 2) * TILE,
    y: (rootDims.heightTiles - 1) * TILE,
  };

  const state: SketchState = {
    rooms: [spawnRoom],
    stitches: [],
    roomRects: [roomRect(spawnRoom)],
    stitchRects: [],
    floorSides: new Map([[root.id, { used: new Set<Side>() }]]),
    journal: [],
    trials: 0,
  };

  const children = childrenByParent(graph);

  const commit = (candidate: Candidate, edge: SectorGraphEdge): void => {
    const parentId = edge.from;
    const { childRoom, stitch, parentDoor, upperDoor } = candidate;

    state.rooms.push(childRoom);
    state.roomRects.push(roomRect(childRoom));
    state.floorSides.set(childRoom.nodeId, { used: new Set<Side>() });
    const childSides = state.floorSides.get(childRoom.nodeId);
    const childDoor = childRoom.doors[0];

    state.journal.push(() => {
      state.rooms.pop();
      state.roomRects.pop();
      state.floorSides.delete(childRoom.nodeId);
    });

    if (childSides && childDoor) {
      childSides.used.add(childDoor.side);
      state.journal.push(() => {
        childSides.used.delete(childDoor.side);
      });
    }

    const parent = state.rooms.find((room) => room.nodeId === parentId);
    const parentSides = state.floorSides.get(parentId);

    if (parent && parentDoor) {
      parent.doors.push(parentDoor);
      state.journal.push(() => {
        parent.doors.pop();
      });
      parentSides?.used.add(parentDoor.side);
      state.journal.push(() => {
        parentSides?.used.delete(parentDoor.side);
      });
    }

    if (parent && upperDoor) {
      parent.doors.push(upperDoor);
      state.journal.push(() => {
        parent.doors.pop();
      });
    }

    if (stitch) {
      state.stitches.push(stitch);
      state.stitchRects.push(stitchRect(stitch));
      state.journal.push(() => {
        state.stitches.pop();
        state.stitchRects.pop();
      });
    }
  };

  const rollback = (marker: number): void => {
    while (state.journal.length > marker) {
      const undo = state.journal.pop();
      undo?.();
    }
  };

  const placeChildren = (nodeId: string, index: number): boolean => {
    const list = children.get(nodeId) ?? [];
    if (index >= list.length) {
      return true;
    }

    const edge = list[index];
    const parent = state.rooms.find((room) => room.nodeId === nodeId);
    if (!edge || !parent) {
      return false;
    }

    const childNode = nodeById(graph, edge.to);
    const childDims = dims.get(edge.to);
    const parentSides = state.floorSides.get(nodeId);
    if (!childNode || !childDims || !parentSides) {
      return false;
    }

    const edgeRng = mulberry32(seedForRoom(seed, `edge:${edge.id}`));
    let candidates: Candidate[];

    if (edge.upper) {
      const hostLevel = upperLevels.get(nodeId) ?? 0;
      if (hostLevel <= 0) {
        return false;
      }
      candidates = makeUpperCandidates(parent, hostLevel, childNode, childDims, edge.id, edgeRng);
    } else {
      candidates = makeChainCandidates(parent, parentSides, childNode, childDims, edge.id, edgeRng);
    }

    candidates = withScore(candidates, state.roomRects, state.stitchRects);
    const sorted = chooseSortedCandidates(candidates);
    const marker = state.journal.length;

    for (const candidate of sorted) {
      state.trials += 1;
      if (state.trials > MAX_PLACEMENT_TRIALS) {
        throw new PlacementFailure('sketchSector: orçamento de colocações esgotado.');
      }

      if (!tryFit(candidate, state.roomRects, state.stitchRects, spawnPoint)) {
        continue;
      }

      commit(candidate, edge);
      if (placeChildren(edge.to, 0) && placeChildren(nodeId, index + 1)) {
        return true;
      }
      rollback(marker);
    }

    return false;
  };

  const ok = placeChildren(graph.rootId, 0);
  if (!ok) {
    throw new PlacementFailure('sketchSector: não foi possível posicionar todas as salas.');
  }

  return {
    graph,
    rooms: state.rooms,
    stitches: state.stitches,
    dims,
    upperLevels,
    spawnPoint,
  };
}

/* -------------------------------------------------------------------------- */
/* Montagem do layout                                                         */
/* -------------------------------------------------------------------------- */

function sortDoors(doors: readonly RoomDoorSpec[]): RoomDoorSpec[] {
  const order: Record<Side, number> = { left: 0, right: 1 };
  return [...doors].sort((a, b) => order[a.side] - order[b.side] || a.levelTiles - b.levelTiles);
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

function instantiateRoomPx(
  placement: RoomPlacement,
  seed: number,
  offsetX: number,
  offsetY: number,
  biome: BiomeId,
): SectorRoom {
  const rng = mulberry32(seedForRoom(seed, `${placement.nodeId}:content`));
  const instantiated: InstantiatedRoom = instantiateRoom(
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
    return {
      x: px.x,
      y: px.y,
      width: px.width,
      height: px.height,
      tile: solid.tile,
      // Bioma industrial mantém o objeto legado idêntico (sem textureKey);
      // a cena resolve pelas chaves do bioma. Novos biomas já carregam a chave.
      ...(biome === 'industrial' ? {} : { textureKey: textureKeyForTile(solid.tile, biome) }),
    };
  });

  const doorways = instantiated.doorways.map((doorway) => {
    const px = tileRectToPx(doorway.rect, originX, originY);
    return { x: px.x, y: px.y, width: px.width, height: px.height };
  });

  return {
    id: placement.nodeId,
    kind: placement.kind,
    bounds: {
      x: originX,
      y: originY,
      width: placement.widthTiles * TILE,
      height: placement.heightTiles * TILE,
    },
    solids,
    doorways,
  };
}

function instantiateStitchPx(
  stitch: StitchPlacement,
  offsetX: number,
  offsetY: number,
  biome: BiomeId,
): SectorRoom {
  const instantiated = instantiateStitch(stitch.widthTiles, stitch.heightTiles, stitch.doors);
  const originX = stitch.x + offsetX;
  const originY = stitch.y + offsetY;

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

  const doorways = instantiated.doorways.map((doorway) => {
    const px = tileRectToPx(doorway.rect, originX, originY);
    return { x: px.x, y: px.y, width: px.width, height: px.height };
  });

  return {
    id: stitch.id,
    kind: 'corridor',
    bounds: {
      x: originX,
      y: originY,
      width: stitch.widthTiles * TILE,
      height: stitch.heightTiles * TILE,
    },
    solids,
    doorways,
  };
}

function surfaceAt(
  surfaces: readonly Surface[],
  index: number,
): Surface | null {
  if (surfaces.length === 0) {
    return null;
  }
  return surfaces[index % surfaces.length] ?? null;
}

function containerTitle(tableId: LootTableId): string {
  switch (tableId) {
    case 'vault_crate':
      return CONTAINER_TITLES.vault_crate;
    case 'rare_crate':
      return CONTAINER_TITLES.rare_crate;
    default:
      return CONTAINER_TITLES.common_crate;
  }
}

function buildPopulation(
  graph: SectorGraph,
  roomsById: Map<string, SectorRoom>,
  seed: number,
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
    const patrolSurfaces = collectSurfaces(room.solids, room.bounds, {
      minWidthPx: 2 * TILE,
      maxHeightPx: TILE,
    }).filter((surface) => surface.width >= 4 * TILE);
    const orderedSurfaces = [...patrolSurfaces].sort((a, b) => a.y - b.y || a.x - b.x);
    const highestSurface = [...orderedSurfaces].sort((a, b) => a.y - b.y)[0] ?? null;
    const floorTop = room.bounds.y + room.bounds.height - TILE;

    // Containers primeiro: os inimigos evitam o x delas (leitura limpa no mundo).
    const occupiedX: number[] = [];
    const placedContainers: SectorContainer[] = [];

    plan.containers.forEach((container, index) => {
      let x: number;
      let y: number;

      if (container.tableId === 'vault_crate' && highestSurface) {
        const landingRight = highestSurface.x + highestSurface.width;
        const wallRight = room.bounds.x + room.bounds.width - TILE;
        // Cofre na ponta oposta à escada (a plataforma encosta numa das paredes).
        x =
          Math.abs(landingRight - wallRight) <= TILE
            ? highestSurface.x + TILE
            : landingRight - 2 * TILE;
        y = highestSurface.y - TILE;
      } else {
        x = room.bounds.x + (2 + index * 2) * TILE;
        y = floorTop - TILE;
      }

      const id = `container-${node.id}-${index}`;
      const guaranteed = container.guaranteed;

      placedContainers.push({
        id,
        roomId: node.id,
        title: containerTitle(container.tableId),
        x,
        y,
        seed: seedForContainer(seed, id),
        tableId: container.tableId,
        ...(guaranteed ? { guaranteed } : {}),
      });
      occupiedX.push(x);
    });

    containers.push(...placedContainers);

    plan.enemies.forEach((enemy, index) => {
      const surface = surfaceAt(orderedSurfaces, index) ?? {
        x: room.bounds.x + TILE,
        y: floorTop,
        width: room.bounds.width - 2 * TILE,
      };
      const patrolMinX = surface.x + TILE;
      const patrolMaxX = surface.x + surface.width - TILE;
      const spanTiles = Math.max(1, Math.floor((patrolMaxX - patrolMinX) / TILE));
      let x = patrolMinX;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const candidate = patrolMinX + randomInt(0, spanTiles, rng) * TILE;
        const free = occupiedX.every((other) => Math.abs(other - candidate) >= 2 * TILE);
        x = candidate;
        if (free) {
          break;
        }
      }

      occupiedX.push(x);

      enemies.push({
        roomId: node.id,
        archetypeId: enemy.archetypeId,
        x,
        y: surface.y,
        facing: rng() < 0.5 ? 1 : -1,
        patrolMinX,
        patrolMaxX,
        deathSeed: seedForEnemy(seed, `${node.id}:${index}`),
      });
    });
  }

  return { enemies, containers };
}

/* -------------------------------------------------------------------------- */
/* Conteúdo v0.4: frágeis, keycard e porta do cofre                            */
/* -------------------------------------------------------------------------- */

/** Id estável da porta do cofre (volátil: o estado de aberta vive na cena). */
export const VAULT_DOOR_ID = 'vault-door';

function isFloorDoorway(
  room: SectorRoom,
  doorway: SectorRoom['doorways'][number],
): boolean {
  return doorway.y + doorway.height === room.bounds.y + room.bounds.height - TILE;
}

/**
 * Escolhe, pela seed, um container comum num ramo distante do cofre. A ordem
 * dos candidatos é binária e estável; só o índice sorteado vem da seed.
 */
function chooseKeycardContainer(
  layout: SectorLayout,
  seed: number,
): SectorContainer | null {
  const graph = buildRoomGraph(layout);
  const vault = layout.rooms.find((room) => room.id === layout.vaultRoomId);
  const spawn = layout.rooms.find((room) => room.kind === 'spawn');
  if (!vault) {
    return null;
  }

  const distances = mainDistances(graph, vault.id);
  const sorted = layout.containers
    .filter((container) => container.tableId === 'common_crate')
    .filter((container) => {
      const room = layout.rooms.find((candidate) => candidate.id === container.roomId);
      return (
        room !== undefined &&
        room.kind !== 'vault' &&
        room.kind !== 'extraction' &&
        room.kind !== 'spawn' &&
        !container.roomId.startsWith(STITCH_ID_PREFIX) &&
        (distances.get(container.roomId) ?? -1) >= KEYCARD_MIN_GRAPH_DISTANCE
      );
    })
    .sort((a, b) => compareIdsBinary(a.id, b.id));

  // Fallback determinístico: nenhum comum no ramo distante desta seed. Ainda
  // assim o keycard fica fora do cofre e da sala de spawn, na caixa comum mais
  // distante do cofre (a validação rejeita a tentativa se a distância for curta).
  const pool =
    sorted.length > 0
      ? sorted
      : layout.containers
          .filter(
            (container) =>
              container.tableId === 'common_crate' &&
              container.roomId !== vault.id &&
              container.roomId !== spawn?.id,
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

/**
 * Frágeis (D4) em ramos opcionais: a sala pode ser removida do grafo sem
 * desconectar spawn das extrações. A barricada ocupa exatamente a AABB de uma
 * porta de piso — geometria já livre no template — e nunca entra no caminho
 * obrigatório. Nenhuma parede é posta na sala do keycard (a chave não pode
 * depender de granada).
 */
function addFragileWalls(
  layout: SectorLayout,
  seed: number,
  keycardRoomId: string,
  biome: BiomeId,
): void {
  const graph = buildRoomGraph(layout);
  const rng = mulberry32(seedForRoom(seed, 'v04:fragile'));

  const eligible = layout.rooms.filter((room): room is SectorRoom => {
    if (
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

  // `buildSectorAttempt` é uma tentativa crua (sem retentativa): se esta seed
  // não tem ramos suficientes, devolve o que existe e a validação do
  // `buildSector` tenta a próxima seed derivada. O setor PUBLICADO sempre tem
  // 2–4 barricadas porque `checkV04Guarantees` exige essa faixa.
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
  const chosen = pool
    .slice(0, count)
    .sort((a, b) => compareIdsBinary(a.id, b.id));

  for (const room of chosen) {
    const doorway = [...room.doorways]
      .filter((entry) => isFloorDoorway(room, entry))
      .sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!doorway) {
      throw new PlacementFailure(`addFragileWalls: sala "${room.id}" sem porta de piso.`);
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

/** Porta do cofre: AABB dedicada, coincidindo com a entrada da sala. */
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

/**
 * Aplica as garantias v0.4 depois de montada a população: o keycard substitui
 * uma caixa comum distante (sem mudar contagens/posições), as barricadas entram
 * só em ramos opcionais e a porta do cofre vem de uma entrada existente. Tudo
 * derivado da seed, com ordens estáveis — `?seed=42` ×2 permanece idêntico.
 */
function placeV04Content(layout: SectorLayout, seed: number, biome: BiomeId): void {
  const keycard = chooseKeycardContainer(layout, seed);
  if (!keycard) {
    throw new PlacementFailure('placeV04Content: nenhum container elegível para o keycard.');
  }

  keycard.tableId = KEYCARD_LOOT_TABLE_ID;
  keycard.title = 'Caixa de Acesso';
  delete keycard.guaranteed; // A tabela keycard_crate já garante 1 item_keycard.

  addFragileWalls(layout, seed, keycard.roomId, biome);
  layout.solids = layout.rooms.flatMap((room) => room.solids);
  setVaultDoor(layout);
}

/**
 * Comparação binária de strings (code unit), como nos demais sorts do projeto
 * (`computeLost`, `graphAdjacency`, `validation`). `localeCompare` depende do
 * locale/ICU do runtime e quebraria a ordem estável/deep-equal entre ambientes.
 */
function compareIdsBinary(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function buildLayoutFromSketch(
  sketch: Sketch,
  seed: number,
  biome: BiomeId,
  layoutSeed: number = seed,
): SectorLayout {
  const allRects: Rect[] = [
    ...sketch.rooms.map(roomRect),
    ...sketch.stitches.map(stitchRect),
  ];
  const content = boundsOf(allRects);
  const offsetX = WORLD_MARGIN_TILES * TILE - content.minX;
  const offsetY = WORLD_MARGIN_TILES * TILE - content.minY;

  const roomsById = new Map<string, SectorRoom>();

  for (const placement of sketch.rooms) {
    roomsById.set(placement.nodeId, instantiateRoomPx(placement, seed, offsetX, offsetY, biome));
  }

  const stitches = [...sketch.stitches].sort((a, b) => compareIdsBinary(a.id, b.id));
  for (const stitch of stitches) {
    roomsById.set(stitch.id, instantiateStitchPx(stitch, offsetX, offsetY, biome));
  }

  const roomOrder = [...sketch.graph.nodes.map((node) => node.id), ...stitches.map((stitch) => stitch.id)];
  const rooms = roomOrder.map((id) => roomsById.get(id)).filter((room): room is SectorRoom => Boolean(room));

  const worldWidth = content.maxX - content.minX + 2 * WORLD_MARGIN_TILES * TILE;
  const worldHeight = content.maxY - content.minY + 2 * WORLD_MARGIN_TILES * TILE;

  const extractionPoints: SectorExtractionPoint[] = sketch.graph.extractionRoomIds.map((roomId, index) => {
    const placement = sketch.rooms.find((room) => room.nodeId === roomId);
    const room = roomsById.get(roomId);
    if (!placement || !room) {
      throw new PlacementFailure(`buildLayout: câmara de extração ${roomId} ausente.`);
    }
    const door = placement.doors[0];
    const x =
      room.bounds.x +
      (door?.side === 'right' ? 2 : placement.widthTiles - 3) * TILE;
    return {
      id: `extraction-${roomId}-${index}`,
      roomId,
      x,
      y: room.bounds.y + room.bounds.height - TILE,
    };
  });

  const spawn = {
    x: sketch.spawnPoint.x + offsetX,
    y: sketch.spawnPoint.y + offsetY,
  };

  const population = buildPopulation(sketch.graph, roomsById, seed);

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
  placeV04Content(layout, seed, biome);
  return layout;
}

/* -------------------------------------------------------------------------- */
/* API pública                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Monta um setor para uma seed. Total: tenta seeds derivadas até
 * `MAX_SECTOR_ATTEMPTS` e valida cada tentativa; só lança depois do limite.
 */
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

