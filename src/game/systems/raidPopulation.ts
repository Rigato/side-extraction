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
import { mulberry32, pickWeighted, randomInt } from '../../shared/rng';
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

/** Escolhe um apoio largo e determinístico na sala (sem RNG de plataforma). */
function spawnSpotInRoom(room: SectorRoom): RoomSpawnSpot | null {
  const solids = room.solids
    .filter(
      (solid) =>
        solid.width >= WANDER_MIN_SOLID_WIDTH_PX && solid.height > 0,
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
    const facing: Facing = rng() < 0.5 ? -1 : 1;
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
          facing: -1,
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
      const facing: Facing = rng() < 0.5 ? -1 : 1;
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
          facing: -1,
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
