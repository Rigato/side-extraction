/**
 * Matemática pura de inventário em grade.
 *
 * Sem rotação: cada item ocupa `def.grid.w × def.grid.h`. As funções de
 * colocação usam a tabela canônica `ITEM_DEFS`; as funções de peso recebem a
 * tabela por parâmetro para serem testáveis com fixtures.
 *
 * Nenhuma dessas funções importa Phaser ou React.
 */
import { ITEM_DEFS, requireItemDef } from './items';
import type {
  GridItem,
  GridSize,
  InventoryGrid,
  ItemCategory,
  ItemDef,
  ItemId,
  ItemInstance,
} from './items';

export interface Placement {
  readonly x: number;
  readonly y: number;
}

/** Resultado de `addItem`: quantidade que entrou e quantidade que sobrou. */
export interface AddItemResult {
  /** Quantidade efetivamente absorvida pela grade (pilha fundida + célula). */
  readonly addedQuantity: number;
  /** Quantidade que não entrou; 0 quando o item foi absorvido por inteiro. */
  readonly remainingQuantity: number;
}

function sizeOf(instance: ItemInstance): GridSize {
  const def = ITEM_DEFS[instance.defId];
  return def ? def.grid : { w: 1, h: 1 };
}

function rectanglesOverlap(
  aX: number,
  aY: number,
  aW: number,
  aH: number,
  bX: number,
  bY: number,
  bW: number,
  bH: number,
): boolean {
  return aX < bX + bW && aX + aW > bX && aY < bY + bH && aY + aH > bY;
}

/** Peso de uma instância, incluindo mods acoplados. */
export function itemWeight(
  instance: ItemInstance,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  const def = requireItemDef(instance.defId, defs);
  let total = def.weightKg * instance.quantity;

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        total += itemWeight(mod, defs);
      }
    }
  }

  return total;
}

export function findItem(grid: InventoryGrid, instanceId: string): GridItem | undefined {
  return grid.items.find((item) => item.instance.instanceId === instanceId);
}

/**
 * Item cujo footprint cobre a célula `x`,`y` (o último vence, como no hit test
 * visual). `ignoreInstanceId` permite perguntar "o que está ATRÁS do item que
 * estou arrastando?".
 */
export function itemAtCell(
  grid: InventoryGrid,
  x: number,
  y: number,
  ignoreInstanceId?: string,
): GridItem | null {
  for (let index = grid.items.length - 1; index >= 0; index -= 1) {
    const entry = grid.items[index];
    if (!entry) {
      continue;
    }
    if (ignoreInstanceId !== undefined && entry.instance.instanceId === ignoreInstanceId) {
      continue;
    }

    const { w, h } = sizeOf(entry.instance);
    if (x >= entry.x && x < entry.x + w && y >= entry.y && y < entry.y + h) {
      return entry;
    }
  }

  return null;
}

/**
 * Valida limites da grade e sobreposição.
 *
 * `ignoreInstanceId` permite validar a nova posição do próprio item (prévia de
 * arraste); as demais instâncias continuam bloqueando.
 */
export function canPlace(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
  ignoreInstanceId?: string,
): boolean {
  const def = ITEM_DEFS[item.defId];
  if (!def) {
    return false;
  }

  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return false;
  }

  const { w, h } = def.grid;
  if (w <= 0 || h <= 0) {
    return false;
  }

  if (x < 0 || y < 0 || x + w > grid.width || y + h > grid.height) {
    return false;
  }

  for (const existing of grid.items) {
    if (ignoreInstanceId !== undefined && existing.instance.instanceId === ignoreInstanceId) {
      continue;
    }

    const existingSize = sizeOf(existing.instance);
    if (
      rectanglesOverlap(
        x,
        y,
        w,
        h,
        existing.x,
        existing.y,
        existingSize.w,
        existingSize.h,
      )
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Colocação no cinto vestível (v0.3.2, E3): só itens `grid 1×1`.
 *
 * É o guard puro usado pelo `InventorySystem` para toda movimentação que
 * envolva o cinto (drag, autoPlace, transferências e restauração). Itens 2×1
 * ou maiores são recusados pela própria definição, antes de checar células.
 */
export function canPlaceInBelt(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
): boolean {
  const def = ITEM_DEFS[item.defId];
  if (!def || def.grid.w !== 1 || def.grid.h !== 1) {
    return false;
  }

  return canPlace(grid, item, x, y);
}

/** Coloca o item; retorna false sem efeitos colaterais se não couber. */
export function placeItem(
  grid: InventoryGrid,
  item: ItemInstance,
  x: number,
  y: number,
): boolean {
  if (!canPlace(grid, item, x, y)) {
    return false;
  }

  grid.items.push({ instance: item, x, y });
  return true;
}

/** Primeira posição livre em varredura linha a linha; null se não couber. */
export function autoPlace(grid: InventoryGrid, item: ItemInstance): Placement | null {
  const def = ITEM_DEFS[item.defId];
  if (!def) {
    return null;
  }

  const maxY = grid.height - def.grid.h;
  const maxX = grid.width - def.grid.w;

  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      if (canPlace(grid, item, x, y)) {
        return { x, y };
      }
    }
  }

  return null;
}

export function removeItem(grid: InventoryGrid, instanceId: string): ItemInstance | null {
  const index = grid.items.findIndex((item) => item.instance.instanceId === instanceId);
  if (index < 0) {
    return null;
  }

  const [removed] = grid.items.splice(index, 1);
  return removed ? removed.instance : null;
}

/**
 * Move de forma atômica (rollback em falha). Sem x/y, usa autoPlace no destino.
 *
 * A posição de destino é validada antes de remover a origem; se não couber,
 * ambas as grades permanecem exatamente como estavam.
 */
export function moveItem(
  from: InventoryGrid,
  to: InventoryGrid,
  instanceId: string,
  x?: number,
  y?: number,
): boolean {
  const source = findItem(from, instanceId);
  if (!source) {
    return false;
  }

  const instance = source.instance;
  const hasTarget = x !== undefined && y !== undefined;

  if (from === to) {
    if (hasTarget && source.x === x && source.y === y) {
      return true;
    }

    const sourceIndex = from.items.indexOf(source);
    from.items.splice(sourceIndex, 1);

    const placement: Placement | null = hasTarget
      ? canPlace(from, instance, x, y)
        ? { x, y }
        : null
      : autoPlace(from, instance);

    if (!placement) {
      from.items.splice(sourceIndex, 0, source);
      return false;
    }

    from.items.push({ instance, x: placement.x, y: placement.y });
    return true;
  }

  const placement: Placement | null = hasTarget
    ? canPlace(to, instance, x, y)
      ? { x, y }
      : null
    : autoPlace(to, instance);

  if (!placement) {
    return false;
  }

  const sourceIndex = from.items.indexOf(source);
  from.items.splice(sourceIndex, 1);
  to.items.push({ instance, x: placement.x, y: placement.y });
  return true;
}

/**
 * Adiciona uma instância à grade, fundindo pilhas compatíveis antes de buscar
 * uma célula livre.
 *
 * Só funde mesmo `defId` com `stackMax > 1`, respeitando o limite da pilha.
 * Uma pilha totalmente absorvida tem `quantity` reduzida a 0; uma pilha que
 * não couber mantém a quantidade restante para o chamador devolver à origem.
 */
export function addItem(grid: InventoryGrid, item: ItemInstance): AddItemResult {
  const def = ITEM_DEFS[item.defId];
  if (!def || item.quantity <= 0) {
    return { addedQuantity: 0, remainingQuantity: Math.max(0, item.quantity) };
  }

  const originalQuantity = item.quantity;
  let remaining = originalQuantity;

  if (def.stackMax > 1) {
    // P5.9: completa primeiro os maior stacks parciais (quantity desc, depois
    // y/x asc) antes de alocar nova célula. A cópia ordenada não muta a grade.
    const eligible = grid.items
      .filter(
        (existing) =>
          existing.instance !== item &&
          existing.instance.defId === item.defId &&
          existing.instance.quantity < def.stackMax,
      )
      .sort((a, b) => {
        const quantityDelta = b.instance.quantity - a.instance.quantity;
        if (quantityDelta !== 0) {
          return quantityDelta;
        }
        if (a.y !== b.y) {
          return a.y - b.y;
        }
        return a.x - b.x;
      });

    for (const existing of eligible) {
      if (remaining <= 0) {
        break;
      }

      const room = def.stackMax - existing.instance.quantity;
      if (room <= 0) {
        continue;
      }

      const moved = Math.min(room, remaining);
      existing.instance.quantity += moved;
      remaining -= moved;
    }
  }

  if (remaining > 0) {
    item.quantity = remaining;
    const placement = autoPlace(grid, item);
    if (placement && placeItem(grid, item, placement.x, placement.y)) {
      remaining = 0;
    }
  } else {
    item.quantity = 0;
  }

  return {
    addedQuantity: originalQuantity - remaining,
    remainingQuantity: remaining,
  };
}

/* ------------------------------------------------------------------------ */
/* Empilhamento (WP0.2)                                                      */
/* ------------------------------------------------------------------------ */

/**
 * Quantas unidades de `source` ainda cabem em `target`.
 *
 * Só empilha mesmo `defId` com `stackMax > 1`; devolve `0` para instâncias
 * iguais, itens não empilháveis ou pilha de destino cheia.
 */
export function stackMergeRoom(source: ItemInstance, target: ItemInstance): number {
  if (source.instanceId === target.instanceId) {
    return 0;
  }

  const def = ITEM_DEFS[source.defId];
  if (!def || def.stackMax <= 1 || source.defId !== target.defId) {
    return 0;
  }

  const targetQuantity = Math.max(0, target.quantity);
  return Math.max(
    0,
    Math.min(Math.max(0, source.quantity), def.stackMax - targetQuantity),
  );
}

/** Soma do espaço de pilha que `grid` oferece para `instance` (ignora ela própria). */
export function totalStackRoom(grid: InventoryGrid, instance: ItemInstance): number {
  let room = 0;

  for (const entry of grid.items) {
    room += stackMergeRoom(instance, entry.instance);
  }

  return room;
}

export interface MergeStacksResult {
  /** Unidades transferidas de A para B. */
  readonly moved: number;
  /** Quantidade que restou em A (0 quando A foi removida). */
  readonly remainingSource: number;
  readonly removedSource: boolean;
  /** Quantidade final de B. */
  readonly targetQuantity: number;
}

export interface MergeStacksOptions {
  readonly from: InventoryGrid;
  readonly to: InventoryGrid;
  readonly sourceInstanceId: string;
  readonly targetInstanceId: string;
  /** Teto de unidades que podem entrar no destino (limite de peso). */
  readonly maxQuantity?: number;
}

/**
 * Funde a pilha A na pilha B do mesmo `defId` (arrastar A sobre B).
 *
 * Transfere `min(A.quantity, stackMax − B.quantity, maxQuantity)`; remove A da
 * origem quando zera, senão mantém o resto em A. Sem pilhas compatíveis ou sem
 * espaço (`maxQuantity = 0`) devolve `moved: 0` **sem mutar nada**.
 */
export function mergeStacksBetweenGrids(options: MergeStacksOptions): MergeStacksResult {
  const { from, to, sourceInstanceId, targetInstanceId, maxQuantity } = options;
  const source = findItem(from, sourceInstanceId);
  const target = findItem(to, targetInstanceId);

  if (!source || !target) {
    return {
      moved: 0,
      remainingSource: source?.instance.quantity ?? 0,
      removedSource: false,
      targetQuantity: target?.instance.quantity ?? 0,
    };
  }

  const room = stackMergeRoom(source.instance, target.instance);
  const cap =
    maxQuantity === undefined || !Number.isFinite(maxQuantity)
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Math.floor(maxQuantity));
  const moved = Math.min(room, cap);

  if (moved <= 0) {
    return {
      moved: 0,
      remainingSource: source.instance.quantity,
      removedSource: false,
      targetQuantity: target.instance.quantity,
    };
  }

  target.instance.quantity += moved;
  source.instance.quantity -= moved;

  let removedSource = false;
  if (source.instance.quantity <= 0) {
    removeItem(from, sourceInstanceId);
    removedSource = true;
  }

  return {
    moved,
    remainingSource: source.instance.quantity,
    removedSource,
    targetQuantity: target.instance.quantity,
  };
}

export interface MergeIntoGridResult {
  /** Unidades absorvidas por pilhas já existentes na grade. */
  readonly mergedQuantity: number;
  /** Quantidade que sobrou na instância de origem (nunca alocada aqui). */
  readonly remainingQuantity: number;
}

/**
 * Completa pilhas parciais de `grid` com a quantidade de `instance`,
 * **sem posicionar** a sobra (o chamador decide célula/peso).
 *
 * Consome `instance.quantity` (mutação) e devolve quanto entrou nas pilhas
 * existentes. É o passo "completar stacks antes de alocar célula nova" da
 * transferência rápida; `maxQuantity` limita pelo peso do destino.
 */
export function mergeInstanceIntoGrid(
  grid: InventoryGrid,
  instance: ItemInstance,
  maxQuantity = Number.POSITIVE_INFINITY,
): MergeIntoGridResult {
  const def = ITEM_DEFS[instance.defId];
  if (!def || def.stackMax <= 1 || instance.quantity <= 0) {
    return { mergedQuantity: 0, remainingQuantity: Math.max(0, instance.quantity) };
  }

  const cap = Number.isFinite(maxQuantity)
    ? Math.max(0, Math.floor(maxQuantity))
    : Number.POSITIVE_INFINITY;
  let merged = 0;

  // P5.9: mesma prioridade maior-stack→menor (quantity desc, y/x asc), em
  // cópia ordenada para preservar a ordem original de `grid.items`.
  const eligible = grid.items
    .filter(
      (entry) =>
        entry.instance.instanceId !== instance.instanceId &&
        entry.instance.defId === instance.defId &&
        entry.instance.quantity < def.stackMax,
    )
    .sort((a, b) => {
      const quantityDelta = b.instance.quantity - a.instance.quantity;
      if (quantityDelta !== 0) {
        return quantityDelta;
      }
      if (a.y !== b.y) {
        return a.y - b.y;
      }
      return a.x - b.x;
    });

  for (const entry of eligible) {
    if (merged >= cap) {
      break;
    }

    const room = Math.max(
      0,
      Math.min(
        def.stackMax - entry.instance.quantity,
        instance.quantity - merged,
      ),
    );
    const allowed = Math.min(room, cap - merged);
    if (allowed <= 0) {
      continue;
    }

    entry.instance.quantity += allowed;
    merged += allowed;
  }

  instance.quantity -= merged;
  return { mergedQuantity: merged, remainingQuantity: instance.quantity };
}

/**
 * Separa `quantity` unidades de uma pilha, reduzindo a origem.
 *
 * Não posiciona a nova instância: o chamador deve usar `placeItem`/`autoPlace`.
 * `newInstanceId` é injetado para manter a geração de IDs testável.
 */
export function splitStack(
  grid: InventoryGrid,
  instanceId: string,
  quantity: number,
  newInstanceId: string,
): ItemInstance | null {
  const entry = findItem(grid, instanceId);
  if (!entry) {
    return null;
  }

  const def = ITEM_DEFS[entry.instance.defId];
  if (!def || def.stackMax <= 1) {
    return null;
  }

  if (!Number.isInteger(quantity) || quantity <= 0 || quantity >= entry.instance.quantity) {
    return null;
  }

  if (newInstanceId === instanceId || findItem(grid, newInstanceId)) {
    return null;
  }

  entry.instance.quantity -= quantity;
  return {
    instanceId: newInstanceId,
    defId: entry.instance.defId,
    quantity,
  };
}

/** Soma o peso de todos os itens da grade (incluindo mods). */
export function sumGridWeight(
  grid: InventoryGrid,
  defs: Readonly<Record<ItemId, ItemDef>>,
): number {
  let total = 0;

  for (const item of grid.items) {
    total += itemWeight(item.instance, defs);
  }

  return total;
}

/** Equipamentos vestidos no operador que entram no peso carregado (P5.3). */
export interface EquippedWeightInput {
  readonly weapons?: readonly (ItemInstance | null | undefined)[];
  readonly armor?: ItemInstance | null;
  readonly helmet?: ItemInstance | null;
  readonly belt?: ItemInstance | null;
  readonly backpack?: ItemInstance | null;
}

/**
 * Soma o peso dos itens equipados (P5.3): armas (com mods acoplados
 * recursivamente), armadura, capacete/máscara, cinto e mochila. Entradas
 * nulas/ausentes são ignoradas.
 */
export function equippedWeightKg(
  equipped: EquippedWeightInput | null | undefined,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): number {
  if (!equipped) {
    return 0;
  }

  let total = 0;
  const add = (instance: ItemInstance | null | undefined): void => {
    if (instance) {
      total += itemWeight(instance, defs);
    }
  };

  if (equipped.weapons) {
    for (const weapon of equipped.weapons) {
      add(weapon);
    }
  }
  add(equipped.armor);
  add(equipped.helmet);
  add(equipped.belt);
  add(equipped.backpack);

  return total;
}

/**
 * Peso carregado (P5.3, estilo Tarkov): mochila + cinto vestível + itens
 * equipados (armas, mods acoplados, armadura, capacete, cinto e mochila).
 *
 * O conteúdo do cinto conta como o da mochila; `beltGrid` é `null` quando não
 * há cinto equipado. O `safeGrid` do Pet não faz parte deste cálculo. Chamadas
 * antigas com 2 argumentos continuam funcionando (só as duas grades).
 */
export function carriedWeight(
  backpackGrid: InventoryGrid,
  beltGrid: InventoryGrid | null,
  equipped?: EquippedWeightInput | null,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): number {
  const backpack = sumGridWeight(backpackGrid, defs);
  const belt = beltGrid ? sumGridWeight(beltGrid, defs) : 0;
  return backpack + belt + equippedWeightKg(equipped, defs);
}

/* ------------------------------------------------------------------------ */
/* Auto-sort (WP0.2)                                                         */
/* ------------------------------------------------------------------------ */

/** Ordem determinística de categorias do `ORDENAR` (WP0.2). */
export const SORT_CATEGORY_ORDER: readonly ItemCategory[] = [
  'weapon',
  'equipment',
  'mod',
  'ammo',
  'consumable',
  'explosive',
  'loot',
];

const SORT_CATEGORY_RANK: Readonly<Record<ItemCategory, number>> = {
  weapon: 0,
  equipment: 1,
  mod: 2,
  ammo: 3,
  consumable: 4,
  explosive: 5,
  loot: 6,
};

function sortRank(def: ItemDef | undefined): number {
  return def ? SORT_CATEGORY_RANK[def.category] : SORT_CATEGORY_ORDER.length;
}

function sortArea(def: ItemDef | undefined): number {
  return def ? def.grid.w * def.grid.h : 0;
}

function sortHeight(def: ItemDef | undefined): number {
  return def ? def.grid.h : 0;
}

/**
 * Consolida pilhas empilháveis do mesmo `defId` no menor número possível de
 * stacks cheios + até 1 parcial, preservando os `instanceId` originais.
 *
 * Devolve `null` quando a consolidação exigiria mais isto que instâncias
 * disponíveis (ex.: uma instância acima de `stackMax`), caso em que o chamador
 * mantém o layout anterior.
 */
function consolidateStacks(
  grid: InventoryGrid,
): ItemInstance[] | null {
  const grouped = new Map<string, ItemInstance[]>();
  const instances: ItemInstance[] = [];

  for (const entry of grid.items) {
    const def = ITEM_DEFS[entry.instance.defId];
    if (def && def.stackMax > 1) {
      const list = grouped.get(entry.instance.defId) ?? [];
      list.push(entry.instance);
      grouped.set(entry.instance.defId, list);
    } else {
      instances.push({ ...entry.instance });
    }
  }

  for (const [defId, originals] of grouped) {
    const def = ITEM_DEFS[defId];
    if (!def) {
      continue;
    }

    let remaining = originals.reduce(
      (total, instance) => total + Math.max(0, instance.quantity),
      0,
    );
    let index = 0;

    while (remaining > 0) {
      const template = originals[index];
      if (!template) {
        // Sem instanceId livre para o próximo stack: aborta (o chamador mantém
        // o layout original — nunca inventamos IDs nem descartamos itens).
        return null;
      }

      const quantity = Math.min(remaining, def.stackMax);
      instances.push({ ...template, quantity });
      remaining -= quantity;
      index += 1;
    }
  }

  return instances;
}

/** Comparador determinístico do `sortGrid`. */
function compareForSort(a: ItemInstance, b: ItemInstance): number {
  const defA = ITEM_DEFS[a.defId];
  const defB = ITEM_DEFS[b.defId];

  const categoryDelta = sortRank(defA) - sortRank(defB);
  if (categoryDelta !== 0) {
    return categoryDelta;
  }

  const areaDelta = sortArea(defB) - sortArea(defA);
  if (areaDelta !== 0) {
    return areaDelta;
  }

  const heightDelta = sortHeight(defB) - sortHeight(defA);
  if (heightDelta !== 0) {
    return heightDelta;
  }

  if (a.defId !== b.defId) {
    return a.defId < b.defId ? -1 : 1;
  }

  return b.quantity - a.quantity;
}

/**
 * `ORDENAR` (WP0.2): consolida pilhas, ordena por categoria e reempacota
 * topo→base/esquerda→direita de forma **atômica**.
 *
 * Devolve uma grade NOVA ou `null` se qualquer item não couber no novo layout
 * (o chamador mantém o layout anterior: nunca se perde item). A grade de
 * entrada não é mutada.
 */
export function sortGrid(grid: InventoryGrid): InventoryGrid | null {
  const instances = consolidateStacks(grid);
  if (!instances) {
    return null;
  }

  instances.sort(compareForSort);

  const sorted: InventoryGrid = {
    width: grid.width,
    height: grid.height,
    items: [],
  };

  for (const instance of instances) {
    const placement = autoPlace(sorted, instance);
    if (!placement) {
      return null;
    }

    sorted.items.push({ instance, x: placement.x, y: placement.y });
  }

  return sorted;
}
