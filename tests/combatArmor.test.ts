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
import { BODY_ARMOR_BASIC_REDUCTION } from '../src/shared/items';
import type { ItemInstance } from '../src/shared/items';
import type { Damageable } from '../src/shared/ports';
import type { InventoryUiState, Vec2 } from '../src/shared/state';
import {
  CombatSystem,
  resolvePlayerArmorReduction,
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

function withArmor(armor: ItemInstance | null): InventoryUiState {
  const base = fixtureInventoryState();

  return {
    ...base,
    loadout: {
      ...base.loadout,
      equipment: { armor, belt: null, backpack: null },
    },
  };
}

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
