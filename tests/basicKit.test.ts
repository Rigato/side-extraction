import { describe, expect, it } from 'vitest';
import {
  BASIC_KIT,
  buildBasicKitGrant,
  type BasicKitContext,
  type BasicKitGrant,
} from '../src/shared/raid';

const EMPTY_GRANT: BasicKitGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 0,
  medkits: 0,
};

function context(overrides: Partial<BasicKitContext> = {}): BasicKitContext {
  return {
    hasAnyWeapon: false,
    totalAmmo: 0,
    totalMedkits: 0,
    ...overrides,
  };
}

describe('BASIC_KIT — constantes', () => {
  it('mantém a pistola, 45× 9mm, 16× 12g e 1 medkit', () => {
    expect(BASIC_KIT).toEqual({
      pistolDefId: 'weapon_pistol',
      ammo9mm: 45,
      ammo12g: 16,
      medkits: 1,
    });
  });
});

describe('buildBasicKitGrant — P5.1 regra estrita', () => {
  it('elegível sem arma, sem munição e sem medkits: pistola + 45× 9mm + 1 medkit', () => {
    expect(buildBasicKitGrant(context())).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('elegível sem arma/munição mas com ≥1 medkit: entrega 0 medkits', () => {
    expect(buildBasicKitGrant(context({ totalMedkits: 1 }))).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });

    expect(buildBasicKitGrant(context({ totalMedkits: 5 })).medkits).toBe(0);
  });

  it('nunca entrega 12g em nenhuma combinação', () => {
    const contexts: BasicKitContext[] = [
      context(),
      context({ totalMedkits: 1 }),
      context({ totalMedkits: 3 }),
      context({ hasAnyWeapon: true }),
      context({ totalAmmo: 10 }),
      context({ hasAnyWeapon: true, totalAmmo: 120, totalMedkits: 2 }),
    ];

    for (const value of contexts) {
      expect(buildBasicKitGrant(value).ammo12g, JSON.stringify(value)).toBe(0);
    }
  });

  it('com qualquer arma: grant vazio, mesmo sem munição e sem medkits', () => {
    expect(
      buildBasicKitGrant(context({ hasAnyWeapon: true, totalAmmo: 0, totalMedkits: 0 })),
    ).toEqual(EMPTY_GRANT);
  });

  it('com qualquer arma e munição: grant vazio', () => {
    expect(
      buildBasicKitGrant(
        context({ hasAnyWeapon: true, totalAmmo: 45, totalMedkits: 2 }),
      ),
    ).toEqual(EMPTY_GRANT);
  });

  it('sem arma mas com qualquer munição total positiva: grant vazio', () => {
    expect(buildBasicKitGrant(context({ totalAmmo: 1 }))).toEqual(EMPTY_GRANT);
    expect(
      buildBasicKitGrant(context({ totalAmmo: 999, totalMedkits: 0 })),
    ).toEqual(EMPTY_GRANT);
  });

  it('totalAmmo zero ou negativo conta como ausente de munição', () => {
    expect(buildBasicKitGrant(context({ totalAmmo: 0 }))).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
    expect(buildBasicKitGrant(context({ totalAmmo: -3 }))).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('não muta o objeto de contexto', () => {
    const value = context({ totalMedkits: 2 });
    const snapshot = JSON.stringify(value);

    buildBasicKitGrant(value);

    expect(JSON.stringify(value)).toBe(snapshot);
  });
});
