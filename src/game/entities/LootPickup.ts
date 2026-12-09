/**
 * Pickup de loot no chão.
 *
 * Entidade sem corpo físico: só visual procedural pequeno (losango com cor
 * por categoria) e ponto de interação. A coleta é feita pelo `LootSystem` via
 * callback, que valida espaço na mochila antes de remover o pickup.
 */
import type Phaser from 'phaser';
import { getItemDef, type ItemCategory, type ItemId } from '../../shared/items';
import type { LootRoll } from '../../shared/loot';
import type { Vec2 } from '../../shared/state';
import type { Interactable } from '../systems/InteractionSystem';

export const LOOT_PICKUP_DEPTH = 3;
export const LOOT_PICKUP_RADIUS = 7;

/** Cor do losango por categoria de item. */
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

export function lootCategoryColor(defId: ItemId): number {
  const def = getItemDef(defId);
  return def ? LOOT_CATEGORY_COLORS[def.category] : FALLBACK_COLOR;
}

export function lootPickupPrompt(defId: ItemId, quantity: number): string {
  const name = getItemDef(defId)?.name ?? defId;
  const stack = quantity > 1 ? ` ×${quantity}` : '';
  return `COLETAR ${name.toUpperCase()}${stack} [E]`;
}

export interface LootPickupOptions {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly roll: LootRoll;
  /** Chamado em `interact()`; o LootSystem decide se coleta de fato. */
  readonly onCollect: (pickup: LootPickup) => void;
  readonly depth?: number;
}

export class LootPickup implements Interactable {
  readonly interactionKind = 'pickup' as const;
  readonly id: string;
  readonly defId: ItemId;
  readonly quantity: number;
  readonly interactionPoint: Vec2;

  private readonly onCollect: (pickup: LootPickup) => void;
  private visual: Phaser.GameObjects.Container | null = null;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: LootPickupOptions) {
    this.id = options.id;
    this.defId = options.roll.defId;
    this.quantity = options.roll.quantity;
    this.interactionPoint = { x: options.x, y: options.y };
    this.onCollect = options.onCollect;

    this.visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? LOOT_PICKUP_DEPTH);

    const graphics = scene.add.graphics();
    const color = lootCategoryColor(this.defId);
    const diamond = [
      { x: 0, y: -LOOT_PICKUP_RADIUS },
      { x: LOOT_PICKUP_RADIUS, y: 0 },
      { x: 0, y: LOOT_PICKUP_RADIUS },
      { x: -LOOT_PICKUP_RADIUS, y: 0 },
    ];

    // Sombra curta e halo escuro para leitura no chão.
    graphics.fillStyle(0x000000, 0.3);
    graphics.fillEllipse(0, 8, 20, 5);
    graphics.fillStyle(0x0b100e, 0.92);
    graphics.fillCircle(0, 0, LOOT_PICKUP_RADIUS + 5);
    graphics.lineStyle(1, color, 0.45);
    graphics.strokeCircle(0, 0, LOOT_PICKUP_RADIUS + 5);

    graphics.fillStyle(color, 1);
    graphics.fillPoints(diamond, true);
    graphics.lineStyle(1, 0x0b100e, 0.9);
    graphics.strokePoints(diamond, true);
    graphics.fillStyle(0xffffff, 0.55);
    graphics.fillCircle(-2, -3, 1.2);

    this.visual.add(graphics);

    if (this.quantity > 1) {
      const label = scene.add
        .text(0, -18, `×${this.quantity}`, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: '#e8e1c8',
        })
        .setOrigin(0.5, 1);
      this.visual.add(label);
    }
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
