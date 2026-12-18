/**
 * Templates de sala do gerador procedural (v0.3 → P4-B/WP4.8).
 *
 * Tudo aqui é declarativo e expresso em **tiles** (48 px). A conversão para px
 * acontece no `sectorBuilder`, que também posiciona as salas no mundo. Nenhuma
 * dependência de Phaser/React: este módulo roda em Node (Vitest).
 *
 * ## P4-B (Dead Cells)
 *
 * A tabela cresceu de 9 para 24 templates irregulares. Além das portas
 * laterais, templates grade podem abrir **escotilhas top/bottom** de 2 tiles:
 * a sala inferior ganha uma escada de plataformas `metal` até o teto e a sala
 * superior tem o piso recortado. Isso permite empilhar módulos sem depender de
 * grappling hook e viabiliza grafos com ciclos reais (rotas altas/baixas).
 *
 * Toda a geometria interna é gerada por funções determinísticas com o RNG da
 * sala (`instantiateRoom(..., rng)`): pilares, passarelas, mezaninos, pontes,
 * nichos e coberturas variam por seed, bioma e portas recebidas.
 */
import type { BiomeId } from '../biomes';
import { solidTileKind } from '../sector';
import type {
  DoorSide,
  RoomKind,
  SectorRoomFeatureKind,
  SectorSolid,
  SectorTile,
} from '../sector';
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

export type Side = DoorSide;
export type LateralSide = 'left' | 'right';
export type VerticalSide = 'top' | 'bottom';

export type RoomTemplateId =
  // Legado (mantido para compatibilidade de saves/testes).
  | 'spawn_room'
  | 'corridor_h'
  | 'corridor_v'
  | 'hall_tall'
  | 'shaft_deep'
  | 'walkway_split'
  | 'extraction_chamber'
  | 'vault_room'
  | 'shop_room'
  // P4-B — 15 templates irregulares.
  | 'atrium_stacked'
  | 'atrium_grand'
  | 'shaft_multi'
  | 'corridor_broken'
  | 'corridor_pillars'
  | 'ambush_l'
  | 'ambush_u'
  | 'mezzanine_hatch'
  | 'bridge_hazard'
  | 'niche_vaults'
  | 'gallery_split'
  | 'hall_columns'
  | 'extraction_open'
  | 'extraction_well'
  | 'extraction_sublevel';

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
  /** Lados laterais que aceitam porta de piso (1 porta por lado). */
  readonly floorDoorSides: readonly LateralSide[];
  /** Lados que aceitam uma porta lateral elevada (varanda/plataforma). */
  readonly upperDoorSides: readonly LateralSide[];
  /** Níveis válidos para porta lateral elevada, em tiles acima do piso. */
  readonly upperDoorLevels: DimensionRange;
  /** Lados top/bottom que aceitam escotilhas verticais (2 tiles de largura). */
  readonly verticalDoorSides: readonly VerticalSide[];
  /** Pode hospedar folha opcional/cofre pela porta lateral elevada. */
  readonly hostCandidate: boolean;
  /** Contagem de inimigos sorteada por sala (plano §5.6). */
  readonly enemyCount: readonly WeightedCount[];
  /** Quantidade de caixas comuns que a sala comporta. */
  readonly commonCrates: DimensionRange;
  /** Marcação descritiva para ferramentas/level design. */
  readonly tags: readonly string[];
}

const BOTH_SIDES: readonly LateralSide[] = ['left', 'right'];
const NO_LATERAL: readonly LateralSide[] = [];
const BOTH_VERTICAL: readonly VerticalSide[] = ['top', 'bottom'];
const NO_VERTICAL: readonly VerticalSide[] = [];

const NONE: readonly WeightedCount[] = [{ count: 0, weight: 1 }];
const HALF: readonly WeightedCount[] = [
  { count: 0, weight: 1 },
  { count: 1, weight: 1 },
];
const ONE: readonly WeightedCount[] = [{ count: 1, weight: 1 }];
const ONE_OR_TWO: readonly WeightedCount[] = [
  { count: 1, weight: 1 },
  { count: 2, weight: 1 },
];
const TWO_OR_THREE: readonly WeightedCount[] = [
  { count: 2, weight: 1 },
  { count: 3, weight: 1 },
];
const THREE: readonly WeightedCount[] = [{ count: 3, weight: 1 }];

function template(entry: RoomTemplate): RoomTemplate {
  return entry;
}

/**
 * Tabela base (industrial). Overrides por bioma ficam abaixo; industrial não
 * usa overrides, preservando a identidade do Complexo Industrial.
 */
export const ROOM_TEMPLATES: Readonly<Record<RoomTemplateId, RoomTemplate>> = {
  /* ------------------------------- legado -------------------------------- */
  spawn_room: template({
    id: 'spawn_room',
    kind: 'spawn',
    widthTiles: { min: 12, max: 12 },
    // Altura >= 11 garante que a sala empilhada acima fique a >= 480 px.
    heightTiles: { min: 11, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 0 },
    tags: ['spawn', 'safe', 'vertical'],
  }),
  corridor_h: template({
    id: 'corridor_h',
    kind: 'corridor',
    widthTiles: { min: 10, max: 16 },
    heightTiles: { min: 4, max: 4 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['corridor', 'flat', 'vertical'],
  }),
  corridor_v: template({
    id: 'corridor_v',
    kind: 'corridor',
    widthTiles: { min: 4, max: 6 },
    heightTiles: { min: 8, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['corridor', 'shaft', 'vertical'],
  }),
  hall_tall: template({
    id: 'hall_tall',
    kind: 'hall',
    widthTiles: { min: 16, max: 26 },
    heightTiles: { min: 12, max: 16 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: NO_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['hall', 'mezzanine', 'host'],
  }),
  shaft_deep: template({
    id: 'shaft_deep',
    kind: 'shaft',
    widthTiles: { min: 6, max: 8 },
    heightTiles: { min: 14, max: 18 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: NO_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 0 },
    tags: ['shaft', 'vertical'],
  }),
  walkway_split: template({
    id: 'walkway_split',
    kind: 'walkway',
    widthTiles: { min: 14, max: 20 },
    heightTiles: { min: 10, max: 10 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 6 },
    verticalDoorSides: NO_VERTICAL,
    hostCandidate: true,
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 0, max: 0 },
    tags: ['walkway', 'split', 'host'],
  }),
  extraction_chamber: template({
    id: 'extraction_chamber',
    kind: 'extraction',
    widthTiles: { min: 10, max: 12 },
    heightTiles: { min: 6, max: 8 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: ONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['extraction', 'open_passage'],
  }),
  vault_room: template({
    id: 'vault_room',
    kind: 'vault',
    widthTiles: { min: 12, max: 14 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: NO_VERTICAL,
    hostCandidate: false,
    enemyCount: THREE,
    commonCrates: { min: 0, max: 0 },
    tags: ['vault', 'leaf'],
  }),
  shop_room: template({
    id: 'shop_room',
    kind: 'hall',
    widthTiles: { min: 12, max: 18 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 6 },
    verticalDoorSides: NO_VERTICAL,
    hostCandidate: true,
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 1, max: 2 },
    tags: ['mall', 'shop', 'mezzanine', 'host'],
  }),

  /* ------------------------------ P4-B ----------------------------------- */
  atrium_stacked: template({
    id: 'atrium_stacked',
    kind: 'hall',
    widthTiles: { min: 14, max: 22 },
    heightTiles: { min: 14, max: 18 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 12 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['atrium', 'stacked_walkways', 'host', 'vertical'],
  }),
  atrium_grand: template({
    id: 'atrium_grand',
    kind: 'hall',
    widthTiles: { min: 16, max: 26 },
    heightTiles: { min: 16, max: 20 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 12 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['atrium', 'grand', 'three_floors', 'host', 'vertical'],
  }),
  shaft_multi: template({
    id: 'shaft_multi',
    kind: 'shaft',
    widthTiles: { min: 6, max: 10 },
    heightTiles: { min: 14, max: 20 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 0 },
    tags: ['shaft', 'multi_level', 'vertical'],
  }),
  corridor_broken: template({
    id: 'corridor_broken',
    kind: 'corridor',
    widthTiles: { min: 12, max: 20 },
    heightTiles: { min: 5, max: 8 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['corridor', 'broken_floor', 'cover', 'vertical'],
  }),
  corridor_pillars: template({
    id: 'corridor_pillars',
    kind: 'corridor',
    widthTiles: { min: 10, max: 18 },
    heightTiles: { min: 5, max: 7 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: NONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['corridor', 'pillars', 'cover', 'vertical'],
  }),
  ambush_l: template({
    id: 'ambush_l',
    kind: 'hall',
    widthTiles: { min: 16, max: 24 },
    heightTiles: { min: 10, max: 14 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['ambush', 'L', 'cover', 'host', 'vertical'],
  }),
  ambush_u: template({
    id: 'ambush_u',
    kind: 'hall',
    widthTiles: { min: 16, max: 24 },
    heightTiles: { min: 10, max: 14 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['ambush', 'U', 'cover', 'host', 'vertical'],
  }),
  mezzanine_hatch: template({
    id: 'mezzanine_hatch',
    kind: 'walkway',
    widthTiles: { min: 12, max: 18 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 0, max: 0 },
    tags: ['mezzanine', 'hatch', 'drop', 'host', 'vertical'],
  }),
  bridge_hazard: template({
    id: 'bridge_hazard',
    kind: 'walkway',
    widthTiles: { min: 14, max: 22 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 0, max: 0 },
    tags: ['bridge', 'hazard_basin', 'risk', 'host', 'vertical'],
  }),
  niche_vaults: template({
    id: 'niche_vaults',
    kind: 'walkway',
    widthTiles: { min: 12, max: 18 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: ONE_OR_TWO,
    commonCrates: { min: 0, max: 1 },
    tags: ['niches', 'alcoves', 'secret', 'host', 'vertical'],
  }),
  gallery_split: template({
    id: 'gallery_split',
    kind: 'hall',
    widthTiles: { min: 14, max: 20 },
    heightTiles: { min: 10, max: 14 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['gallery', 'split_levels', 'host', 'vertical'],
  }),
  hall_columns: template({
    id: 'hall_columns',
    kind: 'hall',
    widthTiles: { min: 14, max: 22 },
    heightTiles: { min: 10, max: 14 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: BOTH_SIDES,
    upperDoorLevels: { min: 3, max: 9 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: true,
    enemyCount: TWO_OR_THREE,
    commonCrates: { min: 1, max: 2 },
    tags: ['hall', 'columns', 'cover', 'host', 'vertical'],
  }),
  extraction_open: template({
    id: 'extraction_open',
    kind: 'extraction',
    widthTiles: { min: 10, max: 14 },
    heightTiles: { min: 6, max: 8 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: ONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['extraction', 'open_passage'],
  }),
  extraction_well: template({
    id: 'extraction_well',
    kind: 'extraction',
    widthTiles: { min: 10, max: 14 },
    heightTiles: { min: 10, max: 12 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: ONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['extraction', 'well', 'skylight', 'vertical'],
  }),
  extraction_sublevel: template({
    id: 'extraction_sublevel',
    kind: 'extraction',
    widthTiles: { min: 10, max: 14 },
    heightTiles: { min: 8, max: 10 },
    floorDoorSides: BOTH_SIDES,
    upperDoorSides: NO_LATERAL,
    upperDoorLevels: { min: 0, max: 0 },
    verticalDoorSides: BOTH_VERTICAL,
    hostCandidate: false,
    enemyCount: ONE,
    commonCrates: { min: 0, max: 1 },
    tags: ['extraction', 'sublevel', 'vertical'],
  }),
};

type TemplateOverride = Partial<Omit<RoomTemplate, 'id'>>;

/**
 * Ajustes estruturais por bioma. Industrial não tem overrides. Os biomas novos
 * mantêm suas assinaturas (mall amplo, metro baixo/longo, labs compacto) e os
 * templates P4-B são adaptados para caber nelas.
 */
export const BIOME_ROOM_TEMPLATE_OVERRIDES: Readonly<
  Record<Exclude<BiomeId, 'industrial'>, Partial<Record<RoomTemplateId, TemplateOverride>>>
> = {
  mall: {
    spawn_room: { widthTiles: { min: 14, max: 14 }, heightTiles: { min: 11, max: 12 } },
    corridor_h: { widthTiles: { min: 12, max: 18 } },
    hall_tall: {
      widthTiles: { min: 20, max: 30 },
      heightTiles: { min: 14, max: 18 },
      upperDoorLevels: { min: 3, max: 12 },
    },
    walkway_split: { widthTiles: { min: 16, max: 24 } },
    extraction_chamber: { widthTiles: { min: 12, max: 12 } },
    vault_room: { widthTiles: { min: 12, max: 12 }, heightTiles: { min: 10, max: 12 } },
    shop_room: {
      widthTiles: { min: 20, max: 20 },
      heightTiles: { min: 10, max: 12 },
      upperDoorLevels: { min: 3, max: 6 },
    },
    atrium_stacked: { widthTiles: { min: 10, max: 26 } },
    atrium_grand: { widthTiles: { min: 12, max: 30 } },
    corridor_broken: { widthTiles: { min: 10, max: 20 } },
    corridor_pillars: { widthTiles: { min: 10, max: 20 } },
    ambush_l: { widthTiles: { min: 10, max: 26 }, heightTiles: { min: 12, max: 16 } },
    ambush_u: { widthTiles: { min: 10, max: 26 }, heightTiles: { min: 12, max: 16 } },
    mezzanine_hatch: { widthTiles: { min: 10, max: 24 } },
    bridge_hazard: { widthTiles: { min: 10, max: 26 } },
    niche_vaults: { widthTiles: { min: 10, max: 22 } },
    gallery_split: { widthTiles: { min: 10, max: 26 }, heightTiles: { min: 12, max: 16 } },
    hall_columns: { widthTiles: { min: 10, max: 26 }, heightTiles: { min: 12, max: 16 } },
    extraction_open: { widthTiles: { min: 10, max: 14 } },
    extraction_well: { widthTiles: { min: 10, max: 14 } },
    extraction_sublevel: { widthTiles: { min: 10, max: 14 } },
  },
  metro: {
    // Túneis longos e baixos; sem poços e com pouca verticalidade.
    spawn_room: { widthTiles: { min: 12, max: 12 }, heightTiles: { min: 11, max: 12 } },
    corridor_h: { widthTiles: { min: 14, max: 28 }, heightTiles: { min: 4, max: 4 } },
    corridor_v: { widthTiles: { min: 4, max: 6 }, heightTiles: { min: 8, max: 12 } },
    hall_tall: {
      widthTiles: { min: 18, max: 28 },
      heightTiles: { min: 10, max: 12 },
      upperDoorLevels: { min: 3, max: 9 },
    },
    walkway_split: { widthTiles: { min: 16, max: 24 }, heightTiles: { min: 10, max: 10 } },
    extraction_chamber: { widthTiles: { min: 12, max: 12 } },
    vault_room: { widthTiles: { min: 12, max: 12 }, heightTiles: { min: 10, max: 12 } },
    corridor_broken: { widthTiles: { min: 14, max: 28 }, heightTiles: { min: 4, max: 4 } },
    corridor_pillars: { widthTiles: { min: 14, max: 28 }, heightTiles: { min: 4, max: 4 } },
    ambush_l: { widthTiles: { min: 12, max: 20 }, heightTiles: { min: 10, max: 12 } },
    ambush_u: { widthTiles: { min: 12, max: 20 }, heightTiles: { min: 10, max: 12 } },
    gallery_split: { widthTiles: { min: 12, max: 20 }, heightTiles: { min: 10, max: 12 } },
    hall_columns: { widthTiles: { min: 12, max: 20 }, heightTiles: { min: 10, max: 12 } },
    niche_vaults: { widthTiles: { min: 12, max: 20 }, heightTiles: { min: 10, max: 12 } },
    extraction_open: { widthTiles: { min: 10, max: 14 }, heightTiles: { min: 6, max: 8 } },
    extraction_well: { widthTiles: { min: 10, max: 14 }, heightTiles: { min: 10, max: 12 } },
    extraction_sublevel: { widthTiles: { min: 10, max: 14 }, heightTiles: { min: 8, max: 10 } },
  },
  labs: {
    // Módulos técnicos compactos; teto de 16 tiles de largura.
    spawn_room: { widthTiles: { min: 12, max: 12 }, heightTiles: { min: 11, max: 12 } },
    corridor_h: { widthTiles: { min: 8, max: 14 } },
    hall_tall: { widthTiles: { min: 12, max: 16 }, heightTiles: { min: 10, max: 12 } },
    walkway_split: { widthTiles: { min: 12, max: 16 } },
    vault_room: { widthTiles: { min: 12, max: 14 }, heightTiles: { min: 10, max: 12 } },
    atrium_stacked: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 12, max: 16 } },
    atrium_grand: { widthTiles: { min: 12, max: 16 }, heightTiles: { min: 14, max: 16 } },
    shaft_multi: { widthTiles: { min: 6, max: 10 }, heightTiles: { min: 14, max: 18 } },
    corridor_broken: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 5, max: 8 } },
    corridor_pillars: { widthTiles: { min: 8, max: 16 }, heightTiles: { min: 5, max: 7 } },
    ambush_l: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 14 } },
    ambush_u: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 14 } },
    mezzanine_hatch: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 12 } },
    bridge_hazard: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 12 } },
    niche_vaults: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 12 } },
    gallery_split: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 14 } },
    hall_columns: { widthTiles: { min: 10, max: 16 }, heightTiles: { min: 10, max: 14 } },
    extraction_open: { widthTiles: { min: 10, max: 14 } },
    extraction_well: { widthTiles: { min: 10, max: 14 } },
    extraction_sublevel: { widthTiles: { min: 10, max: 14 } },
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
  readonly kind?: 'fragile';
  /** P6.2/WP2: meia-cobertura real (materializada em ~34 px no sectorBuilder). */
  readonly halfCover?: boolean;
}

export interface RoomDoorSpec {
  readonly side: Side;
  /** Nível da porta, em tiles acima do piso (0 = piso/teto/escotilha). */
  readonly levelTiles: number;
  /** Coluna inicial (tiles) para portas top/bottom de 2 tiles. */
  readonly columnTiles?: number;
}

export interface InstantiatedDoorway {
  readonly side: Side;
  readonly levelTiles: number;
  readonly columnTiles?: number;
  readonly rect: TileRect;
}

export interface RoomFeatureSpec extends TileRect {
  readonly kind: SectorRoomFeatureKind;
  readonly halfCover?: boolean;
}

export interface InstantiatedRoom {
  readonly solids: TileSolidSpec[];
  readonly doorways: InstantiatedDoorway[];
  readonly features?: RoomFeatureSpec[];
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

export function sideDoorwayRect(
  widthTiles: number,
  heightTiles: number,
  side: LateralSide,
  levelTiles: number,
): TileRect {
  return {
    x: side === 'left' ? 0 : widthTiles - 1,
    y: heightTiles - 3 - levelTiles,
    width: 1,
    height: DOORWAY_TILES,
  };
}

/** Abertura vertical de 2 tiles no teto (top) ou piso (bottom). */
export function verticalDoorwayRect(
  heightTiles: number,
  side: VerticalSide,
  columnTiles: number,
): TileRect {
  return {
    x: columnTiles,
    y: side === 'top' ? 0 : heightTiles - 1,
    width: DOORWAY_TILES,
    height: 1,
  };
}

/** Máximo nível de escada que ainda tem espaço livre antes do teto. */
export function maxLadderLevel(heightTiles: number): number {
  const headroom = heightTiles - 4;
  return Math.floor(headroom / LADDER_STEP_TILES) * LADDER_STEP_TILES;
}

function rectsOverlap(a: TileRect, b: TileRect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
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

function validateDoors(
  template: RoomTemplate,
  widthTiles: number,
  heightTiles: number,
  doors: readonly RoomDoorSpec[],
): void {
  const seen = new Set<string>();
  const verticalOpenings: Array<{ side: VerticalSide; start: number; end: number }> = [];

  for (const door of doors) {
    if (door.side === 'top' || door.side === 'bottom') {
      if (!template.verticalDoorSides.includes(door.side)) {
        throw new Error(`Template "${template.id}": escotilha "${door.side}" não permitida.`);
      }
      if (door.levelTiles !== 0) {
        throw new Error(`Template "${template.id}": escotilha vertical deve ficar no nível 0.`);
      }
      const column = door.columnTiles;
      if (
        column === undefined ||
        !Number.isInteger(column) ||
        column < 1 ||
        column > widthTiles - 3
      ) {
        throw new Error(
          `Template "${template.id}": coluna ${column ?? 'ausente'} inválida para escotilha (1..${widthTiles - 3}).`,
        );
      }
      const start = column;
      const end = column + DOORWAY_TILES;
      if (verticalOpenings.some((entry) => entry.side === door.side && start < entry.end && entry.start < end)) {
        throw new Error(`Template "${template.id}": escotilhas verticais sobrepostas.`);
      }
      verticalOpenings.push({ side: door.side, start, end });
      continue;
    }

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

  for (const door of doors) {
    if (door.levelTiles > heightTiles - 4) {
      throw new Error(
        `Template "${template.id}": porta no nível ${door.levelTiles} não cabe numa sala de ${heightTiles} tiles (máx ${heightTiles - 4}).`,
      );
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Conteúdo interno determinístico (P4-B)                                     */
/* -------------------------------------------------------------------------- */

/**
 * P6.2/WP1/P2: cobertura tática de piso.
 *
 * O footprint tático continua reservando 1 tile (48 px) em x/width no grid,
 * mas os pares de piso são materializados como **meia-cobertura real**: base
 * apoiada no piso e topo a `HALF_COVER_HEIGHT_PX` (34 px) acima dele. O
 * `collider` agachado (34 px) fica protegido e o collider em pé (50 px) atira
 * por cima. O `sectorBuilder` aplica a altura em px e o `checkWorld` aceita
 * esse offset vertical (32–36 px) apenas para sólidos marcados `halfCover`.
 */
export const LOW_COVER_HEIGHT_TILES = 1;
export const HALF_COVER_HEIGHT_PX = 34;
export const HALF_COVER_MIN_HEIGHT_PX = 32;
export const HALF_COVER_MAX_HEIGHT_PX = 36;

interface ContentContext {
  readonly templateId: RoomTemplateId;
  readonly widthTiles: number;
  readonly heightTiles: number;
  readonly biome: BiomeId;
  readonly rng: Rng;
  readonly solids: TileSolidSpec[];
  readonly reserved: TileRect[];
  readonly features: RoomFeatureSpec[];
  /** Colunas iniciais de escotilhas `bottom` (para localizar o beacon). */
  readonly bottomDoorColumns: readonly number[];
  /** Faixas de acesso de portas laterais que plataformas altas não devem cobrir. */
  readonly doorLanes: readonly TileRect[];
}

function isFree(ctx: ContentContext, rect: TileRect): boolean {
  if (
    rect.x < 1 ||
    rect.y < 1 ||
    rect.x + rect.width > ctx.widthTiles - 1 ||
    rect.y + rect.height > ctx.heightTiles - 1
  ) {
    return false;
  }

  for (const solid of ctx.solids) {
    if (rectsOverlap(rect, solid)) {
      return false;
    }
  }

  for (const reserved of ctx.reserved) {
    if (rectsOverlap(rect, reserved)) {
      return false;
    }
  }

  return true;
}

function place(ctx: ContentContext, rect: TileRect, tile: SectorTile): boolean {
  if (!isFree(ctx, rect)) {
    return false;
  }
  pushSolid(ctx.solids, rect.x, rect.y, rect.width, rect.height, tile);
  return true;
}

function addFeature(ctx: ContentContext, kind: SectorRoomFeatureKind, rect: TileRect): void {
  ctx.features.push({ kind, x: rect.x, y: rect.y, width: rect.width, height: rect.height });
}

/** Sólido `wall` + feature `cover`: cobertura real (bloqueia tiro). */
function addSolidCover(ctx: ContentContext, rect: TileRect): boolean {
  if (!place(ctx, rect, 'wall')) {
    return false;
  }
  addFeature(ctx, 'cover', rect);
  return true;
}

/**
 * P6.2/WP2: meia-cobertura real (`halfCover: true`). O footprint em tiles é
 * 1 tile para colisão de layout/reserva, mas o sectorBuilder materializa em
 * px com `HALF_COVER_HEIGHT_PX` (34 px), base apoiada no piso.
 */
function addHalfCover(ctx: ContentContext, rect: TileRect): boolean {
  if (!isFree(ctx, rect)) {
    return false;
  }
  ctx.solids.push({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    tile: 'wall',
    halfCover: true,
  });
  ctx.features.push({
    kind: 'cover',
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    halfCover: true,
  });
  return true;
}

/**
 * Coluna do beacon de extração, replicando exatamente `floorSegmentsOf` do
 * `sectorBuilder`: o piso é dividido pelas escotilhas `bottom` e o ponto usa
 * o centro do segmento mais largo (empate pela esquerda).
 */
function extractionBeaconColumn(ctx: ContentContext): number {
  const openings = ctx.bottomDoorColumns
    .map((column) => ({ x: column, width: DOORWAY_TILES }))
    .sort((a, b) => a.x - b.x);
  const segments: Array<{ x: number; width: number }> = [];
  let cursor = 0;
  for (const opening of openings) {
    if (opening.x > cursor) {
      segments.push({ x: cursor, width: opening.x - cursor });
    }
    cursor = Math.max(cursor, opening.x + opening.width);
  }
  if (cursor < ctx.widthTiles) {
    segments.push({ x: cursor, width: ctx.widthTiles - cursor });
  }
  const usable = segments
    .filter((segment) => segment.width >= 1)
    .sort((a, b) => b.width - a.width || a.x - b.x);
  const first = usable[0];
  if (!first) {
    return Math.floor(ctx.widthTiles / 2);
  }
  return first.x + Math.max(0, Math.floor(first.width / 2));
}

function isExtractionTemplate(templateId: RoomTemplateId): boolean {
  return (
    templateId === 'extraction_chamber' ||
    templateId === 'extraction_open' ||
    templateId === 'extraction_well' ||
    templateId === 'extraction_sublevel'
  );
}

/**
 * P6.2/WP1: par espaçado de coberturas táticas de piso (`wall` sólidos +
 * `cover`) simétrico em torno do eixo central da sala, desviando de portas
 * (`reserved`), escadas, sólidos existentes e do beacon de extração.
 * Determinístico (sem consumir RNG) para garantir presença em toda seed.
 */
function addFloorCoverPair(
  ctx: ContentContext,
  options: { readonly avoidCenterColumns?: number } = {},
): number {
  // Footprint de 1 tile no grid; a altura real (34 px) é materializada em px.
  const height = 1;
  const y = ctx.heightTiles - 1 - height;
  const center = Math.floor(ctx.widthTiles / 2);
  const extraction = isExtractionTemplate(ctx.templateId);
  const beaconColumn = extraction ? extractionBeaconColumn(ctx) : null;
  const avoidCenter = options.avoidCenterColumns ?? 0;

  const columnAllowed = (x: number): boolean => {
    if (x < 1 || x > ctx.widthTiles - 2) {
      return false;
    }
    if (beaconColumn !== null && (x === beaconColumn - 1 || x === beaconColumn)) {
      return false;
    }
    if (avoidCenter > 0 && x >= center - avoidCenter && x <= center + avoidCenter - 1) {
      return false;
    }
    return isFree(ctx, { x, y, width: 1, height });
  };

  const maxOffset = Math.max(1, Math.floor((ctx.widthTiles - 4) / 2));
  const preferred = Math.max(1, Math.floor(ctx.widthTiles * 0.22));
  const offsets: number[] = [];
  for (let d = 1; d <= maxOffset; d += 1) {
    offsets.push(d);
  }
  offsets.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);

  for (const d of offsets) {
    const leftX = center - 1 - d;
    const rightX = center + d;
    if (leftX === rightX) {
      continue;
    }
    if (!columnAllowed(leftX) || !columnAllowed(rightX)) {
      continue;
    }
    addHalfCover(ctx, { x: leftX, y, width: 1, height });
    addHalfCover(ctx, { x: rightX, y, width: 1, height });
    return 2;
  }

  // Fallback assimétrico (ex.: escada/porta ocupa um dos lados): escolhe as
  // duas colunas livres mais afastadas entre si, deterministicamente.
  const free: number[] = [];
  for (let x = 1; x <= ctx.widthTiles - 2; x += 1) {
    if (columnAllowed(x)) {
      free.push(x);
    }
  }
  if (free.length === 0) {
    return 0;
  }
  const left = free[0];
  const right = free[free.length - 1];
  if (left === undefined) {
    return 0;
  }
  if (right === undefined || right === left) {
    return addHalfCover(ctx, { x: left, y, width: 1, height }) ? 1 : 0;
  }
  addHalfCover(ctx, { x: left, y, width: 1, height });
  addHalfCover(ctx, { x: right, y, width: 1, height });
  return 2;
}

/**
 * P6.2/WP1 (item 3): viga/passarela alta opcional de flanco (`metal`, one-way)
 * a 4–6 tiles do piso, sem escada obrigatória. Fica fora das faixas de portas
 * laterais e só é emitida quando o RNG da sala sorteia a variante.
 */
function addGrappleLane(ctx: ContentContext): void {
  if (ctx.rng() >= 0.72) {
    return;
  }
  const maxWidth = Math.min(4, Math.max(2, ctx.widthTiles - 4));
  const width = randomInt(3, Math.max(3, maxWidth), ctx.rng);
  const preferredLevel = randomInt(4, 6, ctx.rng);
  const levels = [preferredLevel, 5, 4, 6].filter(
    (level, index, list) => list.indexOf(level) === index,
  );
  const startSide: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';
  const sides: LateralSide[] = [startSide, startSide === 'left' ? 'right' : 'left'];

  for (const level of levels) {
    const row = ctx.heightTiles - 1 - level;
    if (row < 1 || row > ctx.heightTiles - 2) {
      continue;
    }
    for (const side of sides) {
      const x = side === 'left' ? 1 : ctx.widthTiles - 1 - width;
      const rect = { x, y: row, width, height: 1 };
      if (!isFree(ctx, rect)) {
        continue;
      }
      if (ctx.doorLanes.some((lane) => rectsOverlap(rect, lane))) {
        continue;
      }
      if (place(ctx, rect, 'metal')) {
        addFeature(ctx, 'grapple_lane', rect);
        return;
      }
    }
  }
}

function addSideAccessLadder(
  ctx: ContentContext,
  door: RoomDoorSpec,
): void {
  if (door.side !== 'left' && door.side !== 'right') {
    return;
  }
  const level = door.levelTiles;
  if (level <= 0) {
    return;
  }
  const floorRow = ctx.heightTiles - 1;
  const landingWidth = Math.min(4, Math.max(2, ctx.widthTiles - 2));
  const landingRow = floorRow - level;
  if (landingRow < 1) {
    return;
  }
  const landingX = door.side === 'left' ? 1 : ctx.widthTiles - 1 - landingWidth;
  place(ctx, { x: landingX, y: landingRow, width: landingWidth, height: 1 }, 'metal');

  for (let step = LADDER_STEP_TILES; step < level; step += LADDER_STEP_TILES) {
    const row = floorRow - step;
    if (row <= 1) {
      continue;
    }
    const x = door.side === 'left' ? 1 : ctx.widthTiles - 3;
    place(ctx, { x, y: row, width: 2, height: 1 }, 'metal');
  }
}

function addTopDoorLadder(ctx: ContentContext, door: RoomDoorSpec): void {
  if (door.side !== 'top') {
    return;
  }
  const column = door.columnTiles;
  if (column === undefined) {
    return;
  }
  const floorRow = ctx.heightTiles - 1;
  const pushLadder = (x: number, y: number): void => {
    const rect = { x, y, width: DOORWAY_TILES, height: 1 };
    if (
      rect.x < 1 ||
      rect.y < 1 ||
      rect.x + rect.width > ctx.widthTiles - 1 ||
      rect.y + rect.height > ctx.heightTiles - 1
    ) {
      return;
    }
    if (ctx.solids.some((solid) => rectsOverlap(rect, solid))) {
      return;
    }
    pushSolid(ctx.solids, rect.x, rect.y, rect.width, rect.height, 'metal');
  };

  for (let row = floorRow - LADDER_STEP_TILES; row > 1; row -= LADDER_STEP_TILES) {
    pushLadder(column, row);
  }
  pushLadder(column, 1);
}

function addCoverPillars(ctx: ContentContext, count: number, height = 2): void {
  let placed = 0;
  for (let attempt = 0; attempt < count * 8 && placed < count; attempt += 1) {
    const width = 1;
    const pillarHeight = Math.min(height, Math.max(1, ctx.heightTiles - 4));
    const x = randomInt(1, Math.max(1, ctx.widthTiles - 2), ctx.rng);
    const y = ctx.heightTiles - 1 - pillarHeight;
    if (place(ctx, { x, y, width, height: pillarHeight }, 'wall')) {
      addFeature(ctx, 'cover', { x, y, width, height: pillarHeight });
      placed += 1;
    }
  }
}

function addMezzanineSlabs(
  ctx: ContentContext,
  topLevel: number,
  widthRatio: number,
  kind: SectorRoomFeatureKind = 'platform',
): void {
  const inner = Math.max(1, ctx.widthTiles - 2);
  const baseSlabWidth = Math.max(2, Math.min(inner, Math.floor(inner * widthRatio)));
  const levels: number[] = [];
  for (let level = LADDER_STEP_TILES; level <= topLevel; level += LADDER_STEP_TILES) {
    levels.push(level);
  }
  const startSide: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';

  levels.forEach((level, index) => {
    const row = ctx.heightTiles - 1 - level;
    if (row < 1) {
      return;
    }
    const slabWidth = Math.max(
      2,
      Math.min(inner, baseSlabWidth + randomInt(-1, 1, ctx.rng)),
    );
    const side: LateralSide =
      (index % 2 === 0 ? startSide : startSide === 'left' ? 'right' : 'left');
    const x = side === 'left' ? 1 : ctx.widthTiles - 1 - slabWidth;
    const rect = { x, y: row, width: slabWidth, height: 1 };
    if (place(ctx, rect, 'metal')) {
      addFeature(ctx, kind, rect);
      return;
    }
    const alternativeX = side === 'left' ? ctx.widthTiles - 1 - slabWidth : 1;
    const alternative = { x: alternativeX, y: row, width: slabWidth, height: 1 };
    if (place(ctx, alternative, 'metal')) {
      addFeature(ctx, kind, alternative);
    }
  });
}

function addStaggeredLedges(ctx: ContentContext, topLevel: number): void {
  const inner = Math.max(1, ctx.widthTiles - 2);
  const width = Math.max(2, Math.min(4, Math.floor(inner * 0.7)));
  let side: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';
  for (let level = LADDER_STEP_TILES; level <= topLevel; level += LADDER_STEP_TILES) {
    const row = ctx.heightTiles - 1 - level;
    if (row < 1) {
      continue;
    }
    const x = side === 'left' ? 1 : ctx.widthTiles - 1 - width;
    const rect = { x, y: row, width, height: 1 };
    if (place(ctx, rect, 'metal')) {
      addFeature(ctx, 'ledge', rect);
    }
    side = side === 'left' ? 'right' : 'left';
  }
}

function addAmbushCover(ctx: ContentContext): void {
  const vertical = ctx.rng() < 0.5;
  const count = randomInt(3, 5, ctx.rng);
  for (let index = 0; index < count; index += 1) {
    const y = ctx.heightTiles - 2 - (vertical ? index % 2 : 0);
    const xBase = 1 + Math.floor((ctx.widthTiles - 2) / (count + 1)) * (index + 1);
    const x = Math.min(Math.max(1, xBase + (ctx.rng() < 0.5 ? -1 : 1)), ctx.widthTiles - 2);
    const columnHeight = vertical ? Math.min(3, ctx.heightTiles - 3) : 1;
    const rect = { x, y: ctx.heightTiles - 1 - columnHeight, width: 1, height: columnHeight };
    if (place(ctx, rect, 'wall')) {
      addFeature(ctx, 'cover', rect);
    }
  }
}

function addNicheAlcoves(ctx: ContentContext): void {
  const side: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';
  const x = side === 'left' ? 1 : ctx.widthTiles - 2;
  const height = Math.max(2, Math.min(3, ctx.heightTiles - 3));
  const rect = { x, y: ctx.heightTiles - 1 - height, width: 1, height };
  if (place(ctx, rect, 'wall')) {
    addFeature(ctx, 'niche', {
      x: side === 'left' ? 1 : ctx.widthTiles - 3,
      y: ctx.heightTiles - 2,
      width: 2,
      height: 1,
    });
  }
  if (ctx.widthTiles >= 12) {
    const otherX = side === 'left' ? ctx.widthTiles - 2 : 1;
    const otherRect = { x: otherX, y: ctx.heightTiles - 1 - height, width: 1, height };
    if (place(ctx, otherRect, 'wall')) {
      addFeature(ctx, 'niche', {
        x: side === 'left' ? ctx.widthTiles - 3 : 1,
        y: ctx.heightTiles - 2,
        width: 2,
        height: 1,
      });
    }
  }
}

function addBridgeRisk(ctx: ContentContext): void {
  const inner = Math.max(1, ctx.widthTiles - 2);
  const width = Math.max(4, Math.floor(inner * 0.62));
  const x = 1 + Math.floor((inner - width) / 2);
  const level = LADDER_STEP_TILES;
  const row = ctx.heightTiles - 1 - level;
  if (row >= 1) {
    const bridge = { x, y: row, width, height: 1 };
    if (place(ctx, bridge, 'metal')) {
      addFeature(ctx, 'bridge', bridge);
    }
  }
  addFeature(ctx, 'hazard_basin', {
    x: Math.max(1, x - 1),
    y: ctx.heightTiles - 1,
    width: Math.min(ctx.widthTiles - 2, width + 2),
    height: 1,
  });
}

function addExtractionGeometry(ctx: ContentContext): void {
  const center = Math.floor(ctx.widthTiles / 2);
  // Mantém o piso central livre para o beacon; plataformas ficam nas bordas.
  const sides: LateralSide[] = ['left', 'right'];
  for (const side of sides) {
    const width = Math.min(3, Math.max(2, Math.floor(ctx.widthTiles * 0.22)));
    const x = side === 'left' ? 1 : ctx.widthTiles - 1 - width;
    const topLevel = maxLadderLevel(ctx.heightTiles);
    for (let level = LADDER_STEP_TILES; level <= topLevel; level += LADDER_STEP_TILES) {
      const row = ctx.heightTiles - 1 - level;
      if (row < 1) {
        continue;
      }
      const rect = { x, y: row, width, height: 1 };
      if (place(ctx, rect, 'metal')) {
        addFeature(ctx, 'container_anchor', rect);
      }
    }
  }

  // Cobertura baixa longe do centro do beacon.
  for (const side of sides) {
    const x = side === 'left' ? 1 : ctx.widthTiles - 2;
    if (Math.abs(x - center) <= 2) {
      continue;
    }
    const height = Math.min(2, ctx.heightTiles - 3);
    if (height > 0) {
      const rect = { x, y: ctx.heightTiles - 1 - height, width: 1, height };
      if (place(ctx, rect, 'wall')) {
        addFeature(ctx, 'cover', rect);
      }
    }
  }
}

/**
 * `extraction_open` (P6.2/WP1): barricadas táticas laterais nos dois acessos
 * (1–2 tiles de altura), mantendo o centro/beacon livre e sem sobrepor portas.
 */
function addExtractionOpenBarricades(ctx: ContentContext): void {
  const height = Math.min(2, Math.max(1, ctx.heightTiles - 3));
  const y = ctx.heightTiles - 1 - height;
  const beaconColumn = extractionBeaconColumn(ctx);
  const columnAllowed = (x: number): boolean => {
    if (x < 1 || x > ctx.widthTiles - 2) {
      return false;
    }
    if (x === beaconColumn - 1 || x === beaconColumn) {
      return false;
    }
    return isFree(ctx, { x, y, width: 1, height });
  };

  let leftX: number | null = null;
  for (let x = 3; x <= ctx.widthTiles - 4; x += 1) {
    if (columnAllowed(x)) {
      leftX = x;
      break;
    }
  }
  let rightX: number | null = null;
  for (let x = ctx.widthTiles - 4; x >= 3; x -= 1) {
    if (x !== leftX && columnAllowed(x)) {
      rightX = x;
      break;
    }
  }
  if (leftX !== null) {
    addSolidCover(ctx, { x: leftX, y, width: 1, height });
  }
  if (rightX !== null) {
    addSolidCover(ctx, { x: rightX, y, width: 1, height });
  }
}

/**
 * `extraction_well` (P6.2/WP1): abas/cobertura superior sólida acima do piso
 * para bloquear tiros vindos da escotilha vertical do poço, desviando da
 * coluna reservada da escotilha.
 */
function addWellCanopy(ctx: ContentContext): void {
  const floorRow = ctx.heightTiles - 1;
  const row = floorRow - 4;
  if (row < 1) {
    return;
  }
  const width = Math.min(3, Math.max(2, ctx.widthTiles - 2));
  if (width < 1) {
    return;
  }
  const center = Math.floor(ctx.widthTiles / 2);
  const candidates: number[] = [];
  for (let x = 1; x <= ctx.widthTiles - 1 - width; x += 1) {
    candidates.push(x);
  }
  candidates.sort((a, b) => {
    const da = Math.abs(a + width / 2 - center);
    const db = Math.abs(b + width / 2 - center);
    return da - db || a - b;
  });

  let placed = 0;
  for (const x of candidates) {
    if (placed >= 2) {
      break;
    }
    const rect = { x, y: row, width, height: 1 };
    if (!isFree(ctx, rect)) {
      continue;
    }
    if (place(ctx, rect, 'wall')) {
      addFeature(ctx, 'cover', rect);
      placed += 1;
    }
  }
}

/**
 * `extraction_sublevel` (P6.2/WP1): plataformas de controle elevadas nos dois
 * flancos (3 e 6 tiles) vigiando a entrada inferior, cada uma com cobertura
 * baixa voltada para o centro.
 */
function addSublevelControlPlatforms(ctx: ContentContext): void {
  const floorRow = ctx.heightTiles - 1;
  const topLevel = Math.min(maxLadderLevel(ctx.heightTiles), 6);
  const width = Math.min(3, Math.max(2, Math.floor(ctx.widthTiles * 0.24)));
  const levels: number[] = [];
  for (const level of [LADDER_STEP_TILES, LADDER_STEP_TILES * 2]) {
    if (level <= topLevel) {
      levels.push(level);
    }
  }

  for (const level of levels) {
    const row = floorRow - level;
    if (row < 1) {
      continue;
    }
    for (const side of ['left', 'right'] as const) {
      const maxStep = Math.max(0, ctx.widthTiles - 2 - width - 1);
      for (let step = 0; step <= maxStep; step += 1) {
        const x = side === 'left' ? 1 + step : ctx.widthTiles - 1 - width - step;
        const rect = { x, y: row, width, height: 1 };
        if (!isFree(ctx, rect)) {
          continue;
        }
        if (!place(ctx, rect, 'metal')) {
          continue;
        }
        addFeature(ctx, 'container_anchor', rect);
        const coverX = side === 'left' ? rect.x + rect.width - 1 : rect.x;
        const coverRect = { x: coverX, y: row - 1, width: 1, height: 1 };
        if (row - 1 >= 1 && isFree(ctx, coverRect)) {
          if (place(ctx, coverRect, 'wall')) {
            addFeature(ctx, 'cover', coverRect);
          }
        }
        break;
      }
    }
  }
}

/**
 * `ambush_u` (P6.2/WP1): fosso central marcado como `hazard_basin` e duas
 * varandas laterais elevadas de fogo cruzado (plataformas `metal` `platform`,
 * com cobertura voltada ao centro), distinto do layout em L de `ambush_l`.
 */
function addAmbushUPitAndBalconies(ctx: ContentContext, topLevel: number): void {
  const floorRow = ctx.heightTiles - 1;
  const center = Math.floor(ctx.widthTiles / 2);
  const pitWidth = Math.min(6, Math.max(2, Math.floor(ctx.widthTiles * 0.25)));
  const pitX = Math.min(
    Math.max(1, center - Math.floor(pitWidth / 2)),
    Math.max(1, ctx.widthTiles - 1 - pitWidth),
  );
  addFeature(ctx, 'hazard_basin', {
    x: pitX,
    y: floorRow,
    width: Math.min(pitWidth, ctx.widthTiles - 2),
    height: 1,
  });

  const balconyWidth = Math.min(4, Math.max(2, Math.floor(ctx.widthTiles * 0.26)));
  const maxBalconyLevel = Math.min(topLevel, 9);
  const levels: number[] = [];
  for (let level = LADDER_STEP_TILES; level <= maxBalconyLevel; level += LADDER_STEP_TILES) {
    levels.push(level);
  }

  let placedPair = false;
  for (const level of levels) {
    const row = floorRow - level;
    if (row < 1) {
      continue;
    }
    const leftRect = { x: 1, y: row, width: balconyWidth, height: 1 };
    const rightRect = {
      x: ctx.widthTiles - 1 - balconyWidth,
      y: row,
      width: balconyWidth,
      height: 1,
    };
    if (!isFree(ctx, leftRect) || !isFree(ctx, rightRect)) {
      continue;
    }
    if (place(ctx, leftRect, 'metal')) {
      addFeature(ctx, 'platform', leftRect);
    }
    if (place(ctx, rightRect, 'metal')) {
      addFeature(ctx, 'platform', rightRect);
    }
    const leftCoverRow = row - 1;
    if (leftCoverRow >= 1) {
      const leftCover = {
        x: leftRect.x + leftRect.width - 1,
        y: leftCoverRow,
        width: 1,
        height: 1,
      };
      const rightCover = { x: rightRect.x, y: leftCoverRow, width: 1, height: 1 };
      if (isFree(ctx, leftCover) && place(ctx, leftCover, 'wall')) {
        addFeature(ctx, 'cover', leftCover);
      }
      if (isFree(ctx, rightCover) && place(ctx, rightCover, 'wall')) {
        addFeature(ctx, 'cover', rightCover);
      }
    }
    placedPair = true;
    break;
  }

  // Fallback: garante ao menos uma varanda de cada lado se um nível colidiu.
  if (!placedPair) {
    for (const level of levels) {
      const row = floorRow - level;
      if (row < 1) {
        continue;
      }
      const leftRect = { x: 1, y: row, width: balconyWidth, height: 1 };
      if (isFree(ctx, leftRect) && place(ctx, leftRect, 'metal')) {
        addFeature(ctx, 'platform', leftRect);
      }
      const rightRect = {
        x: ctx.widthTiles - 1 - balconyWidth,
        y: row,
        width: balconyWidth,
        height: 1,
      };
      if (isFree(ctx, rightRect) && place(ctx, rightRect, 'metal')) {
        addFeature(ctx, 'platform', rightRect);
      }
      if (
        ctx.features.some(
          (feature) => feature.kind === 'platform' && feature.y === row,
        )
      ) {
        break;
      }
    }
  }

  addFloorCoverPair(ctx, {
    avoidCenterColumns: Math.ceil(pitWidth / 2),
  });
}

function addMicroLedge(ctx: ContentContext): void {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const width = randomInt(2, 3, ctx.rng);
    const row = randomInt(2, Math.max(2, ctx.heightTiles - 3), ctx.rng);
    const side: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';
    const x = side === 'left' ? 1 : ctx.widthTiles - 1 - width;
    const rect = { x, y: row, width, height: 1 };
    if (place(ctx, rect, 'metal')) {
      addFeature(ctx, 'ledge', rect);
      return;
    }
  }
}

function generateTemplateContent(ctx: ContentContext): void {
  const topLevel = maxLadderLevel(ctx.heightTiles);
  const metro = ctx.biome === 'metro';

  switch (ctx.templateId) {
    case 'spawn_room':
      // Sala de spawn limpa; uma laje auxiliar alta não bloqueia o piso central.
      if (ctx.rng() < 0.5) {
        addMicroLedge(ctx);
      }
      return;
    case 'corridor_h':
    case 'corridor_v':
      if (ctx.rng() < 0.6) {
        addMicroLedge(ctx);
      }
      return;
    case 'shaft_deep':
    case 'shaft_multi':
      addStaggeredLedges(ctx, Math.min(topLevel, 12));
      return;
    case 'corridor_broken': {
      const ledges = Math.min(2, Math.floor(ctx.widthTiles / 10));
      addCoverPillars(ctx, ledges, 1);
      if (ctx.heightTiles >= 6) {
        const side: LateralSide = ctx.rng() < 0.5 ? 'left' : 'right';
        const row = ctx.heightTiles - 2;
        const width = Math.min(4, ctx.widthTiles - 2);
        const x = side === 'left' ? 1 : ctx.widthTiles - 1 - width;
        const rect = { x, y: row, width, height: 1 };
        if (place(ctx, rect, 'metal')) {
          addFeature(ctx, 'ledge', rect);
        }
      }
      return;
    }
    case 'corridor_pillars':
      addCoverPillars(ctx, randomInt(2, 4, ctx.rng), ctx.heightTiles >= 7 ? 2 : 1);
      return;
    case 'ambush_l':
      addFloorCoverPair(ctx);
      addAmbushCover(ctx);
      if (!metro) {
        addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.45);
      }
      return;
    case 'ambush_u':
      addAmbushUPitAndBalconies(ctx, topLevel);
      return;
    case 'mezzanine_hatch':
      addFloorCoverPair(ctx);
      addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.62);
      addCoverPillars(ctx, 1, 1);
      return;
    case 'bridge_hazard':
      addBridgeRisk(ctx);
      if (!metro) {
        addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.55, 'bridge');
      }
      addGrappleLane(ctx);
      return;
    case 'niche_vaults':
      addNicheAlcoves(ctx);
      if (!metro) {
        addMezzanineSlabs(ctx, Math.min(topLevel, 6), 0.5);
      }
      return;
    case 'gallery_split':
      addFloorCoverPair(ctx);
      addCoverPillars(ctx, randomInt(2, 4, ctx.rng), 2);
      if (!metro) {
        addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.58);
      }
      addGrappleLane(ctx);
      return;
    case 'hall_columns':
      addFloorCoverPair(ctx);
      addCoverPillars(ctx, randomInt(2, 4, ctx.rng), 2);
      if (!metro) {
        addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.58);
      }
      return;
    case 'hall_tall':
      addFloorCoverPair(ctx);
      addMezzanineSlabs(ctx, Math.min(topLevel, 9), 0.62);
      addGrappleLane(ctx);
      return;
    case 'shop_room':
      addFloorCoverPair(ctx);
      addMezzanineSlabs(ctx, Math.min(topLevel, 6), 0.62);
      return;
    case 'walkway_split':
      addMezzanineSlabs(ctx, Math.min(topLevel, 6), 0.62);
      return;
    case 'atrium_stacked':
      addFloorCoverPair(ctx);
      addMezzanineSlabs(ctx, Math.min(topLevel, 12), 0.6);
      addCoverPillars(ctx, 1, 1);
      return;
    case 'atrium_grand':
      addFloorCoverPair(ctx);
      addMezzanineSlabs(ctx, Math.min(topLevel, 12), 0.64);
      addCoverPillars(ctx, 2, 1);
      addGrappleLane(ctx);
      return;
    case 'vault_room':
      // Cofre usa o piso para o container; sem lajes largas no metrô.
      addCoverPillars(ctx, 1, 1);
      return;
    case 'extraction_chamber':
      addExtractionGeometry(ctx);
      addFloorCoverPair(ctx);
      addMicroLedge(ctx);
      return;
    case 'extraction_open':
      addExtractionGeometry(ctx);
      addExtractionOpenBarricades(ctx);
      addMicroLedge(ctx);
      return;
    case 'extraction_well':
      addExtractionGeometry(ctx);
      addFloorCoverPair(ctx);
      addWellCanopy(ctx);
      addMicroLedge(ctx);
      return;
    case 'extraction_sublevel':
      addSublevelControlPlatforms(ctx);
      addFloorCoverPair(ctx);
      addMicroLedge(ctx);
      return;
    default:
      return;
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
  validateDoors(template, widthTiles, heightTiles, doors);

  const solids: TileSolidSpec[] = [];
  const doorways: InstantiatedDoorway[] = [];
  const features: RoomFeatureSpec[] = [];

  const lateral = doors.filter((door): door is RoomDoorSpec & { side: LateralSide } =>
    door.side === 'left' || door.side === 'right',
  );
  const topDoors = doors.filter((door) => door.side === 'top');
  const bottomDoors = doors.filter((door) => door.side === 'bottom');

  const openingsFor = (
    entries: readonly RoomDoorSpec[],
    side: VerticalSide,
  ): Array<{ x: number; width: number }> =>
    entries
      .map((door) => ({ x: door.columnTiles ?? 0, width: DOORWAY_TILES }))
      .filter(() => side === 'top' || side === 'bottom');

  const addHorizontalWallWithOpenings = (
    row: number,
    tile: SectorTile,
    openings: readonly { x: number; width: number }[],
  ): void => {
    const sorted = [...openings].sort((a, b) => a.x - b.x);
    let cursor = 0;
    for (const opening of sorted) {
      if (opening.x > cursor) {
        pushSolid(solids, cursor, row, opening.x - cursor, WALL_TILES, tile);
      }
      cursor = Math.max(cursor, opening.x + opening.width);
    }
    if (cursor < widthTiles) {
      pushSolid(solids, cursor, row, widthTiles - cursor, WALL_TILES, tile);
    }
  };

  addHorizontalWallWithOpenings(0, 'wall', openingsFor(topDoors, 'top'));
  addHorizontalWallWithOpenings(heightTiles - 1, 'floor', openingsFor(bottomDoors, 'bottom'));

  const leftLevels = lateral.filter((door) => door.side === 'left').map((door) => door.levelTiles);
  const rightLevels = lateral.filter((door) => door.side === 'right').map((door) => door.levelTiles);
  addSideWall(solids, 0, heightTiles, leftLevels);
  addSideWall(solids, widthTiles - 1, heightTiles, rightLevels);

  for (const door of doors) {
    let rect: TileRect;
    if (door.side === 'left' || door.side === 'right') {
      rect = sideDoorwayRect(widthTiles, heightTiles, door.side, door.levelTiles);
    } else {
      rect = verticalDoorwayRect(heightTiles, door.side, door.columnTiles ?? 1);
    }
    doorways.push({
      side: door.side,
      levelTiles: door.levelTiles,
      ...(door.columnTiles === undefined ? {} : { columnTiles: door.columnTiles }),
      rect,
    });
    if (door.side === 'top' || door.side === 'bottom') {
      features.push({
        kind: 'hatch',
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      });
    }
  }

  const reserved: TileRect[] = [];
  for (const door of topDoors) {
    const column = door.columnTiles ?? 1;
    reserved.push({ x: column, y: 1, width: DOORWAY_TILES, height: heightTiles - 2 });
  }
  for (const door of bottomDoors) {
    const column = door.columnTiles ?? 1;
    reserved.push({ x: column, y: 1, width: DOORWAY_TILES, height: heightTiles - 2 });
  }
  for (const door of lateral) {
    if (door.levelTiles !== 0) {
      continue;
    }
    const x = door.side === 'left' ? 1 : widthTiles - 3;
    reserved.push({
      x,
      y: heightTiles - 3,
      width: 2,
      height: 2,
    });
  }

  const bottomDoorColumns = bottomDoors.map((door) => door.columnTiles ?? 1);
  const doorLanes: TileRect[] = [];
  for (const door of lateral) {
    const rect = sideDoorwayRect(widthTiles, heightTiles, door.side, door.levelTiles);
    const lane: TileRect =
      door.side === 'left'
        ? { x: 0, y: Math.max(1, rect.y - 1), width: 3, height: rect.height + 2 }
        : {
            x: widthTiles - 3,
            y: Math.max(1, rect.y - 1),
            width: 3,
            height: rect.height + 2,
          };
    doorLanes.push(lane);
  }

  const ctx: ContentContext = {
    templateId,
    widthTiles,
    heightTiles,
    biome,
    rng,
    solids,
    reserved,
    features,
    bottomDoorColumns,
    doorLanes,
  };

  // Acessos primeiro; features internas desviam das plataformas/escadas.
  for (const door of lateral) {
    addSideAccessLadder(ctx, door);
  }
  for (const door of topDoors) {
    addTopDoorLadder(ctx, door);
  }

  generateTemplateContent(ctx);

  return features.length > 0 ? { solids, doorways, features } : { solids, doorways };
}

/* -------------------------------------------------------------------------- */
/* Corredor de costura (poço/escada entre duas salas)                         */
/* -------------------------------------------------------------------------- */

export interface StitchDoorSpec {
  readonly side: LateralSide;
  /** Nível relativo ao piso do próprio corredor. */
  readonly levelTiles: number;
}

/**
 * Corredor curto que costura duas salas. Se os pisos têm alturas diferentes,
 * o corredor vira um poço estreito: piso no nível mais baixo, patamar largo no
 * nível mais alto e escada de 3 em 3 tiles entre os dois.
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

  const solids: TileSolidSpec[] = [];
  const doorways: InstantiatedDoorway[] = [];

  const sideLevels = new Map<LateralSide, number[]>();
  for (const door of doors) {
    const levels = sideLevels.get(door.side) ?? [];
    levels.push(door.levelTiles);
    sideLevels.set(door.side, levels);
  }
  for (const levels of sideLevels.values()) {
    levels.sort((a, b) => a - b);
    for (let index = 1; index < levels.length; index += 1) {
      const previous = levels[index - 1] ?? 0;
      const current = levels[index] ?? 0;
      if (current - previous < 2) {
        throw new Error(
          'Corredor de costura: duas portas no mesmo lado precisam de pelo menos 2 tiles de separação.',
        );
      }
    }
  }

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
  const positiveLevels = [...new Set(levels.filter((level) => level > 0))].sort((a, b) => a - b);

  if (positiveLevels.length > 0) {
    const floorRow = heightTiles - 1;
    const platformLevels: number[] = [];
    let cursor = 0;
    for (const target of positiveLevels) {
      while (target - cursor > LADDER_STEP_TILES) {
        cursor += LADDER_STEP_TILES;
        platformLevels.push(cursor);
      }
      platformLevels.push(target);
      cursor = target;
    }

    for (const level of platformLevels) {
      const row = floorRow - level;
      if (row < 1) {
        continue;
      }
      // Plataforma de largura útil: alcança qualquer porta lateral e forma
      // uma cadeia de degraus de <= 3 tiles (sem grapple).
      pushSolid(solids, 1, row, Math.max(1, widthTiles - 2), 1, 'metal');
    }
  }

  return { solids, doorways };
}

/* -------------------------------------------------------------------------- */
/* Superfícies caminháveis (px)                                               */
/* -------------------------------------------------------------------------- */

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

  const blocksSurface = (blocker: SectorSolid, surface: SectorSolid, x: number, x2: number): boolean => {
    if (blocker === surface) {
      return false;
    }
    // P6.2/WP2: meia-cobertura não segmenta a análise de piso (continua
    // sólida contra containers/spawns via sobreposição), evitando desconectar
    // segmentos de piso em salas com escotilhas; patrulhas são segmentadas no
    // sectorBuilder para não atravessar a meia-cobertura.
    if (blocker.halfCover === true) {
      return false;
    }
    const kind = solidTileKind(blocker);
    if (kind !== 'wall' && kind !== 'fragile') {
      return false;
    }
    // Bloqueadores apoiados sobre a superfície (base no topo dela).
    if (blocker.y + blocker.height !== surface.y) {
      return false;
    }
    // Paredes laterais da sala encostadas nos limites não segmentam o piso.
    if (blocker.x <= left || blocker.x + blocker.width >= right) {
      return false;
    }
    return blocker.x < x2 && blocker.x + blocker.width > x;
  };

  for (const solid of solids) {
    if (solid.y <= bounds.y) {
      continue;
    }

    // P6.2/WP2: meia-cobertura (sólido `wall` de ~34 px) não é superfície
    // caminhável — nunca deve receber spawn, patrulha ou container.
    if (solid.halfCover === true) {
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

    const blocked: Array<[number, number]> = [];
    for (const blocker of solids) {
      if (!blocksSurface(blocker, solid, x, x2)) {
        continue;
      }
      const start = Math.max(x, blocker.x);
      const end = Math.min(x2, blocker.x + blocker.width);
      if (end > start) {
        blocked.push([start, end]);
      }
    }

    if (blocked.length === 0) {
      surfaces.push({ x, y: solid.y, width });
      continue;
    }

    blocked.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cursor = x;
    for (const [start, end] of blocked) {
      if (start > cursor) {
        const segmentWidth = start - cursor;
        if (segmentWidth >= minWidthPx) {
          surfaces.push({ x: cursor, y: solid.y, width: segmentWidth });
        }
      }
      cursor = Math.max(cursor, end);
    }
    if (x2 > cursor) {
      const segmentWidth = x2 - cursor;
      if (segmentWidth >= minWidthPx) {
        surfaces.push({ x: cursor, y: solid.y, width: segmentWidth });
      }
    }
  }

  surfaces.sort((a, b) => a.y - b.y || a.x - b.x);
  return surfaces;
}
