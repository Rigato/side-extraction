/**
 * P6.2 — Cobertura tática real (kind cover × ledge/platform) e hazards
 * conectados às features `hazard_basin` + posicionamento inteligente.
 */
import { describe, expect, it } from 'vitest';
import { planHazardProps } from '../src/game/scenes/roomProps';
import { findCoverPoint } from '../src/game/systems/tacticalAiMath';
import {
  generateBiomeHazardZones,
  type BiomeHazardKind,
} from '../src/shared/biomeHazardMath';
import type { BiomeId } from '../src/shared/biomes';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import {
  HALF_COVER_HEIGHT_PX,
  LOW_COVER_HEIGHT_TILES,
  collectSurfaces,
  instantiateRoom,
  getRoomTemplate,
  type RoomDoorSpec,
  type RoomTemplateId,
} from '../src/shared/procgen/roomTemplates';
import { mulberry32, seedForRoom } from '../src/shared/procgen/seedMath';
import {
  solidTileKind,
  type SectorLayout,
  type SectorRoom,
  type SectorRoomFeature,
  type SectorSolid,
} from '../src/shared/sector';

const TILE = 48;
const SEEDS = [1, 7, 42, 20261209, 4242] as const;
const BIOMES: readonly BiomeId[] = ['industrial', 'mall', 'metro', 'labs'];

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

function roomOf(layout: SectorLayout, id: string): SectorRoom {
  const room = layout.rooms.find((candidate) => candidate.id === id);
  if (!room) {
    throw new Error(`sala ${id} ausente em ${layout.seed}`);
  }
  return room;
}

function floorTopOf(room: SectorRoom): number {
  return room.bounds.y + room.bounds.height - TILE;
}

function matchesRect(
  solid: SectorSolid,
  feature: Pick<SectorRoomFeature, 'x' | 'y' | 'width' | 'height'>,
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
  heightTiles: number,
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
  void heightTiles;
  return doors;
}

describe('P6.2/WP1 — cobertura tática real × plataformas one-way', () => {
  it('feature.kind cover aponta para parede/meia-cobertura real; ledge/platform/grapple_lane para metal one-way', () => {
    let coverCount = 0;
    let halfCoverCount = 0;
    let oneWayCount = 0;

    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const room of layout.rooms) {
          for (const feature of room.features ?? []) {
            if (feature.kind === 'cover') {
              coverCount += 1;
              const support = room.solids.find((solid) => matchesRect(solid, feature));
              expect(support, `${biome}/${seed}/${room.id} cover sem sólido`).toBeDefined();
              if (!support) {
                continue;
              }
              expect(solidTileKind(support)).toBe('wall');
              if (feature.halfCover === true) {
                halfCoverCount += 1;
                expect(support.halfCover).toBe(true);
                expect(feature.halfCover).toBe(true);
                expect(support.height).toBe(HALF_COVER_HEIGHT_PX);
                expect(feature.height).toBe(HALF_COVER_HEIGHT_PX);
                expect(support.y + support.height).toBe(floorTopOf(room));
              } else {
                expect(support.halfCover).not.toBe(true);
              }
            } else if (
              feature.kind === 'ledge' ||
              feature.kind === 'platform' ||
              feature.kind === 'grapple_lane'
            ) {
              oneWayCount += 1;
              const support = room.solids.find((solid) => matchesRect(solid, feature));
              expect(
                support,
                `${biome}/${seed}/${room.id} ${feature.kind} sem sólido`,
              ).toBeDefined();
              if (!support) {
                continue;
              }
              expect(solidTileKind(support)).toBe('metal');
              expect(support.halfCover).not.toBe(true);
            }
          }
        }
      }
    }

    expect(coverCount).toBeGreaterThan(0);
    expect(halfCoverCount).toBeGreaterThan(0);
    expect(oneWayCount).toBeGreaterThan(0);
  });

  it('findCoverPoint exige alinhamento vertical <=48 e ignora ledge/platform/cobertura alta', () => {
    const bounds = { x: 0, y: 0, width: 720, height: 480 };
    const floorTop = bounds.y + bounds.height - TILE;
    const self = { x: 250, y: floorTop - HALF_COVER_HEIGHT_PX };
    const threat = { x: 520, y: self.y };

    const makeRoom = (features: SectorRoomFeature[]): SectorRoom => ({
      id: 'cover-test',
      kind: 'hall',
      bounds,
      solids: [
        { x: 0, y: floorTop, width: bounds.width, height: TILE, tile: 'floor' },
      ],
      doorways: [],
      features,
    });

    // Plataforma/ledge na mesma faixa vertical são one-way: não servem de cover.
    const oneWayOnly = findCoverPoint({
      self,
      threat,
      room: makeRoom([
        { kind: 'platform', x: 360, y: self.y, width: TILE, height: TILE },
        { kind: 'ledge', x: 360, y: self.y, width: TILE, height: TILE },
      ]),
      bodyHalfWidth: 12,
      bodyHeight: 50,
    });
    expect(oneWayOnly?.kind).toBe('wall');

    // Cover real alta demais (>48 px de diferença vertical) é ignorada.
    const highCover = findCoverPoint({
      self,
      threat,
      room: makeRoom([
        { kind: 'cover', x: 360, y: self.y - 49, width: TILE, height: TILE },
      ]),
      bodyHalfWidth: 12,
      bodyHeight: 50,
    });
    expect(highCover?.kind).toBe('wall');

    // Cover real alinhada (<=48) é priorizada e posicionada no lado oposto à ameaça.
    const alignedCover = findCoverPoint({
      self,
      threat,
      room: makeRoom([
        { kind: 'platform', x: 384, y: self.y, width: TILE, height: TILE },
        {
          kind: 'cover',
          x: 360,
          y: self.y,
          width: TILE,
          height: HALF_COVER_HEIGHT_PX,
          halfCover: true,
        },
      ]),
      bodyHalfWidth: 12,
      bodyHeight: 50,
    });
    expect(alignedCover?.kind).toBe('feature');
    expect(alignedCover?.x).toBe(360 - 12 - 4);

    // Limite exato de 48 px ainda é aceito.
    const edgeCover = findCoverPoint({
      self,
      threat,
      room: makeRoom([
        { kind: 'cover', x: 360, y: self.y - 48, width: TILE, height: TILE },
      ]),
      bodyHalfWidth: 12,
      bodyHeight: 50,
    });
    expect(edgeCover?.kind).toBe('feature');
  });

  it('pares espaçados de meia-cobertura (34 px) em salas de combate hall/ambush/extração', () => {
    const templates: readonly RoomTemplateId[] = [
      'hall_tall',
      'atrium_grand',
      'ambush_u',
      'extraction_chamber',
      'extraction_well',
      'extraction_sublevel',
    ];

    for (const templateId of templates) {
      const template = getRoomTemplate(templateId);
      const widthTiles = template.widthTiles.max;
      const heightTiles = template.heightTiles.max;
      const instantiated = instantiateRoom(
        templateId,
        widthTiles,
        heightTiles,
        doorsForTemplate(templateId, widthTiles, heightTiles),
        mulberry32(seedForRoom(42, `${templateId}:cover-pair`)),
      );
      const halfCovers = (instantiated.features ?? []).filter(
        (feature) => feature.kind === 'cover' && feature.halfCover === true,
      );
      expect(halfCovers.length, templateId).toBeGreaterThanOrEqual(2);
      // Em tiles (spec do template) a meia-cobertura ocupa 1 tile; o
      // sectorBuilder materializa a altura real de 34 px (validada nos layouts).
      expect(
        halfCovers.every((feature) => feature.height === LOW_COVER_HEIGHT_TILES),
      ).toBe(true);
      const sortedX = halfCovers.map((feature) => feature.x).sort((a, b) => a - b);
      const minX = sortedX[0];
      const maxX = sortedX[sortedX.length - 1];
      expect((maxX ?? 0) - (minX ?? 0), `${templateId}: par espaçado (tiles)`).toBeGreaterThanOrEqual(
        2,
      );
      for (const cover of halfCovers) {
        const solid = instantiated.solids.find((entry) => matchesRect(entry, cover));
        expect(solid, `${templateId}: cover sem sólido`).toBeDefined();
        expect(solid?.tile).toBe('wall');
        expect(solid?.halfCover).toBe(true);
        expect(solid?.height).toBe(LOW_COVER_HEIGHT_TILES);
      }
    }
  });

  it('collectSurfaces segmenta o piso em torno de obstáculos wall e ignora halfCover como superfície', () => {
    const solids: SectorSolid[] = [
      { x: 0, y: 0, width: 10 * TILE, height: TILE, tile: 'wall' },
      { x: 0, y: 9 * TILE, width: 10 * TILE, height: TILE, tile: 'floor' },
      { x: 4 * TILE, y: 8 * TILE, width: TILE, height: TILE, tile: 'wall' },
      {
        x: 6 * TILE,
        y: 9 * TILE - HALF_COVER_HEIGHT_PX,
        width: TILE,
        height: HALF_COVER_HEIGHT_PX,
        tile: 'wall',
        halfCover: true,
      },
      { x: 8 * TILE, y: 8 * TILE, width: TILE, height: TILE, tile: 'metal' },
    ];
    const surfaces = collectSurfaces(
      solids,
      { x: 0, y: 0, width: 10 * TILE, height: 10 * TILE },
      { minWidthPx: TILE, maxHeightPx: TILE },
    );

    const floorSurfaces = surfaces.filter((surface) => surface.y === 9 * TILE);
    expect(floorSurfaces).toEqual([
      { x: 0, y: 9 * TILE, width: 4 * TILE },
      { x: 5 * TILE, y: 9 * TILE, width: 5 * TILE },
    ]);
    expect(
      surfaces.some((surface) => surface.y === 9 * TILE - HALF_COVER_HEIGHT_PX),
      'halfCover não pode virar superfície caminhável',
    ).toBe(false);
  });
});

describe('P6.2/WP2/WP3 — hazards via features, proximidade e determinismo', () => {
  it('industrial com hazard_basin garante óleo + barril ancorados na bacia e respeitando portas/spawn', () => {
    let basinsChecked = 0;
    for (const seed of SEEDS) {
      const layout = layoutFor(seed, 'industrial');
      const hazards = planHazardProps(layout);
      for (const room of layout.rooms) {
        const basins = (room.features ?? []).filter(
          (feature) => feature.kind === 'hazard_basin',
        );
        if (basins.length === 0) {
          continue;
        }
        basinsChecked += 1;
        const roomHazards = hazards.filter((hazard) => hazard.roomId === room.id);
        const oils = roomHazards.filter((hazard) => hazard.kind === 'oil');
        const barrels = roomHazards.filter((hazard) => hazard.kind === 'barrel');
        expect(oils.length, `seed ${seed}/${room.id}: óleo`).toBeGreaterThanOrEqual(1);
        expect(barrels.length, `seed ${seed}/${room.id}: barril`).toBeGreaterThanOrEqual(1);

        for (const hazard of roomHazards.filter((entry) => entry.kind === 'oil' || entry.kind === 'barrel')) {
          expect(
            basins.some(
              (basin) => hazard.x >= basin.x && hazard.x <= basin.x + basin.width,
            ),
            `seed ${seed}/${room.id}/${hazard.id}: fora da bacia`,
          ).toBe(true);
          for (const doorway of room.doorways) {
            const center = doorway.x + doorway.width / 2;
            expect(
              Math.abs(center - hazard.x),
              `seed ${seed}/${room.id}/${hazard.id}: sobre porta`,
            ).toBeGreaterThanOrEqual(doorway.width / 2 + hazard.width / 2);
          }
          if (
            layout.spawn.y >= room.bounds.y &&
            layout.spawn.y <= room.bounds.y + room.bounds.height
          ) {
            expect(
              Math.abs(layout.spawn.x - hazard.x),
              `seed ${seed}/${room.id}/${hazard.id}: perto do spawn`,
            ).toBeGreaterThanOrEqual(160);
          }
        }
      }
    }
    expect(basinsChecked).toBeGreaterThan(0);
  });

  it('mall/metro/labs garantem a zona de bioma ancorada na hazard_basin', () => {
    const expectedKind: Record<'mall' | 'metro' | 'labs', BiomeHazardKind> = {
      mall: 'broken_glass',
      metro: 'electrified_water',
      labs: 'toxic_gas',
    };
    let basinsChecked = 0;

    for (const biome of ['mall', 'metro', 'labs'] as const) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const zones = generateBiomeHazardZones(layout);
        expect(generateBiomeHazardZones(layout), `${biome}/${seed}`).toEqual(zones);

        for (const room of layout.rooms) {
          const basins = (room.features ?? []).filter(
            (feature) => feature.kind === 'hazard_basin',
          );
          if (basins.length === 0) {
            continue;
          }
          basinsChecked += 1;
          const anchored = zones.filter(
            (zone) =>
              zone.roomId === room.id &&
              zone.kind === expectedKind[biome] &&
              basins.some(
                (basin) => zone.x >= basin.x && zone.x <= basin.x + basin.width,
              ),
          );
          expect(
            anchored.length,
            `${biome}/${seed}/${room.id}: zona de bioma sem âncora na bacia`,
          ).toBeGreaterThanOrEqual(1);
          for (const zone of anchored) {
            expect(zone.y).toBe(floorTopOf(room));
            expect(zone.biome).toBe(biome);
          }
        }
      }
    }
    expect(basinsChecked).toBeGreaterThan(0);
  });

  it('barris priorizam cobertura/gargalos e novos biomas ficam em 0–1 por sala tática', () => {
    const distances: number[] = [];
    let nonIndustrialBarrels = 0;
    let layoutsWithBarrel = 0;

    for (const biome of BIOMES) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const hazards = planHazardProps(layout);
        expect(planHazardProps(layout), `${biome}/${seed}`).toEqual(hazards);
        if (hazards.some((hazard) => hazard.kind === 'barrel')) {
          layoutsWithBarrel += 1;
        }

        for (const room of layout.rooms) {
          const barrels = hazards.filter(
            (hazard) => hazard.roomId === room.id && hazard.kind === 'barrel',
          );
          if (biome !== 'industrial') {
            expect(barrels.length, `${biome}/${seed}/${room.id}`).toBeLessThanOrEqual(1);
            if (barrels.length > 0) {
              nonIndustrialBarrels += 1;
              expect(
                ['hall', 'walkway', 'extraction', 'vault'],
                `${biome}/${seed}/${room.id}: ${room.kind}`,
              ).toContain(room.kind);
              expect(room.kind).not.toBe('spawn');
              expect(room.kind).not.toBe('corridor');
              expect(room.kind).not.toBe('shaft');
            }
          }
          if (barrels.length === 0) {
            continue;
          }
          const anchors: number[] = [];
          for (const feature of room.features ?? []) {
            if (feature.kind === 'cover' || feature.kind === 'niche') {
              anchors.push(feature.x, feature.x + feature.width);
            }
          }
          for (const doorway of room.doorways) {
            anchors.push(doorway.x, doorway.x + doorway.width);
          }
          if (anchors.length === 0) {
            continue;
          }
          for (const barrel of barrels) {
            distances.push(Math.min(...anchors.map((anchor) => Math.abs(anchor - barrel.x))));
          }
        }
      }
    }

    expect(layoutsWithBarrel).toBeGreaterThan(0);
    expect(nonIndustrialBarrels).toBeGreaterThan(0);
    expect(distances.length).toBeGreaterThan(0);
    const sorted = [...distances].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? Number.POSITIVE_INFINITY;
    const withinTwoTiles = distances.filter((distance) => distance <= 2 * TILE).length;
    expect(median).toBeLessThanOrEqual(TILE);
    expect(withinTwoTiles / distances.length).toBeGreaterThanOrEqual(0.75);
    expect(distances.some((distance) => distance <= TILE)).toBe(true);
  });
});
