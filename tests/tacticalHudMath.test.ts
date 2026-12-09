import { describe, expect, it } from 'vitest';
import type { InventoryGrid } from '../src/shared/items';
import {
  countItemInGrid,
  tacticalHudFromGrids,
} from '../src/shared/tacticalHudMath';

function grid(defIds: readonly string[]): InventoryGrid {
  return {
    width: 8,
    height: 6,
    items: defIds.map((defId, index) => ({
      instance: { instanceId: `i-${index}`, defId, quantity: 1 },
      x: index % 8,
      y: Math.floor(index / 8),
    })),
  };
}

describe('tacticalHudMath — estado do HUD v0.4', () => {
  it('conta itens por def em todas as células', () => {
    expect(countItemInGrid(grid(['item_grenade', 'loot_scrap', 'item_grenade']), 'item_grenade')).toBe(
      2,
    );
    expect(countItemInGrid(grid([]), 'item_keycard')).toBe(0);
  });

  it('soma granadas da mochila e do cinto', () => {
    const backpack = grid(['item_grenade', 'item_medkit']);
    const belt = grid(['item_grenade']);

    expect(tacticalHudFromGrids(backpack, belt, false)).toEqual({
      grenadeCount: 2,
      hasKeycard: false,
      vaultDoorOpen: false,
    });
  });

  it('detecta o keycard no cinto e preserva o estado da porta', () => {
    expect(
      tacticalHudFromGrids(grid(['loot_scrap']), grid(['item_keycard']), true),
    ).toEqual({ grenadeCount: 0, hasKeycard: true, vaultDoorOpen: true });
  });

  it('trata cinto ausente como vazio', () => {
    expect(tacticalHudFromGrids(grid(['item_grenade']), null, false)).toEqual({
      grenadeCount: 1,
      hasKeycard: false,
      vaultDoorOpen: false,
    });
  });

  it('não muta as grades recebidas', () => {
    const backpack = grid(['item_grenade', 'item_keycard']);
    const belt = grid(['item_grenade']);
    const before = JSON.stringify({ backpack, belt });

    tacticalHudFromGrids(backpack, belt, false);
    expect(JSON.stringify({ backpack, belt })).toBe(before);
  });
});
