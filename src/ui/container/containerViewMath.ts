/**
 * Matemática pura da UI de saque (v0.3.2, E6): caixa ⟷ mochila.
 *
 * Converte a intenção do arraste em um plano de queda previsível para a prévia
 * e para o comando `cmd:moveContainerItem`. Nada aqui conhece React, Phaser ou
 * o Event Bus: as funções recebem os snapshots publicados e devolvem dados.
 *
 * ## Relação com o backend (`containerMath.moveOrSwapBetweenGrids`)
 *
 * - A célula devolvida em `ContainerDropPlan.cell` é o **canto superior
 *   esquerdo** do item no destino (o mesmo `x`/`y` que o backend espera), não a
 *   célula sob o ponteiro.
 * - `kind: 'swap'` quando a célula alvo está ocupada e o ocupante cabe na
 *   posição deixada pela origem; o backend efetiva a troca atômica.
 * - `kind: 'invalid'` é só prévia/feedback local: o overlay não emite o
 *   comando nesse caso. O backend continua sendo a autoridade final e publica
 *   o toast quando algo falhar.
 * - `kind: 'auto'` (sem célula) vira comando **sem** `x`/`y`: o backend usa
 *   `autoPlace`. `reason` pode vir preenchido apenas como aviso de prévia.
 *
 * O limite de peso acompanha o backend (P5.5): capacidade nominal aditiva do
 * operador (base 14 kg + cinto + mochila + bônus de talento) ×
 * `MAX_WEIGHT_RATIO`, menos o peso do equipamento vestido (armas/mods,
 * armadura, capacete, cinto e mochila) e o da grade do cinto. O limite incide
 * só quando o destino é a mochila; o item que sai da mochila em um swap
 * desconta do peso projetado.
 * O peso usado é o da grade da mochila (não o `weight.kg` publicado, que
 * também pode incluir cinto/equipamento) mais o do cinto e o equipado.
 */
import type { GameEventMap } from '../../shared/events';
import {
  computeCarryCapacityKg,
  MAX_WEIGHT_RATIO,
  NO_BACKPACK_CARRY_CAPACITY_KG,
} from '../../shared/items';
import type { GridSize, InventoryGrid } from '../../shared/items';
import { equippedWeightKg } from '../../shared/inventoryMath';
import { skillModifiers } from '../../shared/skills';
import type { InventoryUiState, WeightBand } from '../../shared/state';
import {
  findFreePlacement,
  findGridItem,
  gridWeightKg,
  instanceWeightKg,
  itemFootprint,
  probeDrop,
  resolveEquipment,
  resolveItemDef,
  stackMergeRoomFor,
  type Cell,
  type ItemDefLookup,
} from '../inventory/inventoryViewMath';

/** Direção da transferência emitida em `cmd:moveContainerItem`. */
export type ContainerDirection = 'toBackpack' | 'toContainer';

/** Grade do overlay de saque. O cinto não participa deste fluxo. */
export type ContainerZone = 'container' | 'backpack';

/** `data-drop-grid` da grade da caixa. */
export const CONTAINER_DROP_GRID_ID = 'container';
/** `data-drop-grid` da grade da mochila. */
export const BACKPACK_DROP_GRID_ID = 'backpack';

/**
 * Limite de transferência de fallback sem cinto/mochila (base 14 kg × 1,2 =
 * 16,8 kg). O overlay real calcula o limite aditivo (base + cinto + mochila +
 * talento) via `containerInventoryWeightLimits`.
 */
export const CONTAINER_TRANSFER_MAX_WEIGHT_KG =
  NO_BACKPACK_CARRY_CAPACITY_KG * MAX_WEIGHT_RATIO;

export interface ContainerWeightLimits {
  /** Teto absoluto total (nominal da mochila + talento, × 1,2). */
  readonly maxCarryLimitKg: number;
  /** Peso das armas/mods, armadura, capacete, cinto e mochila equipados. */
  readonly equippedWeightKg: number;
  /** Peso do conteúdo da grade do cinto equipado (0 sem cinto). */
  readonly beltWeightKg: number;
}

/**
 * Limites de peso do inventário publicados para o overlay de saque,
 * espelhando `InventorySystem.getMaxCarryLimitKg` + `carriedWeight` (P5.5):
 * base + cinto + mochila + talento.
 */
export function containerInventoryWeightLimits(
  inventory: InventoryUiState | null | undefined,
  defs: ItemDefLookup | null | undefined,
): ContainerWeightLimits {
  const equipment = resolveEquipment(inventory?.loadout);
  const weapons =
    inventory?.loadout?.weapons ??
    [inventory?.loadout?.weapon ?? null, null] as const;
  const skillBonus = skillModifiers(
    inventory?.progression?.allocated,
  ).maxCarryWeightBonusKg;
  const nominalKg = computeCarryCapacityKg(equipment, skillBonus);
  const maxCarryLimitKg = nominalKg * MAX_WEIGHT_RATIO;
  const equippedKg = equippedWeightKg(
    {
      weapons,
      armor: equipment.armor,
      helmet: equipment.helmet,
      belt: equipment.belt,
      backpack: equipment.backpack,
    },
    defs ?? undefined,
  );
  const beltKg = inventory?.belt
    ? gridWeightKg(inventory.belt.grid, defs)
    : 0;
  return {
    maxCarryLimitKg,
    equippedWeightKg: equippedKg,
    beltWeightKg: beltKg,
  };
}

/**
 * Capacidade efetiva da grade da mochila descontando o peso do cinto
 * (conteúdo) e do equipamento vestido — a mesma fórmula do backend:
 * `max(0, teto − pesoDoCinto − pesoEquipado)`.
 *
 * Sem cinto/equipamento (`0`/ausente) o resultado é o teto. Valores
 * inválidos/NaN são tratados como ausentes; acima do teto zera a capacidade.
 */
export function containerEffectiveMaxWeightKg(
  maxWeightKg: number = CONTAINER_TRANSFER_MAX_WEIGHT_KG,
  beltWeightKg = 0,
  equippedWeightKgValue = 0,
): number {
  const max =
    Number.isFinite(maxWeightKg) && maxWeightKg > 0 ? maxWeightKg : 0;
  const belt =
    Number.isFinite(beltWeightKg) && beltWeightKg > 0 ? beltWeightKg : 0;
  const equipped =
    Number.isFinite(equippedWeightKgValue) && equippedWeightKgValue > 0
      ? equippedWeightKgValue
      : 0;
  return Math.max(0, max - belt - equipped);
}

/** Motivos estáveis, iguais aos de `containerMath.moveOrSwapBetweenGrids`. */
export type ContainerDropReason =
  | 'item-ausente'
  | 'sem-espaco'
  | 'destino-ocupado'
  | 'peso-excedido';

/**
 * Resultado da prévia. `auto` = sem célula (o backend encaixa onde couber);
 * os demais espelham `DropKind` para reutilizar o visual da grade. `merge`
 * indica empilhamento numa pilha do mesmo defId (WP0.2).
 */
export type ContainerDropKind = 'move' | 'swap' | 'merge' | 'invalid' | 'auto';

export interface ContainerDropPlan {
  readonly kind: ContainerDropKind;
  /** Canto superior esquerdo no destino; `null` em `auto` e `invalid` sem alvo. */
  readonly cell: Cell | null;
  /** Instância sob o alvo quando a queda é (ou seria) troca/empilhamento. */
  readonly targetInstanceId: string | null;
  /** Preenchido quando `kind === 'invalid'` (e como aviso em `auto`). */
  readonly reason: ContainerDropReason | null;
  /** Unidades previstas de MERGE (prévia; o backend revalida). */
  readonly mergeQuantity?: number;
}

export interface ContainerDropInput {
  readonly direction: ContainerDirection;
  readonly instanceId: string;
  /** Grade da caixa (snapshot de `container:state`). */
  readonly container: InventoryGrid;
  /** Grade da mochila (snapshot de `inventory:state.backpack`). */
  readonly backpack: InventoryGrid;
  /**
   * Célula sob o ponteiro na grade de destino. `null` quando o ponteiro não
   * está sobre ela — nesse caso a queda é `auto`.
   */
  readonly pointerCell: Cell | null;
  /** Células entre o canto do item e o ponto agarrado no começo do arraste. */
  readonly grabOffset: Cell;
  /** Peso atual da grade da mochila (não use o total que inclui o cinto). */
  readonly backpackWeightKg: number;
  /**
   * Peso da grade do cinto equipado. O backend valida mochila + cinto +
   * equipamento vestido contra o teto, então o cinto reduz o espaço de peso
   * da mochila. Ausente ou `0` = sem cinto.
   */
  readonly beltWeightKg?: number;
  /**
   * Peso do equipamento vestido (armas/mods, armadura, capacete, cinto e
   * mochila). Ausente ou `0` = sem equipamento (fixtures antigos).
   */
  readonly equippedWeightKg?: number;
  /** Limite absoluto total do operador (default: base 14 × 1,2 = 16,8 kg). */
  readonly backpackMaxWeightKg?: number;
  readonly defs: ItemDefLookup | null | undefined;
}

/** Rótulo curto de cada grade. */
export const CONTAINER_ZONE_LABEL: Record<ContainerZone, string> = {
  container: 'CAIXA',
  backpack: 'MOCHILA',
};

/** Ação do mini-painel por direção (origem → destino). */
export const CONTAINER_MOVE_LABEL: Record<ContainerDirection, string> = {
  toBackpack: 'MOVER PARA MOCHILA',
  toContainer: 'MOVER PARA CAIXA',
};

/** Mensagens de falha da prévia; espelham o texto dos toasts do backend. */
export const CONTAINER_DROP_REASON_MESSAGE: Record<ContainerDropReason, string> = {
  'item-ausente': 'O item não está mais nessa grade.',
  'sem-espaco': 'Não há espaço para o item no destino.',
  'destino-ocupado': 'Destino ocupado: o item não cabe na troca.',
  'peso-excedido': 'Peso máximo da mochila excedido.',
};

const WEIGHT_EPSILON_KG = 1e-9;

/** Lê `data-drop-grid`; qualquer outro valor é ignorado. */
export function parseDropGridId(
  value: string | null | undefined,
): ContainerZone | null {
  if (value === CONTAINER_DROP_GRID_ID) {
    return 'container';
  }
  if (value === BACKPACK_DROP_GRID_ID) {
    return 'backpack';
  }
  return null;
}

/** Arrastar a partir desta grade vai para a outra. */
export function containerDirectionFor(zone: ContainerZone): ContainerDirection {
  return zone === 'container' ? 'toBackpack' : 'toContainer';
}

/** Grade de onde o item sai. */
export function sourceZoneFor(direction: ContainerDirection): ContainerZone {
  return direction === 'toBackpack' ? 'container' : 'backpack';
}

/** Grade para onde o item vai. */
export function targetZoneFor(direction: ContainerDirection): ContainerZone {
  return direction === 'toBackpack' ? 'backpack' : 'container';
}

/** Texto do botão do mini-painel para a direção. */
export function containerMoveLabel(direction: ContainerDirection): string {
  return CONTAINER_MOVE_LABEL[direction];
}

/**
 * Texto de falha, com fallback para motivos desconhecidos. Quando o teto
 * efetivo é informado, o motivo de peso mostra o valor real (como o toast do
 * backend) em vez de um 48 kg legado fixo.
 */
export function dropRejectionMessage(
  reason: ContainerDropReason | null,
  maxWeightKg?: number,
): string {
  if (reason === 'peso-excedido' && maxWeightKg !== undefined && Number.isFinite(maxWeightKg)) {
    return `Peso máximo da mochila excedido (${maxWeightKg} kg).`;
  }
  return reason
    ? CONTAINER_DROP_REASON_MESSAGE[reason]
    : 'Não foi possível mover o item.';
}

function invalid(
  reason: ContainerDropReason,
  cell: Cell | null = null,
  targetInstanceId: string | null = null,
): ContainerDropPlan {
  return { kind: 'invalid', cell, targetInstanceId, reason };
}

function exceedsLimit(projectedKg: number, maxKg: number): boolean {
  return projectedKg > maxKg + WEIGHT_EPSILON_KG;
}

/** Peso de uma instância numa grade, se ela existir; senão 0. */
function weightInGrid(
  grid: InventoryGrid,
  instanceId: string,
  defs: ItemDefLookup | null | undefined,
): number {
  const entry = findGridItem(grid, instanceId);
  return entry ? instanceWeightKg(entry.instance, defs) : 0;
}

/** Peso de UMA unidade da instância (mods incluídos). */
function unitWeightKg(
  instance: InventoryGrid['items'][number]['instance'],
  defs: ItemDefLookup | null | undefined,
): number {
  return instanceWeightKg(
    { instanceId: instance.instanceId, defId: instance.defId, quantity: 1 },
    defs,
  );
}

/** Soma do espaço de pilha que a grade oferece para a instância. */
function totalMergeRoom(
  grid: InventoryGrid,
  instance: InventoryGrid['items'][number]['instance'],
  defs: ItemDefLookup | null | undefined,
): number {
  let room = 0;
  for (const entry of grid.items) {
    room += stackMergeRoomFor(instance, entry.instance, defs);
  }
  return room;
}

/** Unidades que o destino ainda aceita pelo peso (piso); infinito sem limite. */
function weightCapacity(
  maxWeightKg: number,
  currentWeightKg: number,
  instance: InventoryGrid['items'][number]['instance'],
  defs: ItemDefLookup | null | undefined,
): number {
  const unit = unitWeightKg(instance, defs);
  if (unit <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  return Math.max(
    0,
    Math.floor((maxWeightKg - currentWeightKg + WEIGHT_EPSILON_KG) / unit),
  );
}

/**
 * Resolve a queda de um arraste entre as duas grades.
 *
 * - Célula válida e livre → `move` com o canto superior esquerdo calculado
 *   (com clamp, o mesmo comportamento que o `InventoryGrid` desenha).
 * - Célula ocupada → `merge` se for uma pilha do mesmo defId com espaço;
 *   senão `swap` se os dois itens couberem um no lugar do outro; senão
 *   `invalid` com motivo `destino-ocupado`.
 * - Célula inválida por limite/footprint → `invalid` com `sem-espaco`.
 * - Mochila (+ cinto equipado) acima do limite de peso → `invalid` com
 *   `peso-excedido` (no swap, descontando o item que sai da mochila).
 * - Sem célula (ponteiro fora do destino) → `auto` sem coordenadas; `reason`
 *   só antecipa uma falha provável para a prévia.
 */
export function resolveContainerDrop(input: ContainerDropInput): ContainerDropPlan {
  const direction = input.direction;
  const targetIsBackpack = direction === 'toBackpack';
  const sourceGrid = targetIsBackpack ? input.container : input.backpack;
  const targetGrid = targetIsBackpack ? input.backpack : input.container;
  const sourceItem = findGridItem(sourceGrid, input.instanceId);

  if (!sourceItem) {
    return invalid('item-ausente');
  }

  const footprint = itemFootprint(
    resolveItemDef(input.defs, sourceItem.instance.defId),
  );
  const itemWeight = instanceWeightKg(sourceItem.instance, input.defs);
  const baseWeight =
    Number.isFinite(input.backpackWeightKg) && input.backpackWeightKg > 0
      ? input.backpackWeightKg
      : 0;
  // O backend valida mochila + cinto contra o teto: o cinto consome capacidade
  // da mochila. Espelhar aqui evita prévia otimista e recusa divergente.
  const maxWeight = containerEffectiveMaxWeightKg(
    input.backpackMaxWeightKg ?? CONTAINER_TRANSFER_MAX_WEIGHT_KG,
    input.beltWeightKg,
    input.equippedWeightKg,
  );

  // Sem célula: o backend decide a posição. O peso e a falta de espaço são as
  // únicas falhas previsíveis — completar uma pilha parcial também conta como
  // destino possível (WP0.2).
  if (!input.pointerCell) {
    const mergeRoom = totalMergeRoom(targetGrid, sourceItem.instance, input.defs);

    if (targetIsBackpack && exceedsLimit(baseWeight + itemWeight, maxWeight)) {
      const capacity = weightCapacity(
        maxWeight,
        baseWeight,
        sourceItem.instance,
        input.defs,
      );
      if (mergeRoom <= 0 || capacity <= 0) {
        return { kind: 'auto', cell: null, targetInstanceId: null, reason: 'peso-excedido' };
      }

      return { kind: 'auto', cell: null, targetInstanceId: null, reason: null };
    }

    if (!findFreePlacement(targetGrid, footprint, input.defs) && mergeRoom <= 0) {
      return { kind: 'auto', cell: null, targetInstanceId: null, reason: 'sem-espaco' };
    }

    return { kind: 'auto', cell: null, targetInstanceId: null, reason: null };
  }

  const probe = probeDrop({
    sourceGrid,
    targetGrid,
    defs: input.defs,
    instance: sourceItem.instance,
    pointerCell: input.pointerCell,
    grabOffset: input.grabOffset,
  });

  if (probe.kind === 'invalid') {
    return invalid(
      probe.targetInstanceId ? 'destino-ocupado' : 'sem-espaco',
      probe.cell,
      probe.targetInstanceId,
    );
  }

  // MERGE: o alvo é uma pilha do mesmo defId com espaço; o peso limita quantas
  // unidades entram, mas um merge parcial continua válido.
  if (probe.kind === 'merge') {
    if (targetIsBackpack) {
      const capacity = weightCapacity(
        maxWeight,
        baseWeight,
        sourceItem.instance,
        input.defs,
      );
      if (capacity <= 0) {
        return invalid('peso-excedido', probe.cell, probe.targetInstanceId);
      }

      return {
        kind: 'merge',
        cell: probe.cell,
        targetInstanceId: probe.targetInstanceId,
        reason: null,
        mergeQuantity: Math.min(probe.mergeQuantity ?? 0, capacity),
      };
    }

    return {
      kind: 'merge',
      cell: probe.cell,
      targetInstanceId: probe.targetInstanceId,
      reason: null,
      mergeQuantity: probe.mergeQuantity ?? 0,
    };
  }

  if (targetIsBackpack) {
    const leavingWeight = probe.targetInstanceId
      ? weightInGrid(targetGrid, probe.targetInstanceId, input.defs)
      : 0;

    if (exceedsLimit(baseWeight + itemWeight - leavingWeight, maxWeight)) {
      return invalid('peso-excedido', probe.cell, probe.targetInstanceId);
    }
  }

  return {
    kind: probe.kind,
    cell: probe.cell,
    targetInstanceId: probe.targetInstanceId,
    reason: null,
  };
}

/**
 * WP4.6: plano do `Ctrl/Cmd + Clique` (fast-move). Sem coordenadas, o backend
 * consolida pilhas do mesmo `defId` primeiro e só depois usa `autoPlace` para
 * o restante — exatamente o contrato de `moveOrSwapBetweenGrids`. `reason`
 * sinaliza destino cheio/peso excedido para o toast/rejeição local.
 */
export function planFastContainerMove(
  input: Omit<ContainerDropInput, 'pointerCell' | 'grabOffset'>,
): ContainerDropPlan {
  return resolveContainerDrop({ ...input, pointerCell: null, grabOffset: { x: 0, y: 0 } });
}

/**
 * Payload final do comando. `auto` (e `invalid` sem célula) sai **sem** `x`/`y`
 * para o backend usar `autoPlace`; `move`/`swap` levam as coordenadas do canto.
 */
export function containerMoveCommand(
  direction: ContainerDirection,
  instanceId: string,
  plan: ContainerDropPlan,
): GameEventMap['cmd:moveContainerItem'] {
  const payload: GameEventMap['cmd:moveContainerItem'] = { direction, instanceId };

  if (plan.kind !== 'auto' && plan.cell) {
    payload.x = plan.cell.x;
    payload.y = plan.cell.y;
  }

  return payload;
}

/** Prévia da grade: converte o plano em `CellPreview`; `null` quando não há. */
export function dropPreviewFor(
  plan: ContainerDropPlan | null,
  footprint: GridSize,
): { cell: Cell; footprint: GridSize; kind: 'move' | 'swap' | 'merge' | 'invalid' } | null {
  if (!plan || plan.kind === 'auto' || !plan.cell) {
    return null;
  }

  return { cell: plan.cell, footprint, kind: plan.kind };
}

/** Leitura compacta do peso: `12.4 / 40 KG`. */
export function formatWeightThin(kg: number, maxKg: number): string {
  const current = Number.isFinite(kg) && kg > 0 ? kg : 0;
  const max = Number.isFinite(maxKg) && maxKg > 0 ? maxKg : 0;
  return `${current.toFixed(1)} / ${max.toFixed(0)} KG`;
}

export interface ThinWeightView {
  /** Ex.: `12.4 / 40 KG`; `—` sem estado publicado. */
  readonly label: string;
  /** 0..100 sobre o limite absoluto (1,2 × capacidade). */
  readonly percent: number;
  readonly band: WeightBand;
  /** Ratio publicado, sanitizado (≥ 0). */
  readonly ratio: number;
}

const EMPTY_THIN_WEIGHT: ThinWeightView = {
  label: '—',
  percent: 0,
  band: 'light',
  ratio: 0,
};

/** Barra fina do rodapé a partir de `inventory:state.weight`. */
export function thinWeightView(
  weight: InventoryUiState['weight'] | null | undefined,
): ThinWeightView {
  if (!weight) {
    return EMPTY_THIN_WEIGHT;
  }

  const ratio =
    Number.isFinite(weight.ratio) && weight.ratio > 0 ? weight.ratio : 0;
  const percent = Math.min(
    100,
    Math.max(0, (ratio / MAX_WEIGHT_RATIO) * 100),
  );

  return {
    label: formatWeightThin(weight.kg, weight.maxKg),
    percent,
    band: weight.band,
    ratio,
  };
}
