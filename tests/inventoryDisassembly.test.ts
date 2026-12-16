/**
 * WP4.7 Fase 2 — backend da desmontagem diferenciada.
 *
 * O modo é detectado pelo InventorySystem (stash travada + run ativa ⇒ campo;
 * stash disponível e fora de raid ⇒ Base), não pela UI. Os planos puros de
 * `disassemblyMath` são a única fonte de regras; aqui verificamos o commit
 * atômico, o consumo/quebra da Multitool, o +20% da Base, a grade de origem
 * dos materiais e a persistência no save do slot ativo (`saveSink`).
 */
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { GameEventMap } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import {
  BACKPACK_GRID,
  STASH_GRID,
  type GridItem,
  type ItemInstance,
} from '../src/shared/items';
import { createDefaultSave, type SaveData } from '../src/shared/persistence';
import { fixedNow } from './ui/helpers';

function item(
  instanceId: string,
  defId: string,
  x = 0,
  y = 0,
  quantity = 1,
  durability?: number,
): GridItem {
  const instance: ItemInstance = { instanceId, defId, quantity };
  if (durability !== undefined) {
    instance.durability = durability;
  }
  return { instance, x, y };
}

function grid(width: number, height: number, items: GridItem[]) {
  return { width, height, items };
}

function count(items: GridItem[], defId: string): number {
  return items
    .filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function setup(overrides: Partial<SaveData> = {}, raid = false) {
  const bus = new GameBus();
  const toasts: Array<Extract<GameEventMap['ui:toast'], { message: string }>> = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
  const base = createDefaultSave({ now: fixedNow });
  const system = new InventorySystem({
    bus,
    initialSave: { ...base, ...overrides },
    saveSink: sink,
    now: fixedNow,
  });
  if (raid) {
    system.setStashAvailable(false);
    system.setRaidWasActive(true);
  }
  return { system, bus, toasts, sink };
}

function beltSave(beltItems: GridItem[], backpackItems: GridItem[]): Partial<SaveData> {
  const base = createDefaultSave({ now: fixedNow });
  return {
    belt: grid(3, 1, beltItems),
    backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, backpackItems),
    loadout: {
      ...base.loadout,
      equipment: {
        ...base.loadout.equipment,
        belt: item('belt-equip', 'equip_belt_basic').instance,
      },
    },
  };
}

describe('InventorySystem — desmontagem em campo com Multitool (WP4.7)', () => {
  it('sem Multitool utilizável falha, avisa REQUER MULTITOOL e preserva o item', () => {
    const { system, toasts } = setup(
      {
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('field-pistol', 'weapon_pistol'),
        ]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(false);
    expect(
      system.getBackpack().items.some((e) => e.instance.instanceId === 'field-pistol'),
    ).toBe(true);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(0);
    expect(toasts.at(-1)?.message).toContain('REQUER MULTITOOL');
  });

  it('Multitool na Mochila: gasta 1 carga e entrega o rendimento base de campo', () => {
    const { system, toasts, sink } = setup(
      {
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('field-pistol', 'weapon_pistol'),
          item('bag-tool', 'item_multitool', 4, 0),
        ]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(true);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(2);
    expect(
      system.getBackpack().items.some((e) => e.instance.instanceId === 'field-pistol'),
    ).toBe(false);
    const tool = system
      .getBackpack()
      .items.find((e) => e.instance.defId === 'item_multitool');
    expect(tool?.instance.durability).toBe(2);
    expect(toasts.at(-1)?.message).not.toContain('quebrada');
    expect(sink.schedule).toHaveBeenCalled();
  });

  it('Multitool no Cinto: a carga é gasta lá e o resultado vai para a Mochila', () => {
    const { system } = setup(
      beltSave(
        [item('belt-tool', 'item_multitool', 0, 0, 1, 3)],
        [item('field-pistol', 'weapon_pistol')],
      ),
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(true);
    expect(
      system.getBeltGrid()?.items.find((e) => e.instance.defId === 'item_multitool')?.instance.durability,
    ).toBe(2);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(2);
  });

  it('Multitool no safeGrid do Pet: a carga é gasta no cofre', () => {
    const { system } = setup(
      {
        petUnlocked: true,
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('field-pistol', 'weapon_pistol'),
        ]),
        safeGrid: grid(2, 2, [item('safe-tool', 'item_multitool', 0, 0, 1, 3)]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(true);
    expect(
      system.getSafeGrid().items.find((e) => e.instance.defId === 'item_multitool')?.instance.durability,
    ).toBe(2);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(2);
  });

  it('Multitool no safeGrid do Pet bloqueado (petUnlocked=false) não é usado', () => {
    const { system, toasts } = setup(
      {
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('field-pistol', 'weapon_pistol'),
        ]),
        safeGrid: grid(2, 2, [item('safe-tool', 'item_multitool', 0, 0, 1, 3)]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('REQUER MULTITOOL');
    expect(
      system.getSafeGrid().items.find((e) => e.instance.defId === 'item_multitool')?.instance.durability,
    ).toBe(3);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(0);
  });

  it('última carga: a ferramenta quebra, sai da grade e o toast explica', () => {
    const { system, toasts } = setup(
      {
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('field-pistol', 'weapon_pistol'),
          item('last-tool', 'item_multitool', 4, 0, 1, 1),
        ]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(true);
    expect(
      system.getBackpack().items.some((e) => e.instance.defId === 'item_multitool'),
    ).toBe(false);
    expect(toasts.some((t) => t.message.toLowerCase().includes('quebrada'))).toBe(true);
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(2);
  });

  it('sem espaço no destino recusa sem remover nada (ferramenta intacta)', () => {
    const { system, toasts } = setup(
      {
        petUnlocked: true,
        backpack: grid(2, 1, [
          item('field-pistol', 'weapon_pistol', 0, 0),
          item('field-key-a', 'item_keycard', 0, 0),
          item('field-key', 'item_keycard', 1, 0),
        ]),
        safeGrid: grid(2, 2, [item('safe-tool', 'item_multitool', 0, 0)]),
      },
      true,
    );

    expect(system.disassembleItem('field-pistol')).toBe(false);
    expect(
      system.getBackpack().items.some((e) => e.instance.instanceId === 'field-pistol'),
    ).toBe(true);
    expect(
      system.getSafeGrid().items.find((e) => e.instance.defId === 'item_multitool')?.instance.durability,
    ).toBeUndefined(); // durability ausente = carga cheia (convenção v4)
    expect(toasts.at(-1)?.message).toContain('Sem espaço');
  });

  it('stash travada em campo não é origem válida', () => {
    const { system, toasts } = setup(
      {
        stash: grid(STASH_GRID.w, STASH_GRID.h, [item('stash-pistol', 'weapon_pistol')]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
          item('bag-tool', 'item_multitool'),
        ]),
      },
      true,
    );

    expect(system.disassembleItem('stash-pistol', 'stash')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('mochila');
    expect(
      system.getStash().items.some((e) => e.instance.instanceId === 'stash-pistol'),
    ).toBe(true);
  });
});

describe('InventorySystem — desmontagem na Base (WP4.7)', () => {
  it('Mochila: +20% sem Multitool, materiais na própria Mochila e persistência', () => {
    const { system, toasts, sink } = setup({
      stash: grid(STASH_GRID.w, STASH_GRID.h, []),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, [
        item('base-pistol', 'weapon_pistol'),
      ]),
    });

    expect(system.disassembleItem('base-pistol')).toBe(true);
    expect(count(system.getBackpack().items, 'loot_scrap')).toBe(3);
    expect(count(system.getStash().items, 'loot_scrap')).toBe(0);
    expect(toasts.at(-1)?.message).toContain('+20%');
    expect(sink.schedule).toHaveBeenCalled();
  });

  it('Stash: +20% na mesma grade, Mochila intacta e comando com source tipado', () => {
    const bus = new GameBus();
    const base = createDefaultSave({ now: fixedNow });
    const system = new InventorySystem({
      bus,
      initialSave: {
        ...base,
        stash: grid(STASH_GRID.w, STASH_GRID.h, [item('stash-pistol', 'weapon_pistol')]),
        backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
      },
      saveSink: null,
      now: fixedNow,
    });

    bus.emit('cmd:disassembleItem', {
      instanceId: 'stash-pistol',
      source: 'stash',
    });
    expect(count(system.getStash().items, 'loot_scrap')).toBe(3);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(
      system.getStash().items.some((e) => e.instance.instanceId === 'stash-pistol'),
    ).toBe(false);
  });

  it('rendimento mínimo tem bônus real: 1 sucata vira 2', () => {
    const { system } = setup({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [item('mod-item', 'mod_compensator')]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    });

    // mod_compensator rende 1 sucata no campo; na Base vira 2 (> +1 real).
    expect(system.disassembleItem('mod-item', 'stash')).toBe(true);
    expect(count(system.getStash().items, 'loot_scrap')).toBe(2);
  });

  it('IDs das pilhas entregues são únicos entre desmontagens sucessivas', () => {
    const { system } = setup({
      stash: grid(STASH_GRID.w, STASH_GRID.h, [
        item('pistol-1', 'weapon_pistol', 0, 0),
        item('pistol-2', 'weapon_pistol', 2, 0),
      ]),
      backpack: grid(BACKPACK_GRID.w, BACKPACK_GRID.h, []),
    });

    expect(system.disassembleItem('pistol-1', 'stash')).toBe(true);
    expect(system.disassembleItem('pistol-2', 'stash')).toBe(true);
    const ids = system.getStash().items.map((e) => e.instance.instanceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(count(system.getStash().items, 'loot_scrap')).toBe(6);
  });
});
