/**
 * Desmontagem diferenciada do WP4.7 — módulo PURO.
 *
 * Sem Phaser, sem React, sem Event Bus e sem `localStorage`. Estende
 * `./crafting.ts` (tabela de rendimento e entrega de materiais) com as duas
 * regras do WP4.7, sem alterar o comportamento das funções antigas:
 *
 * - **Campo (raid):** exige uma `item_multitool` com `durability >= 1` na
 *   Mochila, no Cinto ou no `safeGrid` do Pet (nesta ordem de prioridade).
 *   O item desmontado pode estar na Mochila ou no Cinto (P6.4: paridade total
 *   do cinto). Cada desmontagem gasta 1 carga; ao chegar a 0 a ferramenta
 *   quebra e é removida da grade. O rendimento é o **base** de campo
 *   (`disassemblyYield`). Sem ferramenta, o plano devolve
 *   `reason: 'requires-multitool'` e a UI pode exibir `REQUER MULTITOOL`
 *   (botão desabilitado/aviso).
 * - **Base:** custo zero de multitool e rendimento **+20% arredondado para
 *   cima**, com garantia de pelo menos `+1` sucata quando a tabela base já
 *   rende sucata. Os materiais são entregues na **mesma grade de origem**
 *   (Mochila, Stash ou Cinto); cada plano devolve a grade clonada, pronta
 *   para o backend commitar de forma atômica na Fase 2.
 *
 * Convenção de mutação: nenhuma função desta arquivo altera as grades
 * recebidas. Todos os planos devolve clones estruturais (`cloneInventoryGrid`)
 * e o backend decide quando publicá-los.
 */
import {
  addCraftOutput,
  disassemblyOutputs,
  disassemblyYield,
  type DisassemblyYield,
} from './crafting';
import { getItemDurability, getItemMaxDurability } from './durability';
import {
  findItem,
  removeItem,
  sumGridWeight,
} from './inventoryMath';
import {
  ITEM_DEFS,
  MULTITOOL_ITEM_ID,
  type InventoryGrid,
  type ItemDef,
  type ItemId,
  type ItemInstance,
} from './items';

/** Texto canônico da UI quando não há ferramenta utilizável em campo. */
export const MULTITOOL_REQUIRED_LABEL = 'REQUER MULTITOOL';

/** Bônus da Base: rendimento × 1,2 com `ceil` (mínimo +1 por recurso). */
export const BASE_DISASSEMBLY_YIELD_MULTIPLIER = 1.2;

/** Ordem de busca da ferramenta em campo (Mochila → Cinto → Cofre do Pet). */
export const MULTITOOL_GRID_PRIORITY = ['backpack', 'belt', 'safeGrid'] as const;

export type MultitoolGridId = (typeof MULTITOOL_GRID_PRIORITY)[number];

/** As três grades que podem abrigar a Multitool durante a raid. */
export interface MultitoolGrids {
  readonly backpack: InventoryGrid;
  readonly belt: InventoryGrid | null;
  readonly safeGrid: InventoryGrid | null;
}

/** Grades onde o item desmontado pode estar em campo (P6.4 inclui o Cinto). */
export type FieldDisassemblySource = 'backpack' | 'belt';

/** Onde a ferramenta utilizável foi encontrada (antes de qualquer consumo). */
export interface MultitoolLocation {
  readonly grid: MultitoolGridId;
  readonly instanceId: string;
  /** Cargas disponíveis no momento da busca. */
  readonly charges: number;
}

/** Defs injetáveis + bônus fixo de talento (`logistics_scrap`, WP3.2). */
export interface YieldOptions {
  readonly defs?: Readonly<Record<ItemId, ItemDef>>;
  readonly scrapBonus?: number;
}

/**
 * Cópia estrutural mínima de uma grade para simular remoção/entrega sem tocar
 * na origem. Mods acoplados são compartilhados por referência (não são
 * mutados por nenhuma regra de desmontagem).
 */
export function cloneInventoryGrid(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry) => ({
      instance: { ...entry.instance },
      x: entry.x,
      y: entry.y,
    })),
  };
}

/** Clona o conjunto de grades; `null`/ausente é preservado como `null`. */
export function cloneMultitoolGrids(grids: MultitoolGrids): MultitoolGrids {
  return {
    backpack: cloneInventoryGrid(grids.backpack),
    belt: grids.belt ? cloneInventoryGrid(grids.belt) : null,
    safeGrid: grids.safeGrid ? cloneInventoryGrid(grids.safeGrid) : null,
  };
}

function gridById(grids: MultitoolGrids, id: MultitoolGridId): InventoryGrid | null {
  return id === 'backpack' ? grids.backpack : (grids[id] ?? null);
}

/**
 * Localiza a primeira `item_multitool` com pelo menos 1 carga, na ordem
 * Mochila → Cinto → Cofre do Pet. `durability` ausente vale `maxDurability`
 * (3 cargas, convenção do save v4 em `durability.ts`).
 */
export function findUsableMultitool(
  grids: MultitoolGrids,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): MultitoolLocation | null {
  const toolDef = defs[MULTITOOL_ITEM_ID] ?? ITEM_DEFS[MULTITOOL_ITEM_ID];

  for (const id of MULTITOOL_GRID_PRIORITY) {
    const grid = gridById(grids, id);
    if (!grid) {
      continue;
    }
    for (const entry of grid.items) {
      if (entry.instance.defId !== MULTITOOL_ITEM_ID) {
        continue;
      }
      const charges = getItemDurability(entry.instance, toolDef);
      if (charges >= 1) {
        return { grid: id, instanceId: entry.instance.instanceId, charges };
      }
    }
  }

  return null;
}

/** Existe alguma ferramenta utilizável? (atalho para UI/backend). */
export function hasUsableMultitool(
  grids: MultitoolGrids,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): boolean {
  return findUsableMultitool(grids, defs) !== null;
}

export interface ConsumeMultitoolResult {
  readonly ok: boolean;
  readonly reason: 'no-multitool' | 'depleted' | null;
  /** Ferramenta encontrada **antes** do consumo. */
  readonly location: MultitoolLocation | null;
  /** Instância já atualizada na grade devolvida; `null` se quebrou. */
  readonly instance: ItemInstance | null;
  /** Cargas restantes após o consumo (0 quando quebrou). */
  readonly remainingCharges: number;
  readonly broken: boolean;
  /** Cópias das grades já com a carga gasta (ou a ferramenta removida). */
  readonly grids: MultitoolGrids;
}

/**
 * Gasta `amount` cargas da ferramenta encontrada, devolvendo as grades
 * clonadas e atualizadas. Na última carga a instância é REMOVIDA da grade e
 * `broken: true`/`instance: null` sinalizam o toast de "ferramenta quebrada".
 * Nunca muta as grades de entrada e nunca gasta cargas em excesso: se
 * `amount > charges`, falha com `depleted` sem alterar nada.
 */
export function consumeMultitoolCharge(
  grids: MultitoolGrids,
  amount = 1,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): ConsumeMultitoolResult {
  const sim = cloneMultitoolGrids(grids);
  const location = findUsableMultitool(sim, defs);
  if (!location) {
    return {
      ok: false,
      reason: 'no-multitool',
      location: null,
      instance: null,
      remainingCharges: 0,
      broken: false,
      grids: sim,
    };
  }

  const spent = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  if (spent === 0) {
    const grid = gridById(sim, location.grid)!;
    const entry = findItem(grid, location.instanceId)!;
    return {
      ok: true,
      reason: null,
      location,
      instance: { ...entry.instance },
      remainingCharges: location.charges,
      broken: false,
      grids: sim,
    };
  }

  if (spent > location.charges) {
    return {
      ok: false,
      reason: 'depleted',
      location,
      instance: null,
      remainingCharges: location.charges,
      broken: false,
      grids: sim,
    };
  }

  const grid = gridById(sim, location.grid)!;
  const remaining = location.charges - spent;
  if (remaining <= 0) {
    const removed = removeItem(grid, location.instanceId);
    return {
      ok: true,
      reason: null,
      location,
      instance: null,
      remainingCharges: 0,
      broken: true,
      grids: sim,
    };
  }

  const entry = findItem(grid, location.instanceId)!;
  entry.instance.durability = remaining;
  return {
    ok: true,
    reason: null,
    location,
    instance: { ...entry.instance },
    remainingCharges: remaining,
    broken: false,
    grids: sim,
  };
}

/**
 * Aplica o +20% da Base a um rendimento já calculado. `ceil` por recurso e
 * piso de +1 quando a tabela base rende algo — assim 1 sucata vira 2 (bônus
 * real) e nunca 1,2 arredondado para baixo.
 */
export function withBaseDisassemblyBonus(
  yieldResult: DisassemblyYield,
): DisassemblyYield {
  const bump = (value: number): number => {
    if (!Number.isFinite(value) || value <= 0) {
      return 0;
    }
    const extra = Math.max(
      1,
      Math.ceil(value * (BASE_DISASSEMBLY_YIELD_MULTIPLIER - 1)),
    );
    return value + extra;
  };

  return {
    scrap: bump(yieldResult.scrap),
    electronics: bump(yieldResult.electronics),
  };
}

/**
 * Rendimento da desmontagem na Base: tabela base de campo **sem** o bônus de
 * talento, elevada por `withBaseDisassemblyBonus` e só depois somada ao
 * `scrapBonus` fixo (WP3.2). Itens não desmontáveis continuam `null`.
 */
export function baseDisassemblyYield(
  defId: ItemId,
  quantity = 1,
  options: YieldOptions = {},
): DisassemblyYield | null {
  const defs = options.defs ?? ITEM_DEFS;
  const base = disassemblyYield(defId, quantity, defs, 0);
  if (!base) {
    return null;
  }

  const boosted = withBaseDisassemblyBonus(base);
  const extra =
    base.scrap > 0 &&
    typeof options.scrapBonus === 'number' &&
    Number.isFinite(options.scrapBonus)
      ? Math.max(0, Math.floor(options.scrapBonus))
      : 0;
  return {
    scrap: boosted.scrap + extra,
    electronics: boosted.electronics,
  };
}

/** Estado de disponibilidade para a UI de campo (label do botão/toast). */
export interface FieldDisassemblyAvailability {
  readonly disassemblable: boolean;
  /** `true` quando o item é desmontável mas não há ferramenta com carga. */
  readonly requiresMultitool: boolean;
  /** `REQUER MULTITOOL` quando bloqueado; `null` quando liberado. */
  readonly label: string | null;
  readonly charges: number;
  readonly tool: MultitoolLocation | null;
  readonly yield: DisassemblyYield | null;
}

/** Avalia a desmontagem de um item em campo sem mutar nenhuma grade. */
export function fieldDisassemblyAvailability(
  instance: ItemInstance | null | undefined,
  grids: MultitoolGrids,
  options: YieldOptions = {},
): FieldDisassemblyAvailability {
  const defs = options.defs ?? ITEM_DEFS;
  const yieldResult = instance
    ? disassemblyYield(instance.defId, instance.quantity, defs, options.scrapBonus ?? 0)
    : null;
  const disassemblable =
    yieldResult !== null && (yieldResult.scrap > 0 || yieldResult.electronics > 0);
  const tool = disassemblable ? findUsableMultitool(grids, defs) : null;
  const requiresMultitool = disassemblable && tool === null;

  return {
    disassemblable,
    requiresMultitool,
    label: requiresMultitool ? MULTITOOL_REQUIRED_LABEL : null,
    charges: tool?.charges ?? 0,
    tool,
    yield: yieldResult,
  };
}

export interface WeightOptions {
  /** Peso do cinto/equipamento, somado ao da mochila no limite de campo. */
  readonly beltWeightKg?: number;
  /** Teto de peso carregado; ausente = sem validação de peso. */
  readonly maxWeightKg?: number;
}

export interface FieldDisassemblyOptions extends YieldOptions, WeightOptions {}

export interface FieldDisassemblyPlan {
  readonly ok: boolean;
  readonly reason:
    | 'not-disassemblable'
    | 'source-not-found'
    | 'requires-multitool'
    | 'no-space'
    | 'overweight'
    | null;
  /** Rendimento **base** de campo (já com o bônus de talento, se houver). */
  readonly yield: DisassemblyYield | null;
  /** Ferramenta que será consumida (quando `ok`). */
  readonly tool: MultitoolLocation | null;
  /** Grade de origem do item desmontado (`null` quando não localizado). */
  readonly source: FieldDisassemblySource | null;
  /** Desmontagem em campo sempre entrega na Mochila. */
  readonly target: 'backpack' | null;
  /**
   * Grades clonadas e prontas para commit atômico: item de origem removido,
   * materiais entregues e 1 carga da ferramenta gasta. `null` se `ok=false`.
   */
  readonly grids: MultitoolGrids | null;
}

function failedFieldPlan(
  reason: FieldDisassemblyPlan['reason'],
  yieldResult: DisassemblyYield | null = null,
  tool: MultitoolLocation | null = null,
  source: FieldDisassemblySource | null = null,
): FieldDisassemblyPlan {
  return {
    ok: false,
    reason,
    yield: yieldResult,
    tool,
    source,
    target: null,
    grids: null,
  };
}

/**
 * Planeja uma desmontagem em campo. Exige multitool com carga e gasta 1 carga
 * no clone devolvido; o rendimento é o base de campo. O item pode vir da
 * Mochila ou do Cinto (P6.4); os materiais continuam sendo entregues na
 * Mochila. Não muta as entradas.
 */
export function planFieldDisassembly(
  instance: ItemInstance,
  grids: MultitoolGrids,
  options: FieldDisassemblyOptions = {},
): FieldDisassemblyPlan {
  const defs = options.defs ?? ITEM_DEFS;
  const yieldResult = disassemblyYield(
    instance.defId,
    instance.quantity,
    defs,
    options.scrapBonus ?? 0,
  );
  if (!yieldResult || (yieldResult.scrap <= 0 && yieldResult.electronics <= 0)) {
    return failedFieldPlan('not-disassemblable');
  }

  const tool = findUsableMultitool(grids, defs);
  if (!tool) {
    return failedFieldPlan('requires-multitool', yieldResult);
  }

  const sim = cloneMultitoolGrids(grids);
  let source: FieldDisassemblySource | null = null;
  if (findItem(sim.backpack, instance.instanceId)) {
    source = 'backpack';
  } else if (sim.belt && findItem(sim.belt, instance.instanceId)) {
    source = 'belt';
  }
  if (!source) {
    return failedFieldPlan('source-not-found', yieldResult, tool);
  }
  removeItem(source === 'backpack' ? sim.backpack : sim.belt!, instance.instanceId);

  const consumption = consumeMultitoolCharge(sim, 1, defs);
  if (!consumption.ok) {
    return failedFieldPlan('requires-multitool', yieldResult, tool, source);
  }
  const ready = consumption.grids;

  let outputIndex = 0;
  for (const output of disassemblyOutputs(yieldResult)) {
    if (
      !addCraftOutput(ready.backpack, output, () =>
        `field-disassemble-${outputIndex++}-${output.defId}`,
      )
    ) {
      return failedFieldPlan('no-space', yieldResult, tool, source);
    }
  }

  if (options.beltWeightKg !== undefined && options.maxWeightKg !== undefined) {
    let effectiveBeltWeightKg = options.beltWeightKg;
    if (grids.belt && ready.belt) {
      const beltDelta =
        sumGridWeight(ready.belt, ITEM_DEFS) -
        sumGridWeight(grids.belt, ITEM_DEFS);
      effectiveBeltWeightKg = Math.max(
        0,
        effectiveBeltWeightKg + beltDelta,
      );
    }
    const projected =
      sumGridWeight(ready.backpack, ITEM_DEFS) + effectiveBeltWeightKg;
    if (projected > options.maxWeightKg + 1e-9) {
      return failedFieldPlan('overweight', yieldResult, tool, source);
    }
  }

  return {
    ok: true,
    reason: null,
    yield: yieldResult,
    tool,
    source,
    target: 'backpack',
    grids: ready,
  };
}

/** Grade de origem da desmontagem na Base (Mochila, Stash ou Cinto). */
export interface BaseSourceGrid {
  readonly target: 'backpack' | 'stash' | 'belt';
  readonly grid: InventoryGrid;
}

export interface BaseDisassemblyOptions extends YieldOptions, WeightOptions {}

export interface BaseDisassemblyPlan {
  readonly ok: boolean;
  readonly reason:
    | 'not-disassemblable'
    | 'source-not-found'
    | 'no-space'
    | 'overweight'
    | null;
  /** Rendimento já bonificado (+20%) da Base. */
  readonly yield: DisassemblyYield | null;
  /** Mesma grade de origem informada pelo chamador. */
  readonly target: 'backpack' | 'stash' | 'belt' | null;
  /** Grade clonada e pronta para commit atômico; `null` se `ok=false`. */
  readonly grid: InventoryGrid | null;
  /** A Base nunca gasta carga de multitool. */
  readonly multitoolCost: 0;
}

function failedBasePlan(
  reason: BaseDisassemblyPlan['reason'],
  yieldResult: DisassemblyYield | null = null,
): BaseDisassemblyPlan {
  return {
    ok: false,
    reason,
    yield: yieldResult,
    target: null,
    grid: null,
    multitoolCost: 0,
  };
}

/**
 * Planeja a desmontagem gratuita da Base. Os materiais voltam para a MESMA
 * grade de origem (`source.target`/`source.grid`) com +20% arredondado para
 * cima. Nenhuma carga de multitool é consultada ou gasta.
 */
export function planBaseDisassembly(
  instance: ItemInstance,
  source: BaseSourceGrid,
  options: BaseDisassemblyOptions = {},
): BaseDisassemblyPlan {
  const defs = options.defs ?? ITEM_DEFS;
  const yieldResult = baseDisassemblyYield(
    instance.defId,
    instance.quantity,
    options,
  );
  if (!yieldResult || (yieldResult.scrap <= 0 && yieldResult.electronics <= 0)) {
    return failedBasePlan('not-disassemblable');
  }

  const sim = cloneInventoryGrid(source.grid);
  if (!findItem(sim, instance.instanceId)) {
    return failedBasePlan('source-not-found', yieldResult);
  }
  removeItem(sim, instance.instanceId);

  let outputIndex = 0;
  for (const output of disassemblyOutputs(yieldResult)) {
    if (
      !addCraftOutput(sim, output, () =>
        `base-disassemble-${outputIndex++}-${output.defId}`,
      )
    ) {
      return failedBasePlan('no-space', yieldResult);
    }
  }

  if (source.target !== 'stash') {
    if (options.beltWeightKg !== undefined && options.maxWeightKg !== undefined) {
      // Mochila: `beltWeightKg` já cobre cinto + equipamento. Cinto: a própria
      // grade de origem é o cinto, então o peso novo do cinto substitui o
      // antigo dentro de `beltWeightKg` (mantendo apenas cinto-externo/equip.).
      let projected: number;
      if (source.target === 'backpack') {
        projected = sumGridWeight(sim, ITEM_DEFS) + options.beltWeightKg;
      } else {
        const extraEquipmentWeightKg = Math.max(
          0,
          options.beltWeightKg - sumGridWeight(source.grid, ITEM_DEFS),
        );
        projected = sumGridWeight(sim, ITEM_DEFS) + extraEquipmentWeightKg;
      }
      if (projected > options.maxWeightKg + 1e-9) {
        return failedBasePlan('overweight', yieldResult);
      }
    }
  }

  return {
    ok: true,
    reason: null,
    yield: yieldResult,
    target: source.target,
    grid: sim,
    multitoolCost: 0,
  };
}
