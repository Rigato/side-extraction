/**
 * Contratos de loot. WP0 congela os tipos; tabelas e rolagem são do WP3.
 */
import { MULTITOOL_ITEM_ID, getItemDef, type ItemId } from './items';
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
  /** WP4.9: caixa militar — armas, mods, munição e explosivos. */
  | 'military_crate'
  /** WP4.9: baú médico — medkits e suprimentos médicos. */
  | 'medical_crate'
  /** WP4.9: case técnico — eletrônicos, multitool, keycard e Passe da Arena raro. */
  | 'tech_crate'
  | 'scavenger_loot'
  | 'corporate_loot'
  | 'heavy_loot'
  | 'researcher_loot'
  | 'mutant_stalker_loot'
  | 'mutant_brute_loot'
  | 'boss_warden_loot'
  | 'vault_crate'
  /** v0.4/D5: container determinístico do cartão do cofre (ramo distante). */
  | 'keycard_crate';

/** Tabela cujo único conteúdo é o cartão de acesso ao cofre. */
export const KEYCARD_LOOT_TABLE_ID: LootTableId = 'keycard_crate';

/**
 * Piso mínimo de loot para containers dentro da sala do cofre (P5.2/Item #7).
 * Se a rolagem normal resultar vazia, o container recebe `1× loot_scrap` +
 * `1× loot_electronics` (ambos 1×1, cabem na grade 8×4 do container).
 */
export const VAULT_LOOT_FLOOR: readonly LootRoll[] = [
  { defId: 'loot_scrap', quantity: 1 },
  { defId: 'loot_electronics', quantity: 1 },
];

/**
 * Aplica o piso de loot do cofre de forma determinística/aditiva: só injeta
 * quando `enabled` e a lista rolada está vazia. Devolve a própria lista
 * quando não há nada a fazer (sem mutar a entrada).
 */
export function applyVaultLootFloor(
  rolls: readonly LootRoll[],
  enabled = true,
): readonly LootRoll[] {
  if (!enabled || rolls.length > 0) {
    return rolls;
  }
  return VAULT_LOOT_FLOOR.map((roll) => ({ ...roll }));
}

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
   * Tier comum (P2.1): munição 5.56 em baixa chance, coronha leve, mochila
   * compacta e cinto básico. WP4.7: a Multitool aparece aqui como "sucata
   * útil" (3%) — o caixote comum é a fonte mais acessível da ferramenta.
   * Pesos somam 100; nada de tier alto aqui.
   */
  common_crate: {
    id: 'common_crate',
    rolls: 2,
    entries: [
      entry('ammo_9mm', 12, 24, 23),
      entry('ammo_556', 10, 18, 10),
      entry('loot_scrap', 1, 2, 20),
      entry(MULTITOOL_ITEM_ID, 1, 1, 3),
      entry('loot_medsupplies', 1, 1, 12),
      entry('item_medkit', 1, 1, 7),
      entry('weapon_smg', 1, 1, 2),
      entry('mod_compensator', 1, 1, 3),
      entry('mod_stock_light', 1, 1, 2),
      entry('equip_belt_basic', 1, 1, 4),
      entry('equip_backpack_small', 1, 1, 4),
      entry('loot_copper_coil', 1, 2, 3),
      entry('loot_ration_tin', 1, 2, 3),
      entry('loot_dosimeter', 1, 1, 2),
      entry('loot_pressure_valve', 1, 1, 2),
    ],
  },
  /**
   * Tier raro (P2.1): calibres 5.56/7.62, carabina rara, coronha pesada,
   * armadura leve, cinto T2 e os itens básicos. WP4.7: a Multitool entra com
   * 5% nesta tabela — ela concentra eletrônicos e antecipava o "case
   * técnico"; o WP4.9 introduziu `tech_crate` com tabela própria.
   * Pesos somam 100.
   */
  rare_crate: {
    id: 'rare_crate',
    rolls: 3,
    entries: [
      entry('loot_electronics', 1, 1, 11),
      entry(MULTITOOL_ITEM_ID, 1, 1, 4),
      entry('ammo_12g', 4, 8, 8),
      entry('ammo_556', 12, 22, 10),
      entry('ammo_762', 8, 14, 8),
      entry('item_medkit', 1, 1, 9),
      entry('item_medkit_large', 1, 1, 4),
      entry('mod_optic', 1, 1, 7),
      entry('mod_extended_mag', 1, 1, 5),
      entry('mod_stock_heavy', 1, 1, 3),
      entry('weapon_pistol', 1, 1, 4),
      entry('weapon_carbine', 1, 1, 4),
      entry('weapon_smg', 1, 1, 5),
      entry('equip_body_armor_basic', 1, 1, 4),
      entry('equip_body_armor_light', 1, 1, 4),
      entry('equip_belt_t2', 1, 1, 4),
      entry('loot_silver_watch', 1, 1, 4),
      entry('loot_gold_relay', 1, 2, 2),
    ],
  },
  /**
   * WP4.9 — Caixa Militar (`prop_crate_military`): 2 rolagens focadas em
   * armamento, mods, munição e explosivos (granada/C4). Pesos somam 100;
   * nenhum item de tier de cofre (sniper/lança-granadas) aparece aqui.
   */
  military_crate: {
    id: 'military_crate',
    rolls: 2,
    entries: [
      entry('ammo_9mm', 15, 28, 9),
      entry('ammo_556', 14, 26, 15),
      entry('ammo_762', 10, 18, 10),
      entry('ammo_12g', 4, 8, 5),
      entry('weapon_pistol', 1, 1, 5),
      entry('weapon_carbine', 1, 1, 4),
      entry('weapon_shotgun', 1, 1, 3),
      entry('weapon_rifle', 1, 1, 2),
      entry('weapon_smg', 1, 1, 6),
      entry('mod_optic', 1, 1, 6),
      entry('mod_extended_mag', 1, 1, 6),
      entry('mod_compensator', 1, 1, 5),
      entry('mod_stock_heavy', 1, 1, 4),
      entry('mod_stock_light', 1, 1, 3),
      entry('mod_foregrip', 1, 1, 3),
      entry('item_grenade', 1, 1, 6),
      entry('item_breach_charge', 1, 1, 3),
      entry('equip_body_armor_basic', 1, 1, 1),
      entry('equip_belt_t2', 1, 1, 1),
      entry('loot_pressure_valve', 1, 1, 3),
    ],
  },
  /**
   * WP4.9 — Baú Médico (`prop_crate_medical`): 2 rolagens com forte maioria de
   * medkits/supply (72%) e utilitários coerentes (máscara de gás, eletrônicos
   * de equipamento, sucata e multitool). Pesos somam 100.
   */
  medical_crate: {
    id: 'medical_crate',
    rolls: 2,
    entries: [
      entry('item_medkit', 1, 1, 34),
      entry('loot_medsupplies', 1, 1, 38),
      entry('item_medkit_large', 1, 1, 9),
      entry('equip_gas_mask', 1, 1, 4),
      entry('loot_electronics', 1, 1, 5),
      entry('loot_scrap', 1, 2, 6),
      entry(MULTITOOL_ITEM_ID, 1, 1, 3),
      entry('loot_cryo_vial', 1, 1, 1),
    ],
  },
  /**
   * WP4.9 — Case Técnico (`prop_crate_tech`): 2 rolagens com foco em
   * eletrônicos/mods, `item_multitool`, `item_keycard` e Passe da Arena com
   * peso 3 (≤ 5). Pesos somam 100.
   */
  tech_crate: {
    id: 'tech_crate',
    rolls: 2,
    entries: [
      entry('loot_electronics', 1, 1, 32),
      entry(MULTITOOL_ITEM_ID, 1, 1, 15),
      entry('item_keycard', 1, 1, 12),
      entry('item_arena_pass', 1, 1, 3),
      entry('mod_optic', 1, 1, 10),
      entry('mod_extended_mag', 1, 1, 8),
      entry('mod_compensator', 1, 1, 4),
      entry('loot_scrap', 1, 2, 7),
      entry('loot_dosimeter', 1, 1, 4),
      entry('loot_data_tape', 1, 2, 3),
      entry('loot_gold_relay', 1, 2, 2),
    ],
  },
  /**
   * Sucateiro (P2.1): calibre 5.56, coronha leve, mochila compacta e armadura
   * leve em chance baixa; cinto básico preservado. Pesos somam 100.
   */
  scavenger_loot: {
    id: 'scavenger_loot',
    rolls: 1,
    entries: [
      entry('loot_scrap', 1, 2, 34),
      entry('ammo_9mm', 8, 16, 19),
      entry('ammo_556', 8, 14, 10),
      entry('loot_medsupplies', 1, 1, 11),
      entry('mod_foregrip', 1, 1, 4),
      entry('mod_stock_light', 1, 1, 2),
      entry('weapon_smg', 1, 1, 2),
      entry('equip_belt_basic', 1, 1, 5),
      entry('equip_backpack_small', 1, 1, 3),
      entry('equip_body_armor_light', 1, 1, 2),
      entry('loot_copper_coil', 1, 2, 4),
      entry('loot_ration_tin', 1, 2, 4),
    ],
  },
  /**
   * Corporativo (P2.1): armas carabina/rifle raras, calibres 5.56/7.62,
   * armadura tática, cinto T2 e capacete/máscara de gás em chance baixa.
   * P3.3: Passe da Arena raro (peso 2). Pesos somam 100.
   */
  corporate_loot: {
    id: 'corporate_loot',
    rolls: 2,
    entries: [
      entry('item_arena_pass', 1, 1, 2),
      entry('loot_electronics', 1, 1, 18),
      entry('ammo_9mm', 12, 24, 12),
      entry('ammo_556', 12, 22, 12),
      entry('ammo_762', 8, 16, 10),
      entry('item_medkit', 1, 1, 8),
      entry('mod_optic', 1, 1, 4),
      entry('mod_extended_mag', 1, 1, 4),
      entry('mod_stock_heavy', 1, 1, 2),
      entry('weapon_shotgun', 1, 1, 3),
      entry('weapon_carbine', 1, 1, 2),
      entry('weapon_rifle', 1, 1, 1),
      entry('weapon_smg', 1, 1, 5),
      entry('equip_body_armor_basic', 1, 1, 4),
      entry('equip_body_armor_tactical', 1, 1, 2),
      entry('equip_belt_t2', 1, 1, 2),
      entry('equip_helmet_tactical', 1, 1, 2),
      entry('equip_gas_mask', 1, 1, 1),
      entry('loot_data_tape', 1, 2, 4),
      entry('loot_silver_watch', 1, 1, 2),
    ],
  },
  /**
   * Juggernaut (WP2.2): munição pesada, placa tática e arma rara (rifle 4% /
   * shotgun 6%). 2 rolagens; pesos somam 100.
   */
  heavy_loot: {
    id: 'heavy_loot',
    rolls: 2,
    entries: [
      entry('loot_electronics', 1, 1, 16),
      entry('ammo_556', 6, 12, 10),
      entry('ammo_762', 6, 12, 12),
      entry('ammo_12g', 4, 8, 8),
      entry('item_medkit', 1, 1, 8),
      entry('item_medkit_large', 1, 1, 5),
      entry('mod_optic', 1, 1, 5),
      entry('mod_stock_heavy', 1, 1, 5),
      entry('weapon_rifle', 1, 1, 4),
      entry('weapon_shotgun', 1, 1, 6),
      entry('equip_body_armor_tactical', 1, 1, 8),
      entry('equip_helmet_tactical', 1, 1, 6),
      entry('equip_belt_t2', 1, 1, 3),
      entry('loot_pressure_valve', 1, 1, 3),
      entry('loot_turbine_core', 1, 1, 1),
    ],
  },
  /**
   * Pesquisador (WP2.2): eletrônicos/med suprimentos valiosos e chance de
   * cartão-chave (peso 10). 2 rolagens; pesos somam 100.
   */
  researcher_loot: {
    id: 'researcher_loot',
    rolls: 2,
    entries: [
      entry('loot_electronics', 1, 1, 26),
      entry('loot_medsupplies', 1, 1, 18),
      entry('item_keycard', 1, 1, 10),
      entry('item_medkit', 1, 1, 7),
      entry('ammo_9mm', 8, 16, 10),
      entry('mod_optic', 1, 1, 5),
      entry('mod_compensator', 1, 1, 4),
      entry('equip_belt_basic', 1, 1, 6),
      entry('loot_scrap', 1, 1, 5),
      entry('loot_dosimeter', 1, 1, 4),
      entry('loot_data_tape', 1, 2, 4),
      entry('loot_cryo_vial', 1, 1, 1),
    ],
  },
  /** Stalker mutante (WP2.2): 1 rolagem; restos/sucata/munição. Pesos 100. */
  mutant_stalker_loot: {
    id: 'mutant_stalker_loot',
    rolls: 1,
    entries: [
      entry('loot_scrap', 1, 2, 30),
      entry('loot_medsupplies', 1, 1, 20),
      entry('ammo_9mm', 8, 16, 20),
      entry('ammo_556', 4, 8, 10),
      entry('item_medkit', 1, 1, 10),
      entry('weapon_pistol', 1, 1, 5),
      entry('equip_body_armor_light', 1, 1, 5),
    ],
  },
  /** Bruto mutante (WP2.2): 2 rolagens; prêmio médio/alto. Pesos 100. */
  mutant_brute_loot: {
    id: 'mutant_brute_loot',
    rolls: 2,
    entries: [
      entry('loot_scrap', 1, 3, 26),
      entry('loot_medsupplies', 1, 1, 18),
      entry('loot_electronics', 1, 1, 13),
      entry('item_medkit', 1, 1, 12),
      entry('ammo_12g', 4, 8, 8),
      entry('ammo_762', 4, 8, 5),
      entry('ammo_556', 8, 14, 8),
      entry('weapon_shotgun', 1, 1, 4),
      entry('equip_body_armor_basic', 1, 1, 4),
      entry('equip_belt_t2', 1, 1, 2),
    ],
  },
  /**
   * Chefe Vigia de Caldeira (WP2.2): 3 rolagens de alto tier + garantidos
   * (rifle raro + eletrônicos). Pesos das rolagens somam 100; entrada de
   * sniper/lança-granadas 6%/5%, armadura pesada 3% e Passe da Arena 2%.
   */
  boss_warden_loot: {
    id: 'boss_warden_loot',
    rolls: 3,
    entries: [
      entry('item_arena_pass', 1, 1, 2),
      entry('loot_electronics', 1, 1, 12),
      entry('weapon_rifle', 1, 1, 9),
      entry('weapon_sniper', 1, 1, 6),
      entry('weapon_grenade_launcher', 1, 1, 5),
      entry('ammo_40mm', 1, 2, 12),
      entry('ammo_762', 6, 12, 9),
      entry('ammo_556', 14, 26, 10),
      entry('item_medkit', 1, 1, 9),
      entry('item_medkit_large', 1, 1, 5),
      entry('mod_optic', 1, 1, 4),
      entry('mod_extended_mag', 1, 1, 3),
      entry('equip_body_armor_heavy', 1, 1, 3),
      entry('equip_body_armor_tactical', 1, 1, 3),
      entry('equip_helmet_tactical', 1, 1, 2),
      entry('loot_turbine_core', 1, 1, 2),
      entry('loot_cryo_vial', 1, 1, 2),
      entry('loot_blackbox', 1, 1, 2),
    ],
    guaranteed: [
      entry('weapon_rifle', 1, 1, 0),
      entry('loot_electronics', 1, 1, 0),
    ],
  },
  /**
   * Cofre (P2.1): tier alto — sniper e lança-granadas (1–2%), munição 40mm,
   * armadura pesada, cinto T3, mochila grande e capacete/máscara (mais
   * presentes aqui que em qualquer outra tabela), além do Passe da Arena raro
   * (peso 2, WP3.3). Mantém 2 eletrônicos garantidos e pesos somando 100.
   */
  vault_crate: {
    id: 'vault_crate',
    rolls: 3,
    entries: [
      entry('item_arena_pass', 1, 1, 2),
      entry('loot_electronics', 1, 1, 14),
      entry('weapon_shotgun', 1, 1, 6),
      entry('weapon_carbine', 1, 1, 3),
      entry('weapon_rifle', 1, 1, 2),
      entry('weapon_smg', 1, 1, 6),
      entry('weapon_sniper', 1, 1, 2),
      entry('weapon_grenade_launcher', 1, 1, 1),
      entry('mod_optic', 1, 1, 6),
      entry('mod_stock_light', 1, 1, 2),
      entry('mod_stock_heavy', 1, 1, 3),
      entry('ammo_12g', 4, 8, 5),
      entry('ammo_556', 14, 26, 10),
      entry('ammo_762', 10, 18, 8),
      entry('ammo_40mm', 1, 2, 2),
      entry('item_medkit', 1, 1, 5),
      entry('item_medkit_large', 1, 1, 3),
      entry('mod_extended_mag', 1, 1, 4),
      entry('equip_body_armor_tactical', 1, 1, 2),
      entry('equip_body_armor_heavy', 1, 1, 1),
      entry('equip_belt_t3', 1, 1, 1),
      entry('equip_backpack_large', 1, 1, 1),
      entry('equip_helmet_tactical', 1, 1, 2),
      entry('equip_gas_mask', 1, 1, 1),
      entry('loot_gold_relay', 1, 2, 3),
      entry('loot_turbine_core', 1, 1, 2),
      entry('loot_cryo_vial', 1, 1, 2),
      entry('loot_blackbox', 1, 1, 1),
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
  if (Object.prototype.hasOwnProperty.call(LOOT_TABLES, id)) {
    return LOOT_TABLES[id as LootTableId];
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
