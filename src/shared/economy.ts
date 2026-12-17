/**
 * Economia funcional (WP0.4): créditos (CR), taxas de venda e catálogo fixo do
 * comerciante do Abrigo.
 *
 * Módulo PURO: sem Phaser, sem React, sem `localStorage` e sem Event Bus. As
 * mesmas funções são usadas pelo `InventorySystem` (backend), pela UI e pelos
 * testes. Regras congeladas da v0.1:
 *
 * - Todo save (antigo ou novo) começa com `STARTING_CREDITS` CR; a migração é
 *   aditiva em `persistence.ts`.
 * - Venda: 100% de `def.value` para `loot`, 60% para todas as outras categorias
 *   (duráveis: arma/mod/equipamento; consumo: munição/consumível/explosivo).
 *   `item_keycard` NUNCA é vendável — o plano pede preservá-lo (inclusive no
 *   `VENDER TODO LOOT`).
 * - Compra: catálogo fixo `TRADER_OFFERS`, com preços de compra próprios em
 *   `TRADER_BUY_PRICES` (tabela dedicada P5.3, por unidade). Os valores de
 *   venda continuam ancorados em `def.value` (loot 100%, demais 60%) e não
 *   são alterados por esta tabela.
 * - `planBuy` valida saldo E espaço ANTES de qualquer débito. Destino:
 *   Stash primeiro; Mochila se a Stash não comportar. Pilhas existentes são
 *   consideradas (merge antes de alocar célula nova) e o peso carregado é
 *   opcionalmente limitado na mochila.
 */
import { addItem } from './inventoryMath';
import {
  ARENA_PASS_ITEM_ID,
  ITEM_DEFS,
  KEYCARD_ITEM_ID,
  MULTITOOL_ITEM_ID,
  getItemDef,
} from './items';
import type {
  EquipSlot,
  GridItem,
  InventoryGrid,
  ItemDef,
  ItemId,
  ItemInstance,
} from './items';

/** Saldo inicial de todo save (migração retrocompatível). */
export const STARTING_CREDITS = 100;

/** Fração de `def.value` paga por itens não-loot na venda. */
export const DURABLE_SELL_RATE = 0.6;

/** Fração de `def.value` paga por itens `loot` na venda. */
export const LOOT_SELL_RATE = 1;

/**
 * Multiplicador legado do preço de compra sobre `def.value × quantidade`.
 * Mantido exportado por compatibilidade; a cobrança atual usa a tabela
 * dedicada `TRADER_BUY_PRICES` (P5.3), que já incorpora os ajustes de preço.
 */
export const TRADER_PRICE_MULTIPLIER = 1;

/** Arredondamento determinístico das transações (sem dependência de locale). */
export function roundCredits(value: number): number {
  return Math.round(value);
}

/** Texto curto e estável de saldo para badges/toasts (testável, sem locale). */
export function formatCredits(credits: number): string {
  return `${roundCredits(credits)} CR`;
}

/** Taxa de venda de uma categoria: loot vale cheio, todo o resto 60%. */
export function sellRateFor(category: ItemDef['category']): number {
  return category === 'loot' ? LOOT_SELL_RATE : DURABLE_SELL_RATE;
}

/**
 * Um item é vendável se existir na tabela canônica e NÃO for o cartão-chave.
 * O cartão é preservado explicitamente até no atalho `VENDER TODO LOOT`.
 */
export function isSellable(defId: ItemId): boolean {
  return (
    defId !== KEYCARD_ITEM_ID &&
    defId !== ARENA_PASS_ITEM_ID &&
    getItemDef(defId) !== undefined
  );
}

/**
 * Valor de venda de `quantity` unidades, arredondado uma única vez sobre o
 * total (`def.value × quantidade × taxa`). DefId desconhecido, quantidade
 * inválida e keycard valem 0 — nunca debitamos/créditamos valores inválidos.
 */
export function sellValue(
  defId: ItemId,
  quantity: number,
  valueMultiplier = 1,
): number {
  if (!isSellable(defId) || !Number.isInteger(quantity) || quantity <= 0) {
    return 0;
  }

  const def = getItemDef(defId);
  if (!def) {
    return 0;
  }

  const multiplier =
    Number.isFinite(valueMultiplier) && valueMultiplier >= 0
      ? valueMultiplier
      : 1;

  return roundCredits(def.value * quantity * sellRateFor(def.category) * multiplier);
}

/** Valor de venda de uma instância já existente (pilha inteira). */
export function sellValueOf(instance: ItemInstance, valueMultiplier = 1): number {
  return sellValue(instance.defId, instance.quantity, valueMultiplier);
}

/** Saldo cobre o preço? Valores não finitos nunca são suficientes. */
export function canAfford(credits: number, price: number): boolean {
  return (
    Number.isFinite(credits) &&
    Number.isFinite(price) &&
    credits >= price &&
    price >= 0
  );
}

/* -------------------------------------------------------------------------- */
/* Catálogo fixo do comerciante (v0.1 + P5.3)                                  */
/* -------------------------------------------------------------------------- */

/**
 * Preços de compra do Comerciante por **unidade** (P5.3, tabela dedicada).
 *
 * Mantidos separados de `def.value` para que a venda (loot 100%, duráveis 60%)
 * e o custo de reparo continuem ancorados em `def.value` sem inflacionar a
 * revenda de equipamentos. `equip_backpack_expedition` não é vendida.
 */
export const TRADER_BUY_PRICES: Readonly<Record<string, number>> = {
  // Munição e consumíveis básicos
  ammo_9mm: 75 / 60,
  ammo_12g: 80 / 20,
  ammo_556: 120 / 45,
  ammo_762: 120 / 30,
  ammo_40mm: 170 / 5,
  item_medkit: 80,
  item_medkit_large: 240,
  item_grenade: 110,
  item_multitool: 220,
  item_arena_pass: 350,
  // Armas
  weapon_pistol: 240,
  weapon_smg: 650,
  weapon_carbine: 950,
  weapon_shotgun: 1100,
  weapon_rifle: 1450,
  weapon_sniper: 2200,
  weapon_grenade_launcher: 2800,
  // Mods
  mod_suppressor: 200,
  mod_compensator: 180,
  mod_optic: 190,
  mod_foregrip: 160,
  mod_extended_mag: 220,
  mod_stock_light: 180,
  mod_stock_heavy: 240,
  // Armaduras, capacetes e máscara
  equip_body_armor_light: 180,
  equip_body_armor_basic: 320,
  equip_body_armor_tactical: 780,
  equip_body_armor_heavy: 1650,
  equip_helmet_tactical: 420,
  equip_gas_mask: 480,
  // Cintos
  equip_belt_basic: 90,
  equip_belt_t2: 280,
  equip_belt_t3: 650,
  // Mochilas (expedition não é vendida)
  equip_backpack_pouch: 60,
  equip_backpack_small: 260,
  equip_backpack_basic: 620,
  equip_backpack_large: 1450,
};

export interface TraderOffer {
  /** ID estável do comando `cmd:buyItem`. */
  readonly offerId: string;
  readonly defId: ItemId;
  readonly quantity: number;
  /** Preço em CR (inteiro, determinístico). */
  readonly price: number;
}

/**
 * Preço determinístico unitário da tabela dedicada de compra:
 * `round(preçoUnitário × quantidade)`. DefId desconhecido, fora da tabela ou
 * quantidade inválida devolvem 0.
 */
export function priceFor(defId: ItemId, quantity: number): number {
  if (!getItemDef(defId) || !Number.isInteger(quantity) || quantity <= 0) {
    return 0;
  }

  const unitPrice = TRADER_BUY_PRICES[defId];
  if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice) || unitPrice <= 0) {
    return 0;
  }

  return roundCredits(unitPrice * quantity * TRADER_PRICE_MULTIPLIER);
}

function offer(defId: ItemId, quantity: number): TraderOffer {
  return {
    offerId: `offer_${defId}`,
    defId,
    quantity,
    price: priceFor(defId, quantity),
  };
}

/**
 * Catálogo do comerciante: 15 ofertas da v0.1 + 18 do P2.1 (4 armas, 3
 * calibres, 2 coronhas, 3 armaduras de tier, 2 cintos, 2 mochilas e 2
 * capacetes/máscara) + 1 do WP3.3 (Passe da Arena) + 1 do WP4.7 (Multitool
 * Tática) + 1 da P5.3 (Pochete Improvisada) + 1 da P5.9 (Medkit Tático).
 * 37 ofertas; a Mochila de Expedição não é vendida no Comerciante.
 *
 * Preços vêm de `TRADER_BUY_PRICES` (tabela própria da P5.3).
 */
export const TRADER_OFFERS: readonly TraderOffer[] = [
  offer('ammo_9mm', 60),
  offer('ammo_12g', 20),
  offer('ammo_556', 45),
  offer('ammo_762', 30),
  offer('ammo_40mm', 5),
  offer('item_medkit', 1),
  offer('item_medkit_large', 1),
  offer('item_grenade', 1),
  offer('weapon_pistol', 1),
  offer('weapon_smg', 1),
  offer('weapon_shotgun', 1),
  offer('weapon_carbine', 1),
  offer('weapon_rifle', 1),
  offer('weapon_sniper', 1),
  offer('weapon_grenade_launcher', 1),
  offer('mod_suppressor', 1),
  offer('mod_compensator', 1),
  offer('mod_optic', 1),
  offer('mod_foregrip', 1),
  offer('mod_extended_mag', 1),
  offer('mod_stock_light', 1),
  offer('mod_stock_heavy', 1),
  offer('equip_body_armor_basic', 1),
  offer('equip_body_armor_light', 1),
  offer('equip_body_armor_tactical', 1),
  offer('equip_body_armor_heavy', 1),
  offer('equip_belt_basic', 1),
  offer('equip_belt_t2', 1),
  offer('equip_belt_t3', 1),
  offer('equip_backpack_pouch', 1),
  offer('equip_backpack_small', 1),
  offer('equip_backpack_basic', 1),
  offer('equip_backpack_large', 1),
  offer('equip_helmet_tactical', 1),
  offer('equip_gas_mask', 1),
  // WP3.3: ingresso da Arena de Sobrevivência (alto valor, 350 CR).
  offer('item_arena_pass', 1),
  // WP4.7: Multitool Tática (ferramenta de 3 cargas para desmontar itens em
  // campo; na Base a desmontagem é gratuita com +20%).
  offer(MULTITOOL_ITEM_ID, 1),
];

/** Busca uma oferta por ID; `undefined` para IDs desconhecidos. */
export function getTraderOffer(offerId: string): TraderOffer | undefined {
  return TRADER_OFFERS.find((entry) => entry.offerId === offerId);
}

/* -------------------------------------------------------------------------- */
/* Planejamento de compra                                                       */
/* -------------------------------------------------------------------------- */

export type BuyTarget = 'stash' | 'backpack';

export type BuyFailure = 'unknown-offer' | 'insufficient-credits' | 'no-space';

/** Destino candidato, em ordem de preferência (o chamador decide a ordem). */
export interface BuyDestination {
  readonly target: BuyTarget;
  readonly grid: InventoryGrid;
  /**
   * Peso já carregado e teto aceito (só faz sentido na mochila; a stash não
   * tem limite). Quando informados, a compra é recusada se ultrapassar `max`.
   */
  readonly weightKg?: number;
  readonly maxWeightKg?: number;
}

export interface BuyPlan {
  /** `true` somente quando saldo E espaço foram validados. */
  readonly ok: boolean;
  readonly reason: BuyFailure | null;
  readonly offer: TraderOffer | null;
  /** Destino escolhido quando `ok`. */
  readonly target: BuyTarget | null;
  /** Preço debitado quando `ok`; 0 em caso de falha. */
  readonly cost: number;
  /** Saldo após a compra quando `ok`; saldo original em caso de falha. */
  readonly remainingCredits: number;
}

function failed(
  reason: BuyFailure,
  credits: number,
  offer: TraderOffer | null = null,
): BuyPlan {
  return { ok: false, reason, offer, target: null, cost: 0, remainingCredits: credits };
}

/**
 * Cópia estrutural mínima para simular `addItem` sem tocar na grade real.
 * Mods acoplados também são copiados para que a simulação não compartilhe
 * referências mutáveis com o estado do sistema.
 */
function cloneGridForPlan(grid: InventoryGrid): InventoryGrid {
  const cloneEntry = (entry: GridItem): GridItem => {
    const instance: ItemInstance = { ...entry.instance };
    if (entry.instance.mods) {
      const mods: Partial<Record<EquipSlot, ItemInstance>> = {};
      for (const slot of ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'] as const) {
        const mod = entry.instance.mods[slot];
        if (mod) {
          mods[slot] = { ...mod };
        }
      }
      instance.mods = mods;
    }
    return { instance, x: entry.x, y: entry.y };
  };

  return {
    width: grid.width,
    height: grid.height,
    items: grid.items.map(cloneEntry),
  };
}

/** Cabe na grade? Considera merge de pilhas antes de alocar célula nova. */
function fitsInDestination(
  destination: BuyDestination,
  def: ItemDef,
  quantity: number,
): boolean {
  const clone = cloneGridForPlan(destination.grid);
  const result = addItem(clone, {
    instanceId: `plan-${def.id}`,
    defId: def.id,
    quantity,
  });
  if (result.remainingQuantity > 0) {
    return false;
  }

  const weightKg = destination.weightKg;
  const maxWeightKg = destination.maxWeightKg;
  if (weightKg !== undefined && maxWeightKg !== undefined) {
    if (weightKg + def.weightKg * quantity > maxWeightKg + 1e-9) {
      return false;
    }
  }

  return true;
}

/**
 * Planeja uma compra sem mutar nada. Ordem de validação: oferta → saldo →
 * espaço (Stash, depois Mochila). Nunca debita se não houver espaço: o custo
 * e o saldo retornados só são aplicados pelo backend quando `ok === true`.
 */
export function planBuy(
  offerId: string,
  credits: number,
  destinations: readonly BuyDestination[],
): BuyPlan {
  const offer = getTraderOffer(offerId);
  if (!offer) {
    return failed('unknown-offer', credits);
  }

  if (!canAfford(credits, offer.price)) {
    return failed('insufficient-credits', credits, offer);
  }

  const def = ITEM_DEFS[offer.defId];
  if (!def) {
    return failed('unknown-offer', credits, offer);
  }

  for (const destination of destinations) {
    if (!fitsInDestination(destination, def, offer.quantity)) {
      continue;
    }

    return {
      ok: true,
      reason: null,
      offer,
      target: destination.target,
      cost: offer.price,
      remainingCredits: credits - offer.price,
    };
  }

  return failed('no-space', credits, offer);
}
