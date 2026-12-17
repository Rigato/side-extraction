import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  createContainerContent,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { seedFromId } from '../src/game/entities/enemies/enemyArchetypes';
import {
  deriveExtractionReinforcements,
  derivePopulation,
  deriveWanderingPatrols,
  type DerivedPopulation,
} from '../src/game/systems/raidPopulation';
import {
  BIOME_IDS,
  lootProfileForBiome,
  populationProfileForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { EXTRACTION_ALARM_CONFIG } from '../src/shared/extractionAlarm';
import { extraPatrolsForPhase } from '../src/shared/dangerPhase';
import { REINFORCEMENT_MIN_DISTANCE_PX } from '../src/shared/reinforcementPlacementMath';
import { getLootTable, LOOT_TABLES } from '../src/shared/loot';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type {
  SectorContainer,
  SectorEnemySpawn,
  SectorLayout,
  SectorRoom,
} from '../src/shared/sector';

/**
 * Seeds reais do plano (inclui a data da v0.3). Os layouts são gerados uma vez
 * e reaproveitados; `buildSector` é puro e determinístico.
 */
const SEEDS = [1, 42, 1337, 20261209] as const;

const LAYOUTS: ReadonlyMap<number, SectorLayout> = new Map(
  SEEDS.map((seed) => [seed, buildSector(seed)] as const),
);

function layoutOf(seed: number): SectorLayout {
  const layout = LAYOUTS.get(seed);
  if (!layout) {
    throw new Error(`Layout de teste ausente para a seed ${seed}.`);
  }
  return layout;
}

function derivedOf(seed: number): DerivedPopulation {
  return derivePopulation(layoutOf(seed));
}

function roomOf(layout: SectorLayout, roomId: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === roomId);
  if (!room) {
    throw new Error(`Sala "${roomId}" ausente do layout.`);
  }
  return room;
}

/**
 * `EnemySpawnConfig` não carrega `roomId`; a sala vem do layout, pareado pelo
 * mesmo índice (a derivação preserva a ordem).
 */
function enemiesInRoom(
  layout: SectorLayout,
  derived: DerivedPopulation,
  roomId: string,
): DerivedPopulation['enemySpawns'] {
  return derived.enemySpawns.filter(
    (_spawn, index) => layout.enemySpawns[index]?.roomId === roomId,
  );
}

function vaultContainerOf(derived: DerivedPopulation): ContainerDefinition {
  const containers = derived.containers.filter(
    (container) => container.tableId === 'vault_crate',
  );
  expect(containers).toHaveLength(1);
  const container = containers[0];
  if (!container) {
    throw new Error('Container do cofre ausente.');
  }
  return container;
}

function sourceContainerOf(
  layout: SectorLayout,
  containerId: string,
): SectorContainer {
  const container = layout.containers.find(
    (candidate) => candidate.id === containerId,
  );
  if (!container) {
    throw new Error(`Container fonte "${containerId}" ausente do layout.`);
  }
  return container;
}

function totalQuantity(
  content: ReturnType<typeof createContainerContent>,
  defId: string,
): number {
  return content.items
    .filter((item) => item.instance.defId === defId)
    .reduce((sum, item) => sum + item.instance.quantity, 0);
}

describe('derivePopulation — tradução de inimigos', () => {
  it('cobre as quatro seeds sem lançar', () => {
    for (const seed of SEEDS) {
      expect(() => derivePopulation(layoutOf(seed)), `seed ${seed}`).not.toThrow();
    }
  });

  it('mantém os spawns do layout e acrescenta no máximo 3 extras P2.2', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      expect(derived.enemySpawns.length, `seed ${seed}`).toBeGreaterThanOrEqual(
        layout.enemySpawns.length,
      );
      expect(derived.enemySpawns.length, `seed ${seed}`).toBeLessThanOrEqual(
        layout.enemySpawns.length + 3,
      );
      expect(derived.containers.length, `seed ${seed}`).toBe(
        layout.containers.length,
      );
      expect(layout.enemySpawns.length, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(layout.enemySpawns.length, `seed ${seed}`).toBeLessThanOrEqual(14);
      expect(derived.containers.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      expect(derived.containers.length, `seed ${seed}`).toBeLessThanOrEqual(9);
    }
  });

  it('mantém a ordem dos spawns do layout (prefixo) e dos containers', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const originalCount = layout.enemySpawns.length;

      expect(
        derived.enemySpawns
          .slice(0, originalCount)
          .map((spawn) => spawn.deathSeed),
      ).toEqual(layout.enemySpawns.map((spawn) => spawn.deathSeed));
      expect(derived.containers.map((container) => container.id)).toEqual(
        layout.containers.map((container) => container.id),
      );
    }
  });

  it('gera ids únicos: prefixo enemy-<roomId>-<índice> e extras enemy-dark/boss', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const ids = derived.enemySpawns.map((spawn) => spawn.id);

      expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);
      derived.enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        if (source) {
          expect(spawn.id).toBe(`enemy-${source.roomId}-${index}`);
        } else {
          expect(spawn.id).toMatch(/^enemy-(dark|boss)-.+-0$/);
        }
      });
    }
  });

  it('repassa posição, facing e patrulha dos spawns originais; arquétipo pode ser P2.2', () => {
    const validArchetypes = new Set([
      'scavenger',
      'corporate',
      'heavy',
      'researcher',
      'mutant_stalker',
      'mutant_brute',
      'boss_warden',
    ]);
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivedOf(seed);

      derived.enemySpawns.forEach((spawn, index) => {
        const source: SectorEnemySpawn | undefined = layout.enemySpawns[index];
        expect(validArchetypes.has(spawn.archetypeId), spawn.id).toBe(true);
        if (!source) {
          return;
        }

        expect(spawn.facing).toBe(source.facing);
        expect(spawn.x).toBe(source.x);
        expect(spawn.y).toBe(source.y);
        expect(spawn.patrolMinX).toBe(source.patrolMinX);
        expect(spawn.patrolMaxX).toBe(source.patrolMaxX);
      });
    }
  });

  it('mantém a patrulha contida no sólido de apoio e nos bounds da sala', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const originalCount = layout.enemySpawns.length;

      derived.enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        let roomId: string;
        if (source) {
          roomId = source.roomId;
        } else if (spawn.id.startsWith('enemy-boss-')) {
          roomId = layout.vaultRoomId;
        } else {
          roomId = spawn.id.slice('enemy-dark-'.length, -2);
        }
        expect(roomId, `seed ${seed}: spawn ${spawn.id} sem sala`).toBeTruthy();
        const room = roomOf(layout, roomId);

        expect(spawn.patrolMinX).toBeLessThan(spawn.patrolMaxX);
        expect(spawn.x).toBeGreaterThanOrEqual(spawn.patrolMinX);
        expect(spawn.x).toBeLessThanOrEqual(spawn.patrolMaxX);
        expect(spawn.patrolMinX).toBeGreaterThanOrEqual(room.bounds.x);
        expect(spawn.patrolMaxX).toBeLessThanOrEqual(
          room.bounds.x + room.bounds.width,
        );

        const support = room.solids.find(
          (solid) =>
            solid.y === spawn.y &&
            solid.x <= spawn.patrolMinX &&
            solid.x + solid.width >= spawn.patrolMaxX,
        );
        expect(
          support,
          `seed ${seed}: patrulha de ${spawn.id} sem sólido de apoio`,
        ).toBeDefined();
      });
      expect(originalCount).toBe(layout.enemySpawns.length);
    }
  });

  it('usa o deathSeed do layout nos originais e seedFromId nos extras', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivedOf(seed);
      const originalCount = layout.enemySpawns.length;

      derived.enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        if (source) {
          expect(spawn.deathSeed).toBe(source.deathSeed);
        } else {
          expect(spawn.deathSeed).toBe(seedFromId(spawn.id));
        }
      });
      expect(derived.enemySpawns.slice(0, originalCount)).toHaveLength(
        originalCount,
      );
    }
  });

  it('não deriva o deathSeed a partir do id novo (exemplo fixo)', () => {
    const spawn = derivedOf(42).enemySpawns[0];
    expect(spawn).toBeDefined();
    if (!spawn) {
      return;
    }

    // O gerador usa `seedForEnemy(layout.seed, '<sala>:<índice>')`; o id daqui
    // é outro, então `seedFromId` do id jamais deve coincidir com o valor.
    expect(seedFromId(spawn.id)).not.toBe(spawn.deathSeed);
  });
});

describe('derivePopulation — tradução de containers', () => {
  it('repassa id, título, seed, tabela, perfil/textura e âncora dos containers', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      derived.containers.forEach((container, index) => {
        const source = layout.containers[index];
        expect(source).toBeDefined();
        if (!source) {
          return;
        }

        expect(container.id).toBe(source.id);
        expect(container.title).toBe(source.title);
        expect(container.seed).toBe(source.seed);
        expect(container.tableId).toBe(source.tableId);
        expect(container.x).toBe(source.x);
        expect(container.y).toBe(source.y);
        expect(container.profileId).toBe(source.profileId);
        expect(container.textureKey).toBe(source.textureKey);
      });
    }
  });

  it('preserva as âncoras: pés do inimigo e canto superior do container', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      derived.enemySpawns.slice(0, layout.enemySpawns.length).forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        expect(spawn.x).toBe(source?.x);
        expect(spawn.y).toBe(source?.y);
      });

      derived.containers.forEach((container, index) => {
        const source = layout.containers[index];
        expect(container.x).toBe(source?.x);
        expect(container.y).toBe(source?.y);
      });
    }
  });

  it('apoia cada container no topo do sólido (y + 48 = topo)', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      derived.containers.forEach((container, index) => {
        const source = layout.containers[index];
        expect(source).toBeDefined();
        if (!source) {
          return;
        }

        const room = roomOf(layout, source.roomId);
        const support = room.solids.find(
          (solid) =>
            solid.y === container.y + 48 &&
            container.x >= solid.x &&
            container.x <= solid.x + solid.width,
        );
        expect(
          support,
          `seed ${seed}: container ${container.id} sem apoio em y + 48`,
        ).toBeDefined();
      });
    }
  });

  it('tem exatamente 1 vault_crate no cofre, 1 keycard fora e nenhum rare_crate', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      const vault = vaultContainerOf(derived);
      const vaultSource = sourceContainerOf(layout, vault.id);
      expect(vaultSource.roomId).toBe(layout.vaultRoomId);
      expect(vault.title).toBe('Cofre Protegido');
      expect(vault.profileId).toBeUndefined();
      expect(vault.tableId).toBe('vault_crate');

      const keycards = derived.containers.filter(
        (container) => container.tableId === 'keycard_crate',
      );
      expect(keycards, `seed ${seed}`).toHaveLength(1);
      const keycard = keycards[0];
      expect(keycard).toBeDefined();
      if (keycard) {
        expect(keycard.title).toBe('Caixa de Acesso');
        expect(keycard.profileId).toBeUndefined();
        expect(sourceContainerOf(layout, keycard.id).roomId).not.toBe(
          layout.vaultRoomId,
        );
      }

      expect(
        derived.containers.some((container) => container.tableId === 'rare_crate'),
        `seed ${seed}`,
      ).toBe(false);
    }
  });

  it('propaga título/tabela/textura temáticos coerentes por perfil', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = buildSector(seed, biome);
        const derived = derivePopulation(layout);
        const byId = new Map(
          derived.containers.map((container) => [container.id, container] as const),
        );

        for (const source of layout.containers) {
          const container = byId.get(source.id);
          expect(container, `${biome}/${seed}/${source.id}`).toBeDefined();
          if (!container) {
            continue;
          }
          expect(container.title, `${biome}/${seed}/${source.id}`).toBe(source.title);
          if (source.profileId !== undefined) {
            expect(container.profileId, `${biome}/${seed}/${source.id}`).toBe(
              source.profileId,
            );
            expect(container.tableId, `${biome}/${seed}/${source.id}`).toBe(
              source.tableId,
            );
            expect(container.textureKey, `${biome}/${seed}/${source.id}`).toBe(
              source.textureKey,
            );
            // Tabelas temáticas nunca devem ser remapeadas para common_crate.
            expect(container.tableId, `${biome}/${seed}/${source.id}`).not.toBe(
              source.tableId === 'common_crate' ? 'military_crate' : 'common_crate',
            );
          }
        }
      }
    }
  });

  it('usa apenas tableIds válidos de LOOT_TABLES', () => {
    for (const seed of SEEDS) {
      const derived = derivedOf(seed);

      for (const container of derived.containers) {
        expect(
          getLootTable(container.tableId),
          `seed ${seed}: tabela ${container.tableId}`,
        ).not.toBeNull();
        expect(container.tableId in LOOT_TABLES).toBe(true);
      }
    }
  });

  it('converte o guaranteed do cofre para ContainerGuarantee (1 unidade)', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const vault = vaultContainerOf(derived);
      const source = sourceContainerOf(layout, vault.id);

      expect(source.guaranteed).toBe('loot_electronics');
      expect(vault.guaranteed).toEqual([
        { defId: 'loot_electronics', min: 1, max: 1 },
      ]);
    }
  });

  it('não inventa guaranteed para containers que o layout não garante', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      derived.containers.forEach((container, index) => {
        const source = layout.containers[index];
        if (source?.guaranteed === undefined) {
          expect(container.guaranteed).toBeUndefined();
        }
      });
    }
  });

  it('compõe o garantido sobre a tabela vault_crate (×2 da tabela + 1 do layout)', () => {
    for (const seed of SEEDS) {
      const vault = vaultContainerOf(derivedOf(seed));
      const withoutGuarantee: ContainerDefinition = {
        ...vault,
        guaranteed: undefined,
      };

      const withGuaranteeContent = createContainerContent(vault);
      const withoutGuaranteeContent = createContainerContent(withoutGuarantee);

      // A tabela `vault_crate` já garante 2 eletrônicos; o layout soma 1.
      expect(totalQuantity(withGuaranteeContent, 'loot_electronics')).toBe(
        totalQuantity(withoutGuaranteeContent, 'loot_electronics') + 1,
      );
      expect(withGuaranteeContent.items).toHaveLength(
        withoutGuaranteeContent.items.length + 1,
      );

      const last = withGuaranteeContent.items.at(-1);
      expect(last?.instance.defId).toBe('loot_electronics');
      expect(last?.instance.quantity).toBe(1);

      // Mesma seed ⇒ mesmo conteúdo (a seed do layout é repassada intacta).
      expect(createContainerContent(vault)).toEqual(withGuaranteeContent);
    }
  });

  it('marca isVaultRoom nos containers do cofre e propaga a definição em todos os biomas (Item #7)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = buildSector(seed, biome);
        const derived = derivePopulation(layout);
        const byId = new Map(
          derived.containers.map((container) => [container.id, container] as const),
        );

        for (const source of layout.containers) {
          const expected = source.roomId === layout.vaultRoomId;
          expect(source.isVaultRoom ?? false, `${biome}/${seed}/${source.id}`).toBe(
            expected,
          );
          const definition = byId.get(source.id);
          expect(definition, `${biome}/${seed}/${source.id}`).toBeDefined();
          expect(
            definition?.isVaultRoom ?? false,
            `${biome}/${seed}/${source.id}`,
          ).toBe(expected);
        }
      }
    }
  });

  it('nunca deixa container do cofre vazio e o conteúdo é determinístico (Item #7)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = buildSector(seed, biome);
        const derived = derivePopulation(layout);
        const vaultContainers = derived.containers.filter(
          (container) => container.isVaultRoom === true,
        );
        expect(vaultContainers.length, `${biome}/${seed}`).toBeGreaterThanOrEqual(1);

        for (const definition of vaultContainers) {
          const first = createContainerContent(definition);
          const second = createContainerContent(definition);
          expect(first.items.length, `${biome}/${seed}/${definition.id}`).toBeGreaterThan(0);
          if (definition.tableId === 'vault_crate') {
            expect(
              totalQuantity(first, 'loot_electronics'),
              `${biome}/${seed}/${definition.id}`,
            ).toBeGreaterThanOrEqual(1);
          }
          expect(second, `${biome}/${seed}/${definition.id}`).toEqual(first);
        }
      }
    }
  });
});

describe('derivePopulation — densidade por tipo de sala (§5.6)', () => {
  it('não coloca inimigos na sala de spawn', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      for (const room of layout.rooms) {
        if (room.kind === 'spawn') {
          expect(enemiesInRoom(layout, derived, room.id), `seed ${seed}`).toHaveLength(0);
        }
      }
    }
  });

  it('coloca heavy + researcher + sucateiro no cofre (heavy protege o alto tier)', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      const archetypes = enemiesInRoom(layout, derived, layout.vaultRoomId)
        .map((spawn) => spawn.archetypeId)
        .sort();

      expect(archetypes, `seed ${seed}`).toEqual([
        'heavy',
        'researcher',
        'scavenger',
      ]);
    }
  });

  it('coloca exatamente 1 guarda corporativo em cada câmara de extração', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const extractionRooms = layout.rooms.filter(
        (room) => room.kind === 'extraction',
      );

      expect(extractionRooms.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      for (const room of extractionRooms) {
        const guards = enemiesInRoom(layout, derived, room.id);
        expect(guards, `seed ${seed} sala ${room.id}`).toHaveLength(1);
        expect(guards[0]?.archetypeId).toBe('corporate');
      }
    }
  });

  it('respeita as faixas por tipo: salão 2–3, passarela 1–2, corredor/poço 0–1', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      for (const room of layout.rooms) {
        const count = enemiesInRoom(layout, derived, room.id).length;
        const label = `seed ${seed}, sala ${room.id} (${room.kind})`;

        switch (room.kind) {
          case 'spawn':
            expect(count, label).toBe(0);
            break;
          case 'corridor':
          case 'shaft':
            expect(count, label).toBeGreaterThanOrEqual(0);
            expect(count, label).toBeLessThanOrEqual(1);
            break;
          case 'hall':
            expect(count, label).toBeGreaterThanOrEqual(2);
            expect(count, label).toBeLessThanOrEqual(3);
            break;
          case 'walkway':
            expect(count, label).toBeGreaterThanOrEqual(1);
            expect(count, label).toBeLessThanOrEqual(2);
            break;
          case 'extraction':
            expect(count, label).toBe(1);
            break;
          case 'vault':
            expect(count, label).toBe(3);
            break;
        }
      }
    }
  });
});

describe('derivePopulation — ecossistema P2.2 (heavy/researcher/mutantes/boss)', () => {
  it('distribui heavy no cofre, researcher em sala de valor e mutantes no escuro', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const vaultArchetypes = derived.enemySpawns
        .slice(0, layout.enemySpawns.length)
        .filter((_spawn, index) => layout.enemySpawns[index]?.roomId === layout.vaultRoomId)
        .map((spawn) => spawn.archetypeId);
      expect(vaultArchetypes).toContain('heavy');
      expect(vaultArchetypes).toContain('researcher');

      const mutants = derived.enemySpawns.filter(
        (spawn) =>
          spawn.archetypeId === 'mutant_stalker' ||
          spawn.archetypeId === 'mutant_brute',
      );
      expect(mutants.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      for (const mutant of mutants) {
        const roomId = mutant.id.startsWith('enemy-dark-')
          ? mutant.id.slice('enemy-dark-'.length, -2)
          : layout.enemySpawns[
              derived.enemySpawns.indexOf(mutant)
            ]?.roomId;
        const room = roomId ? roomOf(layout, roomId) : null;
        if (room) {
          expect(['corridor', 'shaft']).toContain(room.kind);
        }
      }
    }
  });

  it('boss é opcional, único, determinístico e fica na sala do cofre', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const first = derivePopulation(layout);
      const second = derivePopulation(layout);
      expect(second.enemySpawns).toEqual(first.enemySpawns);

      const bosses = first.enemySpawns.filter(
        (spawn) => spawn.archetypeId === 'boss_warden',
      );
      expect(bosses.length, `seed ${seed}`).toBeLessThanOrEqual(1);
      if (bosses.length === 1) {
        expect(bosses[0]?.id).toBe(`enemy-boss-${layout.vaultRoomId}-0`);
        const vault = roomOf(layout, layout.vaultRoomId);
        expect(bosses[0]?.x).toBeGreaterThanOrEqual(vault.bounds.x);
        expect(bosses[0]?.x).toBeLessThanOrEqual(
          vault.bounds.x + vault.bounds.width,
        );
      }
    }

    // A seed 42 tem o encontro opcional; a seed 1 não (probabilidade por seed).
    expect(
      derivedOf(42).enemySpawns.some((spawn) => spawn.archetypeId === 'boss_warden'),
    ).toBe(true);
    expect(
      derivedOf(1).enemySpawns.some((spawn) => spawn.archetypeId === 'boss_warden'),
    ).toBe(false);
  });

  it('mantém os encontros extras dentro dos limites de patrulha', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const extras = derived.enemySpawns.slice(layout.enemySpawns.length);
      expect(extras.length).toBeGreaterThanOrEqual(1);
      for (const extra of extras) {
        expect(extra.x).toBeGreaterThanOrEqual(extra.patrolMinX);
        expect(extra.x).toBeLessThanOrEqual(extra.patrolMaxX);
        expect(extra.patrolMinX).toBeLessThan(extra.patrolMaxX);
      }
    }
  });
});

describe('WP2.3/C1b — população e loot por bioma', () => {
  const NEW_BIOMES: readonly BiomeId[] = ['mall', 'metro', 'labs'];
  const BIOME_SEEDS = [1, 42, 1337, 20261209] as const;
  const derivedFor = (seed: number, biome: BiomeId): DerivedPopulation =>
    derivePopulation(buildSector(seed, biome));

  it('é determinística por (seed, bioma) e difere entre biomas', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of BIOME_SEEDS) {
        const first = derivedFor(seed, biome);
        const second = derivedFor(seed, biome);
        expect(second, `${biome}/${seed}`).toEqual(first);
      }
    }
    for (const seed of BIOME_SEEDS) {
      const signatures = NEW_BIOMES.map((biome) =>
        JSON.stringify(derivedFor(seed, biome)),
      );
      expect(new Set(signatures).size, `seed ${seed}`).toBe(NEW_BIOMES.length);
    }
  });

  it('novos biomas só usam arquétipos permitidos pelo perfil (boss à parte)', () => {
    for (const biome of NEW_BIOMES) {
      const profile = populationProfileForBiome(biome);
      const allowed = new Set<string>(profile.archetypes);
      for (const seed of BIOME_SEEDS) {
        const derived = derivedFor(seed, biome);
        for (const spawn of derived.enemySpawns) {
          if (spawn.archetypeId === 'boss_warden') {
            continue;
          }
          expect(
            allowed.has(spawn.archetypeId),
            `${biome}/${seed}: ${spawn.id} (${spawn.archetypeId})`,
          ).toBe(true);
        }
      }
    }
  });

  it('cofre e guardas de extração seguem vaultArchetypes/extractionArchetypes do perfil', () => {
    for (const biome of NEW_BIOMES) {
      const profile = populationProfileForBiome(biome);
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const derived = derivePopulation(layout);
        const originalCount = layout.enemySpawns.length;

        const vault = derived.enemySpawns
          .slice(0, originalCount)
          .filter((_spawn, index) => layout.enemySpawns[index]?.roomId === layout.vaultRoomId)
          .map((spawn) => spawn.archetypeId);
        expect(vault, `${biome}/${seed} cofre`).toEqual([...profile.vaultArchetypes]);

        const extractionRooms = layout.rooms.filter((room) => room.kind === 'extraction');
        for (const room of extractionRooms) {
          const guards = derived.enemySpawns
            .slice(0, originalCount)
            .filter((_spawn, index) => layout.enemySpawns[index]?.roomId === room.id)
            .map((spawn) => spawn.archetypeId);
          expect(guards, `${biome}/${seed}/${room.id}`).toHaveLength(1);
          expect(guards[0]).toBe(profile.extractionArchetypes[0] ?? 'corporate');
        }
      }
    }
  });

  it('mall: scavengers + corporativos, sem mutantes/heavy/researcher', () => {
    for (const seed of BIOME_SEEDS) {
      const derived = derivedFor(seed, 'mall');
      const ids = new Set(
        derived.enemySpawns
          .filter((spawn) => spawn.archetypeId !== 'boss_warden')
          .map((spawn) => spawn.archetypeId),
      );
      expect([...ids].sort()).toEqual(['corporate', 'scavenger']);
    }
  });

  it('metro: forte presença de mutantes e cofre com mutantes', () => {
    for (const seed of BIOME_SEEDS) {
      const layout = buildSector(seed, 'metro');
      const derived = derivePopulation(layout);
      const mutants = derived.enemySpawns.filter(
        (spawn) =>
          spawn.archetypeId === 'mutant_stalker' ||
          spawn.archetypeId === 'mutant_brute',
      );
      expect(mutants.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);

      const vault = derived.enemySpawns
        .slice(0, layout.enemySpawns.length)
        .filter((_spawn, index) => layout.enemySpawns[index]?.roomId === layout.vaultRoomId)
        .map((spawn) => spawn.archetypeId);
      expect(vault).toEqual(['mutant_brute', 'mutant_stalker', 'scavenger']);
    }
  });

  it('labs: corporate/researcher/heavy/mutantes, sem scavengers e cofre técnico', () => {
    for (const seed of BIOME_SEEDS) {
      const layout = buildSector(seed, 'labs');
      const derived = derivePopulation(layout);
      const archetypes = derived.enemySpawns
        .filter((spawn) => spawn.archetypeId !== 'boss_warden')
        .map((spawn) => spawn.archetypeId);

      expect(archetypes).not.toContain('scavenger');
      expect(archetypes).toContain('researcher');
      expect(archetypes).toContain('heavy');
      expect(archetypes).toContain('corporate');
      expect(
        archetypes.some(
          (archetype) => archetype === 'mutant_stalker' || archetype === 'mutant_brute',
        ),
        `seed ${seed}: esperava mutante nos labs`,
      ).toBe(true);

      const vault = derived.enemySpawns
        .slice(0, layout.enemySpawns.length)
        .filter((_spawn, index) => layout.enemySpawns[index]?.roomId === layout.vaultRoomId)
        .map((spawn) => spawn.archetypeId);
      expect(vault).toEqual(['heavy', 'researcher', 'corporate']);
    }
  });

  it('Boss Warden segue opcional, único, determinístico e no cofre em todos os biomas', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const first = derivePopulation(layout);
        const second = derivePopulation(layout);
        const bosses = first.enemySpawns.filter(
          (spawn) => spawn.archetypeId === 'boss_warden',
        );
        expect(bosses.length, `${biome}/${seed}`).toBeLessThanOrEqual(1);
        expect(
          second.enemySpawns.filter((spawn) => spawn.archetypeId === 'boss_warden'),
        ).toEqual(bosses);
        if (bosses[0]) {
          expect(bosses[0].id).toBe(`enemy-boss-${layout.vaultRoomId}-0`);
          const vault = layout.rooms.find((room) => room.id === layout.vaultRoomId);
          expect(vault).toBeDefined();
          if (vault) {
            expect(bosses[0].x).toBeGreaterThanOrEqual(vault.bounds.x);
            expect(bosses[0].x).toBeLessThanOrEqual(vault.bounds.x + vault.bounds.width);
          }
        }
      }
    }
  });

  it('containers seguem as tabelas e o item garantido do lootProfileForBiome', () => {
    for (const biome of BIOME_IDS) {
      const loot = lootProfileForBiome(biome);
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const derived = derivePopulation(layout);

        derived.containers.forEach((container, index) => {
          const source = layout.containers[index];
          expect(source).toBeDefined();
          if (!source) {
            return;
          }
          const expectedTable =
            source.tableId === 'common_crate'
              ? loot.commonTableId
              : source.tableId === 'vault_crate'
                ? loot.vaultTableId
                : source.tableId === 'keycard_crate'
                  ? loot.keycardTableId
                  : source.tableId;
          expect(container.tableId, `${biome}/${seed}/${container.id}`).toBe(expectedTable);
        });

        const vault = derived.containers.find(
          (container) => container.tableId === loot.vaultTableId,
        );
        expect(vault).toBeDefined();
        expect(vault?.guaranteed).toEqual([
          { defId: loot.guaranteedVaultItem, min: 1, max: 1 },
        ]);
      }
    }
  });

  it('patrulhas e reforços usam arquétipos do perfil do bioma', () => {
    for (const biome of BIOME_IDS) {
      const profile = populationProfileForBiome(biome);
      const allowed = new Set<string>(profile.archetypes);
      for (const seed of BIOME_SEEDS) {
        const layout = buildSector(seed, biome);
        const spawns = [
          ...deriveWanderingPatrols(layout, 2),
          ...deriveWanderingPatrols(layout, 3),
          ...deriveExtractionReinforcements(layout, layout.extractionPoints[0]?.id ?? '', 1),
        ];
        for (const spawn of spawns) {
          expect(
            allowed.has(spawn.archetypeId),
            `${biome}/${seed}: ${spawn.id} (${spawn.archetypeId})`,
          ).toBe(true);
        }
      }
    }
  });
});

describe('derivePopulation — determinismo e pureza', () => {
  it('mesma seed ⇒ derivação deep-equal em duas chamadas independentes', () => {
    for (const seed of SEEDS) {
      const first = derivePopulation(buildSector(seed));
      const second = derivePopulation(buildSector(seed));

      expect(second, `seed ${seed}`).toEqual(first);
    }
  });
  it('não muta o layout recebido', () => {
    const layout = layoutOf(42);
    const before = JSON.stringify(layout);

    derivePopulation(layout);
    derivePopulation(layout);

    expect(JSON.stringify(layout)).toBe(before);
  });

  it('seeds diferentes geram populações diferentes', () => {
    const signatures = new Set(
      SEEDS.map((seed) => JSON.stringify(derivedOf(seed))),
    );

    expect(signatures.size).toBe(SEEDS.length);
  });

  it('não usa aleatoriedade/relógio nem importa Phaser em runtime', () => {
    const modulePath = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '..',
      'src',
      'game',
      'systems',
      'raidPopulation.ts',
    );
    const source = readFileSync(modulePath, 'utf8');

    expect(source).not.toMatch(/Math\.random\s*\(/);
    expect(source).not.toMatch(/Date\.now\s*\(/);
    expect(source).not.toMatch(/performance\.now\s*\(/);
    expect(source).not.toMatch(/\bcrypto\./);
    expect(source).not.toMatch(/(?:from|import)\s*\(?\s*['"]phaser['"]/);
  });
});

describe('derivePopulation — validação defensiva', () => {
  it('lança erro claro para enemySpawn com roomId inexistente', () => {
    const layout = layoutOf(42);
    const first = layout.enemySpawns[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const adulterated: SectorLayout = {
      ...layout,
      enemySpawns: [...layout.enemySpawns, { ...first, roomId: 'sala-fantasma' }],
    };

    expect(() => derivePopulation(adulterated)).toThrow(/derivePopulation/);
    expect(() => derivePopulation(adulterated)).toThrow(/sala-fantasma/);
  });

  it('lança erro claro para archetypeId inválido', () => {
    const layout = layoutOf(42);
    const first = layout.enemySpawns[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const adulterated: SectorLayout = {
      ...layout,
      enemySpawns: [
        {
          ...first,
          archetypeId: 'drone' as unknown as SectorEnemySpawn['archetypeId'],
        },
      ],
    };

    expect(() => derivePopulation(adulterated)).toThrow(/derivePopulation/);
    expect(() => derivePopulation(adulterated)).toThrow(/archetypeId/);
    expect(() => derivePopulation(adulterated)).toThrow(/drone/);
  });

  it('lança erro claro para container com roomId inexistente', () => {
    const layout = layoutOf(42);
    const first = layout.containers[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const adulterated: SectorLayout = {
      ...layout,
      containers: [
        ...layout.containers,
        { ...first, id: 'container-fantasma', roomId: 'sala-fantasma' },
      ],
    };

    expect(() => derivePopulation(adulterated)).toThrow(/container-fantasma/);
    expect(() => derivePopulation(adulterated)).toThrow(/sala-fantasma/);
  });

  it('lança erro claro para tableId desconhecido', () => {
    const layout = layoutOf(42);
    const first = layout.containers[0];
    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const adulterated: SectorLayout = {
      ...layout,
      containers: [
        {
          ...first,
          tableId: 'tabela_inexistente' as unknown as SectorContainer['tableId'],
        },
      ],
    };

    expect(() => derivePopulation(adulterated)).toThrow(/derivePopulation/);
    expect(() => derivePopulation(adulterated)).toThrow(/tabela_inexistente/);
  });
});

describe('deriveWanderingPatrols — patrulhas errantes por fase (WP1.2)', () => {
  it('não adiciona nenhuma patrulha na fase estável', () => {
    for (const seed of SEEDS) {
      expect(deriveWanderingPatrols(layoutOf(seed), 1), `seed ${seed}`).toEqual(
        [],
      );
    }
  });

  it('libera exatamente 1 patrulha na fase 2 e 2 na fase 3', () => {
    for (const seed of SEEDS) {
      expect(deriveWanderingPatrols(layoutOf(seed), 2)).toHaveLength(
        extraPatrolsForPhase(2),
      );
      expect(deriveWanderingPatrols(layoutOf(seed), 3)).toHaveLength(
        extraPatrolsForPhase(3),
      );
    }
  });

  it('é determinística e usa RNG próprio da seed/fase', () => {
    for (const seed of SEEDS) {
      const first = deriveWanderingPatrols(buildSector(seed), 3);
      const second = deriveWanderingPatrols(buildSector(seed), 3);

      expect(second).toEqual(first);
      expect(JSON.stringify(deriveWanderingPatrols(layoutOf(seed), 2))).not.toBe(
        JSON.stringify(first),
      );
    }
  });

  it('gera ids únicos e estáveis no formato enemy-wander-<fase>-<índice>', () => {
    for (const seed of SEEDS) {
      const two = deriveWanderingPatrols(layoutOf(seed), 2);
      const three = deriveWanderingPatrols(layoutOf(seed), 3);

      expect(two.map((spawn) => spawn.id)).toEqual(['enemy-wander-2-0']);
      expect(three.map((spawn) => spawn.id)).toEqual([
        'enemy-wander-3-0',
        'enemy-wander-3-1',
      ]);

      const ids = [...two, ...three].map((spawn) => spawn.id);
      expect(new Set(ids).size).toBe(ids.length);

      for (const spawn of [...two, ...three]) {
        expect(spawn.deathSeed).toBe(seedFromId(spawn.id));
        expect(['scavenger', 'corporate']).toContain(spawn.archetypeId);
      }
    }
  });

  it('nasce nos pés do topo de um sólido largo fora da sala de spawn', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);

      for (const phase of [2, 3] as const) {
        for (const spawn of deriveWanderingPatrols(layout, phase)) {
          const label = `seed ${seed}, fase ${phase}, ${spawn.id}`;

          expect(spawn.patrolMinX, label).toBeLessThan(spawn.patrolMaxX);
          expect(spawn.x, label).toBeGreaterThanOrEqual(spawn.patrolMinX);
          expect(spawn.x, label).toBeLessThanOrEqual(spawn.patrolMaxX);

          const room = layout.rooms.find(
            (candidate) =>
              candidate.kind !== 'spawn' &&
              candidate.solids.some(
                (solid) =>
                  solid.y === spawn.y &&
                  solid.x <= spawn.patrolMinX &&
                  solid.x + solid.width >= spawn.patrolMaxX,
              ),
          );

          expect(room, `${label}: sem sólido de apoio`).toBeDefined();
        }
      }
    }
  });

  it('não muta o layout e não usa aleatoriedade/relógio', () => {
    const layout = layoutOf(42);
    const before = JSON.stringify(layout);

    deriveWanderingPatrols(layout, 2);
    deriveWanderingPatrols(layout, 3);

    expect(JSON.stringify(layout)).toBe(before);
  });

  it('devolve [] para fase inválida e para layout sem salas utilizáveis', () => {
    expect(deriveWanderingPatrols(layoutOf(42), 9 as unknown as 3)).toEqual([]);

    const layout = layoutOf(42);
    const onlySpawn: SectorLayout = {
      ...layout,
      rooms: layout.rooms.filter((room) => room.kind === 'spawn'),
    };
    expect(deriveWanderingPatrols(onlySpawn, 3)).toEqual([]);
  });
});

describe('WP1.1 — ondas de reforço da extração', () => {
  it('deriva 1–2 ondas determinísticas por seed e ponto', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const point = layout.extractionPoints[0];
      expect(point, `seed ${seed} sem ponto de extração`).toBeDefined();
      if (!point) {
        continue;
      }

      const first = deriveExtractionReinforcements(layout, point.id, 1);
      const firstAgain = deriveExtractionReinforcements(layout, point.id, 1);
      expect(first).toEqual(firstAgain);
      expect(first).toHaveLength(EXTRACTION_ALARM_CONFIG.waveSizes[0] ?? 0);

      const second = deriveExtractionReinforcements(layout, point.id, 2);
      expect(second).toHaveLength(EXTRACTION_ALARM_CONFIG.waveSizes[1] ?? 0);

      const ids = new Set([...first, ...second].map((spawn) => spawn.id));
      expect(ids.size).toBe(first.length + second.length);

      for (const spawn of [...first, ...second]) {
        expect(spawn.patrolMinX).toBeLessThanOrEqual(spawn.patrolMaxX);
        expect(spawn.x).toBeGreaterThanOrEqual(spawn.patrolMinX);
        expect(spawn.x).toBeLessThanOrEqual(spawn.patrolMaxX);
        expect(Number.isFinite(spawn.y)).toBe(true);
      }
    }
  });

  it('devolve [] para ponto desconhecido', () => {
    const layout = layoutOf(42);
    expect(
      deriveExtractionReinforcements(layout, 'extraction-inexistente', 1),
    ).toEqual([]);
  });
});

describe('P5.9 — reforços: candidato válido mais próximo (>= 480 px) e determinismo', () => {
  const makeReinforcementLayout = (): SectorLayout => {
    const floor = (x: number, width: number): SectorRoom['solids'][number] => ({
      x,
      y: 240,
      width,
      height: 60,
      tile: 'floor',
    });
    const hall = (id: string, x: number, width: number): SectorRoom => ({
      id,
      kind: 'hall',
      bounds: { x, y: 0, width, height: 300 },
      solids: [floor(x, width)],
      doorways: [],
      adjacentRoomIds: [],
    });
    return {
      seed: 7,
      world: { width: 2400, height: 400 },
      spawn: { x: 60, y: 240 },
      rooms: [
        hall('far', 800, 240),
        hall('near', 1180, 240),
        hall('ext', 1600, 480),
      ],
      solids: [],
      extractionPoints: [
        {
          id: 'ex',
          roomId: 'ext',
          x: 1800,
          y: 240,
          entryDirections: ['left'],
          adjacentRoomIds: [],
        },
      ],
      vaultRoomId: 'missing',
      enemySpawns: [],
      containers: [],
      connections: [],
    };
  };

  it('constante de distância mínima é 480 px', () => {
    expect(REINFORCEMENT_MIN_DISTANCE_PX).toBe(480);
  });

  it('escolhe os candidatos válidos mais próximos fora da câmera em vez dos mais distantes', () => {
    const layout = makeReinforcementLayout();
    const context = {
      player: { x: 1800, y: 224 },
      viewport: { x: 1320, y: -76, width: 960, height: 600 },
      visionBlockers: [],
      minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX,
    };

    const first = deriveExtractionReinforcements(
      layout,
      'ex',
      1,
      EXTRACTION_ALARM_CONFIG,
      context,
    );
    const again = deriveExtractionReinforcements(
      layout,
      'ex',
      1,
      EXTRACTION_ALARM_CONFIG,
      context,
    );
    expect(first).toEqual(again);
    expect(first).toHaveLength(EXTRACTION_ALARM_CONFIG.waveSizes[0] ?? 0);
    // Sala 'near' (x 1180..1420): x=1312 é o mais próximo válido (dist ≈ 488 px,
    // fora da câmera x≥1320); x=1264 é o segundo. A sala 'far' e x=1360/1384
    // (dentro da câmera ou <480 px) ficam de fora.
    expect(first.map((spawn) => ({ x: spawn.x, y: spawn.y }))).toEqual([
      { x: 1312, y: 240 },
      { x: 1264, y: 240 },
    ]);
    expect(new Set(first.map((spawn) => spawn.id)).size).toBe(first.length);
  });

  it('aceita `blockers` como alias de `visionBlockers`', () => {
    const layout = makeReinforcementLayout();
    const wall = [{ x: 1450, y: 0, width: 48, height: 300, tile: 'wall' as const }];
    const base = {
      player: { x: 1800, y: 224 },
      viewport: { x: 1320, y: -76, width: 960, height: 600 },
      minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX,
    };
    const withVision = deriveExtractionReinforcements(
      layout,
      'ex',
      1,
      EXTRACTION_ALARM_CONFIG,
      { ...base, visionBlockers: wall },
    );
    const withAlias = deriveExtractionReinforcements(
      layout,
      'ex',
      1,
      EXTRACTION_ALARM_CONFIG,
      { ...base, blockers: wall },
    );
    expect(withVision).toHaveLength(2);
    expect(withAlias).toEqual(withVision);
    expect(withAlias.map((spawn) => spawn.x)).toEqual([1312, 1264]);
  });
});
