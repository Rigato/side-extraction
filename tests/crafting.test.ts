import { describe, expect, it } from 'vitest';
import {
  CRAFT_RECIPES,
  applyConsumptionSteps,
  availableIngredients,
  canCraft,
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
  it('tem 9 receitas válidas, únicas, todas na Bancada', () => {
    expect(CRAFT_RECIPES).toHaveLength(9);
    expect(validateCraftRecipes(CRAFT_RECIPES)).toEqual([]);
    expect(new Set(CRAFT_RECIPES.map((recipe) => recipe.recipeId)).size).toBe(9);
    for (const recipe of CRAFT_RECIPES) {
      expect(recipe.station).toBe('workbench');
      expect(recipe.iconKey).not.toBeNull();
      expect(ITEM_DEFS[recipe.outputDefId]).toBeTruthy();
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
    const mods = CRAFT_RECIPES.filter((recipe) => recipe.outputDefId.startsWith('mod_'));
    expect(mods).toHaveLength(5);
    expect(getCraftRecipe('receita-inexistente')).toBeUndefined();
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
      outputDefId: 'item_medkit', // 1×2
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
});

describe('crafting — desmontagem em campo', () => {
  it('tabela determinística por categoria/valor, com arredondamento para baixo', () => {
    expect(disassemblyYield('weapon_pistol')).toEqual({ scrap: 2, electronics: 0 });
    expect(disassemblyYield('weapon_smg')).toEqual({ scrap: 4, electronics: 0 });
    expect(disassemblyYield('weapon_shotgun')).toEqual({ scrap: 6, electronics: 1 });
    expect(disassemblyYield('mod_optic')).toEqual({ scrap: 1, electronics: 1 });
    expect(disassemblyYield('mod_extended_mag')).toEqual({ scrap: 1, electronics: 2 });
    expect(disassemblyYield('mod_compensator')).toEqual({ scrap: 1, electronics: 0 });
    expect(disassemblyYield('equip_body_armor_basic')).toEqual({ scrap: 1, electronics: 1 });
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
    const backpack = grid(2, 1, [
      { instance: item('pistol', 'weapon_pistol'), x: 0, y: 0 },
      { instance: item('key', 'item_keycard'), x: 1, y: 0 },
    ]);

    const plan = planDisassembly(backpack.items[0]!.instance, backpack);
    expect(plan).toMatchObject({ ok: false, reason: 'no-space', target: null });
    expect(backpack.items.map((entry) => entry.instance.instanceId)).toEqual([
      'pistol',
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
});
