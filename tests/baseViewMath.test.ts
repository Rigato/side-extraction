import { describe, expect, it } from 'vitest';
import type { GridItem, ItemInstance } from '../src/shared/items';
import type { LoadoutState } from '../src/shared/state';
import {
  baseLoadoutLabel,
  collectBackpackAmmo,
  collectCarriedAmmo,
  computeBasicKitGrant,
  countArmedSlots,
  isBasicKitGrantEmpty,
  isBasicKitNeeded,
  summarizeBase,
  type BaseShelterView,
  type LoadoutWeaponsView,
} from '../src/ui/base/baseViewMath';
import { SAVE_V3_FIXTURE } from './fixtures/etapa3';

const PISTOL: ItemInstance = {
  instanceId: 'test-pistol',
  defId: 'weapon_pistol',
  quantity: 1,
};

const SMG: ItemInstance = {
  instanceId: 'test-smg',
  defId: 'weapon_smg',
  quantity: 1,
};

const SHOTGUN: ItemInstance = {
  instanceId: 'test-shotgun',
  defId: 'weapon_shotgun',
  quantity: 1,
};

const CARBINE: ItemInstance = {
  instanceId: 'test-carbine',
  defId: 'weapon_carbine',
  quantity: 1,
};

const BACKPACK: ItemInstance = {
  instanceId: 'test-backpack',
  defId: 'equip_backpack_basic',
  quantity: 1,
};

const EMPTY_LOADOUT: LoadoutWeaponsView = { weapons: [null, null] };
const PISTOL_FIRST: LoadoutWeaponsView = { weapons: [PISTOL, null] };
const PISTOL_SECOND: LoadoutWeaponsView = { weapons: [null, PISTOL] };
const SHOTGUN_FIRST: LoadoutWeaponsView = { weapons: [SHOTGUN, null] };
const SHOTGUN_SECOND: LoadoutWeaponsView = { weapons: [null, SHOTGUN] };

let sequence = 0;

function ammoItem(defId: string, quantity: number): GridItem {
  sequence += 1;
  return {
    instance: {
      instanceId: `ammo-${sequence.toString().padStart(3, '0')}`,
      defId,
      quantity,
    },
    x: 0,
    y: 0,
  };
}

function gridItem(instance: ItemInstance): GridItem {
  return { instance, x: 0, y: 0 };
}

const GRID_SLOTS = ['backpack', 'belt', 'stash', 'safeGrid'] as const;
type GridSlot = (typeof GRID_SLOTS)[number];

interface MakeViewExtras {
  belt?: BaseShelterView['belt'];
  safeGrid?: BaseShelterView['safeGrid'];
  /**
   * P5.10: fixtures legadas assumem uma mochila equipada (não testam o
   * anti-softlock) para preservar os grants históricos sem `equipPouch`.
   * Cenários sem nenhuma mochila passam `equippedBackpack: false`.
   */
  equippedBackpack?: boolean;
}

/**
 * Monta a visão do abrigo. Por padrão injeta uma mochila equipada quando o
 * loadout não traz `equipment.backpack`, espelhando um inventário legado já
 * estabilizado; use `{ equippedBackpack: false }` para cenários pós-morte sem
 * nenhuma mochila (equipPouch anti-softlock).
 */
function makeView(
  loadout: LoadoutWeaponsView,
  backpackItems: readonly GridItem[] = [],
  stashItems: readonly GridItem[] = [],
  extras: MakeViewExtras = {},
): BaseShelterView {
  const { equippedBackpack = true, belt, safeGrid } = extras;
  const effectiveLoadout: LoadoutWeaponsView =
    equippedBackpack && loadout.equipment?.backpack == null
      ? {
          ...loadout,
          equipment: { ...loadout.equipment, backpack: BACKPACK },
        }
      : loadout;

  return {
    stash: { items: stashItems },
    backpack: { items: backpackItems },
    loadout: effectiveLoadout,
    ...(belt === undefined ? {} : { belt }),
    ...(safeGrid === undefined ? {} : { safeGrid }),
  };
}

/** Coloca uma instância em uma das quatro grades (cinto usa `{ grid }`). */
function viewWithInstance(
  slot: GridSlot,
  instance: ItemInstance,
  loadout: LoadoutWeaponsView = EMPTY_LOADOUT,
  extras: MakeViewExtras = {},
): BaseShelterView {
  const entry = gridItem(instance);
  switch (slot) {
    case 'backpack':
      return makeView(loadout, [entry], [], extras);
    case 'stash':
      return makeView(loadout, [], [entry], extras);
    case 'belt':
      return makeView(loadout, [], [], {
        ...extras,
        belt: { grid: { items: [entry] } },
      });
    case 'safeGrid':
      return makeView(loadout, [], [], {
        ...extras,
        safeGrid: { items: [entry] },
      });
  }
}

const emptyGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 0,
  medkits: 0,
};

const fullGrant = {
  equipPistol: true,
  ammo9mm: 45,
  ammo12g: 0,
  medkits: 1,
};

const medkitGrant = {
  equipPistol: true,
  ammo9mm: 45,
  ammo12g: 0,
  medkits: 0,
};

describe('baseViewMath — munição da mochila', () => {
  it('soma as pilhas de munição por tipo', () => {
    const totals = collectBackpackAmmo({
      items: [
        ammoItem('ammo_9mm', 30),
        ammoItem('ammo_9mm', 15),
        ammoItem('ammo_12g', 6),
        ammoItem('item_medkit', 1),
      ],
    });

    expect(totals).toEqual({
      '9mm': 45,
      '12g': 6,
      '5.56': 0,
      '7.62': 0,
      '40mm': 0,
    });
  });

  it('ignora itens sem ammoType e entradas ausentes', () => {
    expect(
      collectBackpackAmmo({
        items: [
          ammoItem('loot_scrap', 99),
          ammoItem('def_desconhecida', 5),
        ],
      }),
    ).toEqual({ '9mm': 0, '12g': 0, '5.56': 0, '7.62': 0, '40mm': 0 });
    expect(collectBackpackAmmo(null)).toEqual({
      '9mm': 0,
      '12g': 0,
      '5.56': 0,
      '7.62': 0,
      '40mm': 0,
    });
    expect(collectBackpackAmmo(undefined)).toEqual({
      '9mm': 0,
      '12g': 0,
      '5.56': 0,
      '7.62': 0,
      '40mm': 0,
    });
  });
});

describe('baseViewMath — kit básico (regra estrita P5.1)', () => {
  it('fallback: inventário indisponível mantém o botão habilitado', () => {
    expect(isBasicKitNeeded(null)).toBe(true);
    expect(isBasicKitNeeded(undefined)).toBe(true);
  });

  it('sem arma e sem munição em nenhuma grade recebe pistola + 45× 9mm + 1 medkit', () => {
    const view = makeView(EMPTY_LOADOUT, [], [], {
      belt: { grid: { items: [] } },
      safeGrid: { items: [] },
    });

    expect(computeBasicKitGrant(view)).toEqual(fullGrant);
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('armado no loadout (slot 0 ou 1) bloqueia o kit mesmo sem munição', () => {
    for (const loadout of [PISTOL_FIRST, PISTOL_SECOND, SHOTGUN_FIRST, SHOTGUN_SECOND]) {
      expect(computeBasicKitGrant(makeView(loadout))).toEqual(emptyGrant);
      expect(isBasicKitNeeded(makeView(loadout))).toBe(false);
    }
  });

  for (const slot of GRID_SLOTS) {
    it(`arma na grade ${slot} bloqueia o kit (anti-exploit)`, () => {
      const view = viewWithInstance(slot, PISTOL);

      expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
      expect(isBasicKitNeeded(view)).toBe(false);
    });
  }

  for (const slot of GRID_SLOTS) {
    it(`munição 9mm na grade ${slot} bloqueia o kit (anti-exploit)`, () => {
      const view = viewWithInstance(slot, ammoItem('ammo_9mm', 1).instance);

      expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
      expect(isBasicKitNeeded(view)).toBe(false);
    });
  }

  it('munição de qualquer calibre bloqueia o kit', () => {
    for (const defId of ['ammo_12g', 'ammo_556', 'ammo_762', 'ammo_40mm']) {
      const view = viewWithInstance('stash', ammoItem(defId, 1).instance);
      expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
      expect(isBasicKitNeeded(view)).toBe(false);
    }
  });

  for (const slot of GRID_SLOTS) {
    it(`medkit na grade ${slot} mantém o kit, mas não entrega medkit`, () => {
      const view = viewWithInstance(slot, ammoItem('item_medkit', 1).instance);

      expect(computeBasicKitGrant(view)).toEqual(medkitGrant);
      expect(isBasicKitNeeded(view)).toBe(true);
    });
  }

  for (const slot of GRID_SLOTS) {
    it(`medkit tático (item_medkit_large) na grade ${slot} também conta como medkit possuído`, () => {
      const view = viewWithInstance(
        slot,
        ammoItem('item_medkit_large', 1).instance,
      );

      expect(computeBasicKitGrant(view)).toEqual(medkitGrant);
      expect(isBasicKitNeeded(view)).toBe(true);
    });
  }

  it('vários medkits em grades diferentes também zeram `medkits` do grant', () => {
    const view: BaseShelterView = {
      ...makeView(EMPTY_LOADOUT, [gridItem(ammoItem('item_medkit', 1).instance)]),
      safeGrid: { items: [gridItem(ammoItem('item_medkit', 1).instance)] },
    };

    expect(computeBasicKitGrant(view)).toEqual(medkitGrant);
  });

  it('ammo12g nunca é entregue', () => {
    expect(computeBasicKitGrant(makeView(EMPTY_LOADOUT)).ammo12g).toBe(0);
    expect(
      computeBasicKitGrant(
        viewWithInstance('stash', ammoItem('item_medkit', 1).instance),
      ).ammo12g,
    ).toBe(0);
  });

  it('usa os slots, não o espelho `weapon` do LoadoutState', () => {
    // O espelho sugere shotgun, mas os slots estão vazios: sem arma real ⇒ grant cheio.
    const unarmedMirror: LoadoutState = {
      weapon: SHOTGUN,
      weapons: [null, null],
      activeIndex: 0,
    };
    expect(computeBasicKitGrant(makeView(unarmedMirror))).toEqual(fullGrant);

    // O espelho sugere shotgun (12g), mas o slot real é pistola (arma) ⇒ bloqueia.
    const armed: LoadoutState = {
      weapon: SHOTGUN,
      weapons: [PISTOL, null],
      activeIndex: 0,
    };
    expect(
      isBasicKitNeeded(makeView(armed, [ammoItem('ammo_9mm', 10)])),
    ).toBe(false);
  });

  it('reconhece grant vazio', () => {
    expect(isBasicKitGrantEmpty(emptyGrant)).toBe(true);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, medkits: 1 })).toBe(false);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, equipPistol: true })).toBe(
      false,
    );
    expect(isBasicKitGrantEmpty({ ...emptyGrant, ammo9mm: 45 })).toBe(false);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, ammo12g: 16 })).toBe(false);
    // P5.10: grant só com a Pochete de mochila anti-softlock não é vazio.
    expect(isBasicKitGrantEmpty({ ...emptyGrant, equipPouch: true })).toBe(
      false,
    );
    expect(isBasicKitGrantEmpty({ ...emptyGrant, equipPouch: false })).toBe(
      true,
    );
  });
});

describe('baseViewMath — kit básico P5.10 (Pochete de mochila anti-softlock)', () => {
  it('sem nenhuma mochila, loadout armado recebe só equipPouch e mantém o botão habilitado', () => {
    const view = makeView(SHOTGUN_FIRST, [], [], {
      equippedBackpack: false,
    });

    expect(computeBasicKitGrant(view)).toEqual({
      ...emptyGrant,
      equipPouch: true,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('sem nenhuma mochila nem recursos, grant concede kit completo + equipPouch', () => {
    const view = makeView(EMPTY_LOADOUT, [], [], {
      equippedBackpack: false,
    });

    expect(computeBasicKitGrant(view)).toEqual({
      ...fullGrant,
      equipPouch: true,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('sem nenhuma mochila mas com medkit existente, concede kit sem medkit + equipPouch', () => {
    const view = makeView(
      EMPTY_LOADOUT,
      [gridItem(ammoItem('item_medkit', 1).instance)],
      [],
      { equippedBackpack: false },
    );

    expect(computeBasicKitGrant(view)).toEqual({
      ...medkitGrant,
      equipPouch: true,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('mochila presente apenas na stash dispensa equipPouch', () => {
    const view = makeView(EMPTY_LOADOUT, [], [gridItem(BACKPACK)], {
      equippedBackpack: false,
    });
    const grant = computeBasicKitGrant(view);

    expect(grant).toEqual(fullGrant);
    expect(grant).not.toHaveProperty('equipPouch');
  });

  it('item de mochila em qualquer grade (mochila, cinto, stash ou cofre) dispensa equipPouch', () => {
    for (const slot of GRID_SLOTS) {
      const view = viewWithInstance(slot, BACKPACK, EMPTY_LOADOUT, {
        equippedBackpack: false,
      });
      const grant = computeBasicKitGrant(view);

      expect(grant, slot).toEqual(fullGrant);
      expect(grant, slot).not.toHaveProperty('equipPouch');
    }
  });

  it('mochila equipada no loadout também dispensa equipPouch mesmo armado', () => {
    const carbineLoadout: LoadoutWeaponsView = { weapons: [CARBINE, null] };
    for (const loadout of [PISTOL_FIRST, SHOTGUN_SECOND, carbineLoadout]) {
      const view = makeView(loadout, [], [], {
        equippedBackpack: true,
      });
      const grant = computeBasicKitGrant(view);

      expect(grant).toEqual(emptyGrant);
      expect(grant).not.toHaveProperty('equipPouch');
      expect(isBasicKitNeeded(view)).toBe(false);
    }
  });

  it('mochila declarada em equipment.backpack do loadout conta como posse', () => {
    const view = makeView(
      {
        weapons: [PISTOL, null],
        equipment: { backpack: BACKPACK },
      },
      [],
      [],
      { equippedBackpack: false },
    );

    expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
    expect(isBasicKitNeeded(view)).toBe(false);
  });

  it('summarizeBase reflete o anti-softlock (armado sem mochila ⇒ kit necessário)', () => {
    const withoutBackpack = makeView(PISTOL_FIRST, [], [], {
      equippedBackpack: false,
    });
    expect(summarizeBase(withoutBackpack)).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 1,
      basicKitNeeded: true,
    });

    const withBackpack = makeView(PISTOL_FIRST, [], [], {
      equippedBackpack: true,
    });
    expect(summarizeBase(withBackpack)).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 1,
      basicKitNeeded: false,
    });
  });
});

describe('baseViewMath — contagem de slots', () => {
  it('conta 0 sem loadout ou com os dois slots vazios', () => {
    expect(countArmedSlots(null)).toBe(0);
    expect(countArmedSlots(undefined)).toBe(0);
    expect(countArmedSlots(EMPTY_LOADOUT)).toBe(0);
  });

  it('conta 1 arma em qualquer slot', () => {
    expect(countArmedSlots(PISTOL_FIRST)).toBe(1);
    expect(countArmedSlots(PISTOL_SECOND)).toBe(1);
  });

  it('conta 2 armas', () => {
    expect(countArmedSlots({ weapons: [PISTOL, SHOTGUN] })).toBe(2);
  });
});

describe('baseViewMath — rótulo do loadout', () => {
  it('rotula desarmado', () => {
    expect(baseLoadoutLabel(null)).toBe('DESARMADO');
    expect(baseLoadoutLabel(EMPTY_LOADOUT)).toBe('DESARMADO');
  });

  it('rotula uma ou duas armas', () => {
    expect(baseLoadoutLabel(PISTOL_FIRST)).toBe('1 ARMA');
    expect(baseLoadoutLabel(PISTOL_SECOND)).toBe('1 ARMA');
    expect(baseLoadoutLabel({ weapons: [PISTOL, SHOTGUN] })).toBe('2 ARMAS');
  });
});

describe('baseViewMath — resumo do abrigo', () => {
  it('zera tudo quando o inventário não está disponível', () => {
    expect(summarizeBase(null)).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    });
    expect(summarizeBase(undefined).basicKitNeeded).toBe(true);
  });

  it('conta itens e armas da fixture SaveV3 (sem mochila ⇒ anti-softlock)', () => {
    // P5.10: a fixture legada não possui mochila equipada nem na stash; o kit
    // permanece "necessário" para conceder a Pochete de mochila anti-softlock.
    expect(summarizeBase(SAVE_V3_FIXTURE)).toEqual({
      stashItems: 2,
      backpackItems: 3,
      armedSlots: 1,
      basicKitNeeded: true,
    });
  });

  it('a mesma fixture com mochila equipada dispensa o kit (SMG com 9mm)', () => {
    const withBackpack = {
      ...SAVE_V3_FIXTURE,
      loadout: {
        ...SAVE_V3_FIXTURE.loadout,
        equipment: {
          armor: null,
          helmet: null,
          belt: null,
          backpack: BACKPACK,
        },
      },
    };

    expect(summarizeBase(withBackpack)).toEqual({
      stashItems: 2,
      backpackItems: 3,
      armedSlots: 1,
      basicKitNeeded: false,
    });
  });

  it('abrigo armado sem munição NÃO sinaliza kit necessário (regra estrita)', () => {
    expect(summarizeBase(makeView(PISTOL_FIRST))).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 1,
      basicKitNeeded: false,
    });
  });

  it('abrigo desarmado e sem recursos sinaliza kit necessário', () => {
    expect(summarizeBase(makeView(EMPTY_LOADOUT))).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    });
  });

  it('reflete armas/munição escondidas na stash e no cofre do Pet', () => {
    const stashWeapon = viewWithInstance('stash', PISTOL);
    expect(summarizeBase(stashWeapon)).toEqual({
      stashItems: 1,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: false,
    });

    const safeAmmo = viewWithInstance(
      'safeGrid',
      ammoItem('ammo_9mm', 20).instance,
    );
    expect(summarizeBase(safeAmmo)).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: false,
    });
  });

  it('lida com grades vazias', () => {
    expect(summarizeBase(makeView(EMPTY_LOADOUT, [], [], {
      belt: { grid: { items: [] } },
      safeGrid: { items: [] },
    }))).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    });
  });

  it('não muta a visão de entrada', () => {
    const view = makeView({ weapons: [PISTOL, SHOTGUN] }, [ammoItem('ammo_9mm', 10)]);

    summarizeBase(view);

    expect(view.stash.items).toEqual([]);
    expect(view.backpack.items).toHaveLength(1);
    expect(view.loadout.weapons).toEqual([PISTOL, SHOTGUN]);
  });
});

describe('baseViewMath — munição do cinto (WP0.2)', () => {
  it('collectCarriedAmmo soma mochila + cinto por tipo', () => {
    expect(
      collectCarriedAmmo(
        { items: [ammoItem('ammo_9mm', 30), ammoItem('ammo_12g', 4)] },
        { items: [ammoItem('ammo_9mm', 12), ammoItem('ammo_12g', 6)] },
      ),
    ).toEqual({ '9mm': 42, '12g': 10, '5.56': 0, '7.62': 0, '40mm': 0 });

    expect(
      collectCarriedAmmo({ items: [ammoItem('ammo_9mm', 5)] }, null),
    ).toEqual({ '9mm': 5, '12g': 0, '5.56': 0, '7.62': 0, '40mm': 0 });

    expect(
      collectCarriedAmmo(
        {
          items: [
            ammoItem('ammo_556', 30),
            ammoItem('ammo_762', 12),
            ammoItem('ammo_40mm', 2),
          ],
        },
        { items: [ammoItem('ammo_556', 15), ammoItem('ammo_40mm', 1)] },
      ),
    ).toEqual({ '9mm': 0, '12g': 0, '5.56': 45, '7.62': 12, '40mm': 3 });
  });

  it('arma de calibre novo sem munição não recebe kit 9mm/12g', () => {
    const view = makeView({ weapons: [CARBINE, null] });

    expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
    expect(isBasicKitNeeded(view)).toBe(false);
  });

  it('desarmado com munição apenas no cinto não recebe kit', () => {
    const view: BaseShelterView = {
      ...makeView(EMPTY_LOADOUT),
      belt: { grid: { items: [ammoItem('ammo_9mm', 8)] } },
    };

    expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
    expect(isBasicKitNeeded(view)).toBe(false);
  });
});
