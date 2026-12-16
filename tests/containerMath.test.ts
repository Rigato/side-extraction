import { describe, expect, it } from 'vitest';
import { moveOrSwapBetweenGrids } from '../src/shared/containerMath';
import type { GridItem, InventoryGrid, ItemInstance } from '../src/shared/items';
import {
  BACKPACK_GRID_FOR_SWAP,
  CONTAINER_GRID_FOR_SWAP,
} from './fixtures/etapa4';

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return structuredClone(grid);
}

function snapshot(grid: InventoryGrid): string {
  return JSON.stringify(grid);
}

function occupancy(grid: InventoryGrid): string[] {
  return grid.items
    .map((entry) => `${entry.instance.instanceId}@${entry.x},${entry.y}`)
    .sort();
}

function makeGrid(
  width: number,
  height: number,
  items: readonly GridItem[],
): InventoryGrid {
  return { width, height, items: items.map((entry) => structuredClone(entry)) };
}

function entry(instanceId: string, defId: string, x: number, y: number): GridItem {
  return {
    instance: { instanceId, defId, quantity: 1 },
    x,
    y,
  };
}

const SCRAP: ItemInstance = { instanceId: 'scrap-x', defId: 'loot_scrap', quantity: 1 };
const MEDSUPPLIES: ItemInstance = {
  instanceId: 'medsupplies-x',
  defId: 'loot_medsupplies',
  quantity: 1,
};
const ELECTRONICS: ItemInstance = {
  instanceId: 'electronics-x',
  defId: 'loot_electronics',
  quantity: 1,
};
const SHOTGUN: ItemInstance = {
  instanceId: 'shotgun-x',
  defId: 'weapon_shotgun',
  quantity: 1,
};

describe('moveOrSwapBetweenGrids — movimentos simples', () => {
  it('move caixa → mochila sem coordenadas usando autoPlace no destino', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);

    // Eletrônicos 1×1 (P5.5) não fundem com a sucata da mochila: autoPlace em (1,0).
    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'fixture-swap-electronics',
    });

    expect(result).toEqual({ ok: true });
    expect(occupancy(container)).toEqual(['fixture-swap-scrap@0,0']);
    expect(occupancy(backpack)).toEqual([
      'fixture-swap-bag-scrap@0,0',
      'fixture-swap-electronics@1,0',
    ]);
  });

  it('move mochila → caixa sem coordenadas usando autoPlace no destino', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = makeGrid(8, 6, [entry('bag-card', 'item_keycard', 0, 0)]);

    const result = moveOrSwapBetweenGrids({
      from: backpack,
      to: container,
      instanceId: 'bag-card',
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual([]);
    // (0,0) e (1,0) ocupados pela caixa; primeira célula livre é (2,0).
    expect(occupancy(container)).toContain('bag-card@2,0');
  });

  it('move com coordenadas explícitas para a célula pedida', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'fixture-swap-electronics',
      x: 3,
      y: 3,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toContain('fixture-swap-electronics@3,3');
    expect(occupancy(container)).toEqual(['fixture-swap-scrap@0,0']);
  });

  it('falha com item-ausente sem mutar nenhuma grade', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);
    const beforeContainer = snapshot(container);
    const beforeBackpack = snapshot(backpack);

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'nao-existe',
    });

    expect(result).toEqual({ ok: false, reason: 'item-ausente' });
    expect(snapshot(container)).toBe(beforeContainer);
    expect(snapshot(backpack)).toBe(beforeBackpack);
  });

  it('falha com sem-espaco quando o destino está cheio (sem mutação)', () => {
    const from = makeGrid(2, 1, [entry('pistol', 'weapon_pistol', 0, 0)]);
    const to = makeGrid(1, 1, [entry('scrap', 'loot_scrap', 0, 0)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'pistol',
    });

    expect(result).toEqual({ ok: false, reason: 'sem-espaco' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });

  it('falha com sem-espaco em coordenadas fora dos limites', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);
    const before = snapshot(backpack);

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'fixture-swap-electronics',
      x: 8,
      y: 5,
    });

    expect(result).toEqual({ ok: false, reason: 'sem-espaco' });
    expect(snapshot(backpack)).toBe(before);
  });
});

describe('moveOrSwapBetweenGrids — swap atômico', () => {
  it('troca caixa → mochila na célula ocupada nos dois sentidos', () => {
    const container = makeGrid(4, 3, [entry('origin-key', 'item_keycard', 0, 0)]);
    const backpack = makeGrid(8, 6, [entry('dest-scrap', 'loot_scrap', 0, 0)]);

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'origin-key',
      x: 0,
      y: 0,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual(['origin-key@0,0']);
    // O item da mochila desceu para a posição que a origem ocupava na caixa.
    expect(occupancy(container)).toEqual(['dest-scrap@0,0']);
    // As instâncias certas, não apenas a posição.
    expect(
      backpack.items.some((item) => item.instance.instanceId === 'origin-key'),
    ).toBe(true);
    expect(
      container.items.some((item) => item.instance.instanceId === 'dest-scrap'),
    ).toBe(true);
  });

  it('troca mochila → caixa na célula ocupada', () => {
    const container = makeGrid(4, 3, [entry('dest-scrap', 'loot_scrap', 0, 0)]);
    const backpack = makeGrid(8, 6, [entry('origin-key', 'item_keycard', 0, 0)]);

    const result = moveOrSwapBetweenGrids({
      from: backpack,
      to: container,
      instanceId: 'origin-key',
      x: 0,
      y: 0,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual(['dest-scrap@0,0']);
    expect(occupancy(container)).toEqual(['origin-key@0,0']);
  });

  it('falha quando o item de destino não cabe na área da origem', () => {
    const from = makeGrid(4, 3, [entry('origin-scrap', 'loot_scrap', 3, 2)]);
    const to = makeGrid(8, 6, [entry('armor', 'equip_body_armor_basic', 0, 0)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'origin-scrap',
      x: 0,
      y: 0,
    });

    expect(result).toEqual({ ok: false, reason: 'destino-ocupado' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });

  it('falha quando o item movido não cabe na célula alvo', () => {
    const from = makeGrid(8, 6, [entry('shotgun', 'weapon_shotgun', 0, 0)]);
    const to = makeGrid(1, 1, [entry('scrap', 'loot_scrap', 0, 0)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'shotgun',
      x: 0,
      y: 0,
    });

    expect(result).toEqual({ ok: false, reason: 'destino-ocupado' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });

  it('falha quando a célula alvo sobrepõe mais de um item', () => {
    const from = makeGrid(8, 6, [entry('pistol', 'weapon_pistol', 0, 0)]);
    const to = makeGrid(4, 3, [
      entry('scrap-a', 'loot_scrap', 0, 0),
      entry('scrap-b', 'loot_scrap', 1, 0),
    ]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'pistol',
      x: 0,
      y: 0,
    });

    expect(result).toEqual({ ok: false, reason: 'destino-ocupado' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });
});

describe('moveOrSwapBetweenGrids — peso do destino', () => {
  it('falha com peso-excedido sem mutação', () => {
    const from = makeGrid(4, 3, [
      { instance: structuredClone(MEDSUPPLIES), x: 2, y: 2 },
    ]);
    const to = makeGrid(8, 6, []);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: MEDSUPPLIES.instanceId,
      toMaxWeightKg: 48,
      // 47,9 kg + 0,25 kg (medsupplies P5.5) = 48,15 kg > 48 kg.
      fromItemsWeight: (grid) => (grid === to ? 47.9 : 0),
    });

    expect(result).toEqual({ ok: false, reason: 'peso-excedido' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });

  it('aceita exatamente no limite (48 kg)', () => {
    const from = makeGrid(4, 3, [
      { instance: structuredClone(MEDSUPPLIES), x: 2, y: 2 },
    ]);
    const to = makeGrid(8, 6, []);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: MEDSUPPLIES.instanceId,
      toMaxWeightKg: 48,
      fromItemsWeight: (grid) => (grid === to ? 47.75 : 0),
    });

    expect(result.ok).toBe(true);
  });

  it('no swap desconta do peso o item que sai do destino', () => {
    const from = makeGrid(4, 3, [
      { instance: structuredClone(MEDSUPPLIES), x: 2, y: 2 },
    ]);
    const to = makeGrid(8, 6, [entry('bag-scrap', 'loot_scrap', 0, 0)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: MEDSUPPLIES.instanceId,
      x: 0,
      y: 0,
      toMaxWeightKg: 48,
      // 48,1 kg − 0,45 kg (sai) + 0,25 kg (entra) = 47,9 kg.
      fromItemsWeight: (grid) => (grid === to ? 48.1 : 0),
    });

    expect(result.ok).toBe(true);
    expect(occupancy(to)).toContain(`${MEDSUPPLIES.instanceId}@0,0`);
    expect(occupancy(from)).toContain('bag-scrap@2,2');
  });

  it('no swap falha quando o saldo de peso é positivo', () => {
    // P5.5: eletrônicos (0,2 kg) são mais leves que sucata (0,45 kg); usa a
    // espingarda (4,4 kg) como item que entra para o saldo ser positivo.
    const from = makeGrid(4, 3, [
      { instance: structuredClone(SHOTGUN), x: 0, y: 0 },
    ]);
    const to = makeGrid(8, 6, [entry('bag-scrap', 'loot_scrap', 0, 0)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: SHOTGUN.instanceId,
      x: 0,
      y: 0,
      toMaxWeightKg: 48,
      // 47,9 kg − 0,45 kg + 4,4 kg = 51,85 kg.
      fromItemsWeight: (grid) => (grid === to ? 47.9 : 0),
    });

    expect(result).toEqual({ ok: false, reason: 'peso-excedido' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });

  it('usa sumGridWeight(ITEM_DEFS) por padrão quando não há injeção', () => {
    const from = makeGrid(4, 3, [
      { instance: structuredClone(SHOTGUN), x: 0, y: 0 },
    ]);
    // Colete 2×2 (4 kg) já na mochila; shotgun pesa 4,4 kg e não cabe em 8 kg.
    const to = makeGrid(8, 6, [entry('armor', 'equip_body_armor_basic', 0, 0)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: SHOTGUN.instanceId,
      toMaxWeightKg: 8,
    });

    expect(result).toEqual({ ok: false, reason: 'peso-excedido' });
  });

  it('sem toMaxWeightKg não valida peso (destino é a caixa)', () => {
    const from = makeGrid(8, 6, [
      { instance: structuredClone(SHOTGUN), x: 0, y: 0 },
    ]);
    const to = makeGrid(1, 1, []);

    // Não cabe por tamanho, não por peso.
    expect(
      moveOrSwapBetweenGrids({
        from,
        to,
        instanceId: SHOTGUN.instanceId,
      }),
    ).toEqual({ ok: false, reason: 'sem-espaco' });

    const bigBox = makeGrid(4, 3, []);
    expect(
      moveOrSwapBetweenGrids({
        from,
        to: bigBox,
        instanceId: SHOTGUN.instanceId,
      }),
    ).toEqual({ ok: true });
  });
});

describe('moveOrSwapBetweenGrids — mesma grade', () => {
  it('move dentro da grade sem swap e sem limite de peso', () => {
    const grid = makeGrid(2, 2, [
      { instance: structuredClone(SCRAP), x: 0, y: 0 },
    ]);

    const result = moveOrSwapBetweenGrids({
      from: grid,
      to: grid,
      instanceId: SCRAP.instanceId,
      x: 1,
      y: 1,
      toMaxWeightKg: 0,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(grid)).toEqual([`${SCRAP.instanceId}@1,1`]);
  });

  it('falha com item-ausente na mesma grade sem mutação', () => {
    const grid = makeGrid(2, 2, []);
    const result = moveOrSwapBetweenGrids({
      from: grid,
      to: grid,
      instanceId: 'nao-existe',
    });

    expect(result).toEqual({ ok: false, reason: 'item-ausente' });
    expect(grid.items).toHaveLength(0);
  });
});

describe('moveOrSwapBetweenGrids — empilhamento (WP0.2)', () => {
  function ammo(
    instanceId: string,
    defId: string,
    quantity: number,
    x: number,
    y: number,
  ): GridItem {
    return { instance: { instanceId, defId, quantity }, x, y };
  }

  it('arrastar pilha sobre pilha do mesmo defId funde em vez de trocar', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 60, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 90, 2, 2)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
      x: 2,
      y: 2,
    });

    expect(result).toEqual({ ok: true });
    expect(occupancy(from)).toEqual(['box-9mm@1,1']);
    expect(from.items[0]?.instance.quantity).toBe(30);
    expect(to.items).toHaveLength(1);
    expect(to.items[0]?.instance.quantity).toBe(120);
  });

  it('mantém o resto na origem quando a pilha de destino enche', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 100, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 50, 2, 2)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
      x: 2,
      y: 2,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(from)).toEqual(['box-9mm@1,1']);
    const source = from.items[0]?.instance;
    expect(source?.quantity).toBe(30);
    expect(to.items[0]?.instance.quantity).toBe(120);
  });

  it('limita o merge pelo peso do destino', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 100, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 90, 2, 2)]);
    // 90 × 0,015 = 1,35 kg já no destino; teto 1,5 kg deixa 10 unidades (0,15 kg).
    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
      x: 2,
      y: 2,
      toMaxWeightKg: 1.5,
    });

    expect(result.ok).toBe(true);
    expect(to.items[0]?.instance.quantity).toBe(100);
    expect(from.items[0]?.instance.quantity).toBe(90);
  });

  it('sem célula completa pilhas parciais antes de alocar célula nova', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 100, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 80, 3, 3)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
    });

    expect(result.ok).toBe(true);
    expect(occupancy(from)).toEqual([]);
    const quantities = to.items
      .map((entry) => entry.instance.quantity)
      .sort((a, b) => a - b);
    // Pilha cheia 120 + nova pilha com o resto 60.
    expect(quantities).toEqual([60, 120]);
  });

  it('sem célula e sem peso só absorve o que cabe, mantendo o resto na origem', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 100, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 90, 3, 3)]);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
      // 1,35 kg + 0,015/uni: 1,5 kg deixa 10 unidades.
      toMaxWeightKg: 1.5,
    });

    expect(result.ok).toBe(true);
    expect(to.items).toHaveLength(1);
    expect(to.items[0]?.instance.quantity).toBe(100);
    expect(from.items[0]?.instance.quantity).toBe(90);
  });

  it('falha com peso-excedido quando nenhuma unidade cabe', () => {
    const from = makeGrid(4, 3, [ammo('box-9mm', 'ammo_9mm', 100, 1, 1)]);
    const to = makeGrid(8, 6, [ammo('bag-9mm', 'ammo_9mm', 120, 3, 3)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: 'box-9mm',
      toMaxWeightKg: 0,
    });

    expect(result).toEqual({ ok: false, reason: 'peso-excedido' });
    expect(snapshot(from)).toBe(beforeFrom);
    expect(snapshot(to)).toBe(beforeTo);
  });
});
