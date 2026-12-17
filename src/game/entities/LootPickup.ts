/**
 * Pickup de loot no chão.
 *
 * Entidade sem corpo físico: o visual usa o sprite do lote v4 quando o item
 * tem arte de chão (`loot_*`) e cai no losango procedural por categoria quando
 * não tem. A coleta é feita pelo `LootSystem` via callback, que valida espaço
 * na mochila antes de remover o pickup.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import {
  getItemDef,
  type EquipSlot,
  type ItemCategory,
  type ItemId,
  type ItemInstance,
} from '../../shared/items';
import type { LootRoll } from '../../shared/loot';
import type { Vec2 } from '../../shared/state';
import type { Interactable } from '../systems/InteractionSystem';

export const LOOT_PICKUP_DEPTH = 3;
export const LOOT_PICKUP_RADIUS = 7;

/**
 * P4/WP4.4: o container é posicionado na face superior do piso (`floorTopY`).
 * Sprites de catálogo já têm pivot na base (`pivot.y === height`); o losango
 * de fallback é deslocado para que sua ponta inferior encoste em `y = 0`.
 */
export const LOOT_PICKUP_FALLBACK_BASE_Y = -LOOT_PICKUP_RADIUS;

/** Cor do losango por categoria de item (fallback sem PNG). */
export const LOOT_CATEGORY_COLORS: Readonly<Record<ItemCategory, number>> = {
  weapon: 0xd9a441,
  mod: 0x4fd1c5,
  ammo: 0xc8d0c4,
  consumable: 0x8fbf6a,
  explosive: 0xd96a4a,
  // v0.3.2: armadura/cinto/mochila no chão usam um cinza-azulado neutro.
  equipment: 0x8aa0c8,
  loot: 0xb9a26a,
};

const FALLBACK_COLOR = 0x9fb0a4;

/**
 * Sprite de chão por item (lote v4, F3). Itens sem arte dedicada continuam no
 * losango por categoria.
 */
const LOOT_SPRITES: Readonly<Partial<Record<ItemId, string>>> = {
  ammo_9mm: 'loot_ammo_box_9mm',
  ammo_12g: 'loot_ammo_box_12g',
  item_medkit: 'loot_medkit_world',
  item_grenade: 'loot_grenade_box',
  loot_scrap: 'loot_scrap_pile',
  item_keycard: 'loot_keycard_world',
};

export function lootSpriteKey(defId: ItemId): string | null {
  return LOOT_SPRITES[defId] ?? null;
}

export function lootCategoryColor(defId: ItemId): number {
  const def = getItemDef(defId);
  return def ? LOOT_CATEGORY_COLORS[def.category] : FALLBACK_COLOR;
}

export function lootPickupPrompt(defId: ItemId, quantity: number): string {
  const name = getItemDef(defId)?.name ?? defId;
  const stack = quantity > 1 ? ` ×${quantity}` : '';
  return `COLETAR ${name.toUpperCase()}${stack} [E]`;
}

const MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

/** Cópia segura de uma instância dropada, preservando mods e durabilidade. */
function cloneDroppedInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = {
    instanceId: instance.instanceId,
    defId: instance.defId,
    quantity: instance.quantity,
  };

  if (instance.mods) {
    const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
    for (const slot of MOD_SLOTS) {
      const mod = instance.mods[slot];
      if (mod) {
        mods[slot] = cloneDroppedInstance(mod);
      }
    }
    clone.mods = mods;
  }

  if (typeof instance.durability === 'number') {
    clone.durability = instance.durability;
  }

  // P5.12: preserva as balas no carregador (inclusive 0) ao largar/recolher.
  if (typeof instance.ammoInMagazine === 'number') {
    clone.ammoInMagazine = instance.ammoInMagazine;
  }

  return clone;
}

export interface LootPickupOptions {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly roll: LootRoll;
  /** Chamado em `interact()`; o LootSystem decide se coleta de fato. */
  readonly onCollect: (pickup: LootPickup) => void;
  readonly depth?: number;
  /** Catálogo para resolver o sprite de chão (`loot_*`). */
  readonly catalog?: AssetCatalog;
  /**
   * P5.6: instância completa largada no chão na raid (preserva durability e
   * mods). `defId`/`quantity` são sincronizados com `roll`.
   */
  readonly droppedInstance?: ItemInstance;
}

export class LootPickup implements Interactable {
  readonly interactionKind = 'pickup' as const;
  readonly id: string;
  readonly defId: ItemId;
  readonly interactionPoint: Vec2;

  private quantityValue: number;
  private droppedInstanceValue: ItemInstance | undefined;
  private readonly scene: Phaser.Scene;
  private readonly onCollect: (pickup: LootPickup) => void;
  private visual: Phaser.GameObjects.Container | null = null;
  private quantityLabel: Phaser.GameObjects.Text | null = null;
  private quantityLabelX = 0;
  private quantityLabelY = 0;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: LootPickupOptions) {
    this.id = options.id;
    this.defId = options.roll.defId;
    this.quantityValue = options.roll.quantity;
    if (options.droppedInstance) {
      const dropped = cloneDroppedInstance(options.droppedInstance);
      // Consistência: o roll é a fonte da verdade de defId/quantity; a
      // instância dropada mantém durabilidade/mods e acompanha a quantidade.
      dropped.defId = this.defId;
      dropped.quantity = this.quantityValue;
      this.droppedInstanceValue = dropped;
    }
    this.interactionPoint = { x: options.x, y: options.y };
    this.scene = scene;
    this.onCollect = options.onCollect;

    this.visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? LOOT_PICKUP_DEPTH);

    const color = lootCategoryColor(this.defId);
    const spriteKey = lootSpriteKey(this.defId);
    const entry = spriteKey ? options.catalog?.assets[spriteKey] : undefined;

    // Sombra curta no chão em ambos os caminhos, sem ultrapassar a superfície.
    const shadow = scene.add.graphics();
    shadow.fillStyle(0x000000, 0.3);
    shadow.fillEllipse(0, -2, 22, 4);
    shadow.lineStyle(1, color, 0.32);
    shadow.strokeEllipse(0, -2, 24, 4);
    this.visual.add(shadow);

    if (entry && spriteKey && scene.textures.exists(spriteKey)) {
      const display = getCatalogDisplayScale(scene, entry);
      const origin = catalogPivotOrigin(entry);
      const image = scene.add
        .image(0, 0, spriteKey)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y);
      this.visual.add(image);

      this.quantityLabelX = 0;
      this.quantityLabelY = -entry.height - 2;
      if (this.quantityValue > 1) {
        this.ensureQuantityLabel();
      }

      return;
    }

    // Fallback geométrico: losango com halo escuro por categoria. A ponta
    // inferior fica em `LOOT_PICKUP_FALLBACK_BASE_Y + radius === 0`, apoiada.
    const graphics = scene.add.graphics();
    const baseY = LOOT_PICKUP_FALLBACK_BASE_Y;
    const diamond = [
      { x: 0, y: baseY - LOOT_PICKUP_RADIUS },
      { x: LOOT_PICKUP_RADIUS, y: baseY },
      { x: 0, y: baseY + LOOT_PICKUP_RADIUS },
      { x: -LOOT_PICKUP_RADIUS, y: baseY },
    ];

    graphics.fillStyle(0x0b100e, 0.92);
    graphics.fillCircle(0, baseY, LOOT_PICKUP_RADIUS + 5);
    graphics.lineStyle(1, color, 0.45);
    graphics.strokeCircle(0, baseY, LOOT_PICKUP_RADIUS + 5);

    graphics.fillStyle(color, 1);
    graphics.fillPoints(diamond, true);
    graphics.lineStyle(1, 0x0b100e, 0.9);
    graphics.strokePoints(diamond, true);
    graphics.fillStyle(0xffffff, 0.55);
    graphics.fillCircle(-2, baseY - 3, 1.2);

    this.visual.add(graphics);

    this.quantityLabelX = 0;
    this.quantityLabelY = baseY - 11;
    if (this.quantityValue > 1) {
      this.ensureQuantityLabel();
    }
  }

  /** Quantidade atual restante no chão (reflete coleta parcial). */
  get quantity(): number {
    return this.quantityValue;
  }

  /**
   * P5.6: instância completa dropada (cópia segura), ou `undefined` para
   * pickups comuns de loot de inimigo.
   */
  getDroppedInstance(): ItemInstance | undefined {
    return this.droppedInstanceValue
      ? cloneDroppedInstance(this.droppedInstanceValue)
      : undefined;
  }

  /** Alias de leitura para inspeção/testes; também devolve cópia segura. */
  get droppedInstance(): ItemInstance | undefined {
    return this.getDroppedInstance();
  }

  /**
   * Atualiza a quantidade restante após coleta parcial (P5.4/BUG #1).
   * `<= 1` oculta o rótulo `×N`; `<= 0` zera a quantidade. O objeto visual
   * permanece vivo — quem remove o pickup é o `LootSystem`.
   */
  setQuantity(quantity: number): void {
    const normalized = Number.isFinite(quantity)
      ? Math.max(0, Math.trunc(quantity))
      : 0;
    this.quantityValue = normalized;
    if (this.droppedInstanceValue) {
      this.droppedInstanceValue.quantity = normalized;
    }
    this.updateQuantityLabel();
  }

  private ensureQuantityLabel(): void {
    if (this.quantityLabel || !this.visual) {
      return;
    }

    const label = this.scene.add
      .text(this.quantityLabelX, this.quantityLabelY, `×${this.quantityValue}`, {
        fontFamily: 'monospace',
        fontSize: '8px',
        color: '#e8e1c8',
      })
      .setOrigin(0.5, 1);
    this.visual.add(label);
    this.quantityLabel = label;
  }

  private updateQuantityLabel(): void {
    if (this.quantityValue > 1) {
      this.ensureQuantityLabel();
      const label = this.quantityLabel;
      if (label) {
        label.setText?.(`×${this.quantityValue}`);
        label.setVisible?.(true);
      }
      return;
    }

    const label = this.quantityLabel;
    if (!label) {
      return;
    }

    label.setText?.(`×${Math.max(0, this.quantityValue)}`);
    label.setVisible?.(false);
  }

  get interactionId(): string {
    return this.id;
  }

  get interactionPrompt(): string {
    return lootPickupPrompt(this.defId, this.quantity);
  }

  get interactionEnabled(): boolean {
    return !this.destroyed;
  }

  interact(): void {
    if (this.destroyed) {
      return;
    }

    this.onCollect(this);
  }

  toRoll(): LootRoll {
    return { defId: this.defId, quantity: this.quantity };
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.visual?.destroy(true);
    this.visual = null;
  }
}
