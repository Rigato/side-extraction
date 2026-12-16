import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CONTAINER_DEFINITIONS,
  CONTAINER_GRID,
  CONTAINER_SIZE,
  Container,
  ContainerLoot,
  createContainerContent,
  type BackpackGridPort,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import { rollEnemyLoot } from '../src/game/systems/LootSystem';
import type { GameEventMap, ToastPayload } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import type {
  EquipSlot,
  GridItem,
  InventoryGrid,
  ItemInstance,
} from '../src/shared/items';
import {
  BACKPACK_GRID_POUCH,
  ITEM_DEFS,
  STASH_GRID,
} from '../src/shared/items';
import type { WeaponSlotIndex } from '../src/shared/state';
import {
  createDefaultSave,
  type SaveData,
  type SerializedEquipment,
} from '../src/shared/persistence';
import type { InventoryPort } from '../src/shared/ports';

/**
 * Mochila falsa para o fluxo E6: implementa `InventoryPort` + a porta
 * estrutural `BackpackGridPort` que o `InventorySystem` (WP1) expõe.
 */
interface MockBackpack extends InventoryPort, BackpackGridPort {
  grid: InventoryGrid;
  belt: InventoryGrid | null;
  swapCalls: number;
  publishCalls: number;
  addLootCalls: number;
  swapResult: boolean;
}

function cloneGrid(grid: InventoryGrid): InventoryGrid {
  return structuredClone(grid);
}

function makeBackpack(
  initial: InventoryGrid,
  belt: InventoryGrid | null = null,
): MockBackpack {
  const backpack: MockBackpack = {
    grid: cloneGrid(initial),
    belt: belt ? cloneGrid(belt) : null,
    swapCalls: 0,
    publishCalls: 0,
    addLootCalls: 0,
    swapResult: true,
    countAmmo: () => 0,
    consumeAmmo: () => false,
    addLoot: () => {
      backpack.addLootCalls += 1;
      return false;
    },
    getEquippedWeapon: (): ItemInstance | null => null,
    getWeaponSlots: () => [null, null] as const,
    getActiveWeaponSlot: () => 0 as const,
    getAttachedMods: (): Readonly<Record<EquipSlot, ItemInstance | null>> => ({
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
      stock: null,
    }),
    getBackpackGrid: () => cloneGrid(backpack.grid),
    swapBackpackGrid: (next) => {
      backpack.swapCalls += 1;
      if (!backpack.swapResult) {
        return false;
      }
      backpack.grid = cloneGrid(next);
      // Contrato do WP1: a substituição bem-sucedida publica inventory:state.
      backpack.publishCalls += 1;
      return true;
    },
    getBeltGrid: () => (backpack.belt ? cloneGrid(backpack.belt) : null),
  };

  return backpack;
}

function emptyBackpack(): InventoryGrid {
  return { width: 8, height: 6, items: [] };
}

function entry(
  instanceId: string,
  defId: string,
  x: number,
  y: number,
): GridItem {
  return { instance: { instanceId, defId, quantity: 1 }, x, y };
}

function definition(id: string): ContainerDefinition {
  const found = CONTAINER_DEFINITIONS.find((candidate) => candidate.id === id);
  if (!found) {
    throw new Error(`Container de teste ausente: ${id}`);
  }
  return found;
}

function itemIds(loot: ContainerLoot): string[] {
  return loot.toUiState().grid.items.map((item) => item.instance.instanceId);
}

describe('CONTAINER_DEFINITIONS', () => {
  it('define os quatro containers da seção 7.4', () => {
    expect(CONTAINER_DEFINITIONS.map((entry) => entry.id)).toEqual([
      'crate_common_1',
      'crate_common_2',
      'crate_rare_1',
      'crate_rare_2',
    ]);
    expect(
      CONTAINER_DEFINITIONS.map((entry) => [entry.x, entry.y]),
    ).toEqual([
      [800, 1632],
      [2200, 1152],
      [3300, 752],
      [3400, 1968],
    ]);
    expect(CONTAINER_SIZE).toBe(48);
    expect(CONTAINER_GRID).toEqual({ w: 8, h: 4 });
  });

  it('usa seeds próprias e únicas por container', () => {
    const seeds = CONTAINER_DEFINITIONS.map((entry) => entry.seed);
    expect(new Set(seeds).size).toBe(CONTAINER_DEFINITIONS.length);
  });
});

describe('conteúdo determinístico', () => {
  it('mesma seed gera o mesmo conteúdo; seed diferente muda o resultado', () => {
    const base = definition('crate_rare_1');

    expect(createContainerContent(base)).toEqual(createContainerContent(base));

    const otherSeed = createContainerContent({ ...base, seed: base.seed + 1 });
    expect(otherSeed).not.toEqual(createContainerContent(base));
  });

  it('cria instâncias com ids estáveis por container e seed (BUG #8)', () => {
    const def = definition('crate_common_1');
    const seedTag = (def.seed >>> 0).toString(36);
    const content = createContainerContent(def);
    expect(content.items.map((item) => item.instance.instanceId)).toEqual([
      `crate_common_1-${seedTag}-01`,
      `crate_common_1-${seedTag}-02`,
    ]);

    // Mesma seed ⇒ mesmos ids; seed diferente ⇒ sufixo/ids diferentes.
    const sameSeed = createContainerContent({ ...def, seed: def.seed });
    expect(sameSeed.items.map((item) => item.instance.instanceId)).toEqual(
      content.items.map((item) => item.instance.instanceId),
    );
    const otherSeed = createContainerContent({ ...def, seed: def.seed + 1 });
    const otherTag = ((def.seed + 1) >>> 0).toString(36);
    expect(otherTag).not.toBe(seedTag);
    expect(otherSeed.items.map((item) => item.instance.instanceId)).toEqual(
      otherSeed.items.map(
        (_item, index) =>
          `crate_common_1-${otherTag}-${(index + 1).toString().padStart(2, '0')}`,
      ),
    );
    expect(otherSeed.items.map((item) => item.instance.instanceId)).not.toEqual(
      content.items.map((item) => item.instance.instanceId),
    );
  });

  it('cria 2 itens em caixa comum e 3 rolagens + 1 garantido na rara', () => {
    expect(createContainerContent(definition('crate_common_1')).items).toHaveLength(2);
    expect(createContainerContent(definition('crate_common_2')).items).toHaveLength(2);
    expect(createContainerContent(definition('crate_rare_1')).items).toHaveLength(4);
    expect(createContainerContent(definition('crate_rare_2')).items).toHaveLength(4);
  });

  it('compõe o mod garantido de crate_rare_1 no fim da lista', () => {
    const items = createContainerContent(definition('crate_rare_1')).items;
    const guaranteed = items.at(-1);

    expect(guaranteed).toBeDefined();
    expect(guaranteed?.instance.defId).toBe('mod_suppressor');
    expect(ITEM_DEFS['mod_suppressor']?.category).toBe('mod');
  });

  it('compõe o medkit garantido de crate_rare_2 no fim da lista', () => {
    const items = createContainerContent(definition('crate_rare_2')).items;
    const guaranteed = items.at(-1);

    expect(guaranteed).toBeDefined();
    expect(guaranteed?.instance.defId).toBe('item_medkit');
  });
});

describe('ContainerLoot', () => {
  it('abre/fecha e publica a grade via toUiState', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));

    expect(loot.open()).toBe(true);
    expect(loot.isOpen).toBe(true);
    expect(loot.open()).toBe(false);
    expect(loot.toUiState().grid.items).toHaveLength(2);
    expect(loot.toUiState().title).toBe('Caixa de Suprimentos');

    expect(loot.close()).toBe(true);
    expect(loot.isOpen).toBe(false);
    expect(loot.close()).toBe(false);
  });

  it('replaceContent aplica a grade e reset restaura o determinístico', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    const before = itemIds(loot);
    loot.open();

    loot.replaceContent({ width: 8, height: 4, items: [] });
    expect(loot.content).toHaveLength(0);

    loot.reset();

    expect(loot.isOpen).toBe(false);
    expect(itemIds(loot)).toEqual(before);
  });

  it('gridSnapshot isola o conteúdo de mutações externas', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    const snapshot = loot.gridSnapshot();

    snapshot.items.splice(0);
    snapshot.items.push(entry('intruso', 'loot_scrap', 0, 0));

    expect(loot.content).toHaveLength(2);
  });
});

describe('Container (comandos via Event Bus)', () => {
  const created: Container[] = [];

  beforeEach(() => {
    gameBus.publishContainer(null);
  });

  afterEach(() => {
    for (const container of created.splice(0)) {
      container.destroy();
    }
    gameBus.publishContainer(null);
  });

  function makeContainer(
    def: ContainerDefinition,
    backpack: MockBackpack,
    onToast?: (payload: ToastPayload) => void,
  ): Container {
    const container = new Container(def, {
      inventory: backpack,
      onToast,
    });
    created.push(container);
    return container;
  }

  it('abre, publica container:state e fecha por cmd:closeContainer', () => {
    const def = definition('crate_common_1');
    const container = makeContainer(def, makeBackpack(emptyBackpack()));

    expect(container.isOpen).toBe(false);
    expect(container.interactionPrompt).toBe('ABRIR CAIXA DE SUPRIMENTOS [E]');

    container.open();

    expect(container.isOpen).toBe(true);
    expect(container.interactionPrompt).toBe('FECHAR CAIXA DE SUPRIMENTOS [E]');
    expect(gameBus.getContainer()?.id).toBe(def.id);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(2);

    gameBus.emit('cmd:closeContainer', undefined);

    expect(container.isOpen).toBe(false);
    expect(gameBus.getContainer()).toBeNull();
  });

  it('toBackpack move o item para a mochila e publica os dois estados', () => {
    const def = definition('crate_common_1');
    const backpack = makeBackpack(emptyBackpack());
    const container = makeContainer(def, backpack);
    container.open();
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(container.loot.content.map((item) => item.instance.instanceId)).not.toContain(
      first.instance.instanceId,
    );
    expect(
      backpack.grid.items.some(
        (item) => item.instance.instanceId === first.instance.instanceId,
      ),
    ).toBe(true);
    expect(backpack.swapCalls).toBe(1);
    expect(backpack.publishCalls).toBe(1);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(1);
    // O fluxo antigo (addLoot) não é mais usado.
    expect(backpack.addLootCalls).toBe(0);
  });

  it('toContainer guarda um item da mochila na caixa', () => {
    const def = definition('crate_common_1');
    const backpack = makeBackpack({
      width: 8,
      height: 6,
      items: [entry('bag-medkit', 'item_medkit', 0, 0)],
    });
    const container = makeContainer(def, backpack);

    // Container fechado: nenhuma transferência.
    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toContainer',
      instanceId: 'bag-medkit',
    });
    expect(backpack.swapCalls).toBe(0);
    expect(backpack.grid.items).toHaveLength(1);

    container.open();
    const before = container.loot.content.length;

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toContainer',
      instanceId: 'bag-medkit',
    });

    expect(backpack.grid.items).toHaveLength(0);
    expect(backpack.swapCalls).toBe(1);
    expect(backpack.publishCalls).toBe(1);
    expect(container.loot.content).toHaveLength(before + 1);
    expect(
      container.loot.content.some(
        (item) => item.instance.instanceId === 'bag-medkit',
      ),
    ).toBe(true);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(before + 1);
  });

  it('faz swap atômico na célula ocupada (mochila → caixa)', () => {
    const def = definition('crate_common_1');
    const backpack = makeBackpack({
      width: 8,
      height: 6,
      items: [entry('bag-scrap', 'loot_scrap', 0, 0)],
    });
    const container = makeContainer(def, backpack);
    container.open();
    const occupant = container.loot.content.find(
      (item) => item.x === 0 && item.y === 0,
    );

    expect(occupant).toBeDefined();
    if (!occupant) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toContainer',
      instanceId: 'bag-scrap',
      x: 0,
      y: 0,
    });

    expect(
      container.loot.content.some(
        (item) => item.instance.instanceId === 'bag-scrap',
      ),
    ).toBe(true);
    expect(
      backpack.grid.items.some(
        (item) => item.instance.instanceId === occupant.instance.instanceId,
      ),
    ).toBe(true);
  });

  it('falha sem mutação e avisa quando a mochila não tem espaço', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    // Mochila 8×6 tomada por 48 sucatas 1×1.
    const fullItems: GridItem[] = [];
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        fullItems.push(entry(`bag-${x}-${y}`, 'loot_scrap', x, y));
      }
    }
    const backpack = makeBackpack({ width: 8, height: 6, items: fullItems });
    const container = makeContainer(def, backpack, (payload) => {
      toasts.push(payload);
    });
    container.open();
    const before = itemIds(container.loot);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(backpack.swapCalls).toBe(0);
    expect(backpack.publishCalls).toBe(0);
    expect(itemIds(container.loot)).toEqual(before);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(before.length);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
    expect(toasts[0]?.message).toContain('Sem espaço na mochila');
  });

  it('desconta o peso do cinto do limite e devolve peso-excedido', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    // Cinto 12×4 com 12 coletes 2×2 = 48 kg: o limite da mochila zera.
    const beltItems: GridItem[] = [];
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < 6; col += 1) {
        beltItems.push(
          entry(
            `belt-armor-${row}-${col}`,
            'equip_body_armor_basic',
            col * 2,
            row * 2,
          ),
        );
      }
    }
    const belt: InventoryGrid = { width: 12, height: 4, items: beltItems };
    const backpack = makeBackpack(emptyBackpack(), belt);
    const container = makeContainer(def, backpack, (payload) => {
      toasts.push(payload);
    });
    container.open();
    const before = itemIds(container.loot);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(backpack.swapCalls).toBe(0);
    expect(backpack.publishCalls).toBe(0);
    expect(itemIds(container.loot)).toEqual(before);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
    expect(toasts[0]?.message).toContain('Peso máximo da mochila excedido');
  });

  it('P5.3: desconta o equipamento vestido do teto (mochila vazia pode ficar sem capacidade)', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    const backpack = makeBackpack(emptyBackpack());
    backpack.getMaxCarryLimitKg = () => 14.4;
    backpack.getEquippedWeightKg = () => 14.4;
    const container = makeContainer(def, backpack, (payload) => {
      toasts.push(payload);
    });
    container.open();
    const before = itemIds(container.loot);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(backpack.swapCalls).toBe(0);
    expect(itemIds(container.loot)).toEqual(before);
    expect(toasts[0]?.tone).toBe('warning');
    expect(toasts[0]?.message).toContain(
      'Peso máximo da mochila excedido (14.4 kg)',
    );
  });

  it('falha sem mutação quando swapBackpackGrid recusa a grade', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    const backpack = makeBackpack(emptyBackpack());
    backpack.swapResult = false;
    const container = makeContainer(def, backpack, (payload) => {
      toasts.push(payload);
    });
    container.open();
    const before = itemIds(container.loot);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(backpack.swapCalls).toBe(1);
    expect(backpack.publishCalls).toBe(0);
    expect(itemIds(container.loot)).toEqual(before);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(before.length);
    expect(toasts.at(-1)?.tone).toBe('warning');
    expect(toasts.at(-1)?.message).toContain('recusou');
  });

  it('não responde a cmd:moveContainerItem com o container fechado', () => {
    const def = definition('crate_common_1');
    const backpack = makeBackpack(emptyBackpack());
    const container = makeContainer(def, backpack);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });

    expect(backpack.swapCalls).toBe(0);
    expect(backpack.grid.items).toHaveLength(0);
    expect(container.loot.content).toHaveLength(2);
  });

  it('eventos antigos cmd:takeLoot/cmd:takeAllLoot saíram do GameEventMap', () => {
    // v0.3.2/5C: sem consumidores (Container reescrito no WP2, UI nova emite
    // `cmd:moveContainerItem`). Guarda de compilação: re-adicionar qualquer um
    // dos eventos torna o tipo diferente de `never` e quebra o typecheck.
    type RemovedLootEvents = Extract<
      keyof GameEventMap,
      'cmd:takeLoot' | 'cmd:takeAllLoot'
    >;
    const removed: [RemovedLootEvents] extends [never] ? true : false = true;

    expect(removed).toBe(true);
  });

  it('publica ui:toast warning no barramento por padrão', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    const unsubscribe = gameBus.on('ui:toast', (payload) => {
      toasts.push(payload);
    });
    const backpack = makeBackpack(emptyBackpack());
    backpack.swapResult = false;
    const container = makeContainer(def, backpack);

    try {
      container.open();
      const first = container.loot.content[0];
      if (!first) {
        return;
      }
      gameBus.emit('cmd:moveContainerItem', {
        direction: 'toBackpack',
        instanceId: first.instance.instanceId,
      });

      expect(container.loot.content).toHaveLength(2);
      expect(toasts.some((toast) => toast.tone === 'warning')).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('reset fecha e restaura o conteúdo do container', () => {
    const def = definition('crate_rare_2');
    const backpack = makeBackpack(emptyBackpack());
    const container = makeContainer(def, backpack);
    container.open();
    const before = itemIds(container.loot);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: first.instance.instanceId,
    });
    expect(container.loot.content).toHaveLength(before.length - 1);

    container.reset();

    expect(container.isOpen).toBe(false);
    expect(gameBus.getContainer()).toBeNull();
    expect(itemIds(container.loot)).toEqual(before);
  });
});

describe('Container + InventorySystem real — P5.4/BUG #1 (auto-equip e 1× ammo_12g)', () => {
  const created: Container[] = [];
  const FIXED_NOW = (): Date => new Date('2026-12-16T10:00:00.000Z');

  beforeEach(() => {
    gameBus.publishContainer(null);
  });

  afterEach(() => {
    for (const container of created.splice(0)) {
      container.destroy();
    }
    gameBus.publishContainer(null);
  });

  function realItem(
    instanceId: string,
    defId: ItemInstance['defId'],
    quantity = 1,
  ): ItemInstance {
    return { instanceId, defId, quantity };
  }

  function realSave(options: {
    backpackItems?: GridItem[];
    weapons?: [ItemInstance | null, ItemInstance | null];
    activeIndex?: WeaponSlotIndex;
    equipment?: Partial<SerializedEquipment>;
  } = {}): SaveData {
    const base = createDefaultSave({ now: FIXED_NOW });
    return {
      ...base,
      stash: { width: STASH_GRID.w, height: STASH_GRID.h, items: [] },
      backpack: {
        width: BACKPACK_GRID_POUCH.w,
        height: BACKPACK_GRID_POUCH.h,
        items: options.backpackItems ?? [],
      },
      belt: { width: 3, height: 1, items: [] },
      loadout: {
        weapons: options.weapons ?? [
          realItem('real-pistol', 'weapon_pistol'),
          null,
        ],
        activeIndex: options.activeIndex ?? 0,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: realItem('real-pouch', 'equip_backpack_pouch'),
          ...options.equipment,
        },
      },
    };
  }

  function makeSystem(save: SaveData): {
    system: InventorySystem;
    bus: GameBus;
    toasts: ToastPayload[];
  } {
    const bus = new GameBus();
    const toasts: ToastPayload[] = [];
    bus.on('ui:toast', (payload) => {
      toasts.push(payload);
    });
    const system = new InventorySystem({
      bus,
      initialSave: save,
      now: FIXED_NOW,
    });
    return { system, bus, toasts };
  }

  function makeRealContainer(
    system: InventorySystem,
    items: GridItem[],
    toasts: ToastPayload[],
  ): Container {
    const container = new Container(definition('crate_common_1'), {
      inventory: system,
      onToast: (payload) => toasts.push(payload),
    });
    created.push(container);
    container.loot.replaceContent({ width: 8, height: 4, items });
    return container;
  }

  it('arma grande que não cabe na Pochete auto-equipa no slot livre, sai do container e publica', () => {
    const { system, toasts } = makeSystem(realSave());
    const container = makeRealContainer(
      system,
      [{ instance: realItem('crate-shotgun', 'weapon_shotgun'), x: 0, y: 0 }],
      toasts,
    );
    let publishes = 0;
    const unsubscribe = gameBus.on('container:state', () => {
      publishes += 1;
    });
    try {
      container.open();
      const afterOpen = publishes;

      gameBus.emit('cmd:moveContainerItem', {
        direction: 'toBackpack',
        instanceId: 'crate-shotgun',
      });

      expect(container.loot.content).toEqual([]);
      expect(gameBus.getContainer()?.grid.items).toEqual([]);
      expect(publishes).toBe(afterOpen + 1);
      const slots = system.getWeaponSlots();
      expect(slots[0]?.defId).toBe('weapon_pistol');
      expect(slots[1]?.defId).toBe('weapon_shotgun');
      expect(slots[1]?.quantity).toBe(1);
      expect(system.getActiveWeaponSlot()).toBe(0);
      expect(
        system
          .getBackpack()
          .items.some((entry) => entry.instance.defId === 'weapon_shotgun'),
      ).toBe(false);
      expect(toasts).toEqual([]);
    } finally {
      unsubscribe();
    }
  });

  it('sem slot livre: falha sem mutar container/mochila e publica toast warning', () => {
    const { system, toasts } = makeSystem(
      realSave({
        weapons: [
          realItem('real-pistol', 'weapon_pistol'),
          realItem('real-smg', 'weapon_smg'),
        ],
        activeIndex: 1,
      }),
    );
    const container = makeRealContainer(
      system,
      [{ instance: realItem('crate-shotgun', 'weapon_shotgun'), x: 0, y: 0 }],
      toasts,
    );
    const slotsBefore = system.getWeaponSlots().map((slot) => slot?.instanceId);
    const backpackBefore = system.getBackpack();
    container.open();

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: 'crate-shotgun',
    });

    expect(container.loot.content.map((item) => item.instance.instanceId)).toEqual([
      'crate-shotgun',
    ]);
    expect(gameBus.getContainer()?.grid.items.map((item) => item.instance.instanceId)).toEqual([
      'crate-shotgun',
    ]);
    expect(system.getWeaponSlots().map((slot) => slot?.instanceId)).toEqual(slotsBefore);
    expect(system.getActiveWeaponSlot()).toBe(1);
    expect(system.getBackpack()).toEqual(backpackBefore);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
    expect(toasts[0]?.message).toContain('Sem espaço na mochila');
  });

  it('peso excessivo: falha sem mutar grades/slots e publica toast warning', () => {
    const { system, toasts } = makeSystem(
      realSave({
        // P5.5: armadura 9 + pochete 0,25 + pistola 1,2 + 3×40mm 10,5 = 20,95 kg;
        // + Shotgun 4,4 = 25,35 > teto 21,6 (base 14 + pochete 4 = 18 ×1,2).
        backpackItems: [
          { instance: realItem('bag-ammo40-0', 'ammo_40mm', 10), x: 0, y: 0 },
          { instance: realItem('bag-ammo40-1', 'ammo_40mm', 10), x: 1, y: 0 },
          { instance: realItem('bag-ammo40-2', 'ammo_40mm', 10), x: 2, y: 0 },
        ],
        equipment: {
          armor: realItem('real-heavy-armor', 'equip_body_armor_heavy'),
        },
      }),
    );
    const container = makeRealContainer(
      system,
      [{ instance: realItem('crate-shotgun', 'weapon_shotgun'), x: 0, y: 0 }],
      toasts,
    );
    container.open();

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: 'crate-shotgun',
    });

    expect(container.loot.content.map((item) => item.instance.instanceId)).toEqual([
      'crate-shotgun',
    ]);
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(system.getActiveWeaponSlot()).toBe(0);
    expect(system.getBackpack().items).toHaveLength(3);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
    expect(toasts[0]?.message).toContain('Sem espaço na mochila');
  });

  it('arma que cabe na mochila segue o caminho normal sem auto-equipar', () => {
    const { system, toasts } = makeSystem(realSave());
    const container = makeRealContainer(
      system,
      [{ instance: realItem('crate-pistol', 'weapon_pistol'), x: 0, y: 0 }],
      toasts,
    );
    container.open();

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: 'crate-pistol',
    });

    expect(container.loot.content).toEqual([]);
    expect(
      system
        .getBackpack()
        .items.filter((entry) => entry.instance.defId === 'weapon_pistol'),
    ).toHaveLength(1);
    expect(system.getWeaponSlots()[0]?.defId).toBe('weapon_pistol');
    expect(system.getWeaponSlots()[1]).toBeNull();
    expect(toasts).toEqual([]);
  });

  it('1× ammo_12g de container entra na Pochete 3×3 e sai do container', () => {
    const { system, toasts } = makeSystem(realSave());
    const container = makeRealContainer(
      system,
      [{ instance: realItem('crate-ammo12', 'ammo_12g'), x: 0, y: 0 }],
      toasts,
    );
    container.open();

    gameBus.emit('cmd:moveContainerItem', {
      direction: 'toBackpack',
      instanceId: 'crate-ammo12',
    });

    expect(container.loot.content).toEqual([]);
    expect(gameBus.getContainer()?.grid.items).toEqual([]);
    const ammo = system
      .getBackpack()
      .items.filter((entry) => entry.instance.defId === 'ammo_12g');
    expect(ammo).toHaveLength(1);
    expect(ammo[0]?.instance.quantity).toBe(1);
    expect(toasts).toEqual([]);
  });
});

describe('loot de inimigo', () => {
  it('é determinístico pela seed e usa a tabela do arquétipo', () => {
    expect(rollEnemyLoot('scavenger', 77)).toEqual(rollEnemyLoot('scavenger', 77));
    expect(rollEnemyLoot('scavenger', 77)).not.toEqual(rollEnemyLoot('scavenger', 78));
    expect(rollEnemyLoot('scavenger', 77)).toHaveLength(1);
    expect(rollEnemyLoot('corporate', 77)).toHaveLength(2);
  });

  it('devolve lista vazia para arquétipo desconhecido', () => {
    expect(rollEnemyLoot('desconhecido', 77)).toEqual([]);
  });
});
