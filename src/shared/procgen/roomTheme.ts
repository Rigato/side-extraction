/**
 * P6.2/WP2 — Temas de sala determinísticos (módulo PURO).
 *
 * Cada sala principal/corredor recebe um `RoomThemeId` derivado apenas de
 * `(seed, roomId, templateId, biome)`: nenhuma fonte de aleatoriedade fora de
 * FNV-1a/mulberry32, nenhum estado global. O tema coordena o viés de loot dos
 * containers ordinários (`graphBuilder`/`sectorBuilder`) e expõe metadados de
 * props/cadência de luz/âncoras de wisp para a camada de apresentação (WP3 —
 * `roomProps`/`RaidScene`).
 */
import type { BiomeId } from '../biomes';
import { isBiomeId } from '../biomes';
import {
  crateWeightsFor,
  getLootCrateProfile,
  LOOT_CRATE_PROFILE_IDS,
  type LootCrateProfile,
  type LootCrateProfileId,
} from '../lootCrateProfile';
import type { RoomKind } from '../sector';
import { fnv1a, mulberry32, pickWeighted } from './seedMath';

export type RoomThemeId = 'control' | 'storage' | 'utility' | 'medical' | 'security';

/** P6.2/WP3: perfis determinísticos de corredores de costura (`stitch-*`). */
export type StitchProfileId = 'bulkhead' | 'tactical' | 'technical';

export const STITCH_PROFILE_IDS: readonly StitchProfileId[] = [
  'bulkhead',
  'tactical',
  'technical',
] as const;

/**
 * Classifica deterministicamente um corredor `stitch-*` a partir de
 * `(seed, roomId)`. Nenhuma fonte de aleatoriedade além do FNV-1a.
 */
export function deriveStitchProfile(seed: number, roomId: string): StitchProfileId {
  const safeSeed = Number.isFinite(seed) ? seed >>> 0 : 0;
  const hash = fnv1a(safeSeed, `stitch-profile:${roomId}`);
  return STITCH_PROFILE_IDS[hash % STITCH_PROFILE_IDS.length] ?? 'bulkhead';
}


export const ROOM_THEME_IDS: readonly RoomThemeId[] = [
  'control',
  'storage',
  'utility',
  'medical',
  'security',
] as const;

/** Tipos de âncora de wisp que a WP3 pode consultar por tema. */
export type RoomThemeWispAnchor = 'hazard_basin' | 'shaft' | 'pipes' | 'vent';

export interface RoomThemeMeta {
  readonly id: RoomThemeId;
  readonly label: string;
  readonly description: string;
  /** Multiplicadores aplicados sobre `crateWeightsFor(roomKind, biome)`. */
  readonly crateWeights: Readonly<Record<LootCrateProfileId, number>>;
  /** Chaves de catálogo (sem hardcode em cena) sugeridas para props de piso. */
  readonly floorProps: readonly string[];
  /** Chaves de catálogo sugeridas para props de parede. */
  readonly wallProps: readonly string[];
  /** Chaves de catálogo sugeridas para props de teto (inclui luminária). */
  readonly ceilingProps: readonly string[];
  /** Cadência alvo de luminárias de teto, em tiles (1 a cada N tiles). */
  readonly ceilingLightSpacingTiles: number;
  /** Âncoras sugeridas para `wispPoints` na WP3. */
  readonly wispAnchorKinds: readonly RoomThemeWispAnchor[];
  /** Cor de destaque (AGP/decoração) em hex. */
  readonly accentColor: string;
}

export const ROOM_THEMES: Readonly<Record<RoomThemeId, RoomThemeMeta>> = {
  control: {
    id: 'control',
    label: 'Controle',
    description: 'Terminais, cabos e suprimentos técnicos.',
    crateWeights: { common: 0.7, military: 0.9, medical: 0.8, tech: 1.8 },
    floorProps: ['prop_terminal', 'prop_pipes', 'prop_crate'],
    wallProps: ['prop_sign_industrial'],
    ceilingProps: ['prop_cables', 'prop_light_fixture', 'prop_vent_duct'],
    ceilingLightSpacingTiles: 9,
    wispAnchorKinds: ['shaft', 'pipes', 'vent'],
    accentColor: '#5bd0e6',
  },
  storage: {
    id: 'storage',
    label: 'Almoxarifado',
    description: 'Armários, caixotes e tambores de carga.',
    crateWeights: { common: 1.6, military: 0.9, medical: 0.8, tech: 0.8 },
    floorProps: ['prop_locker', 'prop_crate', 'prop_barrel', 'prop_rubble'],
    wallProps: ['prop_sign_industrial'],
    ceilingProps: ['prop_vent_duct', 'prop_light_fixture', 'prop_cables'],
    ceilingLightSpacingTiles: 9,
    wispAnchorKinds: ['pipes', 'vent'],
    accentColor: '#c79a58',
  },
  utility: {
    id: 'utility',
    label: 'Utilidades',
    description: 'Válvulas, tubulações e passagens de serviço.',
    crateWeights: { common: 0.85, military: 0.95, medical: 0.8, tech: 1.5 },
    floorProps: ['prop_valve', 'prop_pipes', 'prop_barrel', 'prop_rubble'],
    wallProps: ['prop_sign_industrial'],
    ceilingProps: ['prop_cables', 'prop_vent_duct', 'prop_light_fixture'],
    ceilingLightSpacingTiles: 8,
    wispAnchorKinds: ['hazard_basin', 'shaft', 'pipes', 'vent'],
    accentColor: '#d4a14b',
  },
  medical: {
    id: 'medical',
    label: 'Médico',
    description: 'Armários limpos, baús médicos e iluminação fria.',
    crateWeights: { common: 0.7, military: 0.8, medical: 2.2, tech: 0.85 },
    floorProps: ['prop_locker', 'prop_terminal', 'prop_rubble'],
    wallProps: ['prop_sign_industrial'],
    ceilingProps: ['prop_light_fixture', 'prop_vent_duct', 'prop_cables'],
    ceilingLightSpacingTiles: 8,
    wispAnchorKinds: ['vent', 'shaft'],
    accentColor: '#b7e6ea',
  },
  security: {
    id: 'security',
    label: 'Segurança',
    description: 'Armários de armas, barris e terminal de guarda.',
    crateWeights: { common: 0.7, military: 2.0, medical: 0.8, tech: 0.9 },
    floorProps: ['prop_locker', 'prop_barrel', 'prop_terminal', 'prop_crate'],
    wallProps: ['prop_sign_industrial'],
    ceilingProps: ['prop_light_fixture', 'prop_cables', 'prop_vent_duct'],
    ceilingLightSpacingTiles: 9,
    wispAnchorKinds: ['pipes', 'vent'],
    accentColor: '#e08a5a',
  },
};

export function isRoomThemeId(value: unknown): value is RoomThemeId {
  return typeof value === 'string' && (ROOM_THEME_IDS as readonly string[]).includes(value);
}

export function getRoomTheme(id: RoomThemeId): RoomThemeMeta {
  return ROOM_THEMES[id] ?? ROOM_THEMES.storage;
}

/**
 * Deriva o tema de uma sala de forma 100% determinística por
 * `(seed, roomId, templateId, biome)`. `templateId` é opcional para salas de
 * costura legadas (`stitch-*`) e fixtures; `biome` assume `industrial`.
 */
export function deriveRoomTheme(
  seed: number,
  roomId: string,
  templateId?: string,
  biome: BiomeId = 'industrial',
): RoomThemeId {
  const safeSeed = Number.isFinite(seed) ? seed >>> 0 : 0;
  const safeBiome = isBiomeId(biome) ? biome : 'industrial';
  const template = templateId ?? 'unknown';
  const hash = fnv1a(safeSeed, `theme:${safeBiome}:${template}:${roomId}`);
  return ROOM_THEME_IDS[hash % ROOM_THEME_IDS.length] ?? 'storage';
}

export interface ThemedCrateWeightsInput {
  readonly roomKind: RoomKind;
  readonly biomeId: BiomeId;
  readonly theme: RoomThemeId;
}

/** Pesos efetivos: base sala × bioma (lootCrateProfile) × tema da sala. */
export function themedCrateWeightsFor(
  roomKind: RoomKind,
  biomeId: BiomeId,
  theme: RoomThemeId,
): Readonly<Record<LootCrateProfileId, number>> {
  const base = crateWeightsFor(roomKind, biomeId);
  const bias = getRoomTheme(theme).crateWeights;
  return {
    common: base.common * bias.common,
    military: base.military * bias.military,
    medical: base.medical * bias.medical,
    tech: base.tech * bias.tech,
  };
}

export interface ThemedCrateSelectionInput {
  readonly roomKind: RoomKind;
  readonly biomeId: BiomeId;
  readonly seed: number;
  readonly theme?: RoomThemeId;
}

/** Id do perfil de caixote temático enviesado pelo tema (determinístico). */
export function pickThemedLootCrateProfileId(
  input: ThemedCrateSelectionInput,
): LootCrateProfileId {
  if (!input.theme || !isRoomThemeId(input.theme)) {
    // Compatibilidade com chamadas legadas sem tema: mesma matriz original.
    const weights = crateWeightsFor(input.roomKind, input.biomeId);
    const entries = LOOT_CRATE_PROFILE_IDS.map((id) => ({ value: id, weight: weights[id] }));
    const rng = mulberry32(
      fnv1a(Number.isFinite(input.seed) ? input.seed >>> 0 : 0, `crate:${input.roomKind}:${input.biomeId}`),
    );
    return pickWeighted(entries, rng) ?? 'common';
  }

  const weights = themedCrateWeightsFor(input.roomKind, input.biomeId, input.theme);
  const entries = LOOT_CRATE_PROFILE_IDS.map((id) => ({ value: id, weight: weights[id] }));
  const rng = mulberry32(
    fnv1a(
      Number.isFinite(input.seed) ? input.seed >>> 0 : 0,
      `theme-crate:${input.roomKind}:${input.biomeId}:${input.theme}`,
    ),
  );
  return pickWeighted(entries, rng) ?? 'common';
}

/** Perfil completo (título/tabela/textura) enviesado pelo tema. */
export function pickThemedLootCrateProfile(
  input: ThemedCrateSelectionInput,
): LootCrateProfile {
  return getLootCrateProfile(pickThemedLootCrateProfileId(input));
}

/**
 * Perfil tangível garantido atrás de parede frágil: sempre não-comum
 * (`military`/`tech`/`medical`), coerente com o tema da sala.
 */
export function fragileRewardProfileIdForTheme(
  theme: RoomThemeId | undefined,
): Exclude<LootCrateProfileId, 'common'> {
  switch (theme) {
    case 'control':
    case 'utility':
      return 'tech';
    case 'medical':
      return 'medical';
    case 'security':
    case 'storage':
    default:
      return 'military';
  }
}
