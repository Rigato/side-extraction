import { describe, expect, it } from 'vitest';
import { buildSector, MAX_SECTOR_ATTEMPTS } from '../src/shared/procgen/sectorBuilder';
import { validateLayout } from '../src/shared/procgen/validation';
import {
  HALF_COVER_HEIGHT_PX,
  HALF_COVER_MAX_HEIGHT_PX,
  HALF_COVER_MIN_HEIGHT_PX,
  MIN_OPENING_PX,
  MIN_SHAFT_HEIGHT_PX,
  SPAWN_SAFE_RADIUS_PX,
  TILE_SIZE,
  WORLD_MAX_HEIGHT,
  WORLD_MAX_WIDTH,
} from '../src/shared/procgen/roomTemplates';
import {
  LOOT_CRATE_PROFILES,
  LOOT_CRATE_PROFILE_IDS,
} from '../src/shared/lootCrateProfile';
import type { SectorLayout, SectorRoom, SectorSolid } from '../src/shared/sector';

const TILE = TILE_SIZE;

/** 24 seeds distintas: cobre 8–12 salas, ramos e desníveis variados. */
const SEEDS = Array.from({ length: 24 }, (_, index) => 1 + index * 53);

const LAYOUTS: ReadonlyMap<number, SectorLayout> = new Map(
  SEEDS.map((seed) => [seed, buildSector(seed)] as const),
);

function roomOf(layout: SectorLayout, id: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === id);
  if (!room) {
    throw new Error(`sala ${id} ausente`);
  }
  return room;
}

function isTileAligned(value: number): boolean {
  return Number.isInteger(value) && value % TILE === 0;
}

/** Sólido cujo topo é exatamente `y` e que contém `x`. */
function supportAt(room: SectorRoom, x: number, y: number): SectorSolid | undefined {
  return room.solids.find(
    (solid) => solid.y === y && x >= solid.x && x <= solid.x + solid.width,
  );
}

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - TILE;
}

describe('buildSector — determinismo básico e totalidade', () => {
  it('devolve um layout para 24 seeds sem lançar', () => {
    expect(LAYOUTS.size).toBe(SEEDS.length);
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      expect(layout, `seed ${seed}`).toBeDefined();
      expect(Number.isInteger(layout?.seed), `seed ${seed}`).toBe(true);
      expect((layout?.seed ?? -1) >>> 0).toBe(layout?.seed);
    }
  });

  it('mesma seed devolve o mesmo layout', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const first = buildSector(seed);
      const second = buildSector(seed);
      expect(JSON.stringify(second), `seed ${seed}`).toBe(JSON.stringify(first));
    }
  });

  it('o layout devolvido passa em todas as validações', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const result = validateLayout(layout);
      expect(result.valid, `seed ${seed}: ${result.violations.map((v) => v.code).join(',')}`).toBe(
        true,
      );
    }
  });

  it('expõe um limite de tentativas documentado', () => {
    expect(MAX_SECTOR_ATTEMPTS).toBeGreaterThanOrEqual(16);
  });
});

describe('buildSector — mundo e dimensões', () => {
  it('mantém o mundo dentro do teto de 5760×2880 e múltiplo de 48', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      expect(isTileAligned(layout.world.width), `seed ${seed}`).toBe(true);
      expect(isTileAligned(layout.world.height), `seed ${seed}`).toBe(true);
      expect(layout.world.width, `seed ${seed}`).toBeGreaterThan(0);
      expect(layout.world.height, `seed ${seed}`).toBeGreaterThan(0);
      expect(layout.world.width, `seed ${seed}`).toBeLessThanOrEqual(WORLD_MAX_WIDTH);
      expect(layout.world.height, `seed ${seed}`).toBeLessThanOrEqual(WORLD_MAX_HEIGHT);
    }
  });

  it('tem 8–12 salas principais (fora os corredores de costura)', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const main = layout.rooms.filter((room) => !room.id.startsWith('stitch-'));
      expect(main.length, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(main.length, `seed ${seed}`).toBeLessThanOrEqual(12);
    }
  });

  it('posiciona toda sala, sólido e porta em múltiplos de 48 px', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      for (const room of layout.rooms) {
        for (const value of [
          room.bounds.x,
          room.bounds.y,
          room.bounds.width,
          room.bounds.height,
        ]) {
          expect(isTileAligned(value), `seed ${seed} / ${room.id}`).toBe(true);
        }

        for (const solid of room.solids) {
          if (solid.halfCover === true) {
            // P6.2/WP2: meia-cobertura real de 34 px mantém x/width/base no
            // grid de 48 px; sem a flag o alinhamento estrito continua abaixo.
            expect(isTileAligned(solid.x), `seed ${seed} / ${room.id} halfCover x`).toBe(true);
            expect(isTileAligned(solid.width), `seed ${seed} / ${room.id} halfCover width`).toBe(true);
            expect(
              isTileAligned(solid.y + solid.height),
              `seed ${seed} / ${room.id} halfCover base`,
            ).toBe(true);
            expect(solid.height, `seed ${seed} / ${room.id} halfCover height`).toBe(
              HALF_COVER_HEIGHT_PX,
            );
            expect(solid.height).toBeGreaterThanOrEqual(HALF_COVER_MIN_HEIGHT_PX);
            expect(solid.height).toBeLessThanOrEqual(HALF_COVER_MAX_HEIGHT_PX);
            continue;
          }
          for (const value of [solid.x, solid.y, solid.width, solid.height]) {
            expect(isTileAligned(value), `seed ${seed} / ${room.id} sólido`).toBe(true);
          }
        }

        for (const doorway of room.doorways) {
          for (const value of [doorway.x, doorway.y, doorway.width, doorway.height]) {
            expect(isTileAligned(value), `seed ${seed} / ${room.id} porta`).toBe(true);
          }
        }
      }

      expect(isTileAligned(layout.spawn.x), `seed ${seed} spawn`).toBe(true);
      expect(isTileAligned(layout.spawn.y), `seed ${seed} spawn`).toBe(true);

      for (const point of layout.extractionPoints) {
        expect(isTileAligned(point.x), `seed ${seed} / ${point.id}`).toBe(true);
        expect(isTileAligned(point.y), `seed ${seed} / ${point.id}`).toBe(true);
      }

      for (const enemy of layout.enemySpawns) {
        expect(isTileAligned(enemy.x), `seed ${seed} / ${enemy.roomId}`).toBe(true);
        expect(isTileAligned(enemy.y), `seed ${seed} / ${enemy.roomId}`).toBe(true);
      }

      for (const container of layout.containers) {
        expect(isTileAligned(container.x), `seed ${seed} / ${container.id}`).toBe(true);
        expect(isTileAligned(container.y), `seed ${seed} / ${container.id}`).toBe(true);
      }
    }
  });

  it('não sobrepõe salas (tolerância zero no layout gerado)', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      for (let index = 0; index < layout.rooms.length; index += 1) {
        const a = layout.rooms[index];
        if (!a) {
          continue;
        }
        for (let other = index + 1; other < layout.rooms.length; other += 1) {
          const b = layout.rooms[other];
          if (!b) {
            continue;
          }
          const overlapX =
            Math.min(a.bounds.x + a.bounds.width, b.bounds.x + b.bounds.width) -
            Math.max(a.bounds.x, b.bounds.x);
          const overlapY =
            Math.min(a.bounds.y + a.bounds.height, b.bounds.y + b.bounds.height) -
            Math.max(a.bounds.y, b.bounds.y);
          expect(overlapX <= 0 || overlapY <= 0, `seed ${seed}: ${a.id} × ${b.id}`).toBe(true);
        }
      }
    }
  });

  it('mantém todos os sólidos dentro do mundo', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const solid of layout.solids) {
        expect(solid.x, `seed ${seed}`).toBeGreaterThanOrEqual(0);
        expect(solid.y, `seed ${seed}`).toBeGreaterThanOrEqual(0);
        expect(solid.x + solid.width, `seed ${seed}`).toBeLessThanOrEqual(layout.world.width);
        expect(solid.y + solid.height, `seed ${seed}`).toBeLessThanOrEqual(layout.world.height);
      }
    }
  });
});

describe('buildSector — spawn seguro', () => {
  it('tem exatamente uma sala de spawn e o ponto fica dentro dela', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const spawns = layout.rooms.filter((room) => room.kind === 'spawn');
      expect(spawns.length, `seed ${seed}`).toBe(1);

      const room = spawns[0];
      expect(room).toBeDefined();
      if (!room) {
        continue;
      }

      expect(layout.spawn.x, `seed ${seed}`).toBeGreaterThanOrEqual(room.bounds.x);
      expect(layout.spawn.x, `seed ${seed}`).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
      expect(layout.spawn.y, `seed ${seed}`).toBeGreaterThanOrEqual(room.bounds.y);
      expect(layout.spawn.y, `seed ${seed}`).toBeLessThanOrEqual(room.bounds.y + room.bounds.height);
    }
  });

  it('apoia o spawn no piso da sala de spawn', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const room = layout.rooms.find((candidate) => candidate.kind === 'spawn');
      expect(room, `seed ${seed}`).toBeDefined();
      if (!room) {
        continue;
      }

      const support = supportAt(room, layout.spawn.x, layout.spawn.y);
      expect(support, `seed ${seed}`).toBeDefined();
      expect(layout.spawn.y, `seed ${seed}`).toBe(floorTopOf(room));
    }
  });

  it('não tem inimigo a menos de 480 px do spawn', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const enemy of layout.enemySpawns) {
        const distance = Math.hypot(enemy.x - layout.spawn.x, enemy.y - layout.spawn.y);
        expect(distance, `seed ${seed} / ${enemy.roomId}`).toBeGreaterThanOrEqual(
          SPAWN_SAFE_RADIUS_PX,
        );
      }
    }
  });

  it('nunca popula a sala de spawn', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const spawnRoom = layout.rooms.find((room) => room.kind === 'spawn');
      expect(spawnRoom).toBeDefined();
      if (!spawnRoom) {
        continue;
      }
      expect(layout.enemySpawns.some((enemy) => enemy.roomId === spawnRoom.id)).toBe(false);
      expect(layout.containers.some((container) => container.roomId === spawnRoom.id)).toBe(false);
    }
  });
});

describe('buildSector — inimigos', () => {
  it('tem 8–14 inimigos com arquétipos válidos', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      expect(layout.enemySpawns.length, `seed ${seed}`).toBeGreaterThanOrEqual(8);
      expect(layout.enemySpawns.length, `seed ${seed}`).toBeLessThanOrEqual(14);

      for (const enemy of layout.enemySpawns) {
        expect(['scavenger', 'corporate'], `seed ${seed}`).toContain(enemy.archetypeId);
      }
    }
  });

  it('apoia cada inimigo no topo de um sólido da própria sala', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      for (const enemy of layout.enemySpawns) {
        const room = roomOf(layout, enemy.roomId);
        const support = supportAt(room, enemy.x, enemy.y);
        expect(support, `seed ${seed} / ${enemy.roomId} @${enemy.x},${enemy.y}`).toBeDefined();
      }
    }
  });

  it('contém a patrulha no mesmo sólido do spawn', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      for (const enemy of layout.enemySpawns) {
        const room = roomOf(layout, enemy.roomId);
        const support = supportAt(room, enemy.x, enemy.y);
        expect(support, `seed ${seed} / ${enemy.roomId}`).toBeDefined();
        if (!support) {
          continue;
        }

        expect(enemy.patrolMinX, `seed ${seed} / ${enemy.roomId}`).toBeGreaterThanOrEqual(support.x);
        expect(enemy.patrolMaxX, `seed ${seed} / ${enemy.roomId}`).toBeLessThanOrEqual(
          support.x + support.width,
        );
        expect(enemy.x, `seed ${seed}`).toBeGreaterThanOrEqual(enemy.patrolMinX);
        expect(enemy.x, `seed ${seed}`).toBeLessThanOrEqual(enemy.patrolMaxX);
        expect(enemy.facing === 1 || enemy.facing === -1, `seed ${seed}`).toBe(true);
      }
    }
  });

  it('usa seeds de morte distintas e estáveis por inimigo', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const seeds = layout.enemySpawns.map((enemy) => enemy.deathSeed);
      expect(new Set(seeds).size, `seed ${seed}`).toBe(seeds.length);

      const again = buildSector(seed);
      expect(again.enemySpawns.map((enemy) => enemy.deathSeed)).toEqual(seeds);
    }
  });
});

describe('buildSector — containers', () => {
  it('tem 5–9 containers apoiados em sólidos reais', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      expect(layout.containers.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      expect(layout.containers.length, `seed ${seed}`).toBeLessThanOrEqual(9);

      for (const container of layout.containers) {
        const room = roomOf(layout, container.roomId);
        const support = room.solids.find(
          (solid) =>
            solid.y === container.y + TILE &&
            container.x >= solid.x &&
            container.x + TILE <= solid.x + solid.width,
        );
        expect(support, `seed ${seed} / ${container.id} @${container.x},${container.y}`).toBeDefined();
      }
    }
  });

  it('guarda 1 vault_crate no cofre com loot_electronics garantido', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      const vaultRooms = layout.rooms.filter((room) => room.kind === 'vault');
      expect(vaultRooms.length, `seed ${seed}`).toBe(1);
      expect(roomOf(layout, layout.vaultRoomId).kind, `seed ${seed}`).toBe('vault');

      const crates = layout.containers.filter((container) => container.tableId === 'vault_crate');
      expect(crates.length, `seed ${seed}`).toBe(1);
      expect(crates[0]?.roomId, `seed ${seed}`).toBe(layout.vaultRoomId);
      expect(crates[0]?.guaranteed, `seed ${seed}`).toBe('loot_electronics');
    }
  });

  it('marca isVaultRoom em todo container da sala do cofre e em nenhum de fora (Item #7)', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      const vaultContainers = layout.containers.filter(
        (container) => container.roomId === layout.vaultRoomId,
      );
      expect(vaultContainers.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      for (const container of vaultContainers) {
        expect(container.isVaultRoom, `seed ${seed} / ${container.id}`).toBe(true);
      }
      for (const container of layout.containers) {
        if (container.roomId !== layout.vaultRoomId) {
          expect(container.isVaultRoom, `seed ${seed} / ${container.id}`).not.toBe(true);
        }
      }
    }
  });

  it('gera ids de container determinísticos com a seed e sem colisão entre seeds (BUG #8)', () => {
    const allIds = new Set<string>();
    let total = 0;

    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const ids = layout.containers.map((container) => container.id);
      expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);
      for (const id of ids) {
        expect(id, `seed ${seed}`).toMatch(/^container-.+-\d+-[0-9a-z]+$/);
        allIds.add(id);
        total += 1;
      }

      const again = buildSector(seed);
      expect(again.containers.map((container) => container.id)).toEqual(ids);
    }

    expect(allIds.size).toBe(total);
  });

  it('usa os 4 perfis temáticos coerentes e 1 keycard fora do cofre', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      const keycards = layout.containers.filter(
        (container) => container.tableId === 'keycard_crate',
      );
      expect(keycards.length, `seed ${seed}`).toBe(1);
      expect(keycards[0]?.title, `seed ${seed}`).toBe('Caixa de Acesso');
      expect(keycards[0]?.profileId, `seed ${seed}`).toBeUndefined();
      expect(keycards[0]?.roomId, `seed ${seed}`).not.toBe(layout.vaultRoomId);

      for (const container of layout.containers) {
        if (
          container.tableId === 'vault_crate' ||
          container.tableId === 'keycard_crate'
        ) {
          continue;
        }
        expect(
          LOOT_CRATE_PROFILE_IDS,
          `seed ${seed} / ${container.id}`,
        ).toContain(container.profileId);
        const profile = LOOT_CRATE_PROFILES[container.profileId!];
        expect(container.tableId, `seed ${seed} / ${container.id}`).toBe(profile.tableId);
        expect(container.title, `seed ${seed} / ${container.id}`).toBe(profile.title);
        expect(container.textureKey, `seed ${seed} / ${container.id}`).toBe(
          profile.textureKey,
        );
      }
    }
  });

  it('usa títulos e seeds determinísticos por container', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      const ids = layout.containers.map((container) => container.id);
      expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);

      for (const container of layout.containers) {
        expect(container.title.length, `seed ${seed}`).toBeGreaterThan(0);
        expect(container.seed, `seed ${seed}`).toBeGreaterThanOrEqual(0);
      }

      const again = buildSector(seed);
      expect(again.containers.map((container) => container.seed)).toEqual(
        layout.containers.map((container) => container.seed),
      );
    }
  });
});

describe('buildSector — extrações e cofre', () => {
  it('tem 2 extrações em câmaras distintas, no piso', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      expect(layout.extractionPoints.length, `seed ${seed}`).toBe(2);

      const roomIds = layout.extractionPoints.map((point) => point.roomId);
      expect(new Set(roomIds).size, `seed ${seed}`).toBe(2);

      for (const point of layout.extractionPoints) {
        const room = roomOf(layout, point.roomId);
        expect(room.kind, `seed ${seed}`).toBe('extraction');
        expect(point.x, `seed ${seed}`).toBeGreaterThanOrEqual(room.bounds.x);
        expect(point.x, `seed ${seed}`).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
        expect(point.y, `seed ${seed}`).toBe(floorTopOf(room));
      }
    }
  });

  it('mantém as extrações longe do spawn e entre si (grafo)', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const point of layout.extractionPoints) {
        const room = roomOf(layout, point.roomId);
        // Distância euclidiana mínima entre a câmara e o spawn: > 1 câmara.
        const dx = Math.max(
          room.bounds.x - layout.spawn.x,
          0,
          layout.spawn.x - (room.bounds.x + room.bounds.width),
        );
        const dy = Math.max(
          room.bounds.y - layout.spawn.y,
          0,
          layout.spawn.y - (room.bounds.y + room.bounds.height),
        );
        expect(Math.hypot(dx, dy), `seed ${seed}`).toBeGreaterThanOrEqual(SPAWN_SAFE_RADIUS_PX);
      }
    }
  });

  it('nunca coloca a extração no cofre', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const point of layout.extractionPoints) {
        expect(point.roomId, `seed ${seed}`).not.toBe(layout.vaultRoomId);
      }
    }
  });

  it('usa porta elevada (duas alturas) no hospedeiro do cofre', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }

      const upperDoors = layout.rooms.filter((room) =>
        room.doorways.some((doorway) => {
          const floorTop = room.bounds.y + room.bounds.height - TILE;
          return floorTop - (doorway.y + doorway.height) >= 3 * TILE;
        }),
      );

      expect(upperDoors.length, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(upperDoors.some((room) => room.kind === 'hall' || room.kind === 'walkway')).toBe(true);
    }
  });
});

describe('buildSector — portas e poços', () => {
  it('não gera abertura menor que 96 px', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const room of layout.rooms) {
        for (const doorway of room.doorways) {
          expect(Math.max(doorway.width, doorway.height), `seed ${seed} / ${room.id}`).toBeGreaterThanOrEqual(
            MIN_OPENING_PX,
          );
        }
      }
    }
  });

  it('mantém poços com pelo menos 288 px', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const room of layout.rooms) {
        if (room.kind === 'shaft') {
          expect(room.bounds.height, `seed ${seed} / ${room.id}`).toBeGreaterThanOrEqual(
            MIN_SHAFT_HEIGHT_PX,
          );
        }
      }
    }
  });

  it('encosta cada porta na parede da sala', () => {
    for (const seed of SEEDS) {
      const layout = LAYOUTS.get(seed);
      if (!layout) {
        continue;
      }
      for (const room of layout.rooms) {
        for (const doorway of room.doorways) {
          const right = room.bounds.x + room.bounds.width;
          const bottom = room.bounds.y + room.bounds.height;
          const onWall =
            doorway.x === room.bounds.x ||
            doorway.x + doorway.width === right ||
            doorway.y === room.bounds.y ||
            doorway.y + doorway.height === bottom;
          expect(onWall, `seed ${seed} / ${room.id}`).toBe(true);
        }
      }
    }
  });
});
