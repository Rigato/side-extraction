/**
 * P6.2 — Templates distintos, grapple_lane, roomTheme (loot/props/luz/wisp) e
 * perfis determinísticos de corredores `stitch-*`.
 */
import { describe, expect, it } from 'vitest';
import {
  ceilingLightCountForRoom,
  planRoomProps,
  planWispPoints,
  resolveRoomTheme,
  WALL_PROP_KEY,
} from '../src/game/scenes/roomProps';
import { biomeOf, floorPropsForBiome, type BiomeId } from '../src/shared/biomes';
import { LOOT_CRATE_PROFILE_IDS } from '../src/shared/lootCrateProfile';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import {
  HALF_COVER_HEIGHT_PX,
  TILE_SIZE,
  getRoomTemplate,
  instantiateRoom,
  type RoomDoorSpec,
  type RoomTemplateId,
} from '../src/shared/procgen/roomTemplates';
import {
  mulberry32,
  seedForBiome,
  seedForRoom,
} from '../src/shared/procgen/seedMath';
import {
  ROOM_THEMES,
  ROOM_THEME_IDS,
  STITCH_PROFILE_IDS,
  deriveRoomTheme,
  deriveStitchProfile,
  isRoomThemeId,
  pickThemedLootCrateProfileId,
  pickThemedLootCrateProfile,
  themedCrateWeightsFor,
  type RoomThemeId,
  type StitchProfileId,
} from '../src/shared/procgen/roomTheme';
import {
  checkRoomFeatures,
  checkRoomThemes,
  validateLayout,
} from '../src/shared/procgen/validation';
import { crateWeightsFor } from '../src/shared/lootCrateProfile';
import type {
  SectorLayout,
  SectorRoom,
  SectorSolid,
} from '../src/shared/sector';

const TILE = TILE_SIZE;
const SEEDS = [1, 7, 42, 20261209, 4242] as const;
const BIOMES: readonly BiomeId[] = ['industrial', 'mall', 'metro', 'labs'];
const GRAPPLE_TEMPLATES: readonly string[] = [
  'hall_tall',
  'atrium_grand',
  'bridge_hazard',
  'gallery_split',
];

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

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - TILE;
}

function matchesRect(
  solid: SectorSolid,
  feature: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): boolean {
  return (
    solid.x === feature.x &&
    solid.y === feature.y &&
    solid.width === feature.width &&
    solid.height === feature.height
  );
}

function doorsForTemplate(
  templateId: RoomTemplateId,
  widthTiles: number,
): RoomDoorSpec[] {
  const template = getRoomTemplate(templateId);
  const doors: RoomDoorSpec[] = [];
  if (template.floorDoorSides.includes('left')) {
    doors.push({ side: 'left', levelTiles: 0 });
  }
  if (template.floorDoorSides.includes('right')) {
    doors.push({ side: 'right', levelTiles: 0 });
  }
  if (template.upperDoorSides.includes('left')) {
    doors.push({
      side: 'left',
      levelTiles: Math.max(3, template.upperDoorLevels.min),
    });
  }
  const column = Math.min(
    Math.max(1, Math.floor((widthTiles - 2) / 2)),
    widthTiles - 3,
  );
  if (template.verticalDoorSides.includes('top')) {
    doors.push({ side: 'top', levelTiles: 0, columnTiles: column });
  }
  if (template.verticalDoorSides.includes('bottom')) {
    doors.push({ side: 'bottom', levelTiles: 0, columnTiles: column });
  }
  return doors;
}

function signatureOf(instantiated: ReturnType<typeof instantiateRoom>): string {
  return [...(instantiated.features ?? [])]
    .map((feature) => `${feature.kind}:${feature.width}x${feature.height}@${feature.x},${feature.y}`)
    .sort()
    .join('|');
}

describe('P6.2/WP1 — assinaturas geométricas distintas dos templates', () => {
  it('ambush_u (fosso+varandas), extraction_well (cobertura alta), extraction_open (barricadas) e extraction_sublevel (plataformas de controle)', () => {
    const instantiate = (templateId: RoomTemplateId) => {
      const template = getRoomTemplate(templateId);
      const widthTiles = template.widthTiles.max;
      const heightTiles = template.heightTiles.max;
      return instantiateRoom(
        templateId,
        widthTiles,
        heightTiles,
        doorsForTemplate(templateId, widthTiles),
        mulberry32(seedForRoom(42, `${templateId}:shape`)),
      );
    };

    const ambush = instantiate('ambush_u');
    const floorRowAmbush = 14 - 1;
    expect((ambush.features ?? []).some((f) => f.kind === 'hazard_basin')).toBe(true);
    const balconies = (ambush.features ?? []).filter((f) => f.kind === 'platform');
    expect(balconies.length).toBeGreaterThanOrEqual(2);
    expect(balconies.some((f) => f.x < 12)).toBe(true);
    expect(balconies.some((f) => f.x >= 12)).toBe(true);
    expect(balconies.every((f) => f.y < floorRowAmbush)).toBe(true);
    for (const balcony of balconies) {
      expect(
        ambush.solids.some(
          (solid) => solid.tile === 'metal' && matchesRect(solid, balcony),
        ),
      ).toBe(true);
    }

    const well = instantiate('extraction_well');
    const floorRowWell = 12 - 1;
    // P6.5/WP1: a antiga cobertura alta (`wall` sobre plataforma `metal`) foi
    // removida; o poço permanece distinto pelo shaft/âncoras elevadas e
    // coberturas apoiadas no piso real, sem nenhum `cover` sobre `metal`.
    const wellMetal = well.solids.filter((solid) => solid.tile === 'metal');
    expect(wellMetal.length).toBeGreaterThanOrEqual(2);
    const wellCovers = (well.features ?? []).filter((feature) => feature.kind === 'cover');
    expect(wellCovers.length).toBeGreaterThanOrEqual(2);
    const coverOnMetal = (rect: { x: number; y: number; width: number; height: number }) => {
      const base = rect.y + rect.height;
      return wellMetal.some(
        (metal) =>
          metal.y === base &&
          rect.x < metal.x + metal.width &&
          rect.x + rect.width > metal.x,
      );
    };
    expect(wellCovers.some((feature) => coverOnMetal(feature))).toBe(false);
    for (const feature of wellCovers) {
      const matching = well.solids.find((solid) => matchesRect(solid, feature));
      expect(matching, `cover sem sólido: ${feature.x},${feature.y}`).toBeDefined();
      expect(
        well.solids.some(
          (solid) =>
            solid.tile === 'floor' &&
            solid.y === feature.y + feature.height &&
            solid.x <= feature.x &&
            solid.x + solid.width >= feature.x + feature.width,
        ),
        `cover sem apoio em piso: ${feature.x},${feature.y}`,
      ).toBe(true);
    }
    expect(
      (well.features ?? []).some(
        (feature) => feature.kind === 'container_anchor' && feature.y < floorRowWell - 2,
      ),
    ).toBe(true);

    const open = instantiate('extraction_open');
    const floorRowOpen = 8 - 1;
    const barricades = (open.features ?? []).filter(
      (feature) =>
        feature.kind === 'cover' &&
        feature.height >= 2 &&
        feature.y + feature.height === floorRowOpen,
    );
    expect(barricades.length).toBeGreaterThanOrEqual(2);
    expect(barricades.some((feature) => feature.x < 7)).toBe(true);
    expect(barricades.some((feature) => feature.x >= 7)).toBe(true);
    expect((open.features ?? []).some((feature) => feature.kind === 'hazard_basin')).toBe(
      false,
    );
    for (const barricade of barricades) {
      expect(
        open.solids.some(
          (solid) => solid.tile === 'wall' && matchesRect(solid, barricade),
        ),
      ).toBe(true);
    }

    const sublevel = instantiate('extraction_sublevel');
    const floorRowSublevel = 10 - 1;
    const anchors = (sublevel.features ?? []).filter(
      (feature) => feature.kind === 'container_anchor',
    );
    expect(anchors.length).toBeGreaterThanOrEqual(4);
    expect(new Set(anchors.map((feature) => feature.y)).size).toBeGreaterThanOrEqual(2);
    expect(anchors.some((feature) => feature.x < 7)).toBe(true);
    expect(anchors.some((feature) => feature.x >= 7)).toBe(true);
    expect(anchors.every((feature) => feature.y < floorRowSublevel)).toBe(true);
    for (const anchor of anchors) {
      expect(
        sublevel.solids.some(
          (solid) => solid.tile === 'metal' && matchesRect(solid, anchor),
        ),
      ).toBe(true);
    }

    const signatures = new Set([
      signatureOf(ambush),
      signatureOf(well),
      signatureOf(open),
      signatureOf(sublevel),
    ]);
    expect(signatures.size).toBe(4);
  });
});

describe('P6.2/WP1 — grapple_lane opcional e validação', () => {
  it('aparece só nos templates amplos, 4–6 tiles acima do piso, sem escada obrigatória e opcionalmente', () => {
    let lanes = 0;
    let candidateRooms = 0;

    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const room of layout.rooms) {
          if (room.id.startsWith('stitch-')) {
            continue;
          }
          const allowed = GRAPPLE_TEMPLATES.includes(room.templateId ?? '');
          if (allowed) {
            candidateRooms += 1;
          }
          const roomLanes = (room.features ?? []).filter(
            (feature) => feature.kind === 'grapple_lane',
          );
          if (roomLanes.length === 0) {
            continue;
          }
          expect(allowed, `${biome}/${seed}/${room.id}: ${room.templateId}`).toBe(true);
          for (const lane of roomLanes) {
            lanes += 1;
            const level = (floorTopOf(room) - lane.y) / TILE;
            expect(level, `${biome}/${seed}/${room.id} nível`).toBeGreaterThanOrEqual(4);
            expect(level).toBeLessThanOrEqual(6);
            expect(lane.y + lane.height).toBeLessThanOrEqual(
              floorTopOf(room) - 3 * TILE,
            );
            const solid = room.solids.find((entry) => matchesRect(entry, lane));
            expect(solid, `${biome}/${seed}/${room.id} sem viga metal`).toBeDefined();
            expect(solid?.tile).toBe('metal');
            expect(solid?.halfCover).not.toBe(true);
            for (const doorway of room.doorways) {
              const overlaps =
                lane.x < doorway.x + doorway.width &&
                doorway.x < lane.x + lane.width &&
                lane.y < doorway.y + doorway.height &&
                doorway.y < lane.y + lane.height;
              expect(overlaps, `${biome}/${seed}/${room.id} sobre porta`).toBe(false);
            }
          }
          expect(checkRoomFeatures(layout), `${biome}/${seed}`).toEqual([]);
        }
      }
    }

    expect(lanes).toBeGreaterThan(0);
    expect(candidateRooms).toBeGreaterThan(lanes);
  });

  it('checkRoomFeatures rejeita grapple_lane baixa demais ou sobre porta', () => {
    let base: { layout: SectorLayout; roomId: string; featureIndex: number } | null = null;
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const room of layout.rooms) {
          const index = (room.features ?? []).findIndex(
            (feature) => feature.kind === 'grapple_lane',
          );
          if (index >= 0) {
            base = { layout, roomId: room.id, featureIndex: index };
            break;
          }
        }
        if (base) {
          break;
        }
      }
      if (base) {
        break;
      }
    }
    expect(base).not.toBeNull();
    if (!base) {
      return;
    }
    expect(checkRoomFeatures(base.layout)).toEqual([]);

    const lowClone = JSON.parse(JSON.stringify(base.layout)) as SectorLayout;
    const lowRoom = lowClone.rooms.find((room) => room.id === base.roomId);
    const lowFeature = lowRoom?.features?.[base.featureIndex];
    expect(lowFeature).toBeDefined();
    if (lowRoom && lowFeature) {
      lowFeature.y = floorTopOf(lowRoom) - 2 * TILE;
      lowFeature.height = TILE;
    }
    const lowViolations = checkRoomFeatures(lowClone);
    expect(lowViolations.some((violation) => violation.code === 'room-feature')).toBe(true);
    expect(lowViolations.some((violation) => violation.message.includes('baixa demais'))).toBe(
      true,
    );

    const doorClone = JSON.parse(JSON.stringify(base.layout)) as SectorLayout;
    const doorRoom = doorClone.rooms.find((room) => room.id === base.roomId);
    const doorFeature = doorRoom?.features?.[base.featureIndex];
    const doorway = doorRoom?.doorways[0];
    expect(doorway).toBeDefined();
    if (doorRoom && doorFeature && doorway) {
      doorFeature.x = doorway.x;
      doorFeature.y = doorway.y;
      doorFeature.width = doorway.width;
      doorFeature.height = doorway.height;
    }
    const doorViolations = checkRoomFeatures(doorClone);
    expect(doorViolations.some((violation) => violation.code === 'room-feature')).toBe(true);
    expect(doorViolations.some((violation) => violation.message.includes('porta'))).toBe(true);
  });
});

describe('P6.2/WP2/WP3 — roomTheme, viés de loot, props, luz e wisp', () => {
  it('deriveRoomTheme é determinístico, cobre os 5 temas e valida tema inválido', () => {
    const seen = new Set<RoomThemeId>();
    for (const biome of BIOMES) {
      for (let seed = 1; seed <= 18; seed += 1) {
        for (const roomId of ['main-1', 'main-2', 'stitch-edge-0']) {
          const templateId = roomId.startsWith('stitch-') ? 'stitch' : 'hall_tall';
          const first = deriveRoomTheme(seed, roomId, templateId, biome);
          expect(deriveRoomTheme(seed, roomId, templateId, biome)).toBe(first);
          expect(ROOM_THEME_IDS).toContain(first);
          seen.add(first);
        }
      }
    }
    expect([...seen].sort()).toEqual([...ROOM_THEME_IDS].sort());
    expect(deriveRoomTheme(42, 'main-1', 'hall_tall')).toBe(
      deriveRoomTheme(42, 'main-1', 'hall_tall', 'industrial'),
    );
    expect(deriveRoomTheme(42, 'main-1', 'hall_tall', 'industrial')).toBe(
      deriveRoomTheme(42, 'main-1', 'hall_tall', 'industrial'),
    );
    expect(isRoomThemeId('control')).toBe(true);
    expect(isRoomThemeId('medical')).toBe(true);
    expect(isRoomThemeId('invalid')).toBe(false);
    expect(isRoomThemeId(null)).toBe(false);

    // Layouts gerados carregam tema coerente com (contentSeed, sala, template).
    for (const biome of BIOMES) {
      const layout = layoutFor(42, biome);
      const contentSeed = seedForBiome(layout.seed, biome);
      for (const room of layout.rooms) {
        const templateId = room.id.startsWith('stitch-') ? 'stitch' : room.templateId;
        expect(room.theme, `${biome}/${room.id}`).toBe(
          deriveRoomTheme(contentSeed, room.id, templateId, biome),
        );
      }
    }

    const invalid = JSON.parse(JSON.stringify(layoutFor(42, 'industrial'))) as SectorLayout;
    const room = invalid.rooms[0];
    expect(room).toBeDefined();
    if (room) {
      room.theme = 'desconhecido' as RoomThemeId;
    }
    const violations = checkRoomThemes(invalid);
    expect(violations.some((violation) => violation.code === 'room-theme')).toBe(true);
    expect(
      validateLayout(invalid).violations.some((violation) => violation.code === 'room-theme'),
    ).toBe(true);
  });

  it('viés de LootCrateProfile por tema é determinístico e preserva vault_crate/keycard', () => {
    const themes: readonly RoomThemeId[] = ['control', 'storage', 'utility', 'medical', 'security'];
    const sample = 1200;
    const rates = (themeId?: RoomThemeId): Record<string, number> => {
      const counts: Record<string, number> = {};
      for (const id of LOOT_CRATE_PROFILE_IDS) {
        counts[id] = 0;
      }
      for (let seed = 0; seed < sample; seed += 1) {
        const id = pickThemedLootCrateProfileId({
          roomKind: 'hall',
          biomeId: 'industrial',
          seed,
          ...(themeId ? { theme: themeId } : {}),
        });
        expect(
          pickThemedLootCrateProfileId({
            roomKind: 'hall',
            biomeId: 'industrial',
            seed,
            ...(themeId ? { theme: themeId } : {}),
          }),
        ).toBe(id);
        counts[id] = (counts[id] ?? 0) + 1;
      }
      for (const id of LOOT_CRATE_PROFILE_IDS) {
        counts[id] = (counts[id] ?? 0) / sample;
      }
      return counts;
    };
    const base = rates();
    const byTheme = new Map<RoomThemeId, Record<string, number>>(
      themes.map((themeId) => [themeId, rates(themeId)]),
    );

    expect(byTheme.get('control')?.tech ?? 0).toBeGreaterThan(base.tech ?? 0);
    expect(byTheme.get('utility')?.tech ?? 0).toBeGreaterThan(base.tech ?? 0);
    expect(byTheme.get('storage')?.common ?? 0).toBeGreaterThan(base.common ?? 0);
    expect(byTheme.get('medical')?.medical ?? 0).toBeGreaterThan(base.medical ?? 0);
    expect(byTheme.get('security')?.military ?? 0).toBeGreaterThan(base.military ?? 0);
    expect(byTheme.get('security')?.military ?? 0).toBeGreaterThan(
      byTheme.get('medical')?.military ?? 0,
    );

    for (const themeId of themes) {
      const weights = themedCrateWeightsFor('hall', 'industrial', themeId);
      const baseWeights = crateWeightsFor('hall', 'industrial');
      const bias = ROOM_THEMES[themeId].crateWeights;
      for (const id of LOOT_CRATE_PROFILE_IDS) {
        expect(weights[id]).toBeCloseTo(baseWeights[id] * bias[id], 10);
      }
      const profile = pickThemedLootCrateProfile({
        roomKind: 'hall',
        biomeId: 'industrial',
        seed: 42,
        theme: themeId,
      });
      expect(profile.id).toBe(
        pickThemedLootCrateProfileId({
          roomKind: 'hall',
          biomeId: 'industrial',
          seed: 42,
          theme: themeId,
        }),
      );
    }

    for (const biome of BIOMES) {
      const layout = layoutFor(42, biome);
      const vaultCrates = layout.containers.filter(
        (container) => container.tableId === 'vault_crate',
      );
      expect(vaultCrates).toHaveLength(1);
      expect(vaultCrates[0]?.profileId).toBeUndefined();
      expect(vaultCrates[0]?.guaranteed).toBe('loot_electronics');
      const keycards = layout.containers.filter(
        (container) => container.tableId === 'keycard_crate',
      );
      expect(keycards).toHaveLength(1);
      expect(keycards[0]?.profileId).toBeUndefined();
      expect(keycards[0]?.title).toBe('Caixa de Acesso');
      for (const container of layout.containers) {
        if (
          container.tableId === 'vault_crate' ||
          container.tableId === 'keycard_crate'
        ) {
          continue;
        }
        expect(LOOT_CRATE_PROFILE_IDS, `${biome}/${container.id}`).toContain(
          container.profileId,
        );
      }
    }
  });

  it('props temáticos de piso/parede/teto seguem ROOM_THEMES e salas geradas usam o tema', () => {
    for (const themeId of ROOM_THEME_IDS) {
      const meta = ROOM_THEMES[themeId];
      let floorProps = 0;
      let ceilingProps = 0;
      let wallProps = 0;
      for (let seed = 1; seed <= 12; seed += 1) {
        const room: SectorRoom = {
          id: `theme-${themeId}`,
          kind: 'hall',
          templateId: 'hall_tall',
          theme: themeId,
          bounds: { x: 0, y: 0, width: 20 * TILE, height: 12 * TILE },
          solids: [
            { x: 0, y: 11 * TILE, width: 20 * TILE, height: TILE, tile: 'floor' },
          ],
          doorways: [],
        };
        const layout: SectorLayout = {
          seed,
          world: { width: 20 * TILE, height: 12 * TILE },
          spawn: { x: 48, y: 11 * TILE },
          rooms: [room],
          solids: room.solids,
          extractionPoints: [],
          vaultRoomId: 'missing-vault',
          enemySpawns: [],
          containers: [],
        };
        const props = planRoomProps(layout);
        for (const prop of props.filter((entry) => entry.layer === 'floor')) {
          floorProps += 1;
          expect(meta.floorProps, `${themeId}/${seed}: ${prop.key}`).toContain(prop.key);
        }
        for (const prop of props.filter((entry) => entry.layer === 'ceiling')) {
          ceilingProps += 1;
          expect(meta.ceilingProps, `${themeId}/${seed}: ${prop.key}`).toContain(prop.key);
        }
        for (const prop of props.filter((entry) => entry.layer === 'wall')) {
          wallProps += 1;
          expect(meta.wallProps, `${themeId}/${seed}: ${prop.key}`).toContain(prop.key);
        }
      }
      expect(floorProps).toBeGreaterThan(0);
      expect(ceilingProps).toBeGreaterThan(0);
      expect(wallProps).toBeGreaterThan(0);
    }

    for (const biome of BIOMES) {
      const layout = layoutFor(42, biome);
      const props = planRoomProps(layout);
      for (const room of layout.rooms) {
        const themeId = resolveRoomTheme(layout.seed, room);
        const meta = ROOM_THEMES[themeId];
        const roomProps = props.filter((prop) => prop.roomId === room.id);
        const profile = room.id.startsWith('stitch-') ? room.stitchProfile : undefined;
        for (const prop of roomProps) {
          if (prop.layer === 'ceiling') {
            expect(meta.ceilingProps, `${biome}/${room.id}: ${prop.key}`).toContain(prop.key);
          } else if (prop.layer === 'wall') {
            expect(meta.wallProps, `${biome}/${room.id}: ${prop.key}`).toContain(prop.key);
          } else if (prop.layer === 'floor') {
            const allowed = new Set<string>([
              ...meta.floorProps,
              ...floorPropsForBiome(biome),
              ...(profile === 'technical' ? ['prop_pipes'] : []),
            ]);
            expect(allowed.has(prop.key), `${biome}/${room.id}: ${prop.key}`).toBe(true);
          }
        }
      }
    }
  });

  it('cadência de luminárias: 1 a cada 8–10 tiles, sem sala/corredor/stitch sem luz', () => {
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const props = planRoomProps(layout);
        for (const room of layout.rooms) {
          const themeId = resolveRoomTheme(layout.seed, room);
          const meta = ROOM_THEMES[themeId];
          expect(meta.ceilingLightSpacingTiles).toBeGreaterThanOrEqual(8);
          expect(meta.ceilingLightSpacingTiles).toBeLessThanOrEqual(10);

          const widthTiles = Math.round(room.bounds.width / TILE);
          const expected = ceilingLightCountForRoom(room, themeId);
          expect(expected, `${biome}/${seed}/${room.id}`).toBe(
            Math.max(1, Math.round(widthTiles / meta.ceilingLightSpacingTiles)),
          );
          expect(expected).toBeGreaterThanOrEqual(1);
          if (widthTiles >= 16) {
            expect(expected, `${biome}/${seed}/${room.id} sala grande`).toBeGreaterThanOrEqual(2);
          }

          const lights = props.filter(
            (prop) =>
              prop.roomId === room.id &&
              prop.layer === 'ceiling' &&
              prop.key === 'prop_light_fixture',
          );
          expect(lights.length, `${biome}/${seed}/${room.id}`).toBe(expected);
          expect(new Set(lights.map((light) => light.x)).size).toBe(lights.length);
          for (const light of lights) {
            expect(light.x).toBeGreaterThanOrEqual(room.bounds.x);
            expect(light.x).toBeLessThanOrEqual(room.bounds.x + room.bounds.width);
          }
          if (room.kind === 'corridor' || room.id.startsWith('stitch-')) {
            expect(lights.length, `${biome}/${seed}/${room.id} corredor`).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });

  it('planWispPoints é único, determinístico e ancorado em hazard_basin/shaft/pipes/vent', () => {
    const categories = new Set<string>();
    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const points = planWispPoints(layout);
        expect(planWispPoints(layout), `${biome}/${seed}`).toEqual(points);
        expect(points.length).toBeLessThanOrEqual(10);
        expect(new Set(points.map((point) => point.id)).size).toBe(points.length);
        for (let a = 0; a < points.length; a += 1) {
          for (let b = a + 1; b < points.length; b += 1) {
            const first = points[a];
            const second = points[b];
            if (!first || !second) {
              continue;
            }
            expect(
              Math.abs(first.x - second.x) < 0.5 && Math.abs(first.y - second.y) < 0.5,
            ).toBe(false);
          }
        }

        const props = planRoomProps(layout);
        for (const point of points) {
          const room = layout.rooms
            .filter((candidate) => point.id === `wisp-${candidate.id}` || point.id.startsWith(`wisp-${candidate.id}-`))
            .sort((a, b) => b.id.length - a.id.length)[0];
          expect(room, `${biome}/${seed}: ${point.id} sem sala`).toBeDefined();
          if (!room) {
            continue;
          }
          const suffix = point.id.slice(`wisp-${room.id}`.length);
          if (suffix.startsWith('-hazard_basin')) {
            categories.add('hazard_basin');
            const basin = (room.features ?? []).find(
              (feature) => feature.kind === 'hazard_basin',
            );
            expect(basin, `${biome}/${seed}/${point.id}`).toBeDefined();
            expect(point.x).toBe((basin?.x ?? 0) + (basin?.width ?? 0) / 2);
          } else if (suffix.startsWith('-shaft')) {
            categories.add('shaft');
            expect(room.kind).toBe('shaft');
          } else if (suffix.startsWith('-pipes')) {
            categories.add('pipes');
            const pipe = props.find(
              (prop) => prop.roomId === room.id && prop.key === 'prop_pipes',
            );
            expect(pipe, `${biome}/${seed}/${point.id}`).toBeDefined();
            expect(point.x).toBe(pipe?.x);
          } else if (suffix.startsWith('-vent')) {
            categories.add('vent');
            const vent = props.find(
              (prop) =>
                prop.roomId === room.id &&
                (prop.key === 'prop_vent_duct' ||
                  prop.key === 'prop_cables' ||
                  prop.key === 'prop_mall_neon_sign'),
            );
            expect(vent, `${biome}/${seed}/${point.id}`).toBeDefined();
            expect(point.x).toBe(vent?.x);
          } else {
            expect(suffix).toBe('');
            expect(point.x).toBe(room.bounds.x + room.bounds.width / 2);
          }
        }
      }
    }
    expect(categories.has('hazard_basin')).toBe(true);
    expect(categories.has('shaft')).toBe(true);
    expect(categories.has('pipes')).toBe(true);
    expect(categories.has('vent')).toBe(true);
  });
});

describe('P6.2/WP3 — perfis determinísticos de corredores stitch-*', () => {
  it('bulkhead (luz+placa), tactical (meia-cobertura 34 px) e technical (fx_smoke+cabos)', () => {
    const counts: Record<StitchProfileId, number> = {
      bulkhead: 0,
      tactical: 0,
      technical: 0,
    };

    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const contentSeed = seedForBiome(layout.seed, biomeOf(layout));
        const props = planRoomProps(layout);
        expect(planRoomProps(layout), `${biome}/${seed}`).toEqual(props);

        for (const room of layout.rooms) {
          if (!room.id.startsWith('stitch-')) {
            continue;
          }
          const profile = room.stitchProfile;
          expect(profile, `${biome}/${seed}/${room.id}`).toBeDefined();
          if (!profile) {
            continue;
          }
          expect(STITCH_PROFILE_IDS).toContain(profile);
          expect(profile).toBe(deriveStitchProfile(contentSeed, room.id));
          expect(deriveStitchProfile(contentSeed, room.id)).toBe(profile);
          counts[profile] += 1;

          const roomProps = props.filter((prop) => prop.roomId === room.id);
          if (profile === 'bulkhead') {
            expect(
              roomProps.some(
                (prop) => prop.key === 'prop_light_fixture' && prop.layer === 'ceiling',
              ),
              `${biome}/${seed}/${room.id}: luz`,
            ).toBe(true);
            expect(
              roomProps.some(
                (prop) => prop.key === WALL_PROP_KEY && prop.layer === 'wall',
              ),
              `${biome}/${seed}/${room.id}: placa`,
            ).toBe(true);
          } else if (profile === 'tactical') {
            const halfCoverSolids = room.solids.filter(
              (solid) => solid.halfCover === true,
            );
            expect(halfCoverSolids.length, `${biome}/${seed}/${room.id}`).toBeGreaterThanOrEqual(1);
            for (const solid of halfCoverSolids) {
              expect(solid.height).toBe(HALF_COVER_HEIGHT_PX);
              expect(solid.y + solid.height).toBe(floorTopOf(room));
              expect(solid.x).toBeGreaterThanOrEqual(room.bounds.x);
              expect(solid.x + solid.width).toBeLessThanOrEqual(
                room.bounds.x + room.bounds.width,
              );
            }
            const coverFeature = (room.features ?? []).find(
              (feature) =>
                feature.kind === 'cover' &&
                feature.halfCover === true &&
                feature.height === HALF_COVER_HEIGHT_PX,
            );
            expect(coverFeature, `${biome}/${seed}/${room.id}: feature cover`).toBeDefined();
            if (coverFeature) {
              expect(coverFeature.y + coverFeature.height).toBe(floorTopOf(room));
              expect(
                room.solids.some((solid) => matchesRect(solid, coverFeature)),
              ).toBe(true);
            }
          } else {
            expect(
              roomProps.some(
                (prop) => prop.key === 'fx_smoke' && prop.layer === 'smoke',
              ),
              `${biome}/${seed}/${room.id}: fx_smoke`,
            ).toBe(true);
            expect(
              roomProps.some(
                (prop) => prop.key === 'prop_cables' && prop.layer === 'ceiling',
              ),
              `${biome}/${seed}/${room.id}: cabos`,
            ).toBe(true);
            expect(
              roomProps.some(
                (prop) => prop.key === 'prop_pipes' && prop.layer === 'floor',
              ),
              `${biome}/${seed}/${room.id}: tubulação`,
            ).toBe(true);
          }
        }
      }
    }

    for (const profile of STITCH_PROFILE_IDS) {
      expect(counts[profile], profile).toBeGreaterThan(0);
    }
  });
});
