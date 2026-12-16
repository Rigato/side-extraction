/**
 * WP5 (5A) — armadura no caminho de dano do operador.
 *
 * Cobre a parte pura (`resolvePlayerArmorReduction`) e a integração com o
 * `CombatSystem` usando um provider injetado (sem o singleton do GameBus).
 * O caminho `Player.takeDamage` (i-frames, `debugKill`) continua em Phaser e
 * é validado manualmente no QA; aqui se prova que o valor reduzido chega
 * ANTES do dono do HP e que o `combat:hit` reporta o dano efetivo.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import {
  BODY_ARMOR_BASIC_REDUCTION,
  BODY_ARMOR_HEAVY_REDUCTION,
  BODY_ARMOR_TACTICAL_REDUCTION,
  GAS_MASK_GAS_RESISTANCE,
  HELMET_TACTICAL_REDUCTION,
} from '../src/shared/items';
import type { ItemInstance } from '../src/shared/items';
import type { Damageable } from '../src/shared/ports';
import type { InventoryUiState, Vec2 } from '../src/shared/state';
import {
  CombatSystem,
  resolvePlayerArmorReduction,
  resolvePlayerGasResistance,
  resolvePlayerHelmetReduction,
} from '../src/game/systems/CombatSystem';
import { fixtureInventoryState } from './fixtures/etapa2';
import { ARMOR_INSTANCE, BELT_INSTANCE } from './fixtures/etapa4';

class FakeTarget implements Damageable {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;

  hp: number;
  damageTaken = 0;

  constructor(id: string, faction: FactionId, hp = 100) {
    this.id = id;
    this.faction = faction;
    this.center = { x: 0, y: 0 };
    this.hp = hp;
  }

  takeDamage(amount: number): void {
    this.damageTaken += amount;
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

function withEquipment(
  armor: ItemInstance | null,
  helmet: ItemInstance | null = null,
): InventoryUiState {
  const base = fixtureInventoryState();

  return {
    ...base,
    loadout: {
      ...base.loadout,
      equipment: { armor, helmet, belt: null, backpack: null },
    },
  };
}

function withArmor(armor: ItemInstance | null): InventoryUiState {
  return withEquipment(armor, null);
}

const HELMET_TACTICAL: ItemInstance = {
  instanceId: 'fixture-helmet-tactical',
  defId: 'equip_helmet_tactical',
  quantity: 1,
};
const GAS_MASK: ItemInstance = {
  instanceId: 'fixture-gas-mask',
  defId: 'equip_gas_mask',
  quantity: 1,
};
const ARMOR_HEAVY: ItemInstance = {
  instanceId: 'fixture-armor-heavy',
  defId: 'equip_body_armor_heavy',
  quantity: 1,
};
const ARMOR_TACTICAL: ItemInstance = {
  instanceId: 'fixture-armor-tactical',
  defId: 'equip_body_armor_tactical',
  quantity: 1,
};

interface HitPayload {
  targetId: string;
  damage: number;
}

const hits: HitPayload[] = [];

beforeEach(() => {
  gameBus.clear();
  hits.length = 0;
  gameBus.on('combat:hit', (payload) => {
    hits.push({ targetId: payload.targetId, damage: payload.damage });
  });
});

describe('resolvePlayerArmorReduction', () => {
  it('sem inventário publicado devolve 0', () => {
    expect(resolvePlayerArmorReduction(null)).toBe(0);
  });

  it('sem equipamento publicado devolve 0', () => {
    expect(resolvePlayerArmorReduction(fixtureInventoryState())).toBe(0);
  });

  it('armadura equipada devolve a fração do EquipmentDef (0,25)', () => {
    expect(resolvePlayerArmorReduction(withArmor(ARMOR_INSTANCE))).toBe(
      BODY_ARMOR_BASIC_REDUCTION,
    );
  });

  it('item fora do slot armor (cinto no lugar da armadura) devolve 0', () => {
    expect(resolvePlayerArmorReduction(withArmor(BELT_INSTANCE))).toBe(0);
  });

  it('defId desconhecido devolve 0', () => {
    const unknown: ItemInstance = {
      instanceId: 'fixture-unknown-armor',
      defId: 'equip_unknown_armor',
      quantity: 1,
    };

    expect(resolvePlayerArmorReduction(withArmor(unknown))).toBe(0);
  });
});

describe('resolvePlayerArmorReduction — armadura + capacete e gás (P2.1)', () => {
  it('soma armadura + capacete com clamp de 0,65', () => {
    expect(
      resolvePlayerArmorReduction(withEquipment(ARMOR_TACTICAL, HELMET_TACTICAL)),
    ).toBeCloseTo(BODY_ARMOR_TACTICAL_REDUCTION + HELMET_TACTICAL_REDUCTION, 10);
    expect(
      resolvePlayerArmorReduction(withEquipment(ARMOR_HEAVY, HELMET_TACTICAL)),
    ).toBeCloseTo(BODY_ARMOR_HEAVY_REDUCTION + HELMET_TACTICAL_REDUCTION, 10);
    expect(
      resolvePlayerArmorReduction(withEquipment(ARMOR_HEAVY, HELMET_TACTICAL)),
    ).toBeLessThanOrEqual(0.65);
  });

  it('resolve capacete e máscara separadamente; item errado no slot devolve 0', () => {
    expect(resolvePlayerHelmetReduction(withEquipment(null, HELMET_TACTICAL))).toBeCloseTo(
      HELMET_TACTICAL_REDUCTION,
      10,
    );
    expect(resolvePlayerHelmetReduction(withEquipment(HELMET_TACTICAL, null))).toBe(0);
    expect(resolvePlayerHelmetReduction(withEquipment(null, ARMOR_TACTICAL))).toBe(0);
    expect(resolvePlayerArmorReduction(withEquipment(HELMET_TACTICAL, HELMET_TACTICAL))).toBeCloseTo(
      HELMET_TACTICAL_REDUCTION,
      10,
    );
  });

  it('máscara de gás expõe resistência alta a gás; capacete tático não', () => {
    expect(resolvePlayerGasResistance(withEquipment(null, GAS_MASK))).toBe(
      GAS_MASK_GAS_RESISTANCE,
    );
    expect(resolvePlayerGasResistance(withEquipment(null, HELMET_TACTICAL))).toBe(0);
    expect(resolvePlayerGasResistance(withEquipment(null, null))).toBe(0);
    expect(resolvePlayerGasResistance(withEquipment(ARMOR_TACTICAL, null))).toBe(0);
  });
});

describe('CombatSystem — armadura reduz o dano hostil ao operador', () => {
  it('aplica 25% de redução no dano recebido e publica o valor efetivo', () => {
    const combat = new CombatSystem({
      getInventory: () => withArmor(ARMOR_INSTANCE),
    });
    const player = new FakeTarget('player', 'player', 100);

    combat.register(player);

    expect(combat.applyDamage(player, 20, 'scavenger')).toBe(true);
    expect(player.damageTaken).toBeCloseTo(15, 10);
    expect(player.hp).toBeCloseTo(85, 10);
    expect(hits).toEqual([{ targetId: 'player', damage: 15 }]);
  });

  it('sem armadura o dano chega inteiro', () => {
    const combat = new CombatSystem({
      getInventory: () => withArmor(null),
    });
    const player = new FakeTarget('player', 'player', 100);

    combat.register(player);
    combat.applyDamage(player, 20, 'scavenger');

    expect(player.damageTaken).toBe(20);
    expect(hits).toEqual([{ targetId: 'player', damage: 20 }]);
  });

  it('não reduz dano em alvos inimigos', () => {
    const combat = new CombatSystem({
      getInventory: () => withArmor(ARMOR_INSTANCE),
    });
    const scav = new FakeTarget('scav_1', 'scavenger', 100);

    combat.register(scav);
    combat.applyDamage(scav, 20, 'player');

    expect(scav.damageTaken).toBe(20);
    expect(hits).toEqual([{ targetId: 'scav_1', damage: 20 }]);
  });

  it('dano inválido/amigável é recusado antes da redução (sem hits)', () => {
    const combat = new CombatSystem({
      getInventory: () => withArmor(ARMOR_INSTANCE),
    });
    const player = new FakeTarget('player', 'player', 100);

    combat.register(player);

    expect(combat.applyDamage(player, 20, 'player')).toBe(false);
    expect(combat.applyDamage(player, 0, 'scavenger')).toBe(false);
    expect(combat.applyDamage(player, Number.NaN, 'corporate')).toBe(false);
    expect(player.damageTaken).toBe(0);
    expect(hits).toEqual([]);
  });

  it('o provider é lido a cada dano (equipar/desequipar reflete na hora)', () => {
    let armor: ItemInstance | null = null;
    const combat = new CombatSystem({ getInventory: () => withArmor(armor) });
    const player = new FakeTarget('player', 'player', 100);

    combat.register(player);
    combat.applyDamage(player, 20, 'scavenger');
    armor = ARMOR_INSTANCE;
    combat.applyDamage(player, 20, 'scavenger');

    expect(player.damageTaken).toBeCloseTo(35, 10);
    expect(hits.map((hit) => hit.damage)).toEqual([20, 15]);
  });
});


describe('CombatSystem — soma armadura + capacete e penetração única', () => {
  it('aplica a redução combinada (35% + 8% = 43%) no dano hostil', () => {
    const combat = new CombatSystem({
      getInventory: () => withEquipment(ARMOR_TACTICAL, HELMET_TACTICAL),
    });
    const player = new FakeTarget('player', 'player', 100);
    combat.register(player);

    expect(combat.applyDamage(player, 20, 'corporate')).toBe(true);
    expect(player.damageTaken).toBeCloseTo(20 * (1 - 0.43), 10);
    expect(hits.at(-1)?.damage).toBeCloseTo(11.4, 10);
  });

  it('penetração reduz uma única vez a fração total (não duplica armadura/capacete)', () => {
    const combat = new CombatSystem({
      getInventory: () => withEquipment(ARMOR_TACTICAL, HELMET_TACTICAL),
    });
    const player = new FakeTarget('player', 'player', 100);
    combat.register(player);

    combat.applyDamage(player, 20, 'corporate', 0.5);
    // (0.35 + 0.08) × (1 - 0.5) = 0.215; dano = 20 × 0.785 = 15.7.
    expect(player.damageTaken).toBeCloseTo(15.7, 10);
  });

  it('máscara de gás reduz 5% do dano físico mesmo sendo item de gás', () => {
    const combat = new CombatSystem({
      getInventory: () => withEquipment(null, GAS_MASK),
    });
    const player = new FakeTarget('player', 'player', 100);
    combat.register(player);

    combat.applyDamage(player, 20, 'scavenger');
    expect(player.damageTaken).toBeCloseTo(19, 10);
  });
});

describe('CombatSystem — durabilidade (WP2.1)', () => {
  it('redução da armadura e do capacete escala linearmente com a durabilidade', () => {
    const halfArmor = { ...ARMOR_INSTANCE, durability: 52 }; // max 105 → razão 52/105
    const zeroArmor = { ...ARMOR_INSTANCE, durability: 0 };
    const armorRatio = 52 / 105;
    expect(resolvePlayerArmorReduction(withArmor(halfArmor))).toBeCloseTo(
      BODY_ARMOR_BASIC_REDUCTION * armorRatio,
      10,
    );
    expect(resolvePlayerArmorReduction(withArmor(zeroArmor))).toBe(0);

    const halfHelmet = { ...HELMET_TACTICAL, durability: 35 }; // max 70 → 0.5
    expect(resolvePlayerHelmetReduction(withEquipment(null, halfHelmet))).toBeCloseTo(
      HELMET_TACTICAL_REDUCTION * 0.5,
      10,
    );
    expect(
      resolvePlayerArmorReduction(
        withEquipment(halfArmor, halfHelmet),
      ),
    ).toBeCloseTo(BODY_ARMOR_BASIC_REDUCTION * armorRatio + HELMET_TACTICAL_REDUCTION * 0.5, 10);
  });

  it('resistência a gás da máscara também cai com a durabilidade', () => {
    const halfMask = { ...GAS_MASK, durability: 30 }; // max 60 → 0.5
    expect(resolvePlayerGasResistance(withEquipment(null, halfMask))).toBeCloseTo(
      GAS_MASK_GAS_RESISTANCE * 0.5,
      10,
    );
    expect(
      resolvePlayerGasResistance(withEquipment(null, { ...GAS_MASK, durability: 0 })),
    ).toBe(0);
  });

  it('golpe com armadura desgastada reduz menos e publica equipment:wear proporcional', () => {
    const wear: Array<{ slot: string; instanceId: string; amount: number }> = [];
    const unsubscribe = gameBus.on('equipment:wear', (payload) => {
      wear.push(payload);
    });
    const halfArmor = { ...ARMOR_INSTANCE, durability: 52 };
    const combat = new CombatSystem({
      getInventory: () => withArmor(halfArmor),
    });
    const player = new FakeTarget('player', 'player', 100);
    combat.register(player);

    // 25% × (52/105) ≈ 12,38% → dano ≈ 17,52, absorvido ≈ 2,476 → desgaste ceil(2,476 × 1,6) = 4.
    const expectedAbsorbed = 20 * 0.25 * (52 / 105);
    combat.applyDamage(player, 20, 'scavenger');
    expect(player.damageTaken).toBeCloseTo(20 - expectedAbsorbed, 10);
    expect(wear).toEqual([
      { slot: 'armor', instanceId: ARMOR_INSTANCE.instanceId, amount: 4 },
    ]);
    unsubscribe();
  });

  it('armadura com durabilidade 0 não reduz e não gera desgaste', () => {
    const wear: unknown[] = [];
    const unsubscribe = gameBus.on('equipment:wear', (payload) => {
      wear.push(payload);
    });
    const zeroArmor = { ...ARMOR_INSTANCE, durability: 0 };
    const combat = new CombatSystem({
      getInventory: () => withArmor(zeroArmor),
    });
    const player = new FakeTarget('player', 'player', 100);
    combat.register(player);

    expect(combat.applyDamage(player, 20, 'scavenger')).toBe(true);
    expect(player.damageTaken).toBe(20);
    expect(wear).toEqual([]);
    unsubscribe();
  });
});
