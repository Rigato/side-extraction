import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BARREL_HAZARD_KEY,
  CEILING_PROP_KEYS,
  FLOOR_PROPS,
  HAZARD_PROP_SIZES,
  OIL_HAZARD_KEY,
  SMOKE_PROP_KEY,
  WALL_PROP_KEY,
  planHazardProps,
  planRoomProps,
} from '../src/game/scenes/roomProps';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { SectorLayout } from '../src/shared/sector';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
) as {
  assets: Record<
    string,
    { width: number; height: number; available?: boolean }
  >;
};
const CATALOG_KEYS = new Set(Object.keys(CATALOG.assets));

const SEEDS = [42, 7, 20261209] as const;

describe('planRoomProps — props decorativos v4', () => {
  it('é determinístico para a mesma seed', () => {
    for (const seed of SEEDS) {
      expect(planRoomProps(buildSector(seed))).toEqual(
        planRoomProps(buildSector(seed)),
      );
    }
  });

  it('só usa chaves existentes no catálogo real', () => {
    const allowed = new Set<string>([
      ...FLOOR_PROPS.map((prop) => prop.key),
      ...CEILING_PROP_KEYS,
      WALL_PROP_KEY,
      SMOKE_PROP_KEY,
    ]);

    for (const key of allowed) {
      expect(CATALOG_KEYS.has(key)).toBe(true);
    }
  });

  it('mantém props de piso dentro da sala e longe das portas', () => {
    const layout = buildSector(42);
    const props = planRoomProps(layout);
    expect(props.length).toBeGreaterThan(0);

    for (const prop of props) {
      const room = layout.rooms.find((candidate) => candidate.id === prop.roomId);
      expect(room).toBeDefined();
      if (!room) {
        continue;
      }

      expect(prop.x).toBeGreaterThanOrEqual(room.bounds.x);
      expect(prop.x).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);

      if (prop.layer !== 'floor') {
        continue;
      }

      for (const doorway of room.doorways) {
        const center = doorway.x + doorway.width / 2;
        expect(Math.abs(center - prop.x)).toBeGreaterThan(40);
      }
    }
  });

  it('não coloca props de piso na sala de spawn', () => {
    for (const seed of SEEDS) {
      const layout: SectorLayout = buildSector(seed);
      const spawnRoom = layout.rooms.find((room) => room.kind === 'spawn');
      expect(spawnRoom).toBeDefined();
      if (!spawnRoom) {
        continue;
      }

      const props = planRoomProps(layout).filter(
        (prop) => prop.roomId === spawnRoom.id && prop.layer === 'floor',
      );
      expect(props).toEqual([]);
    }
  });
});

describe('planHazardProps — barris explosivos e poças de óleo (WP0.3)', () => {
  it('usa as chaves do catálogo e os tamanhos lógicos declarados', () => {
    expect(HAZARD_PROP_SIZES[BARREL_HAZARD_KEY]).toEqual({
      width: 36,
      height: 48,
    });
    expect(HAZARD_PROP_SIZES[OIL_HAZARD_KEY]).toEqual({
      width: 64,
      height: 12,
    });

    for (const [key, size] of Object.entries(HAZARD_PROP_SIZES)) {
      const entry = CATALOG.assets[key];
      expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
      expect(entry?.width).toBe(size.width);
      expect(entry?.height).toBe(size.height);
      expect(entry?.available).toBe(true);
      expect(CATALOG_KEYS.has(key)).toBe(true);
    }
  });

  it('é determinístico para a mesma seed', () => {
    for (const seed of SEEDS) {
      expect(planHazardProps(buildSector(seed))).toEqual(
        planHazardProps(buildSector(seed)),
      );
    }
  });

  it('gera barris e poças apenas em salas industriais (nunca no spawn)', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed);
      const hazards = planHazardProps(layout);
      expect(hazards.length, `seed ${seed}`).toBeGreaterThan(0);

      for (const hazard of hazards) {
        const room = layout.rooms.find((candidate) => candidate.id === hazard.roomId);
        expect(room, `sala ${hazard.roomId}`).toBeDefined();
        if (!room) {
          continue;
        }

        expect(room.kind).not.toBe('spawn');
        expect(room.kind).not.toBe('shaft');
        expect(hazard.key).toBe(
          hazard.kind === 'barrel' ? BARREL_HAZARD_KEY : OIL_HAZARD_KEY,
        );
        const size =
          hazard.kind === 'barrel'
            ? HAZARD_PROP_SIZES[BARREL_HAZARD_KEY]
            : HAZARD_PROP_SIZES[OIL_HAZARD_KEY];
        expect(hazard.width).toBe(size.width);
        expect(hazard.height).toBe(size.height);
        expect(hazard.x).toBeGreaterThanOrEqual(room.bounds.x);
        expect(hazard.x).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);

        // Base no piso da sala (pivô de chão do catálogo).
        expect(hazard.y).toBe(room.bounds.y + room.bounds.height - 48);

        // Longe das portas como os props de piso existentes.
        for (const doorway of room.doorways) {
          const center = doorway.x + doorway.width / 2;
          expect(Math.abs(center - hazard.x)).toBeGreaterThan(40);
        }

        // Longe do ponto de spawn da run.
        if (
          layout.spawn.y >= room.bounds.y &&
          layout.spawn.y <= room.bounds.y + room.bounds.height
        ) {
          expect(Math.abs(layout.spawn.x - hazard.x)).toBeGreaterThanOrEqual(160);
        }
      }
    }
  });

  it('mantém barris e poças da mesma sala sem sobreposição', () => {
    for (const seed of SEEDS) {
      const hazards = planHazardProps(buildSector(seed));
      const byRoom = new Map<string, typeof hazards>();

      for (const hazard of hazards) {
        const list = byRoom.get(hazard.roomId) ?? [];
        list.push(hazard);
        byRoom.set(hazard.roomId, list);
      }

      for (const list of byRoom.values()) {
        for (let a = 0; a < list.length; a += 1) {
          for (let b = a + 1; b < list.length; b += 1) {
            const first = list[a];
            const second = list[b];
            if (!first || !second) {
              continue;
            }
            const minDistance = first.width / 2 + second.width / 2;
            expect(Math.abs(first.x - second.x)).toBeGreaterThanOrEqual(
              minDistance,
            );
          }
        }
      }
    }
  });
});
