/**
 * Portas entre sistemas da Etapa 2.
 *
 * Interfaces mínimas para que os WPs paralelos não importem a implementação
 * uns dos outros. WP0 congela; nenhum WP pode editar este arquivo.
 */
import type { FactionId } from './combat';
import type { ExplosionSpec } from './explosionMath';
import type { AmmoType, EquipSlot, ItemId, ItemInstance } from './items';
import type { Vec2, WeaponSlotIndex } from './state';

/** Motivo estável de recusa de `InventoryPort.tryAddLoot` (BUG #6). */
export type AddLootFailureReason = 'no_space' | 'overweight' | 'no_backpack';

/** Resultado de `InventoryPort.tryAddLoot`; `reason` orienta o toast do LootSystem. */
export type AddLootResult = { ok: true } | { ok: false; reason: AddLootFailureReason };

/** Consumida por WeaponSystem, LootSystem e InteractionSystem. */
export interface InventoryPort {
  countAmmo(type: AmmoType): number;
  consumeAmmo(type: AmmoType, amount: number): boolean;
  /** true se o item coube na mochila. */
  addLoot(defId: ItemId, quantity: number): boolean;
  /**
   * Variante com motivo de falha (BUG #6). Opcional para mocks/consumidores
   * antigos: sem ela o LootSystem cai em `addLoot` e trata `false` como
   * `no_space`.
   */
  tryAddLoot?(defId: string, quantity: number): AddLootResult;
  getEquippedWeapon(): ItemInstance | null;
  getAttachedMods(): Readonly<Record<EquipSlot, ItemInstance | null>>;
  /** Slots 0/1 do loadout, na ordem. */
  getWeaponSlots(): readonly [ItemInstance | null, ItemInstance | null];
  getActiveWeaponSlot(): WeaponSlotIndex;
}

export interface ProjectileSpawnOptions {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly speed: number;
  readonly damage: number;
  readonly faction: FactionId;
  readonly ownerId: string;
  readonly ttlMs: number;
  /** Penetração de armadura (0..1); omitida equivale a 0. */
  readonly penetration?: number;
  /** Projétil explosivo: dano/raio da explosão ao impactar (ex.: 40mm). */
  readonly explosion?: ExplosionSpec;
}

/** Implementada por ProjectileSystem (WP6); usada por WeaponSystem e EnemyAiSystem. */
export interface ProjectileSpawner {
  spawn(options: ProjectileSpawnOptions): void;
}

/** Alvo de dano registrado no CombatSystem. */
export interface Damageable {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;
  takeDamage(amount: number, sourceFaction: FactionId): void;
  isAlive(): boolean;
}

/** Lida pelos sistemas que devem ignorar input enquanto uma UI está aberta. */
export interface UiModePort {
  isGameplayActive(): boolean;
}
