/**
 * Fixtures determinísticas da v0.3.2 (Onda 0).
 *
 * Cobrem os contratos novos de equipamento vestível (`items.ts`, `state.ts`,
 * `persistence.ts`) e as grades usadas por `containerMath` (WP2). Nenhuma
 * fixture depende de `src/game/**` ou de React.
 */
import { createDefaultBaseWings } from '../../src/shared/baseExpansion';
import { createDefaultBiomeProgress } from '../../src/shared/biomes';
import { STARTING_CREDITS } from '../../src/shared/economy';
import { createDefaultProgression } from '../../src/shared/skills';
import type {
  EquipmentSlotId,
  GridItem,
  InventoryGrid,
  ItemInstance,
} from '../../src/shared/items';
import type { SaveV4, SerializedGrid } from '../../src/shared/persistence';
import type { BeltUiState, EquipmentState, LoadoutState } from '../../src/shared/state';

/* -------------------------------------------------------------------------- */
/* Instâncias dos itens novos                                                 */
/* -------------------------------------------------------------------------- */

export const ARMOR_INSTANCE: ItemInstance = {
  instanceId: 'fixture-equip-armor',
  defId: 'equip_body_armor_basic',
  quantity: 1,
};

export const BELT_INSTANCE: ItemInstance = {
  instanceId: 'fixture-equip-belt',
  defId: 'equip_belt_basic',
  quantity: 1,
};

export const BACKPACK_INSTANCE: ItemInstance = {
  instanceId: 'fixture-equip-backpack',
  defId: 'equip_backpack_basic',
  quantity: 1,
};

/** Os três itens novos na mochila (para modelos de drag/preview da UI). */
export const EQUIPMENT_ITEMS: readonly ItemInstance[] = [
  ARMOR_INSTANCE,
  BELT_INSTANCE,
  BACKPACK_INSTANCE,
];

/* -------------------------------------------------------------------------- */
/* Loadout / UI                                                               */
/* -------------------------------------------------------------------------- */

/** Equipamento completo: armadura, cinto e mochila equipados. */
export const EQUIPMENT_STATE_FULL: EquipmentState = {
  armor: ARMOR_INSTANCE,
  helmet: null,
  belt: BELT_INSTANCE,
  backpack: BACKPACK_INSTANCE,
};

export const LOADOUT_STATE_EQUIPPED: LoadoutState = {
  weapon: { instanceId: 'fixture-loadout-smg', defId: 'weapon_smg', quantity: 1 },
  weapons: [
    { instanceId: 'fixture-loadout-smg', defId: 'weapon_smg', quantity: 1 },
    null,
  ],
  activeIndex: 0,
  equipment: EQUIPMENT_STATE_FULL,
};

/** Cinto básico equipado com 3 slots 1×1, dois ocupados. */
export const BELT_UI_STATE: BeltUiState = {
  grid: {
    width: 3,
    height: 1,
    items: [
      {
        instance: { instanceId: 'fixture-belt-scrap', defId: 'loot_scrap', quantity: 1 },
        x: 0,
        y: 0,
      },
      {
        instance: { instanceId: 'fixture-belt-supplies', defId: 'loot_medsupplies', quantity: 1 },
        x: 2,
        y: 0,
      },
    ],
  },
  slots: 3,
};

/* -------------------------------------------------------------------------- */
/* Save v4                                                                    */
/* -------------------------------------------------------------------------- */

const STASH_V4: SerializedGrid = {
  width: 12,
  height: 8,
  items: [
    {
      instance: { instanceId: 'fixture-v4-stash-scrap', defId: 'loot_scrap', quantity: 1 },
      x: 0,
      y: 0,
    },
    {
      instance: {
        instanceId: 'fixture-v4-stash-armor',
        defId: 'equip_body_armor_basic',
        quantity: 1,
      },
      x: 2,
      y: 0,
    },
    {
      instance: {
        instanceId: 'fixture-v4-stash-belt',
        defId: 'equip_belt_basic',
        quantity: 1,
      },
      x: 5,
      y: 0,
    },
    {
      instance: { instanceId: 'fixture-v4-stash-ammo', defId: 'ammo_9mm', quantity: 45 },
      x: 7,
      y: 0,
    },
  ],
};

const BACKPACK_V4: SerializedGrid = {
  width: 8,
  height: 6,
  items: [
    {
      instance: { instanceId: 'fixture-v4-bag-medkit', defId: 'item_medkit', quantity: 1 },
      x: 0,
      y: 0,
    },
    {
      instance: { instanceId: 'fixture-v4-bag-ammo', defId: 'ammo_9mm', quantity: 30 },
      x: 1,
      y: 0,
    },
  ],
};

/**
 * Grade do cinto no save v4: 3×1 com dois itens 1×1 (um slot livre), para
 * exercitar round-trip, peso e validação da regra 1×1.
 */
const BELT_V4: SerializedGrid = {
  width: 3,
  height: 1,
  items: [
    {
      instance: { instanceId: 'fixture-v4-belt-scrap', defId: 'loot_scrap', quantity: 1 },
      x: 0,
      y: 0,
    },
    {
      instance: { instanceId: 'fixture-v4-belt-ammo', defId: 'ammo_9mm', quantity: 12 },
      x: 1,
      y: 0,
    },
  ],
};

/** Save v4 válido e determinístico: stash, mochila, cinto, armas e equipamento. */
export const SAVE_V4_FIXTURE: SaveV4 = {
  version: 4,
  savedAt: '2026-12-09T12:00:00.000Z',
  stash: STASH_V4,
  backpack: BACKPACK_V4,
  belt: BELT_V4,
  safeGrid: { width: 2, height: 2, items: [] },
  loadout: {
    weapons: [
      { instanceId: 'fixture-v4-weapon-smg', defId: 'weapon_smg', quantity: 1 },
      null,
    ],
    activeIndex: 0,
    equipment: {
      armor: { instanceId: 'fixture-v4-armor', defId: 'equip_body_armor_basic', quantity: 1 },
      helmet: null,
      belt: { instanceId: 'fixture-v4-belt', defId: 'equip_belt_basic', quantity: 1 },
      backpack: {
        instanceId: 'fixture-v4-backpack',
        defId: 'equip_backpack_basic',
        quantity: 1,
      },
    },
  },
  raidWasActive: false,
  credits: STARTING_CREDITS,
  biomeProgress: createDefaultBiomeProgress(),
  progression: createDefaultProgression(),
  baseWings: createDefaultBaseWings(),
  preRaidBuff: null,
  petUnlocked: false,
};

/** Nomes de slot na ordem canônica (útil em asserts). */
export const EQUIPMENT_SLOT_IDS: readonly EquipmentSlotId[] = [
  'armor',
  'helmet',
  'belt',
  'backpack',
];

/* -------------------------------------------------------------------------- */
/* Grades para containerMath (WP2)                                            */
/* -------------------------------------------------------------------------- */

/**
 * Par caixa (4×3) ⟷ mochila (8×6) para os testes de transferência/swap do
 * WP2. A caixa contém sucata 1×1 em (0,0) e eletrônicos 1×2 em (1,0); a
 * mochila tem uma sucata 1×1 em (0,0) para exercitar o swap na mesma célula.
 */
export const CONTAINER_GRID_FOR_SWAP: InventoryGrid = {
  width: 4,
  height: 3,
  items: [
    {
      instance: { instanceId: 'fixture-swap-scrap', defId: 'loot_scrap', quantity: 1 },
      x: 0,
      y: 0,
    },
    {
      instance: { instanceId: 'fixture-swap-electronics', defId: 'loot_electronics', quantity: 1 },
      x: 1,
      y: 0,
    },
  ],
};

export const BACKPACK_GRID_FOR_SWAP: InventoryGrid = {
  width: 8,
  height: 6,
  items: [
    {
      instance: { instanceId: 'fixture-swap-bag-scrap', defId: 'loot_scrap', quantity: 1 },
      x: 0,
      y: 0,
    },
  ],
};

/** Item 1×1 avulso para casos de posição/swap. */
export const SWAP_SCRAP_INSTANCE: ItemInstance = {
  instanceId: 'fixture-swap-loose',
  defId: 'loot_scrap',
  quantity: 1,
};

/** Item 2×1 (não entra no cinto) para os guards de `canPlaceInBelt`. */
export const NON_BELT_ITEM: ItemInstance = {
  instanceId: 'fixture-belt-shotgun',
  defId: 'weapon_pistol',
  quantity: 1,
};

/** Grade vazia do cinto básico (3×1) para o WP1 publicar em `belt`. */
export const BELT_EMPTY_GRID: InventoryGrid = {
  width: 3,
  height: 1,
  items: [],
};

/** Entrada 1×1 em posição explícita, helper de leitura. */
export function gridItem(
  instance: ItemInstance,
  x: number,
  y: number,
): GridItem {
  return { instance, x, y };
}
