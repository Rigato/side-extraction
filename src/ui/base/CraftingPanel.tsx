/**
 * Bancada do Abrigo (WP1.3).
 *
 * Painel puramente declarativo: lê o `inventory:state` publicado, resolve as
 * receitas pelo módulo puro `crafting.ts` e emite `cmd:craftItem` no GameBus.
 * Nenhum acesso direto ao `InventorySystem` (fronteira do AGENTS.md).
 */
import {
  CRAFT_RECIPES,
  availableIngredients,
  planCraft,
  type CraftRecipe,
  type CraftRecipeId,
} from '../../shared/crafting';
import { emitUiClick } from '../audio/uiSfx';
import { gameBus } from '../../shared/gameBus';
import {
  computeCarryCapacityKg,
  ITEM_DEFS,
  MAX_WEIGHT_RATIO,
} from '../../shared/items';
import { sumGridWeight } from '../../shared/inventoryMath';
import { baseRepairCraftCostMultiplier } from '../../shared/baseExpansion';
import { skillModifiers } from '../../shared/skills';
import type { InventoryUiState } from '../../shared/state';
import {
  CATALOG_ICON_KEYS,
  CatalogIcon,
  PetSafeGlyph,
} from '../components/CraftIcons';
import { ItemIcon } from '../components/ItemIcon';
import {
  isPetUnlocked,
  resolveItemDef,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION_BUTTON = `shrink-0 border px-2 py-1 text-[9px] tracking-[0.14em] transition-colors ${FOCUS_RING}`;

export interface CraftingPanelProps {
  /** Inventário publicado pelo backend (Stash + Mochila + Cinto). */
  state: InventoryUiState;
  /** Lookup opcional para fixtures de teste; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  className?: string;
}

interface RecipeView {
  /** Tipo widenido: as receitas `as const` não declaram `special` nas normais. */
  readonly recipe: CraftRecipe & { readonly recipeId: CraftRecipeId };
  readonly plan: ReturnType<typeof planCraft>;
}

/**
 * Lista de receitas com custo, disponibilidade e botão `FABRICAR`.
 *
 * O botão só habilita quando o plano atômico fecha (ingredientes + espaço +
 * peso). A origem exibida é Stash + Mochila + Cinto (P6.4), como no backend.
 */
export function CraftingPanel({ state, defs, className }: CraftingPanelProps) {
  const lookup = defs ?? ITEM_DEFS;
  const petUnlocked = isPetUnlocked(state);
  const beltGrid = state.belt?.grid ?? null;
  const available = availableIngredients(state.stash, state.backpack, beltGrid);
  // `state.weight.kg` é a carga total (mochila + cinto); subtraímos a mochila
  // para isolar o peso do cinto já considerado pelo backend.
  const beltWeightKg = Math.max(
    0,
    state.weight.kg - sumGridWeight(state.backpack, ITEM_DEFS),
  );

  // WP3.2: talentos de logística refletem no preview (desconto de custo e
  // capacidade extra de peso) exatamente como no backend.
  const skillMods = skillModifiers(state.progression?.allocated);
  // P5.5: o teto acompanha a capacidade nominal aditiva do operador (base
  // 14 kg + cinto + mochila + bônus de `logistics_capacity` uma única vez),
  // não mais o 40 kg fixo legado.
  const nominalCapacityKg = computeCarryCapacityKg(
    state.loadout?.equipment,
    skillMods.maxCarryWeightBonusKg,
  );
  const maxWeightKg = nominalCapacityKg * MAX_WEIGHT_RATIO;
  const views: RecipeView[] = CRAFT_RECIPES.map((recipe) => ({
    recipe,
    plan: planCraft(recipe.recipeId, state.stash, state.backpack, {
      stashAvailable: state.stashAvailable,
      beltWeightKg,
      maxWeightKg,
      beltGrid,
      costMultiplier:
        skillMods.repairCraftCostMultiplier *
        baseRepairCraftCostMultiplier(state.baseWings),
    }),
  }));

  return (
    <section
      aria-label="Bancada"
      className={`min-w-0 ${className ?? ''}`}
    >
      <p
        className="mb-2 border border-line/70 bg-void/35 px-2 py-1 text-[9px] tracking-[0.06em] text-muted"
        title="O produto vai para a STASH; se não houver espaço, vai para a MOCHILA. Ingredientes são consumidos da Stash, da Mochila e do Cinto, só quando o resultado cabe (sem perdas)."
      >
        RECURSOS: STASH + MOCHILA + CINTO · SAÍDA: STASH → MOCHILA
      </p>

      <ul className="grid max-h-[30rem] gap-1.5 overflow-y-auto pr-1 md:grid-cols-2">
        {views.map(({ recipe, plan }) => {
          const special = recipe.special ?? null;
          const outputDef = recipe.outputDefId
            ? resolveItemDef(lookup, recipe.outputDefId)
            : null;
          // P5.3: receitas especiais não têm `outputDefId`; o nome vem da
          // descrição canônica (ex.: "Mini-Drone 'Mula-01' — Cofre Seguro 2×2").
          const outputName = outputDef?.name
            ? outputDef.name
            : special === 'pet_drone'
              ? "Mini-Drone 'Mula-01'"
              : (recipe.outputDefId ?? recipe.description);
          const outputLabel = `Fabricar ${outputName} ×${recipe.outputQuantity}`;
          const deliveryText = special
            ? 'libera o Cofre Seguro 2×2'
            : `entrega em ${plan.target === 'stash' ? 'STASH' : 'MOCHILA'}`;
          // O Mini-Drone é único: após fabricado, a receita permanece visível
          // mas travada (o backend também recusa sem consumir materiais).
          const alreadyCrafted = special === 'pet_drone' && petUnlocked;
          const canCraft = plan.ok && !alreadyCrafted;
          const missingReason = alreadyCrafted
            ? 'MINI-DRONE JÁ FABRICADO'
            : plan.missing.length
              ? `FALTAM ${plan.missing
                  .map((item) => {
                    const name = resolveItemDef(lookup, item.defId)?.name ?? item.defId;
                    return `${item.quantity}× ${name}`;
                  })
                  .join(' · ')}`
              : plan.reason === 'no-space'
                ? 'SEM ESPAÇO PARA O PRODUTO'
                : plan.reason === 'overweight'
                  ? 'PESO EXCEDIDO'
                  : null;
          const missingText = plan.missing.length > 0 ? null : missingReason;

          return (
            <li
              key={recipe.recipeId}
              className="flex min-w-0 items-start gap-2 border border-line/70 bg-panel-2/40 px-2 py-1.5"
            >
              <span className="tac-grid relative flex h-10 w-10 shrink-0 items-center justify-center border border-line/80">
                {special ? (
                  // Ícone de catálogo com fallback SVG: nenhum path solto.
                  <CatalogIcon
                    iconKey={recipe.iconKey ?? CATALOG_ICON_KEYS.petSafe}
                    alt={outputName}
                    width={30}
                    height={30}
                    fallback={<PetSafeGlyph />}
                  />
                ) : (
                  <ItemIcon defId={recipe.outputDefId} size={30} />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <p
                  className="truncate text-[10px] tracking-[0.06em] text-ink"
                  title={recipe.description}
                >
                  {outputName}
                  {recipe.outputQuantity > 1 ? ` ×${recipe.outputQuantity}` : ''}
                </p>
                {special && (
                  <p className="mt-0.5 text-[8px] leading-tight tracking-[0.04em] text-cyan/90">
                    {recipe.description}
                  </p>
                )}
                <ul className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                  {(plan.consume.length > 0 ? plan.consume : recipe.ingredients).map((ingredient) => {
                    const have = available[ingredient.defId] ?? 0;
                    const name =
                      resolveItemDef(lookup, ingredient.defId)?.name ?? ingredient.defId;
                    return (
                      <li
                        key={ingredient.defId}
                        className={`flex items-center gap-1 text-[9px] tabular-nums ${
                          have < ingredient.quantity ? 'text-rust' : 'text-olive'
                        }`}
                        title={`${name}: ${have} disponíveis / ${ingredient.quantity} necessários`}
                      >
                        <ItemIcon defId={ingredient.defId} size={14} />
                        <span>
                          {have}/{ingredient.quantity} {name}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {missingText && (
                  <p className="mt-0.5 text-[8px] tracking-[0.08em] text-rust">
                    {missingText}
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={!canCraft}
                aria-label={outputLabel}
                title={
                  canCraft
                    ? `Consome ${recipe.ingredients
                        .map(
                          (ingredient) =>
                            `${ingredient.quantity}× ${
                              resolveItemDef(lookup, ingredient.defId)?.name ??
                              ingredient.defId
                            }`,
                        )
                        .join(' + ')} e ${deliveryText}.`
                    : (missingReason ?? 'Indisponível no momento.')
                }
                onClick={() => {
                  if (!canCraft) {
                    return;
                  }
                  emitUiClick(0.6);
                  gameBus.emit('cmd:craftItem', { recipeId: recipe.recipeId });
                }}
                className={`${ACTION_BUTTON} ${
                  canCraft
                    ? 'border-amber/60 text-amber hover:border-amber hover:bg-amber/15'
                    : 'cursor-not-allowed border-line/50 text-muted/45'
                }`}
              >
                FABRICAR
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
