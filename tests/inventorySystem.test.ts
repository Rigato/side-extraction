import { describe, expect, it, vi } from 'vitest';
import { STARTING_CREDITS, sellValue } from '../src/shared/economy';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { InventorySystemOptions } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { BACKPACK_GRID, ITEM_DEFS, STASH_GRID } from '../src/shared/items';
import type {
  EquipSlot,
  GridItem,
  InventoryGrid,
  ItemCategory,
  ItemDef,
  ItemId,
  ItemInstance,
} from '../src/shared/items';
import { WEAPON_DEFS } from '../src/shared/weapons';
import type { SaveData, SaveV3 } from '../src/shared/persistence';
import { addItem } from '../src/shared/inventoryMath';
import {
  createDefaultSave,
  parseSave,
  serializeSave,
} from '../src/shared/persistence';
import {
  arenaReward,
  arenaXpFor,
} from '../src/shared/arenaMath';
import { applyAbandonedRun } from '../src/shared/raid';
import {
  allocateSkill as allocateSkillPure,
  applyXp,
  createDefaultProgression,
  skillModifiers,
  type Progression,
  type SkillNodeId,
  type XpGainedSummary,
} from '../src/shared/skills';
import {
  fitsSafeGrid,
  isSafeEligibleDef,
  safeRejectionReason,
} from '../src/shared/safeContainer';

/**
 * Fixture explícita no formato do save padrão pré-P5.1 (stash rica, SMG
 * equipada, kit 8×6). Testes de mecânicas antigas usam-na via makeSystem;
 * testes do contrato P5.1 passam `initialSave: createDefaultSave()`.
 */
function legacyRichSave(overrides: Partial<SaveData> = {}): SaveData {
  const base = createDefaultSave({
    now: () => new Date('2026-12-09T12:00:00.000Z'),
  });
  const stash: InventoryGrid = {
    width: STASH_GRID.w,
    height: STASH_GRID.h,
    items: [],
  };
  const stashDefs: ReadonlyArray<{
    defId: ItemInstance['defId'];
    quantity: number;
  }> = [
    { defId: 'weapon_pistol', quantity: 1 },
    { defId: 'weapon_shotgun', quantity: 1 },
    { defId: 'mod_suppressor', quantity: 1 },
    { defId: 'mod_compensator', quantity: 1 },
    { defId: 'mod_optic', quantity: 1 },
    { defId: 'mod_foregrip', quantity: 1 },
    { defId: 'mod_extended_mag', quantity: 1 },
    { defId: 'item_medkit', quantity: 1 },
    { defId: 'item_medkit', quantity: 1 },
    { defId: 'item_grenade', quantity: 1 },
    { defId: 'ammo_9mm', quantity: 120 },
    { defId: 'ammo_12g', quantity: 24 },
    { defId: 'loot_scrap', quantity: 1 },
    { defId: 'loot_scrap', quantity: 1 },
    { defId: 'loot_scrap', quantity: 1 },
    { defId: 'loot_scrap', quantity: 1 },
    { defId: 'loot_electronics', quantity: 1 },
    { defId: 'loot_electronics', quantity: 1 },
    { defId: 'equip_body_armor_basic', quantity: 1 },
    { defId: 'equip_belt_basic', quantity: 1 },
  ];
  stashDefs.forEach((entry, index) => {
    const result = addItem(stash, {
      instanceId: `legacy-stash-${index.toString().padStart(2, '0')}`,
      defId: entry.defId,
      quantity: entry.quantity,
    });
    if (result.remainingQuantity > 0) {
      throw new Error(`Fixture legada não comportou ${entry.defId}`);
    }
  });

  return {
    ...base,
    stash: { width: stash.width, height: stash.height, items: stash.items },
    backpack: {
      width: BACKPACK_GRID.w,
      height: BACKPACK_GRID.h,
      items: [
        {
          instance: { instanceId: 'legacy-bag-medkit', defId: 'item_medkit', quantity: 1 },
          x: 0,
          y: 0,
        },
        {
          instance: { instanceId: 'legacy-bag-ammo', defId: 'ammo_9mm', quantity: 60 },
          x: 1,
          y: 0,
        },
        {
          instance: { instanceId: 'legacy-bag-scrap', defId: 'loot_scrap', quantity: 1 },
          x: 2,
          y: 0,
        },
      ],
    },
    loadout: {
      weapons: [
        { instanceId: 'legacy-weapon-smg', defId: 'weapon_smg', quantity: 1 },
        null,
      ],
      activeIndex: 0,
      equipment: {
        ...base.loadout.equipment,
        backpack: {
          instanceId: 'legacy-eq-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
    },
    ...overrides,
    // P5.3: fixture legada representa um perfil com o cofre do Pet já liberado.
    petUnlocked: true,
  };
}

function makeSystem(options: Partial<InventorySystemOptions> = {}): {
  system: InventorySystem;
  bus: GameBus;
  ratios: number[];
} {
  const bus = options.bus ?? new GameBus();
  const ratios: number[] = [];
  const system = new InventorySystem({
    ...options,
    initialSave: options.initialSave ?? legacyRichSave(),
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
      // BUG #6: addLoot/tryAddLoot exigem mochila equipada; a stash cheia
      // continua sendo o objeto do teste.
      equipment: {
        armor: null,
        helmet: null,
        belt: null,
        backpack: {
          instanceId: 'full-stash-backpack',
          defId: 'equip_backpack_basic',
          quantity: 1,
        },
      },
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
  it('carrega o save padrão P5.9: stash vazia, Pochete 3×3 (18 kg), pistola e kit 1 pilha de 2 medkits + 120× 9mm', () => {
    const { system, bus, ratios } = makeSystem({
      initialSave: createDefaultSave({
        now: () => new Date('2026-12-09T12:00:00.000Z'),
      }),
    });

    expect(system.getStash().width).toBe(STASH_GRID.w);
    expect(system.getStash().height).toBe(STASH_GRID.h);
    expect(system.getStash().items).toEqual([]);
    expect(system.getBackpack().width).toBe(3);
    expect(system.getBackpack().height).toBe(3);
    // Pochete 3×3: kit pilha de 2 medkits (1×1) + 120× 9mm (1×1) = 2/9.
    expect(system.getBackpack().items).toHaveLength(2);

    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[1]).toBeNull();
    // 4,15 kg / 18 kg ≈ 23,1% (pistola 1,2 + pochete 0,25 + kit 2,7).
    expect(ratios[0]).toBeCloseTo(4.15 / 18);

    const medkits = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'item_medkit');
    expect(medkits).toHaveLength(1);
    expect(medkits.map((entry) => entry.instance.quantity)).toEqual([2]);
    expect(countBackpack(system, 'item_medkit')).toBe(2);
    expect(countBackpack(system, 'ammo_9mm')).toBe(120);
    expect(countBackpack(system, 'loot_scrap')).toBe(0);

    expect(system.getBackpackWeightKg()).toBeCloseTo(2.7);
    expect(system.getCarriedWeightKg()).toBeCloseTo(4.15);
    expect(system.getMaxCarryWeightKg()).toBe(18);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(21.6);
    expect(system.getBeltGrid()).toBeNull();
    expect(system.getSafeGrid().items).toEqual([]);
    expect(system.isPetUnlocked()).toBe(false);
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().helmet).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');

    const summary = system.getInventorySummary();
    expect(summary.weightKg).toBeCloseTo(4.15, 6);
    expect(summary.maxWeightKg).toBe(18);
    expect(summary.usedSlots).toBe(2);
    expect(summary.totalSlots).toBe(9);
    expect(summary.itemCount).toBe(2);

    const ui = bus.getInventory();
    expect(ui).not.toBeNull();
    expect(ui?.revision).toBe(1);
    expect(ui?.petUnlocked).toBe(false);
    expect(ui?.weight.kg).toBeCloseTo(4.15, 6);
    expect(ui?.weight.maxKg).toBe(18);
    expect(ui?.weight.band).toBe('light');
    expect(ui?.loadout.weapon?.defId).toBe('weapon_pistol');
    expect(ui?.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(ui?.loadout.weapons[1]).toBeNull();
    expect(ui?.loadout.activeIndex).toBe(0);
  });

  it('devolve os cinco slots de mods, todos vazios no início', () => {
    const { system } = makeSystem();
    const mods = system.getAttachedMods();

    expect(Object.keys(mods).sort()).toEqual([
      'magazine',
      'muzzle',
      'optic',
      'stock',
      'underbarrel',
    ]);
    expect(mods.muzzle).toBeNull();
    expect(mods.optic).toBeNull();
    expect(mods.underbarrel).toBeNull();
    expect(mods.magazine).toBeNull();
    expect(mods.stock).toBeNull();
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

  it('aceita até o teto de 32,4 kg (mochila básica 27 kg × 1,2) e rejeita o excedente', () => {
    const { system, ratios } = makeSystem();

    // Base 5,05 kg (SMG 2,6 + básica 0,65 + kit 1,8) + 455 × 0,06 kg = 32,35 kg.
    expect(system.addLoot('ammo_12g', 455)).toBe(true);
    expect(system.getCarriedWeightKg()).toBeCloseTo(32.35, 6);
    expect(system.getMaxCarryWeightKg()).toBe(27);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(32.4, 6);
    expect(system.getWeightRatio()).toBeCloseTo(32.35 / 27, 6);
    expect(ratios.at(-1)).toBeCloseTo(32.35 / 27, 6);
    expect(system.getInventoryUiState().weight.band).toBe('overloaded');

    const before = countBackpack(system, 'ammo_12g');
    expect(system.addLoot('ammo_12g', 1)).toBe(false);
    expect(countBackpack(system, 'ammo_12g')).toBe(before);
  });

  it('aceita acima da nominal (27 kg) e fica sobrecarregado', () => {
    const { system } = makeSystem();

    // Base 5,05 kg + 400 × 0,06 = 29,05 kg (ratio 29,05/27 ≈ 1,076).
    expect(system.addLoot('ammo_12g', 400)).toBe(true);
    expect(system.getWeightRatio()).toBeGreaterThan(1);
    expect(system.getWeightRatio()).toBeLessThan(1.2);
    expect(system.getInventoryUiState().weight.band).toBe('overloaded');
  });

  it('addLoot é atômico quando a grade não comporta tudo', () => {
    const { system } = makeSystem();

    // 48 células no total; o kit inicial ocupa 3 (medkit 1×1 + ammo + sucata).
    // Quarenta e cinco cartões 1×1 leves enchem a mochila sem estourar o peso;
    // o seguinte falha sem adicionar nada.
    expect(system.addLoot('item_keycard', 45)).toBe(true);
    const before = countBackpack(system, 'item_keycard');
    expect(before).toBe(45);

    expect(system.addLoot('item_keycard', 1)).toBe(false);
    expect(countBackpack(system, 'item_keycard')).toBe(before);
  });

  it('notifica o ratio em cada mudança de conteúdo e zera a mochila na morte (sem refill)', () => {
    const { system, ratios } = makeSystem();

    // Base 5,05 kg / 27 kg; + 0,45 kg de sucata = 5,5 kg / 27.
    expect(ratios.at(-1)).toBeCloseTo(5.05 / 27);
    expect(system.addLoot('loot_scrap', 1)).toBe(true);
    expect(ratios.at(-1)).toBeCloseTo(5.5 / 27);

    system.handleDeath();
    // P5.10: mochila equipada é perdida; resta só a SMG equipada (2,6 kg).
    // Sem mochila, a capacidade nominal cai para a base de 14 kg (2,6/14).
    expect(ratios.at(-1)).toBeCloseTo(2.6 / 14);
    expect(system.getBackpack().items).toEqual([]);
    expect(countBackpack(system, 'item_medkit')).toBe(0);
    expect(countBackpack(system, 'ammo_9mm')).toBe(0);
    expect(countBackpack(system, 'loot_scrap')).toBe(0);
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getBackpack().width).toBe(8);
    expect(system.getBackpack().height).toBe(6);
    expect(system.getInventorySummary().weightKg).toBeCloseTo(2.6, 6);
  });
});

describe('InventorySystem — movimentação', () => {
  it('move da stash para a mochila e da mochila para a stash', () => {
    const { system, ratios } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');

    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeDefined();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
    // 6,25 kg / 27 kg (base 5,05 + pistola 1,2).
    expect(ratios.at(-1)).toBeCloseTo(6.25 / 27);

    expect(system.moveItem('backpack', 'stash', pistolId)).toBe(true);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeDefined();
  });

  it('rejeita stash → mochila quando o peso passaria de 32,4 kg', () => {
    const { system } = makeSystem();
    // Base 5,5 + 448×0,06 = 32,38 kg (perto do teto de 32,4 kg).
    expect(system.addLoot('ammo_12g', 448)).toBe(true);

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

    expect(system.moveItem('backpack', 'backpack', medkitId, 7, 6)).toBe(false);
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

    // Medkit 1×1 em (0,0); munição 1×1 em (1,0); sucata em (2,0).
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

  it('arrastar pilha sobre pilha empilhável funde até stackMax', () => {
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

    // WP0.2: mesma pilha empilhável com espaço ⇒ MERGE, não swap.
    expect(system.moveItem('backpack', 'backpack', big.instance.instanceId, small.x, small.y)).toBe(
      true,
    );

    const after = system.getBackpack().items;
    expect(
      after.find((entry) => entry.instance.instanceId === small.instance.instanceId),
    ).toMatchObject({ x: small.x, y: small.y, instance: { quantity: 120 } });
    expect(
      after.find((entry) => entry.instance.instanceId === big.instance.instanceId),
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
      magazineSize: 28,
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
    // Mochila: kit 1,8 kg + SMG devolvida 2,6 kg = 4,4 kg.
    expect(system.getBackpackWeightKg()).toBeCloseTo(4.4, 6);
  });

  it('cai para a stash quando a arma substituída não cabe na mochila de origem', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    expect(system.moveItem('stash', 'backpack', pistolId)).toBe(true);
    // 42 cartões 1×1 (0,1 kg cada) fecham as 48 células restantes sem estourar o peso.
    expect(system.addLoot('item_keycard', 42)).toBe(true);

    expect(system.equipWeapon(pistolId, 0)).toBe(true);
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(findEntry(system.getBackpack(), 'weapon_smg')).toBeUndefined();
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    // Mochila: kit 1,8 + 42 cartões 4,2 = 6,0 kg.
    expect(system.getBackpackWeightKg()).toBeCloseTo(6.0, 6);
  });

  it('aborta sem alterar nada quando nenhum container comporta a arma substituída', () => {
    const save = makeFullStashSave('weapon_pistol');
    const { system, bus } = makeSystem({ initialSave: save });
    const toasts = captureToasts(bus);

    expect(system.moveItem('stash', 'backpack', 'stash-pistol')).toBe(true);
    // 46 cartões 1×1 completam a mochila 8×6 ao lado da pistola (2 células).
    expect(system.addLoot('item_keycard', 46)).toBe(true);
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
    expect(system.addLoot('item_keycard', 44)).toBe(true);

    expect(system.unequipWeapon()).toBe(true);
    expect(findEntry(system.getStash(), 'weapon_smg')).toBeDefined();
    expect(system.getEquippedWeapon()).toBeNull();
    expect(system.getWeaponSlots()).toEqual([null, null]);
  });

  it('não desequipa quando mochila e stash estão cheias', () => {
    const { system, bus } = makeSystem({ initialSave: makeFullStashSave(null) });
    const toasts = captureToasts(bus);
    expect(system.addLoot('item_keycard', 48)).toBe(true);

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

    expect(system.addLoot('item_keycard', 45)).toBe(true);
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

    // P5.9: a pilha de 2 medkits perde 1 unidade e permanece na stash com o mesmo ID.
    expect(countStash(system, 'item_medkit')).toBe(1);
    expect(countBackpack(system, 'item_medkit')).toBe(1);
    const remainingStashStack = system
      .getStash()
      .items.find((entry) => entry.instance.instanceId === stashMedkitId);
    expect(remainingStashStack?.instance.quantity).toBe(1);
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

  it('morte esvazia a mochila sem refill, perde a mochila equipada e preserva stash, armas e mods', () => {
    const { system } = makeSystem();
    const pistolId = stashId(system, 'weapon_pistol');
    const opticId = stashId(system, 'mod_optic');

    expect(system.equipWeapon(pistolId)).toBe(true);
    expect(system.moveItem('stash', 'backpack', opticId)).toBe(true);
    expect(system.attachMod(opticId, 'optic')).toBe(true);

    const stashCount = system.getStash().items.length;
    system.handleDeath(0);

    expect(system.getBackpack().items).toEqual([]);
    expect(countBackpack(system, 'item_medkit')).toBe(0);
    expect(countBackpack(system, 'ammo_9mm')).toBe(0);
    expect(countBackpack(system, 'loot_scrap')).toBe(0);
    expect(system.getEquipment().backpack).toBeNull();
    // Restam as duas armas equipadas (SMG 2,6 + pistola 1,2 + óptica 0,25)
    // = 4,05 kg; sem mochila a capacidade nominal é 14 kg (ratio 4,05/14).
    expect(system.getWeightRatio()).toBeCloseTo(4.05 / 14);
    expect(system.getStash().items).toHaveLength(stashCount);
    // Armas nunca são perdidas; P6.4 seed 0 danifica SMG (240 → 166) e pistola (160 → 128).
    expect(system.getWeaponSlots()[0]?.durability).toBe(166);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getEquippedWeapon()?.durability).toBe(128);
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
    expect(system.getStash().items).toEqual([]);
    expect(system.getEquippedWeapon()?.defId).toBe('weapon_pistol');
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.getEquipment().backpack?.defId).toBe('equip_backpack_pouch');
    expect(system.getBackpack().width).toBe(3);
    expect(system.getBackpack().height).toBe(3);
    expect(system.getBackpack().items).toHaveLength(2);
    expect(countBackpack(system, 'ammo_9mm')).toBe(120);
    expect(countBackpack(system, 'item_medkit')).toBe(2);
    expect(system.isPetUnlocked()).toBe(false);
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
    // 20 defs iniciais - sucata/eletrônicos fundidos (P5.5) - 2 medkits em 1 pilha (P5.9) - pistola equipada = 15.
    expect(save?.stash.items).toHaveLength(15);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();
    expect(save?.loadout.weapons[0]?.defId).toBe('weapon_smg');
    expect(save?.loadout.weapons[1]?.defId).toBe('weapon_pistol');
    expect(save?.loadout.activeIndex).toBe(1);
  });
});

describe('InventorySystem — empilhamento, munição no cinto e auto-sort (WP0.2)', () => {
  function ammoItem(instanceId: string, quantity: number) {
    return { instanceId, defId: 'ammo_9mm', quantity };
  }

  /** Save padrão (kit inicial na mochila) com a stash trocada. */
  function defaultSaveWithStash(
    items: SaveData['stash']['items'],
  ): SaveData {
    return {
      ...legacyRichSave(),
      stash: { width: STASH_GRID.w, height: STASH_GRID.h, items },
    };
  }

  function saveWithBelt(): SaveData {
    return {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
      backpack: {
        width: BACKPACK_GRID.w,
        height: BACKPACK_GRID.h,
        items: [{ instance: ammoItem('bag-ammo', 30), x: 0, y: 0 }],
      },
      belt: {
        width: 3,
        height: 1,
        items: [{ instance: ammoItem('belt-ammo', 20), x: 0, y: 0 }],
      },
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          belt: { instanceId: 'belt-equip', defId: 'equip_belt_basic', quantity: 1 },
          backpack: null,
        },
      },
      raidWasActive: false,
    };
  }

  it('countAmmo soma mochila + cinto e consumeAmmo tira do cinto primeiro', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem({ initialSave: saveWithBelt(), saveSink: sink });

    expect(system.countAmmo('9mm')).toBe(50);

    expect(system.consumeAmmo('9mm', 5)).toBe(true);
    expect(system.getBeltGrid()?.items[0]?.instance.quantity).toBe(15);
    expect(countBackpack(system, 'ammo_9mm')).toBe(30);
    expect(sink.schedule).toHaveBeenCalled();

    // 15 do cinto + 10 da mochila.
    expect(system.consumeAmmo('9mm', 25)).toBe(true);
    expect(system.getBeltGrid()?.items).toHaveLength(0);
    expect(countBackpack(system, 'ammo_9mm')).toBe(20);
    expect(system.countAmmo('9mm')).toBe(20);

    expect(system.consumeAmmo('9mm', 21)).toBe(false);
  });

  it('moveItem entre grades funde pilhas empilháveis do mesmo defId', () => {
    const { system } = makeSystem({
      initialSave: defaultSaveWithStash([
        { instance: ammoItem('stash-ammo', 100), x: 0, y: 0 },
      ]),
    });
    // Mochila do kit inicial tem 60× 9mm.
    const bagBefore = countBackpack(system, 'ammo_9mm');
    expect(bagBefore).toBe(60);

    const stashEntry = system.getStash().items[0];
    if (!stashEntry) {
      throw new Error('Munição ausente na stash');
    }

    expect(
      system.moveItem('stash', 'backpack', stashEntry.instance.instanceId),
    ).toBe(true);

    // Kit inicial 60 + 100 da stash: 60 completam a pilha parcial (120) e os
    // 40 restantes abrem uma segunda pilha — nada fica na stash.
    expect(countBackpack(system, 'ammo_9mm')).toBe(160);
    expect(countStash(system, 'ammo_9mm')).toBe(0);
  });

  it('transferência rápida completa stacks parciais antes de alocar célula nova', () => {
    const { system } = makeSystem({
      initialSave: defaultSaveWithStash([
        { instance: ammoItem('stash-ammo', 50), x: 0, y: 0 },
      ]),
    });
    const stashEntry = system.getStash().items[0];
    if (!stashEntry) {
      throw new Error('Munição ausente na stash');
    }

    expect(
      system.moveItem('stash', 'backpack', stashEntry.instance.instanceId),
    ).toBe(true);

    const stacks = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_9mm')
      .map((entry) => entry.instance.quantity)
      .sort((a, b) => a - b);

    // Não abriu terceira pilha: 60 do kit + 50 fundidos = 110.
    expect(stacks).toEqual([110]);
  });

  it('cmd:sortGrid consolida e ordena a stash, persistindo o save', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem({
      initialSave: makeGridSave([
        { instance: { instanceId: 'scrap', defId: 'loot_scrap', quantity: 1 }, x: 4, y: 4 },
        { instance: ammoItem('ammo-a', 50), x: 2, y: 2 },
        { instance: ammoItem('ammo-b', 40), x: 0, y: 3 },
      ]),
      saveSink: sink,
    });

    bus.emit('cmd:sortGrid', { target: 'stash' });

    const stash = system.getStash();
    const ammo = stash.items.filter((entry) => entry.instance.defId === 'ammo_9mm');
    expect(ammo).toHaveLength(1);
    expect(ammo[0]?.instance.quantity).toBe(90);
    // Ammo (categoria 4) antes de loot (categoria 7).
    expect(stash.items.map((entry) => entry.instance.defId)).toEqual([
      'ammo_9mm',
      'loot_scrap',
    ]);
    expect(sink.schedule).toHaveBeenCalled();
    expect(countStash(system, 'ammo_9mm')).toBe(90);
  });

  it('cmd:sortGrid na mochila reorganiza sem criar/descartar item', () => {
    const { system, bus } = makeSystem();
    const before = system.getBackpack().items.length;

    bus.emit('cmd:sortGrid', { target: 'backpack' });

    const after = system.getBackpack().items;
    expect(after).toHaveLength(before);
    // Ammo (3) → consumable (4) → loot (7).
    expect(after.map((entry) => entry.instance.defId)).toEqual([
      'ammo_9mm',
      'item_medkit',
      'loot_scrap',
    ]);
    expect(countBackpack(system, 'ammo_9mm')).toBe(60);
  });

  it('cmd:sortGrid aborta sem mutação quando o layout não pode ser reempacotado', () => {
    const save = makeGridSave([
      { instance: { instanceId: 'scrap', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
      { instance: { instanceId: 'unknown', defId: 'def_desconhecido', quantity: 1 }, x: 2, y: 2 },
    ]);
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({ bus, initialSave: save });

    bus.emit('cmd:sortGrid', { target: 'stash' });

    expect(system.getStash().items).toHaveLength(2);
    expect(toasts.at(-1)?.tone).toBe('warning');
  });
});

describe('InventorySystem — economia e comerciante (WP0.4)', () => {
  function economySave(overrides: {
    stash?: InventoryGrid;
    backpack?: InventoryGrid;
    credits?: number;
  } = {}): SaveData {
    return {
      version: 4,
      savedAt: '2026-12-09T12:00:00.000Z',
      stash: overrides.stash ?? { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
      backpack: overrides.backpack ?? {
        width: BACKPACK_GRID.w,
        height: BACKPACK_GRID.h,
        items: [],
      },
      belt: { width: 3, height: 1, items: [] },
      loadout: {
        weapons: [null, null],
        activeIndex: 0,
        equipment: {
          armor: null,
          belt: null,
          backpack: { instanceId: 'bag-equip', defId: 'equip_backpack_basic', quantity: 1 },
        },
      },
      raidWasActive: false,
      credits: overrides.credits ?? STARTING_CREDITS,
    };
  }

  function fullOfScrap(width: number, height: number): InventoryGrid {
    const items: InventoryGrid['items'] = [];
    let index = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        items.push({
          instance: { instanceId: `full-${index}`, defId: 'loot_scrap', quantity: 1 },
          x,
          y,
        });
        index += 1;
      }
    }
    return { width, height, items };
  }

  it('carrega credits do save, publica na UI e persiste no save gerado', () => {
    const { system } = makeSystem({ initialSave: economySave({ credits: 777 }) });

    expect(system.getCredits()).toBe(777);
    expect(system.getInventoryUiState().credits).toBe(777);
    expect(system.createSaveData().credits).toBe(777);
  });

  it('save sem credits começa com STARTING_CREDITS (100 CR na P5.3)', () => {
    const legacy = economySave();
    const { system } = makeSystem({ initialSave: { ...legacy, credits: undefined } });
    expect(system.getCredits()).toBe(STARTING_CREDITS);
  });

  it('cmd:sellItem credita 100% do loot, remove a pilha e persiste', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      saveSink: sink,
      initialSave: economySave({
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            { instance: { instanceId: 'scrap', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
          ],
        },
      }),
    });

    bus.emit('cmd:sellItem', { instanceId: 'scrap', from: 'stash' });

    expect(system.getCredits()).toBe(STARTING_CREDITS + sellValue('loot_scrap', 1));
    expect(system.getStash().items).toHaveLength(0);
    expect(system.createSaveData().credits).toBe(STARTING_CREDITS + 10);
    expect(sink.schedule).toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('success');
  });

  it('cmd:sellItem bloqueia o cartão-chave com toast dedicado', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: economySave({
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            { instance: { instanceId: 'key', defId: 'item_keycard', quantity: 1 }, x: 0, y: 0 },
          ],
        },
      }),
    });

    bus.emit('cmd:sellItem', { instanceId: 'key', from: 'stash' });

    expect(system.getCredits()).toBe(STARTING_CREDITS);
    expect(system.getStash().items).toHaveLength(1);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('Cartão-chave');
  });

  it('cmd:sellAllLoot vende só loot e preserva o cartão-chave', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: economySave({
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            { instance: { instanceId: 'scrap', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
            { instance: { instanceId: 'elec', defId: 'loot_electronics', quantity: 1 }, x: 2, y: 0 },
            { instance: { instanceId: 'key', defId: 'item_keycard', quantity: 1 }, x: 4, y: 0 },
          ],
        },
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [
            { instance: { instanceId: 'bag-scrap', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
            { instance: { instanceId: 'bag-gun', defId: 'weapon_pistol', quantity: 1 }, x: 2, y: 0 },
          ],
        },
      }),
    });

    bus.emit('cmd:sellAllLoot', { from: 'both' });

    // 10 (sucata) + 35 (eletrônicos) + 10 (sucata da mochila).
    expect(system.getCredits()).toBe(STARTING_CREDITS + 55);
    expect(system.getStash().items.map((entry) => entry.instance.defId)).toEqual([
      'item_keycard',
    ]);
    expect(system.getBackpack().items.map((entry) => entry.instance.defId)).toEqual([
      'weapon_pistol',
    ]);
    expect(toasts.at(-1)?.message).toContain('Cartão-chave preservado');
  });

  it('cmd:buyItem debita CR e guarda a compra na stash', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({ bus, saveSink: sink, initialSave: economySave() });

    bus.emit('cmd:buyItem', { offerId: 'offer_item_medkit' });

    expect(system.getCredits()).toBe(STARTING_CREDITS - 80);
    expect(system.getStash().items[0]?.instance.defId).toBe('item_medkit');
    expect(system.getInventoryUiState().credits).toBe(STARTING_CREDITS - 80);
    expect(sink.schedule).toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('success');
  });

  it('cmd:buyItem sem saldo não debita nem altera a stash', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: economySave({ credits: 10 }),
    });

    bus.emit('cmd:buyItem', { offerId: 'offer_weapon_shotgun' });

    expect(system.getCredits()).toBe(10);
    expect(system.getStash().items).toHaveLength(0);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('insuficientes');
  });

  it('cmd:buyItem sem espaço não debita', () => {
    const { system } = makeSystem({
      initialSave: economySave({
        stash: fullOfScrap(STASH_GRID.w, STASH_GRID.h),
        backpack: fullOfScrap(BACKPACK_GRID.w, BACKPACK_GRID.h),
      }),
    });

    expect(system.buyItem('offer_item_medkit')).toBe(false);
    expect(system.getCredits()).toBe(STARTING_CREDITS);
    expect(system.getStash().items).toHaveLength(STASH_GRID.w * STASH_GRID.h);
  });

  it('compra cai na mochila quando a stash está cheia', () => {
    const { system } = makeSystem({
      initialSave: economySave({
        stash: fullOfScrap(STASH_GRID.w, STASH_GRID.h),
      }),
    });

    expect(system.buyItem('offer_item_medkit')).toBe(true);
    expect(system.getBackpack().items[0]?.instance.defId).toBe('item_medkit');
    expect(system.getCredits()).toBe(STARTING_CREDITS - 80);
  });

  it('compra respeita o limite de peso da mochila quando a stash está travada', () => {
    const { system } = makeSystem({
      initialSave: economySave({
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [
            {
              instance: { instanceId: 'heavy', defId: 'equip_body_armor_basic', quantity: 20 },
              x: 0,
              y: 0,
            },
          ],
        },
      }),
    });
    system.setStashAvailable(false);

    expect(system.buyItem('offer_item_medkit')).toBe(false);
    expect(system.getCredits()).toBe(STARTING_CREDITS);
  });

  it('resetSave devolve o saldo inicial', () => {
    const { system } = makeSystem({ initialSave: economySave() });
    expect(system.buyItem('offer_item_medkit')).toBe(true);
    expect(system.getCredits()).toBe(STARTING_CREDITS - 80);

    system.resetSave();
    expect(system.getCredits()).toBe(STARTING_CREDITS);
  });
});

describe('InventorySystem — Bancada e desmontagem (WP1.3)', () => {
  function craftingSave(overrides: Partial<SaveData> = {}): SaveData {
    return { ...legacyRichSave(), ...overrides };
  }

  function entry(instanceId: string, defId: string, x: number, y: number): GridItemLike {
    return { instance: { instanceId, defId, quantity: 1 }, x, y };
  }

  type GridItemLike = { instance: ItemInstance; x: number; y: number };

  it('craft feliz: consome 2× sucata da stash e entrega 30× 9mm', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system } = makeSystem({ bus, saveSink: sink, initialSave: craftingSave() });

    const scrapBefore = countStash(system, 'loot_scrap');
    expect(system.craftItem('craft_ammo_9mm')).toBe(true);
    expect(countStash(system, 'loot_scrap')).toBe(scrapBefore - 2);
    expect(countStash(system, 'ammo_9mm')).toBe(120 + 30);
    expect(toasts.at(-1)).toMatchObject({ tone: 'success' });
    expect(sink.schedule).toHaveBeenCalled();
  });

  it('craft sem recursos não altera nenhuma grade', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
        backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
      }),
    });

    expect(system.craftItem('craft_ammo_9mm')).toBe(false);
    expect(system.getStash().items).toHaveLength(0);
    expect(system.getBackpack().items).toHaveLength(0);
    expect(toasts.at(-1)?.tone).toBe('warning');
  });

  it('craft sem espaço não consome nada (fragmentação das duas grades)', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    // P5.9: craft_medkit_large entrega 2×1; ingredientes em células isoladas
    // por cartões (xadrez 3×3) impedem qualquer footprint 2×1 mesmo após consumir.
    const stash: InventoryGrid = {
      width: 3,
      height: 3,
      items: [
        entry('c-med-1', 'loot_medsupplies', 0, 0),
        entry('c-key-1', 'item_keycard', 1, 0),
        entry('c-med-2', 'loot_medsupplies', 2, 0),
        entry('c-key-2', 'item_keycard', 0, 1),
        entry('c-scrap-1', 'loot_scrap', 1, 1),
        entry('c-key-3', 'item_keycard', 2, 1),
        entry('c-med-3', 'loot_medsupplies', 0, 2),
        entry('c-key-4', 'item_keycard', 1, 2),
        entry('c-scrap-2', 'loot_scrap', 2, 2),
      ],
    };
    const backpack: InventoryGrid = {
      width: 2,
      height: 3,
      items: [
        entry('b-key-1', 'item_keycard', 0, 0),
        entry('b-key-2', 'item_keycard', 1, 0),
        entry('b-key-3', 'item_keycard', 0, 1),
        entry('b-key-4', 'item_keycard', 1, 1),
        entry('b-key-5', 'item_keycard', 0, 2),
        entry('b-key-6', 'item_keycard', 1, 2),
      ],
    };
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({ stash, backpack }),
    });

    expect(system.craftItem('craft_medkit_large')).toBe(false);
    expect(countStash(system, 'loot_medsupplies')).toBe(3);
    expect(countStash(system, 'loot_scrap')).toBe(2);
    expect(countStash(system, 'item_medkit_large')).toBe(0);
    expect(countBackpack(system, 'item_keycard')).toBe(6);
    expect(toasts.at(-1)?.message).toContain('Sem espaço');
  });

  it('cmd:craftItem e cmd:disassembleItem chegam ao backend pelo bus', () => {
    const bus = new GameBus();
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: {
          width: 8,
          height: 6,
          items: [entry('cmd-pistol', 'weapon_pistol', 0, 0)],
        },
      }),
    });

    bus.emit('cmd:craftItem', { recipeId: 'craft_ammo_9mm' });
    expect(countStash(system, 'ammo_9mm')).toBe(150);

    bus.emit('cmd:disassembleItem', { instanceId: 'cmd-pistol' });
    // Abrigo: rendimento base de campo +20% (2 → 3 sucatas).
    expect(countBackpack(system, 'loot_scrap')).toBe(3);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
  });

  it('Bancada recusa operar durante a incursão', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({ bus, initialSave: craftingSave() });
    system.setStashAvailable(false);
    system.setRaidWasActive(true);

    expect(system.craftItem('craft_ammo_9mm')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('abrigo');
  });

  it('desmontagem feliz na Base: pistola vira 3× sucata (+20%) na mochila', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: {
          width: 8,
          height: 6,
          items: [entry('bp-pistol', 'weapon_pistol', 0, 0)],
        },
      }),
    });

    expect(system.disassembleItem('bp-pistol')).toBe(true);
    expect(countBackpack(system, 'loot_scrap')).toBe(3);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeUndefined();
    expect(toasts.at(-1)).toMatchObject({ tone: 'success' });
    expect(toasts.at(-1)?.message).toContain('+20%');
  });

  it('desmontagem sem espaço é recusada e o item é preservado', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: {
          width: 2,
          height: 1,
          items: [
            entry('bp-pistol', 'weapon_pistol', 0, 0),
            entry('bp-key-a', 'item_keycard', 0, 0),
            entry('bp-key', 'item_keycard', 1, 0),
          ],
        },
      }),
    });

    expect(system.disassembleItem('bp-pistol')).toBe(false);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')?.instance.instanceId).toBe(
      'bp-pistol',
    );
    expect(countBackpack(system, 'loot_scrap')).toBe(0);
    expect(toasts.at(-1)?.message).toContain('Sem espaço');
  });

  it('Base desmonta da stash; itens equipados continuam recusados', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const base = createDefaultSave({ now: () => new Date('2026-12-10T12:00:00.000Z') });
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: {
          width: 8,
          height: 6,
          items: [entry('bp-armor', 'equip_body_armor_basic', 0, 0)],
        },
        loadout: {
          ...base.loadout,
          equipment: {
            ...base.loadout.equipment,
            armor: { instanceId: 'bp-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          },
        },
      }),
    });

    // WP4.7: na Base a Stash também é origem válida (+20%, tudo nela mesma).
    expect(system.disassembleItem(stashId(system, 'weapon_pistol'), 'stash')).toBe(true);
    expect(countStash(system, 'loot_scrap')).toBeGreaterThan(0);
    expect(findEntry(system.getStash(), 'weapon_pistol')).toBeUndefined();

    expect(system.disassembleItem('bp-armor')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('equipados');
    expect(findEntry(system.getBackpack(), 'equip_body_armor_basic')).toBeTruthy();
  });

  it('desmonta 2 armaduras leves iguais sequencialmente na mesma run (grade cheia)', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const reserved = new Set([
      // Armadura 1 (primeira a ser desmontada) em (4,0).
      '4,0', '5,0', '4,1', '5,1',
      // Armadura 2 (segunda) em (0,0).
      '0,0', '1,0', '0,1', '1,1',
      // Colunas 2 e 3 livres: o +20% da Base rende 3 sucatas 1×1 e 2
      // eletrônicos 1×2 (7 células) por armadura, contra 4 no campo.
      ...Array.from({ length: 6 }, (_, y) => [`2,${y}`, `3,${y}`]).flat(),
    ]);
    const items: GridItemLike[] = [];
    let card = 0;
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        if (reserved.has(`${x},${y}`)) {
          continue;
        }
        card += 1;
        items.push(entry(`card-${card}`, 'item_keycard', x, y));
      }
    }
    items.push(entry('armor-first', 'equip_body_armor_light', 4, 0));
    items.push(entry('armor-second', 'equip_body_armor_light', 0, 0));

    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: { width: 8, height: 6, items },
      }),
    });

    expect(system.disassembleItem('armor-first')).toBe(true);
    expect(toasts.at(-1)).toMatchObject({ tone: 'success' });
    expect(findEntry(system.getBackpack(), 'equip_body_armor_light')).toBeDefined();

    expect(system.disassembleItem('armor-second')).toBe(true);
    expect(toasts.at(-1)).toMatchObject({ tone: 'success' });
    expect(findEntry(system.getBackpack(), 'equip_body_armor_light')).toBeUndefined();
    expect(countBackpack(system, 'loot_scrap')).toBe(6);
    expect(countBackpack(system, 'loot_electronics')).toBe(4);
  });

  it('desmontagem recusa munição/consumíveis (resultado vazio)', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: craftingSave({
        backpack: {
          width: 8,
          height: 6,
          items: [{ instance: { instanceId: 'bp-med', defId: 'item_medkit', quantity: 1 }, x: 0, y: 0 }],
        },
      }),
    });

    expect(system.disassembleItem('bp-med')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('não pode ser desmontado');
    expect(findEntry(system.getBackpack(), 'item_medkit')).toBeTruthy();
  });
});

describe('InventorySystem — cofre seguro do Pet (WP1.4)', () => {
  function gridItem(
    instanceId: string,
    defId: string,
    x = 0,
    y = 0,
    quantity = 1,
  ): GridItem {
    return { instance: { instanceId, defId, quantity }, x, y };
  }

  function safeSave(options: {
    backpack?: GridItem[];
    safeGrid?: GridItem[];
    backpackEquipped?: boolean;
  } = {}): SaveData {
    const base = createDefaultSave();
    return {
      ...base,
      // P5.3: mecânicas de cofre assumem o Pet já liberado; o bloqueio tem
      // cobertura dedicada nos testes de Pet (petUnlocked: false).
      petUnlocked: true,
      backpack: {
        width: 6,
        height: 5,
        items: options.backpack ?? [],
      },
      belt: { width: 3, height: 1, items: [] },
      safeGrid: { width: 2, height: 2, items: options.safeGrid ?? [] },
      loadout: {
        ...base.loadout,
        equipment: {
          ...base.loadout.equipment,
          backpack:
            options.backpackEquipped === false
              ? null
              : {
                  instanceId: 'safe-eq-backpack',
                  defId: 'equip_backpack_basic',
                  quantity: 1,
                },
        },
      },
      raidWasActive: false,
    };
  }

  it('guarda um item 1×1 da mochila no cofre, publica na UI e persiste', () => {
    const { system } = makeSystem({
      initialSave: safeSave({
        backpack: [gridItem('bp-ammo', 'ammo_9mm', 0, 0, 60)],
      }),
    });

    expect(system.moveSafeItem('toSafe', 'bp-ammo')).toBe(true);

    const safe = system.getSafeGrid();
    expect(safe.width).toBe(2);
    expect(safe.height).toBe(2);
    expect(safe.items.map((entry) => entry.instance.defId)).toEqual(['ammo_9mm']);
    expect(findEntry(system.getBackpack(), 'ammo_9mm')).toBeUndefined();
    expect(system.getInventoryUiState().safeGrid?.items).toHaveLength(1);
    expect(system.createSaveData().safeGrid?.items).toHaveLength(1);
    // O cofre não conta no peso carregado; restam pistola 1,2 + básica 0,65.
    expect(system.getCarriedWeightKg()).toBeCloseTo(1.85, 6);
  });

  it('recusa armas mesmo quando o footprint cabe, sem mover nada', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: safeSave({
        backpack: [
          gridItem('bp-pistol', 'weapon_pistol'),
          gridItem('bp-smg', 'weapon_smg', 3, 0),
          gridItem('bp-shotgun', 'weapon_shotgun', 0, 2),
        ],
      }),
    });

    // Pistola 2×1 caberia na grade 2×2: a categoria arma basta para a recusa.
    expect(system.moveSafeItem('toSafe', 'bp-pistol')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('armas');
    expect(system.moveSafeItem('toSafe', 'bp-smg')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('armas');
    expect(system.moveSafeItem('toSafe', 'bp-shotgun')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('armas');

    expect(system.getSafeGrid().items).toEqual([]);
    expect(findEntry(system.getBackpack(), 'weapon_pistol')).toBeTruthy();
    expect(findEntry(system.getBackpack(), 'weapon_smg')).toBeTruthy();
    expect(findEntry(system.getBackpack(), 'weapon_shotgun')).toBeTruthy();
  });

  it('aceita itens 1×2 (medkit/eletrônicos) no cofre 2×2 sem rotação', () => {
    const { system } = makeSystem({
      initialSave: safeSave({
        backpack: [
          gridItem('bp-medkit', 'item_medkit', 0, 0),
          gridItem('bp-electronics', 'loot_electronics', 2, 0),
        ],
      }),
    });

    expect(system.moveSafeItem('toSafe', 'bp-medkit')).toBe(true);
    expect(system.moveSafeItem('toSafe', 'bp-electronics')).toBe(true);

    const safe = system.getSafeGrid();
    expect(safe.width).toBe(2);
    expect(safe.height).toBe(2);
    expect(safe.items.map((entry) => entry.instance.defId)).toEqual([
      'item_medkit',
      'loot_electronics',
    ]);
    // Cada 1×2 ocupa uma coluna inteira, sem precisar girar.
    expect(safe.items[0]).toMatchObject({ x: 0, y: 0 });
    expect(safe.items[1]).toMatchObject({ x: 1, y: 0 });
    expect(system.getBackpack().items).toHaveLength(0);
  });

  it('recusa quando as 4 células do cofre já estão ocupadas', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: safeSave({
        backpack: [gridItem('bp-ammo', 'ammo_9mm', 0, 0, 60)],
        safeGrid: [
          gridItem('safe-scrap', 'loot_scrap', 0, 0),
          gridItem('safe-meds', 'loot_medsupplies', 1, 0),
          gridItem('safe-scrap-2', 'loot_scrap', 0, 1),
          gridItem('safe-meds-2', 'loot_medsupplies', 1, 1),
        ],
      }),
    });

    expect(system.moveSafeItem('toSafe', 'bp-ammo')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('espaço');

    expect(system.getSafeGrid().items).toHaveLength(4);
    expect(findEntry(system.getBackpack(), 'ammo_9mm')).toBeTruthy();
  });

  it('política pura: até 2×2 entra; maior que a grade e armas não', () => {
    const template = ITEM_DEFS.loot_scrap!;
    const sized = (
      w: number,
      h: number,
      category: ItemCategory = 'loot',
    ): ItemDef => ({ ...template, category, grid: { w, h } });

    expect(fitsSafeGrid(sized(1, 2))).toBe(true);
    expect(isSafeEligibleDef(sized(1, 2))).toBe(true);
    expect(isSafeEligibleDef(sized(2, 1))).toBe(true);
    expect(isSafeEligibleDef(sized(2, 2))).toBe(true);
    expect(fitsSafeGrid(sized(3, 2))).toBe(false);
    expect(isSafeEligibleDef(sized(3, 2))).toBe(false);
    expect(safeRejectionReason(sized(3, 2))).toContain('2×2');

    expect(isSafeEligibleDef(sized(2, 1, 'weapon'))).toBe(false);
    expect(safeRejectionReason(sized(2, 1, 'weapon'))).toContain('armas');
  });

  it('promove um cofre legado 2×1 ao carregar, preservando as posições', () => {
    const items = [
      gridItem('safe-scrap', 'loot_scrap', 0, 0),
      gridItem('safe-ammo', 'ammo_9mm', 1, 0, 20),
    ];
    const base = safeSave({ safeGrid: items });
    const legacy: SaveData = {
      ...base,
      safeGrid: { width: 2, height: 1, items },
    };

    const { system } = makeSystem({ initialSave: legacy });
    const safe = system.getSafeGrid();

    expect(safe).toEqual({
      width: 2,
      height: 2,
      items: [
        { instance: { instanceId: 'safe-scrap', defId: 'loot_scrap', quantity: 1 }, x: 0, y: 0 },
        { instance: { instanceId: 'safe-ammo', defId: 'ammo_9mm', quantity: 20 }, x: 1, y: 0 },
      ],
    });
    expect(system.createSaveData().safeGrid).toMatchObject({ width: 2, height: 2 });
  });

  it('retira do cofre e funde a pilha de munição na mochila', () => {
    const { system } = makeSystem({
      initialSave: safeSave({
        backpack: [gridItem('bp-ammo', 'ammo_9mm', 0, 0, 30)],
        safeGrid: [gridItem('safe-ammo', 'ammo_9mm', 0, 0, 20)],
      }),
    });

    expect(system.moveSafeItem('fromSafe', 'safe-ammo')).toBe(true);

    const ammo = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_9mm');
    expect(ammo).toHaveLength(1);
    expect(ammo[0]?.instance.quantity).toBe(50);
    expect(system.getSafeGrid().items).toEqual([]);
  });

  it('retirada exige mochila equipada e mantém o cofre intacto na falha', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: safeSave({
        safeGrid: [gridItem('safe-scrap', 'loot_scrap')],
        backpackEquipped: false,
      }),
    });

    expect(system.moveSafeItem('fromSafe', 'safe-scrap')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('mochila');
    expect(system.getSafeGrid().items).toHaveLength(1);
  });

  it('retirada respeita o teto de 32,4 kg (básica 27×1,2) sem perder o item', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: safeSave({
        safeGrid: [gridItem('safe-ammo12', 'ammo_12g', 0, 0, 40)],
      }),
    });

    // Base 1,85 kg + 509×0,06 = 32,39 kg (teto 32,4 kg); retirar 40×0,06 = +2,4 kg estoura.
    expect(system.addLoot('ammo_12g', 509)).toBe(true);
    const before = countBackpack(system, 'ammo_12g');

    expect(system.moveSafeItem('fromSafe', 'safe-ammo12')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('32.4 kg');
    expect(countBackpack(system, 'ammo_12g')).toBe(before);
    expect(system.getSafeGrid().items).toHaveLength(1);
  });

  it('a morte conserva o cofre e esvazia só a mochila/cinto (sem refill)', () => {
    const { system } = makeSystem({
      initialSave: safeSave({
        backpack: [gridItem('bp-scrap', 'loot_scrap')],
        safeGrid: [
          gridItem('safe-scrap', 'loot_scrap', 0, 0),
          gridItem('safe-ammo', 'ammo_9mm', 1, 0, 20),
        ],
      }),
    });

    system.handleDeath();

    expect(system.getBackpack().items).toEqual([]);
    expect(system.getBackpack().width).toBe(6);
    expect(system.getBackpack().height).toBe(5);
    expect(system.getSafeGrid()).toMatchObject({ width: 2, height: 2 });
    expect(system.getSafeGrid().items.map((entry) => entry.instance.instanceId)).toEqual(
      ['safe-scrap', 'safe-ammo'],
    );
    expect(system.createSaveData().safeGrid?.items).toHaveLength(2);
  });

  it('cmd:moveSafeItem chega ao backend e sobrevive a uma nova sessão', () => {
    const { system, bus } = makeSystem({
      initialSave: safeSave({
        backpack: [gridItem('bp-scrap', 'loot_scrap')],
      }),
    });

    bus.emit('cmd:moveSafeItem', { direction: 'toSafe', instanceId: 'bp-scrap' });
    expect(system.getSafeGrid().items).toHaveLength(1);

    const reloaded = new InventorySystem({ initialSave: system.createSaveData() });
    expect(reloaded.getSafeGrid().items.map((entry) => entry.instance.defId)).toEqual([
      'loot_scrap',
    ]);
    reloaded.dispose();
  });

  it('resetSave esvazia o cofre do Pet', () => {
    const { system } = makeSystem({
      initialSave: safeSave({ safeGrid: [gridItem('safe-scrap', 'loot_scrap')] }),
    });

    system.resetSave();

    expect(system.getSafeGrid()).toEqual({ width: 2, height: 2, items: [] });
  });
});

describe('InventorySystem — WP2.1 munições, calibres e coronha', () => {
  function item(instanceId: string, defId: string, quantity = 1): ItemInstance {
    return { instanceId, defId, quantity };
  }

  function saveWithLoadout(
    weapons: [ItemInstance | null, ItemInstance | null],
    options: {
      backpackItems?: GridItem[];
      beltItems?: GridItem[];
      stashItems?: GridItem[];
    } = {},
  ): SaveData {
    const base = createDefaultSave();
    return {
      ...base,
      stash: {
        width: STASH_GRID.w,
        height: STASH_GRID.h,
        items: options.stashItems ?? [],
      },
      backpack: {
        width: BACKPACK_GRID.w,
        height: BACKPACK_GRID.h,
        items: options.backpackItems ?? [],
      },
      belt: { width: 3, height: 1, items: options.beltItems ?? [] },
      loadout: {
        ...base.loadout,
        weapons,
        activeIndex: 0,
        equipment: {
          ...base.loadout.equipment,
          backpack: {
            instanceId: 'wp21-eq-backpack',
            defId: 'equip_backpack_basic',
            quantity: 1,
          },
          belt: item('equip-belt-wp21', 'equip_belt_basic'),
        },
      },
    };
  }

  it('empilha 5.56/7.62/40mm respeitando stackMax e conta por calibre', () => {
    const { system } = makeSystem({
      initialSave: saveWithLoadout([null, null]),
    });

    expect(system.addLoot('ammo_556', 200)).toBe(true);
    expect(system.countAmmo('5.56')).toBe(200);
    const stacks556 = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_556');
    expect(stacks556).toHaveLength(3);
    expect(stacks556.every((entry) => entry.instance.quantity <= 90)).toBe(true);

    expect(system.addLoot('ammo_762', 70)).toBe(true);
    expect(system.countAmmo('7.62')).toBe(70);
    expect(
      system
        .getBackpack()
        .items.filter((entry) => entry.instance.defId === 'ammo_762')
        .map((entry) => entry.instance.quantity)
        .sort((a, b) => b - a),
    ).toEqual([60, 10]);

    // 40mm: pilha rara de 10, peso 0,25 kg e valor alto.
    expect(system.addLoot('ammo_40mm', 12)).toBe(true);
    expect(system.countAmmo('40mm')).toBe(12);
    expect(
      system
        .getBackpack()
        .items.filter((entry) => entry.instance.defId === 'ammo_40mm'),
    ).toHaveLength(2);
    expect(system.countAmmo('9mm')).toBe(0);
  });

  it('consome munição nova do cinto primeiro e mantém os demais calibres', () => {
    const { system } = makeSystem({
      initialSave: saveWithLoadout(
        [item('w-carbine', 'weapon_carbine'), null],
        {
          backpackItems: [
            { instance: { instanceId: 'bag-556', defId: 'ammo_556', quantity: 30 }, x: 0, y: 0 },
            { instance: { instanceId: 'bag-40', defId: 'ammo_40mm', quantity: 3 }, x: 1, y: 0 },
          ],
          beltItems: [
            { instance: { instanceId: 'belt-40', defId: 'ammo_40mm', quantity: 2 }, x: 0, y: 0 },
          ],
        },
      ),
    });

    expect(system.consumeAmmo('40mm', 3)).toBe(true);
    expect(system.countAmmo('40mm')).toBe(2);
    expect(system.countAmmo('5.56')).toBe(30);
    expect(system.getBeltGrid()?.items.find((e) => e.instance.defId === 'ammo_40mm')).toBeUndefined();
    expect(
      system
        .getBackpack()
        .items.find((e) => e.instance.instanceId === 'bag-40')?.instance.quantity,
    ).toBe(2);

    expect(system.consumeAmmo('5.56', 5)).toBe(true);
    expect(system.countAmmo('5.56')).toBe(25);
    expect(system.consumeAmmo('5.56', 26)).toBe(false);
    expect(system.countAmmo('5.56')).toBe(25);
    expect(system.countAmmo('40mm')).toBe(2);
  });

  it('HUD mostra calibre da arma e reserva do calibre correto (40mm e 7.62)', () => {
    const launcherSave = saveWithLoadout(
      [item('w-launcher', 'weapon_grenade_launcher'), null],
      {
        beltItems: [
          { instance: { instanceId: 'belt-40', defId: 'ammo_40mm', quantity: 2 }, x: 0, y: 0 },
        ],
      },
    );
    const { system } = makeSystem({ initialSave: launcherSave });
    const hud = system.getWeaponHudState({ ammoInMagazine: 1, magazineSize: 1 });
    expect(hud).toMatchObject({
      name: 'Lança-Granadas 40mm',
      ammoType: '40mm',
      ammoInMagazine: 1,
      magazineSize: 1,
      reserveAmmo: 2,
    });
    expect(hud?.slots[0].ammoType).toBe('40mm');

    const rifleSave = saveWithLoadout(
      [item('w-rifle', 'weapon_rifle'), null],
      {
        backpackItems: [
          { instance: { instanceId: 'bag-762', defId: 'ammo_762', quantity: 58 }, x: 0, y: 0 },
        ],
      },
    );
    const rifle = makeSystem({ initialSave: rifleSave }).system;
    expect(rifle.getWeaponHudState()).toMatchObject({
      ammoType: '7.62',
      magazineSize: 20,
      reserveAmmo: 58,
    });
  });

  it('acopla e desacopla coronha pelo slot stock com HUD atualizado', () => {
    const { system } = makeSystem({
      initialSave: saveWithLoadout([item('w-smg', 'weapon_smg'), null], {
        backpackItems: [
          { instance: { instanceId: 'stock-heavy', defId: 'mod_stock_heavy', quantity: 1 }, x: 0, y: 0 },
        ],
      }),
    });

    expect(system.attachMod('stock-heavy', 'stock')).toBe(true);
    expect(system.getAttachedMods().stock?.defId).toBe('mod_stock_heavy');
    expect(system.getWeaponHudState()?.attachedMods.stock).toBe('Coronha Pesada');

    expect(system.detachMod('stock')).toBe(true);
    expect(system.getAttachedMods().stock).toBeNull();
    expect(
      system.getBackpack().items.find((e) => e.instance.instanceId === 'stock-heavy'),
    ).toBeDefined();
  });

  it('kit básico não entrega munição de calibres novos (5.56/7.62/40mm)', () => {
    const { system } = makeSystem({
      initialSave: saveWithLoadout([item('w-carbine', 'weapon_carbine'), null]),
    });
    const backpackBefore = system.getBackpack().items.length;

    expect(system.requestBasicKit()).toBe(false);
    expect(system.countAmmo('5.56')).toBe(0);
    expect(system.countAmmo('9mm')).toBe(0);
    expect(system.countAmmo('12g')).toBe(0);
    expect(system.getBackpack().items).toHaveLength(backpackBefore);
  });

  it('regra estrita: SMG armada sem 9mm não recebe mais 45× 9mm do kit', () => {
    const { system } = makeSystem({
      initialSave: saveWithLoadout([item('w-smg', 'weapon_smg'), null]),
    });

    expect(system.requestBasicKit()).toBe(false);
    expect(system.countAmmo('9mm')).toBe(0);
    expect(system.countAmmo('12g')).toBe(0);
    expect(system.countAmmo('5.56')).toBe(0);
    expect(countBackpack(system, 'item_medkit')).toBe(0);
  });

  it('HUD publica durabilidade/maxDurability e aplica ×1,5 na dispersão abaixo de 25%', () => {
    const fullWeapon = item('w-pistol-full', 'weapon_pistol');
    const lowWeapon: ItemInstance = {
      ...item('w-pistol-low', 'weapon_pistol'),
      durability: 20, // 12,5% de 160 (abaixo de 25%)
    };
    const full = makeSystem({
      initialSave: saveWithLoadout([fullWeapon, null]),
    }).system;
    const low = makeSystem({
      initialSave: saveWithLoadout([lowWeapon, null]),
    }).system;

    const fullHud = full.getWeaponHudState();
    expect(fullHud?.durability).toBe(160);
    expect(fullHud?.maxDurability).toBe(160);
    expect(fullHud?.slots[0].durability).toBe(160);
    expect(fullHud?.spreadDeg).toBe(1.2);

    const lowHud = low.getWeaponHudState();
    expect(lowHud?.durability).toBe(20);
    expect(lowHud?.maxDurability).toBe(160);
    expect(lowHud?.spreadDeg).toBeCloseTo(1.2 * 1.5, 10);
    expect(lowHud?.spreadDeg).toBeGreaterThan(fullHud?.spreadDeg ?? 0);
  });

  it('wearWeaponDurability altera o loadout, publica e grava no save', () => {
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const { system, bus } = makeSystem({
      initialSave: saveWithLoadout([item('w-pistol', 'weapon_pistol'), null]),
      saveSink: sink,
    });
    const revision = bus.getInventory()?.revision ?? 0;

    expect(system.wearWeaponDurability('w-pistol')).toBe(true);
    expect(system.getWeaponSlots()[0]?.durability).toBe(159);
    expect(bus.getInventory()?.loadout.weapons[0]?.durability).toBe(159);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(vi.mocked(sink.schedule).mock.calls.at(-1)?.[0].loadout.weapons[0]?.durability).toBe(159);
  });
});

describe('InventorySystem — Progressão RPG (WP3.2)', () => {
  function progressionWithXp(
    xp: number,
    nodes: readonly SkillNodeId[] = [],
  ): Progression {
    let progress = applyXp(createDefaultProgression(), xp).progress;
    for (const node of nodes) {
      progress = allocateSkillPure(progress, node);
    }
    return progress;
  }

  function saveWithProgression(
    progression: Progression,
    overrides: Partial<SaveData> = {},
  ): SaveData {
    return {
      ...createDefaultSave({ now: () => new Date('2026-12-14T12:00:00.000Z') }),
      progression,
      ...overrides,
    };
  }

  function runStats(
    outcome: 'extracted' | 'dead',
    cause: 'extraction' | 'killed' | 'timeout',
    overrides: {
      kills?: number;
      value?: number;
    } = {},
  ) {
    const carried =
      outcome === 'extracted'
        ? {
            itemCount: 1,
            weightKg: 1,
            value: overrides.value ?? 0,
          }
        : null;
    return {
      outcome,
      cause,
      seed: 42,
      elapsedMs: 60_000,
      kills: overrides.kills ?? 0,
      carried,
      lost: outcome === 'dead' ? [] : null,
    };
  }

  it('nasce com nível 1, 0 XP, 1 ponto e publica/persiste a progressão', () => {
    const { system } = makeSystem();
    const expected = createDefaultProgression();

    expect(system.getProgression()).toEqual(expected);
    expect(system.getInventoryUiState().progression).toEqual(expected);
    expect(system.createSaveData().progression).toEqual(expected);
    expect(system.getSkillModifiers()).toEqual(skillModifiers({}));
  });

  it('run:ended extraído concede XP, sobe de nível, persiste e publica o resumo', () => {
    const bus = new GameBus();
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const toasts = captureToasts(bus);
    const summaries: XpGainedSummary[] = [];
    bus.on('progression:xpGained', (payload) => summaries.push(payload));
    const { system } = makeSystem({ bus, saveSink: sink });

    const stats = runStats('extracted', 'extraction', { kills: 5, value: 340 });
    bus.publishRunEnded({ outcome: 'extracted', cause: 'extraction', stats });

    // 100 base + 5×8 abates + floor(340/5) loot = 208 XP → nível 2.
    expect(system.getProgression()).toMatchObject({
      xp: 208,
      level: 2,
      unspentPoints: 2,
    });
    expect(summaries).toEqual([
      {
        xp: 208,
        levelBefore: 1,
        levelAfter: 2,
        pointsGained: 1,
        leveledUp: true,
        source: 'run',
      },
    ]);
    expect(bus.getXpGained()).toEqual(summaries[0]);
    expect(bus.getInventory()?.progression).toMatchObject({
      xp: 208,
      level: 2,
      unspentPoints: 2,
    });
    expect(system.getBiomeProgress().extractions).toBe(1);
    expect(sink.schedule).toHaveBeenCalled();
    const lastSave = vi.mocked(sink.schedule).mock.calls.at(-1)?.[0];
    expect(lastSave?.progression).toMatchObject({ xp: 208, level: 2 });
    expect(toasts.some((toast) => /NÍVEL 2/.test(toast.message))).toBe(true);
  });

  it('morte/timeout dão XP parcial e resumo sem level-up; 0 XP ainda publica resumo', () => {
    const bus = new GameBus();
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const summaries: XpGainedSummary[] = [];
    bus.on('progression:xpGained', (payload) => summaries.push(payload));
    const { system } = makeSystem({ bus, saveSink: sink });

    const deadStats = runStats('dead', 'killed', { kills: 2 });
    bus.emit('run:ended', { outcome: 'dead', cause: 'killed', stats: deadStats });

    // 2 abates × 3 XP = 6 XP; sem base nem loot.
    expect(system.getProgression()).toMatchObject({
      xp: 6,
      level: 1,
      unspentPoints: 1,
    });
    expect(system.getBiomeProgress().extractions).toBe(0);
    expect(summaries.at(-1)).toEqual({
      xp: 6,
      levelBefore: 1,
      levelAfter: 1,
      pointsGained: 0,
      leveledUp: false,
      source: 'run',
    });
    expect(sink.schedule).toHaveBeenCalledTimes(1);

    const savesBefore = vi.mocked(sink.schedule).mock.calls.length;
    bus.emit('run:ended', {
      outcome: 'dead',
      cause: 'timeout',
      stats: runStats('dead', 'timeout'),
    });
    expect(system.getProgression().xp).toBe(6);
    expect(summaries.at(-1)).toEqual({
      xp: 0,
      levelBefore: 1,
      levelAfter: 1,
      pointsGained: 0,
      leveledUp: false,
      source: 'run',
    });
    // Sem mudança de estado não agenda gravação extra.
    expect(vi.mocked(sink.schedule).mock.calls.length).toBe(savesBefore);
  });

  it('cmd:grantXp valida inteiro ≥ 0, aplica XP/pontos e publica resumo grant', () => {
    const bus = new GameBus();
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const toasts = captureToasts(bus);
    const { system } = makeSystem({ bus, saveSink: sink });
    const summaries: XpGainedSummary[] = [];
    bus.on('progression:xpGained', (payload) => summaries.push(payload));

    bus.emit('cmd:grantXp', { amount: 342 });
    expect(system.getProgression()).toMatchObject({
      xp: 342,
      level: 3,
      unspentPoints: 3,
    });
    expect(summaries.at(-1)).toEqual({
      xp: 342,
      levelBefore: 1,
      levelAfter: 3,
      pointsGained: 2,
      leveledUp: true,
      source: 'grant',
    });
    expect(sink.schedule).toHaveBeenCalledTimes(1);

    expect(system.grantXp(-1)).toBe(false);
    expect(system.grantXp(1.5)).toBe(false);
    expect(system.grantXp(Number.NaN)).toBe(false);
    expect(system.grantXp(0)).toBe(true);
    expect(system.getProgression().xp).toBe(342);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
    expect(summaries).toHaveLength(1);
    expect(toasts.at(-1)?.tone).toBe('error');
  });

  it('cmd:allocateSkill respeita pré-requisitos, pontos e rank único', () => {
    const bus = new GameBus();
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const toasts = captureToasts(bus);
    const { system } = makeSystem({ bus, saveSink: sink });

    bus.emit('cmd:allocateSkill', { nodeId: 'combat_recoil' });
    expect(system.getProgression().allocated.combat_recoil).toBe(0);
    expect(system.getProgression().unspentPoints).toBe(1);
    expect(sink.schedule).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('warning');

    bus.emit('cmd:allocateSkill', { nodeId: 'combat_reload' });
    expect(system.getProgression().allocated.combat_reload).toBe(1);
    expect(system.getProgression().unspentPoints).toBe(0);
    expect(bus.getInventory()?.progression?.allocated.combat_reload).toBe(1);
    expect(sink.schedule).toHaveBeenCalledTimes(1);

    bus.emit('cmd:allocateSkill', { nodeId: 'combat_reload' });
    bus.emit('cmd:allocateSkill', { nodeId: 'nao_existe' });
    expect(sink.schedule).toHaveBeenCalledTimes(1);
    expect(system.getProgression().unspentPoints).toBe(0);

    // Sem pontos: o próximo nó (mesmo com pré-requisito atendido) é recusado.
    bus.emit('cmd:allocateSkill', { nodeId: 'combat_recoil' });
    expect(system.getProgression().allocated.combat_recoil).toBe(0);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
  });

  it('cmd:respecSkills valida saldo, é atômico e devolve todos os pontos', () => {
    const progress = progressionWithXp(700, ['combat_reload', 'combat_recoil']);
    const poorBus = new GameBus();
    const poorSink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const poorToasts = captureToasts(poorBus);
    const poor = makeSystem({
      bus: poorBus,
      saveSink: poorSink,
      initialSave: saveWithProgression(progress, { credits: 30 }),
    }).system;

    poorBus.emit('cmd:respecSkills', undefined);
    expect(poor.getCredits()).toBe(30);
    expect(poor.getProgression().allocated.combat_reload).toBe(1);
    expect(poor.getProgression().unspentPoints).toBe(3);
    expect(poorSink.schedule).not.toHaveBeenCalled();
    expect(poorToasts.at(-1)?.tone).toBe('warning');

    const bus = new GameBus();
    const sink: SaveSink = { schedule: vi.fn(), reset: vi.fn() };
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      saveSink: sink,
      initialSave: saveWithProgression(progress, { credits: 100 }),
    });

    bus.emit('cmd:respecSkills', undefined);
    expect(system.getCredits()).toBe(50);
    expect(system.getProgression().level).toBe(progress.level);
    expect(system.getProgression().xp).toBe(700);
    expect(system.getProgression().unspentPoints).toBe(progress.level);
    expect(Object.values(system.getProgression().allocated).every((rank) => rank === 0)).toBe(
      true,
    );
    expect(bus.getInventory()?.credits).toBe(50);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
    expect(toasts.at(-1)?.tone).toBe('success');

    bus.emit('cmd:respecSkills', undefined);
    expect(system.getCredits()).toBe(50);
    expect(sink.schedule).toHaveBeenCalledTimes(1);
  });

  it('logistics_capacity aumenta a capacidade nominal (+6 kg) e o teto efetivo', () => {
    const progress = progressionWithXp(5950, ['logistics_capacity']);
    const { system } = makeSystem({
      initialSave: { ...legacyRichSave(), progression: progress },
    });

    // Mochila básica 27 kg + 6 kg do talento = 33 kg; teto ×1,2 = 39,6 kg.
    expect(system.getMaxCarryWeightKg()).toBe(33);
    expect(system.getMaxCarryLimitKg()).toBeCloseTo(39.6, 10);
    expect(system.getInventorySummary().maxWeightKg).toBe(33);
    expect(system.getInventoryUiState().weight.maxKg).toBe(33);

    // Acima de 33 kg (limite sem talento) ainda é aceito até 39,6 kg.
    // Base 5,05 + 490×0,06 = 34,45 kg (ratio ~1,044).
    expect(system.addLoot('ammo_12g', 490)).toBe(true);
    expect(system.getCarriedWeightKg()).toBeCloseTo(34.45, 6);
    expect(system.getWeightRatio()).toBeGreaterThan(1);
    expect(system.addLoot('ammo_12g', 1)).toBe(true);
    expect(system.getCarriedWeightKg()).toBeGreaterThan(34.45);
    expect(system.getWeightRatio()).toBeLessThan(1.2);
    expect(system.getInventoryUiState().weight.band).toBe('overloaded');

    // Acima do teto efetivo (39,6 kg) é recusado.
    expect(system.addLoot('ammo_12g', 250)).toBe(false);
  });

  it('logistics_sell aplica +15% na venda e sellAllLoot', () => {
    const progress = progressionWithXp(5950, [
      'logistics_capacity',
      'logistics_sell',
    ]);
    const bus = new GameBus();
    const { system } = makeSystem({
      bus,
      initialSave: saveWithProgression(progress, {
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            {
              instance: { instanceId: 'sell-scrap', defId: 'loot_scrap', quantity: 1 },
              x: 0,
              y: 0,
            },
          ],
        },
        backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
        credits: 0,
      }),
    });

    bus.emit('cmd:sellItem', { instanceId: 'sell-scrap', from: 'stash' });
    // 10 CR × 1,15 = 11,5 → 12 CR.
    expect(system.getCredits()).toBe(12);
  });

  it('logistics_discount reduz crafting e reparo; logistics_scrap soma +1 sucata', () => {
    const progress = progressionWithXp(5950, [
      'logistics_capacity',
      'logistics_sell',
      'logistics_scrap',
      'logistics_discount',
    ]);

    const craft = makeSystem({
      initialSave: saveWithProgression(progress, {
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            {
              instance: { instanceId: 'c-scrap', defId: 'loot_scrap', quantity: 1 },
              x: 0,
              y: 0,
            },
          ],
        },
        backpack: { width: BACKPACK_GRID.w, height: BACKPACK_GRID.h, items: [] },
      }),
    }).system;
    // craft_ammo_9mm normalmente exige 2 sucatas; com 0,85 vira 1.
    expect(craft.craftItem('craft_ammo_9mm')).toBe(true);
    expect(countStash(craft, 'ammo_9mm')).toBe(30);

    const disassemble = makeSystem({
      initialSave: saveWithProgression(progress, {
        backpack: {
          width: BACKPACK_GRID.w,
          height: BACKPACK_GRID.h,
          items: [
            {
              instance: { instanceId: 'd-pistol', defId: 'weapon_pistol', quantity: 1 },
              x: 0,
              y: 0,
            },
          ],
        },
      }),
    }).system;
    expect(disassemble.disassembleItem('d-pistol')).toBe(true);
    // +20% da Base (2 → 3) somado ao bônus fixo do talento = 4.
    expect(countBackpack(disassemble, 'loot_scrap')).toBe(4);

    const repair = makeSystem({
      initialSave: saveWithProgression(progress, {
        stash: {
          width: STASH_GRID.w,
          height: STASH_GRID.h,
          items: [
            {
              instance: {
                instanceId: 'r-smg',
                defId: 'weapon_smg',
                quantity: 1,
                durability: 0,
              },
              x: 0,
              y: 0,
            },
          ],
        },
        credits: 500,
      }),
    }).system;
    expect(repair.repairItem('r-smg', 'credits')).toBe(true);
    // Curva P5.10: 458 CR (f=1, value 320) × 0,85 = 389,3 → 389 CR.
    expect(repair.getCredits()).toBe(111);
    expect(findEntry(repair.getStash(), 'weapon_smg')?.instance.durability).toBe(240);
  });

  it('combat_durability reduz o desgaste médio em 15% (acumulador fracionário)', () => {
    const progress = progressionWithXp(5950, [
      'combat_reload',
      'combat_recoil',
      'combat_damage',
      'combat_durability',
    ]);
    const base = createDefaultSave({ now: () => new Date('2026-12-14T12:00:00.000Z') });
    const { system } = makeSystem({
      initialSave: {
        ...base,
        progression: progress,
        loadout: {
          ...base.loadout,
          weapons: [
            {
              instanceId: 'w-durable',
              defId: 'weapon_pistol',
              quantity: 1,
              durability: 100,
            },
            null,
          ],
          activeIndex: 0,
        },
      },
    });

    for (let index = 0; index < 20; index += 1) {
      expect(system.wearWeaponDurability('w-durable')).toBe(true);
    }
    // 20 × 0,85 = 17 pontos de desgaste (em vez de 20).
    expect(system.getWeaponSlots()[0]?.durability).toBe(83);
  });
});

describe('WP3.1 — InventorySystem Quick-Stack', () => {
  function itemEntry(
    instanceId: string,
    defId: string,
    x: number,
    y: number,
    quantity = 1,
  ): GridItem {
    return { instance: { instanceId, defId, quantity }, x, y };
  }

  function saveWith(options: {
    credits?: number;
    stash?: GridItem[];
    backpack?: GridItem[];
  }): SaveData {
    const base = createDefaultSave({
      now: () => new Date('2026-12-14T12:00:00.000Z'),
    });
    return {
      ...base,
      credits: options.credits ?? base.credits,
      stash: {
        width: STASH_GRID.w,
        height: STASH_GRID.h,
        items: options.stash ?? [],
      },
      backpack: {
        width: BACKPACK_GRID.w,
        height: BACKPACK_GRID.h,
        items: options.backpack ?? [],
      },
      belt: { width: 3, height: 1, items: [] },
    };
  }

  it('cmd:quickStack consolida pilhas da Mochila na Stash, publica e persiste', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const scheduled: SaveData[] = [];
    const sink: SaveSink = {
      schedule: (save) => scheduled.push(save),
      reset: () => undefined,
    };
    const { system } = makeSystem({
      bus,
      saveSink: sink,
      initialSave: saveWith({
        stash: [itemEntry('s-ammo', 'ammo_9mm', 0, 0, 50)],
        backpack: [
          itemEntry('b-ammo', 'ammo_9mm', 0, 0, 100),
          itemEntry('b-med', 'item_medkit', 1, 0),
        ],
      }),
    });

    bus.emit('cmd:quickStack', undefined);

    expect(countBackpack(system, 'ammo_9mm')).toBe(0);
    const stashAmmo = system
      .getStash()
      .items.filter((e) => e.instance.defId === 'ammo_9mm');
    expect(stashAmmo.map((e) => e.instance.quantity)).toEqual([120, 30]);
    // Item sem par na stash fica na mochila.
    expect(findEntry(system.getBackpack(), 'item_medkit')).toBeDefined();
    expect(scheduled.at(-1)?.stash.items.filter((e) => e.instance.defId === 'ammo_9mm')).toHaveLength(2);
    expect(toasts.at(-1)?.tone).toBe('success');
    expect(toasts.at(-1)?.message).toContain('Quick-Stack');
  });

  it('sem itens repetidos não muta grades nem agenda save', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const schedule = vi.fn();
    const { system } = makeSystem({
      bus,
      saveSink: { schedule, reset: () => undefined },
      initialSave: saveWith({
        stash: [itemEntry('s-med', 'item_medkit', 0, 0)],
        backpack: [itemEntry('b-scrap', 'loot_scrap', 0, 0)],
      }),
    });
    const stashSnapshot = JSON.stringify(system.getStash());
    const backpackSnapshot = JSON.stringify(system.getBackpack());

    bus.emit('cmd:quickStack', undefined);

    expect(JSON.stringify(system.getStash())).toBe(stashSnapshot);
    expect(JSON.stringify(system.getBackpack())).toBe(backpackSnapshot);
    expect(schedule).not.toHaveBeenCalled();
    expect(toasts.at(-1)?.tone).toBe('info');
  });

  it('recusa com stash indisponível (raid) sem tocar nas grades', () => {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const { system } = makeSystem({
      bus,
      initialSave: saveWith({
        stash: [itemEntry('s-scrap', 'loot_scrap', 0, 0)],
        backpack: [itemEntry('b-scrap', 'loot_scrap', 0, 0)],
      }),
    });
    system.setStashAvailable(false);

    expect(system.quickStack()).toBe(false);
    expect(findEntry(system.getBackpack(), 'loot_scrap')).toBeDefined();
    expect(toasts.at(-1)?.message).toContain('Stash indisponível');
  });

  it('sem espaço na stash completa só a pilha parcial e mantém a sobra na Mochila', () => {
    const bus = new GameBus();
    const fullStash: GridItem[] = [];
    for (let y = 0; y < STASH_GRID.h; y += 1) {
      for (let x = 0; x < STASH_GRID.w; x += 1) {
        if (x === STASH_GRID.w - 1 && y === STASH_GRID.h - 1) {
          fullStash.push(itemEntry('s-ammo', 'ammo_9mm', x, y, 100));
        } else {
          fullStash.push(itemEntry(`s-scrap-${x}-${y}`, 'loot_scrap', x, y));
        }
      }
    }
    const { system } = makeSystem({
      bus,
      initialSave: saveWith({
        stash: fullStash,
        backpack: [itemEntry('b-ammo', 'ammo_9mm', 0, 0, 50)],
      }),
    });

    expect(system.quickStack()).toBe(true);
    expect(
      system
        .getStash()
        .items.find((e) => e.instance.instanceId === 's-ammo')?.instance.quantity,
    ).toBe(120);
    expect(
      findEntry(system.getBackpack(), 'ammo_9mm')?.instance.quantity,
    ).toBe(30);
  });
});

describe('WP3.3 — Arena de Sobrevivência (passe, extração, morte e abandono)', () => {
  function arenaEntry(
    instanceId: string,
    defId: string,
    x: number,
    y: number,
    quantity = 1,
  ): GridItem {
    return { instance: { instanceId, defId, quantity }, x, y };
  }

  function makeArenaSystem(options: {
    credits?: number;
    stash?: GridItem[];
    backpack?: GridItem[];
    belt?: GridItem[];
    armor?: boolean;
  } = {}) {
    const bus = new GameBus();
    const toasts = captureToasts(bus);
    const scheduled: SaveData[] = [];
    const sink: SaveSink = {
      schedule: (save) => scheduled.push(save),
      reset: () => undefined,
    };
    const base = createDefaultSave({
      now: () => new Date('2026-12-14T12:00:00.000Z'),
    });
    const armor = options.armor
      ? { instanceId: 'equip-armor', defId: 'equip_body_armor_basic', quantity: 1 }
      : base.loadout.equipment.armor;
    const beltEquipped = options.belt
      ? { instanceId: 'equip-belt', defId: 'equip_belt_basic', quantity: 1 }
      : base.loadout.equipment.belt;
    const initialSave: SaveData = {
      ...base,
      credits: options.credits ?? 500,
      stash: {
        width: STASH_GRID.w,
        height: STASH_GRID.h,
        items: options.stash ?? [],
      },
      backpack: {
        width: 6,
        height: 5,
        items: options.backpack ?? [],
      },
      belt: { width: 3, height: 1, items: options.belt ?? [] },
      loadout: {
        ...base.loadout,
        equipment: {
          ...base.loadout.equipment,
          armor,
          belt: beltEquipped,
          backpack: {
            instanceId: 'arena-eq-backpack',
            defId: 'equip_backpack_basic',
            quantity: 1,
          },
        },
      },
    };
    const system = new InventorySystem({
      bus,
      initialSave,
      saveSink: sink,
      now: () => new Date('2026-12-14T12:00:00.000Z'),
    });
    return { system, bus, sink, toasts, scheduled };
  }

  function totalIn(system: InventorySystem, defId: string): number {
    const count = (g: InventoryGrid) =>
      g.items
        .filter((e) => e.instance.defId === defId)
        .reduce((sum, e) => sum + e.instance.quantity, 0);
    return count(system.getStash()) + count(system.getBackpack());
  }

  it('cmd:enterArena consome 1 passe da Stash atomicamente, persiste e emite arena:entered', () => {
    const { system, bus, scheduled, toasts } = makeArenaSystem({
      stash: [
        arenaEntry('pass-1', 'item_arena_pass', 0, 0, 3),
        arenaEntry('scrap-1', 'loot_scrap', 1, 0),
      ],
    });
    const entered: Array<{ seed?: number }> = [];
    bus.on('arena:entered', (payload) => entered.push(payload));
    const revision = bus.getInventory()?.revision ?? 0;

    bus.emit('cmd:enterArena', { seed: 77 });

    expect(totalIn(system, 'item_arena_pass')).toBe(2);
    expect(totalIn(system, 'loot_scrap')).toBe(1);
    expect(entered).toEqual([{ seed: 77 }]);
    expect(bus.getInventory()?.revision).toBe(revision + 1);
    expect(
      scheduled
        .at(-1)
        ?.stash.items.find((e) => e.instance.defId === 'item_arena_pass')?.instance
        .quantity,
    ).toBe(2);
    expect(toasts.at(-1)?.tone).toBe('success');
  });

  it('cmd:enterArena aceita o passe na Mochila quando a Stash não tem', () => {
    const { system, bus } = makeArenaSystem({
      backpack: [
        arenaEntry('b-pass', 'item_arena_pass', 0, 0, 2),
        arenaEntry('b-med', 'item_medkit', 1, 0),
      ],
    });
    const entered: Array<{ seed?: number }> = [];
    bus.on('arena:entered', (payload) => entered.push(payload));

    bus.emit('cmd:enterArena', {});

    expect(totalIn(system, 'item_arena_pass')).toBe(1);
    expect(totalIn(system, 'item_medkit')).toBe(1);
    expect(entered).toEqual([{}]);
  });

  it('sem passe não inicia, não muta e mostra toast; P6.4 aceita e consome passe do cinto', () => {
    const noPass = makeArenaSystem({
      stash: [arenaEntry('scrap', 'loot_scrap', 0, 0)],
    });
    const entered: unknown[] = [];
    noPass.bus.on('arena:entered', (payload) => entered.push(payload));
    const revision = noPass.bus.getInventory()?.revision ?? 0;

    noPass.bus.emit('cmd:enterArena', { seed: 1 });

    expect(entered).toEqual([]);
    expect(noPass.scheduled).toEqual([]);
    expect(noPass.bus.getInventory()?.revision).toBe(revision);
    expect(noPass.toasts.at(-1)?.tone).toBe('warning');
    expect(noPass.toasts.at(-1)?.message).toContain('Passe da Arena necessário');

    // P6.4: passe no cinto conta e é consumido (paridade total com mochila/stash).
    const beltOnly = makeArenaSystem({
      belt: [arenaEntry('belt-pass', 'item_arena_pass', 0, 0)],
    });
    const beltEntered: unknown[] = [];
    beltOnly.bus.on('arena:entered', (payload) => beltEntered.push(payload));
    expect(beltOnly.system.countArenaPasses()).toBe(1);
    beltOnly.bus.emit('cmd:enterArena', {});

    expect(beltEntered).toEqual([{}]);
    expect(
      beltOnly.system
        .getBeltGrid()
        ?.items.filter((e) => e.instance.defId === 'item_arena_pass')
        .reduce((sum, e) => sum + e.instance.quantity, 0),
    ).toBe(0);
    expect(beltOnly.scheduled.at(-1)?.belt?.items).toEqual([]);
    expect(beltOnly.toasts.at(-1)?.tone).toBe('success');
    expect(beltOnly.toasts.at(-1)?.message).toContain('PASSE DA ARENA CONSUMIDO');
  });

  it('cmd:extractArena credita CR + itens na Stash e XP de ondas SEM contar extração de bioma', () => {
    const { system, bus, scheduled, toasts } = makeArenaSystem({
      credits: 500,
      stash: [arenaEntry('med-1', 'item_medkit', 4, 0)],
      backpack: [],
      armor: true,
    });
    const beforeProgress = system.getBiomeProgress();
    const reward = arenaReward(5);
    const expectedXp = arenaXpFor({
      outcome: 'extracted',
      wavesCleared: 5,
      kills: 7,
    });

    bus.emit('cmd:extractArena', {
      seed: 42,
      wavesCleared: 5,
      kills: 7,
      elapsedMs: 12345,
    });

    expect(system.getCredits()).toBe(500 + reward.credits);
    expect(system.getBiomeProgress()).toEqual(beforeProgress);
    expect(system.getBiomeProgress().extractions).toBe(0);
    expect(system.getProgression().xp).toBe(expectedXp);

    // Itens do prêmio agregados na Stash (pilha existente de medkit mantida).
    const stash = system.getStash();
    for (const item of reward.items) {
      const qty = stash.items
        .filter((e) => e.instance.defId === item.defId)
        .reduce((sum, e) => sum + e.instance.quantity, 0);
      const extra = item.defId === 'item_medkit' ? 1 : 0;
      expect(qty, item.defId).toBe(item.quantity + extra);
    }

    const ended = bus.getArenaEnded();
    expect(ended?.outcome).toBe('extracted');
    expect(ended?.seed).toBe(42);
    expect(ended?.wavesCleared).toBe(5);
    expect(ended?.elapsedMs).toBe(12345);
    expect(ended?.granted?.credits).toBe(reward.credits);
    expect(ended?.granted?.convertedCredits).toBe(0);
    expect(ended?.xp).toBe(expectedXp);

    const xpSummary = bus.getXpGained();
    expect(xpSummary?.source).toBe('arena');
    expect(xpSummary?.xp).toBe(expectedXp);
    expect(scheduled.at(-1)?.credits).toBe(500 + reward.credits);
    expect(scheduled.at(-1)?.biomeProgress?.extractions).toBe(0);
    expect(toasts.some((toast) => toast.message.includes('Arena extraída'))).toBe(true);
  });

  it('Stash cheia cai na Mochila; sem espaço nos dois converte o excedente em CR', () => {
    // Stash 12×8 lotada de cartões (não empilháveis): prêmios vão para a Mochila vazia.
    const fullStash: GridItem[] = [];
    for (let y = 0; y < STASH_GRID.h; y += 1) {
      for (let x = 0; x < STASH_GRID.w; x += 1) {
        fullStash.push(arenaEntry(`stash-${x}-${y}`, 'item_keycard', x, y));
      }
    }
    const fallback = makeArenaSystem({ stash: fullStash, backpack: [] });
    const reward = arenaReward(1); // 40 CR + 1 sucata

    fallback.bus.emit('cmd:extractArena', {
      seed: 1,
      wavesCleared: 1,
      kills: 2,
    });
    expect(fallback.system.getCredits()).toBe(540);
    const backpackScrap = fallback.system
      .getBackpack()
      .items.filter((e) => e.instance.defId === 'loot_scrap')
      .reduce((sum, e) => sum + e.instance.quantity, 0);
    expect(backpackScrap).toBe(1);
    expect(fallback.bus.getArenaEnded()?.granted?.items).toEqual(reward.items);
    expect(fallback.bus.getArenaEnded()?.granted?.convertedCredits).toBe(0);

    // Stash e Mochila lotadas: itens viram CR pelo valor de tabela.
    const fullBackpack: GridItem[] = [];
    for (let y = 0; y < 5; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        fullBackpack.push(arenaEntry(`bag-${x}-${y}`, 'item_keycard', x, y));
      }
    }
    const converted = makeArenaSystem({ stash: fullStash, backpack: fullBackpack });
    const reward5 = arenaReward(5);
    const convertedValue = reward5.items.reduce((sum, item) => {
      const value = ITEM_DEFS[item.defId]?.value ?? 0;
      return sum + value * item.quantity;
    }, 0);

    converted.bus.emit('cmd:extractArena', {
      seed: 1,
      wavesCleared: 5,
      kills: 0,
    });
    const ended = converted.bus.getArenaEnded();
    expect(ended?.granted?.items).toEqual([]);
    expect(ended?.granted?.convertedItems).toEqual(reward5.items);
    expect(ended?.granted?.convertedCredits).toBe(convertedValue);
    expect(ended?.granted?.credits).toBe(reward5.credits + convertedValue);
    expect(converted.system.getCredits()).toBe(500 + reward5.credits + convertedValue);
  });

  it('morte na Arena não perde equipamento/mochila/stash e concede XP parcial sem prêmios', () => {
    const { system, bus, toasts } = makeArenaSystem({
      credits: 500,
      stash: [arenaEntry('scrap-stash', 'loot_scrap', 0, 0)],
      backpack: [
        arenaEntry('med-bag', 'item_medkit', 0, 0),
        arenaEntry('ammo-bag', 'ammo_9mm', 1, 0, 60),
      ],
      armor: true,
    });
    const beforeProgress = system.getBiomeProgress();
    const beforeWeapons = system.getWeaponSlots();
    const beforeEquipment = system.getEquipment();
    const expectedXp = arenaXpFor({
      outcome: 'dead',
      wavesCleared: 3,
      kills: 4,
    });

    const result = system.endArenaSession({
      outcome: 'dead',
      seed: 9,
      wavesCleared: 3,
      kills: 4,
      elapsedMs: 5000,
    });

    expect(result?.granted).toBeNull();
    expect(system.getCredits()).toBe(500);
    expect(system.getProgression().xp).toBe(expectedXp);
    expect(system.getBiomeProgress()).toEqual(beforeProgress);
    expect(system.getWeaponSlots()).toEqual(beforeWeapons);
    expect(system.getEquipment()).toEqual(beforeEquipment);
    expect(totalIn(system, 'item_medkit')).toBe(1);
    expect(totalIn(system, 'ammo_9mm')).toBe(60);
    expect(totalIn(system, 'loot_scrap')).toBe(1);
    // Nenhum item de prêmio entrou.
    expect(totalIn(system, 'item_medkit')).toBe(1);
    expect(totalIn(system, 'mod_optic')).toBe(0);

    const ended = bus.getArenaEnded();
    expect(ended?.outcome).toBe('dead');
    expect(ended?.granted).toBeNull();
    expect(ended?.xp).toBe(expectedXp);
    expect(bus.getXpGained()?.source).toBe('arena');
    expect(ended?.reward.credits).toBe(arenaReward(3).credits);
    expect(toasts.some((toast) => toast.message.includes('Nível'))).toBe(false);
  });

  it('abandono por reload aplica a política P5.10, mantém passe consumido/stash e save válido (sem prêmios)', () => {
    const { system } = makeArenaSystem({
      credits: 777,
      stash: [
        arenaEntry('pass-stack', 'item_arena_pass', 0, 0, 2),
        arenaEntry('keep-scrap', 'loot_scrap', 1, 0),
      ],
      backpack: [arenaEntry('bag-med', 'item_medkit', 0, 0)],
      armor: true,
    });
    const equipmentBefore = system.getEquipment();

    system.enterArena(123);
    const stashAfterEntry = system.getStash();
    system.setRaidWasActive(true);
    system.grantXp(150, 'arena');
    system.saveNow();

    // Simula reload no meio da sessão: a política D14 roda no boot.
    const activeSave = system.createSaveData();
    expect(activeSave.raidWasActive).toBe(true);
    const recovered = applyAbandonedRun(
      activeSave as unknown as SaveV3,
      new Date('2026-12-14T13:00:00.000Z'),
      1,
    );
    const parsed = parseSave(
      serializeSave(recovered as unknown as SaveData),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.save.raidWasActive).toBe(false);
    expect(parsed.save.credits).toBe(777);
    // Seed 1: armadura preservada e danificada (105 → 84); mochila/cinto perdidos.
    expect(parsed.save.loadout.equipment.armor).toEqual({
      ...equipmentBefore.armor,
      durability: 84,
    });
    expect(parsed.save.loadout.equipment.belt).toBeNull();
    expect(parsed.save.loadout.equipment.backpack).toBeNull();
    // Arma preservada e danificada (pistola 160 → 94).
    expect(parsed.save.loadout.weapons[0]?.instanceId).toBe(
      activeSave.loadout.weapons[0]?.instanceId,
    );
    expect(parsed.save.loadout.weapons[0]?.defId).toBe('weapon_pistol');
    expect(parsed.save.loadout.weapons[0]?.durability).toBe(94);
    expect(parsed.save.loadout.weapons[1]).toBeNull();
    expect(parsed.save.stash).toEqual(stashAfterEntry);
    // Passe consumido (1 de 2) continua consumido; nenhum prêmio foi creditado.
    const passes = parsed.save.stash.items
      .filter((e) => e.instance.defId === 'item_arena_pass')
      .reduce((sum, e) => sum + e.instance.quantity, 0);
    expect(passes).toBe(1);
    expect(
      parsed.save.stash.items.some((e) => e.instance.defId === 'mod_optic'),
    ).toBe(false);
    expect(parsed.save.progression?.xp).toBe(150);
    // Mochila volta vazia; a grade 6×5 detectada no save permanece segura.
    expect(parsed.save.backpack.items).toEqual([]);
    expect(parsed.save.backpack.width).toBe(6);
    expect(parsed.save.backpack.height).toBe(5);
  });

  it('Passe da Arena não pode ser vendido nem usado como consumível comum', () => {
    const { system, toasts } = makeArenaSystem({
      stash: [arenaEntry('pass-sale', 'item_arena_pass', 0, 0)],
    });
    expect(system.sellItem('pass-sale', 'stash')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('Passe da Arena não pode ser vendido');
    expect(system.useItem('pass-sale')).toBe(false);
    expect(toasts.at(-1)?.message).toContain('Portão da Arena');
    expect(totalIn(system, 'item_arena_pass')).toBe(1);
  });
});

describe('InventorySystem — P5.1 morte sem refill, dimensões e posses preservadas', () => {
  function deathSave(
    backpackDefId: 'equip_backpack_small' | 'equip_backpack_large',
    width: number,
    height: number,
  ): SaveData {
    const base = createDefaultSave({
      now: () => new Date('2026-12-14T12:00:00.000Z'),
    });
    return {
      ...base,
      petUnlocked: true,
      credits: 777,
      stash: {
        width: STASH_GRID.w,
        height: STASH_GRID.h,
        items: [
          {
            instance: { instanceId: 'death-stash-scrap', defId: 'loot_scrap', quantity: 1 },
            x: 0,
            y: 0,
          },
          {
            instance: { instanceId: 'death-stash-smg', defId: 'weapon_smg', quantity: 1 },
            x: 2,
            y: 0,
          },
        ],
      },
      backpack: {
        width,
        height,
        items: [
          {
            instance: { instanceId: 'death-bag-medkit', defId: 'item_medkit', quantity: 1 },
            x: 0,
            y: 0,
          },
          {
            instance: { instanceId: 'death-bag-ammo', defId: 'ammo_9mm', quantity: 60 },
            x: 1,
            y: 0,
          },
          {
            instance: { instanceId: 'death-bag-scrap', defId: 'loot_scrap', quantity: 1 },
            x: 2,
            y: 0,
          },
        ],
      },
      belt: {
        width: 3,
        height: 1,
        items: [
          {
            instance: { instanceId: 'death-belt-ammo', defId: 'ammo_12g', quantity: 5 },
            x: 0,
            y: 0,
          },
        ],
      },
      safeGrid: {
        width: 2,
        height: 2,
        items: [
          {
            instance: { instanceId: 'death-safe-key', defId: 'item_keycard', quantity: 1 },
            x: 0,
            y: 0,
          },
        ],
      },
      loadout: {
        weapons: [
          { instanceId: 'death-w0', defId: 'weapon_pistol', quantity: 1 },
          { instanceId: 'death-w1', defId: 'weapon_shotgun', quantity: 1 },
        ],
        activeIndex: 0,
        equipment: {
          armor: { instanceId: 'death-armor', defId: 'equip_body_armor_basic', quantity: 1 },
          helmet: null,
          belt: { instanceId: 'death-belt', defId: 'equip_belt_basic', quantity: 1 },
          backpack: { instanceId: 'death-bag', defId: backpackDefId, quantity: 1 },
        },
      },
    };
  }

  it('mochila compacta 5×4: P5.10 perde equipamentos, normaliza grade 8×6 e preserva stash/safe/armas/credits', () => {
    const { system } = makeSystem({
      initialSave: deathSave('equip_backpack_small', 5, 4),
    });

    const penalty = system.handleDeath(0);

    expect(system.getBackpack()).toEqual({ width: 8, height: 6, items: [] });
    expect(system.getBeltGrid()).toEqual({ width: 3, height: 1, items: [] });
    expect(countBackpack(system, 'item_medkit')).toBe(0);
    expect(countBackpack(system, 'ammo_9mm')).toBe(0);
    expect(countBackpack(system, 'loot_scrap')).toBe(0);

    expect(system.getStash().items.map((entry) => entry.instance.instanceId)).toEqual([
      'death-stash-scrap',
      'death-stash-smg',
    ]);
    expect(system.getSafeGrid().items.map((entry) => entry.instance.instanceId)).toEqual([
      'death-safe-key',
    ]);
    // Armas nunca são perdidas; P6.4 seed 0 danifica pistola (160 → 128) e shotgun (140 → 99).
    expect(system.getWeaponSlots()[0]?.instanceId).toBe('death-w0');
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[0]?.durability).toBe(128);
    expect(system.getWeaponSlots()[1]?.instanceId).toBe('death-w1');
    expect(system.getWeaponSlots()[1]?.defId).toBe('weapon_shotgun');
    expect(system.getWeaponSlots()[1]?.durability).toBe(99);
    expect(system.getActiveWeaponSlot()).toBe(0);
    // Seed 0 perde a armadura; mochila e cinto sempre perdidos.
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().backpack).toBeNull();
    expect(penalty.lostEquipped.map((entry) => entry.defId)).toEqual([
      'equip_backpack_small',
      'equip_belt_basic',
      'equip_body_armor_basic',
    ]);
    expect(system.getCredits()).toBe(777);
    expect(system.getBeltGrid()?.items).toEqual([]);
  });

  it('mochila grande 8×6: P5.10 esvazia preservando a dimensão 8×6, mas perde a mochila equipada', () => {
    const { system } = makeSystem({
      initialSave: deathSave('equip_backpack_large', 8, 6),
    });

    system.handleDeath(0);

    expect(system.getBackpack()).toEqual({ width: 8, height: 6, items: [] });
    expect(system.getBeltGrid()).toEqual({ width: 3, height: 1, items: [] });
    expect(countBackpack(system, 'item_medkit')).toBe(0);
    expect(countBackpack(system, 'ammo_9mm')).toBe(0);
    expect(system.getEquipment().backpack).toBeNull();
    expect(system.getEquipment().belt).toBeNull();
    expect(system.getEquipment().armor).toBeNull();
    expect(system.getWeaponSlots()[0]?.durability).toBe(128);
    expect(system.getWeaponSlots()[1]?.durability).toBe(99);
    expect(system.getCredits()).toBe(777);
    expect(system.createSaveData().backpack).toEqual({
      width: 8,
      height: 6,
      items: [],
    });
  });
});

describe('InventorySystem — P5.2/Item #4 (allowedModSlots por arma)', () => {
  const MOD_BY_SLOT: Readonly<Record<EquipSlot, ItemId>> = {
    muzzle: 'mod_suppressor',
    optic: 'mod_optic',
    underbarrel: 'mod_foregrip',
    magazine: 'mod_extended_mag',
    stock: 'mod_stock_light',
  };

  function makeAttachFixture(weaponDefId: ItemId, modDefId: ItemId): {
    system: InventorySystem;
    bus: GameBus;
  } {
    const save = legacyRichSave({
      stash: {
        width: STASH_GRID.w,
        height: STASH_GRID.h,
        items: [
          {
            instance: {
              instanceId: `test-weapon-${weaponDefId}`,
              defId: weaponDefId,
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
      backpack: {
        width: BACKPACK_GRID.w,
        height: BACKPACK_GRID.h,
        items: [
          {
            instance: {
              instanceId: 'test-mod',
              defId: modDefId,
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
    });
    const { system, bus } = makeSystem({ initialSave: save });
    expect(system.equipWeapon(`test-weapon-${weaponDefId}`)).toBe(true);
    return { system, bus };
  }

  it('aceita todos os slots declarados em allowedModSlots de cada arma', () => {
    for (const def of Object.values(WEAPON_DEFS)) {
      for (const slot of def.allowedModSlots) {
        const modDefId = MOD_BY_SLOT[slot];
        const { system } = makeAttachFixture(def.id, modDefId);

        expect(
          system.attachMod('test-mod', slot),
          `${def.id}:${slot}`,
        ).toBe(true);
        expect(system.getAttachedMods()[slot]?.defId, `${def.id}:${slot}`).toBe(
          modDefId,
        );
      }
    }
  });

  it('recusa slots não suportados com toast exato e sem mutar a mochila', () => {
    const rejected: ReadonlyArray<readonly [ItemId, EquipSlot]> = [
      ['weapon_pistol', 'stock'],
      ['weapon_pistol', 'underbarrel'],
      ['weapon_shotgun', 'magazine'],
      ['weapon_sniper', 'underbarrel'],
      ['weapon_grenade_launcher', 'muzzle'],
      ['weapon_grenade_launcher', 'underbarrel'],
      ['weapon_grenade_launcher', 'magazine'],
    ];

    for (const [weaponDefId, slot] of rejected) {
      const modDefId = MOD_BY_SLOT[slot];
      const { system, bus } = makeAttachFixture(weaponDefId, modDefId);
      const toasts = captureToasts(bus);

      expect(system.attachMod('test-mod', slot), `${weaponDefId}:${slot}`).toBe(
        false,
      );
      expect(system.getAttachedMods()[slot], `${weaponDefId}:${slot}`).toBeNull();
      expect(
        findEntry(system.getBackpack(), modDefId)?.instance.instanceId,
        `${weaponDefId}:${slot}`,
      ).toBe('test-mod');
      expect(toasts.at(-1), `${weaponDefId}:${slot}`).toEqual({
        tone: 'error',
        message: `Este mod não é compatível com ${ITEM_DEFS[weaponDefId]?.name ?? weaponDefId}.`,
      });
    }
  });
});
