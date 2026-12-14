import { describe, expect, it } from 'vitest';
import {
  ARENA_PERKS,
  ARENA_WORLD,
  advanceArenaBurn,
  applyArenaPerk,
  createArenaBurnState,
  arenaInterWaveDrop,
  arenaModifiers,
  arenaReward,
  arenaWaveReward,
  arenaXpFor,
  countArenaPasses,
  createInactiveArenaState,
  isArenaPerkId,
  normalizeArenaPerkCounts,
  resolveArenaGateDecision,
  rollArenaPerkChoices,
  waveComposition,
  waveEnemyCounts,
  type ArenaPerkCounts,
} from '../src/shared/arenaMath';
import { xpForRun } from '../src/shared/skills';
import { effectiveWeaponStats } from '../src/shared/weaponMath';
import { WEAPON_DEFS } from '../src/shared/weapons';

function countBy(
  spawns: readonly { archetypeId: string }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const spawn of spawns) {
    counts[spawn.archetypeId] = (counts[spawn.archetypeId] ?? 0) + 1;
  }
  return counts;
}

describe('arenaMath — ondas e spawns determinísticos', () => {
  it('compõe ondas crescentes 1..5 com os arquétipos esperados', () => {
    expect(countBy(waveComposition(1, 42).spawns)).toEqual({ scavenger: 3 });
    expect(countBy(waveComposition(2, 42).spawns)).toEqual({
      scavenger: 3,
      corporate: 2,
    });
    expect(countBy(waveComposition(3, 42).spawns)).toEqual({
      scavenger: 2,
      corporate: 2,
      mutant_stalker: 2,
    });
    expect(countBy(waveComposition(4, 42).spawns)).toEqual({
      scavenger: 2,
      corporate: 2,
      mutant_stalker: 2,
      mutant_brute: 2,
    });
    const wave5 = countBy(waveComposition(5, 42).spawns);
    expect(wave5).toMatchObject({
      scavenger: 2,
      corporate: 2,
      mutant_stalker: 2,
      mutant_brute: 1,
      heavy: 1,
    });
  });

  it('loop 6+ escala a composição e respeita o teto suave de spawns', () => {
    const wave5Total = waveComposition(5, 7).spawns.length;
    const wave6Total = waveComposition(6, 7).spawns.length;
    const wave7Total = waveComposition(7, 7).spawns.length;
    expect(wave6Total).toBeGreaterThan(wave5Total);
    expect(wave7Total).toBeGreaterThan(wave6Total);
    expect(waveComposition(6, 7).spawns.some((s) => s.archetypeId === 'heavy')).toBe(
      true,
    );
    // Cap suave: ondas muito altas ficam com a mesma composição do teto.
    expect(waveEnemyCounts(30)).toEqual(waveEnemyCounts(12));
    expect(waveComposition(30, 7).spawns.length).toBeLessThanOrEqual(32);
  });

  it('é determinística por seed e varia layout/ordem com outra seed', () => {
    const a = waveComposition(4, 20261214);
    const b = waveComposition(4, 20261214);
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));

    const c = waveComposition(4, 20261215);
    expect(JSON.stringify(c)).not.toEqual(JSON.stringify(a));

    // Composição de arquétipos independe da seed.
    expect(countBy(a.spawns)).toEqual(countBy(c.spawns));
  });

  it('spawns laterais são telegrafados, únicos e dentro da arena', () => {
    const plan = waveComposition(6, 99);
    expect(plan.spawns.length).toBeGreaterThan(0);
    const ids = new Set(plan.spawns.map((spawn) => spawn.id));
    expect(ids.size).toBe(plan.spawns.length);
    expect(plan.spawns.some((spawn) => spawn.side === 'left')).toBe(true);
    expect(plan.spawns.some((spawn) => spawn.side === 'right')).toBe(true);

    for (const spawn of plan.spawns) {
      expect(spawn.telegraphMs).toBeGreaterThanOrEqual(600);
      expect(spawn.telegraphMs).toBeLessThan(900);
      expect(spawn.delayMs).toBe(spawn.order * 160);
      expect(spawn.x).toBeGreaterThan(ARENA_WORLD.wallWidth);
      expect(spawn.x).toBeLessThan(ARENA_WORLD.width - ARENA_WORLD.wallWidth);
      expect(spawn.y).toBeLessThanOrEqual(ARENA_WORLD.floorTop);
      expect(spawn.x).toBeGreaterThanOrEqual(spawn.patrolMinX);
      expect(spawn.x).toBeLessThanOrEqual(spawn.patrolMaxX);
      expect(spawn.facing).toBe(spawn.side === 'left' ? 1 : -1);
      expect(Number.isInteger(spawn.deathSeed)).toBe(true);
    }
  });
});

describe('arenaMath — recompensas acumuladas, drops e XP', () => {
  it('prêmio por onda cresce e a onda 5 concede item raro', () => {
    expect(arenaWaveReward(1)).toEqual({
      credits: 40,
      items: [{ defId: 'loot_scrap', quantity: 1 }],
    });
    expect(arenaWaveReward(0)).toEqual({ credits: 0, items: [] });
    expect(arenaWaveReward(2).credits).toBeGreaterThan(arenaWaveReward(1).credits);
    const wave5 = arenaWaveReward(5);
    expect(wave5.credits).toBe(80);
    expect(wave5.items).toEqual(
      expect.arrayContaining([{ defId: 'mod_optic', quantity: 1 }]),
    );
    expect(arenaWaveReward(6).credits).toBeGreaterThan(arenaWaveReward(5).credits);
  });

  it('arenaReward(5) soma créditos e materiais das ondas 1..5', () => {
    const reward = arenaReward(5);
    expect(reward.credits).toBe(40 + 50 + 60 + 70 + 80);
    const byDef = new Map(reward.items.map((item) => [item.defId, item.quantity]));
    expect(byDef.get('loot_scrap')).toBe(7);
    expect(byDef.get('loot_medsupplies')).toBe(3);
    expect(byDef.get('loot_electronics')).toBe(2);
    expect(byDef.get('item_medkit')).toBe(1);
    expect(byDef.get('mod_optic')).toBe(1);
    expect(reward.items.map((item) => item.defId)).toEqual([
      'item_medkit',
      'loot_electronics',
      'loot_medsupplies',
      'loot_scrap',
      'mod_optic',
    ]);
    expect(arenaReward(0)).toEqual({ credits: 0, items: [] });
    expect(arenaReward(6).credits).toBeGreaterThan(reward.credits);
  });

  it('drops instantâneos entre ondas curam e fornecem munição escalada', () => {
    const wave1 = arenaInterWaveDrop(1);
    expect(wave1.heal).toBe(20);
    expect(wave1.ammo).toEqual({
      '9mm': 30,
      '12g': 8,
      '5.56': 24,
      '7.62': 16,
      '40mm': 2,
    });
    const wave5 = arenaInterWaveDrop(5);
    expect(wave5.heal).toBe(20);
    expect(wave5.ammo['9mm']).toBeGreaterThan(wave1.ammo['9mm']);
    expect(wave5.ammo['40mm']).toBeGreaterThan(wave1.ammo['40mm']);
  });

  it('XP de sessão usa xpForRun com arenaWaves (extração total, morte parcial)', () => {
    expect(
      arenaXpFor({ outcome: 'extracted', wavesCleared: 5, kills: 7 }),
    ).toBe(100 + 5 * 15 + 7 * 8);
    expect(arenaXpFor({ outcome: 'dead', wavesCleared: 5, kills: 7 })).toBe(
      5 * 10 + 7 * 3,
    );
    expect(
      arenaXpFor({ outcome: 'extracted', wavesCleared: 0, kills: 0 }),
    ).toBe(100);
    expect(arenaXpFor({ outcome: 'dead', wavesCleared: 0, kills: 0 })).toBe(0);
    expect(
      arenaXpFor({ outcome: 'extracted', wavesCleared: 5, kills: 7 }),
    ).toBe(
      xpForRun({ outcome: 'extracted', arenaWaves: 5, kills: 7 }),
    );
    // Entradas inválidas não geram NaN/negativo.
    expect(arenaXpFor({ outcome: 'dead', wavesCleared: -3, kills: -1 })).toBe(0);
  });
});

describe('arenaMath — perks roguelike e efeitos reais', () => {
  it('aplica acúmulos respeitando o teto e normaliza entradas', () => {
    let counts: ArenaPerkCounts = {};
    for (let index = 0; index < 5; index += 1) {
      counts = applyArenaPerk(counts, 'fire_rate');
      counts = applyArenaPerk(counts, 'incendiary');
    }
    expect(counts.fire_rate).toBe(3);
    expect(counts.incendiary).toBe(1);
    expect(normalizeArenaPerkCounts({ fire_rate: 9, max_hp: 1.8, junk: 4 })).toEqual({
      fire_rate: 3,
      max_hp: 1,
    });
    expect(isArenaPerkId('fire_rate')).toBe(true);
    expect(isArenaPerkId('invalido')).toBe(false);
  });

  it('modificadores neutros e acumulados coincidem com a descrição dos perks', () => {
    const neutral = arenaModifiers({});
    expect(neutral.fireRateMultiplier).toBe(1);
    expect(neutral.maxHpBonus).toBe(0);
    expect(neutral.incendiary).toBe(false);

    const oneEach: ArenaPerkCounts = {
      fire_rate: 1,
      max_hp: 1,
      incendiary: 1,
      fast_reload: 1,
      speed: 1,
      damage: 1,
    };
    const mods = arenaModifiers(oneEach);
    expect(mods.fireRateMultiplier).toBeCloseTo(1.2, 10);
    expect(mods.maxHpBonus).toBe(25);
    expect(mods.reloadTimeMultiplier).toBeCloseTo(0.75, 10);
    expect(mods.moveSpeedMultiplier).toBeCloseTo(1.15, 10);
    expect(mods.damageMultiplier).toBeCloseTo(1.1, 10);
    expect(mods.incendiary).toBe(true);
    expect(mods.burnDamagePerTick).toBe(4);
    expect(mods.burnTicks).toBe(4);
    expect(mods.burnIntervalMs).toBe(400);

    // Munição incendiária: estado puro dispara 4 ticks de 4 de dano a cada 400 ms.
    expect(createArenaBurnState(neutral)).toBeNull();
    const burn = createArenaBurnState(mods);
    expect(burn).toEqual({ ticksLeft: 4, timerMs: 400, damage: 4 });
    const first = advanceArenaBurn(burn!, 400);
    expect(first.ticks).toBe(1);
    expect(first.damage).toBe(4);
    expect(first.next).toEqual({ ticksLeft: 3, timerMs: 400, damage: 4 });
    const burst = advanceArenaBurn(burn!, 1600);
    expect(burst.ticks).toBe(4);
    expect(burst.next).toBeNull();

    const maxed = arenaModifiers({
      fire_rate: 3,
      max_hp: 4,
      fast_reload: 2,
      speed: 3,
      damage: 3,
    });
    expect(maxed.fireRateMultiplier).toBeCloseTo(1.6, 10);
    expect(maxed.maxHpBonus).toBe(100);
    expect(maxed.reloadTimeMultiplier).toBeCloseTo(0.5, 10);
    expect(maxed.moveSpeedMultiplier).toBeCloseTo(1.45, 10);
    expect(maxed.damageMultiplier).toBeCloseTo(1.3, 10);
  });

  it('perks alteram effectiveWeaponStats (cadência, recarga e dano)', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const base = effectiveWeaponStats(pistol, {});
    const mods = arenaModifiers({
      fire_rate: 1,
      fast_reload: 1,
      damage: 1,
    });
    const boosted = effectiveWeaponStats(pistol, {}, undefined, undefined, {
      fireRateMultiplier: mods.fireRateMultiplier,
      reloadMultiplier: mods.reloadTimeMultiplier,
      damageMultiplier: mods.damageMultiplier,
    });
    expect(boosted.rpm).toBeCloseTo(base.rpm * 1.2, 8);
    expect(boosted.reloadMs).toBeCloseTo(base.reloadMs * 0.75, 8);
    expect(boosted.damage).toBeCloseTo(base.damage * 1.1, 8);
  });

  it('sorteia 3 perks distintos de forma determinística e exclui os maximizados', () => {
    expect(ARENA_PERKS).toHaveLength(6);
    const a = rollArenaPerkChoices(42, 1, {});
    const b = rollArenaPerkChoices(42, 1, {});
    expect(a).toEqual(b);
    expect(a).toHaveLength(3);
    expect(new Set(a).size).toBe(3);
    for (const id of a) {
      expect(isArenaPerkId(id)).toBe(true);
    }

    const withoutFireRate = rollArenaPerkChoices(42, 1, { fire_rate: 3 });
    expect(withoutFireRate).not.toContain('fire_rate');

    const allMaxed: ArenaPerkCounts = {
      fire_rate: 3,
      max_hp: 4,
      incendiary: 1,
      fast_reload: 2,
      speed: 3,
      damage: 3,
    };
    expect(rollArenaPerkChoices(42, 9, allMaxed)).toEqual([]);
  });
});

describe('arenaMath — portão, passe e estado inicial', () => {
  it('resolve o Portão da Arena por Ala 3 + passe na Stash/Mochila', () => {
    expect(resolveArenaGateDecision({ unlocked: [1] }, 3)).toBe('locked');
    expect(resolveArenaGateDecision({ unlocked: [1, 2] }, 3)).toBe('locked');
    expect(resolveArenaGateDecision({ unlocked: [1, 2, 3] }, 0)).toBe('no-pass');
    expect(resolveArenaGateDecision({ unlocked: [1, 2, 3] }, 1)).toBe('enter');
    expect(resolveArenaGateDecision(undefined, 1)).toBe('locked');
  });

  it('conta passes apenas nas grades informadas (Stash + Mochila)', () => {
    const grid = (defIds: string[]) => ({
      items: defIds.map((defId, index) => ({
        instance: { instanceId: `i${index}`, defId, quantity: 1 },
      })),
    });
    expect(countArenaPasses(grid(['item_arena_pass', 'loot_scrap']), grid([]))).toBe(1);
    expect(
      countArenaPasses(grid([]), grid(['item_arena_pass', 'item_arena_pass'])),
    ).toBe(2);
    expect(countArenaPasses(null, null)).toBe(0);
  });

  it('estado inativo padrão é consistente', () => {
    const state = createInactiveArenaState();
    expect(state.active).toBe(false);
    expect(state.phase).toBe('idle');
    expect(state.wave).toBe(0);
    expect(state.reward).toEqual({ credits: 0, items: [] });
  });
});
