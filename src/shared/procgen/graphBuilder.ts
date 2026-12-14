/**
 * Grafo de salas do setor procedural (v0.3, WP1).
 *
 * Núcleo puro: decide **topologia, tipos de sala e densidades** a partir da
 * seed. Posições e sólidos são do `sectorBuilder`; população final (formatos do
 * jogo) é do WP6 — aqui ficam apenas os planos por sala.
 *
 * Estrutura aprovada (plano §5.3):
 * - raiz = `spawn_room`;
 * - duas cadeias com **distância de grafo >= 3** a partir do spawn, cada uma
 *   terminando numa câmara de extração (folhas; nunca compartilham sala);
 * - 1 sala de ramo **opcional** (o cofre) pendurada numa sala de passagem —
 *   removê-la não desconecta nenhuma extração;
 * - o resto distribuído entre corredor/salão/poço/passarela.
 *
 * ## Portas e grau
 *
 * Corredores, poços e extrações têm no máximo 2 portas de piso (esquerda e
 * direita). Salão e passarela aceitam uma **porta elevada** extra numa das
 * laterais (varanda), o que permite grau 3 e, com ele, o ramo opcional do
 * cofre. O `sectorBuilder` escolhe o nível da porta elevada; o grafo só marca
 * a aresta com `upper: true`.
 *
 * ## Densidades (plano §5.6)
 *
 * spawn 0; corredor 0–1 sucateiro (50/50); salão 2–3 mistos; poço 0–1;
 * passarela 1–2 mistos; extração 1 guarda (corporativo); cofre 2 corporativos
 * + 1 sucateiro. Total ajustado deterministicamente para **8–14**.
 *
 * Containers **5–9**: comuns em corredor/salão, 1 raro fora do cofre e 1
 * `vault_crate` no cofre com `guaranteed: 'loot_electronics'`.
 */
import type { BiomeId } from '../biomes';
import { populationProfileForBiome } from '../biomes';
import type { EnemyArchetypeId } from '../combat';
import type { ItemId } from '../items';
import type { LootTableId } from '../loot';
import { RAID_CONFIG } from '../raid';
import type { RoomKind } from '../sector';
import {
  getRoomTemplate,
  ROOM_TEMPLATES,
  type RoomTemplate,
  type RoomTemplateId,
  type WeightedCount,
} from './roomTemplates';
import { fnv1a, mulberry32, pickWeighted, randomInt, shuffle, type Rng } from './seedMath';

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

export type ArchetypeId = EnemyArchetypeId;

export type NodeRole = 'spawn' | 'chain' | 'extraction' | 'vault' | 'optional';

export interface EnemyPlan {
  readonly archetypeId: ArchetypeId;
}

export interface ContainerPlan {
  readonly tableId: LootTableId;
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
  /** Distância de grafo até o spawn (arestas). */
  readonly depth: number;
  /** Id da folha opcional que esta sala hospeda (porta elevada), se houver. */
  readonly hostOf: string | null;
}

export interface SectorGraphEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** `true` quando a aresta usa a porta elevada do nó `from`. */
  readonly upper: boolean;
}

export interface SectorGraph {
  readonly seed: number;
  readonly rootId: string;
  readonly nodes: readonly SectorGraphNode[];
  readonly edges: readonly SectorGraphEdge[];
  readonly extractionRoomIds: readonly [string, string];
  readonly vaultRoomId: string;
  readonly population: readonly RoomPopulationPlan[];
}

/* -------------------------------------------------------------------------- */
/* Tabelas nomeadas                                                           */
/* -------------------------------------------------------------------------- */

interface GraphShape {
  /** Arestas da primeira cadeia (spawn → extração 1). */
  readonly chainA: number;
  /** Arestas da segunda cadeia (spawn → extração 2). */
  readonly chainB: number;
  /** Folhas opcionais (a primeira é sempre o cofre). */
  readonly extras: number;
}

/**
 * Formas fixas por contagem de salas. Garantem 8–12 salas, profundidade >= 3
 * nas duas extrações e no máximo 3 folhas opcionais (halls/passarelas
 * hospedeiras são limitadas).
 */
export const GRAPH_SHAPES: Readonly<Record<number, GraphShape>> = {
  8: { chainA: 3, chainB: 3, extras: 1 },
  9: { chainA: 3, chainB: 3, extras: 2 },
  10: { chainA: 4, chainB: 3, extras: 2 },
  11: { chainA: 4, chainB: 3, extras: 3 },
  12: { chainA: 4, chainB: 4, extras: 3 },
};

const CHAIN_TYPE_WEIGHTS: readonly { value: RoomTemplateId; weight: number }[] = [
  { value: 'corridor_h', weight: 3 },
  { value: 'corridor_v', weight: 2 },
  { value: 'hall_tall', weight: 2 },
  { value: 'walkway_split', weight: 2 },
  { value: 'shaft_deep', weight: 3 },
];

const HOST_TYPE_WEIGHTS: readonly { value: RoomTemplateId; weight: number }[] = [
  { value: 'hall_tall', weight: 1 },
  { value: 'walkway_split', weight: 1 },
];

const LEAF_TYPE_WEIGHTS: readonly { value: RoomTemplateId; weight: number }[] = [
  { value: 'corridor_h', weight: 1 },
  { value: 'hall_tall', weight: 1 },
  { value: 'walkway_split', weight: 1 },
  { value: 'shaft_deep', weight: 1 },
];

interface BiomeGraphProfile {
  readonly roomCountMin: number;
  readonly roomCountMax: number;
  readonly chainTypeWeights: readonly { value: RoomTemplateId; weight: number }[];
  readonly hostTypeWeights: readonly { value: RoomTemplateId; weight: number }[];
  readonly leafTypeWeights: readonly { value: RoomTemplateId; weight: number }[];
  /** Formas específicas do bioma; ausente cai em `GRAPH_SHAPES`. */
  readonly shapes?: Readonly<Record<number, GraphShape>>;
}

/**
 * Perfis de topologia por bioma (WP2.3). O industrial aponta para as tabelas
 * originais, preservando byte a byte o grafo e o consumo de RNG da v0.4.
 */
const BIOME_GRAPH_PROFILES: Readonly<Record<BiomeId, BiomeGraphProfile>> = {
  industrial: {
    roomCountMin: RAID_CONFIG.minRooms,
    roomCountMax: RAID_CONFIG.maxRooms,
    chainTypeWeights: CHAIN_TYPE_WEIGHTS,
    hostTypeWeights: HOST_TYPE_WEIGHTS,
    leafTypeWeights: LEAF_TYPE_WEIGHTS,
  },
  mall: {
    // Salões/lojas em destaque: mezaninos amplos e corredores de vitrine.
    roomCountMin: RAID_CONFIG.minRooms,
    roomCountMax: RAID_CONFIG.maxRooms,
    chainTypeWeights: [
      { value: 'corridor_h', weight: 2 },
      { value: 'corridor_v', weight: 1 },
      { value: 'hall_tall', weight: 4 },
      { value: 'walkway_split', weight: 3 },
      { value: 'shaft_deep', weight: 1 },
      { value: 'shop_room', weight: 5 },
    ],
    hostTypeWeights: [
      { value: 'hall_tall', weight: 2 },
      { value: 'walkway_split', weight: 2 },
      { value: 'shop_room', weight: 1 },
    ],
    leafTypeWeights: [
      { value: 'corridor_h', weight: 1 },
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 1 },
      { value: 'shaft_deep', weight: 1 },
      { value: 'shop_room', weight: 2 },
    ],
  },
  metro: {
    // Túneis longos e salas lineares; sem poços e com pouca verticalidade.
    roomCountMin: RAID_CONFIG.minRooms,
    roomCountMax: RAID_CONFIG.maxRooms,
    chainTypeWeights: [
      { value: 'corridor_h', weight: 9 },
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 1 },
    ],
    hostTypeWeights: [
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 1 },
    ],
    leafTypeWeights: [
      { value: 'corridor_h', weight: 2 },
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 1 },
    ],
  },
  labs: {
    // Sempre 12 salas com 4 hospedeiros/folhas (cofre + 3 módulos opcionais):
    // mais salas internas e portas, layout modular compacto.
    roomCountMin: 12,
    roomCountMax: 12,
    shapes: {
      12: { chainA: 4, chainB: 3, extras: 4 },
    },
    chainTypeWeights: [
      { value: 'corridor_h', weight: 2 },
      { value: 'corridor_v', weight: 2 },
      { value: 'hall_tall', weight: 3 },
      { value: 'walkway_split', weight: 4 },
      { value: 'shaft_deep', weight: 1 },
    ],
    hostTypeWeights: [
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 2 },
    ],
    leafTypeWeights: [
      { value: 'corridor_h', weight: 1 },
      { value: 'hall_tall', weight: 1 },
      { value: 'walkway_split', weight: 1 },
      { value: 'shaft_deep', weight: 1 },
    ],
  },
};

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

const TEMPLATE_BY_KIND: Readonly<Record<Exclude<RoomKind, 'corridor'>, RoomTemplateId>> = {
  spawn: 'spawn_room',
  hall: 'hall_tall',
  shaft: 'shaft_deep',
  walkway: 'walkway_split',
  extraction: 'extraction_chamber',
  vault: 'vault_room',
};

function rollCount(table: readonly WeightedCount[], rng: Rng): number {
  const picked = pickWeighted(
    table.map((entry) => ({ weight: entry.weight, value: entry.count })),
    rng,
  );

  return picked ?? 0;
}

function kindOfTemplate(templateId: RoomTemplateId): RoomKind {
  return ROOM_TEMPLATES[templateId].kind;
}

function enemyFloorOf(node: DraftNode): number {
  return ENEMY_BOUNDS[node.kind].min;
}

function commonCapacityOf(node: DraftNode, biome: BiomeId): number {
  return getRoomTemplate(node.templateId, biome).commonCrates.max;
}

/**
 * O plano exige 8–14 inimigos e 3–7 caixas comuns. A soma dos mínimos por
 * tipo pode estourar 14 (muitos salões/passarelas) ou a capacidade de caixas
 * comuns pode ficar abaixo de 3 (muitos poços). Este passe converte salas
 * **não hospedeiras** em corredor (mínimo 0, capacidade 1) ou salão
 * (mínimo 2, capacidade 2) até os dois limites fecharem.
 */
function repairTypeMix(
  nodes: readonly DraftNode[],
  hostIds: ReadonlySet<string>,
  rng: Rng,
  biome: BiomeId,
): void {
  const convertible = () =>
    shuffle(
      nodes.filter(
        (node) => (node.role === 'chain' || node.role === 'optional') && !hostIds.has(node.id),
      ),
      rng,
    );

  for (let guard = 0; guard < 50; guard += 1) {
    let minTotal = 0;
    let capacity = 0;
    for (const node of nodes) {
      if (node.role === 'chain' || node.role === 'optional') {
        minTotal += enemyFloorOf(node);
        capacity += commonCapacityOf(node, biome);
      }
    }

    minTotal += ENEMY_BOUNDS.extraction.min * 2 + ENEMY_BOUNDS.vault.min;

    if (minTotal <= MAX_ENEMIES && capacity >= MIN_COMMON_CRATES) {
      return;
    }

    if (minTotal > MAX_ENEMIES) {
      const target = convertible().find((node) => enemyFloorOf(node) > 0);
      if (!target) {
        return;
      }
      target.templateId = 'corridor_h';
      target.kind = 'corridor';
      continue;
    }

    // Capacidade de caixas comuns insuficiente: vira corredor sem subir o piso
    // de inimigos (poço/passarela -> corredor).
    const target = convertible().find((node) => commonCapacityOf(node, biome) < 1);
    if (!target) {
      return;
    }
    target.templateId = 'corridor_h';
    target.kind = 'corridor';
  }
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
    // Não consome RNG: preserva o consumo histórico de corredores/poços.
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

interface DraftNode {
  id: string;
  templateId: RoomTemplateId;
  kind: RoomKind;
  role: NodeRole;
  parentId: string | null;
  depth: number;
  hostOf: string | null;
}

function templateForChain(weights: readonly { value: RoomTemplateId; weight: number }[], rng: Rng): RoomTemplateId {
  return pickWeighted(weights, rng) ?? 'corridor_h';
}

/**
 * Constrói o grafo do setor. Determinístico: mesma seed ⇒ mesmo grafo.
 */
export function buildSectorGraph(seed: number, biome: BiomeId = 'industrial'): SectorGraph {
  const layoutSeed = seed >>> 0;
  const graphSalt = biome === 'industrial' ? 'graph' : `graph:${biome}`;
  const rng = mulberry32(fnv1a(layoutSeed, graphSalt));
  const profile = BIOME_GRAPH_PROFILES[biome] ?? BIOME_GRAPH_PROFILES.industrial;

  const roomCount = randomInt(profile.roomCountMin, profile.roomCountMax, rng);
  const shape = profile.shapes?.[roomCount] ?? GRAPH_SHAPES[roomCount];
  if (!shape) {
    throw new Error(`buildSectorGraph: forma de grafo inexistente para ${roomCount} salas.`);
  }

  const nodes: DraftNode[] = [];
  const edges: SectorGraphEdge[] = [];

  // Raiz.
  const spawn: DraftNode = {
    id: makeNodeId(1),
    templateId: 'spawn_room',
    kind: 'spawn',
    role: 'spawn',
    parentId: null,
    depth: 0,
    hostOf: null,
  };
  nodes.push(spawn);

  const chainInterior: DraftNode[] = [];
  const extractionIds: string[] = [];

  const addChain = (length: number, chainName: 0 | 1): void => {
    let previous = spawn;
    for (let step = 1; step <= length; step += 1) {
      const isExtraction = step === length;
      const templateId: RoomTemplateId = isExtraction
        ? 'extraction_chamber'
        : templateForChain(profile.chainTypeWeights, rng);
      const node: DraftNode = {
        id: makeNodeId(nodes.length + 1),
        templateId,
        kind: isExtraction ? 'extraction' : kindOfTemplate(templateId),
        role: isExtraction ? 'extraction' : 'chain',
        parentId: previous.id,
        depth: step,
        hostOf: null,
      };
      nodes.push(node);
      edges.push({
        id: `edge-${chainName}-${step}`,
        from: previous.id,
        to: node.id,
        upper: false,
      });

      if (isExtraction) {
        extractionIds.push(node.id);
      } else {
        chainInterior.push(node);
      }

      previous = node;
    }
  };

  addChain(shape.chainA, 0);
  addChain(shape.chainB, 1);

  if (extractionIds.length !== 2) {
    throw new Error('buildSectorGraph: esperava exatamente 2 câmaras de extração.');
  }

  // Hospedeiros das folhas opcionais (precisam de porta elevada -> hall/walkway).
  const hosts = shuffle(chainInterior, rng).slice(0, shape.extras);
  if (hosts.length !== shape.extras) {
    throw new Error(
      `buildSectorGraph: ${shape.extras} folhas opcionais exigem ${shape.extras} salas de passagem.`,
    );
  }

  for (const host of hosts) {
    const templateId = pickWeighted(profile.hostTypeWeights, rng) ?? 'hall_tall';
    host.templateId = templateId;
    host.kind = kindOfTemplate(templateId);
  }

  let nextId = nodes.length + 1;
  let vaultRoomId = '';

  for (let index = 0; index < hosts.length; index += 1) {
    const host = hosts[index];
    if (!host) {
      continue;
    }

    const isVault = index === 0;
    const templateId: RoomTemplateId = isVault
      ? 'vault_room'
      : (pickWeighted(profile.leafTypeWeights, rng) ?? 'corridor_h');
    const leaf: DraftNode = {
      id: makeNodeId(nextId),
      templateId,
      kind: isVault ? 'vault' : kindOfTemplate(templateId),
      role: isVault ? 'vault' : 'optional',
      parentId: host.id,
      depth: host.depth + 1,
      hostOf: null,
    };
    nextId += 1;
    nodes.push(leaf);
    host.hostOf = leaf.id;
    edges.push({ id: `edge-extra-${index}`, from: host.id, to: leaf.id, upper: true });

    if (isVault) {
      vaultRoomId = leaf.id;
    }
  }

  if (vaultRoomId === '') {
    throw new Error('buildSectorGraph: cofre não criado.');
  }

  repairTypeMix(nodes, new Set(hosts.map((host) => host.id)), rng, biome);

  if (nodes.length !== roomCount) {
    throw new Error(
      `buildSectorGraph: ${nodes.length} salas geradas, esperava ${roomCount}.`,
    );
  }

  const population = planPopulation(nodes, rng, biome);

  return {
    seed: layoutSeed,
    rootId: spawn.id,
    nodes,
    edges,
    extractionRoomIds: [extractionIds[0] as string, extractionIds[1] as string],
    vaultRoomId,
    population,
  };
}

/* -------------------------------------------------------------------------- */
/* População (planos por sala)                                                */
/* -------------------------------------------------------------------------- */

function planPopulation(nodes: readonly DraftNode[], rng: Rng, biome: BiomeId): RoomPopulationPlan[] {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const template: RoomTemplate = getRoomTemplate(node.templateId, biome);
    counts.set(node.id, clampEnemyCount(rollCount(template.enemyCount, rng), node.kind));
  }

  adjustEnemyTotal(nodes, counts, rng);

  const commonCrates = new Map<string, number>();
  for (const node of nodes) {
    const template = getRoomTemplate(node.templateId, biome);
    commonCrates.set(node.id, randomInt(template.commonCrates.min, template.commonCrates.max, rng));
  }

  adjustCommonCrates(nodes, commonCrates, rng, biome);

  // 1 caixa rara fora do cofre; prioriza salas de passagem.
  const rareCandidates = shuffle(
    nodes.filter((node) => node.kind !== 'vault' && node.kind !== 'spawn'),
    rng,
  );
  const rareRoom =
    rareCandidates.find((node) => node.kind === 'hall' || node.kind === 'walkway') ??
    rareCandidates[0];

  return nodes.map((node) => {
    const count = counts.get(node.id) ?? 0;
    const containers: ContainerPlan[] = [];

    if (node.kind === 'vault') {
      containers.push({ tableId: 'vault_crate', guaranteed: VAULT_GUARANTEED_ITEM });
    } else if (rareRoom?.id === node.id) {
      containers.push({ tableId: 'rare_crate' });
    }

    const commons = commonCrates.get(node.id) ?? 0;
    for (let index = 0; index < commons; index += 1) {
      containers.push({ tableId: 'common_crate' });
    }

    return {
      roomId: node.id,
      enemies: archetypesForRoom(node.kind, count, rng, biome),
      containers,
    };
  });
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

function adjustEnemyTotal(nodes: readonly DraftNode[], counts: Map<string, number>, rng: Rng): void {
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
  nodes: readonly DraftNode[],
  counts: Map<string, number>,
  rng: Rng,
  biome: BiomeId,
): void {
  const order = shuffle(nodes.map((node) => node.id), rng);
  let total = totalOf(counts);

  const boundsFor = (node: DraftNode): { min: number; max: number } => {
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
  const adjacency = graphAdjacency(graph);
  const distances = new Map<string, number>();
  for (const node of graph.nodes) {
    distances.set(node.id, -1);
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
    if (current === undefined) {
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
