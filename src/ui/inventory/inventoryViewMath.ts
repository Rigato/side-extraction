/**
 * Matemática pura de layout do inventário em grade.
 *
 * Converte célula <-> pixel, resolve o item sob um clique e calcula o espaço
 * ocupado por uma instância. Nenhum componente visual nem acesso ao Phaser:
 * tudo aqui é testável em Node.
 */
import type {
  ContainerId,
  EquipmentSlotId,
  EquipSlot,
  GridItem,
  GridSize,
  InventoryGrid,
  ItemDef,
  ItemInstance,
} from '../../shared/items';
import { MOD_SLOTS, SAFE_GRID } from '../../shared/items';
import { isSafeEligibleDef } from '../../shared/safeContainer';
import {
  createEmptyEquipment,
  type BeltUiState,
  type EquipmentState,
  type WeaponSlotIndex,
} from '../../shared/state';
import {
  getWeaponDef,
  MOD_DEFS,
  type ModDef,
  type WeaponDef,
} from '../../shared/weapons';

/** Lookup de definições; `ITEM_DEFS` (WP1) é a fonte em produção. */
export type ItemDefLookup = Readonly<Record<string, ItemDef>>;

/** Lookup mínimo de mods; `MOD_DEFS` (WP2) é a fonte em produção. */
export type ModDefLookup = Readonly<Record<string, Pick<ModDef, 'slot'>>>;

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Lado de célula usado pelos overlays quando nenhum tamanho é informado. */
export const DEFAULT_CELL_SIZE = 40;

/**
 * Tamanho de célula responsivo do inventário.
 *
 * >= 1500×860: 44 px (ícones HD 3× grandes e táteis, preenche a coluna);
 * >= 1280×760: 38 px (1366×768 / 1440×900);
 * abaixo disso (720p): 34 px para caber sem estourar altura/largura.
 */
export function responsiveCellSize(
  viewportWidth?: number,
  viewportHeight?: number,
): number {
  const width =
    viewportWidth ??
    (typeof window === 'undefined' ? 1440 : window.innerWidth);
  const height =
    viewportHeight ??
    (typeof window === 'undefined' ? 900 : window.innerHeight);

  if (width >= 1500 && height >= 860) {
    return 44;
  }
  if (width >= 1280 && height >= 760) {
    return 38;
  }
  return 34;
}

/** Distância em px que separa um clique de um arraste. */
export const DRAG_THRESHOLD_PX = 4;

/** Papel de uma grade dentro de um plano de troca (origem ou destino). */
export type GridRole = 'source' | 'target';

export interface GridMovePlan {
  readonly instanceId: string;
  readonly from: GridRole;
  readonly to: GridRole;
  readonly cell: Cell;
}

export interface SwapPlan {
  /** `true` quando a troca usa uma célula temporária; `false` no fallback direto. */
  readonly staged: boolean;
  readonly moves: readonly GridMovePlan[];
}

export type DropKind = 'move' | 'swap' | 'merge' | 'invalid';

export interface DropProbeInput {
  /** Grade que contém a instância arrastada. */
  readonly sourceGrid: InventoryGrid;
  /** Grade sob o ponteiro. */
  readonly targetGrid: InventoryGrid;
  readonly defs: ItemDefLookup | null | undefined;
  readonly instance: ItemInstance;
  /** Célula sob o ponteiro na grade de destino. */
  readonly pointerCell: Cell;
  /** Células entre o canto do item e o ponto agarrado no início do arraste. */
  readonly grabOffset: Cell;
  /**
   * O destino só aceita footprints 1×1 (cinto vestível, E3).
   *
   * Espelha a regra de `canPlaceInBelt`: um item 2×1+ já é inválido antes de
   * qualquer checagem de célula, então a prévia do arraste mostra a rejeição.
   */
  readonly unitFootprintOnly?: boolean;
}

export interface DropProbeResult {
  readonly kind: DropKind;
  /** Canto superior esquerdo da prévia na grade de destino. */
  readonly cell: Cell;
  /** Instância sob o ponteiro, quando a queda é troca ou empilhamento. */
  readonly targetInstanceId: string | null;
  readonly footprint: GridSize;
  /** Unidades previstas de MERGE (informação de prévia, não de contrato). */
  readonly mergeQuantity?: number;
}

export interface FreePlacementOptions {
  readonly ignoreInstanceIds?: readonly string[];
  /** Retângulo (em células) que a nova posição não pode tocar. */
  readonly avoidRect?: RectCells | null;
}

export interface RectCells {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Formato mínimo do loadout consumido pela UI. */
export interface LoadoutWeaponView {
  readonly weapon: ItemInstance | null;
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
  readonly activeIndex: WeaponSlotIndex;
}

const FALLBACK_FOOTPRINT: GridSize = { w: 1, h: 1 };

function safeCellSize(cellSize: number | undefined): number {
  return cellSize !== undefined && Number.isFinite(cellSize) && cellSize > 0
    ? cellSize
    : DEFAULT_CELL_SIZE;
}

export function resolveItemDef(
  defs: ItemDefLookup | null | undefined,
  defId: string,
): ItemDef | null {
  return defs?.[defId] ?? null;
}

/**
 * Dimensão ocupada por uma instância. Sem definição conhecida assume 1×1 para
 * que o overlay continue legível enquanto o catálogo de itens não chegou.
 */
export function itemFootprint(def: ItemDef | null | undefined): GridSize {
  const w = Math.max(1, Math.trunc(def?.grid.w ?? FALLBACK_FOOTPRINT.w));
  const h = Math.max(1, Math.trunc(def?.grid.h ?? FALLBACK_FOOTPRINT.h));
  return { w, h };
}

export function cellToPx(cell: number, cellSize: number = DEFAULT_CELL_SIZE): number {
  return cell * safeCellSize(cellSize);
}

/** Converte um offset em px (ex.: ponto agarrado) para offset em células. */
export function pixelOffsetToCell(
  offsetX: number,
  offsetY: number,
  cellSize: number = DEFAULT_CELL_SIZE,
): Cell {
  const size = safeCellSize(cellSize);
  const x = Number.isFinite(offsetX) ? Math.floor(offsetX / size) : 0;
  const y = Number.isFinite(offsetY) ? Math.floor(offsetY / size) : 0;

  return { x: Math.max(0, x), y: Math.max(0, y) };
}

/** Distância euclidiana entre o ponto inicial e o atual do ponteiro. */
export function dragDistancePx(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
): number {
  return Math.hypot(currentX - startX, currentY - startY);
}

/** Um movimento já deve virar arraste (e não clique)? */
export function exceedsDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx: number = DRAG_THRESHOLD_PX,
): boolean {
  const threshold =
    Number.isFinite(thresholdPx) && thresholdPx > 0
      ? thresholdPx
      : DRAG_THRESHOLD_PX;
  return dragDistancePx(startX, startY, currentX, currentY) >= threshold;
}

export function gridPixelSize(
  grid: Pick<InventoryGrid, 'width' | 'height'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): { width: number; height: number } {
  const size = safeCellSize(cellSize);
  return {
    width: cellToPx(Math.max(0, grid.width), size),
    height: cellToPx(Math.max(0, grid.height), size),
  };
}

/** Célula sob um ponto local à grade; `null` se estiver fora dela. */
export function pointerToCell(
  pointerX: number,
  pointerY: number,
  grid: Pick<InventoryGrid, 'width' | 'height'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): Cell | null {
  if (!Number.isFinite(pointerX) || !Number.isFinite(pointerY)) {
    return null;
  }

  const size = safeCellSize(cellSize);
  const x = Math.floor(pointerX / size);
  const y = Math.floor(pointerY / size);

  if (!isCellInside(x, y, grid.width, grid.height)) {
    return null;
  }

  return { x, y };
}

export function isCellInside(
  x: number,
  y: number,
  gridWidth: number,
  gridHeight: number,
): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < gridWidth &&
    y < gridHeight
  );
}

export function itemBounds(
  cellX: number,
  cellY: number,
  footprint: Pick<GridSize, 'w' | 'h'>,
  cellSize: number = DEFAULT_CELL_SIZE,
): Rect {
  const size = safeCellSize(cellSize);
  return {
    left: cellToPx(cellX, size),
    top: cellToPx(cellY, size),
    width: cellToPx(Math.max(0, footprint.w), size),
    height: cellToPx(Math.max(0, footprint.h), size),
  };
}

export function findGridItem(
  grid: InventoryGrid,
  instanceId: string,
): GridItem | null {
  return grid.items.find((item) => item.instance.instanceId === instanceId) ?? null;
}

/**
 * Item sob a célula. A varredura é de trás para frente porque os itens são
 * desenhados na ordem do array: o último por cima recebe o clique.
 * `ignoreInstanceId` permite perguntar "o que mais ocupa esta célula?".
 */
export function hitTestGrid(
  items: readonly GridItem[],
  defs: ItemDefLookup | null | undefined,
  cellX: number,
  cellY: number,
  ignoreInstanceId?: string | null,
): GridItem | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) {
      continue;
    }

    if (
      ignoreInstanceId !== undefined &&
      ignoreInstanceId !== null &&
      item.instance.instanceId === ignoreInstanceId
    ) {
      continue;
    }

    const footprint = itemFootprint(resolveItemDef(defs, item.instance.defId));
    if (
      cellX >= item.x &&
      cellY >= item.y &&
      cellX < item.x + footprint.w &&
      cellY < item.y + footprint.h
    ) {
      return item;
    }
  }

  return null;
}

/** Prende o canto superior esquerdo do item dentro dos limites da grade. */
export function clampItemCell(
  x: number,
  y: number,
  itemWidth: number,
  itemHeight: number,
  gridWidth: number,
  gridHeight: number,
): Cell {
  const width = Math.max(1, Math.trunc(itemWidth));
  const height = Math.max(1, Math.trunc(itemHeight));
  const maxX = Math.max(0, Math.trunc(gridWidth) - width);
  const maxY = Math.max(0, Math.trunc(gridHeight) - height);

  return {
    x: Math.min(maxX, Math.max(0, Math.trunc(x))),
    y: Math.min(maxY, Math.max(0, Math.trunc(y))),
  };
}

/** Dois retângulos em células se sobrepõem? */
export function rectsOverlap(
  aX: number,
  aY: number,
  aWidth: number,
  aHeight: number,
  bX: number,
  bY: number,
  bWidth: number,
  bHeight: number,
): boolean {
  return (
    aX < bX + bWidth &&
    aX + aWidth > bX &&
    aY < bY + bHeight &&
    aY + aHeight > bY
  );
}

export function cellRect(
  cell: Cell,
  footprint: Pick<GridSize, 'w' | 'h'>,
): RectCells {
  return {
    x: cell.x,
    y: cell.y,
    width: Math.max(1, Math.trunc(footprint.w)),
    height: Math.max(1, Math.trunc(footprint.h)),
  };
}

export function isSameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * Valida um footprint na grade, opcionalmente ignorando instâncias (o próprio
 * item durante uma prévia de arraste e/ou o item que será trocado).
 */
export function canPlaceFootprint(
  grid: InventoryGrid,
  footprint: GridSize,
  cellX: number,
  cellY: number,
  defs: ItemDefLookup | null | undefined,
  ignoreInstanceIds: readonly string[] = [],
): boolean {
  const width = Math.max(1, Math.trunc(footprint.w));
  const height = Math.max(1, Math.trunc(footprint.h));

  if (!Number.isInteger(cellX) || !Number.isInteger(cellY)) {
    return false;
  }

  if (
    cellX < 0 ||
    cellY < 0 ||
    cellX + width > grid.width ||
    cellY + height > grid.height
  ) {
    return false;
  }

  for (const existing of grid.items) {
    if (ignoreInstanceIds.includes(existing.instance.instanceId)) {
      continue;
    }

    const existingFootprint = itemFootprint(
      resolveItemDef(defs, existing.instance.defId),
    );
    if (
      rectsOverlap(
        cellX,
        cellY,
        width,
        height,
        existing.x,
        existing.y,
        existingFootprint.w,
        existingFootprint.h,
      )
    ) {
      return false;
    }
  }

  return true;
}

export function canPlaceInstance(
  grid: InventoryGrid,
  instance: ItemInstance,
  defs: ItemDefLookup | null | undefined,
  cellX: number,
  cellY: number,
  ignoreInstanceId?: string | null,
): boolean {
  const footprint = itemFootprint(resolveItemDef(defs, instance.defId));
  return canPlaceFootprint(
    grid,
    footprint,
    cellX,
    cellY,
    defs,
    ignoreInstanceId ? [ignoreInstanceId] : [],
  );
}

/** Primeira posição livre em varredura linha a linha; `null` se não couber. */
export function findFreePlacement(
  grid: InventoryGrid,
  footprint: GridSize,
  defs: ItemDefLookup | null | undefined,
  options: FreePlacementOptions = {},
): Cell | null {
  const width = Math.max(1, Math.trunc(footprint.w));
  const height = Math.max(1, Math.trunc(footprint.h));
  const maxY = grid.height - height;
  const maxX = grid.width - width;
  const ignore = options.ignoreInstanceIds ?? [];
  const avoid = options.avoidRect ?? null;

  for (let y = 0; y <= maxY; y += 1) {
    for (let x = 0; x <= maxX; x += 1) {
      if (
        avoid &&
        rectsOverlap(x, y, width, height, avoid.x, avoid.y, avoid.width, avoid.height)
      ) {
        continue;
      }

      if (canPlaceFootprint(grid, { w: width, h: height }, x, y, defs, ignore)) {
        return { x, y };
      }
    }
  }

  return null;
}

/**
 * Os dois itens cabem nas posições um do outro, ignorando apenas os dois?
 * É a checagem pura usada antes de oferecer SWAP na célula ocupada.
 */
export function canSwapItems(
  sourceGrid: InventoryGrid,
  sourceInstanceId: string,
  targetGrid: InventoryGrid,
  targetInstanceId: string,
  defs: ItemDefLookup | null | undefined,
): boolean {
  if (sourceInstanceId === targetInstanceId) {
    return false;
  }

  const source = findGridItem(sourceGrid, sourceInstanceId);
  const target = findGridItem(targetGrid, targetInstanceId);
  if (!source || !target) {
    return false;
  }

  const sourceFootprint = itemFootprint(
    resolveItemDef(defs, source.instance.defId),
  );
  const targetFootprint = itemFootprint(
    resolveItemDef(defs, target.instance.defId),
  );
  const ignore = [sourceInstanceId, targetInstanceId];

  if (
    !canPlaceFootprint(
      targetGrid,
      sourceFootprint,
      target.x,
      target.y,
      defs,
      ignore,
    )
  ) {
    return false;
  }

  if (
    !canPlaceFootprint(
      sourceGrid,
      targetFootprint,
      source.x,
      source.y,
      defs,
      ignore,
    )
  ) {
    return false;
  }

  // Na mesma grade, as posições trocadas não podem se sobrepor.
  if (sourceGrid === targetGrid) {
    return !rectsOverlap(
      target.x,
      target.y,
      sourceFootprint.w,
      sourceFootprint.h,
      source.x,
      source.y,
      targetFootprint.w,
      targetFootprint.h,
    );
  }

  return true;
}

/**
 * Plano de movimentos para efetivar uma troca usando apenas `cmd:moveItem`.
 *
 * O `InventorySystem` valida cada movimento contra as células ocupadas, então
 * a troca é encenada numa célula livre quando existe (3 movimentos). Sem célula
 * livre, devolve o movimento direto sobre a célula ocupada — o handler do
 * Phaser deve interpretá-lo como troca atômica.
 */
export function planSwapMoves(
  sourceGrid: InventoryGrid,
  sourceInstanceId: string,
  targetGrid: InventoryGrid,
  targetInstanceId: string,
  defs: ItemDefLookup | null | undefined,
): SwapPlan | null {
  if (
    !canSwapItems(
      sourceGrid,
      sourceInstanceId,
      targetGrid,
      targetInstanceId,
      defs,
    )
  ) {
    return null;
  }

  const source = findGridItem(sourceGrid, sourceInstanceId);
  const target = findGridItem(targetGrid, targetInstanceId);
  if (!source || !target) {
    return null;
  }

  const sourceFootprint = itemFootprint(
    resolveItemDef(defs, source.instance.defId),
  );
  const targetFootprint = itemFootprint(
    resolveItemDef(defs, target.instance.defId),
  );
  const sameGrid = sourceGrid === targetGrid;
  const sourceOrigin = { x: source.x, y: source.y };
  const targetOrigin = { x: target.x, y: target.y };

  // 1) O item arrastado sai para uma célula temporária do destino.
  const stagingForSource = findFreePlacement(targetGrid, sourceFootprint, defs, {
    ignoreInstanceIds: sameGrid ? [sourceInstanceId] : [],
    avoidRect: sameGrid
      ? cellRect(sourceOrigin, sourceFootprint)
      : null,
  });

  if (stagingForSource) {
    return {
      staged: true,
      moves: [
        {
          instanceId: sourceInstanceId,
          from: 'source',
          to: 'target',
          cell: stagingForSource,
        },
        {
          instanceId: targetInstanceId,
          from: 'target',
          to: 'source',
          cell: sourceOrigin,
        },
        {
          instanceId: sourceInstanceId,
          from: 'target',
          to: 'target',
          cell: targetOrigin,
        },
      ],
    };
  }

  // 2) Alternativa: o item de destino sai primeiro para a grade de origem.
  const stagingForTarget = findFreePlacement(sourceGrid, targetFootprint, defs, {
    ignoreInstanceIds: sameGrid ? [targetInstanceId] : [],
    avoidRect: sameGrid
      ? cellRect(targetOrigin, targetFootprint)
      : null,
  });

  if (stagingForTarget) {
    return {
      staged: true,
      moves: [
        {
          instanceId: targetInstanceId,
          from: 'target',
          to: 'source',
          cell: stagingForTarget,
        },
        {
          instanceId: sourceInstanceId,
          from: 'source',
          to: 'target',
          cell: targetOrigin,
        },
        {
          instanceId: targetInstanceId,
          from: 'source',
          to: 'source',
          cell: sourceOrigin,
        },
      ],
    };
  }

  // 3) Grade lotada: um único movimento direto (troca atômica no handler).
  return {
    staged: false,
    moves: [
      {
        instanceId: sourceInstanceId,
        from: 'source',
        to: 'target',
        cell: targetOrigin,
      },
    ],
  };
}

/**
 * Unidades de `source` que cabem em `target` usando um lookup de definições.
 *
 * Espelha `inventoryMath.stackMergeRoom` no nível da UI (aceita `FIXTURE_DEFS`,
 * que não está em `ITEM_DEFS`).
 */
export function stackMergeRoomFor(
  source: ItemInstance,
  target: ItemInstance,
  defs: ItemDefLookup | null | undefined,
): number {
  if (source.instanceId === target.instanceId) {
    return 0;
  }

  const def = resolveItemDef(defs, source.defId);
  if (!def || def.stackMax <= 1 || source.defId !== target.defId) {
    return 0;
  }

  return Math.max(
    0,
    Math.min(Math.max(0, source.quantity), def.stackMax - Math.max(0, target.quantity)),
  );
}

/**
 * Resolve a prévia de uma queda: mover para célula vazia, trocar com o item
 * sob o ponteiro, empilhar (MERGE) numa pilha do mesmo defId com espaço ou
 * rejeitar. Não emite comandos; apenas matemática.
 */
export function probeDrop(input: DropProbeInput): DropProbeResult {
  const footprint = itemFootprint(
    resolveItemDef(input.defs, input.instance.defId),
  );
  const grabX = Math.max(0, Math.trunc(input.grabOffset.x));
  const grabY = Math.max(0, Math.trunc(input.grabOffset.y));
  const origin = clampItemCell(
    input.pointerCell.x - grabX,
    input.pointerCell.y - grabY,
    footprint.w,
    footprint.h,
    input.targetGrid.width,
    input.targetGrid.height,
  );

  const occupant = hitTestGrid(
    input.targetGrid.items,
    input.defs,
    input.pointerCell.x,
    input.pointerCell.y,
    input.instance.instanceId,
  );

  // Cinto: só itens 1×1 entram, mesmo em célula vazia ou em troca.
  if (input.unitFootprintOnly && (footprint.w !== 1 || footprint.h !== 1)) {
    return {
      kind: 'invalid',
      cell: origin,
      targetInstanceId: null,
      footprint,
    };
  }

  if (occupant) {
    const mergeRoom = stackMergeRoomFor(
      input.instance,
      occupant.instance,
      input.defs,
    );

    if (mergeRoom > 0) {
      return {
        kind: 'merge',
        cell: { x: occupant.x, y: occupant.y },
        targetInstanceId: occupant.instance.instanceId,
        footprint,
        mergeQuantity: mergeRoom,
      };
    }

    const swap = canSwapItems(
      input.sourceGrid,
      input.instance.instanceId,
      input.targetGrid,
      occupant.instance.instanceId,
      input.defs,
    );

    return {
      kind: swap ? 'swap' : 'invalid',
      cell: { x: occupant.x, y: occupant.y },
      targetInstanceId: occupant.instance.instanceId,
      footprint,
    };
  }

  const canPlace = canPlaceInstance(
    input.targetGrid,
    input.instance,
    input.defs,
    origin.x,
    origin.y,
    input.instance.instanceId,
  );

  return {
    kind: canPlace ? 'move' : 'invalid',
    cell: origin,
    targetInstanceId: null,
    footprint,
  };
}

/** Peso de uma instância em kg, incluindo os mods acoplados. */
export function instanceWeightKg(
  instance: ItemInstance,
  defs: ItemDefLookup | null | undefined,
): number {
  const def = resolveItemDef(defs, instance.defId);
  const quantity = Math.max(0, instance.quantity);
  let total = (def?.weightKg ?? 0) * quantity;

  for (const mod of Object.values(instance.mods ?? {})) {
    if (mod) {
      total += instanceWeightKg(mod, defs);
    }
  }

  return total;
}

export function gridWeightKg(
  grid: InventoryGrid,
  defs: ItemDefLookup | null | undefined,
): number {
  return grid.items.reduce(
    (total, item) => total + instanceWeightKg(item.instance, defs),
    0,
  );
}

/** Células ocupadas somando a área do footprint de cada item. */
export function gridUsedCells(
  grid: InventoryGrid,
  defs: ItemDefLookup | null | undefined,
): number {
  return grid.items.reduce((total, item) => {
    const footprint = itemFootprint(resolveItemDef(defs, item.instance.defId));
    return total + footprint.w * footprint.h;
  }, 0);
}

/**
 * Arma ativa do loadout. A UI prefere `weapons[activeIndex]`; `weapon` é
 * apenas o espelho mantido pelo contrato e serve de fallback defensivo.
 */
export function activeLoadoutWeapon(
  loadout: LoadoutWeaponView,
): ItemInstance | null {
  return loadout.weapons[loadout.activeIndex] ?? loadout.weapon;
}

/** Slot (0/1) que contém a instância, considerando o espelho `weapon`. */
export function findEquippedSlotIndex(
  loadout: LoadoutWeaponView,
  instanceId: string,
): WeaponSlotIndex | null {
  for (const index of [0, 1] as const) {
    if (loadout.weapons[index]?.instanceId === instanceId) {
      return index;
    }
  }

  if (loadout.weapon?.instanceId === instanceId) {
    return loadout.activeIndex;
  }

  return null;
}

/**
 * Slot declarado por um mod em `MOD_DEFS`. Devolve `null` quando o id não é
 * um mod conhecido (arma, loot, id ausente ou lookup vazio).
 */
export function modSlotForDef(
  defId: string | null | undefined,
  mods: ModDefLookup | null | undefined = MOD_DEFS,
): EquipSlot | null {
  if (!defId) {
    return null;
  }

  return mods?.[defId]?.slot ?? null;
}

/**
 * Slots de mod que a arma suporta (`WeaponDef.allowedModSlots`).
 *
 * - sem arma ⇒ nenhum slot;
 * - `defId` fora de `WEAPON_DEFS` (fixtures de teste/preview) ⇒ todos os slots,
 *   preservando o comportamento anterior;
 * - arma real ⇒ exatamente os slots declarados no contrato de gameplay.
 *
 * O campo é lido de forma defensiva para compilar também enquanto o WP que o
 * adiciona a `WeaponDef` ainda não foi salvo; não há efeito colateral nem
 * aleatoriedade.
 */
export function allowedModSlotsForWeapon(
  weapon: ItemInstance | null | undefined,
): readonly EquipSlot[] {
  if (!weapon) {
    return [];
  }

  const def = getWeaponDef(weapon.defId) as
    | (WeaponDef & { readonly allowedModSlots?: readonly EquipSlot[] })
    | undefined;
  const allowed = def?.allowedModSlots;
  return Array.isArray(allowed) ? allowed : MOD_SLOTS;
}

/** A arma (quando há) suporta este slot de mod? */
export function weaponAllowsSlot(
  weapon: ItemInstance | null | undefined,
  slot: EquipSlot,
): boolean {
  return allowedModSlotsForWeapon(weapon).includes(slot);
}

/**
 * O slot aceita este mod? Parâmetro opcional `weapon` restringe também pelos
 * slots suportados pela arma; sem ele o comportamento é o histórico (só o tipo
 * do mod), preservando chamadores e testes antigos.
 */
export function slotAcceptsMod(
  slot: EquipSlot,
  defId: string | null | undefined,
  mods: ModDefLookup | null | undefined = MOD_DEFS,
  weapon?: ItemInstance | null,
): boolean {
  if (modSlotForDef(defId, mods) !== slot) {
    return false;
  }
  // Sem o argumento de arma mantém o contrato histórico (fixtures e testes
  // antigos); quando fornecido, restringe aos slots que a arma realmente tem.
  return weapon === undefined ? true : weaponAllowsSlot(weapon, slot);
}

/**
 * Slots que podem receber o mod na arma ativa. Sem arma equipada, com mod
 * desconhecido ou com um slot não suportado pela arma, a lista fica vazia e a
 * UI desabilita/desmarca os sockets.
 */
export function compatibleSlots(
  weapon: ItemInstance | null,
  defId: string | null | undefined,
  mods: ModDefLookup | null | undefined = MOD_DEFS,
): readonly EquipSlot[] {
  const slot = modSlotForDef(defId, mods);
  return weapon && slot && weaponAllowsSlot(weapon, slot) ? [slot] : [];
}

/** Atalho booleano de `compatibleSlots`, para callbacks e testes. */
export function isModCompatible(
  weapon: ItemInstance | null,
  defId: string | null | undefined,
  mods: ModDefLookup | null | undefined = MOD_DEFS,
): boolean {
  return compatibleSlots(weapon, defId, mods).length > 0;
}

/** Quantidade de mods acoplados (0..5) para o resumo do card de arma. */
export function attachedModCount(weapon: ItemInstance | null): number {
  if (!weapon?.mods) {
    return 0;
  }

  return Object.values(weapon.mods).filter(Boolean).length;
}

/** Formata kg para leitura compacta do HUD (ponto decimal, sem separador). */
export function formatWeightKg(kg: number): string {
  if (!Number.isFinite(kg) || kg <= 0) {
    return '0.00 KG';
  }

  return `${kg < 1 ? kg.toFixed(2) : kg.toFixed(1)} KG`;
}

/* -------------------------------------------------------------------------- */
/* v0.3.2 — faixa de equipamento, armazenamento e regras do cinto (E2/E3)      */
/* -------------------------------------------------------------------------- */

/**
 * Nome curto de um container de inventário.
 *
 * Vive na view math (e não nos componentes) porque aparece em botões de ação,
 * mensagens de rejeição e aria-labels de mais de um overlay.
 */
export const CONTAINER_LABEL: Record<ContainerId, string> = {
  stash: 'STASH',
  backpack: 'MOCHILA',
  belt: 'CINTO',
};

export function containerLabel(container: ContainerId): string {
  return CONTAINER_LABEL[container];
}

/** Ordem fixa da faixa de equipamento (P2.1): armas, armadura, capacete, cinto, mochila. */
export const EQUIPMENT_STRIP_ORDER = [
  'weapon-1',
  'weapon-2',
  'armor',
  'helmet',
  'belt',
  'backpack',
] as const;

export type EquipmentStripSlotId = (typeof EQUIPMENT_STRIP_ORDER)[number];

/** Ordem canônica dos slots vestíveis (armadura, capacete, cinto, mochila). */
export const WEARABLE_SLOT_ORDER: readonly EquipmentSlotId[] = [
  'armor',
  'helmet',
  'belt',
  'backpack',
];

export const WEARABLE_SLOT_LABEL: Record<EquipmentSlotId, string> = {
  armor: 'ARMADURA',
  helmet: 'CAPACETE',
  belt: 'CINTO',
  backpack: 'MOCHILA',
};

/** Descrição curta do que o slot guarda (usada nos placeholders vazios). */
export const WEARABLE_SLOT_HINT: Record<EquipmentSlotId, string> = {
  armor: 'REDUZ O DANO RECEBIDO',
  helmet: 'PROTEÇÃO EXTRA / GÁS',
  belt: 'SLOTS 1×1 VESTÍVEIS',
  backpack: 'ARMAZENAMENTO EXTRA',
};

export const WEAPON_SLOT_LABEL: Record<WeaponSlotIndex, string> = {
  0: 'ARMA 1',
  1: 'ARMA 2',
};

/** Rótulos dos sockets de mod de arma (movidos do antigo `LoadoutPanel`). */
export const EQUIP_SLOT_ORDER: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

export const EQUIP_SLOT_LABEL: Record<EquipSlot, string> = {
  muzzle: 'MUZZLE',
  optic: 'OPTIC',
  underbarrel: 'UNDERBARREL',
  magazine: 'MAGAZINE',
  stock: 'CORONHA',
};

export const EQUIP_SLOT_SHORT: Record<EquipSlot, string> = {
  muzzle: 'MUZ',
  optic: 'OPT',
  underbarrel: 'UND',
  magazine: 'MAG',
  stock: 'COR',
};

/** Visão mínima do loadout para a faixa de equipamento. */
export interface LoadoutEquipmentView {
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
  readonly activeIndex: WeaponSlotIndex;
  /** Arma ativa espelhada; defensivo, igual a `activeLoadoutWeapon`. */
  readonly weapon?: ItemInstance | null;
  /**
   * Armadura/cinto/mochila equipados. Ausente é lido como equipamento vazio
   * (padrão documentado em `LoadoutState.equipment`).
   */
  readonly equipment?: EquipmentState;
}

/**
 * Equipamento efetivo do loadout, com defaults documentados.
 *
 * `equipment` ausente (snapshot pré-WP1) ⇒ nenhum slot vestível equipado; a
 * UI então mostra "SEM MOCHILA EQUIPADA" e esconde o bloco do cinto.
 */
export function resolveEquipment(
  loadout: LoadoutEquipmentView | null | undefined,
): EquipmentState {
  const equipment = loadout?.equipment;
  if (!equipment) {
    return createEmptyEquipment();
  }

  // Saves/snapshots antigos podem omitir `helmet`; normaliza para `null`.
  return {
    armor: equipment.armor ?? null,
    helmet: equipment.helmet ?? null,
    belt: equipment.belt ?? null,
    backpack: equipment.backpack ?? null,
  };
}

export function hasBackpackEquipped(
  loadout: LoadoutEquipmentView | null | undefined,
): boolean {
  return resolveEquipment(loadout).backpack !== null;
}

export function hasBeltEquipped(
  loadout: LoadoutEquipmentView | null | undefined,
): boolean {
  return resolveEquipment(loadout).belt !== null;
}

/** Uma entrada da faixa de equipamento (arma 1/2 ou slot vestível). */
export interface EquipmentStripEntry {
  readonly id: EquipmentStripSlotId;
  readonly kind: 'weapon' | 'wearable';
  /** `ARMA 1` | `ARMA 2` | `ARMADURA` | `CAPACETE` | `CINTO` | `MOCHILA`. */
  readonly label: string;
  readonly item: ItemInstance | null;
  /** Arma do slot ativo (índice destacado na faixa). */
  readonly active: boolean;
  readonly weaponIndex: WeaponSlotIndex | null;
  readonly slot: EquipmentSlotId | null;
}

/**
 * Faixa de equipamento na ordem fixa: ARMA1 · ARMA2 · ARMADURA · CAPACETE ·
 * CINTO · MOCHILA. Puro: não lê estado global nem o GameBus.
 */
export function equipmentStripEntries(
  loadout: LoadoutEquipmentView | null | undefined,
): readonly EquipmentStripEntry[] {
  if (!loadout) {
    return EQUIPMENT_STRIP_ORDER.map((id, position) => ({
      id,
      kind: position < 2 ? 'weapon' : 'wearable',
      label: stripLabel(id),
      item: null,
      active: false,
      weaponIndex: position < 2 ? (position as WeaponSlotIndex) : null,
      slot: position < 2 ? null : (WEARABLE_SLOT_ORDER[position - 2] ?? null),
    }));
  }

  const equipment = resolveEquipment(loadout);
  const entries: EquipmentStripEntry[] = [];

  for (const index of [0, 1] as const) {
    entries.push({
      id: index === 0 ? 'weapon-1' : 'weapon-2',
      kind: 'weapon',
      label: WEAPON_SLOT_LABEL[index],
      item:
        loadout.weapons[index] ??
        (loadout.activeIndex === index ? (loadout.weapon ?? null) : null),
      active: loadout.activeIndex === index,
      weaponIndex: index,
      slot: null,
    });
  }

  for (const slot of WEARABLE_SLOT_ORDER) {
    entries.push({
      id: slot,
      kind: 'wearable',
      label: WEARABLE_SLOT_LABEL[slot],
      item: equipment[slot],
      active: false,
      weaponIndex: null,
      slot,
    });
  }

  return entries;
}

function stripLabel(id: EquipmentStripSlotId): string {
  switch (id) {
    case 'weapon-1':
      return WEAPON_SLOT_LABEL[0];
    case 'weapon-2':
      return WEAPON_SLOT_LABEL[1];
    default:
      return WEARABLE_SLOT_LABEL[id];
  }
}

/** Visão mínima do inventário para resolver a grade do cinto. */
export interface BeltStorageView {
  readonly belt?: BeltUiState | null;
}

/**
 * Grade do cinto equipado, ou `null` quando não há cinto.
 *
 * `state.belt` é o sinal publicado pelo `InventorySystem` (E3); ausente/null
 * mantém o bloco do cinto fora da UI. Grades degeneradas também caem em
 * `null` para não desenhar um bloco vazio sem células.
 */
export function beltStorageGrid(
  state: BeltStorageView | null | undefined,
): InventoryGrid | null {
  const belt = state?.belt ?? null;
  if (!belt) {
    return null;
  }

  const { grid } = belt;
  if (!Number.isFinite(grid.width) || !Number.isFinite(grid.height)) {
    return null;
  }

  return grid.width > 0 && grid.height > 0 ? grid : null;
}

export function hasBeltStorage(state: BeltStorageView | null | undefined): boolean {
  return beltStorageGrid(state) !== null;
}

/* -------------------------------------------------------------------------- */
/* Cofre do Pet (WP1.4)                                                       */
/* -------------------------------------------------------------------------- */

/**
 * P5.3: o cofre do Pet só existe depois que o Mini-Drone é fabricado na
 * Bancada. A checagem é estritamente `=== true`: `false` e `undefined`
 * (snapshots/fixtures antigos, antes do campo aditivo) significam BLOQUEADO.
 *
 * O parâmetro é `unknown` de propósito: o campo `petUnlocked` é aditivo e pode
 * ainda não constar no tipo `InventoryUiState` enquanto a frente de
 * persistência não é integrada; a leitura defensiva mantém a UI compilável nos
 * dois estados.
 */
export function isPetUnlocked(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as { readonly petUnlocked?: unknown }).petUnlocked === true
  );
}

/** Visão mínima necessária para resolver o cofre publicado. */
export interface SafeStorageView {
  readonly safeGrid?: InventoryGrid;
}

/**
 * Grade do cofre do Pet. Publicada pelo `InventorySystem`; ausência em
 * snapshots antigos cai na grade 2×2 VAZIA (o bloco continua visível para o
 * jogador saber que o recurso existe).
 */
export function safeStorageGrid(
  state: SafeStorageView | null | undefined,
): InventoryGrid {
  const grid = state?.safeGrid;
  if (
    grid &&
    Number.isFinite(grid.width) &&
    Number.isFinite(grid.height) &&
    grid.width > 0 &&
    grid.height > 0
  ) {
    return grid;
  }

  return { width: SAFE_GRID.w, height: SAFE_GRID.h, items: [] };
}

/**
 * O cofre aceita a instância? Espelha o backend (`isSafeEligibleDef`): cabe
 * na grade atual (2×2 ou 3×2 após upgrade) sem rotação e nunca é arma.
 * Previews com fixtures usam o próprio lookup.
 */
export function safeAcceptsInstance(
  instance: ItemInstance,
  defs: ItemDefLookup | null | undefined = null,
  grid: { readonly w: number; readonly h: number } = SAFE_GRID,
): boolean {
  return isSafeEligibleDef(resolveItemDef(defs, instance.defId), grid);
}

/**
 * A seção de MODS pertence à arma selecionada (E2): arma equipada ou arma em
 * grade. Nenhum outro item (loot, munição, mod avulso, equipamento) mostra
 * sockets de mod.
 */
export function modsVisibleForDef(def: ItemDef | null | undefined): boolean {
  return def?.category === 'weapon';
}

/** Slot vestível declarado pela definição (null para itens não vestíveis). */
export function equipmentSlotForDef(
  def: ItemDef | null | undefined,
): EquipmentSlotId | null {
  return def?.equipment?.slot ?? null;
}

/**
 * O cinto só aceita itens 1×1 (E3).
 *
 * Espelha o guard puro `canPlaceInBelt` de `shared/inventoryMath` — que usa a
 * tabela canônica — para prévias com lookups alternativos (fixtures de
 * preview/teste). A validação final de célula continua no backend.
 */
export function beltAcceptsInstance(
  instance: ItemInstance,
  defs: ItemDefLookup | null | undefined = null,
): boolean {
  const footprint = itemFootprint(resolveItemDef(defs, instance.defId));
  return footprint.w === 1 && footprint.h === 1;
}

/** Opções de contexto para os destinos de MOVER. */
export interface MoveTargetsOptions {
  /** Cinto equipado (bloco do cinto visível). */
  readonly beltAvailable?: boolean;
  /** Stash acessível (fora da incursão). */
  readonly stashAvailable?: boolean;
}

/**
 * Destinos de MOVER contextuais por origem. A ordem é a dos botões no painel
 * de detalhes: o destino mais natural primeiro.
 */
export function moveTargetsFor(
  container: ContainerId,
  options: MoveTargetsOptions = {},
): readonly ContainerId[] {
  const belt = options.beltAvailable ?? false;
  const stash = options.stashAvailable ?? true;
  const targets: ContainerId[] = [];

  switch (container) {
    case 'backpack':
      if (belt) {
        targets.push('belt');
      }
      if (stash) {
        targets.push('stash');
      }
      break;
    case 'belt':
      targets.push('backpack');
      if (stash) {
        targets.push('stash');
      }
      break;
    case 'stash':
      targets.push('backpack');
      if (belt) {
        targets.push('belt');
      }
      break;
  }

  return targets;
}

/* -------------------------------------------------------------------------- */
/* v0.3.2 — sockets de mod da arma (v0.3.2 hotfix: fluxo do LoadoutPanel)      */
/* -------------------------------------------------------------------------- */

/** Entrada da seção de mods de uma arma selecionada. */
export interface ModSocketInput {
  /** Arma cujos sockets serão desenhados (equipada ou em grade). */
  readonly weapon: ItemInstance | null;
  /**
   * A arma é a ATIVA do loadout? O backend (`cmd:attachMod`/`cmd:detachMod`)
   * só altera a arma ativa, então sockets de outra arma são somente leitura.
   * Default: `true` (o card do topo ativa o slot ao ser clicado).
   */
  readonly weaponIsActive?: boolean;
  /**
   * Mod "em mãos" — o mod selecionado na mochila/cinto/stash. É ele que um
   * socket vazio recebe, restaurando o fluxo "seleciona o mod, clica no slot"
   * do antigo `LoadoutPanel`.
   */
  readonly modInHands?: ItemInstance | null;
  readonly mods?: ModDefLookup | null;
}

/** Um socket de mod com a ação disponível e o motivo quando bloqueada. */
export interface ModSocketView {
  readonly slot: EquipSlot;
  readonly label: string;
  readonly short: string;
  /** Mod acoplado neste socket, quando houver. */
  readonly mod: ItemInstance | null;
  /**
   * A arma suporta este slot (`allowedModSlots`). `false` ⇒ nunca acopla;
   * um mod legado ainda pode ser removido (`action: 'detach'`).
   */
  readonly supported: boolean;
  /** O mod em mãos encaixa neste socket? */
  readonly compatible: boolean;
  /** Ação oferecida: desacoplar, acoplar ou `N/A` (slot não suportado). */
  readonly action: 'attach' | 'detach' | 'N/A';
  readonly enabled: boolean;
  /** Motivo/instrução curta (vazio quando habilitada). */
  readonly reason: string;
}

/**
 * Modelo puro da seção de MODS da arma selecionada.
 *
 * Regras (espelham o backend): socket ocupado ⇒ DESACOPLAR; socket vazio ⇒
 * ACOPLAR o mod em mãos, se ele encaixar; só a arma ATIVA é alterável, porque
 * `cmd:attachMod`/`cmd:detachMod` não recebem alvo.
 */
export function modSocketViews(
  input: ModSocketInput,
): readonly ModSocketView[] {
  const { weapon } = input;
  const weaponIsActive = input.weaponIsActive ?? true;
  const mods = input.mods ?? MOD_DEFS;
  const modInHands = input.modInHands ?? null;
  const heldSlot = modInHands ? modSlotForDef(modInHands.defId, mods) : null;
  const allowed = allowedModSlotsForWeapon(weapon);

  return EQUIP_SLOT_ORDER.map((slot) => {
    const label = EQUIP_SLOT_LABEL[slot];
    const short = EQUIP_SLOT_SHORT[slot];
    const mod = weapon?.mods?.[slot] ?? null;
    const supported = weapon !== null && allowed.includes(slot);

    // Sem arma: mantém o texto/reason históricos (a UI desabilita tudo).
    if (!weapon) {
      return {
        slot,
        label,
        short,
        mod: null,
        supported: false,
        compatible: heldSlot === slot,
        action: 'attach' as const,
        enabled: false,
        reason: 'SEM ARMA',
      };
    }

    /**
     * Slot fora de `allowedModSlots` (ex.: coronha da pistola, carregador da
     * escopeta, underbarrel do sniper). Um mod LEGADO acoplado continua
     * removível; acoplar outro nunca é oferecido.
     */
    if (!supported) {
      if (mod) {
        return {
          slot,
          label,
          short,
          mod,
          supported: false,
          compatible: false,
          action: 'detach' as const,
          enabled: weaponIsActive,
          reason: !weaponIsActive
            ? 'SÓ A ARMA ATIVA DESACOPLA'
            : `REMOVER ${label} · SLOT NÃO SUPORTADO`,
        };
      }

      return {
        slot,
        label,
        short,
        mod: null,
        supported: false,
        compatible: false,
        action: 'N/A' as const,
        enabled: false,
        reason: 'SLOT NÃO SUPORTADO POR ESTA ARMA',
      };
    }

    if (mod) {
      const enabled = Boolean(weaponIsActive);
      return {
        slot,
        label,
        short,
        mod,
        supported: true,
        compatible: false,
        action: 'detach' as const,
        enabled,
        reason: !weaponIsActive ? 'SÓ A ARMA ATIVA DESACOPLA' : `REMOVER ${label}`,
      };
    }

    const compatible = heldSlot === slot;
    const enabled = Boolean(weaponIsActive && compatible);

    return {
      slot,
      label,
      short,
      mod: null,
      supported: true,
      compatible,
      action: 'attach' as const,
      enabled,
      reason: !weaponIsActive
        ? 'SÓ A ARMA ATIVA RECEBE MODS'
        : !modInHands
          ? 'SELECIONE UM MOD NA MOCHILA'
          : !compatible
            ? 'INCOMPATÍVEL COM O MOD EM MÃOS'
            : `ACOPLAR ${label}`,
    };
  });
}

