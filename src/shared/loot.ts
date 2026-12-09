/**
 * Contratos de loot. WP0 congela os tipos; tabelas e rolagem são do WP3.
 */
import { getItemDef, type ItemId } from './items';
import { pickWeighted, randomInt, type Rng } from './rng';

export interface LootEntry {
  readonly defId: ItemId;
  readonly min: number;
  readonly max: number;
  /** Peso relativo da rolagem; ignorado em `guaranteed`. */
  readonly weight: number;
}

export interface LootTable {
  readonly id: string;
  readonly rolls: number;
  readonly entries: readonly LootEntry[];
  readonly guaranteed?: readonly LootEntry[];
}

export interface LootRoll {
  readonly defId: ItemId;
  readonly quantity: number;
}

export type LootTableId =
  | 'common_crate'
  | 'rare_crate'
  | 'scavenger_loot'
  | 'corporate_loot'
  | 'vault_crate'
  /** v0.4/D5: container determinístico do cartão do cofre (ramo distante). */
  | 'keycard_crate';

/** Tabela cujo único conteúdo é o cartão de acesso ao cofre. */
export const KEYCARD_LOOT_TABLE_ID: LootTableId = 'keycard_crate';

function entry(defId: ItemId, min: number, max: number, weight: number): LootEntry {
  return { defId, min, max, weight };
}

/**
 * Tabelas da seção 7.4 do plano da Etapa 2.
 *
 * `rolls` é o número base de rolagens por abertura/drop. Garantidos são
 * compostos pela instância de container (ex.: crate raro com 1 mod ou 1
 * medkit garantido) via `guaranteed`, sem embutir essa regra na tabela.
 * Drops de inimigo usam 1–2 rolagens: sucateiro 1, corporativo 2.
 */
export const LOOT_TABLES: Readonly<Record<LootTableId, LootTable>> = {
  /**
   * v0.3.2 (E3): cinto básico entra com peso 8. Pesos normalizados para somar
   * 100 (os antigos foram escalados por 92/100 e arredondados).
   */
  common_crate: {
    id: 'common_crate',
    rolls: 2,
    entries: [
      entry('ammo_9mm', 12, 24, 32),
      entry('loot_scrap', 1, 2, 28),
      entry('loot_medsupplies', 1, 1, 18),
      entry('item_medkit', 1, 1, 9),
      entry('mod_compensator', 1, 1, 5),
      entry('equip_belt_basic', 1, 1, 8),
    ],
  },
  /**
   * v0.3.2 (E3): colete básico entra com peso 8. Pesos antigos escalados por
   * 92/100 e arredondados para somar 100.
   */
  rare_crate: {
    id: 'rare_crate',
    rolls: 3,
    entries: [
      entry('loot_electronics', 1, 1, 28),
      entry('ammo_12g', 4, 8, 18),
      entry('item_medkit', 1, 1, 18),
      entry('mod_optic', 1, 1, 14),
      entry('mod_extended_mag', 1, 1, 9),
      entry('weapon_pistol', 1, 1, 5),
      entry('equip_body_armor_basic', 1, 1, 8),
    ],
  },
  /**
   * v0.3.2 (E3): cinto básico entra com peso 6. Pesos antigos escalados por
   * 94/100 e arredondados para somar 100.
   */
  scavenger_loot: {
    id: 'scavenger_loot',
    rolls: 1,
    entries: [
      entry('loot_scrap', 1, 2, 47),
      entry('ammo_9mm', 8, 16, 28),
      entry('loot_medsupplies', 1, 1, 14),
      entry('mod_foregrip', 1, 1, 5),
      entry('equip_belt_basic', 1, 1, 6),
    ],
  },
  /**
   * v0.3.2 (E3): colete básico entra com peso 7. Pesos antigos escalados por
   * 93/100 (100 − 7) e arredondados para somar 100.
   */
  corporate_loot: {
    id: 'corporate_loot',
    rolls: 2,
    entries: [
      entry('loot_electronics', 1, 1, 37),
      entry('ammo_9mm', 12, 24, 23),
      entry('item_medkit', 1, 1, 14),
      entry('mod_optic', 1, 1, 9),
      entry('mod_extended_mag', 1, 1, 7),
      entry('weapon_shotgun', 1, 1, 3),
      entry('equip_body_armor_basic', 1, 1, 7),
    ],
  },
  /** Cofre protegido da v0.3: loot superior + 2 eletrônicos garantidos. */
  vault_crate: {
    id: 'vault_crate',
    rolls: 3,
    entries: [
      entry('loot_electronics', 1, 1, 35),
      entry('weapon_shotgun', 1, 1, 15),
      entry('mod_optic', 1, 1, 15),
      entry('ammo_12g', 4, 8, 15),
      entry('item_medkit', 1, 1, 10),
      entry('mod_extended_mag', 1, 1, 10),
    ],
    guaranteed: [entry('loot_electronics', 2, 2, 1)],
  },
  /**
   * v0.4/D5: o procgen escolhe (pela seed) um container em ramo distante do
   * cofre e o marca com esta tabela — `rolls: 0` mantém a geometria/loot
   * existentes intactos e entrega exatamente 1 `item_keycard` garantido.
   * Alternativamente, `SectorContainer.guaranteed: KEYCARD_ITEM_ID` funciona
   * em qualquer tabela canônica, pois a validação aceita qualquer item de
   * `ITEM_DEFS`. A colocação em si é da Onda 3.
   */
  keycard_crate: {
    id: 'keycard_crate',
    rolls: 0,
    entries: [],
    guaranteed: [entry('item_keycard', 1, 1, 0)],
  },
};

/** Busca por id sem cast; devolve null para tabelas desconhecidas. */
export function getLootTable(id: string): LootTable | null {
  if (
    id === 'common_crate' ||
    id === 'rare_crate' ||
    id === 'scavenger_loot' ||
    id === 'corporate_loot' ||
    id === 'vault_crate' ||
    id === 'keycard_crate'
  ) {
    return LOOT_TABLES[id];
  }

  return null;
}

function validateEntry(
  tableId: string,
  list: 'entries' | 'guaranteed',
  item: LootEntry,
  index: number,
): void {
  if (item.defId.trim() === '') {
    throw new Error(`Loot table "${tableId}": defId vazio em ${list}[${index}].`);
  }

  if (getItemDef(item.defId) === undefined) {
    throw new Error(
      `Loot table "${tableId}": defId inexistente "${item.defId}" em ${list}[${index}]; registre o item em ITEM_DEFS.`,
    );
  }

  if (list === 'entries' && (!Number.isFinite(item.weight) || item.weight <= 0)) {
    throw new Error(
      `Loot table "${tableId}": peso inválido (${item.weight}) em "${item.defId}"; pesos devem ser > 0.`,
    );
  }

  if (!Number.isInteger(item.min) || !Number.isInteger(item.max)) {
    throw new Error(
      `Loot table "${tableId}": quantidades devem ser inteiras em "${item.defId}" (${item.min}..${item.max}).`,
    );
  }

  if (item.min < 1 || item.max < item.min) {
    throw new Error(
      `Loot table "${tableId}": intervalo inválido em "${item.defId}" (${item.min}..${item.max}); exige 1 <= min <= max.`,
    );
  }
}

/**
 * Valida a configuração da tabela antes de consumir o RNG.
 * Lança erro descritivo para conteúdo inválido em desenvolvimento.
 */
export function validateLootTable(table: LootTable): void {
  if (table.id.trim() === '') {
    throw new Error('Loot table: id vazio.');
  }

  if (!Number.isInteger(table.rolls) || table.rolls < 0) {
    throw new Error(
      `Loot table "${table.id}": rolls deve ser um inteiro >= 0 (recebido ${table.rolls}).`,
    );
  }

  const guaranteed = table.guaranteed ?? [];

  if (table.entries.length === 0 && guaranteed.length === 0) {
    throw new Error(`Loot table "${table.id}": sem entradas.`);
  }

  if (table.rolls > 0 && table.entries.length === 0) {
    throw new Error(`Loot table "${table.id}": rolls > 0 exige ao menos uma entrada.`);
  }

  table.entries.forEach((item, index) => {
    validateEntry(table.id, 'entries', item, index);
  });

  guaranteed.forEach((item, index) => {
    validateEntry(table.id, 'guaranteed', item, index);
  });
}

/**
 * Rola `table.rolls` entradas ponderadas e acrescenta os garantidos.
 * Consome apenas `rng`; mesma seed ⇒ mesma sequência de `LootRoll[]`.
 * Cada rolagem gera um `LootRoll` próprio (duplicatas não são fundidas).
 */
export function rollLootTable(table: LootTable, rng: Rng): LootRoll[] {
  validateLootTable(table);

  const weighted = table.entries.map((item) => ({ weight: item.weight, value: item }));
  const result: LootRoll[] = [];

  for (let index = 0; index < table.rolls; index += 1) {
    const picked = pickWeighted(weighted, rng);

    if (picked === null) {
      throw new Error(`Loot table "${table.id}": nenhuma entrada com peso positivo.`);
    }

    result.push({ defId: picked.defId, quantity: randomInt(picked.min, picked.max, rng) });
  }

  for (const item of table.guaranteed ?? []) {
    result.push({ defId: item.defId, quantity: randomInt(item.min, item.max, rng) });
  }

  return result;
}
