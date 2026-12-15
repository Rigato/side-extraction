import { describe, expect, it } from 'vitest';
import { ContainerLoot } from '../src/game/entities/Container';
import { ENEMY_ARCHETYPES } from '../src/shared/combat';
import {
  getLootTable,
  KEYCARD_LOOT_TABLE_ID,
  LOOT_TABLES,
  rollLootTable,
  validateLootTable,
  type LootEntry,
  type LootTable,
  type LootTableId,
} from '../src/shared/loot';
import { mulberry32 } from '../src/shared/rng';

function entry(defId: string, min = 1, max = 1, weight = 1): LootEntry {
  return { defId, min, max, weight };
}

function expectWeights(table: LootTable, expected: readonly (readonly [string, number])[]): void {
  expect(table.entries.map((item) => [item.defId, item.weight])).toEqual(expected);
}

const TABLE_IDS: readonly LootTableId[] = [
  'common_crate',
  'rare_crate',
  'scavenger_loot',
  'corporate_loot',
];

const P2B_ENEMY_TABLE_IDS: readonly LootTableId[] = [
  'heavy_loot',
  'researcher_loot',
  'mutant_stalker_loot',
  'mutant_brute_loot',
  'boss_warden_loot',
];

describe('LOOT_TABLES', () => {
  it('common_crate: 2 rolagens e pesos P2.1 somando 100', () => {
    expect(LOOT_TABLES.common_crate.rolls).toBe(2);
    expectWeights(LOOT_TABLES.common_crate, [
      ['ammo_9mm', 26],
      ['ammo_556', 8],
      ['loot_scrap', 21],
      ['item_multitool', 3],
      ['loot_medsupplies', 14],
      ['item_medkit', 8],
      ['mod_compensator', 4],
      ['mod_stock_light', 3],
      ['equip_belt_basic', 7],
      ['equip_backpack_small', 6],
    ]);
  });

  it('rare_crate: 3 rolagens e pesos P2.1 somando 100', () => {
    expect(LOOT_TABLES.rare_crate.rolls).toBe(3);
    expectWeights(LOOT_TABLES.rare_crate, [
      ['loot_electronics', 17],
      ['item_multitool', 5],
      ['ammo_12g', 10],
      ['ammo_556', 8],
      ['ammo_762', 6],
      ['item_medkit', 12],
      ['mod_optic', 10],
      ['mod_extended_mag', 6],
      ['mod_stock_heavy', 4],
      ['weapon_pistol', 4],
      ['weapon_carbine', 4],
      ['equip_body_armor_basic', 5],
      ['equip_body_armor_light', 5],
      ['equip_belt_t2', 4],
    ]);
  });

  it('P4.7: a Multitool aparece no caixote comum (sucata) e no case técnico', () => {
    const common = LOOT_TABLES.common_crate.entries.find(
      (item) => item.defId === 'item_multitool',
    );
    const rare = LOOT_TABLES.rare_crate.entries.find(
      (item) => item.defId === 'item_multitool',
    );

    expect(common).toMatchObject({ min: 1, max: 1, weight: 3 });
    expect(rare).toMatchObject({ min: 1, max: 1, weight: 5 });
    // Raridade progressiva: a tabela técnica/eletrônicos rende mais que a comum.
    expect(rare!.weight).toBeGreaterThan(common!.weight);
  });

  it('scavenger_loot: 1 rolagem e pesos P2.1 somando 100', () => {
    expect(LOOT_TABLES.scavenger_loot.rolls).toBe(1);
    expectWeights(LOOT_TABLES.scavenger_loot, [
      ['loot_scrap', 40],
      ['ammo_9mm', 22],
      ['ammo_556', 8],
      ['loot_medsupplies', 12],
      ['mod_foregrip', 4],
      ['mod_stock_light', 2],
      ['equip_belt_basic', 5],
      ['equip_backpack_small', 4],
      ['equip_body_armor_light', 3],
    ]);
  });

  it('corporate_loot: 2 rolagens e pesos P2.1+P3.3 somando 100', () => {
    expect(LOOT_TABLES.corporate_loot.rolls).toBe(2);
    expectWeights(LOOT_TABLES.corporate_loot, [
      ['item_arena_pass', 2],
      ['loot_electronics', 26],
      ['ammo_9mm', 14],
      ['ammo_556', 8],
      ['ammo_762', 8],
      ['item_medkit', 10],
      ['mod_optic', 7],
      ['mod_extended_mag', 5],
      ['mod_stock_heavy', 3],
      ['weapon_shotgun', 3],
      ['weapon_carbine', 2],
      ['weapon_rifle', 1],
      ['equip_body_armor_basic', 4],
      ['equip_body_armor_tactical', 2],
      ['equip_belt_t2', 2],
      ['equip_helmet_tactical', 2],
      ['equip_gas_mask', 1],
    ]);
  });

  it('vault_crate: cofre concentra tiers altos e capacetes/máscaras', () => {
    expect(LOOT_TABLES.vault_crate.rolls).toBe(3);
    expectWeights(LOOT_TABLES.vault_crate, [
      ['item_arena_pass', 2],
      ['loot_electronics', 18],
      ['weapon_shotgun', 8],
      ['weapon_carbine', 5],
      ['weapon_rifle', 4],
      ['weapon_sniper', 2],
      ['weapon_grenade_launcher', 1],
      ['mod_optic', 9],
      ['mod_stock_light', 3],
      ['mod_stock_heavy', 4],
      ['ammo_12g', 8],
      ['ammo_556', 6],
      ['ammo_762', 6],
      ['ammo_40mm', 3],
      ['item_medkit', 7],
      ['mod_extended_mag', 6],
      ['equip_body_armor_tactical', 2],
      ['equip_body_armor_heavy', 1],
      ['equip_belt_t3', 1],
      ['equip_backpack_large', 1],
      ['equip_helmet_tactical', 2],
      ['equip_gas_mask', 1],
    ]);
  });

  it('distribui todos os itens P2.1 em tabelas existentes com raridade progressiva', () => {
    const defsIn = (table: LootTable): string[] =>
      table.entries.map((item) => item.defId);
    const all = [
      ...defsIn(LOOT_TABLES.common_crate),
      ...defsIn(LOOT_TABLES.rare_crate),
      ...defsIn(LOOT_TABLES.scavenger_loot),
      ...defsIn(LOOT_TABLES.corporate_loot),
      ...defsIn(LOOT_TABLES.vault_crate),
    ];
    for (const defId of [
      'weapon_carbine',
      'weapon_rifle',
      'weapon_sniper',
      'weapon_grenade_launcher',
      'ammo_556',
      'ammo_762',
      'ammo_40mm',
      'mod_stock_light',
      'mod_stock_heavy',
      'equip_body_armor_light',
      'equip_body_armor_tactical',
      'equip_body_armor_heavy',
      'equip_belt_t2',
      'equip_belt_t3',
      'equip_backpack_small',
      'equip_backpack_large',
      'equip_helmet_tactical',
      'equip_gas_mask',
    ]) {
      expect(all, defId).toContain(defId);
    }

    // Tier alto não aparece em caixa comum; cofre concentra capetes/máscaras.
    const common = defsIn(LOOT_TABLES.common_crate);
    expect(common).not.toContain('weapon_sniper');
    expect(common).not.toContain('equip_body_armor_heavy');
    expect(common).not.toContain('equip_helmet_tactical');
    const vault = defsIn(LOOT_TABLES.vault_crate);
    expect(vault).toEqual(
      expect.arrayContaining([
        'weapon_sniper',
        'weapon_grenade_launcher',
        'equip_body_armor_heavy',
        'equip_belt_t3',
        'equip_backpack_large',
        'equip_helmet_tactical',
        'equip_gas_mask',
      ]),
    );
  });

  it('os pesos somam 100 em todas as tabelas', () => {
    const allTables: readonly LootTableId[] = [
      ...TABLE_IDS,
      ...P2B_ENEMY_TABLE_IDS,
      'vault_crate',
    ];
    for (const id of allTables) {
      const total = LOOT_TABLES[id].entries.reduce((sum, item) => sum + item.weight, 0);
      expect(total, id).toBe(100);
    }
  });

  it('mantém garantidos fora das tabelas canônicas (regra do container)', () => {
    for (const id of TABLE_IDS) {
      expect(LOOT_TABLES[id].guaranteed ?? [], id).toEqual([]);
    }
  });

  it('getLootTable resolve as tabelas canônicas e rejeita desconhecidas', () => {
    for (const id of TABLE_IDS) {
      expect(getLootTable(id)).toBe(LOOT_TABLES[id]);
    }
    expect(getLootTable('')).toBeNull();
    expect(getLootTable('nope')).toBeNull();
  });

  it('ids de loot dos arquétipos existem', () => {
    expect(getLootTable(ENEMY_ARCHETYPES.scavenger.lootTableId)).toBe(LOOT_TABLES.scavenger_loot);
    expect(getLootTable(ENEMY_ARCHETYPES.corporate.lootTableId)).toBe(LOOT_TABLES.corporate_loot);
    expect(getLootTable(ENEMY_ARCHETYPES.heavy.lootTableId)).toBe(LOOT_TABLES.heavy_loot);
    expect(getLootTable(ENEMY_ARCHETYPES.researcher.lootTableId)).toBe(LOOT_TABLES.researcher_loot);
    expect(getLootTable(ENEMY_ARCHETYPES.mutant_stalker.lootTableId)).toBe(
      LOOT_TABLES.mutant_stalker_loot,
    );
    expect(getLootTable(ENEMY_ARCHETYPES.mutant_brute.lootTableId)).toBe(
      LOOT_TABLES.mutant_brute_loot,
    );
    expect(getLootTable(ENEMY_ARCHETYPES.boss_warden.lootTableId)).toBe(
      LOOT_TABLES.boss_warden_loot,
    );
  });

  it('P2.2: researcher carrega eletrônicos/med suprimentos e chance de keycard', () => {
    const table = LOOT_TABLES.researcher_loot;
    expect(table.rolls).toBe(2);
    const byDef = new Map(table.entries.map((item) => [item.defId, item]));
    expect(byDef.get('loot_electronics')?.weight).toBeGreaterThan(0);
    expect(byDef.get('loot_medsupplies')?.weight).toBeGreaterThan(0);
    expect(byDef.get('item_keycard')?.weight).toBeGreaterThan(0);

    // Em muitas seeds o keycard aparece como drop autônomo do pesquisador.
    let keycards = 0;
    for (let seed = 0; seed < 400; seed += 1) {
      const rolls = rollLootTable(table, mulberry32(seed));
      if (rolls.some((roll) => roll.defId === 'item_keycard')) {
        keycards += 1;
      }
    }
    expect(keycards).toBeGreaterThan(0);
    expect(keycards).toBeLessThan(400);
  });

  it('P2.2/P3.3: boss entrega alto tier/arma rara garantida, munição 40mm e passe raro', () => {
    const table = LOOT_TABLES.boss_warden_loot;
    expect(table.rolls).toBe(3);
    const defs = table.entries.map((item) => item.defId);
    expect(defs).toEqual(
      expect.arrayContaining([
        'weapon_rifle',
        'weapon_sniper',
        'weapon_grenade_launcher',
        'equip_body_armor_heavy',
        'ammo_40mm',
        'item_arena_pass',
      ]),
    );
    const byDef = new Map(table.entries.map((item) => [item.defId, item]));
    expect(byDef.get('item_arena_pass')?.weight).toBeLessThanOrEqual(5);
    expect(
      LOOT_TABLES.vault_crate.entries.find((e) => e.defId === 'item_arena_pass')
        ?.weight,
    ).toBeLessThanOrEqual(5);
    expect(
      LOOT_TABLES.corporate_loot.entries.find(
        (e) => e.defId === 'item_arena_pass',
      )?.weight,
    ).toBeLessThanOrEqual(5);
    expect(table.guaranteed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ defId: 'weapon_rifle', min: 1, max: 1 }),
      ]),
    );

    const rolls = rollLootTable(table, mulberry32(20261214));
    expect(rolls.length).toBe(3 + 2);
    expect(rolls.some((roll) => roll.defId === 'weapon_rifle')).toBe(true);
    expect(rolls.some((roll) => roll.defId === 'loot_electronics')).toBe(true);
  });

  it('P2.2: tabelas de mutantes e heavy são determinísticas e válidas', () => {
    for (const id of P2B_ENEMY_TABLE_IDS) {
      expect(getLootTable(id), id).toBe(LOOT_TABLES[id]);
      expect(() => validateLootTable(LOOT_TABLES[id]), id).not.toThrow();
    }
    expect(LOOT_TABLES.heavy_loot.entries.some((e) => e.defId === 'weapon_rifle')).toBe(true);
    expect(LOOT_TABLES.heavy_loot.entries.some((e) => e.defId === 'weapon_shotgun')).toBe(true);
    expect(LOOT_TABLES.mutant_brute_loot.rolls).toBe(2);
    expect(LOOT_TABLES.mutant_stalker_loot.rolls).toBe(1);
    const first = rollLootTable(LOOT_TABLES.heavy_loot, mulberry32(99));
    expect(rollLootTable(LOOT_TABLES.heavy_loot, mulberry32(99))).toEqual(first);
  });
});

describe('rollLootTable', () => {
  it('é determinístico pela seed', () => {
    const first = rollLootTable(LOOT_TABLES.rare_crate, mulberry32(20261207));
    const second = rollLootTable(LOOT_TABLES.rare_crate, mulberry32(20261207));
    expect(first).toEqual(second);

    const other = rollLootTable(LOOT_TABLES.rare_crate, mulberry32(20261208));
    expect(other).not.toEqual(first);
  });

  it('respeita o número de rolagens de cada tabela', () => {
    expect(rollLootTable(LOOT_TABLES.common_crate, mulberry32(11))).toHaveLength(2);
    expect(rollLootTable(LOOT_TABLES.rare_crate, mulberry32(11))).toHaveLength(3);
    expect(rollLootTable(LOOT_TABLES.scavenger_loot, mulberry32(11))).toHaveLength(1);
    expect(rollLootTable(LOOT_TABLES.corporate_loot, mulberry32(11))).toHaveLength(2);
  });

  it('acrescenta todos os garantidos depois das rolagens', () => {
    const table: LootTable = {
      id: 'container_guaranteed',
      rolls: 1,
      entries: [entry('loot_scrap', 1, 1, 1)],
      guaranteed: [entry('item_medkit', 1, 1, 0), entry('ammo_9mm', 12, 12, 0)],
    };

    const result = rollLootTable(table, mulberry32(3));
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ defId: 'loot_scrap', quantity: 1 });
    expect(result.slice(1)).toEqual([
      { defId: 'item_medkit', quantity: 1 },
      { defId: 'ammo_9mm', quantity: 12 },
    ]);
  });

  it('aceita tabela só de garantidos com zero rolagens', () => {
    const table: LootTable = {
      id: 'guaranteed_only',
      rolls: 0,
      entries: [],
      guaranteed: [entry('item_medkit'), entry('ammo_9mm', 10, 10, 0)],
    };

    expect(rollLootTable(table, mulberry32(1))).toEqual([
      { defId: 'item_medkit', quantity: 1 },
      { defId: 'ammo_9mm', quantity: 10 },
    ]);
  });

  it('sorteia quantidades inteiras dentro de min..max', () => {
    const table: LootTable = {
      id: 'ranges',
      rolls: 300,
      entries: [entry('loot_scrap', 2, 4, 1), entry('ammo_9mm', 5, 9, 1)],
    };

    const result = rollLootTable(table, mulberry32(99));
    expect(result).toHaveLength(300);

    const seen = new Set<string>();
    for (const roll of result) {
      seen.add(roll.defId);
      const source = table.entries.find((item) => item.defId === roll.defId);
      expect(source, roll.defId).toBeDefined();
      if (!source) {
        continue;
      }
      expect(Number.isInteger(roll.quantity)).toBe(true);
      expect(roll.quantity).toBeGreaterThanOrEqual(source.min);
      expect(roll.quantity).toBeLessThanOrEqual(source.max);
    }

    expect([...seen].sort()).toEqual(['ammo_9mm', 'loot_scrap']);
  });

  it('distribuição de 10k rolagens respeita os pesos dentro da tolerância', () => {
    const table: LootTable = { ...LOOT_TABLES.common_crate, rolls: 1 };
    const samples = 10_000;
    const rng = mulberry32(424242);
    const counts = new Map<string, number>();

    for (let index = 0; index < samples; index += 1) {
      for (const roll of rollLootTable(table, rng)) {
        counts.set(roll.defId, (counts.get(roll.defId) ?? 0) + 1);
      }
    }

    const totalWeight = table.entries.reduce((sum, item) => sum + item.weight, 0);
    const tolerance = 0.012;

    for (const item of table.entries) {
      const expected = item.weight / totalWeight;
      const observed = (counts.get(item.defId) ?? 0) / samples;
      expect(
        Math.abs(observed - expected),
        `${item.defId}: esperado ${expected.toFixed(4)}, observado ${observed.toFixed(4)}`,
      ).toBeLessThanOrEqual(tolerance);
    }
  });
});

describe('tabelas inválidas', () => {
  const validEntries = [entry('loot_scrap', 1, 1, 1)];

  function bad(overrides: Partial<LootTable>): LootTable {
    return { id: 'bad_table', rolls: 1, entries: validEntries, ...overrides };
  }

  it('rejeita defId vazio', () => {
    expect(() => rollLootTable(bad({ entries: [entry('   ')] }), mulberry32(1))).toThrow(
      /defId vazio/,
    );
  });

  it('defId inexistente lança', () => {
    expect(() =>
      rollLootTable(bad({ entries: [entry('item_inexistente')] }), mulberry32(1)),
    ).toThrow(/defId inexistente "item_inexistente"/);

    expect(() =>
      rollLootTable(
        bad({ guaranteed: [entry('item_fantasma', 1, 1, 0)] }),
        mulberry32(1),
      ),
    ).toThrow(/defId inexistente "item_fantasma"/);
  });

  it('rejeita peso zero ou negativo', () => {
    expect(() =>
      rollLootTable(bad({ entries: [entry('loot_scrap', 1, 1, 0)] }), mulberry32(1)),
    ).toThrow(/peso inválido/);
    expect(() =>
      rollLootTable(bad({ entries: [entry('loot_scrap', 1, 1, -5)] }), mulberry32(1)),
    ).toThrow(/peso inválido/);
  });

  it('rejeita tabela sem nenhum peso válido', () => {
    expect(() =>
      rollLootTable(
        bad({ entries: [entry('loot_scrap', 1, 1, 0), entry('ammo_9mm', 1, 1, -1)] }),
        mulberry32(1),
      ),
    ).toThrow(/peso inválido/);
  });

  it('rejeita min > max', () => {
    expect(() =>
      rollLootTable(bad({ entries: [entry('loot_scrap', 3, 2, 1)] }), mulberry32(1)),
    ).toThrow(/intervalo inválido/);
  });

  it('rejeita min menor que 1', () => {
    expect(() =>
      rollLootTable(bad({ entries: [entry('loot_scrap', 0, 2, 1)] }), mulberry32(1)),
    ).toThrow(/intervalo inválido/);
  });

  it('rejeita rolls negativo ou fracionário', () => {
    expect(() => rollLootTable(bad({ rolls: -1 }), mulberry32(1))).toThrow(/rolls/);
    expect(() => rollLootTable(bad({ rolls: 1.5 }), mulberry32(1))).toThrow(/rolls/);
  });

  it('rejeita tabela totalmente vazia', () => {
    expect(() => rollLootTable(bad({ rolls: 0, entries: [] }), mulberry32(1))).toThrow(
      /sem entradas/,
    );
  });

  it('rejeita rolls > 0 sem entradas mesmo com garantidos', () => {
    expect(() =>
      rollLootTable(
        bad({ rolls: 1, entries: [], guaranteed: [entry('item_medkit')] }),
        mulberry32(1),
      ),
    ).toThrow(/ao menos uma entrada/);
  });

  it('rejeita garantido com intervalo inválido', () => {
    expect(() =>
      rollLootTable(bad({ guaranteed: [entry('item_medkit', 2, 1, 0)] }), mulberry32(1)),
    ).toThrow(/intervalo inválido/);
  });

  it('validateLootTable aceita as tabelas canônicas', () => {
    const allTables: readonly LootTableId[] = [
      ...TABLE_IDS,
      ...P2B_ENEMY_TABLE_IDS,
      'vault_crate',
      'keycard_crate',
    ];
    for (const id of allTables) {
      expect(() => validateLootTable(LOOT_TABLES[id])).not.toThrow();
    }
  });
});

describe('ContainerLoot — saque autônomo de facção (WP2.2)', () => {
  it('takeItemsForFaction retira no máximo N itens, marca saqueado e não duplica', () => {
    const loot = new ContainerLoot({
      id: 'container-test',
      title: 'Caixa Teste',
      x: 0,
      y: 0,
      seed: 23003,
      tableId: 'rare_crate',
    });
    const initial = loot.content.length;
    expect(initial).toBeGreaterThan(1);
    expect(loot.isLootedByFaction).toBe(false);

    const first = loot.takeItemsForFaction(1);
    expect(first).toHaveLength(1);
    expect(loot.content).toHaveLength(initial - 1);
    expect(loot.isLootedByFaction).toBe(true);

    const rest = loot.takeItemsForFaction(10);
    expect(rest).toHaveLength(initial - 1);
    expect(loot.content).toHaveLength(0);
    expect(loot.peekRolls()).toEqual([]);

    // Segunda chamada no container vazio nunca duplica loot.
    expect(loot.takeItemsForFaction(10)).toEqual([]);
  });
});

describe('keycard — contrato de loot v0.4 (D5)', () => {
  it('oferece uma tabela dedicada com 0 rolagens e 1 keycard garantido', () => {
    expect(KEYCARD_LOOT_TABLE_ID).toBe('keycard_crate');
    const table = getLootTable(KEYCARD_LOOT_TABLE_ID);
    expect(table).toBe(LOOT_TABLES.keycard_crate);
    expect(table?.rolls).toBe(0);
    expect(table?.entries).toEqual([]);
    expect(table?.guaranteed).toEqual([entry('item_keycard', 1, 1, 0)]);
    expect(() => validateLootTable(table as LootTable)).not.toThrow();
  });

  it('rola o keycard de forma determinística para qualquer seed', () => {
    const expected = [{ defId: 'item_keycard', quantity: 1 }];
    expect(rollLootTable(LOOT_TABLES.keycard_crate, mulberry32(42))).toEqual(expected);
    expect(rollLootTable(LOOT_TABLES.keycard_crate, mulberry32(4242))).toEqual(expected);
  });

  it('aceita item_keycard como garantido em qualquer tabela canônica', () => {
    const table: LootTable = {
      ...LOOT_TABLES.common_crate,
      rolls: 0,
      entries: [],
      guaranteed: [entry('item_keycard', 1, 1, 0)],
    };

    expect(() => validateLootTable(table)).not.toThrow();
    expect(rollLootTable(table, mulberry32(7))).toEqual([
      { defId: 'item_keycard', quantity: 1 },
    ]);
  });
});
