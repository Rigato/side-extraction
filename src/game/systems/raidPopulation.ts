/**
 * População da raid procedural (v0.3, WP6).
 *
 * Traduz o `SectorLayout` do gerador (WP1) para os formatos que os sistemas
 * existentes já consomem: `EnemySpawnConfig` (inimigos) e `ContainerDefinition`
 * (containers). Nada é rederivado — ids, seeds, patrulhas e âncoras vêm prontos
 * do layout; esta camada só valida o essencial e converte.
 *
 * Função pura: sem Phaser/React em runtime e sem `Math.random`/`Date.now`.
 * Os tipos de entidade entram como `import type` (apagados no bundle/teste),
 * então os testes rodam em Node sem carregar Phaser.
 *
 * Integração (WP7): o plug `createPopulation(layout)` da `RaidScene` só
 * precisa devolver `derivePopulation(layout)`.
 *
 * Convenções de posição (herdadas do `sectorBuilder`, não transformadas):
 * - `enemySpawns[].x/y` = pés do inimigo no topo do sólido.
 * - `containers[].x/y` = canto superior esquerdo do corpo 48×48.
 */
import type { EnemyArchetypeId } from '../../shared/combat';
import {
  extraPatrolsForPhase,
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import { getLootTable } from '../../shared/loot';
import {
  EXTRACTION_ALARM_CONFIG,
  type ExtractionAlarmConfig,
} from '../../shared/extractionAlarm';
import { mulberry32, randomInt } from '../../shared/rng';
import type {
  SectorContainer,
  SectorEnemySpawn,
  SectorLayout,
  SectorRoom,
  SectorSolid,
} from '../../shared/sector';
import type { Facing } from '../../shared/state';
import type { ContainerDefinition } from '../entities/Container';
import {
  seedFromId,
  type EnemySpawnConfig,
} from '../entities/enemies/enemyArchetypes';

/** População pronta para a cena: formatos já consumidos pelos sistemas. */
export interface DerivedPopulation {
  enemySpawns: EnemySpawnConfig[];
  containers: ContainerDefinition[];
}

/**
 * Quantidade que o `guaranteed` do layout expressa (ele carrega um `defId`
 * único, sem contagem). A tabela base soma as próprias garantias: a
 * `vault_crate` já tem `loot_electronics` ×2 em `LOOT_TABLES`, então o cofre
 * termina com 3 eletrônicos garantidos (2 da tabela + 1 desta camada).
 */
const LAYOUT_GUARANTEED_QUANTITY = 1;

function isEnemyArchetypeId(value: string): value is EnemyArchetypeId {
  return value === 'scavenger' || value === 'corporate';
}

function roomIdsOf(layout: SectorLayout): ReadonlySet<string> {
  return new Set(layout.rooms.map((room) => room.id));
}

/**
 * Traduz um inimigo do layout. `index` é a posição do spawn no array
 * `layout.enemySpawns` (ordem estável do gerador), o que dá o id
 * `enemy-<roomId>-<index>` — único e reproduzível entre chamadas.
 */
function toEnemySpawn(
  spawn: SectorEnemySpawn,
  index: number,
  roomIds: ReadonlySet<string>,
): EnemySpawnConfig {
  const id = `enemy-${spawn.roomId}-${index}`;

  if (!roomIds.has(spawn.roomId)) {
    throw new Error(
      `derivePopulation: inimigo ${index} ("${id}") referencia a sala "${spawn.roomId}", ausente do layout.`,
    );
  }

  if (!isEnemyArchetypeId(spawn.archetypeId)) {
    throw new Error(
      `derivePopulation: inimigo "${id}" tem archetypeId inválido ("${String(spawn.archetypeId)}"); esperado 'scavenger' ou 'corporate'.`,
    );
  }

  return {
    id,
    archetypeId: spawn.archetypeId,
    x: spawn.x,
    y: spawn.y,
    facing: spawn.facing,
    patrolMinX: spawn.patrolMinX,
    patrolMaxX: spawn.patrolMaxX,
    deathSeed: spawn.deathSeed,
  };
}

/**
 * Traduz um container do layout.
 *
 * `ContainerDefinition.guaranteed` é `readonly ContainerGuarantee[]` com
 * `{ defId, min?, max? }` — não existe `weight` público: o `Container.ts`
 * compõe a garantia como `LootEntry` com `weight: 0` e `min`/`max` padrão 1.
 * O layout carrega só o `defId`, então a entrada vira
 * `[{ defId, min: 1, max: 1 }]`; a tabela base continua somando as garantias
 * dela própria (ver `LAYOUT_GUARANTEED_QUANTITY`).
 */
function toContainerDefinition(
  container: SectorContainer,
  roomIds: ReadonlySet<string>,
): ContainerDefinition {
  if (!roomIds.has(container.roomId)) {
    throw new Error(
      `derivePopulation: container "${container.id}" referencia a sala "${container.roomId}", ausente do layout.`,
    );
  }

  if (getLootTable(container.tableId) === null) {
    throw new Error(
      `derivePopulation: container "${container.id}" usa a tabela de loot desconhecida "${container.tableId}".`,
    );
  }

  const definition: ContainerDefinition = {
    id: container.id,
    title: container.title,
    x: container.x,
    y: container.y,
    seed: container.seed,
    tableId: container.tableId,
  };

  if (container.guaranteed === undefined) {
    return definition;
  }

  return {
    ...definition,
    guaranteed: [
      {
        defId: container.guaranteed,
        min: LAYOUT_GUARANTEED_QUANTITY,
        max: LAYOUT_GUARANTEED_QUANTITY,
      },
    ],
  };
}

/**
 * Deriva a população da raid a partir do setor.
 *
 * Determinística: mesma `layout` ⇒ deep-equal, sem estado global. Valida
 * apenas erros de desenvolvimento baratos (sala inexistente, arquétipo
 * inválido, tabela de loot desconhecida); a geometria/patrulhas já foram
 * validadas por `validateLayout` no gerador.
 */
export function derivePopulation(layout: SectorLayout): DerivedPopulation {
  const roomIds = roomIdsOf(layout);

  return {
    enemySpawns: layout.enemySpawns.map((spawn, index) =>
      toEnemySpawn(spawn, index, roomIds),
    ),
    containers: layout.containers.map((container) =>
      toContainerDefinition(container, roomIds),
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* WP1.2 — patrulhas errantes extras por fase de perigo                       */
/* -------------------------------------------------------------------------- */

/** Margem lateral (px) para o corpo do inimigo caber no sólido de apoio. */
const WANDER_EDGE_MARGIN_PX = 36;

/** Largura mínima do sólido para o vaivém ter leitura (3+ tiles). */
const WANDER_MIN_SOLID_WIDTH_PX = 96;

/**
 * Sal do RNG das patrulhas extras; combinado com a seed do layout e com a
 * fase, mantém a mesma seed ⇒ mesmos reforços, no mesmo lugar.
 */
const WANDER_RNG_SALT = 0x5bd1e995;

interface WanderSpot {
  readonly y: number;
  readonly minX: number;
  readonly maxX: number;
}

/** Sólidos que comportam um vaivém com margem nas duas pontas. */
function wanderSolidsOf(room: SectorRoom): SectorSolid[] {
  return room.solids.filter(
    (solid) =>
      solid.width >= WANDER_MIN_SOLID_WIDTH_PX && solid.height > 0,
  );
}

/**
 * Patrulhas errantes liberadas por uma fase de perigo (WP1.2).
 *
 * A fase 1 devolve `[]` (comportamento v0.4 intacto); a fase 2 libera uma
 * patrulha extra e a fase 3, duas. Os inimigos nascem nos pés do topo de um
 * sólido de sala existente (nunca na sala de spawn) e patrulham a largura
 * daquele sólido com margem, então a sonda de terreno da IA já vira nas bordas.
 *
 * Determinístico por `(layout.seed, phase)`: usa `mulberry32` com salt próprio
 * — nenhum `Math.random`, nenhum estado global, o layout não é mutado. Ids no
 * formato `enemy-wander-<fase>-<índice>`, distintos dos `enemy-<sala>-<i>` do
 * gerador, e `deathSeed` derivado do id como nos spawns fixos.
 */
export function deriveWanderingPatrols(
  layout: SectorLayout,
  phase: DangerPhase,
): EnemySpawnConfig[] {
  const normalized = normalizeDangerPhase(phase);
  const count = extraPatrolsForPhase(normalized);
  if (count <= 0) {
    return [];
  }

  const rooms = layout.rooms.filter((room) => room.kind !== 'spawn');
  if (rooms.length === 0) {
    return [];
  }

  const seed =
    (layout.seed ^ WANDER_RNG_SALT ^ Math.imul(normalized, 0x9e3779b9)) >>> 0;
  const rng = mulberry32(seed);
  const spawns: EnemySpawnConfig[] = [];

  for (let index = 0; index < count; index += 1) {
    let spot: WanderSpot | null = null;

    // Tenta salas sorteadas até achar um sólido largo o bastante; o laço é
    // limitado pelo número de salas, então nunca gira para sempre.
    for (let attempt = 0; attempt < rooms.length && spot === null; attempt += 1) {
      const room = rooms[randomInt(0, rooms.length - 1, rng)];
      if (!room) {
        continue;
      }

      const solids = wanderSolidsOf(room);
      if (solids.length === 0) {
        continue;
      }

      const solid = solids[randomInt(0, solids.length - 1, rng)];
      if (!solid) {
        continue;
      }

      spot = {
        y: solid.y,
        minX: solid.x + WANDER_EDGE_MARGIN_PX,
        maxX: solid.x + solid.width - WANDER_EDGE_MARGIN_PX,
      };
    }

    if (!spot) {
      continue;
    }

    const id = `enemy-wander-${normalized}-${index}`;
    const x = randomInt(spot.minX, spot.maxX, rng);
    const facing: Facing = rng() < 0.5 ? -1 : 1;
    const archetypeId: EnemyArchetypeId =
      rng() < 0.6 ? 'scavenger' : 'corporate';

    spawns.push({
      id,
      archetypeId,
      x,
      y: spot.y,
      facing,
      patrolMinX: spot.minX,
      patrolMaxX: spot.maxX,
      deathSeed: seedFromId(id),
    });
  }

  return spawns;
}

/* -------------------------------------------------------------------------- */
/* WP1.1 — ondas de reforço do alarme de extração                             */
/* -------------------------------------------------------------------------- */

/** Sal do RNG das ondas de extração (independente do das patrulhas). */
const EXTRACTION_REINFORCEMENT_RNG_SALT = 0x2c1b3c6d;

/** Margem lateral (px) para o corpo do inimigo caber no sólido de apoio. */
const REINFORCEMENT_EDGE_MARGIN_PX = WANDER_EDGE_MARGIN_PX;

function roomCenterOf(room: SectorRoom): { x: number; y: number } {
  return {
    x: room.bounds.x + room.bounds.width / 2,
    y: room.bounds.y + room.bounds.height / 2,
  };
}

function distanceSquared(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/**
 * Reforços de uma onda de alarme de extração (WP1.1).
 *
 * Determinística por `(layout.seed, ponto de extração, onda)`: mesma seed e
 * mesmo ponto ⇒ mesmos inimigos, mesmos postos e mesmos `deathSeed`. Nenhum
 * `Math.random`, nenhum estado global e o layout não é mutado.
 *
 * Origem: salas com sólido caminhável largo (exceto a sala de spawn e o cofre
 * selado), ordenadas pela distância do centro da sala de extração e limitadas
 * por `EXTRACTION_ALARM_CONFIG.reinforcementSourceRadiusPx` /
 * `...Rooms`. É o proxy determinístico de "vem das salas conectadas" (corredores/stitches entram na
 * lista por proximidade). Se nenhuma sala vizinha serve, a própria sala de
 * extração é usada como último recurso — a onda nunca fica sem spawn.
 *
 * `wave` é 1-based (1 = primeira onda). Ondas fora da faixa são clampadas para
 * a primeira/última, então chamadas repetidas são idempotentes em conteúdo.
 * Ids no formato `enemy-extract-<ponto>-<onda-0-based>-<índice>`, distintos
 * dos spawns fixos (`enemy-<sala>-<i>`) e das patrulhas errantes
 * (`enemy-wander-...`).
 */
export function deriveExtractionReinforcements(
  layout: SectorLayout,
  extractionPointId: string,
  wave: number,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
): EnemySpawnConfig[] {
  const point = layout.extractionPoints.find(
    (candidate) => candidate.id === extractionPointId,
  );
  if (!point) {
    return [];
  }

  const waveSizes = config.waveSizes;
  if (waveSizes.length === 0) {
    return [];
  }

  const rawIndex = Number.isFinite(wave) ? Math.trunc(wave) - 1 : 0;
  const waveIndex = Math.min(
    Math.max(0, rawIndex),
    waveSizes.length - 1,
  );
  const size = Math.max(0, Math.trunc(waveSizes[waveIndex] ?? 0));
  if (size === 0) {
    return [];
  }

  const originRoom = layout.rooms.find((room) => room.id === point.roomId) ?? null;
  const origin = originRoom
    ? roomCenterOf(originRoom)
    : { x: point.x, y: point.y };

  const sourceRadiusPx = Number.isFinite(config.reinforcementSourceRadiusPx)
    ? Math.max(0, config.reinforcementSourceRadiusPx)
    : 0;
  const sourceRadiusSquared = sourceRadiusPx * sourceRadiusPx;
  const sourceLimit = Number.isFinite(config.reinforcementSourceRooms)
    ? Math.max(1, Math.trunc(config.reinforcementSourceRooms))
    : 1;

  const candidates = layout.rooms
    .filter(
      (room) =>
        room.id !== point.roomId &&
        room.kind !== 'spawn' &&
        room.kind !== 'vault',
    )
    .map((room) => {
      const center = roomCenterOf(room);
      return {
        room,
        distance: distanceSquared(center.x, center.y, origin.x, origin.y),
      };
    })
    .filter(
      (candidate) =>
        candidate.distance <= sourceRadiusSquared &&
        wanderSolidsOf(candidate.room).length > 0,
    )
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        (a.room.id < b.room.id ? -1 : a.room.id > b.room.id ? 1 : 0),
    )
    .slice(0, sourceLimit)
    .map((candidate) => candidate.room);

  // Último recurso: a própria sala de extração (ainda determinístico).
  if (candidates.length === 0 && originRoom) {
    if (wanderSolidsOf(originRoom).length > 0) {
      candidates.push(originRoom);
    }
  }

  if (candidates.length === 0) {
    return [];
  }

  const seed =
    (layout.seed ^
      EXTRACTION_REINFORCEMENT_RNG_SALT ^
      seedFromId(point.id) ^
      Math.imul(waveIndex + 1, 0x9e3779b9)) >>>
    0;
  const rng = mulberry32(seed);
  const spawns: EnemySpawnConfig[] = [];

  for (let index = 0; index < size; index += 1) {
    const room = candidates[randomInt(0, candidates.length - 1, rng)];
    if (!room) {
      continue;
    }

    const solids = wanderSolidsOf(room);
    const solid = solids[randomInt(0, solids.length - 1, rng)];
    if (!solid) {
      continue;
    }

    const minX = solid.x + REINFORCEMENT_EDGE_MARGIN_PX;
    const maxX = solid.x + solid.width - REINFORCEMENT_EDGE_MARGIN_PX;
    const patrolMinX = Math.min(minX, maxX);
    const patrolMaxX = Math.max(minX, maxX);
    const x =
      patrolMaxX > patrolMinX
        ? randomInt(patrolMinX, patrolMaxX, rng)
        : solid.x + solid.width / 2;
    const facing: Facing = rng() < 0.5 ? -1 : 1;
    const archetypeId: EnemyArchetypeId =
      rng() < 0.6 ? 'scavenger' : 'corporate';
    const id = `enemy-extract-${seedFromId(point.id).toString(36)}-${waveIndex}-${index}`;

    spawns.push({
      id,
      archetypeId,
      x,
      y: solid.y,
      facing,
      patrolMinX,
      patrolMaxX,
      deathSeed: seedFromId(id),
    });
  }

  return spawns;
}
