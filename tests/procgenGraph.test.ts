import { describe, expect, it } from 'vitest';
import {
  buildSectorGraph,
  GRAPH_SHAPES,
  MAX_ENEMIES,
  MAX_CONTAINERS,
  MIN_ENEMIES,
  MIN_CONTAINERS,
  VAULT_GUARANTEED_ITEM,
  graphAdjacency,
  graphDistanceBetween,
  graphDistances,
  nodeById,
  totalPlannedContainers,
  totalPlannedEnemies,
  type SectorGraph,
  type SectorGraphNode,
} from '../src/shared/procgen/graphBuilder';
import { getRoomTemplate } from '../src/shared/procgen/roomTemplates';
import { RAID_CONFIG } from '../src/shared/raid';

/** Seeds usadas nas varreduras; cobrem 8–12 salas e os dois ramos. */
const SEEDS = Array.from({ length: 32 }, (_, index) => 1 + index * 37);

function nodeOf(graph: SectorGraph, id: string): SectorGraphNode {
  const node = nodeById(graph, id);
  expect(node, `nó ${id}`).toBeDefined();
  if (!node) {
    throw new Error(`nó ${id} ausente`);
  }
  return node;
}

function extractionNodes(graph: SectorGraph): SectorGraphNode[] {
  return graph.extractionRoomIds.map((id) => nodeOf(graph, id));
}

describe('buildSectorGraph — topologia', () => {
  it('gera entre 8 e 12 salas para 32 seeds', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      expect(graph.nodes.length, `seed ${seed}`).toBeGreaterThanOrEqual(RAID_CONFIG.minRooms);
      expect(graph.nodes.length, `seed ${seed}`).toBeLessThanOrEqual(RAID_CONFIG.maxRooms);
    }
  });

  it('tem exatamente 1 spawn, 2 extrações e 1 cofre', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const kinds = graph.nodes.map((node) => node.kind);

      expect(kinds.filter((kind) => kind === 'spawn').length, `seed ${seed}`).toBe(1);
      expect(kinds.filter((kind) => kind === 'extraction').length, `seed ${seed}`).toBe(2);
      expect(kinds.filter((kind) => kind === 'vault').length, `seed ${seed}`).toBe(1);
      expect(nodeOf(graph, graph.rootId).kind, `seed ${seed}`).toBe('spawn');
      expect(nodeOf(graph, graph.vaultRoomId).kind, `seed ${seed}`).toBe('vault');
    }
  });

  it('coloca as duas extrações a distância de grafo >= 3 do spawn', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const distances = graphDistances(graph, graph.rootId);

      for (const extraction of extractionNodes(graph)) {
        const distance = distances.get(extraction.id) ?? -1;
        expect(distance, `seed ${seed} / ${extraction.id}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('coloca as extrações a distância >= 3 entre si', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const [first, second] = graph.extractionRoomIds;
      expect(graphDistanceBetween(graph, first, second), `seed ${seed}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('mantém o cofre em ramo opcional: removê-lo não desconecta extrações', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const adjacency = graphAdjacency(graph);
      const vault = nodeOf(graph, graph.vaultRoomId);

      // Cofre é folha: grau 1.
      expect(adjacency.get(vault.id)?.length, `seed ${seed}`).toBe(1);

      // BFS sem o cofre.
      const blocked = new Set([vault.id]);
      const queue = [graph.rootId];
      const seen = new Set(queue);
      let head = 0;
      while (head < queue.length) {
        const current = queue[head];
        head += 1;
        if (!current) {
          continue;
        }
        for (const neighbor of adjacency.get(current) ?? []) {
          if (!blocked.has(neighbor) && !seen.has(neighbor)) {
            seen.add(neighbor);
            queue.push(neighbor);
          }
        }
      }

      for (const extraction of graph.extractionRoomIds) {
        expect(seen.has(extraction), `seed ${seed} / ${extraction}`).toBe(true);
      }
    }
  });

  it('hospeda o cofre numa sala de passagem com porta elevada', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const vault = nodeOf(graph, graph.vaultRoomId);
      expect(vault.parentId).not.toBeNull();
      const host = nodeOf(graph, vault.parentId ?? '');
      expect(host.hostOf, `seed ${seed}`).toBe(vault.id);
      expect(['hall', 'walkway']).toContain(host.kind);
      expect(host.depth).toBeGreaterThanOrEqual(1);
    }
  });

  it('usa as formas fixas de grafo para 8–12 salas', () => {
    for (const count of [8, 9, 10, 11, 12]) {
      const shape = GRAPH_SHAPES[count];
      expect(shape, `forma ${count}`).toBeDefined();
      if (!shape) {
        continue;
      }
      const total = 1 + shape.chainA + shape.chainB + shape.extras;
      expect(total, `forma ${count}`).toBe(count);
      expect(shape.chainA).toBeGreaterThanOrEqual(3);
      expect(shape.chainB).toBeGreaterThanOrEqual(3);
      expect(shape.extras).toBeGreaterThanOrEqual(1);
    }
  });

  it('marca as arestas do cofre como porta elevada', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const vaultEdges = graph.edges.filter((edge) => edge.to === graph.vaultRoomId);
      expect(vaultEdges.length, `seed ${seed}`).toBe(1);
      expect(vaultEdges[0]?.upper, `seed ${seed}`).toBe(true);
    }
  });
});

describe('buildSectorGraph — tipos de sala', () => {
  it('liga template e tipo de sala de forma coerente', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      for (const node of graph.nodes) {
        switch (node.kind) {
          case 'spawn':
            expect(node.templateId).toBe('spawn_room');
            break;
          case 'extraction':
            expect([
              'extraction_chamber',
              'extraction_open',
              'extraction_well',
              'extraction_sublevel',
            ]).toContain(node.templateId);
            break;
          case 'vault':
            expect(node.templateId).toBe('vault_room');
            break;
          case 'corridor':
            expect(['corridor_h', 'corridor_v', 'corridor_broken', 'corridor_pillars']).toContain(
              node.templateId,
            );
            break;
          case 'hall':
            expect([
              'hall_tall',
              'shop_room',
              'atrium_stacked',
              'atrium_grand',
              'ambush_l',
              'ambush_u',
              'gallery_split',
              'hall_columns',
            ]).toContain(node.templateId);
            break;
          case 'walkway':
            expect([
              'walkway_split',
              'mezzanine_hatch',
              'bridge_hazard',
              'niche_vaults',
            ]).toContain(node.templateId);
            break;
          case 'shaft':
            expect(['shaft_deep', 'shaft_multi']).toContain(node.templateId);
            break;
          default:
            throw new Error(`kind inesperado ${node.kind}`);
        }
      }
    }
  });

  it('distribui o resto entre corredor/salão/passarela/poço', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const interior = graph.nodes.filter(
        (node) => node.role !== 'spawn' && node.role !== 'extraction' && node.role !== 'vault',
      );
      for (const node of interior) {
        expect(['corridor', 'hall', 'walkway', 'shaft'], `seed ${seed} / ${node.id}`).toContain(
          node.kind,
        );
      }
      // Toda folha opcional não cofre também é um tipo permitido.
      for (const node of graph.nodes.filter((candidate) => candidate.role === 'optional')) {
        expect(['corridor', 'hall', 'walkway', 'shaft'], `seed ${seed} / ${node.id}`).toContain(
          node.kind,
        );
      }
    }
  });

  it('nunca repete ids de sala', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const ids = graph.nodes.map((node) => node.id);
      expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);
    }
  });
});

describe('buildSectorGraph — densidades (plano §5.6)', () => {
  it('produz 8–14 inimigos e 5–9 containers em 32 seeds', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const enemies = totalPlannedEnemies(graph);
      const containers = totalPlannedContainers(graph);

      expect(enemies, `inimigos seed ${seed}`).toBeGreaterThanOrEqual(MIN_ENEMIES);
      expect(enemies, `inimigos seed ${seed}`).toBeLessThanOrEqual(MAX_ENEMIES);
      expect(containers, `containers seed ${seed}`).toBeGreaterThanOrEqual(MIN_CONTAINERS);
      expect(containers, `containers seed ${seed}`).toBeLessThanOrEqual(MAX_CONTAINERS);
    }
  });

  it('respeita as faixas por tipo de sala', () => {
    const bounds: Record<string, { min: number; max: number }> = {
      spawn: { min: 0, max: 0 },
      corridor: { min: 0, max: 1 },
      hall: { min: 2, max: 3 },
      shaft: { min: 0, max: 1 },
      walkway: { min: 1, max: 2 },
      extraction: { min: 1, max: 1 },
      vault: { min: 3, max: 3 },
    };

    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      for (const plan of graph.population) {
        const node = nodeOf(graph, plan.roomId);
        const range = bounds[node.kind];
        expect(range, node.kind).toBeDefined();
        if (!range) {
          continue;
        }
        expect(plan.enemies.length, `seed ${seed} / ${node.id}`).toBeGreaterThanOrEqual(range.min);
        expect(plan.enemies.length, `seed ${seed} / ${node.id}`).toBeLessThanOrEqual(range.max);
      }
    }
  });

  it('nunca coloca inimigo no spawn', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const spawnPlan = graph.population.find((plan) => plan.roomId === graph.rootId);
      expect(spawnPlan?.enemies.length, `seed ${seed}`).toBe(0);
    }
  });

  it('guarda o cofre com 2 corporativos + 1 sucateiro', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const plan = graph.population.find((entry) => entry.roomId === graph.vaultRoomId);
      expect(plan).toBeDefined();
      if (!plan) {
        continue;
      }

      const corporate = plan.enemies.filter((enemy) => enemy.archetypeId === 'corporate').length;
      const scavenger = plan.enemies.filter((enemy) => enemy.archetypeId === 'scavenger').length;
      expect(corporate, `seed ${seed}`).toBe(2);
      expect(scavenger, `seed ${seed}`).toBe(1);
    }
  });

  it('põe 1 guarda corporativo em cada câmara de extração', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      for (const roomId of graph.extractionRoomIds) {
        const plan = graph.population.find((entry) => entry.roomId === roomId);
        expect(plan?.enemies.length, `seed ${seed} / ${roomId}`).toBe(1);
        expect(plan?.enemies[0]?.archetypeId).toBe('corporate');
      }
    }
  });

  it('usa só sucateiros nos corredores', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      for (const plan of graph.population) {
        const node = nodeOf(graph, plan.roomId);
        if (node.kind !== 'corridor') {
          continue;
        }
        for (const enemy of plan.enemies) {
          expect(enemy.archetypeId, `seed ${seed} / ${node.id}`).toBe('scavenger');
        }
      }
    }
  });
});

describe('buildSectorGraph — containers', () => {
  it('tem 1 vault_crate no cofre com eletrônicos garantidos', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const plan = graph.population.find((entry) => entry.roomId === graph.vaultRoomId);
      const vaultCrates = plan?.containers.filter((container) => container.tableId === 'vault_crate');

      expect(vaultCrates?.length, `seed ${seed}`).toBe(1);
      expect(vaultCrates?.[0]?.guaranteed, `seed ${seed}`).toBe(VAULT_GUARANTEED_ITEM);
    }
  });

  it('substitui a caixa rara por caixotes temáticos coerentes', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      expect(
        graph.population.some((plan) =>
          plan.containers.some((container) => container.tableId === 'rare_crate'),
        ),
        `seed ${seed}`,
      ).toBe(false);

      for (const plan of graph.population) {
        for (const container of plan.containers) {
          if (container.tableId === 'vault_crate') {
            expect(container.profileId, `seed ${seed}`).toBeUndefined();
            continue;
          }
          expect(container.profileId, `seed ${seed} / ${plan.roomId}`).toBeDefined();
          expect(container.title, `seed ${seed} / ${plan.roomId}`).toMatch(/\S/);
          expect(container.textureKey, `seed ${seed} / ${plan.roomId}`).toMatch(/^prop_crate/);
        }
      }
    }
  });

  it('mantém o cofre com vault_crate + 1 caixote temático de apoio (nunca common)', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const vaultPlan = graph.population.find((plan) => plan.roomId === graph.vaultRoomId);
      expect(vaultPlan, `seed ${seed}`).toBeDefined();
      if (!vaultPlan) {
        continue;
      }
      const themed = vaultPlan.containers.filter(
        (container) => container.tableId !== 'vault_crate',
      );
      expect(themed, `seed ${seed}`).toHaveLength(1);
      expect(themed[0]?.profileId, `seed ${seed}`).not.toBe('common');
      expect(['military', 'medical', 'tech'], `seed ${seed}`).toContain(
        themed[0]?.profileId,
      );
    }
  });

  it('respeita a capacidade de slots temáticos do template fora do cofre', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      for (const plan of graph.population) {
        const node = nodeOf(graph, plan.roomId);
        if (node.kind === 'vault' || node.kind === 'spawn') {
          if (node.kind === 'spawn') {
            expect(plan.containers, `seed ${seed}`).toHaveLength(0);
          }
          continue;
        }
        const template = getRoomTemplate(node.templateId);
        expect(plan.containers.length, `seed ${seed} / ${node.id}`).toBeLessThanOrEqual(
          template.commonCrates.max,
        );
      }
    }
  });

  it('não coloca container no spawn', () => {
    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed);
      const spawnPlan = graph.population.find((plan) => plan.roomId === graph.rootId);
      expect(spawnPlan?.containers.length, `seed ${seed}`).toBe(0);
    }
  });
});

describe('buildSectorGraph — determinismo', () => {
  it('mesma seed ⇒ mesmo grafo (deep-equal)', () => {
    for (const seed of SEEDS) {
      const first = buildSectorGraph(seed);
      const second = buildSectorGraph(seed);
      expect(second, `seed ${seed}`).toEqual(first);
      expect(JSON.stringify(second), `seed ${seed}`).toBe(JSON.stringify(first));
    }
  });

  it('seeds diferentes produzem grafos diferentes', () => {
    const signatures = new Set(SEEDS.map((seed) => JSON.stringify(buildSectorGraph(seed))));
    expect(signatures.size).toBe(SEEDS.length);
  });

  it('mantém ordem estável de nós e arestas', () => {
    const graph = buildSectorGraph(777);
    const again = buildSectorGraph(777);
    expect(again.nodes.map((node) => node.id)).toEqual(graph.nodes.map((node) => node.id));
    expect(again.edges.map((edge) => edge.id)).toEqual(graph.edges.map((edge) => edge.id));
    expect(again.population.map((plan) => plan.roomId)).toEqual(
      graph.population.map((plan) => plan.roomId),
    );
  });

  it('expõe consultas utilitárias estáveis (nodeById)', () => {
    const graph = buildSectorGraph(5);
    expect(nodeById(graph, graph.rootId)?.kind).toBe('spawn');
    expect(nodeById(graph, graph.vaultRoomId)?.kind).toBe('vault');
    expect(nodeById(graph, 'main-inexistente')).toBeUndefined();
  });
});
