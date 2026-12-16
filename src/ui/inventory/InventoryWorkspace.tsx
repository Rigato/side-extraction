import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { formatDisassemblyYield } from '../../shared/crafting';
import {
  baseDisassemblyYield,
  fieldDisassemblyAvailability,
} from '../../shared/disassemblyMath';
import {
  REPAIR_SCRAP_ITEM_ID,
  getRepairCosts,
  type RepairPayment,
} from '../../shared/durability';
import {
  ITEM_DEFS,
  type ContainerId,
  type EquipmentSlotId,
  type EquipSlot,
  type GridItem,
  type GridSize,
  type InventoryGrid as InventoryGridState,
  type ItemCategory,
  type ItemDef,
  type ItemInstance,
} from '../../shared/items';
import { canPlaceInBelt, stackMergeRoom } from '../../shared/inventoryMath';
import { planQuickStack } from '../../shared/quickStack';
import { baseRepairCraftCostMultiplier } from '../../shared/baseExpansion';
import { skillModifiers } from '../../shared/skills';
import type {
  InventoryUiState,
  WeaponSlotIndex,
} from '../../shared/state';
import { emitUiClick, emitUiSfx } from '../audio/uiSfx';
import { inventoryCommands } from '../hooks/useInventory';
import { EquipmentStrip } from '../equipment/EquipmentStrip';
import { OperatorPreview } from '../equipment/OperatorPreview';
import { DragGhost } from './DragGhost';
import { InventoryGrid, type CellPreview } from './InventoryGrid';
import { ItemDetails, type RepairActionView } from './ItemDetails';
import { OperatorVitals, type OperatorVitalsData } from './OperatorVitals';
import { PET_SAFE_LOCKED_REASON, PetSafePanel } from './PetSafePanel';
import { StoragePanel } from './StoragePanel';
import { ThinWeightBar } from './ThinWeightBar';
import {
  activeLoadoutWeapon,
  beltAcceptsInstance,
  beltStorageGrid,
  canPlaceInstance,
  clampItemCell,
  containerLabel,
  EQUIP_SLOT_LABEL,
  findEquippedSlotIndex,
  findFreePlacement,
  findGridItem,
  formatWeightKg,
  hasBackpackEquipped,
  instanceWeightKg,
  isPetUnlocked,
  isSameCell,
  itemFootprint,
  modSlotForDef,
  moveTargetsFor,
  pixelOffsetToCell,
  planSwapMoves,
  pointerToCell,
  probeDrop,
  resolveEquipment,
  resolveItemDef,
  safeAcceptsInstance,
  safeStorageGrid,
  weaponAllowsSlot,
  type Cell,
  type DropProbeResult,
  type ItemDefLookup,
} from './inventoryViewMath';
import { usePointerDrag, type DragSession } from './usePointerDrag';
import { useResponsiveCellSize } from './useResponsiveCellSize';

export interface InventoryWorkspaceProps {
  state: InventoryUiState;
  /** Lookup opcional para preview com fixtures; padrão `ITEM_DEFS`. */
  defs?: ItemDefLookup;
  cellSize?: number;
  /**
   * Coluna extra da stash. Padrão: `state.stashAvailable`. Abrigo e sala de
   * teste mostram; a incursão esconde o bloco inteiro (sem vazio morto).
   */
  stashAvailable?: boolean;
  /**
   * Vitais do operador em incursão (HP/ESTAMINA do `state:snapshot`). `null`
   * (padrão) esconde o bloco — é o caso do Abrigo e dos testes que renderizam
   * o Workspace diretamente sem snapshot de gameplay.
   */
  vitals?: OperatorVitalsData | null;
  /**
   * USAR no painel de detalhes. A incursão e a sala de teste usam; o abrigo
   * desliga porque a próxima run recria o operador com HP cheio.
   */
  allowUse?: boolean;
  /**
   * Habilita DESMONTAR no painel de detalhes. No Abrigo (`disassemblyMode=
   * 'base'`) vale para Mochila E Stash; em campo vale só para a Mochila e
   * exige Multitool com carga.
   */
  allowDisassemble?: boolean;
  /**
   * WP4.6: habilita o fast-move de Ctrl/Cmd+Clique entre Stash ↔ Mochila
   * (e Cinto → Stash). Só o Abrigo liga; o TAB em raid permanece inerte.
   */
  allowFastMove?: boolean;
  /** WP4.7: modo da desmontagem. Padrão `field` (TAB em incursão). */
  disassemblyMode?: 'field' | 'base';
  /**
   * WP2.1: habilita REPARAR no painel de detalhes. Só o Abrigo liga — o
   * backend também exige fora de raid e stash destravada.
   */
  allowRepair?: boolean;
  className?: string;
}

/** Referência estável da seleção; o item é re-resolvido a cada snapshot. */
type SelectionRef =
  | { readonly kind: 'container'; readonly instanceId: string }
  | { readonly kind: 'safe'; readonly instanceId: string }
  | { readonly kind: 'weapon'; readonly index: WeaponSlotIndex }
  | { readonly kind: 'equipment'; readonly slot: EquipmentSlotId };

interface InventoryDragMeta {
  readonly instanceId: string;
  readonly source: ContainerId;
  readonly defId: string;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly footprint: GridSize;
  readonly weightLabel: string;
}

interface DropTarget {
  readonly container: ContainerId;
  readonly probe: DropProbeResult;
}

interface Rejection {
  readonly id: number;
  readonly message: string;
}

type ResolvedSelection =
  | {
      readonly kind: 'container';
      readonly item: ItemInstance;
      readonly def: ItemDef | null;
      readonly container: ContainerId;
      readonly weaponIndex: null;
      readonly slot: null;
    }
  | {
      readonly kind: 'safe';
      readonly item: ItemInstance;
      readonly def: ItemDef | null;
      readonly container: null;
      readonly weaponIndex: null;
      readonly slot: null;
    }
  | {
      readonly kind: 'weapon';
      readonly item: ItemInstance | null;
      readonly def: ItemDef | null;
      readonly container: null;
      readonly weaponIndex: WeaponSlotIndex;
      readonly slot: null;
    }
  | {
      readonly kind: 'equipment';
      readonly item: ItemInstance | null;
      readonly def: ItemDef | null;
      readonly container: null;
      readonly weaponIndex: null;
      readonly slot: EquipmentSlotId;
    };

const EMPTY_COPY: Record<EquipmentSlotId, string> = {
  armor: 'SEM ARMADURA EQUIPADA',
  helmet: 'SEM CAPACETE EQUIPADO',
  belt: 'SEM CINTO EQUIPADO',
  backpack: 'SEM MOCHILA EQUIPADA',
};

const EMPTY_HINT: Record<EquipmentSlotId, string> = {
  armor: 'Selecione um colete na mochila e clique em EQUIPAR.',
  helmet: 'Selecione um capacete ou máscara na mochila e clique em EQUIPAR.',
  belt: 'Equipe um cinto para ganhar slots 1×1 de armazenamento vestível.',
  backpack: 'Sem mochila não há grade de carga: equipe uma para carregar itens.',
};

function countGridDefQuantity(
  grid: InventoryGridState,
  defId: string,
): number {
  return grid.items.reduce(
    (total, entry) =>
      entry.instance.defId === defId ? total + entry.instance.quantity : total,
    0,
  );
}

function gridFor(
  state: InventoryUiState,
  container: ContainerId,
  beltGrid: InventoryGridState | null,
): InventoryGridState | null {
  switch (container) {
    case 'stash':
      return state.stash;
    case 'backpack':
      return state.backpack;
    case 'belt':
      return beltGrid;
  }
}

/**
 * Corpo compartilhado do inventário (Layout B refinado, E2).
 *
 * Usado pelo `InventoryOverlay` (TAB) e pelo `BaseOverlay` (abrigo): faixa de
 * equipamento no topo, blocos de armazenamento (mochila e cinto) com
 * indicador de seção, stash opcional à esquerda e detalhes fixos à direita.
 *
 * O componente é somente apresentação: toda mutação sai como `cmd:*` no
 * GameBus e só aparece quando o Phaser publica um `inventory:state`. O arraste
 * usa Pointer Events nativos e a matemática pura de `inventoryViewMath`; o
 * cinto aplica o guard 1×1 (`beltAcceptsInstance` na prévia e `canPlaceInBelt`
 * no caminho de clique).
 */
export function InventoryWorkspace({
  state,
  defs: defsOverride,
  cellSize,
  stashAvailable: stashAvailableOverride,
  vitals = null,
  allowUse = true,
  allowDisassemble = true,
  allowFastMove = false,
  disassemblyMode = 'field',
  allowRepair = false,
  className,
}: InventoryWorkspaceProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const autoCellSize = useResponsiveCellSize();
  const size =
    cellSize !== undefined && Number.isFinite(cellSize) && cellSize > 0
      ? cellSize
      : autoCellSize;
  // `stashAvailableOverride` vence; o snapshot legado sem o campo cai em `true`
  // (mesmo default do `InventorySystem` antes da v0.3.1).
  const stashAvailable = stashAvailableOverride ?? state.stashAvailable ?? true;
  const beltGrid = beltStorageGrid(state);
  const beltAvailable = beltGrid !== null;
  const safeGrid = safeStorageGrid(state);
  /** P5.3: ausência/false = bloqueado (estrito; saves novos começam travados). */
  const petUnlocked = isPetUnlocked(state);
  const backpackEquipped = hasBackpackEquipped(state.loadout);
  const equipment = resolveEquipment(state.loadout);
  const activeWeapon = activeLoadoutWeapon(state.loadout);
  const activeWeaponSlot = state.loadout.activeIndex;

  const [selection, setSelection] = useState<SelectionRef | null>(null);
  /**
   * Seleção inicial útil: abre com a arma ativa na bancada em vez de um painel
   * vazio. Clique do jogador continua vencendo; se a seleção for limpa (ex.:
   * stash travada), volta para a arma ativa quando ela existe.
   */
  useEffect(() => {
    if (selection !== null || !activeWeapon) {
      return;
    }
    setSelection({ kind: 'weapon', index: activeWeaponSlot });
  }, [activeWeapon, activeWeaponSlot, selection]);
  /**
   * Mod "em mãos": último mod selecionado na mochila/cinto/stash. É o alvo dos
   * sockets de mod da arma ativa — restaura o fluxo do antigo `LoadoutPanel`
   * (seleciona o mod, clica no socket). Some sozinho quando o mod sai das
   * grades (acoplado/descartado).
   */
  const [heldModId, setHeldModId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const rejectionId = useRef(0);
  /** Suprime o clique de seleção que segue um fast-move (mesmo gesto). */
  const fastMoveAtRef = useRef(0);

  const reject = (message: string) => {
    rejectionId.current += 1;
    setRejection({ id: rejectionId.current, message });
    emitUiSfx('ui_denied', 0.5);
  };

  useEffect(() => {
    if (!rejection) {
      return;
    }

    const timer = window.setTimeout(() => setRejection(null), 2800);
    return () => window.clearTimeout(timer);
  }, [rejection]);

  // Travar a stash (início da raid) limpa uma seleção que só existia nela.
  useEffect(() => {
    if (stashAvailable) {
      return;
    }

    setSelection((current) => {
      if (current?.kind !== 'container') {
        return current;
      }

      const inBackpack = findGridItem(state.backpack, current.instanceId) !== null;
      const inBelt = beltGrid
        ? findGridItem(beltGrid, current.instanceId) !== null
        : false;
      return inBackpack || inBelt ? current : null;
    });
  }, [stashAvailable, state.backpack, beltGrid]);

  // Travar o cofre do Pet (Mini-Drone ainda não fabricado) limpa uma seleção
  // que só existia nele e impede que ela reapareça em snapshots posteriores.
  useEffect(() => {
    if (petUnlocked) {
      return;
    }
    setSelection((current) => (current?.kind === 'safe' ? null : current));
  }, [petUnlocked]);

  /** Grade sob o ponteiro (via `elementFromPoint`, imune ao pointer capture). */
  const findGridAtPoint = (
    clientX: number,
    clientY: number,
  ): { container: ContainerId; cell: Cell } | null => {
    const element = document.elementFromPoint(clientX, clientY);
    const gridElement =
      element instanceof Element
        ? element.closest<HTMLElement>('[data-drop-grid]')
        : null;
    const container = gridElement?.dataset.dropGrid;

    if (
      !gridElement ||
      (container !== 'stash' && container !== 'backpack' && container !== 'belt')
    ) {
      return null;
    }

    const grid = gridFor(state, container, beltGrid);
    if (!grid) {
      return null;
    }

    const rect = gridElement.getBoundingClientRect();
    const cell = pointerToCell(
      clientX - rect.left,
      clientY - rect.top,
      grid,
      size,
    );

    return cell ? { container, cell } : null;
  };

  const handleDrop = (session: DragSession<InventoryDragMeta>) => {
    setDropTarget(null);

    const target = findGridAtPoint(session.x, session.y);
    if (!target) {
      return;
    }

    // Defesa extra: a coluna da stash não é renderizada na incursão, mas um
    // arraste iniciado antes do travamento não pode completar o movimento.
    if (
      !stashAvailable &&
      (session.meta.source === 'stash' || target.container === 'stash')
    ) {
      reject('Essa grade não está acessível agora.');
      return;
    }

    const sourceGrid = gridFor(state, session.meta.source, beltGrid);
    const targetGrid = gridFor(state, target.container, beltGrid);
    if (!sourceGrid || !targetGrid) {
      return;
    }

    const sourceItem = findGridItem(sourceGrid, session.meta.instanceId);
    if (!sourceItem) {
      return;
    }

    const grabOffset = pixelOffsetToCell(
      session.grabOffsetX,
      session.grabOffsetY,
      size,
    );
    const probe = probeDrop({
      sourceGrid,
      targetGrid,
      defs,
      instance: sourceItem.instance,
      pointerCell: target.cell,
      grabOffset,
      unitFootprintOnly: target.container === 'belt',
    });

    if (probe.kind === 'invalid') {
      if (
        target.container === 'belt' &&
        !beltAcceptsInstance(sourceItem.instance, defs)
      ) {
        reject('O cinto só aceita itens 1×1.');
        return;
      }
      reject('O item não cabe nessa posição.');
      return;
    }

    setSelection({
      kind: 'container',
      instanceId: sourceItem.instance.instanceId,
    });

    if (probe.kind === 'move' || probe.kind === 'merge') {
      if (
        session.meta.source === target.container &&
        isSameCell(probe.cell, { x: sourceItem.x, y: sourceItem.y })
      ) {
        return;
      }

      inventoryCommands.moveItem(
        session.meta.source,
        target.container,
        sourceItem.instance.instanceId,
        probe.cell.x,
        probe.cell.y,
      );
      emitUiSfx(probe.kind === 'merge' ? 'ui_sort' : 'ui_drop', 0.7);
      return;
    }

    if (!probe.targetInstanceId) {
      reject('Não há item para trocar nessa célula.');
      return;
    }

    const plan = planSwapMoves(
      sourceGrid,
      sourceItem.instance.instanceId,
      targetGrid,
      probe.targetInstanceId,
      defs,
    );

    if (!plan) {
      reject('Os dois itens não cabem trocados.');
      return;
    }

    for (const move of plan.moves) {
      const from = move.from === 'source' ? session.meta.source : target.container;
      const to = move.to === 'source' ? session.meta.source : target.container;
      inventoryCommands.moveItem(
        from,
        to,
        move.instanceId,
        move.cell.x,
        move.cell.y,
      );
    }
    emitUiSfx('ui_drop', 0.7);
  };

  const pointerDrag = usePointerDrag<InventoryDragMeta>({ onDrop: handleDrop });

  useEffect(() => {
    const session = pointerDrag.session;
    if (!session || !session.active) {
      setDropTarget(null);
      return;
    }

    const target = findGridAtPoint(session.x, session.y);
    if (!target) {
      setDropTarget(null);
      return;
    }

    const sourceGrid = gridFor(state, session.meta.source, beltGrid);
    const targetGrid = gridFor(state, target.container, beltGrid);
    if (!sourceGrid || !targetGrid) {
      setDropTarget(null);
      return;
    }

    const sourceItem = findGridItem(sourceGrid, session.meta.instanceId);
    if (!sourceItem) {
      setDropTarget(null);
      return;
    }

    const probe = probeDrop({
      sourceGrid,
      targetGrid,
      defs,
      instance: sourceItem.instance,
      pointerCell: target.cell,
      grabOffset: pixelOffsetToCell(
        session.grabOffsetX,
        session.grabOffsetY,
        size,
      ),
      unitFootprintOnly: target.container === 'belt',
    });

    setDropTarget({ container: target.container, probe });
    // O efeito acompanha o snapshot e o ponteiro; `findGridAtPoint` fecha sobre
    // state/beltGrid/size, todos presentes nas dependências abaixo.
  }, [defs, pointerDrag.session, size, state, beltGrid]);

  /* ---------------------------------------------------------------------- */
  /* Seleção resolvida a partir do snapshot (nunca guarda o item em si)      */
  /* ---------------------------------------------------------------------- */

  let resolved: ResolvedSelection | null = null;

  if (selection?.kind === 'container') {
    const containers: readonly [ContainerId, InventoryGridState | null][] = [
      ['backpack', state.backpack],
      ['belt', beltGrid],
      ['stash', stashAvailable ? state.stash : null],
    ];

    for (const [container, grid] of containers) {
      if (!grid) {
        continue;
      }
      const entry = findGridItem(grid, selection.instanceId);
      if (entry) {
        resolved = {
          kind: 'container',
          item: entry.instance,
          def: resolveItemDef(defs, entry.instance.defId),
          container,
          weaponIndex: null,
          slot: null,
        };
        break;
      }
    }
  } else if (selection?.kind === 'safe' && petUnlocked) {
    const entry = findGridItem(safeGrid, selection.instanceId);
    if (entry) {
      resolved = {
        kind: 'safe',
        item: entry.instance,
        def: resolveItemDef(defs, entry.instance.defId),
        container: null,
        weaponIndex: null,
        slot: null,
      };
    }
  } else if (selection?.kind === 'weapon') {
    const weapon =
      state.loadout.weapons[selection.index] ??
      (selection.index === activeWeaponSlot ? activeWeapon : null);
    resolved = {
      kind: 'weapon',
      item: weapon,
      def: weapon ? resolveItemDef(defs, weapon.defId) : null,
      container: null,
      weaponIndex: selection.index,
      slot: null,
    };
  } else if (selection?.kind === 'equipment') {
    const wearable = equipment[selection.slot];
    resolved = {
      kind: 'equipment',
      item: wearable,
      def: wearable ? resolveItemDef(defs, wearable.defId) : null,
      container: null,
      weaponIndex: null,
      slot: selection.slot,
    };
  }

  const detailsItem: GridItem | null = resolved?.item
    ? { instance: resolved.item, x: 0, y: 0 }
    : null;
  const selectedDef = resolved?.def ?? null;
  const selectedContainer = resolved?.container ?? null;
  const selectedWeaponIndex = resolved?.weaponIndex ?? null;
  const selectedEquipmentSlot = resolved?.slot ?? null;
  const selectedEquippedWeaponSlot =
    resolved?.kind === 'weapon' && resolved.item
      ? findEquippedSlotIndex(state.loadout, resolved.item.instanceId)
      : null;

  const emptyCopy = emptyStateCopy(resolved, stashAvailable);

  /**
   * WP1.4: ação GUARDAR NO PET para itens da mochila. A elegibilidade usa o
   * mesmo guard do backend (`safeAcceptsInstance`) e a prévia de espaço usa a
   * matemática pura da grade — o backend revalida tudo de qualquer forma.
   */
  const safeStore =
    resolved?.kind === 'container' && resolved.container === 'backpack'
      ? (() => {
          // P5.3: com o Pet bloqueado a ação existe apenas como aviso — nunca
          // habilitada, mesmo que a grade publicada ainda tenha espaço.
          if (!petUnlocked) {
            return { enabled: false, reason: PET_SAFE_LOCKED_REASON };
          }
          if (
            !safeAcceptsInstance(resolved.item, defs, {
              w: safeGrid.width,
              h: safeGrid.height,
            })
          ) {
            return {
              enabled: false,
              reason:
                resolved.def?.category === 'weapon'
                  ? 'O cofre do pet não aceita armas.'
                  : `O cofre só aceita itens até ${safeGrid.width}×${safeGrid.height}.`,
            };
          }

          const placement = findFreePlacement(
            safeGrid,
            itemFootprint(selectedDef),
            defs,
          );
          // Pilhas (munição) podem entrar completando uma pilha existente,
          // mesmo sem célula livre — espelha o `addItem` do backend.
          const stackRoom = safeGrid.items.some(
            (entry) =>
              stackMergeRoom(resolved.item, entry.instance) >=
              resolved.item.quantity,
          );

          return placement || stackRoom
            ? { enabled: true, reason: 'Guardar o item no cofre seguro do pet.' }
            : { enabled: false, reason: 'Não há espaço no cofre do pet.' };
        })()
      : null;

  const safeItemSelected = petUnlocked && resolved?.kind === 'safe';

  /**
   * WP2.1: reparo disponível no Abrigo para itens duráveis na Stash, Mochila
   * ou equipados (armas/armadura/capacete). Cinto e cofre ficam de fora da
   * origem aceita pelo backend.
   */
  const repairView: RepairActionView | null = (() => {
    if (!allowRepair || !resolved?.item) {
      return null;
    }
    if (resolved.kind === 'safe') {
      return null;
    }
    if (resolved.kind === 'container' && resolved.container === 'belt') {
      return null;
    }

    const itemDef =
      resolved.def ?? resolveItemDef(defs, resolved.item.defId) ?? null;
    const costs = getRepairCosts(
      resolved.item,
      itemDef,
      skillModifiers(state.progression?.allocated).repairCraftCostMultiplier *
        baseRepairCraftCostMultiplier(state.baseWings),
    );
    if (!costs) {
      return null;
    }

    const creditsAvailable = state.credits ?? 0;
    const scrapAvailable =
      countGridDefQuantity(state.stash, REPAIR_SCRAP_ITEM_ID) +
      countGridDefQuantity(state.backpack, REPAIR_SCRAP_ITEM_ID);

    return {
      full: costs.full,
      current: costs.current,
      max: costs.max,
      creditsCost: costs.creditsCost,
      scrapCost: costs.scrapCost,
      creditsAvailable,
      scrapAvailable,
      canRepairCredits: !costs.full && creditsAvailable >= costs.creditsCost,
      canRepairScrap: !costs.full && scrapAvailable >= costs.scrapCost,
    };
  })();

  const handleRepair = (payment: RepairPayment) => {
    if (!resolved?.item) {
      return;
    }
    inventoryCommands.repairItem(resolved.item.instanceId, payment);
    emitUiSfx('ui_click', 0.6);
  };

  /**
   * WP4.7: desmontagem diferenciada. Em campo (TAB) só a Mochila é elegível e
   * a prévia usa `fieldDisassemblyAvailability` — sem ferramenta com carga o
   * botão aparece desabilitado com `REQUER MULTITOOL`. Na Base as grades
   * Mochila e Stash são elegíveis, não há custo de ferramenta e a prévia já
   * traz o +20% de `baseDisassemblyYield`. Categorias não conversíveis
   * (munição, consumíveis, explosivos e loot) continuam fora.
   */
  const scrapBonus = skillModifiers(state.progression?.allocated).disassemblyScrapBonus;
  const disassembly = (() => {
    if (!allowDisassemble || resolved?.kind !== 'container') {
      return null;
    }

    if (disassemblyMode === 'base') {
      if (resolved.container !== 'backpack' && resolved.container !== 'stash') {
        return null;
      }
      const yieldResult = baseDisassemblyYield(
        resolved.item.defId,
        resolved.item.quantity,
        { scrapBonus },
      );
      if (!yieldResult) {
        return null;
      }
      return {
        yield: yieldResult,
        disabled: false,
        detail: 'BASE · +20% · SEM CUSTO DE MULTITOOL',
        source: resolved.container,
      };
    }

    if (resolved.container !== 'backpack') {
      return null;
    }
    const availability = fieldDisassemblyAvailability(
      resolved.item,
      { backpack: state.backpack, belt: beltGrid, safeGrid },
      { scrapBonus },
    );
    if (!availability.disassemblable) {
      return null;
    }
    return {
      yield: availability.yield,
      disabled: availability.requiresMultitool,
      detail: availability.requiresMultitool
        ? availability.label
        : `${availability.charges} CARGA(S) · MULTITOOL PRONTA`,
      source: 'backpack' as const,
    };
  })();

  const disassembleYield = disassembly?.yield ?? null;

  /** Mod em mãos resolvido no snapshot atual (some ao acoplar/descartar). */
  const heldMod = (() => {
    if (!heldModId) {
      return null;
    }

    const grids: readonly (InventoryGridState | null)[] = [
      state.backpack,
      beltGrid,
      stashAvailable ? state.stash : null,
    ];

    for (const grid of grids) {
      const entry = grid ? findGridItem(grid, heldModId) : null;
      if (entry) {
        return entry.instance;
      }
    }

    return null;
  })();

  const weaponIsActive =
    resolved?.kind === 'weapon' && resolved.weaponIndex === activeWeaponSlot;

  /**
   * Acopla o mod em mãos no socket pedido. Usado pelos botões do painel do mod
   * e pelos sockets vazios da arma ativa (fluxo do antigo LoadoutPanel).
   */
  const handleAttachMod = (slot: EquipSlot) => {
    if (!heldMod) {
      reject('Selecione um mod na mochila para acoplar.');
      return;
    }
    // A UI não emite comando que o backend recusaria: só a arma ativa e os
    // slots que ela suporta (`allowedModSlots`) podem receber mods.
    if (!activeWeapon) {
      reject('Equipe uma arma antes de acoplar mods.');
      return;
    }
    if (!weaponAllowsSlot(activeWeapon, slot)) {
      reject(`Slot ${EQUIP_SLOT_LABEL[slot]} não suportado pela arma ativa.`);
      return;
    }

    inventoryCommands.attachMod(heldMod.instanceId, slot);
    emitUiSfx('ui_drop', 0.7);
    if (activeWeapon) {
      // Confirmação: a arma ativa passa a mostrar o mod recém-acoplado.
      setSelection({ kind: 'weapon', index: activeWeaponSlot });
    }
  };

  /* ---------------------------------------------------------------------- */
  /* Handlers de item                                                        */
  /* ---------------------------------------------------------------------- */

  const handleSelectItem = (item: GridItem) => {
    if (pointerDrag.consumeClickSuppression() || consumeFastMoveClick()) {
      return;
    }
    emitUiClick(0.55);
    setSelection({ kind: 'container', instanceId: item.instance.instanceId });
    if (resolveItemDef(defs, item.instance.defId)?.category === 'mod') {
      setHeldModId(item.instance.instanceId);
    }
  };

  /** Duplo clique em mod: acopla no socket declarado em MOD_DEFS. */
  const handleItemDoubleClick = (item: GridItem) => {
    const def = resolveItemDef(defs, item.instance.defId);
    if (def?.category !== 'mod') {
      return;
    }

    const slot = modSlotForDef(item.instance.defId);
    if (!slot) {
      reject(`Mod sem slot conhecido: ${def.name}.`);
      return;
    }

    if (!activeWeapon) {
      reject('Equipe uma arma antes de acoplar mods.');
      return;
    }
    // Duplo clique não deve acoplar em slot que a arma não suporta (o backend
    // também recusa); mantém o mod "em mãos" sem emitir `cmd:attachMod`.
    if (!weaponAllowsSlot(activeWeapon, slot)) {
      reject(`Slot ${EQUIP_SLOT_LABEL[slot]} não suportado pela arma ativa.`);
      return;
    }

    // Mantém o mod "em mãos" e deixa a arma ativa selecionada como confirmação
    // visual do encaixe.
    setHeldModId(item.instance.instanceId);
    inventoryCommands.attachMod(item.instance.instanceId, slot);
    emitUiSfx('ui_drop', 0.7);
    setSelection({ kind: 'weapon', index: activeWeaponSlot });
  };

  /** WP4.6: consome o clique de seleção gerado pelo mesmo gesto do fast-move. */
  const consumeFastMoveClick = (): boolean => {
    const elapsed = Date.now() - fastMoveAtRef.current;
    if (elapsed >= 0 && elapsed < 400) {
      fastMoveAtRef.current = 0;
      return true;
    }
    return false;
  };

  /**
   * WP4.6: Ctrl/Cmd+Clique no Abrigo move a pilha inteira na direção natural
   * (Stash → Mochila, Mochila → Stash, Cinto → Stash). O comando vai SEM
   * coordenadas: `InventorySystem.moveItem` consolida pilhas empilháveis
   * primeiro e usa `autoPlace` para o restante, revalidando peso/espaço.
   * No TAB (`allowFastMove=false`) o gesto não faz nada.
   */
  const handleFastMove = (source: ContainerId, instanceId: string) => {
    if (!allowFastMove) {
      return;
    }

    const target: ContainerId =
      source === 'stash' ? 'backpack' : source === 'belt' ? 'stash' : 'stash';
    if (!stashAvailable && (source === 'stash' || target === 'stash')) {
      reject('Essa grade não está acessível agora.');
      return;
    }

    fastMoveAtRef.current = Date.now();
    setSelection({ kind: 'container', instanceId });
    inventoryCommands.moveItem(source, target, instanceId);
    emitUiSfx('ui_drop', 0.7);
  };

  const handleItemPointerDown = (
    item: GridItem,
    source: ContainerId,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (event.button !== 0) {
      return;
    }

    // WP4.6: Ctrl/Cmd nunca inicia arraste; no Abrigo vira fast-move.
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      handleFastMove(source, item.instance.instanceId);
      return;
    }

    const def = resolveItemDef(defs, item.instance.defId);
    const footprint = itemFootprint(def);
    const rect = event.currentTarget.getBoundingClientRect();
    emitUiSfx('ui_drag', 0.5);

    pointerDrag.beginDrag(
      event,
      {
        instanceId: item.instance.instanceId,
        source,
        defId: def?.id ?? item.instance.defId,
        name: def?.name ?? item.instance.defId,
        category: def?.category ?? null,
        quantity: item.instance.quantity,
        footprint,
        weightLabel: formatWeightKg(instanceWeightKg(item.instance, defs)),
      },
      {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      },
    );
  };

  const handleMoveTo = (to: ContainerId) => {
    if (!resolved || resolved.kind !== 'container') {
      return;
    }
    if (!stashAvailable && (resolved.container === 'stash' || to === 'stash')) {
      reject('Essa grade não está acessível agora.');
      return;
    }
    if (to === 'belt' && !beltAcceptsInstance(resolved.item, defs)) {
      reject('O cinto só aceita itens 1×1.');
      return;
    }

    inventoryCommands.moveItem(resolved.container, to, resolved.item.instanceId);
    emitUiSfx('ui_drop', 0.7);
  };

  /** WP1.4/P5.3: guarda a instância selecionada da mochila no cofre do pet. */
  const handleStoreInSafe = () => {
    if (!petUnlocked) {
      return;
    }
    if (!resolved || resolved.kind !== 'container' || resolved.container !== 'backpack') {
      return;
    }
    inventoryCommands.moveSafeItem('toSafe', resolved.item.instanceId);
    emitUiSfx('ui_drop', 0.7);
  };

  /** WP1.4/P5.3: retira a instância selecionada do cofre para a mochila. */
  const handleRetrieveFromSafe = () => {
    if (!petUnlocked) {
      return;
    }
    if (!resolved || resolved.kind !== 'safe') {
      return;
    }
    inventoryCommands.moveSafeItem('fromSafe', resolved.item.instanceId);
    emitUiSfx('ui_drop', 0.7);
  };

  const handleSelectSafeItem = (item: GridItem) => {
    if (!petUnlocked) {
      return;
    }
    if (pointerDrag.consumeClickSuppression()) {
      return;
    }
    emitUiClick(0.55);
    setSelection({ kind: 'safe', instanceId: item.instance.instanceId });
  };

  const handleCellClick = (target: ContainerId, cell: Cell) => {
    if (!resolved || resolved.kind !== 'container') {
      return;
    }
    if (!stashAvailable && (resolved.container === 'stash' || target === 'stash')) {
      reject('Essa grade não está acessível agora.');
      return;
    }

    const targetGrid = gridFor(state, target, beltGrid);
    if (!targetGrid) {
      return;
    }

    const instance = resolved.item;
    const footprint = itemFootprint(selectedDef);
    const clamped = clampItemCell(
      cell.x,
      cell.y,
      footprint.w,
      footprint.h,
      targetGrid.width,
      targetGrid.height,
    );

    if (target === 'belt') {
      if (!beltAcceptsInstance(instance, defs)) {
        reject('O cinto só aceita itens 1×1.');
        return;
      }
      // Guard canônico do backend quando a definição existe em ITEM_DEFS;
      // previews com fixtures caem na checagem de footprint acima.
      if (
        resolveItemDef(ITEM_DEFS, instance.defId) &&
        !canPlaceInBelt(targetGrid, instance, clamped.x, clamped.y)
      ) {
        reject('Não cabe no CINTO nessa posição.');
        return;
      }
    }

    if (
      !canPlaceInstance(
        targetGrid,
        instance,
        defs,
        clamped.x,
        clamped.y,
        instance.instanceId,
      )
    ) {
      reject(`Não cabe em ${containerLabel(target)} nessa posição.`);
      return;
    }

    const sourceGrid = gridFor(state, resolved.container, beltGrid);
    const sourceEntry = sourceGrid
      ? findGridItem(sourceGrid, instance.instanceId)
      : null;
    if (
      resolved.container === target &&
      sourceEntry &&
      isSameCell(clamped, { x: sourceEntry.x, y: sourceEntry.y })
    ) {
      return;
    }

    inventoryCommands.moveItem(
      resolved.container,
      target,
      instance.instanceId,
      clamped.x,
      clamped.y,
    );
    emitUiSfx('ui_drop', 0.7);
  };

  const dragSession = pointerDrag.session;
  const dragActive = Boolean(dragSession?.active);
  const ghostKind = dropTarget?.probe.kind ?? 'neutral';

  const previewFor = (container: ContainerId): CellPreview | null => {
    if (!dropTarget || dropTarget.container !== container) {
      return null;
    }

    return {
      cell: dropTarget.probe.cell,
      footprint: dropTarget.probe.footprint,
      kind: dropTarget.probe.kind,
    };
  };

  const gridHandlers = (container: ContainerId) => ({
    onSelectItem: handleSelectItem,
    onItemDoubleClick: handleItemDoubleClick,
    onItemPointerDown: (item: GridItem, event: ReactPointerEvent<HTMLButtonElement>) =>
      handleItemPointerDown(item, container, event),
    onCellClick: (cell: Cell) => handleCellClick(container, cell),
  });

  /* ---------------------------------------------------------------------- */
  /* Layout                                                                  */
  /* ---------------------------------------------------------------------- */

  const quickStackPlan =
    stashAvailable && backpackEquipped
      ? planQuickStack(state.stash, state.backpack)
      : null;
  const quickStackDisabled =
    !stashAvailable || !backpackEquipped || !(quickStackPlan?.changed ?? false);
  const quickStackTitle = !stashAvailable
    ? 'Stash indisponível durante a incursão.'
    : !backpackEquipped
      ? 'Equipe uma mochila antes de usar o Quick-Stack.'
      : quickStackDisabled
        ? 'Nada a mover: nenhum item da Mochila tem o mesmo defId na Stash.'
        : 'Transfere para a Stash os itens da Mochila cujo defId já existe nela.';

  const backpackBlock = (
    <StoragePanel
      title="MOCHILA"
      suffix="ARMAZENAMENTO"
      grid={backpackEquipped ? state.backpack : null}
      defs={defs}
      onSort={
        backpackEquipped
          ? () => {
              emitUiSfx('ui_sort', 0.75);
              inventoryCommands.sortGrid('backpack');
            }
          : undefined
      }
      onQuickStack={
        backpackEquipped
          ? () => {
              emitUiSfx('ui_sort', 0.75);
              inventoryCommands.quickStack();
            }
          : undefined
      }
      quickStackDisabled={quickStackDisabled}
      quickStackTitle={quickStackTitle}
      emptyMessage="SEM MOCHILA EQUIPADA"
      emptyHint="Equipe uma mochila pela faixa de equipamento para carregar itens."
      emptyMinHeight={state.backpack.height * size}
    >
      <InventoryGrid
        grid={state.backpack}
        defs={defs}
        cellSize={size}
        label="MOCHILA"
        showHeader={false}
        selectedInstanceId={
          resolved?.kind === 'container' ? resolved.item.instanceId : null
        }
        draggingInstanceId={
          dragSession?.meta.source === 'backpack'
            ? dragSession.meta.instanceId
            : null
        }
        dropGridId="backpack"
        preview={previewFor('backpack')}
        emptyMessage="MOCHILA VAZIA"
        {...gridHandlers('backpack')}
      />
    </StoragePanel>
  );

  const beltBlock = beltGrid ? (
    <StoragePanel
      compact
      title="CINTO"
      suffix="ARMAZENAMENTO"
      grid={beltGrid}
      defs={defs}
    >
      <InventoryGrid
        grid={beltGrid}
        defs={defs}
        cellSize={size}
        label="CINTO"
        showHeader={false}
        selectedInstanceId={
          resolved?.kind === 'container' ? resolved.item.instanceId : null
        }
        draggingInstanceId={
          dragSession?.meta.source === 'belt'
            ? dragSession.meta.instanceId
            : null
        }
        dropGridId="belt"
        preview={previewFor('belt')}
        emptyMessage="CINTO VAZIO"
        {...gridHandlers('belt')}
      />
    </StoragePanel>
  ) : null;

  const safeBlock = (
    <PetSafePanel
      grid={safeGrid}
      defs={defs}
      cellSize={size}
      selectedInstanceId={
        resolved?.kind === 'safe' ? resolved.item.instanceId : null
      }
      onSelectItem={petUnlocked ? handleSelectSafeItem : undefined}
      locked={!petUnlocked}
      lockedReason={PET_SAFE_LOCKED_REASON}
    />
  );

  return (
    <div className={`space-y-3 ${className ?? ''}`}>
      <div className="grid gap-2 lg:grid-cols-[18.5rem_auto_21.5rem] lg:items-stretch">
        <aside className="flex min-w-0 flex-col gap-2.5">
          <OperatorPreview loadout={state.loadout} />
          {vitals && <OperatorVitals vitals={vitals} />}
          <EquipmentStrip
            loadout={state.loadout}
            defs={defs}
            selectedWeaponIndex={selectedWeaponIndex}
            selectedEquipmentSlot={selectedEquipmentSlot}
            onSelectWeapon={(index) => {
              // Semântica antiga do loadout: clicar num card ativa o slot (troca
              // 1/2) e seleciona a arma nos detalhes.
              inventoryCommands.switchWeapon(index);
              const weapon =
                state.loadout.weapons[index] ??
                (index === activeWeaponSlot ? activeWeapon : null);
              setSelection(weapon ? { kind: 'weapon', index } : null);
            }}
            onSelectEquipment={(slot) => setSelection({ kind: 'equipment', slot })}
          />
          <ThinWeightBar weight={state.weight} />
        </aside>

        <div className="flex min-w-0 flex-col justify-start gap-3 lg:justify-center">
          {safeBlock}
          {beltBlock}
          {backpackBlock}

          {stashAvailable && (
            <StoragePanel
              title="STASH"
              suffix="ARMAZENAMENTO"
              grid={state.stash}
              defs={defs}
              onSort={() => {
                emitUiSfx('ui_sort', 0.75);
                inventoryCommands.sortGrid('stash');
              }}
              className="min-w-0"
            >
              <InventoryGrid
                grid={state.stash}
                defs={defs}
                cellSize={size}
                label="STASH"
                showHeader={false}
                selectedInstanceId={
                  resolved?.kind === 'container' ? resolved.item.instanceId : null
                }
                draggingInstanceId={
                  dragSession?.meta.source === 'stash'
                    ? dragSession.meta.instanceId
                    : null
                }
                dropGridId="stash"
                preview={previewFor('stash')}
                emptyMessage="STASH VAZIA"
                {...gridHandlers('stash')}
              />
            </StoragePanel>
          )}
        </div>

        <aside className="min-w-0 min-h-[26rem] lg:self-stretch">
          <ItemDetails
            className="h-full max-h-full"
            item={detailsItem}
            def={selectedDef}
            container={selectedContainer}
            defs={defs}
            equippedWeapon={activeWeapon}
            equipped={selectedEquippedWeaponSlot !== null}
            equippedSlot={selectedEquippedWeaponSlot}
            activeWeaponSlot={activeWeaponSlot}
            weaponIsActive={weaponIsActive}
            modInHands={heldMod}
            equippedEquipmentSlot={
              resolved?.kind === 'equipment' && resolved.item ? resolved.slot : null
            }
            moveTargets={
              resolved?.kind === 'container'
                ? moveTargetsFor(resolved.container, {
                    beltAvailable,
                    stashAvailable,
                  }).filter(
                    (target) =>
                      target !== 'belt' ||
                      beltAcceptsInstance(resolved.item, defs),
                  )
                : []
            }
            onMove={handleMoveTo}
            onEquip={(slot) => {
              if (!resolved?.item) {
                return;
              }
              const index = slot ?? activeWeaponSlot;
              inventoryCommands.equipWeapon(resolved.item.instanceId, index);
              // Seleção otimista: o card do slot mostra a arma assim que o
              // snapshot chega; se o backend recusar, o card continua vazio.
              setSelection({ kind: 'weapon', index });
            }}
            onEquipEquipment={(slot) => {
              if (!resolved?.item) {
                return;
              }
              inventoryCommands.equipEquipment(resolved.item.instanceId, slot);
              setSelection({ kind: 'equipment', slot });
            }}
            onUnequipEquipment={(slot) => {
              const item = resolved?.item;
              inventoryCommands.unequipEquipment(slot);
              if (item) {
                setSelection({ kind: 'container', instanceId: item.instanceId });
              }
            }}
            onUse={
              allowUse
                ? () => {
                    if (resolved?.item) {
                      inventoryCommands.useItem(resolved.item.instanceId);
                    }
                  }
                : undefined
            }
            onAttachMod={handleAttachMod}
            onDetachMod={
              resolved?.kind === 'weapon' &&
              resolved.weaponIndex === activeWeaponSlot
                ? (slot: EquipSlot) => inventoryCommands.detachMod(slot)
                : undefined
            }
            onUnequip={() => {
              const item = resolved?.item;
              inventoryCommands.unequipWeapon(
                selectedWeaponIndex ?? activeWeaponSlot,
              );
              if (item) {
                setSelection({ kind: 'container', instanceId: item.instanceId });
              }
            }}
            discardable={selectedContainer !== null}
            disassemble={disassembly !== null}
            disassembleMode={disassemblyMode}
            disassembleSource={disassembly?.source}
            disassembleDisabled={disassembly?.disabled ?? false}
            disassembleDetail={disassembly?.detail ?? null}
            disassemblyLabel={
              disassembleYield ? formatDisassemblyYield(disassembleYield) : null
            }
            safeStore={safeStore}
            onStoreInSafe={handleStoreInSafe}
            safeItem={safeItemSelected}
            onRetrieveFromSafe={
              safeItemSelected ? handleRetrieveFromSafe : undefined
            }
            repair={repairView}
            onRepair={repairView ? handleRepair : undefined}
            emptyTitle={emptyCopy.title}
            emptyHint={emptyCopy.hint}
          />
        </aside>
      </div>

      <div className="min-h-[1rem]">
        {rejection && (
          <p role="alert" className="text-[10px] tracking-[0.12em] text-rust">
            ✕ {rejection.message}
          </p>
        )}
      </div>

      {dragActive && dragSession && (
        <DragGhost
          clientX={dragSession.x}
          clientY={dragSession.y}
          grabOffsetX={dragSession.grabOffsetX}
          grabOffsetY={dragSession.grabOffsetY}
          width={dragSession.meta.footprint.w * size}
          height={dragSession.meta.footprint.h * size}
          name={dragSession.meta.name}
          defId={dragSession.meta.defId}
          category={dragSession.meta.category}
          quantity={dragSession.meta.quantity}
          weightLabel={dragSession.meta.weightLabel}
          footprintLabel={`${dragSession.meta.footprint.w}×${dragSession.meta.footprint.h}`}
          kind={ghostKind}
        />
      )}
    </div>
  );
}

/** Título/hint do painel de detalhes quando não há item selecionado. */
function emptyStateCopy(
  resolved: ResolvedSelection | null,
  stashAvailable: boolean,
): {
  readonly title: string;
  readonly hint: string;
} {
  if (!resolved) {
    return {
      title: 'SELECIONE UM ITEM',
      hint: stashAvailable
        ? 'Clique em um item da mochila, do cinto ou da stash para inspecionar e agir.'
        : 'Clique em um item da mochila ou do cinto para inspecionar e agir.',
    };
  }

  if (resolved.kind === 'weapon') {
    return {
      title: `ARMA ${resolved.weaponIndex + 1} VAZIA`,
      hint: 'Equipe uma arma da mochila no slot ativo para preencher este card.',
    };
  }

  if (resolved.kind === 'equipment') {
    return { title: EMPTY_COPY[resolved.slot], hint: EMPTY_HINT[resolved.slot] };
  }

  return {
    title: 'SELECIONE UM ITEM',
    hint: 'Clique em um item para inspecionar e agir.',
  };
}
