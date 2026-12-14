/**
 * Fixtures determinísticas compartilhadas pelos testes da Etapa 2.
 * Não dependem de ITEM_DEFS real (WP1) nem de WEAPON_DEFS (WP2).
 */
import type { InventoryGrid, ItemDef, ItemInstance } from '../../src/shared/items';
import type { InventoryUiState, WeaponHudState } from '../../src/shared/state';

export const FIXTURE_DEFS: Readonly<Record<string, ItemDef>> = {
  fixture_rifle: {
    id: 'fixture_rifle',
    name: 'Rifle de teste',
    category: 'weapon',
    grid: { w: 3, h: 2 },
    weightKg: 2.5,
    stackMax: 1,
    value: 100,
  },
  fixture_ammo: {
    id: 'fixture_ammo',
    name: 'Munição de teste',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.01,
    stackMax: 60,
    value: 1,
    ammoType: '9mm',
  },
  fixture_scrap: {
    id: 'fixture_scrap',
    name: 'Sucata de teste',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.5,
    stackMax: 1,
    value: 10,
  },
  fixture_medkit: {
    id: 'fixture_medkit',
    name: 'Medkit de teste',
    category: 'consumable',
    grid: { w: 1, h: 2 },
    weightKg: 0.9,
    stackMax: 1,
    value: 20,
  },
};

let sequence = 0;

export function resetFixtureIds(): void {
  sequence = 0;
}

export function makeInstance(
  defId: string,
  quantity = 1,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  sequence += 1;
  return {
    instanceId: `fixture-${sequence.toString().padStart(4, '0')}`,
    defId,
    quantity,
    ...overrides,
  };
}

export function makeGrid(
  width: number,
  height: number,
  items: InventoryGrid['items'] = [],
): InventoryGrid {
  return { width, height, items };
}

export function fixtureBackpack(): InventoryGrid {
  return makeGrid(8, 6, [
    { instance: makeInstance('fixture_rifle'), x: 0, y: 0 },
    { instance: makeInstance('fixture_ammo', 30), x: 4, y: 0 },
    { instance: makeInstance('fixture_medkit'), x: 0, y: 2 },
  ]);
}

export function fixtureStash(): InventoryGrid {
  return makeGrid(12, 8, [
    { instance: makeInstance('fixture_scrap'), x: 0, y: 0 },
    { instance: makeInstance('fixture_ammo', 45), x: 1, y: 0 },
  ]);
}

export function fixtureInventoryState(): InventoryUiState {
  const weapon = makeInstance('fixture_rifle');

  return {
    revision: 1,
    stash: fixtureStash(),
    backpack: fixtureBackpack(),
    stashAvailable: true,
    loadout: { weapon, weapons: [weapon, null], activeIndex: 0 },
    weight: { kg: 4.2, maxKg: 40, ratio: 0.105, band: 'light' },
  };
}

export function fixtureWeaponHud(): WeaponHudState {
  const attachedMods = {
    muzzle: 'Silenciador',
    optic: null,
    underbarrel: null,
    magazine: 'Carregador estendido',
    stock: null,
  } as const;

  return {
    activeIndex: 0,
    name: 'Rifle de teste',
    ammoInMagazine: 18,
    magazineSize: 30,
    reserveAmmo: 60,
    reloading: false,
    spreadDeg: 1.4,
    attachedMods: { ...attachedMods },
    slots: [
      {
        name: 'Rifle de teste',
        ammoInMagazine: 18,
        magazineSize: 30,
        reserveAmmo: 60,
        attachedMods: { ...attachedMods },
      },
      {
        name: null,
        ammoInMagazine: 0,
        magazineSize: 0,
        reserveAmmo: 0,
        attachedMods: {
          muzzle: null,
          optic: null,
          underbarrel: null,
          magazine: null,
          stock: null,
        },
      },
    ],
  };
}
