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
import { EXTRACTION_ALARM_CONFIG } from '../src/shared/extractionAlarm';
import { extraPatrolsForPhase } from '../src/shared/dangerPhase';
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

  it('mantém as contagens do layout (8–14 inimigos, 5–9 containers)', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      expect(derived.enemySpawns.length, `seed ${seed}`).toBe(
        layout.enemySpawns.length,
      );
      expect(derived.containers.length, `seed ${seed}`).toBe(
        layout.containers.length,
      );
      expect(derived.enemySpawns.length, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(derived.enemySpawns.length, `seed ${seed}`).toBeLessThanOrEqual(14);
      expect(derived.containers.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      expect(derived.containers.length, `seed ${seed}`).toBeLessThanOrEqual(9);
    }
  });

  it('mantém a ordem dos arrays do layout', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      expect(derived.enemySpawns.map((spawn) => spawn.deathSeed)).toEqual(
        layout.enemySpawns.map((spawn) => spawn.deathSeed),
      );
      expect(derived.containers.map((container) => container.id)).toEqual(
        layout.containers.map((container) => container.id),
      );
    }
  });

  it('gera ids únicos no formato enemy-<roomId>-<índice do layout>', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);
      const ids = derived.enemySpawns.map((spawn) => spawn.id);

      expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);
      derived.enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        expect(source).toBeDefined();
        expect(spawn.id).toBe(`enemy-${source?.roomId}-${index}`);
      });
    }
  });

  it('repassa arquétipo, facing, posição e patrulha sem alteração', () => {
    for (const seed of SEEDS) {
      const derived = derivedOf(seed);

      derived.enemySpawns.forEach((spawn, index) => {
        const source: SectorEnemySpawn | undefined = layoutOf(seed).enemySpawns[index];
        expect(source).toBeDefined();
        if (!source) {
          return;
        }

        expect(spawn.archetypeId).toBe(source.archetypeId);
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

      derived.enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        expect(source).toBeDefined();
        if (!source) {
          return;
        }

        const room = roomOf(layout, source.roomId);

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
    }
  });

  it('usa o deathSeed do layout, sem rederivá-lo', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);

      derivedOf(seed).enemySpawns.forEach((spawn, index) => {
        const source = layout.enemySpawns[index];
        expect(source).toBeDefined();
        expect(spawn.deathSeed).toBe(source?.deathSeed);
      });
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
  it('repassa id, título, seed, tabela e âncora dos containers', () => {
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
      });
    }
  });

  it('preserva as âncoras: pés do inimigo e canto superior do container', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      derived.enemySpawns.forEach((spawn, index) => {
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

  it('tem exatamente 1 vault_crate no cofre e 1 caixa rara fora dele', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      const vault = vaultContainerOf(derived);
      const vaultSource = sourceContainerOf(layout, vault.id);
      expect(vaultSource.roomId).toBe(layout.vaultRoomId);
      expect(vault.title).toBe('Cofre Protegido');

      const rares = derived.containers.filter(
        (container) => container.tableId === 'rare_crate',
      );
      expect(rares, `seed ${seed}`).toHaveLength(1);
      const rare = rares[0];
      expect(rare).toBeDefined();
      if (rare) {
        expect(sourceContainerOf(layout, rare.id).roomId).not.toBe(
          layout.vaultRoomId,
        );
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

  it('coloca 2 corporativos + 1 sucateiro no cofre', () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(seed);
      const derived = derivePopulation(layout);

      const archetypes = enemiesInRoom(layout, derived, layout.vaultRoomId)
        .map((spawn) => spawn.archetypeId)
        .sort();

      expect(archetypes, `seed ${seed}`).toEqual([
        'corporate',
        'corporate',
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
