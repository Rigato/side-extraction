import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BIOMES,
  BIOME_IDS,
  biomeOf,
  getBiomeDefinition,
  hazardPropsForBiome,
  isBiomeId,
  lootProfileForBiome,
  parallaxKeysForBiome,
  populationProfileForBiome,
  propsForBiome,
  spawnFlagsForBiome,
  tileKeysForBiome,
  unlockForBiome,
  type BiomeId,
} from '../src/shared/biomes';
import { profileForLootTable } from '../src/shared/lootCrateProfile';
import { buildSectorGraph } from '../src/shared/procgen/graphBuilder';
import { MAX_SECTOR_ATTEMPTS, buildSector, buildSectorAttempt } from '../src/shared/procgen/sectorBuilder';
import { TILE_SIZE } from '../src/shared/procgen/roomTemplates';
import { validateLayout } from '../src/shared/procgen/validation';
import { solidTileKind, type SectorLayout, type SectorRoom, type SectorSolid } from '../src/shared/sector';
import { SECTOR_FIXTURE } from './fixtures/etapa3';

const TILE = TILE_SIZE;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CATALOG = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
) as {
  assets: Record<string, { width: number; height: number; available?: boolean }>;
};

const SEEDS = [1, 7, 14, 29, 42, 101, 4242, 20261209] as const;
const BIOME_SEEDS: readonly BiomeId[] = BIOME_IDS;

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

function mainRooms(layout: SectorLayout): SectorRoom[] {
  return layout.rooms.filter((room) => !room.id.startsWith('stitch-'));
}

function elevatedDoorwayRooms(layout: SectorLayout): SectorRoom[] {
  return mainRooms(layout).filter((room) => {
    const floorTop = room.bounds.y + room.bounds.height - TILE;
    return room.doorways.some((doorway) => floorTop - (doorway.y + doorway.height) >= 3 * TILE);
  });
}

function expectedTextureKey(solid: SectorSolid, biome: BiomeId): string {
  const keys = tileKeysForBiome(biome);
  switch (solidTileKind(solid)) {
    case 'floor':
      return keys.floor;
    case 'wall':
    case 'fragile':
      return keys.wall;
    case 'metal':
      return keys.platform;
    default:
      return keys.wall;
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Hashes do JSON exato de `buildSector(seed)` no novo level design P4-B +
 * WP4.9 (malha 2×5 com ciclos, escotilhas verticais, extrações multi-topologia
 * e caixotes temáticos com posicionamento variado em plataformas/nichos).
 * O baseline segue congelando o caminho padrão/industrial byte a byte.
 */
// P5.2: baseline industrial atualizado de forma intencional — BUG #8 passou a
// incluir o sufixo da seed/contentSeed nos ids de container e o Item #7 passou
// a marcar `isVaultRoom` nos containers da sala do cofre.
// P6.2: baseline atualizado de forma intencional — metadados `theme`/
// `stitchProfile`, meia-cobertura 34 px, folhas elevadas espelháveis por seed,
// cobertura de piso, grapple_lane, barris/hazards ancorados em `hazard_basin`,
// `facing` para a entrada e recompensa garantida atrás de frágil.
// P6.5/WP1: baseline atualizado após remover coberturas sólidas sobre
// plataformas `metal` dos templates (mudança intencional de layout).
const INDUSTRIAL_BASELINE: Readonly<Record<number, string>> = {
  1: '75bf1cf8245e207115165df94411f736a99281e69e2011e756994c8750111f7f',
  7: '5226629b379c29379e0468bb1e00696718658cfb3476196738eb5db33b31862e',
  42: 'e06591b4681a972a5f1287402275d75895dadf644bc780d52be6eb9ecc728cd0',
  4242: '5decef90c32323eb5423eb6cfcc68d40f615ed634fa5b51d67a0cc9ff29a6336',
  20261209: 'b9917d5049ec920401559fb79bea62b2d2aa80b77ea9cfd655f00fda5ad78bdb',
};

describe('metadados dos biomas', () => {
  it('declara os 4 biomas com identidade, perigo e hazards', () => {
    expect(BIOME_IDS).toEqual(['industrial', 'mall', 'metro', 'labs']);

    const names = new Set<string>();
    const dangerLevels: number[] = [];
    for (const biome of BIOME_IDS) {
      const definition = BIOMES[biome];
      expect(definition.id).toBe(biome);
      expect(definition.name.length).toBeGreaterThan(0);
      expect(definition.subtitle.length).toBeGreaterThan(0);
      expect(definition.lootSummary.length).toBeGreaterThan(0);
      expect(definition.hazards.length).toBeGreaterThan(0);
      expect(isBiomeId(definition.id)).toBe(true);
      expect(isBiomeId('unknown')).toBe(false);
      names.add(definition.name);
      dangerLevels.push(definition.dangerLevel);
    }

    expect(names.size).toBe(BIOME_IDS.length);
    expect([...dangerLevels].sort()).toEqual([1, 2, 3, 4]);
    expect(BIOME_IDS.map((id) => BIOMES[id].dangerLevel)).toEqual([1, 2, 3, 4]);
    expect(BIOMES.industrial.hazards).toEqual(
      expect.arrayContaining(['fire', 'oil']),
    );
    expect(BIOMES.metro.hazards).toContain('electrified_water');
    expect(BIOMES.labs.hazards).toContain('toxic_gas');
  });

  it('expõe as chaves de tile, parallax, props e fx corretas do catálogo', () => {
    const expectedTiles: Record<BiomeId, { floor: string; wall: string; platform: string }> = {
      industrial: {
        floor: 'tile_industrial_floor',
        wall: 'tile_industrial_wall',
        platform: 'tile_metal_platform',
      },
      mall: { floor: 'tile_mall_floor', wall: 'tile_mall_wall', platform: 'tile_mall_platform' },
      metro: {
        floor: 'tile_metro_floor',
        wall: 'tile_metro_wall',
        platform: 'tile_metro_platform',
      },
      labs: { floor: 'tile_labs_floor', wall: 'tile_labs_wall', platform: 'tile_labs_platform' },
    };
    const expectedParallax: Record<BiomeId, readonly string[]> = {
      industrial: ['bg_industrial_pipes', 'bg_industrial_machinery', 'bg_industrial_arches'],
      mall: ['bg_mall_storefront'],
      metro: ['bg_metro_tunnel'],
      labs: ['bg_labs_containment'],
    };

    for (const biome of BIOME_IDS) {
      const definition = getBiomeDefinition(biome);
      expect(tileKeysForBiome(biome)).toMatchObject(expectedTiles[biome]);
      expect(parallaxKeysForBiome(biome)).toEqual(expectedParallax[biome]);
      expect(propsForBiome(biome)).toEqual(definition.props);
      expect(propsForBiome(biome).length).toBeGreaterThan(0);
      expect(hazardPropsForBiome(biome)).toEqual(definition.hazardProps);

      for (const key of [
        expectedTiles[biome].floor,
        expectedTiles[biome].wall,
        expectedTiles[biome].platform,
        ...definition.parallaxKeys,
        ...definition.props,
        ...definition.hazardProps,
        ...definition.ambientFxKeys,
        ...(definition.tiles.floorVariant ? [definition.tiles.floorVariant] : []),
        ...(definition.tiles.wallVariant ? [definition.tiles.wallVariant] : []),
      ]) {
        const entry = CATALOG.assets[key];
        expect(entry, `${biome}: chave ausente no catálogo: ${key}`).toBeDefined();
        expect(entry?.available, `${biome}: asset indisponível: ${key}`).not.toBe(false);
      }
      const floor = CATALOG.assets[expectedTiles[biome].floor];
      expect(floor?.width).toBe(48);
      expect(floor?.height).toBe(48);
    }
  });

  it('declara requisito de desbloqueio P5.3 (3/7/12 extrações ou 1.800/4.200/8.500 CR)', () => {
    expect(unlockForBiome('industrial')).toMatchObject({ extractions: 0, costCr: 0, mode: 'free' });
    expect(unlockForBiome('mall')).toMatchObject({
      extractions: 3,
      costCr: 1800,
      mode: 'either',
      label: 'Extraia 3 vezes ou pague 1.800 CR',
    });
    expect(unlockForBiome('metro')).toMatchObject({
      extractions: 7,
      costCr: 4200,
      mode: 'either',
      label: 'Extraia 7 vezes ou pague 4.200 CR',
    });
    expect(unlockForBiome('labs')).toMatchObject({
      extractions: 12,
      costCr: 8500,
      mode: 'either',
      label: 'Extraia 12 vezes ou pague 8.500 CR',
    });
    for (const biome of ['mall', 'metro', 'labs'] as const) {
      const unlock = unlockForBiome(biome);
      expect(unlock.extractions).toBeGreaterThan(0);
      expect(unlock.costCr).toBeGreaterThan(0);
      expect(unlock.mode).toBe('either');
      expect(unlock.label.length).toBeGreaterThan(0);
    }
    expect(BIOMES.mall.unlock.label).toContain('3 vezes');
    expect(BIOMES.metro.unlock.label).toContain('7 vezes');
    expect(BIOMES.labs.unlock.label).toContain('12 vezes');
  });

  it('declara população/arquétipos/loot por bioma e flags de spawn coerentes', () => {
    for (const biome of BIOME_IDS) {
      const profile = populationProfileForBiome(biome);
      expect(profile).toBe(BIOMES[biome].population);
      expect(profile.archetypes.length).toBeGreaterThan(0);

      const allowed = new Set(profile.archetypes);
      for (const archetype of [
        ...profile.vaultArchetypes,
        ...profile.extractionArchetypes,
        ...Object.values(profile.weights).flatMap((entries) =>
          entries.map((entry) => entry.archetypeId),
        ),
      ]) {
        expect(allowed.has(archetype), `${biome}: arquétipo fora de allowed ${archetype}`).toBe(true);
      }
      for (const entries of Object.values(profile.weights)) {
        for (const entry of entries) {
          expect(entry.weight).toBeGreaterThan(0);
        }
      }

      const loot = lootProfileForBiome(biome);
      expect(loot.commonTableId).toBe('common_crate');
      expect(loot.rareTableId).toBe('rare_crate');
      expect(loot.vaultTableId).toBe('vault_crate');
      expect(loot.keycardTableId).toBe('keycard_crate');
      expect(loot.guaranteedVaultItem).toBe('loot_electronics');
      const biasSum = Object.values(loot.bias).reduce((sum, value) => sum + value, 0);
      expect(biasSum).toBeCloseTo(1, 5);
      expect(loot.focus.length).toBeGreaterThan(0);
    }

    expect(populationProfileForBiome('industrial').archetypes).toEqual(['scavenger', 'corporate']);
    expect(populationProfileForBiome('mall').archetypes).toEqual(['scavenger', 'corporate']);
    expect(populationProfileForBiome('metro').archetypes).toEqual(
      expect.arrayContaining(['scavenger', 'corporate', 'mutant_stalker', 'mutant_brute']),
    );
    expect(populationProfileForBiome('labs').archetypes).toEqual(
      expect.arrayContaining(['corporate', 'researcher', 'heavy', 'mutant_stalker', 'mutant_brute']),
    );

    expect(spawnFlagsForBiome('industrial')).toMatchObject({
      scavengers: true,
      corporates: true,
      mutants: false,
      researchers: false,
      heavies: false,
    });
    expect(spawnFlagsForBiome('metro').mutants).toBe(true);
    expect(spawnFlagsForBiome('labs')).toMatchObject({
      researchers: true,
      heavies: true,
      mutants: true,
    });
    expect(lootProfileForBiome('mall').bias.commercial).toBeGreaterThan(0.3);
    expect(lootProfileForBiome('mall').bias.electronics).toBeGreaterThan(0.2);
    expect(lootProfileForBiome('labs').rarity).toBe('high');
    expect(lootProfileForBiome('labs').bias.electronics).toBeGreaterThan(0.4);
  });

  it('resolve biomeOf com default industrial para layouts legados', () => {
    expect(biomeOf(SECTOR_FIXTURE)).toBe('industrial');
    expect(biomeOf({ biome: undefined })).toBe('industrial');
    for (const biome of BIOME_IDS) {
      expect(biomeOf({ biome })).toBe(biome);
    }
  });
});

describe('determinismo multi-bioma', () => {
  it('mesma seed + bioma ⇒ layout deep-equal; sem estado global entre chamadas', () => {
    for (const seed of SEEDS) {
      for (const biome of BIOME_SEEDS) {
        const first = buildSector(seed, biome);
        buildSector(seed + 999, biome === 'industrial' ? 'mall' : 'industrial');
        const second = buildSector(seed, biome);
        expect(JSON.stringify(second), `${biome}/${seed}`).toBe(JSON.stringify(first));
        expect(second, `${biome}/${seed}`).toEqual(first);
      }
    }
  });

  it('mesma seed em biomas diferentes gera layouts diferentes', () => {
    for (const seed of SEEDS) {
      const signatures = BIOME_SEEDS.map((biome) => JSON.stringify(layoutFor(seed, biome)));
      expect(new Set(signatures).size, `seed ${seed}`).toBe(BIOME_SEEDS.length);
    }
  });

  it('seeds diferentes geram layouts diferentes em cada bioma', () => {
    for (const biome of BIOME_SEEDS) {
      const signatures = new Set(
        SEEDS.map((seed) => JSON.stringify(layoutFor(seed, biome))),
      );
      expect(signatures.size, biome).toBe(SEEDS.length);
    }
  });

  it('carrega o bioma no layout e reproduz no round-trip da seed', () => {
    for (const seed of [7, 42]) {
      for (const biome of BIOME_SEEDS) {
        const layout = layoutFor(seed, biome);
        expect(biomeOf(layout)).toBe(biome);
        if (biome === 'industrial') {
          expect(layout.biome).toBeUndefined();
        } else {
          expect(layout.biome).toBe(biome);
        }
        const again = buildSector(layout.seed, biome);
        expect(JSON.stringify(again), `${biome}/${seed}`).toBe(JSON.stringify(layout));
      }
    }
  });

  it('buildSectorAttempt é determinístico por (seed, bioma)', () => {
    for (const biome of BIOME_SEEDS) {
      const first = buildSectorAttempt(42, biome);
      const second = buildSectorAttempt(42, biome);
      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      expect(biomeOf(first)).toBe(biome);
    }
    expect(MAX_SECTOR_ATTEMPTS).toBeGreaterThanOrEqual(16);
  });
});

describe('industrial inalterado vs baseline', () => {
  it('buildSector(seed) e buildSector(seed, "industrial") são byte a byte iguais ao baseline', () => {
    for (const [seedText, hash] of Object.entries(INDUSTRIAL_BASELINE)) {
      const seed = Number(seedText);
      const legacy = buildSector(seed);
      const explicit = buildSector(seed, 'industrial');

      expect(legacy.biome).toBeUndefined();
      expect(JSON.stringify(explicit)).toBe(JSON.stringify(legacy));
      expect(sha256(JSON.stringify(legacy)), `seed ${seed}`).toBe(hash);
    }
  });
});

describe('validação e conteúdo dos 4 biomas', () => {
  it('todos os biomas validam spawn, extração, cofre, keycard e frágeis em várias seeds', () => {
    for (const biome of BIOME_SEEDS) {
      const profile = populationProfileForBiome(biome);
      const allowed = new Set<string>(profile.archetypes);

      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const result = validateLayout(layout);
        expect(result.valid, `${biome}/${seed}: ${result.violations.map((v) => v.code).join(',')}`).toBe(true);
        expect(result.violations).toEqual([]);

        expect(layout.extractionPoints).toHaveLength(2);
        expect(layout.rooms.filter((room) => room.kind === 'spawn')).toHaveLength(1);
        expect(layout.rooms.filter((room) => room.kind === 'vault')).toHaveLength(1);
        expect(layout.containers.filter((container) => container.tableId === 'vault_crate')).toHaveLength(1);
        expect(layout.containers.filter((container) => container.tableId === 'keycard_crate')).toHaveLength(1);
        const themedContainers = layout.containers.filter(
          (container) =>
            container.tableId !== 'vault_crate' && container.tableId !== 'keycard_crate',
        );
        expect(themedContainers.length).toBeGreaterThanOrEqual(3);
        for (const container of themedContainers) {
          const profile = profileForLootTable(container.tableId);
          expect(profile, `${biome}/${seed}/${container.id}`).not.toBeNull();
          expect(container.profileId, `${biome}/${seed}/${container.id}`).toBe(profile?.id);
          expect(container.title, `${biome}/${seed}/${container.id}`).toBe(profile?.title);
          expect(container.textureKey, `${biome}/${seed}/${container.id}`).toBe(
            profile?.textureKey,
          );
        }

        for (const enemy of layout.enemySpawns) {
          expect(allowed.has(enemy.archetypeId), `${biome}/${seed}: ${enemy.archetypeId}`).toBe(true);
        }
        if (biome === 'industrial' || biome === 'mall') {
          expect(
            layout.enemySpawns.every(
              (enemy) => enemy.archetypeId === 'scavenger' || enemy.archetypeId === 'corporate',
            ),
          ).toBe(true);
        }
        if (biome === 'metro') {
          expect(
            layout.enemySpawns.some(
              (enemy) =>
                enemy.archetypeId === 'mutant_stalker' || enemy.archetypeId === 'mutant_brute',
            ),
            `metro/${seed}: esperava mutantes`,
          ).toBe(true);
        }
        if (biome === 'labs') {
          expect(layout.enemySpawns.some((enemy) => enemy.archetypeId === 'researcher')).toBe(true);
          expect(layout.enemySpawns.some((enemy) => enemy.archetypeId === 'heavy')).toBe(true);
          expect(layout.enemySpawns.some((enemy) => enemy.archetypeId === 'scavenger')).toBe(false);
        }
      }
    }
  });

  it('novos biomas carregam textureKey coerente e o industrial mantém o contrato legado', () => {
    for (const biome of BIOME_SEEDS) {
      for (const seed of [7, 42, 4242]) {
        const layout = layoutFor(seed, biome);
        for (const solid of layout.solids) {
          if (biome === 'industrial') {
            expect(solid.textureKey).toBeUndefined();
            continue;
          }
          expect(solid.textureKey, `${biome}/${seed}`).toBe(expectedTextureKey(solid, biome));
        }
        for (const room of layout.rooms) {
          for (const solid of room.solids) {
            if (biome === 'industrial') {
              continue;
            }
            expect(solid.textureKey).toBe(expectedTextureKey(solid, biome));
          }
        }
      }
    }
  });
});

describe('estrutura distinta por bioma', () => {
  it('mall: salas amplas com até quatro andares de mezaninos/plataformas largas', () => {
    for (const seed of SEEDS) {
      const layout = layoutFor(seed, 'mall');
      const rooms = mainRooms(layout);
      const mezzanineRooms = rooms.filter(
        (room) =>
          room.solids.filter(
            (solid) =>
              solid.tile === 'metal' &&
              solid.width >= 4 * TILE &&
              solid.height <= TILE,
          ).length >= 2,
      );
      expect(mezzanineRooms.length, `mall/${seed}`).toBeGreaterThanOrEqual(1);

      const widest = Math.max(...rooms.map((room) => room.bounds.width));
      expect(widest / TILE).toBeGreaterThanOrEqual(20);

      const metalKeys = new Set(
        layout.solids.filter((solid) => solid.tile === 'metal').map((solid) => solid.textureKey),
      );
      expect([...metalKeys]).toContain('tile_mall_platform');
    }

    const mallGraphTemplates = SEEDS.flatMap((seed) =>
      buildSectorGraph(seed, 'mall').nodes.map((node) => node.templateId),
    );
    expect(mallGraphTemplates).toContain('shop_room');
  });

  it('metro: corredores longos, sem poços e com pouca verticalidade', () => {
    for (const seed of SEEDS) {
      const layout = layoutFor(seed, 'metro');
      const rooms = mainRooms(layout);

      expect(rooms.some((room) => room.kind === 'shaft'), `metro/${seed}`).toBe(false);
      for (const room of rooms) {
        expect(room.bounds.height / TILE, `metro/${seed}/${room.id} altura`).toBeLessThanOrEqual(12);
        if (room.kind === 'corridor') {
          expect(room.bounds.height, `metro/${seed}/${room.id} corredor`).toBe(4 * TILE);
          expect(room.bounds.width / TILE, `metro/${seed}/${room.id} comprimento`).toBeGreaterThanOrEqual(14);
        }
      }
      expect(rooms.some((room) => room.kind === 'corridor')).toBe(true);

      // P6.2: `ambush_u` tem varandas laterais (mesmo nível) e `gallery_split`
      // pode ter `grapple_lane`; medimos mezaninos reais (features
      // platform/bridge largas em níveis distintos), ignorando `grapple_lane`
      // e patamares de porta.
      const stackedMezzanines = rooms.filter((room) => {
        const levels = new Set<number>();
        for (const feature of room.features ?? []) {
          if (feature.kind !== 'platform' && feature.kind !== 'bridge') {
            continue;
          }
          if (feature.width < 4 * TILE) {
            continue;
          }
          levels.add(feature.y);
        }
        return levels.size >= 2;
      });
      expect(stackedMezzanines).toEqual([]);
    }
  });

  it('labs: 12 salas modulares, mais salas/portas elevadas e arquétipos técnicos', () => {
    for (const seed of SEEDS) {
      const layout = layoutFor(seed, 'labs');
      const rooms = mainRooms(layout);
      expect(rooms, `labs/${seed}`).toHaveLength(12);
      expect(elevatedDoorwayRooms(layout).length, `labs/${seed}`).toBeGreaterThanOrEqual(2);
      expect(
        layout.rooms.some((room) =>
          room.doorways.some((door) => door.side === 'top' || door.side === 'bottom'),
        ),
        `labs/${seed}: esperava escotilhas verticais`,
      ).toBe(true);
      expect(Math.max(...rooms.map((room) => room.bounds.width / TILE))).toBeLessThanOrEqual(16);
    }

    for (const seed of SEEDS) {
      const graph = buildSectorGraph(seed, 'labs');
      expect(graph.nodes).toHaveLength(12);
      expect(graph.nodes.filter((node) => node.role === 'optional')).toHaveLength(3);
    }
  });
});
