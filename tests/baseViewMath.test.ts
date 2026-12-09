import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../src/shared/items';
import type { LoadoutState } from '../src/shared/state';
import {
  baseLoadoutLabel,
  countArmedSlots,
  isBasicKitNeeded,
  summarizeBase,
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

const EMPTY_LOADOUT: LoadoutWeaponsView = { weapons: [null, null] };
const PISTOL_FIRST: LoadoutWeaponsView = { weapons: [PISTOL, null] };
const PISTOL_SECOND: LoadoutWeaponsView = { weapons: [null, PISTOL] };
const BOTH_ARMED: LoadoutWeaponsView = { weapons: [PISTOL, SMG] };

describe('baseViewMath — kit básico', () => {
  it('considera loadout ausente como desarmado', () => {
    expect(isBasicKitNeeded(null)).toBe(true);
    expect(isBasicKitNeeded(undefined)).toBe(true);
  });

  it('habilita o kit quando nenhum dos 2 slots tem arma', () => {
    expect(isBasicKitNeeded(EMPTY_LOADOUT)).toBe(true);
  });

  it('desabilita o kit quando o slot 0 tem arma', () => {
    expect(isBasicKitNeeded(PISTOL_FIRST)).toBe(false);
  });

  it('desabilita o kit quando só o slot 1 tem arma', () => {
    expect(isBasicKitNeeded(PISTOL_SECOND)).toBe(false);
  });

  it('desabilita o kit quando os 2 slots têm arma', () => {
    expect(isBasicKitNeeded(BOTH_ARMED)).toBe(false);
  });

  it('ignora o espelho `weapon` do LoadoutState (heurística é dos slots)', () => {
    const loadout: LoadoutState = {
      weapon: PISTOL,
      weapons: [null, null],
      activeIndex: 0,
    };

    expect(isBasicKitNeeded(loadout)).toBe(true);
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
    expect(countArmedSlots(BOTH_ARMED)).toBe(2);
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
    expect(baseLoadoutLabel(BOTH_ARMED)).toBe('2 ARMAS');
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

  it('conta itens e armas da fixture SaveV3', () => {
    expect(summarizeBase(SAVE_V3_FIXTURE)).toEqual({
      stashItems: 2,
      backpackItems: 3,
      armedSlots: 1,
      basicKitNeeded: false,
    });
  });

  it('lida com grades vazias', () => {
    expect(
      summarizeBase({
        stash: { items: [] },
        backpack: { items: [] },
        loadout: EMPTY_LOADOUT,
      }),
    ).toEqual({
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    });
  });

  it('não muta a visão de entrada', () => {
    const view = {
      stash: { items: [] },
      backpack: { items: [] },
      loadout: BOTH_ARMED,
    };

    summarizeBase(view);

    expect(view.stash.items).toEqual([]);
    expect(view.backpack.items).toEqual([]);
    expect(view.loadout.weapons).toEqual([PISTOL, SMG]);
  });
});
