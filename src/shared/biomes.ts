/**
 * Metadados puros dos biomas do setor (WP2.3 — Arquitetura Multi-Bioma).
 *
 * Este módulo é a fonte única de verdade para tudo que a apresentação, a UI de
 * seleção de setor e os sistemas de cena precisam saber sobre cada bioma:
 * identidade, perigo, hazards, foco de loot, chaves de catálogo (tiles,
 * parallax, props), requisito de desbloqueio sugerido e o perfil de população
 * (arquétipos permitidos/pesos). Nenhuma dependência de Phaser/React e nenhuma
 * aleatoriedade: é seguro importar de Node/Vitest e de `src/shared/**`.
 *
 * O bioma `industrial` é o setor legado (Caldeiras / Complexo Industrial) e
 * continua sendo o default de todo o gerador procedural.
 */
import type { EnemyArchetypeId } from './combat';
import type { ItemId } from './items';
import type { LootTableId } from './loot';
import type { RoomKind, SectorLayout } from './sector';

export type BiomeId = 'industrial' | 'mall' | 'metro' | 'labs';

export const BIOME_IDS: readonly BiomeId[] = ['industrial', 'mall', 'metro', 'labs'] as const;

export const DEFAULT_BIOME: BiomeId = 'industrial';

export type BiomeHazardId =
  | 'fire'
  | 'oil'
  | 'explosive_barrel'
  | 'broken_glass'
  | 'electrified_water'
  | 'electric_anomaly'
  | 'toxic_gas';

export interface BiomeTileKeys {
  /** Textura do sólido semântico `floor`. */
  readonly floor: string;
  /** Textura do sólido semântico `wall` (e barricadas frágeis). */
  readonly wall: string;
  /** Textura do sólido semântico `metal` (laje/plataforma). */
  readonly platform: string;
  /** Variações opcionais do lote HD (piso/parede). */
  readonly floorVariant?: string;
  readonly wallVariant?: string;
}

export interface BiomeLootProfile {
  readonly focus: string;
  readonly rarity: 'standard' | 'elevated' | 'high';
  /** Viés relativo por categoria (descritivo; útil para UI/seleção). */
  readonly bias: Readonly<{
    commercial: number;
    electronics: number;
    medical: number;
    industrial: number;
    military: number;
  }>;
  readonly commonTableId: LootTableId;
  readonly rareTableId: LootTableId;
  readonly vaultTableId: LootTableId;
  readonly keycardTableId: LootTableId;
  readonly guaranteedVaultItem: ItemId;
}

export interface BiomeArchetypeWeight {
  readonly archetypeId: EnemyArchetypeId;
  readonly weight: number;
}

export interface BiomePopulationProfile {
  /** Arquétipos aceitos no layout deste bioma (validação e derivação P2.2). */
  readonly archetypes: readonly EnemyArchetypeId[];
  /** Pesos por tipo de sala usados pelo grafo procedural. */
  readonly weights: Readonly<Record<RoomKind, readonly BiomeArchetypeWeight[]>>;
  /** Composição fixa do cofre (3 inimigos). */
  readonly vaultArchetypes: readonly EnemyArchetypeId[];
  /** Composição fixa da guarda da câmara de extração. */
  readonly extractionArchetypes: readonly EnemyArchetypeId[];
  readonly loot: BiomeLootProfile;
}

export interface BiomeSpawnFlags {
  readonly scavengers: boolean;
  readonly corporates: boolean;
  readonly researchers: boolean;
  readonly heavies: boolean;
  readonly mutants: boolean;
  readonly anomalies: boolean;
}

export interface BiomeUnlockRequirement {
  /** Extrações acumuladas sugeridas para liberar o destino. */
  readonly extractions: number;
  /** Custo sugerido em créditos (CR) como alternativa ao requisito. */
  readonly costCr: number;
  readonly mode: 'free' | 'either';
  readonly label: string;
}

export interface BiomeDefinition {
  readonly id: BiomeId;
  readonly name: string;
  readonly subtitle: string;
  readonly dangerLevel: 1 | 2 | 3 | 4;
  readonly dangerLabel: string;
  readonly hazards: readonly BiomeHazardId[];
  readonly lootSummary: string;
  readonly tiles: BiomeTileKeys;
  /** Chaves de parallax do catálogo, da camada mais distante à mais próxima. */
  readonly parallaxKeys: readonly string[];
  /** Chaves de props decorativos do bioma (piso + teto + parede). */
  readonly props: readonly string[];
  readonly floorProps: readonly string[];
  readonly ceilingProps: readonly string[];
  readonly wallProps: readonly string[];
  /** Props de hazard reativo (água eletrificada, gás tóxico, etc.). */
  readonly hazardProps: readonly string[];
  /** Efeitos/frames auxiliares do bioma no catálogo. */
  readonly ambientFxKeys: readonly string[];
  readonly unlock: BiomeUnlockRequirement;
  readonly spawnFlags: BiomeSpawnFlags;
  readonly population: BiomePopulationProfile;
}

const COMMON_LOOT = {
  commonTableId: 'common_crate',
  rareTableId: 'rare_crate',
  vaultTableId: 'vault_crate',
  keycardTableId: 'keycard_crate',
  guaranteedVaultItem: 'loot_electronics',
} as const;

const INDUSTRIAL_FLOOR_PROPS: readonly string[] = [
  'prop_locker',
  'prop_terminal',
  'prop_barrel',
  'prop_rubble',
  'prop_valve',
  'prop_pipes',
  'prop_barrel_explosive',
  'prop_oil_pool',
];
const INDUSTRIAL_CEILING_PROPS: readonly string[] = [
  'prop_cables',
  'prop_vent_duct',
  'prop_light_fixture',
];
const INDUSTRIAL_WALL_PROPS: readonly string[] = ['prop_sign_industrial'];

const MALL_FLOOR_PROPS: readonly string[] = [
  'prop_mall_kiosk',
  'prop_mall_mannequin',
  'prop_crate',
  'prop_rubble',
  'prop_light_fixture',
];
const MALL_CEILING_PROPS: readonly string[] = ['prop_mall_neon_sign', 'prop_cables', 'prop_light_fixture'];
const MALL_WALL_PROPS: readonly string[] = ['prop_mall_neon_sign'];

const METRO_FLOOR_PROPS: readonly string[] = [
  'prop_metro_turnstile',
  'prop_metro_car_wreck',
  'prop_rubble',
  'prop_light_fixture',
];
const METRO_CEILING_PROPS: readonly string[] = ['prop_cables', 'prop_light_fixture'];
const METRO_WALL_PROPS: readonly string[] = [];

const LABS_FLOOR_PROPS: readonly string[] = [
  'prop_labs_cryo_pod',
  'prop_labs_console',
  'prop_terminal',
  'prop_locker',
];
const LABS_CEILING_PROPS: readonly string[] = ['prop_cables', 'prop_light_fixture'];
const LABS_WALL_PROPS: readonly string[] = ['prop_labs_console'];

function uniqueKeys(...lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const key of list) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  }
  return out;
}

const EMPTY_WEIGHTS: readonly BiomeArchetypeWeight[] = [];

export const BIOMES: Readonly<Record<BiomeId, BiomeDefinition>> = {
  industrial: {
    id: 'industrial',
    name: 'Complexo Industrial',
    subtitle: 'Caldeiras e galpões soterrados',
    dangerLevel: 1,
    dangerLabel: 'Baixo',
    hazards: ['fire', 'oil', 'explosive_barrel'],
    lootSummary: 'Sucata, munição básica e eletrônicos de manutenção',
    tiles: {
      floor: 'tile_industrial_floor',
      wall: 'tile_industrial_wall',
      platform: 'tile_metal_platform',
      floorVariant: 'tile_industrial_floor_b',
      wallVariant: 'tile_industrial_wall_b',
    },
    parallaxKeys: ['bg_industrial_pipes', 'bg_industrial_machinery', 'bg_industrial_arches'],
    floorProps: INDUSTRIAL_FLOOR_PROPS,
    ceilingProps: INDUSTRIAL_CEILING_PROPS,
    wallProps: INDUSTRIAL_WALL_PROPS,
    props: uniqueKeys(INDUSTRIAL_FLOOR_PROPS, INDUSTRIAL_CEILING_PROPS, INDUSTRIAL_WALL_PROPS),
    hazardProps: ['prop_barrel_explosive', 'prop_oil_pool'],
    ambientFxKeys: ['fx_anomaly_thermal_1', 'fx_anomaly_thermal_2'],
    unlock: {
      extractions: 0,
      costCr: 0,
      mode: 'free',
      label: 'Disponível desde o início',
    },
    spawnFlags: {
      scavengers: true,
      corporates: true,
      researchers: false,
      heavies: false,
      mutants: false,
      anomalies: true,
    },
    population: {
      archetypes: ['scavenger', 'corporate'],
      weights: {
        spawn: EMPTY_WEIGHTS,
        corridor: [{ archetypeId: 'scavenger', weight: 1 }],
        shaft: [{ archetypeId: 'scavenger', weight: 1 }],
        hall: [
          { archetypeId: 'scavenger', weight: 1 },
          { archetypeId: 'corporate', weight: 1 },
        ],
        walkway: [
          { archetypeId: 'scavenger', weight: 1 },
          { archetypeId: 'corporate', weight: 1 },
        ],
        extraction: [{ archetypeId: 'corporate', weight: 1 }],
        vault: [
          { archetypeId: 'corporate', weight: 2 },
          { archetypeId: 'scavenger', weight: 1 },
        ],
      },
      vaultArchetypes: ['corporate', 'corporate', 'scavenger'],
      extractionArchetypes: ['corporate'],
      loot: {
        ...COMMON_LOOT,
        focus: 'Sucata, munição básica e eletrônicos de manutenção',
        rarity: 'standard',
        bias: { commercial: 0.05, electronics: 0.25, medical: 0.1, industrial: 0.55, military: 0.05 },
      },
    },
  },

  mall: {
    id: 'mall',
    name: 'Shopping Soterrado',
    subtitle: 'Salões amplos, mezaninos e vitrines quebradas',
    dangerLevel: 2,
    dangerLabel: 'Moderado',
    hazards: ['broken_glass'],
    lootSummary: 'Loot comercial e eletrônico, vitrines e quiosques saqueados',
    tiles: {
      floor: 'tile_mall_floor',
      wall: 'tile_mall_wall',
      platform: 'tile_mall_platform',
    },
    parallaxKeys: ['bg_mall_storefront'],
    floorProps: MALL_FLOOR_PROPS,
    ceilingProps: MALL_CEILING_PROPS,
    wallProps: MALL_WALL_PROPS,
    props: uniqueKeys(MALL_FLOOR_PROPS, MALL_CEILING_PROPS, MALL_WALL_PROPS),
    hazardProps: [],
    ambientFxKeys: ['fx_mall_glass_shatter'],
    unlock: {
      extractions: 3,
      costCr: 1800,
      mode: 'either',
      label: 'Extraia 3 vezes ou pague 1.800 CR',
    },
    spawnFlags: {
      scavengers: true,
      corporates: true,
      researchers: false,
      heavies: false,
      mutants: false,
      anomalies: false,
    },
    population: {
      archetypes: ['scavenger', 'corporate'],
      weights: {
        spawn: EMPTY_WEIGHTS,
        corridor: [
          { archetypeId: 'scavenger', weight: 3 },
          { archetypeId: 'corporate', weight: 1 },
        ],
        shaft: [{ archetypeId: 'scavenger', weight: 1 }],
        hall: [
          { archetypeId: 'scavenger', weight: 1 },
          { archetypeId: 'corporate', weight: 1 },
        ],
        walkway: [
          { archetypeId: 'scavenger', weight: 1 },
          { archetypeId: 'corporate', weight: 1 },
        ],
        extraction: [{ archetypeId: 'corporate', weight: 1 }],
        vault: [
          { archetypeId: 'corporate', weight: 2 },
          { archetypeId: 'scavenger', weight: 1 },
        ],
      },
      vaultArchetypes: ['corporate', 'corporate', 'scavenger'],
      extractionArchetypes: ['corporate'],
      loot: {
        ...COMMON_LOOT,
        focus: 'Loot comercial e eletrônico (quiosques, vitrines e estoques)',
        rarity: 'elevated',
        bias: { commercial: 0.5, electronics: 0.3, medical: 0.08, industrial: 0.07, military: 0.05 },
      },
    },
  },

  metro: {
    id: 'metro',
    name: 'Metrô / Túneis Alagados',
    subtitle: 'Corredores longos, vagões e água eletrificada',
    dangerLevel: 3,
    dangerLabel: 'Alto',
    hazards: ['electrified_water', 'electric_anomaly'],
    lootSummary: 'Peças industriais, eletrônicos e suprimentos médicos',
    tiles: {
      floor: 'tile_metro_floor',
      wall: 'tile_metro_wall',
      platform: 'tile_metro_platform',
    },
    parallaxKeys: ['bg_metro_tunnel'],
    floorProps: METRO_FLOOR_PROPS,
    ceilingProps: METRO_CEILING_PROPS,
    wallProps: METRO_WALL_PROPS,
    props: uniqueKeys(
      METRO_FLOOR_PROPS,
      METRO_CEILING_PROPS,
      METRO_WALL_PROPS,
      ['prop_water_electrified_1', 'prop_water_electrified_2'],
    ),
    hazardProps: ['prop_water_electrified_1', 'prop_water_electrified_2'],
    ambientFxKeys: ['fx_anomaly_electric_1', 'fx_anomaly_electric_2'],
    unlock: {
      extractions: 7,
      costCr: 4200,
      mode: 'either',
      label: 'Extraia 7 vezes ou pague 4.200 CR',
    },
    spawnFlags: {
      scavengers: true,
      corporates: true,
      researchers: false,
      heavies: false,
      mutants: true,
      anomalies: true,
    },
    population: {
      archetypes: ['scavenger', 'corporate', 'mutant_stalker', 'mutant_brute'],
      weights: {
        spawn: EMPTY_WEIGHTS,
        corridor: [
          { archetypeId: 'mutant_stalker', weight: 55 },
          { archetypeId: 'mutant_brute', weight: 25 },
          { archetypeId: 'scavenger', weight: 15 },
          { archetypeId: 'corporate', weight: 5 },
        ],
        shaft: [
          { archetypeId: 'mutant_stalker', weight: 50 },
          { archetypeId: 'mutant_brute', weight: 30 },
          { archetypeId: 'scavenger', weight: 20 },
        ],
        hall: [
          { archetypeId: 'mutant_stalker', weight: 35 },
          { archetypeId: 'mutant_brute', weight: 20 },
          { archetypeId: 'scavenger', weight: 25 },
          { archetypeId: 'corporate', weight: 20 },
        ],
        walkway: [
          { archetypeId: 'mutant_stalker', weight: 35 },
          { archetypeId: 'mutant_brute', weight: 20 },
          { archetypeId: 'scavenger', weight: 25 },
          { archetypeId: 'corporate', weight: 20 },
        ],
        extraction: [{ archetypeId: 'corporate', weight: 1 }],
        vault: [
          { archetypeId: 'mutant_brute', weight: 1 },
          { archetypeId: 'mutant_stalker', weight: 1 },
          { archetypeId: 'scavenger', weight: 1 },
        ],
      },
      vaultArchetypes: ['mutant_brute', 'mutant_stalker', 'scavenger'],
      extractionArchetypes: ['corporate'],
      loot: {
        ...COMMON_LOOT,
        focus: 'Eletrônicos, peças industriais e suprimentos médicos',
        rarity: 'elevated',
        bias: { commercial: 0.1, electronics: 0.3, medical: 0.15, industrial: 0.35, military: 0.1 },
      },
    },
  },

  labs: {
    id: 'labs',
    name: 'Laboratórios de Contenção',
    subtitle: 'Módulos técnicos, cápsulas e vazamentos de gás tóxico',
    dangerLevel: 4,
    dangerLabel: 'Extremo',
    hazards: ['toxic_gas'],
    lootSummary: 'Loot high-tech: eletrônicos raros, armas e suprimentos médicos',
    tiles: {
      floor: 'tile_labs_floor',
      wall: 'tile_labs_wall',
      platform: 'tile_labs_platform',
    },
    parallaxKeys: ['bg_labs_containment'],
    floorProps: LABS_FLOOR_PROPS,
    ceilingProps: LABS_CEILING_PROPS,
    wallProps: LABS_WALL_PROPS,
    props: uniqueKeys(LABS_FLOOR_PROPS, LABS_CEILING_PROPS, LABS_WALL_PROPS, [
      'fx_gas_cloud_1',
      'fx_gas_cloud_2',
    ]),
    hazardProps: ['fx_gas_cloud_1', 'fx_gas_cloud_2'],
    ambientFxKeys: ['fx_gas_cloud_1', 'fx_gas_cloud_2'],
    unlock: {
      extractions: 12,
      costCr: 8500,
      mode: 'either',
      label: 'Extraia 12 vezes ou pague 8.500 CR',
    },
    spawnFlags: {
      scavengers: false,
      corporates: true,
      researchers: true,
      heavies: true,
      mutants: true,
      anomalies: false,
    },
    population: {
      archetypes: ['corporate', 'researcher', 'heavy', 'mutant_stalker', 'mutant_brute'],
      weights: {
        spawn: EMPTY_WEIGHTS,
        corridor: [
          { archetypeId: 'mutant_stalker', weight: 40 },
          { archetypeId: 'mutant_brute', weight: 15 },
          { archetypeId: 'corporate', weight: 30 },
          { archetypeId: 'researcher', weight: 15 },
        ],
        shaft: [
          { archetypeId: 'mutant_stalker', weight: 45 },
          { archetypeId: 'mutant_brute', weight: 25 },
          { archetypeId: 'corporate', weight: 30 },
        ],
        hall: [
          { archetypeId: 'researcher', weight: 30 },
          { archetypeId: 'corporate', weight: 30 },
          { archetypeId: 'heavy', weight: 15 },
          { archetypeId: 'mutant_stalker', weight: 15 },
          { archetypeId: 'mutant_brute', weight: 10 },
        ],
        walkway: [
          { archetypeId: 'researcher', weight: 30 },
          { archetypeId: 'corporate', weight: 30 },
          { archetypeId: 'heavy', weight: 15 },
          { archetypeId: 'mutant_stalker', weight: 15 },
          { archetypeId: 'mutant_brute', weight: 10 },
        ],
        extraction: [{ archetypeId: 'corporate', weight: 1 }],
        vault: [
          { archetypeId: 'heavy', weight: 1 },
          { archetypeId: 'researcher', weight: 1 },
          { archetypeId: 'corporate', weight: 1 },
        ],
      },
      vaultArchetypes: ['heavy', 'researcher', 'corporate'],
      extractionArchetypes: ['corporate'],
      loot: {
        ...COMMON_LOOT,
        focus: 'Loot high-tech: eletrônicos raros, armas e suprimentos médicos',
        rarity: 'high',
        bias: { commercial: 0.05, electronics: 0.45, medical: 0.2, industrial: 0.05, military: 0.25 },
      },
    },
  },
};

/* -------------------------------------------------------------------------- */
/* Helpers públicos                                                           */
/* -------------------------------------------------------------------------- */

export function isBiomeId(value: unknown): value is BiomeId {
  return typeof value === 'string' && (BIOME_IDS as readonly string[]).includes(value);
}

export function getBiomeDefinition(biome: BiomeId = DEFAULT_BIOME): BiomeDefinition {
  return BIOMES[biome] ?? BIOMES[DEFAULT_BIOME];
}

/** Bioma efetivo do layout; layouts legados sem `biome` são industriais. */
export function biomeOf(layout: Pick<SectorLayout, 'biome'>): BiomeId {
  const biome = layout.biome;
  return biome !== undefined && isBiomeId(biome) ? biome : DEFAULT_BIOME;
}

export function tileKeysForBiome(biome: BiomeId = DEFAULT_BIOME): BiomeTileKeys {
  return getBiomeDefinition(biome).tiles;
}

/** Lista de chaves de props decorativos do bioma (todas no catálogo). */
export function propsForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).props;
}

export function floorPropsForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).floorProps;
}

export function ceilingPropsForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).ceilingProps;
}

export function wallPropsForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).wallProps;
}

export function hazardPropsForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).hazardProps;
}

export function parallaxKeysForBiome(biome: BiomeId = DEFAULT_BIOME): readonly string[] {
  return getBiomeDefinition(biome).parallaxKeys;
}

export function unlockForBiome(biome: BiomeId = DEFAULT_BIOME): BiomeUnlockRequirement {
  return getBiomeDefinition(biome).unlock;
}

export function populationProfileForBiome(biome: BiomeId = DEFAULT_BIOME): BiomePopulationProfile {
  return getBiomeDefinition(biome).population;
}

export function lootProfileForBiome(biome: BiomeId = DEFAULT_BIOME): BiomeLootProfile {
  return getBiomeDefinition(biome).population.loot;
}

export function spawnFlagsForBiome(biome: BiomeId = DEFAULT_BIOME): BiomeSpawnFlags {
  return getBiomeDefinition(biome).spawnFlags;
}

/* -------------------------------------------------------------------------- */
/* Progresso de desbloqueio (WP2.3)                                            */
/* -------------------------------------------------------------------------- */

/**
 * Progresso persistido de desbloqueio dos setores.
 *
 * `extractions` conta EXTRAÇÕES bemsucedidas (não mortes nem abandono).
 * `unlocked` é o conjunto de destinos já liberados; `industrial` sempre
 * pertence a ele. Um save v4 sem o campo é normalizado para estes valores
 * (migração aditiva, sem bump de versão).
 */
export interface BiomeProgress {
  readonly extractions: number;
  readonly unlocked: readonly BiomeId[];
}

/** Progresso de um perfil novo: industrial livre, zero extrações. */
export function createDefaultBiomeProgress(): BiomeProgress {
  return { extractions: 0, unlocked: [DEFAULT_BIOME] };
}

/**
 * Canonicaliza um progresso já lido: `industrial` sempre presente, sem
 * duplicatas e com os limiares de extração já refletidos em `unlocked`.
 * Não muta a entrada.
 */
export function normalizeBiomeProgress(progress: BiomeProgress): BiomeProgress {
  const unlocked: BiomeId[] = [];
  for (const biome of BIOME_IDS) {
    if (
      progress.unlocked.includes(biome) ||
      unlockForBiome(biome).extractions <= progress.extractions
    ) {
      unlocked.push(biome);
    }
  }
  if (!unlocked.includes(DEFAULT_BIOME)) {
    unlocked.unshift(DEFAULT_BIOME);
  }
  return { extractions: progress.extractions, unlocked };
}

/** `industrial` é sempre livre; os demais exigem constar em `unlocked`. */
export function isBiomeUnlocked(progress: BiomeProgress, biome: BiomeId): boolean {
  if (biome === DEFAULT_BIOME) {
    return true;
  }
  return isBiomeId(biome) && progress.unlocked.includes(biome);
}

/** Custo em CR da alternativa de desbloqueio (0 para o setor livre). */
export function biomeUnlockCostCr(biome: BiomeId): number {
  return unlockForBiome(biome).costCr;
}

/** Extrações que ainda faltam para liberar o bioma por progresso. */
export function remainingExtractionsForBiome(
  progress: BiomeProgress,
  biome: BiomeId,
): number {
  return Math.max(0, unlockForBiome(biome).extractions - progress.extractions);
}

/** Estado puro de um card do seletor: bloqueio, condição e custo. */
export interface BiomeUnlockView {
  readonly unlocked: boolean;
  readonly remaining: number;
  readonly costCr: number;
  readonly mode: 'free' | 'either';
}

export function biomeUnlockView(
  progress: BiomeProgress,
  biome: BiomeId,
): BiomeUnlockView {
  const requirement = unlockForBiome(biome);
  return {
    unlocked: isBiomeUnlocked(progress, biome),
    remaining: remainingExtractionsForBiome(progress, biome),
    costCr: requirement.costCr,
    mode: requirement.mode,
  };
}

/**
 * Registra UMA extração bemsucedida. Devolve um novo progresso, já com todo
 * bioma cujo limiar foi atingido adicionado a `unlocked` (3 → mall,
 * 7 → metro, 12 → labs). Nunca muta a entrada.
 */
export function withExtractionRecorded(progress: BiomeProgress): BiomeProgress {
  return normalizeBiomeProgress({
    extractions: progress.extractions + 1,
    unlocked: progress.unlocked,
  });
}

/** Libera um bioma específico (pago em CR), devolvendo novo progresso. */
export function withBiomeUnlocked(
  progress: BiomeProgress,
  biome: BiomeId,
): BiomeProgress {
  if (biome === DEFAULT_BIOME || !isBiomeId(biome) || progress.unlocked.includes(biome)) {
    return progress;
  }
  return normalizeBiomeProgress({
    extractions: progress.extractions,
    unlocked: [...progress.unlocked, biome],
  });
}
