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

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'fixture-swap-scrap',
    });

    expect(result).toEqual({ ok: true });
    expect(occupancy(container)).toEqual(['fixture-swap-electronics@1,0']);
    expect(occupancy(backpack)).toEqual([
      'fixture-swap-bag-scrap@0,0',
      'fixture-swap-scrap@1,0',
    ]);
  });

  it('move mochila → caixa sem coordenadas usando autoPlace no destino', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);

    const result = moveOrSwapBetweenGrids({
      from: backpack,
      to: container,
      instanceId: 'fixture-swap-bag-scrap',
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual([]);
    // (0,0) e (1,0)-(1,1) ocupados; primeira célula livre é (2,0).
    expect(occupancy(container)).toContain('fixture-swap-bag-scrap@2,0');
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
      x: 7,
      y: 5,
    });

    expect(result).toEqual({ ok: false, reason: 'sem-espaco' });
    expect(snapshot(backpack)).toBe(before);
  });
});

describe('moveOrSwapBetweenGrids — swap atômico', () => {
  it('troca caixa → mochila na célula ocupada nos dois sentidos', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);

    const result = moveOrSwapBetweenGrids({
      from: container,
      to: backpack,
      instanceId: 'fixture-swap-scrap',
      x: 0,
      y: 0,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual(['fixture-swap-scrap@0,0']);
    // O item da mochila desceu para a posição que a origem ocupava na caixa.
    expect(occupancy(container)).toEqual([
      'fixture-swap-bag-scrap@0,0',
      'fixture-swap-electronics@1,0',
    ]);
    // As instâncias certas, não apenas a posição.
    expect(
      backpack.items.some(
        (item) => item.instance.instanceId === 'fixture-swap-scrap',
      ),
    ).toBe(true);
    expect(
      container.items.some(
        (item) => item.instance.instanceId === 'fixture-swap-bag-scrap',
      ),
    ).toBe(true);
  });

  it('troca mochila → caixa na célula ocupada', () => {
    const container = cloneGrid(CONTAINER_GRID_FOR_SWAP);
    const backpack = cloneGrid(BACKPACK_GRID_FOR_SWAP);

    const result = moveOrSwapBetweenGrids({
      from: backpack,
      to: container,
      instanceId: 'fixture-swap-bag-scrap',
      x: 0,
      y: 0,
    });

    expect(result.ok).toBe(true);
    expect(occupancy(backpack)).toEqual(['fixture-swap-scrap@0,0']);
    expect(occupancy(container)).toEqual([
      'fixture-swap-bag-scrap@0,0',
      'fixture-swap-electronics@1,0',
    ]);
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
      // 47,7 kg + 0,4 kg = 48,1 kg > 48 kg.
      fromItemsWeight: (grid) => (grid === to ? 47.7 : 0),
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
      fromItemsWeight: (grid) => (grid === to ? 47.6 : 0),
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
      // 48,1 kg − 0,5 kg (sai) + 0,4 kg (entra) = 48,0 kg.
      fromItemsWeight: (grid) => (grid === to ? 48.1 : 0),
    });

    expect(result.ok).toBe(true);
    expect(occupancy(to)).toContain(`${MEDSUPPLIES.instanceId}@0,0`);
    expect(occupancy(from)).toContain('bag-scrap@2,2');
  });

  it('no swap falha quando o saldo de peso é positivo', () => {
    const from = makeGrid(4, 3, [
      { instance: structuredClone(ELECTRONICS), x: 0, y: 0 },
    ]);
    const to = makeGrid(8, 6, [entry('bag-scrap', 'loot_scrap', 0, 0)]);
    const beforeFrom = snapshot(from);
    const beforeTo = snapshot(to);

    const result = moveOrSwapBetweenGrids({
      from,
      to,
      instanceId: ELECTRONICS.instanceId,
      x: 0,
      y: 0,
      toMaxWeightKg: 48,
      // 47,8 kg − 0,5 kg + 0,8 kg = 48,1 kg.
      fromItemsWeight: (grid) => (grid === to ? 47.8 : 0),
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
