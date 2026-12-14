import { describe, expect, it } from 'vitest';
import {
  DURABLE_SELL_RATE,
  LOOT_SELL_RATE,
  STARTING_CREDITS,
  TRADER_OFFERS,
  canAfford,
  formatCredits,
  getTraderOffer,
  isSellable,
  planBuy,
  priceFor,
  sellRateFor,
  sellValue,
  sellValueOf,
  type BuyDestination,
} from '../src/shared/economy';
import { getItemDef, type InventoryGrid } from '../src/shared/items';

function grid(width: number, height: number, items: InventoryGrid['items'] = []): InventoryGrid {
  return { width, height, items };
}

function fullGrid(): InventoryGrid {
  return grid(2, 2, [
    { instance: { instanceId: 's0', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
    { instance: { instanceId: 's1', defId: 'loot_scrap', quantity: 1 }, x: 1, y: 0 },
    { instance: { instanceId: 's2', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 1 },
    { instance: { instanceId: 's3', defId: 'loot_scrap', quantity: 1 }, x: 1, y: 1 },
  ]);
}

function destinations(
  stash: InventoryGrid,
  backpack: InventoryGrid = grid(2, 2),
): readonly BuyDestination[] {
  return [
    { target: 'stash', grid: stash },
    {
      target: 'backpack',
      grid: backpack,
      weightKg: 0,
      maxWeightKg: 48,
    },
  ];
}

describe('economia — constantes e taxas', () => {
  it('saldo inicial é 500 CR e formatação é determinística', () => {
    expect(STARTING_CREDITS).toBe(500);
    expect(formatCredits(500)).toBe('500 CR');
    expect(formatCredits(0)).toBe('0 CR');
  });

  it('loot vale 100% e duráveis/consumo 60%', () => {
    expect(LOOT_SELL_RATE).toBe(1);
    expect(DURABLE_SELL_RATE).toBe(0.6);
    expect(sellRateFor('loot')).toBe(1);
    expect(sellRateFor('weapon')).toBe(0.6);
    expect(sellRateFor('mod')).toBe(0.6);
    expect(sellRateFor('equipment')).toBe(0.6);
    expect(sellRateFor('ammo')).toBe(0.6);
    expect(sellRateFor('consumable')).toBe(0.6);
    expect(sellRateFor('explosive')).toBe(0.6);
  });

  it('venda de loot paga o valor cheio da tabela', () => {
    expect(sellValue('loot_scrap', 1)).toBe(10);
    expect(sellValue('loot_electronics', 1)).toBe(35);
    expect(sellValue('loot_medsupplies', 1)).toBe(20);
  });

  it('venda de duráveis paga 60% (arredondado uma vez sobre o total)', () => {
    expect(sellValue('weapon_pistol', 1)).toBe(108);
    expect(sellValue('weapon_smg', 1)).toBe(192);
    expect(sellValue('weapon_shotgun', 1)).toBe(270);
    expect(sellValue('mod_suppressor', 1)).toBe(42);
    expect(sellValue('equip_body_armor_basic', 1)).toBe(36);
    expect(sellValue('item_medkit', 1)).toBe(36);
    expect(sellValue('item_grenade', 1)).toBe(48);
  });

  it('arredonda frações de munição sem acumular erro por unidade', () => {
    expect(sellValue('ammo_9mm', 1)).toBe(1); // 0,6 → 1
    expect(sellValue('ammo_9mm', 10)).toBe(6); // 6,0 → 6 (não 10×1)
    expect(sellValue('ammo_9mm', 120)).toBe(72);
    expect(sellValue('ammo_12g', 1)).toBe(2); // 1,8 → 2
    expect(sellValue('ammo_12g', 20)).toBe(36); // 36,0 → 36
  });

  it('keycard nunca é vendável, mesmo sendo loot', () => {
    expect(isSellable('item_keycard')).toBe(false);
    expect(sellValue('item_keycard', 1)).toBe(0);
    expect(isSellable('loot_scrap')).toBe(true);
    expect(isSellable('item_inexistente')).toBe(false);
  });

  it('quantidade inválida ou defId desconhecido vale zero', () => {
    expect(sellValue('loot_scrap', 0)).toBe(0);
    expect(sellValue('loot_scrap', -1)).toBe(0);
    expect(sellValue('loot_scrap', 1.5)).toBe(0);
    expect(sellValue('item_inexistente', 1)).toBe(0);
    expect(sellValueOf({ instanceId: 'x', defId: 'item_keycard', quantity: 1 })).toBe(0);
  });
});

describe('economia — catálogo do comerciante', () => {
  it('tem as 15 ofertas do v0.1 com IDs únicos e defs conhecidos', () => {
    const ids = TRADER_OFFERS.map((offer) => offer.offerId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(TRADER_OFFERS).toHaveLength(15);

    for (const offer of TRADER_OFFERS) {
      expect(getItemDef(offer.defId)).toBeDefined();
      expect(offer.quantity).toBeGreaterThan(0);
      expect(offer.price).toBe(priceFor(offer.defId, offer.quantity));
      expect(getTraderOffer(offer.offerId)).toBe(offer);
    }
  });

  it('cobre munição, medkit, granada, armas, 5 mods e 3 equipamentos', () => {
    const defs = TRADER_OFFERS.map((offer) => offer.defId);
    for (const defId of [
      'ammo_9mm',
      'ammo_12g',
      'item_medkit',
      'item_grenade',
      'weapon_pistol',
      'weapon_smg',
      'weapon_shotgun',
      'mod_suppressor',
      'mod_compensator',
      'mod_optic',
      'mod_foregrip',
      'mod_extended_mag',
      'equip_body_armor_basic',
      'equip_belt_basic',
      'equip_backpack_basic',
    ]) {
      expect(defs).toContain(defId);
    }
    expect(getTraderOffer('offer_inexistente')).toBeUndefined();
  });

  it('preço é def.value × quantidade (multiplicador 1)', () => {
    expect(getTraderOffer('offer_ammo_9mm')?.price).toBe(60);
    expect(getTraderOffer('offer_ammo_12g')?.price).toBe(60);
    expect(getTraderOffer('offer_item_medkit')?.price).toBe(60);
    expect(getTraderOffer('offer_item_grenade')?.price).toBe(80);
    expect(getTraderOffer('offer_weapon_shotgun')?.price).toBe(450);
    expect(priceFor('item_inexistente', 1)).toBe(0);
  });
});

describe('economia — canAfford / planBuy', () => {
  it('canAfford rejeita saldo insuficiente e valores não finitos', () => {
    expect(canAfford(500, 450)).toBe(true);
    expect(canAfford(449, 450)).toBe(false);
    expect(canAfford(Number.NaN, 1)).toBe(false);
    expect(canAfford(500, Number.NaN)).toBe(false);
    expect(canAfford(500, -1)).toBe(false);
  });

  it('plana compra na stash quando há espaço e debita apenas no sucesso', () => {
    const stash = grid(12, 8);
    const plan = planBuy('offer_item_medkit', 500, destinations(stash));

    expect(plan.ok).toBe(true);
    expect(plan.target).toBe('stash');
    expect(plan.cost).toBe(60);
    expect(plan.remainingCredits).toBe(440);
    expect(plan.offer?.defId).toBe('item_medkit');
    expect(stash.items).toHaveLength(0); // plano puro não muta
  });

  it('recusa compra sem saldo sem propor débito nem destino', () => {
    const stash = grid(12, 8);
    const before = JSON.stringify(stash);
    const plan = planBuy('offer_weapon_shotgun', 100, destinations(stash));

    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe('insufficient-credits');
    expect(plan.cost).toBe(0);
    expect(plan.remainingCredits).toBe(100);
    expect(plan.target).toBeNull();
    expect(JSON.stringify(stash)).toBe(before);
  });

  it('usa a mochila quando a stash está cheia', () => {
    const plan = planBuy('offer_item_medkit', 500, destinations(fullGrid(), grid(2, 2)));

    expect(plan.ok).toBe(true);
    expect(plan.target).toBe('backpack');
  });

  it('recusa quando nenhum destino tem espaço', () => {
    const plan = planBuy('offer_item_medkit', 500, destinations(fullGrid(), fullGrid()));

    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe('no-space');
    expect(plan.remainingCredits).toBe(500);
  });

  it('considera merge de pilhas antes de exigir célula livre', () => {
    const almostFull: InventoryGrid = grid(1, 1, [
      { instance: { instanceId: 'stack', defId: 'ammo_9mm', quantity: 60 }, x: 0, y: 0 },
    ]);
    const plan = planBuy('offer_ammo_9mm', 500, destinations(almostFull, fullGrid()));

    expect(plan.ok).toBe(true);
    expect(plan.target).toBe('stash');
    expect(almostFull.items[0]?.instance.quantity).toBe(60); // plano não muta
  });

  it('respeita o teto de peso na mochila', () => {
    const heavyBackpack: BuyDestination = {
      target: 'backpack',
      grid: grid(2, 2),
      weightKg: 47.5,
      maxWeightKg: 48,
    };
    const plan = planBuy('offer_item_medkit', 500, [heavyBackpack]);

    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe('no-space');
  });

  it('oferta desconhecida falha antes de checar saldo/espaço', () => {
    const plan = planBuy('offer_inexistente', 500, destinations(grid(12, 8)));
    expect(plan.ok).toBe(false);
    expect(plan.reason).toBe('unknown-offer');
  });
});
