/**
 * Durabilidade de armas e equipamentos (P2.1 / WP2.1).
 *
 * Fonte da verdade dos valores máximos: `ItemDef.maxDurability` em
 * `./items.ts` (armas e armaduras/capacetes/máscaras). O campo persistido em
 * `ItemInstance.durability` é opcional e ADITIVO no save v4: ausente equivale
 * a durabilidade cheia (`maxDurability`), preservando saves antigos sem
 * reescrever os itens na leitura.
 *
 * Regras de desgaste/penalidade:
 * - Cada disparo de arma consome `WEAPON_DURABILITY_WEAR_PER_SHOT` (1 ponto),
 *   com piso em 0. Em 0 a arma trava (clique seco), não dispara.
 * - Abaixo de 25% da durabilidade máxima (`LOW_DURABILITY_RATIO`) a dispersão
 *   efetiva sofre `LOW_DURABILITY_SPREAD_MULTIPLIER` (×1,5).
 * - Redução de dano de armadura/capacete escala LINEARMENTE com a razão de
 *   durabilidade (0 = sem redução). Cada golpe absorvido desgasta a peça na
 *   proporção da redução efetiva que ela forneceu, aplicando
 *   `ARMOR_WEAR_PER_ABSORBED_DAMAGE` (1,6 ponto por dano absorvido), com
 *   mínimo de 1 ponto por peça que contribuiu e `ceil` determinístico.
 * - Reparo (Abrigo): custos progressivos/convexos pela fração faltante `f`:
 *   * créditos: `severity = 0,45·f + 0,85·f^1,5`;
 *     `base = max(5, ceil(value × severity × 1,1))` CR;
 *   * sucata: `tierFactor = 1 + floor(max(0, value) / 180)`;
 *     `base = max(1, ceil((0,6 + 4,4·f^1,35) × (0,75 + 0,25·tierFactor)))`;
 *   descontos (Ala 2 ×0,9 e talento `logistics_discount` ×0,85) chegam via
 *   `costMultiplier` e incidem sobre o inteiro final (floor, mínimo 1).
 *   Fração faltante = `(max - atual) / max`.
 */
import { findItem, removeItem } from './inventoryMath';
import {
  getItemDef,
  type InventoryGrid,
  type ItemDef,
  type ItemInstance,
} from './items';

export type RepairPayment = 'credits' | 'scrap';

/** Razão abaixo da qual a arma em desgaste sofre penalidade de dispersão. */
export const LOW_DURABILITY_RATIO = 0.25;

/** Multiplicador da dispersão efetiva quando a arma está com < 25%. */
export const LOW_DURABILITY_SPREAD_MULTIPLIER = 1.5;

/** Durabilidade consumida por disparo de arma. */
export const WEAPON_DURABILITY_WEAR_PER_SHOT = 1;

/** Durabilidade consumida por unidade de dano absorvido pela peça. */
export const ARMOR_WEAR_PER_ABSORBED_DAMAGE = 1.6;

/** Coeficientes da curva convexa de reparo em créditos (P5.10). */
export const REPAIR_CREDITS_SEVERITY_LINEAR = 0.45;
export const REPAIR_CREDITS_SEVERITY_CONVEX = 0.85;
export const REPAIR_CREDITS_SEVERITY_EXPONENT = 1.5;
export const REPAIR_CREDITS_VALUE_FACTOR = 1.1;
export const REPAIR_CREDITS_MIN = 5;

/** Coeficientes da curva convexa de reparo em sucata por tier/`value` (P5.10). */
export const REPAIR_SCRAP_BASE = 0.6;
export const REPAIR_SCRAP_FACTOR = 4.4;
export const REPAIR_SCRAP_EXPONENT = 1.35;
export const REPAIR_SCRAP_TIER_BASE_WEIGHT = 0.75;
export const REPAIR_SCRAP_TIER_WEIGHT = 0.25;
export const REPAIR_SCRAP_TIER_STEP_VALUE = 180;
export const REPAIR_SCRAP_ITEM_ID = 'loot_scrap' as const;

/** Entrada de desgaste de uma peça de armadura/capacete após um golpe. */
export interface ArmorWear {
  readonly slot: 'armor' | 'helmet';
  readonly instanceId: string;
  readonly amount: number;
}

/** Peça que contribuiu para a redução efetiva de um golpe. */
export interface ArmorWearPiece {
  readonly slot: 'armor' | 'helmet';
  readonly instanceId: string;
  readonly effectiveReduction: number;
}

export interface ComputeEquipmentWearInput {
  readonly absorbedDamage: number;
  readonly pieces: readonly ArmorWearPiece[];
}

/** Custo e estado resumido para UI/reparo de uma instância durável. */
export interface RepairCostView {
  readonly current: number;
  readonly max: number;
  readonly missing: number;
  readonly fraction: number;
  readonly percent: number;
  readonly full: boolean;
  readonly creditsCost: number;
  readonly scrapCost: number;
}

/** Porta opcional de desgaste de arma consumida pelo WeaponSystem. */
export interface WeaponDurabilityPort {
  wearWeaponDurability?(instanceId: string, amount?: number): boolean;
}

function finiteNonNegative(value: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

/** Durabilidade máxima declarada (0 = item sem durabilidade). */
export function getItemMaxDurability(
  defOrId: ItemDef | string | null | undefined,
): number {
  const def =
    typeof defOrId === 'string' ? getItemDef(defOrId) : (defOrId ?? null);
  const max = def?.maxDurability;
  return typeof max === 'number' && Number.isFinite(max) && max > 0
    ? Math.floor(max)
    : 0;
}

/** O item participa do sistema de durabilidade? */
export function hasDurability(
  defOrId: ItemDef | string | null | undefined,
): boolean {
  return getItemMaxDurability(defOrId) > 0;
}

/**
 * Durabilidade atual efetiva (0..max). Campo ausente/inválido em item durável
 * é lido como durabilidade cheia; itens sem durabilidade devolvem 0.
 */
export function getItemDurability(
  instance: ItemInstance | null | undefined,
  def?: ItemDef | null,
): number {
  if (!instance) {
    return 0;
  }

  const max = getItemMaxDurability(def ?? instance.defId);
  if (max <= 0) {
    return 0;
  }

  const raw = instance.durability;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return max;
  }

  return Math.min(max, Math.max(0, Math.floor(raw)));
}

/** Razão de durabilidade em [0, 1]; item sem durabilidade devolve 1. */
export function durabilityRatio(current: number, max: number): number {
  if (!Number.isFinite(max) || max <= 0) {
    return 1;
  }
  const safeCurrent = Number.isFinite(current) ? current : 0;
  return Math.min(1, Math.max(0, safeCurrent / max));
}

/** Razão de durabilidade de uma instância (1 para itens não duráveis). */
export function getItemDurabilityRatio(
  instance: ItemInstance | null | undefined,
  def?: ItemDef | null,
): number {
  if (!instance) {
    return 1;
  }
  const max = getItemMaxDurability(def ?? instance.defId);
  if (max <= 0) {
    return 1;
  }
  return durabilityRatio(getItemDurability(instance, def), max);
}

/** A durabilidade está abaixo do limiar de alerta (< 25%)? */
export function isDurabilityLow(current: number, max: number): boolean {
  if (!Number.isFinite(max) || max <= 0) {
    return false;
  }
  return durabilityRatio(current, max) < LOW_DURABILITY_RATIO;
}

/** Instância durável com durabilidade zerada (arma travada / proteção nula). */
export function isItemBroken(
  instance: ItemInstance | null | undefined,
  def?: ItemDef | null,
): boolean {
  if (!instance) {
    return false;
  }
  const max = getItemMaxDurability(def ?? instance.defId);
  if (max <= 0) {
    return false;
  }
  return getItemDurability(instance, def) <= 0;
}

/** Arma pode disparar? Em 0 de durabilidade está travada (clique seco). */
export function canFireWithDurability(
  instance: ItemInstance | null | undefined,
): boolean {
  return instance !== null && instance !== undefined && !isItemBroken(instance);
}

/** Multiplicador de dispersão pela durabilidade atual (×1,5 abaixo de 25%). */
export function durabilitySpreadMultiplier(current: number, max: number): number {
  if (!Number.isFinite(max) || max <= 0) {
    return 1;
  }
  return isDurabilityLow(current, max) ? LOW_DURABILITY_SPREAD_MULTIPLIER : 1;
}

/** Multiplicador de dispersão de uma arma a partir da instância. */
export function weaponDurabilitySpreadMultiplier(
  instance: ItemInstance | null | undefined,
): number {
  if (!instance) {
    return 1;
  }
  const max = getItemMaxDurability(instance.defId);
  if (max <= 0) {
    return 1;
  }
  return durabilitySpreadMultiplier(getItemDurability(instance), max);
}

/**
 * Redução de dano efetiva: a fração base do `EquipmentDef` multiplicada pela
 * razão de durabilidade (0 = sem redução). Itens sem durabilidade mantêm a
 * fração base (razão 1), preservando o comportamento legado.
 */
export function durabilityScaledReduction(
  baseReduction: number,
  instance: ItemInstance | null | undefined,
  def?: ItemDef | null,
): number {
  const base =
    typeof baseReduction === 'number' && Number.isFinite(baseReduction)
      ? Math.min(1, Math.max(0, baseReduction))
      : 0;
  return base * getItemDurabilityRatio(instance, def);
}

/**
 * Plano determinístico de desgaste das peças que absorveram parte do golpe.
 *
 * O dano absorvido é rateado proporcionalmente à redução efetiva de cada peça;
 * cada peça recebe `max(1, ceil(absorvido × participação × taxa))`. Peças com
 * redução efetiva zero não desgastam.
 */
export function computeEquipmentWear(
  input: ComputeEquipmentWearInput,
): readonly ArmorWear[] {
  const absorbed = finiteNonNegative(input.absorbedDamage);
  if (absorbed <= 0) {
    return [];
  }

  const pieces = input.pieces.map((piece) => ({
    ...piece,
    effectiveReduction: finiteNonNegative(piece.effectiveReduction),
  }));
  const total = pieces.reduce((sum, piece) => sum + piece.effectiveReduction, 0);
  if (total <= 0) {
    return [];
  }

  const wear: ArmorWear[] = [];
  for (const piece of pieces) {
    if (piece.effectiveReduction <= 0) {
      continue;
    }
    const share = piece.effectiveReduction / total;
    const raw = absorbed * share * ARMOR_WEAR_PER_ABSORBED_DAMAGE;
    const amount = Math.max(1, Math.ceil(raw));
    wear.push({
      slot: piece.slot,
      instanceId: piece.instanceId,
      amount,
    });
  }

  return wear;
}

/** Fração faltante de durabilidade em [0, 1] (0 para item não durável/cheio). */
export function durabilityMissingFraction(current: number, max: number): number {
  if (!Number.isFinite(max) || max <= 0) {
    return 0;
  }
  const safeCurrent = Number.isFinite(current) ? current : max;
  return Math.min(1, Math.max(0, (max - safeCurrent) / max));
}

function repairCostMultiplier(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : 1;
}

/**
 * Aplica o desconto de custo (WP3.2) ao custo inteiro base: com multiplicador
 * 1 devolve o próprio inteiro; com 0,85 arredonda para baixo com mínimo 1.
 */
function discountedCost(baseCost: number, multiplier: number | undefined): number {
  if (baseCost <= 0) {
    return 0;
  }
  const factor = repairCostMultiplier(multiplier);
  if (factor === 1) {
    return baseCost;
  }
  return Math.max(1, Math.floor(baseCost * factor + 1e-9));
}

/**
 * Custo em créditos (P5.10): curva convexa
 * `severity = 0,45·f + 0,85·f^1,5`;
 * `base = max(5, ceil(value × severity × 1,1))` (× desconto final).
 */
export function repairCostCredits(
  current: number,
  max: number,
  value: number,
  costMultiplier = 1,
): number {
  const fraction = durabilityMissingFraction(current, max);
  if (fraction <= 0) {
    return 0;
  }
  const baseValue =
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  const severity =
    REPAIR_CREDITS_SEVERITY_LINEAR * fraction +
    REPAIR_CREDITS_SEVERITY_CONVEX *
      Math.pow(fraction, REPAIR_CREDITS_SEVERITY_EXPONENT);
  const base = Math.max(
    REPAIR_CREDITS_MIN,
    Math.ceil(baseValue * severity * REPAIR_CREDITS_VALUE_FACTOR),
  );
  return discountedCost(base, costMultiplier);
}

/**
 * Custo em sucata (P5.10): escala convexamente com `f` e com o tier/`value`.
 *
 * Assinatura retrocompatível: `(current, max, costMultiplier?, value?)` — o
 * 4º parâmetro `value` é opcional (ausente/inválido equivale a 0, tier 1).
 * `getRepairCosts` e os chamadores novos devem passar `value` do item.
 */
export function repairCostScrap(
  current: number,
  max: number,
  costMultiplier = 1,
  value = 0,
): number {
  const fraction = durabilityMissingFraction(current, max);
  if (fraction <= 0) {
    return 0;
  }
  const safeValue =
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
  const tierFactor =
    1 + Math.floor(safeValue / REPAIR_SCRAP_TIER_STEP_VALUE);
  const tierWeight =
    REPAIR_SCRAP_TIER_BASE_WEIGHT + REPAIR_SCRAP_TIER_WEIGHT * tierFactor;
  const base = Math.max(
    1,
    Math.ceil(
      (REPAIR_SCRAP_BASE +
        REPAIR_SCRAP_FACTOR * Math.pow(fraction, REPAIR_SCRAP_EXPONENT)) *
        tierWeight,
    ),
  );
  return discountedCost(base, costMultiplier);
}

/* -------------------------------------------------------------------------- */
/* Reparo — planejamento/consumo puro de sucata (P6.4: paridade do cinto)     */
/* -------------------------------------------------------------------------- */

export type RepairConsumptionTarget = 'stash' | 'backpack' | 'belt';

export interface RepairScrapConsumptionStep {
  readonly target: RepairConsumptionTarget;
  readonly instanceId: string;
  readonly quantity: number;
}

export interface RepairScrapConsumptionPlan {
  readonly ok: boolean;
  readonly required: number;
  readonly available: number;
  readonly missing: number;
  /** Passos determinísticos (Stash → Mochila → Cinto); vazio se `!ok`. */
  readonly steps: readonly RepairScrapConsumptionStep[];
}

function safeScrapAmount(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * Planeja o pagamento de reparo em sucata (`loot_scrap`) com paridade total
 * do cinto (P6.4). Ordem determinística: Stash, Mochila, Cinto. O `belt` é
 * opcional e retrocompatível (omitido = contrato legado Stash + Mochila).
 * Nunca muta as grades.
 */
export function planRepairScrapConsumption(
  scrapCost: number,
  stash: InventoryGrid | null | undefined,
  backpack: InventoryGrid | null | undefined,
  belt: InventoryGrid | null | undefined = null,
): RepairScrapConsumptionPlan {
  const required = safeScrapAmount(scrapCost);
  const grids = [stash, backpack, belt];
  let available = 0;
  for (const grid of grids) {
    if (!grid) {
      continue;
    }
    for (const entry of grid.items) {
      if (entry.instance.defId !== REPAIR_SCRAP_ITEM_ID) {
        continue;
      }
      const qty = entry.instance.quantity;
      if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) {
        available += Math.floor(qty);
      }
    }
  }

  if (required <= 0) {
    return { ok: true, required: 0, available, missing: 0, steps: [] };
  }
  if (available < required) {
    return {
      ok: false,
      required,
      available,
      missing: required - available,
      steps: [],
    };
  }

  const steps: RepairScrapConsumptionStep[] = [];
  let remaining = required;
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
      if (entry.instance.defId !== REPAIR_SCRAP_ITEM_ID) {
        continue;
      }
      const qty = entry.instance.quantity;
      if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) {
        continue;
      }
      const taken = Math.min(remaining, Math.floor(qty));
      if (taken <= 0) {
        continue;
      }
      steps.push({
        target,
        instanceId: entry.instance.instanceId,
        quantity: taken,
      });
      remaining -= taken;
    }
  }

  return {
    ok: true,
    required,
    available,
    missing: 0,
    steps,
  };
}

/**
 * Aplica passos de consumo de sucata em grades **já clonadas** (mesmo padrão
 * de `applyConsumptionSteps` em crafting). `belt` opcional cobre alvos
 * `'belt'`; sem ele, passes de cinto são ignorados com segurança.
 */
export function applyRepairScrapConsumption(
  stash: InventoryGrid,
  backpack: InventoryGrid,
  steps: readonly RepairScrapConsumptionStep[],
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

/** Resumo de reparo de uma instância, ou `null` para item sem durabilidade. */
export function getRepairCosts(
  instance: ItemInstance | null | undefined,
  def?: ItemDef | null,
  costMultiplier = 1,
): RepairCostView | null {
  if (!instance) {
    return null;
  }

  const resolvedDef = def ?? getItemDef(instance.defId) ?? null;
  const max = getItemMaxDurability(resolvedDef ?? instance.defId);
  if (max <= 0) {
    return null;
  }

  const current = getItemDurability(instance, resolvedDef);
  const missing = max - current;
  const fraction = durabilityMissingFraction(current, max);
  const value = resolvedDef?.value ?? 0;

  return {
    current,
    max,
    missing,
    fraction,
    percent: Math.round(durabilityRatio(current, max) * 100),
    full: missing <= 0,
    creditsCost: repairCostCredits(current, max, value, costMultiplier),
    scrapCost: repairCostScrap(current, max, costMultiplier, value),
  };
}
