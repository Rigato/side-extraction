import { describe, expect, it } from 'vitest';
import {
  CRAFT_RECIPES,
  applyConsumptionSteps,
  availableIngredients,
  canCraft,
  disassemblyOutputs,
  disassemblyYield,
  formatDisassemblyYield,
  getCraftRecipe,
  maxCraftable,
  missingIngredients,
  planCraft,
  planCraftRecipe,
  planDisassembly,
  validateCraftRecipes,
  type CraftRecipe,
} from '../src/shared/crafting';
import { ITEM_DEFS, type GridItem, type InventoryGrid, type ItemInstance } from '../src/shared/items';

function item(instanceId: string, defId: string, quantity = 1): ItemInstance {
  return { instanceId, defId, quantity };
}

function grid(width: number, height: number, items: GridItem[] = []): InventoryGrid {
  return { width, height, items };
}

function snapshot(value: unknown): string {
  return JSON.stringify(value);
}

describe('crafting — tabela de receitas', () => {
  it('tem 17 receitas válidas, únicas, todas na Bancada', () => {
    expect(CRAFT_RECIPES).toHaveLength(17);
    expect(validateCraftRecipes(CRAFT_RECIPES)).toEqual([]);
    expect(new Set(CRAFT_RECIPES.map((recipe) => recipe.recipeId)).size).toBe(17);
    const recipes: readonly CraftRecipe[] = CRAFT_RECIPES;
    for (const recipe of recipes) {
      expect(recipe.station).toBe('workbench');
      expect(recipe.iconKey).not.toBeNull();
      if (recipe.special !== undefined) {
        expect(recipe.outputDefId, recipe.recipeId).toBeNull();
        expect(recipe.special, recipe.recipeId).toBe('pet_drone');
      } else {
        expect(recipe.outputDefId, recipe.recipeId).not.toBeNull();
        expect(ITEM_DEFS[recipe.outputDefId as string], recipe.recipeId).toBeTruthy();
      }
      for (const ingredient of recipe.ingredients) {
        expect(ITEM_DEFS[ingredient.defId]).toBeTruthy();
        expect(Number.isInteger(ingredient.quantity)).toBe(true);
      }
    }
  });

  it('cobre munição 9mm/12g, granada, medkit e os 5 mods', () => {
    expect(getCraftRecipe('craft_ammo_9mm')?.outputDefId).toBe('ammo_9mm');
    expect(getCraftRecipe('craft_ammo_12g')?.outputDefId).toBe('ammo_12g');
    expect(getCraftRecipe('craft_grenade')?.ingredients).toEqual([
      { defId: 'loot_scrap', quantity: 2 },
      { defId: 'loot_electronics', quantity: 1 },
    ]);
    expect(getCraftRecipe('craft_medkit')?.ingredients).toEqual([
      { defId: 'loot_medsupplies', quantity: 2 },
      { defId: 'loot_scrap', quantity: 1 },
    ]);
    expect(getCraftRecipe('craft_medkit_large')).toMatchObject({
      outputDefId: 'item_medkit_large',
      outputQuantity: 1,
      iconKey: 'icon_medkit_large',
    });
    expect(getCraftRecipe('craft_medkit_large')?.ingredients).toEqual([
      { defId: 'loot_medsupplies', quantity: 3 },
      { defId: 'loot_scrap', quantity: 2 },
    ]);
    const mods = CRAFT_RECIPES.filter((recipe) =>
      (recipe.outputDefId ?? '').startsWith('mod_'),
    );
    expect(mods).toHaveLength(7);
    expect(getCraftRecipe('receita-inexistente')).toBeUndefined();
  });

  it('cobre os novos calibres (5.56/7.62/40mm) e as coronhas com custos coerentes', () => {
    const ammo556 = getCraftRecipe('craft_ammo_556');
    const ammo762 = getCraftRecipe('craft_ammo_762');
    const ammo40 = getCraftRecipe('craft_ammo_40mm');
    expect(ammo556?.outputDefId).toBe('ammo_556');
    expect(ammo762?.outputDefId).toBe('ammo_762');
    expect(ammo40?.outputDefId).toBe('ammo_40mm');
    expect(ammo556?.iconKey).toBe('icon_ammo_556');
    expect(ammo762?.iconKey).toBe('icon_ammo_762');
    expect(ammo40?.iconKey).toBe('icon_ammo_40mm');

    const cost = (recipe: CraftRecipe | undefined): number =>
      (recipe?.ingredients ?? []).reduce((total, item) => total + item.quantity, 0);
    expect(cost(ammo40)).toBeGreaterThan(cost(ammo556));
    expect(cost(ammo40)).toBeGreaterThan(cost(ammo762));
    expect(ammo40?.ingredients.some((item) => item.defId === 'loot_electronics')).toBe(true);

    expect(getCraftRecipe('craft_mod_stock_light')?.outputDefId).toBe('mod_stock_light');
    expect(getCraftRecipe('craft_mod_stock_heavy')?.outputDefId).toBe('mod_stock_heavy');
    for (const id of ['craft_mod_stock_light', 'craft_mod_stock_heavy']) {
      const ingredients = getCraftRecipe(id)?.ingredients.map((item) => item.defId) ?? [];
      expect(ingredients).toContain('loot_scrap');
      expect(ingredients).toContain('loot_electronics');
    }
  });

  it('detecta tabelas inválidas (quantidade fracionária, destino desconhecido)', () => {
    const bad: CraftRecipe = {
      recipeId: 'bad',
      outputDefId: 'def_inexistente',
      outputQuantity: 1.5,
      ingredients: [{ defId: 'loot_scrap', quantity: 0 }],
      station: 'workbench',
      description: '',
      iconKey: null,
    };
    expect(validateCraftRecipes([bad]).length).toBeGreaterThan(0);
  });

  it('P5.3: valida receita especial com outputDefId null e rejeita combinações inválidas', () => {
    const special = getCraftRecipe('craft_pet_drone');
    expect(special).toMatchObject({
      outputDefId: null,
      outputQuantity: 1,
      special: 'pet_drone',
      iconKey: 'icon_pet_safe',
    });
    expect(special?.ingredients).toEqual([
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 8 },
      { defId: 'loot_medsupplies', quantity: 4 },
    ]);
    expect(validateCraftRecipes([special!])).toEqual([]);

    const expedition = getCraftRecipe('craft_backpack_expedition');
    expect(expedition).toMatchObject({
      outputDefId: 'equip_backpack_expedition',
      outputQuantity: 1,
      iconKey: 'icon_backpack_expedition',
    });
    expect(expedition?.ingredients).toEqual([
      { defId: 'loot_scrap', quantity: 14 },
      { defId: 'loot_electronics', quantity: 10 },
      { defId: 'loot_medsupplies', quantity: 6 },
    ]);
    expect(expedition?.special).toBeUndefined();

    // Sem special, outputDefId null é inválido.
    const nullWithoutSpecial: CraftRecipe = {
      recipeId: 'null-output',
      outputDefId: null,
      outputQuantity: 1,
      ingredients: [{ defId: 'loot_scrap', quantity: 1 }],
      station: 'workbench',
      description: '',
      iconKey: null,
    };
    expect(validateCraftRecipes([nullWithoutSpecial]).length).toBeGreaterThan(0);

    // Special com outputDefId preenchido é inválido.
    const specialWithOutput: CraftRecipe = {
      ...special!,
      outputDefId: 'loot_scrap',
    };
    expect(validateCraftRecipes([specialWithOutput]).length).toBeGreaterThan(0);

    // Special desconhecido é inválido.
    const unknownSpecial: CraftRecipe = {
      ...special!,
      special: 'unknown' as CraftRecipe['special'],
    };
    expect(validateCraftRecipes([unknownSpecial]).length).toBeGreaterThan(0);
  });
});

describe('crafting — disponibilidade Stash + Mochila', () => {
  it('soma pilhas das duas grades e ignora o cinto (fora do contrato)', () => {
    const stash = grid(4, 2, [
      { instance: item('a', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('b', 'loot_electronics'), x: 1, y: 0 },
    ]);
    const backpack = grid(4, 2, [
      { instance: item('c', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('belt-ammo', 'ammo_9mm', 12), x: 1, y: 0 },
    ]);

    expect(availableIngredients(stash, backpack)).toEqual({
      loot_scrap: 2,
      loot_electronics: 1,
      ammo_9mm: 12,
    });
  });

  it('arredonda para baixo o número máximo de receitas', () => {
    const stash = grid(4, 2, [
      { instance: item('a', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('b', 'loot_scrap'), x: 1, y: 0 },
      { instance: item('c', 'loot_scrap'), x: 2, y: 0 },
      { instance: item('d', 'loot_scrap'), x: 3, y: 0 },
      { instance: item('e', 'loot_scrap'), x: 0, y: 1 },
    ]);
    const backpack = grid(2, 1);
    const ammo = getCraftRecipe('craft_ammo_9mm')!;
    const shotgun = getCraftRecipe('craft_ammo_12g')!;

    expect(maxCraftable(ammo, stash, backpack)).toBe(2);
    expect(maxCraftable(shotgun, stash, backpack)).toBe(1);
  });

  it('reporta faltas parciais sem números negativos', () => {
    const recipe = getCraftRecipe('craft_grenade')!;
    const stash = grid(3, 2, [{ instance: item('scrap', 'loot_scrap'), x: 0, y: 0 }]);
    const backpack = grid(3, 2, [
      { instance: item('elec', 'loot_electronics'), x: 0, y: 0 },
    ]);
    const available = availableIngredients(stash, backpack);

    expect(missingIngredients(recipe, available)).toEqual([
      { defId: 'loot_scrap', quantity: 1 },
    ]);
    expect(canCraft('craft_grenade', stash, backpack)).toBe(false);
  });
});

describe('crafting — plano atômico', () => {
  it('consome Stash antes da Mochila e entrega na Stash sem mutar as entradas', () => {
    const stash = grid(6, 2, [
      { instance: item('s-scrap-1', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('s-scrap-2', 'loot_scrap'), x: 1, y: 0 },
    ]);
    const backpack = grid(4, 2, [
      { instance: item('b-elec', 'loot_electronics'), x: 0, y: 0 },
    ]);
    const before = snapshot({ stash, backpack });

    const plan = planCraft('craft_grenade', stash, backpack);

    expect(plan.ok).toBe(true);
    expect(plan.target).toBe('stash');
    expect(plan.output).toEqual({ defId: 'item_grenade', quantity: 1 });
    expect(plan.steps).toEqual([
      { target: 'stash', instanceId: 's-scrap-1', quantity: 1 },
      { target: 'stash', instanceId: 's-scrap-2', quantity: 1 },
      { target: 'backpack', instanceId: 'b-elec', quantity: 1 },
    ]);
    expect(snapshot({ stash, backpack })).toBe(before);
  });

  it('o plano é aplicável em clones e zera somente as instâncias consumidas', () => {
    const stash = grid(6, 2, [
      { instance: item('s-scrap-1', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('s-scrap-2', 'loot_scrap'), x: 1, y: 0 },
    ]);
    const backpack = grid(4, 2, [
      { instance: item('b-elec', 'loot_electronics'), x: 0, y: 0 },
    ]);
    const simStash = grid(6, 2, stash.items.map((entry) => ({
      instance: { ...entry.instance },
      x: entry.x,
      y: entry.y,
    })));
    const simBackpack = grid(4, 2, backpack.items.map((entry) => ({
      instance: { ...entry.instance },
      x: entry.x,
      y: entry.y,
    })));
    const plan = planCraft('craft_grenade', stash, backpack);
    applyConsumptionSteps(simStash, simBackpack, plan.steps);

    expect(simStash.items).toHaveLength(0);
    expect(simBackpack.items).toHaveLength(0);
    expect(stash.items).toHaveLength(2);
    expect(backpack.items).toHaveLength(1);
  });

  it('planeja craft de 5.56 e coronha pesada consumindo sucata + eletrônicos', () => {
    const stash = grid(6, 2, [
      { instance: item('s-1', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('s-2', 'loot_scrap'), x: 1, y: 0 },
      { instance: item('s-3', 'loot_scrap'), x: 2, y: 0 },
      { instance: item('s-4', 'loot_scrap'), x: 3, y: 0 },
      { instance: item('e-1', 'loot_electronics'), x: 4, y: 0 },
      { instance: item('e-2', 'loot_electronics'), x: 5, y: 0 },
    ]);
    const backpack = grid(6, 3);

    const stock = planCraft('craft_mod_stock_heavy', stash, backpack);
    expect(stock.ok).toBe(true);
    expect(stock.output).toEqual({ defId: 'mod_stock_heavy', quantity: 1 });
    expect(stock.steps).toHaveLength(6);

    const ammo = planCraft('craft_ammo_556', stash, backpack);
    expect(ammo.ok).toBe(true);
    expect(ammo.output).toEqual({ defId: 'ammo_556', quantity: 30 });

    const ammo40 = planCraft('craft_ammo_40mm', stash, backpack);
    expect(ammo40.ok).toBe(false);
    expect(ammo40.reason).toBe('missing-ingredients');
  });

  it('receita desconhecida e faltas parciais não geram passos de consumo', () => {
    const stash = grid(3, 2, [{ instance: item('scrap', 'loot_scrap'), x: 0, y: 0 }]);
    const backpack = grid(3, 2);

    expect(planCraft('nao-existe', stash, backpack)).toMatchObject({
      ok: false,
      reason: 'unknown-recipe',
      steps: [],
    });
    expect(planCraft('craft_grenade', stash, backpack)).toMatchObject({
      ok: false,
      reason: 'missing-ingredients',
      steps: [],
      missing: [
        { defId: 'loot_scrap', quantity: 1 },
        { defId: 'loot_electronics', quantity: 1 },
      ],
    });
  });

  it('recusa sem espaço mesmo depois de liberar células (plano sintético)', () => {
    const synthetic: CraftRecipe = {
      recipeId: 'probe',
      outputDefId: 'item_medkit_large', // 2×1 (não cabe na grade 1×1)
      outputQuantity: 1,
      ingredients: [{ defId: 'loot_scrap', quantity: 1 }],
      station: 'workbench',
      description: 'probe',
      iconKey: null,
    };
    const stash = grid(1, 1, [{ instance: item('scrap', 'loot_scrap'), x: 0, y: 0 }]);
    const backpack = grid(1, 1, [{ instance: item('key', 'item_keycard'), x: 0, y: 0 }]);

    const plan = planCraftRecipe(synthetic, stash, backpack);
    expect(plan).toMatchObject({ ok: false, reason: 'no-space', target: null });
    expect(stash.items[0]?.instance.quantity).toBe(1);
  });

  it('recusa por peso quando o destino é a Mochila (stash travada)', () => {
    const synthetic: CraftRecipe = {
      recipeId: 'probe-weight',
      outputDefId: 'ammo_9mm',
      outputQuantity: 1,
      ingredients: [{ defId: 'loot_scrap', quantity: 1 }],
      station: 'workbench',
      description: 'probe',
      iconKey: null,
    };
    const stash = grid(2, 1, [{ instance: item('scrap', 'loot_scrap'), x: 0, y: 0 }]);
    const backpack = grid(2, 1, [{ instance: item('key', 'item_keycard'), x: 1, y: 0 }]);

    const plan = planCraftRecipe(synthetic, stash, backpack, {
      stashAvailable: false,
      beltWeightKg: 0,
      maxWeightKg: 0,
    });
    expect(plan).toMatchObject({ ok: false, reason: 'overweight', target: null });
  });

  it('P5.3: planCraft de craft_pet_drone é ok sem output e sem exigir espaço/peso', () => {
    const stash = grid(16, 4, [
      ...Array.from({ length: 12 }, (_, i) =>
        ({ instance: item(`scrap-${i}`, 'loot_scrap'), x: i, y: 0 }),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        ({ instance: item(`med-${i}`, 'loot_medsupplies'), x: i, y: 1 }),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        ({ instance: item(`elec-${i}`, 'loot_electronics'), x: i, y: 2 }),
      ),
    ]);
    const backpack = grid(1, 1);
    const before = snapshot({ stash, backpack });

    const plan = planCraft('craft_pet_drone', stash, backpack, {
      stashAvailable: false,
      beltWeightKg: 0,
      maxWeightKg: 0,
    });

    expect(plan).toMatchObject({
      ok: true,
      reason: null,
      output: null,
      target: null,
      special: 'pet_drone',
      missing: [],
    });
    expect(plan.consume).toEqual([
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 8 },
      { defId: 'loot_medsupplies', quantity: 4 },
    ]);
    expect(plan.steps).toHaveLength(24);
    expect(plan.steps.every((step) => step.target === 'stash')).toBe(true);
    expect(plan.steps.reduce((sum, step) => sum + step.quantity, 0)).toBe(24);
    expect(snapshot({ stash, backpack })).toBe(before);

    // Aplicação em clones zera os ingredientes consumidos.
    const simStash = grid(16, 4, stash.items.map((e) => ({
      instance: { ...e.instance },
      x: e.x,
      y: e.y,
    })));
    const simBackpack = grid(1, 1);
    applyConsumptionSteps(simStash, simBackpack, plan.steps);
    expect(simStash.items).toHaveLength(0);
    expect(stash.items).toHaveLength(24);

    // Ingredientes faltando ainda bloqueiam a receita especial.
    expect(planCraft('craft_pet_drone', grid(2, 1), grid(2, 1))).toMatchObject({
      ok: false,
      reason: 'missing-ingredients',
      special: 'pet_drone',
      missing: [
        { defId: 'loot_scrap', quantity: 12 },
        { defId: 'loot_electronics', quantity: 8 },
        { defId: 'loot_medsupplies', quantity: 4 },
      ],
    });
  });

  it('P5.3: craft_backpack_expedition consome 14 sucata + 10 eletrônicos + 6 suprimentos e entrega o item', () => {
    const stash = grid(16, 4, [
      ...Array.from({ length: 14 }, (_, i) =>
        ({ instance: item(`scrap-${i}`, 'loot_scrap'), x: i, y: 0 }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        ({ instance: item(`med-${i}`, 'loot_medsupplies'), x: i, y: 1 }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        ({ instance: item(`elec-${i}`, 'loot_electronics'), x: i, y: 2 }),
      ),
    ]);
    const backpack = grid(4, 4);
    const plan = planCraft('craft_backpack_expedition', stash, backpack);

    expect(plan).toMatchObject({
      ok: true,
      reason: null,
      target: 'stash',
      special: null,
      output: { defId: 'equip_backpack_expedition', quantity: 1 },
    });
    expect(plan.consume).toEqual([
      { defId: 'loot_scrap', quantity: 14 },
      { defId: 'loot_electronics', quantity: 10 },
      { defId: 'loot_medsupplies', quantity: 6 },
    ]);
    expect(plan.steps).toHaveLength(30);
  });
});

describe('crafting — desmontagem em campo', () => {
  it('tabela determinística por categoria/valor, com arredondamento para baixo', () => {
    expect(disassemblyYield('weapon_pistol')).toEqual({ scrap: 2, electronics: 0 });
    expect(disassemblyYield('weapon_smg')).toEqual({ scrap: 4, electronics: 0 });
    expect(disassemblyYield('weapon_shotgun')).toEqual({ scrap: 6, electronics: 1 });
    expect(disassemblyYield('mod_optic')).toEqual({ scrap: 1, electronics: 1 });
    expect(disassemblyYield('mod_extended_mag')).toEqual({ scrap: 1, electronics: 2 });
    expect(disassemblyYield('mod_compensator')).toEqual({ scrap: 1, electronics: 0 });
    expect(disassemblyYield('equip_body_armor_basic')).toEqual({ scrap: 3, electronics: 1 });
    expect(disassemblyYield('equip_belt_basic')).toEqual({ scrap: 1, electronics: 0 });

    // Consumíveis, munição, explosivos, loot e keycard NÃO são desmontáveis.
    for (const defId of ['item_medkit', 'ammo_9mm', 'item_grenade', 'loot_scrap', 'item_keycard']) {
      expect(disassemblyYield(defId)).toBeNull();
    }

    expect(disassemblyYield('weapon_pistol', 3)).toEqual({ scrap: 6, electronics: 0 });
    expect(disassemblyYield('weapon_pistol', 2.9)).toEqual({ scrap: 4, electronics: 0 });
    expect(disassemblyYield('weapon_pistol', 0)).toEqual({ scrap: 0, electronics: 0 });
    expect(formatDisassemblyYield(disassemblyYield('weapon_shotgun'))).toBe(
      '6× Sucata · 1× Eletrônicos',
    );
    expect(formatDisassemblyYield(null)).toBe('SEM APROVEITAMENTO');
  });

  it('entrega na Mochila e nunca muta a grade de entrada', () => {
    const backpack = grid(3, 3, [{ instance: item('pistol', 'weapon_pistol'), x: 0, y: 0 }]);
    const before = snapshot(backpack);

    const plan = planDisassembly(backpack.items[0]!.instance, backpack);

    expect(plan.ok).toBe(true);
    expect(plan.target).toBe('backpack');
    expect(plan.yield).toEqual({ scrap: 2, electronics: 0 });
    expect(snapshot(backpack)).toBe(before);
  });

  it('recusa sem espaço e preserva o item de origem', () => {
    // P5.5: a pistola rende 2 sucatas numa pilha 1×1; o espaço liberado fica
    // coberto por cartões sobrepostos (grade 2×1 lotada sem célula livre).
    const backpack = grid(2, 1, [
      { instance: item('pistol', 'weapon_pistol'), x: 0, y: 0 },
      { instance: item('key-a', 'item_keycard'), x: 0, y: 0 },
      { instance: item('key', 'item_keycard'), x: 1, y: 0 },
    ]);

    const plan = planDisassembly(backpack.items[0]!.instance, backpack);
    expect(plan).toMatchObject({ ok: false, reason: 'no-space', target: null });
    expect(backpack.items.map((entry) => entry.instance.instanceId)).toEqual([
      'pistol',
      'key-a',
      'key',
    ]);
  });

  it('recusa itens não desmontáveis antes de qualquer simulação', () => {
    const backpack = grid(3, 2, [
      { instance: item('medkit', 'item_medkit'), x: 0, y: 0 },
    ]);
    expect(planDisassembly(backpack.items[0]!.instance, backpack)).toMatchObject({
      ok: false,
      reason: 'not-disassemblable',
    });
  });

  it('entrega outputs 1×1 em ordem estável (sucata antes de eletrônicos no empate) e desmonta pacote 2×2', () => {
    // P5.5: loot_scrap e loot_electronics são ambos 1×1; o desempate
    // determinístico por defId decrescente coloca a sucata primeiro.
    expect(
      disassemblyOutputs({ scrap: 2, electronics: 1 }).map((entry) => entry.defId),
    ).toEqual(['loot_scrap', 'loot_electronics']);

    // Mochila cheia (keycards 1×1) exceto a armadura leve 2×2 em (4,0) e uma
    // célula livre em (2,0): os 3 materiais 1×1 cabem no espaço liberado.
    const items: GridItem[] = [];
    const reserved = new Set([
      '4,0',
      '5,0',
      '4,1',
      '5,1',
      '2,0',
    ]);
    let card = 0;
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        if (reserved.has(`${x},${y}`)) {
          continue;
        }
        card += 1;
        items.push({ instance: item(`card-${card}`, 'item_keycard'), x, y });
      }
    }
    const armor = item('armor-light', 'equip_body_armor_light');
    items.push({ instance: armor, x: 4, y: 0 });
    const backpack = grid(8, 6, items);

    const plan = planDisassembly(armor, backpack);
    expect(plan).toMatchObject({
      ok: true,
      reason: null,
      target: 'backpack',
      yield: { scrap: 2, electronics: 1 },
    });
  });
});

describe('crafting — talentos de logística (WP3.2)', () => {
  it('costMultiplier 0,85 reduz o custo com piso 1 e mantém o plano atômico', () => {
    const stash = grid(3, 2, [{ instance: item('scrap', 'loot_scrap'), x: 0, y: 0 }]);
    const backpack = grid(2, 2);

    expect(planCraft('craft_ammo_9mm', stash, backpack).ok).toBe(false);
    const discounted = planCraft('craft_ammo_9mm', stash, backpack, {
      costMultiplier: 0.85,
    });
    expect(discounted.ok).toBe(true);
    expect(discounted.consume).toEqual([{ defId: 'loot_scrap', quantity: 1 }]);
    expect(discounted.steps).toEqual([
      { target: 'stash', instanceId: 'scrap', quantity: 1 },
    ]);

    const grenadeStash = grid(4, 2, [
      { instance: item('s1', 'loot_scrap'), x: 0, y: 0 },
      { instance: item('e1', 'loot_electronics'), x: 1, y: 0 },
    ]);
    const grenade = planCraft('craft_grenade', grenadeStash, grid(2, 2), {
      costMultiplier: 0.85,
    });
    expect(grenade.ok).toBe(true);
    expect(grenade.consume).toEqual([
      { defId: 'loot_scrap', quantity: 1 },
      { defId: 'loot_electronics', quantity: 1 },
    ]);

    // Neutro continua igual à receita canônica.
    const neutral = planCraft('craft_ammo_9mm', stash, backpack, {
      costMultiplier: 1,
    });
    expect(neutral.ok).toBe(false);
    expect(neutral.consume).toEqual([{ defId: 'loot_scrap', quantity: 2 }]);
  });

  it('scrapBonus soma +1 sucata apenas em itens desmontáveis com rendimento', () => {
    expect(disassemblyYield('weapon_pistol', 1, ITEM_DEFS, 1)).toEqual({
      scrap: 3,
      electronics: 0,
    });
    expect(disassemblyYield('item_medkit', 1, ITEM_DEFS, 1)).toBeNull();
    expect(disassemblyYield('loot_scrap', 1, ITEM_DEFS, 1)).toBeNull();

    const backpack = grid(3, 3, [
      { instance: item('pistol', 'weapon_pistol'), x: 0, y: 0 },
    ]);
    const plan = planDisassembly(backpack.items[0]!.instance, backpack, {
      scrapBonus: 1,
    });
    expect(plan.ok).toBe(true);
    expect(plan.yield).toEqual({ scrap: 3, electronics: 0 });
  });
});
