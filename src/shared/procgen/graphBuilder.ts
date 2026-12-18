/**
 * Grafo de salas do setor procedural (v0.3 → P4-B/WP4.8).
 *
 * Núcleo puro: decide **topologia, tipos de sala, dimensões e densidades** a
 * partir da seed. Posições/sólidos são do `sectorBuilder`.
 *
 * ## P4-B — malha não linear
 *
 * O setor é uma malha **2×5** de módulos (10 salas) com corredores laterais em
 * todas as colunas e uma seleção determinística de **3–5 ligações verticais**
 * (escotilhas top/bottom). Isso cria 2–4 ciclos reais além de rotas altas e
 * baixas. Duas folhas ficam nas pontas (cofre à esquerda e módulo opcional à
 * direita), e duas salas da malha são marcadas `optional` quando removê-las não
 * desconecta as extrações (nichos/atalhos frágeis).
 *
 * As câmaras de extração têm três topologias sorteadas por (seed, bioma):
 * - `open_passage`: duas entradas laterais, sem escotilha na coluna;
 * - `well`: piso + entrada superior pela escotilha;
 * - `sublevel`: piso elevado + entrada inferior pela escotilha.
 *
 * Tudo continua determinístico por `(seed, biomeId)`; nenhuma fonte de RNG
 * além de `mulberry32`/`fnv1a`. Nenhuma importação de Phaser/React/src/game.
 */
import type { BiomeId } from '../biomes';
import { populationProfileForBiome } from '../biomes';
import type { EnemyArchetypeId } from '../combat';
import type { ItemId } from '../items';
import type { LootTableId } from '../loot';
import type { LootCrateProfileId } from '../lootCrateProfile';
import {
  deriveRoomTheme,
  pickThemedLootCrateProfile,
} from './roomTheme';
import { RAID_CONFIG } from '../raid';
import type { ExtractionTopology, RoomKind } from '../sector';
import {
  getRoomTemplate,
  ROOM_TEMPLATES,
  TILE_SIZE,
  WORLD_MARGIN_TILES,
  WORLD_MAX_HEIGHT,
  WORLD_MAX_WIDTH,
  type RoomTemplate,
  type RoomTemplateId,
  type VerticalSide,
  type WeightedCount,
} from './roomTemplates';
import {
  fnv1a,
  mulberry32,
  pickWeighted,
  randomInt,
  seedForBiome,
  shuffle,
  type Rng,
} from './seedMath';

/* -------------------------------------------------------------------------- */
/* Constantes                                                                 */
/* -------------------------------------------------------------------------- */

export const MIN_ENEMIES = 8;
export const MAX_ENEMIES = 14;
export const MIN_CONTAINERS = 5;
export const MAX_CONTAINERS = 9;
export const MIN_COMMON_CRATES = 3;
export const MAX_COMMON_CRATES = 7;

/** Sala garantida com o cofre: 1 aresta opcional (a de menor profundidade). */
export const VAULT_GUARANTEED_ITEM: ItemId = 'loot_electronics';

/** Dimensões máximas de conteúdo úteis (mundo menos as margens). */
export const CONTENT_MAX_WIDTH_TILES =
  (WORLD_MAX_WIDTH - 2 * WORLD_MARGIN_TILES * TILE_SIZE) / TILE_SIZE;
export const CONTENT_MAX_HEIGHT_TILES =
  (WORLD_MAX_HEIGHT - 2 * WORLD_MARGIN_TILES * TILE_SIZE) / TILE_SIZE;

/** Malha P4-B: 2 linhas × 5 colunas + 2 folhas = 12 salas principais. */
export const GRID_COLUMNS = 5;
export const GRID_GAP_TILES = 4;
export const LEAF_STITCH_TILES = 4;
export const HOST_UPPER_LEVELS = [6, 9, 12] as const;

export type ArchetypeId = EnemyArchetypeId;

export type NodeRole = 'spawn' | 'chain' | 'extraction' | 'vault' | 'optional';

export type GridRow = 'bottom' | 'top';

export interface GridCellRef {
  readonly row: GridRow;
  readonly col: number;
}

export interface GridLeafPlan {
  readonly roomId: string;
  readonly hostRoomId: string;
  readonly side: 'left' | 'right';
  readonly role: 'vault' | 'optional';
  readonly upperLevelTiles: number;
}

export interface GridExtractionPlan {
  readonly roomId: string;
  readonly topology: ExtractionTopology;
}

export interface GridPlan {
  readonly columns: number;
  readonly gapTiles: number;
  readonly columnWidthsTiles: readonly number[];
  readonly rungs: readonly number[];
  readonly spawnCellId: string;
  readonly extractionPlans: readonly GridExtractionPlan[];
  readonly optionalGridRoomIds: readonly string[];
  readonly leaves: readonly GridLeafPlan[];
}

export interface EnemyPlan {
  readonly archetypeId: ArchetypeId;
}

export interface ContainerPlan {
  readonly tableId: LootTableId;
  /** WP4.9: perfil temático dos caixotes ordinários (ausente nos especiais). */
  readonly profileId?: LootCrateProfileId;
  readonly title?: string;
  readonly textureKey?: string;
  readonly guaranteed?: ItemId;
}

export interface RoomPopulationPlan {
  readonly roomId: string;
  readonly enemies: readonly EnemyPlan[];
  readonly containers: readonly ContainerPlan[];
}

export interface SectorGraphNode {
  readonly id: string;
  readonly templateId: RoomTemplateId;
  readonly kind: RoomKind;
  readonly role: NodeRole;
  readonly parentId: string | null;
  /** Distância de grafo (arestas) até o spawn. */
  readonly depth: number;
  /** Id da folha que esta sala hospeda (porta elevada), se houver. */
  readonly hostOf: string | null;
  /** Posição na malha 2×5 (ausente nas folhas). */
  readonly grid?: GridCellRef;
  /** Dimensões já decididas (P4-B: compartilhadas pela coluna). */
  readonly widthTiles?: number;
  readonly heightTiles?: number;
  readonly extractionTopology?: ExtractionTopology;
}

export interface SectorGraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** `true` quando a aresta usa a porta elevada do nó `from`. */
  readonly upper: boolean;
  /** P4-B: como a aresta é materializada. */
  readonly placement?: 'horizontal' | 'vertical' | 'upper';
  readonly fromSide?: VerticalSide | 'left' | 'right';
  readonly toSide?: VerticalSide | 'left' | 'right';
}

export interface SectorGraph {
  readonly seed: number;
  readonly rootId: string;
  readonly nodes: readonly SectorGraphNode[];
  readonly edges: readonly SectorGraphEdge[];
  readonly extractionRoomIds: readonly [string, string];
  readonly vaultRoomId: string;
  readonly population: readonly RoomPopulationPlan[];
  readonly gridPlan: GridPlan;
}

/* -------------------------------------------------------------------------- */
/* Tabelas nomeadas                                                           */
/* -------------------------------------------------------------------------- */

interface TemplateWeight {
  readonly value: RoomTemplateId;
  readonly weight: number;
}

const GRID_POOL: Readonly<Record<BiomeId, readonly TemplateWeight[]>> = {
  industrial: [
    { value: 'corridor_h', weight: 4 },
    { value: 'corridor_broken', weight: 3 },
    { value: 'corridor_pillars', weight: 3 },
    { value: 'atrium_stacked', weight: 2 },
    { value: 'ambush_l', weight: 1 },
    { value: 'ambush_u', weight: 1 },
    { value: 'mezzanine_hatch', weight: 2 },
    { value: 'bridge_hazard', weight: 1 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
    { value: 'shaft_multi', weight: 1 },
  ],
  mall: [
    { value: 'corridor_h', weight: 2 },
    { value: 'corridor_broken', weight: 2 },
    { value: 'corridor_pillars', weight: 2 },
    { value: 'atrium_stacked', weight: 3 },
    { value: 'atrium_grand', weight: 2 },
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'mezzanine_hatch', weight: 3 },
    { value: 'bridge_hazard', weight: 2 },
    { value: 'niche_vaults', weight: 3 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
    { value: 'shaft_multi', weight: 1 },
  ],
  metro: [
    { value: 'corridor_h', weight: 4 },
    { value: 'corridor_broken', weight: 3 },
    { value: 'corridor_pillars', weight: 3 },
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'niche_vaults', weight: 1 },
    { value: 'gallery_split', weight: 1 },
    { value: 'hall_columns', weight: 1 },
  ],
  labs: [
    { value: 'corridor_h', weight: 2 },
    { value: 'corridor_broken', weight: 3 },
    { value: 'corridor_pillars', weight: 2 },
    { value: 'atrium_stacked', weight: 2 },
    { value: 'atrium_grand', weight: 1 },
    { value: 'shaft_multi', weight: 1 },
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'mezzanine_hatch', weight: 2 },
    { value: 'bridge_hazard', weight: 2 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
  ],
};

const HOST_POOL: Readonly<Record<BiomeId, readonly TemplateWeight[]>> = {
  industrial: [
    { value: 'atrium_stacked', weight: 2 },
    { value: 'ambush_l', weight: 1 },
    { value: 'ambush_u', weight: 1 },
    { value: 'mezzanine_hatch', weight: 2 },
    { value: 'bridge_hazard', weight: 2 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
  ],
  mall: [
    { value: 'atrium_stacked', weight: 2 },
    { value: 'atrium_grand', weight: 2 },
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'mezzanine_hatch', weight: 2 },
    { value: 'bridge_hazard', weight: 2 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
  ],
  metro: [
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
  ],
  labs: [
    { value: 'atrium_stacked', weight: 2 },
    { value: 'ambush_l', weight: 2 },
    { value: 'ambush_u', weight: 2 },
    { value: 'mezzanine_hatch', weight: 2 },
    { value: 'bridge_hazard', weight: 2 },
    { value: 'niche_vaults', weight: 2 },
    { value: 'gallery_split', weight: 2 },
    { value: 'hall_columns', weight: 2 },
  ],
};

const CORRIDOR_POOL: Readonly<Record<BiomeId, readonly TemplateWeight[]>> = {
  industrial: [
    { value: 'corridor_h', weight: 3 },
    { value: 'corridor_broken', weight: 1 },
    { value: 'corridor_pillars', weight: 1 },
  ],
  mall: [
    { value: 'corridor_h', weight: 3 },
    { value: 'corridor_broken', weight: 1 },
    { value: 'corridor_pillars', weight: 1 },
  ],
  metro: [
    { value: 'corridor_h', weight: 2 },
    { value: 'corridor_broken', weight: 1 },
    { value: 'corridor_pillars', weight: 1 },
  ],
  labs: [
    { value: 'corridor_h', weight: 2 },
    { value: 'corridor_broken', weight: 1 },
    { value: 'corridor_pillars', weight: 1 },
  ],
};

const OPTIONAL_LEAF_POOL: Readonly<Record<BiomeId, readonly TemplateWeight[]>> = {
  industrial: [
    { value: 'corridor_h', weight: 2 },
    { value: 'corridor_v', weight: 1 },
    { value: 'hall_tall', weight: 1 },
    { value: 'walkway_split', weight: 1 },
    { value: 'shaft_deep', weight: 1 },
    { value: 'niche_vaults', weight: 2 },
  ],
  mall: [{ value: 'shop_room', weight: 1 }],
  metro: [{ value: 'niche_vaults', weight: 1 }],
  labs: [
    { value: 'niche_vaults', weight: 2 },
    { value: 'mezzanine_hatch', weight: 1 },
    { value: 'corridor_broken', weight: 1 },
    { value: 'corridor_h', weight: 1 },
  ],
};

const TOPOLOGY_TEMPLATE: Readonly<Record<ExtractionTopology, RoomTemplateId>> = {
  open_passage: 'extraction_open',
  well: 'extraction_well',
  sublevel: 'extraction_sublevel',
};

const TOPOLOGIES: readonly ExtractionTopology[] = ['open_passage', 'well', 'sublevel'];

/** Limites de inimigos por tipo (plano §5.6). */
export const ENEMY_BOUNDS: Readonly<Record<RoomKind, { readonly min: number; readonly max: number }>> = {
  spawn: { min: 0, max: 0 },
  corridor: { min: 0, max: 1 },
  hall: { min: 2, max: 3 },
  shaft: { min: 0, max: 1 },
  walkway: { min: 1, max: 2 },
  extraction: { min: 1, max: 1 },
  vault: { min: 3, max: 3 },
};

/** Formas históricas exportadas para compatibilidade de testes/documentação. */
export interface GraphShape {
  readonly chainA: number;
  readonly chainB: number;
  readonly extras: number;
}

export const GRAPH_SHAPES: Readonly<Record<number, GraphShape>> = {
  8: { chainA: 3, chainB: 3, extras: 1 },
  9: { chainA: 3, chainB: 3, extras: 2 },
  10: { chainA: 4, chainB: 3, extras: 2 },
  11: { chainA: 4, chainB: 3, extras: 3 },
  12: { chainA: 4, chainB: 4, extras: 3 },
};

/* -------------------------------------------------------------------------- */
/* Topologia da malha                                                         */
/* -------------------------------------------------------------------------- */

interface CellKey {
  readonly col: number;
  readonly row: 'bottom' | 'top';
}

function keyOf(cell: CellKey): string {
  return `${cell.col}:${cell.row}`;
}

function cellOf(key: string): CellKey {
  const [colText, rowText] = key.split(':');
  return { col: Number(colText), row: rowText === 'top' ? 'top' : 'bottom' };
}

function rowIndex(row: 'bottom' | 'top'): number {
  return row === 'bottom' ? 0 : 1;
}

function allCells(): CellKey[] {
  const cells: CellKey[] = [];
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    cells.push({ col, row: 'bottom' });
  }
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    cells.push({ col, row: 'top' });
  }
  return cells;
}

function buildAdjacency(rungs: ReadonlySet<number>): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();
  for (const cell of allCells()) {
    adjacency.set(keyOf(cell), []);
  }

  const add = (a: CellKey, b: CellKey): void => {
    adjacency.get(keyOf(a))?.push(keyOf(b));
    adjacency.get(keyOf(b))?.push(keyOf(a));
  };

  for (let col = 0; col < GRID_COLUMNS - 1; col += 1) {
    add({ col, row: 'bottom' }, { col: col + 1, row: 'bottom' });
    add({ col, row: 'top' }, { col: col + 1, row: 'top' });
  }
  for (const col of rungs) {
    if (col >= 0 && col < GRID_COLUMNS) {
      add({ col, row: 'bottom' }, { col, row: 'top' });
    }
  }

  for (const list of adjacency.values()) {
    list.sort();
  }

  return adjacency;
}

function bfs(adjacency: Map<string, string[]>, from: string): Map<string, number> {
  const distances = new Map<string, number>();
  for (const key of adjacency.keys()) {
    distances.set(key, -1);
  }
  if (!adjacency.has(from)) {
    return distances;
  }

  distances.set(from, 0);
  const queue = [from];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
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

function topologyOptions(cell: CellKey, rungs: ReadonlySet<number>): ExtractionTopology[] {
  const options: ExtractionTopology[] = [];
  const interior = cell.col > 0 && cell.col < GRID_COLUMNS - 1;
  const rung = rungs.has(cell.col);

  if (interior && !rung) {
    options.push('open_passage');
  }
  if (cell.row === 'bottom' && rung) {
    options.push('well');
  }
  if (cell.row === 'top' && rung) {
    options.push('sublevel');
  }
  return options;
}

function isOptionalByRemoval(
  adjacency: Map<string, string[]>,
  removed: string,
  from: string,
  targets: readonly string[],
): boolean {
  const reduced = new Map<string, string[]>();
  for (const [key, neighbors] of adjacency) {
    if (key === removed) {
      continue;
    }
    reduced.set(
      key,
      neighbors.filter((neighbor) => neighbor !== removed),
    );
  }
  const distances = bfs(reduced, from);
  return targets.every((target) => (distances.get(target) ?? -1) >= 0);
}

interface TopologyCandidate {
  readonly rungs: readonly number[];
  readonly hostLeftRow: GridRow;
  readonly hostRightRow: GridRow;
  readonly spawnKey: string;
  readonly extractionKeys: readonly [string, string];
  readonly options: readonly [readonly ExtractionTopology[], readonly ExtractionTopology[]];
}

function topologyCandidateKey(candidate: TopologyCandidate): string {
  return [
    candidate.rungs.join(','),
    candidate.hostLeftRow,
    candidate.hostRightRow,
    candidate.spawnKey,
    candidate.extractionKeys[0],
    candidate.extractionKeys[1],
  ].join('|');
}

function enumerateTopologyCandidates(desired: ExtractionTopology): TopologyCandidate[] {
  const candidates: TopologyCandidate[] = [];
  const cells = allCells();

  for (let mask = 0; mask < 1 << GRID_COLUMNS; mask += 1) {
    const rungs = [...Array(GRID_COLUMNS).keys()].filter((col) => (mask >> col) & 1);
    if (rungs.length < 3) {
      continue;
    }
    const rungSet = new Set(rungs);
    const adjacency = buildAdjacency(rungSet);

    for (const hostLeftRow of ['bottom', 'top'] as const) {
      for (const hostRightRow of ['bottom', 'top'] as const) {
        const hosts = new Set([
          keyOf({ col: 0, row: hostLeftRow }),
          keyOf({ col: GRID_COLUMNS - 1, row: hostRightRow }),
        ]);
        const free = cells.filter((cell) => !hosts.has(keyOf(cell)));
        const spawnCells = free.filter((cell) => cell.row === 'bottom');

        for (const spawn of spawnCells) {
          const spawnKey = keyOf(spawn);
          const distances = bfs(adjacency, spawnKey);

          for (let first = 0; first < free.length; first += 1) {
            const extractionOne = free[first];
            if (!extractionOne) {
              continue;
            }
            const oneKey = keyOf(extractionOne);
            if (oneKey === spawnKey || (distances.get(oneKey) ?? -1) < 3) {
              continue;
            }

            for (let second = first + 1; second < free.length; second += 1) {
              const extractionTwo = free[second];
              if (!extractionTwo) {
                continue;
              }
              const twoKey = keyOf(extractionTwo);
              if (twoKey === spawnKey || (distances.get(twoKey) ?? -1) < 3) {
                continue;
              }
              if ((bfs(adjacency, oneKey).get(twoKey) ?? -1) < 3) {
                continue;
              }

              const optionsOne = topologyOptions(extractionOne, rungSet);
              const optionsTwo = topologyOptions(extractionTwo, rungSet);
              if (optionsOne.length === 0 || optionsTwo.length === 0) {
                continue;
              }
              if (!optionsOne.includes(desired) && !optionsTwo.includes(desired)) {
                continue;
              }

              candidates.push({
                rungs,
                hostLeftRow,
                hostRightRow,
                spawnKey,
                extractionKeys: [oneKey, twoKey],
                options: [optionsOne, optionsTwo],
              });
            }
          }
        }
      }
    }
  }

  candidates.sort((a, b) => {
    const ka = topologyCandidateKey(a);
    const kb = topologyCandidateKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  return candidates;
}

function chooseOptionalCells(
  candidate: TopologyCandidate,
): string[] | null {
  const rungSet = new Set(candidate.rungs);
  const adjacency = buildAdjacency(rungSet);
  const hosts = new Set([
    keyOf({ col: 0, row: candidate.hostLeftRow }),
    keyOf({ col: GRID_COLUMNS - 1, row: candidate.hostRightRow }),
  ]);
  const busy = new Set<string>([candidate.spawnKey, ...candidate.extractionKeys]);

  const eligible = allCells()
    .map(keyOf)
    .filter((key) => !hosts.has(key) && !busy.has(key))
    .filter((key) =>
      isOptionalByRemoval(adjacency, key, candidate.spawnKey, candidate.extractionKeys),
    );

  if (eligible.length < 2) {
    return null;
  }

  // O cofre/frágeis podem ocupar qualquer subconjunto dos opcionais; exigimos
  // que remover os DOIS opcionais da malha ao mesmo tempo ainda deixe todas as
  // extrações alcançáveis (logo, qualquer subconjunto também é seguro).
  for (let first = 0; first < eligible.length; first += 1) {
    for (let second = first + 1; second < eligible.length; second += 1) {
      const a = eligible[first];
      const b = eligible[second];
      if (!a || !b) {
        continue;
      }
      const reduced = new Map<string, string[]>();
      for (const [key, neighbors] of adjacency) {
        if (key === a || key === b) {
          continue;
        }
        reduced.set(
          key,
          neighbors.filter((neighbor) => neighbor !== a && neighbor !== b),
        );
      }
      const distances = bfs(reduced, candidate.spawnKey);
      if (candidate.extractionKeys.every((target) => (distances.get(target) ?? -1) >= 0)) {
        return [a, b];
      }
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Planejamento de dimensões e templates                                      */
/* -------------------------------------------------------------------------- */

interface CellAssignment {
  readonly key: string;
  readonly templateId: RoomTemplateId;
  readonly kind: RoomKind;
  widthTiles: number;
  heightTiles: number;
}

interface TemplatePlan {
  readonly cells: Map<string, CellAssignment>;
  readonly columnWidths: readonly number[];
  readonly vaultTemplate: RoomTemplateId;
  readonly optionalLeafTemplate: RoomTemplateId;
  readonly leaves: readonly {
    readonly role: 'vault' | 'optional';
    readonly templateId: RoomTemplateId;
    readonly side: 'left' | 'right';
    readonly widthTiles: number;
    readonly heightTiles: number;
    readonly upperLevelTiles: number;
  }[];
}

function pickTemplate(pool: readonly TemplateWeight[], rng: Rng): RoomTemplateId {
  return pickWeighted(pool, rng) ?? pool[0]?.value ?? 'corridor_h';
}

function chooseRandomDimension(range: RoomTemplate['widthTiles'], rng: Rng): number {
  // Usa o terço superior da faixa para favorecer leitura sem estourar o mundo.
  const high = Math.min(range.max, range.min + Math.max(0, Math.ceil((range.max - range.min) * 0.5)));
  return randomInt(range.min, Math.max(range.min, high), rng);
}

function chooseHeight(template: RoomTemplate, rng: Rng): number {
  return randomInt(template.heightTiles.min, template.heightTiles.max, rng);
}

function chooseHostLevel(template: RoomTemplate, heightTiles: number): number {
  const maxAllowed = Math.min(template.upperDoorLevels.max, heightTiles - 4);
  const allowed = HOST_UPPER_LEVELS.filter((level) => level <= maxAllowed);
  return allowed[allowed.length - 1] ?? 0;
}

/**
 * P6.2/WP2 (item 6): espelhamento determinístico das folhas elevadas por seed.
 * `false` mantém o cofre à esquerda (layout legado); `true` coloca o cofre à
 * direita e a folha opcional à esquerda. A decisão não consome RNG de retry.
 */
function shouldMirrorLeaves(seed: number, biome: BiomeId): boolean {
  const salt = biome === 'industrial' ? 'p4:mirror' : `p4:mirror:${biome}`;
  return fnv1a(seed, salt) % 2 === 1;
}

function planTemplates(
  candidate: TopologyCandidate,
  optionalCells: readonly string[],
  seed: number,
  biome: BiomeId,
  rng: Rng,
  desired: ExtractionTopology,
): TemplatePlan | null {
  const hosts = new Map<string, GridRow>([
    [keyOf({ col: 0, row: candidate.hostLeftRow }), candidate.hostLeftRow],
    [keyOf({ col: GRID_COLUMNS - 1, row: candidate.hostRightRow }), candidate.hostRightRow],
  ]);
  const extractions = new Map<string, ExtractionTopology>();
  const [firstKey, secondKey] = candidate.extractionKeys;
  const [optionsOne, optionsTwo] = candidate.options;

  let topologyOne: ExtractionTopology;
  let topologyTwo: ExtractionTopology;
  if (optionsOne.includes(desired)) {
    topologyOne = desired;
    topologyTwo = optionsTwo[randomInt(0, optionsTwo.length - 1, rng)] ?? optionsTwo[0] ?? 'sublevel';
  } else {
    topologyOne = optionsOne[randomInt(0, optionsOne.length - 1, rng)] ?? optionsOne[0] ?? 'open_passage';
    topologyTwo = desired;
  }
  extractions.set(firstKey, topologyOne);
  extractions.set(secondKey, topologyTwo);

  const freeCells = allCells()
    .map(keyOf)
    .filter((key) => !hosts.has(key) && key !== candidate.spawnKey && !extractions.has(key));

  // A coluna do corredor precisa aceitar a largura de corredor do bioma
  // (ex.: metrô 18–28). Evitamos pares com spawn/extração (10–14) e priorizamos
  // par com host (14–30) ou outro módulo genérico.
  const roleBusy = (key: string): boolean =>
    key === candidate.spawnKey || extractions.has(key);
  const columnPartnerKey = (key: string): string => {
    const cell = cellOf(key);
    return keyOf({ col: cell.col, row: cell.row === 'bottom' ? 'top' : 'bottom' });
  };
  const corridorCandidates = freeCells.filter((key) => {
    if (optionalCells.includes(key)) {
      return false;
    }
    return !roleBusy(columnPartnerKey(key));
  });
  const corridorPool = corridorCandidates.length > 0 ? corridorCandidates : freeCells;
  const corridorCell =
    corridorPool.length > 0
      ? corridorPool[randomInt(0, corridorPool.length - 1, rng)] ?? corridorPool[0]
      : undefined;

  const assignment = new Map<string, CellAssignment>();
  const chooseForCell = (key: string): RoomTemplateId => {
    if (key === candidate.spawnKey) {
      return 'spawn_room';
    }
    const topology = extractions.get(key);
    if (topology) {
      return TOPOLOGY_TEMPLATE[topology];
    }
    if (hosts.has(key)) {
      return pickTemplate(HOST_POOL[biome], rng);
    }
    if (key === corridorCell) {
      return pickTemplate(CORRIDOR_POOL[biome], rng);
    }
    return pickTemplate(GRID_POOL[biome], rng);
  };

  for (const cell of allCells()) {
    const key = keyOf(cell);
    const templateId = chooseForCell(key);
    const template = getRoomTemplate(templateId, biome);
    assignment.set(key, {
      key,
      templateId,
      kind: template.kind,
      widthTiles: 0,
      heightTiles: 0,
    });
  }

  const optionalLeafTemplate =
    biome === 'mall'
      ? 'shop_room'
      : pickTemplate(OPTIONAL_LEAF_POOL[biome], rng);
  const vaultTemplate: RoomTemplateId = 'vault_room';
  const vaultWidth = chooseRandomDimension(
    getRoomTemplate(vaultTemplate, biome).widthTiles,
    rng,
  );
  const optionalWidth =
    biome === 'mall'
      ? getRoomTemplate(optionalLeafTemplate, biome).widthTiles.max
      : biome === 'metro'
        ? getRoomTemplate(optionalLeafTemplate, biome).widthTiles.min
        : chooseRandomDimension(getRoomTemplate(optionalLeafTemplate, biome).widthTiles, rng);
  const vaultHeight = chooseHeight(getRoomTemplate(vaultTemplate, biome), rng);
  const optionalHeight = chooseHeight(getRoomTemplate(optionalLeafTemplate, biome), rng);

  const columnRanges: Array<{ min: number; max: number }> = [];
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    const bottom = assignment.get(keyOf({ col, row: 'bottom' }));
    const top = assignment.get(keyOf({ col, row: 'top' }));
    if (!bottom || !top) {
      return null;
    }
    const bottomTemplate = getRoomTemplate(bottom.templateId, biome);
    const topTemplate = getRoomTemplate(top.templateId, biome);
    const min = Math.max(bottomTemplate.widthTiles.min, topTemplate.widthTiles.min);
    const max = Math.min(bottomTemplate.widthTiles.max, topTemplate.widthTiles.max);
    if (min > max) {
      return null;
    }
    columnRanges.push({ min, max });
  }

  const leafExtent = LEAF_STITCH_TILES + vaultWidth + LEAF_STITCH_TILES + optionalWidth;
  const gridBudget = CONTENT_MAX_WIDTH_TILES - leafExtent;
  const minGridWidth =
    columnRanges.reduce((sum, range) => sum + range.min, 0) + GRID_GAP_TILES * (GRID_COLUMNS - 1);
  if (minGridWidth > gridBudget) {
    return null;
  }

  const columnWidths: number[] = columnRanges.map((range) => range.min);
  let remaining = gridBudget - minGridWidth;
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    const range = columnRanges[col];
    if (!range) {
      continue;
    }
    const spare = range.max - range.min;
    if (spare <= 0 || remaining <= 0) {
      continue;
    }
    const extra = Math.min(spare, remaining, randomInt(0, spare, rng));
    columnWidths[col] = (columnWidths[col] ?? range.min) + extra;
    remaining -= extra;
  }

  // Preenche alturas e larguras dos módulos da malha.
  for (const cell of allCells()) {
    const key = keyOf(cell);
    const entry = assignment.get(key);
    if (!entry) {
      return null;
    }
    const width = columnWidths[cell.col];
    if (width === undefined) {
      return null;
    }
    const template = getRoomTemplate(entry.templateId, biome);
    entry.widthTiles = width;
    entry.heightTiles = chooseHeight(template, rng);
  }

  // Hosts precisam de altura suficiente para a porta elevada.
  const mirrorLeaves = shouldMirrorLeaves(seed, biome);
  const leaves: TemplatePlan['leaves'][number][] = [];
  for (const [hostKey, hostRow] of hosts) {
    const host = assignment.get(hostKey);
    if (!host) {
      return null;
    }
    const template = getRoomTemplate(host.templateId, biome);
    if (!template.hostCandidate || template.upperDoorSides.length === 0) {
      return null;
    }
    const requiredLevel = 6;
    const maxHeight = template.heightTiles.max;
    if (maxHeight < requiredLevel + 4) {
      return null;
    }
    if (host.heightTiles < requiredLevel + 4) {
      host.heightTiles = Math.max(host.heightTiles, requiredLevel + 4);
    }
    const level = chooseHostLevel(template, host.heightTiles);
    if (level < 3) {
      return null;
    }
    const side: 'left' | 'right' = hostKey.startsWith('0:') ? 'left' : 'right';
    const naturalRole: 'vault' | 'optional' = side === 'left' ? 'vault' : 'optional';
    const role: 'vault' | 'optional' = mirrorLeaves
      ? naturalRole === 'vault'
        ? 'optional'
        : 'vault'
      : naturalRole;
    leaves.push({
      role,
      templateId: role === 'vault' ? vaultTemplate : optionalLeafTemplate,
      side,
      widthTiles: role === 'vault' ? vaultWidth : optionalWidth,
      heightTiles: role === 'vault' ? vaultHeight : optionalHeight,
      upperLevelTiles: level,
    });
    void hostRow;
  }

  // World height (bounds em tiles, piso base em y=0).
  let topExtent = 0;
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    const bottom = assignment.get(keyOf({ col, row: 'bottom' }));
    const top = assignment.get(keyOf({ col, row: 'top' }));
    if (!bottom || !top) {
      return null;
    }
    const columnTop = bottom.heightTiles + top.heightTiles;
    topExtent = Math.max(topExtent, columnTop);
  }
  // Cálculo exato do topo das folhas usa o host da ponta correspondente.
  for (const leaf of leaves) {
    const hostRow = leaf.side === 'left' ? candidate.hostLeftRow : candidate.hostRightRow;
    const host = assignment.get(
      keyOf({ col: leaf.side === 'left' ? 0 : GRID_COLUMNS - 1, row: hostRow }),
    );
    const bottom = assignment.get(
      keyOf({ col: leaf.side === 'left' ? 0 : GRID_COLUMNS - 1, row: 'bottom' }),
    );
    if (!host || !bottom) {
      return null;
    }
    const hostFloorTiles = hostRow === 'bottom' ? 0 : -bottom.heightTiles;
    const leafTop = hostFloorTiles - leaf.upperLevelTiles - (leaf.heightTiles - 1) - 1;
    topExtent = Math.max(topExtent, -leafTop);
  }
  if (topExtent > CONTENT_MAX_HEIGHT_TILES) {
    return null;
  }

  // Piso de inimigos/caixas: soma dos mínimos por tipo não pode estourar 14.
  const nodesForPopulation: Array<{ kind: RoomKind; templateId: RoomTemplateId }> = [];
  for (const entry of assignment.values()) {
    nodesForPopulation.push({ kind: entry.kind, templateId: entry.templateId });
  }
  nodesForPopulation.push({ kind: 'vault', templateId: vaultTemplate });
  nodesForPopulation.push({
    kind: getRoomTemplate(optionalLeafTemplate, biome).kind,
    templateId: optionalLeafTemplate,
  });
  const minEnemies = nodesForPopulation.reduce(
    (sum, entry) => sum + ENEMY_BOUNDS[entry.kind].min,
    0,
  );
  const commonCapacity = nodesForPopulation.reduce(
    (sum, entry) => sum + getRoomTemplate(entry.templateId, biome).commonCrates.max,
    0,
  );
  if (minEnemies > MAX_ENEMIES || commonCapacity < MIN_COMMON_CRATES) {
    return null;
  }

  // P4-B: o bioma metro precisa manter ao menos um corredor longo.
  const templates = [...assignment.values()].map((entry) => entry.templateId);
  if (biome === 'metro') {
    const hasCorridor = templates.some(
      (templateId) => getRoomTemplate(templateId, biome).kind === 'corridor',
    );
    if (!hasCorridor && getRoomTemplate(optionalLeafTemplate, biome).kind !== 'corridor') {
      return null;
    }
  }

  return {
    cells: assignment,
    columnWidths,
    vaultTemplate,
    optionalLeafTemplate,
    leaves,
  };
}

/* -------------------------------------------------------------------------- */
/* Construção do grafo                                                        */
/* -------------------------------------------------------------------------- */

function makeNodeId(index: number): string {
  return `main-${index}`;
}

function pickArchetype(
  weights: readonly { readonly archetypeId: EnemyArchetypeId; readonly weight: number }[],
  rng: Rng,
): EnemyArchetypeId {
  if (weights.length === 0) {
    return 'scavenger';
  }
  if (weights.length === 1) {
    return weights[0]?.archetypeId ?? 'scavenger';
  }
  const picked = pickWeighted(
    weights.map((entry) => ({ weight: entry.weight, value: entry.archetypeId })),
    rng,
  );
  return picked ?? weights[0]?.archetypeId ?? 'scavenger';
}

function archetypesForRoom(kind: RoomKind, count: number, rng: Rng, biome: BiomeId): EnemyPlan[] {
  const profile = populationProfileForBiome(biome);

  switch (kind) {
    case 'spawn':
      return [];
    case 'vault': {
      const pool: readonly EnemyArchetypeId[] =
        profile.vaultArchetypes.length > 0 ? profile.vaultArchetypes : ['corporate'];
      return Array.from({ length: 3 }, (_, index) => ({
        archetypeId: pool[index % pool.length] ?? 'corporate',
      }));
    }
    case 'extraction': {
      const pool: readonly EnemyArchetypeId[] =
        profile.extractionArchetypes.length > 0 ? profile.extractionArchetypes : ['corporate'];
      return Array.from({ length: count }, (_, index) => ({
        archetypeId: pool[index % pool.length] ?? 'corporate',
      }));
    }
    case 'corridor':
    case 'shaft':
    case 'hall':
    case 'walkway':
    default:
      return Array.from({ length: count }, () => ({
        archetypeId: pickArchetype(profile.weights[kind] ?? [], rng),
      }));
  }
}

function rollCount(table: readonly WeightedCount[], rng: Rng): number {
  const picked = pickWeighted(
    table.map((entry) => ({ weight: entry.weight, value: entry.count })),
    rng,
  );
  return picked ?? 0;
}

function clampEnemyCount(count: number, kind: RoomKind): number {
  const bounds = ENEMY_BOUNDS[kind];
  return Math.min(bounds.max, Math.max(bounds.min, count));
}

function totalOf(values: Map<string, number>): number {
  let total = 0;
  for (const value of values.values()) {
    total += value;
  }
  return total;
}

function adjustEnemyTotal(
  nodes: readonly SectorGraphNode[],
  counts: Map<string, number>,
  rng: Rng,
): void {
  const order = shuffle(nodes.map((node) => node.id), rng);
  let total = totalOf(counts);

  let guard = 0;
  while (total > MAX_ENEMIES && guard < 200) {
    guard += 1;
    let changed = false;
    for (const id of order) {
      const node = nodes.find((candidate) => candidate.id === id);
      if (!node) {
        continue;
      }
      const current = counts.get(id) ?? 0;
      if (current > ENEMY_BOUNDS[node.kind].min) {
        counts.set(id, current - 1);
        total -= 1;
        changed = true;
        break;
      }
    }
    if (!changed) {
      break;
    }
  }

  guard = 0;
  while (total < MIN_ENEMIES && guard < 200) {
    guard += 1;
    let changed = false;
    for (const id of order) {
      const node = nodes.find((candidate) => candidate.id === id);
      if (!node) {
        continue;
      }
      const current = counts.get(id) ?? 0;
      if (current < ENEMY_BOUNDS[node.kind].max) {
        counts.set(id, current + 1);
        total += 1;
        changed = true;
        break;
      }
    }
    if (!changed) {
      break;
    }
  }
}

function adjustCommonCrates(
  nodes: readonly SectorGraphNode[],
  counts: Map<string, number>,
  rng: Rng,
  biome: BiomeId,
): void {
  const order = shuffle(nodes.map((node) => node.id), rng);
  let total = totalOf(counts);

  const boundsFor = (node: SectorGraphNode): { min: number; max: number } => {
    const template = getRoomTemplate(node.templateId, biome);
    return { min: template.commonCrates.min, max: template.commonCrates.max };
  };

  let guard = 0;
  while (total > MAX_COMMON_CRATES && guard < 200) {
    guard += 1;
    let changed = false;
    for (const id of order) {
      const node = nodes.find((candidate) => candidate.id === id);
      if (!node) {
        continue;
      }
      const current = counts.get(id) ?? 0;
      if (current > boundsFor(node).min) {
        counts.set(id, current - 1);
        total -= 1;
        changed = true;
        break;
      }
    }
    if (!changed) {
      break;
    }
  }

  guard = 0;
  while (total < MIN_COMMON_CRATES && guard < 200) {
    guard += 1;
    let changed = false;
    for (const id of order) {
      const node = nodes.find((candidate) => candidate.id === id);
      if (!node) {
        continue;
      }
      const current = counts.get(id) ?? 0;
      if (current < boundsFor(node).max) {
        counts.set(id, current + 1);
        total += 1;
        changed = true;
        break;
      }
    }
    if (!changed) {
      break;
    }
  }
}

/** Seed determinística do perfil temático de um slot de container. */
function thematicCrateSeed(
  layoutSeed: number,
  biome: BiomeId,
  roomId: string,
  slotIndex: number,
): number {
  return fnv1a(layoutSeed, `crate:${biome}:${roomId}:${slotIndex}`);
}

function thematicContainerPlan(
  layoutSeed: number,
  biome: BiomeId,
  node: SectorGraphNode,
  slotIndex: number,
): ContainerPlan {
  // P6.2/WP2: o tema da sala (derivado com a mesma seed de conteúdo do
  // sectorBuilder) enviesa os containers ordinários sem quebrar especiais.
  const theme = deriveRoomTheme(
    seedForBiome(layoutSeed, biome),
    node.id,
    node.templateId,
    biome,
  );
  const profile = pickThemedLootCrateProfile({
    roomKind: node.kind,
    biomeId: biome,
    seed: thematicCrateSeed(layoutSeed, biome, node.id, slotIndex),
    theme,
  });
  return {
    profileId: profile.id,
    tableId: profile.tableId,
    title: profile.title,
    textureKey: profile.textureKey,
  };
}

function planPopulation(
  nodes: readonly SectorGraphNode[],
  rng: Rng,
  biome: BiomeId,
  layoutSeed: number,
): RoomPopulationPlan[] {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const template = getRoomTemplate(node.templateId, biome);
    counts.set(node.id, clampEnemyCount(rollCount(template.enemyCount, rng), node.kind));
  }

  adjustEnemyTotal(nodes, counts, rng);

  const ordinarySlots = new Map<string, number>();
  for (const node of nodes) {
    const template = getRoomTemplate(node.templateId, biome);
    ordinarySlots.set(node.id, randomInt(template.commonCrates.min, template.commonCrates.max, rng));
  }
  adjustCommonCrates(nodes, ordinarySlots, rng, biome);

  return nodes.map((node) => {
    const count = counts.get(node.id) ?? 0;
    const containers: ContainerPlan[] = [];

    if (node.kind === 'vault') {
      // WP4.9: o cofre mantém o vault_crate garantido e ganha um caixote
      // temático de apoio (pesos de `vault` nunca sorteiam `common`).
      containers.push({ tableId: 'vault_crate', guaranteed: VAULT_GUARANTEED_ITEM });
      containers.push(thematicContainerPlan(layoutSeed, biome, node, 0));
    } else {
      const slots = ordinarySlots.get(node.id) ?? 0;
      for (let index = 0; index < slots; index += 1) {
        containers.push(thematicContainerPlan(layoutSeed, biome, node, index));
      }
    }

    return {
      roomId: node.id,
      enemies: archetypesForRoom(node.kind, count, rng, biome),
      containers,
    };
  });
}

/**
 * Constrói o grafo do setor. Determinístico: mesma seed ⇒ mesmo grafo.
 */
export function buildSectorGraph(seed: number, biome: BiomeId = 'industrial'): SectorGraph {
  const layoutSeed = seed >>> 0;
  const graphSalt = biome === 'industrial' ? 'graph' : `graph:${biome}`;
  const rng = mulberry32(fnv1a(layoutSeed, graphSalt));

  if (RAID_CONFIG.minRooms > 12 || RAID_CONFIG.maxRooms < 12) {
    throw new Error('buildSectorGraph: P4-B espera uma faixa de 8–12 salas.');
  }

  const desired = TOPOLOGIES[fnv1a(layoutSeed, `p4:topology:${biome}`) % TOPOLOGIES.length] ?? 'open_passage';
  const candidates = enumerateTopologyCandidates(desired);
  const fallback = candidates.length === 0 ? enumerateTopologyCandidatesTopologyAny() : candidates;
  if (fallback.length === 0) {
    throw new Error('buildSectorGraph: malha 2×5 sem topologia válida.');
  }

  const ordered = shuffle(fallback, rng);
  let chosen: TopologyCandidate | null = null;
  let optionalCells: string[] | null = null;
  for (const candidate of ordered) {
    const optional = chooseOptionalCells(candidate);
    if (optional) {
      chosen = candidate;
      optionalCells = optional;
      break;
    }
  }
  if (!chosen || !optionalCells) {
    throw new Error('buildSectorGraph: nenhuma malha com ciclos/opcionais válidos.');
  }

  let templatePlan: TemplatePlan | null = null;
  for (let attempt = 0; attempt < 1200 && !templatePlan; attempt += 1) {
    templatePlan = planTemplates(chosen, optionalCells, layoutSeed, biome, rng, desired);
  }
  if (!templatePlan) {
    // Fallback determinístico: todos os módulos viram corredores compatíveis.
    templatePlan = planTemplatesFallback(chosen, optionalCells, biome);
  }
  if (!templatePlan) {
    throw new Error('buildSectorGraph: não foi possível planejar templates.');
  }

  const hostLeftKey = keyOf({ col: 0, row: chosen.hostLeftRow });
  const hostRightKey = keyOf({ col: GRID_COLUMNS - 1, row: chosen.hostRightRow });
  const weakNodes: SectorGraphNode[] = [];
  const gridIds = new Map<string, string>();

  for (const cell of allCells()) {
    const key = keyOf(cell);
    const assignment = templatePlan.cells.get(key);
    if (!assignment) {
      throw new Error(`buildSectorGraph: célula ${key} sem template.`);
    }
    const id = makeNodeId(weakNodes.length + 1);
    gridIds.set(key, id);

    const role: NodeRole =
      key === chosen.spawnKey
        ? 'spawn'
        : chosen.extractionKeys.includes(key)
          ? 'extraction'
          : optionalCells.includes(key)
            ? 'optional'
            : 'chain';

    weakNodes.push({
      id,
      templateId: assignment.templateId,
      kind: assignment.kind,
      role,
      parentId: null,
      depth: 0,
      hostOf: null,
      grid: { row: cell.row, col: cell.col },
      widthTiles: assignment.widthTiles,
      heightTiles: assignment.heightTiles,
    });
  }

  const extractionTopologies = new Map<string, ExtractionTopology>();
  const optionsOne = chosen.options[0];
  const optionsTwo = chosen.options[1];
  const [firstExtractionKey, secondExtractionKey] = chosen.extractionKeys;

  const topologyFirst = optionsOne.includes(desired)
    ? desired
    : optionsOne[0] ?? 'open_passage';
  const topologySecond = optionsOne.includes(desired)
    ? optionsTwo[randomInt(0, optionsTwo.length - 1, rng)] ?? optionsTwo[0] ?? 'sublevel'
    : optionsTwo.includes(desired)
      ? desired
      : optionsTwo[0] ?? 'sublevel';
  extractionTopologies.set(firstExtractionKey, topologyFirst);
  extractionTopologies.set(secondExtractionKey, topologySecond);

  // Aplica a topologia definitiva e o template de extração correspondente.
  for (const node of weakNodes) {
    if (node.role !== 'extraction' || !node.grid) {
      continue;
    }
    const key = keyOf(node.grid);
    const topology = extractionTopologies.get(key) ?? 'open_passage';
    const templateId = TOPOLOGY_TEMPLATE[topology];
    const template = getRoomTemplate(templateId, biome);
    const heightTiles = Math.min(
      template.heightTiles.max,
      Math.max(template.heightTiles.min, node.heightTiles ?? template.heightTiles.min),
    );
    (node as { templateId: RoomTemplateId }).templateId = templateId;
    (node as { kind: RoomKind }).kind = template.kind;
    (node as { heightTiles?: number }).heightTiles = heightTiles;
    (node as { extractionTopology?: ExtractionTopology }).extractionTopology = topology;
  }

  // Folhas: cofre à esquerda, módulo opcional à direita.
  const leaves: GridLeafPlan[] = [];
  const hostLeafIds = new Map<string, string>();
  for (const leaf of templatePlan.leaves) {
    const hostKey = leaf.side === 'left' ? hostLeftKey : hostRightKey;
    const hostId = gridIds.get(hostKey);
    if (!hostId) {
      throw new Error('buildSectorGraph: host de folha ausente.');
    }
    const id = makeNodeId(weakNodes.length + 1);
    const template = getRoomTemplate(leaf.templateId, biome);
    weakNodes.push({
      id,
      templateId: leaf.templateId,
      kind: template.kind,
      role: leaf.role === 'vault' ? 'vault' : 'optional',
      parentId: hostId,
      depth: 0,
      hostOf: null,
      widthTiles: leaf.widthTiles,
      heightTiles: leaf.heightTiles,
    });
    leaves.push({
      roomId: id,
      hostRoomId: hostId,
      side: leaf.side,
      role: leaf.role,
      upperLevelTiles: leaf.upperLevelTiles,
    });
    hostLeafIds.set(hostId, id);
  }

  const vaultRoomId = leaves.find((leaf) => leaf.role === 'vault')?.roomId;
  const optionalLeafId = leaves.find((leaf) => leaf.role === 'optional')?.roomId;
  if (!vaultRoomId || !optionalLeafId) {
    throw new Error('buildSectorGraph: cofre ou módulo opcional ausente.');
  }

  for (const node of weakNodes) {
    const hosted = hostLeafIds.get(node.id);
    if (hosted) {
      (node as { hostOf: string | null }).hostOf = hosted;
    }
  }

  const edges: SectorGraphEdge[] = [];
  for (const row of ['bottom', 'top'] as const) {
    for (let col = 0; col < GRID_COLUMNS - 1; col += 1) {
      const from = gridIds.get(keyOf({ col, row }));
      const to = gridIds.get(keyOf({ col: col + 1, row }));
      if (!from || !to) {
        continue;
      }
      edges.push({
        id: `edge-h-${row}-${col}`,
        from,
        to,
        upper: false,
        placement: 'horizontal',
        fromSide: 'right',
        toSide: 'left',
      });
    }
  }
  for (const col of chosen.rungs) {
    const from = gridIds.get(keyOf({ col, row: 'bottom' }));
    const to = gridIds.get(keyOf({ col, row: 'top' }));
    if (!from || !to) {
      continue;
    }
    edges.push({
      id: `edge-v-${col}`,
      from,
      to,
      upper: false,
      placement: 'vertical',
      fromSide: 'top',
      toSide: 'bottom',
    });
  }
  for (const leaf of leaves) {
    const template = getRoomTemplate(
      leaf.role === 'vault' ? 'vault_room' : templatePlan.optionalLeafTemplate,
      biome,
    );
    void template;
    edges.push({
      id: `edge-leaf-${leaf.role}`,
      from: leaf.hostRoomId,
      to: leaf.roomId,
      upper: true,
      placement: 'upper',
      fromSide: leaf.side,
      toSide: leaf.side === 'left' ? 'right' : 'left',
    });
  }

  const adjacency = new Map<string, string[]>();
  for (const node of weakNodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    adjacency.get(edge.from)?.push(edge.to);
    adjacency.get(edge.to)?.push(edge.from);
  }
  for (const list of adjacency.values()) {
    list.sort();
  }

  const rootId = gridIds.get(chosen.spawnKey);
  if (!rootId) {
    throw new Error('buildSectorGraph: spawn sem id.');
  }
  const distances = bfs(adjacency, rootId);
  const parentOf = new Map<string, string | null>([[rootId, null]]);
  const queue = [rootId];
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (!current) {
      continue;
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!parentOf.has(neighbor)) {
        parentOf.set(neighbor, current);
        queue.push(neighbor);
      }
    }
  }

  const finalNodes: SectorGraphNode[] = weakNodes.map((node) => ({
    ...node,
    parentId: parentOf.get(node.id) ?? node.parentId,
    depth: distances.get(node.id) ?? 0,
  }));

  const extractionRoomIds = chosen.extractionKeys
    .map((key) => gridIds.get(key))
    .filter((id): id is string => Boolean(id));
  if (extractionRoomIds.length !== 2) {
    throw new Error('buildSectorGraph: esperava exatamente 2 câmaras de extração.');
  }

  const population = planPopulation(finalNodes, rng, biome, layoutSeed);

  return {
    seed: layoutSeed,
    rootId,
    nodes: finalNodes,
    edges,
    extractionRoomIds: [extractionRoomIds[0] as string, extractionRoomIds[1] as string],
    vaultRoomId,
    population,
    gridPlan: {
      columns: GRID_COLUMNS,
      gapTiles: GRID_GAP_TILES,
      columnWidthsTiles: templatePlan.columnWidths,
      rungs: chosen.rungs,
      spawnCellId: rootId,
      extractionPlans: chosen.extractionKeys.map((key) => {
        const id = gridIds.get(key) as string;
        return { roomId: id, topology: extractionTopologies.get(key) ?? 'open_passage' };
      }),
      optionalGridRoomIds: optionalCells.map((key) => gridIds.get(key) as string),
      leaves,
    },
  };
}

function enumerateTopologyCandidatesTopologyAny(): TopologyCandidate[] {
  const all: TopologyCandidate[] = [];
  for (const topology of TOPOLOGIES) {
    all.push(...enumerateTopologyCandidates(topology));
  }
  return all;
}

function planTemplatesFallback(
  candidate: TopologyCandidate,
  optionalCells: readonly string[],
  biome: BiomeId,
): TemplatePlan | null {
  const fallbackRng = mulberry32(fnv1a(0, `fallback:${biome}`));
  for (let attempt = 0; attempt < 1200; attempt += 1) {
    const plan = planTemplates(candidate, optionalCells, 0, biome, fallbackRng, 'open_passage');
    if (plan) {
      return plan;
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Consultas públicas                                                         */
/* -------------------------------------------------------------------------- */

export function graphAdjacency(graph: SectorGraph): Map<string, string[]> {
  const adjacency = new Map<string, string[]>();

  for (const node of graph.nodes) {
    adjacency.set(node.id, []);
  }

  for (const edge of graph.edges) {
    adjacency.get(edge.from)?.push(edge.to);
    adjacency.get(edge.to)?.push(edge.from);
  }

  for (const list of adjacency.values()) {
    list.sort();
  }

  return adjacency;
}

/** Distâncias de grafo (arestas) a partir de um nó; -1 para inalcançáveis. */
export function graphDistances(graph: SectorGraph, fromId: string): Map<string, number> {
  return bfs(graphAdjacency(graph), fromId);
}

export function nodeById(graph: SectorGraph, id: string): SectorGraphNode | undefined {
  return graph.nodes.find((node) => node.id === id);
}

/** Distância lógica (em arestas) entre duas salas do grafo. */
export function graphDistanceBetween(graph: SectorGraph, fromId: string, toId: string): number {
  return graphDistances(graph, fromId).get(toId) ?? -1;
}

export function totalPlannedEnemies(graph: SectorGraph): number {
  return graph.population.reduce((sum, room) => sum + room.enemies.length, 0);
}

export function totalPlannedContainers(graph: SectorGraph): number {
  return graph.population.reduce((sum, room) => sum + room.containers.length, 0);
}
