/**
 * Inventário real da Etapa 2 (WP5) com loadout de duas armas.
 *
 * Mantém stash 12×8, mochila 8×6, dois slots de arma (0/1) e mods, implementa
 * `InventoryPort` e executa os comandos `cmd:*` de inventário do Event Bus.
 *
 * Regras centrais:
 * - A mochila aceita até 40 kg (ratio 1,0) e rejeita acima de 48 kg (ratio 1,2).
 * - Loot/pickup entra por `addLoot` (funde pilhas); dividir usa `splitStack`
 *   na matemática pura.
 * - Morte perde a mochila e restaura o kit inicial; stash, armas e mods ficam.
 * - Save v3 persiste stash, loadout, mochila e `raidWasActive` (D14).
 * - v0.3.1: `setStashAvailable(false)` trava a stash durante a incursão;
 *   todo comando que moveria itens de/para ela é recusado sem mutação.
 *
 * Não importa Phaser: o `GameBus` é a única ponte de I/O.
 */
import type { ToastPayload } from '../../shared/events';
import { GameBus, gameBus } from '../../shared/gameBus';
import {
  BACKPACK_GRID,
  ITEM_DEFS,
  MAX_CARRY_WEIGHT_KG,
  MAX_WEIGHT_RATIO,
  getItemDef,
} from '../../shared/items';
import type {
  AmmoType,
  EquipSlot,
  GridItem,
  InventoryGrid,
  ItemDef,
  ItemId,
  ItemInstance,
} from '../../shared/items';
import {
  addItem,
  autoPlace,
  canPlace,
  findItem,
  itemWeight,
  moveItem as moveGridItem,
  placeItem,
  removeItem,
  sumGridWeight,
} from '../../shared/inventoryMath';
import type { SaveData } from '../../shared/persistence';
import {
  INITIAL_BACKPACK_KIT,
  SAVE_VERSION,
  createDefaultSave,
} from '../../shared/persistence';
import type { InventoryPort } from '../../shared/ports';
import {
  BASIC_KIT,
  buildBasicKitGrant,
  type BasicKitGrant,
} from '../../shared/raid';
import type {
  InventorySummary,
  InventoryUiState,
  WeaponHudState,
  WeaponSlotHud,
  WeaponSlotIndex,
} from '../../shared/state';
import { getModDef, getWeaponDef } from '../../shared/weapons';
import type { SaveSink } from './SaveSystem';
import { getWeightBand, kgToWeightRatio } from './WeightSystem';

const EQUIP_SLOTS: readonly EquipSlot[] = ['muzzle', 'optic', 'underbarrel', 'magazine'];
const WEIGHT_EPSILON = 1e-9;

function emptyWeaponSlot(): WeaponSlotHud {
  return {
    name: null,
    ammoInMagazine: 0,
    magazineSize: 0,
    reserveAmmo: 0,
    attachedMods: { muzzle: null, optic: null, underbarrel: null, magazine: null },
  };
}

/** Prefere o índice pedido; se estiver vazio, cai no primeiro slot ocupado. */
function resolveActiveIndex(
  weapons: readonly [ItemInstance | null, ItemInstance | null],
  preferred: WeaponSlotIndex,
): WeaponSlotIndex {
  if (weapons[preferred]) {
    return preferred;
  }
  if (weapons[0]) {
    return 0;
  }
  if (weapons[1]) {
    return 1;
  }
  return preferred;
}

/** Dados voláteis que o WeaponSystem conhece e o HUD precisa exibir. */
export interface WeaponHudRuntime {
  readonly ammoInMagazine?: number;
  readonly magazineSize?: number;
  readonly reloading?: boolean;
  readonly spreadDeg?: number;
}

export interface InventorySystemOptions {
  readonly bus?: GameBus;
  /** Save já carregado (`SaveSystem.load()`); default = `createDefaultSave()`. */
  readonly initialSave?: SaveData;
  /** Destino do autosave do stash/loadout. */
  readonly saveSink?: SaveSink | null;
  /** Disparado sempre que o peso da mochila muda (WP9 liga no player). */
  readonly onWeightRatioChanged?: (ratio: number) => void;
  /**
   * Executa o efeito do consumível/explosivo. Devolver `false` cancela o
   * consumo (ex.: medkit com HP cheio).
   */
  readonly onUseItem?: (instance: ItemInstance, def: ItemDef) => boolean;
  readonly nextInstanceId?: () => string;
  readonly now?: () => Date;
}

function isEquipSlot(value: string): value is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(value);
}

function isWeaponSlotIndex(value: unknown): value is WeaponSlotIndex {
  return value === 0 || value === 1;
}

function cloneInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = {
    instanceId: instance.instanceId,
    defId: instance.defId,
    quantity: instance.quantity,
  };

  if (instance.mods) {
    const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
    for (const slot of EQUIP_SLOTS) {
      const mod = instance.mods[slot];
      if (mod) {
        mods[slot] = cloneInstance(mod);
      }
    }
    clone.mods = mods;
  }

  return clone;
}

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map((entry): GridItem => ({
      instance: cloneInstance(entry.instance),
      x: entry.x,
      y: entry.y,
    })),
  };
}

function emptyModSlots(): Record<EquipSlot, ItemInstance | null> {
  return { muzzle: null, optic: null, underbarrel: null, magazine: null };
}

export class InventorySystem implements InventoryPort {
  private readonly bus: GameBus;
  private readonly saveSink: SaveSink | null;
  private readonly onWeightRatioChanged: ((ratio: number) => void) | undefined;
  private readonly onUseItem: ((instance: ItemInstance, def: ItemDef) => boolean) | undefined;
  private readonly idFactory: (() => string) | undefined;
  private readonly now: () => Date;
  private readonly unsubscribers: (() => void)[] = [];
  private readonly usedIds = new Set<string>();

  private stash: InventoryGrid;
  private backpack: InventoryGrid;
  private weapons: [ItemInstance | null, ItemInstance | null];
  private activeIndex: WeaponSlotIndex;
  private revision = 0;
  private nextId = 0;
  /** `true` enquanto a run está ativa; persiste no save v3 (D14). */
  private raidWasActive = false;
  /**
   * v0.3.1: `false` durante a incursão (e ao voltar ao jogo), `true` no
   * abrigo e na sala de teste. Com a stash travada, todo comando que moveria
   * itens de/para ela é recusado antes de qualquer mutação.
   */
  private stashAvailable = true;

  constructor(options: InventorySystemOptions = {}) {
    this.bus = options.bus ?? gameBus;
    this.saveSink = options.saveSink ?? null;
    this.onWeightRatioChanged = options.onWeightRatioChanged;
    this.onUseItem = options.onUseItem;
    this.idFactory = options.nextInstanceId;
    this.now = options.now ?? ((): Date => new Date());

    const initialSave = options.initialSave ?? createDefaultSave({ now: this.now });
    this.stash = {
      width: initialSave.stash.width,
      height: initialSave.stash.height,
      items: initialSave.stash.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    this.weapons = [
      initialSave.loadout.weapons[0]
        ? cloneInstance(initialSave.loadout.weapons[0])
        : null,
      initialSave.loadout.weapons[1]
        ? cloneInstance(initialSave.loadout.weapons[1])
        : null,
    ];
    this.activeIndex = resolveActiveIndex(
      this.weapons,
      initialSave.loadout.activeIndex,
    );

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    for (const weapon of this.weapons) {
      if (weapon) {
        this.collectInstanceIds(weapon);
      }
    }

    // v0.3: a mochila é persistente. Boot carrega a grade do save (v3);
    // um `SaveData` legado sem `backpack` cai no kit inicial de sessão.
    this.backpack = initialSave.backpack
      ? {
          width: initialSave.backpack.width,
          height: initialSave.backpack.height,
          items: initialSave.backpack.items.map((entry): GridItem => ({
            instance: cloneInstance(entry.instance),
            x: entry.x,
            y: entry.y,
          })),
        }
      : this.createInitialBackpack();
    this.raidWasActive = initialSave.raidWasActive ?? false;

    for (const entry of this.backpack.items) {
      this.collectInstanceIds(entry.instance);
    }

    this.unsubscribers.push(
      this.bus.on('cmd:moveItem', (payload) => {
        // O cinto (v0.3.2) entra no backend no WP1; até lá, comandos que o
        // envolvem são ignorados aqui em vez de quebrar a tipagem do payload.
        if (payload.from === 'belt' || payload.to === 'belt') {
          return;
        }
        this.moveItem(payload.from, payload.to, payload.instanceId, payload.x, payload.y);
      }),
      this.bus.on('cmd:equipWeapon', (payload) => {
        this.equipWeapon(payload.instanceId, payload.slot);
      }),
      this.bus.on('cmd:unequipWeapon', (payload) => {
        this.unequipWeapon(payload.slot);
      }),
      this.bus.on('cmd:switchWeapon', (payload) => {
        this.switchWeapon(payload.index);
      }),
      this.bus.on('cmd:attachMod', (payload) => {
        this.attachMod(payload.instanceId, payload.slot);
      }),
      this.bus.on('cmd:detachMod', (payload) => {
        this.detachMod(payload.slot);
      }),
      this.bus.on('cmd:useItem', (payload) => {
        this.useItem(payload.instanceId);
      }),
      this.bus.on('cmd:discardItem', (payload) => {
        // Descarte a partir do cinto também é do WP1 (v0.3.2).
        if (payload.from === 'belt') {
          return;
        }
        this.discardItem(payload.from, payload.instanceId);
      }),
      this.bus.on('cmd:requestBasicKit', () => {
        this.requestBasicKit();
      }),
      this.bus.on('cmd:resetSave', () => {
        this.resetSave();
      }),
    );

    this.publishInventory();
    this.notifyWeight();
  }

  /** Remove os listeners dos comandos (reset de cena/dispose). */
  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* InventoryPort                                                           */
  /* ---------------------------------------------------------------------- */

  countAmmo(type: AmmoType): number {
    let total = 0;

    for (const entry of this.backpack.items) {
      const def = getItemDef(entry.instance.defId);
      if (def?.ammoType === type) {
        total += entry.instance.quantity;
      }
    }

    return total;
  }

  consumeAmmo(type: AmmoType, amount: number): boolean {
    if (!Number.isInteger(amount) || amount <= 0 || this.countAmmo(type) < amount) {
      return false;
    }

    let remaining = amount;
    const nextItems: GridItem[] = [];

    for (const entry of this.backpack.items) {
      if (remaining <= 0) {
        nextItems.push(entry);
        continue;
      }

      const def = getItemDef(entry.instance.defId);
      if (def?.ammoType !== type) {
        nextItems.push(entry);
        continue;
      }

      const taken = Math.min(entry.instance.quantity, remaining);
      entry.instance.quantity -= taken;
      remaining -= taken;

      if (entry.instance.quantity > 0) {
        nextItems.push(entry);
      }
    }

    this.backpack.items = nextItems;
    this.commit(true, false);
    return true;
  }

  addLoot(defId: ItemId, quantity: number): boolean {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return false;
    }

    const def = getItemDef(defId);
    if (!def) {
      return false;
    }

    const simulated = cloneGrid(this.backpack);
    const leftover = this.addQuantityToGrid(simulated, defId, quantity);
    if (leftover > 0) {
      return false;
    }

    if (this.exceedsWeightLimit(sumGridWeight(simulated, ITEM_DEFS))) {
      return false;
    }

    this.backpack = simulated;
    this.commit(true, false);
    return true;
  }

  getEquippedWeapon(): ItemInstance | null {
    return this.weapons[this.activeIndex];
  }

  getWeaponSlots(): readonly [ItemInstance | null, ItemInstance | null] {
    return [this.weapons[0], this.weapons[1]];
  }

  getActiveWeaponSlot(): WeaponSlotIndex {
    return this.activeIndex;
  }

  getAttachedMods(): Readonly<Record<EquipSlot, ItemInstance | null>> {
    const slots = emptyModSlots();
    const mods = this.getEquippedWeapon()?.mods;

    if (mods) {
      for (const slot of EQUIP_SLOTS) {
        slots[slot] = mods[slot] ?? null;
      }
    }

    return slots;
  }

  /* ---------------------------------------------------------------------- */
  /* Comandos de inventário                                                  */
  /* ---------------------------------------------------------------------- */

  moveItem(
    from: 'stash' | 'backpack',
    to: 'stash' | 'backpack',
    instanceId: string,
    x?: number,
    y?: number,
  ): boolean {
    // v0.3.1: com a stash travada, qualquer movimento que a envolva é
    // recusado — inclusive reorganizar dentro dela — sem tocar nas grades.
    if (!this.stashAvailable && (from === 'stash' || to === 'stash')) {
      this.stashLockedToast();
      return false;
    }

    if (from === to) {
      const grid = from === 'stash' ? this.stash : this.backpack;

      // Destino ocupado por outro item: tenta a troca atômica antes do move.
      const swap = this.trySwapInGrid(grid, instanceId, x, y);
      if (swap === 'no-space') {
        this.toast('warning', 'Não cabe nessa posição.');
        return false;
      }
      if (swap === 'ok') {
        this.commit(false, from === 'stash');
        return true;
      }

      if (!moveGridItem(grid, grid, instanceId, x, y)) {
        this.toast('warning', 'Não cabe nessa posição.');
        return false;
      }

      const stashChanged = from === 'stash';
      this.commit(false, stashChanged);
      return true;
    }

    if (to === 'backpack') {
      const entry = findItem(this.stash, instanceId);
      if (!entry) {
        this.toast('error', 'Item não encontrado na stash.');
        return false;
      }

      const projectedWeight =
        sumGridWeight(this.backpack, ITEM_DEFS) + itemWeight(entry.instance, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight)) {
        this.toast('warning', 'Peso máximo da mochila excedido (48 kg).');
        return false;
      }

      const hasTarget = x !== undefined && y !== undefined;
      const fits = hasTarget
        ? canPlace(this.backpack, entry.instance, x, y)
        : autoPlace(this.backpack, entry.instance) !== null;

      if (!fits || !moveGridItem(this.stash, this.backpack, instanceId, x, y)) {
        this.toast('warning', 'Não há espaço na mochila.');
        return false;
      }

      this.commit(true, true);
      return true;
    }

    if (!moveGridItem(this.backpack, this.stash, instanceId, x, y)) {
      this.toast('warning', 'Não há espaço na stash.');
      return false;
    }

    this.commit(true, true);
    return true;
  }

  /**
   * Equipa uma arma em um dos dois slots.
   *
   * - Se a arma já estiver equipada, apenas ativa o slot dela.
   * - Sem `slot`: usa o ativo se vazio, senão o primeiro vazio, senão substitui
   *   a arma do slot ativo.
   * - A arma substituída volta para o mesmo container de origem da nova; se não
   *   couber, tenta o outro (mochila/stash) e aborta sem alterar nada se nenhum
   *   comportar.
   */
  equipWeapon(instanceId: string, slot?: WeaponSlotIndex): boolean {
    if (slot !== undefined && !isWeaponSlotIndex(slot)) {
      this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
      return false;
    }

    const equippedAt = this.findEquippedWeaponSlot(instanceId);
    if (equippedAt !== null) {
      if (this.activeIndex !== equippedAt) {
        this.activeIndex = equippedAt;
        this.commit(false, true);
      }
      return true;
    }

    const backpackEntry = findItem(this.backpack, instanceId);
    const stashEntry = backpackEntry ? undefined : findItem(this.stash, instanceId);
    const entry = backpackEntry ?? stashEntry;
    const fromBackpack = backpackEntry !== undefined;

    if (!entry) {
      this.toast('error', 'Arma não encontrada no inventário.');
      return false;
    }

    // v0.3.1: equipar puxando da stash é mover a arma para fora dela.
    if (!fromBackpack && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'weapon' || !getWeaponDef(entry.instance.defId)) {
      this.toast('error', 'O item selecionado não é uma arma.');
      return false;
    }

    const target: WeaponSlotIndex =
      slot ??
      (this.weapons[this.activeIndex] === null
        ? this.activeIndex
        : this.weapons[0] === null
          ? 0
          : this.weapons[1] === null
            ? 1
            : this.activeIndex);

    const previousWeapon = this.weapons[target];
    const sourceContainer: 'backpack' | 'stash' = fromBackpack ? 'backpack' : 'stash';
    const sourceGrid = fromBackpack ? this.backpack : this.stash;
    const simulatedSource = cloneGrid(sourceGrid);

    if (!removeItem(simulatedSource, instanceId)) {
      this.toast('error', 'Arma não encontrada no inventário.');
      return false;
    }

    let previousTarget: 'backpack' | 'stash' | null = null;
    let otherGrid: InventoryGrid | null = null;

    if (previousWeapon) {
      const sameContainer = this.storeWeaponIfPossible(
        sourceContainer,
        previousWeapon,
        simulatedSource,
      );
      if (sameContainer) {
        // Reatribui porque o helper devolve uma grade clonada já com a arma.
        if (fromBackpack) {
          this.backpack = sameContainer;
        } else {
          this.stash = sameContainer;
        }
        previousTarget = sourceContainer;
      } else {
        const fallbackContainer: 'backpack' | 'stash' = fromBackpack
          ? 'stash'
          : 'backpack';

        // Stash travada não é destino válido para a arma substituída.
        if (fallbackContainer === 'stash' && !this.stashAvailable) {
          this.toast(
            'warning',
            'Sem espaço na mochila para guardar a arma substituída.',
          );
          return false;
        }

        const fallbackGrid = fromBackpack ? this.stash : this.backpack;
        const stored = this.storeWeaponIfPossible(
          fallbackContainer,
          previousWeapon,
          fallbackGrid,
        );

        if (!stored) {
          this.toast(
            'warning',
            'Sem espaço na mochila ou na stash para guardar a arma substituída.',
          );
          return false;
        }

        otherGrid = stored;
        previousTarget = fallbackContainer;
      }
    }

    // Só comita depois de todas as simulações darem certo (atomicidade).
    if (previousTarget === sourceContainer) {
      // A grade de origem já foi atribuída acima.
    } else {
      if (fromBackpack) {
        this.backpack = simulatedSource;
      } else {
        this.stash = simulatedSource;
      }

      if (otherGrid) {
        if (fromBackpack) {
          this.stash = otherGrid;
        } else {
          this.backpack = otherGrid;
        }
      }
    }

    this.weapons[target] = entry.instance;
    this.activeIndex = target;

    const weightChanged = fromBackpack || previousTarget === 'backpack';
    this.commit(weightChanged, true);
    return true;
  }

  /**
   * Remove a arma do slot informado (padrão: ativo) para a mochila; se não
   * couber, tenta a stash. Sem espaço nos dois, aborta e mantém o loadout.
   */
  unequipWeapon(slot?: WeaponSlotIndex): boolean {
    if (slot !== undefined && !isWeaponSlotIndex(slot)) {
      this.toast('error', `Slot de arma inválido: ${String(slot)}.`);
      return false;
    }

    const target = slot ?? this.activeIndex;
    const weapon = this.weapons[target];
    if (!weapon) {
      this.toast('info', 'Nenhuma arma equipada nesse slot.');
      return false;
    }

    const backpackCandidate = this.storeWeaponIfPossible(
      'backpack',
      weapon,
      this.backpack,
    );
    if (backpackCandidate) {
      this.backpack = backpackCandidate;
      this.weapons[target] = null;
      if (this.activeIndex === target) {
        this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
      }
      this.commit(true, true);
      return true;
    }

    // v0.3.1: com a stash travada, o desequipamento só pode ir para a mochila.
    if (this.stashAvailable) {
      const stashCandidate = this.storeWeaponIfPossible(
        'stash',
        weapon,
        this.stash,
      );
      if (stashCandidate) {
        this.stash = stashCandidate;
        this.weapons[target] = null;
        if (this.activeIndex === target) {
          this.activeIndex = resolveActiveIndex(this.weapons, this.activeIndex);
        }
        this.commit(false, true);
        return true;
      }

      this.toast(
        'warning',
        'Sem espaço na mochila ou na stash para guardar a arma.',
      );
      return false;
    }

    this.toast('warning', 'Sem espaço na mochila para guardar a arma.');
    return false;
  }

  /** Troca o slot ativo; só aceita um slot com arma. Peso e conteúdo não mudam. */
  switchWeapon(index: WeaponSlotIndex): boolean {
    if (!isWeaponSlotIndex(index)) {
      this.toast('error', `Slot de arma inválido: ${String(index)}.`);
      return false;
    }

    if (!this.weapons[index]) {
      this.toast('info', `Slot ${index + 1} está vazio.`);
      return false;
    }

    if (this.activeIndex === index) {
      return true;
    }

    this.activeIndex = index;
    this.commit(false, true);
    return true;
  }

  attachMod(instanceId: string, slot: EquipSlot): boolean {
    const weapon = this.getEquippedWeapon();
    if (!weapon) {
      this.toast('error', 'Equipe uma arma antes de acoplar mods.');
      return false;
    }

    if (!isEquipSlot(slot)) {
      this.toast('error', `Slot de mod inválido: ${String(slot)}.`);
      return false;
    }

    const backpackEntry = findItem(this.backpack, instanceId);
    const stashEntry = backpackEntry ? undefined : findItem(this.stash, instanceId);
    const entry = backpackEntry ?? stashEntry;
    if (!entry) {
      this.toast('error', 'Mod não encontrado no inventário.');
      return false;
    }

    // v0.3.1: acoplar um mod que está na stash o move para a arma — recusado.
    if (!backpackEntry && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'mod') {
      this.toast('error', 'O item selecionado não é um mod.');
      return false;
    }

    const modDef = getModDef(entry.instance.defId);
    if (!modDef) {
      this.toast('error', `Mod desconhecido: ${entry.instance.defId}.`);
      return false;
    }

    if (modDef.slot !== slot) {
      this.toast('error', `${def.name} não encaixa no slot ${slot}.`);
      return false;
    }

    const previousMod = weapon.mods?.[slot] ?? null;
    const simulated = cloneGrid(this.backpack);

    if (backpackEntry) {
      const removed = removeItem(simulated, instanceId);
      if (!removed) {
        return false;
      }
    }

    if (previousMod) {
      const result = addItem(simulated, previousMod);
      if (result.remainingQuantity > 0) {
        this.toast('warning', 'Sem espaço para devolver o mod atual à mochila.');
        return false;
      }
    }

    if (this.exceedsWeightLimit(sumGridWeight(simulated, ITEM_DEFS))) {
      this.toast('warning', 'Peso máximo da mochila excedido (48 kg).');
      return false;
    }

    if (backpackEntry) {
      this.backpack = simulated;
    } else {
      if (!removeItem(this.stash, instanceId)) {
        return false;
      }
      if (previousMod) {
        this.backpack = simulated;
      }
    }

    const mods: Partial<Record<EquipSlot, ItemInstance>> = { ...(weapon.mods ?? {}) };
    mods[slot] = entry.instance;
    weapon.mods = mods;

    // O loadout sempre muda; o peso da mochila muda se o mod saiu dela ou se
    // o mod anterior voltou para ela.
    this.commit(backpackEntry !== undefined || previousMod !== null, true);
    return true;
  }

  detachMod(slot: EquipSlot): boolean {
    const weapon = this.getEquippedWeapon();
    if (!weapon) {
      this.toast('error', 'Equipe uma arma antes de remover mods.');
      return false;
    }

    if (!isEquipSlot(slot)) {
      this.toast('error', `Slot de mod inválido: ${String(slot)}.`);
      return false;
    }

    const mod = weapon.mods?.[slot];
    if (!mod) {
      this.toast('info', `Nenhum mod acoplado no slot ${slot}.`);
      return false;
    }

    const simulated = cloneGrid(this.backpack);
    const projectedWeight = sumGridWeight(simulated, ITEM_DEFS) + itemWeight(mod, ITEM_DEFS);
    if (this.exceedsWeightLimit(projectedWeight)) {
      this.toast('warning', 'Peso máximo da mochila excedido (48 kg).');
      return false;
    }

    const result = addItem(simulated, mod);
    if (result.remainingQuantity > 0) {
      this.toast('warning', 'Não há espaço na mochila para o mod.');
      return false;
    }

    this.backpack = simulated;
    const mods: Partial<Record<EquipSlot, ItemInstance>> = { ...(weapon.mods ?? {}) };
    delete mods[slot];
    weapon.mods = mods;

    this.commit(true, true);
    return true;
  }

  useItem(instanceId: string): boolean {
    const backpackEntry = findItem(this.backpack, instanceId);
    const stashEntry = backpackEntry ? undefined : findItem(this.stash, instanceId);
    const entry = backpackEntry ?? stashEntry;
    if (!entry) {
      this.toast('error', 'Item não encontrado no inventário.');
      return false;
    }

    // v0.3.1: consumir da stash a retira de lá — recusado na incursão.
    if (!backpackEntry && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    if (!def || (def.category !== 'consumable' && def.category !== 'explosive')) {
      this.toast('error', 'Este item não pode ser usado.');
      return false;
    }

    if (this.onUseItem && !this.onUseItem(entry.instance, def)) {
      return false;
    }

    const sourceGrid = backpackEntry ? this.backpack : this.stash;

    if (entry.instance.quantity > 1) {
      entry.instance.quantity -= 1;
    } else {
      removeItem(sourceGrid, instanceId);
    }

    // Mochila é de sessão; usar da stash altera o save do stash.
    this.commit(backpackEntry !== undefined, stashEntry !== undefined);
    return true;
  }

  /**
   * Descarte (D18): remove a INSTÂNCIA inteira (a pilha completa) da grade de
   * origem, publica, persiste e confirma por toast. Vale para mochila e stash.
   */
  discardItem(from: 'stash' | 'backpack', instanceId: string): boolean {
    if (from !== 'stash' && from !== 'backpack') {
      this.toast('error', 'Origem de descarte inválida.');
      return false;
    }

    // v0.3.1: descartar item da stash exige acesso a ela.
    if (from === 'stash' && !this.stashAvailable) {
      this.stashLockedToast();
      return false;
    }

    const grid = from === 'stash' ? this.stash : this.backpack;
    const entry = findItem(grid, instanceId);
    if (!entry) {
      this.toast('error', 'Item não encontrado para descarte.');
      return false;
    }

    const def = getItemDef(entry.instance.defId);
    const name = def?.name ?? entry.instance.defId;
    const quantity = entry.instance.quantity;

    if (!removeItem(grid, instanceId)) {
      this.toast('error', 'Item não encontrado para descarte.');
      return false;
    }

    this.commit(from === 'backpack', true);
    this.toast('success', `Descartado: ${name} ×${quantity}.`);
    return true;
  }

  /**
   * EQUIPAMENTO BÁSICO (D17). O grant é decidido por `buildBasicKitGrant`:
   * desarmado ⇒ pistola + 45× 9mm + 1 medkit; armado sem munição do tipo ⇒ só
   * munição; armado e com munição ⇒ grant vazio (toast informativo, nada muda).
   *
   * Fonte de munição: `countAmmo` (reserva real da mochila, a mesma que o
   * `WeaponSystem` consome). Munição parada na stash não conta — não é
   * utilizável durante a raid.
   */
  requestBasicKit(): boolean {
    const grant = buildBasicKitGrant(this.weapons, {
      '9mm': this.countAmmo('9mm'),
      '12g': this.countAmmo('12g'),
    });

    const empty =
      !grant.equipPistol &&
      grant.ammo9mm <= 0 &&
      grant.ammo12g <= 0 &&
      grant.medkits <= 0;

    if (empty) {
      this.toast('info', 'Equipamento básico não necessário.');
      return false;
    }

    this.applyBasicKit(grant);
    return true;
  }

  /**
   * Aplica um grant já decidido: pistola no primeiro slot vazio (equipamento
   * lógico direto, sem comando de UI) e munição/medkits via `addQuantityToGrid`
   * na mochila, com fallback para a stash quando a mochila não comporta.
   */
  applyBasicKit(grant: BasicKitGrant): void {
    const granted: string[] = [];
    let partial = false;
    const weightBefore = sumGridWeight(this.backpack, ITEM_DEFS);

    if (grant.equipPistol) {
      const emptySlot: WeaponSlotIndex | null =
        this.weapons[0] === null ? 0 : this.weapons[1] === null ? 1 : null;

      if (emptySlot !== null) {
        this.weapons[emptySlot] = {
          instanceId: this.createInstanceId(),
          defId: BASIC_KIT.pistolDefId,
          quantity: 1,
        };
        this.activeIndex = emptySlot;
        granted.push('pistola');
      } else {
        partial = true;
      }
    }

    if (grant.ammo9mm > 0) {
      const added = this.grantQuantity('ammo_9mm', grant.ammo9mm);
      if (added > 0) {
        granted.push(`${added}× 9mm`);
      }
      partial = partial || added < grant.ammo9mm;
    }

    if (grant.ammo12g > 0) {
      const added = this.grantQuantity('ammo_12g', grant.ammo12g);
      if (added > 0) {
        granted.push(`${added}× 12g`);
      }
      partial = partial || added < grant.ammo12g;
    }

    if (grant.medkits > 0) {
      const added = this.grantQuantity('item_medkit', grant.medkits);
      if (added > 0) {
        granted.push(`${added}× medkit`);
      }
      partial = partial || added < grant.medkits;
    }

    const weightChanged =
      sumGridWeight(this.backpack, ITEM_DEFS) > weightBefore + WEIGHT_EPSILON;
    this.commit(weightChanged, true);

    if (granted.length === 0) {
      this.toast(
        'warning',
        this.stashAvailable
          ? 'Sem espaço na mochila ou na stash para o equipamento básico.'
          : 'Sem espaço na mochila para o equipamento básico.',
      );
      return;
    }

    const suffix = partial ? ' (parcial — sem espaço)' : '';
    this.toast(
      partial ? 'warning' : 'success',
      `Equipamento básico: ${granted.join(' · ')}${suffix}.`,
    );
  }

  /**
   * Marca/desmarca a run ativa no save v3 (D14) e agenda a gravação.
   * Chamado pela cena no início e no fim de cada run.
   */
  setRaidWasActive(flag: boolean): void {
    if (this.raidWasActive === flag) {
      return;
    }

    this.raidWasActive = flag;
    this.saveSink?.schedule(this.createSaveData());
  }

  getRaidWasActive(): boolean {
    return this.raidWasActive;
  }

  /**
   * v0.3.1: liga/desliga o acesso à stash. A cena chama `false` ao iniciar a
   * incursão (e ao voltar do abrigo para o jogo) e `true` ao entrar no abrigo.
   * Sala de teste e lab nunca chamam: permanece `true`, o default.
   *
   * Publica `inventory:state` quando o valor muda para a UI reagir na hora
   * (esconder a grade da stash e os movimentos que a envolvem).
   */
  setStashAvailable(available: boolean): void {
    if (this.stashAvailable === available) {
      return;
    }

    this.stashAvailable = available;
    this.publishInventory();
  }

  getStashAvailable(): boolean {
    return this.stashAvailable;
  }

  /**
   * Regra de morte da v0.3: a mochila perdida volta ao kit inicial (D14);
   * stash, armas e mods são preservados. O `lost[]` do resultado é capturado
   * pela cena ANTES desta chamada.
   */
  handleDeath(): void {
    this.backpack = this.createInitialBackpack();
    this.commit(true, false);
  }

  /** RESET SAVE: limpa as três chaves e recarrega defaults + kit inicial. */
  resetSave(): void {
    this.saveSink?.reset();

    const defaults = createDefaultSave({ now: this.now });
    this.stash = {
      width: defaults.stash.width,
      height: defaults.stash.height,
      items: defaults.stash.items.map((entry): GridItem => ({
        instance: cloneInstance(entry.instance),
        x: entry.x,
        y: entry.y,
      })),
    };
    this.weapons = [
      defaults.loadout.weapons[0]
        ? cloneInstance(defaults.loadout.weapons[0])
        : null,
      defaults.loadout.weapons[1]
        ? cloneInstance(defaults.loadout.weapons[1])
        : null,
    ];
    this.activeIndex = resolveActiveIndex(
      this.weapons,
      defaults.loadout.activeIndex,
    );

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    for (const weapon of this.weapons) {
      if (weapon) {
        this.collectInstanceIds(weapon);
      }
    }

    this.backpack = this.createInitialBackpack();
    // RESET GERAL também rearma a run: a flag v3 fica explícita aqui, em vez
    // de depender do restart da cena para zerá-la.
    this.raidWasActive = false;

    this.commit(true, false);
    this.toast('success', 'Save resetado. Stash e loadout padrão restaurados.');
  }

  /* ---------------------------------------------------------------------- */
  /* Leitura para snapshot/UI                                                */
  /* ---------------------------------------------------------------------- */

  getStash(): InventoryGrid {
    return cloneGrid(this.stash);
  }

  getBackpack(): InventoryGrid {
    return cloneGrid(this.backpack);
  }

  getBackpackWeightKg(): number {
    return sumGridWeight(this.backpack, ITEM_DEFS);
  }

  getWeightRatio(): number {
    return kgToWeightRatio(this.getBackpackWeightKg());
  }

  getInventorySummary(): InventorySummary {
    let usedSlots = 0;

    for (const entry of this.backpack.items) {
      const def = getItemDef(entry.instance.defId);
      if (def) {
        usedSlots += def.grid.w * def.grid.h;
      }
    }

    return {
      weightKg: this.getBackpackWeightKg(),
      maxWeightKg: MAX_CARRY_WEIGHT_KG,
      usedSlots,
      totalSlots: this.backpack.width * this.backpack.height,
      itemCount: this.backpack.items.length,
    };
  }

  getInventoryUiState(): InventoryUiState {
    const weightKg = this.getBackpackWeightKg();
    const ratio = kgToWeightRatio(weightKg);
    const weapons: [ItemInstance | null, ItemInstance | null] = [
      this.weapons[0] ? cloneInstance(this.weapons[0]) : null,
      this.weapons[1] ? cloneInstance(this.weapons[1]) : null,
    ];

    return {
      revision: this.revision,
      stash: cloneGrid(this.stash),
      backpack: cloneGrid(this.backpack),
      stashAvailable: this.stashAvailable,
      loadout: {
        weapon: weapons[this.activeIndex],
        weapons,
        activeIndex: this.activeIndex,
      },
      weight: {
        kg: weightKg,
        maxKg: MAX_CARRY_WEIGHT_KG,
        ratio,
        band: getWeightBand(ratio),
      },
    };
  }

  /**
   * HUD da arma com os dois slots reais.
   *
   * O slot ativo aplica o runtime injetado pelo WeaponSystem (munição,
   * recarga, dispersão); o inativo mostra nome, capacidade base da definição,
   * reserva e mods, sem compartilhar o runtime do ativo.
   */
  getWeaponHudState(runtime: WeaponHudRuntime = {}): WeaponHudState | null {
    const activeWeapon = this.getEquippedWeapon();
    if (!activeWeapon) {
      return null;
    }

    const slotHud = this.buildWeaponSlotHud(activeWeapon, runtime);
    const activeIndex = this.activeIndex;
    const slots: [WeaponSlotHud, WeaponSlotHud] = [
      this.buildWeaponSlotHud(this.weapons[0], activeIndex === 0 ? runtime : null),
      this.buildWeaponSlotHud(this.weapons[1], activeIndex === 1 ? runtime : null),
    ];
    const weaponDef = getWeaponDef(activeWeapon.defId);

    return {
      activeIndex,
      ...slotHud,
      name: slotHud.name ?? activeWeapon.defId,
      reloading: runtime.reloading ?? false,
      spreadDeg: runtime.spreadDeg ?? weaponDef?.spreadBaseDeg ?? 0,
      slots,
    };
  }

  private buildWeaponSlotHud(
    weapon: ItemInstance | null,
    runtime: WeaponHudRuntime | null,
  ): WeaponSlotHud {
    if (!weapon) {
      return emptyWeaponSlot();
    }

    const def = getItemDef(weapon.defId);
    const weaponDef = getWeaponDef(weapon.defId);
    const attachedMods: Record<EquipSlot, string | null> = {
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
    };

    if (weapon.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = weapon.mods[slot];
        if (mod) {
          attachedMods[slot] = getItemDef(mod.defId)?.name ?? mod.defId;
        }
      }
    }

    return {
      name: def?.name ?? weapon.defId,
      ammoInMagazine: runtime?.ammoInMagazine ?? 0,
      magazineSize: runtime?.magazineSize ?? weaponDef?.magazineSize ?? 0,
      reserveAmmo: weaponDef ? this.countAmmo(weaponDef.ammoType) : 0,
      attachedMods,
    };
  }

  /** Publica o estado completo no GameBus (retenção para montagem tardia da UI). */
  publishInventory(): void {
    this.revision += 1;
    this.bus.publishInventory(this.getInventoryUiState());
  }

  /* ---------------------------------------------------------------------- */
  /* Save                                                                    */
  /* ---------------------------------------------------------------------- */

  /** Save v3: stash + loadout + mochila persistente + flag de run ativa. */
  createSaveData(): SaveData {
    return {
      version: SAVE_VERSION,
      savedAt: this.now().toISOString(),
      stash: {
        width: this.stash.width,
        height: this.stash.height,
        items: this.stash.items.map((entry) => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      },
      backpack: {
        width: this.backpack.width,
        height: this.backpack.height,
        items: this.backpack.items.map((entry) => ({
          instance: cloneInstance(entry.instance),
          x: entry.x,
          y: entry.y,
        })),
      },
      raidWasActive: this.raidWasActive,
      loadout: {
        weapons: [
          this.weapons[0] ? cloneInstance(this.weapons[0]) : null,
          this.weapons[1] ? cloneInstance(this.weapons[1]) : null,
        ],
        activeIndex: this.activeIndex,
      },
    };
  }

  /** Força gravação imediata (pagehide/reset), cancelando o debounce. */
  saveNow(): void {
    this.saveSink?.schedule(this.createSaveData());
    this.saveSink?.flush?.();
  }

  /* ---------------------------------------------------------------------- */
  /* Internos                                                                */
  /* ---------------------------------------------------------------------- */

  private createInitialBackpack(): InventoryGrid {
    const grid: InventoryGrid = {
      width: BACKPACK_GRID.w,
      height: BACKPACK_GRID.h,
      items: [],
    };

    for (const kit of INITIAL_BACKPACK_KIT) {
      this.addQuantityToGrid(grid, kit.defId, kit.quantity);
    }

    return grid;
  }

  /** Slot 0/1 que contém a instância, ou `null`. */
  private findEquippedWeaponSlot(instanceId: string): WeaponSlotIndex | null {
    if (this.weapons[0]?.instanceId === instanceId) {
      return 0;
    }
    if (this.weapons[1]?.instanceId === instanceId) {
      return 1;
    }
    return null;
  }

  /**
   * Troca o item `instanceId` com o item que ocupa a célula de destino.
   *
   * Retorna `'none'` quando não há troca a tentar (destino vazio, fora dos
   * limites ou sobreposição de mais de um item), deixando o fluxo normal
   * seguir. `'no-space'` significa que a troca foi tentada mas um dos dois
   * itens não cabe na posição do outro; nesse caso nada é alterado.
   * `'ok'` aplica a grade simulada e devolve o controle ao chamador.
   *
   * A simulação remove os dois itens, valida as duas colocações e só então
   * substitui a grade real — sem estado parcial e sem fundir pilhas.
   */
  private trySwapInGrid(
    grid: InventoryGrid,
    instanceId: string,
    x: number | undefined,
    y: number | undefined,
  ): 'none' | 'ok' | 'no-space' {
    if (x === undefined || y === undefined) {
      return 'none';
    }

    const source = findItem(grid, instanceId);
    const sourceDef = source ? getItemDef(source.instance.defId) : undefined;
    if (!source || !sourceDef) {
      return 'none';
    }

    const { w, h } = sourceDef.grid;
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      w <= 0 ||
      h <= 0 ||
      x < 0 ||
      y < 0 ||
      x + w > grid.width ||
      y + h > grid.height
    ) {
      return 'none';
    }

    const overlapping = grid.items.filter((entry) => {
      if (entry.instance.instanceId === instanceId) {
        return false;
      }
      const size = getItemDef(entry.instance.defId)?.grid ?? { w: 1, h: 1 };
      return (
        x < entry.x + size.w &&
        x + w > entry.x &&
        y < entry.y + size.h &&
        y + h > entry.y
      );
    });

    // Destino vazio ou sobreposição múltipla: o fluxo normal decide.
    if (overlapping.length !== 1) {
      return 'none';
    }

    const occupant = overlapping[0];
    if (!occupant) {
      return 'none';
    }

    const simulated = cloneGrid(grid);
    const sourceClone = findItem(simulated, instanceId);
    const occupantClone = findItem(simulated, occupant.instance.instanceId);
    if (!sourceClone || !occupantClone) {
      return 'none';
    }

    const sourcePosition = { x: sourceClone.x, y: sourceClone.y };
    const sourceInstance = sourceClone.instance;
    const occupantInstance = occupantClone.instance;

    removeItem(simulated, instanceId);
    removeItem(simulated, occupantInstance.instanceId);

    if (!canPlace(simulated, sourceInstance, x, y)) {
      return 'no-space';
    }
    placeItem(simulated, sourceInstance, x, y);

    if (!canPlace(simulated, occupantInstance, sourcePosition.x, sourcePosition.y)) {
      return 'no-space';
    }
    placeItem(simulated, occupantInstance, sourcePosition.x, sourcePosition.y);

    if (grid === this.stash) {
      this.stash = simulated;
    } else {
      this.backpack = simulated;
    }

    return 'ok';
  }

  /**
   * Tenta guardar uma arma numa cópia da grade informada. Devolve a grade
   * simulada pronta para commit ou `null` se espaço/peso não permitirem.
   */
  private storeWeaponIfPossible(
    container: 'backpack' | 'stash',
    instance: ItemInstance,
    baseGrid: InventoryGrid,
  ): InventoryGrid | null {
    const simulated = cloneGrid(baseGrid);

    if (container === 'backpack') {
      const projectedWeight =
        sumGridWeight(simulated, ITEM_DEFS) + itemWeight(instance, ITEM_DEFS);
      if (this.exceedsWeightLimit(projectedWeight)) {
        return null;
      }
    }

    const result = addItem(simulated, instance);
    if (result.remainingQuantity > 0) {
      return null;
    }

    return simulated;
  }

  /**
   * Adiciona `quantity` em pilhas de até `stackMax`, devolvendo o que sobrou.
   * Usado em simulação (grade clonada) para manter `addLoot` atômico.
   */
  private addQuantityToGrid(grid: InventoryGrid, defId: ItemId, quantity: number): number {
    const def = getItemDef(defId);
    if (!def) {
      return quantity;
    }

    let remaining = quantity;

    while (remaining > 0) {
      const chunk = Math.min(remaining, def.stackMax);
      const instance: ItemInstance = {
        instanceId: this.createInstanceId(),
        defId,
        quantity: chunk,
      };

      const result = addItem(grid, instance);
      if (result.addedQuantity <= 0) {
        return remaining;
      }

      remaining -= result.addedQuantity;
    }

    return 0;
  }

  /**
   * Concede `quantity` na mochila (se o peso permitir) e o restante na stash.
   * Devolve quanto foi efetivamente concedido. Usa o mesmo `addItem` do loot,
   * então pilhas existentes são fundidas até `stackMax`.
   */
  private grantQuantity(defId: ItemId, quantity: number): number {
    const def = getItemDef(defId);
    if (!def || quantity <= 0) {
      return 0;
    }

    let remaining = quantity;
    const projected =
      sumGridWeight(this.backpack, ITEM_DEFS) + def.weightKg * quantity;

    if (!this.exceedsWeightLimit(projected)) {
      remaining = this.addQuantityToGrid(this.backpack, defId, remaining);
    }

    // v0.3.1: a stash travada não recebe excedente de grant.
    if (remaining > 0 && this.stashAvailable) {
      remaining = this.addQuantityToGrid(this.stash, defId, remaining);
    }

    return quantity - remaining;
  }

  private exceedsWeightLimit(weightKg: number): boolean {
    // Comparar a massa antes do clamp: kgToWeightRatio satura em 1,2 e
    // esconderia qualquer excesso acima de 48 kg.
    return weightKg > MAX_CARRY_WEIGHT_KG * MAX_WEIGHT_RATIO + WEIGHT_EPSILON;
  }

  private commit(weightChanged: boolean, persist: boolean): void {
    this.publishInventory();
    if (weightChanged) {
      this.notifyWeight();
    }
    if (persist) {
      this.saveSink?.schedule(this.createSaveData());
    }
  }

  private notifyWeight(): void {
    this.onWeightRatioChanged?.(this.getWeightRatio());
  }

  private collectInstanceIds(instance: ItemInstance): void {
    this.usedIds.add(instance.instanceId);

    if (instance.mods) {
      for (const slot of EQUIP_SLOTS) {
        const mod = instance.mods[slot];
        if (mod) {
          this.collectInstanceIds(mod);
        }
      }
    }
  }

  private createInstanceId(): string {
    if (this.idFactory) {
      let candidate = this.idFactory();
      let attempts = 0;
      while (this.usedIds.has(candidate) && attempts < 1000) {
        candidate = this.idFactory();
        attempts += 1;
      }

      if (this.usedIds.has(candidate)) {
        throw new Error('nextInstanceId devolveu um id duplicado');
      }

      this.usedIds.add(candidate);
      return candidate;
    }

    let candidate: string;
    do {
      this.nextId += 1;
      candidate = `inv-${this.nextId.toString().padStart(4, '0')}`;
    } while (this.usedIds.has(candidate));

    this.usedIds.add(candidate);
    return candidate;
  }

  private stashLockedToast(): void {
    this.toast('warning', 'Stash indisponível durante a incursão.');
  }

  private toast(tone: ToastPayload['tone'], message: string): void {
    this.bus.emit('ui:toast', { tone, message });
  }
}
