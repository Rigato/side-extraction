/**
 * WP4.10 — matemática pura da IA tática (sem Phaser, sem `Math.random`,
 * sem `Date.now`). Toda decisão de estado, navegação por salas/plataformas,
 * cobertura, cura, rádio e reforços vive aqui para ser testada em Node.
 *
 * Coordenadas em px, eixo Y crescendo para baixo. Ângulos em graus, 0° =
 * direita e positivo = horário (mesma convenção de `combat.ts`).
 */
import type { EnemyArchetypeId, FactionId, RectLike } from '../../shared/combat';
import type { Rng } from '../../shared/rng';
import type {
  DoorSide,
  RoomKind,
  SectorConnection,
  SectorDoorway,
  SectorLayout,
  SectorRoom,
  SectorRoomFeature,
} from '../../shared/sector';
import type { Facing, Vec2 } from '../../shared/state';

/* -------------------------------------------------------------------------- */
/* Estados e personalidades                                                    */
/* -------------------------------------------------------------------------- */

export type TacticalAiState =
  | 'roam'
  | 'patrol'
  | 'investigate'
  | 'engage'
  | 'reposition_flank'
  | 'retreat_cover'
  | 'heal'
  | 'dead';

export type LegacyAiState = 'patrol' | 'alert' | 'combat' | 'dead';

/** Mapeia o estado tático para o vocabulário legado do visual/HUD. */
export function tacticalToLegacyState(state: TacticalAiState): LegacyAiState {
  switch (state) {
    case 'investigate':
      return 'alert';
    case 'engage':
    case 'reposition_flank':
    case 'retreat_cover':
    case 'heal':
      return 'combat';
    case 'roam':
    case 'patrol':
      return 'patrol';
    case 'dead':
      return 'dead';
  }
}

export type TacticalPersonality =
  | 'scavenger'
  | 'corporate'
  | 'heavy'
  | 'researcher'
  | 'stalker'
  | 'brute'
  | 'boss';

export function personalityForArchetype(
  archetypeId: EnemyArchetypeId | string,
): TacticalPersonality {
  switch (archetypeId) {
    case 'scavenger':
      return 'scavenger';
    case 'corporate':
      return 'corporate';
    case 'heavy':
      return 'heavy';
    case 'researcher':
      return 'researcher';
    case 'mutant_stalker':
      return 'stalker';
    case 'mutant_brute':
      return 'brute';
    case 'boss_warden':
      return 'boss';
    default:
      return 'scavenger';
  }
}

export interface TacticalProfile {
  readonly personality: TacticalPersonality;
  /** Humanos (scavenger/corporate/heavy/researcher) podem curar 1× por vida. */
  readonly canHeal: boolean;
  readonly criticalHpRatio: number;
  readonly retreatHpRatio: number;
  readonly healRatio: number;
  readonly healDurationMs: number;
  readonly healSafeDistancePx: number;
  /** Dano (fração do maxHp) a partir do qual conta como "pesado". */
  readonly heavyDamageRatio: number;
  readonly retreatOnReload: boolean;
  readonly retreatOnDamage: boolean;
  readonly retreatDurationMs: number;
  /** Cooldown (ms) após iniciar um recuo antes de poder recuar de novo. */
  readonly retreatCooldownMs?: number;
  readonly prefersCover: boolean;
  readonly flanks: boolean;
  readonly flankCooldownMs: number;
  readonly flankDurationMs: number;
  readonly roamDwellMs: number;
  readonly roam: boolean;
  readonly guardVault: boolean;
  readonly radioEnabled: boolean;
  readonly radioOnInvestigate: boolean;
  readonly radioCooldownMs: number;
  readonly fleeToAllies: boolean;
  readonly stealthAmbush: boolean;
  readonly chaseAcrossRooms: boolean;
  readonly verticalTraversal: boolean;
  readonly threatenDistancePx: number;
}

/**
 * Tuning por arquétipo. Os números de combate (dano/rpm/rajada) continuam em
 * `ENEMY_ARCHETYPES`; aqui ficam só as decisões táticas.
 */
export const TACTICAL_PROFILES: Readonly<Record<TacticalPersonality, TacticalProfile>> = {
  scavenger: {
    personality: 'scavenger',
    canHeal: true,
    criticalHpRatio: 0.35,
    retreatHpRatio: 0.5,
    healRatio: 0.35,
    healDurationMs: 1200,
    healSafeDistancePx: 260,
    // Sucateiro é frágil: qualquer tiro já o faz recuar/esquivar.
    heavyDamageRatio: 0.15,
    retreatOnReload: false,
    retreatOnDamage: true,
    retreatDurationMs: 900,
    retreatCooldownMs: 4500,
    prefersCover: false,
    flanks: true,
    flankCooldownMs: 3200,
    flankDurationMs: 1400,
    roamDwellMs: 700,
    roam: true,
    guardVault: false,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: false,
    stealthAmbush: false,
    chaseAcrossRooms: false,
    verticalTraversal: true,
    threatenDistancePx: 220,
  },
  corporate: {
    personality: 'corporate',
    canHeal: true,
    criticalHpRatio: 0.3,
    retreatHpRatio: 0.4,
    healRatio: 0.3,
    healDurationMs: 1400,
    healSafeDistancePx: 300,
    heavyDamageRatio: 0.3,
    retreatOnReload: true,
    retreatOnDamage: false,
    retreatDurationMs: 1100,
    retreatCooldownMs: 3500,
    prefersCover: true,
    flanks: true,
    flankCooldownMs: 4500,
    flankDurationMs: 1500,
    roamDwellMs: 1000,
    roam: true,
    guardVault: true,
    radioEnabled: true,
    radioOnInvestigate: true,
    radioCooldownMs: 5000,
    fleeToAllies: false,
    stealthAmbush: false,
    chaseAcrossRooms: false,
    verticalTraversal: true,
    threatenDistancePx: 300,
  },
  heavy: {
    personality: 'heavy',
    canHeal: true,
    criticalHpRatio: 0.22,
    retreatHpRatio: 0.25,
    healRatio: 0.25,
    healDurationMs: 1600,
    healSafeDistancePx: 360,
    heavyDamageRatio: 0.45,
    retreatOnReload: false,
    retreatOnDamage: false,
    retreatDurationMs: 700,
    prefersCover: false,
    flanks: false,
    flankCooldownMs: 99_999,
    flankDurationMs: 1000,
    roamDwellMs: 1200,
    roam: false,
    guardVault: true,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: false,
    stealthAmbush: false,
    chaseAcrossRooms: false,
    verticalTraversal: false,
    threatenDistancePx: 320,
  },
  researcher: {
    personality: 'researcher',
    canHeal: true,
    criticalHpRatio: 0.45,
    retreatHpRatio: 0.7,
    healRatio: 0.4,
    healDurationMs: 1100,
    healSafeDistancePx: 320,
    heavyDamageRatio: 0.25,
    retreatOnReload: false,
    retreatOnDamage: true,
    retreatDurationMs: 1600,
    prefersCover: false,
    flanks: false,
    flankCooldownMs: 99_999,
    flankDurationMs: 1000,
    roamDwellMs: 800,
    roam: true,
    guardVault: false,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: true,
    stealthAmbush: false,
    chaseAcrossRooms: false,
    verticalTraversal: true,
    threatenDistancePx: 260,
  },
  stalker: {
    personality: 'stalker',
    canHeal: false,
    criticalHpRatio: 0,
    retreatHpRatio: 0,
    healRatio: 0,
    healDurationMs: 0,
    healSafeDistancePx: 0,
    heavyDamageRatio: 1,
    retreatOnReload: false,
    retreatOnDamage: false,
    retreatDurationMs: 500,
    prefersCover: false,
    flanks: true,
    flankCooldownMs: 2200,
    flankDurationMs: 1300,
    roamDwellMs: 600,
    roam: true,
    guardVault: false,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: false,
    stealthAmbush: true,
    chaseAcrossRooms: true,
    verticalTraversal: true,
    threatenDistancePx: 200,
  },
  brute: {
    personality: 'brute',
    canHeal: false,
    criticalHpRatio: 0,
    retreatHpRatio: 0,
    healRatio: 0,
    healDurationMs: 0,
    healSafeDistancePx: 0,
    heavyDamageRatio: 1,
    retreatOnReload: false,
    retreatOnDamage: false,
    retreatDurationMs: 500,
    prefersCover: false,
    flanks: false,
    flankCooldownMs: 99_999,
    flankDurationMs: 1000,
    roamDwellMs: 500,
    roam: true,
    guardVault: false,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: false,
    stealthAmbush: false,
    chaseAcrossRooms: true,
    verticalTraversal: true,
    threatenDistancePx: 260,
  },
  boss: {
    personality: 'boss',
    canHeal: false,
    criticalHpRatio: 0,
    retreatHpRatio: 0,
    healRatio: 0,
    healDurationMs: 0,
    healSafeDistancePx: 0,
    heavyDamageRatio: 1,
    retreatOnReload: false,
    retreatOnDamage: false,
    retreatDurationMs: 500,
    prefersCover: false,
    flanks: false,
    flankCooldownMs: 99_999,
    flankDurationMs: 1000,
    roamDwellMs: 1200,
    roam: false,
    guardVault: true,
    radioEnabled: false,
    radioOnInvestigate: false,
    radioCooldownMs: 0,
    fleeToAllies: false,
    stealthAmbush: false,
    chaseAcrossRooms: false,
    verticalTraversal: false,
    threatenDistancePx: 400,
  },
};

export function profileForArchetype(
  archetypeId: EnemyArchetypeId | string,
): TacticalProfile {
  return TACTICAL_PROFILES[personalityForArchetype(archetypeId)];
}

/* -------------------------------------------------------------------------- */
/* Helpers numéricos                                                           */
/* -------------------------------------------------------------------------- */

function finite(value: number | undefined, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(finite(value), 0, 1);
}

function pointFinite(point: Vec2 | null | undefined): point is Vec2 {
  return point != null && Number.isFinite(point.x) && Number.isFinite(point.y);
}

function distanceSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function normalizeAngleDeg(angleDeg: number): number {
  if (!Number.isFinite(angleDeg)) {
    return 0;
  }
  const wrapped = angleDeg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

function angleDeltaDeg(a: number, b: number): number {
  let delta = normalizeAngleDeg(a) - normalizeAngleDeg(b);
  if (delta > 180) {
    delta -= 360;
  }
  if (delta < -180) {
    delta += 360;
  }
  return delta;
}

/* -------------------------------------------------------------------------- */
/* Grafo de salas do setor                                                     */
/* -------------------------------------------------------------------------- */

export interface SectorNavRoom {
  readonly id: string;
  readonly kind: RoomKind;
  readonly bounds: SectorRoom['bounds'];
  readonly center: Vec2;
  readonly neighbors: readonly string[];
}

export interface SectorNavigation {
  readonly layout: SectorLayout;
  readonly rooms: readonly SectorNavRoom[];
  readonly roomById: ReadonlyMap<string, SectorNavRoom>;
  readonly vaultRoomId: string | null;
  readonly extractionRoomIds: readonly string[];
  readonly connections: readonly SectorConnection[];
}

/**
 * Índice imutável de navegação derivado do layout. O sistema constrói uma vez
 * por layout (cache por identidade) e reaproveita a cada frame.
 */
export function buildSectorNavigation(layout: SectorLayout): SectorNavigation {
  const roomIds = new Set<string>();
  for (const room of layout.rooms) {
    roomIds.add(room.id);
  }

  const connections = layout.connections ?? [];
  const neighborSets = new Map<string, Set<string>>();
  for (const room of layout.rooms) {
    neighborSets.set(room.id, new Set<string>());
  }

  const link = (a: string, b: string): void => {
    if (a === b || !roomIds.has(a) || !roomIds.has(b)) {
      return;
    }
    neighborSets.get(a)?.add(b);
    neighborSets.get(b)?.add(a);
  };

  for (const room of layout.rooms) {
    for (const adjacent of room.adjacentRoomIds ?? []) {
      link(room.id, adjacent);
    }
  }
  for (const connection of connections) {
    link(connection.fromRoomId, connection.toRoomId);
    if (connection.stitchRoomId) {
      link(connection.stitchRoomId, connection.fromRoomId);
      link(connection.stitchRoomId, connection.toRoomId);
    }
  }
  for (const point of layout.extractionPoints ?? []) {
    for (const adjacent of point.adjacentRoomIds ?? []) {
      link(point.roomId, adjacent);
    }
  }

  const rooms: SectorNavRoom[] = layout.rooms.map((room) => {
    const neighbors = Array.from(neighborSets.get(room.id) ?? []).sort();
    return {
      id: room.id,
      kind: room.kind,
      bounds: room.bounds,
      center: {
        x: room.bounds.x + room.bounds.width / 2,
        y: room.bounds.y + room.bounds.height / 2,
      },
      neighbors,
    };
  });

  const roomById = new Map<string, SectorNavRoom>();
  for (const room of rooms) {
    roomById.set(room.id, room);
  }

  return {
    layout,
    rooms,
    roomById,
    vaultRoomId:
      typeof layout.vaultRoomId === 'string' && roomIds.has(layout.vaultRoomId)
        ? layout.vaultRoomId
        : null,
    extractionRoomIds: (layout.extractionPoints ?? []).map((point) => point.roomId),
    connections,
  };
}

/** Sala que contém o ponto (borda inclusiva; empate pela menor área/id). */
export function roomIdAtPoint(
  nav: SectorNavigation | null,
  point: Vec2,
): string | null {
  if (!nav || !pointFinite(point)) {
    return null;
  }

  let best: SectorRoom | null = null;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const room of nav.layout.rooms) {
    const b = room.bounds;
    if (
      point.x < b.x ||
      point.x > b.x + b.width ||
      point.y < b.y ||
      point.y > b.y + b.height
    ) {
      continue;
    }
    const area = b.width * b.height;
    if (
      best === null ||
      area < bestArea ||
      (area === bestArea && room.id < best.id)
    ) {
      best = room;
      bestArea = area;
    }
  }

  return best?.id ?? null;
}

export function sectorRoomById(
  nav: SectorNavigation,
  roomId: string | null,
): SectorRoom | null {
  if (!roomId) {
    return null;
  }
  return nav.layout.rooms.find((room) => room.id === roomId) ?? null;
}

/**
 * Escolhe a próxima sala do roaming a partir de um nó do grafo.
 * Evita vai-e-vem curto: exclui as salas recentes quando há alternativa.
 */
export function pickRoamRoom(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  rng: Rng,
  options: {
    readonly recentRoomIds?: readonly string[];
    readonly avoidVault?: boolean;
    readonly avoidRoomIds?: readonly string[];
  } = {},
): string | null {
  if (!nav || !fromRoomId) {
    return null;
  }
  const current = nav.roomById.get(fromRoomId);
  if (!current || current.neighbors.length === 0) {
    return null;
  }

  const avoid = new Set(options.avoidRoomIds ?? []);
  const avoidVault = options.avoidVault !== false;
  const base = current.neighbors.filter((id) => {
    if (avoid.has(id)) {
      return false;
    }
    if (avoidVault && nav.vaultRoomId !== null && id === nav.vaultRoomId) {
      return false;
    }
    return true;
  });
  if (base.length === 0) {
    return null;
  }

  const recent = new Set(options.recentRoomIds ?? []);
  const fresh = base.filter((id) => !recent.has(id));
  const pool = fresh.length > 0 ? fresh : base;
  const sorted = [...pool].sort();
  const roll = clamp01(rng());
  const index = Math.min(sorted.length - 1, Math.floor(roll * sorted.length));
  return sorted[index] ?? null;
}

/**
 * Sala vizinha que mais se aproxima de um ponto-alvo (perseguição do brute,
 * investigação em outra sala). Determinístico por distância e id.
 */
export function pickChaseRoom(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  targetPoint: Vec2 | null,
  options: {
    readonly recentRoomIds?: readonly string[];
    readonly avoidVault?: boolean;
  } = {},
): string | null {
  if (!nav || !fromRoomId || !pointFinite(targetPoint)) {
    return null;
  }
  const current = nav.roomById.get(fromRoomId);
  if (!current || current.neighbors.length === 0) {
    return null;
  }
  const base = current.neighbors.filter((id) => {
    if (options.avoidVault && nav.vaultRoomId !== null && id === nav.vaultRoomId) {
      return false;
    }
    return true;
  });
  if (base.length === 0) {
    return null;
  }
  const recent = new Set(options.recentRoomIds ?? []);
  const fresh = base.filter((id) => !recent.has(id));
  const pool = fresh.length > 0 ? fresh : base;

  let bestId: string | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const id of pool) {
    const room = nav.roomById.get(id);
    if (!room) {
      continue;
    }
    const d = distanceSq(
      room.center.x,
      room.center.y,
      targetPoint.x,
      targetPoint.y,
    );
    if (bestId === null || d < bestDist || (d === bestDist && id < bestId)) {
      bestId = id;
      bestDist = d;
    }
  }
  return bestId;
}

/**
 * Sala vizinha para fuga (pesquisador): prioriza salas com escolta corporativa
 * conhecida; senão, maximiza a distância do centro da sala à ameaça.
 */
export function pickFleeRoom(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  threat: Vec2 | null,
  options: {
    readonly recentRoomIds?: readonly string[];
    readonly preferRoomIds?: ReadonlySet<string>;
    readonly avoidVault?: boolean;
  } = {},
): string | null {
  if (!nav || !fromRoomId) {
    return null;
  }
  const current = nav.roomById.get(fromRoomId);
  if (!current || current.neighbors.length === 0) {
    return null;
  }
  const base = current.neighbors.filter((id) => {
    if (options.avoidVault && nav.vaultRoomId !== null && id === nav.vaultRoomId) {
      return false;
    }
    return true;
  });
  if (base.length === 0) {
    return null;
  }
  const recent = new Set(options.recentRoomIds ?? []);
  const fresh = base.filter((id) => !recent.has(id));
  const pool = fresh.length > 0 ? fresh : base;

  const hasThreat = pointFinite(threat);
  let bestId: string | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const id of pool) {
    const room = nav.roomById.get(id);
    if (!room) {
      continue;
    }
    let score = 0;
    if (options.preferRoomIds?.has(id)) {
      score += 1_000_000;
    }
    if (hasThreat) {
      score += Math.sqrt(
        distanceSq(room.center.x, room.center.y, threat.x, threat.y),
      );
    }
    if (bestId === null || score > bestScore || (score === bestScore && id < bestId)) {
      bestId = id;
      bestScore = score;
    }
  }
  return bestId;
}

/** Rota mínima (BFS) entre duas salas; lista vazia se não houver caminho. */
export function findRoomRoute(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  toRoomId: string | null,
): string[] {
  if (!nav || !fromRoomId || !toRoomId) {
    return [];
  }
  if (fromRoomId === toRoomId) {
    return nav.roomById.has(fromRoomId) ? [fromRoomId] : [];
  }
  if (!nav.roomById.has(fromRoomId) || !nav.roomById.has(toRoomId)) {
    return [];
  }

  const cameFrom = new Map<string, string | null>();
  cameFrom.set(fromRoomId, null);
  const queue: string[] = [fromRoomId];
  let head = 0;
  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === undefined) {
      continue;
    }
    const room = nav.roomById.get(current);
    if (!room) {
      continue;
    }
    for (const neighbor of room.neighbors) {
      if (cameFrom.has(neighbor)) {
        continue;
      }
      cameFrom.set(neighbor, current);
      if (neighbor === toRoomId) {
        const route: string[] = [neighbor];
        let cursor: string | null = current;
        while (cursor !== null) {
          route.push(cursor);
          cursor = cameFrom.get(cursor) ?? null;
        }
        route.reverse();
        return route;
      }
      queue.push(neighbor);
    }
  }
  return [];
}

export function nextRoomToward(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  toRoomId: string | null,
): string | null {
  const route = findRoomRoute(nav, fromRoomId, toRoomId);
  return route.length >= 2 ? (route[1] ?? null) : null;
}

/**
 * Ponto de passagem (porta) da sala atual em direção à sala vizinha.
 *
 * O ponto é projetado `ROOM_TRANSITION_INSET_PX` (48 px) para DENTRO da sala
 * destino, usando o lado da porta/conexão (`right` avança +X, `left` -X,
 * `bottom` +Y, `top` -Y). Antes o alvo parava na fronteira/lado de `fromRoom`
 * (ex.: 456,192 entre r1 0..480 e r2 480..960) e o inimigo ficava preso na
 * soleira sem atualizar `runtime.roomId`; agora o mesmo exemplo retorna
 * (528,192), já dentro de r2. O resultado é sempre limitado a
 * `toRoom.bounds`; layouts sem porta/conexão tipada caem em `toRoom.center`.
 */
const ROOM_TRANSITION_INSET_PX = 48;
const ROOM_TRANSITION_TILE_PX = 48;

function oppositeDoorSide(side: DoorSide): DoorSide {
  switch (side) {
    case 'left':
      return 'right';
    case 'right':
      return 'left';
    case 'top':
      return 'bottom';
    case 'bottom':
      return 'top';
  }
}

function isStitchRoomId(roomId: string | null): boolean {
  return typeof roomId === 'string' && roomId.startsWith('stitch-');
}

function roomFloorTopY(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - ROOM_TRANSITION_TILE_PX;
}

function roomCenterPoint(room: SectorRoom): Vec2 {
  return {
    x: room.bounds.x + room.bounds.width / 2,
    y: room.bounds.y + room.bounds.height / 2,
  };
}

function doorwayFloorY(doorway: SectorDoorway): number {
  return doorway.y + doorway.height;
}

function expectedDoorFloorY(
  room: SectorRoom,
  side: DoorSide,
  levelTiles: number,
): number {
  const sideDoors = room.doorways.filter((doorway) => doorway.side === side);
  const exact = sideDoors.find(
    (doorway) => (doorway.levelTiles ?? 0) === levelTiles,
  );
  if (exact) {
    return doorwayFloorY(exact);
  }
  return (
    roomFloorTopY(room) -
    Math.max(0, finite(levelTiles)) * ROOM_TRANSITION_TILE_PX
  );
}

function chooseSideDoorway(
  room: SectorRoom,
  side: DoorSide,
  targetFloorY: number | null,
  fromPoint: Vec2,
): SectorDoorway | null {
  const doors = room.doorways.filter((doorway) => doorway.side === side);
  if (doors.length === 0) {
    return null;
  }
  let best: SectorDoorway | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let index = 0; index < doors.length; index += 1) {
    const doorway = doors[index];
    if (!doorway) {
      continue;
    }
    const cx = doorway.x + doorway.width / 2;
    const cy = doorway.y + doorway.height / 2;
    const score =
      targetFloorY !== null
        ? Math.abs(doorwayFloorY(doorway) - targetFloorY) +
          Math.hypot(cx - fromPoint.x, cy - fromPoint.y) * 0.001 +
          index * 1e-6
        : distanceSq(cx, cy, fromPoint.x, fromPoint.y);
    if (best === null || score < bestScore) {
      best = doorway;
      bestScore = score;
    }
  }
  return best;
}

function projectTransitionIntoRoom(
  toRoom: SectorRoom,
  exitSide: DoorSide,
  doorwayCenterX: number,
  floorY: number,
): Vec2 {
  const inset = ROOM_TRANSITION_INSET_PX;
  const bounds = toRoom.bounds;
  let x = doorwayCenterX;
  let y = floorY;
  if (exitSide === 'right') {
    x = bounds.x + inset;
  } else if (exitSide === 'left') {
    x = bounds.x + bounds.width - inset;
  } else if (exitSide === 'bottom') {
    y = bounds.y + inset;
  } else if (exitSide === 'top') {
    y = bounds.y + bounds.height - inset;
  }
  return {
    x: clamp(x, bounds.x, bounds.x + bounds.width),
    y: clamp(y, bounds.y, bounds.y + bounds.height),
  };
}

export function roomTransitionPoint(
  nav: SectorNavigation | null,
  fromRoomId: string | null,
  toRoomId: string | null,
  fromPoint: Vec2,
): Vec2 | null {
  if (!nav || !toRoomId) {
    return null;
  }
  const toRoom = sectorRoomById(nav, toRoomId);
  if (!toRoom) {
    return null;
  }
  const fromRoom = sectorRoomById(nav, fromRoomId);
  if (!fromRoom) {
    return roomCenterPoint(toRoom);
  }

  const connection = nav.connections.find(
    (entry) =>
      (entry.fromRoomId === fromRoomId && entry.toRoomId === toRoomId) ||
      (entry.toRoomId === fromRoomId && entry.fromRoomId === toRoomId),
  );
  if (connection) {
    const side =
      connection.fromRoomId === fromRoomId ? connection.fromSide : connection.toSide;
    const best = chooseSideDoorway(fromRoom, side, null, fromPoint);
    if (best) {
      const floorY = doorwayFloorY(best);
      return projectTransitionIntoRoom(
        toRoom,
        best.side ?? side,
        best.x + best.width / 2,
        floorY,
      );
    }
  }

  // Transições que passam por corredor de costura (`stitch-*`): a conexão
  // lógica liga as salas principais, mas o grafo de navegação passa pela sala
  // de costura. Entrar/sair dela exige a porta/altura correta (nunca cair no
  // centro da sala de costura no meio do ar).
  if (fromRoomId !== null && isStitchRoomId(fromRoomId)) {
    const entry = nav.connections.find(
      (candidate) =>
        candidate.stitchRoomId === fromRoomId &&
        (candidate.fromRoomId === toRoomId || candidate.toRoomId === toRoomId),
    );
    if (entry) {
      const toRoomSide =
        entry.fromRoomId === toRoomId ? entry.fromSide : entry.toSide;
      const toRoomLevel =
        entry.fromRoomId === toRoomId
          ? entry.fromLevelTiles
          : entry.toLevelTiles;
      const destFloorY = expectedDoorFloorY(toRoom, toRoomSide, toRoomLevel);
      const exitSide = oppositeDoorSide(toRoomSide);
      const stitchDoor = chooseSideDoorway(
        fromRoom,
        exitSide,
        destFloorY,
        fromPoint,
      );
      const floorY = stitchDoor ? doorwayFloorY(stitchDoor) : destFloorY;
      const centerX = stitchDoor
        ? stitchDoor.x + stitchDoor.width / 2
        : roomCenterPoint(toRoom).x;
      return projectTransitionIntoRoom(toRoom, exitSide, centerX, floorY);
    }
  }

  if (isStitchRoomId(toRoomId)) {
    const entry = nav.connections.find(
      (candidate) =>
        candidate.stitchRoomId === toRoomId &&
        (candidate.fromRoomId === fromRoomId ||
          candidate.toRoomId === fromRoomId),
    );
    if (entry) {
      const fromRoomSide =
        entry.fromRoomId === fromRoomId ? entry.fromSide : entry.toSide;
      const fromRoomLevel =
        entry.fromRoomId === fromRoomId
          ? entry.fromLevelTiles
          : entry.toLevelTiles;
      const sourceFloorY = expectedDoorFloorY(
        fromRoom,
        fromRoomSide,
        fromRoomLevel,
      );
      const stitchEntrySide = oppositeDoorSide(fromRoomSide);
      const stitchDoor = chooseSideDoorway(
        toRoom,
        stitchEntrySide,
        sourceFloorY,
        fromPoint,
      );
      const floorY = stitchDoor ? doorwayFloorY(stitchDoor) : sourceFloorY;
      const centerX = stitchDoor
        ? stitchDoor.x + stitchDoor.width / 2
        : roomCenterPoint(toRoom).x;
      return projectTransitionIntoRoom(
        toRoom,
        fromRoomSide,
        centerX,
        floorY,
      );
    }
  }

  // Fallback legado: salas sem conexão direta caem no centro. Para qualquer
  // ponta de costura sem aresta reconhecida, ainda assim evita o centro no ar,
  // usando o nível do piso da sala destino.
  if (isStitchRoomId(fromRoomId) || isStitchRoomId(toRoomId)) {
    const center = roomCenterPoint(toRoom);
    return {
      x: clamp(center.x, toRoom.bounds.x, toRoom.bounds.x + toRoom.bounds.width),
      y: clamp(
        roomFloorTopY(toRoom),
        toRoom.bounds.y,
        toRoom.bounds.y + toRoom.bounds.height,
      ),
    };
  }

  return roomCenterPoint(toRoom);
}

export function baseIdleStateFor(
  profile: TacticalProfile,
  navAvailable: boolean,
  roomId: string | null,
  vaultRoomId: string | null,
): 'roam' | 'patrol' {
  if (!navAvailable) {
    return 'patrol';
  }
  if (
    profile.guardVault &&
    vaultRoomId !== null &&
    roomId === vaultRoomId
  ) {
    return 'patrol';
  }
  return profile.roam ? 'roam' : 'patrol';
}

/* -------------------------------------------------------------------------- */
/* FSM tática                                                                  */
/* -------------------------------------------------------------------------- */

export interface TacticalAiInput {
  readonly state: TacticalAiState;
  readonly alive: boolean;
  readonly profile: TacticalProfile;
  readonly hasVisibleTarget: boolean;
  readonly heardNoise: boolean;
  readonly sawLantern: boolean;
  readonly alertRemainingMs: number;
  readonly alertDurationMs: number;
  readonly deltaMs: number;
  readonly stateElapsedMs: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly healUsed: boolean;
  readonly healElapsedMs: number;
  readonly tookDamage: boolean;
  readonly tookHeavyDamage: boolean;
  readonly reloading: boolean;
  readonly threatened: boolean;
  readonly safeToHeal: boolean;
  readonly canFlank: boolean;
  readonly flankReadyAtMs: number;
  readonly nowMs: number;
  readonly navAvailable: boolean;
  readonly roomId?: string | null;
  readonly vaultRoomId?: string | null;
  readonly behindTarget?: boolean;
  readonly assaultOrder?: boolean;
  readonly assaultRemainingMs?: number;
  readonly flankReached?: boolean;
  /** Instante (ms) a partir do qual um novo recuo é permitido (default 0). */
  readonly retreatCooldownUntilMs?: number;
}

export interface TacticalAiOutput {
  readonly state: TacticalAiState;
  readonly alertRemainingMs: number;
  readonly lostTarget: boolean;
  readonly startHeal: boolean;
  readonly finishHeal: boolean;
  readonly cancelHeal: boolean;
  readonly baseIdleState: 'roam' | 'patrol';
}

function output(
  state: TacticalAiState,
  alertRemainingMs: number,
  lostTarget: boolean,
  baseIdleState: 'roam' | 'patrol',
  flags: Partial<
    Pick<TacticalAiOutput, 'startHeal' | 'finishHeal' | 'cancelHeal'>
  > = {},
): TacticalAiOutput {
  return {
    state,
    alertRemainingMs,
    lostTarget,
    startHeal: flags.startHeal === true,
    finishHeal: flags.finishHeal === true,
    cancelHeal: flags.cancelHeal === true,
    baseIdleState,
  };
}

/**
 * FSM tática determinística. Prioridade:
 * morte → cura em andamento/confirmada → alvo visível (fuga/recarga/retreat/
 * flanqueio/engage) → ordem de assalto → ruído/lanterna → perda de alvo →
 * estado atual → idle (roam/patrol).
 */
export function stepTacticalAi(input: TacticalAiInput): TacticalAiOutput {
  const profile = input.profile;
  const delta = Math.max(0, finite(input.deltaMs));
  const alertDuration = Math.max(0, finite(input.alertDurationMs));
  const idle = baseIdleStateFor(
    profile,
    input.navAvailable,
    input.roomId ?? null,
    input.vaultRoomId ?? null,
  );

  if (!input.alive || input.state === 'dead') {
    return output('dead', 0, false, idle);
  }

  const safeMaxHp = input.maxHp > 0 && Number.isFinite(input.maxHp) ? input.maxHp : 1;
  const hpRatio = clamp01(input.hp / safeMaxHp);
  const critical = hpRatio > 0 && hpRatio <= profile.criticalHpRatio;
  const stateElapsed = Math.max(0, finite(input.stateElapsedMs));

  // 1. Cura em andamento.
  if (input.state === 'heal') {
    if (input.tookDamage || input.threatened || !input.safeToHeal) {
      const next: TacticalAiState = input.hasVisibleTarget
        ? 'engage'
        : profile.retreatOnDamage || profile.fleeToAllies || profile.prefersCover
          ? 'retreat_cover'
          : idle;
      return output(
        next,
        input.hasVisibleTarget ? alertDuration : Math.max(0, finite(input.alertRemainingMs)),
        false,
        idle,
        { cancelHeal: true },
      );
    }
    const elapsed = Math.max(0, finite(input.healElapsedMs)) + delta;
    if (elapsed >= profile.healDurationMs) {
      const next: TacticalAiState = input.hasVisibleTarget ? 'engage' : idle;
      return output(
        next,
        input.hasVisibleTarget ? alertDuration : 0,
        false,
        idle,
        { finishHeal: true },
      );
    }
    return output('heal', Math.max(0, finite(input.alertRemainingMs)), false, idle);
  }

  // 2. Inicia cura (1× por vida) se crítico e seguro.
  if (
    profile.canHeal &&
    !input.healUsed &&
    critical &&
    !input.tookDamage &&
    !input.threatened &&
    input.safeToHeal
  ) {
    return output(
      'heal',
      Math.max(0, finite(input.alertRemainingMs)),
      false,
      idle,
      { startHeal: true },
    );
  }

  // 3. Alvo visível: personalidade decide entre fugir/recuar/flanquear/engajar.
  if (input.hasVisibleTarget) {
    const nowMs = finite(input.nowMs);
    const canRetreat = nowMs >= Math.max(0, finite(input.retreatCooldownUntilMs, 0));
    const mustFlee =
      profile.fleeToAllies &&
      (critical || input.threatened || hpRatio <= profile.retreatHpRatio);
    const mustRetreatForHealth =
      critical &&
      (profile.retreatOnDamage || profile.prefersCover || profile.fleeToAllies);
    const mustRetreatForHit =
      input.tookDamage &&
      profile.retreatOnDamage &&
      input.tookHeavyDamage;
    const mustRetreatForCover =
      profile.prefersCover && input.tookHeavyDamage;
    const mustRetreatForReload =
      profile.retreatOnReload && input.reloading;
    const wantsRetreat =
      mustFlee ||
      mustRetreatForHealth ||
      mustRetreatForHit ||
      mustRetreatForCover ||
      mustRetreatForReload;

    if (input.state === 'retreat_cover') {
      // Continuação do recuo em andamento: limitada à duração/recarga/fuga.
      // Não reavalia gatilhos de dano/HP aqui (antes o HP crítico prendia o
      // inimigo em retreat_cover para sempre).
      const stillRetreat =
        (profile.retreatOnReload && input.reloading) ||
        (profile.fleeToAllies && (critical || input.threatened)) ||
        stateElapsed < profile.retreatDurationMs;
      if (stillRetreat) {
        return output('retreat_cover', alertDuration, false, idle);
      }
    } else if (wantsRetreat && canRetreat) {
      return output('retreat_cover', alertDuration, false, idle);
    }

    if (input.state === 'reposition_flank') {
      if (
        input.flankReached === true ||
        stateElapsed >= profile.flankDurationMs ||
        !input.canFlank
      ) {
        return output('engage', alertDuration, false, idle);
      }
      return output('reposition_flank', alertDuration, false, idle);
    }

    const flankReady =
      profile.flanks &&
      input.canFlank &&
      nowMs >= finite(input.flankReadyAtMs) &&
      (!input.threatened || input.behindTarget === true || profile.stealthAmbush);
    if (flankReady) {
      return output('reposition_flank', alertDuration, false, idle);
    }

    return output('engage', alertDuration, false, idle);
  }

  // 4. Ordem de assalto (reforços/rali): mantém engage/reposition até o alvo.
  if (
    input.assaultOrder === true &&
    (input.state === 'engage' || input.state === 'reposition_flank')
  ) {
    const remaining = Math.max(
      0,
      finite(input.assaultRemainingMs ?? input.alertRemainingMs) - delta,
    );
    if (input.state === 'reposition_flank') {
      if (input.flankReached === true || stateElapsed >= profile.flankDurationMs) {
        return output('engage', remaining > 0 ? remaining : alertDuration, false, idle);
      }
      if (remaining > 0) {
        return output('reposition_flank', remaining, false, idle);
      }
      return output('engage', alertDuration, false, idle);
    }
    if (remaining > 0) {
      return output('engage', remaining, false, idle);
    }
    return output('investigate', alertDuration, false, idle);
  }

  // 5. Ruído ou lanterna: investigar com cautela.
  if (input.heardNoise || input.sawLantern) {
    return output('investigate', alertDuration, false, idle);
  }

  // 6. Estado atual sem alvo visível.
  if (input.state === 'retreat_cover') {
    const stillRetreat =
      (profile.retreatOnReload && input.reloading) ||
      (profile.fleeToAllies && (input.threatened || (critical && !input.healUsed))) ||
      stateElapsed < profile.retreatDurationMs;
    if (stillRetreat && !input.safeToHeal) {
      return output(
        'retreat_cover',
        Math.max(0, finite(input.alertRemainingMs)),
        false,
        idle,
      );
    }
    if (input.alertRemainingMs > 0) {
      const remaining = Math.max(0, finite(input.alertRemainingMs) - delta);
      return remaining > 0
        ? output('investigate', remaining, false, idle)
        : output(idle, 0, false, idle);
    }
    return output(idle, 0, false, idle);
  }

  if (input.state === 'reposition_flank') {
    if (
      input.flankReached !== true &&
      stateElapsed < profile.flankDurationMs &&
      input.canFlank
    ) {
      return output(
        'reposition_flank',
        Math.max(0, finite(input.alertRemainingMs)),
        false,
        idle,
      );
    }
    return output('investigate', alertDuration, true, idle);
  }

  if (input.state === 'engage') {
    return output('investigate', alertDuration, true, idle);
  }

  if (input.state === 'investigate') {
    const remaining = Math.max(
      0,
      finite(input.alertRemainingMs) - delta,
    );
    return remaining > 0
      ? output('investigate', remaining, false, idle)
      : output(idle, 0, false, idle);
  }

  // 7. Idle: alterna patrol/roam conforme layout e personalidade.
  return output(idle, 0, false, idle);
}

/* -------------------------------------------------------------------------- */
/* Cobertura, cura, dano e recarga                                             */
/* -------------------------------------------------------------------------- */

export interface CoverPoint {
  readonly x: number;
  readonly y: number;
  readonly kind: 'feature' | 'wall' | 'solid';
}

function pointInsideAnyRect(
  x: number,
  y: number,
  rects: readonly RectLike[],
  halfWidth: number,
  height: number,
): boolean {
  for (const rect of rects) {
    if (
      x + halfWidth > rect.x &&
      x - halfWidth < rect.x + rect.width &&
      y > rect.y &&
      y - height < rect.y + rect.height
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Ponto de cobertura para o inimigo se abrigar: prioriza `features` do tipo
 * `cover`, depois paredes/sólidos da sala no lado oposto à ameaça, e por fim
 * a parede da sala mais distante da ameaça.
 */
export function findCoverPoint(options: {
  readonly self: Vec2;
  readonly threat: Vec2 | null;
  readonly room: SectorRoom | null;
  readonly bodyHalfWidth: number;
  readonly bodyHeight?: number;
}): CoverPoint | null {
  const { self, threat, room } = options;
  if (!pointFinite(self) || !pointFinite(threat) || !room) {
    return null;
  }
  const halfWidth = Math.max(1, finite(options.bodyHalfWidth, 12));
  const bodyHeight = Math.max(1, finite(options.bodyHeight, 50));
  const b = room.bounds;
  const minX = b.x + halfWidth + 4;
  const maxX = b.x + b.width - halfWidth - 4;

  let best: CoverPoint | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  const consider = (x: number, y: number, kind: CoverPoint['kind']): void => {
    const clampedX = clamp(x, minX, maxX);
    if (!Number.isFinite(clampedX) || !Number.isFinite(y)) {
      return;
    }
    const d = distanceSq(clampedX, y, self.x, self.y);
    if (!best || d < bestDist || (d === bestDist && clampedX < best.x)) {
      best = { x: clampedX, y, kind };
      bestDist = d;
    }
  };

  const features: readonly SectorRoomFeature[] = room.features ?? [];
  for (const feature of features) {
    // P6.2/WP1: `ledge`/`platform`/`grapple_lane` são lajes one-way (não
    // bloqueiam tiro); só `cover`/`niche` sólidos servem de cobertura.
    if (feature.kind !== 'cover' && feature.kind !== 'niche') {
      continue;
    }
    // Alinhamento vertical: evita que inimigos no piso se abriguem em
    // features do teto/plataformas altas (mesma faixa de 1 tile).
    if (Math.abs(feature.y - self.y) > 48) {
      continue;
    }
    const featureCenterX = feature.x + feature.width / 2;
    const threatOnRight = threat.x >= featureCenterX;
    const coverX = threatOnRight
      ? feature.x - halfWidth - 4
      : feature.x + feature.width + halfWidth + 4;
    if (
      coverX < b.x ||
      coverX > b.x + b.width ||
      pointInsideAnyRect(coverX, self.y, room.solids, halfWidth, bodyHeight)
    ) {
      continue;
    }
    consider(coverX, self.y, 'feature');
  }
  if (best) {
    return best;
  }

  for (const solid of room.solids) {
    if (solid.height < 36 || solid.width < 24) {
      continue;
    }
    if (self.y - bodyHeight > solid.y + solid.height || self.y < solid.y) {
      continue;
    }
    const solidCenterX = solid.x + solid.width / 2;
    const threatOnRight = threat.x >= solidCenterX;
    const coverX = threatOnRight
      ? solid.x - halfWidth - 4
      : solid.x + solid.width + halfWidth + 4;
    if (coverX < b.x || coverX > b.x + b.width) {
      continue;
    }
    if (pointInsideAnyRect(coverX, self.y, room.solids, halfWidth, bodyHeight)) {
      continue;
    }
    consider(coverX, self.y, 'solid');
  }
  if (best) {
    return best;
  }

  const wallX = threat.x >= self.x ? minX : maxX;
  consider(wallX, self.y, 'wall');
  return best;
}

/** Amount de HP restaurado pela cura única do arquétipo. */
export function healAmountFor(maxHp: number, profile: TacticalProfile): number {
  if (!profile.canHeal || !Number.isFinite(maxHp) || maxHp <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(maxHp * profile.healRatio));
}

export interface DamageEvent {
  readonly damaged: boolean;
  readonly amount: number;
  readonly heavy: boolean;
}

/** Detecta queda de HP entre ticks e classifica como dano pesado ou leve. */
export function detectDamageEvent(
  lastHp: number,
  currentHp: number,
  maxHp: number,
  profile: TacticalProfile,
): DamageEvent {
  if (
    !Number.isFinite(lastHp) ||
    !Number.isFinite(currentHp) ||
    currentHp >= lastHp
  ) {
    return { damaged: false, amount: 0, heavy: false };
  }
  const amount = lastHp - currentHp;
  const ratio = Number.isFinite(maxHp) && maxHp > 0 ? amount / maxHp : 0;
  return { damaged: true, amount, heavy: ratio >= profile.heavyDamageRatio };
}

export interface BurstReloadLike {
  readonly shotsRemaining: number;
  readonly nextShotAtMs: number;
  readonly recoveryUntilMs: number;
}

/** `true` enquanto a rajada está na janela de recarga/recuperação. */
export function burstIsReloading(burst: BurstReloadLike, nowMs: number): boolean {
  if (!Number.isFinite(nowMs)) {
    return false;
  }
  return burst.shotsRemaining <= 0 && nowMs < burst.recoveryUntilMs;
}

/** Fase corporativa: alterna supressão (parado atirando) e avanço. */
export type CorporateTactic = 'suppress' | 'advance';

export function corporateTacticFor(input: {
  readonly nowMs: number;
  readonly distancePx: number;
  readonly fireRangePx: number;
  readonly reloading: boolean;
  readonly cycleMs?: number;
}): CorporateTactic {
  if (input.reloading) {
    return 'suppress';
  }
  const cycleMs =
    Number.isFinite(input.cycleMs) && (input.cycleMs as number) > 0
      ? (input.cycleMs as number)
      : 2600;
  const now = Math.max(0, finite(input.nowMs));
  const range = Math.max(1, finite(input.fireRangePx, 1));
  const distance = Math.max(0, finite(input.distancePx));
  // Muito longe: sempre avança; dentro da faixa alterna por ciclo.
  if (distance > range * 0.75) {
    return 'advance';
  }
  const phase = Math.floor(now / cycleMs) % 2;
  return phase === 0 ? 'suppress' : 'advance';
}

/* -------------------------------------------------------------------------- */
/* Rádio corporativo                                                           */
/* -------------------------------------------------------------------------- */

export interface RadioAlertEvent {
  readonly enemyId: string;
  readonly roomId: string;
  readonly targetRoomIds: readonly string[];
  /** Posição do inimigo que emitiu o rádio. */
  readonly x: number;
  readonly y: number;
  /** Ponto de origem do alerta (ruído/alvo) que motivou o rádio. */
  readonly sourceX: number;
  readonly sourceY: number;
}

export interface RadioDecision {
  readonly event: RadioAlertEvent;
  readonly faction: FactionId;
  readonly targetRoomIds: readonly string[];
  readonly cooldownUntilMs: number;
  readonly alertDurationMs: number;
}

/** Salas vizinhas diretas (adjacência/connections), exceto a própria. */
export function selectRadioTargetRooms(
  nav: SectorNavigation | null,
  sourceRoomId: string | null,
  maxRooms = 4,
): string[] {
  if (!nav || !sourceRoomId) {
    return [];
  }
  const room = nav.roomById.get(sourceRoomId);
  if (!room) {
    return [];
  }
  const limit = Number.isFinite(maxRooms) ? Math.max(0, Math.floor(maxRooms)) : 4;
  return room.neighbors
    .filter((id) => id !== sourceRoomId && nav.roomById.has(id))
    .slice()
    .sort()
    .slice(0, limit);
}

/**
 * Decide se um corporativo deve emitir alerta de rádio agora (cooldown/throttle)
 * e devolve destinos + fonte. Não emite para facção errada nem sem layout.
 */
export function resolveRadioAlert(input: {
  readonly enemyId: string;
  readonly faction: FactionId;
  readonly profile: TacticalProfile;
  readonly state: TacticalAiState;
  readonly roomId: string | null;
  readonly x: number;
  readonly y: number;
  readonly sourcePoint: Vec2 | null;
  readonly nav: SectorNavigation | null;
  readonly nowMs: number;
  readonly cooldownUntilMs: number;
  readonly alertDurationMs: number;
}): RadioDecision | null {
  if (!input.profile.radioEnabled || input.faction !== 'corporate') {
    return null;
  }
  if (input.state !== 'engage' && input.state !== 'investigate') {
    return null;
  }
  if (input.state === 'investigate' && !input.profile.radioOnInvestigate) {
    return null;
  }
  const now = finite(input.nowMs);
  if (now < finite(input.cooldownUntilMs)) {
    return null;
  }
  if (!pointFinite({ x: input.x, y: input.y })) {
    return null;
  }
  const targetRoomIds = selectRadioTargetRooms(input.nav, input.roomId);
  if (targetRoomIds.length === 0 || !input.roomId) {
    return null;
  }
  const source = pointFinite(input.sourcePoint)
    ? input.sourcePoint
    : { x: input.x, y: input.y };
  const cooldownUntilMs = now + Math.max(0, finite(input.profile.radioCooldownMs));
  return {
    event: {
      enemyId: input.enemyId,
      roomId: input.roomId,
      targetRoomIds,
      x: input.x,
      y: input.y,
      sourceX: source.x,
      sourceY: source.y,
    },
    faction: input.faction,
    targetRoomIds,
    cooldownUntilMs,
    alertDurationMs: Math.max(0, finite(input.alertDurationMs)),
  };
}

/* -------------------------------------------------------------------------- */
/* Navegação vertical: plataformas one-way, pulo e drop-through                */
/* -------------------------------------------------------------------------- */

export interface NavigablePlatform {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly oneWay: boolean;
}

export const TACTICAL_JUMP = {
  // -860 px/s sob gravidade 2200 ⇒ ápice ≈ 168 px (supera degraus de 144 px).
  velocityY: -860,
  gravityPxPerSecSq: 2200,
  maxHeightPx: 168,
  horizontalReachPx: 152,
  minRisePx: 24,
  jumpCooldownMs: 450,
  dropCooldownMs: 420,
  fallVelocityY: 220,
  dropBelowDeltaPx: 36,
} as const;

export interface JumpPlan {
  readonly shouldJump: boolean;
  readonly platformIndex: number;
  readonly landingX: number;
  readonly landingY: number;
  readonly velocityY: number;
  readonly horizontalDirection: -1 | 0 | 1;
}

const NO_JUMP: JumpPlan = {
  shouldJump: false,
  platformIndex: -1,
  landingX: 0,
  landingY: 0,
  velocityY: 0,
  horizontalDirection: 0,
};

/**
 * Escolhe uma plataforma alcançável acima dos pés e decide o impulso.
 * Só pula se houver motivo vertical (alvo acima) ou parede à frente.
 */
export function planJumpToPlatform(input: {
  readonly feet: Vec2;
  readonly grounded: boolean;
  readonly bodyHalfWidth: number;
  readonly target: Vec2 | null;
  readonly direction: Facing;
  readonly wallAhead: boolean;
  readonly platforms: readonly NavigablePlatform[];
  readonly jumpVelocity?: number;
  readonly maxHeightPx?: number;
  readonly horizontalReachPx?: number;
}): JumpPlan {
  if (
    input.grounded !== true ||
    !pointFinite(input.feet) ||
    input.platforms.length === 0
  ) {
    return NO_JUMP;
  }
  const target = pointFinite(input.target) ? input.target : null;
  const targetAbove = target !== null && target.y < input.feet.y - 24;
  if (!targetAbove && !input.wallAhead) {
    return NO_JUMP;
  }

  const jumpVelocity = finite(
    input.jumpVelocity,
    TACTICAL_JUMP.velocityY,
  );
  const maxHeight = Math.max(
    1,
    finite(input.maxHeightPx, TACTICAL_JUMP.maxHeightPx),
  );
  const horizontalReach = Math.max(
    0,
    finite(input.horizontalReachPx, TACTICAL_JUMP.horizontalReachPx),
  );
  const halfWidth = Math.max(1, finite(input.bodyHalfWidth, 12));
  const degree = TACTICAL_JUMP.gravityPxPerSecSq;
  const desiredX = target?.x ?? input.feet.x + input.direction * 64;
  const desiredY = target?.y ?? input.feet.y - 96;

  let bestIndex = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestLandingX = 0;

  for (let index = 0; index < input.platforms.length; index += 1) {
    const platform = input.platforms[index];
    if (!platform) {
      continue;
    }
    const rise = input.feet.y - platform.top;
    if (rise < TACTICAL_JUMP.minRisePx || rise > maxHeight) {
      continue;
    }
    if (
      platform.right < input.feet.x - halfWidth - horizontalReach ||
      platform.left > input.feet.x + halfWidth + horizontalReach
    ) {
      continue;
    }
    // Se há parede à frente, exige plataforma na direção do movimento.
    if (
      input.wallAhead &&
      !targetAbove &&
      input.direction === 1 &&
      platform.right < input.feet.x
    ) {
      continue;
    }
    if (
      input.wallAhead &&
      !targetAbove &&
      input.direction === -1 &&
      platform.left > input.feet.x
    ) {
      continue;
    }
    const minX = Math.min(platform.left + halfWidth, (platform.left + platform.right) / 2);
    const maxX = Math.max(platform.right - halfWidth, (platform.left + platform.right) / 2);
    const landingX = clamp(desiredX, Math.min(minX, maxX), Math.max(minX, maxX));
    const score =
      Math.abs(landingX - desiredX) +
      Math.abs(platform.top - desiredY) * 0.35 +
      Math.abs(rise) * 0.05;
    if (
      bestIndex === -1 ||
      score < bestScore ||
      (score === bestScore && index < bestIndex)
    ) {
      bestIndex = index;
      bestScore = score;
      bestLandingX = landingX;
    }
  }

  if (bestIndex < 0) {
    return NO_JUMP;
  }
  const platform = input.platforms[bestIndex];
  if (!platform) {
    return NO_JUMP;
  }
  const horizontalDirection: -1 | 0 | 1 =
    bestLandingX > input.feet.x + 4
      ? 1
      : bestLandingX < input.feet.x - 4
        ? -1
        : 0;
  // Garante impulso suficiente para a altura real (com folga).
  const neededVelocity = -Math.sqrt(Math.max(1, 2 * degree * (input.feet.y - platform.top + 12)));
  const velocityY = Math.min(jumpVelocity, neededVelocity);
  return {
    shouldJump: true,
    platformIndex: bestIndex,
    landingX: bestLandingX,
    landingY: platform.top,
    velocityY,
    horizontalDirection,
  };
}

export interface DropThroughPlan {
  readonly shouldDrop: boolean;
  readonly platformIndex: number;
  readonly velocityY: number;
}

const NO_DROP: DropThroughPlan = {
  shouldDrop: false,
  platformIndex: -1,
  velocityY: 0,
};

/**
 * Decide descer através de uma plataforma one-way quando o alvo está abaixo
 * e o inimigo está apoiado nela. `feet` é a base do collider.
 */
export function planDropThrough(input: {
  readonly feet: Vec2;
  readonly bodyHalfWidth: number;
  readonly grounded: boolean;
  readonly target: Vec2 | null;
  readonly platforms: readonly NavigablePlatform[];
  readonly fallVelocityY?: number;
  readonly dropBelowDeltaPx?: number;
}): DropThroughPlan {
  if (input.grounded !== true || !pointFinite(input.feet) || !pointFinite(input.target)) {
    return NO_DROP;
  }
  const delta = Math.max(
    0,
    finite(input.dropBelowDeltaPx, TACTICAL_JUMP.dropBelowDeltaPx),
  );
  if (input.target.y <= input.feet.y + delta) {
    return NO_DROP;
  }
  const halfWidth = Math.max(1, finite(input.bodyHalfWidth, 12));
  for (let index = 0; index < input.platforms.length; index += 1) {
    const platform = input.platforms[index];
    if (!platform || !platform.oneWay) {
      continue;
    }
    if (
      input.feet.x + halfWidth < platform.left ||
      input.feet.x - halfWidth > platform.right
    ) {
      continue;
    }
    if (Math.abs(input.feet.y - platform.top) > 4) {
      continue;
    }
    return {
      shouldDrop: true,
      platformIndex: index,
      velocityY: finite(input.fallVelocityY, TACTICAL_JUMP.fallVelocityY),
    };
  }
  return NO_DROP;
}

/** Plataformas navegáveis derivadas dos sólidos do layout (fallback). */
export function navigablePlatformsFromLayout(
  layout: SectorLayout,
): NavigablePlatform[] {
  const result: NavigablePlatform[] = [];
  for (const solid of layout.solids) {
    const oneWay = (solid.kind ?? solid.tile) === 'metal';
    result.push({
      left: solid.x,
      right: solid.x + solid.width,
      top: solid.y,
      bottom: solid.y + solid.height,
      oneWay,
    });
  }
  return result;
}

/* -------------------------------------------------------------------------- */
/* Flanco, emboscada do stalker e reforços                                     */
/* -------------------------------------------------------------------------- */

export interface FlankPlan {
  readonly targetPoint: Vec2;
  readonly kind: 'platform' | 'room' | 'side';
  readonly platformIndex: number;
  readonly roomId: string | null;
  readonly requiresJump: boolean;
  readonly requiresDrop: boolean;
}

export function planFlank(options: {
  readonly self: Vec2;
  readonly target: Vec2;
  readonly facing: Facing;
  readonly nav: SectorNavigation | null;
  readonly currentRoomId: string | null;
  readonly platforms: readonly NavigablePlatform[];
  readonly bodyHalfWidth: number;
  readonly rng?: Rng;
  readonly recentRoomIds?: readonly string[];
  readonly maxJumpHeightPx?: number;
  readonly preferRoomIds?: ReadonlySet<string>;
}): FlankPlan | null {
  if (!pointFinite(options.self) || !pointFinite(options.target)) {
    return null;
  }
  const halfWidth = Math.max(1, finite(options.bodyHalfWidth, 12));
  const maxJump = Math.max(
    1,
    finite(options.maxJumpHeightPx, TACTICAL_JUMP.maxHeightPx),
  );
  const oppositeSide = options.self.x <= options.target.x ? 1 : -1;
  const preferredFlankX = options.target.x + oppositeSide * 96;

  let best: FlankPlan | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let index = 0; index < options.platforms.length; index += 1) {
    const platform = options.platforms[index];
    if (!platform) {
      continue;
    }
    const verticalDelta = options.self.y - platform.top;
    const standingHere =
      Math.abs(verticalDelta) <= 16 &&
      options.self.x >= platform.left &&
      options.self.x <= platform.right;
    if (standingHere) {
      continue;
    }
    const rise = verticalDelta;
    let requiresJump = false;
    let requiresDrop = false;
    if (rise > 0) {
      if (rise < TACTICAL_JUMP.minRisePx || rise > maxJump) {
        continue;
      }
      requiresJump = true;
    } else if (rise < 0) {
      if (platform.top - options.self.y < 24) {
        continue;
      }
      requiresDrop = true;
    } else {
      continue;
    }
    const minX = platform.left + halfWidth;
    const maxX = platform.right - halfWidth;
    const landingX = clamp(
      preferredFlankX,
      Math.min(minX, maxX),
      Math.max(minX, maxX),
    );
    const score =
      Math.abs(landingX - preferredFlankX) +
      Math.abs(platform.top - options.target.y) * 0.5 +
      (platform.oneWay ? 0 : 12);
    if (
      best === null ||
      score < bestScore ||
      (score === bestScore && best.kind === 'platform' && index < best.platformIndex)
    ) {
      bestScore = score;
      best = {
        targetPoint: { x: landingX, y: platform.top },
        kind: 'platform',
        platformIndex: index,
        roomId: null,
        requiresJump,
        requiresDrop,
      };
    }
  }

  if (best) {
    return best;
  }

  if (options.nav && options.currentRoomId) {
    const neighboringRoom = options.preferRoomIds
      ? pickFleeRoom(options.nav, options.currentRoomId, options.target, {
          preferRoomIds: options.preferRoomIds,
          recentRoomIds: options.recentRoomIds,
        })
      : pickRoamRoom(options.nav, options.currentRoomId, options.rng ?? (() => 0), {
          recentRoomIds: options.recentRoomIds,
        });
    if (neighboringRoom) {
      const point =
        roomTransitionPoint(
          options.nav,
          options.currentRoomId,
          neighboringRoom,
          options.self,
        ) ??
        options.nav.roomById.get(neighboringRoom)?.center ??
        null;
      if (point) {
        const dy = point.y - options.self.y;
        return {
          targetPoint: point,
          kind: 'room',
          platformIndex: -1,
          roomId: neighboringRoom,
          requiresJump: dy < -24,
          requiresDrop: dy > 24,
        };
      }
    }
  }

  return {
    targetPoint: { x: preferredFlankX, y: options.target.y },
    kind: 'side',
    platformIndex: -1,
    roomId: null,
    requiresJump: options.target.y < options.self.y - 24,
    requiresDrop: options.target.y > options.self.y + 24,
  };
}

/** Ponto atrás do alvo em relação à direção para onde ele olha. */
export function stalkerAmbushPoint(
  targetPos: Vec2,
  targetFacingDeg: number,
  distancePx = 80,
): Vec2 {
  const safeDistance = Math.max(0, finite(distancePx, 80));
  const radians = (finite(targetFacingDeg) * Math.PI) / 180;
  return {
    x: targetPos.x - Math.cos(radians) * safeDistance,
    y: targetPos.y - Math.sin(radians) * safeDistance,
  };
}

export function isBehindTarget(
  self: Vec2,
  target: Vec2,
  targetFacingDeg: number,
  behindConeDeg = 110,
): boolean {
  if (!pointFinite(self) || !pointFinite(target)) {
    return false;
  }
  const dx = self.x - target.x;
  const dy = self.y - target.y;
  if (dx === 0 && dy === 0) {
    return false;
  }
  const directionDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const diff = Math.abs(angleDeltaDeg(directionDeg, targetFacingDeg));
  const cone = clamp(finite(behindConeDeg, 110), 1, 360);
  return diff >= 180 - cone / 2;
}

export interface ReinforcementPlan {
  readonly state: 'engage' | 'reposition_flank';
  readonly targetPoint: Vec2;
  readonly flankPoint: Vec2 | null;
  readonly entrySide: DoorSide | null;
  readonly facing: Facing;
}

/**
 * Plano determinístico de entrada de reforços: distribui direções por índice,
 * aponta para a zona do alarme e calcula o ponto de flanco quando pedido.
 */
export function planReinforcementSpawn(input: {
  readonly spawn: { readonly x: number; readonly y: number; readonly facing: Facing };
  readonly index: number;
  readonly initialMode?: 'engage' | 'reposition_flank';
  readonly targetPoint?: Vec2 | null;
  readonly entryDirections?: readonly DoorSide[];
}): ReinforcementPlan | null {
  const mode = input.initialMode;
  if (mode !== 'engage' && mode !== 'reposition_flank') {
    return null;
  }
  const spawnFinite = pointFinite({ x: input.spawn.x, y: input.spawn.y });
  const target = pointFinite(input.targetPoint)
    ? { x: input.targetPoint.x, y: input.targetPoint.y }
    : { x: finite(input.spawn.x), y: finite(input.spawn.y) };

  const directions = (input.entryDirections ?? []).filter(
    (side): side is DoorSide =>
      side === 'left' || side === 'right' || side === 'top' || side === 'bottom',
  );
  const entrySide =
    directions.length > 0
      ? (directions[Math.abs(Math.trunc(input.index)) % directions.length] ?? null)
      : null;

  let facing: Facing = input.spawn.facing;
  if (spawnFinite && target.x > input.spawn.x + 2) {
    facing = 1;
  } else if (spawnFinite && target.x < input.spawn.x - 2) {
    facing = -1;
  } else if (entrySide === 'left') {
    facing = 1;
  } else if (entrySide === 'right') {
    facing = -1;
  }

  let side = entrySide;
  if (!side) {
    if (input.spawn.x < target.x - 2) {
      side = 'left';
    } else if (input.spawn.x > target.x + 2) {
      side = 'right';
    } else if (input.spawn.y < target.y - 2) {
      side = 'top';
    } else if (input.spawn.y > target.y + 2) {
      side = 'bottom';
    }
  }

  let flankPoint: Vec2 | null = null;
  if (mode === 'reposition_flank') {
    const offset =
      side === 'left'
        ? 140
        : side === 'right'
          ? -140
          : Math.abs(Math.trunc(input.index)) % 2 === 0
            ? 110
            : -110;
    flankPoint = { x: target.x + offset, y: target.y };
  }

  return {
    state: mode,
    targetPoint: target,
    flankPoint,
    entrySide,
    facing,
  };
}
