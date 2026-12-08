/**
 * Inventário real da Etapa 2 (WP5).
 *
 * Mantém stash 12×8, mochila 8×6, arma equipada e mods, implementa
 * `InventoryPort` e executa os comandos `cmd:*` de inventário do Event Bus.
 *
 * Regras centrais:
 * - A mochila aceita até 40 kg (ratio 1,0) e rejeita acima de 48 kg (ratio 1,2).
 * - Loot/pickup entra por `addLoot` (funde pilhas); dividir usa `splitStack`
 *   na matemática pura.
 * - Morte limpa a mochila e mantém stash, arma e mods.
 * - Apenas stash/loadout persistem; a mochila é de sessão (regra D8).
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
  removeItem,
  sumGridWeight,
} from '../../shared/inventoryMath';
import type { SaveData } from '../../shared/persistence';
import { SAVE_VERSION, createDefaultSave } from '../../shared/persistence';
import type { InventoryPort } from '../../shared/ports';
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

const INITIAL_BACKPACK_KIT: readonly { readonly defId: ItemId; readonly quantity: number }[] = [
  { defId: 'item_medkit', quantity: 1 },
  { defId: 'ammo_9mm', quantity: 60 },
  { defId: 'loot_scrap', quantity: 1 },
];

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
  private equippedWeapon: ItemInstance | null;
  private revision = 0;
  private nextId = 0;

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
    this.equippedWeapon = initialSave.loadout.weapon
      ? cloneInstance(initialSave.loadout.weapon)
      : null;

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    if (this.equippedWeapon) {
      this.collectInstanceIds(this.equippedWeapon);
    }

    this.backpack = this.createInitialBackpack();

    this.unsubscribers.push(
      this.bus.on('cmd:moveItem', (payload) => {
        this.moveItem(payload.from, payload.to, payload.instanceId, payload.x, payload.y);
      }),
      this.bus.on('cmd:equipWeapon', (payload) => {
        this.equipWeapon(payload.instanceId);
      }),
      this.bus.on('cmd:unequipWeapon', () => {
        this.unequipWeapon();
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
    return this.equippedWeapon;
  }

  getWeaponSlots(): readonly [ItemInstance | null, ItemInstance | null] {
    return [this.equippedWeapon, null];
  }

  getActiveWeaponSlot(): WeaponSlotIndex {
    return 0;
  }

  getAttachedMods(): Readonly<Record<EquipSlot, ItemInstance | null>> {
    const slots = emptyModSlots();
    const mods = this.equippedWeapon?.mods;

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
    if (from === to) {
      const grid = from === 'stash' ? this.stash : this.backpack;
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

  equipWeapon(instanceId: string): boolean {
    if (this.equippedWeapon?.instanceId === instanceId) {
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

    const def = getItemDef(entry.instance.defId);
    if (!def || def.category !== 'weapon' || !getWeaponDef(entry.instance.defId)) {
      this.toast('error', 'O item selecionado não é uma arma.');
      return false;
    }

    const previousWeapon = this.equippedWeapon;
    const sourceGrid = fromBackpack ? this.backpack : this.stash;
    const simulatedSource = cloneGrid(sourceGrid);
    removeItem(simulatedSource, instanceId);

    if (previousWeapon) {
      if (fromBackpack) {
        const projectedWeight =
          sumGridWeight(simulatedSource, ITEM_DEFS) + itemWeight(previousWeapon, ITEM_DEFS);
        if (this.exceedsWeightLimit(projectedWeight)) {
          this.toast('warning', 'Sem peso para guardar a arma atual na mochila.');
          return false;
        }
      }

      const result = addItem(simulatedSource, previousWeapon);
      if (result.remainingQuantity > 0) {
        this.toast('warning', 'Sem espaço para guardar a arma atual no inventário.');
        return false;
      }
    }

    // Troca no mesmo container: a arma anterior volta para onde a nova estava.
    if (fromBackpack) {
      this.backpack = simulatedSource;
    } else {
      this.stash = simulatedSource;
    }

    this.equippedWeapon = entry.instance;
    this.commit(fromBackpack, true);
    return true;
  }

  unequipWeapon(): boolean {
    const weapon = this.equippedWeapon;
    if (!weapon) {
      this.toast('info', 'Nenhuma arma equipada.');
      return false;
    }

    const simulated = cloneGrid(this.backpack);
    const projectedWeight = sumGridWeight(simulated, ITEM_DEFS) + itemWeight(weapon, ITEM_DEFS);
    if (this.exceedsWeightLimit(projectedWeight)) {
      this.toast('warning', 'Peso máximo da mochila excedido (48 kg).');
      return false;
    }

    const result = addItem(simulated, weapon);
    if (result.remainingQuantity > 0) {
      this.toast('warning', 'Não há espaço na mochila para a arma.');
      return false;
    }

    this.backpack = simulated;
    this.equippedWeapon = null;
    this.commit(true, true);
    return true;
  }

  attachMod(instanceId: string, slot: EquipSlot): boolean {
    const weapon = this.equippedWeapon;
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
    const weapon = this.equippedWeapon;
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
   * Regra de morte: perde a mochila inteira, mantém stash, arma e mods.
   * O WP9 chama este método no fluxo de morte do player.
   */
  handleDeath(): void {
    if (this.backpack.items.length === 0) {
      return;
    }

    this.backpack.items = [];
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
    this.equippedWeapon = defaults.loadout.weapon
      ? cloneInstance(defaults.loadout.weapon)
      : null;

    for (const entry of this.stash.items) {
      this.collectInstanceIds(entry.instance);
    }
    if (this.equippedWeapon) {
      this.collectInstanceIds(this.equippedWeapon);
    }

    this.backpack = this.createInitialBackpack();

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

    return {
      revision: this.revision,
      stash: cloneGrid(this.stash),
      backpack: cloneGrid(this.backpack),
      loadout: {
        weapon: this.equippedWeapon ? cloneInstance(this.equippedWeapon) : null,
        weapons: [
          this.equippedWeapon ? cloneInstance(this.equippedWeapon) : null,
          null,
        ],
        activeIndex: 0,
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
   * HUD da arma. O WeaponSystem injeta munição do carregador/recarga/dispersão;
   * sem runtime, usa os valores base da definição.
   */
  getWeaponHudState(runtime: WeaponHudRuntime = {}): WeaponHudState | null {
    const weapon = this.equippedWeapon;
    if (!weapon) {
      return null;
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

    const slotHud: WeaponSlotHud = {
      name: def?.name ?? weapon.defId,
      ammoInMagazine: runtime.ammoInMagazine ?? 0,
      magazineSize: runtime.magazineSize ?? weaponDef?.magazineSize ?? 0,
      reserveAmmo: weaponDef ? this.countAmmo(weaponDef.ammoType) : 0,
      attachedMods,
    };

    return {
      activeIndex: 0,
      ...slotHud,
      name: slotHud.name ?? weapon.defId,
      reloading: runtime.reloading ?? false,
      spreadDeg: runtime.spreadDeg ?? weaponDef?.spreadBaseDeg ?? 0,
      slots: [slotHud, emptyWeaponSlot()],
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

  /** Save apenas com stash + loadout; a mochila não persiste. */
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
      loadout: {
        weapon: this.equippedWeapon ? cloneInstance(this.equippedWeapon) : null,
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

  private toast(tone: ToastPayload['tone'], message: string): void {
    this.bus.emit('ui:toast', { tone, message });
  }
}
