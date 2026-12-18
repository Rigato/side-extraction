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
import {
  biomeOf,
  ceilingPropsForBiome,
  floorPropsForBiome,
  wallPropsForBiome,
  type BiomeId,
} from '../../shared/biomes';
import {
  generateBiomeHazardZones,
  type BiomeHazardZoneDefinition,
} from '../../shared/biomeHazardMath';
import { mulberry32, randomInt, shuffle, type Rng } from '../../shared/rng';
import { seedForRoom } from '../../shared/procgen/seedMath';
import {
  deriveRoomTheme,
  deriveStitchProfile,
  getRoomTheme,
  isRoomThemeId,
  type RoomThemeId,
  type StitchProfileId,
} from '../../shared/procgen/roomTheme';
import {
  deriveSilentTrigger,
  type SilentTriggerPlan,
} from '../../shared/silentExtractionMath';
import { solidTileKind, type SectorLayout, type SectorRoom } from '../../shared/sector';

/** Catálogo de props de piso (largura em px para o espaçamento). */
export const FLOOR_PROPS = [
  { key: 'prop_locker', width: 48 },
  { key: 'prop_terminal', width: 36 },
  { key: 'prop_barrel', width: 36 },
  { key: 'prop_rubble', width: 48 },
  { key: 'prop_valve', width: 16 },
  { key: 'prop_pipes', width: 48 },
] as const;

/**
 * Tamanhos lógicos espelhados do catálogo para todos os props decorativos
 * (inclui os lotes P2-C dos novos biomas). Usado no espaçamento/clearance;
 * o teste de `roomProps` compara com `asset_catalog.json`.
 */
export const ROOM_PROP_SIZES = {
  prop_locker: { width: 48, height: 64 },
  prop_terminal: { width: 36, height: 40 },
  prop_barrel: { width: 36, height: 48 },
  prop_rubble: { width: 48, height: 24 },
  prop_valve: { width: 16, height: 24 },
  prop_pipes: { width: 48, height: 24 },
  prop_cables: { width: 48, height: 24 },
  prop_vent_duct: { width: 48, height: 24 },
  prop_light_fixture: { width: 48, height: 12 },
  prop_sign_industrial: { width: 24, height: 16 },
  prop_crate: { width: 48, height: 48 },
  prop_mall_kiosk: { width: 52, height: 44 },
  prop_mall_neon_sign: { width: 48, height: 22 },
  prop_mall_mannequin: { width: 22, height: 46 },
  prop_metro_turnstile: { width: 32, height: 36 },
  prop_metro_car_wreck: { width: 96, height: 54 },
  prop_labs_cryo_pod: { width: 36, height: 60 },
  prop_labs_console: { width: 44, height: 42 },
  fx_smoke: { width: 24, height: 32 },
} as const;

type FloorPropSpec = { readonly key: string; readonly width: number };

/**
 * P6.5/WP1: `prop_crate` permanece apenas como chave de container real no
 * catálogo; nunca pode ser instanciado como prop decorativo (mesmo que alguma
 * lista legada volte a contê-lo).
 */
const FORBIDDEN_DECORATIVE_KEYS: ReadonlySet<string> = new Set(['prop_crate']);

function isDecorativeKeyAllowed(key: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(ROOM_PROP_SIZES, key) &&
    !FORBIDDEN_DECORATIVE_KEYS.has(key)
  );
}

function decorativePropHeight(key: string): number {
  return ROOM_PROP_SIZES[key as keyof typeof ROOM_PROP_SIZES]?.height ?? 48;
}

function floorSpecs(keys: readonly string[]): readonly FloorPropSpec[] {
  return keys.filter(isDecorativeKeyAllowed).map((key) => ({
    key,
    width: ROOM_PROP_SIZES[key as keyof typeof ROOM_PROP_SIZES]?.width ?? 24,
  }));
}

const BIOME_FLOOR_PROPS: Readonly<Record<BiomeId, readonly FloorPropSpec[]>> = {
  industrial: FLOOR_PROPS.filter((prop) => isDecorativeKeyAllowed(prop.key)),
  mall: floorSpecs(floorPropsForBiome('mall')),
  metro: floorSpecs(floorPropsForBiome('metro')),
  labs: floorSpecs(floorPropsForBiome('labs')),
};

const BIOME_CEILING_PROPS: Readonly<Record<BiomeId, readonly string[]>> = {
  industrial: ['prop_cables', 'prop_vent_duct', 'prop_light_fixture'],
  mall: ceilingPropsForBiome('mall'),
  metro: ceilingPropsForBiome('metro'),
  labs: ceilingPropsForBiome('labs'),
};

const BIOME_WALL_PROPS: Readonly<Record<BiomeId, readonly string[]>> = {
  industrial: ['prop_sign_industrial'],
  mall: wallPropsForBiome('mall'),
  metro: wallPropsForBiome('metro'),
  labs: wallPropsForBiome('labs'),
};

/** Pistas visuais opcionais (tint/emissivo) dos props P2-C. */
const PROP_VISUALS: Readonly<
  Record<string, { readonly tint?: number; readonly light?: 'fixture' | 'terminal' }>
> = {
  prop_mall_neon_sign: { tint: 0x9fe9dc, light: 'fixture' },
  prop_labs_cryo_pod: { tint: 0x9fdfe8, light: 'terminal' },
  prop_labs_console: { tint: 0x8ad8e6, light: 'terminal' },
};

function visualFor(key: string): { readonly tint?: number; readonly light?: 'fixture' | 'terminal' } {
  return PROP_VISUALS[key] ?? {};
}

/** P6.2/WP3: tema efetivo da sala (usa `room.theme` ou deriva determinístico). */
export function resolveRoomTheme(
  seed: number,
  room: SectorRoom,
  biome: BiomeId = 'industrial',
): RoomThemeId {
  return isRoomThemeId(room.theme)
    ? room.theme
    : deriveRoomTheme(seed, room.id, room.templateId, biome);
}

function isStitchCorridor(room: SectorRoom): boolean {
  return room.kind === 'corridor' && room.id.startsWith('stitch-');
}

function stitchProfileFor(
  seed: number,
  room: SectorRoom,
): StitchProfileId | undefined {
  if (!isStitchCorridor(room)) {
    return undefined;
  }
  return room.stitchProfile ?? deriveStitchProfile(seed, room.id);
}

function validPropKeys(keys: readonly string[]): string[] {
  return keys.filter(isDecorativeKeyAllowed);
}

function themedFloorSpecs(themeId: RoomThemeId, fallback: readonly FloorPropSpec[]): readonly FloorPropSpec[] {
  const keys = validPropKeys(getRoomTheme(themeId).floorProps);
  if (keys.length === 0) {
    return fallback;
  }
  return keys.map((key) => ({
    key,
    width: ROOM_PROP_SIZES[key as keyof typeof ROOM_PROP_SIZES]?.width ?? 24,
  }));
}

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
/** P6.5/WP1: folga horizontal mínima contra hazards/gatilhos/sólidos no piso. */
const HAZARD_CLEARANCE = PROP_CLEARANCE;
const SILENT_TRIGGER_HALF_WIDTH = 18;

export type RoomPropLayer = 'floor' | 'ceiling' | 'wall' | 'smoke';

export interface PlannedRoomProp {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly roomId: string;
  readonly layer: RoomPropLayer;
  /** WP2.3: leve tint/emissivo dos props novos (ex.: neon, consoles). */
  readonly tint?: number;
  /** WP2.3: ponto de luz auxiliar derivado do prop (luminária/terminal). */
  readonly light?: 'fixture' | 'terminal';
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

/** P6.2/WP3: escotilhas verticais não exigem a folga lateral extra de portas de piso. */
function overlapsHazardDoorway(
  room: SectorRoom,
  x: number,
  halfWidth: number,
): boolean {
  return room.doorways.some((doorway) => {
    const verticalHatch = doorway.side === 'top' || doorway.side === 'bottom';
    const clearance = verticalHatch ? 0 : DOOR_CLEARANCE;
    const center = doorway.x + doorway.width / 2;
    const limit = doorway.width / 2 + halfWidth + clearance;
    return Math.abs(center - x) < limit;
  });
}

function overlapsContainer(layout: SectorLayout, room: SectorRoom, x: number, halfWidth: number): boolean {
  const floorTop = room.bounds.y + room.bounds.height - 48;
  return layout.containers.some((container) => {
    if (container.roomId !== room.id) {
      return false;
    }
    // WP4.9: containers em mezaninos/plataformas elevados não colidem com
    // props de piso; só bloqueiam o piso quando o corpo 48×48 o alcança.
    if (container.y + 48 <= floorTop - 64) {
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

/** Inimigos elevados (mezanino/plataforma) não ocupam o corredor de piso do hazard. */
function overlapsFloorEnemy(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
): boolean {
  const floorTop = room.bounds.y + room.bounds.height - 48;
  return layout.enemySpawns.some((spawn) => {
    if (spawn.roomId !== room.id) {
      return false;
    }
    if (Math.abs(spawn.y - floorTop) > 96) {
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

interface FloorPlacementContext {
  readonly hazardsByRoom: ReadonlyMap<string, readonly PlannedHazardProp[]>;
  readonly biomeZonesByRoom: ReadonlyMap<string, readonly BiomeHazardZoneDefinition[]>;
  readonly silentTrigger: SilentTriggerPlan | null;
}

function overlapsPlannedHazards(
  hazards: readonly PlannedHazardProp[] | undefined,
  x: number,
  halfWidth: number,
): boolean {
  if (!hazards || hazards.length === 0) {
    return false;
  }
  return hazards.some((hazard) => {
    const hazardHalf = hazard.width / 2;
    return (
      Math.abs(hazard.x - x) <
      halfWidth + hazardHalf + HAZARD_CLEARANCE
    );
  });
}

function overlapsBiomeHazardZones(
  zones: readonly BiomeHazardZoneDefinition[] | undefined,
  x: number,
  halfWidth: number,
): boolean {
  if (!zones || zones.length === 0) {
    return false;
  }
  return zones.some((zone) => {
    const zoneHalf = Math.max(zone.widthPx, zone.radiusPx * 2) / 2;
    return (
      Math.abs(zone.x - x) <
      halfWidth + zoneHalf + PROP_CLEARANCE
    );
  });
}

function overlapsSilentTrigger(
  trigger: SilentTriggerPlan | null,
  roomId: string,
  x: number,
  halfWidth: number,
): boolean {
  if (!trigger || trigger.roomId !== roomId) {
    return false;
  }
  return (
    Math.abs(trigger.x - x) <
    halfWidth + SILENT_TRIGGER_HALF_WIDTH + PROP_CLEARANCE
  );
}

function isStructuralWall(room: SectorRoom, solid: { x: number; y: number; width: number }): boolean {
  return (
    solid.x === room.bounds.x ||
    solid.x + solid.width === room.bounds.x + room.bounds.width ||
    solid.y === room.bounds.y
  );
}

/**
 * P6.5/WP1: sólidos internos de cobertura (`wall`/`halfCover`) bloqueiam a
 * posição do prop decorativo de piso com folga horizontal mínima. Paredes-limite
 * estruturais (laterais/teto) ficam de fora para não esvaziar corredores.
 */
function overlapsInteriorCoverSolid(
  room: SectorRoom,
  x: number,
  halfWidth: number,
  height: number,
): boolean {
  const floorTop = room.bounds.y + room.bounds.height - 48;
  const left = x - halfWidth - PROP_CLEARANCE;
  const right = x + halfWidth + PROP_CLEARANCE;
  const top = floorTop - Math.max(1, height);
  return room.solids.some((solid) => {
    const coverLike =
      solid.halfCover === true ||
      (solidTileKind(solid) === 'wall' && !isStructuralWall(room, solid));
    if (!coverLike || solid.width <= 0 || solid.height <= 0) {
      return false;
    }
    return (
      solid.x < right &&
      solid.x + solid.width > left &&
      solid.y < floorTop &&
      solid.y + solid.height > top
    );
  });
}

function fitsFloor(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
  height: number,
  placed: readonly FloorPlacement[],
  context: FloorPlacementContext,
): boolean {
  if (overlapsDoorway(room, x, halfWidth)) {
    return false;
  }
  // P6.2/WP3: mantém a bacia de hazard livre para óleo/barril/poça.
  if (
    (room.features ?? []).some(
      (feature) =>
        feature.kind === 'hazard_basin' &&
        x + halfWidth > feature.x - 12 &&
        x - halfWidth < feature.x + feature.width + 12,
    )
  ) {
    return false;
  }
  if (overlapsContainer(layout, room, x, halfWidth)) {
    return false;
  }
  if (overlapsFloorEnemy(layout, room, x, halfWidth)) {
    return false;
  }
  if (overlapsExtraction(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (distanceToSpawn(layout, room, x)) {
    return false;
  }
  if (overlapsPlannedHazards(context.hazardsByRoom.get(room.id), x, halfWidth)) {
    return false;
  }
  if (overlapsBiomeHazardZones(context.biomeZonesByRoom.get(room.id), x, halfWidth)) {
    return false;
  }
  if (overlapsSilentTrigger(context.silentTrigger, room.id, x, halfWidth)) {
    return false;
  }
  if (overlapsInteriorCoverSolid(room, x, halfWidth, height)) {
    return false;
  }
  return placed.every(
    (other) =>
      Math.abs(other.x - x) >= other.width / 2 + halfWidth + PROP_CLEARANCE,
  );
}

function fitsStitchPipe(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
  height: number,
  context: FloorPlacementContext,
): boolean {
  if (room.doorways.some((doorway) => {
    const center = doorway.x + doorway.width / 2;
    return Math.abs(center - x) <= DOOR_CLEARANCE;
  })) {
    return false;
  }
  if (
    (room.features ?? []).some(
      (feature) =>
        feature.kind === 'hazard_basin' &&
        x + halfWidth > feature.x - 12 &&
        x - halfWidth < feature.x + feature.width + 12,
    )
  ) {
    return false;
  }
  if (
    overlapsContainer(layout, room, x, halfWidth) ||
    overlapsFloorEnemy(layout, room, x, halfWidth) ||
    overlapsExtraction(layout, room.id, x, halfWidth) ||
    distanceToSpawn(layout, room, x) ||
    overlapsPlannedHazards(context.hazardsByRoom.get(room.id), x, halfWidth) ||
    overlapsBiomeHazardZones(context.biomeZonesByRoom.get(room.id), x, halfWidth) ||
    overlapsSilentTrigger(context.silentTrigger, room.id, x, halfWidth) ||
    overlapsInteriorCoverSolid(room, x, halfWidth, height)
  ) {
    return false;
  }
  return true;
}

interface FloorDeckState {
  readonly deck: readonly FloorPropSpec[];
  next: number;
}

function planFloorProps(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  out: PlannedRoomProp[],
  biome: BiomeId,
  deckState: FloorDeckState | null,
  themeId: RoomThemeId,
  context: FloorPlacementContext,
): FloorPlacement[] {
  const count = floorRate(room);
  const floorTop = room.bounds.y + room.bounds.height - 48;
  const placed: FloorPlacement[] = [];
  if (count === 0) {
    return placed;
  }
  const floorProps = BIOME_FLOOR_PROPS[biome];
  const themeProps = themedFloorSpecs(themeId, floorProps);

  for (let index = 0; index < count; index += 1) {
    // Novos biomas usam um baralho embaralhado pela seed (garante que cada
    // prop do perfil do bioma apareça no setor) enquanto houver cartas do
    // perfil base; depois disso cada sala consome o tema (`ROOM_THEMES`).
    // O industrial mantém o sorteio legado, agora ponderado pelo tema.
    // Os primeiros props colocados do setor esgotam o baralho base do bioma
    // (todos os props-assinatura aparecem); depois cada sala consome o tema.
    const useBiomeDeck =
      deckState !== null && deckState.next < deckState.deck.length;
    let prop: FloorPropSpec | undefined;
    if (useBiomeDeck && deckState) {
      prop = deckState.deck[deckState.next % deckState.deck.length];
    } else if (themeProps.length > 0) {
      prop = themeProps[randomInt(0, themeProps.length - 1, rng)];
    } else if (deckState) {
      prop = deckState.deck[deckState.next % deckState.deck.length];
    } else {
      prop = floorProps[randomInt(0, floorProps.length - 1, rng)];
    }
    if (!prop || !isDecorativeKeyAllowed(prop.key)) {
      continue;
    }

    const halfWidth = prop.width / 2;
    const height = decorativePropHeight(prop.key);
    const minX = room.bounds.x + EDGE_MARGIN + halfWidth;
    const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN - halfWidth;
    if (maxX < minX) {
      continue;
    }

    let chosen: number | null = null;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = quantize(minX + rng() * (maxX - minX), minX, maxX);
      if (fitsFloor(layout, room, candidate, halfWidth, height, placed, context)) {
        chosen = candidate;
        break;
      }
    }
    if (chosen === null) {
      // P6.5/WP1: fallback determinístico em grade quando todas as tentativas
      // aleatórias caem em áreas bloqueadas por hazards/cobertura.
      const mid = (minX + maxX) / 2;
      const candidates: number[] = [];
      for (let value = minX; value <= maxX; value += GRID) {
        const candidate = quantize(value, minX, maxX);
        if (!candidates.includes(candidate)) {
          candidates.push(candidate);
        }
      }
      const last = quantize(maxX, minX, maxX);
      if (!candidates.includes(last)) {
        candidates.push(last);
      }
      candidates.sort(
        (a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b,
      );
      chosen =
        candidates.find((candidate) =>
          fitsFloor(layout, room, candidate, halfWidth, height, placed, context),
        ) ?? null;
    }

    if (chosen === null) {
      continue;
    }

    if (useBiomeDeck && deckState) {
      deckState.next += 1;
    }
    placed.push({ x: chosen, width: prop.width });
    out.push({
      key: prop.key,
      x: chosen,
      y: floorTop,
      depth: 1,
      roomId: room.id,
      layer: 'floor',
      ...visualFor(prop.key),
    });
  }

  return placed;
}

/** P6.2/WP3: 1 luminária a cada 8–10 tiles (`ceilingLightSpacingTiles`). */
export function ceilingLightCountForRoom(
  room: SectorRoom,
  themeId: RoomThemeId,
): number {
  const meta = getRoomTheme(themeId);
  const spacingTiles = Math.min(10, Math.max(8, meta.ceilingLightSpacingTiles));
  const widthTiles = Math.max(1, Math.round(room.bounds.width / 48));
  return Math.max(1, Math.round(widthTiles / spacingTiles));
}

function planCeilingProps(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  out: PlannedRoomProp[],
  biome: BiomeId,
  themeId: RoomThemeId,
): void {
  const y = room.bounds.y + 48;
  const minX = room.bounds.x + Math.min(EDGE_MARGIN, room.bounds.width / 2);
  const maxX = room.bounds.x + room.bounds.width - Math.min(EDGE_MARGIN, room.bounds.width / 2);
  if (maxX <= minX) {
    return;
  }

  const meta = getRoomTheme(themeId);
  const lightCount = ceilingLightCountForRoom(room, themeId);
  const fixtureXs: number[] = [];
  for (let index = 0; index < lightCount; index += 1) {
    const raw = room.bounds.x + ((index + 0.5) / lightCount) * room.bounds.width;
    const x = quantize(raw, minX, maxX);
    fixtureXs.push(x);
    out.push({
      key: 'prop_light_fixture',
      x,
      y,
      depth: 0.8,
      roomId: room.id,
      layer: 'ceiling',
      ...visualFor('prop_light_fixture'),
    });
  }

  const profile = stitchProfileFor(layout.seed, room);
  if (profile === 'bulkhead' || profile === 'tactical') {
    // Assinaturas enxutas: luminária + placa (bulkhead) / luminária + meia-cobertura (tactical).
    return;
  }

  const themeCeiling = validPropKeys(meta.ceilingProps).filter(
    (key) => key !== 'prop_light_fixture',
  );
  const biomeCeiling = BIOME_CEILING_PROPS[biome].filter(
    (key) => key !== 'prop_light_fixture',
  );
  const ceilingProps = themeCeiling.length > 0 ? themeCeiling : biomeCeiling;
  if (ceilingProps.length === 0) {
    return;
  }

  let x: number | null = null;
  if (profile === 'technical') {
    x = quantize(
      room.bounds.x + room.bounds.width * 0.25,
      minX,
      maxX,
    );
    if (fixtureXs.some((fixtureX) => Math.abs(fixtureX - x!) < 24)) {
      x = quantize(room.bounds.x + room.bounds.width * 0.75, minX, maxX);
    }
  } else {
    let attempts = 0;
    while (attempts < 6) {
      attempts += 1;
      const candidate = quantize(minX + rng() * (maxX - minX), minX, maxX);
      if (fixtureXs.every((fixtureX) => Math.abs(fixtureX - candidate) >= 36)) {
        x = candidate;
        break;
      }
    }
  }
  if (x === null) {
    return;
  }

  const key =
    profile === 'technical'
      ? ceilingProps.includes('prop_cables')
        ? 'prop_cables'
        : ceilingProps[0] ?? CEILING_PROP_KEY
      : ceilingProps[randomInt(0, ceilingProps.length - 1, rng)] ?? CEILING_PROP_KEY;
  out.push({
    key,
    x,
    y,
    depth: 0.8,
    roomId: room.id,
    layer: 'ceiling',
    ...visualFor(key),
  });
}

function planWallProp(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  floorPlacements: readonly FloorPlacement[],
  out: PlannedRoomProp[],
  biome: BiomeId,
  themeId: RoomThemeId,
): void {
  if (room.kind === 'shaft') {
    return;
  }

  const profile = stitchProfileFor(layout.seed, room);
  if (room.kind === 'corridor') {
    if (profile === 'bulkhead') {
      // Placa direcional obrigatória no bulkhead/airlock.
    } else if (profile !== undefined) {
      if (rng() >= 0.45) {
        return;
      }
    } else if (rng() >= 0.5) {
      return;
    }
  }

  const meta = getRoomTheme(themeId);
  const themeWalls = validPropKeys(meta.wallProps);
  const wallProps = themeWalls.length > 0 ? themeWalls : BIOME_WALL_PROPS[biome];
  if (wallProps.length === 0) {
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

  const key =
    profile === 'bulkhead'
      ? wallProps.includes('prop_sign_industrial')
        ? 'prop_sign_industrial'
        : wallProps[0] ?? WALL_PROP_KEY
      : wallProps.length === 1
        ? (wallProps[0] ?? WALL_PROP_KEY)
        : (wallProps[randomInt(0, wallProps.length - 1, rng)] ?? WALL_PROP_KEY);
  out.push({
    key,
    x,
    y,
    depth: 1.1,
    roomId: room.id,
    layer: 'wall',
    ...visualFor(key),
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
      overlapsContainer(layout, room, x, 12) ||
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
 * P6.2/WP3: assinatura visual determinística dos corredores `stitch-*`.
 * O sólido de meia-cobertura do perfil `tactical` nasce no `sectorBuilder`;
 * aqui entram os props/fx de cena (luminária já vem de `planCeilingProps`).
 */
function planStitchProps(
  layout: SectorLayout,
  room: SectorRoom,
  out: PlannedRoomProp[],
  context: FloorPlacementContext,
): void {
  const profile = stitchProfileFor(layout.seed, room);
  if (profile !== 'technical') {
    return;
  }

  const floorTop = room.bounds.y + room.bounds.height - 48;
  const halfWidth = (ROOM_PROP_SIZES.prop_pipes?.width ?? 48) / 2;
  const height = decorativePropHeight('prop_pipes');
  const minX = room.bounds.x + EDGE_MARGIN + halfWidth;
  const maxX = room.bounds.x + room.bounds.width - EDGE_MARGIN - halfWidth;
  const centerX = quantize(
    room.bounds.x + room.bounds.width / 2,
    Math.min(minX, maxX),
    Math.max(minX, maxX),
  );
  let pipeX = centerX;
  if (!fitsStitchPipe(layout, room, pipeX, halfWidth, height, context)) {
    const candidates: number[] = [];
    for (let x = minX; x <= maxX; x += GRID) {
      const candidate = quantize(x, minX, maxX);
      if (!candidates.includes(candidate)) {
        candidates.push(candidate);
      }
    }
    candidates.sort(
      (a, b) => Math.abs(a - centerX) - Math.abs(b - centerX) || a - b,
    );
    const chosen = candidates.find((candidate) =>
      fitsStitchPipe(layout, room, candidate, halfWidth, height, context),
    );
    if (chosen !== undefined) {
      pipeX = chosen;
    }
  }
  out.push({
    key: 'prop_pipes',
    x: pipeX,
    y: floorTop,
    depth: 1,
    roomId: room.id,
    layer: 'floor',
    ...visualFor('prop_pipes'),
  });
  out.push({
    key: SMOKE_PROP_KEY,
    x: pipeX,
    y: floorTop,
    depth: 0.9,
    roomId: room.id,
    layer: 'smoke',
  });
}

/**
 * Plano determinístico de props para todas as salas do setor. Salas sem
 * `kind` conhecido (stitches viram `corridor`) seguem as mesmas regras.
 */
export function planRoomProps(layout: SectorLayout): PlannedRoomProp[] {
  const out: PlannedRoomProp[] = [];
  const biome = biomeOf(layout);
  const hazardsByRoom = new Map<string, PlannedHazardProp[]>();
  for (const hazard of planHazardPropsCore(layout)) {
    const list = hazardsByRoom.get(hazard.roomId) ?? [];
    list.push(hazard);
    hazardsByRoom.set(hazard.roomId, list);
  }
  const biomeZonesByRoom = new Map<string, BiomeHazardZoneDefinition[]>();
  for (const zone of generateBiomeHazardZones(layout)) {
    const list = biomeZonesByRoom.get(zone.roomId) ?? [];
    list.push(zone);
    biomeZonesByRoom.set(zone.roomId, list);
  }
  const silentTrigger = deriveSilentTrigger(layout);
  const context: FloorPlacementContext = {
    hazardsByRoom,
    biomeZonesByRoom,
    silentTrigger,
  };
  const deckState: FloorDeckState | null =
    biome === 'industrial'
      ? null
      : {
          deck: shuffle(
            BIOME_FLOOR_PROPS[biome],
            mulberry32(seedForRoom(layout.seed, `${biome}:floor-deck`)),
          ),
          next: 0,
        };

  for (const room of layout.rooms) {
    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:props`));
    const themeId = resolveRoomTheme(layout.seed, room, biome);
    const floorPlacements = isStitchCorridor(room)
      ? []
      : planFloorProps(
          layout,
          room,
          rng,
          out,
          biome,
          deckState,
          themeId,
          context,
        );
    planCeilingProps(layout, room, rng, out, biome, themeId);
    planWallProp(layout, room, rng, floorPlacements, out, biome, themeId);
    planStitchProps(layout, room, out, context);
    // A fumaça ambiente do lote industrial continua restrita a vault/extração/poço;
    // os corredores técnicos recebem `fx_smoke` pelo próprio perfil.
    if (biome === 'industrial') {
      planSmoke(layout, room, rng, floorPlacements, out);
    }
  }

  return out;
}

/*
 * P6.2/WP3: âncoras puras de névoa rasteira (`wispPoints`).
 * Preferem `hazard_basin`/poço/tubulações/vent conforme `wispAnchorKinds`
 * do tema da sala; caem no centro de salas legadas (vault/extração/poço/hall)
 * quando não há âncora física, mantendo o orçamento de 10 pontos do LightingSystem.
 */
export interface PlannedWispPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export function planWispPoints(layout: SectorLayout): PlannedWispPoint[] {
  const biome = biomeOf(layout);
  const props = planRoomProps(layout);
  const propsByRoom = new Map<string, PlannedRoomProp[]>();
  for (const prop of props) {
    const list = propsByRoom.get(prop.roomId) ?? [];
    list.push(prop);
    propsByRoom.set(prop.roomId, list);
  }

  const points: PlannedWispPoint[] = [];
  const usedIds = new Set<string>();
  const usedPositions: Array<{ x: number; y: number }> = [];
  const MAX_WISP_POINTS = 10;

  const addPoint = (id: string, x: number, y: number): boolean => {
    if (points.length >= MAX_WISP_POINTS || usedIds.has(id)) {
      return false;
    }
    if (usedPositions.some((point) => Math.abs(point.x - x) < 12 && Math.abs(point.y - y) < 12)) {
      return false;
    }
    usedIds.add(id);
    usedPositions.push({ x, y });
    points.push({ id, x, y });
    return true;
  };

  const orderedRooms = [
    ...layout.rooms.filter((room) => (room.features ?? []).some((feature) => feature.kind === 'hazard_basin')),
    ...layout.rooms.filter((room) => !(room.features ?? []).some((feature) => feature.kind === 'hazard_basin')),
  ];

  for (const room of orderedRooms) {
    if (points.length >= MAX_WISP_POINTS) {
      break;
    }
    const themeId = resolveRoomTheme(layout.seed, room, biome);
    const meta = getRoomTheme(themeId);
    const floorY = room.bounds.y + room.bounds.height - 34;
    const centerX = room.bounds.x + room.bounds.width / 2;
    const roomProps = propsByRoom.get(room.id) ?? [];
    const basinFeature = (room.features ?? []).find(
      (feature) => feature.kind === 'hazard_basin',
    );

    if (basinFeature) {
      const x = basinFeature.x + basinFeature.width / 2;
      if (addPoint(`wisp-${room.id}-hazard_basin`, x, floorY)) {
        continue;
      }
    }

    let anchored = false;
    for (const anchorKind of meta.wispAnchorKinds) {
      if (anchorKind === 'hazard_basin') {
        if (!basinFeature) {
          continue;
        }
        anchored = addPoint(
          `wisp-${room.id}-hazard_basin`,
          basinFeature.x + basinFeature.width / 2,
          floorY,
        );
      } else if (anchorKind === 'shaft') {
        if (room.kind !== 'shaft') {
          continue;
        }
        anchored = addPoint(`wisp-${room.id}-shaft`, centerX, floorY);
      } else if (anchorKind === 'pipes') {
        const pipe = roomProps.find((prop) => prop.key === 'prop_pipes');
        if (!pipe) {
          continue;
        }
        anchored = addPoint(`wisp-${room.id}-pipes`, pipe.x, floorY);
      } else if (anchorKind === 'vent') {
        const vent = roomProps.find(
          (prop) =>
            prop.key === 'prop_vent_duct' ||
            prop.key === 'prop_cables' ||
            prop.key === 'prop_mall_neon_sign',
        );
        if (!vent) {
          continue;
        }
        anchored = addPoint(`wisp-${room.id}-vent`, vent.x, floorY);
      }
      if (anchored) {
        break;
      }
    }
    if (anchored) {
      continue;
    }

    if (
      room.kind === 'vault' ||
      room.kind === 'extraction' ||
      room.kind === 'shaft' ||
      room.kind === 'hall'
    ) {
      addPoint(`wisp-${room.id}`, centerX, floorY);
    }
  }

  return points;
}

/* -------------------------------------------------------------------------- */
/* WP0.3: planejamento determinístico dos hazards inflamáveis                 */
/* -------------------------------------------------------------------------- */

/** Quantidade de barris explosivos por tipo de sala (industrial legado). */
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

function isTacticalHazardRoom(room: SectorRoom): boolean {
  return (
    room.kind === 'hall' ||
    room.kind === 'walkway' ||
    room.kind === 'extraction' ||
    room.kind === 'vault'
  );
}

function hazardBasinFeatureOf(room: SectorRoom) {
  return (room.features ?? []).find((feature) => feature.kind === 'hazard_basin');
}

function nonIndustrialBarrelChance(themeId: RoomThemeId): number {
  switch (themeId) {
    case 'utility':
    case 'security':
      return 0.5;
    case 'storage':
      return 0.4;
    case 'control':
      return 0.32;
    case 'medical':
    default:
      return 0.25;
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
  if (entry) {
    return entry.width;
  }
  const mirrored = ROOM_PROP_SIZES[key as keyof typeof ROOM_PROP_SIZES];
  return mirrored ? mirrored.width : 24;
}

/** Sólidos (paredes, coberturas e meia-coberturas) ocupam o volume do hazard. */
function overlapsRoomSolid(
  room: SectorRoom,
  x: number,
  halfWidth: number,
  height: number,
): boolean {
  const floorTop = room.bounds.y + room.bounds.height - 48;
  const left = x - halfWidth;
  const right = x + halfWidth;
  const top = floorTop - height;
  return room.solids.some(
    (solid) =>
      solid.width > 0 &&
      solid.height > 0 &&
      solid.x < right &&
      solid.x + solid.width > left &&
      solid.y < floorTop &&
      solid.y + solid.height > top,
  );
}

/** Barreira completa: portas, containers, inimigos, extração, spawn e sólidos. */
function fitsHazard(
  layout: SectorLayout,
  room: SectorRoom,
  x: number,
  halfWidth: number,
  height: number,
  placed: readonly FloorPlacement[],
  clearance = PROP_CLEARANCE,
  decor: readonly PlannedRoomProp[] = [],
): boolean {
  if (overlapsHazardDoorway(room, x, halfWidth)) {
    return false;
  }
  if (overlapsContainer(layout, room, x, halfWidth)) {
    return false;
  }
  if (overlapsFloorEnemy(layout, room, x, halfWidth)) {
    return false;
  }
  if (overlapsExtraction(layout, room.id, x, halfWidth)) {
    return false;
  }
  if (distanceToSpawn(layout, room, x)) {
    return false;
  }
  if (overlapsRoomSolid(room, x, halfWidth, height)) {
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

function hazardCandidateXs(
  room: SectorRoom,
  halfWidth: number,
  basin?: { readonly x: number; readonly width: number },
): number[] {
  const roomMin = room.bounds.x + EDGE_MARGIN + halfWidth;
  const roomMax = room.bounds.x + room.bounds.width - EDGE_MARGIN - halfWidth;
  const minX = basin ? Math.max(roomMin, basin.x) : roomMin;
  const maxX = basin ? Math.min(roomMax, basin.x + basin.width) : roomMax;
  if (maxX < minX) {
    return [];
  }

  const values = new Set<number>();
  const add = (value: number): void => {
    values.add(quantize(value, minX, maxX));
  };
  add(minX);
  add(maxX);
  add((minX + maxX) / 2);
  const gridStart = Math.ceil(minX / GRID) * GRID;
  for (let value = gridStart; value <= maxX; value += GRID) {
    add(value);
  }
  return [...values].sort((a, b) => a - b);
}

function gapToFeature(x: number, feature: { readonly x: number; readonly width: number }): number {
  const left = feature.x;
  const right = feature.x + feature.width;
  if (x < left) {
    return left - x;
  }
  if (x > right) {
    return x - right;
  }
  return 0;
}

function hazardCoverScore(room: SectorRoom, x: number, halfWidth: number): number {
  let coverScore = 64;
  for (const feature of room.features ?? []) {
    if (feature.kind !== 'cover' && feature.kind !== 'niche') {
      continue;
    }
    const physicalGap = Math.max(0, gapToFeature(x, feature) - halfWidth);
    coverScore = Math.min(coverScore, Math.min(64, Math.abs(physicalGap - 12)));
  }
  let doorScore = 48;
  for (const doorway of room.doorways) {
    const center = doorway.x + doorway.width / 2;
    const gap = Math.abs(center - x) - doorway.width / 2 - halfWidth;
    if (gap >= 0) {
      doorScore = Math.min(doorScore, Math.abs(gap - 44));
    }
  }
  return coverScore + doorScore * 0.35;
}

/**
 * Escolhe determinísticamente uma posição válida para hazard.
 * - `basin`: restringe o centro à região horizontal da feature `hazard_basin`
 *   e prefere o centro da bacia (óleo/barril obrigatórios do industrial).
 * - sem `basin`: prioriza coberturas (`cover`/`niche`) e gargalos de porta,
 *   mantendo o stream RNG da sala para variar entre seeds.
 */
function pickHazardXSmart(
  layout: SectorLayout,
  room: SectorRoom,
  rng: Rng,
  halfWidth: number,
  height: number,
  placed: readonly FloorPlacement[],
  clearance: number,
  decor: readonly PlannedRoomProp[],
  basin?: { readonly x: number; readonly width: number },
): number | null {
  const candidates = hazardCandidateXs(room, halfWidth, basin);
  if (candidates.length === 0) {
    return null;
  }

  const scored: Array<{ x: number; score: number }> = [];
  for (const x of candidates) {
    if (!fitsHazard(layout, room, x, halfWidth, height, placed, clearance, decor)) {
      continue;
    }
    const score = basin
      ? Math.abs(x - (basin.x + basin.width / 2))
      : hazardCoverScore(room, x, halfWidth);
    scored.push({ x, score });
  }
  if (scored.length === 0) {
    return null;
  }

  scored.sort((a, b) => a.score - b.score || a.x - b.x);
  const best = scored[0];
  if (!best) {
    return null;
  }
  const pool = scored
    .filter((entry) => entry.score <= best.score + 18)
    .slice(0, 6);
  const pick = pool[randomInt(0, pool.length - 1, rng)] ?? best;
  return pick.x;
}

/**
 * Plano determinístico de barris explosivos e poças de óleo.
 *
 * Stream de RNG próprio (`<sala>:hazards`) — não altera a posição dos props
 * decorativos existentes. Barris vêm primeiro; as poças ficam perto de um
 * barril (para a cadeia) ou num trecho livre, sempre longe de portas,
 * containers, inimigos, extração, spawn e sólidos.
 *
 * P6.2/WP3: salas com feature `hazard_basin` recebem obrigatoriamente
 * óleo+barril ancorados na bacia no bioma industrial; nos demais biomas a
 * bacia é coberta pelo hazard reativo de `biomeHazardMath` e pode receber
 * 0–1 barril. Salas táticas fora do industrial também podem receber 0–1
 * barril (e poça opcional) de forma determinística.
 */
/**
 * Núcleo acyclic de planejamento de hazards (P6.5/WP1): não consulta props
 * decorativos nem `planRoomProps`, então pode ser chamado por `planRoomProps`
 * para os props de piso evitarem os hazards finais sem recursão. Os hazards
 * planejados primeiro independem do decor; props depois desviam deles.
 */
function planHazardPropsCore(layout: SectorLayout): PlannedHazardProp[] {
  const out: PlannedHazardProp[] = [];
  const biome = biomeOf(layout);
  const industrial = biome === 'industrial';
  const decor: readonly PlannedRoomProp[] = [];

  for (const room of layout.rooms) {
    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:hazards`));
    const floorTop = room.bounds.y + room.bounds.height - 48;
    const placed: FloorPlacement[] = [];
    const barrelSize = HAZARD_PROP_SIZES[BARREL_HAZARD_KEY];
    const oilSize = HAZARD_PROP_SIZES[OIL_HAZARD_KEY];
    const basin = hazardBasinFeatureOf(room);
    const themeId = resolveRoomTheme(layout.seed, room, biome);

    let desiredBarrels: number;
    if (industrial) {
      desiredBarrels = Math.max(hazardBarrelCount(room), basin ? 1 : 0);
    } else if (basin) {
      desiredBarrels = isTacticalHazardRoom(room) ? 1 : 0;
    } else if (isTacticalHazardRoom(room)) {
      desiredBarrels =
        rng() < nonIndustrialBarrelChance(themeId) ? 1 : 0;
    } else {
      desiredBarrels = 0;
    }

    let barrelCount = 0;
    let oilPlaced = 0;

    const addBarrel = (x: number): void => {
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
    };

    const addOil = (x: number): void => {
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
    };

    // Industrial com bacia: óleo + barril obrigatórios na região da bacia.
    if (basin && industrial) {
      // Busca conjunta determinística do par (óleo, barril) dentro da bacia;
      // evita que a poça escolhida no centro deixe o barril sem folga na borda.
      const oilHalf = oilSize.width / 2;
      const barrelHalf = barrelSize.width / 2;
      const oilCandidates = hazardCandidateXs(room, oilHalf, basin).filter((x) =>
        fitsHazard(layout, room, x, oilHalf, oilSize.height, [], 10, decor),
      );
      const barrelCandidates = hazardCandidateXs(room, barrelHalf, basin).filter(
        (x) =>
          fitsHazard(
            layout,
            room,
            x,
            barrelHalf,
            barrelSize.height,
            [],
            10,
            decor,
          ),
      );
      const basinCenter = basin.x + basin.width / 2;
      let bestPair: { oilX: number; barrelX: number; score: number } | null = null;
      for (const oilX of oilCandidates) {
        for (const barrelX of barrelCandidates) {
          if (
            Math.abs(oilX - barrelX) <
            oilHalf + barrelHalf + 10
          ) {
            continue;
          }
          if (
            !fitsHazard(
              layout,
              room,
              barrelX,
              barrelHalf,
              barrelSize.height,
              [{ x: oilX, width: oilSize.width }],
              10,
              decor,
            )
          ) {
            continue;
          }
          const score =
            Math.abs(oilX - basinCenter) +
            Math.abs(barrelX - basinCenter) * 0.75;
          if (
            !bestPair ||
            score < bestPair.score ||
            (score === bestPair.score &&
              (oilX < bestPair.oilX ||
                (oilX === bestPair.oilX && barrelX < bestPair.barrelX)))
          ) {
            bestPair = { oilX, barrelX, score };
          }
        }
      }
      if (bestPair) {
        addOil(bestPair.oilX);
        addBarrel(bestPair.barrelX);
      } else {
        const oilX = pickHazardXSmart(
          layout,
          room,
          rng,
          oilHalf,
          oilSize.height,
          placed,
          10,
          decor,
          basin,
        );
        if (oilX !== null) {
          addOil(oilX);
        }
        const basinBarrelX =
          pickHazardXSmart(
            layout,
            room,
            rng,
            barrelHalf,
            barrelSize.height,
            placed,
            10,
            decor,
            basin,
          ) ??
          pickHazardXSmart(
            layout,
            room,
            rng,
            barrelHalf,
            barrelSize.height,
            placed,
            PROP_CLEARANCE,
            decor,
          );
        if (basinBarrelX !== null) {
          addBarrel(basinBarrelX);
        }
      }
    }

    while (barrelCount < desiredBarrels) {
      const x = pickHazardXSmart(
        layout,
        room,
        rng,
        barrelSize.width / 2,
        barrelSize.height,
        placed,
        PROP_CLEARANCE,
        decor,
        basin && !industrial && barrelCount === 0 ? basin : undefined,
      );
      if (x === null) {
        break;
      }
      addBarrel(x);
    }

    if (barrelCount === 0) {
      continue;
    }

    const basinOilWanted = basin && industrial && oilPlaced === 0;
    let desiredOils: number;
    if (industrial) {
      const legacyOils = rng() < 0.55 ? 2 : 1;
      desiredOils = Math.max(legacyOils, basin ? 1 : 0);
    } else if (basin) {
      // Bioma novo já recebe o hazard reativo na bacia; não duplicar poça.
      desiredOils = 0;
    } else {
      desiredOils = rng() < 0.35 ? 1 : 0;
    }

    const oilHalfWidth = oilSize.width / 2;
    for (let index = oilPlaced; index < desiredOils; index += 1) {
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
            if (
              fitsHazard(
                layout,
                room,
                candidate,
                oilHalfWidth,
                oilSize.height,
                placed,
                10,
                decor,
              )
            ) {
              x = candidate;
            }
          }
        }
      }

      if (x === null) {
        x =
          pickHazardXSmart(
            layout,
            room,
            rng,
            oilHalfWidth,
            oilSize.height,
            placed,
            10,
            decor,
            basinOilWanted ? basin : undefined,
          ) ??
          pickHazardXSmart(
            layout,
            room,
            rng,
            oilHalfWidth,
            oilSize.height,
            placed,
            10,
            decor,
          );
      }
      if (x === null) {
        continue;
      }
      addOil(x);
    }
  }

  return out;
}

/** Contrato público de `planHazardProps` preservado (hazards finais determinísticos). */
export function planHazardProps(layout: SectorLayout): PlannedHazardProp[] {
  return planHazardPropsCore(layout);
}
