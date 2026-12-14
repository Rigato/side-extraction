/**
 * Props decorativos do setor (lote v4, F2) e hazards inflamáveis (WP0.3).
 *
 * Planejamento puro e determinístico: a mesma seed + sala produzem exatamente
 * os mesmos props. Nada aqui altera `solids`, `aiSolids` ou a colisão — são
 * imagens de cenário (armário, terminal, entulho, válvula, cabos, placa,
 * fumaça) e, na v0.3 do plano, barris explosivos e poças de óleo reativos.
 *
 * Regras de posicionamento:
 * - props de piso ficam com a base no piso da sala e são mantidos longe de
 *   portas, containers, inimigos e de outros props;
 * - cabos pendem logo abaixo do teto e placas ficam presas na parede;
 * - a sala de spawn não recebe props de piso nem hazards (leitura limpa);
 * - barris vêm antes das poças, que ficam perto de um barril quando possível.
 */
import { mulberry32, randomInt, type Rng } from '../../shared/rng';
import { seedForRoom } from '../../shared/procgen/seedMath';
import type { SectorLayout, SectorRoom } from '../../shared/sector';

/** Catálogo de props de piso (largura em px para o espaçamento). */
export const FLOOR_PROPS = [
  { key: 'prop_locker', width: 48 },
  { key: 'prop_terminal', width: 36 },
  { key: 'prop_barrel', width: 36 },
  { key: 'prop_rubble', width: 48 },
  { key: 'prop_valve', width: 16 },
  { key: 'prop_pipes', width: 48 },
] as const;

/** Props de teto/parede e fumaça ambiente. */
export const CEILING_PROP_KEYS = [
  'prop_cables',
  'prop_vent_duct',
  'prop_light_fixture',
] as const;
/** Alias histórico do primeiro prop de teto (compatibilidade de testes). */
export const CEILING_PROP_KEY = CEILING_PROP_KEYS[0];
export const WALL_PROP_KEY = 'prop_sign_industrial';
export const SMOKE_PROP_KEY = 'fx_smoke';

/* -------------------------------------------------------------------------- */
/* WP0.3: hazards inflamáveis (barris explosivos + poças de óleo)             */
/* -------------------------------------------------------------------------- */

export const BARREL_HAZARD_KEY = 'prop_barrel_explosive';
export const OIL_HAZARD_KEY = 'prop_oil_pool';

/**
 * Tamanhos lógicos espelhados do catálogo. O teste de `roomProps` compara com
 * `asset_catalog.json`, então qualquer mudança de arte quebra o teste em vez
 * de gerar posicionamento/colisão silenciosamente errados.
 */
export const HAZARD_PROP_SIZES = {
  [BARREL_HAZARD_KEY]: { width: 36, height: 48 },
  [OIL_HAZARD_KEY]: { width: 64, height: 12 },
} as const;

export type HazardPropKind = 'barrel' | 'oil';

/** Prop inflamável planejado (o `FireHazardSystem` consome na cena). */
export interface PlannedHazardProp {
  readonly id: string;
  readonly kind: HazardPropKind;
  readonly key: string;
  /** Centro horizontal do prop em px de mundo. */
  readonly x: number;
  /** Base no piso da sala em px de mundo (pivô de chão). */
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly roomId: string;
  /** Seed determinística do prop (queima/cadeia usam este valor). */
  readonly seed: number;
}

/** Margem mínima em relação à borda da sala (meio tile). */
const EDGE_MARGIN = 48;
/** Folga horizontal mínima de portas e containers. */
const DOOR_CLEARANCE = 40;
const CONTAINER_CLEARANCE = 34;
const PROP_CLEARANCE = 18;
/** Grade de quantização: 12 px (1/4 do tile) mantém tudo alinhado. */
const GRID = 12;

export type RoomPropLayer = 'floor' | 'ceiling' | 'wall' | 'smoke';

export interface PlannedRoomProp {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly roomId: string;
  readonly layer: RoomPropLayer;
}

interface FloorPlacement {
  x: number;
  width: number;
}

function floorRate(room: SectorRoom): number {
  switch (room.kind) {
    case 'vault':
      return 3;
    case 'hall':
    case 'walkway':
      return 2;
    case 'corridor':
      return 1;
    case 'shaft':
    case 'extraction':
      return 1;
    default:
      return 0;
  }
}

function quantize(value: number, min: number, max: number): number {
  const snapped = Math.round(value / GRID) * GRID;
  return Math.min(max, Math.max(min, snapped));
}

function overlapsDoorway(room: SectorRoom, x: number, halfWidth: number): boolean {
  return room.doorways.some((doorway) => {
    const center = doorway.x + doorway.width / 2;
    const limit = doorway.width / 2 + halfWidth + DOOR_CLEARANCE;
    return Math.abs(center - x) < limit;
  });
}

function overlapsContainer(layout: SectorLayout, roomId: string, x: number, halfWidth: number): boolean {
  return layout.containers.some((container) => {
    if (container.roomId !== roomId) {
      return false;
    }
    const center = container.x + 24;
    return Math.abs(center - x) < 24 + halfWidth + CONTAINER_CLEARANCE;
  });
}

function overlapsEnemy(layout: SectorLayout, roomId: string, x: number, halfWidth: number): boolean {
  return layout.enemySpawns.some((spawn) => {
    if (spawn.roomId !== roomId) {
      return false;
    }
    return Math.abs(spawn.x - x) < halfWidth + 44;
  });
}

function overlapsExtraction(
  layout: SectorLayout,
  roomId: string,
  x: number,
  halfWidth: number,
): boolean {
  return layout.extractionPoints.some((point) => {
    if (point.roomId !== roomId) {
      return false;
    }
    return Math.abs(point.x - x) < halfWidth + 40;
  });
}

function fitsFloor(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
  placed: readonly FloorPlacement[],
): boolean {
  if (overlapsDoorway(room, x, halfWidth)) {
    return false;
  }
  if (overlapsContainer(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (overlapsEnemy(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (overlapsExtraction(layout, room.id, x, halfWidth)) {
    return false;
  }
  return placed.every(
    (other) =>
      Math.abs(other.x - x) >= other.width / 2 + halfWidth + PROP_CLEARANCE,
  );
}

function planFloorProps(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  out: PlannedRoomProp[],
): FloorPlacement[] {
  const count = floorRate(room);
  const floorTop = room.bounds.y + room.bounds.height - 48;
  const placed: FloorPlacement[] = [];
  if (count === 0) {
    return placed;
  }

  for (let index = 0; index < count; index += 1) {
    const prop = FLOOR_PROPS[randomInt(0, FLOOR_PROPS.length - 1, rng)];
    if (!prop) {
      continue;
    }

    const halfWidth = prop.width / 2;
    const minX = room.bounds.x + EDGE_MARGIN + halfWidth;
    const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN - halfWidth;
    if (maxX < minX) {
      continue;
    }

    let chosen: number | null = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const candidate = quantize(minX + rng() * (maxX - minX), minX, maxX);
      if (fitsFloor(layout, room, candidate, halfWidth, placed)) {
        chosen = candidate;
        break;
      }
    }

    if (chosen === null) {
      continue;
    }

    placed.push({ x: chosen, width: prop.width });
    out.push({
      key: prop.key,
      x: chosen,
      y: floorTop,
      depth: 1,
      roomId: room.id,
      layer: 'floor',
    });
  }

  return placed;
}

function planCeilingProp(
  room: SectorRoom,
  rng: Rng,
  out: PlannedRoomProp[],
): void {
  if (room.kind === 'corridor' || room.kind === 'extraction') {
    return;
  }

  const y = room.bounds.y + 48;
  const minX = room.bounds.x + EDGE_MARGIN;
  const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN;
  if (maxX <= minX) {
    return;
  }

  const x = quantize(minX + rng() * (maxX - minX), minX, maxX);
  const key = CEILING_PROP_KEYS[randomInt(0, CEILING_PROP_KEYS.length - 1, rng)] ?? CEILING_PROP_KEY;
  out.push({
    key,
    x,
    y,
    depth: 0.8,
    roomId: room.id,
    layer: 'ceiling',
  });
}

function planWallProp(
  room: SectorRoom,
  rng: Rng,
  floorPlacements: readonly FloorPlacement[],
  out: PlannedRoomProp[],
): void {
  if (room.kind === 'corridor' || room.kind === 'shaft') {
    return;
  }

  const left = room.bounds.x + 36;
  const right = room.bounds.x + room.bounds.width - 36;
  const x = rng() < 0.5 ? left : right;
  const y = room.bounds.y + room.bounds.height - 48 - 96;

  const blocked = floorPlacements.some(
    (placement) => Math.abs(placement.x - x) < placement.width / 2 + 24,
  );
  if (blocked) {
    return;
  }

  out.push({
    key: WALL_PROP_KEY,
    x,
    y,
    depth: 1.1,
    roomId: room.id,
    layer: 'wall',
  });
}

function planSmoke(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  floorPlacements: readonly FloorPlacement[],
  out: PlannedRoomProp[],
): void {
  if (room.kind !== 'vault' && room.kind !== 'extraction' && room.kind !== 'shaft') {
    return;
  }

  const floorTop = room.bounds.y + room.bounds.height - 48;
  const minX = room.bounds.x + EDGE_MARGIN;
  const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN;
  if (maxX <= minX) {
    return;
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const x = quantize(minX + rng() * (maxX - minX), minX, maxX);
    const blocked =
      overlapsDoorway(room, x, 12) ||
      overlapsContainer(layout, room.id, x, 12) ||
      overlapsExtraction(layout, room.id, x, 12) ||
      floorPlacements.some((placement) => Math.abs(placement.x - x) < 40);
    if (blocked) {
      continue;
    }

    out.push({
      key: SMOKE_PROP_KEY,
      x,
      y: floorTop,
      depth: 0.9,
      roomId: room.id,
      layer: 'smoke',
    });
    return;
  }
}

/**
 * Plano determinístico de props para todas as salas do setor. Salas sem
 * `kind` conhecido (stitches viram `corridor`) seguem as mesmas regras.
 */
export function planRoomProps(layout: SectorLayout): PlannedRoomProp[] {
  const out: PlannedRoomProp[] = [];

  for (const room of layout.rooms) {
    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:props`));
    const floorPlacements = planFloorProps(layout, room, rng, out);
    planCeilingProp(room, rng, out);
    planWallProp(room, rng, floorPlacements, out);
    planSmoke(layout, room, rng, floorPlacements, out);
  }

  return out;
}

/* -------------------------------------------------------------------------- */
/* WP0.3: planejamento determinístico dos hazards inflamáveis                 */
/* -------------------------------------------------------------------------- */

/** Quantidade de barris explosivos por tipo de sala (0 = sala sem hazards). */
function hazardBarrelCount(room: SectorRoom): number {
  switch (room.kind) {
    case 'vault':
    case 'hall':
      return 2;
    case 'walkway':
    case 'corridor':
    case 'extraction':
      return 1;
    default:
      // Spawn fica limpo; poços são profundos demais para maquinário.
      return 0;
  }
}

function distanceToSpawn(layout: SectorLayout, room: SectorRoom, x: number): boolean {
  if (layout.spawn.y < room.bounds.y || layout.spawn.y > room.bounds.y + room.bounds.height) {
    return false;
  }
  return Math.abs(layout.spawn.x - x) < 160;
}

/** Largura lógica de um prop de piso decorativo (para não sobrepor hazard). */
function floorDecorWidth(key: string): number {
  const entry = FLOOR_PROPS.find((prop) => prop.key === key);
  return entry ? entry.width : 24;
}

/** Barreira completa: portas, containers, inimigos, extração e spawn. */
function fitsHazard(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
  placed: readonly FloorPlacement[],
  clearance = PROP_CLEARANCE,
  decor: readonly PlannedRoomProp[] = [],
): boolean {
  if (overlapsDoorway(room, x, halfWidth)) {
    return false;
  }
  if (overlapsContainer(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (overlapsEnemy(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (overlapsExtraction(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (distanceToSpawn(layout, room, x)) {
    return false;
  }
  if (
    decor.some(
      (prop) =>
        Math.abs(prop.x - x) < halfWidth + floorDecorWidth(prop.key) / 2 + 12,
    )
  ) {
    return false;
  }
  return placed.every(
    (other) =>
      Math.abs(other.x - x) >= other.width / 2 + halfWidth + clearance,
  );
}

function pickHazardX(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  halfWidth: number,
  placed: readonly FloorPlacement[],
  clearance: number,
  decor: readonly PlannedRoomProp[],
): number | null {
  const minX = room.bounds.x + EDGE_MARGIN + halfWidth;
  const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN - halfWidth;
  if (maxX < minX) {
    return null;
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = quantize(minX + rng() * (maxX - minX), minX, maxX);
    if (fitsHazard(layout, room, candidate, halfWidth, placed, clearance, decor)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Plano determinístico de barris explosivos e poças de óleo.
 *
 * Stream de RNG próprio (`<sala>:hazards`) — não altera a posição dos props
 * decorativos existentes. Barris vêm primeiro; as poças ficam perto de um
 * barril (para a cadeia) ou num trecho livre do corredor, sempre longe de
 * portas, containers, inimigos, extração e do spawn.
 */
export function planHazardProps(layout: SectorLayout): PlannedHazardProp[] {
  const out: PlannedHazardProp[] = [];

  const decorByRoom = new Map<string, PlannedRoomProp[]>();
  for (const prop of planRoomProps(layout)) {
    if (prop.layer !== 'floor') {
      continue;
    }
    const list = decorByRoom.get(prop.roomId) ?? [];
    list.push(prop);
    decorByRoom.set(prop.roomId, list);
  }

  for (const room of layout.rooms) {
    const barrels = hazardBarrelCount(room);
    if (barrels === 0) {
      continue;
    }

    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:hazards`));
    const floorTop = room.bounds.y + room.bounds.height - 48;
    const placed: FloorPlacement[] = [];
    const decor = decorByRoom.get(room.id) ?? [];
    const barrelSize = HAZARD_PROP_SIZES[BARREL_HAZARD_KEY];

    let barrelCount = 0;
    for (let index = 0; index < barrels; index += 1) {
      const x = pickHazardX(
        layout,
        room,
        rng,
        barrelSize.width / 2,
        placed,
        PROP_CLEARANCE,
        decor,
      );
      if (x === null) {
        continue;
      }

      placed.push({ x, width: barrelSize.width });
      out.push({
        id: `hazard-barrel-${room.id}-${barrelCount}`,
        kind: 'barrel',
        key: BARREL_HAZARD_KEY,
        x,
        y: floorTop,
        width: barrelSize.width,
        height: barrelSize.height,
        roomId: room.id,
        seed: randomInt(0, 0xffffffff, rng),
      });
      barrelCount += 1;
    }

    if (barrelCount === 0) {
      continue;
    }

    const oilSize = HAZARD_PROP_SIZES[OIL_HAZARD_KEY];
    const oilHalfWidth = oilSize.width / 2;
    const oilCount = rng() < 0.55 ? 2 : 1;
    let oilPlaced = 0;

    for (let index = 0; index < oilCount; index += 1) {
      let x: number | null = null;

      // 80% das poças nascem encostadas a um barril (propagação legível).
      if (rng() < 0.8) {
        const anchor = placed[randomInt(0, placed.length - 1, rng)];
        if (anchor) {
          const side = rng() < 0.5 ? -1 : 1;
          const gap = 10 + rng() * 34;
          const minX = room.bounds.x + EDGE_MARGIN + oilHalfWidth;
          const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN - oilHalfWidth;
          const raw = anchor.x + side * (anchor.width / 2 + oilHalfWidth + gap);
          if (maxX >= minX) {
            const candidate = quantize(raw, minX, maxX);
            if (fitsHazard(layout, room, candidate, oilHalfWidth, placed, 10, decor)) {
              x = candidate;
            }
          }
        }
      }

      if (x === null) {
        x = pickHazardX(layout, room, rng, oilHalfWidth, placed, 10, decor);
      }
      if (x === null) {
        continue;
      }

      placed.push({ x, width: oilSize.width });
      out.push({
        id: `hazard-oil-${room.id}-${oilPlaced}`,
        kind: 'oil',
        key: OIL_HAZARD_KEY,
        x,
        y: floorTop,
        width: oilSize.width,
        height: oilSize.height,
        roomId: room.id,
        seed: randomInt(0, 0xffffffff, rng),
      });
      oilPlaced += 1;
    }
  }

  return out;
}
