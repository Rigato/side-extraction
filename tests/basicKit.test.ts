import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../src/shared/items';
import {
  BASIC_KIT,
  buildBasicKitGrant,
} from '../src/shared/raid';
import type { BasicKitGrant } from '../src/shared/raid';

let sequence = 0;

function makeItem(defId: string): ItemInstance {
  sequence += 1;
  return {
    instanceId: `kit-test-${sequence.toString().padStart(4, '0')}`,
    defId,
    quantity: 1,
  };
}

const EMPTY_GRANT: BasicKitGrant = {
  equipPistol: false,
  ammo9mm: 0,
  ammo12g: 0,
  medkits: 0,
};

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

describe('buildBasicKitGrant — caso (a) desarmado', () => {
  it('dois slots vazios recebem o kit completo', () => {
    expect(buildBasicKitGrant([null, null], {})).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('lista de slots vazia também é desarmado', () => {
    expect(buildBasicKitGrant([], {})).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('item que não é arma no slot não conta como arma equipada', () => {
    const medkit = makeItem('item_medkit');
    expect(buildBasicKitGrant([medkit, null], {})).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('defId de arma desconhecido não conta como arma equipada', () => {
    const unknown = makeItem('weapon_desconhecida');
    expect(buildBasicKitGrant([unknown, null], {})).toEqual({
      equipPistol: true,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 1,
    });
  });

  it('não entrega 12g no kit completo (a pistola é 9mm)', () => {
    const grant = buildBasicKitGrant([null, null], { '12g': 999 });
    expect(grant.ammo12g).toBe(0);
  });
});

describe('buildBasicKitGrant — caso (b) armado sem munição', () => {
  it('pistola sem 9mm recebe só 45× 9mm', () => {
    expect(buildBasicKitGrant([makeItem('weapon_pistol'), null], {})).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
  });

  it('SMG sem 9mm recebe só 45× 9mm', () => {
    expect(buildBasicKitGrant([makeItem('weapon_smg'), null], { '9mm': 0 })).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
  });

  it('pistola com 9mm zerado e 12g cheio ainda recebe 9mm', () => {
    expect(
      buildBasicKitGrant([makeItem('weapon_pistol'), null], { '9mm': 0, '12g': 120 }),
    ).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
  });

  it('munição negativa conta como ausente', () => {
    expect(
      buildBasicKitGrant([makeItem('weapon_smg'), null], { '9mm': -3 }),
    ).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
  });

  it('shotgun sem 12g recebe só 16× 12g', () => {
    expect(buildBasicKitGrant([makeItem('weapon_shotgun'), null], {})).toEqual({
      equipPistol: false,
      ammo9mm: 0,
      ammo12g: 16,
      medkits: 0,
    });
  });

  it('shotgun sem 12g não recebe 9mm mesmo com a reserva 9mm cheia', () => {
    expect(
      buildBasicKitGrant([makeItem('weapon_shotgun'), null], { '9mm': 500 }),
    ).toEqual({
      equipPistol: false,
      ammo9mm: 0,
      ammo12g: 16,
      medkits: 0,
    });
  });
});

describe('buildBasicKitGrant — caso (c) armado com munição', () => {
  it('pistola com 9mm na reserva recebe grant vazio', () => {
    expect(
      buildBasicKitGrant([makeItem('weapon_pistol'), null], { '9mm': 12 }),
    ).toEqual(EMPTY_GRANT);
  });

  it('SMG com 9mm na reserva recebe grant vazio', () => {
    expect(
      buildBasicKitGrant([null, makeItem('weapon_smg')], { '9mm': 1 }),
    ).toEqual(EMPTY_GRANT);
  });

  it('shotgun com 12g na reserva recebe grant vazio', () => {
    expect(
      buildBasicKitGrant([makeItem('weapon_shotgun'), null], { '12g': 6 }),
    ).toEqual(EMPTY_GRANT);
  });
});

describe('buildBasicKitGrant — slot inativo e ordem', () => {
  it('arma no slot inativo conta como armada e não gera grant de pistola', () => {
    const grant = buildBasicKitGrant([null, makeItem('weapon_shotgun')], {});

    expect(grant.equipPistol).toBe(false);
    expect(grant.ammo9mm).toBe(0);
    expect(grant.ammo12g).toBe(16);
  });

  it('pistola no slot inativo sem munição recebe 9mm, não pistola', () => {
    const grant = buildBasicKitGrant([null, makeItem('weapon_pistol')], {});

    expect(grant).toEqual({
      equipPistol: false,
      ammo9mm: 45,
      ammo12g: 0,
      medkits: 0,
    });
  });

  it('com dois slots armados, a primeira arma válida da ordem é a considerada ativa', () => {
    // Sem activeIndex na assinatura congelada: pistola (slot 0) ganha da
    // shotgun (slot 1); como há 9mm, o grant é vazio mesmo sem 12g.
    const grant = buildBasicKitGrant(
      [makeItem('weapon_pistol'), makeItem('weapon_shotgun')],
      { '9mm': 30 },
    );

    expect(grant).toEqual(EMPTY_GRANT);
  });

  it('não muta o array de armas nem o mapa de munição', () => {
    const weapons: (ItemInstance | null)[] = [null, makeItem('weapon_pistol')];
    const ammo: Record<string, number> = { '9mm': 0 };
    const weaponsSnapshot = JSON.stringify(weapons);

    buildBasicKitGrant(weapons, ammo);

    expect(JSON.stringify(weapons)).toBe(weaponsSnapshot);
    expect(ammo).toEqual({ '9mm': 0 });
  });
});
