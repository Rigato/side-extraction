import { describe, expect, it } from 'vitest';
import type { GridItem, ItemInstance } from '../src/shared/items';
import { requireItemDef } from '../src/shared/items';
import { computeCarried, computeLost } from '../src/shared/raid';

let sequence = 0;

function makeInstance(
  defId: string,
  quantity = 1,
  mods?: ItemInstance['mods'],
): ItemInstance {
  sequence += 1;
  const instance: ItemInstance = {
    instanceId: `raid-stats-${sequence.toString().padStart(4, '0')}`,
    defId,
    quantity,
  };

  if (mods) {
    instance.mods = mods;
  }

  return instance;
}

function gridItem(instance: ItemInstance, x = 0, y = 0): GridItem {
  return { instance, x, y };
}

/**
 * Mochila de fixture: arma com dois mods, duas pilhas de 9mm, sucata e medkit.
 *
 * Peso (P5.9): 3,25 (SMG + mods) + 0,90 (60×9mm×0,015) + 0,675 (45×9mm×0,015) + 0,45 (sucata) + 0,45 (medkit) = 5,725 kg.
 * Valor: 455 (SMG + mods) + 60 + 45 + 10 + 60 = 630.
 * Instâncias: 5 (as pilhas de 9mm contam uma cada).
 */
function backpackItems(): GridItem[] {
  const smg = makeInstance('weapon_smg', 1, {
    muzzle: makeInstance('mod_suppressor'),
    optic: makeInstance('mod_optic'),
  });

  return [
    gridItem(smg, 0, 0),
    gridItem(makeInstance('ammo_9mm', 60), 3, 0),
    gridItem(makeInstance('ammo_9mm', 45), 4, 0),
    gridItem(makeInstance('loot_scrap'), 5, 0),
    gridItem(makeInstance('item_medkit'), 6, 0),
  ];
}

describe('computeCarried — extração', () => {
  it('conta instâncias, não unidades de pilha', () => {
    expect(computeCarried(backpackItems()).itemCount).toBe(5);
    expect(computeCarried([gridItem(makeInstance('ammo_9mm', 120))]).itemCount).toBe(1);
  });

  it('soma peso com quantidade de pilha e mods acoplados', () => {
    const carried = computeCarried(backpackItems());
    expect(carried.weightKg).toBeCloseTo(5.725, 10);
  });

  it('soma peso e valor de pilhas cheias de loot com o stackMax vigente', () => {
    const scrap = requireItemDef('loot_scrap');
    const electronics = requireItemDef('loot_electronics');
    const carried = computeCarried([
      gridItem(makeInstance('loot_scrap', scrap.stackMax)),
      gridItem(makeInstance('loot_electronics', electronics.stackMax)),
    ]);

    // P5.5: sucata 1×1 / 0,45 kg / stackMax 3; eletrônicos 1×1 / 0,20 kg / stackMax 5.
    expect(scrap.stackMax).toBe(3);
    expect(electronics.stackMax).toBe(5);
    expect(carried.itemCount).toBe(2);
    expect(carried.weightKg).toBeCloseTo(3 * 0.45 + 5 * 0.2, 10);
    expect(carried.value).toBe(3 * 10 + 5 * 35);
    // As mesmas contagens derivadas diretamente do catálogo.
    expect(carried.weightKg).toBeCloseTo(
      scrap.weightKg * scrap.stackMax + electronics.weightKg * electronics.stackMax,
      10,
    );
    expect(carried.value).toBe(
      scrap.value * scrap.stackMax + electronics.value * electronics.stackMax,
    );
  });

  it('soma valor com quantidade de pilha e mods acoplados', () => {
    const carried = computeCarried(backpackItems());
    expect(carried.value).toBe(630);
  });

  it('usa os pesos/valores reais de ITEM_DEFS para uma pilha cheia', () => {
    const nineMm = requireItemDef('ammo_9mm');
    const carried = computeCarried([gridItem(makeInstance('ammo_9mm', 120))]);

    expect(carried.weightKg).toBeCloseTo(nineMm.weightKg * 120, 10);
    expect(carried.value).toBe(nineMm.value * 120);
  });

  it('retorna zeros para mochila vazia', () => {
    expect(computeCarried([])).toEqual({ itemCount: 0, weightKg: 0, value: 0 });
  });

  it('inclui o valor de mods aninhados na arma', () => {
    const optic = makeInstance('mod_optic');
    const suppressor = makeInstance('mod_suppressor', 1, { optic });
    const smg = makeInstance('weapon_smg', 1, { muzzle: suppressor });
    const carried = computeCarried([gridItem(smg)]);

    // 320 (SMG) + 70 (silenciador) + 65 (mira aninhada).
    expect(carried.value).toBe(455);
    // 2,6 + 0,40 + 0,25.
    expect(carried.weightKg).toBeCloseTo(3.25, 10);
  });

  it('não muta a lista nem as instâncias de entrada', () => {
    const items = backpackItems();
    const snapshot = JSON.stringify(items);

    computeCarried(items);

    expect(JSON.stringify(items)).toBe(snapshot);
  });
});

describe('computeLost — morte/expiração', () => {
  it('agrega por defId, somando as unidades das pilhas', () => {
    const lost = computeLost(backpackItems());

    expect(lost).toEqual([
      { defId: 'ammo_9mm', name: 'Munição 9mm', quantity: 105 },
      { defId: 'item_medkit', name: 'Medkit', quantity: 1 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 1 },
      { defId: 'weapon_smg', name: 'SMG 9mm', quantity: 1 },
    ]);
  });

  it('devolve lista vazia para mochila vazia', () => {
    expect(computeLost([])).toEqual([]);
  });

  it('ordena por defId alfabético, independente da ordem de entrada', () => {
    const items = [
      gridItem(makeInstance('weapon_shotgun')),
      gridItem(makeInstance('loot_scrap')),
      gridItem(makeInstance('ammo_9mm', 10)),
      gridItem(makeInstance('item_medkit')),
    ];

    expect(computeLost(items).map((entry) => entry.defId)).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
      'weapon_shotgun',
    ]);
  });

  it('soma várias pilhas do mesmo defId espalhadas pela lista', () => {
    const items = [
      gridItem(makeInstance('ammo_9mm', 5)),
      gridItem(makeInstance('loot_scrap')),
      gridItem(makeInstance('ammo_9mm', 7)),
    ];

    expect(computeLost(items)).toEqual([
      { defId: 'ammo_9mm', name: 'Munição 9mm', quantity: 12 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 1 },
    ]);
  });

  it('agrega instâncias não empilháveis por quantidade de instâncias', () => {
    const items = [
      gridItem(makeInstance('item_medkit')),
      gridItem(makeInstance('item_medkit')),
    ];

    expect(computeLost(items)).toEqual([
      { defId: 'item_medkit', name: 'Medkit', quantity: 2 },
    ]);
  });

  it('usa o defId como nome quando a definição é desconhecida', () => {
    const unknown = makeInstance('item_desconhecido', 3);

    expect(computeLost([gridItem(unknown)])).toEqual([
      { defId: 'item_desconhecido', name: 'item_desconhecido', quantity: 3 },
    ]);
  });

  it('não muta a lista de entrada', () => {
    const items = backpackItems();
    const snapshot = JSON.stringify(items);

    computeLost(items);

    expect(JSON.stringify(items)).toBe(snapshot);
  });
});
