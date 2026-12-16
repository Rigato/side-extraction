import type { ReactNode } from 'react';
import { useState } from 'react';
import { STARTING_CREDITS } from '../../src/shared/economy';
import type {
  GridItem,
  InventoryGrid,
  ItemInstance,
} from '../../src/shared/items';
import { createDefaultSave, type SaveData } from '../../src/shared/persistence';
import type { InventoryUiState } from '../../src/shared/state';

/** Data/hora fixa para os saves de teste (não depende do relógio real). */
export function fixedNow(): Date {
  return new Date('2026-12-09T12:00:00.000Z');
}

export function makeItem(
  instanceId: string,
  defId: string,
  quantity = 1,
): ItemInstance {
  return { instanceId, defId, quantity };
}

export function makeGrid(
  width: number,
  height: number,
  items: GridItem[] = [],
): InventoryGrid {
  return { width, height, items };
}

export function makeSave(overrides: Partial<SaveData> = {}): SaveData {
  return { ...createDefaultSave({ now: fixedNow }), ...overrides };
}

/**
 * Snapshot de inventário com stash, mochila com conteúdo, cinto 3×1 e
 * equipamento vestível — base para os testes de componente do TAB/abrigo.
 */
export function makeInventoryState(
  overrides: Partial<InventoryUiState> = {},
): InventoryUiState {
  return {
    revision: 7,
    stash: makeGrid(12, 8, [
      { instance: makeItem('ui-stash-armor', 'equip_body_armor_basic'), x: 0, y: 0 },
      { instance: makeItem('ui-stash-bag', 'equip_backpack_basic'), x: 3, y: 0 },
      { instance: makeItem('ui-stash-ammo', 'ammo_9mm', 45), x: 6, y: 0 },
    ]),
    backpack: makeGrid(8, 6, [
      { instance: makeItem('ui-medkit', 'item_medkit'), x: 0, y: 0 },
      { instance: makeItem('ui-scrap', 'loot_scrap'), x: 2, y: 0 },
    ]),
    belt: {
      slots: 3,
      grid: makeGrid(3, 1, [
        { instance: makeItem('ui-belt-ammo', 'ammo_9mm', 12), x: 1, y: 0 },
      ]),
    },
    loadout: {
      weapon: makeItem('ui-weapon', 'weapon_smg'),
      weapons: [makeItem('ui-weapon', 'weapon_smg'), null],
      activeIndex: 0,
      equipment: {
        armor: null,
        helmet: null,
        belt: makeItem('ui-equipped-belt', 'equip_belt_basic'),
        backpack: makeItem('ui-equipped-backpack', 'equip_backpack_basic'),
      },
    },
    stashAvailable: true,
    credits: STARTING_CREDITS,
    // P5.3: o campo é aditivo e `undefined/false` significa BLOQUEADO na UI.
    // Os fluxos legados de cofre dos fixtures presumem o Mini-Drone fabricado;
    // testes de bloqueio devem passar `petUnlocked: false` explicitamente.
    petUnlocked: true,
    weight: { kg: 3.4, maxKg: 48, ratio: 3.4 / 48, band: 'light' },
    ...overrides,
  };
}

/**
 * Monta um gatilho fora do overlay e só renderiza o conteúdo quando aberto.
 * Assim o teste pode verificar entrada, ciclo e devolução do foco como numa
 * abertura/fechamento real do `uiMode`.
 */
export function OverlayHarness({
  render,
  triggerLabel = 'Abrir overlay',
}: {
  render: (close: () => void) => ReactNode;
  triggerLabel?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {triggerLabel}
      </button>
      {open ? render(() => setOpen(false)) : null}
    </>
  );
}
