/**
 * RNG determinístico compartilhado (mulberry32).
 * Mesma seed ⇒ mesma sequência, o que torna loot e pellets testáveis.
 */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;

  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Inteiro inclusivo em [min, max]. */
export function randomInt(min: number, max: number, rng: Rng): number {
  if (max <= min) {
    return min;
  }

  return min + Math.floor(rng() * (max - min + 1));
}

/** Sorteia uma entrada ponderada; pesos ≤ 0 são ignorados. */
export function pickWeighted<T>(
  entries: readonly { readonly weight: number; readonly value: T }[],
  rng: Rng,
): T | null {
  let total = 0;
  for (const entry of entries) {
    if (entry.weight > 0) {
      total += entry.weight;
    }
  }

  if (total <= 0) {
    return null;
  }

  let roll = rng() * total;
  for (const entry of entries) {
    if (entry.weight <= 0) {
      continue;
    }
    roll -= entry.weight;
    if (roll < 0) {
      return entry.value;
    }
  }

  return entries[entries.length - 1]?.value ?? null;
}

/** Fisher–Yates determinístico (não muta a entrada). */
export function shuffle<T>(values: readonly T[], rng: Rng): T[] {
  const result = [...values];

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const current = result[i];
    const other = result[j];
    if (current !== undefined && other !== undefined) {
      result[i] = other;
      result[j] = current;
    }
  }

  return result;
}
