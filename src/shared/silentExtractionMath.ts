/**
 * Extração silenciosa condicional (WP4.11) — regras puras de sorteio,
 * placement determinístico dos 3 gatilhos secretos e pistas sensoriais.
 *
 * Módulo PURO: sem Phaser, sem React, sem `Math.random`/`Date.now` e sem
 * estado global. Toda escolha sai de `(layout.seed, bioma, ponto silencioso)`,
 * então a mesma raid sempre gera o mesmo gatilho, na mesma sala e posição.
 *
 * Decisões de design:
 * - o gatilho nunca nasce na sala da extração silenciosa, na sala de spawn,
 *   no cofre ou em outra câmara de extração; prefere salas alcançáveis pelo
 *   grafo de conexões (`adjacentRoomIds`/`connections`);
 * - posições ficam apoiadas em superfícies alcançáveis (`analyzeRoomSurfaces`),
 *   com preferência para nichos/`container_anchor`/`hatch`/mezaninos, e
 *   respeitam bounds, portas, containers, pontos de extração e o spawn;
 * - cada tipo tem um custo/condição própria: alavanca gratuita, terminal do
 *   hacker com taxa fixa de `150 CR`, painel de override consumindo 1×
 *   `loot_electronics` OU 1× `item_keycard` (prioridade: eletrônico primeiro).
 */
import type { ItemId } from './items';
import type { SfxKey } from './audio';
import { biomeOf } from './biomes';
import { assignExtractionVariants } from './extractionAlarm';
import { analyzeRoomSurfaces } from './procgen/validation';
import { fnv1a } from './procgen/seedMath';
import { mulberry32, randomInt as rngInt } from './rng';
import type {
  DoorSide,
  SectorExtractionPoint,
  SectorLayout,
  SectorRoom,
} from './sector';

export const SILENT_TRIGGER_KINDS = ['lever', 'hacker', 'override'] as const;
export type SilentTriggerKind = (typeof SILENT_TRIGGER_KINDS)[number];

export type SilentExtractionLockState = 'locked' | 'ready';

/** Textos exatos da dica atmosférica do terminal silencioso trancado. */
export const SILENT_TRIGGER_HINTS: Readonly<Record<SilentTriggerKind, string>> = {
  lever: 'CIRCUITO SEM ENERGIA — BUSQUE O DISJUNTOR',
  hacker: 'ACESSO CRIPTOGRAFADO — PROCURE TERMINAL CLANDESTINO',
  override: 'TRAVA DE SEGURANÇA — REQUER OVERRIDE',
};

/** Rótulos explícitos de identificação no HUD/prompt. */
export const EXTRACTION_ALARM_LABEL = 'EXTRAÇÃO RUIDOSA [ALARME · DEFESA]';
export const EXTRACTION_SILENT_LOCKED_LABEL =
  'EXTRAÇÃO SILENCIOSA [TRANCADA]';
export const EXTRACTION_SILENT_READY_LABEL =
  'EXTRAÇÃO SILENCIOSA [LIBERADA]';

export const SILENT_EXTRACTION_UNLOCKED_TOAST =
  'SAÍDA SILENCIOSA LIBERADA NO SETOR';

/** Custo fixo em CR do terminal do "hacker" misterioso. */
export const SILENT_HACKER_COST_CR = 150;

/**
 * Itens aceitos pelo painel de override, em ordem de prioridade. O eletrônico
 * vem primeiro para preservar o keycard do cofre quando ambos existirem.
 */
export const SILENT_OVERRIDE_ITEM_IDS: readonly ItemId[] = [
  'loot_electronics',
  'item_keycard',
];

export const SILENT_TRIGGER_SPRITES: Readonly<
  Record<SilentTriggerKind, { readonly inactive: string; readonly active: string }>
> = {
  lever: { inactive: 'prop_silent_lever_off', active: 'prop_silent_lever_on' },
  hacker: {
    inactive: 'prop_hacker_terminal_idle',
    active: 'prop_hacker_terminal_done',
  },
  override: {
    inactive: 'prop_override_panel_locked',
    active: 'prop_override_panel_open',
  },
};

export const SILENT_TRIGGER_PROMPTS: Readonly<
  Record<SilentTriggerKind, { readonly inactive: string; readonly active: string }>
> = {
  lever: {
    inactive: 'ACIONAR DISJUNTOR [E]',
    active: 'DISJUNTOR ACIONADO',
  },
  hacker: {
    inactive: 'PAGAR 150 CR [E]',
    active: 'TERMINAL CLANDESTINO ATIVO',
  },
  override: {
    inactive: 'USAR ELETRÔNICO/KEYCARD [E]',
    active: 'OVERRIDE APLICADO',
  },
};

export function silentTriggerHint(kind: SilentTriggerKind): string {
  return SILENT_TRIGGER_HINTS[kind];
}

export function silentTriggerPrompt(
  kind: SilentTriggerKind,
  activated: boolean,
): string {
  return SILENT_TRIGGER_PROMPTS[kind][activated ? 'active' : 'inactive'];
}

/** Estado retido no GameBus para o HUD exibir o status/dica da saída silenciosa. */
export interface SilentExtractionStatePayload {
  readonly extractionId: string;
  readonly kind: SilentTriggerKind;
  readonly lockState: SilentExtractionLockState;
  readonly hint: string;
}

/** Plano determinístico de um gatilho secreto da raid. */
export interface SilentTriggerPlan {
  readonly id: string;
  readonly extractionId: string;
  readonly kind: SilentTriggerKind;
  readonly hint: string;
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  /** Custo em CR (somente `hacker`); `null` nos demais. */
  readonly costCredits: number | null;
  /** Itens aceitos (somente `override`); vazio nos demais. */
  readonly acceptedItems: readonly ItemId[];
}

/* -------------------------------------------------------------------------- */
/* Pistas sensoriais                                                           */
/* -------------------------------------------------------------------------- */

/** Pulso lento e discreto da luz do gatilho (0,22..0,55). */
export function silentTriggerPulseAlpha(elapsedMs: number): number {
  const period = 2400;
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const phase = (ms % period) / period;
  const wave = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
  return 0.22 + wave * 0.33;
}

/** Alcance da pista sonora de proximidade (px). */
export const SILENT_TRIGGER_CUE_MAX_DISTANCE_PX = 320;
export const SILENT_TRIGGER_CUE_MIN_INTERVAL_MS = 700;
export const SILENT_TRIGGER_CUE_MAX_INTERVAL_MS = 1400;

function cueCloseness(distancePx: number): number | null {
  if (!Number.isFinite(distancePx) || distancePx < 0) {
    return null;
  }
  if (distancePx >= SILENT_TRIGGER_CUE_MAX_DISTANCE_PX) {
    return null;
  }
  return 1 - distancePx / SILENT_TRIGGER_CUE_MAX_DISTANCE_PX;
}

/**
 * Intervalo mínimo entre pistas sonoras: some fora do alcance e fica mais
 * frequente conforme o jogador se aproxima (throttle/bucket por distância).
 */
export function silentTriggerCueIntervalMs(distancePx: number): number {
  const closeness = cueCloseness(distancePx);
  if (closeness === null) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.round(
    SILENT_TRIGGER_CUE_MAX_INTERVAL_MS -
      closeness *
        (SILENT_TRIGGER_CUE_MAX_INTERVAL_MS -
          SILENT_TRIGGER_CUE_MIN_INTERVAL_MS),
  );
}

/** Volume baixo da pista (0 fora do alcance; 0,08..0,26 dentro). */
export function silentTriggerCueVolume(distancePx: number): number {
  const closeness = cueCloseness(distancePx);
  if (closeness === null) {
    return 0;
  }
  return 0.08 + closeness * 0.18;
}

export interface SilentTriggerCueSfx {
  readonly key: SfxKey;
  readonly pitch: number;
}

/** Zumbido/faísca/bipe baixo conforme o tipo do gatilho. */
export function silentTriggerCueFor(
  kind: SilentTriggerKind,
): SilentTriggerCueSfx {
  switch (kind) {
    case 'lever':
      return { key: 'anomaly_electric_hum', pitch: 0.78 };
    case 'hacker':
      return { key: 'beacon_hum', pitch: 0.72 };
    case 'override':
      return { key: 'anomaly_electric_hum', pitch: 1.06 };
  }
}

export interface SilentTriggerSfx {
  readonly key: SfxKey;
  readonly volume: number;
  readonly pitch: number;
}

export function silentTriggerConfirmSfx(
  kind: SilentTriggerKind,
): SilentTriggerSfx {
  switch (kind) {
    case 'lever':
      return { key: 'vault_open', volume: 0.55, pitch: 0.92 };
    case 'hacker':
      return { key: 'trade_buy', volume: 0.65, pitch: 0.96 };
    case 'override':
      return { key: 'beacon_pulse', volume: 0.6, pitch: 0.86 };
  }
}

export function silentTriggerDeniedSfx(): SilentTriggerSfx {
  return { key: 'ui_denied', volume: 0.65, pitch: 0.88 };
}

/* -------------------------------------------------------------------------- */
/* Placement determinístico                                                    */
/* -------------------------------------------------------------------------- */

const TILE = 48;
const TRIGGER_HALF_WIDTH = 18;
const TRIGGER_HEIGHT = 42;
const FEATURE_KINDS = new Set(['niche', 'container_anchor', 'hatch']);

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function roomCenter(room: SectorRoom): { x: number; y: number } {
  return {
    x: room.bounds.x + room.bounds.width / 2,
    y: room.bounds.y + room.bounds.height / 2,
  };
}

/**
 * Resolve o ponto de extração silenciosa do layout (o mais distante do spawn,
 * pela mesma regra determinística de `assignExtractionVariants`). Com um único
 * ponto o layout não tem saída silenciosa (o único terminal é alarme).
 */
export function resolveSilentExtractionPoint(
  layout: SectorLayout,
  silentPointId?: string | null,
): SectorExtractionPoint | null {
  if (silentPointId) {
    return (
      layout.extractionPoints.find((point) => point.id === silentPointId) ??
      null
    );
  }
  if (layout.extractionPoints.length < 2) {
    return null;
  }
  const assignments = assignExtractionVariants(
    layout.extractionPoints.map((point) => ({
      id: point.id,
      x: point.x,
      y: point.y,
    })),
    layout.spawn,
  );
  const silent = assignments.find((entry) => entry.variant === 'silent');
  if (!silent) {
    return null;
  }
  return (
    layout.extractionPoints.find((point) => point.id === silent.id) ?? null
  );
}

function buildAdjacency(layout: SectorLayout): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const room of layout.rooms) {
    adjacency.set(room.id, []);
  }
  const connect = (a: string, b: string): void => {
    if (a === b || !adjacency.has(a) || !adjacency.has(b)) {
      return;
    }
    const list = adjacency.get(a);
    if (list && !list.includes(b)) {
      list.push(b);
    }
  };

  for (const connection of layout.connections ?? []) {
    connect(connection.fromRoomId, connection.toRoomId);
    if (connection.stitchRoomId) {
      connect(connection.fromRoomId, connection.stitchRoomId);
      connect(connection.stitchRoomId, connection.toRoomId);
    }
  }
  for (const room of layout.rooms) {
    for (const neighbor of room.adjacentRoomIds ?? []) {
      connect(room.id, neighbor);
    }
  }
  return adjacency;
}

function reachableRoomIds(
  layout: SectorLayout,
  startRoomId: string,
): Set<string> {
  const adjacency = buildAdjacency(layout);
  const visited = new Set<string>();
  if (!adjacency.has(startRoomId)) {
    for (const room of layout.rooms) {
      visited.add(room.id);
    }
    return visited;
  }
  const queue = [startRoomId];
  visited.add(startRoomId);
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (current === undefined) {
      continue;
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return visited;
}

interface TriggerSpot {
  readonly x: number;
  readonly y: number;
  readonly tier: number;
}

function spotTier(room: SectorRoom, x: number, y: number): number {
  const footprint = {
    x: x - TRIGGER_HALF_WIDTH,
    y: y - TRIGGER_HEIGHT,
    width: TRIGGER_HALF_WIDTH * 2,
    height: TRIGGER_HEIGHT,
  };
  const features = room.features ?? [];
  const nearFeature = features.some((feature) => {
    if (!FEATURE_KINDS.has(feature.kind)) {
      return false;
    }
    const expanded = {
      x: feature.x - 24,
      y: feature.y - 24,
      width: feature.width + 48,
      height: feature.height + 48,
    };
    return rectsOverlap(footprint, expanded);
  });
  if (nearFeature) {
    return 0;
  }
  const floorTop = room.bounds.y + room.bounds.height - TILE;
  if (y < floorTop) {
    return 1;
  }
  return 2;
}

function spotsInRoom(
  layout: SectorLayout,
  room: SectorRoom,
): TriggerSpot[] {
  const analysis = analyzeRoomSurfaces(room);
  let surfaces = [...analysis.reachable];
  if (surfaces.length === 0) {
    surfaces = [...analysis.surfaces];
  }

  const floorTop = room.bounds.y + room.bounds.height - TILE;
  if (surfaces.length === 0) {
    surfaces = [
      {
        x: room.bounds.x + TILE,
        y: floorTop,
        width: Math.max(TILE, room.bounds.width - TILE * 2),
      },
    ];
  }

  const roomContainers = layout.containers
    .filter((container) => container.roomId === room.id)
    .map((container) => ({
      x: container.x,
      y: container.y,
      width: 48,
      height: 48,
    }));
  const doorways = room.doorways.map((doorway) => ({
    x: doorway.x - 12,
    y: doorway.y - 12,
    width: doorway.width + 24,
    height: doorway.height + 24,
  }));
  const vaultDoor = layout.vaultDoor
    ? [
        {
          x: layout.vaultDoor.x - 16,
          y: layout.vaultDoor.y - 16,
          width: layout.vaultDoor.width + 32,
          height: layout.vaultDoor.height + 32,
        },
      ]
    : [];
  const extractionPoints = layout.extractionPoints;
  const spawn = layout.spawn;

  const validSpot = (x: number, y: number): boolean => {
    const footprint = {
      x: x - TRIGGER_HALF_WIDTH,
      y: y - TRIGGER_HEIGHT,
      width: TRIGGER_HALF_WIDTH * 2,
      height: TRIGGER_HEIGHT,
    };
    if (
      footprint.x < room.bounds.x ||
      footprint.y < room.bounds.y ||
      footprint.x + footprint.width > room.bounds.x + room.bounds.width ||
      footprint.y + footprint.height > room.bounds.y + room.bounds.height
    ) {
      return false;
    }
    if (roomContainers.some((rect) => rectsOverlap(footprint, rect))) {
      return false;
    }
    if (doorways.some((rect) => rectsOverlap(footprint, rect))) {
      return false;
    }
    if (vaultDoor.some((rect) => rectsOverlap(footprint, rect))) {
      return false;
    }
    if (
      Math.abs(x - spawn.x) < 96 &&
      Math.abs(y - spawn.y) < 96
    ) {
      return false;
    }
    for (const point of extractionPoints) {
      if (Math.abs(x - point.x) < 84 && Math.abs(y - point.y) < 84) {
        return false;
      }
    }
    return true;
  };

  const spots: TriggerSpot[] = [];
  const seen = new Set<string>();
  for (const surface of surfaces) {
    if (surface.width < TILE) {
      continue;
    }
    const minX = surface.x + TRIGGER_HALF_WIDTH;
    const maxX = surface.x + surface.width - TRIGGER_HALF_WIDTH;
    if (maxX < minX) {
      continue;
    }
    const candidates: number[] = [];
    const first = surface.x + TILE / 2;
    for (let x = first; x <= maxX; x += TILE) {
      if (x >= minX) {
        candidates.push(x);
      }
    }
    if (candidates.length === 0) {
      candidates.push(Math.round((minX + maxX) / 2));
    }
    for (const rawX of candidates) {
      const x = Math.round(rawX);
      const y = Math.round(surface.y);
      if (!validSpot(x, y)) {
        continue;
      }
      const key = `${x},${y}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      spots.push({ x, y, tier: spotTier(room, x, y) });
    }
  }

  spots.sort(
    (a, b) => a.tier - b.tier || a.y - b.y || a.x - b.x,
  );
  return spots;
}

/**
 * Sorteia deterministicamente 1 gatilho secreto por raid, em sala alcançável
 * diferente da extração silenciosa, spawn, cofre e demais extrações.
 */
export function deriveSilentTrigger(
  layout: SectorLayout,
  options: { readonly silentPointId?: string | null } = {},
): SilentTriggerPlan | null {
  const point = resolveSilentExtractionPoint(layout, options.silentPointId);
  if (!point) {
    return null;
  }
  const originRoom =
    layout.rooms.find((room) => room.id === point.roomId) ?? null;
  if (!originRoom) {
    return null;
  }

  const biome = biomeOf(layout);
  const kindRng = mulberry32(
    fnv1a(layout.seed, `silent-kind:${biome}:${point.id}`),
  );
  const kind = SILENT_TRIGGER_KINDS[rngInt(0, SILENT_TRIGGER_KINDS.length - 1, kindRng)];
  if (!kind) {
    return null;
  }

  const reachable = reachableRoomIds(layout, originRoom.id);
  const spawnRoom = layout.rooms.find((room) => room.kind === 'spawn') ?? null;
  const extractionRoomIds = new Set(
    layout.extractionPoints.map((entry) => entry.roomId),
  );

  const isEligibleRoom = (room: SectorRoom): boolean => {
    if (room.id === originRoom.id) {
      return false;
    }
    if (room.id === layout.vaultRoomId) {
      return false;
    }
    if (spawnRoom && room.id === spawnRoom.id) {
      return false;
    }
    if (room.kind === 'spawn' || room.kind === 'vault' || room.kind === 'extraction') {
      return false;
    }
    if (extractionRoomIds.has(room.id)) {
      return false;
    }
    if (!reachable.has(room.id)) {
      return false;
    }
    return true;
  };

  const allRooms = [...layout.rooms].sort((a, b) => compareIds(a.id, b.id));
  let pool = allRooms.filter(
    (room) => isEligibleRoom(room) && !room.id.startsWith('stitch-'),
  );
  if (pool.length === 0) {
    pool = allRooms.filter(isEligibleRoom);
  }
  if (pool.length === 0) {
    // Fallback de fixtures mínimas: qualquer sala fora da extração/spawn/vault.
    pool = allRooms.filter(
      (room) =>
        room.id !== originRoom.id &&
        room.id !== layout.vaultRoomId &&
        room.kind !== 'spawn' &&
        room.kind !== 'vault' &&
        room.kind !== 'extraction',
    );
  }

  const candidates = pool
    .map((room) => {
      const spots = spotsInRoom(layout, room);
      return { room, spots };
    })
    .filter((candidate) => candidate.spots.length > 0);
  if (candidates.length === 0) {
    return null;
  }

  const bestTier = Math.min(
    ...candidates.map((candidate) =>
      Math.min(...candidate.spots.map((spot) => spot.tier)),
    ),
  );
  const preferred = candidates
    .map((candidate) => ({
      room: candidate.room,
      spots: candidate.spots.filter((spot) => spot.tier === bestTier),
    }))
    .filter((candidate) => candidate.spots.length > 0)
    .sort((a, b) => compareIds(a.room.id, b.room.id));

  const placeRng = mulberry32(
    fnv1a(layout.seed, `silent-place:${biome}:${point.id}`),
  );
  const chosenRoom =
    preferred[rngInt(0, preferred.length - 1, placeRng)];
  if (!chosenRoom) {
    return null;
  }
  const spot =
    chosenRoom.spots[rngInt(0, chosenRoom.spots.length - 1, placeRng)];
  if (!spot) {
    return null;
  }

  return {
    id: `silent-trigger-${kind}-${chosenRoom.room.id}`,
    extractionId: point.id,
    kind,
    hint: silentTriggerHint(kind),
    roomId: chosenRoom.room.id,
    x: spot.x,
    y: spot.y,
    costCredits: kind === 'hacker' ? SILENT_HACKER_COST_CR : null,
    acceptedItems: kind === 'override' ? [...SILENT_OVERRIDE_ITEM_IDS] : [],
  };
}
