import { describe, expect, it } from 'vitest';
import {
  addItem,
  autoPlace,
  canPlace,
  canPlaceInBelt,
  carriedWeight,
  findItem,
  moveItem,
  placeItem,
  removeItem,
  splitStack,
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
    expect(canPlace(grid, shotgun, 4, 5)).toBe(false);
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
    const shotgun = makeItem('weapon_shotgun');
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
    expect(moveItem(from, to, medkit.instanceId, 3, 3)).toBe(false);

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

  it('recusa itens maiores que 1×1 mesmo com espaço livre', () => {
    const grid = beltGrid();
    const belt = makeItem('equip_belt_basic'); // 2×1
    const medkit = makeItem('item_medkit'); // 1×2

    expect(canPlaceInBelt(grid, belt, 0, 0)).toBe(false);
    expect(canPlaceInBelt(grid, medkit, 0, 0)).toBe(false);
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

    // 0,5 (sucata) + 0,9 (medkit) + 0,5 (50×9mm) = 1,9 kg.
    expect(carriedWeight(backpack, belt)).toBeCloseTo(1.9, 6);
    expect(carriedWeight(backpack, null)).toBeCloseTo(1.4, 6);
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
