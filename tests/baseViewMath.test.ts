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

const EMPTY_LOADOUT: LoadoutWeaponsView = { weapons: [null, null] };
const PISTOL_FIRST: LoadoutWeaponsView = { weapons: [PISTOL, null] };
const PISTOL_SECOND: LoadoutWeaponsView = { weapons: [null, PISTOL] };
const SHOTGUN_FIRST: LoadoutWeaponsView = { weapons: [SHOTGUN, null] };
const SHOTGUN_SECOND: LoadoutWeaponsView = { weapons: [null, SHOTGUN] };
const PISTOL_AND_SHOTGUN: LoadoutWeaponsView = { weapons: [PISTOL, SHOTGUN] };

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

function makeView(
  loadout: LoadoutWeaponsView,
  backpackItems: readonly GridItem[] = [],
  stashItems: readonly GridItem[] = [],
): BaseShelterView {
  return {
    stash: { items: stashItems },
    backpack: { items: backpackItems },
    loadout,
  };
}

const emptyGrant = {
  equipPistol: false,
  ammo9mm: 0,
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

describe('baseViewMath — kit básico (grant real)', () => {
  it('fallback: inventário indisponível mantém o botão habilitado', () => {
    expect(isBasicKitNeeded(null)).toBe(true);
    expect(isBasicKitNeeded(undefined)).toBe(true);
  });

  it('desarmado recebe pistola + 9mm + medkit', () => {
    const view = makeView(EMPTY_LOADOUT);

    expect(computeBasicKitGrant(view)).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('armado com munição do tipo não precisa de kit', () => {
    expect(
      isBasicKitNeeded(makeView(PISTOL_FIRST, [ammoItem('ammo_9mm', 30)])),
    ).toBe(false);
    expect(
      isBasicKitNeeded(makeView({ weapons: [SMG, null] }, [ammoItem('ammo_9mm', 1)])),
    ).toBe(false);
  });

  it('armado sem 9mm recebe só munição (sem pistola/medkit)', () => {
    const view = makeView(PISTOL_FIRST);

    expect(computeBasicKitGrant(view)).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('pistola com 12g mas sem 9mm ainda precisa de munição', () => {
    expect(
      isBasicKitNeeded(makeView(PISTOL_FIRST, [ammoItem('ammo_12g', 40)])),
    ).toBe(true);
  });

  it('shotgun sem 12g recebe 16× 12g; com 12g não precisa', () => {
    expect(computeBasicKitGrant(makeView(SHOTGUN_FIRST))).toEqual({
      equipPistol: false,
      ammo9mm: 0,
      ammo12g: 16,
      medkits: 0,
    });
    expect(isBasicKitNeeded(makeView(SHOTGUN_FIRST))).toBe(true);
    expect(
      isBasicKitNeeded(makeView(SHOTGUN_FIRST, [ammoItem('ammo_12g', 6)])),
    ).toBe(false);
  });

  it('shotgun com 9mm mas sem 12g ainda precisa de munição', () => {
    expect(
      isBasicKitNeeded(makeView(SHOTGUN_FIRST, [ammoItem('ammo_9mm', 60)])),
    ).toBe(true);
  });

  it('considera arma equipada no slot inativo (slot 1)', () => {
    expect(isBasicKitNeeded(makeView(SHOTGUN_SECOND))).toBe(true);
    expect(
      isBasicKitNeeded(makeView(SHOTGUN_SECOND, [ammoItem('ammo_12g', 6)])),
    ).toBe(false);
  });

  it('segue a convenção do backend: primeira arma válida na ordem dos slots', () => {
    // Slot 0 = pistola sem 9mm; slot 1 = shotgun com 12g. O grant olha a
    // pistola (primeira válida), então pede 9mm e ignora os 12g.
    const view = makeView(PISTOL_AND_SHOTGUN, [ammoItem('ammo_12g', 10)]);

    expect(computeBasicKitGrant(view)).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('munição na stash não conta: só a mochila é utilizável na raid', () => {
    const view = makeView(PISTOL_FIRST, [], [ammoItem('ammo_9mm', 60)]);

    expect(isBasicKitNeeded(view)).toBe(true);
  });

  it('usa os slots, não o espelho `weapon` do LoadoutState', () => {
    const loadout: LoadoutState = {
      weapon: SHOTGUN,
      weapons: [PISTOL, null],
      activeIndex: 0,
    };

    // O espelho sugere shotgun (12g), mas o slot real é pistola (9mm).
    expect(
      isBasicKitNeeded(makeView(loadout, [ammoItem('ammo_9mm', 10)])),
    ).toBe(false);
    expect(isBasicKitNeeded(makeView(loadout))).toBe(true);
  });

  it('reconhece grant vazio', () => {
    expect(isBasicKitGrantEmpty(emptyGrant)).toBe(true);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, medkits: 1 })).toBe(false);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, equipPistol: true })).toBe(
      false,
    );
    expect(isBasicKitGrantEmpty({ ...emptyGrant, ammo9mm: 45 })).toBe(false);
    expect(isBasicKitGrantEmpty({ ...emptyGrant, ammo12g: 16 })).toBe(false);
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
    expect(countArmedSlots(PISTOL_AND_SHOTGUN)).toBe(2);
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
    expect(baseLoadoutLabel(PISTOL_AND_SHOTGUN)).toBe('2 ARMAS');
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

  it('conta itens e armas da fixture SaveV3 (SMG com 9mm ⇒ sem kit)', () => {
    expect(summarizeBase(SAVE_V3_FIXTURE)).toEqual({
      stashItems: 2,
      backpackItems: 3,
      armedSlots: 1,
      basicKitNeeded: false,
    });
  });

  it('abrigo armado sem munição sinaliza kit necessário', () => {
    expect(summarizeBase(makeView(PISTOL_FIRST))).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 1,
      basicKitNeeded: true,
    });
  });

  it('lida com grades vazias', () => {
    expect(summarizeBase(makeView(EMPTY_LOADOUT))).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    });
  });

  it('não muta a visão de entrada', () => {
    const view = makeView(PISTOL_AND_SHOTGUN, [ammoItem('ammo_9mm', 10)]);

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
    const carbine: ItemInstance = {
      instanceId: 'test-carbine',
      defId: 'weapon_carbine',
      quantity: 1,
    };
    const view = makeView({ weapons: [carbine, null] });

    expect(computeBasicKitGrant(view)).toEqual(emptyGrant);
    expect(isBasicKitNeeded(view)).toBe(false);
  });

  it('o grant do kit conta munição no cinto', () => {
    const view: BaseShelterView = {
      ...makeView(PISTOL_FIRST),
      belt: { grid: { items: [ammoItem('ammo_9mm', 8)] } },
    };

    expect(isBasicKitNeeded(view)).toBe(false);
    expect(
      isBasicKitNeeded({
        ...makeView(SHOTGUN_FIRST),
        belt: { grid: { items: [ammoItem('ammo_12g', 2)] } },
      }),
    ).toBe(false);
  });
});
