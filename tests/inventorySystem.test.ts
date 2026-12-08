import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { InventorySystemOptions } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { BACKPACK_GRID, STASH_GRID } from '../src/shared/items';
import type { InventoryGrid, ItemDef, ItemInstance } from '../src/shared/items';

function makeSystem(options: Partial<InventorySystemOptions> = {}): {
  system: InventorySystem;
  bus: GameBus;
  ratios: number[];
} {
  const bus = options.bus ?? new GameBus();
  const ratios: number[] = [];
  const system = new InventorySystem({
    ...options,
    bus,
    onWeightRatioChanged: (ratio) => {
      ratios.push(ratio);
      options.onWeightRatioChanged?.(ratio);
    },
  });

  return { system, bus, ratios };
}

function findEntry(grid: InventoryGrid, defId: string) {
  return grid.items.find((entry) => entry.instance.defId === defId);
}

function backpackId(system: InventorySystem, defId: string): string {
  const entry = findEntry(system.getBackpack(), defId);
  if (!entry) {
    throw new Error(`Item ausente na mochila: ${defId}`);
  }
  return entry.instance.instanceId;
}

function stashId(system: InventorySystem, defId: string): string {
  const entry = findEntry(system.getStash(), defId);
  if (!entry) {
    throw new Error(`Item ausente na stash: ${defId}`);
  }
  return entry.instance.instanceId;
}

function countBackpack(system: InventorySystem, defId: string): number {
  return system
    .getBackpack()
    .items.filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function countStash(system: InventorySystem, defId: string): number {
  return system
    .getStash()
    .items.filter((entry) => entry.instance.defId === defId)
    .reduce((total, entry) => total + entry.instance.quantity, 0);
}

function captureToasts(bus: GameBus): ToastPayload[] {
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => {
    toasts.push(payload);
  });
  return toasts;
}

describe('InventorySystem — estado inicial', () => {
  it('carrega stash 12×8, mochila 8×6, SMG equipada e kit inicial', () => {
    const { system, bus, ratios } = makeSystem();

    expect(system.getStash().width).toBe(STASH_GRID.w);
    expect(system.getStash().height).toBe(STASH_GRID.h);
    expect(system.getBackpack().width).toBe(BACKPACK_GRID.w);
    expect(system.getBackpack().height).toBe(BACKPACK_GRID.h);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(ratios[0]).toBeCloseTo(0.05);

    expect(countBackpack(system, 'item_medkit')).toBe(1);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
    expect(countBackpack(system, 'loot_scrap')).toBe(1);

    expect(system.getBackpackWeightKg()).toBeCloseTo(2);

    const summary = system.getInventorySummary();
    expect(summary.weightKg).toBeCloseTo(2, 6);
    expect(summary.maxWeightKg).toBe(40);
    expect(summary.usedSlots).toBe(4);
    expect(summary.totalSlots).toBe(48);
    expect(summary.itemCount).toBe(3);

    const ui = bus.getInventory();
    expect(ui).not.toBeNull();
    expect(ui?.revision).toBe(1);
    expect(ui?.weight.band).toBe('light');
    expect(ui?.loadout.weapon?.defId).toBe('weapon_smg');
  });

  it('devolve os quatro slots de mods, todos vazios no início', () => {
    const { system } = makeSystem();
    const mods = system.getAttachedMods();

    expect(Object.keys(mods).sort()).toEqual(['magazine', 'muzzle', 'optic', 'underbarrel']);
    expect(mods.muzzle).toBeNull();
    expect(mods.optic).toBeNull();
    expect(mods.underbarrel).toBeNull();
    expect(mods.magazine).toBeNull();
  });
});

describe('InventorySystem — loot, pilhas e peso', () => {
  it('funde pilhas de munição e respeita stackMax', () => {
    const { system } = makeSystem();

    expect(system.addLoot('ammo_9mm', 200)).toBe(true);
    expect(system.countAmmo('9mm')).toBe(260);

    const stacks = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_9mm');
    expect(stacks).toHaveLength(3);
    expect(stacks.every((entry) => entry.instance.quantity <= 120)).toBe(true);

    expect(system.addLoot('ammo_9mm', 10)).toBe(true);
    expect(system.countAmmo('9mm')).toBe(270);
    expect(
      system.getBackpack().items.filter((entry) => entry.instance.defId === 'ammo_9mm'),
    ).toHaveLength(3);
  });

  it('aceita até 48 kg e rejeita o que passaria do teto', () => {
    const { system, ratios } = makeSystem();

    // 1150 × 0,04 kg = 46 kg; kit inicial = 2 kg; total exato = 48 kg.
    expect(system.addLoot('ammo_12g', 1150)).toBe(true);
    expect(system.getBackpackWeightKg()).toBeCloseTo(48, 6);
    expect(system.getWeightRatio()).toBeCloseTo(1.2, 6);
    expect(ratios.at(-1)).toBeCloseTo(1.2, 6);
    expect(system.getInventoryUiState().weight.band).toBe('overloaded');

    const before = countBackpack(system, 'ammo_12g');
    expect(system.addLoot('ammo_12g', 1)).toBe(false);
    expect(countBackpack(system, 'ammo_12g')).toBe(before);
  });

  it('aceita acima de 40 kg e fica sobrecarregado', () => {
    const { system } = makeSystem();

    // 1000 × 0,04 = 40 kg + 2 kg do kit = 42 kg (ratio 1,05).
    expect(system.addLoot('ammo_12g', 1000)).toBe(true);
    expect(system.getWeightRatio()).toBeGreaterThan(1);
    expect(system.getInventoryUiState().weight.band).toBe('overloaded');
  });

  it('addLoot é atômico quando a grade não comporta tudo', () => {
    const { system } = makeSystem();

    // 48 células no total; o kit inicial ocupa 4. Quarenta e quatro sucatas
    // enchem a mochila; a tentativa seguinte precisa falhar sem adicionar nada.
    expect(system.addLoot('loot_scrap', 44)).toBe(true);
    const before = countBackpack(system, 'loot_scrap');

    expect(system.addLoot('loot_scrap', 1)).toBe(false);
    expect(countBackpack(system, 'loot_scrap')).toBe(before);
  });

  it('notifica o ratio em cada mudança de conteúdo e zera na morte', () => {
    const { system, ratios } = makeSystem();

    expect(ratios.at(-1)).toBeCloseTo(0.05);
    expect(system.addLoot('loot_scrap', 1)).toBe(true);
    expect(ratios.at(-1)).toBeCloseTo(0.0625);

    system.handleDeath();
    expect(ratios.at(-1)).toBe(0);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getInventorySummary().weightKg).toBe(0);
  });
});

describe('InventorySystem — movimentação', () => {
  it('move da stash para a mochila e da mochila para a stash', () => {
    const { system, ratios } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
    expect(ratios.at(-1)).toBeCloseTo(3.2 / 40);

    expect(system.moveItem('backpack', 'stash', pistolId)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
  });

  it('rejeita stash → mochila quando o peso passaria de 48 kg', () => {
    const { system } = makeSystem();
    expect(system.addLoot('ammo_12g', 1150)).toBe(true);

    const shotgunId = stashId(system, 'weapon_shotgun');
    expect(system.moveItem('stash', 'backpack', shotgunId)).toBe(false);

    expect(findEntry(system.getStash(), 'weapon_shotgun')).toBeDefined();
    expect(countBackpack(system, 'weapon_shotgun')).toBe(0);
  });

  it('move dentro da mochila e rejeita posição ocupada/fora dos limites', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const medkitId = backpackId(system, 'item_medkit');

    expect(system.moveItem('backpack', 'backpack', medkitId, 7, 4)).toBe(true);
    const moved = findEntry(system.getBackpack(), 'item_medkit');
    expect(moved?.x).toBe(7);
    expect(moved?.y).toBe(4);

    expect(system.moveItem('backpack', 'backpack', medkitId, 7, 5)).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(findEntry(system.getBackpack(), 'item_medkit')?.y).toBe(4);
  });
});

describe('InventorySystem — armas e mods', () => {
  it('equipa uma arma da stash devolvendo a anterior à stash, e desequipa', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'weapon_smg')).toBeUndefined();

    const hud = system.getWeaponHudState({ ammoInMagazine: 12, magazineSize: 12 });
    expect(hud?.name).toBe('Pistola 9mm');
    expect(hud?.ammoInMagazine).toBe(12);
    expect(hud?.reserveAmmo).toBe(60);
    expect(hud?.magazineSize).toBe(12);

    expect(system.unequipWeapon()).toBe(true);
    expect(system.getEquippedWeapon()).toBeNull();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(system.getWeaponHudState()).toBeNull();
  });

  it('recusa item que não é arma', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const scrapId = stashId(system, 'loot_scrap');

    expect(system.equipWeapon(scrapId)).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('error');
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
  });

  it('recusa mod no slot errado sem alterar nada', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);
    const opticId = stashId(system, 'mod_optic');
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);

    expect(system.attachMod(opticId, 'muzzle')).toBe(false);
    expect(system.getAttachedMods().muzzle).toBeNull();
    expect(findEntry(system.getBackpack(), 'mod_optic')).toBeDefined();
    expect(toasts.at(-1)).toEqual({
      tone: 'error',
      message: 'Mira óptica não encaixa no slot muzzle.',
    });
  });

  it('acopla no slot correto e publica o nome no HUD', () => {
    const { system } = makeSystem();
    const opticId = stashId(system, 'mod_optic');
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);

    expect(system.attachMod(opticId, 'optic')).toBe(true);
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');
    expect(findEntry(system.getBackpack(), 'mod_optic')).toBeUndefined();
    expect(system.getWeaponHudState()?.attachedMods.optic).toBe('Mira óptica');
  });

  it('acopla um mod vindo da stash e o remove da grade de origem', () => {
    const { system } = makeSystem();
    const opticId = stashId(system, 'mod_optic');

    expect(system.attachMod(opticId, 'optic')).toBe(true);
    expect(system.getAttachedMods().optic?.instanceId).toBe(opticId);
    expect(findEntry(system.getStash(), 'mod_optic')).toBeUndefined();
    expect(
      system.getStash().items.some((entry) => entry.instance.instanceId === opticId),
    ).toBe(false);
  });

  it('ao trocar um mod vindo da stash, o anterior volta para a mochila', () => {
    const { system } = makeSystem();
    const suppressorId = stashId(system, 'mod_suppressor');
    const compensatorId = stashId(system, 'mod_compensator');

    expect(system.attachMod(suppressorId, 'muzzle')).toBe(true);
    expect(system.attachMod(compensatorId, 'muzzle')).toBe(true);

    expect(system.getAttachedMods().muzzle?.instanceId).toBe(compensatorId);
    expect(findEntry(system.getStash(), 'mod_suppressor')).toBeUndefined();
    expect(findEntry(system.getBackpack(), 'mod_suppressor')?.instance.instanceId).toBe(
      suppressorId,
    );
    expect(findEntry(system.getStash(), 'mod_compensator')).toBeUndefined();
  });

  it('troca um mod do mesmo slot devolvendo o anterior à mochila', () => {
    const { system } = makeSystem();
    const suppressorId = stashId(system, 'mod_suppressor');
    const compensatorId = stashId(system, 'mod_compensator');

    expect(system.moveItem('stash', 'backpack', suppressorId)).toBe(true);
    expect(system.moveItem('stash', 'backpack', compensatorId)).toBe(true);

    expect(system.attachMod(suppressorId, 'muzzle')).toBe(true);
    expect(system.attachMod(compensatorId, 'muzzle')).toBe(true);
    expect(system.getAttachedMods().muzzle?.defId).toBe('mod_compensator');
    expect(findEntry(system.getBackpack(), 'mod_suppressor')).toBeDefined();
  });

  it('desacopla um mod de volta para a mochila', () => {
    const { system } = makeSystem();
    const opticId = stashId(system, 'mod_optic');
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);
    expect(system.attachMod(opticId, 'optic')).toBe(true);

    expect(system.detachMod('optic')).toBe(true);
    expect(system.getAttachedMods().optic).toBeNull();
    expect(findEntry(system.getBackpack(), 'mod_optic')).toBeDefined();
  });

  it('não desacopla se a mochila estiver cheia e mantém o mod equipado', () => {
    const { system } = makeSystem();
    const opticId = stashId(system, 'mod_optic');
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);
    expect(system.attachMod(opticId, 'optic')).toBe(true);

    expect(system.addLoot('loot_scrap', 44)).toBe(true);
    expect(system.detachMod('optic')).toBe(false);
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');
  });
});

describe('InventorySystem — uso, morte e comandos', () => {
  it('usa consumível e respeita o veto do callback', () => {
    const vetoed: ItemDef[] = [];
    const { system } = makeSystem({
      onUseItem: (_instance: ItemInstance, def: ItemDef) => {
        vetoed.push(def);
        return false;
      },
    });

    const medkitId = backpackId(system, 'item_medkit');
    expect(system.useItem(medkitId)).toBe(false);
    expect(findEntry(system.getBackpack(), 'item_medkit')).toBeDefined();
    expect(vetoed[0]?.id).toBe('item_medkit');

    const fresh = makeSystem();
    expect(fresh.system.useItem(backpackId(fresh.system, 'item_medkit'))).toBe(true);
    expect(findEntry(fresh.system.getBackpack(), 'item_medkit')).toBeUndefined();
  });

  it('usa um consumível da stash e agenda o save do stash', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, ratios } = makeSystem({ saveSink: sink });
    const stashMedkit = system
      .getStash()
      .items.find((entry) => entry.instance.defId === 'item_medkit');
    if (!stashMedkit) {
      throw new Error('Stash padrão sem medkit');
    }

    const stashMedkitId = stashMedkit.instance.instanceId;
    expect(stashMedkitId).not.toBe(backpackId(system, 'item_medkit'));
    const ratioCallsBefore = ratios.length;

    expect(system.useItem(stashMedkitId)).toBe(true);

    expect(countStash(system, 'item_medkit')).toBe(1);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
    expect(
      system.getStash().items.some((entry) => entry.instance.instanceId === stashMedkitId),
    ).toBe(false);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
    expect(ratios.length).toBe(ratioCallsBefore);
  });

  it('mantém erro claro para item inexistente em useItem e attachMod', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);

    expect(system.useItem('missing-item')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'error',
      message: 'Item não encontrado no inventário.',
    });

    expect(system.attachMod('missing-mod', 'optic')).toBe(false);
    expect(toasts.at(-1)).toEqual({
      tone: 'error',
      message: 'Mod não encontrado no inventário.',
    });
  });

  it('morte limpa a mochila e preserva stash, arma e mods', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    const opticId = stashId(system, 'mod_optic');

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);
    expect(system.attachMod(opticId, 'optic')).toBe(true);

    const stashCount = system.getStash().items.length;
    system.handleDeath();

    expect(system.getBackpack().items).toHaveLength(0);
    expect(system.getWeightRatio()).toBe(0);
    expect(system.getStash().items).toHaveLength(stashCount);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');
  });

  it('conta e consome munição da mochila por tipo', () => {
    const { system } = makeSystem();

    expect(system.countAmmo('9mm')).toBe(60);
    expect(system.countAmmo('12g')).toBe(0);

    expect(system.consumeAmmo('9mm', 10)).toBe(true);
    expect(system.countAmmo('9mm')).toBe(50);

    expect(system.consumeAmmo('9mm', 100)).toBe(false);
    expect(system.countAmmo('9mm')).toBe(50);

    expect(system.consumeAmmo('9mm', 50)).toBe(true);
    expect(system.countAmmo('9mm')).toBe(0);
    expect(
      system.getBackpack().items.some((entry) => entry.instance.defId === 'ammo_9mm'),
    ).toBe(false);
  });

  it('executa cmd:attachMod e cmd:moveItem pelo GameBus', () => {
    const { system, bus } = makeSystem();
    const opticId = stashId(system, 'mod_optic');

    bus.emit('cmd:moveItem', { from: 'stash', to: 'backpack', instanceId: opticId });
    expect(findEntry(system.getBackpack(), 'mod_optic')).toBeDefined();

    bus.emit('cmd:attachMod', { instanceId: opticId, slot: 'optic' });
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');

    bus.emit('cmd:detachMod', { slot: 'optic' });
    expect(system.getAttachedMods().optic).toBeNull();
  });

  it('cmd:resetSave chama o SaveSink, restaura defaults e não agenda save', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem({ saveSink: sink });

    expect(system.moveItem('stash', 'backpack', stashId(system, 'weapon_pistol'))).toBe(true);
    const scheduledBeforeReset = vi.mocked(sink.schedule).mock.calls.length;

    bus.emit('cmd:resetSave', undefined);

    expect(sink.reset).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sink.schedule).mock.calls).toHaveLength(scheduledBeforeReset);
    expect(system.getStash().items).toHaveLength(18);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getBackpack().items).toHaveLength(3);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
  });

  it('saveNow agenda e força a gravação do stash/loadout', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn(), flush: vi.fn() };
    const { system } = makeSystem({ saveSink: sink });

    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.equipWeapon(pistolId)).toBe(true);
    system.saveNow();

    expect(sink.schedule).toHaveBeenCalled();
    expect(sink.flush).toHaveBeenCalledTimes(1);

    const save = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(save?.stash.items).toHaveLength(18);
    expect(save?.loadout.weapon?.defId).toBe('weapon_pistol');
  });
});
