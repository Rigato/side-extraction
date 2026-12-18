/**
 * P6.5 — Blocos em plataformas, stack prioritário no Cinto e remoção de
 * caixas decorativas (`prop_crate`).
 *
 * Sem Phaser/React: usa o procgen real, o validador puro, o planejador de
 * props/hazards e o `InventorySystem` real.
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import { GameBus } from '../src/shared/gameBus';
import {
  FLOOR_PROPS,
  ROOM_PROP_SIZES,
  planHazardProps,
  planRoomProps,
} from '../src/game/scenes/roomProps';
import {
  BIOME_IDS,
  floorPropsForBiome,
  propsForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { generateBiomeHazardZones } from '../src/shared/biomeHazardMath';
import { deriveSilentTrigger } from '../src/shared/silentExtractionMath';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { HALF_COVER_HEIGHT_PX, TILE_SIZE } from '../src/shared/procgen/roomTemplates';
import { ROOM_THEMES, ROOM_THEME_IDS } from '../src/shared/procgen/roomTheme';
import { checkCoverOnPlatform, validateLayout } from '../src/shared/procgen/validation';
import {
  solidTileKind,
  type SectorLayout,
  type SectorRoom,
  type SectorSolid,
} from '../src/shared/sector';
import {
  getLootCrateProfile,
  LOOT_CRATE_PROFILES,
  LOOT_CRATE_PROFILE_IDS,
} from '../src/shared/lootCrateProfile';
import {
  BACKPACK_GRID_POUCH,
  ITEM_DEFS,
  STASH_GRID,
  type GridItem,
  type InventoryGrid,
  type ItemInstance,
} from '../src/shared/items';
import {
  createDefaultSave,
  type SaveData,
  type SerializedEquipment,
} from '../src/shared/persistence';
import type { WeaponSlotIndex } from '../src/shared/state';

const TILE = TILE_SIZE;
const SEEDS = [1, 7, 14, 29, 42, 101, 4242, 20261209] as const;
const BIOMES: readonly BiomeId[] = BIOME_IDS;

const LAYOUTS = new Map<string, SectorLayout>();
function layoutFor(seed: number, biome: BiomeId): SectorLayout {
  const key = `${seed}:${biome}`;
  const cached = LAYOUTS.get(key);
  if (cached) {
    return cached;
  }
  const layout = buildSector(seed, biome);
  LAYOUTS.set(key, layout);
  return layout;
}

function cloneLayout(layout: SectorLayout): SectorLayout {
  return JSON.parse(JSON.stringify(layout)) as SectorLayout;
}

function requireDefined<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`Campo ausente: ${label}`);
  }
  return value;
}

function isStructuralBoundaryWall(
  room: SectorRoom,
  solid: { x: number; y: number; width: number },
): boolean {
  return (
    solid.x === room.bounds.x ||
    solid.x + solid.width === room.bounds.x + room.bounds.width ||
    solid.y === room.bounds.y
  );
}

function isCoverSolid(room: SectorRoom, solid: SectorSolid): boolean {
  if (solid.halfCover === true) {
    return true;
  }
  return solidTileKind(solid) === 'wall' && !isStructuralBoundaryWall(room, solid);
}

function restsOnMetal(
  room: SectorRoom,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  const base = rect.y + rect.height;
  return room.solids.some(
    (metal) =>
      solidTileKind(metal) === 'metal' &&
      metal.halfCover !== true &&
      metal.width > 0 &&
      metal.height > 0 &&
      metal.y === base &&
      rect.x < metal.x + metal.width &&
      rect.x + rect.width > metal.x,
  );
}

function supportedByFloor(
  room: SectorRoom,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  const base = rect.y + rect.height;
  return room.solids.some(
    (floor) =>
      floor.tile === 'floor' &&
      solidTileKind(floor) !== 'fragile' &&
      floor.halfCover !== true &&
      floor.width > 0 &&
      floor.height > 0 &&
      floor.y === base &&
      floor.x <= rect.x &&
      floor.x + floor.width >= rect.x + rect.width,
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Sem sólidos sobre plataformas `metal`                                   */
/* -------------------------------------------------------------------------- */

describe('P6.5/WP1 — sem sólidos de cobertura sobre plataformas metal', () => {
  it('nenhum wall/halfCover/cover sobre metal em ampla amostra de seeds × 4 biomas', () => {
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const result = validateLayout(layout);
        expect(result.valid, `${biome}/${seed}: ${result.violations.map((v) => v.code).join(',')}`).toBe(true);
        expect(checkCoverOnPlatform(layout), `${biome}/${seed}`).toEqual([]);

        for (const room of layout.rooms) {
          for (const solid of room.solids) {
            if (isCoverSolid(room, solid)) {
              expect(
                restsOnMetal(room, solid),
                `${biome}/${seed}/${room.id}: sólido de cobertura sobre metal em ${solid.x},${solid.y}`,
              ).toBe(false);
            }
          }
          for (const feature of room.features ?? []) {
            if (feature.kind !== 'cover') {
              continue;
            }
            expect(
              restsOnMetal(room, feature),
              `${biome}/${seed}/${room.id}: feature cover sobre metal em ${feature.x},${feature.y}`,
            ).toBe(false);
            const matching = room.solids.find(
              (solid) =>
                solid.x === feature.x &&
                solid.y === feature.y &&
                solid.width === feature.width &&
                solid.height === feature.height,
            );
            expect(matching, `${biome}/${seed}/${room.id}: cover sem sólido`).toBeDefined();
            if (matching) {
              expect(
                supportedByFloor(room, matching),
                `${biome}/${seed}/${room.id}: cover sem piso real`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('mutação injetando wall ou halfCover sobre metal gera violação cover-on-platform', () => {
    const base = layoutFor(42, 'industrial');
    const sourceRoom = base.rooms.find((room) =>
      room.solids.some(
        (solid) =>
          solidTileKind(solid) === 'metal' &&
          solid.halfCover !== true &&
          solid.width >= TILE &&
          solid.height > 0 &&
          solid.y > room.bounds.y + TILE,
      ),
    );
    expect(sourceRoom).toBeDefined();
    if (!sourceRoom) {
      return;
    }

    // `wall` interno apoiado no topo da plataforma metal.
    const wallLayout = cloneLayout(base);
    const wallRoom = wallLayout.rooms.find((room) => room.id === sourceRoom.id);
    expect(wallRoom).toBeDefined();
    if (wallRoom) {
      const metal = wallRoom.solids.find(
        (solid) =>
          solidTileKind(solid) === 'metal' &&
          solid.halfCover !== true &&
          solid.width >= TILE &&
          solid.height > 0 &&
          solid.y > wallRoom.bounds.y + TILE,
      );
      expect(metal).toBeDefined();
      if (metal) {
        const wallX =
          metal.x === wallRoom.bounds.x ? metal.x + TILE : metal.x;
        wallRoom.solids.push({
          x: wallX,
          y: metal.y - TILE,
          width: TILE,
          height: TILE,
          tile: 'wall',
        });
        const violations = checkCoverOnPlatform(wallLayout);
        expect(violations.some((v) => v.code === 'cover-on-platform')).toBe(true);
        expect(
          validateLayout(wallLayout).violations.some(
            (v) => v.code === 'cover-on-platform',
          ),
        ).toBe(true);
      }
    }

    // `halfCover` (parede baixa) apoiada sobre a plataforma metal.
    const halfLayout = cloneLayout(base);
    const halfRoom = halfLayout.rooms.find((room) => room.id === sourceRoom.id);
    expect(halfRoom).toBeDefined();
    if (halfRoom) {
      const metal = halfRoom.solids.find(
        (solid) =>
          solidTileKind(solid) === 'metal' &&
          solid.halfCover !== true &&
          solid.width > 0 &&
          solid.height > 0 &&
          solid.y > halfRoom.bounds.y + TILE,
      );
      expect(metal).toBeDefined();
      if (metal) {
        halfRoom.solids.push({
          x: metal.x,
          y: metal.y - HALF_COVER_HEIGHT_PX,
          width: Math.min(metal.width, TILE),
          height: HALF_COVER_HEIGHT_PX,
          tile: 'wall',
          halfCover: true,
        });
        const violations = checkCoverOnPlatform(halfLayout);
        expect(violations.some((v) => v.code === 'cover-on-platform')).toBe(true);
        expect(
          validateLayout(halfLayout).violations.some(
            (v) => v.code === 'cover-on-platform',
          ),
        ).toBe(true);
      }
    }
  });

  it('mutação injetando feature cover sem apoio em piso gera cover-on-platform', () => {
    const layout = cloneLayout(layoutFor(42, 'industrial'));
    const room = layout.rooms.find((candidate) => candidate.id !== layout.vaultRoomId) ?? layout.rooms[0];
    expect(room).toBeDefined();
    if (!room) {
      return;
    }
    room.features = [
      ...(room.features ?? []),
      {
        kind: 'cover',
        x: room.bounds.x + TILE,
        y: room.bounds.y + TILE,
        width: TILE,
        height: TILE,
      },
    ];

    const violations = checkCoverOnPlatform(layout);
    expect(
      violations.some(
        (v) => v.code === 'cover-on-platform' && v.roomIds?.includes(room.id),
      ),
    ).toBe(true);
    expect(
      validateLayout(layout).violations.some((v) => v.code === 'cover-on-platform'),
    ).toBe(true);
  });

  it('coberturas de piso legítimas (halfCover 34 px e cover sobre floor) continuam válidas', () => {
    const room: SectorRoom = {
      id: 'floor-covers',
      kind: 'hall',
      bounds: { x: 0, y: 0, width: 12 * TILE, height: 10 * TILE },
      solids: [
        { x: 0, y: 9 * TILE, width: 12 * TILE, height: TILE, tile: 'floor' },
        {
          x: 3 * TILE,
          y: 9 * TILE - HALF_COVER_HEIGHT_PX,
          width: TILE,
          height: HALF_COVER_HEIGHT_PX,
          tile: 'wall',
          halfCover: true,
        },
        { x: 7 * TILE, y: 8 * TILE, width: TILE, height: TILE, tile: 'wall' },
      ],
      doorways: [],
      features: [
        {
          kind: 'cover',
          x: 3 * TILE,
          y: 9 * TILE - HALF_COVER_HEIGHT_PX,
          width: TILE,
          height: HALF_COVER_HEIGHT_PX,
          halfCover: true,
        },
        {
          kind: 'cover',
          x: 7 * TILE,
          y: 8 * TILE,
          width: TILE,
          height: TILE,
        },
      ],
    };
    const synthetic = { rooms: [room] } as SectorLayout;
    expect(checkCoverOnPlatform(synthetic)).toEqual([]);
    expect(HALF_COVER_HEIGHT_PX).toBe(34);

    // Layouts reais também mantêm halfCover 34 px e covers sobre piso válidos.
    let halfCovers = 0;
    let fullCovers = 0;
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const candidate of layout.rooms) {
          for (const solid of candidate.solids) {
            if (!isCoverSolid(candidate, solid)) {
              continue;
            }
            if (solid.halfCover === true) {
              expect(solid.height, `${biome}/${seed}/${candidate.id}`).toBe(34);
              halfCovers += 1;
            } else {
              fullCovers += 1;
            }
            expect(supportedByFloor(candidate, solid)).toBe(true);
            expect(restsOnMetal(candidate, solid)).toBe(false);
          }
        }
        expect(checkCoverOnPlatform(layout), `${biome}/${seed}`).toEqual([]);
      }
    }
    expect(halfCovers).toBeGreaterThan(0);
    expect(fullCovers).toBeGreaterThan(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. `prop_crate` decorativo eliminado                                        */
/* -------------------------------------------------------------------------- */

describe('P6.5/WP1 — prop_crate nunca é decorativo, mas continua container real', () => {
  it('nenhum ROOM_THEME usa prop_crate e listas de bioma/FLOOR_PROPS também não', () => {
    expect(ROOM_THEME_IDS).toHaveLength(5);
    for (const themeId of ROOM_THEME_IDS) {
      const meta = ROOM_THEMES[themeId];
      expect(meta.floorProps, themeId).not.toContain('prop_crate');
      expect(meta.wallProps, themeId).not.toContain('prop_crate');
      expect(meta.ceilingProps, themeId).not.toContain('prop_crate');
    }
    expect(FLOOR_PROPS.map((prop) => prop.key)).not.toContain('prop_crate');
    for (const biome of BIOMES) {
      expect(floorPropsForBiome(biome), biome).not.toContain('prop_crate');
      expect(propsForBiome(biome), biome).not.toContain('prop_crate');
    }
  });

  it('planRoomProps nunca emite prop_crate em nenhum bioma/seed', () => {
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const props = planRoomProps(layoutFor(seed, biome));
        expect(props.length, `${biome}/${seed}`).toBeGreaterThan(0);
        for (const prop of props) {
          expect(prop.key, `${biome}/${seed}/${prop.roomId}`).not.toBe('prop_crate');
        }
      }
    }
  });

  it('prop_crate permanece como textura real de container (lootCrateProfile/containers)', () => {
    expect(LOOT_CRATE_PROFILE_IDS).toHaveLength(4);
    expect(LOOT_CRATE_PROFILES.common.textureKey).toBe('prop_crate');
    expect(getLootCrateProfile('common').textureKey).toBe('prop_crate');
    const textureKeys = new Set(
      LOOT_CRATE_PROFILE_IDS.map((id) => getLootCrateProfile(id).textureKey),
    );
    expect(textureKeys.has('prop_crate')).toBe(true);

    let foundCrateTexture = false;
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const container of layout.containers) {
          if (!container.profileId) {
            continue;
          }
          expect(container.textureKey, `${biome}/${seed}/${container.id}`).toBe(
            getLootCrateProfile(container.profileId).textureKey,
          );
          if (container.textureKey === 'prop_crate') {
            foundCrateTexture = true;
          }
        }
      }
    }
    expect(foundCrateTexture).toBe(true);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. Sem overlap de props decorativos                                         */
/* -------------------------------------------------------------------------- */

describe('P6.5/WP1 — props decorativos sem overlap e determinismo', () => {
  it('props de piso não sobrepõem containers, extrações, gatilho silencioso, hazards, portas ou coberturas', () => {
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const props = planRoomProps(layout);
        const floorProps = props.filter((prop) => prop.layer === 'floor');
        const hazards = planHazardProps(layout);
        const zones = generateBiomeHazardZones(layout);
        const silentTrigger = deriveSilentTrigger(layout);

        const byRoom = new Map<string, typeof floorProps>();
        for (const prop of floorProps) {
          const room = layout.rooms.find((candidate) => candidate.id === prop.roomId);
          expect(room, `${biome}/${seed}: sala de ${prop.key}`).toBeDefined();
          if (!room) {
            continue;
          }
          const size =
            ROOM_PROP_SIZES[prop.key as keyof typeof ROOM_PROP_SIZES] ?? {
              width: 48,
              height: 48,
            };
          const halfWidth = size.width / 2;
          const floorTop = room.bounds.y + room.bounds.height - 48;
          const tag = `${biome}/${seed}/${room.id}/${prop.key}@${prop.x}`;

          // Containers de piso (containers elevados não colidem com o piso).
          for (const container of layout.containers) {
            if (container.roomId !== room.id) {
              continue;
            }
            if (container.y + 48 <= floorTop - 64) {
              continue;
            }
            expect(
              Math.abs(container.x + 24 - prop.x),
              `${tag} container ${container.id}`,
            ).toBeGreaterThanOrEqual(24 + halfWidth + 34);
          }

          // Extrações/terminais (e gatilho silencioso único, quando na sala).
          for (const point of layout.extractionPoints) {
            if (point.roomId !== room.id) {
              continue;
            }
            expect(
              Math.abs(point.x - prop.x),
              `${tag} extraction ${point.id}`,
            ).toBeGreaterThanOrEqual(halfWidth + 40);
          }
          if (silentTrigger && silentTrigger.roomId === room.id) {
            expect(
              Math.abs(silentTrigger.x - prop.x),
              `${tag} silent trigger`,
            ).toBeGreaterThanOrEqual(halfWidth + 18 + 18);
          }

          // Barris/poças e zonas de hazard de bioma.
          for (const hazard of hazards) {
            if (hazard.roomId !== room.id) {
              continue;
            }
            expect(
              Math.abs(hazard.x - prop.x),
              `${tag} hazard ${hazard.id}`,
            ).toBeGreaterThanOrEqual(halfWidth + hazard.width / 2 + 18);
          }
          for (const zone of zones) {
            if (zone.roomId !== room.id) {
              continue;
            }
            const zoneHalf = Math.max(zone.widthPx, zone.radiusPx * 2) / 2;
            expect(
              Math.abs(zone.x - prop.x),
              `${tag} biome zone ${zone.id}`,
            ).toBeGreaterThanOrEqual(halfWidth + zoneHalf + 18);
          }

          // Portas/doorways: contrato legado >40 px de centro; rooms normais
          // somam meia-largura do prop + meia-largura da porta + clearance.
          for (const doorway of room.doorways) {
            const center = doorway.x + doorway.width / 2;
            const distance = Math.abs(center - prop.x);
            expect(distance, `${tag} doorway >40`).toBeGreaterThan(40);
            expect(
              distance,
              `${tag} doorway overlap`,
            ).toBeGreaterThanOrEqual(doorway.width / 2 + halfWidth);
            if (!room.id.startsWith('stitch-')) {
              expect(
                distance,
                `${tag} doorway clearance`,
              ).toBeGreaterThanOrEqual(doorway.width / 2 + halfWidth + 40);
            }
          }

          // Sólidos internos de cobertura (cover/halfCover) na faixa do prop.
          const left = prop.x - halfWidth - 18;
          const right = prop.x + halfWidth + 18;
          const top = floorTop - Math.max(1, size.height);
          for (const solid of room.solids) {
            if (!isCoverSolid(room, solid)) {
              continue;
            }
            if (solid.width <= 0 || solid.height <= 0) {
              continue;
            }
            const overlaps =
              solid.x < right &&
              solid.x + solid.width > left &&
              solid.y < floorTop &&
              solid.y + solid.height > top;
            expect(
              overlaps,
              `${tag} cover solid ${solid.x},${solid.y},${solid.width}x${solid.height}`,
            ).toBe(false);
          }

          const list = byRoom.get(room.id) ?? [];
          list.push(prop);
          byRoom.set(room.id, list);
        }

        // Props de piso da mesma sala também não se sobrepõem.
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
              expect(
                Math.abs(first.x - second.x),
                `${biome}/${seed}/${first.roomId}: ${first.key}×${second.key}`,
              ).toBeGreaterThanOrEqual(firstWidth / 2 + secondWidth / 2);
            }
          }
        }
      }
    }
  });

  it('planRoomProps é determinístico por (seed, bioma)', () => {
    for (const biome of BIOMES) {
      for (const seed of [1, 42, 4242, 20261209]) {
        const first = planRoomProps(buildSector(seed, biome));
        const second = planRoomProps(buildSector(seed, biome));
        expect(second, `${biome}/${seed}`).toEqual(first);
        expect(planHazardProps(buildSector(seed, biome)), `${biome}/${seed}`).toEqual(
          planHazardProps(buildSector(seed, biome)),
        );
      }
    }
  });

  it('props-assinatura dos biomas continuam presentes', () => {
    for (const biome of ['mall', 'metro', 'labs'] as const satisfies readonly BiomeId[]) {
      const expected = floorPropsForBiome(biome).filter(
        (key) => key !== 'prop_crate' && key in ROOM_PROP_SIZES,
      );
      for (const seed of SEEDS) {
        const keys = new Set(
          planRoomProps(layoutFor(seed, biome))
            .filter((prop) => prop.layer === 'floor')
            .map((prop) => prop.key),
        );
        for (const key of expected) {
          expect(keys.has(key), `${biome}/${seed}: ${key}`).toBe(true);
        }
      }
    }

    const industrialKeys = new Set<string>();
    for (const seed of SEEDS) {
      for (const prop of planRoomProps(layoutFor(seed, 'industrial'))) {
        if (prop.layer === 'floor') {
          industrialKeys.add(prop.key);
        }
      }
    }
    for (const prop of FLOOR_PROPS) {
      expect(industrialKeys.has(prop.key), `industrial: ${prop.key}`).toBe(true);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 4. Stack prioritário no Cinto na coleta do chão                             */
/* -------------------------------------------------------------------------- */

const FIXED_NOW = (): Date => new Date('2026-12-16T10:00:00.000Z');

function item(
  instanceId: string,
  defId: ItemInstance['defId'],
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): ItemInstance {
  return { instanceId, defId, quantity, ...extra };
}

function entry(
  instanceId: string,
  defId: ItemInstance['defId'],
  x: number,
  y: number,
  quantity = 1,
  extra: Partial<ItemInstance> = {},
): GridItem {
  return { instance: item(instanceId, defId, quantity, extra), x, y };
}

function gridItems(
  prefix: string,
  defId: ItemInstance['defId'],
  count: number,
  start = 0,
): GridItem[] {
  return Array.from({ length: count }, (_, index) => {
    const slot = start + index;
    return entry(
      `${prefix}-${slot}`,
      defId,
      slot % 3,
      Math.floor(slot / 3),
    );
  });
}

interface BeltSaveOptions {
  readonly backpackItems?: GridItem[];
  readonly beltItems?: GridItem[];
  readonly equipment?: Partial<SerializedEquipment>;
  readonly weapons?: [ItemInstance | null, ItemInstance | null];
  readonly activeIndex?: WeaponSlotIndex;
}

function beltSave(options: BeltSaveOptions = {}): SaveData {
  const base = createDefaultSave({ now: FIXED_NOW });
  const weapons: [ItemInstance | null, ItemInstance | null] =
    options.weapons ?? [null, null];
  return {
    ...base,
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
    backpack: {
      width: BACKPACK_GRID_POUCH.w,
      height: BACKPACK_GRID_POUCH.h,
      items: options.backpackItems ?? [],
    },
    belt: { width: 3, height: 1, items: options.beltItems ?? [] },
    loadout: {
      weapons,
      activeIndex: options.activeIndex ?? 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: item('eq-belt', 'equip_belt_basic'),
        backpack: item('eq-pouch', 'equip_backpack_pouch'),
        ...options.equipment,
      },
    },
  };
}

function makeSystem(
  initialSave: SaveData,
  options: { readonly sink?: SaveSink; readonly nextInstanceId?: () => string } = {},
): { system: InventorySystem; bus: GameBus } {
  const bus = new GameBus();
  const system = new InventorySystem({
    bus,
    initialSave,
    saveSink: options.sink ?? null,
    ...(options.nextInstanceId ? { nextInstanceId: options.nextInstanceId } : {}),
    now: FIXED_NOW,
  });
  return { system, bus };
}

function countInGrid(gridValue: InventoryGrid, defId: string): number {
  return gridValue.items
    .filter((gridEntry) => gridEntry.instance.defId === defId)
    .reduce((total, gridEntry) => total + gridEntry.instance.quantity, 0);
}

function entriesOf(gridValue: InventoryGrid, defId: string): GridItem[] {
  return gridValue.items.filter((gridEntry) => gridEntry.instance.defId === defId);
}

describe('P6.5/WP2 — coleta do chão completa primeiro stacks do Cinto', () => {
  it('item_medkit e todos os ammo_* completam stack parcial do Cinto sem criar stack nem consumir ID', () => {
    const medkitId = vi.fn(() => 'unused');
    const medkit = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-medkit', 'item_medkit', 0, 0, 1)],
      }),
      { nextInstanceId: medkitId },
    ).system;
    expect(medkit.tryAddLoot('item_medkit', 1)).toEqual({ ok: true });
    const medkitStacks = entriesOf(medkit.getBeltGrid()!, 'item_medkit');
    expect(medkitStacks).toHaveLength(1);
    expect(medkitStacks[0]?.instance).toMatchObject({
      instanceId: 'belt-medkit',
      quantity: 2,
    });
    expect(medkit.getBackpack().items).toEqual([]);
    expect(medkitId).not.toHaveBeenCalled();

    const ammoIds = ['ammo_9mm', 'ammo_12g', 'ammo_556', 'ammo_762', 'ammo_40mm'] as const;
    for (const defId of ammoIds) {
      const nextInstanceId = vi.fn(() => 'unused');
      const stackMax = ITEM_DEFS[defId]?.stackMax ?? 0;
      expect(stackMax, defId).toBeGreaterThan(1);
      const { system } = makeSystem(
        beltSave({
          weapons: [null, null],
          beltItems: [entry('belt-stack', defId, 0, 0, stackMax - 1)],
        }),
        { nextInstanceId },
      );
      expect(system.tryAddLoot(defId, 1)).toEqual({ ok: true });
      const stacks = entriesOf(system.getBeltGrid()!, defId);
      expect(stacks, defId).toHaveLength(1);
      expect(stacks[0]?.instance).toMatchObject({
        instanceId: 'belt-stack',
        quantity: stackMax,
      });
      expect(system.getBackpack().items, defId).toEqual([]);
      expect(nextInstanceId, defId).not.toHaveBeenCalled();
    }
  });

  it('com 2 stacks parciais no Cinto preenche o maior primeiro (desempate determinístico por posição)', () => {
    const nextInstanceId = vi.fn(() => 'unused');
    const { system } = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [
          entry('small', 'ammo_12g', 0, 0, 10),
          entry('large', 'ammo_12g', 2, 0, 30),
        ],
      }),
      { nextInstanceId },
    );
    expect(system.tryAddLoot('ammo_12g', 5)).toEqual({ ok: true });
    let stacks = entriesOf(system.getBeltGrid()!, 'ammo_12g');
    expect(stacks.find((stack) => stack.instance.instanceId === 'large')?.instance.quantity).toBe(35);
    expect(stacks.find((stack) => stack.instance.instanceId === 'small')?.instance.quantity).toBe(10);
    expect(nextInstanceId).not.toHaveBeenCalled();

    // Empate de quantidade: ordem da lista não decide; y asc, depois x asc.
    const tieSystem = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [
          entry('tie-right', 'ammo_12g', 1, 0, 20),
          entry('tie-left', 'ammo_12g', 0, 0, 20),
        ],
      }),
      { nextInstanceId },
    ).system;
    expect(tieSystem.tryAddLoot('ammo_12g', 5)).toEqual({ ok: true });
    stacks = entriesOf(tieSystem.getBeltGrid()!, 'ammo_12g');
    expect(stacks.find((stack) => stack.instance.instanceId === 'tie-left')?.instance.quantity).toBe(25);
    expect(stacks.find((stack) => stack.instance.instanceId === 'tie-right')?.instance.quantity).toBe(20);
  });

  it('Cinto com partial + Mochila com partial: completa Cinto antes da Mochila e excedente cria novo stack na Mochila', () => {
    let sequence = 0;
    const nextInstanceId = vi.fn(() => `new-stack-${++sequence}`);
    const { system } = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-stack', 'ammo_12g', 0, 0, 36)],
        backpackItems: [entry('bag-stack', 'ammo_12g', 0, 0, 38)],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLoot('ammo_12g', 10)).toEqual({ ok: true });
    expect(nextInstanceId).toHaveBeenCalledTimes(1);

    const beltStacks = entriesOf(system.getBeltGrid()!, 'ammo_12g');
    expect(beltStacks).toHaveLength(1);
    expect(beltStacks[0]?.instance).toMatchObject({
      instanceId: 'belt-stack',
      quantity: 40,
    });

    const bagStacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(bagStacks).toHaveLength(2);
    expect(bagStacks.find((stack) => stack.instance.instanceId === 'bag-stack')?.instance.quantity).toBe(40);
    const created = bagStacks.find((stack) => stack.instance.instanceId !== 'bag-stack');
    expect(created?.instance).toMatchObject({
      instanceId: 'new-stack-1',
      quantity: 4,
    });

    // Mesmo com a Mochila mais cheia, o Cinto ainda tem prioridade.
    const priorityNextId = vi.fn(() => 'unused');
    const priority = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-low', 'ammo_12g', 0, 0, 20)],
        backpackItems: [entry('bag-high', 'ammo_12g', 0, 0, 39)],
      }),
      { nextInstanceId: priorityNextId },
    ).system;
    expect(priority.tryAddLoot('ammo_12g', 1)).toEqual({ ok: true });
    expect(entriesOf(priority.getBeltGrid()!, 'ammo_12g')[0]?.instance.quantity).toBe(21);
    expect(entriesOf(priority.getBackpack(), 'ammo_12g')[0]?.instance.quantity).toBe(39);
    expect(priorityNextId).not.toHaveBeenCalled();
  });

  it('sem stack igual no Cinto, vai para a Mochila normalmente sem abrir slot no Cinto', () => {
    const nextInstanceId = vi.fn(() => 'bag-new');
    const { system } = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-9mm', 'ammo_9mm', 0, 0, 50)],
        backpackItems: [],
      }),
      { nextInstanceId },
    );

    expect(system.tryAddLoot('ammo_12g', 5)).toEqual({ ok: true });
    expect(nextInstanceId).toHaveBeenCalledTimes(1);

    const beltItems = system.getBeltGrid()?.items ?? [];
    expect(beltItems).toHaveLength(1);
    expect(beltItems[0]?.instance).toMatchObject({
      instanceId: 'belt-9mm',
      defId: 'ammo_9mm',
      quantity: 50,
    });

    const bagStacks = entriesOf(system.getBackpack(), 'ammo_12g');
    expect(bagStacks).toHaveLength(1);
    expect(bagStacks[0]?.instance).toMatchObject({
      instanceId: 'bag-new',
      quantity: 5,
    });
  });

  it('Mochila cheia ou ausente: fallback cria novo slot no Cinto', () => {
    let sequence = 0;
    const nextFullId = vi.fn(() => `full-${++sequence}`);
    const full = makeSystem(
      beltSave({
        weapons: [null, null],
        backpackItems: gridItems('key', 'item_keycard', 9),
        beltItems: [],
      }),
      { nextInstanceId: nextFullId },
    ).system;
    expect(full.tryAddLoot('ammo_12g', 5)).toEqual({ ok: true });
    expect(nextFullId).toHaveBeenCalledTimes(1);
    expect(full.getBackpack().items).toHaveLength(9);
    const fullBelt = entriesOf(full.getBeltGrid()!, 'ammo_12g');
    expect(fullBelt).toHaveLength(1);
    expect(fullBelt[0]?.instance).toMatchObject({
      instanceId: 'full-1',
      quantity: 5,
    });

    const nextAbsentId = vi.fn(() => 'absent-1');
    const absent = makeSystem(
      beltSave({
        weapons: [null, null],
        equipment: { backpack: null },
        beltItems: [],
      }),
      { nextInstanceId: nextAbsentId },
    ).system;
    expect(absent.getEquipment().backpack).toBeNull();
    expect(absent.tryAddLoot('item_medkit', 1)).toEqual({ ok: true });
    expect(nextAbsentId).toHaveBeenCalledTimes(1);
    expect(absent.getBackpack().items).toEqual([]);
    const absentBelt = entriesOf(absent.getBeltGrid()!, 'item_medkit');
    expect(absentBelt).toHaveLength(1);
    expect(absentBelt[0]?.instance).toMatchObject({
      instanceId: 'absent-1',
      quantity: 1,
    });
  });

  it('caso não elegível (1×2) ou stackMax<=1 preserva o legado Mochila → Cinto', () => {
    // stackMax>1, mas 1×2: não é elegível ao Cinto.
    const nextTapeId = vi.fn(() => 'tape-new');
    const tape = makeSystem(
      beltSave({ weapons: [null, null], backpackItems: [], beltItems: [] }),
      { nextInstanceId: nextTapeId },
    ).system;
    expect(tape.tryAddLoot('loot_data_tape', 2)).toEqual({ ok: true });
    expect(nextTapeId).toHaveBeenCalledTimes(1);
    expect(tape.getBeltGrid()?.items).toEqual([]);
    const tapeStacks = entriesOf(tape.getBackpack(), 'loot_data_tape');
    expect(tapeStacks).toHaveLength(1);
    expect(tapeStacks[0]?.instance).toMatchObject({
      instanceId: 'tape-new',
      quantity: 2,
    });

    // 1×2 com Mochila cheia: não cai no Cinto, mesmo com slots livres.
    const nextTapeFullId = vi.fn(() => 'unused');
    const tapeFull = makeSystem(
      beltSave({
        weapons: [null, null],
        backpackItems: gridItems('key', 'item_keycard', 9),
        beltItems: [],
      }),
      { nextInstanceId: nextTapeFullId },
    ).system;
    expect(tapeFull.tryAddLoot('loot_data_tape', 1)).toEqual({
      ok: false,
      reason: 'no_space',
    });
    expect(tapeFull.getBeltGrid()?.items).toEqual([]);
    expect(nextTapeFullId).not.toHaveBeenCalled();

    // stackMax<=1 (granada): legado tenta a Mochila primeiro.
    const nextGrenadeId = vi.fn(() => 'grenade-new');
    const grenade = makeSystem(
      beltSave({ weapons: [null, null], backpackItems: [], beltItems: [] }),
      { nextInstanceId: nextGrenadeId },
    ).system;
    expect(grenade.tryAddLoot('item_grenade', 1)).toEqual({ ok: true });
    expect(nextGrenadeId).toHaveBeenCalledTimes(1);
    expect(grenade.getBeltGrid()?.items).toEqual([]);
    expect(entriesOf(grenade.getBackpack(), 'item_grenade')).toHaveLength(1);

    // stackMax<=1 com Mochila cheia: fallback legado no Cinto.
    const nextGrenadeBeltId = vi.fn(() => 'grenade-belt');
    const grenadeBelt = makeSystem(
      beltSave({
        weapons: [null, null],
        backpackItems: gridItems('key', 'item_keycard', 9),
        beltItems: [],
      }),
      { nextInstanceId: nextGrenadeBeltId },
    ).system;
    expect(grenadeBelt.tryAddLoot('item_grenade', 1)).toEqual({ ok: true });
    expect(nextGrenadeBeltId).toHaveBeenCalledTimes(1);
    expect(grenadeBelt.getBackpack().items).toHaveLength(9);
    expect(entriesOf(grenadeBelt.getBeltGrid()!, 'item_grenade')).toHaveLength(1);
  });

  it('commit/persistência/save sink refletem o estado final e IDs só para stacks novos', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    let sequence = 0;
    const nextInstanceId = vi.fn(() => `inv-${++sequence}`);
    const { system } = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-stack', 'ammo_12g', 0, 0, 36)],
        backpackItems: [entry('bag-stack', 'ammo_12g', 0, 0, 38)],
      }),
      { sink, nextInstanceId },
    );

    expect(system.tryAddLootPartial('ammo_12g', 10)).toEqual({
      absorbed: 10,
      remaining: 0,
      reason: null,
    });
    expect(nextInstanceId).toHaveBeenCalledTimes(1);

    // O estado final serializado reflete os merges e o único stack novo.
    const directSave = system.createSaveData();
    const directBelt = requireDefined(directSave.belt, 'directSave.belt');
    const directBackpack = requireDefined(directSave.backpack, 'directSave.backpack');
    expect(directBelt.width).toBe(3);
    expect(directBelt.height).toBe(1);
    expect(directBelt.items).toHaveLength(1);
    expect(directBelt.items[0]?.instance).toMatchObject({
      instanceId: 'belt-stack',
      quantity: 40,
    });
    const directBagStacks = directBackpack.items.filter(
      (gridEntry) => gridEntry.instance.defId === 'ammo_12g',
    );
    expect(directBagStacks).toHaveLength(2);
    expect(directBagStacks.find((e) => e.instance.instanceId === 'bag-stack')?.instance.quantity).toBe(40);
    expect(directBagStacks.find((e) => e.instance.instanceId === 'inv-1')?.instance.quantity).toBe(4);

    // Auto-equip de equipamento vestível persiste via save sink o estado final
    // (incluindo Cinto/Mochila alterados pela coleta anterior).
    expect(system.tryAddLoot('equip_helmet_tactical', 1)).toEqual({ ok: true });
    expect(vi.mocked(sink.schedule)).toHaveBeenCalledTimes(1);
    const saved = requireDefined(
      vi.mocked(sink.schedule).mock.calls.at(-1)?.[0],
      'save agendado',
    );
    const savedBelt = requireDefined(saved.belt, 'saved.belt');
    const savedBackpack = requireDefined(saved.backpack, 'saved.backpack');
    const savedEquipment = requireDefined(saved.loadout.equipment, 'saved.loadout.equipment');
    expect(savedBelt.width).toBe(3);
    expect(savedBelt.height).toBe(1);
    expect(savedBelt.items).toHaveLength(1);
    expect(savedBelt.items[0]?.instance).toMatchObject({
      instanceId: 'belt-stack',
      quantity: 40,
    });
    const savedBagStacks = savedBackpack.items.filter(
      (gridEntry) => gridEntry.instance.defId === 'ammo_12g',
    );
    expect(savedBagStacks).toHaveLength(2);
    expect(savedBagStacks.find((e) => e.instance.instanceId === 'bag-stack')?.instance.quantity).toBe(40);
    expect(savedBagStacks.find((e) => e.instance.instanceId === 'inv-1')?.instance.quantity).toBe(4);
    expect(savedEquipment.helmet?.defId).toBe('equip_helmet_tactical');
    // IDs: 1 para o stack novo de munição + 1 para o capacete auto-equipado.
    expect(nextInstanceId).toHaveBeenCalledTimes(2);

    // Merge puro no Cinto: persiste sem consumir ID.
    const sinkMerge: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const nextMergeId = vi.fn(() => 'unused');
    const merge = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-merge', 'ammo_12g', 0, 0, 30)],
        backpackItems: [],
      }),
      { sink: sinkMerge, nextInstanceId: nextMergeId },
    ).system;
    expect(merge.addLoot('ammo_12g', 5)).toBe(true);
    expect(nextMergeId).not.toHaveBeenCalled();
    merge.saveNow();
    expect(vi.mocked(sinkMerge.schedule)).toHaveBeenCalledTimes(1);
    const savedMerge = requireDefined(
      vi.mocked(sinkMerge.schedule).mock.calls.at(-1)?.[0],
      'save merge agendado',
    );
    const savedMergeBelt = requireDefined(savedMerge.belt, 'savedMerge.belt');
    const savedMergeBackpack = requireDefined(savedMerge.backpack, 'savedMerge.backpack');
    expect(savedMergeBelt.items).toHaveLength(1);
    expect(savedMergeBelt.items[0]?.instance).toMatchObject({
      instanceId: 'belt-merge',
      quantity: 35,
    });
    expect(savedMergeBackpack.items).toEqual([]);
    expect(nextMergeId).not.toHaveBeenCalled();

    // tryAddLootInstance também respeita a prioridade do Cinto.
    const nextInstanceId3 = vi.fn(() => 'unused');
    const instanceSystem = makeSystem(
      beltSave({
        weapons: [null, null],
        beltItems: [entry('belt-inst', 'ammo_12g', 0, 0, 30)],
        backpackItems: [],
      }),
      { nextInstanceId: nextInstanceId3 },
    ).system;
    expect(
      instanceSystem.tryAddLootInstance(
        item('ground-ammo', 'ammo_12g', 5),
      ),
    ).toEqual({ ok: true });
    expect(countInGrid(instanceSystem.getBeltGrid()!, 'ammo_12g')).toBe(35);
    expect(instanceSystem.getBackpack().items).toEqual([]);
    expect(nextInstanceId3).not.toHaveBeenCalled();
  });
});
