import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CEILING_PROP_KEYS,
  FLOOR_PROPS,
  SMOKE_PROP_KEY,
  WALL_PROP_KEY,
  planRoomProps,
} from '../src/game/scenes/roomProps';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import type { SectorLayout } from '../src/shared/sector';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG_KEYS = new Set(
  Object.keys(
    (
      JSON.parse(
        readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
      ) as { assets: Record<string, unknown> }
    ).assets,
  ),
);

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
