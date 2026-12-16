/**
 * Loot de inimigos e pickups no chão.
 *
 * Ouve `enemy:died` no GameBus, rola a tabela do arquétipo com a seed do evento
 * (determinística) e cria pickups interativos registrados no InteractionSystem.
 * A coleta usa a porta opcional `tryAddLootPartial` (fallback para
 * `tryAddLoot`/`addLoot`); coleta parcial atualiza a quantidade restante do
 * pickup no chão (P5.4/BUG #1) e falha total publica toast warning.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { getEnemyArchetype } from '../../shared/combat';
import type { GameEventMap, ToastPayload } from '../../shared/events';
import { gameBus } from '../../shared/gameBus';
import { getItemDef, type ItemInstance } from '../../shared/items';
import { resolveDropPosition } from '../../shared/lootDropMath';
import {
  getLootTable,
  rollLootTable,
  type LootRoll,
  type LootTableId,
} from '../../shared/loot';
import type {
  AddLootFailureReason,
  AddLootResult,
  InventoryPort,
} from '../../shared/ports';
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

/** Porta estrutural opcional para coleta parcial (P5.4/BUG #1). */
interface PartialLootInventory {
  tryAddLootPartial?(
    defId: string,
    quantity: number,
  ): {
    readonly absorbed: number;
    readonly remaining: number;
    readonly reason: AddLootFailureReason | null;
  };
  /**
   * P5.6: coleta uma instância completa preservando durability/mods. O
   * `InventoryPort` congelado não a declara, então usamos este contrato
   * estrutural opcional (compatível com `InventorySystem.tryAddLootInstance`).
   */
  tryAddLootInstance?(instance: ItemInstance): AddLootResult;
}

/** Hash FNV-1a estável (uint32) para gerar seeds determinísticos de ID. */
function hashSeed(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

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
  /**
   * P5.6: lote de drops consecutivos do jogador. O índice avança em chamadas
   * síncronas seguidas (ex.: `dropEquippedEquipment` emite mochila + itens no
   * mesmo tick) e zera deterministicamente (a) quando a coordenada-base muda
   * ou (b) no próximo microtask, garantindo que eventos isolados caiam em
   * `offsetX = 0` e lotes simultâneos se espalhem 0, +16, −16, +32, −32...
   */
  private droppedBatchIndex = 0;
  private droppedBatchBaseX: number | null = null;
  private droppedBatchBaseY: number | null = null;
  private droppedBatchResetScheduled = false;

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

    const requested = tracked.quantity;
    const partialInventory = this.inventory as InventoryPort & PartialLootInventory;
    let absorbed = 0;
    let remaining = requested;
    let reason: AddLootFailureReason | null = null;
    const droppedInstance = tracked.getDroppedInstance();

    if (
      droppedInstance &&
      typeof partialInventory.tryAddLootInstance === 'function'
    ) {
      // P5.6: instância dropada preserva durability/mods (inclusive
      // auto-equip de arma em slot livre). `tryAddLootInstance` é tudo-ou-nada
      // (`AddLootResult`: `{ ok: true }` | `{ ok: false, reason }`).
      const result = partialInventory.tryAddLootInstance({
        ...droppedInstance,
        defId: tracked.defId,
        quantity: requested,
      });
      if (result.ok) {
        absorbed = requested;
        remaining = 0;
        reason = null;
      } else {
        absorbed = 0;
        remaining = requested;
        reason = result.reason;
      }
    } else if (typeof partialInventory.tryAddLootPartial === 'function') {
      const result = partialInventory.tryAddLootPartial(
        tracked.defId,
        requested,
      );
      absorbed = Math.max(0, result.absorbed);
      if (absorbed > requested) {
        absorbed = requested;
      }
      remaining =
        absorbed >= requested
          ? 0
          : Math.max(0, result.remaining);
      reason = absorbed >= requested ? null : result.reason;
    } else if (typeof this.inventory.tryAddLoot === 'function') {
      const result = this.inventory.tryAddLoot(tracked.defId, requested);
      absorbed = result.ok ? requested : 0;
      remaining = result.ok ? 0 : requested;
      reason = result.ok ? null : result.reason;
    } else {
      const ok = this.inventory.addLoot(tracked.defId, requested);
      absorbed = ok ? requested : 0;
      remaining = ok ? 0 : requested;
      reason = ok ? null : 'no_space';
    }

    if (absorbed <= 0) {
      const name = getItemDef(tracked.defId)?.name ?? tracked.defId;
      const message =
        reason === 'overweight'
          ? `Peso máximo atingido — não é possível carregar ${name}.`
          : reason === 'no_backpack'
            ? `Sem mochila equipada para carregar ${name}.`
            : `Sem espaço na mochila para ${name} ×${requested}.`;
      this.onToast({
        tone: 'warning',
        message,
      });
      return false;
    }

    if (remaining > 0) {
      // Coleta parcial (P5.4/BUG #1): mantém o pickup no chão com o restante
      // e sem toast de falha; o próximo E coleta o que sobrou.
      tracked.setQuantity(remaining);
      this.emitPickupSfx(tracked);
      return true;
    }

    this.removePickup(tracked);
    this.emitPickupSfx(tracked);
    return true;
  }

  private emitPickupSfx(pickup: LootPickup): void {
    gameBus.emit('audio:sfx', {
      key: 'loot_pickup',
      volume: 0.7,
      x: pickup.interactionPoint.x,
      y: pickup.interactionPoint.y,
    });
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

  /**
   * P5.6: spawna no chão uma instância completa largada na raid (item, arma ou
   * equipamento), preservando durability/mods para a coleta via `E`.
   * Posiciona aos pés do jogador com `resolveDropPosition` (mesma convenção do
   * `enemy:died`: `player.y` já é o pé — origem 0.5,1 — então sem offset
   * vertical legado) e aplica spread horizontal determinístico em lotes
   * síncronos consecutivos.
   */
  spawnDroppedInstance(
    instance: ItemInstance,
    x: number,
    y: number,
  ): LootPickup | null {
    if (this.destroyed || !instance) {
      return null;
    }

    const quantity = Number.isFinite(instance.quantity)
      ? Math.trunc(instance.quantity)
      : 0;
    if (quantity <= 0) {
      return null;
    }

    const offsetX = this.nextDroppedSpreadOffset(x, y);
    const solids = this.getSolids();
    const drop = resolveDropPosition(x, y, solids, {
      offsetX,
      fallbackY: y,
    });
    const roll: LootRoll = { defId: instance.defId, quantity };
    const seed = hashSeed(`${instance.instanceId}:${instance.defId}`);
    return this.spawnPickup(roll, drop.x, drop.y, seed, instance);
  }

  /** Próximo `offsetX` do lote de drops: 0, +16, −16, +32, −32... */
  private nextDroppedSpreadOffset(x: number, y: number): number {
    const baseChanged =
      this.droppedBatchBaseX === null ||
      this.droppedBatchBaseY === null ||
      Math.abs(this.droppedBatchBaseX - x) > 0.5 ||
      Math.abs(this.droppedBatchBaseY - y) > 0.5;

    if (baseChanged) {
      this.droppedBatchIndex = 0;
      this.droppedBatchBaseX = x;
      this.droppedBatchBaseY = y;
    }

    const index = this.droppedBatchIndex;
    this.droppedBatchIndex += 1;

    if (!this.droppedBatchResetScheduled) {
      this.droppedBatchResetScheduled = true;
      void Promise.resolve().then(() => {
        // Fim do lote síncrono: eventos isolados seguintes voltam ao centro.
        this.droppedBatchIndex = 0;
        this.droppedBatchBaseX = null;
        this.droppedBatchBaseY = null;
        this.droppedBatchResetScheduled = false;
      });
    }

    if (index === 0) {
      return 0;
    }
    const magnitude = Math.ceil(index / 2) * LOOT_PICKUP_SPREAD_X;
    return index % 2 === 1 ? magnitude : -magnitude;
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
    droppedInstance?: ItemInstance,
  ): LootPickup {
    this.sequence += 1;
    const id = `loot-${(seed >>> 0).toString(16)}-${this.sequence.toString(36)}`;

    const pickup = new LootPickup(this.scene, {
      id,
      x,
      y,
      roll,
      catalog: this.catalog,
      ...(droppedInstance ? { droppedInstance } : {}),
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
