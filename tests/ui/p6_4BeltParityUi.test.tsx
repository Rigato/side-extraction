/**
 * P6.4 — Paridade do cinto na UI:
 * ItemDetails (USAR/PLANTAR/EQUIPAR/DESMONTAR/REPARAR), InventoryWorkspace,
 * InventoryOverlay/ContainerOverlay, TraderPanel, CraftingPanel,
 * InfirmaryPanel e ExpansionPanel.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { InventorySystem } from '../../src/game/systems/InventorySystem';
import type { GameEventMap } from '../../src/shared/events';
import { gameBus } from '../../src/shared/gameBus';
import { ITEM_DEFS } from '../../src/shared/items';
import type { GridItem, ItemInstance } from '../../src/shared/items';
import type { InventoryUiState } from '../../src/shared/state';
import { BaseOverlay } from '../../src/ui/base/BaseOverlay';
import { CraftingPanel } from '../../src/ui/base/CraftingPanel';
import { ExpansionPanel } from '../../src/ui/base/ExpansionPanel';
import { InfirmaryPanel } from '../../src/ui/base/InfirmaryPanel';
import { TraderPanel } from '../../src/ui/base/TraderPanel';
import { ContainerOverlay } from '../../src/ui/container/ContainerOverlay';
import { InventoryOverlay } from '../../src/ui/inventory/InventoryOverlay';
import { InventoryWorkspace } from '../../src/ui/inventory/InventoryWorkspace';
import { ItemDetails, type RepairActionView } from '../../src/ui/inventory/ItemDetails';
import {
  fixedNow,
  makeGrid,
  makeInventoryState,
  makeItem,
  makeSave,
} from './helpers';

function cardIn(gridLabel: RegExp, namePattern: RegExp): HTMLElement {
  return within(screen.getByRole('group', { name: gridLabel })).getByRole(
    'button',
    { name: namePattern },
  );
}

function damaged(
  instanceId: string,
  defId: string,
  durability: number,
): ItemInstance {
  return { ...makeItem(instanceId, defId), durability };
}

function stateWithBelt(
  items: GridItem[],
  overrides: Partial<InventoryUiState> = {},
): InventoryUiState {
  const base = makeInventoryState();
  return makeInventoryState({
    stash: makeGrid(12, 8, []),
    backpack: makeGrid(6, 5, []),
    belt: { slots: 3, grid: makeGrid(3, 1, items) },
    loadout: {
      ...base.loadout,
      equipment: {
        armor: null,
        helmet: null,
        belt: makeItem('ui-belt-eq', 'equip_belt_basic'),
        backpack: makeItem('ui-bag-eq', 'equip_backpack_basic'),
      },
    },
    weight: { kg: 2, maxKg: 48, ratio: 2 / 48, band: 'light' },
    ...overrides,
  });
}

describe('P6.4 — ItemDetails com container belt', () => {
  it('habilita USAR (medkit) e PLANTAR (carga) diretamente do cinto', async () => {
    const user = userEvent.setup();
    const onUse = vi.fn();
    const { rerender } = render(
      <ItemDetails
        item={{ instance: makeItem('d-belt-med', 'item_medkit'), x: 0, y: 0 }}
        def={ITEM_DEFS.item_medkit}
        container="belt"
        onUse={onUse}
      />,
    );
    expect(screen.getByRole('region', { name: 'Item e detalhes' }).textContent).toContain(
      'EM CINTO',
    );
    await user.click(screen.getByRole('button', { name: 'USAR' }));
    expect(onUse).toHaveBeenCalledTimes(1);

    rerender(
      <ItemDetails
        item={{
          instance: makeItem('d-belt-breach', 'item_breach_charge'),
          x: 0,
          y: 0,
        }}
        def={ITEM_DEFS.item_breach_charge}
        container="belt"
        onUse={onUse}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'PLANTAR' }));
    expect(onUse).toHaveBeenCalledTimes(2);
  });

  it('habilita EQUIPAR mochila/cinto a partir do cinto', async () => {
    const user = userEvent.setup();
    const onEquipEquipment = vi.fn();
    const { rerender } = render(
      <ItemDetails
        item={{
          instance: makeItem('d-belt-belt', 'equip_belt_t2'),
          x: 0,
          y: 0,
        }}
        def={ITEM_DEFS.equip_belt_t2}
        container="belt"
        onEquipEquipment={onEquipEquipment}
      />,
    );
    await user.click(
      screen.getByRole('button', { name: /^Equipar CINTO$/i }),
    );
    expect(onEquipEquipment).toHaveBeenCalledWith('belt');

    rerender(
      <ItemDetails
        item={{
          instance: makeItem('d-belt-bag', 'equip_backpack_basic'),
          x: 0,
          y: 0,
        }}
        def={ITEM_DEFS.equip_backpack_basic}
        container="belt"
        onEquipEquipment={onEquipEquipment}
      />,
    );
    await user.click(
      screen.getByRole('button', { name: /^Equipar MOCHILA$/i }),
    );
    expect(onEquipEquipment).toHaveBeenCalledWith('backpack');
  });

  it('habilita DESMONTAR e emite source belt', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    const unsubscribe = gameBus.on('cmd:disassembleItem', (payload) =>
      commands.push(payload),
    );
    try {
      render(
        <ItemDetails
          item={{
            instance: makeItem('d-belt-mod', 'mod_compensator'),
            x: 0,
            y: 0,
          }}
          def={ITEM_DEFS.mod_compensator}
          container="belt"
          disassemble
          disassembleMode="base"
          disassembleSource="belt"
          disassemblyLabel="2× Sucata"
        />,
      );
      expect(screen.getByText('2× Sucata')).toBeTruthy();
      await user.click(
        screen.getByRole('button', { name: 'Desmontar Compensador na base' }),
      );
      await user.click(
        screen.getByRole('button', {
          name: 'Confirmar desmontagem de Compensador',
        }),
      );
      expect(commands).toEqual([
        { instanceId: 'd-belt-mod', source: 'belt' },
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('habilita REPARAR com custos e texto Stash+Mochila+Cinto', async () => {
    const user = userEvent.setup();
    const payments: Array<'credits' | 'scrap'> = [];
    const repair: RepairActionView = {
      full: false,
      current: 1,
      max: 3,
      creditsCost: 126,
      scrapCost: 4,
      creditsAvailable: 500,
      scrapAvailable: 4,
      canRepairCredits: true,
      canRepairScrap: true,
    };
    render(
      <ItemDetails
        item={{
          instance: damaged('d-belt-tool', 'item_multitool', 1),
          x: 0,
          y: 0,
        }}
        def={ITEM_DEFS.item_multitool}
        container="belt"
        repair={repair}
        onRepair={(payment) => payments.push(payment)}
      />,
    );

    expect(screen.getByText(/SUCATA 4× NA STASH\+MOCHILA\+CINTO/)).toBeTruthy();
    const credits = screen.getByRole('button', {
      name: 'Reparar Multitool Tática com créditos (126 CR)',
    }) as HTMLButtonElement;
    const scrap = screen.getByRole('button', {
      name: 'Reparar Multitool Tática com sucata (4× Sucata)',
    }) as HTMLButtonElement;
    expect(credits.disabled).toBe(false);
    expect(scrap.disabled).toBe(false);
    await user.click(credits);
    await user.click(scrap);
    expect(payments).toEqual(['credits', 'scrap']);
  });
});

describe('P6.4 — InventoryWorkspace com cinto em reparo/seleção/desmontagem', () => {
  it('seleciona item do cinto e mostra REPARAR usando sucata do cinto', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:repairItem'][] = [];
    const unsubscribe = gameBus.on('cmd:repairItem', (payload) =>
      commands.push(payload),
    );
    try {
      const state = stateWithBelt(
        [
          {
            instance: damaged('ui-belt-tool', 'item_multitool', 1),
            x: 0,
            y: 0,
          },
          { instance: makeItem('ui-belt-scrap-a', 'loot_scrap', 3), x: 1, y: 0 },
          { instance: makeItem('ui-belt-scrap-b', 'loot_scrap', 1), x: 2, y: 0 },
        ],
        { credits: 500 },
      );
      render(
        <InventoryWorkspace
          state={state}
          cellSize={30}
          allowRepair
          allowDisassemble
          disassemblyMode="base"
        />,
      );

      await user.click(cardIn(/^CINTO,/, /^Multitool Tática, CONS/));
      const details = screen.getByRole('region', { name: 'Item e detalhes' });
      expect(details.textContent).toContain('Multitool Tática');
      expect(details.textContent).toContain('EM CINTO');
      expect(details.textContent).toContain(
        'SUCATA 4× NA STASH+MOCHILA+CINTO',
      );

      const credits = screen.getByRole('button', {
        name: /Reparar Multitool Tática com créditos/,
      }) as HTMLButtonElement;
      const scrap = screen.getByRole('button', {
        name: /Reparar Multitool Tática com sucata/,
      }) as HTMLButtonElement;
      expect(credits.disabled).toBe(false);
      expect(scrap.disabled).toBe(false);

      await user.click(credits);
      await user.click(scrap);
      expect(commands).toEqual([
        { instanceId: 'ui-belt-tool', payment: 'credits' },
        { instanceId: 'ui-belt-tool', payment: 'scrap' },
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('desmonta item do cinto com source belt em 2 cliques', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:disassembleItem'][] = [];
    const unsubscribe = gameBus.on('cmd:disassembleItem', (payload) =>
      commands.push(payload),
    );
    try {
      render(
        <InventoryWorkspace
          state={stateWithBelt([
            { instance: makeItem('ui-belt-mod', 'mod_compensator'), x: 0, y: 0 },
          ])}
          cellSize={30}
          allowDisassemble
          disassemblyMode="base"
        />,
      );

      await user.click(cardIn(/^CINTO,/, /^Compensador, MOD/));
      expect(screen.getByText(/2× Sucata/)).toBeTruthy();
      await user.click(
        screen.getByRole('button', { name: 'Desmontar Compensador na base' }),
      );
      await user.click(
        screen.getByRole('button', {
          name: 'Confirmar desmontagem de Compensador',
        }),
      );
      expect(commands).toEqual([
        { instanceId: 'ui-belt-mod', source: 'belt' },
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('InventoryOverlay herda USAR do cinto e consome pelo backend real', async () => {
    const user = userEvent.setup();
    const base = makeSave();
    const system = new InventorySystem({
      bus: gameBus,
      initialSave: {
        ...base,
        belt: makeGrid(3, 1, [
          { instance: makeItem('ov-belt-med', 'item_medkit'), x: 0, y: 0 },
        ]),
        loadout: {
          ...base.loadout,
          equipment: {
            armor: null,
            helmet: null,
            belt: makeItem('ov-belt-eq', 'equip_belt_basic'),
            backpack: makeItem('ov-bag-eq', 'equip_backpack_basic'),
          },
        },
      },
      saveSink: null,
      now: fixedNow,
    });
    render(<InventoryOverlay />);

    await user.click(cardIn(/^CINTO,/, /^Medkit, CONS/));
    expect(
      screen.getByRole('region', { name: 'Item e detalhes' }).textContent,
    ).toContain('EM CINTO');
    await user.click(screen.getByRole('button', { name: 'USAR' }));

    expect(system.getBeltGrid()?.items).toEqual([]);
    system.dispose();
  });

  it('ContainerOverlay herda PLANTAR do cinto', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:useItem'][] = [];
    const unsubscribe = gameBus.on('cmd:useItem', (payload) =>
      commands.push(payload),
    );
    try {
      const inventory = stateWithBelt([
        {
          instance: makeItem('box-belt-breach', 'item_breach_charge'),
          x: 0,
          y: 0,
        },
      ]);
      render(
        <ContainerOverlay
          state={{
            id: 'crate-p64',
            title: 'Caixa P6.4',
            grid: makeGrid(8, 4, []),
          }}
          inventory={inventory}
          cellSize={30}
        />,
      );

      await user.click(cardIn(/^CINTO,/, /^Carga de Demolição, EXPL/));
      await user.click(screen.getByRole('button', { name: 'PLANTAR' }));
      expect(commands).toEqual([{ instanceId: 'box-belt-breach' }]);
    } finally {
      unsubscribe();
    }
  });
});

describe('P6.4 — TraderPanel lista e vende itens do cinto', () => {
  it('lista loot do cinto como CINTO, vende pelo botão e VENDER TODO LOOT inclui o cinto', async () => {
    const user = userEvent.setup();
    const sell: GameEventMap['cmd:sellItem'][] = [];
    const sellAll: GameEventMap['cmd:sellAllLoot'][] = [];
    const unsub1 = gameBus.on('cmd:sellItem', (payload) => sell.push(payload));
    const unsub2 = gameBus.on('cmd:sellAllLoot', (payload) =>
      sellAll.push(payload),
    );
    try {
      const belt = makeGrid(3, 1, [
        { instance: makeItem('belt-scrap', 'loot_scrap'), x: 0, y: 0 },
        { instance: makeItem('belt-key', 'item_keycard'), x: 1, y: 0 },
      ]);
      render(
        <TraderPanel
          credits={500}
          stash={makeGrid(12, 8)}
          backpack={makeGrid(6, 5)}
          belt={belt}
        />,
      );

      expect(screen.getByText('10 CR · CINTO')).toBeTruthy();
      expect(screen.getByText(/CARTÃO-CHAVE PRESERVADO/)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: /Vender Sucata/ }));
      expect(sell).toEqual([{ instanceId: 'belt-scrap', from: 'belt' }]);

      const sellAllButton = screen.getByRole('button', {
        name: 'VENDER TODO LOOT',
      }) as HTMLButtonElement;
      expect(sellAllButton.title).toContain('1× loot');
      await user.click(sellAllButton);
      expect(sellAll).toEqual([{ from: 'all' }]);
    } finally {
      unsub1();
      unsub2();
    }
  });

  it('BaseOverlay repassa o cinto ao TraderPanel', () => {
    const state = stateWithBelt([
      { instance: makeItem('base-belt-loot', 'loot_scrap'), x: 0, y: 0 },
    ]);
    render(<BaseOverlay state={state} initialPanel="trader" />);
    expect(screen.getByText('10 CR · CINTO')).toBeTruthy();
  });
});

describe('P6.4 — painéis da Base contam materiais do cinto', () => {
  it('CraftingPanel habilita receita usando somente material do cinto', async () => {
    const user = userEvent.setup();
    const commands: GameEventMap['cmd:craftItem'][] = [];
    const unsubscribe = gameBus.on('cmd:craftItem', (payload) =>
      commands.push(payload),
    );
    try {
      const state = stateWithBelt([
        { instance: makeItem('craft-belt-scrap', 'loot_scrap', 2), x: 0, y: 0 },
      ]);
      render(<CraftingPanel state={state} />);

      expect(document.body.textContent).toContain(
        'RECURSOS: STASH + MOCHILA + CINTO',
      );
      const craft = screen.getByRole('button', {
        name: 'Fabricar Munição 9mm ×30',
      }) as HTMLButtonElement;
      expect(craft.disabled).toBe(false);
      expect(document.body.textContent).not.toContain('FALTAM');
      await user.click(craft);
      expect(commands).toEqual([{ recipeId: 'craft_ammo_9mm' }]);
    } finally {
      unsubscribe();
    }
  });

  it('InfirmaryPanel mostra suprimentos médicos do cinto', () => {
    render(
      <InfirmaryPanel
        state={stateWithBelt([
          { instance: makeItem('med-belt', 'loot_medsupplies', 2), x: 0, y: 0 },
        ])}
      />,
    );
    expect(document.body.textContent).toContain('ARMÁRIO MÉDICO: 2× suprimentos');
  });

  it('ExpansionPanel habilita Ala 2 e upgrade do drone com materiais do cinto', async () => {
    const user = userEvent.setup();
    const commands: Array<
      | { type: 'wing'; payload: GameEventMap['cmd:unlockBaseWing'] }
      | { type: 'drone'; payload: GameEventMap['cmd:upgradeDroneSafe'] }
    > = [];
    const unsubWing = gameBus.on('cmd:unlockBaseWing', (payload) =>
      commands.push({ type: 'wing', payload }),
    );
    const unsubDrone = gameBus.on('cmd:upgradeDroneSafe', (payload) =>
      commands.push({ type: 'drone', payload }),
    );
    try {
      const wingState = makeInventoryState({
        credits: 1500,
        stash: makeGrid(12, 8, []),
        backpack: makeGrid(6, 5, []),
        baseWings: { unlocked: [1] },
        belt: {
          slots: 5,
          grid: makeGrid(5, 1, [
            { instance: makeItem('w-scrap-1', 'loot_scrap', 3), x: 0, y: 0 },
            { instance: makeItem('w-scrap-2', 'loot_scrap', 3), x: 1, y: 0 },
            { instance: makeItem('w-scrap-3', 'loot_scrap', 3), x: 2, y: 0 },
            { instance: makeItem('w-scrap-4', 'loot_scrap', 1), x: 3, y: 0 },
            { instance: makeItem('w-elec', 'loot_electronics', 3), x: 4, y: 0 },
          ]),
        },
        weight: { kg: 5, maxKg: 48, ratio: 5 / 48, band: 'light' },
      });
      const wingView = render(<ExpansionPanel state={wingState} />);
      const wing2 = screen.getByRole('button', {
        name: /Desbloquear ALA 2/,
      }) as HTMLButtonElement;
      expect(wing2.disabled).toBe(false);
      await user.click(wing2);
      expect(commands).toContainEqual({ type: 'wing', payload: { wing: 2 } });
      wingView.unmount();

      commands.length = 0;
      const droneState = makeInventoryState({
        credits: 1000,
        stash: makeGrid(12, 8, []),
        backpack: makeGrid(6, 5, []),
        baseWings: { unlocked: [1, 2, 3] },
        petUnlocked: true,
        safeGrid: makeGrid(2, 2, []),
        belt: {
          slots: 3,
          grid: makeGrid(3, 1, [
            {
              instance: makeItem('d-elec', 'loot_electronics', 4),
              x: 0,
              y: 0,
            },
          ]),
        },
        weight: { kg: 1, maxKg: 48, ratio: 1 / 48, band: 'light' },
      });
      render(<ExpansionPanel state={droneState} />);
      const drone = screen.getByRole('button', {
        name: 'Expandir cofre do drone para 3×2',
      }) as HTMLButtonElement;
      expect(drone.disabled).toBe(false);
      await user.click(drone);
      expect(commands).toContainEqual({ type: 'drone', payload: undefined });
    } finally {
      unsubWing();
      unsubDrone();
    }
  });
});
