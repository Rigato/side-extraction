/**
 * Derivação de seeds do gerador procedural (v0.3, WP1).
 *
 * Toda aleatoriedade do setor sai da seed da run: nenhuma chamada a
 * `Math.random` ou `Date.now` é permitida em `src/shared/procgen/**`.
 * O hash é o FNV-1a de 32 bits, o mesmo padrão de `seedFromId` em
 * `src/game/entities/enemies/enemyArchetypes.ts` — reimplementado aqui porque
 * `src/shared/**` não pode importar de `src/game/**`.
 *
 * O FNV-1a recebe a seed numérica no lugar do offset basis (xor), de modo que
 * `fnv1a(seed, id)` muda com a seed e com o id, e é estável entre execuções.
 */
import type { BiomeId } from '../biomes';
import { mulberry32, pickWeighted, randomInt, shuffle, type Rng } from '../rng';

export { mulberry32, pickWeighted, randomInt, shuffle };
export type { Rng };

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a de 32 bits sobre `id`, com `seed` dobrada no offset basis. */
export function fnv1a(seed: number, id: string): number {
  let hash = (FNV_OFFSET_BASIS ^ (seed >>> 0)) >>> 0;

  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }

  return hash >>> 0;
}

/** Seed própria de uma sala (geometria, plataformas e decoração). */
export function seedForRoom(layoutSeed: number, roomId: string): number {
  return fnv1a(layoutSeed, `room:${roomId}`);
}

/** Seed própria de um container; o conteúdo é rolado depois pelo LootSystem. */
export function seedForContainer(layoutSeed: number, containerId: string): number {
  return fnv1a(layoutSeed, `container:${containerId}`);
}

/** Seed de morte/loot de um spawn de inimigo. */
export function seedForEnemy(layoutSeed: number, spawnId: string): number {
  return fnv1a(layoutSeed, `enemy:${spawnId}`);
}

/**
 * Salt de conteúdo por bioma (WP2.3). O industrial devolve a própria seed
 * (compatibilidade byte a byte com o layout legado); os demais biomas derivam
 * uma seed estável com FNV-1a, de modo que `(seed, biome)` determina todo o
 * layout sem alterar o consumo de RNG do industrial.
 */
export function seedForBiome(seed: number, biome: BiomeId = 'industrial'): number {
  const input = seed >>> 0;
  if (biome === 'industrial') {
    return input;
  }
  return fnv1a(input, `biome:${biome}`);
}

/** Seed de uma retentativa do `buildSector`.
 * `attempt = 0` devolve a própria seed (o layout feliz não a deriva).
 */
export function seedForAttempt(seed: number, attempt: number): number {
  if (!Number.isInteger(attempt) || attempt <= 0) {
    return seed >>> 0;
  }

  return fnv1a(seed, `attempt:${attempt}`);
}

/** RNG determinístico a partir de uma seed já derivada. */
export function rngFromSeed(seed: number): Rng {
  return mulberry32(seed);
}
