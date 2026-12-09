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
import { getLootTable } from '../../shared/loot';
import type {
  SectorContainer,
  SectorEnemySpawn,
  SectorLayout,
} from '../../shared/sector';
import type { ContainerDefinition } from '../entities/Container';
import type { EnemySpawnConfig } from '../entities/enemies/enemyArchetypes';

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
