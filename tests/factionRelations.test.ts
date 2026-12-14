import { beforeEach, describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import type { Damageable } from '../src/shared/ports';
import type { Vec2 } from '../src/shared/state';
import { CombatSystem, type CombatDeathInfo } from '../src/game/systems/CombatSystem';
import { FactionSystem } from '../src/game/systems/FactionSystem';

class FakeTarget implements Damageable {
  readonly id: string;
  readonly faction: FactionId;
  readonly center: Vec2;
  readonly deathInfo?: CombatDeathInfo;

  hp: number;
  damageTaken = 0;

  constructor(
    id: string,
    faction: FactionId,
    x: number,
    y: number,
    hp = 50,
    deathInfo?: CombatDeathInfo,
  ) {
    this.id = id;
    this.faction = faction;
    this.center = { x, y };
    this.hp = hp;
    this.deathInfo = deathInfo;
  }

  takeDamage(amount: number): void {
    this.damageTaken += amount;
    this.hp = Math.max(0, this.hp - amount);
  }

  isAlive(): boolean {
    return this.hp > 0;
  }
}

interface HitPayload {
  targetId: string;
  damage: number;
  x: number;
  y: number;
}

interface DeathPayload {
  archetypeId: string;
  x: number;
  y: number;
  seed: number;
}

const hits: HitPayload[] = [];
const deaths: DeathPayload[] = [];

beforeEach(() => {
  gameBus.clear();
  hits.length = 0;
  deaths.length = 0;

  gameBus.on('combat:hit', (payload) => {
    hits.push(payload);
  });
  gameBus.on('enemy:died', (payload) => {
    deaths.push(payload);
  });
});

describe('FactionSystem', () => {
  const factions = new FactionSystem();

  it('expõe a matriz 4×4: mesma facção amigável, demais hostis (inclui mutantes)', () => {
    const ids: readonly FactionId[] = ['player', 'scavenger', 'corporate', 'mutant'];

    for (const source of ids) {
      for (const target of ids) {
        expect(factions.getRelation(source, target)).toBe(
          source === target ? 'friendly' : 'hostile',
        );
        expect(factions.isHostile(source, target)).toBe(source !== target);
        expect(factions.canDamage(source, target)).toBe(source !== target);
      }
    }
  });

  it('mutantes atacam e são atacados por todas as facções humanas', () => {
    const player = new FakeTarget('player', 'player', 10, 0);
    const scav = new FakeTarget('scav', 'scavenger', 20, 0);
    const corp = new FakeTarget('corp', 'corporate', 30, 0);
    const mutantA = new FakeTarget('mut_a', 'mutant', 40, 0);
    const mutantB = new FakeTarget('mut_b', 'mutant', 50, 0);

    expect(
      factions.filterHostiles('mutant', [player, scav, corp, mutantA, mutantB]),
    ).toEqual([player, scav, corp]);
    expect(
      factions.filterHostiles('player', [player, scav, corp, mutantA]),
    ).toEqual([scav, corp, mutantA]);
    expect(factions.isHostile('mutant', 'mutant')).toBe(false);
  });

  it('filtra somente alvos hostis e vivos', () => {
    const player = new FakeTarget('player', 'player', 10, 0);
    const scav = new FakeTarget('scav', 'scavenger', 20, 0);
    const corp = new FakeTarget('corp', 'corporate', 30, 0);
    const deadCorp = new FakeTarget('dead_corp', 'corporate', 5, 0, 0);

    expect(factions.filterHostiles('scavenger', [player, scav, corp, deadCorp]))
      .toEqual([player, corp]);
    expect(factions.filterHostiles('player', [player, scav, corp])).toEqual([
      scav,
      corp,
    ]);
  });

  it('escolhe o hostil vivo mais próximo dentro do alcance', () => {
    const player = new FakeTarget('player', 'player', 100, 0);
    const corp = new FakeTarget('corp', 'corporate', 50, 0);
    const scavFriend = new FakeTarget('scav_friend', 'scavenger', 5, 0);
    const deadCorp = new FakeTarget('dead_corp', 'corporate', 2, 0, 0);

    expect(
      factions.findNearestHostile(
        'scavenger',
        { x: 0, y: 0 },
        [player, corp, scavFriend, deadCorp],
      )?.id,
    ).toBe('corp');

    expect(
      factions.findNearestHostile(
        'scavenger',
        { x: 0, y: 0 },
        [player, corp],
        40,
      ),
    ).toBeNull();
  });

  it('empate de distância é determinístico por id', () => {
    const z = new FakeTarget('corp_z', 'corporate', 100, 0);
    const a = new FakeTarget('corp_a', 'corporate', -100, 0);

    expect(
      factions.findNearestHostile('player', { x: 0, y: 0 }, [z, a])?.id,
    ).toBe('corp_a');
    expect(
      factions.findNearestHostile('player', { x: 0, y: 0 }, [a, z])?.id,
    ).toBe('corp_a');
  });
});

describe('CombatSystem', () => {
  it('aplica dano só entre facções hostis e publica combat:hit', () => {
    const combat = new CombatSystem();
    const player = new FakeTarget('player', 'player', 10, 20, 100);
    const scav = new FakeTarget('scav_1', 'scavenger', 50, 60, 45);
    const corp = new FakeTarget('corp_1', 'corporate', 80, 90, 85);

    combat.register(player);
    combat.register(scav);
    combat.register(corp);

    expect(combat.applyDamage(scav, 10, 'player')).toBe(true);
    expect(scav.hp).toBe(35);
    expect(hits).toEqual([
      { targetId: 'scav_1', damage: 10, x: 50, y: 60 },
    ]);

    expect(combat.applyDamage(scav, 10, 'scavenger')).toBe(false);
    expect(combat.applyDamage(scav, 0, 'player')).toBe(false);
    expect(combat.applyDamage(scav, Number.NaN, 'player')).toBe(false);
    expect(scav.hp).toBe(35);
    expect(hits).toHaveLength(1);

    expect(combat.applyDamage(corp, 5, 'player')).toBe(true);
    expect(combat.applyDamage(player, 7, 'corporate')).toBe(true);
    expect(player.hp).toBe(93);
    expect(hits).toHaveLength(3);

    const mutant = new FakeTarget('mut_1', 'mutant', 90, 90, 60);
    combat.register(mutant);
    expect(combat.applyDamage(mutant, 10, 'player')).toBe(true);
    expect(combat.applyDamage(mutant, 10, 'scavenger')).toBe(true);
    expect(combat.applyDamage(mutant, 10, 'corporate')).toBe(true);
    expect(combat.applyDamage(mutant, 10, 'mutant')).toBe(false);
    expect(mutant.hp).toBe(30);
    expect(combat.applyDamage(player, 10, 'mutant')).toBe(true);
    expect(player.hp).toBe(83);
  });

  it('aplica armadura própria do arquétipo (heavy/boss) e penetração', () => {
    const combat = new CombatSystem();
    const heavy = new FakeTarget('heavy_1', 'corporate', 10, 10, 200) as FakeTarget & {
      archetype: { damageReduction: number };
    };
    heavy.archetype = { damageReduction: 0.35 };
    combat.register(heavy);

    expect(combat.applyDamage(heavy, 20, 'player')).toBe(true);
    expect(heavy.damageTaken).toBeCloseTo(13, 6);
    expect(heavy.hp).toBeCloseTo(187, 6);

    const heavy2 = new FakeTarget('heavy_2', 'corporate', 10, 10, 200) as FakeTarget & {
      archetype: { damageReduction: number };
    };
    heavy2.archetype = { damageReduction: 0.35 };
    combat.register(heavy2);
    expect(combat.applyDamage(heavy2, 20, 'player', 0.5)).toBe(true);
    expect(heavy2.damageTaken).toBeCloseTo(16.5, 6);
  });

  it('emite extraLoot de morte quando o inimigo carrega loot saqueado', () => {
    const combat = new CombatSystem();
    const scav = new FakeTarget(
      'scav_loot',
      'scavenger',
      20,
      30,
      5,
      { archetypeId: 'scavenger', seed: 77 },
    ) as FakeTarget & { carriedLoot: { defId: string; quantity: number }[] };
    scav.carriedLoot = [{ defId: 'loot_electronics', quantity: 1 }];
    combat.register(scav);

    expect(combat.applyDamage(scav, 5, 'player')).toBe(true);
    expect(deaths).toEqual([
      {
        archetypeId: 'scavenger',
        x: 20,
        y: 30,
        seed: 77,
        extraLoot: [{ defId: 'loot_electronics', quantity: 1 }],
      },
    ]);
  });

  it('respeita o registro: applyDamageById falha para id desconhecido', () => {
    const combat = new CombatSystem();
    const scav = new FakeTarget('scav_1', 'scavenger', 50, 60, 45);

    combat.register(scav);
    expect(combat.getTarget('scav_1')).toBe(scav);
    expect(combat.getTargets()).toEqual([scav]);
    expect(combat.applyDamageById('scav_1', 5, 'player')).toBe(true);
    expect(combat.applyDamageById('missing', 5, 'player')).toBe(false);

    expect(combat.unregister('scav_1')).toBe(true);
    expect(combat.unregister('scav_1')).toBe(false);
    expect(combat.applyDamageById('scav_1', 5, 'player')).toBe(false);
  });

  it('emite enemy:died uma única vez com posição e seed determinística', () => {
    const combat = new CombatSystem();
    const corp = new FakeTarget(
      'corp_3',
      'corporate',
      2300,
      1200,
      10,
      { archetypeId: 'corporate', seed: 424242 },
    );

    combat.register(corp);

    expect(combat.applyDamage(corp, 10, 'player')).toBe(true);
    expect(corp.isAlive()).toBe(false);
    expect(hits).toEqual([
      { targetId: 'corp_3', damage: 10, x: 2300, y: 1200 },
    ]);
    expect(deaths).toEqual([
      { archetypeId: 'corporate', x: 2300, y: 1200, seed: 424242 },
    ]);

    // Segundo dano em alvo morto não reemite nada.
    expect(combat.applyDamage(corp, 10, 'player')).toBe(false);
    expect(deaths).toHaveLength(1);
    expect(combat.getTargets()).toEqual([]);
  });

  it('não emite enemy:died para alvo sem deathInfo (jogador)', () => {
    const combat = new CombatSystem();
    const player = new FakeTarget('player', 'player', 10, 20, 5);

    combat.register(player);

    expect(combat.applyDamage(player, 5, 'scavenger')).toBe(true);
    expect(player.isAlive()).toBe(false);
    expect(hits).toHaveLength(1);
    expect(deaths).toEqual([]);
  });

  it('clear remove registros e permite reutilizar ids', () => {
    const combat = new CombatSystem();
    const first = new FakeTarget('scav_1', 'scavenger', 0, 0, 10);
    const second = new FakeTarget('scav_1', 'scavenger', 0, 0, 10);

    combat.register(first);
    combat.register(second);
    expect(combat.getTarget('scav_1')).toBe(second);

    combat.clear();
    expect(combat.getTargets()).toEqual([]);
  });
});
