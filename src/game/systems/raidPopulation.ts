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
import {
  biomeOf,
  lootProfileForBiome,
  populationProfileForBiome,
  type BiomeId,
  type BiomeLootProfile,
  type BiomePopulationProfile,
} from '../../shared/biomes';
import { getEnemyArchetype, type EnemyArchetypeId } from '../../shared/combat';
import {
  extraPatrolsForPhase,
  normalizeDangerPhase,
  type DangerPhase,
} from '../../shared/dangerPhase';
import { getLootTable, type LootTableId } from '../../shared/loot';
import {
  getLootCrateProfile,
  profileForLootTable,
  type LootCrateProfile,
} from '../../shared/lootCrateProfile';
import {
  EXTRACTION_ALARM_CONFIG,
  type ExtractionAlarmConfig,
} from '../../shared/extractionAlarm';
import {
  REINFORCEMENT_MIN_DISTANCE_PX,
  connectionDirectionForExtraction,
  directionForSpawnIndex,
  inferDirectionBetween,
  isPointInViewport,
  isSpawnOccludedFromPlayer,
  normalizeDirections,
  reinforcementDistancePx,
  type ReinforcementViewport,
} from '../../shared/reinforcementPlacementMath';
import type { VisionRect } from '../../shared/visibilityMath';
import { mulberry32, pickWeighted, randomInt } from '../../shared/rng';
import type {
  DoorSide,
  SectorContainer,
  SectorEnemySpawn,
  SectorExtractionPoint,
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
  return getEnemyArchetype(value) !== null;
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
      `derivePopulation: inimigo "${id}" tem archetypeId inválido ("${String(spawn.archetypeId)}"); registre o arquétipo em ENEMY_ARCHETYPES.`,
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
/**
 * WP2.3/C1b: aplica o viés de tabelas do bioma (`lootProfileForBiome`) aos
 * containers do layout. Os IDs canônicos atuais coincidem com os do layout,
 * mas a camada já lê o perfil do bioma para C3/C2 evoluírem tabelas por setor.
 */
function tableIdForBiome(
  tableId: SectorContainer['tableId'],
  loot: BiomeLootProfile,
): LootTableId {
  switch (tableId) {
    case 'common_crate':
      return loot.commonTableId;
    case 'rare_crate':
      return loot.rareTableId;
    case 'vault_crate':
      return loot.vaultTableId;
    case 'keycard_crate':
      return loot.keycardTableId;
    // WP4.9: as quatro caixas temáticas são canônicas e nunca são
    // remapeadas para a tabela comum do bioma.
    case 'military_crate':
    case 'medical_crate':
    case 'tech_crate':
      return tableId;
    default:
      return tableId;
  }
}

function profileForContainer(container: SectorContainer): LootCrateProfile | null {
  if (container.profileId !== undefined) {
    return getLootCrateProfile(container.profileId);
  }
  if (container.tableId === 'vault_crate' || container.tableId === 'keycard_crate') {
    return null;
  }
  return profileForLootTable(container.tableId);
}

function toContainerDefinition(
  container: SectorContainer,
  roomIds: ReadonlySet<string>,
  loot: BiomeLootProfile,
): ContainerDefinition {
  if (!roomIds.has(container.roomId)) {
    throw new Error(
      `derivePopulation: container "${container.id}" referencia a sala "${container.roomId}", ausente do layout.`,
    );
  }

  const tableId = tableIdForBiome(container.tableId, loot);

  if (getLootTable(tableId) === null) {
    throw new Error(
      `derivePopulation: container "${container.id}" usa a tabela de loot desconhecida "${container.tableId}".`,
    );
  }

  const profile = profileForContainer(container);
  const textureKey = container.textureKey ?? profile?.textureKey;

  const definition: ContainerDefinition = {
    id: container.id,
    title: container.title,
    x: container.x,
    y: container.y,
    seed: container.seed,
    tableId,
    ...(container.profileId !== undefined ? { profileId: container.profileId } : {}),
    ...(textureKey !== undefined ? { textureKey } : {}),
    ...(container.isVaultRoom ? { isVaultRoom: true } : {}),
  };

  const sourceGuaranteed = container.guaranteed;
  if (sourceGuaranteed === undefined) {
    return definition;
  }

  // Cofre: o item garantido segue o perfil de loot do bioma (hoje
  // `loot_electronics` em todos); demais containers mantêm o do layout.
  const guaranteedDef =
    container.tableId === 'vault_crate'
      ? loot.guaranteedVaultItem
      : sourceGuaranteed;

  return {
    ...definition,
    guaranteed: [
      {
        defId: guaranteedDef,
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
  const biome = biomeOf(layout);
  const loot = lootProfileForBiome(biome);

  return {
    enemySpawns: deriveEnemySpawns(layout, roomIds),
    containers: layout.containers.map((container) =>
      toContainerDefinition(container, roomIds, loot),
    ),
  };
}

/* -------------------------------------------------------------------------- */
/* WP2.2 — distribuição determinística dos novos arquétipos e chefe opcional  */
/* -------------------------------------------------------------------------- */

const POPULATION_RNG_SALT = 0x7f4a7c15;
const BOSS_RNG_SALT = 0x4c1c5a3d;
/** Probabilidade determinística de encontro opcional do chefe por setor. */
const BOSS_ENCOUNTER_CHANCE = 0.5;

interface RoomSpawnSpot {
  readonly x: number;
  readonly y: number;
  readonly patrolMinX: number;
  readonly patrolMaxX: number;
}

/**
 * P6.2/WP2: orienta o spawn para a porta mais próxima da sala em vez de
 * sortear uma direção (não olha aleatoriamente para a parede).
 */
function facingTowardRoomEntrance(
  room: SectorRoom | undefined,
  x: number,
  y: number,
): Facing {
  if (!room) {
    return 1;
  }
  if (room.doorways.length === 0) {
    const centerX = room.bounds.x + room.bounds.width / 2;
    return x < centerX ? 1 : -1;
  }
  let nearest = room.doorways[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const doorway of room.doorways) {
    const centerX = doorway.x + doorway.width / 2;
    const centerY = doorway.y + doorway.height / 2;
    const dist = (centerX - x) ** 2 + (centerY - y) ** 2;
    if (
      dist < bestDist ||
      (dist === bestDist &&
        (doorway.x < nearest.x || (doorway.x === nearest.x && doorway.y < nearest.y)))
    ) {
      bestDist = dist;
      nearest = doorway;
    }
  }
  const centerX = nearest.x + nearest.width / 2;
  if (Math.abs(centerX - x) <= 0.5) {
    const roomCenterX = room.bounds.x + room.bounds.width / 2;
    return x < roomCenterX ? 1 : -1;
  }
  return x < centerX ? 1 : -1;
}

/** Escolhe um apoio largo e determinístico na sala (sem RNG de plataforma). */
function spawnSpotInRoom(room: SectorRoom): RoomSpawnSpot | null {
  const solids = room.solids
    .filter(
      (solid) =>
        solid.halfCover !== true &&
        solid.width >= WANDER_MIN_SOLID_WIDTH_PX &&
        solid.height > 0,
    )
    .sort(
      (a, b) =>
        b.width - a.width ||
        a.y - b.y ||
        a.x - b.x,
    );
  const solid = solids[0];
  if (!solid) {
    return null;
  }
  const minX = solid.x + WANDER_EDGE_MARGIN_PX;
  const maxX = solid.x + solid.width - WANDER_EDGE_MARGIN_PX;
  if (maxX < minX) {
    return null;
  }
  return {
    x: Math.round((minX + maxX) / 2),
    y: solid.y,
    patrolMinX: minX,
    patrolMaxX: maxX,
  };
}

function deriveEnemySpawns(
  layout: SectorLayout,
  roomIds: ReadonlySet<string>,
): EnemySpawnConfig[] {
  const biome = biomeOf(layout);
  if (biome === 'industrial') {
    return deriveIndustrialEnemySpawns(layout, roomIds);
  }
  return deriveBiomeEnemySpawns(layout, roomIds, biome);
}

/**
 * Caminho legado do Complexo Industrial (v0.4/P2.2): preserva byte a byte a
 * distribuição histórica (heavy + researcher no cofre, mutantes no escuro,
 * boss opcional pela seed) para manter os testes e saves do setor default.
 */
function deriveIndustrialEnemySpawns(
  layout: SectorLayout,
  roomIds: ReadonlySet<string>,
): EnemySpawnConfig[] {
  const roomsById = new Map(layout.rooms.map((room) => [room.id, room] as const));
  const originals = layout.enemySpawns.map((spawn, index) =>
    toEnemySpawn(spawn, index, roomIds),
  );
  const rng = mulberry32((layout.seed ^ POPULATION_RNG_SALT) >>> 0);
  const result: EnemySpawnConfig[] = [];
  const vaultIndices: number[] = [];

  for (let index = 0; index < originals.length; index += 1) {
    const spawn = originals[index];
    const source = layout.enemySpawns[index];
    if (!spawn || !source) {
      continue;
    }
    const room = roomsById.get(source.roomId);
    let archetypeId: EnemyArchetypeId = spawn.archetypeId;

    if (room && (room.kind === 'corridor' || room.kind === 'shaft')) {
      archetypeId = rng() < 0.72 ? 'mutant_stalker' : 'mutant_brute';
    }

    result.push({ ...spawn, archetypeId });
    if (room?.id === layout.vaultRoomId) {
      vaultIndices.push(index);
    }
  }

  // Cofre: heavy protege o cofre e researcher cobre a sala de alto valor.
  const heavyIndex =
    vaultIndices.find(
      (index) => result[index]?.archetypeId === 'corporate',
    ) ?? vaultIndices[0];
  if (heavyIndex !== undefined) {
    const heavySpawn = result[heavyIndex];
    if (heavySpawn) {
      result[heavyIndex] = { ...heavySpawn, archetypeId: 'heavy' };
    }
  }
  const researcherIndex =
    vaultIndices.find(
      (index) =>
        index !== heavyIndex &&
        (result[index]?.archetypeId === 'corporate' ||
          result[index]?.archetypeId === 'scavenger'),
    ) ?? vaultIndices.find((index) => index !== heavyIndex);
  if (researcherIndex !== undefined) {
    const researcherSpawn = result[researcherIndex];
    if (researcherSpawn) {
      result[researcherIndex] = {
        ...researcherSpawn,
        archetypeId: 'researcher',
      };
    }
  }

  // Salas com case técnico fora do cofre: um pesquisador técnico por sala
  // (WP4.9 substitui a antiga caixa rara pelo perfil temático `tech_crate`).
  const technicalRoomIds = [...new Set(
    layout.containers
      .filter((container) => container.tableId === 'tech_crate')
      .map((container) => container.roomId),
  )].sort();
  for (const roomId of technicalRoomIds) {
    if (roomId === layout.vaultRoomId) {
      continue;
    }
    const room = layout.rooms.find((candidate) => candidate.id === roomId);
    // A guarda da câmara de extração continua corporativa (perfil do bioma).
    if (!room || room.kind === 'extraction' || room.kind === 'spawn') {
      continue;
    }
    const index = layout.enemySpawns.findIndex(
      (source, candidateIndex) =>
        source.roomId === roomId &&
        result[candidateIndex] !== undefined &&
        result[candidateIndex]?.archetypeId !== 'mutant_stalker' &&
        result[candidateIndex]?.archetypeId !== 'mutant_brute',
    );
    if (index >= 0) {
      const spawn = result[index];
      if (spawn) {
        result[index] = { ...spawn, archetypeId: 'researcher' };
      }
    }
  }

  // Corredores/poços escuros: garante ao menos 2 mutantes no setor, sem
  // inflar corredores de ligação (respeita 0–1 inimigo por sala).
  const DARK_MUTANT_TARGET = 2;
  let mutantCount = result.filter(
    (spawn) =>
      spawn.archetypeId === 'mutant_stalker' ||
      spawn.archetypeId === 'mutant_brute',
  ).length;
  const darkRooms = layout.rooms
    .filter((room) => room.kind === 'corridor' || room.kind === 'shaft')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const room of darkRooms) {
    if (mutantCount >= DARK_MUTANT_TARGET) {
      break;
    }
    const alreadyHas = layout.enemySpawns.some(
      (source) => source.roomId === room.id,
    );
    if (alreadyHas) {
      continue;
    }
    const spot = spawnSpotInRoom(room);
    if (!spot) {
      continue;
    }
    const id = `enemy-dark-${room.id}-0`;
    const facing = facingTowardRoomEntrance(room, spot.x, spot.y);
    const archetypeId: EnemyArchetypeId =
      rng() < 0.72 ? 'mutant_stalker' : 'mutant_brute';
    result.push({
      id,
      archetypeId,
      x: spot.x,
      y: spot.y,
      facing,
      patrolMinX: spot.patrolMinX,
      patrolMaxX: spot.patrolMaxX,
      deathSeed: seedFromId(id),
    });
    mutantCount += 1;
  }

  // Boss opcional único no cofre/sala especial, determinístico pela seed.
  const vaultRoom = roomsById.get(layout.vaultRoomId);
  if (vaultRoom && vaultRoom.kind === 'vault') {
    const bossRng = mulberry32((layout.seed ^ BOSS_RNG_SALT) >>> 0);
    if (bossRng() < BOSS_ENCOUNTER_CHANCE) {
      const spot = spawnSpotInRoom(vaultRoom);
      if (spot) {
        const id = `enemy-boss-${vaultRoom.id}-0`;
        result.push({
          id,
          archetypeId: 'boss_warden',
          x: spot.x,
          y: spot.y,
          facing: facingTowardRoomEntrance(vaultRoom, spot.x, spot.y),
          patrolMinX: spot.patrolMinX,
          patrolMaxX: spot.patrolMaxX,
          deathSeed: seedFromId(id),
        });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* WP2.3/C1b — população dirigida pelo perfil do bioma                        */
/* -------------------------------------------------------------------------- */

function pickProfileArchetype(
  profile: BiomePopulationProfile,
  kind: SectorRoom['kind'],
  rng: () => number,
): EnemyArchetypeId {
  const entries = profile.weights[kind] ?? [];
  if (entries.length === 0) {
    return profile.archetypes[0] ?? 'corporate';
  }
  if (entries.length === 1) {
    return entries[0]?.archetypeId ?? profile.archetypes[0] ?? 'corporate';
  }
  const picked = pickWeighted(
    entries.map((entry) => ({
      weight: entry.weight,
      value: entry.archetypeId,
    })),
    rng,
  );
  return picked ?? entries[0]?.archetypeId ?? profile.archetypes[0] ?? 'corporate';
}

function isMutantArchetype(archetypeId: EnemyArchetypeId): boolean {
  return archetypeId === 'mutant_stalker' || archetypeId === 'mutant_brute';
}

function pickMutantArchetype(
  profile: BiomePopulationProfile,
  rng: () => number,
): EnemyArchetypeId | null {
  const stalker = profile.archetypes.includes('mutant_stalker');
  const brute = profile.archetypes.includes('mutant_brute');
  if (stalker && brute) {
    return rng() < 0.72 ? 'mutant_stalker' : 'mutant_brute';
  }
  if (stalker) {
    return 'mutant_stalker';
  }
  if (brute) {
    return 'mutant_brute';
  }
  return null;
}

/**
 * Garante a presença mínima de mutantes no metro/labs respeitando os limites
 * por sala: primeiro converte um inimigo existente de corredor/poço (ou
 * salão/passarela), depois usa o mesmo spawn extra de corredor escuro do
 * P2.2 (no máximo 2 extras; o boss é o terceiro extra possível).
 */
function ensureBiomeMutants(
  layout: SectorLayout,
  roomsById: ReadonlyMap<string, SectorRoom>,
  result: EnemySpawnConfig[],
  rng: () => number,
  profile: BiomePopulationProfile,
  biome: BiomeId,
): void {
  const target = biome === 'metro' ? 2 : biome === 'labs' ? 1 : 0;
  if (target <= 0) {
    return;
  }
  const originalCount = layout.enemySpawns.length;
  const darkExtrasUsed = new Set<string>();
  let darkExtras = 0;
  let guard = 0;

  while (
    result.filter((spawn) => isMutantArchetype(spawn.archetypeId)).length <
      target &&
    guard < 6
  ) {
    guard += 1;
    let converted = false;

    for (const kind of ['corridor', 'shaft', 'hall', 'walkway'] as const) {
      for (let index = 0; index < originalCount; index += 1) {
        const source = layout.enemySpawns[index];
        if (!source) {
          continue;
        }
        const room = roomsById.get(source.roomId);
        if (!room || room.kind !== kind) {
          continue;
        }
        const current = result[index];
        if (
          !current ||
          isMutantArchetype(current.archetypeId) ||
          current.archetypeId === 'researcher'
        ) {
          continue;
        }
        const mutant = pickMutantArchetype(profile, rng);
        if (!mutant) {
          return;
        }
        result[index] = { ...current, archetypeId: mutant };
        converted = true;
        break;
      }
      if (converted) {
        break;
      }
    }
    if (converted) {
      continue;
    }

    if (darkExtras >= 2) {
      return;
    }
    const darkRooms = layout.rooms
      .filter((room) => room.kind === 'corridor' || room.kind === 'shaft')
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let added = false;
    for (const room of darkRooms) {
      if (darkExtrasUsed.has(room.id)) {
        continue;
      }
      if (layout.enemySpawns.some((source) => source.roomId === room.id)) {
        continue;
      }
      const spot = spawnSpotInRoom(room);
      if (!spot) {
        continue;
      }
      const mutant = pickMutantArchetype(profile, rng);
      if (!mutant) {
        return;
      }
      const id = `enemy-dark-${room.id}-0`;
      const facing = facingTowardRoomEntrance(room, spot.x, spot.y);
      result.push({
        id,
        archetypeId: mutant,
        x: spot.x,
        y: spot.y,
        facing,
        patrolMinX: spot.patrolMinX,
        patrolMaxX: spot.patrolMaxX,
        deathSeed: seedFromId(id),
      });
      darkExtrasUsed.add(room.id);
      darkExtras += 1;
      added = true;
      break;
    }
    if (!added) {
      return;
    }
  }
}

/**
 * Novos biomas: os arquétipos/quantidades saem do perfil do bioma
 * (`populationProfileForBiome`), com cofre e guarda de extração fixos do
 * perfil, pesquisador em sala de caixa rara quando permitido, mutantes
 * garantidos em metro/labs e Boss Warden opcional/determinístico no cofre.
 */
function deriveBiomeEnemySpawns(
  layout: SectorLayout,
  roomIds: ReadonlySet<string>,
  biome: BiomeId,
): EnemySpawnConfig[] {
  const profile = populationProfileForBiome(biome);
  const roomsById = new Map(layout.rooms.map((room) => [room.id, room] as const));
  const originals = layout.enemySpawns.map((spawn, index) =>
    toEnemySpawn(spawn, index, roomIds),
  );
  const rng = mulberry32((layout.seed ^ POPULATION_RNG_SALT) >>> 0);
  const result: EnemySpawnConfig[] = [];
  let vaultIndex = 0;
  let extractionIndex = 0;

  for (let index = 0; index < originals.length; index += 1) {
    const spawn = originals[index];
    const source = layout.enemySpawns[index];
    if (!spawn || !source) {
      continue;
    }
    const room = roomsById.get(source.roomId);
    let archetypeId: EnemyArchetypeId = spawn.archetypeId;

    if (room?.kind === 'vault') {
      const pool =
        profile.vaultArchetypes.length > 0
          ? profile.vaultArchetypes
          : (['corporate'] as const);
      archetypeId = pool[vaultIndex % pool.length] ?? 'corporate';
      vaultIndex += 1;
    } else if (room?.kind === 'extraction') {
      const pool =
        profile.extractionArchetypes.length > 0
          ? profile.extractionArchetypes
          : (['corporate'] as const);
      archetypeId = pool[extractionIndex % pool.length] ?? 'corporate';
      extractionIndex += 1;
    } else if (room && room.kind !== 'spawn') {
      archetypeId = pickProfileArchetype(profile, room.kind, rng);
    } else if (!profile.archetypes.includes(archetypeId)) {
      archetypeId = profile.archetypes[0] ?? 'corporate';
    }

    result.push({ ...spawn, archetypeId });
  }

  // Salas com case técnico fora do cofre: pesquisador técnico quando o perfil
  // permite (labs); metro/mall não têm researcher no perfil. WP4.9: o antigo
  // `rare_crate` foi substituído pelo perfil temático `tech_crate`.
  if (profile.archetypes.includes('researcher')) {
    const technicalRoomIds = [
      ...new Set(
        layout.containers
          .filter((container) => container.tableId === 'tech_crate')
          .map((container) => container.roomId),
      ),
    ].sort();
    for (const roomId of technicalRoomIds) {
      if (roomId === layout.vaultRoomId) {
        continue;
      }
      const room = roomsById.get(roomId);
      // A guarda da câmara de extração continua corporativa (perfil do bioma).
      if (!room || room.kind === 'extraction' || room.kind === 'spawn') {
        continue;
      }
      const index = layout.enemySpawns.findIndex(
        (source, candidateIndex) =>
          source.roomId === roomId &&
          result[candidateIndex] !== undefined &&
          result[candidateIndex]?.archetypeId !== 'researcher' &&
          !isMutantArchetype(result[candidateIndex]?.archetypeId ?? 'corporate'),
      );
      if (index >= 0) {
        const spawn = result[index];
        if (spawn) {
          result[index] = { ...spawn, archetypeId: 'researcher' };
        }
      }
    }
  }

  ensureBiomeMutants(layout, roomsById, result, rng, profile, biome);

  // Boss opcional único no cofre, determinístico pela seed do layout (que já
  // é derivada por bioma). Mantém o contrato de id e posição do P2.2.
  const vaultRoom = roomsById.get(layout.vaultRoomId);
  const bossEligible =
    profile.archetypes.includes('corporate') ||
    profile.archetypes.includes('heavy');
  if (vaultRoom && vaultRoom.kind === 'vault' && bossEligible) {
    const bossRng = mulberry32((layout.seed ^ BOSS_RNG_SALT) >>> 0);
    if (bossRng() < BOSS_ENCOUNTER_CHANCE) {
      const spot = spawnSpotInRoom(vaultRoom);
      if (spot) {
        const id = `enemy-boss-${vaultRoom.id}-0`;
        result.push({
          id,
          archetypeId: 'boss_warden',
          x: spot.x,
          y: spot.y,
          facing: facingTowardRoomEntrance(vaultRoom, spot.x, spot.y),
          patrolMinX: spot.patrolMinX,
          patrolMaxX: spot.patrolMaxX,
          deathSeed: seedFromId(id),
        });
      }
    }
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* WP1.2 — patrulhas errantes extras por fase de perigo                       */
/* -------------------------------------------------------------------------- */

/**
 * Arquétipo de patrulha/reforço conforme o bioma. Industrial e mall mantêm
 * exatamente o sorteio legado (scavenger/corporate); metro/labs usam as
 * mesmas proporções do perfil (mutantes fortes no metro; labs sem scavenger).
 */
function pickPatrolArchetype(
  rng: () => number,
  biome: BiomeId,
): EnemyArchetypeId {
  if (biome === 'industrial' || biome === 'mall') {
    return rng() < 0.6 ? 'scavenger' : 'corporate';
  }
  const profile = populationProfileForBiome(biome);
  const entries =
    profile.weights.hall.length > 0
      ? profile.weights.hall
      : profile.archetypes.map((archetypeId) => ({ archetypeId, weight: 1 }));
  const picked = pickWeighted(
    entries.map((entry) => ({ weight: entry.weight, value: entry.archetypeId })),
    rng,
  );
  return picked ?? profile.archetypes[0] ?? 'corporate';
}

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
      solid.halfCover !== true &&
      solid.width >= WANDER_MIN_SOLID_WIDTH_PX &&
      solid.height > 0,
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
    let spotRoom: SectorRoom | null = null;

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
      spotRoom = room;
    }

    if (!spot) {
      continue;
    }

    const id = `enemy-wander-${normalized}-${index}`;
    const x = randomInt(spot.minX, spot.maxX, rng);
    const facing = facingTowardRoomEntrance(spotRoom ?? undefined, x, spot.y);
    const archetypeId: EnemyArchetypeId = pickPatrolArchetype(
      rng,
      biomeOf(layout),
    );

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

/** Contexto opcional (WP4.11) para spawns fora da câmera/LoS e multidirecionais. */
export interface ExtractionReinforcementContext {
  /** Posição atual do jogador (centro do corpo) em px de mundo. */
  readonly player?: { readonly x: number; readonly y: number };
  /** Viewport efetivo da câmera em coordenadas de mundo. */
  readonly viewport?: ReinforcementViewport;
  /** Mesmos blockers opacos usados por luz/FoW/IA. */
  readonly visionBlockers?: readonly VisionRect[];
  /** Alias retrocompatível para `visionBlockers`. */
  readonly blockers?: readonly VisionRect[];
  /** Distância mínima recomendada do jogador (default 480 px). */
  readonly minDistancePx?: number;
}

interface ReinforcementSpotCandidate {
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  readonly patrolMinX: number;
  readonly patrolMaxX: number;
  readonly direction: DoorSide;
  readonly isNeighbor: boolean;
  readonly distance: number;
  readonly outsideViewport: boolean;
  readonly hidden: boolean;
  readonly key: string;
}

function compareBinary(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function spotCandidatesInRoom(
  room: SectorRoom,
  origin: { x: number; y: number },
  player: { x: number; y: number },
  viewport: ReinforcementViewport | null,
  blockers: readonly VisionRect[],
  neighborDirections: ReadonlyMap<string, DoorSide>,
): ReinforcementSpotCandidate[] {
  const roomCenter = roomCenterOf(room);
  const neighborDirection = neighborDirections.get(room.id);
  const direction =
    neighborDirection ??
    inferDirectionBetween(
      { x: origin.x, y: origin.y },
      { x: roomCenter.x, y: roomCenter.y },
    );
  const isNeighbor = neighborDirections.has(room.id);
  const spots: ReinforcementSpotCandidate[] = [];
  const seen = new Set<string>();

  for (const solid of wanderSolidsOf(room)) {
    const minX = solid.x + REINFORCEMENT_EDGE_MARGIN_PX;
    const maxX = solid.x + solid.width - REINFORCEMENT_EDGE_MARGIN_PX;
    const patrolMinX = Math.min(minX, maxX);
    const patrolMaxX = Math.max(minX, maxX);
    const xs: number[] = [];
    if (patrolMaxX <= patrolMinX) {
      xs.push(Math.round(solid.x + solid.width / 2));
    } else {
      const start = Math.ceil(patrolMinX);
      const end = Math.floor(patrolMaxX);
      if (start <= end) {
        for (let value = start; value <= end; value += 48) {
          xs.push(value);
        }
        if (!xs.includes(end)) {
          xs.push(end);
        }
      } else {
        xs.push((patrolMinX + patrolMaxX) / 2);
      }
    }
    for (const x of xs) {
      const y = solid.y;
      const key = `${room.id}:${x}:${y}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const outsideViewport = !isPointInViewport(x, y, viewport);
      const hidden =
        blockers.length > 0 && isSpawnOccludedFromPlayer(player, blockers, x, y);
      spots.push({
        roomId: room.id,
        x,
        y,
        patrolMinX,
        patrolMaxX,
        direction,
        isNeighbor,
        distance: reinforcementDistancePx(player.x, player.y, x, y),
        outsideViewport,
        hidden,
        key,
      });
    }
  }

  return spots;
}

function collectNeighborDirections(
  layout: SectorLayout,
  point: SectorExtractionPoint,
  originRoom: SectorRoom | null,
  origin: { x: number; y: number },
): Map<string, DoorSide> {
  const directions = new Map<string, DoorSide>();
  const roomIds = roomIdsOf(layout);
  const add = (roomId: string, direction: DoorSide): void => {
    if (!roomIds.has(roomId) || directions.has(roomId)) {
      return;
    }
    directions.set(roomId, direction);
  };

  const extractionRoomId = point.roomId;
  for (const connection of layout.connections ?? []) {
    if (
      connection.fromRoomId !== extractionRoomId &&
      connection.toRoomId !== extractionRoomId
    ) {
      continue;
    }
    const direction = connectionDirectionForExtraction(
      connection,
      extractionRoomId,
    );
    if (!direction) {
      continue;
    }
    if (connection.fromRoomId === extractionRoomId) {
      add(connection.toRoomId, direction);
    }
    if (connection.toRoomId === extractionRoomId) {
      add(connection.fromRoomId, direction);
    }
    if (connection.stitchRoomId) {
      add(connection.stitchRoomId, direction);
    }
  }

  const adjacentIds = new Set<string>([
    ...(point.adjacentRoomIds ?? []),
    ...(originRoom?.adjacentRoomIds ?? []),
  ]);
  for (const neighborId of adjacentIds) {
    if (directions.has(neighborId)) {
      continue;
    }
    const neighbor = layout.rooms.find((room) => room.id === neighborId);
    if (!neighbor) {
      continue;
    }
    const center = roomCenterOf(neighbor);
    add(neighborId, inferDirectionBetween(origin, center));
  }
  return directions;
}

function compareCandidateByDistance(
  a: ReinforcementSpotCandidate,
  b: ReinforcementSpotCandidate,
): number {
  return (
    a.distance - b.distance ||
    Number(b.isNeighbor) - Number(a.isNeighbor) ||
    compareBinary(a.roomId, b.roomId) ||
    a.x - b.x ||
    a.y - b.y
  );
}

function compareCandidateStrict(
  a: ReinforcementSpotCandidate,
  b: ReinforcementSpotCandidate,
): number {
  return (
    Number(b.isNeighbor) - Number(a.isNeighbor) ||
    a.distance - b.distance ||
    compareBinary(a.roomId, b.roomId) ||
    a.x - b.x ||
    a.y - b.y
  );
}

/**
 * WP4.11: reforços fora da câmera/LoS e distribuídos pelas direções de
 * entrada da topologia. Puro/determinístico para o mesmo layout+onda+contexto.
 */
function deriveContextualExtractionReinforcements(
  layout: SectorLayout,
  point: SectorExtractionPoint,
  waveIndex: number,
  size: number,
  context: ExtractionReinforcementContext,
  rng: () => number,
): EnemySpawnConfig[] {
  const originRoom =
    layout.rooms.find((room) => room.id === point.roomId) ?? null;
  const origin = originRoom
    ? roomCenterOf(originRoom)
    : { x: point.x, y: point.y };
  const player =
    context.player &&
    Number.isFinite(context.player.x) &&
    Number.isFinite(context.player.y)
      ? { x: context.player.x, y: context.player.y }
      : { x: point.x, y: point.y };
  const viewport =
    context.viewport &&
    Number.isFinite(context.viewport.x) &&
    Number.isFinite(context.viewport.y) &&
    Number.isFinite(context.viewport.width) &&
    Number.isFinite(context.viewport.height)
      ? context.viewport
      : null;
  const blockers = (context.visionBlockers ?? context.blockers ?? []).filter(
    (blocker) =>
      Number.isFinite(blocker.x) &&
      Number.isFinite(blocker.y) &&
      Number.isFinite(blocker.width) &&
      Number.isFinite(blocker.height),
  );
  const minDistancePx =
    typeof context.minDistancePx === 'number' &&
    Number.isFinite(context.minDistancePx)
      ? Math.max(0, context.minDistancePx)
      : REINFORCEMENT_MIN_DISTANCE_PX;

  const neighborDirections = collectNeighborDirections(
    layout,
    point,
    originRoom,
    origin,
  );
  const topologyDirections = normalizeDirections(point.entryDirections).filter(
    (direction) => (point.entryDirections ?? []).includes(direction),
  );
  const directions =
    topologyDirections.length > 0
      ? topologyDirections
      : normalizeDirections([...new Set(neighborDirections.values())]);

  const exclusions = new Set<string>([point.roomId]);
  const spawnRoom = layout.rooms.find((room) => room.kind === 'spawn');
  if (spawnRoom) {
    exclusions.add(spawnRoom.id);
  }
  exclusions.add(layout.vaultRoomId);

  const candidates: ReinforcementSpotCandidate[] = [];
  const originCandidates: ReinforcementSpotCandidate[] = [];
  for (const room of layout.rooms) {
    if (room.kind === 'spawn' || room.kind === 'vault') {
      continue;
    }
    const spots = spotCandidatesInRoom(
      room,
      origin,
      player,
      viewport,
      blockers,
      neighborDirections,
    );
    if (room.id === point.roomId || exclusions.has(room.id)) {
      originCandidates.push(...spots);
    } else {
      candidates.push(...spots);
    }
  }

  const allCandidates =
    candidates.length > 0 ? candidates : originCandidates;
  if (allCandidates.length === 0) {
    return [];
  }

  const losRequired = blockers.length > 0;
  const isStrict = (candidate: ReinforcementSpotCandidate): boolean =>
    candidate.outsideViewport &&
    (!losRequired || candidate.hidden) &&
    candidate.distance >= minDistancePx;
  const isOutsideAndHidden = (candidate: ReinforcementSpotCandidate): boolean =>
    candidate.outsideViewport && (!losRequired || candidate.hidden);

  const used = new Set<string>();
  const spawns: EnemySpawnConfig[] = [];

  for (let index = 0; index < size; index += 1) {
    const desiredDirection = directionForSpawnIndex(
      directions,
      index,
      waveIndex,
    );

    const pick = (
      predicate: (candidate: ReinforcementSpotCandidate) => boolean,
      comparator: (
        a: ReinforcementSpotCandidate,
        b: ReinforcementSpotCandidate,
      ) => number,
      allowUsed: boolean,
    ): ReinforcementSpotCandidate | null => {
      const pool = allCandidates
        .filter(predicate)
        .filter((candidate) => allowUsed || !used.has(candidate.key))
        .sort(comparator);
      return pool[0] ?? null;
    };

    let chosen: ReinforcementSpotCandidate | null = null;
    const byDirection = (candidate: ReinforcementSpotCandidate): boolean =>
      desiredDirection === null || candidate.direction === desiredDirection;

    // 1. Estrito na direção sorteada (preferindo salas conectadas).
    chosen = pick(
      (candidate) => byDirection(candidate) && isStrict(candidate),
      compareCandidateStrict,
      false,
    );
    // 2. Estrito em qualquer direção (se a direção pedida não tem candidato).
    chosen ??= pick(isStrict, compareCandidateStrict, false);
    // 3. Fora da câmera e fora da LoS, relaxando só a distância mínima.
    chosen ??= pick(
      (candidate) => byDirection(candidate) && isOutsideAndHidden(candidate),
      compareCandidateByDistance,
      false,
    );
    chosen ??= pick(
      isOutsideAndHidden,
      compareCandidateByDistance,
      false,
    );
    // 4. Setor compacto: fora da câmera, priorizando o candidato válido mais próximo.
    chosen ??= pick(
      (candidate) => byDirection(candidate) && candidate.outsideViewport,
      compareCandidateByDistance,
      false,
    );
    chosen ??= pick(
      (candidate) => candidate.outsideViewport,
      compareCandidateByDistance,
      false,
    );
    // 5. Último recurso: candidato mais próximo (nunca fica sem spawn).
    chosen ??= pick(
      byDirection,
      compareCandidateByDistance,
      false,
    );
    chosen ??= pick(() => true, compareCandidateByDistance, false);
    // Reuso só quando a sala não tem pontos livres suficientes.
    if (!chosen) {
      chosen =
        pick(
          (candidate) => byDirection(candidate) && isStrict(candidate),
          compareCandidateStrict,
          true,
        ) ??
        pick(isStrict, compareCandidateStrict, true) ??
        pick(() => true, compareCandidateByDistance, true);
    }
    if (!chosen) {
      continue;
    }
    used.add(chosen.key);

    const archetypeId: EnemyArchetypeId = pickPatrolArchetype(
      rng,
      biomeOf(layout),
    );
    const facing: Facing = point.x >= chosen.x ? 1 : -1;
    const id = `enemy-extract-${seedFromId(point.id).toString(36)}-${waveIndex}-${index}`;
    spawns.push({
      id,
      archetypeId,
      x: chosen.x,
      y: chosen.y,
      facing,
      patrolMinX: chosen.patrolMinX,
      patrolMaxX: chosen.patrolMaxX,
      deathSeed: seedFromId(id),
    });
  }

  return spawns;
}
/**
 * Reforços de uma onda de alarme de extração (WP1.1 + WP4.11).
 *
 * Determinística por `(layout.seed, ponto, onda)` e, com contexto, também
 * estável para o mesmo `(player, viewport, blockers, minDistancePx)`. Sem o
 * 5º parâmetro mantém o comportamento legado (compatível com chamadas/testes
 * antigos); com contexto seleciona salas conectadas/vizinhas fora do viewport
 * e da linha de visão, com distância mínima recomendada de 480 px e
 * distribuição pelas `entryDirections` da topologia.
 */
export function deriveExtractionReinforcements(
  layout: SectorLayout,
  extractionPointId: string,
  wave: number,
  config: ExtractionAlarmConfig = EXTRACTION_ALARM_CONFIG,
  context?: ExtractionReinforcementContext,
): EnemySpawnConfig[] {
  if (!context) {
    return deriveLegacyExtractionReinforcements(
      layout,
      extractionPointId,
      wave,
      config,
    );
  }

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

  const seed =
    (layout.seed ^
      EXTRACTION_REINFORCEMENT_RNG_SALT ^
      seedFromId(point.id) ^
      Math.imul(waveIndex + 1, 0x9e3779b9)) >>>
    0;
  const rng = mulberry32(seed);
  return deriveContextualExtractionReinforcements(
    layout,
    point,
    waveIndex,
    size,
    context,
    rng,
  );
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
function deriveLegacyExtractionReinforcements(
  layout: SectorLayout,
  extractionPointId: string,
  wave: number,
  config: ExtractionAlarmConfig,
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
    const facing = facingTowardRoomEntrance(room, x, solid.y);
    const archetypeId: EnemyArchetypeId = pickPatrolArchetype(
      rng,
      biomeOf(layout),
    );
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
