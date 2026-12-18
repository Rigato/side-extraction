/**
 * Validação do setor procedural (v0.3, WP1).
 *
 * Funções puras sobre `SectorLayout`: nenhuma depende de Phaser/React e todas
 * devolvem violações com código e mensagem citáveis (usadas pelo
 * `buildSector` para retentar com seed derivada e pelos testes).
 *
 * ## Tolerâncias documentadas
 *
 * - `ROOM_OVERLAP_SLACK_PX` (1 tile): salas podem encostar; só conta como
 *   sobreposição quando a interseção passa de 1 tile nos dois eixos.
 * - `ROOM_BOUNDS_TOLERANCE_PX` (1 tile): um sólido pode vazar até 1 tile dos
 *   bounds da sala. A fixture do WP0 apoia o piso no `bounds.bottom` (fora por
 *   1 tile) e precisa continuar legível como amostra de contrato.
 * - `SUPPORT_TOLERANCE_PX` (2 tiles): o pé de um inimigo/spawn pode flutuar
 *   até 2 tiles acima do sólido de apoio (a fixture usa 48–96 px).
 * - `DOOR_GAP_MAX_PX` (2 tiles): duas portas de salas diferentes podem estar a
 *   até 2 tiles uma da outra (a fixture separa duas salas por 96 px).
 * - `DOOR_FLOOR_TOLERANCE_PX` (1 tile): porta lateral a até 1 tile do piso é
 *   tratada como porta de piso na navegabilidade (idem fixture).
 *
 * ## Distâncias de grafo
 *
 * O grafo "lógico" contrai as salas de costura (`stitch-*`): duas salas
 * principais ligadas por um corredor contam como **uma** aresta, que é o que o
 * plano §5.3 chama de "distância de grafo" das extrações. Salas de costura são
 * reconhecidas pelo prefixo de id documentado no `sectorBuilder`.
 */
import { biomeOf, populationProfileForBiome } from '../biomes';
import { getLootTable } from '../loot';
import { profileForLootTable } from '../lootCrateProfile';
import { RAID_CONFIG } from '../raid';
import {
  solidTileKind,
  type DoorSide,
  type RoomKind,
  type SectorEnemySpawn,
  type SectorLayout,
  type SectorRoom,
  type SectorSolid,
} from '../sector';
import {
  ENEMY_BOUNDS,
  MAX_CONTAINERS,
  MAX_ENEMIES,
  MIN_CONTAINERS,
  MIN_ENEMIES,
} from './graphBuilder';
import {
  collectSurfaces,
  HALF_COVER_MAX_HEIGHT_PX,
  HALF_COVER_MIN_HEIGHT_PX,
  MIN_OPENING_PX,
  MIN_SHAFT_HEIGHT_PX,
  SAFE_GAP_PX,
  SAFE_STEP_PX,
  SPAWN_SAFE_RADIUS_PX,
  TILE_SIZE,
  WORLD_MAX_HEIGHT,
  WORLD_MAX_WIDTH,
  type Surface,
} from './roomTemplates';
import { isRoomThemeId } from './roomTheme';

const TILE = TILE_SIZE;

export const ROOM_OVERLAP_SLACK_PX = TILE;
export const ROOM_BOUNDS_TOLERANCE_PX = TILE;
export const SUPPORT_TOLERANCE_PX = 2 * TILE;
export const DOOR_GAP_MAX_PX = 2 * TILE;
export const DOOR_FLOOR_TOLERANCE_PX = TILE;
export const STITCH_ID_PREFIX = 'stitch-';

/**
 * v0.4/D4–D5: faixa de paredes frágeis por setor e distância mínima (no grafo
 * de salas contraído) entre o container do keycard e o cofre.
 */
export const MIN_FRAGILE_WALLS = 2;
export const MAX_FRAGILE_WALLS = 4;
export const KEYCARD_MIN_GRAPH_DISTANCE = 3;

/* -------------------------------------------------------------------------- */
/* Tipos públicos                                                             */
/* -------------------------------------------------------------------------- */

export type ValidationCode =
  | 'world-size'
  | 'tile-alignment'
  | 'room-count'
  | 'spawn-room'
  | 'room-bounds'
  | 'solid-overlap'
  | 'overlap'
  | 'doorway-alignment'
  | 'doorway-opening'
  | 'reachability'
  | 'extraction-branches'
  | 'vault-optional'
  | 'spawn-safe'
  | 'patrol-containment'
  | 'navigability'
  | 'shaft-depth'
  | 'population'
  | 'container-content'
  | 'membership'
  | 'vault-door'
  | 'v04-guarantee'
  | 'connections'
  | 'extraction-metadata'
  | 'room-feature'
  | 'cover-on-platform'
  | 'room-theme';

export interface ValidationViolation {
  readonly code: ValidationCode;
  readonly message: string;
  readonly roomIds?: readonly string[];
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly violations: readonly ValidationViolation[];
}

export type DoorFacing = 'left' | 'right' | 'top' | 'bottom';

export interface DoorRef {
  readonly room: SectorRoom;
  readonly index: number;
  readonly rect: { x: number; y: number; width: number; height: number };
  readonly facing: DoorFacing | null;
}

export interface DoorwayPair {
  readonly a: DoorRef;
  readonly b: DoorRef;
  readonly gap: number;
}

export interface RoomGraph {
  /** Adjacência completa (salas principais + costuras). */
  readonly full: Map<string, string[]>;
  /** Adjacência contraída (só salas principais). */
  readonly main: Map<string, string[]>;
  readonly pairs: readonly DoorwayPair[];
  readonly spawnRoomId: string;
}

/* -------------------------------------------------------------------------- */
/* Utilidades                                                                 */
/* -------------------------------------------------------------------------- */

export function isStitchRoom(room: SectorRoom): boolean {
  return room.id.startsWith(STITCH_ID_PREFIX);
}

function isTileAligned(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value % TILE === 0;
}

function rectInside(
  inner: { x: number; y: number; width: number; height: number },
  outer: { x: number; y: number; width: number; height: number },
  tolerance: number,
): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

function pointInsideRect(
  point: { x: number; y: number },
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

function overlapAmount(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  return {
    x: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x),
    y: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y),
  };
}

function distanceSq(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function roomById(layout: SectorLayout, id: string): SectorRoom | undefined {
  return layout.rooms.find((room) => room.id === id);
}

function spawnRoomOf(layout: SectorLayout): SectorRoom | undefined {
  return layout.rooms.find((room) => room.kind === 'spawn');
}

function extractRooms(layout: SectorLayout): SectorRoom[] {
  return layout.rooms.filter((room) => room.kind === 'extraction');
}

function doorFacing(room: SectorRoom, rect: { x: number; y: number; width: number; height: number }): DoorFacing | null {
  const right = room.bounds.x + room.bounds.width;
  const bottom = room.bounds.y + room.bounds.height;

  if (rect.width === TILE) {
    if (rect.x === room.bounds.x) {
      return 'left';
    }
    if (rect.x + rect.width === right) {
      return 'right';
    }
  }

  if (rect.height === TILE) {
    if (rect.y === room.bounds.y) {
      return 'top';
    }
    if (rect.y + rect.height === bottom) {
      return 'bottom';
    }
  }

  return null;
}

export function collectDoorRefs(layout: SectorLayout): DoorRef[] {
  const refs: DoorRef[] = [];

  for (const room of layout.rooms) {
    room.doorways.forEach((rect, index) => {
      refs.push({ room, index, rect, facing: doorFacing(room, rect) });
    });
  }

  return refs;
}

function doorGap(a: DoorRef, b: DoorRef): number | null {
  if (a.room.id === b.room.id) {
    return null;
  }

  if (a.facing === 'right' && b.facing === 'left') {
    const gap = b.room.bounds.x - (a.room.bounds.x + a.room.bounds.width);
    if (gap < 0 || gap > DOOR_GAP_MAX_PX || a.rect.y !== b.rect.y || a.rect.height !== b.rect.height) {
      return null;
    }
    return gap;
  }

  if (a.facing === 'left' && b.facing === 'right') {
    const gap = a.room.bounds.x - (b.room.bounds.x + b.room.bounds.width);
    if (gap < 0 || gap > DOOR_GAP_MAX_PX || a.rect.y !== b.rect.y || a.rect.height !== b.rect.height) {
      return null;
    }
    return gap;
  }

  if (a.facing === 'bottom' && b.facing === 'top') {
    const gap = b.room.bounds.y - (a.room.bounds.y + a.room.bounds.height);
    if (gap < 0 || gap > DOOR_GAP_MAX_PX || a.rect.x !== b.rect.x || a.rect.width !== b.rect.width) {
      return null;
    }
    return gap;
  }

  if (a.facing === 'top' && b.facing === 'bottom') {
    const gap = a.room.bounds.y - (b.room.bounds.y + b.room.bounds.height);
    if (gap < 0 || gap > DOOR_GAP_MAX_PX || a.rect.x !== b.rect.x || a.rect.width !== b.rect.width) {
      return null;
    }
    return gap;
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Grafo de salas                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Emparelha portas opostas e devolve o grafo de salas. Portas sem par não
 * entram no grafo (a checagem de alinhamento reporta cada uma).
 */
export function buildRoomGraph(layout: SectorLayout): RoomGraph {
  const doors = collectDoorRefs(layout);
  const paired = new Set<DoorRef>();
  const pairs: DoorwayPair[] = [];

  for (const door of doors) {
    if (paired.has(door) || !door.facing) {
      continue;
    }

    let best: { other: DoorRef; gap: number } | null = null;

    for (const other of doors) {
      if (paired.has(other) || other === door || !other.facing) {
        continue;
      }

      const gap = doorGap(door, other);
      if (gap === null) {
        continue;
      }

      if (!best || gap < best.gap) {
        best = { other, gap };
      }
    }

    if (best) {
      paired.add(door);
      paired.add(best.other);
      pairs.push({ a: door, b: best.other, gap: best.gap });
    }
  }

  const full = new Map<string, string[]>();
  for (const room of layout.rooms) {
    full.set(room.id, []);
  }

  for (const pair of pairs) {
    const a = full.get(pair.a.room.id);
    const b = full.get(pair.b.room.id);
    if (a && !a.includes(pair.b.room.id)) {
      a.push(pair.b.room.id);
    }
    if (b && !b.includes(pair.a.room.id)) {
      b.push(pair.a.room.id);
    }
  }

  for (const list of full.values()) {
    list.sort();
  }

  const main = new Map<string, string[]>();
  for (const room of layout.rooms) {
    if (!isStitchRoom(room)) {
      main.set(room.id, []);
    }
  }

  const addMainEdge = (a: string, b: string): void => {
    if (a === b) {
      return;
    }
    const listA = main.get(a);
    const listB = main.get(b);
    if (listA && !listA.includes(b)) {
      listA.push(b);
    }
    if (listB && !listB.includes(a)) {
      listB.push(a);
    }
  };

  for (const pair of pairs) {
    const aStitch = isStitchRoom(pair.a.room);
    const bStitch = isStitchRoom(pair.b.room);

    if (!aStitch && !bStitch) {
      addMainEdge(pair.a.room.id, pair.b.room.id);
    }
  }

  // Contrai cada costura: vizinhos principais viram uma aresta só.
  for (const room of layout.rooms) {
    if (!isStitchRoom(room)) {
      continue;
    }

    const neighbors = (full.get(room.id) ?? []).filter((id) => {
      const neighbor = roomById(layout, id);
      return neighbor !== undefined && !isStitchRoom(neighbor);
    });

    if (neighbors.length === 2) {
      addMainEdge(neighbors[0] as string, neighbors[1] as string);
    }
  }

  for (const list of main.values()) {
    list.sort();
  }

  return {
    full,
    main,
    pairs,
    spawnRoomId: spawnRoomOf(layout)?.id ?? '',
  };
}

function bfsDistances(adjacency: Map<string, string[]>, fromId: string): Map<string, number> {
  const distances = new Map<string, number>();
  for (const id of adjacency.keys()) {
    distances.set(id, -1);
  }

  if (!adjacency.has(fromId)) {
    return distances;
  }

  const queue: string[] = [fromId];
  distances.set(fromId, 0);
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (!current) {
      continue;
    }

    const distance = distances.get(current) ?? 0;
    for (const neighbor of adjacency.get(current) ?? []) {
      if ((distances.get(neighbor) ?? -1) < 0) {
        distances.set(neighbor, distance + 1);
        queue.push(neighbor);
      }
    }
  }

  return distances;
}

/** Distâncias lógicas (costuras contraídas) a partir de uma sala principal. */
export function mainDistances(graph: RoomGraph, fromId: string): Map<string, number> {
  return bfsDistances(graph.main, fromId);
}

/**
 * v0.4/D4: uma sala principal é **opcional** quando removê-la do grafo
 * contraído mantém todas as extrações alcançáveis a partir do spawn. É a
 * mesma regra de `checkVaultOptional`, reaproveitada pelo procgen para garantir
 * que nenhuma parede frágil feche o único caminho entre spawn e extrações.
 */
export function isOptionalMainRoom(
  layout: SectorLayout,
  graph: RoomGraph,
  roomId: string,
): boolean {
  const room = roomById(layout, roomId);
  if (!room || isStitchRoom(room) || !graph.main.has(roomId)) {
    return false;
  }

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

  const distances = bfsDistances(adjacency, graph.spawnRoomId);
  for (const extraction of extractRooms(layout)) {
    if (extraction.id !== roomId && (distances.get(extraction.id) ?? -1) < 0) {
      return false;
    }
  }

  return true;
}

/* -------------------------------------------------------------------------- */
/* Checagens individuais                                                      */
/* -------------------------------------------------------------------------- */

function violation(code: ValidationCode, message: string, roomIds?: readonly string[]): ValidationViolation {
  return roomIds ? { code, message, roomIds } : { code, message };
}

export function checkWorld(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const { width, height } = layout.world;

  if (!isTileAligned(width) || !isTileAligned(height) || width <= 0 || height <= 0) {
    violations.push(
      violation('world-size', `Mundo ${width}×${height} deve ser positivo e múltiplo de ${TILE} px.`),
    );
  }

  if (width > WORLD_MAX_WIDTH || height > WORLD_MAX_HEIGHT) {
    violations.push(
      violation(
        'world-size',
        `Mundo ${width}×${height} excede o teto ${WORLD_MAX_WIDTH}×${WORLD_MAX_HEIGHT} px.`,
      ),
    );
  }

  for (const room of layout.rooms) {
    const { bounds } = room;
    if (
      !isTileAligned(bounds.x) ||
      !isTileAligned(bounds.y) ||
      !isTileAligned(bounds.width) ||
      !isTileAligned(bounds.height)
    ) {
      violations.push(violation('tile-alignment', `Sala "${room.id}": bounds fora do grid de 48 px.`, [room.id]));
    }

    if (
      bounds.x < 0 ||
      bounds.y < 0 ||
      bounds.x + bounds.width > width ||
      bounds.y + bounds.height > height
    ) {
      violations.push(
        violation('room-bounds', `Sala "${room.id}" extrapola o mundo (${width}×${height}).`, [room.id]),
      );
    }

    for (const solid of room.solids) {
      if (solid.halfCover === true) {
        // P6.2/WP2: meia-cobertura real aceita offset vertical/altura 32–36 px
        // com x/width e base (y+height) alinhados ao grid de 48 px.
        const alignedX = isTileAligned(solid.x) && isTileAligned(solid.width);
        const alignedBottom = isTileAligned(solid.y + solid.height);
        const heightOk =
          solid.height >= HALF_COVER_MIN_HEIGHT_PX &&
          solid.height <= HALF_COVER_MAX_HEIGHT_PX;
        if (!alignedX || !alignedBottom || !heightOk) {
          violations.push(
            violation(
              'tile-alignment',
              `Sala "${room.id}": meia-cobertura ${solid.x},${solid.y} ${solid.width}×${solid.height} exige x/width/base múltiplos de 48 e altura ${HALF_COVER_MIN_HEIGHT_PX}–${HALF_COVER_MAX_HEIGHT_PX} px.`,
              [room.id],
            ),
          );
        }
      } else if (
        !isTileAligned(solid.x) ||
        !isTileAligned(solid.y) ||
        !isTileAligned(solid.width) ||
        !isTileAligned(solid.height)
      ) {
        violations.push(
          violation(
            'tile-alignment',
            `Sala "${room.id}": sólido ${solid.x},${solid.y} ${solid.width}×${solid.height} fora do grid de 48 px.`,
            [room.id],
          ),
        );
      }

      if (!rectInside(solid, bounds, ROOM_BOUNDS_TOLERANCE_PX)) {
        violations.push(
          violation(
            'room-bounds',
            `Sala "${room.id}": sólido ${solid.x},${solid.y} ${solid.width}×${solid.height} fora dos bounds por mais de 1 tile.`,
            [room.id],
          ),
        );
      }
    }

    for (const doorway of room.doorways) {
      if (
        !isTileAligned(doorway.x) ||
        !isTileAligned(doorway.y) ||
        !isTileAligned(doorway.width) ||
        !isTileAligned(doorway.height)
      ) {
        violations.push(
          violation('tile-alignment', `Sala "${room.id}": porta fora do grid de 48 px.`, [room.id]),
        );
      }

      if (!rectInside(doorway, bounds, 0)) {
        violations.push(
          violation('doorway-alignment', `Sala "${room.id}": porta fora dos bounds da sala.`, [room.id]),
        );
      }
    }
  }

  for (const point of layout.extractionPoints) {
    if (!isTileAligned(point.x) || !isTileAligned(point.y)) {
      violations.push(
        violation('tile-alignment', `Extração "${point.id}" fora do grid de 48 px.`),
      );
    }
  }

  if (!isTileAligned(layout.spawn.x) || !isTileAligned(layout.spawn.y)) {
    violations.push(violation('tile-alignment', 'Spawn do jogador fora do grid de 48 px.'));
  }

  for (const container of layout.containers) {
    if (!isTileAligned(container.x) || !isTileAligned(container.y)) {
      violations.push(violation('tile-alignment', `Container "${container.id}" fora do grid de 48 px.`));
    }
  }

  for (const enemy of layout.enemySpawns) {
    if (!isTileAligned(enemy.x) || !isTileAligned(enemy.y)) {
      violations.push(violation('tile-alignment', `Inimigo em "${enemy.roomId}" fora do grid de 48 px.`));
    }
  }

  return violations;
}

/**
 * P6.2/WP2: features opcionais (`ledge`/`platform`/`grapple_lane`) são aceitas
 * fora da rota crítica; validamos apenas geometria, e que `grapple_lane` não
 * bloqueia portas nem fica baixa o bastante para participar da rota obrigatória.
 */
export function checkRoomFeatures(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const room of layout.rooms) {
    const floorTop = room.bounds.y + room.bounds.height - TILE;
    for (const feature of room.features ?? []) {
      if (
        !Number.isFinite(feature.x) ||
        !Number.isFinite(feature.y) ||
        !Number.isFinite(feature.width) ||
        !Number.isFinite(feature.height) ||
        feature.width <= 0 ||
        feature.height <= 0
      ) {
        violations.push(
          violation(
            'room-feature',
            `Sala "${room.id}": feature "${feature.kind}" com geometria inválida.`,
            [room.id],
          ),
        );
        continue;
      }

      if (!rectInside(feature, room.bounds, 0)) {
        violations.push(
          violation(
            'room-feature',
            `Sala "${room.id}": feature "${feature.kind}" fora dos bounds.`,
            [room.id],
          ),
        );
      }

      if (feature.kind === 'grapple_lane') {
        if (feature.y + feature.height > floorTop - 3 * TILE) {
          violations.push(
            violation(
              'room-feature',
              `Sala "${room.id}": grapple_lane baixa demais (participa da rota crítica).`,
              [room.id],
            ),
          );
        }
        const blocksDoor = room.doorways.some((doorway) => {
          const overlap = overlapAmount(feature, doorway);
          return overlap.x > 0 && overlap.y > 0;
        });
        if (blocksDoor) {
          violations.push(
            violation(
              'room-feature',
              `Sala "${room.id}": grapple_lane sobrepõe uma porta.`,
              [room.id],
            ),
          );
        }
      }
    }
  }

  return violations;
}

function isStructuralBoundaryWall(room: SectorRoom, solid: SectorSolid): boolean {
  return (
    solid.x === room.bounds.x ||
    solid.x + solid.width === room.bounds.x + room.bounds.width ||
    solid.y === room.bounds.y
  );
}

/**
 * P6.5/WP1: classifica sólidos de cobertura (`halfCover` ou `wall` interno).
 * Paredes-limite laterais/teto são estruturais e não entram como cobertura.
 */
function isCoverSolid(room: SectorRoom, solid: SectorSolid): boolean {
  if (solid.halfCover === true) {
    return true;
  }
  if (solidTileKind(solid) !== 'wall') {
    return false;
  }
  return !isStructuralBoundaryWall(room, solid);
}

function coverRestsOnMetal(room: SectorRoom, rect: { x: number; y: number; width: number; height: number }): boolean {
  const base = rect.y + rect.height;
  return room.solids.some(
    (metal) =>
      solidTileKind(metal) === 'metal' &&
      metal.halfCover !== true &&
      metal.width > 0 &&
      metal.height > 0 &&
      metal.y === base &&
      rect.x < metal.x + metal.width &&
      rect.x + rect.width > metal.x,
  );
}

function coverSupportedByFloor(room: SectorRoom, rect: { x: number; y: number; width: number; height: number }): boolean {
  const base = rect.y + rect.height;
  return room.solids.some(
    (floor) =>
      floor.tile === 'floor' &&
      solidTileKind(floor) !== 'fragile' &&
      floor.halfCover !== true &&
      floor.width > 0 &&
      floor.height > 0 &&
      floor.y === base &&
      floor.x <= rect.x &&
      floor.x + floor.width >= rect.x + rect.width,
  );
}

/**
 * P6.5/WP1 (`cover-on-platform`): nenhum sólido de cobertura (`wall`/`halfCover`)
 * pode ficar apoiado/sobre plataforma one-way `metal`; coberturas sólidas
 * precisam de apoio em piso sólido real (`tile === 'floor'`). Features `cover`
 * também precisam de um sólido correspondente apoiado no piso real.
 */
export function checkCoverOnPlatform(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const rectKey = (rect: { x: number; y: number; width: number; height: number }): string =>
    `${rect.x}:${rect.y}:${rect.width}:${rect.height}`;

  for (const room of layout.rooms) {
    const reportedRects = new Set<string>();
    for (const solid of room.solids) {
      if (!isCoverSolid(room, solid)) {
        continue;
      }
      const onMetal = coverRestsOnMetal(room, solid);
      const onFloor = coverSupportedByFloor(room, solid);
      if (onMetal) {
        reportedRects.add(rectKey(solid));
        violations.push(
          violation(
            'cover-on-platform',
            `Sala "${room.id}": sólido de cobertura ${solid.x},${solid.y} ${solid.width}×${solid.height} apoiado sobre plataforma metal em y=${solid.y + solid.height}.`,
            [room.id],
          ),
        );
      } else if (!onFloor) {
        reportedRects.add(rectKey(solid));
        violations.push(
          violation(
            'cover-on-platform',
            `Sala "${room.id}": sólido de cobertura ${solid.x},${solid.y} ${solid.width}×${solid.height} sem apoio em piso sólido real (base y=${solid.y + solid.height}).`,
            [room.id],
          ),
        );
      }
    }

    for (const feature of room.features ?? []) {
      if (feature.kind !== 'cover') {
        continue;
      }
      const matching = room.solids.find(
        (solid) =>
          solid.x === feature.x &&
          solid.y === feature.y &&
          solid.width === feature.width &&
          solid.height === feature.height,
      );
      if (!matching) {
        violations.push(
          violation(
            'cover-on-platform',
            `Sala "${room.id}": feature cover ${feature.x},${feature.y} ${feature.width}×${feature.height} sem sólido de apoio.`,
            [room.id],
          ),
        );
        continue;
      }
      if (reportedRects.has(rectKey(feature))) {
        continue;
      }
      if (!coverSupportedByFloor(room, matching)) {
        violations.push(
          violation(
            'cover-on-platform',
            `Sala "${room.id}": feature cover ${feature.x},${feature.y} ${feature.width}×${feature.height} sem apoio em piso sólido real.`,
            [room.id],
          ),
        );
      }
    }
  }

  return violations;
}

/** P6.2/WP2: valida o tema quando presente (compatível com fixtures legadas). */
export function checkRoomThemes(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  for (const room of layout.rooms) {
    if (room.theme !== undefined && !isRoomThemeId(room.theme)) {
      violations.push(
        violation(
          'room-theme',
          `Sala "${room.id}" com tema inválido "${String(room.theme)}".`,
          [room.id],
        ),
      );
    }
  }
  return violations;
}

export function checkRoomCount(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const mainRooms = layout.rooms.filter((room) => !isStitchRoom(room));

  if (mainRooms.length < RAID_CONFIG.minRooms || mainRooms.length > RAID_CONFIG.maxRooms) {
    violations.push(
      violation(
        'room-count',
        `${mainRooms.length} salas principais fora da faixa ${RAID_CONFIG.minRooms}..${RAID_CONFIG.maxRooms}.`,
      ),
    );
  }

  const spawns = layout.rooms.filter((room) => room.kind === 'spawn');
  if (spawns.length !== 1) {
    violations.push(violation('spawn-room', `Esperava exatamente 1 sala de spawn, encontrei ${spawns.length}.`));
  }

  const extractions = extractRooms(layout);
  if (extractions.length < 2) {
    violations.push(
      violation('extraction-branches', `Esperava ao menos 2 câmaras de extração, encontrei ${extractions.length}.`),
    );
  }

  const vaults = layout.rooms.filter((room) => room.kind === 'vault');
  if (vaults.length !== 1) {
    violations.push(violation('vault-optional', `Esperava exatamente 1 cofre, encontrei ${vaults.length}.`));
  }

  const vault = roomById(layout, layout.vaultRoomId);
  if (!vault || vault.kind !== 'vault') {
    violations.push(
      violation('vault-optional', `vaultRoomId "${layout.vaultRoomId}" não aponta para uma sala de cofre.`),
    );
  }

  return violations;
}

export function checkOverlap(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const rooms = layout.rooms;

  for (let index = 0; index < rooms.length; index += 1) {
    const a = rooms[index];
    if (!a) {
      continue;
    }
    for (let other = index + 1; other < rooms.length; other += 1) {
      const b = rooms[other];
      if (!b) {
        continue;
      }

      const overlap = overlapAmount(a.bounds, b.bounds);
      if (overlap.x > ROOM_OVERLAP_SLACK_PX && overlap.y > ROOM_OVERLAP_SLACK_PX) {
        violations.push(
          violation(
            'overlap',
            `Salas "${a.id}" e "${b.id}" se sobrepõem em ${overlap.x}×${overlap.y} px (folga ${ROOM_OVERLAP_SLACK_PX}).`,
            [a.id, b.id],
          ),
        );
      }
    }
  }

  const solids = layout.rooms.flatMap((room) => room.solids.map((solid) => ({ roomId: room.id, solid })));
  for (let index = 0; index < solids.length; index += 1) {
    const a = solids[index];
    if (!a) {
      continue;
    }
    for (let other = index + 1; other < solids.length; other += 1) {
      const b = solids[other];
      if (!b || a.roomId === b.roomId) {
        continue;
      }
      const overlap = overlapAmount(a.solid, b.solid);
      if (overlap.x > 0 && overlap.y > 0) {
        violations.push(
          violation(
            'solid-overlap',
            `Sólidos das salas "${a.roomId}" e "${b.roomId}" se sobrepõem em ${overlap.x}×${overlap.y} px.`,
            [a.roomId, b.roomId],
          ),
        );
      }
    }
  }

  return violations;
}

export function checkDoorwayAlignment(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const doors = collectDoorRefs(layout);
  const paired = new Set<DoorRef>();

  for (const door of doors) {
    if (paired.has(door)) {
      continue;
    }

    if (!door.facing) {
      violations.push(
        violation(
          'doorway-alignment',
          `Porta ${door.index} da sala "${door.room.id}" não está em nenhuma parede (x=${door.rect.x}, y=${door.rect.y}).`,
          [door.room.id],
        ),
      );
      continue;
    }

    let best: { other: DoorRef; gap: number } | null = null;

    for (const other of doors) {
      if (paired.has(other) || other === door || !other.facing) {
        continue;
      }
      const gap = doorGap(door, other);
      if (gap === null) {
        continue;
      }
      if (!best || gap < best.gap) {
        best = { other, gap };
      }
    }

    if (best) {
      paired.add(door);
      paired.add(best.other);
      continue;
    }

    violations.push(
      violation(
        'doorway-alignment',
        `Porta ${door.facing} da sala "${door.room.id}" (y=${door.rect.y}) não tem porta oposta alinhada em até ${DOOR_GAP_MAX_PX} px.`,
        [door.room.id],
      ),
    );
  }

  return violations;
}

export function checkOpenings(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const room of layout.rooms) {
    room.doorways.forEach((doorway, index) => {
      const passage = Math.max(doorway.width, doorway.height);
      if (passage < MIN_OPENING_PX) {
        violations.push(
          violation(
            'doorway-opening',
            `Porta ${index} da sala "${room.id}" tem abertura ${doorway.width}×${doorway.height}; mínimo ${MIN_OPENING_PX} px.`,
            [room.id],
          ),
        );
      }
    });
  }

  return violations;
}

export function checkShafts(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const room of layout.rooms) {
    if (room.kind !== 'shaft') {
      continue;
    }

    if (room.bounds.height < MIN_SHAFT_HEIGHT_PX) {
      violations.push(
        violation(
          'shaft-depth',
          `Poço "${room.id}" tem ${room.bounds.height} px; mínimo ${MIN_SHAFT_HEIGHT_PX} px.`,
          [room.id],
        ),
      );
    }
  }

  return violations;
}

export function checkReachability(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const graph = buildRoomGraph(layout);
  const spawn = spawnRoomOf(layout);

  if (!spawn) {
    return [violation('spawn-room', 'Setor sem sala de spawn; alcançabilidade impossível.')];
  }

  const fullDistances = bfsDistances(graph.full, spawn.id);
  for (const room of layout.rooms) {
    if (room.id !== spawn.id && (fullDistances.get(room.id) ?? -1) < 0) {
      violations.push(
        violation(
          'reachability',
          `Sala "${room.id}" não é alcançável a partir do spawn pelas portas.`,
          [room.id],
        ),
      );
    }
  }

  const mainDistancesFromSpawn = bfsDistances(graph.main, spawn.id);
  for (const room of layout.rooms) {
    if (isStitchRoom(room)) {
      continue;
    }
    if (room.id !== spawn.id && (mainDistancesFromSpawn.get(room.id) ?? -1) < 0) {
      violations.push(
        violation(
          'reachability',
          `Sala principal "${room.id}" não é alcançável no grafo contraído (costura sem par?).`,
          [room.id],
        ),
      );
    }
  }

  return violations;
}

export function checkSpawnSafe(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const spawnRoom = spawnRoomOf(layout);

  if (!spawnRoom) {
    return [violation('spawn-safe', 'Setor sem sala de spawn.')];
  }

  if (!pointInsideRect(layout.spawn, spawnRoom.bounds)) {
    violations.push(
      violation('spawn-safe', `Spawn ${layout.spawn.x},${layout.spawn.y} fora da sala "${spawnRoom.id}".`, [
        spawnRoom.id,
      ]),
    );
  }

  const supported = spawnRoom.solids.some(
    (solid) =>
      solid.halfCover !== true &&
      solid.y >= layout.spawn.y - TILE / 2 &&
      solid.y <= layout.spawn.y + SUPPORT_TOLERANCE_PX &&
      layout.spawn.x >= solid.x &&
      layout.spawn.x <= solid.x + solid.width,
  );

  if (!supported) {
    violations.push(
      violation(
        'spawn-safe',
        `Spawn ${layout.spawn.x},${layout.spawn.y} não tem sólido de apoio na sala "${spawnRoom.id}".`,
        [spawnRoom.id],
      ),
    );
  }

  const radiusSq = SPAWN_SAFE_RADIUS_PX * SPAWN_SAFE_RADIUS_PX;
  for (const enemy of layout.enemySpawns) {
    if (distanceSq(layout.spawn, enemy) < radiusSq) {
      violations.push(
        violation(
          'spawn-safe',
          `Inimigo de "${enemy.roomId}" a menos de ${SPAWN_SAFE_RADIUS_PX} px do spawn (${enemy.x},${enemy.y}).`,
          [enemy.roomId],
        ),
      );
    }
  }

  return violations;
}

function supportSolidFor(
  room: SectorRoom,
  enemy: SectorEnemySpawn,
): SectorRoom['solids'][number] | undefined {
  const candidates = room.solids.filter(
    (solid) =>
      solidTileKind(solid) !== 'fragile' &&
      solid.halfCover !== true &&
      solid.y >= enemy.y - TILE / 2 &&
      solid.y <= enemy.y + SUPPORT_TOLERANCE_PX &&
      enemy.x >= solid.x &&
      enemy.x <= solid.x + solid.width,
  );
  // O sólido exato do topo (ex.: segmento de piso/metal) vence barricadas,
  // paredes e outros apoios vizinhos aceitáveis pela tolerância.
  return candidates.find((solid) => solid.y === enemy.y) ?? candidates[0];
}

export function checkPatrolsContained(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const enemy of layout.enemySpawns) {
    const room = roomById(layout, enemy.roomId);
    if (!room) {
      violations.push(
        violation('membership', `Inimigo referencia sala inexistente "${enemy.roomId}".`),
      );
      continue;
    }

    if (!pointInsideRect(enemy, room.bounds)) {
      violations.push(
        violation('membership', `Inimigo de "${room.id}" fora dos bounds da sala.`, [room.id]),
      );
    }

    if (enemy.patrolMinX > enemy.patrolMaxX) {
      violations.push(
        violation(
          'patrol-containment',
          `Inimigo de "${room.id}": patrolMinX ${enemy.patrolMinX} > patrolMaxX ${enemy.patrolMaxX}.`,
          [room.id],
        ),
      );
      continue;
    }

    if (enemy.x < enemy.patrolMinX || enemy.x > enemy.patrolMaxX) {
      violations.push(
        violation(
          'patrol-containment',
          `Inimigo de "${room.id}": x ${enemy.x} fora da patrulha [${enemy.patrolMinX}, ${enemy.patrolMaxX}].`,
          [room.id],
        ),
      );
    }

    const support = supportSolidFor(room, enemy);
    if (!support) {
      violations.push(
        violation(
          'patrol-containment',
          `Inimigo de "${room.id}" em ${enemy.x},${enemy.y} sem sólido de apoio único.`,
          [room.id],
        ),
      );
      continue;
    }

    if (enemy.patrolMinX < support.x || enemy.patrolMaxX > support.x + support.width) {
      violations.push(
        violation(
          'patrol-containment',
          `Patrulha [${enemy.patrolMinX}, ${enemy.patrolMaxX}] de "${room.id}" sai do sólido [${support.x}, ${support.x + support.width}].`,
          [room.id],
        ),
      );
    }
  }

  return violations;
}

export interface RoomSurfaceAnalysis {
  readonly surfaces: readonly Surface[];
  /** Superfícies alcançáveis a partir do piso da sala sem grapple. */
  readonly reachable: ReadonlySet<Surface>;
}

function surfacesConnect(from: Surface, to: Surface): boolean {
  const fromRight = from.x + from.width;
  const toRight = to.x + to.width;
  const gap = Math.max(0, Math.max(from.x, to.x) - Math.min(fromRight, toRight));
  const rise = from.y - to.y;

  return gap <= SAFE_GAP_PX && rise <= SAFE_STEP_PX;
}

/**
 * P4-B/P4.9: calcula as superfícies caminháveis da sala e o fecho alcançável
 * a partir do piso com o mesmo grafo usado pela validação de navegabilidade.
 * Compartilhado com o `sectorBuilder` para posicionar containers somente em
 * apoios alcançáveis (piso, mezaninos e pontes).
 */
export function analyzeRoomSurfaces(room: SectorRoom): RoomSurfaceAnalysis {
  const surfaces = collectSurfaces(room.solids, room.bounds, {
    minWidthPx: TILE,
    maxHeightPx: TILE,
  });

  if (surfaces.length === 0) {
    return { surfaces, reachable: new Set<Surface>() };
  }

  const floor = [...surfaces].sort((a, b) => b.y - a.y)[0];
  if (!floor) {
    return { surfaces, reachable: new Set<Surface>() };
  }

  const reachable = new Set<Surface>([floor]);
  const queue: Surface[] = [floor];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (!current) {
      continue;
    }

    for (const candidate of surfaces) {
      if (reachable.has(candidate)) {
        continue;
      }

      if (
        surfacesConnect(current, candidate) ||
        surfacesConnect(candidate, current)
      ) {
        reachable.add(candidate);
        queue.push(candidate);
      }
    }
  }

  return { surfaces, reachable };
}

export function checkNavigability(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const room of layout.rooms) {
    const analysis = analyzeRoomSurfaces(room);
    const { surfaces, reachable } = analysis;

    if (surfaces.length === 0) {
      violations.push(
        violation('navigability', `Sala "${room.id}" sem superfície caminhável.`, [room.id]),
      );
      continue;
    }

    const floorTop = room.bounds.y + room.bounds.height - TILE;

    room.doorways.forEach((doorway, index) => {
      const facing = doorFacing(room, doorway);
      if (!facing) {
        return;
      }

      const bottom = doorway.y + doorway.height;
      if (Math.abs(bottom - floorTop) <= DOOR_FLOOR_TOLERANCE_PX) {
        return;
      }

      const landing = surfaces.find(
        (surface) =>
          surface.y === bottom &&
          surface.x <= doorway.x + doorway.width + TILE &&
          surface.x + surface.width >= doorway.x - TILE,
      );

      if (!landing || !reachable.has(landing)) {
        violations.push(
          violation(
            'navigability',
            `Sala "${room.id}": porta ${index} em nível ${(floorTop - bottom) / TILE} tile(s) sem patamar alcançável (sem grapple obrigatório).`,
            [room.id],
          ),
        );
      }
    });
  }

  return violations;
}

export function checkExtractionBranches(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const graph = buildRoomGraph(layout);
  const spawn = spawnRoomOf(layout);

  if (layout.extractionPoints.length < 2) {
    violations.push(
      violation(
        'extraction-branches',
        `Esperava ao menos 2 pontos de extração, encontrei ${layout.extractionPoints.length}.`,
      ),
    );
    return violations;
  }

  const roomIds = layout.extractionPoints.map((point) => point.roomId);
  if (new Set(roomIds).size !== roomIds.length) {
    violations.push(
      violation('extraction-branches', 'Os pontos de extração precisam estar em salas distintas.'),
    );
  }

  const distances = spawn ? mainDistances(graph, spawn.id) : new Map<string, number>();

  for (const point of layout.extractionPoints) {
    const room = roomById(layout, point.roomId);
    if (!room) {
      violations.push(
        violation('membership', `Extração "${point.id}" referencia sala inexistente "${point.roomId}".`),
      );
      continue;
    }

    if (room.kind !== 'extraction') {
      violations.push(
        violation(
          'extraction-branches',
          `Extração "${point.id}" está na sala "${room.id}" (kind ${room.kind}), não numa câmara de extração.`,
          [room.id],
        ),
      );
    }

    if (!pointInsideRect(point, room.bounds)) {
      violations.push(
        violation('membership', `Extração "${point.id}" fora dos bounds da sala "${room.id}".`, [room.id]),
      );
    }

    if ((distances.get(room.id) ?? -1) < 3) {
      violations.push(
        violation(
          'extraction-branches',
          `Extração "${point.id}" tem distância de grafo ${distances.get(room.id) ?? -1}; mínimo 3.`,
          [room.id],
        ),
      );
    }
  }

  const first = roomIds[0];
  const others = roomIds.slice(1);
  if (first) {
    const fromFirst = mainDistances(graph, first);
    for (const otherId of others) {
      const distance = fromFirst.get(otherId) ?? -1;
      if (distance >= 0 && distance < 3) {
        violations.push(
          violation(
            'extraction-branches',
            `Extração "${first}" e "${otherId}" a distância ${distance}; mínimo 3 entre si.`,
            [first, otherId],
          ),
        );
      }
    }
  }

  return violations;
}

export function checkVaultOptional(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const graph = buildRoomGraph(layout);
  const spawn = spawnRoomOf(layout);
  const vault = roomById(layout, layout.vaultRoomId);

  if (!vault || vault.kind !== 'vault') {
    return [
      violation('vault-optional', `vaultRoomId "${layout.vaultRoomId}" inválido ou não é um cofre.`),
    ];
  }

  if (!spawn) {
    return [violation('vault-optional', 'Setor sem spawn para avaliar o ramo do cofre.')];
  }

  const withoutVault = new Map<string, string[]>();
  for (const [id, neighbors] of graph.main) {
    if (id === vault.id) {
      continue;
    }
    withoutVault.set(
      id,
      neighbors.filter((neighbor) => neighbor !== vault.id),
    );
  }

  const distances = bfsDistances(withoutVault, spawn.id);

  for (const extraction of extractRooms(layout)) {
    if ((distances.get(extraction.id) ?? -1) < 0) {
      violations.push(
        violation(
          'vault-optional',
          `Remover o cofre "${vault.id}" desconecta a extração "${extraction.id}" — o cofre não pode ficar no caminho obrigatório.`,
          [vault.id, extraction.id],
        ),
      );
    }
  }

  return violations;
}

/**
 * v0.4/D5: a porta do cofre é um campo dedicado do layout (não um tile em
 * `solids`). Enquanto fechada ela sela a entrada da sala do cofre; a chave é
 * garantida em outro ramo, então o cofre PODE ficar atrás dela. Exigimos que a
 * AABB coincida com uma porta real da sala e esteja dentro dos bounds.
 */
export function checkVaultDoor(layout: SectorLayout): ValidationViolation[] {
  const door = layout.vaultDoor;
  if (!door) {
    return [violation('vault-door', 'Setor v0.4 sem porta do cofre (vaultDoor).')];
  }

  const violations: ValidationViolation[] = [];
  const vault = roomById(layout, layout.vaultRoomId);
  if (!vault || vault.kind !== 'vault' || door.roomId !== vault.id) {
    violations.push(
      violation(
        'vault-door',
        `Porta "${door.id}" não sela a sala do cofre "${layout.vaultRoomId}".`,
        [layout.vaultRoomId],
      ),
    );
  }

  if (
    !isTileAligned(door.x) ||
    !isTileAligned(door.y) ||
    !isTileAligned(door.width) ||
    !isTileAligned(door.height) ||
    door.width <= 0 ||
    door.height <= 0
  ) {
    violations.push(
      violation('vault-door', `Porta "${door.id}" fora do grid de ${TILE} px.`),
    );
  }

  if (vault && !rectInside(door, vault.bounds, 0)) {
    violations.push(
      violation('vault-door', `Porta "${door.id}" fora dos bounds da sala "${vault.id}".`, [
        vault.id,
      ]),
    );
  }

  if (
    vault &&
    !vault.doorways.some(
      (doorway) =>
        doorway.x === door.x &&
        doorway.y === door.y &&
        doorway.width === door.width &&
        doorway.height === door.height,
    )
  ) {
    violations.push(
      violation(
        'vault-door',
        `Porta "${door.id}" não coincide com nenhuma entrada da sala "${vault.id}".`,
        [vault.id],
      ),
    );
  }

  return violations;
}

/**
 * v0.4/D4–D5: garantias do conteúdo. Frágeis só em ramos opcionais e em
 * quantidade limitada; o keycard fica numa tabela própria, fora do cofre e a
 * pelo menos `KEYCARD_MIN_GRAPH_DISTANCE` arestas dele no grafo de salas.
 */
export function checkV04Guarantees(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const graph = buildRoomGraph(layout);
  const vault = roomById(layout, layout.vaultRoomId);

  const fragile = layout.solids.filter((solid) => solidTileKind(solid) === 'fragile');
  if (fragile.length < MIN_FRAGILE_WALLS || fragile.length > MAX_FRAGILE_WALLS) {
    violations.push(
      violation(
        'v04-guarantee',
        `${fragile.length} paredes frágeis fora da faixa ${MIN_FRAGILE_WALLS}..${MAX_FRAGILE_WALLS}.`,
      ),
    );
  }

  const fragileRoomsChecked = new Set<string>();
  for (const solid of fragile) {
    // Correspondência geométrica: um `JSON.parse(JSON.stringify(layout))`
    // clona `solids` e `room.solids` em objetos distintos, então identidade
    // não sobrevive ao clone (teste de determinismo/deep-equal).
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
    if (!room || !isOptionalMainRoom(layout, graph, room.id)) {
      violations.push(
        violation(
          'v04-guarantee',
          `Parede frágil em ${solid.x},${solid.y} não está num ramo opcional.`,
          room ? [room.id] : undefined,
        ),
      );
      continue;
    }

    // P6.2/WP2 (item 6): recompensa tangível atrás de toda parede frágil.
    if (fragileRoomsChecked.has(room.id)) {
      continue;
    }
    fragileRoomsChecked.add(room.id);
    const hasRewardContainer = layout.containers.some(
      (container) =>
        container.roomId === room.id &&
        (container.profileId === 'military' ||
          container.profileId === 'tech' ||
          container.profileId === 'medical'),
    );
    const shortcutSaving = fragileShortcutSaving(layout, graph, room.id);
    if (!hasRewardContainer && shortcutSaving < 2) {
      violations.push(
        violation(
          'v04-guarantee',
          `Sala "${room.id}" selada por parede frágil sem recompensa tangível (container military/tech/medical ou atalho >= 2 arestas).`,
          [room.id],
        ),
      );
    }
  }

  const keycards = layout.containers.filter((container) => container.tableId === 'keycard_crate');
  if (keycards.length !== 1) {
    violations.push(
      violation(
        'v04-guarantee',
        `Esperava exatamente 1 container 'keycard_crate', encontrei ${keycards.length}.`,
      ),
    );
    return violations;
  }

  const keycard = keycards[0];
  if (!keycard) {
    return violations;
  }

  if (!vault || keycard.roomId === vault.id) {
    violations.push(
      violation('v04-guarantee', `Container do keycard está dentro do cofre "${keycard.roomId}".`, [
        keycard.roomId,
      ]),
    );
  }

  const distance = vault ? mainDistances(graph, vault.id).get(keycard.roomId) ?? -1 : -1;
  if (distance < KEYCARD_MIN_GRAPH_DISTANCE) {
    violations.push(
      violation(
        'v04-guarantee',
        `Container do keycard em "${keycard.roomId}" está a ${distance} aresta(s) do cofre; mínimo ${KEYCARD_MIN_GRAPH_DISTANCE}.`,
        [keycard.roomId],
      ),
    );
  }

  // Sem soft-lock: o keycard precisa continuar alcançável sem explodir as
  // paredes frágeis (que ficam apenas em ramos opcionais).
  const fragileRoomIds = new Set(
    layout.rooms
      .filter((room) => room.solids.some((solid) => solidTileKind(solid) === 'fragile'))
      .map((room) => room.id),
  );
  const withoutFragileRooms = new Map<string, string[]>();
  for (const [id, neighbors] of graph.main) {
    if (fragileRoomIds.has(id)) {
      continue;
    }
    withoutFragileRooms.set(
      id,
      neighbors.filter((neighbor) => !fragileRoomIds.has(neighbor)),
    );
  }
  const fragileSafeDistances = bfsDistances(withoutFragileRooms, graph.spawnRoomId);
  if ((fragileSafeDistances.get(keycard.roomId) ?? -1) < 0) {
    violations.push(
      violation(
        'v04-guarantee',
        `Container do keycard em "${keycard.roomId}" só é alcançável atravessando ramo com parede frágil.`,
        [keycard.roomId],
      ),
    );
  }

  return violations;
}

/**
 * P6.2/WP2: quanto o atalho pela sala frágil economiza (em arestas do grafo
 * principal) versus o caminho sem ela. Retorna >= 2 quando o atalho é real.
 */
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
  for (const [id, dist] of base) {
    if (id === roomId || id === graph.spawnRoomId) {
      continue;
    }
    const alt = without.get(id) ?? -1;
    if (alt >= 0 && dist >= 0) {
      best = Math.max(best, alt - dist);
    }
  }
  return best;
}

function doorwayAt(
  room: SectorRoom,
  side: DoorSide,
  levelTiles: number,
): SectorRoom['doorways'][number] | undefined {
  return room.doorways.find(
    (doorway) =>
      doorway.side === side &&
      (doorway.levelTiles ?? 0) === levelTiles,
  );
}

function directionOfDoor(room: SectorRoom, doorway: SectorRoom['doorways'][number]): DoorSide | null {
  return doorway.side ?? doorFacing(room, doorway);
}

function mainAdjacencyFromConnections(layout: SectorLayout): Map<string, string[]> {
  const mainIds = new Set(
    layout.rooms.filter((room) => !isStitchRoom(room)).map((room) => room.id),
  );
  const adjacency = new Map<string, string[]>();
  for (const id of mainIds) {
    adjacency.set(id, []);
  }
  for (const connection of layout.connections ?? []) {
    if (!mainIds.has(connection.fromRoomId) || !mainIds.has(connection.toRoomId)) {
      continue;
    }
    const from = adjacency.get(connection.fromRoomId);
    const to = adjacency.get(connection.toRoomId);
    if (from && !from.includes(connection.toRoomId)) {
      from.push(connection.toRoomId);
    }
    if (to && !to.includes(connection.fromRoomId)) {
      to.push(connection.fromRoomId);
    }
  }
  for (const list of adjacency.values()) {
    list.sort();
  }
  return adjacency;
}

function reachableWithoutConnection(
  layout: SectorLayout,
  removedId: string,
  from: string,
  to: string,
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const room of layout.rooms) {
    if (isStitchRoom(room)) {
      continue;
    }
    adjacency.set(room.id, []);
  }
  for (const connection of layout.connections ?? []) {
    if (connection.id === removedId) {
      continue;
    }
    if (!adjacency.has(connection.fromRoomId) || !adjacency.has(connection.toRoomId)) {
      continue;
    }
    adjacency.get(connection.fromRoomId)?.push(connection.toRoomId);
    adjacency.get(connection.toRoomId)?.push(connection.fromRoomId);
  }
  const distances = bfsDistances(adjacency, from);
  return (distances.get(to) ?? -1) >= 0;
}

/**
 * P4-B: metadados de conexões, ciclos e entradas de extração precisam refletir
 * a geometria real (portas pareadas). A checagem também exige >= 2 ciclos
 * reais no grafo principal, a garantia central do novo level design.
 */
export function checkConnections(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];
  const mainIds = new Set(layout.rooms.filter((room) => !isStitchRoom(room)).map((room) => room.id));
  const roomsById = new Map(layout.rooms.map((room) => [room.id, room] as const));
  const main = mainAdjacencyFromConnections(layout);
  const connections = layout.connections ?? [];
  const actualGraph = buildRoomGraph(layout);

  if (connections.length === 0) {
    if (mainIds.size > 0) {
      violations.push(violation('connections', 'Setor sem metadados de conexões (P4-B).'));
    }
    return violations;
  }

  const ids = new Set<string>();
  for (const connection of connections) {
    if (ids.has(connection.id)) {
      violations.push(violation('connections', `Conexão duplicada "${connection.id}".`));
    }
    ids.add(connection.id);

    const from = roomsById.get(connection.fromRoomId);
    const to = roomsById.get(connection.toRoomId);
    if (!from || !to) {
      violations.push(
        violation('connections', `Conexão "${connection.id}" referencia sala inexistente.`),
      );
      continue;
    }
    if (isStitchRoom(from) || isStitchRoom(to)) {
      violations.push(
        violation('connections', `Conexão "${connection.id}" liga sala de costura como ponta.`),
      );
    }
    if (
      !main.get(connection.fromRoomId)?.includes(connection.toRoomId) ||
      !main.get(connection.toRoomId)?.includes(connection.fromRoomId)
    ) {
      violations.push(
        violation('connections', `Conexão "${connection.id}" não é adjacência principal.`),
      );
    }
    if (!doorwayAt(from, connection.fromSide, connection.fromLevelTiles)) {
      violations.push(
        violation(
          'connections',
          `Conexão "${connection.id}": porta ${connection.fromSide} nível ${connection.fromLevelTiles} ausente em "${from.id}".`,
          [from.id],
        ),
      );
    }
    if (!doorwayAt(to, connection.toSide, connection.toLevelTiles)) {
      violations.push(
        violation(
          'connections',
          `Conexão "${connection.id}": porta ${connection.toSide} nível ${connection.toLevelTiles} ausente em "${to.id}".`,
          [to.id],
        ),
      );
    }
    if (connection.stitchRoomId !== null) {
      const stitch = roomsById.get(connection.stitchRoomId);
      if (!stitch || !isStitchRoom(stitch)) {
        violations.push(
          violation('connections', `Conexão "${connection.id}" aponta costura inexistente.`),
        );
      }
    }
    const expectedCycle = reachableWithoutConnection(
      layout,
      connection.id,
      connection.fromRoomId,
      connection.toRoomId,
    );
    if (expectedCycle !== connection.cycle) {
      violations.push(
        violation('connections', `Conexão "${connection.id}" com flag de ciclo incorreta.`),
      );
    }
  }

  // O metadado precisa cobrir todo par de salas principais realmente ligado
  // por portas (inclusive através de costuras), sem sobras inventadas.
  for (const room of layout.rooms.filter((entry) => !isStitchRoom(entry))) {
    const actual = [...(actualGraph.main.get(room.id) ?? [])].sort();
    const declared = [...(main.get(room.id) ?? [])].sort();
    if (actual.join('|') !== declared.join('|')) {
      violations.push(
        violation(
          'connections',
          `Adjacência real de "${room.id}" (${actual.join(',')}) difere dos metadados (${declared.join(',')}).`,
          [room.id],
        ),
      );
    }
  }

  const cycleCount = Math.max(0, connections.length - mainIds.size + 1);
  if (cycleCount < 2) {
    violations.push(
      violation('connections', `Setor com ${cycleCount} ciclo(s); P4-B exige pelo menos 2.`),
    );
  }
  if (!layout.cycles) {
    violations.push(violation('connections', 'Setor sem resumo de ciclos (P4-B).'));
  } else {
    if (layout.cycles.count !== cycleCount) {
      violations.push(
        violation(
          'connections',
          `Resumo de ciclos ${layout.cycles.count} difere do posto calculado ${cycleCount}.`,
        ),
      );
    }
    const cycleIds = connections.filter((connection) => connection.cycle).map((connection) => connection.id);
    const declared = [...layout.cycles.connectionIds].sort();
    if (cycleIds.sort().join('|') !== declared.join('|')) {
      violations.push(violation('connections', 'Lista de arestas de ciclo inconsistente.'));
    }
  }

  for (const room of layout.rooms.filter((entry) => !isStitchRoom(entry))) {
    const expected = main.get(room.id) ?? [];
    const actual = [...(room.adjacentRoomIds ?? [])].sort();
    if (expected.join('|') !== actual.join('|')) {
      violations.push(
        violation('connections', `Sala "${room.id}" com adjacência inconsistente.`, [room.id]),
      );
    }
    const expectedConnectionIds = connections
      .filter(
        (connection) => connection.fromRoomId === room.id || connection.toRoomId === room.id,
      )
      .map((connection) => connection.id)
      .sort();
    const actualConnectionIds = [...(room.connectionIds ?? [])].sort();
    if (expectedConnectionIds.join('|') !== actualConnectionIds.join('|')) {
      violations.push(
        violation('connections', `Sala "${room.id}" com ids de conexão inconsistentes.`, [room.id]),
      );
    }
  }

  for (const point of layout.extractionPoints) {
    const room = roomsById.get(point.roomId);
    if (!room) {
      continue;
    }
    if (!point.topology || !point.entryDirections || point.entryDirections.length === 0) {
      violations.push(
        violation(
          'extraction-metadata',
          `Extração "${point.id}" sem topologia/direções de entrada.`,
          [point.roomId],
        ),
      );
      continue;
    }
    const actualDirections = new Set<DoorSide>();
    for (const doorway of room.doorways) {
      const direction = directionOfDoor(room, doorway);
      if (direction) {
        actualDirections.add(direction);
      }
    }
    const declaredDirections = new Set(point.entryDirections);
    if (
      actualDirections.size !== declaredDirections.size ||
      [...actualDirections].some((direction) => !declaredDirections.has(direction))
    ) {
      violations.push(
        violation(
          'extraction-metadata',
          `Extração "${point.id}" declara direções ${[...declaredDirections].join(',')} mas a sala tem ${[...actualDirections].join(',')}.`,
          [room.id],
        ),
      );
    }
    if (point.topology === 'open_passage') {
      if (!declaredDirections.has('left') || !declaredDirections.has('right')) {
        violations.push(
          violation('extraction-metadata', `Extração aberta "${point.id}" sem entradas laterais duplas.`, [room.id]),
        );
      }
    } else if (point.topology === 'well') {
      if (!declaredDirections.has('top') || (!declaredDirections.has('left') && !declaredDirections.has('right'))) {
        violations.push(
          violation('extraction-metadata', `Poço de extração "${point.id}" sem acesso superior/lateral.`, [room.id]),
        );
      }
    } else if (point.topology === 'sublevel') {
      if (
        !declaredDirections.has('bottom') ||
        (!declaredDirections.has('left') && !declaredDirections.has('right'))
      ) {
        violations.push(
          violation('extraction-metadata', `Subnível de extração "${point.id}" sem acesso inferior/lateral.`, [room.id]),
        );
      }
    }
  }

  return violations;
}

function enemyBoundsFor(kind: RoomKind): { min: number; max: number } {
  return ENEMY_BOUNDS[kind];
}

export function checkPopulation(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  if (layout.enemySpawns.length < MIN_ENEMIES || layout.enemySpawns.length > MAX_ENEMIES) {
    violations.push(
      violation(
        'population',
        `${layout.enemySpawns.length} inimigos fora da faixa ${MIN_ENEMIES}..${MAX_ENEMIES}.`,
      ),
    );
  }

  if (layout.containers.length < MIN_CONTAINERS || layout.containers.length > MAX_CONTAINERS) {
    violations.push(
      violation(
        'container-content',
        `${layout.containers.length} containers fora da faixa ${MIN_CONTAINERS}..${MAX_CONTAINERS}.`,
      ),
    );
  }

  const perRoom = new Map<string, number>();
  for (const enemy of layout.enemySpawns) {
    perRoom.set(enemy.roomId, (perRoom.get(enemy.roomId) ?? 0) + 1);
  }

  for (const room of layout.rooms) {
    if (isStitchRoom(room)) {
      continue;
    }

    const count = perRoom.get(room.id) ?? 0;
    const bounds = enemyBoundsFor(room.kind);
    if (count < bounds.min || count > bounds.max) {
      violations.push(
        violation(
          'population',
          `Sala "${room.id}" (${room.kind}) tem ${count} inimigos; faixa ${bounds.min}..${bounds.max}.`,
          [room.id],
        ),
      );
    }
  }

  const biome = biomeOf(layout);
  const allowedArchetypes = new Set<string>(populationProfileForBiome(biome).archetypes);
  for (const enemy of layout.enemySpawns) {
    if (!allowedArchetypes.has(enemy.archetypeId)) {
      violations.push(
        violation(
          'population',
          `Inimigo de "${enemy.roomId}" com arquétipo inválido ("${enemy.archetypeId}") para o bioma "${biome}".`,
          [enemy.roomId],
        ),
      );
    }
  }

  checkContainerContent(layout, violations);
  return violations;
}

function rectsIntersect(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  const overlap = overlapAmount(a, b);
  return overlap.x > 0 && overlap.y > 0;
}

function containerRect(container: { x: number; y: number }): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  return { x: container.x, y: container.y, width: TILE, height: TILE };
}

function containerOnReachableSurface(
  analysis: RoomSurfaceAnalysis,
  container: { x: number; y: number },
): boolean {
  for (const surface of analysis.reachable) {
    if (
      surface.y === container.y + TILE &&
      container.x >= surface.x &&
      container.x + TILE <= surface.x + surface.width
    ) {
      return true;
    }
  }
  return false;
}

function checkContainerContent(layout: SectorLayout, violations: ValidationViolation[]): void {
  const vaultCrates = layout.containers.filter((container) => container.tableId === 'vault_crate');

  if (vaultCrates.length !== 1) {
    violations.push(
      violation('container-content', `Esperava exatamente 1 vault_crate, encontrei ${vaultCrates.length}.`),
    );
  } else {
    const crate = vaultCrates[0];
    if (crate && crate.roomId !== layout.vaultRoomId) {
      violations.push(
        violation(
          'container-content',
          `vault_crate "${crate.id}" está em "${crate.roomId}", não no cofre "${layout.vaultRoomId}".`,
          [crate.roomId],
        ),
      );
    }
    if (crate && crate.guaranteed !== 'loot_electronics') {
      violations.push(
        violation(
          'container-content',
          `vault_crate "${crate.id}" sem guaranteed 'loot_electronics'.`,
          [crate.roomId],
        ),
      );
    }
    if (crate && crate.profileId !== undefined) {
      violations.push(
        violation(
          'container-content',
          `vault_crate "${crate.id}" não pode carregar perfil temático.`,
          [crate.roomId],
        ),
      );
    }
  }

  const analysisCache = new Map<string, RoomSurfaceAnalysis>();

  for (const container of layout.containers) {
    const room = roomById(layout, container.roomId);
    if (!room) {
      violations.push(
        violation('membership', `Container "${container.id}" referencia sala inexistente "${container.roomId}".`),
      );
      continue;
    }

    const rect = containerRect(container);
    if (!rectInside(rect, room.bounds, 0)) {
      violations.push(
        violation('membership', `Container "${container.id}" fora dos bounds da sala "${room.id}".`, [room.id]),
      );
    }

    if (getLootTable(container.tableId) === null) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" usa tabela desconhecida "${container.tableId}".`,
          [room.id],
        ),
      );
    }

    if (container.tableId === 'vault_crate') {
      // Garantias do cofre são checadas acima; aqui só o contrato de metadados.
    } else if (container.tableId === 'keycard_crate') {
      if (container.title !== 'Caixa de Acesso') {
        violations.push(
          violation(
            'container-content',
            `Container de keycard "${container.id}" deve ter título 'Caixa de Acesso'.`,
            [room.id],
          ),
        );
      }
      if (container.profileId !== undefined) {
        violations.push(
          violation(
            'container-content',
            `Container de keycard "${container.id}" não pode carregar perfil temático.`,
            [room.id],
          ),
        );
      }
    } else {
      const profile = profileForLootTable(container.tableId);
      if (!profile) {
        violations.push(
          violation(
            'container-content',
            `Container "${container.id}" usa tabela "${container.tableId}" fora dos 4 perfis temáticos.`,
            [room.id],
          ),
        );
      } else {
        if (container.profileId !== profile.id) {
          violations.push(
            violation(
              'container-content',
              `Container "${container.id}" (${container.tableId}) com profileId "${container.profileId ?? 'ausente'}"; esperado "${profile.id}".`,
              [room.id],
            ),
          );
        }
        if (container.title !== profile.title) {
          violations.push(
            violation(
              'container-content',
              `Container "${container.id}" (${profile.id}) com título "${container.title}"; esperado "${profile.title}".`,
              [room.id],
            ),
          );
        }
        if (container.textureKey !== profile.textureKey) {
          violations.push(
            violation(
              'container-content',
              `Container "${container.id}" (${profile.id}) com textureKey "${container.textureKey ?? 'ausente'}"; esperado "${profile.textureKey}".`,
              [room.id],
            ),
          );
        }
        if (room.kind === 'vault' && profile.id === 'common') {
          violations.push(
            violation(
              'container-content',
              `Caixote comum "${container.id}" não pode estar dentro do cofre "${room.id}".`,
              [room.id],
            ),
          );
        }
      }
    }

    // WP4.9: todo container precisa estar apoiado sobre um piso/plataforma
    // real (48×48) e acessível sem grapple; paredes coberturas e frágeis não
    // contam como apoio.
    const support = room.solids.find(
      (solid) =>
        (solid.tile === 'floor' || solid.tile === 'metal') &&
        solidTileKind(solid) !== 'fragile' &&
        solid.halfCover !== true &&
        solid.height <= TILE &&
        solid.y === container.y + TILE &&
        container.x >= solid.x &&
        container.x + TILE <= solid.x + solid.width,
    );
    if (!support) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" sem apoio real de piso/plataforma em y=${container.y + TILE}.`,
          [room.id],
        ),
      );
    }

    if (room.solids.some((solid) => rectsIntersect(rect, solid))) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" sobrepõe um sólido da sala "${room.id}".`,
          [room.id],
        ),
      );
    }

    if (room.doorways.some((doorway) => rectsIntersect(rect, doorway))) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" sobrepõe uma porta da sala "${room.id}".`,
          [room.id],
        ),
      );
    }

    const extractionBlocked = layout.extractionPoints.some(
      (point) =>
        point.roomId === room.id &&
        rectsIntersect(rect, {
          x: point.x - TILE,
          y: point.y - 2 * TILE,
          width: 2 * TILE,
          height: 2 * TILE,
        }),
    );
    if (extractionBlocked) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" bloqueia a área da extração na sala "${room.id}".`,
          [room.id],
        ),
      );
    }

    let analysis = analysisCache.get(room.id);
    if (!analysis) {
      analysis = analyzeRoomSurfaces(room);
      analysisCache.set(room.id, analysis);
    }
    if (!containerOnReachableSurface(analysis, container)) {
      violations.push(
        violation(
          'container-content',
          `Container "${container.id}" está fora de superfície alcançável sem grapple na sala "${room.id}".`,
          [room.id],
        ),
      );
    }
  }

  // Containers nunca se sobrepõem entre si (mesmo em salas vizinhas).
  for (let index = 0; index < layout.containers.length; index += 1) {
    const first = layout.containers[index];
    if (!first) {
      continue;
    }
    const firstRect = containerRect(first);
    for (let other = index + 1; other < layout.containers.length; other += 1) {
      const second = layout.containers[other];
      if (!second) {
        continue;
      }
      if (rectsIntersect(firstRect, containerRect(second))) {
        violations.push(
          violation(
            'container-content',
            `Containers "${first.id}" e "${second.id}" se sobrepõem.`,
            [first.roomId, second.roomId],
          ),
        );
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Agregado                                                                   */
/* -------------------------------------------------------------------------- */

export function validateLayout(layout: SectorLayout): ValidationResult {
  const violations: ValidationViolation[] = [
    ...checkWorld(layout),
    ...checkRoomFeatures(layout),
    ...checkCoverOnPlatform(layout),
    ...checkRoomThemes(layout),
    ...checkRoomCount(layout),
    ...checkOverlap(layout),
    ...checkDoorwayAlignment(layout),
    ...checkOpenings(layout),
    ...checkShafts(layout),
    ...checkReachability(layout),
    ...checkSpawnSafe(layout),
    ...checkPatrolsContained(layout),
    ...checkNavigability(layout),
    ...checkExtractionBranches(layout),
    ...checkVaultOptional(layout),
    ...checkVaultDoor(layout),
    ...checkV04Guarantees(layout),
    ...checkPopulation(layout),
    ...checkConnections(layout),
  ];

  return { valid: violations.length === 0, violations };
}

/** Resumo legível (primeiras N violações) para logs de dev. */
export function formatViolations(result: ValidationResult, limit = 5): string {
  return result.violations
    .slice(0, limit)
    .map((item) => `[${item.code}] ${item.message}`)
    .join('\n');
}
