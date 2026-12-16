import { describe, expect, it } from 'vitest';
import { planQuickStack } from '../src/shared/quickStack';
import type { GridItem, InventoryGrid } from '../src/shared/items';

function item(
  instanceId: string,
  defId: string,
  quantity = 1,
): GridItem['instance'] {
  return { instanceId, defId, quantity };
}

function entry(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
  quantity = 1,
): GridItem {
  return { instance: item(instanceId, defId, quantity), x, y };
}

function grid(
  width: number,
  height: number,
  items: GridItem[],
): InventoryGrid {
  return { width, height, items };
}

function contents(g: InventoryGrid): { defId: string; quantity: number }[] {
  return g.items
    .map((e) => ({ defId: e.instance.defId, quantity: e.instance.quantity }))
    .sort((a, b) => a.defId.localeCompare(b.defId) || a.quantity - b.quantity);
}

describe('planQuickStack — Quick-Stack puro (Mochila → Stash)', () => {
  it('consolida pilha empilhável em pilha parcial existente e cria nova pilha para a sobra', () => {
    const stash = grid(4, 2, [entry('s-ammo', 'ammo_9mm', 0, 0, 60)]);
    const backpack = grid(4, 2, [entry('b-ammo', 'ammo_9mm', 0, 0, 80)]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.movedQuantity).toBe(80);
    expect(result.movedInstances).toBe(1);
    expect(result.backpack.items).toEqual([]);
    // 60 + 60 = 120 na pilha original; 20 restantes numa nova pilha.
    expect(result.stash.items).toEqual([
      { instance: { instanceId: 's-ammo', defId: 'ammo_9mm', quantity: 120 }, x: 0, y: 0 },
      { instance: { instanceId: 'b-ammo', defId: 'ammo_9mm', quantity: 20 }, x: 1, y: 0 },
    ]);
  });

  it('quando a sobra não cabe, completa a pilha existente e mantém o restante na Mochila', () => {
    // Stash 1×1 só comporta uma pilha; 100 + 20 = 120, sobram 30 na mochila.
    const stash = grid(1, 1, [entry('s-ammo', 'ammo_9mm', 0, 0, 100)]);
    const backpack = grid(2, 2, [entry('b-ammo', 'ammo_9mm', 0, 0, 50)]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.movedQuantity).toBe(20);
    expect(result.movedInstances).toBe(0);
    expect(result.stash.items[0]?.instance.quantity).toBe(120);
    expect(result.backpack.items).toEqual([
      { instance: { instanceId: 'b-ammo', defId: 'ammo_9mm', quantity: 30 }, x: 0, y: 0 },
    ]);
    // Conservação: 100 + 50 = 120 + 30.
    const totalBefore = 150;
    const totalAfter =
      result.stash.items.reduce((t, e) => t + e.instance.quantity, 0) +
      result.backpack.items.reduce((t, e) => t + e.instance.quantity, 0);
    expect(totalAfter).toBe(totalBefore);
  });

  it('funde loot empilhável (sucata stackMax 3) de instâncias separadas na pilha da Stash', () => {
    const stash = grid(4, 2, [
      entry('s-scrap', 'loot_scrap', 0, 0, 1),
      entry('s-med', 'loot_medsupplies', 1, 0),
    ]);
    const backpack = grid(4, 2, [
      entry('b-scrap', 'loot_scrap', 0, 0),
      entry('b-scrap-2', 'loot_scrap', 1, 0),
    ]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.movedInstances).toBe(2);
    expect(result.movedQuantity).toBe(2);
    expect(result.backpack.items).toEqual([]);
    const scraps = result.stash.items.filter((e) => e.instance.defId === 'loot_scrap');
    expect(scraps).toHaveLength(1);
    expect(scraps[0]?.instance.instanceId).toBe('s-scrap');
    expect(scraps[0]?.instance.quantity).toBe(3);
    expect(result.stash.items.some((e) => e.instance.defId === 'loot_medsupplies')).toBe(true);
  });

  it('loot empilhável (medsupplies stackMax 4): completa a pilha e aloca sobra em nova célula', () => {
    const stash = grid(3, 2, [entry('s-med', 'loot_medsupplies', 0, 0, 3)]);
    const backpack = grid(3, 2, [entry('b-med', 'loot_medsupplies', 0, 0, 3)]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.movedInstances).toBe(1);
    expect(result.movedQuantity).toBe(3);
    expect(result.backpack.items).toEqual([]);
    expect(result.stash.items).toEqual([
      { instance: { instanceId: 's-med', defId: 'loot_medsupplies', quantity: 4 }, x: 0, y: 0 },
      { instance: { instanceId: 'b-med', defId: 'loot_medsupplies', quantity: 2 }, x: 1, y: 0 },
    ]);
  });

  it('itens sem par na Stash ficam intactos mesmo havendo espaço', () => {
    const stash = grid(4, 2, [entry('s-scrap', 'loot_scrap', 0, 0)]);
    const backpack = grid(4, 2, [
      entry('b-med', 'item_medkit', 0, 0),
      entry('b-ammo', 'ammo_9mm', 1, 0, 30),
      entry('b-scrap', 'loot_scrap', 2, 0),
    ]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.movedInstances).toBe(1);
    expect(result.movedQuantity).toBe(1);
    // Só a sucata (par) saiu; medkit e munição permanecem nas mesmas células.
    expect(result.backpack.items).toEqual([
      backpack.items[0],
      backpack.items[1],
    ]);
  });

  it('nada a mover devolve cópias idênticas sem mutar as entradas', () => {
    const stash = grid(3, 2, [entry('s-scrap', 'loot_scrap', 0, 0)]);
    const backpack = grid(3, 2, [entry('b-med', 'item_medkit', 0, 0)]);
    const stashBefore = JSON.stringify(stash);
    const backpackBefore = JSON.stringify(backpack);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(false);
    expect(result.movedInstances).toBe(0);
    expect(result.movedQuantity).toBe(0);
    expect(result.stash).toEqual(stash);
    expect(result.backpack).toEqual(backpack);
    expect(JSON.stringify(stash)).toBe(stashBefore);
    expect(JSON.stringify(backpack)).toBe(backpackBefore);
  });

  it('sem espaço para item não empilhável com par: mantém na Mochila sem perda', () => {
    const stash = grid(1, 1, [entry('s-key', 'item_keycard', 0, 0)]);
    const backpack = grid(2, 2, [entry('b-key', 'item_keycard', 0, 0)]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(false);
    expect(result.movedInstances).toBe(0);
    expect(result.movedQuantity).toBe(0);
    expect(result.stash).toEqual(stash);
    expect(result.backpack).toEqual(backpack);
  });

  it('nunca muta as grades de entrada mesmo quando move itens', () => {
    const stash = grid(4, 2, [entry('s-ammo', 'ammo_9mm', 0, 0, 60)]);
    const backpack = grid(4, 2, [entry('b-ammo', 'ammo_9mm', 0, 0, 90)]);
    const stashBefore = JSON.stringify(stash);
    const backpackBefore = JSON.stringify(backpack);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(JSON.stringify(stash)).toBe(stashBefore);
    expect(JSON.stringify(backpack)).toBe(backpackBefore);
    expect(contents(result.stash)).toEqual([
      { defId: 'ammo_9mm', quantity: 30 },
      { defId: 'ammo_9mm', quantity: 120 },
    ]);
    expect(result.backpack.items).toEqual([]);
  });

  it('arma não empilhável com mesmo defId na Stash também é transferida se couber', () => {
    const stash = grid(6, 2, [entry('s-pistol', 'weapon_pistol', 0, 0)]);
    const backpack = grid(6, 2, [entry('b-pistol', 'weapon_pistol', 0, 0)]);

    const result = planQuickStack(stash, backpack);

    expect(result.changed).toBe(true);
    expect(result.stash.items.map((e) => e.instance.instanceId)).toEqual([
      's-pistol',
      'b-pistol',
    ]);
    expect(result.backpack.items).toEqual([]);
  });
});
