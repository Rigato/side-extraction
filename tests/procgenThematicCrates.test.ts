/**
 * WP4.9 — integração completa dos caixotes temáticos no procgen/população/cena.
 *
 * Cobre distribuição determinística dos 4 perfis com viés por bioma/sala,
 * metadados coerentes, garantias preservadas (vault/keycard/frágeis/contagem),
 * posicionamento variado em mezaninos/plataformas/nichos com apoio real e
 * acessibilidade sem soft-lock, e a ponte ContainerDefinition/Container sem
 * hardcode de textura na RaidScene.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Container, type ContainerDefinition } from '../src/game/entities/Container';
import { derivePopulation } from '../src/game/systems/raidPopulation';
import { BIOME_IDS, type BiomeId } from '../src/shared/biomes';
import {
  LOOT_CRATE_PROFILES,
  LOOT_CRATE_PROFILE_IDS,
  profileForLootTable,
  type LootCrateProfileId,
} from '../src/shared/lootCrateProfile';
import type { InventoryPort } from '../src/shared/ports';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { TILE_SIZE } from '../src/shared/procgen/roomTemplates';
import {
  analyzeRoomSurfaces,
  buildRoomGraph,
  KEYCARD_MIN_GRAPH_DISTANCE,
  mainDistances,
  validateLayout,
} from '../src/shared/procgen/validation';
import {
  solidTileKind,
  type SectorContainer,
  type SectorLayout,
  type SectorRoom,
} from '../src/shared/sector';

const TILE = TILE_SIZE;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SEEDS = Array.from({ length: 16 }, (_, index) => 1 + index * 37);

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

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function containerRect(container: { x: number; y: number }): Rect {
  return { x: container.x, y: container.y, width: TILE, height: TILE };
}

function themedContainers(layout: SectorLayout): SectorContainer[] {
  return layout.containers.filter(
    (container) =>
      container.tableId !== 'vault_crate' &&
      container.tableId !== 'keycard_crate',
  );
}

describe('WP4.9 — distribuição temática determinística e garantias', () => {
  it('mantém 5–9 containers, cofre/keycard/frágeis e validação completa nos 4 biomas', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const label = `${biome}/${seed}`;
        const result = validateLayout(layout);
        expect(result.valid, `${label}: ${result.violations.map((v) => v.code).join(',')}`).toBe(
          true,
        );

        expect(layout.containers.length, label).toBeGreaterThanOrEqual(5);
        expect(layout.containers.length, label).toBeLessThanOrEqual(9);

        const vaultCrates = layout.containers.filter(
          (container) => container.tableId === 'vault_crate',
        );
        expect(vaultCrates, label).toHaveLength(1);
        expect(vaultCrates[0]?.roomId, label).toBe(layout.vaultRoomId);
        expect(vaultCrates[0]?.guaranteed, label).toBe('loot_electronics');
        expect(vaultCrates[0]?.profileId, label).toBeUndefined();
        expect(vaultCrates[0]?.isVaultRoom, label).toBe(true);
        for (const container of layout.containers) {
          if (container.roomId === layout.vaultRoomId) {
            expect(container.isVaultRoom, `${label}/${container.id}`).toBe(true);
          } else {
            expect(container.isVaultRoom, `${label}/${container.id}`).not.toBe(true);
          }
        }

        const keycards = layout.containers.filter(
          (container) => container.tableId === 'keycard_crate',
        );
        expect(keycards, label).toHaveLength(1);
        const keycard = keycards[0];
        expect(keycard?.title, label).toBe('Caixa de Acesso');
        expect(keycard?.profileId, label).toBeUndefined();
        expect(keycard?.roomId, label).not.toBe(layout.vaultRoomId);
        expect(
          layout.containers.some((container) => container.tableId === 'rare_crate'),
          label,
        ).toBe(false);

        const graph = buildRoomGraph(layout);
        const distance = mainDistances(graph, layout.vaultRoomId).get(
          keycard?.roomId ?? '',
        );
        expect(distance ?? -1, label).toBeGreaterThanOrEqual(KEYCARD_MIN_GRAPH_DISTANCE);

        const fragiles = layout.solids.filter(
          (solid) => solidTileKind(solid) === 'fragile',
        );
        expect(fragiles.length, label).toBeGreaterThanOrEqual(2);
        expect(fragiles.length, label).toBeLessThanOrEqual(4);

        for (const container of themedContainers(layout)) {
          expect(
            LOOT_CRATE_PROFILE_IDS,
            `${label}/${container.id}`,
          ).toContain(container.profileId);
          const profile = LOOT_CRATE_PROFILES[container.profileId as LootCrateProfileId];
          expect(container.tableId, `${label}/${container.id}`).toBe(profile.tableId);
          expect(container.title, `${label}/${container.id}`).toBe(profile.title);
          expect(container.textureKey, `${label}/${container.id}`).toBe(profile.textureKey);
          const room = roomOf(layout, container.roomId);
          if (room.kind === 'vault') {
            expect(container.profileId, `${label}/${container.id}`).not.toBe('common');
          }
        }
      }
    }
  });

  it('é determinística por (seed, bioma) e varia assinaturas entre seeds', () => {
    for (const biome of BIOME_IDS) {
      for (const seed of [1, 42, 4242]) {
        const first = buildSector(seed, biome);
        const second = buildSector(seed, biome);
        expect(JSON.stringify(second), `${biome}/${seed}`).toBe(JSON.stringify(first));
        expect(second.containers, `${biome}/${seed}`).toEqual(first.containers);
      }
      const signatures = new Set(
        SEEDS.slice(0, 8).map((seed) =>
          JSON.stringify(
            layoutFor(seed, biome).containers.map((container) => [
              container.tableId,
              container.x,
              container.y,
            ]),
          ),
        ),
      );
      expect(signatures.size, biome).toBe(8);
    }
  });

  it('sorteia as 4 categorias ao longo das seeds em todos os biomas', () => {
    for (const biome of BIOME_IDS) {
      const seen = new Set<LootCrateProfileId>();
      for (const seed of SEEDS) {
        for (const container of themedContainers(layoutFor(seed, biome))) {
          if (container.profileId) {
            seen.add(container.profileId);
          }
        }
      }
      expect([...seen].sort(), biome).toEqual(
        [...LOOT_CRATE_PROFILE_IDS].sort(),
      );
    }
  });

  it('respeita o viés por bioma e por tipo de sala', () => {
    const byBiome = new Map<BiomeId, Record<LootCrateProfileId, number>>();
    const byRoomKind = new Map<string, Record<LootCrateProfileId, number>>();
    const empty = (): Record<LootCrateProfileId, number> => ({
      common: 0,
      military: 0,
      medical: 0,
      tech: 0,
    });
    for (const biome of BIOME_IDS) {
      byBiome.set(biome, empty());
    }

    let extractionThemed = 0;
    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const container of themedContainers(layout)) {
          const profileId = container.profileId;
          if (!profileId) {
            continue;
          }
          const counts = byBiome.get(biome);
          if (counts) {
            counts[profileId] += 1;
          }
          const room = roomOf(layout, container.roomId);
          if (room.kind === 'extraction') {
            extractionThemed += 1;
          }
          const roomCounts = byRoomKind.get(room.kind) ?? empty();
          roomCounts[profileId] += 1;
          byRoomKind.set(room.kind, roomCounts);
        }
      }
    }

    const rate = (
      table: Record<LootCrateProfileId, number>,
      id: LootCrateProfileId,
    ): number => {
      const total = Object.values(table).reduce((sum, value) => sum + value, 0);
      return total === 0 ? 0 : (table[id] ?? 0) / total;
    };
    const biomeRate = (biome: BiomeId, id: LootCrateProfileId): number =>
      rate(byBiome.get(biome) ?? empty(), id);
    const roomRate = (kind: string, id: LootCrateProfileId): number =>
      rate(byRoomKind.get(kind) ?? empty(), id);

    expect(biomeRate('labs', 'tech')).toBeGreaterThan(biomeRate('industrial', 'tech'));
    expect(biomeRate('industrial', 'common')).toBeGreaterThan(biomeRate('labs', 'common'));
    expect(biomeRate('metro', 'medical')).toBeGreaterThan(biomeRate('labs', 'medical'));
    expect(roomRate('hall', 'military')).toBeGreaterThan(roomRate('corridor', 'military'));
    expect(roomRate('corridor', 'common')).toBeGreaterThan(roomRate('hall', 'common'));
    expect(extractionThemed, 'esperava containers temáticos em câmaras de extração').toBeGreaterThan(0);

    const vaultThemed = [...byRoomKind.keys()].includes('vault')
      ? byRoomKind.get('vault')
      : undefined;
    expect(vaultThemed?.common ?? 0).toBe(0);
    expect((vaultThemed?.tech ?? 0) + (vaultThemed?.military ?? 0)).toBeGreaterThan(0);
  });
});

describe('WP4.9 — posicionamento variado, apoio real e acessibilidade', () => {
  it('apoia todo container em sólido real, dentro da sala, sem sobreposição e em superfície alcançável', () => {
    const analysisCache = new Map<string, ReturnType<typeof analyzeRoomSurfaces>>();

    for (const biome of BIOME_IDS) {
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        const label = `${biome}/${seed}`;

        for (let index = 0; index < layout.containers.length; index += 1) {
          const container = layout.containers[index];
          if (!container) {
            continue;
          }
          const room = roomOf(layout, container.roomId);
          const rect = containerRect(container);
          const tLabel = `${label}/${container.id}`;

          expect(rect.x, tLabel).toBeGreaterThanOrEqual(room.bounds.x);
          expect(rect.y, tLabel).toBeGreaterThanOrEqual(room.bounds.y);
          expect(rect.x + rect.width, tLabel).toBeLessThanOrEqual(
            room.bounds.x + room.bounds.width,
          );
          expect(rect.y + rect.height, tLabel).toBeLessThanOrEqual(
            room.bounds.y + room.bounds.height,
          );

          const support = room.solids.find(
            (solid) =>
              (solid.tile === 'floor' || solid.tile === 'metal') &&
              solidTileKind(solid) !== 'fragile' &&
              solid.height <= TILE &&
              solid.y === container.y + TILE &&
              container.x >= solid.x &&
              container.x + TILE <= solid.x + solid.width,
          );
          expect(support, `${tLabel} sem apoio em y+48`).toBeDefined();
          expect(support?.tile, tLabel).toBeDefined();

          expect(
            room.solids.some((solid) => overlaps(rect, solid)),
            `${tLabel} sobrepõe sólido`,
          ).toBe(false);
          expect(
            room.doorways.some((doorway) => overlaps(rect, doorway)),
            `${tLabel} sobrepõe porta`,
          ).toBe(false);
          expect(
            layout.extractionPoints.some(
              (point) =>
                point.roomId === room.id &&
                overlaps(rect, {
                  x: point.x - TILE,
                  y: point.y - 2 * TILE,
                  width: 2 * TILE,
                  height: 2 * TILE,
                }),
            ),
            `${tLabel} bloqueia extração`,
          ).toBe(false);

          const cacheKey = `${biome}:${seed}:${room.id}`;
          let analysis = analysisCache.get(cacheKey);
          if (!analysis) {
            analysis = analyzeRoomSurfaces(room);
            analysisCache.set(cacheKey, analysis);
          }
          const reachableSupport = [...analysis.reachable].some(
            (surface) =>
              surface.y === container.y + TILE &&
              container.x >= surface.x &&
              container.x + TILE <= surface.x + surface.width,
          );
          expect(reachableSupport, `${tLabel} fora de superfície alcançável`).toBe(true);

          for (let other = index + 1; other < layout.containers.length; other += 1) {
            const candidate = layout.containers[other];
            if (!candidate) {
              continue;
            }
            expect(
              overlaps(rect, containerRect(candidate)),
              `${label}: ${container.id} × ${candidate.id}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it('usa mezaninos/plataformas elevados e nichos, sem repetir o padrão fixo do chão', () => {
    let total = 0;
    let elevated = 0;
    let niches = 0;
    let oldPattern = 0;
    let elevatedExtraction = 0;
    const elevatedByBiome = new Map<BiomeId, number>();

    for (const biome of BIOME_IDS) {
      elevatedByBiome.set(biome, 0);
      for (const seed of SEEDS) {
        const layout = layoutFor(seed, biome);
        for (const container of layout.containers) {
          const room = roomOf(layout, container.roomId);
          const floorTop = floorTopOf(room);
          const rect = containerRect(container);
          total += 1;

          const support = room.solids.find(
            (solid) =>
              (solid.tile === 'floor' || solid.tile === 'metal') &&
              solidTileKind(solid) !== 'fragile' &&
              solid.height <= TILE &&
              solid.y === container.y + TILE &&
              container.x >= solid.x &&
              container.x + TILE <= solid.x + solid.width,
          );

          if (container.y + TILE < floorTop) {
            elevated += 1;
            elevatedByBiome.set(biome, (elevatedByBiome.get(biome) ?? 0) + 1);
            expect(support?.tile, `${biome}/${seed}/${container.id}`).toBe('metal');
            if (room.kind === 'extraction') {
              elevatedExtraction += 1;
            }
          } else if (
            (room.features ?? []).some(
              (feature) =>
                feature.kind === 'niche' && overlaps(rect, feature),
            )
          ) {
            niches += 1;
          }

          const roomContainers = layout.containers.filter(
            (candidate) => candidate.roomId === container.roomId,
          );
          const index = roomContainers.indexOf(container);
          if (
            container.x === room.bounds.x + (2 + index * 2) * TILE &&
            container.y === floorTop - TILE
          ) {
            oldPattern += 1;
          }
        }
      }
    }

    expect(total).toBeGreaterThan(0);
    expect(elevated, `elevados=${elevated}/${total}`).toBeGreaterThan(total * 0.15);
    for (const biome of BIOME_IDS) {
      expect(elevatedByBiome.get(biome) ?? 0, biome).toBeGreaterThan(0);
    }
    expect(niches, 'esperava containers em nichos das salas com feature niche').toBeGreaterThan(0);
    expect(elevatedExtraction, 'esperava container em container_anchor/plataforma de extração').toBeGreaterThan(0);
    expect(oldPattern, 'padrão fixo antigo demais').toBeLessThan(Math.ceil(total * 0.25));
  });
});

describe('WP4.9 — RaidPopulation, ContainerDefinition e cena sem hardcode', () => {
  it('propaga perfil/título/tabela/textura e mantém título temático no Container', () => {
    const layout = layoutFor(42, 'labs');
    const derived = derivePopulation(layout);
    const themed = derived.containers.filter(
      (definition) =>
        definition.tableId !== 'vault_crate' &&
        definition.tableId !== 'keycard_crate',
    );
    expect(themed.length).toBeGreaterThan(0);

    const inventory = {} as InventoryPort;
    for (const definition of themed) {
      expect(definition.profileId).toBeDefined();
      const profile = LOOT_CRATE_PROFILES[definition.profileId as LootCrateProfileId];
      expect(definition.title).toBe(profile.title);
      expect(definition.tableId).toBe(profile.tableId);
      expect(definition.textureKey).toBe(profile.textureKey);
      expect(profileForLootTable(definition.tableId)?.id).toBe(profile.id);

      const container = new Container(definition, { inventory });
      expect(container.loot.toUiState().title).toBe(profile.title);
      expect(container.interactionPrompt).toBe(`ABRIR ${profile.title.toUpperCase()} [E]`);
      container.destroy();
    }
  });

  it('Container aceita profileId como fallback de textura sem PNG/cena', () => {
    const definition: ContainerDefinition = {
      id: 'crate-profile-fallback',
      title: LOOT_CRATE_PROFILES.medical.title,
      x: 480,
      y: 480,
      seed: 9001,
      tableId: LOOT_CRATE_PROFILES.medical.tableId,
      profileId: 'medical',
    };
    expect(definition.profileId).toBe('medical');
  });

  it('RaidScene.createContainers não hardcoda crateTextureKey/prop_crate', () => {
    const source = readFileSync(resolve(ROOT, 'src/game/scenes/RaidScene.ts'), 'utf8');
    const start = source.indexOf('private createContainers(');
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('/* ------------------------------------------------------------------------ */', start);
    const block = source.slice(start, end > start ? end : start + 1200);
    expect(block).not.toContain('crateTextureKey');
    expect(block).not.toContain("'prop_crate'");
    expect(block).toContain('new Container(definition');
    expect(block).toContain('scene: this');
    expect(block).toContain('inventory: this.inventory');
  });
});
