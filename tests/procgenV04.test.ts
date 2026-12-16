/**
 * v0.4 Onda 3 — garantias do procgen integrado: frágeis em ramos opcionais,
 * keycard distante do cofre e porta selando a entrada. Tudo derivado da seed.
 */
import { describe, expect, it } from 'vitest';
import { LOOT_TABLES, rollLootTable } from '../src/shared/loot';
import { mulberry32 } from '../src/shared/procgen/seedMath';
import { buildSector, buildSectorAttempt, VAULT_DOOR_ID } from '../src/shared/procgen/sectorBuilder';
import {
  buildRoomGraph,
  formatViolations,
  isOptionalMainRoom,
  KEYCARD_MIN_GRAPH_DISTANCE,
  mainDistances,
  MAX_FRAGILE_WALLS,
  MIN_FRAGILE_WALLS,
  validateLayout,
} from '../src/shared/procgen/validation';
import { solidTileKind, type SectorLayout, type SectorRoom } from '../src/shared/sector';

const SEEDS = Array.from({ length: 24 }, (_, index) => 1 + index * 37).concat(42);

function roomOf(layout: SectorLayout, id: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === id);
  if (!room) {
    throw new Error(`sala ${id} ausente`);
  }
  return room;
}

function reachableWithout(
  layout: SectorLayout,
  removedRoomIds: ReadonlySet<string>,
): (targetId: string) => boolean {
  const graph = buildRoomGraph(layout);
  const adjacency = new Map<string, string[]>();
  for (const [id, neighbors] of graph.main) {
    if (removedRoomIds.has(id)) {
      continue;
    }
    adjacency.set(
      id,
      neighbors.filter((neighbor) => !removedRoomIds.has(neighbor)),
    );
  }

  const queue = [graph.spawnRoomId];
  const seen = new Set<string>(queue);
  for (let head = 0; head < queue.length; head += 1) {
    const current = queue[head];
    if (!current) {
      continue;
    }
    for (const neighbor of adjacency.get(current) ?? []) {
      if (!seen.has(neighbor)) {
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }
  }

  return (targetId: string) => seen.has(targetId);
}

describe('procgen v0.4 — porta do cofre', () => {
  it('emite exatamente uma porta colada a uma entrada real do cofre', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const door = layout.vaultDoor;
      expect(door, `seed ${seed}`).toBeDefined();
      if (!door) {
        continue;
      }

      expect(door.id, `seed ${seed}`).toBe(VAULT_DOOR_ID);
      expect(door.roomId, `seed ${seed}`).toBe(layout.vaultRoomId);

      const vault = roomOf(layout, layout.vaultRoomId);
      expect(vault.kind, `seed ${seed}`).toBe('vault');
      expect(
        vault.doorways.some(
          (entry) =>
            entry.x === door.x &&
            entry.y === door.y &&
            entry.width === door.width &&
            entry.height === door.height,
        ),
        `seed ${seed}: porta não coincide com entrada do cofre`,
      ).toBe(true);
      expect(door.x >= vault.bounds.x, `seed ${seed}`).toBe(true);
      expect(door.y >= vault.bounds.y, `seed ${seed}`).toBe(true);
      expect(door.x + door.width <= vault.bounds.x + vault.bounds.width, `seed ${seed}`).toBe(true);
      expect(door.y + door.height <= vault.bounds.y + vault.bounds.height, `seed ${seed}`).toBe(true);
      // A porta é um campo dedicado: não entra em `solids`, então a geometria
      // legada e o determinismo das ordens não mudam.
      expect(
        layout.solids.some((solid) => solid.x === door.x && solid.y === door.y),
        `seed ${seed}: porta vazou para solids`,
      ).toBe(false);
    }
  });

  it('a validação rejeita uma porta ausente ou fora da entrada', () => {
    const layout = buildSector(42);
    const without = { ...layout, vaultDoor: undefined };
    expect(validateLayout(without).violations.map((item) => item.code)).toContain('vault-door');

    const moved = structuredClone(layout);
    if (moved.vaultDoor) {
      moved.vaultDoor = { ...moved.vaultDoor, x: moved.vaultDoor.x + 48 };
    }
    expect(validateLayout(moved).violations.map((item) => item.code)).toContain('vault-door');
  });
});

describe('procgen v0.4 — keycard', () => {
  it('garante 1 keycard numa caixa distante do cofre, em ramo alcançável sem granada', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const keycards = layout.containers.filter((item) => item.tableId === 'keycard_crate');
      expect(keycards.length, `seed ${seed}`).toBe(1);
      const container = keycards[0];
      if (!container) {
        continue;
      }

      expect(container.roomId, `seed ${seed}`).not.toBe(layout.vaultRoomId);
      expect(
        roomOf(layout, container.roomId).kind === 'spawn',
        `seed ${seed}: keycard na sala de spawn`,
      ).toBe(false);

      const graph = buildRoomGraph(layout);
      const distance = mainDistances(graph, layout.vaultRoomId).get(container.roomId) ?? -1;
      expect(distance, `seed ${seed}`).toBeGreaterThanOrEqual(KEYCARD_MIN_GRAPH_DISTANCE);

      const fragiles = new Set(
        layout.solids
          .filter((solid) => solidTileKind(solid) === 'fragile')
          .map((solid) => roomOf(layout, roomIdOfSolid(layout, solid)).id),
      );
      const reachable = reachableWithout(layout, fragiles);
      for (const point of layout.extractionPoints) {
        expect(reachable(point.roomId), `seed ${seed}: extração ${point.roomId}`).toBe(true);
      }
      expect(reachable(container.roomId), `seed ${seed}: keycard inalcançável`).toBe(true);

      const rolls = rollLootTable(LOOT_TABLES.keycard_crate, mulberry32(seed));
      expect(rolls, `seed ${seed}`).toEqual([{ defId: 'item_keycard', quantity: 1 }]);
    }
  });
});

function roomIdOfSolid(layout: SectorLayout, solid: SectorLayout['solids'][number]): string {
  const room = layout.rooms.find((candidate) =>
    candidate.solids.some(
      (entry) =>
        solidTileKind(entry) === 'fragile' &&
        entry.x === solid.x &&
        entry.y === solid.y &&
        entry.width === solid.width &&
        entry.height === solid.height,
    ),
  );
  if (!room) {
    throw new Error(`sala da parede frágil ${solid.x},${solid.y} ausente`);
  }
  return room.id;
}

describe('procgen v0.4 — paredes frágeis', () => {
  it('coloca 2–4 barricadas apenas em ramos opcionais', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const fragiles = layout.solids.filter((solid) => solidTileKind(solid) === 'fragile');
      expect(fragiles.length, `seed ${seed}`).toBeGreaterThanOrEqual(MIN_FRAGILE_WALLS);
      expect(fragiles.length, `seed ${seed}`).toBeLessThanOrEqual(MAX_FRAGILE_WALLS);

      const graph = buildRoomGraph(layout);
      for (const solid of fragiles) {
        const room = roomOf(layout, roomIdOfSolid(layout, solid));
        expect(['spawn', 'vault', 'extraction'], `seed ${seed}: ${room.kind}`).not.toContain(room.kind);
        expect(isOptionalMainRoom(layout, graph, room.id), `seed ${seed}: ${room.id}`).toBe(true);
        expect(
          room.doorways.some(
            (entry) =>
              entry.x === solid.x &&
              entry.y === solid.y &&
              entry.width === solid.width &&
              entry.height === solid.height,
          ),
          `seed ${seed}: barricada fora de uma entrada`,
        ).toBe(true);
      }

      const keycard = layout.containers.find((item) => item.tableId === 'keycard_crate');
      if (keycard) {
        expect(fragiles.some((solid) => roomIdOfSolid(layout, solid) === keycard.roomId)).toBe(false);
      }
    }
  });

  it('mantém o setor válido com frágeis, keycard e porta', () => {
    for (const seed of SEEDS) {
      const result = validateLayout(buildSector(seed));
      expect(result.valid, `seed ${seed}: ${formatViolations(result)}`).toBe(true);
      expect(result.violations, `seed ${seed}`).toEqual([]);
    }
  });
});

describe('procgen v0.4 — determinismo das garantias', () => {
  it('?seed=42 ×2 é idêntico, incluindo frágeis, keycard e porta', () => {
    const first = buildSector(42);
    const second = buildSector(42);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(second.vaultDoor).toEqual(first.vaultDoor);
    expect(second.containers.map((item) => [item.id, item.tableId])).toEqual(
      first.containers.map((item) => [item.id, item.tableId]),
    );
    expect(second.solids.map((solid) => [solid.x, solid.y, solidTileKind(solid)])).toEqual(
      first.solids.map((solid) => [solid.x, solid.y, solidTileKind(solid)]),
    );
  });

  it('buildSectorAttempt também emite a porta do cofre', () => {
    const layout = buildSectorAttempt(42);
    expect(layout.vaultDoor?.roomId).toBe(layout.vaultRoomId);
    expect(JSON.stringify(buildSectorAttempt(42))).toBe(JSON.stringify(layout));
  });

  it('marca os containers da sala do cofre e mantém ids determinísticos por seed (Item #7/BUG #8)', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const vaultContainers = layout.containers.filter(
        (container) => container.roomId === layout.vaultRoomId,
      );
      expect(vaultContainers.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      for (const container of vaultContainers) {
        expect(container.isVaultRoom, `seed ${seed}/${container.id}`).toBe(true);
      }
      for (const container of layout.containers) {
        if (container.roomId !== layout.vaultRoomId) {
          expect(container.isVaultRoom, `seed ${seed}/${container.id}`).not.toBe(true);
        }
      }

      const again = buildSector(seed);
      expect(again.containers.map((container) => container.id)).toEqual(
        layout.containers.map((container) => container.id),
      );
      for (const container of layout.containers) {
        expect(container.id, `seed ${seed}`).toMatch(
          /^container-.+-\d+-[0-9a-z]+$/,
        );
      }
    }
  });
});
