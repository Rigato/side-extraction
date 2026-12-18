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
  ROOM_PROP_SIZES,
  SMOKE_PROP_KEY,
  WALL_PROP_KEY,
  planHazardProps,
  planRoomProps,
} from '../src/game/scenes/roomProps';
import {
  BIOME_IDS,
  floorPropsForBiome,
  hazardPropsForBiome,
  propsForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { ROOM_THEME_IDS, ROOM_THEMES } from '../src/shared/procgen/roomTheme';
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

describe('planRoomProps — props por bioma (WP2.3/C1b)', () => {
  it('cada bioma usa apenas chaves das próprias listas e nunca hazards inflamáveis', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = buildSector(seed, biome);
        const props = planRoomProps(layout);
        expect(props.length, `${biome}/${seed}`).toBeGreaterThan(0);

        // P6.2: cada bioma mantém suas listas-base, mas as salas agora usam
        // props temáticos de `ROOM_THEMES` (piso/parede/teto) e corredores
        // `stitch-*` técnicos podem emitir `fx_smoke`.
        const allowed = new Set<string>(propsForBiome(biome));
        for (const themeId of ROOM_THEME_IDS) {
          const meta = ROOM_THEMES[themeId];
          for (const key of [
            ...meta.floorProps,
            ...meta.wallProps,
            ...meta.ceilingProps,
          ]) {
            allowed.add(key);
          }
        }
        allowed.add(SMOKE_PROP_KEY);
        for (const prop of props) {
          expect(allowed.has(prop.key), `${biome}/${seed}: ${prop.key}`).toBe(true);
          expect(prop.key).not.toBe(BARREL_HAZARD_KEY);
          expect(prop.key).not.toBe(OIL_HAZARD_KEY);
        }
      }
    }
  });

  it('é determinístico por (seed, bioma)', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        expect(planRoomProps(buildSector(seed, biome))).toEqual(
          planRoomProps(buildSector(seed, biome)),
        );
      }
    }
  });

  it('cada bioma novo apresenta todos os props de piso do seu perfil', () => {
    for (const biome of ['mall', 'metro', 'labs'] as const satisfies readonly BiomeId[]) {
      const expected = floorPropsForBiome(biome);
      for (const seed of SEEDS) {
        const keys = new Set(
          planRoomProps(buildSector(seed, biome))
            .filter((prop) => prop.layer === 'floor')
            .map((prop) => prop.key),
        );
        for (const key of expected) {
          expect(keys.has(key), `${biome}/${seed}: ${key}`).toBe(true);
        }
      }
    }
  });

  it('conhece os tamanhos lógicos de todos os props novos no catálogo', () => {
    const newKeys = [
      'prop_mall_kiosk',
      'prop_mall_neon_sign',
      'prop_mall_mannequin',
      'prop_metro_turnstile',
      'prop_metro_car_wreck',
      'prop_labs_cryo_pod',
      'prop_labs_console',
    ] as const;
    for (const key of newKeys) {
      const size = ROOM_PROP_SIZES[key];
      expect(size).toBeDefined();
      const entry = CATALOG.assets[key];
      expect(entry, `asset ausente: ${key}`).toBeDefined();
      expect(entry?.width).toBe(size.width);
      expect(entry?.height).toBe(size.height);
    }
    expect(ROOM_PROP_SIZES.prop_metro_car_wreck).toEqual({ width: 96, height: 54 });
  });

  it('respeita o clearance horizontal do vagão 96 px no metrô', () => {
    for (const seed of SEEDS) {
      const layout = buildSector(seed, 'metro');
      const props = planRoomProps(layout).filter((prop) => prop.layer === 'floor');
      const byRoom = new Map<string, typeof props>();
      for (const prop of props) {
        const list = byRoom.get(prop.roomId) ?? [];
        list.push(prop);
        byRoom.set(prop.roomId, list);
      }

      for (const list of byRoom.values()) {
        for (let a = 0; a < list.length; a += 1) {
          for (let b = a + 1; b < list.length; b += 1) {
            const first = list[a];
            const second = list[b];
            if (!first || !second) {
              continue;
            }
            const firstWidth =
              ROOM_PROP_SIZES[first.key as keyof typeof ROOM_PROP_SIZES]?.width ?? 48;
            const secondWidth =
              ROOM_PROP_SIZES[second.key as keyof typeof ROOM_PROP_SIZES]?.width ?? 48;
            expect(Math.abs(first.x - second.x)).toBeGreaterThanOrEqual(
              firstWidth / 2 + secondWidth / 2,
            );
          }
        }
      }
    }
  });

  it('neon/consoles/cápsulas levam pistas de tint/emissivo sem afetar o industrial', () => {
    for (const biome of ['mall', 'labs'] as const satisfies readonly BiomeId[]) {
      for (const seed of SEEDS) {
        for (const prop of planRoomProps(buildSector(seed, biome))) {
          if (
            prop.key === 'prop_mall_neon_sign' ||
            prop.key === 'prop_labs_cryo_pod' ||
            prop.key === 'prop_labs_console'
          ) {
            expect(prop.tint, `${biome}/${seed}: ${prop.key}`).toBeDefined();
            expect(prop.light, `${biome}/${seed}: ${prop.key}`).toBeDefined();
          }
        }
      }
    }
    for (const seed of SEEDS) {
      for (const prop of planRoomProps(buildSector(seed))) {
        expect(prop.tint).toBeUndefined();
        expect(prop.light).toBeUndefined();
      }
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

  it('novos biomas: 0–1 barril só em salas táticas, sem poça em hazard_basin; hazardPropsForBiome inalterado', () => {
    for (const biome of ['mall', 'metro', 'labs'] as const) {
      for (const seed of SEEDS) {
        const layout = buildSector(seed, biome);
        const hazards = planHazardProps(layout);
        expect(hazards, `${biome}/${seed}`).toEqual(planHazardProps(layout));

        const byRoom = new Map<string, typeof hazards>();
        for (const hazard of hazards) {
          const room = layout.rooms.find((candidate) => candidate.id === hazard.roomId);
          expect(room, `${biome}/${seed}/${hazard.id}`).toBeDefined();
          if (!room) {
            continue;
          }
          // Novos biomas nunca geram hazards em spawn/corredor/poço.
          expect(
            ['hall', 'walkway', 'extraction', 'vault'],
            `${biome}/${seed}/${room.id}: ${room.kind}`,
          ).toContain(room.kind);
          const list = byRoom.get(room.id) ?? [];
          list.push(hazard);
          byRoom.set(room.id, list);
        }

        for (const [roomId, list] of byRoom) {
          const room = layout.rooms.find((candidate) => candidate.id === roomId);
          if (!room) {
            continue;
          }
          const barrels = list.filter((hazard) => hazard.kind === 'barrel');
          const oils = list.filter((hazard) => hazard.kind === 'oil');
          expect(barrels.length, `${biome}/${seed}/${roomId}`).toBeLessThanOrEqual(1);
          const hasBasin = (room.features ?? []).some(
            (feature) => feature.kind === 'hazard_basin',
          );
          if (hasBasin) {
            expect(oils, `${biome}/${seed}/${roomId}: poça sobre bacia`).toEqual([]);
          }
          for (const oil of oils) {
            expect(oil.key).toBe(OIL_HAZARD_KEY);
            expect(oil.y).toBe(room.bounds.y + room.bounds.height - 48);
          }
          for (const barrel of barrels) {
            expect(barrel.key).toBe(BARREL_HAZARD_KEY);
            expect(barrel.y).toBe(room.bounds.y + room.bounds.height - 48);
          }
        }
      }
    }
    expect(hazardPropsForBiome('industrial')).toEqual([BARREL_HAZARD_KEY, OIL_HAZARD_KEY]);
    expect(hazardPropsForBiome('metro')).toContain('prop_water_electrified_1');
    expect(hazardPropsForBiome('labs')).toContain('fx_gas_cloud_1');
    expect(hazardPropsForBiome('mall')).toEqual([]);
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
