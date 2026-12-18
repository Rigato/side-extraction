import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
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
import { stackMergeRoom } from '../../shared/inventoryMath';
import { planQuickStack } from '../../shared/quickStack';
import { baseRepairCraftCostMultiplier } from '../../shared/baseExpansion';
import { skillModifiers } from '../../shared/skills';
import type {
  ContainerUiState,
  InventoryUiState,
  WeaponSlotIndex,
} from '../../shared/state';
import { emitUiClick, emitUiSfx } from '../audio/uiSfx';
import { inventoryCommands } from '../hooks/useInventory';
import { containerCommands } from '../hooks/useContainer';
import {
  containerInventoryWeightLimits,
  dropRejectionMessage,
  planFastContainerMove,
} from '../container/containerViewMath';
import {
  EquipmentStrip,
  type EquipmentDropHighlight,
} from '../equipment/EquipmentStrip';
import { OperatorPreview } from '../equipment/OperatorPreview';
import { DragGhost } from './DragGhost';
import { InventoryGrid, type CellPreview } from './InventoryGrid';
import { ItemDetails, type RepairActionView } from './ItemDetails';
import { OperatorVitals, type OperatorVitalsData } from './OperatorVitals';
import { PetSafePanel } from './PetSafePanel';
import { StoragePanel } from './StoragePanel';
import { ThinWeightBar } from './ThinWeightBar';
import {
  activeLoadoutWeapon,
  beltAcceptsInstance,
  beltStorageGrid,
  canPlaceFootprint,
  clampItemCell,
  EQUIP_SLOT_LABEL,
  EQUIP_SLOT_ORDER,
  findEquippedSlotIndex,
  findFreePlacement,
  findGridItem,
  formatWeightKg,
  gridWeightKg,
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
  slotAcceptsMod,
  weaponAllowsSlot,
  type Cell,
  type DropProbeResult,
  type EquipmentStripEntry,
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
  /**
   * P5.7: Grade da Caixa aberta integrada ao Workspace (raid). Quando presente,
   * renderiza o painel CAIXA e habilita seleção/drag/fast-move com a mochila.
   */
  containerState?: ContainerUiState | null;
  /**
   * P5.7: nó da moldura (`TerminalFrame`) para detectar pointer fora durante o
   * arraste na raid (= largar no chão).
   */
  frameRef?: RefObject<HTMLElement | null>;
  className?: string;
}

/** Grade de item do Workspace: grades do inventário + Caixa aberta. */
type WorkspaceGridId = ContainerId | 'container';

/** Referência estável da seleção; o item é re-resolvido a cada snapshot. */
type SelectionRef =
  | { readonly kind: 'container'; readonly instanceId: string }
  | { readonly kind: 'safe'; readonly instanceId: string }
  | { readonly kind: 'weapon'; readonly index: WeaponSlotIndex }
  | { readonly kind: 'equipment'; readonly slot: EquipmentSlotId };

interface DragMetaBase {
  readonly instanceId: string;
  readonly defId: string;
  readonly name: string;
  readonly category: ItemCategory | null;
  readonly quantity: number;
  readonly footprint: GridSize;
  readonly weightLabel: string;
}

type InventoryDragMeta =
  | (DragMetaBase & {
      readonly origin: 'grid';
      readonly source: WorkspaceGridId;
    })
  | (DragMetaBase & {
      readonly origin: 'weaponSlot';
      readonly weaponSlot: WeaponSlotIndex;
    })
  | (DragMetaBase & {
      readonly origin: 'equipmentSlot';
      readonly equipmentSlot: EquipmentSlotId;
    })
  | (DragMetaBase & {
      readonly origin: 'modSocket';
      readonly modSlot: EquipSlot;
      readonly weaponSlot: WeaponSlotIndex;
    });

interface DropTarget {
  readonly container: WorkspaceGridId;
  readonly probe: DropProbeResult;
}

type SlotDropTarget =
  | { readonly kind: 'weaponSlot'; readonly slot: WeaponSlotIndex }
  | { readonly kind: 'equipmentSlot'; readonly slot: EquipmentSlotId }
  | { readonly kind: 'modSocket'; readonly slot: EquipSlot };

interface Rejection {
  readonly id: number;
  readonly message: string;
}

type ResolvedSelection =
  | {
      readonly kind: 'container';
      readonly item: ItemInstance;
      readonly def: ItemDef | null;
      readonly container: WorkspaceGridId;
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

function isEquipmentSlotValue(
  value: string | null | undefined,
): value is EquipmentSlotId {
  return (
    value === 'armor' ||
    value === 'helmet' ||
    value === 'belt' ||
    value === 'backpack'
  );
}

function isEquipSlotValue(value: string | null | undefined): value is EquipSlot {
  return (
    typeof value === 'string' &&
    (EQUIP_SLOT_ORDER as readonly string[]).includes(value)
  );
}

/** Alvo de slot (EquipmentStrip ou socket de mod) sob o ponteiro. */
function findSlotTargetAtPoint(
  clientX: number,
  clientY: number,
): SlotDropTarget | null {
  if (typeof document.elementFromPoint !== 'function') {
    return null;
  }
  const element = document.elementFromPoint(clientX, clientY);
  if (!(element instanceof Element)) {
    return null;
  }

  const weaponElement = element.closest<HTMLElement>('[data-drop-weapon-slot]');
  if (weaponElement) {
    const raw = weaponElement.dataset.dropWeaponSlot;
    if (raw === '0' || raw === '1') {
      return { kind: 'weaponSlot', slot: raw === '0' ? 0 : 1 };
    }
  }

  const equipmentElement = element.closest<HTMLElement>(
    '[data-drop-equipment-slot]',
  );
  if (equipmentElement) {
    const raw = equipmentElement.dataset.dropEquipmentSlot;
    if (isEquipmentSlotValue(raw)) {
      return { kind: 'equipmentSlot', slot: raw };
    }
  }

  const modElement = element.closest<HTMLElement>('[data-drop-mod-slot]');
  if (modElement) {
    const raw = modElement.dataset.dropModSlot;
    if (isEquipSlotValue(raw)) {
      return { kind: 'modSocket', slot: raw };
    }
  }

  return null;
}

/**
 * Ponteiro fora da moldura? Usa o retângulo quando o layout existe e cai para
 * `elementFromPoint`/`contains` no jsdom (onde o rect costuma ser zero).
 */
function isPointerOutsideFrame(
  frame: HTMLElement | null,
  clientX: number,
  clientY: number,
): boolean {
  if (!frame) {
    return false;
  }

  const rect = frame.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  }

  if (typeof document.elementFromPoint === 'function') {
    const element = document.elementFromPoint(clientX, clientY);
    return !(element instanceof Node && frame.contains(element));
  }

  return false;
}

/** Arma selecionada na bancada (apenas quando está equipada num slot real). */
function benchWeaponTargetFor(
  state: InventoryUiState,
  selection: SelectionRef | null,
): { readonly weapon: ItemInstance; readonly weaponSlot: WeaponSlotIndex } | null {
  if (selection?.kind !== 'weapon') {
    return null;
  }
  const weapon =
    state.loadout.weapons[selection.index] ??
    (selection.index === state.loadout.activeIndex
      ? activeLoadoutWeapon(state.loadout)
      : null);
  if (!weapon) {
    return null;
  }
  const weaponSlot = findEquippedSlotIndex(state.loadout, weapon.instanceId);
  if (weaponSlot === null) {
    return null;
  }
  return { weapon, weaponSlot };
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
  containerState = null,
  frameRef,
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
  const containerGrid = containerState?.grid ?? null;
  const gridFor = (container: WorkspaceGridId): InventoryGridState | null => {
    switch (container) {
      case 'stash':
        return state.stash;
      case 'backpack':
        return state.backpack;
      case 'belt':
        return beltGrid;
      case 'container':
        return containerGrid;
    }
  };
  const safeGrid = safeStorageGrid(state);
  /** P5.3: ausência/false = bloqueado (estrito; saves novos começam travados). */
  const petUnlocked = isPetUnlocked(state);
  const backpackEquipped = hasBackpackEquipped(state.loadout);
  const equipment = resolveEquipment(state.loadout);
  const activeWeapon = activeLoadoutWeapon(state.loadout);
  const activeWeaponSlot = state.loadout.activeIndex;
  const inRaid = !stashAvailable;

  const [selection, setSelection] = useState<SelectionRef | null>(null);
  /** WP2/P5.5: seleção inicial da arma ativa roda só uma vez, na montagem. */
  const didInitSelectionRef = useRef(false);
  /**
   * Seleção inicial útil: abre com a arma ativa na bancada em vez de um painel
   * vazio. Roda apenas na montagem; depois disso, clicar no vazio limpa a
   * seleção e ela não é re-selecionada automaticamente.
   */
  useEffect(() => {
    if (didInitSelectionRef.current) {
      return;
    }
    didInitSelectionRef.current = true;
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
  const [equipmentHighlight, setEquipmentHighlight] =
    useState<EquipmentDropHighlight | null>(null);
  const [modSocketHighlight, setModSocketHighlight] =
    useState<EquipSlot | null>(null);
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
      const inContainer = containerGrid
        ? findGridItem(containerGrid, current.instanceId) !== null
        : false;
      return inBackpack || inBelt || inContainer ? current : null;
    });
  }, [stashAvailable, state.backpack, beltGrid, containerGrid]);

  // Fechar a caixa limpa uma seleção que só existia nela.
  useEffect(() => {
    if (containerGrid) {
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
      const inStash =
        stashAvailable
          ? findGridItem(state.stash, current.instanceId) !== null
          : false;
      return inBackpack || inBelt || inStash ? current : null;
    });
  }, [containerGrid, state.backpack, state.stash, beltGrid, stashAvailable]);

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
  ): { container: WorkspaceGridId; cell: Cell } | null => {
    const element =
      typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(clientX, clientY)
        : null;
    const gridElement =
      element instanceof Element
        ? element.closest<HTMLElement>('[data-drop-grid]')
        : null;
    const raw = gridElement?.dataset.dropGrid;

    if (
      !gridElement ||
      (raw !== 'stash' &&
        raw !== 'backpack' &&
        raw !== 'belt' &&
        raw !== 'container')
    ) {
      return null;
    }

    const container: WorkspaceGridId = raw;
    const grid = gridFor(container);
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

  /** A troca entre estas duas grades é suportada pelo backend/UI? */
  const transferBetweenGridsAllowed = (
    source: WorkspaceGridId,
    target: WorkspaceGridId,
  ): boolean => {
    if (source === 'container' || target === 'container') {
      if (source === target) {
        return false;
      }
      return (
        (source === 'container' && target === 'backpack') ||
        (source === 'backpack' && target === 'container')
      );
    }
    if (!stashAvailable && (source === 'stash' || target === 'stash')) {
      return false;
    }
    return true;
  };

  const gridEquipmentDropAllowed = (
    meta: Extract<InventoryDragMeta, { origin: 'grid' }>,
    target:
      | { readonly kind: 'weaponSlot'; readonly slot: WeaponSlotIndex }
      | { readonly kind: 'equipmentSlot'; readonly slot: EquipmentSlotId },
  ): boolean => {
    if (
      meta.source !== 'backpack' &&
      meta.source !== 'belt' &&
      meta.source !== 'stash' &&
      meta.source !== 'container'
    ) {
      return false;
    }
    if (meta.source === 'container' && !containerGrid) {
      return false;
    }
    const def = resolveItemDef(defs, meta.defId);
    if (target.kind === 'weaponSlot') {
      return def?.category === 'weapon';
    }
    return def?.category === 'equipment' && def.equipment?.slot === target.slot;
  };

  const gridModDropAllowed = (
    meta: Extract<InventoryDragMeta, { origin: 'grid' }>,
    targetSlot: EquipSlot,
  ): boolean => {
    if (meta.source === 'container' || meta.source === 'stash' && !stashAvailable) {
      return false;
    }
    if (meta.category !== 'mod') {
      return false;
    }
    const bench = benchWeaponTargetFor(state, selection);
    if (!bench) {
      return false;
    }
    return (
      slotAcceptsMod(targetSlot, meta.defId, undefined, bench.weapon) &&
      weaponAllowsSlot(bench.weapon, targetSlot)
    );
  };

  const placementCellFor = (
    pointerCell: Cell,
    grabOffsetX: number,
    grabOffsetY: number,
    footprint: GridSize,
    grid: InventoryGridState,
  ): Cell => {
    const grab = pixelOffsetToCell(grabOffsetX, grabOffsetY, size);
    return clampItemCell(
      pointerCell.x - grab.x,
      pointerCell.y - grab.y,
      footprint.w,
      footprint.h,
      grid.width,
      grid.height,
    );
  };

  const buildEquipmentGridPreview = (
    session: DragSession<InventoryDragMeta>,
    target: { readonly container: WorkspaceGridId; readonly cell: Cell },
  ): DropTarget | null => {
    const meta = session.meta;
    if (
      meta.origin !== 'weaponSlot' &&
      meta.origin !== 'equipmentSlot' &&
      meta.origin !== 'modSocket'
    ) {
      return null;
    }
    const targetGrid = gridFor(target.container);
    if (!targetGrid) {
      return null;
    }
    const cell = placementCellFor(
      target.cell,
      session.grabOffsetX,
      session.grabOffsetY,
      meta.footprint,
      targetGrid,
    );
    let placeable = canPlaceFootprint(
      targetGrid,
      meta.footprint,
      cell.x,
      cell.y,
      defs,
    );
    if (
      target.container === 'belt' &&
      (meta.footprint.w !== 1 || meta.footprint.h !== 1)
    ) {
      placeable = false;
    }
    if (meta.origin === 'equipmentSlot') {
      if (meta.equipmentSlot === 'backpack' && target.container === 'backpack') {
        placeable = false;
      }
      if (meta.equipmentSlot === 'belt' && target.container === 'belt') {
        placeable = false;
      }
    }
    if (meta.origin === 'modSocket' && target.container === 'container') {
      placeable = false;
    }
    return {
      container: target.container,
      probe: {
        kind: placeable ? 'move' : 'invalid',
        cell,
        targetInstanceId: null,
        footprint: meta.footprint,
      },
    };
  };

  const handleDrop = (session: DragSession<InventoryDragMeta>) => {
    setDropTarget(null);
    setEquipmentHighlight(null);
    setModSocketHighlight(null);
    const meta = session.meta;

    // P5.7/WP3: soltar fora da moldura na raid = largar no chão.
    if (
      inRaid &&
      isPointerOutsideFrame(frameRef?.current ?? null, session.x, session.y)
    ) {
      if (meta.origin === 'grid') {
        if (meta.source === 'backpack' || meta.source === 'belt') {
          inventoryCommands.discardItem(meta.source, meta.instanceId);
          emitUiSfx('ui_drop', 0.7);
          if (
            selection?.kind === 'container' &&
            selection.instanceId === meta.instanceId
          ) {
            setSelection(null);
          }
        } else {
          reject('Só é possível largar itens do operador no chão.');
        }
        return;
      }
      if (meta.origin === 'weaponSlot') {
        inventoryCommands.dropEquippedWeapon(meta.weaponSlot);
        emitUiSfx('ui_drop', 0.7);
        if (
          selection?.kind === 'weapon' &&
          selection.index === meta.weaponSlot
        ) {
          setSelection(null);
        }
        return;
      }
      if (meta.origin === 'equipmentSlot') {
        inventoryCommands.dropEquippedEquipment(meta.equipmentSlot);
        emitUiSfx('ui_drop', 0.7);
        if (
          selection?.kind === 'equipment' &&
          selection.slot === meta.equipmentSlot
        ) {
          setSelection(null);
        }
        return;
      }
      if (meta.origin === 'modSocket') {
        inventoryCommands.dropMod(meta.modSlot, meta.weaponSlot);
        emitUiSfx('ui_drop', 0.7);
        return;
      }
      return;
    }

    // Alvos de slot (EquipmentStrip / socket de mod) vencem a grade.
    const slotTarget = findSlotTargetAtPoint(session.x, session.y);
    if (slotTarget) {
      if (meta.origin !== 'grid') {
        return;
      }
      if (slotTarget.kind === 'weaponSlot') {
        if (!gridEquipmentDropAllowed(meta, slotTarget)) {
          reject('O item não encaixa nesse slot.');
          return;
        }
        if (meta.source === 'container') {
          if (!containerGrid) {
            reject('Caixa indisponível.');
            return;
          }
          containerCommands.equipFromContainer(meta.instanceId, slotTarget.slot);
        } else {
          inventoryCommands.equipWeapon(meta.instanceId, slotTarget.slot);
        }
        emitUiSfx('ui_drop', 0.7);
        setSelection({ kind: 'weapon', index: slotTarget.slot });
        return;
      }
      if (slotTarget.kind === 'equipmentSlot') {
        if (!gridEquipmentDropAllowed(meta, slotTarget)) {
          reject('O item não encaixa nesse slot.');
          return;
        }
        if (meta.source === 'container') {
          if (!containerGrid) {
            reject('Caixa indisponível.');
            return;
          }
          containerCommands.equipFromContainer(
            meta.instanceId,
            undefined,
            slotTarget.slot,
          );
        } else {
          inventoryCommands.equipEquipment(meta.instanceId, slotTarget.slot);
        }
        emitUiSfx('ui_drop', 0.7);
        setSelection({ kind: 'equipment', slot: slotTarget.slot });
        return;
      }
      // Socket de mod: mantém a seleção da arma (nunca seleciona o mod).
      if (!gridModDropAllowed(meta, slotTarget.slot)) {
        reject('Esse mod não encaixa no socket compatível da arma selecionada.');
        return;
      }
      const bench = benchWeaponTargetFor(state, selection);
      if (!bench) {
        reject('Selecione uma arma equipada para receber mods.');
        return;
      }
      inventoryCommands.attachMod(
        meta.instanceId,
        slotTarget.slot,
        bench.weaponSlot,
      );
      emitUiSfx('ui_drop', 0.7);
      return;
    }

    const target = findGridAtPoint(session.x, session.y);
    if (!target) {
      return;
    }

    // Mod acoplado na bancada solto numa grade: desacopla na célula.
    if (meta.origin === 'modSocket') {
      if (target.container === 'container') {
        reject('Não é possível guardar mods acoplados na caixa.');
        return;
      }
      if (!stashAvailable && target.container === 'stash') {
        reject('Essa grade não está acessível agora.');
        return;
      }
      const targetGrid = gridFor(target.container);
      if (!targetGrid) {
        return;
      }
      const cell = placementCellFor(
        target.cell,
        session.grabOffsetX,
        session.grabOffsetY,
        meta.footprint,
        targetGrid,
      );
      if (
        target.container === 'belt' &&
        (meta.footprint.w !== 1 || meta.footprint.h !== 1)
      ) {
        reject('O cinto só aceita itens 1×1.');
        return;
      }
      if (
        !canPlaceFootprint(
          targetGrid,
          meta.footprint,
          cell.x,
          cell.y,
          defs,
        )
      ) {
        reject('O item não cabe nessa posição.');
        return;
      }
      inventoryCommands.detachMod(
        meta.modSlot,
        meta.weaponSlot,
        target.container,
        cell.x,
        cell.y,
      );
      emitUiSfx('ui_drop', 0.7);
      return;
    }

    // Arma/equipamento vestido do EquipmentStrip solto numa grade.
    if (meta.origin === 'weaponSlot' || meta.origin === 'equipmentSlot') {
      if (!stashAvailable && target.container === 'stash') {
        reject('Essa grade não está acessível agora.');
        return;
      }
      if (target.container === 'container' && !containerGrid) {
        reject('Caixa indisponível.');
        return;
      }
      const targetGrid = gridFor(target.container);
      if (!targetGrid) {
        return;
      }
      if (
        target.container === 'belt' &&
        (meta.footprint.w !== 1 || meta.footprint.h !== 1)
      ) {
        reject('O cinto só aceita itens 1×1.');
        return;
      }
      if (meta.origin === 'equipmentSlot') {
        if (
          meta.equipmentSlot === 'backpack' &&
          target.container === 'backpack'
        ) {
          reject('Não é possível guardar a mochila na própria mochila.');
          return;
        }
        if (meta.equipmentSlot === 'belt' && target.container === 'belt') {
          reject('Não é possível guardar o cinto nele mesmo.');
          return;
        }
      }
      const cell = placementCellFor(
        target.cell,
        session.grabOffsetX,
        session.grabOffsetY,
        meta.footprint,
        targetGrid,
      );
      if (
        !canPlaceFootprint(
          targetGrid,
          meta.footprint,
          cell.x,
          cell.y,
          defs,
        )
      ) {
        reject('O item não cabe nessa posição.');
        return;
      }

      if (meta.origin === 'weaponSlot') {
        if (target.container === 'container') {
          containerCommands.unequipToContainer({
            kind: 'weapon',
            slot: meta.weaponSlot,
            x: cell.x,
            y: cell.y,
          });
        } else {
          inventoryCommands.unequipWeapon(
            meta.weaponSlot,
            target.container,
            cell.x,
            cell.y,
          );
        }
      } else if (target.container === 'container') {
        containerCommands.unequipToContainer({
          kind: 'equipment',
          slot: meta.equipmentSlot,
          x: cell.x,
          y: cell.y,
        });
      } else {
        inventoryCommands.unequipEquipment(
          meta.equipmentSlot,
          target.container,
          cell.x,
          cell.y,
        );
      }
      emitUiSfx('ui_drop', 0.7);
      setSelection({ kind: 'container', instanceId: meta.instanceId });
      return;
    }

    // Origem em grade.
    if (!stashAvailable && (meta.source === 'stash' || target.container === 'stash')) {
      reject('Essa grade não está acessível agora.');
      return;
    }

    if (meta.source === target.container) {
      if (meta.source === 'container') {
        return;
      }
    }

    if (!transferBetweenGridsAllowed(meta.source, target.container)) {
      if (meta.source === 'container' || target.container === 'container') {
        reject('A caixa só troca itens com a mochila.');
      } else {
        reject('Essa grade não está acessível agora.');
      }
      return;
    }

    const sourceGrid = gridFor(meta.source);
    const targetGrid = gridFor(target.container);
    if (!sourceGrid || !targetGrid) {
      return;
    }

    const sourceItem = findGridItem(sourceGrid, meta.instanceId);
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

    const preserveWeaponSelection =
      selection?.kind === 'weapon' && meta.category === 'mod';
    if (!preserveWeaponSelection) {
      setSelection({
        kind: 'container',
        instanceId: sourceItem.instance.instanceId,
      });
    }

    if (meta.source === 'container' || target.container === 'container') {
      if (!containerGrid) {
        reject('Caixa indisponível.');
        return;
      }
      const direction =
        meta.source === 'container' ? 'toBackpack' : 'toContainer';
      containerCommands.moveContainerItem(
        direction,
        sourceItem.instance.instanceId,
        probe.cell.x,
        probe.cell.y,
      );
      emitUiSfx(probe.kind === 'merge' ? 'ui_sort' : 'ui_drop', 0.7);
      return;
    }

    const from: ContainerId = meta.source;
    const to: ContainerId = target.container;

    if (probe.kind === 'move' || probe.kind === 'merge') {
      if (
        from === to &&
        isSameCell(probe.cell, { x: sourceItem.x, y: sourceItem.y })
      ) {
        return;
      }

      inventoryCommands.moveItem(
        from,
        to,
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
      const moveFrom = move.from === 'source' ? from : to;
      const moveTo = move.to === 'source' ? from : to;
      inventoryCommands.moveItem(
        moveFrom,
        moveTo,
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
      setEquipmentHighlight(null);
      setModSocketHighlight(null);
      return;
    }

    if (
      inRaid &&
      isPointerOutsideFrame(frameRef?.current ?? null, session.x, session.y)
    ) {
      setDropTarget(null);
      setEquipmentHighlight(null);
      setModSocketHighlight(null);
      return;
    }

    const meta = session.meta;
    const slotTarget = findSlotTargetAtPoint(session.x, session.y);
    if (slotTarget) {
      setDropTarget(null);
      if (meta.origin === 'grid') {
        if (slotTarget.kind === 'modSocket') {
          setEquipmentHighlight(null);
          setModSocketHighlight(
            gridModDropAllowed(meta, slotTarget.slot) ? slotTarget.slot : null,
          );
        } else {
          setModSocketHighlight(null);
          const allowed = gridEquipmentDropAllowed(meta, slotTarget);
          setEquipmentHighlight(
            allowed
              ? slotTarget.kind === 'weaponSlot'
                ? { kind: 'weapon', slot: slotTarget.slot }
                : { kind: 'equipment', slot: slotTarget.slot }
              : null,
          );
        }
      } else {
        setEquipmentHighlight(null);
        setModSocketHighlight(null);
      }
      return;
    }

    setEquipmentHighlight(null);
    setModSocketHighlight(null);

    const target = findGridAtPoint(session.x, session.y);
    if (!target) {
      setDropTarget(null);
      return;
    }

    if (meta.origin !== 'grid') {
      setDropTarget(buildEquipmentGridPreview(session, target));
      return;
    }

    if (meta.source === 'container' && target.container === 'container') {
      setDropTarget(null);
      return;
    }

    const sourceGrid = gridFor(meta.source);
    const targetGrid = gridFor(target.container);
    if (!sourceGrid || !targetGrid) {
      setDropTarget(null);
      return;
    }

    const sourceItem = findGridItem(sourceGrid, meta.instanceId);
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
    const allowed = transferBetweenGridsAllowed(meta.source, target.container);
    setDropTarget({
      container: target.container,
      probe: allowed ? probe : { ...probe, kind: 'invalid' },
    });
    // O efeito acompanha o snapshot e o ponteiro; `findGridAtPoint` fecha sobre
    // state/beltGrid/containerGrid/size, todos presentes nas dependências.
  }, [
    defs,
    pointerDrag.session,
    size,
    state,
    beltGrid,
    containerGrid,
    stashAvailable,
    selection,
    frameRef,
    inRaid,
  ]);

  /* ---------------------------------------------------------------------- */
  /* Seleção resolvida a partir do snapshot (nunca guarda o item em si)      */
  /* ---------------------------------------------------------------------- */

  let resolved: ResolvedSelection | null = null;

  if (selection?.kind === 'container') {
    const containers: readonly [WorkspaceGridId, InventoryGridState | null][] = [
      ['backpack', state.backpack],
      ['belt', beltGrid],
      ['stash', stashAvailable ? state.stash : null],
      ['container', containerGrid],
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

  const emptyCopy = emptyStateCopy(resolved, stashAvailable, containerGrid !== null);

  /**
   * WP1.4: ação GUARDAR NO PET para itens da mochila. A elegibilidade usa o
   * mesmo guard do backend (`safeAcceptsInstance`) e a prévia de espaço usa a
   * matemática pura da grade — o backend revalida tudo de qualquer forma.
   */
  // P5.4: com o Pet bloqueado a ação nem existe — nenhuma seção/texto de cofre
  // aparece no painel de detalhes (nem o aviso de trava).
  const safeStore =
    petUnlocked &&
    resolved?.kind === 'container' &&
    resolved.container === 'backpack'
      ? (() => {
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

  /** P5.4: bloqueado ⇒ nunca há item "no cofre" selecionado; sem badge nem RETIRAR DO PET. */
  const safeItemSelected = petUnlocked && resolved?.kind === 'safe';

  /**
   * WP2.1 + P6.4: reparo disponível no Abrigo para itens duráveis na Stash,
   * Mochila, Cinto ou equipados (armas/armadura/capacete). Cofre e Caixa
   * ficam de fora da origem aceita pelo backend.
   */
  const repairView: RepairActionView | null = (() => {
    if (!allowRepair || !resolved?.item) {
      return null;
    }
    if (resolved.kind === 'safe') {
      return null;
    }
    if (resolved.kind === 'container' && resolved.container === 'container') {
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
      countGridDefQuantity(state.backpack, REPAIR_SCRAP_ITEM_ID) +
      (beltGrid ? countGridDefQuantity(beltGrid, REPAIR_SCRAP_ITEM_ID) : 0);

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
   * P5.12 + P6.4: descarga do carregador disponível para armas equipadas (slot
   * 0/1, ativa ou inativa), na mochila, no cinto ou na stash. Caixa e Cofre
   * Pet não suportam o comando — o botão nem é passado ao ItemDetails nesses
   * casos.
   */
  const canUnloadWeapon = Boolean(
    resolved?.item &&
      resolved.def?.category === 'weapon' &&
      (resolved.kind === 'weapon' ||
        (resolved.kind === 'container' &&
          (resolved.container === 'backpack' ||
            resolved.container === 'belt' ||
            resolved.container === 'stash'))),
  );

  const handleUnloadWeapon = () => {
    if (!resolved?.item || !canUnloadWeapon) {
      return;
    }
    if (resolved.kind === 'weapon') {
      inventoryCommands.unloadWeapon({
        source: 'weaponSlot',
        slot: resolved.weaponIndex,
      });
    } else if (
      resolved.kind === 'container' &&
      (resolved.container === 'backpack' ||
        resolved.container === 'belt' ||
        resolved.container === 'stash')
    ) {
      inventoryCommands.unloadWeapon({
        source: resolved.container,
        instanceId: resolved.item.instanceId,
      });
    }
    emitUiSfx('ui_click', 0.6);
  };

  /**
   * WP4.7 + P6.4: desmontagem diferenciada. Em campo (TAB) Mochila e Cinto
   * são elegíveis e a prévia usa `fieldDisassemblyAvailability` — sem
   * ferramenta com carga o botão aparece desabilitado com `REQUER MULTITOOL`.
   * Na Base as grades Mochila, Stash e Cinto são elegíveis, não há custo de
   * ferramenta e a prévia já traz o +20% de `baseDisassemblyYield`.
   * Categorias não conversíveis (munição, consumíveis, explosivos e loot)
   * continuam fora.
   */
  const scrapBonus = skillModifiers(state.progression?.allocated).disassemblyScrapBonus;
  const disassembly = (() => {
    if (!allowDisassemble || resolved?.kind !== 'container') {
      return null;
    }

    if (disassemblyMode === 'base') {
      if (resolved.container === 'container') {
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

    if (resolved.container !== 'backpack' && resolved.container !== 'belt') {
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
      source: resolved.container,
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
  const benchWeaponTarget = benchWeaponTargetFor(state, selection);

  /**
   * Acopla o mod em mãos no socket pedido. Usado pelos botões do painel do mod
   * e pelos sockets vazios da arma ativa (fluxo do antigo LoadoutPanel).
   */
  const handleAttachMod = (slot: EquipSlot) => {
    if (pointerDrag.consumeClickSuppression()) {
      return;
    }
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
  const handleFastMove = (source: WorkspaceGridId, instanceId: string) => {
    // P5.8: resolve o item de origem e sua definição para decidir entre
    // auto-equip (slot vazio) e o fast-move normal da grade.
    const sourceGrid =
      source === 'container'
        ? containerGrid
        : source === 'stash'
          ? state.stash
          : null;
    const sourceEntry = sourceGrid ? findGridItem(sourceGrid, instanceId) : null;
    const sourceDef = sourceEntry
      ? resolveItemDef(defs, sourceEntry.instance.defId)
      : null;
    const autoEquipSlot =
      sourceDef?.category === 'equipment' && sourceDef.equipment
        ? sourceDef.equipment.slot
        : null;
    const emptyWeaponSlot: WeaponSlotIndex | null =
      sourceDef?.category === 'weapon'
        ? state.loadout.weapons?.[0] == null
          ? 0
          : state.loadout.weapons?.[1] == null
            ? 1
            : null
        : null;

    // P5.7: com a Caixa aberta, Ctrl/Cmd+Clique alterna Caixa ↔ Mochila
    // mesmo na raid (o overlay de saque sempre permite esse fast-move).
    if (
      containerState &&
      (source === 'container' || source === 'backpack')
    ) {
      if (source === 'container') {
        // P5.8: auto-equip quando o slot correspondente está vazio (mesmo sem
        // mochila equipada); nunca cai na grade fantasma.
        if (autoEquipSlot && equipment[autoEquipSlot] === null) {
          fastMoveAtRef.current = Date.now();
          setSelection({ kind: 'equipment', slot: autoEquipSlot });
          containerCommands.equipFromContainer(
            instanceId,
            undefined,
            autoEquipSlot,
          );
          emitUiSfx('ui_drop', 0.7);
          return;
        }
        if (emptyWeaponSlot !== null) {
          fastMoveAtRef.current = Date.now();
          setSelection({ kind: 'weapon', index: emptyWeaponSlot });
          containerCommands.equipFromContainer(instanceId, emptyWeaponSlot);
          emitUiSfx('ui_drop', 0.7);
          return;
        }
        // Item comum ou slot ocupado sem mochila equipada: o backend recusaria
        // `toBackpack` contra a grade oculta; avisa localmente sem emitir.
        if (!backpackEquipped || equipment.backpack === null) {
          reject('Equipe uma mochila antes de guardar itens.');
          return;
        }
      }

      const direction =
        source === 'container' ? 'toBackpack' : 'toContainer';
      const limits = containerInventoryWeightLimits(state, defs);
      const plan = planFastContainerMove({
        direction,
        instanceId,
        container: containerState.grid,
        backpack: state.backpack,
        backpackWeightKg: gridWeightKg(state.backpack, defs),
        beltWeightKg: limits.beltWeightKg,
        equippedWeightKg: limits.equippedWeightKg,
        backpackMaxWeightKg: limits.maxCarryLimitKg,
        defs,
      });
      if (plan.kind === 'invalid' || (plan.kind === 'auto' && plan.reason)) {
        reject(dropRejectionMessage(plan.reason, limits.maxCarryLimitKg));
        return;
      }
      fastMoveAtRef.current = Date.now();
      setSelection({ kind: 'container', instanceId });
      containerCommands.moveContainerItem(direction, instanceId);
      emitUiSfx('ui_drop', 0.7);
      return;
    }

    if (source === 'container') {
      reject('Caixa indisponível.');
      return;
    }

    if (!allowFastMove) {
      return;
    }

    const target: ContainerId =
      source === 'stash' ? 'backpack' : source === 'belt' ? 'stash' : 'stash';
    if (!stashAvailable && (source === 'stash' || target === 'stash')) {
      reject('Essa grade não está acessível agora.');
      return;
    }

    // P5.8: Cinto/Stash → slot vazio equipa em vez de mover para a mochila.
    // Respeita `allowFastMove` e a disponibilidade da Stash acima.
    if (source === 'stash') {
      if (autoEquipSlot && equipment[autoEquipSlot] === null) {
        fastMoveAtRef.current = Date.now();
        setSelection({ kind: 'equipment', slot: autoEquipSlot });
        inventoryCommands.equipEquipment(instanceId, autoEquipSlot);
        emitUiSfx('ui_drop', 0.7);
        return;
      }
      if (emptyWeaponSlot !== null) {
        fastMoveAtRef.current = Date.now();
        setSelection({ kind: 'weapon', index: emptyWeaponSlot });
        inventoryCommands.equipWeapon(instanceId, emptyWeaponSlot);
        emitUiSfx('ui_drop', 0.7);
        return;
      }
    }

    fastMoveAtRef.current = Date.now();
    setSelection({ kind: 'container', instanceId });
    inventoryCommands.moveItem(source, target, instanceId);
    emitUiSfx('ui_drop', 0.7);
  };

  const handleItemPointerDown = (
    item: GridItem,
    source: WorkspaceGridId,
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
        origin: 'grid',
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

  /** P5.7: inicia drag de arma/vestível a partir do EquipmentStrip. */
  const handleSlotPointerDown = (
    entry: EquipmentStripEntry,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (event.button !== 0 || !entry.item) {
      return;
    }
    const def = resolveItemDef(defs, entry.item.defId);
    const footprint = itemFootprint(def);
    const base = {
      instanceId: entry.item.instanceId,
      defId: def?.id ?? entry.item.defId,
      name: def?.name ?? entry.item.defId,
      category: def?.category ?? null,
      quantity: entry.item.quantity,
      footprint,
      weightLabel: formatWeightKg(instanceWeightKg(entry.item, defs)),
    };
    emitUiSfx('ui_drag', 0.5);
    if (entry.kind === 'weapon' && entry.weaponIndex !== null) {
      pointerDrag.beginDrag(
        event,
        { ...base, origin: 'weaponSlot', weaponSlot: entry.weaponIndex },
        { x: 0, y: 0 },
      );
      return;
    }
    if (entry.kind === 'wearable' && entry.slot !== null) {
      pointerDrag.beginDrag(
        event,
        { ...base, origin: 'equipmentSlot', equipmentSlot: entry.slot },
        { x: 0, y: 0 },
      );
    }
  };

  /** P5.7: inicia drag de um mod acoplado no socket da arma selecionada. */
  const handleModSocketPointerDown = (
    slot: EquipSlot,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    if (event.button !== 0) {
      return;
    }
    const bench = benchWeaponTargetFor(state, selection);
    if (!bench) {
      return;
    }
    const mod = bench.weapon.mods?.[slot];
    if (!mod) {
      return;
    }
    const def = resolveItemDef(defs, mod.defId);
    const footprint = itemFootprint(def);
    emitUiSfx('ui_drag', 0.5);
    pointerDrag.beginDrag(
      event,
      {
        origin: 'modSocket',
        modSlot: slot,
        weaponSlot: bench.weaponSlot,
        instanceId: mod.instanceId,
        defId: def?.id ?? mod.defId,
        name: def?.name ?? mod.defId,
        category: def?.category ?? null,
        quantity: mod.quantity,
        footprint,
        weightLabel: formatWeightKg(instanceWeightKg(mod, defs)),
      },
      { x: 0, y: 0 },
    );
  };

  const handleMoveTo = (to: ContainerId | 'container') => {
    if (!resolved || resolved.kind !== 'container') {
      return;
    }
    if (resolved.container === 'container' || to === 'container') {
      if (!containerGrid) {
        reject('Caixa indisponível.');
        return;
      }
      if (resolved.container === 'container' && to === 'backpack') {
        containerCommands.moveContainerItem(
          'toBackpack',
          resolved.item.instanceId,
        );
        emitUiSfx('ui_drop', 0.7);
        return;
      }
      if (resolved.container === 'backpack' && to === 'container') {
        containerCommands.moveContainerItem(
          'toContainer',
          resolved.item.instanceId,
        );
        emitUiSfx('ui_drop', 0.7);
        return;
      }
      reject('A caixa só troca itens com a mochila.');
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

  /**
   * WP2/P5.5: clicar em célula vazia apenas deseleciona o item — nunca move.
   * Arraste e Ctrl+Clique continuam sendo os caminhos de movimentação.
   */
  const handleEmptyCellClick = () => {
    if (pointerDrag.consumeClickSuppression() || consumeFastMoveClick()) {
      return;
    }
    setSelection(null);
  };

  const dragSession = pointerDrag.session;
  const dragActive = Boolean(dragSession?.active);
  const outsideInRaid =
    dragActive &&
    inRaid &&
    Boolean(dragSession) &&
    isPointerOutsideFrame(
      frameRef?.current ?? null,
      dragSession?.x ?? 0,
      dragSession?.y ?? 0,
    );
  const ghostKind = dropTarget?.probe.kind ?? 'neutral';

  const previewFor = (container: WorkspaceGridId): CellPreview | null => {
    if (!dropTarget || dropTarget.container !== container) {
      return null;
    }

    return {
      cell: dropTarget.probe.cell,
      footprint: dropTarget.probe.footprint,
      kind: dropTarget.probe.kind,
    };
  };

  const gridHandlers = (container: WorkspaceGridId) => ({
    onSelectItem: handleSelectItem,
    onItemDoubleClick: handleItemDoubleClick,
    onItemPointerDown: (item: GridItem, event: ReactPointerEvent<HTMLButtonElement>) =>
      handleItemPointerDown(item, container, event),
    onCellClick: handleEmptyCellClick,
  });

  const draggingIdFor = (container: WorkspaceGridId): string | null =>
    dragSession?.meta.origin === 'grid' &&
    dragSession.meta.source === container
      ? dragSession.meta.instanceId
      : null;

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
      accent="cyan"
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
        backpackEquipped && stashAvailable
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
        draggingInstanceId={draggingIdFor('backpack')}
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
        draggingInstanceId={draggingIdFor('belt')}
        dropGridId="belt"
        preview={previewFor('belt')}
        emptyMessage="CINTO VAZIO"
        {...gridHandlers('belt')}
      />
    </StoragePanel>
  ) : null;

  const caixaBlock = containerState ? (
    <StoragePanel
      title="CAIXA"
      suffix={containerState.title}
      accent="amber"
      badge="SAQUE"
      grid={containerState.grid}
      defs={defs}
      className="min-w-0"
    >
      <InventoryGrid
        grid={containerState.grid}
        defs={defs}
        cellSize={size}
        label="CAIXA"
        showHeader={false}
        selectedInstanceId={
          resolved?.kind === 'container' && resolved.container === 'container'
            ? resolved.item.instanceId
            : null
        }
        draggingInstanceId={draggingIdFor('container')}
        dropGridId="container"
        preview={previewFor('container')}
        emptyMessage="CAIXA VAZIA"
        {...gridHandlers('container')}
      />
    </StoragePanel>
  ) : null;

  // P5.4: o Cofre Pet inteiro (inclusive o placeholder bloqueado) só existe
  // depois que o Mini-Drone é fabricado.
  const safeBlock = petUnlocked ? (
    <PetSafePanel
      grid={safeGrid}
      defs={defs}
      cellSize={size}
      selectedInstanceId={
        resolved?.kind === 'safe' ? resolved.item.instanceId : null
      }
      onSelectItem={handleSelectSafeItem}
    />
  ) : null;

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
              if (pointerDrag.consumeClickSuppression()) {
                return;
              }
              // Semântica antiga do loadout: clicar num card ativa o slot (troca
              // 1/2) e seleciona a arma nos detalhes.
              inventoryCommands.switchWeapon(index);
              const weapon =
                state.loadout.weapons[index] ??
                (index === activeWeaponSlot ? activeWeapon : null);
              setSelection(weapon ? { kind: 'weapon', index } : null);
            }}
            onSelectEquipment={(slot) => {
              if (pointerDrag.consumeClickSuppression()) {
                return;
              }
              setSelection({ kind: 'equipment', slot });
            }}
            onSlotPointerDown={handleSlotPointerDown}
            dropHighlight={equipmentHighlight}
          />
          <ThinWeightBar weight={state.weight} />
        </aside>

        <div className="flex min-w-0 flex-col justify-start gap-3 lg:justify-center">
          {caixaBlock}
          {containerState && (
            <div
              role="separator"
              aria-label="Seu equipamento"
              className="flex items-center gap-2"
            >
              <span aria-hidden className="h-px flex-1 bg-line/80" />
              <span className="shrink-0 text-[9px] tracking-[0.22em] text-muted">
                SEU EQUIPAMENTO
              </span>
              <span aria-hidden className="h-px flex-1 bg-line/80" />
            </div>
          )}
          {safeBlock}
          {beltBlock}
          {backpackBlock}

          {stashAvailable && (
            <StoragePanel
              title="STASH"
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
                draggingInstanceId={draggingIdFor('stash')}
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
            moveTargets={(() => {
              if (resolved?.kind !== 'container') {
                return [];
              }
              if (resolved.container === 'container') {
                return containerGrid ? (['backpack'] as const) : [];
              }
              const base = moveTargetsFor(resolved.container, {
                beltAvailable,
                stashAvailable,
              }).filter(
                (target) =>
                  target !== 'belt' || beltAcceptsInstance(resolved.item, defs),
              );
              if (containerGrid && resolved.container === 'backpack') {
                return ['container', ...base];
              }
              return base;
            })()}
            onMove={handleMoveTo}
            onEquip={(slot) => {
              if (!resolved?.item) {
                return;
              }
              const index = slot ?? activeWeaponSlot;
              if (resolved.container === 'container') {
                if (!containerGrid) {
                  reject('Caixa indisponível.');
                  return;
                }
                containerCommands.equipFromContainer(
                  resolved.item.instanceId,
                  index,
                );
              } else {
                inventoryCommands.equipWeapon(resolved.item.instanceId, index);
              }
              // Seleção otimista: o card do slot mostra a arma assim que o
              // snapshot chega; se o backend recusar, o card continua vazio.
              setSelection({ kind: 'weapon', index });
            }}
            onEquipEquipment={(slot) => {
              if (!resolved?.item) {
                return;
              }
              if (resolved.container === 'container') {
                if (!containerGrid) {
                  reject('Caixa indisponível.');
                  return;
                }
                containerCommands.equipFromContainer(
                  resolved.item.instanceId,
                  undefined,
                  slot,
                );
              } else {
                inventoryCommands.equipEquipment(resolved.item.instanceId, slot);
              }
              setSelection({ kind: 'equipment', slot });
            }}
            onUnequipEquipment={(slot) => {
              const item = resolved?.item;
              inventoryCommands.unequipEquipment(slot);
              if (item) {
                setSelection({ kind: 'container', instanceId: item.instanceId });
              }
            }}
            inRaid={!stashAvailable}
            onDropEquippedWeapon={() => {
              inventoryCommands.dropEquippedWeapon(
                selectedWeaponIndex ?? activeWeaponSlot,
              );
              setSelection(null);
            }}
            onDropEquippedEquipment={(slot) => {
              inventoryCommands.dropEquippedEquipment(slot);
              setSelection(null);
            }}
            dropEquipmentNeedsConfirm={
              selectedEquipmentSlot === 'backpack'
                ? state.backpack.items.length > 0
                : selectedEquipmentSlot === 'belt'
                  ? (beltGrid?.items.length ?? 0) > 0
                  : false
            }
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
                ? (slot: EquipSlot) => {
                    if (pointerDrag.consumeClickSuppression()) {
                      return;
                    }
                    inventoryCommands.detachMod(slot);
                  }
                : undefined
            }
            onModSocketPointerDown={
              benchWeaponTarget ? handleModSocketPointerDown : undefined
            }
            onUnloadWeapon={canUnloadWeapon ? handleUnloadWeapon : undefined}
            dropHighlightModSlot={modSocketHighlight}
            onUnequip={() => {
              const item = resolved?.item;
              inventoryCommands.unequipWeapon(
                selectedWeaponIndex ?? activeWeaponSlot,
              );
              if (item) {
                setSelection({ kind: 'container', instanceId: item.instanceId });
              }
            }}
            discardable={
              selectedContainer !== null && selectedContainer !== 'container'
            }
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
          footprint={dragSession.meta.footprint}
          kind={ghostKind}
          dropToGround={outsideInRaid}
        />
      )}
    </div>
  );
}

/** Título/hint do painel de detalhes quando não há item selecionado. */
function emptyStateCopy(
  resolved: ResolvedSelection | null,
  stashAvailable: boolean,
  hasContainer: boolean,
): {
  readonly title: string;
  readonly hint: string;
} {
  if (!resolved) {
    return {
      title: 'SELECIONE UM ITEM',
      hint: stashAvailable
        ? 'Clique em um item da mochila, do cinto ou da stash para inspecionar e agir.'
        : hasContainer
          ? 'Clique em um item da mochila, do cinto ou da caixa para inspecionar e agir.'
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
