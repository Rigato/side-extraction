/**
 * WP4.9 — Perfis temáticos dos containers de loot (módulo PURO).
 *
 * Fonte única de verdade para `title` (já consumido pelo ContainerOverlay via
 * `ContainerDefinition.title` → `ContainerLoot.toUiState()`), `tableId` e
 * `textureKey` do catálogo. Nenhuma dependência de Phaser/React/DOM: seguro
 * para `src/shared/**`, Node/Vitest e para o integrador de procgen.
 *
 * O sorteio é determinístico por `(roomKind, biomeId, seed)`: mesma entrada ⇒
 * mesmo perfil, sem estado global e sem `Math.random`. Os pesos abaixo são
 * uma matriz explícita (tipo de sala × viés do bioma) — o integrador pode
 * inspecioná-los com `crateWeightsFor` sem precisar conhecer a implementação.
 */
import { isBiomeId, type BiomeId } from './biomes';
import type { LootTableId } from './loot';
import { mulberry32, pickWeighted, type Rng } from './rng';
import type { RoomKind } from './sector';

export type LootCrateProfileId = 'common' | 'military' | 'medical' | 'tech';

export interface LootCrateProfile {
  readonly id: LootCrateProfileId;
  /** Tabela canônica em `LOOT_TABLES`. */
  readonly tableId: LootTableId;
  /** Título em maiúsculas, pronto para o overlay (`ContainerDefinition.title`). */
  readonly title: string;
  /** Chave do catálogo — nunca use string solta na cena. */
  readonly textureKey: string;
  /** Rótulo/cor do fallback geométrico quando o PNG ainda não existe. */
  readonly fallbackLabel: string;
  readonly fallbackColor: string;
}

export const LOOT_CRATE_PROFILE_IDS: readonly LootCrateProfileId[] = [
  'common',
  'military',
  'medical',
  'tech',
] as const;

/** Perfis canônicos. Títulos e chaves seguem a Seção 3 do plano P4. */
export const LOOT_CRATE_PROFILES: Readonly<Record<LootCrateProfileId, LootCrateProfile>> = {
  common: {
    id: 'common',
    tableId: 'common_crate',
    title: 'CAIXOTE DE SUPRIMENTOS',
    textureKey: 'prop_crate',
    fallbackLabel: 'CRATE',
    fallbackColor: '#6b583c',
  },
  military: {
    id: 'military',
    tableId: 'military_crate',
    title: 'CAIXA MILITAR',
    textureKey: 'prop_crate_military',
    fallbackLabel: 'MIL BOX',
    fallbackColor: '#4e5c44',
  },
  medical: {
    id: 'medical',
    tableId: 'medical_crate',
    title: 'BAÚ MÉDICO',
    textureKey: 'prop_crate_medical',
    fallbackLabel: 'MED BOX',
    fallbackColor: '#b4bab0',
  },
  tech: {
    id: 'tech',
    tableId: 'tech_crate',
    title: 'CASE TÉCNICO',
    textureKey: 'prop_crate_tech',
    fallbackLabel: 'TECH BOX',
    fallbackColor: '#384445',
  },
};

const CRATE_ROOM_KINDS: readonly RoomKind[] = [
  'spawn',
  'corridor',
  'hall',
  'shaft',
  'walkway',
  'extraction',
  'vault',
] as const;

/**
 * Pesos base por tipo de sala. Cofres (`vault`) não têm caixote comum —
 * concentrando military/tech — e salas de extração favorecem medical/military
 * (última chance de se equipar antes da contagem regressiva).
 */
const ROOM_WEIGHTS: Readonly<Record<RoomKind, Readonly<Record<LootCrateProfileId, number>>>> = {
  spawn: { common: 5, military: 1, medical: 2, tech: 1 },
  corridor: { common: 6, military: 2, medical: 2, tech: 2 },
  hall: { common: 3, military: 4, medical: 2, tech: 2 },
  shaft: { common: 4, military: 2, medical: 2, tech: 3 },
  walkway: { common: 4, military: 3, medical: 2, tech: 3 },
  extraction: { common: 2, military: 4, medical: 4, tech: 2 },
  vault: { common: 0, military: 3, medical: 1, tech: 6 },
};

/**
 * Multiplicadores por bioma, alinhados ao `loot.bias` de `biomes.ts`:
 * industrial → comum/militar; mall → comum/técnico; metro → médico;
 * labs → técnico (com folga para militar/médico em salas de guarda).
 */
const BIOME_BIAS: Readonly<Record<BiomeId, Readonly<Record<LootCrateProfileId, number>>>> = {
  industrial: { common: 1.6, military: 1.5, medical: 0.9, tech: 0.9 },
  mall: { common: 1.6, military: 0.9, medical: 1.2, tech: 1.4 },
  metro: { common: 1.1, military: 1.2, medical: 1.8, tech: 1.2 },
  labs: { common: 0.7, military: 1.2, medical: 1, tech: 2.2 },
};

export function isLootCrateProfileId(value: unknown): value is LootCrateProfileId {
  return typeof value === 'string' && (LOOT_CRATE_PROFILE_IDS as readonly string[]).includes(value);
}

function isRoomKind(value: unknown): value is RoomKind {
  return typeof value === 'string' && (CRATE_ROOM_KINDS as readonly string[]).includes(value);
}

/** Perfil por id, com fallback seguro para entradas desconhecidas. */
export function getLootCrateProfile(id: LootCrateProfileId): LootCrateProfile {
  return LOOT_CRATE_PROFILES[id] ?? LOOT_CRATE_PROFILES.common;
}

/** Resolve o perfil a partir de uma tabela canônica (para o integrador). */
export function profileForLootTable(tableId: string): LootCrateProfile | null {
  return (
    LOOT_CRATE_PROFILE_IDS.map((id) => LOOT_CRATE_PROFILES[id]).find(
      (profile) => profile.tableId === tableId,
    ) ?? null
  );
}

/** Título do perfil de uma tabela, ou `null` para tabelas sem caixa temática. */
export function titleForLootTable(tableId: string): string | null {
  return profileForLootTable(tableId)?.title ?? null;
}

export interface CrateSelectionInput {
  readonly roomKind: RoomKind;
  readonly biomeId: BiomeId;
  readonly seed: number;
}

/**
 * Pesos efetivos (base da sala × viés do bioma). Exportado para auditoria e
 * testes de viés — o integrador não precisa replicar esta matriz.
 */
export function crateWeightsFor(
  roomKind: RoomKind,
  biomeId: BiomeId,
): Readonly<Record<LootCrateProfileId, number>> {
  const room = isRoomKind(roomKind) ? roomKind : 'corridor';
  const biome = isBiomeId(biomeId) ? biomeId : 'industrial';
  const roomWeights = ROOM_WEIGHTS[room];
  const bias = BIOME_BIAS[biome];

  return {
    common: roomWeights.common * bias.common,
    military: roomWeights.military * bias.military,
    medical: roomWeights.medical * bias.medical,
    tech: roomWeights.tech * bias.tech,
  };
}

/** FNV-1a curto: separa salas/biomas sem depender da ordem de chamada do RNG. */
function hashKey(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function rngFor(input: CrateSelectionInput): Rng {
  const room = isRoomKind(input.roomKind) ? input.roomKind : 'corridor';
  const biome = isBiomeId(input.biomeId) ? input.biomeId : 'industrial';
  const seed = Number.isFinite(input.seed) ? input.seed >>> 0 : 0;
  return mulberry32(seed ^ hashKey(`${room}|${biome}`));
}

/** Escolhe o id do perfil pela seed, tipo de sala e bioma. */
export function pickLootCrateProfileId(input: CrateSelectionInput): LootCrateProfileId {
  const weights = crateWeightsFor(input.roomKind, input.biomeId);
  const entries = LOOT_CRATE_PROFILE_IDS.map((id) => ({ value: id, weight: weights[id] }));
  return pickWeighted(entries, rngFor(input)) ?? 'common';
}

/** Escolhe o perfil completo (título/tabela/textureKey) para o container. */
export function pickLootCrateProfile(input: CrateSelectionInput): LootCrateProfile {
  return getLootCrateProfile(pickLootCrateProfileId(input));
}
