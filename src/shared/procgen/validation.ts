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
import { RAID_CONFIG } from '../raid';
import {
  solidTileKind,
  type RoomKind,
  type SectorEnemySpawn,
  type SectorLayout,
  type SectorRoom,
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
  | 'v04-guarantee';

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
      if (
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
  return room.solids.find(
    (solid) =>
      solid.y >= enemy.y - TILE / 2 &&
      solid.y <= enemy.y + SUPPORT_TOLERANCE_PX &&
      enemy.x >= solid.x &&
      enemy.x <= solid.x + solid.width,
  );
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

interface SurfaceEdge {
  readonly from: Surface;
  readonly to: Surface;
}

function surfacesConnect(from: Surface, to: Surface): boolean {
  const fromRight = from.x + from.width;
  const toRight = to.x + to.width;
  const gap = Math.max(0, Math.max(from.x, to.x) - Math.min(fromRight, toRight));
  const rise = from.y - to.y;

  return gap <= SAFE_GAP_PX && rise <= SAFE_STEP_PX;
}

export function checkNavigability(layout: SectorLayout): ValidationViolation[] {
  const violations: ValidationViolation[] = [];

  for (const room of layout.rooms) {
    const surfaces = collectSurfaces(room.solids, room.bounds, {
      minWidthPx: TILE,
      maxHeightPx: TILE,
    });

    if (surfaces.length === 0) {
      violations.push(
        violation('navigability', `Sala "${room.id}" sem superfície caminhável.`, [room.id]),
      );
      continue;
    }

    const floorTop = room.bounds.y + room.bounds.height - TILE;
    const floor = [...surfaces].sort((a, b) => b.y - a.y)[0];
    if (!floor) {
      continue;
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

        const edges: SurfaceEdge[] = [
          { from: current, to: candidate },
          { from: candidate, to: current },
        ];

        if (edges.some((edge) => surfacesConnect(edge.from, edge.to))) {
          reachable.add(candidate);
          queue.push(candidate);
        }
      }
    }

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

function checkContainerContent(layout: SectorLayout, violations: ValidationViolation[]): void {
  const vaultCrates = layout.containers.filter((container) => container.tableId === 'vault_crate');
  const rares = layout.containers.filter((container) => container.tableId === 'rare_crate');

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
  }

  if (rares.length !== 1) {
    violations.push(
      violation(
        'container-content',
        `Esperava exatamente 1 caixa rara fora do cofre, encontrei ${rares.length}.`,
      ),
    );
  } else {
    const rare = rares[0];
    if (rare && rare.roomId === layout.vaultRoomId) {
      violations.push(
        violation('container-content', `Caixa rara "${rare.id}" não pode estar dentro do cofre.`, [rare.roomId]),
      );
    }
  }

  for (const container of layout.containers) {
    const room = roomById(layout, container.roomId);
    if (!room) {
      violations.push(
        violation('membership', `Container "${container.id}" referencia sala inexistente "${container.roomId}".`),
      );
      continue;
    }

    if (!pointInsideRect(container, room.bounds)) {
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

    if (container.tableId === 'common_crate' && room.kind !== 'corridor' && room.kind !== 'hall') {
      violations.push(
        violation(
          'container-content',
          `Caixa comum "${container.id}" em sala "${room.id}" (${room.kind}); só corredor/salão.`,
          [room.id],
        ),
      );
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Agregado                                                                   */
/* -------------------------------------------------------------------------- */

export function validateLayout(layout: SectorLayout): ValidationResult {
  const violations: ValidationViolation[] = [
    ...checkWorld(layout),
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
