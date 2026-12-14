/**
 * Templates de sala do gerador procedural da v0.3 (WP1).
 *
 * Tudo aqui é declarativo e expresso em **tiles** (48 px). A conversão para px
 * acontece no `sectorBuilder`, que também posiciona as salas no mundo. Nenhuma
 * dependência de Phaser/React: este módulo roda em Node (Vitest).
 *
 * ## Calibração de pulo (assunção documentada)
 *
 * O código real de locomoção fica em `src/game/systems/LocomotionSystem.ts`
 * (`jumpVelocity = -1050`, `gravity = 2200`) e `WeightSystem.ts`
 * (`jumpMultiplier` 1,0 / 0,92 / 0,78 / 0,65 por faixa de peso), que
 * `src/shared/**` não pode importar. Derivando a partir desses valores:
 *
 * - altura máxima do pulo = v² / (2g) ⇒ 250 px solto, **~212 px** na faixa
 *   nominal (0,92) e **~152 px** na faixa pesada (0,78, limite de 48 kg).
 * - alcance horizontal ≈ 280–340 px em queda no mesmo nível, bem menos ao
 *   subir.
 *
 * O plano da v0.3 assume "pulo alcança ~4 tiles de altura e ~7 tiles de
 * distância". Para garantir que a rota obrigatória nunca exija peso leve,
 * adotamos um envelope conservador de **1 nível de escada a cada 3 tiles**
 * (`LADDER_STEP_TILES = 3`, 144 px de subida — abaixo dos 152 px da faixa
 * pesada) e vãos horizontais de no máximo **2 tiles** (`SAFE_GAP_PX = 96`)
 * entre plataformas da mesma escada. A subida de 144 px deixa 8 px de margem
 * na faixa pesada; por isso as escadas são sempre alinhadas ao grid de 3 tiles
 * e não há degraus intermediários de 2 tiles (que deixariam apenas 48 px de
 * espaço para a cabeça do operador de 78 px).
 *
 * ## Portas
 *
 * O contrato `SectorRoom.doorways` não carrega o nível da porta: o nível é
 * reconstruído pela validação a partir do piso (`doorway.y + height` vs
 * `bounds.y + height - TILE`). As portas **de piso** são laterais
 * (esquerda/direita) e ligam a sala aos corredores de costura. Salas altas
 * (salão/passarela) aceitam ainda uma **porta elevada** na mesma lateral, com
 * patamar e escada interna — é a "porta em duas alturas" do plano §5.2 e a
 * ligação usada pelo ramo opcional do cofre. Salas empilhadas são ligadas por
 * um corredor-poço lateral (ver `instantiateStitch`): o poço tem portas nos dois
 * níveis e escada, o que elimina buracos de piso/teto, quedas de mão única e
 * falta de altura livre sob o teto. `corridor_v`/`shaft_deep` continuam sendo
 * as salas verticais (com escada metal interna); o poço de costura é quem faz o
 * papel de "portas topo + base" do plano.
 */
import type { BiomeId } from '../biomes';
import type { RoomKind, SectorSolid, SectorTile } from '../sector';
import { randomInt, type Rng } from '../rng';

/* -------------------------------------------------------------------------- */
/* Constantes nomeadas                                                        */
/* -------------------------------------------------------------------------- */

/** Lado do tile do projeto (vale para o mundo inteiro). */
export const TILE_SIZE = 48;

/** Espessura de parede/teto/piso, em tiles. */
export const WALL_TILES = 1;

/** Altura (e largura) mínima de qualquer abertura, em tiles (96 px). */
export const DOORWAY_TILES = 2;

/** Abertura mínima citada pelo plano §5.2, em px. */
export const MIN_OPENING_PX = DOORWAY_TILES * TILE_SIZE;

/** Poço mínimo para o grapple, em px (plano §5.2 / especificação §5). */
export const MIN_SHAFT_HEIGHT_PX = 288;

/** Subida máxima de um degrau de escada, em tiles (144 px). */
export const LADDER_STEP_TILES = 3;

/** Subida máxima validada, em px (faixa pesada do operador). */
export const SAFE_STEP_PX = LADDER_STEP_TILES * TILE_SIZE;

/** Vão horizontal máximo entre plataformas da mesma escada, em px. */
export const SAFE_GAP_PX = 2 * TILE_SIZE;

/** Folga mínima entre o spawn do jogador e qualquer inimigo, em px. */
export const SPAWN_SAFE_RADIUS_PX = 480;

/** Raio de folga estrutural das salas em relação ao spawn, em px. */
export const SPAWN_CLEARANCE_PX = SPAWN_SAFE_RADIUS_PX;

/** Teto alvo do mundo (plano: setor até ~5760×2880). */
export const WORLD_MAX_WIDTH = 5760;
export const WORLD_MAX_HEIGHT = 2880;

/** Margem do mundo em volta do conteúdo, em tiles. */
export const WORLD_MARGIN_TILES = 1;

/** Resumo citável da calibração de pulo. */
export const JUMP_CALIBRATION = {
  source: 'LOCOMOTION.jumpVelocity -1050 / gravity 2200 / WeightSystem.jumpMultiplier 0.78',
  nominalRisePx: 212,
  heavyRisePx: 152,
  safeRisePx: SAFE_STEP_PX,
  safeGapPx: SAFE_GAP_PX,
  planAssumption: 'plano §5.2: ~4 tiles de altura e ~7 tiles de distância',
  note: 'envelope conservador para a rota obrigatória funcionar na faixa pesada (48 kg)',
} as const;

/* -------------------------------------------------------------------------- */
/* Lados, templates e densidades                                              */
/* -------------------------------------------------------------------------- */

export type Side = 'left' | 'right';

export type RoomTemplateId =
  | 'spawn_room'
  | 'corridor_h'
  | 'corridor_v'
  | 'hall_tall'
  | 'shaft_deep'
  | 'walkway_split'
  | 'extraction_chamber'
  | 'vault_room'
  | 'shop_room';

export interface DimensionRange {
  readonly min: number;
  readonly max: number;
}

export interface WeightedCount {
  readonly count: number;
  readonly weight: number;
}

export interface RoomTemplate {
  readonly id: RoomTemplateId;
  readonly kind: RoomKind;
  /** Largura em tiles, inclusiva. */
  readonly widthTiles: DimensionRange;
  /** Altura em tiles, inclusiva. */
  readonly heightTiles: DimensionRange;
  /** Lados que aceitam porta de piso (1 porta por lado). */
  readonly floorDoorSides: readonly Side[];
  /** Lados que aceitam uma porta elevada (varanda/plataforma). */
  readonly upperDoorSides: readonly Side[];
  /** Níveis válidos para porta elevada, em tiles acima do piso (múltiplos de 3). */
  readonly upperDoorLevels: DimensionRange;
  /** Contagem de inimigos sorteada por sala (plano §5.6). */
  readonly enemyCount: readonly WeightedCount[];
  /** Quantidade de caixas comuns que a sala comporta. */
  readonly commonCrates: DimensionRange;
}

const BOTH_SIDES: readonly Side[] = ['left', 'right'];
const NO_SIDES: readonly Side[] = [];

const NONE: readonly WeightedCount[] = [{ count: 0, weight: 1 }];
const HALF: readonly WeightedCount[] = [
  { count: 0, weight: 1 },
  { count: 1, weight: 1 },
];
const ONE: readonly WeightedCount[] = [{ count: 1, weight: 1 }];
const TWO_OR_THREE: readonly WeightedCount[] = [
  { count: 2, weight: 1 },
  { count: 3, weight: 1 },
];
const ONE_OR_TWO: readonly WeightedCount[] = [
  { count: 1, weight: 1 },
  { count: 2, weight: 1 },
];
const THREE: readonly WeightedCount[] = [{ count: 3, weight: 1 }];

/**
 * Tabela da seção 5.2 do plano. As faixas de largura/altura são as aprovadas;
 * o builder usa a metade inferior delas para caber no teto de 5760×2880.
 */
export const ROOM_TEMPLATES: Readonly<Record<RoomTemplateId, RoomTemplate>> = {
  spawn_room: {
    id: 'spawn_room',
    kind: 'spawn',
    widthTiles: { min: 12, max: 12 },
    heightTiles: { min: 8, max: 8 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: NONE,
    commonCrates: { min: 0, max: 0 },
  },
  corridor_h: {
    id: 'corridor_h',
    kind: 'corridor',
    widthTiles: { min: 10, max: 16 },
    heightTiles: { min: 4, max: 4 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: HALF,
    commonCrates: { min: 0, max: 1 },
  },
  corridor_v: {
    id: 'corridor_v',
    kind: 'corridor',
    widthTiles: { min: 4, max: 4 },
    heightTiles: { min: 8, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: HALF,
    commonCrates: { min: 0, max: 1 },
  },
  hall_tall: {
    id: 'hall_tall',
    kind: 'hall',
    widthTiles: { min: 16, max: 26 },
    heightTiles: { min: 12, max: 16 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
  },
  shaft_deep: {
    id: 'shaft_deep',
    kind: 'shaft',
    widthTiles: { min: 6, max: 6 },
    heightTiles: { min: 14, max: 18 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: HALF,
    commonCrates: { min: 0, max: 0 },
  },
  walkway_split: {
    id: 'walkway_split',
    kind: 'walkway',
    widthTiles: { min: 14, max: 20 },
    heightTiles: { min: 10, max: 10 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 6 },
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 0, max: 0 },
  },
  extraction_chamber: {
    id: 'extraction_chamber',
    kind: 'extraction',
    widthTiles: { min: 10, max: 10 },
    heightTiles: { min: 6, max: 6 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: ONE,
    commonCrates: { min: 0, max: 0 },
  },
  vault_room: {
    id: 'vault_room',
    kind: 'vault',
    widthTiles: { min: 12, max: 12 },
    heightTiles: { min: 10, max: 10 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_SIDES,
    upperDoorLevels: { min: 0, max: 0 },
    enemyCount: THREE,
    commonCrates: { min: 0, max: 0 },
  },
  /**
   * Template de loja do Shopping Soterrado (WP2.3). Não é usado pelo bioma
   * industrial; `kind: 'hall'` o mantém compatível com as regras de população,
   * loot e contenção de patrulha já validadas para salões.
   */
  shop_room: {
    id: 'shop_room',
    kind: 'hall',
    widthTiles: { min: 12, max: 18 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 6 },
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 1, max: 2 },
  },
};

type TemplateOverride = Partial<Omit<RoomTemplate, 'id'>>;

/**
 * Ajustes estruturais por bioma sobre a tabela base (industrial). O bioma
 * industrial não tem overrides e continua usando `ROOM_TEMPLATES` sem
 * alteração alguma.
 */
export const BIOME_ROOM_TEMPLATE_OVERRIDES: Readonly<
  Record<Exclude<BiomeId, 'industrial'>, Partial<Record<RoomTemplateId, TemplateOverride>>>
> = {
  mall: {
    // Salões amplos/altos com mezaninos; lojas e corredores de vitrine.
    spawn_room: { widthTiles: { min: 14, max: 14 } },
    corridor_h: { widthTiles: { min: 12, max: 18 } },
    hall_tall: {
      widthTiles: { min: 20, max: 30 },
      heightTiles: { min: 14, max: 18 },
      upperDoorLevels: { min: 3, max: 12 },
    },
    walkway_split: { widthTiles: { min: 16, max: 24 } },
    shop_room: {
      widthTiles: { min: 12, max: 18 },
      heightTiles: { min: 10, max: 12 },
      upperDoorLevels: { min: 3, max: 6 },
    },
    extraction_chamber: { widthTiles: { min: 12, max: 12 } },
    vault_room: { widthTiles: { min: 14, max: 14 }, heightTiles: { min: 12, max: 12 } },
  },
  metro: {
    // Corredores longos, salas lineares e pouca verticalidade.
    spawn_room: { widthTiles: { min: 14, max: 14 }, heightTiles: { min: 6, max: 6 } },
    corridor_h: { widthTiles: { min: 18, max: 28 } },
    hall_tall: {
      widthTiles: { min: 18, max: 28 },
      heightTiles: { min: 10, max: 12 },
      upperDoorLevels: { min: 3, max: 9 },
    },
    walkway_split: { widthTiles: { min: 16, max: 24 } },
    extraction_chamber: { widthTiles: { min: 12, max: 12 } },
    vault_room: { widthTiles: { min: 14, max: 14 } },
  },
  labs: {
    // Módulos técnicos compactos e cofre maior; o grafo força mais salas/portas.
    corridor_h: { widthTiles: { min: 8, max: 14 } },
    hall_tall: { widthTiles: { min: 12, max: 18 }, heightTiles: { min: 10, max: 12 } },
    walkway_split: { widthTiles: { min: 12, max: 16 } },
    vault_room: { widthTiles: { min: 14, max: 14 }, heightTiles: { min: 12, max: 12 } },
  },
};

export function getRoomTemplate(
  id: RoomTemplateId,
  biome: BiomeId = 'industrial',
): RoomTemplate {
  const base = ROOM_TEMPLATES[id];

  if (biome === 'industrial') {
    return base;
  }

  const override = BIOME_ROOM_TEMPLATE_OVERRIDES[biome]?.[id];
  if (!override) {
    return base;
  }

  return { ...base, ...override, id: base.id };
}

/* -------------------------------------------------------------------------- */
/* Geometria em espaço de tiles                                               */
/* -------------------------------------------------------------------------- */

export interface TileRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface TileSolidSpec extends TileRect {
  readonly tile: SectorTile;
}

export interface RoomDoorSpec {
  readonly side: Side;
  /** Nível da porta, em tiles acima do piso (0 = piso). */
  readonly levelTiles: number;
}

export interface InstantiatedDoorway {
  readonly side: Side;
  readonly levelTiles: number;
  readonly rect: TileRect;
}

export interface InstantiatedRoom {
  readonly solids: TileSolidSpec[];
  readonly doorways: InstantiatedDoorway[];
}

export interface Surface {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

function pushSolid(
  solids: TileSolidSpec[],
  x: number,
  y: number,
  width: number,
  height: number,
  tile: SectorTile,
): void {
  if (width <= 0 || height <= 0) {
    return;
  }

  solids.push({ x, y, width, height, tile });
}

/** Retângulo de tiles → px absolutos do mundo. */
export function tileRectToPx(
  rect: TileRect,
  originX: number,
  originY: number,
): { x: number; y: number; width: number; height: number } {
  return {
    x: originX + rect.x * TILE_SIZE,
    y: originY + rect.y * TILE_SIZE,
    width: rect.width * TILE_SIZE,
    height: rect.height * TILE_SIZE,
  };
}

/** Faixas de linhas bloqueadas (inclusivas) de uma parede lateral. */
function blockedWallRows(heightTiles: number, doorLevels: readonly number[]): Array<[number, number]> {
  const rows: Array<[number, number]> = [];
  for (const level of doorLevels) {
    rows.push([heightTiles - 3 - level, heightTiles - 2 - level]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  return rows;
}

/** Linhas livres no intervalo [1, height-2], removendo as faixas bloqueadas. */
function freeRowSegments(
  heightTiles: number,
  blocked: ReadonlyArray<[number, number]>,
): Array<[number, number]> {
  const segments: Array<[number, number]> = [];
  let cursor = 1;
  const last = heightTiles - 2;

  for (const [start, end] of blocked) {
    const clampedStart = Math.max(start, 1);
    if (clampedStart > cursor) {
      segments.push([cursor, Math.min(clampedStart - 1, last)]);
    }
    cursor = Math.max(cursor, end + 1);
  }

  if (cursor <= last) {
    segments.push([cursor, last]);
  }

  return segments.filter(([start, end]) => start <= end);
}

function addSideWall(
  solids: TileSolidSpec[],
  col: number,
  heightTiles: number,
  doorLevels: readonly number[],
): void {
  const blocked = blockedWallRows(heightTiles, doorLevels);
  for (const [start, end] of freeRowSegments(heightTiles, blocked)) {
    pushSolid(solids, col, start, 1, end - start + 1, 'wall');
  }
}

export function sideDoorwayRect(widthTiles: number, heightTiles: number, side: Side, levelTiles: number): TileRect {
  return {
    x: side === 'left' ? 0 : widthTiles - 1,
    y: heightTiles - 3 - levelTiles,
    width: 1,
    height: DOORWAY_TILES,
  };
}

/** Máximo nível de escada que ainda tem espaço livre antes do teto. */
export function maxLadderLevel(heightTiles: number): number {
  const headroom = heightTiles - 4;
  return Math.floor(headroom / LADDER_STEP_TILES) * LADDER_STEP_TILES;
}

interface LadderOptions {
  readonly heightTiles: number;
  readonly widthTiles: number;
  /** Nível máximo (múltiplo de 3). */
  readonly topLevel: number;
  /** Lado onde ficam as plataformas da escada. */
  readonly side: Side;
  /** Níveis que precisam de patamar largo (portas elevadas). */
  readonly landingLevels: ReadonlySet<number>;
  /** Largura máxima de um patamar. */
  readonly landingMaxWidth: number;
}

function ladderX(
  widthTiles: number,
  side: Side,
  rungWidth: number,
  index: number,
): number {
  const outer = side === 'left' ? 1 : widthTiles - 1 - rungWidth;
  const inner =
    side === 'left'
      ? Math.min(1 + rungWidth, widthTiles - 1 - rungWidth)
      : Math.max(widthTiles - 1 - 2 * rungWidth, 1);

  return index % 2 === 0 ? outer : inner;
}

function addLadder(solids: TileSolidSpec[], options: LadderOptions): void {
  const { heightTiles, widthTiles, topLevel, side, landingLevels, landingMaxWidth } = options;

  const levels = new Set<number>();
  for (let level = LADDER_STEP_TILES; level < topLevel; level += LADDER_STEP_TILES) {
    levels.add(level);
  }
  for (const level of landingLevels) {
    if (level > 0) {
      levels.add(level);
    }
  }
  levels.add(topLevel);

  const sorted = [...levels].filter((level) => level > 0).sort((a, b) => a - b);
  const rungWidth = widthTiles >= 6 ? 2 : 1;
  const landingWidth = Math.max(rungWidth, Math.min(landingMaxWidth, widthTiles - 2));
  let index = 0;

  for (const level of sorted) {
    const row = heightTiles - 1 - level;
    if (row < 1) {
      continue;
    }

    if (landingLevels.has(level) || level === topLevel) {
      const x = side === 'left' ? 1 : widthTiles - 1 - landingWidth;
      pushSolid(solids, x, row, landingWidth, 1, 'metal');
      index += 1;
      continue;
    }

    // Plataformas estreitas (1–2 tiles) alternam entre a parede e o interior.
    const x = ladderX(widthTiles, side, rungWidth, index);
    pushSolid(solids, x, row, rungWidth, 1, 'metal');
    index += 1;
  }
}

interface MallMezzanineOptions {
  readonly heightTiles: number;
  readonly widthTiles: number;
  readonly topLevel: number;
  readonly side: Side;
  readonly doorLevels: ReadonlySet<number>;
}

/**
 * Mezaninos do Shopping Soterrado: lajes largas (>= 60% do vão interno) a
 * cada 3 tiles, alternando de lado, com sobreposição horizontal suficiente
 * para a escada de pulo (144 px) entre andares consecutivos. Nos níveis de
 * porta elevada a laje fica no lado da porta, virando o patamar exigido pela
 * validação de navegabilidade.
 */
function addMallMezzanines(solids: TileSolidSpec[], options: MallMezzanineOptions): void {
  const { heightTiles, widthTiles, topLevel, side, doorLevels } = options;
  const innerWidth = Math.max(1, widthTiles - 2);
  const slabWidth = Math.min(innerWidth, Math.max(4, Math.floor(innerWidth * 0.6)));
  const opposite: Side = side === 'left' ? 'right' : 'left';

  for (let level = LADDER_STEP_TILES; level <= topLevel; level += LADDER_STEP_TILES) {
    const row = heightTiles - 1 - level;
    if (row < 1) {
      continue;
    }

    const slabSide = doorLevels.has(level)
      ? side
      : Math.floor(level / LADDER_STEP_TILES) % 2 === 1
        ? side
        : opposite;
    const x = slabSide === 'left' ? 1 : widthTiles - 1 - slabWidth;
    pushSolid(solids, x, row, slabWidth, 1, 'metal');
  }
}

function contentTopLevel(templateId: RoomTemplateId, heightTiles: number, biome: BiomeId): number {
  const max = maxLadderLevel(heightTiles);

  switch (templateId) {
    case 'spawn_room':
    case 'corridor_h':
    case 'extraction_chamber':
      return 0;
    case 'corridor_v':
    case 'shaft_deep':
      return max;
    case 'hall_tall':
      return Math.min(biome === 'mall' ? 12 : 9, max);
    case 'walkway_split':
    case 'shop_room':
      return Math.min(6, max);
    case 'vault_room':
      return Math.min(6, max);
    default:
      return 0;
  }
}

function landingMaxWidthFor(templateId: RoomTemplateId): number {
  switch (templateId) {
    case 'walkway_split':
      return 12;
    case 'hall_tall':
      return 8;
    case 'vault_room':
      return 7;
    case 'shaft_deep':
      return 4;
    case 'corridor_v':
      return 2;
    case 'shop_room':
      return 8;
    default:
      return 6;
  }
}

function validateDimensions(template: RoomTemplate, widthTiles: number, heightTiles: number): void {
  if (
    !Number.isInteger(widthTiles) ||
    widthTiles < template.widthTiles.min ||
    widthTiles > template.widthTiles.max
  ) {
    throw new Error(
      `Template "${template.id}": largura ${widthTiles} fora da faixa ${template.widthTiles.min}..${template.widthTiles.max} tiles.`,
    );
  }

  if (
    !Number.isInteger(heightTiles) ||
    heightTiles < template.heightTiles.min ||
    heightTiles > template.heightTiles.max
  ) {
    throw new Error(
      `Template "${template.id}": altura ${heightTiles} fora da faixa ${template.heightTiles.min}..${template.heightTiles.max} tiles.`,
    );
  }
}

function validateDoors(template: RoomTemplate, doors: readonly RoomDoorSpec[]): void {
  const seen = new Set<string>();
  for (const door of doors) {
    const key = `${door.side}:${door.levelTiles}`;
    if (seen.has(key)) {
      throw new Error(
        `Template "${template.id}": mais de uma porta em "${door.side}" no nível ${door.levelTiles}.`,
      );
    }
    seen.add(key);

    if (door.levelTiles === 0) {
      if (!template.floorDoorSides.includes(door.side)) {
        throw new Error(`Template "${template.id}": porta de piso no lado "${door.side}" não permitida.`);
      }
      continue;
    }

    if (!template.upperDoorSides.includes(door.side)) {
      throw new Error(`Template "${template.id}": porta elevada no lado "${door.side}" não permitida.`);
    }

    if (
      door.levelTiles % LADDER_STEP_TILES !== 0 ||
      door.levelTiles < template.upperDoorLevels.min ||
      door.levelTiles > template.upperDoorLevels.max
    ) {
      throw new Error(
        `Template "${template.id}": nível ${door.levelTiles} inválido para porta elevada (múltiplos de ${LADDER_STEP_TILES} em ${template.upperDoorLevels.min}..${template.upperDoorLevels.max}).`,
      );
    }
  }
}

/**
 * Instancia a geometria de uma sala em tiles relativos ao canto superior
 * esquerdo dos `bounds`. Determinístico para (template, dimensões, portas, rng).
 */
export function instantiateRoom(
  templateId: RoomTemplateId,
  widthTiles: number,
  heightTiles: number,
  doors: readonly RoomDoorSpec[],
  rng: Rng,
  biome: BiomeId = 'industrial',
): InstantiatedRoom {
  const template = getRoomTemplate(templateId, biome);
  validateDimensions(template, widthTiles, heightTiles);
  validateDoors(template, doors);

  for (const door of doors) {
    if (door.levelTiles > heightTiles - 4) {
      throw new Error(
        `Template "${template.id}": porta no nível ${door.levelTiles} não cabe numa sala de ${heightTiles} tiles (máx ${heightTiles - 4}).`,
      );
    }
  }

  const solids: TileSolidSpec[] = [];
  const doorways: InstantiatedDoorway[] = [];

  // Teto e piso num único retângulo cada (sem buracos: portas são laterais).
  pushSolid(solids, 0, 0, widthTiles, WALL_TILES, 'wall');
  pushSolid(solids, 0, heightTiles - 1, widthTiles, WALL_TILES, 'floor');

  const leftLevels = doors.filter((door) => door.side === 'left').map((door) => door.levelTiles);
  const rightLevels = doors.filter((door) => door.side === 'right').map((door) => door.levelTiles);

  addSideWall(solids, 0, heightTiles, leftLevels);
  addSideWall(solids, widthTiles - 1, heightTiles, rightLevels);

  for (const door of doors) {
    doorways.push({
      side: door.side,
      levelTiles: door.levelTiles,
      rect: sideDoorwayRect(widthTiles, heightTiles, door.side, door.levelTiles),
    });
  }

  const doorLevels = doors.map((door) => door.levelTiles).filter((level) => level > 0);
  const upperDoor = doors.find((door) => door.levelTiles > 0);
  const topLevel = Math.max(contentTopLevel(templateId, heightTiles, biome), ...doorLevels, 0);
  const mallMezzanines =
    biome === 'mall' &&
    (templateId === 'hall_tall' || templateId === 'walkway_split' || templateId === 'shop_room');

  if (mallMezzanines) {
    if (topLevel >= LADDER_STEP_TILES) {
      const mezzanineSide: Side = upperDoor?.side ?? (rng() < 0.5 ? 'left' : 'right');
      addMallMezzanines(solids, {
        heightTiles,
        widthTiles,
        topLevel,
        side: mezzanineSide,
        doorLevels: new Set<number>(doorLevels),
      });
    }
  } else if (topLevel >= LADDER_STEP_TILES) {
    const ladderSide: Side = upperDoor?.side ?? (rng() < 0.5 ? 'left' : 'right');
    const landingLevels = new Set<number>(doorLevels);
    landingLevels.add(topLevel);

    addLadder(solids, {
      heightTiles,
      widthTiles,
      topLevel,
      side: ladderSide,
      landingLevels,
      landingMaxWidth: landingMaxWidthFor(templateId),
    });
  }

  return { solids, doorways };
}

/* -------------------------------------------------------------------------- */
/* Corredor de costura (poço/escada entre duas salas)                         */
/* -------------------------------------------------------------------------- */

export interface StitchDoorSpec {
  readonly side: Side;
  /** Nível relativo ao piso do próprio corredor. */
  readonly levelTiles: number;
}

/**
 * Corredor curto que costura duas salas. Se os pisos têm alturas diferentes,
 * o corredor vira um poço estreito: piso no nível mais baixo, patamar largo no
 * nível mais alto e escada de 3 em 3 tiles entre os dois. As portas são sempre
 * laterais, então a passagem funciona nos dois sentidos.
 */
export function instantiateStitch(
  widthTiles: number,
  heightTiles: number,
  doors: readonly StitchDoorSpec[],
): InstantiatedRoom {
  if (widthTiles < 4 || widthTiles % 2 !== 0) {
    throw new Error(`Corredor de costura: largura deve ser 4 ou 6 tiles (recebido ${widthTiles}).`);
  }

  if (!Number.isInteger(heightTiles) || heightTiles < 4) {
    throw new Error(`Corredor de costura: altura deve ser >= 4 tiles (recebido ${heightTiles}).`);
  }

  for (const door of doors) {
    if (door.levelTiles === 1) {
      throw new Error(
        'Corredor de costura: porta no nível 1 colide com a porta de piso (use nível 0 ou >= 2).',
      );
    }
  }

  const solids: TileSolidSpec[] = [];
  const doorways: InstantiatedDoorway[] = [];

  pushSolid(solids, 0, 0, widthTiles, WALL_TILES, 'wall');
  pushSolid(solids, 0, heightTiles - 1, widthTiles, WALL_TILES, 'floor');

  const leftLevels = doors.filter((door) => door.side === 'left').map((door) => door.levelTiles);
  const rightLevels = doors.filter((door) => door.side === 'right').map((door) => door.levelTiles);

  addSideWall(solids, 0, heightTiles, leftLevels);
  addSideWall(solids, widthTiles - 1, heightTiles, rightLevels);

  for (const door of doors) {
    doorways.push({
      side: door.side,
      levelTiles: door.levelTiles,
      rect: sideDoorwayRect(widthTiles, heightTiles, door.side, door.levelTiles),
    });
  }

  const levels = doors.map((door) => door.levelTiles);
  const topLevel = Math.max(...levels, 0);
  const highestDoor = doors.find((door) => door.levelTiles === topLevel);

  if (topLevel >= LADDER_STEP_TILES && highestDoor) {
    const landingLevels = new Set<number>();
    for (const level of levels) {
      if (level > 0) {
        landingLevels.add(level);
      }
    }

    addLadder(solids, {
      heightTiles,
      widthTiles,
      topLevel,
      side: highestDoor.side,
      landingLevels,
      landingMaxWidth: Math.min(6, widthTiles - 2),
    });
  }

  return { solids, doorways };
}

/* -------------------------------------------------------------------------- */
/* Superfícies caminháveis (px)                                               */
/* -------------------------------------------------------------------------- */

/**
 * Topos de sólidos que podem sustentar um inimigo/container, recortados pelos
 * bounds da sala. Paredes/teto ficam de fora pelo filtro de altura.
 */
export interface SurfaceOptions {
  readonly minWidthPx?: number;
  /** Só considera sólidos com no máximo esta altura (padrão: 1 tile). */
  readonly maxHeightPx?: number;
}

export function collectSurfaces(
  solids: readonly SectorSolid[],
  bounds: { x: number; y: number; width: number; height: number },
  options: SurfaceOptions = {},
): Surface[] {
  const minWidthPx = options.minWidthPx ?? TILE_SIZE;
  const maxHeightPx = options.maxHeightPx ?? TILE_SIZE;
  const surfaces: Surface[] = [];
  const left = bounds.x;
  const right = bounds.x + bounds.width;

  for (const solid of solids) {
    if (solid.y <= bounds.y) {
      continue;
    }

    if (solid.height > maxHeightPx) {
      continue;
    }

    const x = Math.max(solid.x, left);
    const x2 = Math.min(solid.x + solid.width, right);
    const width = x2 - x;

    if (width < minWidthPx) {
      continue;
    }

    surfaces.push({ x, y: solid.y, width });
  }

  surfaces.sort((a, b) => a.y - b.y || a.x - b.x);
  return surfaces;
}
