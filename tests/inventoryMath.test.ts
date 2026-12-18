import { describe, expect, it } from 'vitest';
import {
  addItem,
  autoPlace,
  canPlace,
  canPlaceInBelt,
  carriedWeight,
  equippedWeightKg,
  findItem,
  itemAtCell,
  mergeInstanceIntoGrid,
  mergeStacksBetweenGrids,
  moveItem,
  placeItem,
  removeItem,
  sortGrid,
  splitStack,
  stackMergeRoom,
  totalStackRoom,
} from '../src/shared/inventoryMath';
import type { InventoryGrid, ItemInstance } from '../src/shared/items';

let sequence = 0;

function makeItem(defId: string, quantity = 1): ItemInstance {
  sequence += 1;
  return {
    instanceId: `math-${sequence.toString().padStart(4, '0')}`,
    defId,
    quantity,
  };
}

function makeGrid(
  width: number,
  height: number,
  items: InventoryGrid['items'] = [],
): InventoryGrid {
  return { width, height, items };
}

function isPlacedAt(grid: InventoryGrid, item: ItemInstance, x: number, y: number): boolean {
  const entry = findItem(grid, item.instanceId);
  return entry !== undefined && entry.x === x && entry.y === y;
}

describe('findItem / removeItem', () => {
  it('encontra e remove a instância correta', () => {
    const medkit = makeItem('item_medkit');
    const scrap = makeItem('loot_scrap');
    const grid = makeGrid(4, 4);

    expect(placeItem(grid, medkit, 1, 0)).toBe(true);
    expect(placeItem(grid, scrap, 3, 3)).toBe(true);

    expect(findItem(grid, medkit.instanceId)?.instance).toBe(medkit);
    expect(findItem(grid, 'missing')).toBeUndefined();

    expect(removeItem(grid, medkit.instanceId)).toBe(medkit);
    expect(findItem(grid, medkit.instanceId)).toBeUndefined();
    expect(grid.items).toHaveLength(1);
    expect(removeItem(grid, medkit.instanceId)).toBeNull();
  });
});

describe('canPlace', () => {
  it('aceita posições dentro dos limites e rejeita as que vazam', () => {
    const grid = makeGrid(8, 6);
    const shotgun = makeItem('weapon_shotgun');

    expect(canPlace(grid, shotgun, 4, 4)).toBe(true);
    expect(canPlace(grid, shotgun, 0, 0)).toBe(true);
    expect(canPlace(grid, shotgun, 5, 4)).toBe(false);
    expect(canPlace(grid, shotgun, 4, 6)).toBe(false);
    expect(canPlace(grid, shotgun, -1, 0)).toBe(false);
    expect(canPlace(grid, shotgun, 0, -1)).toBe(false);
    expect(canPlace(grid, shotgun, 0.5, 0)).toBe(false);
  });

  it('rejeita item maior que a grade', () => {
    const grid = makeGrid(2, 2);
    const shotgun = makeItem('weapon_shotgun');

    expect(canPlace(grid, shotgun, 0, 0)).toBe(false);
    expect(placeItem(grid, shotgun, 0, 0)).toBe(false);
    expect(autoPlace(grid, shotgun)).toBeNull();
    expect(grid.items).toHaveLength(0);
  });

  it('detecta sobreposição e respeita ignoreInstanceId', () => {
    const grid = makeGrid(8, 6);
    const shotgun = makeItem('weapon_shotgun');
    const pistol = makeItem('weapon_pistol');

    expect(placeItem(grid, shotgun, 0, 0)).toBe(true);

    expect(canPlace(grid, pistol, 3, 0)).toBe(false);
    expect(canPlace(grid, pistol, 4, 0)).toBe(true);
    expect(canPlace(grid, pistol, 0, 0, shotgun.instanceId)).toBe(true);
    expect(canPlace(grid, pistol, 0, 0)).toBe(false);
  });

  it('rejeita defId desconhecido', () => {
    const grid = makeGrid(4, 4);
    const unknown = makeItem('does_not_exist');

    expect(canPlace(grid, unknown, 0, 0)).toBe(false);
    expect(placeItem(grid, unknown, 0, 0)).toBe(false);
    expect(autoPlace(grid, unknown)).toBeNull();
  });
});

describe('placeItem', () => {
  it('é atômico: falha sem alterar a grade', () => {
    const grid = makeGrid(2, 2);
    const shotgun = makeItem('weapon_shotgun');

    expect(placeItem(grid, shotgun, 0, 0)).toBe(false);
    expect(grid.items).toHaveLength(0);
  });

  it('empilha entradas sem fundir pilhas automaticamente', () => {
    const grid = makeGrid(2, 2);
    const first = makeItem('ammo_9mm', 60);
    const second = makeItem('ammo_9mm', 60);

    expect(placeItem(grid, first, 0, 0)).toBe(true);
    expect(placeItem(grid, second, 1, 0)).toBe(true);
    expect(grid.items).toHaveLength(2);
    expect(grid.items[0]?.instance.quantity).toBe(60);
    expect(grid.items[1]?.instance.quantity).toBe(60);
  });
});

describe('autoPlace', () => {
  it('varre linha a linha da primeira posição livre', () => {
    const grid = makeGrid(5, 2);
    // 4×2 para preservar a geometria original do teste (a shotgun virou 4×1).
    const shotgun = makeItem('weapon_rifle');
    const ammo = makeItem('ammo_9mm');

    expect(placeItem(grid, shotgun, 0, 0)).toBe(true);
    expect(autoPlace(grid, ammo)).toEqual({ x: 4, y: 0 });

    expect(placeItem(grid, ammo, 4, 0)).toBe(true);
    const nextAmmo = makeItem('ammo_9mm');
    expect(autoPlace(grid, nextAmmo)).toEqual({ x: 4, y: 1 });

    expect(placeItem(grid, nextAmmo, 4, 1)).toBe(true);
    expect(autoPlace(grid, makeItem('ammo_9mm'))).toBeNull();
  });

  it('devolve null com a grade completamente cheia', () => {
    const grid = makeGrid(8, 6);

    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        expect(placeItem(grid, makeItem('loot_scrap'), x, y)).toBe(true);
      }
    }

    expect(grid.items).toHaveLength(48);
    expect(autoPlace(grid, makeItem('ammo_9mm'))).toBeNull();
    expect(placeItem(grid, makeItem('ammo_9mm'), 0, 0)).toBe(false);
    expect(grid.items).toHaveLength(48);
  });
});

describe('moveItem', () => {
  it('move entre grades e usa autoPlace quando não há coordenadas', () => {
    const from = makeGrid(8, 6);
    const to = makeGrid(4, 4);
    const medkit = makeItem('item_medkit');

    expect(placeItem(from, medkit, 2, 3)).toBe(true);
    expect(moveItem(from, to, medkit.instanceId)).toBe(true);

    expect(from.items).toHaveLength(0);
    expect(to.items).toHaveLength(1);
    expect(isPlacedAt(to, medkit, 0, 0)).toBe(true);
  });

  it('move para coordenadas explícitas válidas', () => {
    const from = makeGrid(8, 6);
    const to = makeGrid(4, 4);
    const medkit = makeItem('item_medkit');

    expect(placeItem(from, medkit, 0, 0)).toBe(true);
    expect(moveItem(from, to, medkit.instanceId, 2, 1)).toBe(true);
    expect(isPlacedAt(to, medkit, 2, 1)).toBe(true);
  });

  it('faz rollback quando o destino não couber', () => {
    const from = makeGrid(4, 4);
    const to = makeGrid(2, 2);
    const medkit = makeItem('item_medkit');

    expect(placeItem(from, medkit, 1, 1)).toBe(true);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 2; x += 1) {
        expect(placeItem(to, makeItem('loot_scrap'), x, y)).toBe(true);
      }
    }

    expect(moveItem(from, to, medkit.instanceId)).toBe(false);
    expect(from.items).toHaveLength(1);
    expect(isPlacedAt(from, medkit, 1, 1)).toBe(true);
    expect(to.items).toHaveLength(4);
  });

  it('faz rollback com coordenadas inválidas', () => {
    const from = makeGrid(8, 6);
    const to = makeGrid(4, 4);
    const medkit = makeItem('item_medkit');

    expect(placeItem(from, medkit, 0, 0)).toBe(true);
    expect(moveItem(from, to, medkit.instanceId, 4, 3)).toBe(false);

    expect(from.items).toHaveLength(1);
    expect(isPlacedAt(from, medkit, 0, 0)).toBe(true);
    expect(to.items).toHaveLength(0);
  });

  it('reposiciona dentro da mesma grade e faz rollback em falha', () => {
    const grid = makeGrid(8, 6);
    const shotgun = makeItem('weapon_shotgun');

    expect(placeItem(grid, shotgun, 0, 0)).toBe(true);
    expect(moveItem(grid, grid, shotgun.instanceId, 4, 3)).toBe(true);
    expect(grid.items).toHaveLength(1);
    expect(isPlacedAt(grid, shotgun, 4, 3)).toBe(true);

    expect(moveItem(grid, grid, shotgun.instanceId, 5, 0)).toBe(false);
    expect(grid.items).toHaveLength(1);
    expect(isPlacedAt(grid, shotgun, 4, 3)).toBe(true);
  });

  it('mantém a origem intacta para instância inexistente', () => {
    const from = makeGrid(4, 4);
    const to = makeGrid(4, 4);
    const scrap = makeItem('loot_scrap');
    expect(placeItem(from, scrap, 0, 0)).toBe(true);

    expect(moveItem(from, to, 'missing')).toBe(false);
    expect(from.items).toHaveLength(1);
    expect(to.items).toHaveLength(0);
  });
});

describe('addItem (pilhas)', () => {
  it('funde mesmo defId até o limite da pilha', () => {
    const grid = makeGrid(4, 4);
    const first = makeItem('ammo_9mm', 60);
    const second = makeItem('ammo_9mm', 60);

    expect(addItem(grid, first)).toEqual({ addedQuantity: 60, remainingQuantity: 0 });
    expect(addItem(grid, second)).toEqual({ addedQuantity: 60, remainingQuantity: 0 });

    expect(grid.items).toHaveLength(1);
    expect(grid.items[0]?.instance).toBe(first);
    expect(first.quantity).toBe(120);
    expect(second.quantity).toBe(0);
  });

  it('abre nova pilha quando a existente está no limite', () => {
    const grid = makeGrid(2, 1);
    const fullStack = makeItem('ammo_9mm', 120);
    const extra = makeItem('ammo_9mm', 1);

    expect(placeItem(grid, fullStack, 0, 0)).toBe(true);
    expect(addItem(grid, extra)).toEqual({ addedQuantity: 1, remainingQuantity: 0 });

    expect(grid.items).toHaveLength(2);
    expect(grid.items[0]?.instance.quantity).toBe(120);
    expect(isPlacedAt(grid, extra, 1, 0)).toBe(true);
    expect(extra.quantity).toBe(1);
  });

  it('devolve a sobra quando a grade não tem espaço', () => {
    const grid = makeGrid(1, 1);
    const fullStack = makeItem('ammo_12g', 40);
    const extra = makeItem('ammo_12g', 5);

    expect(placeItem(grid, fullStack, 0, 0)).toBe(true);
    expect(addItem(grid, extra)).toEqual({ addedQuantity: 0, remainingQuantity: 5 });

    expect(grid.items).toHaveLength(1);
    expect(fullStack.quantity).toBe(40);
    expect(extra.quantity).toBe(5);
  });

  it('nunca funde itens não empilháveis', () => {
    const grid = makeGrid(4, 4);
    const first = makeItem('weapon_pistol');
    const second = makeItem('weapon_pistol');

    expect(addItem(grid, first)).toEqual({ addedQuantity: 1, remainingQuantity: 0 });
    expect(addItem(grid, second)).toEqual({ addedQuantity: 1, remainingQuantity: 0 });

    expect(grid.items).toHaveLength(2);
    expect(first.quantity).toBe(1);
    expect(second.quantity).toBe(1);
  });
});

describe('canPlaceInBelt (v0.3.2)', () => {
  function beltGrid(): InventoryGrid {
    return makeGrid(3, 1);
  }

  it('aceita somente itens 1×1 dentro dos limites', () => {
    const grid = beltGrid();
    const scrap = makeItem('loot_scrap');

    expect(canPlaceInBelt(grid, scrap, 0, 0)).toBe(true);
    expect(canPlaceInBelt(grid, scrap, 2, 0)).toBe(true);
    expect(canPlaceInBelt(grid, scrap, 3, 0)).toBe(false);
    expect(canPlaceInBelt(grid, scrap, 0, 1)).toBe(false);
  });

  it('recusa itens maiores que 1×1 mesmo com espaço livre e aceita medkit/cinto 1×1', () => {
    const grid = beltGrid();
    const belt = makeItem('equip_belt_basic'); // 1×1 (P6.4)
    const medkit = makeItem('item_medkit'); // 1×1 (P5.9)
    const medkitLarge = makeItem('item_medkit_large'); // 2×1

    expect(canPlaceInBelt(grid, belt, 0, 0)).toBe(true);
    expect(canPlaceInBelt(grid, medkit, 0, 0)).toBe(true);
    expect(canPlaceInBelt(grid, medkitLarge, 0, 0)).toBe(false);
  });

  it('respeita sobreposição e defId desconhecido', () => {
    const grid = beltGrid();
    const first = makeItem('loot_scrap');
    const second = makeItem('loot_scrap');
    const unknown = makeItem('does_not_exist');

    expect(canPlaceInBelt(grid, first, 1, 0)).toBe(true);
    expect(placeItem(grid, first, 1, 0)).toBe(true);
    expect(canPlaceInBelt(grid, second, 1, 0)).toBe(false);
    expect(canPlaceInBelt(grid, second, 0, 0)).toBe(true);
    expect(canPlaceInBelt(grid, unknown, 0, 0)).toBe(false);
  });
});

describe('carriedWeight (v0.3.2)', () => {
  it('soma mochila + cinto e aceita cinto ausente', () => {
    const backpack = makeGrid(4, 4);
    const belt = makeGrid(3, 1);

    expect(placeItem(backpack, makeItem('loot_scrap'), 0, 0)).toBe(true);
    expect(placeItem(backpack, makeItem('item_medkit'), 1, 0)).toBe(true);
    expect(placeItem(belt, makeItem('ammo_9mm', 50), 0, 0)).toBe(true);

    // 0,45 (sucata) + 0,45 (medkit) = 0,90 sem cinto; + 0,75 (50×9mm) = 1,65 kg.
    expect(carriedWeight(backpack, belt)).toBeCloseTo(1.65, 6);
    expect(carriedWeight(backpack, null)).toBeCloseTo(0.9, 6);
  });

  it('conta o mods acoplados como no peso da grade', () => {
    const backpack = makeGrid(4, 4);
    const weapon = makeItem('weapon_smg');
    weapon.mods = {
      optic: { instanceId: 'math-mod', defId: 'mod_optic', quantity: 1 },
    };

    expect(placeItem(backpack, weapon, 0, 0)).toBe(true);
    expect(carriedWeight(backpack, null)).toBeCloseTo(2.85, 6);
  });

  it('P5.3: soma equipamento vestido (armas com mods, armadura, capacete, cinto e mochila)', () => {
    const backpack = makeGrid(4, 4);
    const beltGrid = makeGrid(3, 1);
    expect(placeItem(backpack, makeItem('ammo_9mm', 120), 0, 0)).toBe(true); // 1,8
    expect(placeItem(backpack, makeItem('item_medkit'), 1, 0)).toBe(true); // 0,45
    expect(placeItem(beltGrid, makeItem('loot_scrap'), 0, 0)).toBe(true); // 0,45

    const suppressor = makeItem('mod_suppressor'); // 0,4
    suppressor.mods = { optic: makeItem('mod_optic') }; // 0,25 aninhado
    const pistol = makeItem('weapon_pistol'); // 1,2
    pistol.mods = { muzzle: suppressor, optic: makeItem('mod_optic') }; // +0,25
    const armor = makeItem('equip_body_armor_basic'); // 4,0
    const helmet = makeItem('equip_helmet_tactical'); // 1,2
    const belt = makeItem('equip_belt_basic'); // 0,35
    const bag = makeItem('equip_backpack_pouch'); // 0,25

    const equipped = { weapons: [pistol, null], armor, helmet, belt, backpack: bag };
    // Arma 1,2 + 0,4 + 0,25 + 0,25 = 2,1; resto 4,0 + 1,2 + 0,35 + 0,25 = 5,8.
    expect(equippedWeightKg(equipped)).toBeCloseTo(7.9, 6);
    expect(equippedWeightKg(null)).toBe(0);
    expect(equippedWeightKg({})).toBe(0);

    // Grades 2,25 + 0,45 = 2,70; equipado 7,9; total 10,60 kg.
    expect(carriedWeight(backpack, beltGrid, equipped)).toBeCloseTo(10.6, 6);
    // Chamada de 2 args continua somando só as grades.
    expect(carriedWeight(backpack, beltGrid)).toBeCloseTo(2.7, 6);
    // Equipado nulo/ausente não altera.
    expect(carriedWeight(backpack, beltGrid, null)).toBeCloseTo(2.7, 6);
  });

  it('P5.3: safeGrid do Pet não participa do carriedWeight', () => {
    const backpack = makeGrid(4, 4);
    const belt = makeGrid(3, 1);
    expect(placeItem(backpack, makeItem('item_medkit'), 0, 0)).toBe(true); // 0,45
    const safeGrid = makeGrid(2, 2);
    expect(placeItem(safeGrid, makeItem('loot_electronics'), 0, 0)).toBe(true); // 0,2 no cofre

    const equipped = { weapons: [makeItem('weapon_pistol')] }; // 1,2
    // 0,45 (mochila) + 1,2 (pistola equipada); o eletrônico do safeGrid fica isento.
    expect(carriedWeight(backpack, belt, equipped)).toBeCloseTo(1.65, 6);
    expect(carriedWeight(backpack, null)).toBeCloseTo(0.45, 6);
  });
});

describe('splitStack', () => {
  it('divide uma pilha e deixa a origem reduzida', () => {
    const grid = makeGrid(4, 4);
    const stack = makeItem('ammo_12g', 40);
    expect(placeItem(grid, stack, 0, 0)).toBe(true);

    const split = splitStack(grid, stack.instanceId, 15, 'split-1');
    expect(split).toEqual({ instanceId: 'split-1', defId: 'ammo_12g', quantity: 15 });
    expect(stack.quantity).toBe(25);
    expect(grid.items).toHaveLength(1);

    expect(split).not.toBeNull();
    if (split) {
      expect(placeItem(grid, split, 1, 0)).toBe(true);
    }
    expect(grid.items).toHaveLength(2);
  });

  it('rejeita divisões inválidas e itens não empilháveis', () => {
    const grid = makeGrid(4, 4);
    const stack = makeItem('ammo_9mm', 60);
    const rifle = makeItem('weapon_smg');
    expect(placeItem(grid, stack, 0, 0)).toBe(true);
    expect(placeItem(grid, rifle, 0, 1)).toBe(true);

    expect(splitStack(grid, stack.instanceId, 0, 'bad-1')).toBeNull();
    expect(splitStack(grid, stack.instanceId, 60, 'bad-2')).toBeNull();
    expect(splitStack(grid, stack.instanceId, 61, 'bad-3')).toBeNull();
    expect(splitStack(grid, stack.instanceId, 1.5, 'bad-4')).toBeNull();
    expect(splitStack(grid, 'missing', 10, 'bad-5')).toBeNull();
    expect(splitStack(grid, stack.instanceId, 10, stack.instanceId)).toBeNull();
    expect(splitStack(grid, rifle.instanceId, 1, 'bad-6')).toBeNull();
    expect(stack.quantity).toBe(60);
  });

  it('rejeita novo instanceId que já existe na grade', () => {
    const grid = makeGrid(4, 4);
    const first = makeItem('ammo_9mm', 60);
    const second = makeItem('ammo_9mm', 60);
    expect(placeItem(grid, first, 0, 0)).toBe(true);
    expect(placeItem(grid, second, 1, 0)).toBe(true);

    expect(splitStack(grid, first.instanceId, 10, second.instanceId)).toBeNull();
    expect(first.quantity).toBe(60);
  });
});

describe('empilhamento — itemAtCell / stackMergeRoom (WP0.2)', () => {
  it('encontra o item que cobre a célula e ignora a instância pedida', () => {
    // 2×2 (armadura básica) cobre (1,0), (2,0), (1,1) e (2,1).
    const armor = makeItem('equip_body_armor_basic');
    const scrap = makeItem('loot_scrap');
    const grid = makeGrid(4, 4);
    placeItem(grid, armor, 1, 0);
    placeItem(grid, scrap, 3, 3);

    expect(itemAtCell(grid, 1, 1)?.instance).toBe(armor);
    expect(itemAtCell(grid, 2, 2)).toBeNull();
    expect(itemAtCell(grid, 1, 0, armor.instanceId)).toBeNull();
    expect(itemAtCell(grid, 3, 3)?.instance).toBe(scrap);
  });

  it('calcula o espaço restante respeitando stackMax', () => {
    expect(stackMergeRoom(makeItem('ammo_9mm', 60), makeItem('ammo_9mm', 60))).toBe(60);
    expect(stackMergeRoom(makeItem('ammo_9mm', 60), makeItem('ammo_9mm', 120))).toBe(0);
    expect(stackMergeRoom(makeItem('ammo_9mm', 60), makeItem('ammo_12g', 0))).toBe(0);
    // P5.5: loot empilha (sucata stackMax 3; 1 + 1 ainda aceita mais 1).
    expect(stackMergeRoom(makeItem('loot_scrap'), makeItem('loot_scrap'))).toBe(1);
    expect(stackMergeRoom(makeItem('loot_scrap', 3), makeItem('loot_scrap', 3))).toBe(0);
    expect(stackMergeRoom(makeItem('loot_electronics', 5), makeItem('loot_electronics', 5))).toBe(0);
    expect(stackMergeRoom(makeItem('loot_medsupplies', 2), makeItem('loot_medsupplies', 3))).toBe(1);

    const same = makeItem('ammo_9mm', 10);
    expect(stackMergeRoom(same, same)).toBe(0);
  });

  it('soma o espaço de pilha disponível na grade', () => {
    const grid = makeGrid(4, 4);
    placeItem(grid, makeItem('ammo_9mm', 100), 0, 0);
    placeItem(grid, makeItem('ammo_9mm', 120), 1, 0);
    placeItem(grid, makeItem('ammo_12g', 10), 2, 0);

    expect(totalStackRoom(grid, makeItem('ammo_9mm', 50))).toBe(20);
    expect(totalStackRoom(grid, makeItem('ammo_12g', 20))).toBe(20);
    expect(totalStackRoom(grid, makeItem('loot_scrap'))).toBe(0);
  });
});

describe('mergeStacksBetweenGrids (WP0.2)', () => {
  it('funde A em B e remove A quando a pilha zera', () => {
    const grid = makeGrid(4, 4);
    const source = makeItem('ammo_9mm', 60);
    const target = makeItem('ammo_9mm', 40);
    placeItem(grid, source, 0, 0);
    placeItem(grid, target, 1, 0);

    const result = mergeStacksBetweenGrids({
      from: grid,
      to: grid,
      sourceInstanceId: source.instanceId,
      targetInstanceId: target.instanceId,
    });

    expect(result).toEqual({
      moved: 60,
      remainingSource: 0,
      removedSource: true,
      targetQuantity: 100,
    });
    expect(findItem(grid, source.instanceId)).toBeUndefined();
    expect(findItem(grid, target.instanceId)?.instance.quantity).toBe(100);
  });

  it('mantém o resto em A quando B enche antes', () => {
    const grid = makeGrid(4, 4);
    const source = makeItem('ammo_9mm', 100);
    const target = makeItem('ammo_9mm', 50);
    placeItem(grid, source, 0, 0);
    placeItem(grid, target, 1, 0);

    const result = mergeStacksBetweenGrids({
      from: grid,
      to: grid,
      sourceInstanceId: source.instanceId,
      targetInstanceId: target.instanceId,
    });

    expect(result).toMatchObject({ moved: 70, remainingSource: 30, removedSource: false });
    expect(source.quantity).toBe(30);
    expect(target.quantity).toBe(120);
  });

  it('respeita maxQuantity (peso) e é no-op sem espaço', () => {
    const from = makeGrid(4, 4);
    const to = makeGrid(4, 4);
    const source = makeItem('ammo_12g', 40);
    const target = makeItem('ammo_12g', 20);
    placeItem(from, source, 0, 0);
    placeItem(to, target, 0, 0);

    const capped = mergeStacksBetweenGrids({
      from,
      to,
      sourceInstanceId: source.instanceId,
      targetInstanceId: target.instanceId,
      maxQuantity: 5,
    });
    expect(capped.moved).toBe(5);
    expect(target.quantity).toBe(25);
    expect(source.quantity).toBe(35);

    const unchanged = mergeStacksBetweenGrids({
      from,
      to,
      sourceInstanceId: source.instanceId,
      targetInstanceId: target.instanceId,
      maxQuantity: 0,
    });
    expect(unchanged.moved).toBe(0);
    expect(source.quantity).toBe(35);
    expect(target.quantity).toBe(25);
  });

  it('não funde defIds diferentes nem itens não empilháveis', () => {
    const grid = makeGrid(4, 4);
    const pistol = makeItem('weapon_pistol');
    const otherPistol = makeItem('weapon_pistol');
    placeItem(grid, pistol, 0, 0);
    placeItem(grid, otherPistol, 1, 0);

    expect(
      mergeStacksBetweenGrids({
        from: grid,
        to: grid,
        sourceInstanceId: pistol.instanceId,
        targetInstanceId: otherPistol.instanceId,
      }).moved,
    ).toBe(0);
  });
});

describe('mergeInstanceIntoGrid — transferência rápida (WP0.2)', () => {
  it('completa pilhas parciais antes de alocar célula nova', () => {
    const grid = makeGrid(4, 4);
    const target = makeItem('ammo_9mm', 100);
    placeItem(grid, target, 2, 2);

    const incoming = makeItem('ammo_9mm', 50);
    const result = mergeInstanceIntoGrid(grid, incoming);

    expect(result).toEqual({ mergedQuantity: 20, remainingQuantity: 30 });
    expect(target.quantity).toBe(120);
    expect(incoming.quantity).toBe(30);
    expect(grid.items).toHaveLength(1);
  });

  it('respeita maxQuantity e nunca passa de stackMax', () => {
    const grid = makeGrid(4, 4);
    placeItem(grid, makeItem('ammo_9mm', 110), 0, 0);
    placeItem(grid, makeItem('ammo_9mm', 100), 1, 0);

    const incoming = makeItem('ammo_9mm', 100);
    const result = mergeInstanceIntoGrid(grid, incoming, 15);

    expect(result.mergedQuantity).toBe(15);
    expect(result.remainingQuantity).toBe(85);
    expect(grid.items.map((entry) => entry.instance.quantity)).toEqual([120, 105]);
  });

  it('não consome nada para itens não empilháveis (stackMax 1)', () => {
    const grid = makeGrid(4, 4);
    placeItem(grid, makeItem('item_keycard'), 0, 0);

    const incoming = makeItem('item_keycard');
    expect(mergeInstanceIntoGrid(grid, incoming)).toEqual({
      mergedQuantity: 0,
      remainingQuantity: 1,
    });
  });

  it('funde loot empilhável respeitando o stackMax (loot_scrap 3)', () => {
    const grid = makeGrid(4, 4);
    const target = makeItem('loot_scrap', 2);
    placeItem(grid, target, 0, 0);

    const incoming = makeItem('loot_scrap', 3);
    expect(mergeInstanceIntoGrid(grid, incoming)).toEqual({
      mergedQuantity: 1,
      remainingQuantity: 2,
    });
    expect(target.quantity).toBe(3);
    expect(incoming.quantity).toBe(2);
  });
});

describe('sortGrid (WP0.2)', () => {
  it('consolida pilhas do mesmo defId em stacks cheios + 1 parcial', () => {
    const grid = makeGrid(8, 6);
    const a = makeItem('ammo_9mm', 50);
    const b = makeItem('ammo_9mm', 40);
    const c = makeItem('ammo_9mm', 30);
    placeItem(grid, a, 5, 4);
    placeItem(grid, b, 0, 3);
    placeItem(grid, c, 2, 1);

    const sorted = sortGrid(grid);
    expect(sorted).not.toBeNull();
    if (!sorted) {
      return;
    }

    const ammo = sorted.items.filter((entry) => entry.instance.defId === 'ammo_9mm');
    expect(ammo).toHaveLength(1);
    expect(ammo[0]?.instance.quantity).toBe(120);
    expect(ammo[0]?.instance.instanceId).toBe(a.instanceId);
    // A grade de entrada permanece intacta.
    expect(grid.items).toHaveLength(3);
    expect(countQuantity(grid, 'ammo_9mm')).toBe(120);
  });

  it('ordena por categoria, área, altura, defId e quantidade', () => {
    const grid = makeGrid(8, 6);
    placeItem(grid, makeItem('loot_scrap'), 0, 0);
    placeItem(grid, makeItem('item_medkit'), 2, 0);
    placeItem(grid, makeItem('mod_optic'), 4, 2);
    placeItem(grid, makeItem('weapon_pistol'), 0, 2);
    placeItem(grid, makeItem('equip_body_armor_basic'), 4, 0);
    placeItem(grid, makeItem('item_grenade'), 6, 0);
    placeItem(grid, makeItem('ammo_9mm', 30), 6, 2);

    const sorted = sortGrid(grid);
    expect(sorted).not.toBeNull();
    if (!sorted) {
      return;
    }

    const defs = sorted.items.map((entry) => entry.instance.defId);
    expect(defs).toEqual([
      'weapon_pistol', // weapon
      'equip_body_armor_basic', // equipment
      'mod_optic', // mod
      'ammo_9mm', // ammo
      'item_medkit', // consumable 1×2 (h 2)
      'item_grenade', // explosive
      'loot_scrap', // loot
    ]);
    // Empacotamento topo→base, esquerda→direita.
    expect(sorted.items[0]).toMatchObject({ x: 0, y: 0 });
    expect(sorted.items[1]).toMatchObject({ x: 2, y: 0 });
  });

  it('desempata por área e altura dentro da categoria', () => {
    const grid = makeGrid(10, 8);
    placeItem(grid, makeItem('weapon_pistol'), 0, 0); // 2×1
    placeItem(grid, makeItem('weapon_shotgun'), 3, 0); // 4×2
    placeItem(grid, makeItem('weapon_smg'), 0, 3); // 3×2

    const sorted = sortGrid(grid);
    expect(sorted).not.toBeNull();
    if (!sorted) {
      return;
    }

    // P5.9: shotgun 4×1 e smg 2×2 empatam em área (4); altura desempata smg (2) antes de shotgun (1); pistol (2) por último.
    expect(sorted.items.map((entry) => entry.instance.defId)).toEqual([
      'weapon_smg',
      'weapon_shotgun',
      'weapon_pistol',
    ]);
    expect(sorted.items.map((entry) => ({ x: entry.x, y: entry.y }))).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 6, y: 0 },
    ]);
  });

  it('aborta sem perda quando um defId é desconhecido (mantém layout)', () => {
    const grid = makeGrid(4, 4);
    placeItem(grid, makeItem('loot_scrap'), 0, 0);
    // Entrada inválida/hostil: `placeItem` recusaria, então injetamos direto.
    grid.items.push({
      instance: makeItem('def_desconhecido'),
      x: 2,
      y: 2,
    });

    expect(sortGrid(grid)).toBeNull();
    expect(grid.items).toHaveLength(2);
  });

  it('aborta quando uma instância acima de stackMax exigiria ID novo', () => {
    const grid = makeGrid(4, 4);
    placeItem(grid, makeItem('ammo_9mm', 200), 0, 0);

    expect(sortGrid(grid)).toBeNull();
    expect(grid.items[0]?.instance.quantity).toBe(200);
  });

  it('devolve grade vazia equivalente para grade vazia', () => {
    const sorted = sortGrid(makeGrid(2, 2));
    expect(sorted).toEqual({ width: 2, height: 2, items: [] });
  });
});

function countQuantity(grid: InventoryGrid, defId: string): number {
  return grid.items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

describe('WP2.1 — empilhamento e ordenação das novas munições', () => {
  it('funde pilhas de 5.56/7.62/40mm até stackMax e consolida no sortGrid', () => {
    const grid = makeGrid(8, 6);
    placeItem(grid, makeItem('ammo_556', 80), 5, 4);
    placeItem(grid, makeItem('ammo_556', 30), 1, 3);
    placeItem(grid, makeItem('ammo_40mm', 4), 0, 2);
    placeItem(grid, makeItem('ammo_40mm', 8), 3, 1);
    placeItem(grid, makeItem('loot_scrap'), 7, 5);

    const sorted = sortGrid(grid);
    expect(sorted).not.toBeNull();
    if (!sorted) {
      return;
    }

    const stacks556 = sorted.items
      .filter((entry) => entry.instance.defId === 'ammo_556')
      .map((entry) => entry.instance.quantity)
      .sort((a, b) => b - a);
    expect(stacks556).toEqual([90, 20]);

    const stacks40 = sorted.items
      .filter((entry) => entry.instance.defId === 'ammo_40mm')
      .map((entry) => entry.instance.quantity)
      .sort((a, b) => b - a);
    expect(stacks40).toEqual([10, 2]);
    expect(countQuantity(sorted, 'ammo_556')).toBe(110);
    expect(countQuantity(sorted, 'ammo_40mm')).toBe(12);
  });

  it('stackMergeRoom respeita o stackMax de 40mm (10) e não mistura calibres', () => {
    expect(stackMergeRoom(makeItem('ammo_40mm', 4), makeItem('ammo_40mm', 8))).toBe(2);
    expect(stackMergeRoom(makeItem('ammo_40mm', 4), makeItem('ammo_762', 8))).toBe(0);
    expect(totalStackRoom(makeGrid(2, 1, [
      { instance: makeItem('ammo_762', 50), x: 0, y: 0 },
    ]), makeItem('ammo_762', 20))).toBe(10);
  });
});
