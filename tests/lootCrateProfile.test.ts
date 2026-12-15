/**
 * WP4.9 — Perfis temáticos de caixas: contrato puro (sem Phaser/DOM).
 *
 * Garante os 4 perfis, títulos/textureKeys do catálogo, estabilidade por seed
 * e os vieses por bioma/tipo de sala que o integrador usará ao distribuir
 * containers em `procgen`/`raidPopulation`.
 */
import { describe, expect, it } from 'vitest';
import { BIOME_IDS, type BiomeId } from '../src/shared/biomes';
import {
  LOOT_CRATE_PROFILES,
  LOOT_CRATE_PROFILE_IDS,
  crateWeightsFor,
  getLootCrateProfile,
  isLootCrateProfileId,
  pickLootCrateProfile,
  pickLootCrateProfileId,
  profileForLootTable,
  titleForLootTable,
  type CrateSelectionInput,
  type LootCrateProfileId,
} from '../src/shared/lootCrateProfile';
import type { RoomKind } from '../src/shared/sector';

const ROOM_KINDS: readonly RoomKind[] = [
  'spawn',
  'corridor',
  'hall',
  'shaft',
  'walkway',
  'extraction',
  'vault',
];

function selection(
  seed: number,
  biomeId: BiomeId = 'industrial',
  roomKind: RoomKind = 'corridor',
): CrateSelectionInput {
  return { seed, biomeId, roomKind };
}

function sampleIds(
  biomeId: BiomeId,
  roomKind: RoomKind,
  seeds = 600,
): readonly LootCrateProfileId[] {
  const result: LootCrateProfileId[] = [];
  for (let seed = 0; seed < seeds; seed += 1) {
    result.push(pickLootCrateProfileId(selection(seed, biomeId, roomKind)));
  }
  return result;
}

describe('LOOT_CRATE_PROFILES — contrato dos 4 perfis', () => {
  it('define exatamente common/military/medical/tech', () => {
    expect([...LOOT_CRATE_PROFILE_IDS]).toEqual([
      'common',
      'military',
      'medical',
      'tech',
    ]);
    expect(Object.keys(LOOT_CRATE_PROFILES).sort()).toEqual([
      'common',
      'medical',
      'military',
      'tech',
    ]);
  });

  it('liga cada perfil à tabela, título e textureKey do catálogo', () => {
    expect(LOOT_CRATE_PROFILES.common).toMatchObject({
      id: 'common',
      tableId: 'common_crate',
      title: 'CAIXOTE DE SUPRIMENTOS',
      textureKey: 'prop_crate',
      fallbackLabel: 'CRATE',
      fallbackColor: '#6b583c',
    });
    expect(LOOT_CRATE_PROFILES.military).toMatchObject({
      id: 'military',
      tableId: 'military_crate',
      title: 'CAIXA MILITAR',
      textureKey: 'prop_crate_military',
      fallbackLabel: 'MIL BOX',
      fallbackColor: '#4e5c44',
    });
    expect(LOOT_CRATE_PROFILES.medical).toMatchObject({
      id: 'medical',
      tableId: 'medical_crate',
      title: 'BAÚ MÉDICO',
      textureKey: 'prop_crate_medical',
      fallbackLabel: 'MED BOX',
      fallbackColor: '#b4bab0',
    });
    expect(LOOT_CRATE_PROFILES.tech).toMatchObject({
      id: 'tech',
      tableId: 'tech_crate',
      title: 'CASE TÉCNICO',
      textureKey: 'prop_crate_tech',
      fallbackLabel: 'TECH BOX',
      fallbackColor: '#384445',
    });
  });

  it('todos os títulos são maiúsculos (prontos para o overlay)', () => {
    for (const id of LOOT_CRATE_PROFILE_IDS) {
      expect(LOOT_CRATE_PROFILES[id].title).toBe(LOOT_CRATE_PROFILES[id].title.toUpperCase());
    }
  });

  it('isLootCrateProfileId e getLootCrateProfile são seguros', () => {
    expect(isLootCrateProfileId('military')).toBe(true);
    expect(isLootCrateProfileId('common')).toBe(true);
    expect(isLootCrateProfileId('vault')).toBe(false);
    expect(isLootCrateProfileId(null)).toBe(false);
    expect(getLootCrateProfile('tech')).toBe(LOOT_CRATE_PROFILES.tech);
    expect(getLootCrateProfile('inexistente' as LootCrateProfileId)).toBe(
      LOOT_CRATE_PROFILES.common,
    );
  });

  it('resolve perfil/título a partir da tableId do container', () => {
    expect(profileForLootTable('military_crate')).toBe(LOOT_CRATE_PROFILES.military);
    expect(profileForLootTable('medical_crate')).toBe(LOOT_CRATE_PROFILES.medical);
    expect(profileForLootTable('tech_crate')).toBe(LOOT_CRATE_PROFILES.tech);
    expect(profileForLootTable('common_crate')).toBe(LOOT_CRATE_PROFILES.common);
    expect(profileForLootTable('rare_crate')).toBeNull();
    expect(profileForLootTable('vault_crate')).toBeNull();
    expect(titleForLootTable('tech_crate')).toBe('CASE TÉCNICO');
    expect(titleForLootTable('rare_crate')).toBeNull();
  });
});

describe('pickLootCrateProfile — determinismo e vieses', () => {
  it('mesma seed + bioma + tipo de sala ⇒ mesmo perfil', () => {
    for (const biomeId of BIOME_IDS) {
      for (const roomKind of ROOM_KINDS) {
        const input = selection(424242, biomeId, roomKind);
        const first = pickLootCrateProfile(input);
        expect(first, `${biomeId}/${roomKind}`).toBe(pickLootCrateProfile(input));
        expect(pickLootCrateProfileId(input), `${biomeId}/${roomKind}`).toBe(first.id);
      }
    }
  });

  it('seeds diferentes produzem perfis diferentes ao longo de uma sala', () => {
    const ids = new Set(sampleIds('industrial', 'hall', 200));
    expect(ids.size).toBeGreaterThan(1);
    expect(pickLootCrateProfile(selection(1)).textureKey).toBe(
      LOOT_CRATE_PROFILES[pickLootCrateProfileId(selection(1))].textureKey,
    );
  });

  it('cobre os 4 perfis em todos os biomas', () => {
    for (const biomeId of BIOME_IDS) {
      const ids = new Set([
        ...sampleIds(biomeId, 'corridor'),
        ...sampleIds(biomeId, 'hall'),
        ...sampleIds(biomeId, 'vault'),
      ]);
      expect([...ids].sort(), biomeId).toEqual([...LOOT_CRATE_PROFILE_IDS].sort());
    }
  });

  it('labs privilegia tech e industrial privilegia o caixote comum', () => {
    const labs = sampleIds('labs', 'hall');
    const industrial = sampleIds('industrial', 'hall');
    const techRate = (ids: readonly LootCrateProfileId[]): number =>
      ids.filter((id) => id === 'tech').length / ids.length;
    const commonRate = (ids: readonly LootCrateProfileId[]): number =>
      ids.filter((id) => id === 'common').length / ids.length;

    expect(techRate(labs)).toBeGreaterThan(techRate(industrial));
    expect(commonRate(industrial)).toBeGreaterThan(commonRate(labs));
  });

  it('metro/extração privilegia medical em relação a labs', () => {
    const metro = sampleIds('metro', 'extraction');
    const labs = sampleIds('labs', 'extraction');
    const medicalRate = (ids: readonly LootCrateProfileId[]): number =>
      ids.filter((id) => id === 'medical').length / ids.length;

    expect(medicalRate(metro)).toBeGreaterThan(medicalRate(labs));
  });

  it('cofre nunca tem caixote comum e favorece tech/militar', () => {
    const weights = crateWeightsFor('vault', 'industrial');
    expect(weights.common).toBe(0);
    expect(weights.tech).toBeGreaterThan(weights.medical);
    expect(weights.military).toBeGreaterThan(weights.medical);
    const ids = sampleIds('industrial', 'vault');
    expect(ids).not.toContain('common');
  });

  it('a matriz de pesos é positiva nas salas normais e estável', () => {
    for (const biomeId of BIOME_IDS) {
      for (const roomKind of ROOM_KINDS) {
        const weights = crateWeightsFor(roomKind, biomeId);
        expect(weights, `${biomeId}/${roomKind}`).toEqual(crateWeightsFor(roomKind, biomeId));
        for (const id of LOOT_CRATE_PROFILE_IDS) {
          expect(weights[id], `${biomeId}/${roomKind}/${id}`).toBeGreaterThanOrEqual(0);
        }
        if (roomKind !== 'vault') {
          for (const id of LOOT_CRATE_PROFILE_IDS) {
            expect(weights[id], `${biomeId}/${roomKind}/${id}`).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('entradas desconhecidas caem em corridor/industrial sem quebrar', () => {
    const weights = crateWeightsFor('sala-fantasma' as RoomKind, 'bioma-fantasma' as BiomeId);
    expect(weights).toEqual(crateWeightsFor('corridor', 'industrial'));
    expect(pickLootCrateProfileId(selection(7, 'bioma-fantasma' as BiomeId, 'x' as RoomKind))).toBe(
      pickLootCrateProfileId(selection(7, 'industrial', 'corridor')),
    );
    expect(pickLootCrateProfileId(selection(Number.NaN))).toBe(
      pickLootCrateProfileId(selection(0)),
    );
  });
});
