import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { InventorySystemOptions } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { BACKPACK_GRID, STASH_GRID } from '../src/shared/items';
import type { InventoryGrid, ItemDef, ItemInstance } from '../src/shared/items';
import type { SaveData } from '../src/shared/persistence';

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

/**
 * Save com a stash 12×8 lotada (sucata 1×1). Opcionalmente reserva 2×1 para
 * uma pistola, usada nos testes de substituição/desequipamento sem espaço.
 */
function makeFullStashSave(stashWeapon: 'weapon_pistol' | null): SaveData {
  const items: Array<{ instance: ItemInstance; x: number; y: number }> = [];
  const occupied = new Set<string>();

  if (stashWeapon) {
    items.push({
      instance: { instanceId: 'stash-pistol', defId: stashWeapon, quantity: 1 },
      x: 0,
      y: 0,
    });
    occupied.add('0,0');
    occupied.add('1,0');
  }

  let index = 0;
  for (let y = 0; y < STASH_GRID.h; y += 1) {
    for (let x = 0; x < STASH_GRID.w; x += 1) {
      if (occupied.has(`${x},${y}`)) {
        continue;
      }
      items.push({
        instance: {
          instanceId: `stash-scrap-${index.toString().padStart(3, '0')}`,
          defId: 'loot_scrap',
          quantity: 1,
        },
        x,
        y,
      });
      index += 1;
    }
  }

  return {
    version: 3,
    savedAt: '2026-12-07T12:00:00.000Z',
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items },
    backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
    loadout: {
      weapons: [{ instanceId: 'stash-smg', defId: 'weapon_smg', quantity: 1 }, null],
      activeIndex: 0,
    },
    raidWasActive: false,
  };
}

/** Save mínimo com itens em posições explícitas na stash. */
function makeGridSave(
  items: Array<{ instance: ItemInstance; x: number; y: number }>,
): SaveData {
  return {
    version: 3,
    savedAt: '2026-12-07T12:00:00.000Z',
    stash: { width: STASH_GRID.w, height: STASH_GRID.h, items },
    backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
    loadout: { weapons: [null, null], activeIndex: 0 },
    raidWasActive: false,
  };
}

describe('InventorySystem — estado inicial', () => {
  it('carrega stash 12×8, mochila 8×6, SMG equipada e kit inicial', () => {
    const { system, bus, ratios } = makeSystem();

    expect(system.getStash().width).toBe(STASH_GRID.w);
    expect(system.getStash().height).toBe(STASH_GRID.h);
    expect(system.getBackpack().width).toBe(BACKPACK_GRID.w);
    expect(system.getBackpack().height).toBe(BACKPACK_GRID.h);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(system.getWeaponSlots()[1]).toBeNull();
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
    expect(ui?.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(ui?.loadout.weapons[1]).toBeNull();
    expect(ui?.loadout.activeIndex).toBe(0);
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

  it('notifica o ratio em cada mudança de conteúdo e restaura o kit na morte', () => {
    const { system, ratios } = makeSystem();

    expect(ratios.at(-1)).toBeCloseTo(0.05);
    expect(system.addLoot('loot_scrap', 1)).toBe(true);
    expect(ratios.at(-1)).toBeCloseTo(0.0625);

    system.handleDeath();
    expect(ratios.at(-1)).toBeCloseTo(0.05);
    expect(system.getBackpack().items).toHaveLength(3);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
    expect(countBackpack(system, 'loot_scrap')).toBe(1);
    expect(system.getInventorySummary().weightKg).toBeCloseTo(2);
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

  it('troca dois itens de tamanhos diferentes quando ambos cabem', () => {
    const { system, ratios } = makeSystem();
    const medkitId = backpackId(system, 'item_medkit');
    const ammoEntry = findEntry(system.getBackpack(), 'ammo_9mm');
    if (!ammoEntry) {
      throw new Error('Munição ausente na mochila');
    }
    const ammoId = ammoEntry.instance.instanceId;
    const weightBefore = system.getBackpackWeightKg();
    const ratioCallsBefore = ratios.length;

    // Medkit 1×2 em (0,0); munição 1×1 em (1,0); sucata em (2,0).
    expect(findEntry(system.getBackpack(), 'item_medkit')).toMatchObject({ x: 0, y: 0 });
    expect(ammoEntry).toMatchObject({ x: 1, y: 0 });

    expect(system.moveItem('backpack', 'backpack', medkitId, 1, 0)).toBe(true);

    expect(findEntry(system.getBackpack(), 'item_medkit')).toMatchObject({ x: 1, y: 0 });
    expect(
      system
        .getBackpack()
        .items.find((entry) => entry.instance.instanceId === ammoId),
    ).toMatchObject({ x: 0, y: 0 });
    expect(findEntry(system.getBackpack(), 'loot_scrap')).toMatchObject({ x: 2, y: 0 });

    // Swap não muda o peso, não funde a pilha e não notifica o ratio.
    expect(system.getBackpackWeightKg()).toBeCloseTo(weightBefore, 6);
    expect(ratios.length).toBe(ratioCallsBefore);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
    expect(system.getBackpack().items).toHaveLength(3);
  });

  it('swap não funde pilhas: cada pilha mantém a quantidade', () => {
    const { system } = makeSystem();
    expect(system.addLoot('ammo_9mm', 100)).toBe(true);

    const stacks = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_9mm');
    expect(stacks).toHaveLength(2);

    const big = stacks.find((entry) => entry.instance.quantity === 120);
    const small = stacks.find((entry) => entry.instance.quantity === 40);
    if (!big || !small) {
      throw new Error('Pilhas de munição inesperadas');
    }

    expect(system.moveItem('backpack', 'backpack', big.instance.instanceId, small.x, small.y)).toBe(
      true,
    );

    const after = system.getBackpack().items;
    expect(
      after.find((entry) => entry.instance.instanceId === big.instance.instanceId),
    ).toMatchObject({ x: small.x, y: small.y, instance: { quantity: 120 } });
    expect(
      after.find((entry) => entry.instance.instanceId === small.instance.instanceId),
    ).toMatchObject({ x: big.x, y: big.y, instance: { quantity: 40 } });
    expect(countBackpack(system, 'ammo_9mm')).toBe(160);
  });

  it('não troca quando o item do destino não cabe na origem (rollback)', () => {
    const { system, bus } = makeSystem({
      initialSave: makeGridSave([
        {
          instance: { instanceId: 'swap-shotgun', defId: 'weapon_shotgun', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'swap-corner-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 11,
          y: 7,
        },
      ]),
    });
    const toasts = captureToasts(bus);

    // Sucata 1×1 no canto não pode mandar a espingarda 4×2 para (11,7).
    expect(system.moveItem('stash', 'stash', 'swap-corner-scrap', 0, 0)).toBe(false);

    expect(findEntry(system.getStash(), 'weapon_shotgun')).toMatchObject({ x: 0, y: 0 });
    expect(findEntry(system.getStash(), 'loot_scrap')).toMatchObject({ x: 11, y: 7 });
    expect(system.getStash().items).toHaveLength(2);
    expect(toasts.at(-1)?.tone).toBe('warning');
  });

  it('mantém o caminho de destino vazio sem trocar itens', () => {
    const { system } = makeSystem();
    const medkitId = backpackId(system, 'item_medkit');
    const ammoEntry = findEntry(system.getBackpack(), 'ammo_9mm');
    const scrapEntry = findEntry(system.getBackpack(), 'loot_scrap');

    expect(system.moveItem('backpack', 'backpack', medkitId, 7, 4)).toBe(true);

    expect(findEntry(system.getBackpack(), 'item_medkit')).toMatchObject({ x: 7, y: 4 });
    expect(findEntry(system.getBackpack(), 'ammo_9mm')).toMatchObject({
      x: ammoEntry?.x,
      y: ammoEntry?.y,
    });
    expect(findEntry(system.getBackpack(), 'loot_scrap')).toMatchObject({
      x: scrapEntry?.x,
      y: scrapEntry?.y,
    });
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
  });
});

describe('InventorySystem — armas e mods', () => {
  it('equipa a segunda arma no primeiro slot vazio e ativa o slot', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.getActiveWeaponSlot()).toBe(1);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_smg');
    expect(system.getWeaponSlots()[1]?.defId).toBe('weapon_pistol');
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeUndefined();

    const hud = system.getWeaponHudState({ ammoInMagazine: 12, magazineSize: 12 });
    expect(hud?.activeIndex).toBe(1);
    expect(hud?.name).toBe('Pistola 9mm');
    expect(hud?.ammoInMagazine).toBe(12);
    expect(hud?.reserveAmmo).toBe(60);
    expect(hud?.magazineSize).toBe(12);
    expect(hud?.slots[0]).toMatchObject({
      name: 'SMG 9mm',
      ammoInMagazine: 0,
      magazineSize: 30,
      reserveAmmo: 60,
    });
    expect(hud?.slots[1].name).toBe('Pistola 9mm');

    expect(system.unequipWeapon()).toBe(true);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(system.getWeaponSlots()[1]).toBeNull();
  });

  it('substitui a arma do slot pedido devolvendo a anterior à stash de origem', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.equipWeapon(pistolId, 0)).toBe(true);
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
  });

  it('devolve a arma substituída à mochila quando a nova veio de lá', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);

    expect(system.equipWeapon(pistolId, 0)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_smg')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeUndefined();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    expect(system.getBackpackWeightKg()).toBeCloseTo(4.6, 6);
  });

  it('cai para a stash quando a arma substituída não cabe na mochila de origem', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    expect(system.addLoot('loot_scrap', 42)).toBe(true);

    expect(system.equipWeapon(pistolId, 0)).toBe(true);
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'weapon_smg')).toBeUndefined();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    expect(system.getBackpackWeightKg()).toBeCloseTo(23, 6);
  });

  it('aborta sem alterar nada quando nenhum container comporta a arma substituída', () => {
    const save = makeFullStashSave('weapon_pistol');
    const { system, bus } = makeSystem({ initialSave: save });
    const toasts = captureToasts(bus);

    expect(system.moveItem('stash', 'backpack', 'stash-pistol')).toBe(true);
    expect(system.addLoot('loot_scrap', 42)).toBe(true);
    const stashBefore = system.getStash().items.length;

    expect(system.equipWeapon('stash-pistol', 0)).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('stash-smg');
    expect(findEntry(system.getBackpack(), 'weapon_pistol')?.instance.instanceId).toBe(
      'stash-pistol',
    );
    expect(system.getStash().items).toHaveLength(stashBefore);
  });

  it('equipar uma arma já equipada apenas ativa o slot dela', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.equipWeapon(pistolId)).toBe(true);
    const smgId = system.getWeaponSlots()[0]?.instanceId;
    if (!smgId) {
      throw new Error('SMG não equipada');
    }

    expect(system.equipWeapon(smgId)).toBe(true);
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeUndefined();
    expect(
      system.getStash().items.filter((entry) => entry.instance.defId === 'weapon_smg'),
    ).toHaveLength(0);
  });

  it('desequipa o slot ativo para a mochila e cai para a outra arma', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.equipWeapon(pistolId)).toBe(true);
    const weightBefore = system.getBackpackWeightKg();

    expect(system.unequipWeapon()).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getBackpackWeightKg()).toBeCloseTo(weightBefore + 1.2, 6);
  });

  it('desequipa para a stash quando a mochila está cheia', () => {
    const { system } = makeSystem();
    expect(system.addLoot('loot_scrap', 44)).toBe(true);

    expect(system.unequipWeapon()).toBe(true);
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(system.getEquippedWeapon()).toBeNull();
    expect(system.getWeaponSlots()).toEqual([null, null]);
  });

  it('não desequipa quando mochila e stash estão cheias', () => {
    const { system, bus } = makeSystem({ initialSave: makeFullStashSave(null) });
    const toasts = captureToasts(bus);
    expect(system.addLoot('loot_scrap', 44)).toBe(true);

    expect(system.unequipWeapon()).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
  });

  it('switchWeapon recusa slot vazio e troca entre armas sem mudar o peso', () => {
    const { system, bus } = makeSystem();
    const toasts = captureToasts(bus);

    expect(system.switchWeapon(1)).toBe(false);
    expect(toasts.at(-1)?.tone).toBe('info');
    expect(system.getActiveWeaponSlot()).toBe(0);

    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.equipWeapon(pistolId)).toBe(true);
    const weightBefore = system.getBackpackWeightKg();
    const revisionBefore = system.getInventoryUiState().revision;

    expect(system.switchWeapon(0)).toBe(true);
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');
    expect(system.getBackpackWeightKg()).toBeCloseTo(weightBefore, 6);
    expect(system.getInventoryUiState().revision).toBe(revisionBefore + 1);
    expect(bus.getInventory()?.loadout.activeIndex).toBe(0);
    expect(bus.getInventory()?.loadout.weapon?.defId).toBe('weapon_smg');
  });

  it('mods acoplam e desacoplam sempre na arma ativa', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.equipWeapon(pistolId)).toBe(true);

    const opticId = stashId(system, 'mod_optic');
    expect(system.attachMod(opticId, 'optic')).toBe(true);
    expect(system.getWeaponSlots()[1]?.mods?.optic?.instanceId).toBe(opticId);
    expect(system.getWeaponSlots()[0]?.mods).toBeUndefined();

    const hudWithPistolActive = system.getWeaponHudState({
      ammoInMagazine: 6,
      magazineSize: 12,
    });
    expect(hudWithPistolActive?.slots[0].attachedMods.optic).toBeNull();
    expect(hudWithPistolActive?.slots[1].attachedMods.optic).toBe('Mira óptica');
    expect(hudWithPistolActive?.slots[1].magazineSize).toBe(12);

    expect(system.switchWeapon(0)).toBe(true);
    expect(system.getAttachedMods().optic).toBeNull();

    const foregripId = stashId(system, 'mod_foregrip');
    expect(system.attachMod(foregripId, 'underbarrel')).toBe(true);
    expect(system.getWeaponSlots()[0]?.mods?.underbarrel?.instanceId).toBe(foregripId);

    expect(system.switchWeapon(1)).toBe(true);
    expect(system.getAttachedMods().optic?.defId).toBe('mod_optic');
    expect(system.getAttachedMods().underbarrel).toBeNull();
    expect(system.detachMod('optic')).toBe(true);
    expect(system.getAttachedMods().optic).toBeNull();

    const extendedMagId = stashId(system, 'mod_extended_mag');
    expect(system.attachMod(extendedMagId, 'magazine')).toBe(true);
    expect(system.switchWeapon(0)).toBe(true);

    const hudWithSmgActive = system.getWeaponHudState({
      ammoInMagazine: 30,
      magazineSize: 30,
    });
    expect(hudWithSmgActive?.slots[0].attachedMods.underbarrel).toBe('Empunhadura');
    expect(hudWithSmgActive?.slots[1].attachedMods.magazine).toBe(
      'Carregador estendido',
    );
    // Slot inativo usa a capacidade base da definição, não a do runtime ativo.
    expect(hudWithSmgActive?.slots[1].magazineSize).toBe(12);

    expect(system.switchWeapon(1)).toBe(true);
    expect(system.getAttachedMods().magazine?.defId).toBe('mod_extended_mag');
    expect(system.getAttachedMods().underbarrel).toBeNull();

    expect(system.switchWeapon(0)).toBe(true);
    expect(system.getAttachedMods().underbarrel?.defId).toBe('mod_foregrip');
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

  it('morte restaura o kit inicial e preserva stash, arma e mods', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    const opticId = stashId(system, 'mod_optic');

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);
    expect(system.attachMod(opticId, 'optic')).toBe(true);

    const stashCount = system.getStash().items.length;
    system.handleDeath();

    expect(system.getBackpack().items).toHaveLength(3);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
    expect(countBackpack(system, 'loot_scrap')).toBe(1);
    expect(system.getWeightRatio()).toBeCloseTo(0.05);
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

  it('executa cmd:equipWeapon com slot, cmd:switchWeapon e cmd:unequipWeapon', () => {
    const { system, bus } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    bus.emit('cmd:equipWeapon', { instanceId: pistolId, slot: 1 });
    expect(system.getWeaponSlots()[1]?.defId).toBe('weapon_pistol');
    expect(system.getActiveWeaponSlot()).toBe(1);

    bus.emit('cmd:switchWeapon', { index: 0 });
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_smg');

    bus.emit('cmd:unequipWeapon', { slot: 1 });
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(system.getActiveWeaponSlot()).toBe(0);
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
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[1]).toBeNull();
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
    expect(save?.stash.items).toHaveLength(17);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
    expect(save?.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(save?.loadout.weapons[1]?.defId).toBe('weapon_pistol');
    expect(save?.loadout.activeIndex).toBe(1);
  });
});
