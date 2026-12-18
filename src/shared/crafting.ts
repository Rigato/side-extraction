/**
 * Crafting da Bancada e desmontagem em campo (WP1.3) — módulo PURO.
 *
 * Sem Phaser, sem React, sem Event Bus e sem `localStorage`. As mesmas funções
 * são usadas pelo `InventorySystem` (backend), pela UI do Abrigo/Inventário e
 * pelos testes. Regras congeladas da v0.1:
 *
 * - A Bancada lê recursos de **Stash + Mochila + Cinto** (P6.4: o `beltGrid`
 *   é opcional; omitido mantém o contrato legado Stash + Mochila). O cinto
 *   tem paridade total com a mochila em custos e consumo.
 * - Consumo determinístico: **Stash primeiro, Mochila depois, Cinto por
 *   último** (quando fornecido), na ordem das entradas de cada grade. Nenhuma
 *   quantidade fracionária.
 * - Entrega determinística: **Stash primeiro**, Mochila se a Stash não comportar
 *   (ou estiver travada), com validação de espaço e de peso na Mochila.
 * - Planejamento nunca muta as grades recebidas: as simulações usam cópias.
 *   O backend aplica `applyConsumptionSteps` só depois do plano dizer `ok`.
 * - Desmontagem só existe para `weapon`/`mod`/`equipment` da Mochila; o backend
 *   ainda recusa itens equipados. O resultado é sempre `loot_scrap` e/ou
 *   `loot_electronics`, com tabela derivada de categoria/valor.
 */
import {
  addItem,
  findItem,
  removeItem,
  sumGridWeight,
} from './inventoryMath';
import {
  ITEM_DEFS,
  getItemDef,
  type EquipSlot,
  type ItemDef,
  type ItemId,
  type InventoryGrid,
  type ItemInstance,
} from './items';

export type CraftStation = 'workbench';

/** Ingrediente (ou produto) com quantidade inteira positiva. */
export interface CraftIngredient {
  readonly defId: ItemId;
  readonly quantity: number;
}

/** Saídas especiais que não geram item de inventário (P5.3). */
export type CraftSpecialOutput = 'pet_drone';

export interface CraftRecipe {
  readonly recipeId: string;
  /** `null` apenas em receitas com `special` (ex.: Pet Drone). */
  readonly outputDefId: ItemId | null;
  readonly outputQuantity: number;
  readonly ingredients: readonly CraftIngredient[];
  readonly station: CraftStation;
  readonly description: string;
  /** Chave do catálogo para o ícone; a UI usa SVG proporcional se ausente. */
  readonly iconKey: string | null;
  /** Efeito especial sem item entregue em grade (ex.: desbloqueia o Pet). */
  readonly special?: CraftSpecialOutput;
}

/**
 * Tabela da Bancada: 5 munições (9mm/12g/5.56/7.62/40mm), granada, medkit,
 * os 7 mods táticos (incluindo as coronhas leves/pesadas), a receita especial
 * `craft_pet_drone` (P5.3, disponível desde a Ala 1, sem outputDefId) e a
 * `craft_backpack_expedition` (P5.3). Custos em unidades de
 * `loot_scrap`/`loot_electronics`/`loot_medsupplies`, todos `stackMax: 1`
 * — cada unidade ocupa uma célula própria na origem e o consumo libera espaço
 * antes da entrega do produto.
 *
 * Progressão dos calibres P2.1: 5.56 e 7.62 exigem eletrônicos; 40mm é o mais
 * caro (5 sucatas + 3 eletrônicos para 3 cargas).
 */
export const CRAFT_RECIPES = [
  {
    recipeId: 'craft_ammo_9mm',
    outputDefId: 'ammo_9mm',
    outputQuantity: 30,
    ingredients: [{ defId: 'loot_scrap', quantity: 2 }],
    station: 'workbench',
    description: 'Estampa 30 cartuchos 9mm com sucata recuperada.',
    iconKey: 'icon_ammo_9mm',
  },
  {
    recipeId: 'craft_ammo_12g',
    outputDefId: 'ammo_12g',
    outputQuantity: 15,
    ingredients: [{ defId: 'loot_scrap', quantity: 3 }],
    station: 'workbench',
    description: 'Carrega 15 cartuchos 12g com sucata recuperada.',
    iconKey: 'icon_ammo_12g',
  },
  {
    recipeId: 'craft_grenade',
    outputDefId: 'item_grenade',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 2 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Monta uma granada com sucata e um circuito de disparo.',
    iconKey: 'icon_grenade',
  },
  {
    recipeId: 'craft_medkit',
    outputDefId: 'item_medkit',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_medsupplies', quantity: 2 },
      { defId: 'loot_scrap', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Reembala suprimentos médicos em um medkit esterilizado.',
    iconKey: 'icon_medkit',
  },
  {
    recipeId: 'craft_medkit_large',
    outputDefId: 'item_medkit_large',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_medsupplies', quantity: 3 },
      { defId: 'loot_scrap', quantity: 2 },
    ],
    station: 'workbench',
    description: 'Monta um Medkit Tático de campo com suprimentos e sucata.',
    iconKey: 'icon_medkit_large',
  },
  {
    recipeId: 'craft_mod_suppressor',
    outputDefId: 'mod_suppressor',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Usina um silenciador a partir de sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_mod_compensator',
    outputDefId: 'mod_compensator',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Usina um compensador a partir de sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_mod_optic',
    outputDefId: 'mod_optic',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Calibra uma mira óptica a partir de sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_mod_foregrip',
    outputDefId: 'mod_foregrip',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Usina uma empunhadura a partir de sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_mod_extended_mag',
    outputDefId: 'mod_extended_mag',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Adapta um carregador estendido com sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_ammo_556',
    outputDefId: 'ammo_556',
    outputQuantity: 30,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Prensa 30 cartuchos 5.56 com sucata e um circuito de espoleta.',
    iconKey: 'icon_ammo_556',
  },
  {
    recipeId: 'craft_ammo_762',
    outputDefId: 'ammo_762',
    outputQuantity: 20,
    ingredients: [
      { defId: 'loot_scrap', quantity: 4 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Recarrega 20 cartuchos 7.62 de rifle com pólvora e eletrônicos.',
    iconKey: 'icon_ammo_762',
  },
  {
    recipeId: 'craft_ammo_40mm',
    outputDefId: 'ammo_40mm',
    outputQuantity: 3,
    ingredients: [
      { defId: 'loot_scrap', quantity: 5 },
      { defId: 'loot_electronics', quantity: 3 },
    ],
    station: 'workbench',
    description: 'Monta 3 cargas 40mm de lança-granadas com sucata e eletrônicos.',
    iconKey: 'icon_ammo_40mm',
  },
  {
    recipeId: 'craft_mod_stock_light',
    outputDefId: 'mod_stock_light',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 3 },
      { defId: 'loot_electronics', quantity: 1 },
    ],
    station: 'workbench',
    description: 'Usina uma coronha leve com sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_mod_stock_heavy',
    outputDefId: 'mod_stock_heavy',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 4 },
      { defId: 'loot_electronics', quantity: 2 },
    ],
    station: 'workbench',
    description: 'Usina uma coronha pesada com sucata e eletrônicos.',
    iconKey: 'icon_workbench',
  },
  {
    recipeId: 'craft_pet_drone',
    outputDefId: null,
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 8 },
      { defId: 'loot_medsupplies', quantity: 4 },
    ],
    station: 'workbench',
    description: "Mini-Drone 'Mula-01' — Cofre Seguro 2×2",
    iconKey: 'icon_pet_safe',
    special: 'pet_drone',
  },
  {
    recipeId: 'craft_backpack_expedition',
    outputDefId: 'equip_backpack_expedition',
    outputQuantity: 1,
    ingredients: [
      { defId: 'loot_scrap', quantity: 14 },
      { defId: 'loot_electronics', quantity: 10 },
      { defId: 'loot_medsupplies', quantity: 6 },
    ],
    station: 'workbench',
    description: 'Monta uma Mochila de Expedição (10×7, 42 kg) para extrações longas.',
    iconKey: 'icon_backpack_expedition',
  },
] as const satisfies readonly CraftRecipe[];

/** ID literal de todas as receitas — usado no contrato do Event Bus. */
export type CraftRecipeId = (typeof CRAFT_RECIPES)[number]['recipeId'];

/** Busca uma receita pelo ID; `undefined` para IDs desconhecidos. */
export function getCraftRecipe(recipeId: string): CraftRecipe | undefined {
  return CRAFT_RECIPES.find((recipe) => recipe.recipeId === recipeId);
}

/** Validade estrutural da tabela (usada pelos testes e pelo boot). */
export function validateCraftRecipes(
  recipes: readonly CraftRecipe[],
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();

  for (const recipe of recipes) {
    if (!recipe.recipeId || seen.has(recipe.recipeId)) {
      errors.push(`recipeId inválido ou duplicado: ${recipe.recipeId}`);
    }
    seen.add(recipe.recipeId);

    if (!Number.isInteger(recipe.outputQuantity) || recipe.outputQuantity <= 0) {
      errors.push(`quantidade de saída inválida: ${recipe.recipeId}`);
    }
    if (recipe.special !== undefined) {
      if (recipe.special !== 'pet_drone') {
        errors.push(`saída especial inválida: ${recipe.recipeId}`);
      }
      if (recipe.outputDefId !== null) {
        errors.push(`receita especial não deve definir outputDefId: ${recipe.recipeId}`);
      }
    } else if (!recipe.outputDefId || !getItemDef(recipe.outputDefId)) {
      errors.push(`defId de saída desconhecido: ${recipe.outputDefId}`);
    }
    if (recipe.station !== 'workbench') {
      errors.push(`estação inválida: ${recipe.recipeId}`);
    }
    if (recipe.ingredients.length === 0) {
      errors.push(`receita sem ingredientes: ${recipe.recipeId}`);
    }

    const ingredientIds = new Set<string>();
    for (const ingredient of recipe.ingredients) {
      if (
        !Number.isInteger(ingredient.quantity) ||
        ingredient.quantity <= 0
      ) {
        errors.push(
          `quantidade de ingrediente inválida: ${recipe.recipeId}/${ingredient.defId}`,
        );
      }
      if (!getItemDef(ingredient.defId)) {
        errors.push(`ingrediente desconhecido: ${ingredient.defId}`);
      }
      if (ingredientIds.has(ingredient.defId)) {
        errors.push(`ingrediente duplicado: ${recipe.recipeId}/${ingredient.defId}`);
      }
      ingredientIds.add(ingredient.defId);
    }
  }

  return errors;
}

/* -------------------------------------------------------------------------- */
/* Disponibilidade (Stash + Mochila)                                          */
/* -------------------------------------------------------------------------- */

/**
 * Soma as quantidades de todos os `defId` das grades recebidas. O `belt` é
 * opcional (P6.4): quando fornecido, materiais do cinto contam com paridade
 * total à mochila; omitido/nulo preserva o contrato legado Stash + Mochila.
 * Não muta as grades.
 */
export function availableIngredients(
  stash: InventoryGrid | null | undefined,
  backpack: InventoryGrid | null | undefined,
  belt: InventoryGrid | null | undefined = null,
): Readonly<Record<ItemId, number>> {
  const totals: Record<ItemId, number> = {};

  for (const grid of [stash, backpack, belt]) {
    if (!grid) {
      continue;
    }
    for (const entry of grid.items) {
      const quantity = Math.max(0, entry.instance.quantity);
      if (quantity <= 0) {
        continue;
      }
      const defId = entry.instance.defId;
      totals[defId] = (totals[defId] ?? 0) + quantity;
    }
  }

  return totals;
}

/** Ingredientes que faltam, já com a quantidade restante (nunca negativa). */
export function missingIngredients(
  recipe: CraftRecipe,
  available: Readonly<Record<ItemId, number>>,
): readonly CraftIngredient[] {
  return recipe.ingredients
    .map((ingredient) => ({
      defId: ingredient.defId,
      quantity: Math.max(0, ingredient.quantity - (available[ingredient.defId] ?? 0)),
    }))
    .filter((ingredient) => ingredient.quantity > 0);
}

/**
 * Quantas unidades da receita os recursos permitem. Arredondamento para baixo
 * e determinístico (sem `Math.ceil`): 5 sucatas ÷ 2 por receita = 2 receitas.
 */
export function maxCraftable(
  recipe: CraftRecipe,
  stash: InventoryGrid | null | undefined,
  backpack: InventoryGrid | null | undefined,
  belt: InventoryGrid | null | undefined = null,
): number {
  const available = availableIngredients(stash, backpack, belt);
  let limit = Number.POSITIVE_INFINITY;

  for (const ingredient of recipe.ingredients) {
    const ratio = Math.floor((available[ingredient.defId] ?? 0) / ingredient.quantity);
    limit = Math.min(limit, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  }

  return Number.isFinite(limit) ? limit : 0;
}

/* -------------------------------------------------------------------------- */
/* Planejamento de craft                                                      */
/* -------------------------------------------------------------------------- */

export type CraftFailure =
  | 'unknown-recipe'
  | 'missing-ingredients'
  | 'no-space'
  | 'overweight';

export type CraftTarget = 'stash' | 'backpack';

/** Destino de consumo: inclui o cinto (P6.4) sem alterar `CraftTarget` de saída. */
export type CraftConsumptionTarget = CraftTarget | 'belt';

/** Um decréscimo a aplicar numa instância specificada por `instanceId`. */
export interface ConsumptionStep {
  readonly target: CraftConsumptionTarget;
  readonly instanceId: string;
  readonly quantity: number;
}

export interface CraftPlan {
  readonly ok: boolean;
  readonly reason: CraftFailure | null;
  readonly recipe: CraftRecipe | null;
  /** Quantidade total exigida por `defId` (sempre inteira). */
  readonly consume: readonly CraftIngredient[];
  /** Diminuições concretas, Stash antes da Mochila e do Cinto. */
  readonly steps: readonly ConsumptionStep[];
  /**
   * Produto entregue em grade; `null` em receitas especiais (sem item novo,
   * como `craft_pet_drone`).
   */
  readonly output: CraftIngredient | null;
  /** Grade de entrega do produto (`null` quando especial/falha). */
  readonly target: CraftTarget | null;
  readonly missing: readonly CraftIngredient[];
  /**
   * Ação especial a aplicar pelo backend após consumir os passos:
   * `'pet_drone'` libera o Cofre Seguro 2×2 (`petUnlocked = true`); `null` em
   * receitas normais.
   */
  readonly special: CraftSpecialOutput | null;
}

export interface CraftOptions {
  /** `false` na incursão: a Mochila vira o único destino possível. */
  readonly stashAvailable?: boolean;
  /**
   * WP3.1: peso adicional do cinto/equipamento fora da mochila, somado ao peso
   * da mochila na validação de peso.
   */
  readonly beltWeightKg?: number;
  /** Teto de peso da Mochila; default = sem limite. */
  readonly maxWeightKg?: number;
  /**
   * P6.4: grade do cinto equipado para leitura de ingredientes e consumo com
   * paridade à mochila. Também pode ser passada como último argumento
   * posicional de `planCraft`/`planCraftRecipe`/`canCraft`.
   */
  readonly beltGrid?: InventoryGrid | null;
  /**
   * WP3.2: multiplicador do custo em ingredientes (talento `logistics_discount`
   * = 0,85). Cada ingrediente vira `max(1, floor(quantidade × multiplicador))`;
   * ausente/1 mantém a receita original.
   */
  readonly costMultiplier?: number;
  /**
   * WP3.2: sucata extra fixa por desmontagem (talento `logistics_scrap` = 1).
   * Só se aplica quando a tabela base já rende sucata.
   */
  readonly scrapBonus?: number;
}

const CRAFT_COST_EPSILON = 1e-9;

function resolveCostMultiplier(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 1;
}

/** Ingredientes efetivos após o desconto de custo (puro; não muta). */
export function effectiveRecipeIngredients(
  recipe: CraftRecipe,
  costMultiplier = 1,
): readonly CraftIngredient[] {
  const multiplier = resolveCostMultiplier(costMultiplier);
  if (multiplier === 1) {
    return recipe.ingredients;
  }
  return recipe.ingredients.map((ingredient) => ({
    defId: ingredient.defId,
    quantity: Math.max(
      1,
      Math.floor(ingredient.quantity * multiplier + CRAFT_COST_EPSILON),
    ),
  }));
}

function failedPlan(
  reason: CraftFailure,
  recipe: CraftRecipe | null = null,
  missing: readonly CraftIngredient[] = [],
): CraftPlan {
  const special = recipe?.special ?? null;
  return {
    ok: false,
    reason,
    recipe,
    consume: recipe?.ingredients ?? [],
    steps: [],
    output:
      recipe && !special && recipe.outputDefId !== null
        ? { defId: recipe.outputDefId, quantity: recipe.outputQuantity }
        : null,
    target: null,
    missing,
    special,
  };
}

/** Cópia estrutural mínima para simular consumo/entrega sem tocar na origem. */
function cloneForPlan(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry) => {
      const instance: ItemInstance = { ...entry.instance };
      if (entry.instance.mods) {
        const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
        for (const [slot, mod] of Object.entries(entry.instance.mods)) {
          if (mod) {
            mods[slot as EquipSlot] = { ...mod };
          }
        }
        instance.mods = mods;
      }
      return { instance, x: entry.x, y: entry.y };
    }),
  };
}

/**
 * Aplica um plano de consumo a grades **já clonadas**. Exposto para o backend:
 * nunca chame com as grades publicadas na UI sem cloná-las antes. O `belt`
 * opcional (P6.4) é obrigatório apenas quando `steps` contém alvos `'belt'`.
 */
export function applyConsumptionSteps(
  stash: InventoryGrid,
  backpack: InventoryGrid,
  steps: readonly ConsumptionStep[],
  belt: InventoryGrid | null = null,
): void {
  for (const step of steps) {
    const grid =
      step.target === 'stash'
        ? stash
        : step.target === 'backpack'
          ? backpack
          : belt;
    if (!grid) {
      continue;
    }
    const entry = findItem(grid, step.instanceId);
    if (!entry) {
      continue;
    }

    if (step.quantity >= entry.instance.quantity) {
      removeItem(grid, step.instanceId);
    } else {
      entry.instance.quantity -= step.quantity;
    }
  }
}

/** Consome Stash inteira, depois Mochila, depois Cinto (quando fornecido). */
function buildConsumptionSteps(
  ingredients: readonly CraftIngredient[],
  stash: InventoryGrid,
  backpack: InventoryGrid,
  belt: InventoryGrid | null = null,
): ConsumptionStep[] {
  const steps: ConsumptionStep[] = [];

  for (const ingredient of ingredients) {
    let remaining = ingredient.quantity;

    for (const target of ['stash', 'backpack', 'belt'] as const) {
      if (remaining <= 0) {
        break;
      }
      const grid =
        target === 'stash' ? stash : target === 'backpack' ? backpack : belt;
      if (!grid) {
        continue;
      }

      for (const entry of grid.items) {
        if (remaining <= 0) {
          break;
        }
        if (entry.instance.defId !== ingredient.defId) {
          continue;
        }

        const taken = Math.min(remaining, Math.max(0, entry.instance.quantity));
        if (taken <= 0) {
          continue;
        }
        steps.push({ target, instanceId: entry.instance.instanceId, quantity: taken });
        remaining -= taken;
      }
    }
  }

  return steps;
}

/**
 * Entrega em pilhas de até `stackMax`, o mesmo algoritmo usado pelo backend.
 * `addItem` não limita a quantidade de uma instância nova ao `stackMax`, então
 * planejamento e aplicação precisam dividir a saída em chunks idênticos.
 */
export function addCraftOutput(
  grid: InventoryGrid,
  output: CraftIngredient,
  nextInstanceId: () => string,
): boolean {
  const def = getItemDef(output.defId);
  if (!def || !Number.isFinite(output.quantity)) {
    return false;
  }
  if (output.quantity <= 0) {
    return true;
  }

  const stackMax = Math.max(1, def.stackMax);
  let remaining = output.quantity;
  while (remaining > 0) {
    const chunk = Math.min(remaining, stackMax);
    const result = addItem(grid, {
      instanceId: nextInstanceId(),
      defId: output.defId,
      quantity: chunk,
    });
    if (result.addedQuantity <= 0) {
      return false;
    }
    remaining -= result.addedQuantity;
  }
  return true;
}

function fitsOutput(
  grid: InventoryGrid,
  output: CraftIngredient,
  beltWeightKg: number | undefined,
  maxWeightKg: number | undefined,
): 'ok' | 'no-space' | 'overweight' {
  const simulated = cloneForPlan(grid);
  let idIndex = 0;
  if (!addCraftOutput(simulated, output, () => `craft-plan-output-${idIndex++}`)) {
    return 'no-space';
  }

  if (beltWeightKg !== undefined && maxWeightKg !== undefined) {
    const def = getItemDef(output.defId);
    const projected =
      sumGridWeight(simulated, ITEM_DEFS) + beltWeightKg + (def?.weightKg ?? 0) * output.quantity;
    if (projected > maxWeightKg + 1e-9) {
      return 'overweight';
    }
  }

  return 'ok';
}

/**
 * Planifica uma receita arbitrária sem mutar nada. A ordem de validação é:
 * receita → ingredientes → espaço/peso do resultado, já **depois** do consumo
 * simulado (liberar células pode permitir a entrega).
 */
function isInventoryGridLike(value: unknown): value is InventoryGrid {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    'width' in value &&
    'height' in value
  );
}

export function planCraftRecipe(
  recipe: CraftRecipe,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  beltGrid: InventoryGrid | null,
): CraftPlan;
export function planCraftRecipe(
  recipe: CraftRecipe,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  options?: CraftOptions,
  beltGrid?: InventoryGrid | null,
): CraftPlan;
export function planCraftRecipe(
  recipe: CraftRecipe,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  optionsOrBelt: CraftOptions | InventoryGrid | null = {},
  beltGrid?: InventoryGrid | null,
): CraftPlan {
  const options: CraftOptions = isInventoryGridLike(optionsOrBelt)
    ? {}
    : (optionsOrBelt ?? {});
  const belt = isInventoryGridLike(optionsOrBelt)
    ? optionsOrBelt
    : beltGrid !== undefined
      ? beltGrid
      : (options.beltGrid ?? null);
  const effective = effectiveRecipeIngredients(
    recipe,
    options.costMultiplier ?? 1,
  );
  const effectiveRecipe: CraftRecipe =
    effective === recipe.ingredients ? recipe : { ...recipe, ingredients: effective };
  const available = availableIngredients(stash, backpack, belt);
  const missing = missingIngredients(effectiveRecipe, available);
  if (missing.length > 0) {
    return {
      ...failedPlan('missing-ingredients', recipe, missing),
      consume: effective,
    };
  }

  const simStash = cloneForPlan(stash);
  const simBackpack = cloneForPlan(backpack);
  const simBelt = belt ? cloneForPlan(belt) : null;
  const steps = buildConsumptionSteps(effective, simStash, simBackpack, simBelt);
  applyConsumptionSteps(simStash, simBackpack, steps, simBelt);

  // Receita especial (P5.3): não entrega item nem exige espaço/peso; o backend
  // aplica os passos de consumo e depois o efeito `plan.special`.
  if (recipe.special !== undefined) {
    return {
      ok: true,
      reason: null,
      recipe,
      consume: effective,
      steps,
      output: null,
      target: null,
      missing: [],
      special: recipe.special,
    };
  }

  if (recipe.outputDefId === null) {
    return failedPlan('unknown-recipe', recipe);
  }

  const output: CraftIngredient = {
    defId: recipe.outputDefId,
    quantity: recipe.outputQuantity,
  };
  const base: Omit<CraftPlan, 'ok' | 'reason' | 'target'> = {
    recipe,
    consume: effective,
    steps,
    output,
    missing: [],
    special: null,
  };

  if (options.stashAvailable !== false) {
    if (fitsOutput(simStash, output, undefined, undefined) === 'ok') {
      return { ...base, ok: true, reason: null, target: 'stash' };
    }
  }

  // P6.4: se o consumo veio do cinto, `beltWeightKg` (peso total cinto +
  // equipamento) precisa refletir o que saiu do cinto antes de somar o produto.
  let effectiveBeltWeightKg = options.beltWeightKg;
  if (effectiveBeltWeightKg !== undefined && belt && simBelt) {
    const consumedBeltWeight = Math.max(
      0,
      sumGridWeight(belt, ITEM_DEFS) - sumGridWeight(simBelt, ITEM_DEFS),
    );
    effectiveBeltWeightKg = Math.max(
      0,
      effectiveBeltWeightKg - consumedBeltWeight,
    );
  }

  const backpackFit = fitsOutput(
    simBackpack,
    output,
    effectiveBeltWeightKg,
    options.maxWeightKg,
  );
  if (backpackFit === 'ok') {
    return { ...base, ok: true, reason: null, target: 'backpack' };
  }

  return { ...base, ok: false, reason: backpackFit, target: null };
}

/** Planifica uma receita da tabela canônica pelo `recipeId`. */
export function planCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  beltGrid: InventoryGrid | null,
): CraftPlan;
export function planCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  options?: CraftOptions,
  beltGrid?: InventoryGrid | null,
): CraftPlan;
export function planCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  optionsOrBelt: CraftOptions | InventoryGrid | null = {},
  beltGrid?: InventoryGrid | null,
): CraftPlan {
  const recipe = getCraftRecipe(recipeId);
  if (!recipe) {
    return failedPlan('unknown-recipe');
  }

  return isInventoryGridLike(optionsOrBelt)
    ? planCraftRecipe(recipe, stash, backpack, optionsOrBelt)
    : planCraftRecipe(recipe, stash, backpack, optionsOrBelt ?? {}, beltGrid);
}

/** `canCraft` para UI/backend: só `ok` quando recursos, espaço e peso fecham. */
export function canCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  beltGrid: InventoryGrid | null,
): boolean;
export function canCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  options?: CraftOptions,
  beltGrid?: InventoryGrid | null,
): boolean;
export function canCraft(
  recipeId: string,
  stash: InventoryGrid,
  backpack: InventoryGrid,
  optionsOrBelt: CraftOptions | InventoryGrid | null = {},
  beltGrid?: InventoryGrid | null,
): boolean {
  return isInventoryGridLike(optionsOrBelt)
    ? planCraft(recipeId, stash, backpack, optionsOrBelt).ok
    : planCraft(recipeId, stash, backpack, optionsOrBelt ?? {}, beltGrid).ok;
}

/* -------------------------------------------------------------------------- */
/* Desmontagem em campo                                                       */
/* -------------------------------------------------------------------------- */

export interface DisassemblyYield {
  readonly scrap: number;
  readonly electronics: number;
}

/** Mods com circuito/sensor: rendem eletrônicos; os mecânicos rendem sucata. */
const ELECTRONIC_MOD_IDS: ReadonlySet<ItemId> = new Set<ItemId>([
  'mod_optic',
  'mod_extended_mag',
]);

export interface DisassemblyPlan {
  readonly ok: boolean;
  readonly reason: 'not-disassemblable' | 'no-space' | 'overweight' | null;
  readonly yield: DisassemblyYield | null;
  /** Desmontagem sempre entrega na Mochila (origem do item). */
  readonly target: 'backpack' | null;
}

/**
 * Tabela determinística por categoria/valor. Armas rendem mais sucata, mods
 * eletrônicos rendem circuitos e equipamento devolve sucata (com eletrônicos
 * em peças de valor ≥ 40). Consumíveis, munição, explosivos e loot — incluindo
 * o cartão-chave — NÃO são desmontáveis.
 */
export function disassemblyYield(
  defId: ItemId,
  quantity = 1,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
  scrapBonus = 0,
): DisassemblyYield | null {
  const def = getItemDef(defId, defs);
  if (!def) {
    return null;
  }

  let base: DisassemblyYield | null = null;
  switch (def.category) {
    case 'weapon':
      base = {
        scrap: Math.max(2, Math.round(def.value / 80)),
        electronics: def.value >= 400 ? 1 : 0,
      };
      break;
    case 'mod':
      // P5.9: mods mecânicos também seguem `ceil(value/50)` para que a soma
      // scrap + electronics nunca caia ao subir de valor (ex.: Coronha Leve 65
      // rende 2 sucatas, enquanto Compensador 50 rende 1). Mods eletrônicos
      // mantêm o rendimento base histórico (1 sucata + 1/2 eletrônicos).
      base = ELECTRONIC_MOD_IDS.has(def.id)
        ? { scrap: 1, electronics: def.value >= 90 ? 2 : 1 }
        : { scrap: Math.max(1, Math.ceil(def.value / 50)), electronics: 0 };
      break;
    case 'equipment':
      // P5.9: `ceil` garante monotonicidade estrita entre tiers distintos de
      // armadura/mochila (ex.: Armadura Leve 75 → 2 sucatas vs. Colete
      // Balístico 120 → 3 sucatas), enquanto `round` empatava ambos em 2.
      base = {
        scrap: Math.max(1, Math.ceil(def.value / 50)),
        electronics: def.value >= 40 ? 1 : 0,
      };
      break;
    default:
      return null;
  }

  const units = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0;
  const baseScrap = base.scrap * units;
  const bonus =
    baseScrap > 0 && typeof scrapBonus === 'number' && Number.isFinite(scrapBonus)
      ? Math.max(0, Math.floor(scrapBonus))
      : 0;
  return {
    scrap: baseScrap + bonus,
    electronics: base.electronics * units,
  };
}

/** Texto curto e determinístico para o painel de detalhes. */
export function formatDisassemblyYield(value: DisassemblyYield | null): string {
  if (!value || (value.scrap <= 0 && value.electronics <= 0)) {
    return 'SEM APROVEITAMENTO';
  }

  const parts: string[] = [];
  if (value.scrap > 0) {
    parts.push(`${value.scrap}× ${getItemDef('loot_scrap')?.name ?? 'Sucata'}`);
  }
  if (value.electronics > 0) {
    parts.push(
      `${value.electronics}× ${getItemDef('loot_electronics')?.name ?? 'Eletrônicos'}`,
    );
  }
  return parts.join(' · ');
}

/**
 * Materiais entregues por uma desmontagem, na ordem de alocação.
 *
 * Itens de maior área vêm primeiro porque `autoPlace` varre a grade em ordem
 * linha a linha: entregar os 1×1 primeiro podia fragmentar uma área 2×2
 * liberada e fazer um item maior falhar mesmo com espaço total suficiente
 * (ex.: segunda armadura leve na mesma run). Na P5.5 sucata, eletrônicos e
 * suprimentos médicos são todos 1×1, então o desempate decrescente por `defId`
 * mantém ordem estável (sucata antes de eletrônicos).
 * Compartilhado por `planDisassembly` e pelo backend (`InventorySystem`) para
 * planejamento e aplicação usarem exatamente a mesma ordem.
 */
export function disassemblyOutputs(
  yieldResult: DisassemblyYield,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): readonly CraftIngredient[] {
  const outputs: CraftIngredient[] = [
    { defId: 'loot_scrap', quantity: yieldResult.scrap },
    { defId: 'loot_electronics', quantity: yieldResult.electronics },
  ].filter((entry) => entry.quantity > 0);

  return [...outputs].sort((a, b) => {
    const aDef = getItemDef(a.defId, defs);
    const bDef = getItemDef(b.defId, defs);
    const aArea = (aDef?.grid.w ?? 1) * (aDef?.grid.h ?? 1);
    const bArea = (bDef?.grid.w ?? 1) * (bDef?.grid.h ?? 1);
    if (aArea !== bArea) {
      return bArea - aArea;
    }
    return b.defId.localeCompare(a.defId);
  });
}

/**
 * Simula a desmontagem na Mochila: remove a instância e tenta entregar os
 * materiais no espaço liberado, validando também o peso carregado.
 */
export function planDisassembly(
  instance: ItemInstance,
  backpack: InventoryGrid,
  options: CraftOptions = {},
): DisassemblyPlan {
  const yieldResult = disassemblyYield(
    instance.defId,
    instance.quantity,
    ITEM_DEFS,
    options.scrapBonus ?? 0,
  );
  if (!yieldResult || (yieldResult.scrap <= 0 && yieldResult.electronics <= 0)) {
    return { ok: false, reason: 'not-disassemblable', yield: null, target: null };
  }

  const simulated = cloneForPlan(backpack);
  removeItem(simulated, instance.instanceId);

  const outputs = disassemblyOutputs(yieldResult);

  let outputIndex = 0;
  for (const output of outputs) {
    if (
      !addCraftOutput(simulated, output, () =>
        `disassemble-plan-${outputIndex++}-${output.defId}`,
      )
    ) {
      return { ok: false, reason: 'no-space', yield: yieldResult, target: null };
    }
  }

  if (options.beltWeightKg !== undefined && options.maxWeightKg !== undefined) {
    const projected =
      sumGridWeight(simulated, ITEM_DEFS) + options.beltWeightKg;
    if (projected > options.maxWeightKg + 1e-9) {
      return { ok: false, reason: 'overweight', yield: yieldResult, target: null };
    }
  }

  return { ok: true, reason: null, yield: yieldResult, target: 'backpack' };
}
