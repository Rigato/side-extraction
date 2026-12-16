/**
 * Loot de inimigos e pickups no chão.
 *
 * Ouve `enemy:died` no GameBus, rola a tabela do arquétipo com a seed do evento
 * (determinística) e cria pickups interativos registrados no InteractionSystem.
 * A coleta usa `InventoryPort.addLoot`; se a mochila não couber, o pickup fica
 * no chão e um toast warning é publicado.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { getEnemyArchetype } from '../../shared/combat';
import type { GameEventMap, ToastPayload } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import { getItemDef } from '../../shared/items';
import { resolveDropPosition } from '../../shared/lootDropMath';
import {
  getLootTable,
  rollLootTable,
  type LootRoll,
  type LootTableId,
} from '../../shared/loot';
import type { InventoryPort } from '../../shared/ports';
import { mulberry32 } from '../../shared/rng';
import type { SectorSolid } from '../../shared/sector';
import { LootPickup } from '../entities/LootPickup';
import type { InteractionSystem } from './InteractionSystem';

/**
 * Offset LEGADO usado apenas quando não há sólidos configurados ou nenhuma
 * superfície no alcance: `enemy:died` publica o centro do corpo (78 px), então
 * descer 36 px deixa o pickup ~3 px acima dos pés. Com terreno informado, o
 * WP4.4 usa `resolveDropPosition` e o pickup pousa exatamente em `floorTopY`.
 */
export const LOOT_PICKUP_SPAWN_OFFSET_Y = 36;

const LOOT_PICKUP_SPREAD_X = 16;

export interface LootSystemOptions {
  readonly scene: Phaser.Scene;
  readonly inventory: InventoryPort;
  readonly interaction: InteractionSystem;
  /** Override de toast (testes); padrão publica `ui:toast` no GameBus. */
  readonly onToast?: (payload: ToastPayload) => void;
  /** Catálogo para os sprites de chão (`loot_*`). */
  readonly catalog?: AssetCatalog;
  /**
   * P4/WP4.4: sólidos do setor para assentar o drop na face superior exata.
   * Provider com `this.layout.solids` na RaidScene. Ausente ⇒ comportamento
   * legado (`LOOT_PICKUP_SPAWN_OFFSET_Y`), mantendo compatibilidade com a
   * TestRoomScene e com testes que não montam terreno.
   */
  readonly getSolids?: () => readonly SectorSolid[];
}

function isLootTableId(id: string): id is LootTableId {
  return getLootTable(id) !== null;
}

/** Tabela de loot do arquétipo, ou `null` para arquétipo/tabela desconhecidos. */
export function resolveEnemyLootTable(archetypeId: string): LootTableId | null {
  const archetype = getEnemyArchetype(archetypeId);
  if (!archetype || !isLootTableId(archetype.lootTableId)) {
    return null;
  }

  return archetype.lootTableId;
}

/**
 * Rolagem pura do drop de um inimigo; mesma seed ⇒ mesmo resultado.
 * Devolve lista vazia para arquétipo desconhecido.
 */
export function rollEnemyLoot(archetypeId: string, seed: number): readonly LootRoll[] {
  const tableId = resolveEnemyLootTable(archetypeId);
  if (!tableId) {
    return [];
  }

  const table = getLootTable(tableId);
  if (!table) {
    return [];
  }

  return rollLootTable(table, mulberry32(seed));
}

export class LootSystem {
  private readonly scene: Phaser.Scene;
  private readonly inventory: InventoryPort;
  private readonly interaction: InteractionSystem;
  private readonly onToast: (payload: ToastPayload) => void;
  private readonly catalog: AssetCatalog | undefined;
  private readonly getSolids: () => readonly SectorSolid[];
  private readonly pickups = new Map<string, LootPickup>();
  private readonly unsubscribe: () => void;

  private sequence = 0;
  private destroyed = false;

  constructor(options: LootSystemOptions) {
    this.scene = options.scene;
    this.inventory = options.inventory;
    this.interaction = options.interaction;
    this.catalog = options.catalog;
    this.getSolids = options.getSolids ?? (() => []);
    this.onToast =
      options.onToast ??
      ((payload: ToastPayload): void => {
        gameBus.emit('ui:toast', payload);
      });

    this.unsubscribe = gameBus.on('enemy:died', (payload) => {
      this.onEnemyDied(payload);
    });
  }

  /**
   * Hook da ordem de update 4.4. Pickups são estáticos e a coleta é dirigida
   * pelo InteractionSystem, então não há simulação por frame.
   */
  update(): void {
    // Intencionalmente vazio; mantém a fiação da cena estável.
  }

  /** Pickups ativos, na ordem de criação. */
  getPickups(): readonly LootPickup[] {
    return [...this.pickups.values()];
  }

  getPickupCount(): number {
    return this.pickups.size;
  }

  /**
   * Tenta coletar um pickup. Em sucesso, remove o pickup do mundo; em falha
   * (mochila cheia), mantém o pickup e publica um aviso.
   */
  collect(pickup: LootPickup): boolean {
    if (this.destroyed) {
      return false;
    }

    const tracked = this.pickups.get(pickup.interactionId);
    if (!tracked) {
      return false;
    }

    const result =
      typeof this.inventory.tryAddLoot === 'function'
        ? this.inventory.tryAddLoot(tracked.defId, tracked.quantity)
        : this.inventory.addLoot(tracked.defId, tracked.quantity)
          ? { ok: true as const }
          : { ok: false as const, reason: 'no_space' as const };

    if (!result.ok) {
      const name = getItemDef(tracked.defId)?.name ?? tracked.defId;
      const message =
        result.reason === 'overweight'
          ? `Peso máximo atingido — não é possível carregar ${name}.`
          : result.reason === 'no_backpack'
            ? `Sem mochila equipada para carregar ${name}.`
            : `Sem espaço na mochila para ${name} ×${tracked.quantity}.`;
      this.onToast({
        tone: 'warning',
        message,
      });
      return false;
    }

    this.removePickup(tracked);
    gameBus.emit('audio:sfx', {
      key: 'loot_pickup',
      volume: 0.7,
      x: tracked.interactionPoint.x,
      y: tracked.interactionPoint.y,
    });
    return true;
  }

  /**
   * WP2.2: remove um pickup coletado por facção humana autônoma.
   * Não publica toast nem som de coleta do jogador; devolve o roll removido.
   */
  takePickupForAi(interactionId: string): LootRoll | null {
    if (this.destroyed) {
      return null;
    }
    const tracked = this.pickups.get(interactionId);
    if (!tracked) {
      return null;
    }
    const roll = tracked.toRoll();
    this.removePickup(tracked);
    return roll;
  }

  /** Remove todos os pickups do mundo; mantém a assinatura de `enemy:died`. */
  clear(): void {
    for (const pickup of [...this.pickups.values()]) {
      this.removePickup(pickup);
    }
  }

  reset(): void {
    this.clear();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.clear();
    this.unsubscribe();
  }

  private onEnemyDied(payload: GameEventMap['enemy:died']): void {
    if (this.destroyed) {
      return;
    }

    const tableRolls = rollEnemyLoot(payload.archetypeId, payload.seed);
    if (tableRolls.length === 0 && (!payload.extraLoot || payload.extraLoot.length === 0)) {
      this.onToast({
        tone: 'warning',
        message: `Loot desconhecido para "${payload.archetypeId}".`,
      });
      return;
    }

    const extra = (payload.extraLoot ?? []).filter(
      (roll) => roll.quantity > 0 && getItemDef(roll.defId) !== undefined,
    );
    const rolls: LootRoll[] = [...tableRolls, ...extra];
    const middle = (rolls.length - 1) / 2;
    const solids = this.getSolids();
    rolls.forEach((roll, index) => {
      const offsetX = (index - middle) * LOOT_PICKUP_SPREAD_X;
      // WP4.4: `offsetY` não é somado — o snap usa `floorTopY` exato. O offset
      // legado só vale como fallback quando não há terreno sob o inimigo.
      const legacyY = payload.y + LOOT_PICKUP_SPAWN_OFFSET_Y + (index % 2) * 4;
      const drop = resolveDropPosition(payload.x, payload.y, solids, {
        offsetX,
        fallbackY: legacyY,
      });
      this.spawnPickup(roll, drop.x, drop.y, payload.seed);
    });
  }

  private spawnPickup(
    roll: LootRoll,
    x: number,
    y: number,
    seed: number,
  ): LootPickup {
    this.sequence += 1;
    const id = `loot-${(seed >>> 0).toString(16)}-${this.sequence.toString(36)}`;

    const pickup = new LootPickup(this.scene, {
      id,
      x,
      y,
      roll,
      catalog: this.catalog,
      onCollect: (collected) => {
        this.collect(collected);
      },
    });

    this.pickups.set(id, pickup);
    this.interaction.register(pickup);
    return pickup;
  }

  private removePickup(pickup: LootPickup): void {
    this.pickups.delete(pickup.interactionId);
    this.interaction.unregister(pickup.interactionId);
    pickup.destroy();
  }
}
