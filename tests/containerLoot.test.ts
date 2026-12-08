import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CONTAINER_DEFINITIONS,
  CONTAINER_GRID,
  CONTAINER_SIZE,
  Container,
  ContainerLoot,
  createContainerContent,
  type ContainerDefinition,
} from '../src/game/entities/Container';
import { rollEnemyLoot } from '../src/game/systems/LootSystem';
import type { ToastPayload } from '../src/shared/events';
import { gameBus } from '../src/shared/gameBus';
import type { EquipSlot, ItemInstance } from '../src/shared/items';
import { ITEM_DEFS } from '../src/shared/items';
import type { InventoryPort } from '../src/shared/ports';

interface MockInventory extends InventoryPort {
  readonly calls: Array<{ readonly defId: string; readonly quantity: number }>;
}

function makeInventory(
  accept: (defId: string, quantity: number) => boolean,
): MockInventory {
  const calls: Array<{ defId: string; quantity: number }> = [];

  return {
    calls,
    countAmmo: () => 0,
    consumeAmmo: () => false,
    addLoot: (defId, quantity) => {
      calls.push({ defId, quantity });
      return accept(defId, quantity);
    },
    getEquippedWeapon: (): ItemInstance | null => null,
    getWeaponSlots: () => [null, null] as const,
    getActiveWeaponSlot: () => 0 as const,
    getAttachedMods: (): Readonly<Record<EquipSlot, ItemInstance | null>> => ({
      muzzle: null,
      optic: null,
      underbarrel: null,
      magazine: null,
    }),
  };
}

function definition(id: string): ContainerDefinition {
  const found = CONTAINER_DEFINITIONS.find((entry) => entry.id === id);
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

  it('cria instâncias com ids estáveis por container', () => {
    const content = createContainerContent(definition('crate_common_1'));
    expect(content.items.map((item) => item.instance.instanceId)).toEqual([
      'crate_common_1-01',
      'crate_common_1-02',
    ]);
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
  it('só entrega loot quando o container está aberto', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    const inventory = makeInventory(() => true);
    const first = loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    expect(loot.take(first.instance.instanceId, inventory).status).toBe('closed');
    expect(inventory.calls).toHaveLength(0);

    expect(loot.open()).toBe(true);
    expect(loot.isOpen).toBe(true);

    const result = loot.take(first.instance.instanceId, inventory);
    expect(result.status).toBe('ok');
    expect(result.item?.instanceId).toBe(first.instance.instanceId);
    expect(inventory.calls).toHaveLength(1);
    expect(loot.content.some((item) => item.instance.instanceId === first.instance.instanceId)).toBe(false);

    expect(loot.close()).toBe(true);
    expect(loot.isOpen).toBe(false);
  });

  it('informa item ausente sem chamar o inventário', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    const inventory = makeInventory(() => true);
    loot.open();

    expect(loot.take('nao-existe', inventory)).toEqual({
      status: 'missing',
      item: null,
    });
    expect(inventory.calls).toHaveLength(0);
  });

  it('mantém o item e emite warning quando a mochila está cheia', () => {
    const toasts: ToastPayload[] = [];
    const loot = new ContainerLoot(definition('crate_common_1'), {
      onToast: (payload) => {
        toasts.push(payload);
      },
    });
    const inventory = makeInventory(() => false);
    loot.open();
    const first = loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    const result = loot.take(first.instance.instanceId, inventory);

    expect(result.status).toBe('full');
    expect(result.item?.instanceId).toBe(first.instance.instanceId);
    expect(loot.content).toHaveLength(2);
    expect(loot.content[0]?.instance.instanceId).toBe(first.instance.instanceId);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
  });

  it('pegar tudo com mochila cheia mantém todos os itens e avisa', () => {
    const toasts: ToastPayload[] = [];
    const loot = new ContainerLoot(definition('crate_common_1'), {
      onToast: (payload) => {
        toasts.push(payload);
      },
    });
    loot.open();
    const before = itemIds(loot);

    const result = loot.takeAll(makeInventory(() => false));

    expect(result).toEqual({
      status: 'ok',
      taken: 0,
      failed: before.length,
      remaining: before.length,
    });
    expect(itemIds(loot)).toEqual(before);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.tone).toBe('warning');
  });

  it('pegar tudo move só o que couber e mantém o restante', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    loot.open();
    const before = itemIds(loot);
    let calls = 0;
    const inventory = makeInventory(() => {
      calls += 1;
      return calls === 1;
    });

    const result = loot.takeAll(inventory);

    expect(result.taken).toBe(1);
    expect(result.failed).toBe(before.length - 1);
    expect(result.remaining).toBe(before.length - 1);
    expect(itemIds(loot)).toEqual(before.slice(1));
  });

  it('pegar tudo com sucesso esvazia o container', () => {
    const loot = new ContainerLoot(definition('crate_rare_1'));
    const inventory = makeInventory(() => true);
    loot.open();
    const before = itemIds(loot);
    const beforeDefIds = loot.content.map((item) => item.instance.defId);

    const result = loot.takeAll(inventory);

    expect(result).toEqual({
      status: 'ok',
      taken: before.length,
      failed: 0,
      remaining: 0,
    });
    expect(loot.content).toHaveLength(0);
    expect(inventory.calls.map((call) => call.defId).sort()).toEqual(
      [...beforeDefIds].sort(),
    );
    expect(loot.isOpen).toBe(true);
  });

  it('reset restaura o conteúdo determinístico e fecha', () => {
    const loot = new ContainerLoot(definition('crate_common_1'));
    const inventory = makeInventory(() => true);
    loot.open();
    const before = itemIds(loot);

    loot.takeAll(inventory);
    expect(loot.content).toHaveLength(0);

    loot.reset();

    expect(loot.isOpen).toBe(false);
    expect(itemIds(loot)).toEqual(before);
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
    inventory: InventoryPort,
    onToast?: (payload: ToastPayload) => void,
  ): Container {
    const container = new Container(def, { inventory, onToast });
    created.push(container);
    return container;
  }

  it('abre, publica container:state e fecha por cmd:closeContainer', () => {
    const def = definition('crate_common_1');
    const container = makeContainer(def, makeInventory(() => true));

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

  it('trata cmd:takeLoot do container aberto', () => {
    const def = definition('crate_common_1');
    const inventory = makeInventory(() => true);
    const container = makeContainer(def, inventory);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    container.open();
    gameBus.emit('cmd:takeLoot', {
      containerId: def.id,
      instanceId: first.instance.instanceId,
    });

    expect(inventory.calls).toHaveLength(1);
    expect(inventory.calls[0]?.defId).toBe(first.instance.defId);
    expect(container.loot.content).toHaveLength(1);
    expect(gameBus.getContainer()?.grid.items).toHaveLength(1);
  });

  it('ignora comandos de outro container ou com o container fechado', () => {
    const def = definition('crate_common_1');
    const inventory = makeInventory(() => true);
    const container = makeContainer(def, inventory);
    const first = container.loot.content[0];

    expect(first).toBeDefined();
    if (!first) {
      return;
    }

    gameBus.emit('cmd:takeLoot', {
      containerId: def.id,
      instanceId: first.instance.instanceId,
    });
    expect(inventory.calls).toHaveLength(0);

    container.open();
    gameBus.emit('cmd:takeLoot', {
      containerId: 'crate_common_2',
      instanceId: first.instance.instanceId,
    });
    expect(inventory.calls).toHaveLength(0);
    expect(container.loot.content).toHaveLength(2);
  });

  it('trata cmd:takeAllLoot e mantém os itens sem espaço', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    const container = makeContainer(
      def,
      makeInventory(() => false),
      (payload) => {
        toasts.push(payload);
      },
    );
    container.open();
    const before = itemIds(container.loot);

    gameBus.emit('cmd:takeAllLoot', { containerId: def.id });

    expect(itemIds(container.loot)).toEqual(before);
    expect(toasts.some((toast) => toast.tone === 'warning')).toBe(true);
  });

  it('publica ui:toast warning no barramento por padrão', () => {
    const def = definition('crate_common_1');
    const toasts: ToastPayload[] = [];
    const unsubscribe = gameBus.on('ui:toast', (payload) => {
      toasts.push(payload);
    });
    const container = makeContainer(def, makeInventory(() => false));

    try {
      container.open();
      gameBus.emit('cmd:takeAllLoot', { containerId: def.id });

      expect(container.loot.content).toHaveLength(2);
      expect(toasts.some((toast) => toast.tone === 'warning')).toBe(true);
    } finally {
      unsubscribe();
    }
  });

  it('reset fecha e restaura o conteúdo do container', () => {
    const def = definition('crate_rare_2');
    const container = makeContainer(def, makeInventory(() => true));
    container.open();
    const before = itemIds(container.loot);

    gameBus.emit('cmd:takeAllLoot', { containerId: def.id });
    expect(container.loot.content).toHaveLength(0);

    container.reset();

    expect(container.isOpen).toBe(false);
    expect(gameBus.getContainer()).toBeNull();
    expect(itemIds(container.loot)).toEqual(before);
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
