import { describe, expect, it } from 'vitest';
import { NoiseSystem } from '../src/game/systems/NoiseSystem';
import type { GameBus } from '../src/shared/gameBus';
import {
  NEUTRAL_SKILL_MODIFIERS,
  SKILL_BRANCHES,
  SKILL_MAX_LEVEL,
  SKILL_NODES,
  XP_REWARDS,
  allocateSkill,
  applyXp,
  canAllocate,
  createDefaultProgression,
  createEmptyAllocations,
  getSkillNode,
  isSkillNodeId,
  levelForXp,
  normalizeProgression,
  respecCostCr,
  respecSkills,
  skillModifiers,
  skillNodeState,
  xpForLevel,
  xpForRun,
  xpProgress,
  xpToNextLevel,
  type Progression,
  type SkillNodeId,
} from '../src/shared/skills';

function withXp(xp: number): Progression {
  return applyXp(createDefaultProgression(), xp).progress;
}

function withAllocated(...nodes: SkillNodeId[]): Progression {
  let progress = withXp(100_000);
  for (const node of nodes) {
    progress = allocateSkill(progress, node);
  }
  return progress;
}

describe('skills — curva de níveis 1–15', () => {
  it('define a curva limpa 100 + (L−1)×50 e os limiares acumulados', () => {
    expect(SKILL_MAX_LEVEL).toBe(15);
    expect(xpToNextLevel(1)).toBe(100);
    expect(xpToNextLevel(2)).toBe(150);
    expect(xpToNextLevel(14)).toBe(750);
    expect(xpToNextLevel(15)).toBe(0);
    expect(xpToNextLevel(0)).toBe(0);

    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(250);
    expect(xpForLevel(4)).toBe(450);
    expect(xpForLevel(5)).toBe(700);
    expect(xpForLevel(10)).toBe(2700);
    expect(xpForLevel(15)).toBe(5950);
  });

  it('deriva o nível do XP total e satura em 15', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(249)).toBe(2);
    expect(levelForXp(250)).toBe(3);
    expect(levelForXp(5950)).toBe(15);
    expect(levelForXp(999_999)).toBe(15);
    expect(levelForXp(Number.NaN)).toBe(1);
    expect(levelForXp(-10)).toBe(1);
  });

  it('xpProgress devolve barra coerente em nível intermediário e máximo', () => {
    const mid = xpProgress(withXp(180));
    expect(mid.level).toBe(2);
    expect(mid.xpInLevel).toBe(80);
    expect(mid.xpForNext).toBe(150);
    expect(mid.ratio).toBeCloseTo(80 / 150, 10);
    expect(mid.maxLevel).toBe(false);

    const max = xpProgress(withXp(6000));
    expect(max.level).toBe(15);
    expect(max.maxLevel).toBe(true);
    expect(max.ratio).toBe(1);
    expect(max.nextLevelXp).toBeNull();
  });
});

describe('skills — pontos e aplicação de XP', () => {
  it('nível 1 nasce com 1 ponto, 0 XP e nenhum nó alocado', () => {
    const progress = createDefaultProgression();
    expect(progress).toEqual({
      xp: 0,
      level: 1,
      unspentPoints: 1,
      allocated: createEmptyAllocations(),
    });
  });

  it('applyXp é puro, acumula XP e concede +1 ponto por nível ganho', () => {
    const before = createDefaultProgression();
    const result = applyXp(before, 450);

    expect(before.xp).toBe(0);
    expect(before.level).toBe(1);
    expect(result.xpGained).toBe(450);
    expect(result.levelBefore).toBe(1);
    expect(result.levelAfter).toBe(4);
    expect(result.pointsGained).toBe(3);
    expect(result.leveledUp).toBe(true);
    expect(result.progress.xp).toBe(450);
    expect(result.progress.level).toBe(4);
    expect(result.progress.unspentPoints).toBe(4);
  });

  it('sanitiza XP inválido/negativo e não passa de 15 sem pontos extras', () => {
    const base = withXp(5950);
    expect(base.level).toBe(15);
    expect(base.unspentPoints).toBe(15);

    const overflow = applyXp(base, 10_000);
    expect(overflow.levelAfter).toBe(15);
    expect(overflow.pointsGained).toBe(0);
    expect(overflow.leveledUp).toBe(false);
    expect(overflow.progress.xp).toBe(15_950);
    expect(overflow.progress.unspentPoints).toBe(15);

    expect(applyXp(createDefaultProgression(), -50).xpGained).toBe(0);
    expect(applyXp(createDefaultProgression(), Number.NaN).progress.xp).toBe(0);
    expect(applyXp(createDefaultProgression(), 12.9).xpGained).toBe(12);
  });

  it('o total de pontos no nível 15 permite alocar os 12 nós', () => {
    let progress = withXp(5950);
    for (const node of SKILL_NODES) {
      expect(canAllocate(progress, node.id)).toBe(true);
      progress = allocateSkill(progress, node.id);
    }
    expect(Object.values(progress.allocated).filter((rank) => rank === 1)).toHaveLength(12);
    expect(progress.unspentPoints).toBe(3);
  });
});

describe('skills — XP por fontes de run', () => {
  it('extração paga base, abates, loot, salas, chefe e ondas da Arena', () => {
    expect(
      xpForRun({
        outcome: 'extracted',
        cause: 'extraction',
        kills: 5,
        carried: { value: 340 },
        roomsVisited: 4,
        bossKilled: true,
        arenaWaves: 3,
      }),
    ).toBe(
      XP_REWARDS.extractionBase +
        5 * XP_REWARDS.kill +
        Math.floor(340 / XP_REWARDS.lootValueDivisor) +
        4 * XP_REWARDS.roomVisited +
        XP_REWARDS.bossKilled +
        3 * XP_REWARDS.arenaWave,
    );
    expect(
      xpForRun({
        outcome: 'extracted',
        cause: 'extraction',
        kills: 5,
        carried: { value: 340 },
        roomsVisited: 4,
        bossKilled: true,
        arenaWaves: 3,
      }),
    ).toBe(323);
  });

  it('aceita stats mínimos e deixe arenaWaves opcional', () => {
    expect(
      xpForRun({ outcome: 'extracted', cause: 'extraction', kills: 0, carried: null }),
    ).toBe(100);
    expect(xpForRun({ outcome: 'extracted', arenaWaves: 2 })).toBe(130);
    expect(xpForRun({ outcome: 'extracted', kills: 1, carried: { value: 9 } })).toBe(109);
  });

  it('morte/timeout dão XP parcial sem base, loot ou bônus de chefe', () => {
    const partial = xpForRun({
      outcome: 'dead',
      cause: 'killed',
      kills: 2,
      carried: { value: 9999 },
      roomsVisited: 3,
      bossKilled: true,
      arenaWaves: 2,
    });
    expect(partial).toBe(
      2 * XP_REWARDS.killOnDeath +
        3 * XP_REWARDS.roomVisitedOnDeath +
        2 * XP_REWARDS.arenaWaveOnDeath,
    );
    expect(partial).toBe(32);
    expect(xpForRun({ outcome: 'dead', cause: 'timeout' })).toBe(0);
  });

  it('sanitiza contadores inválidos/negativos', () => {
    expect(
      xpForRun({
        outcome: 'extracted',
        kills: -10,
        carried: { value: -50 },
        roomsVisited: Number.NaN,
        arenaWaves: -2,
      }),
    ).toBe(100);
  });
});

describe('skills — árvore de 3 ramos × 4 nós', () => {
  it('expõe 3 ramos, 12 nós com ícone/custo e cadeia de pré-requisitos', () => {
    expect(SKILL_BRANCHES.map((branch) => branch.id)).toEqual([
      'combat',
      'logistics',
      'survival',
    ]);
    expect(SKILL_BRANCHES.map((branch) => branch.icon)).toEqual([
      'icon_skill_combat',
      'icon_skill_logistics',
      'icon_skill_survival',
    ]);
    expect(SKILL_NODES).toHaveLength(12);
    expect(new Set(SKILL_NODES.map((node) => node.id)).size).toBe(12);
    for (const branch of SKILL_BRANCHES) {
      const nodes = SKILL_NODES.filter((node) => node.branch === branch.id);
      expect(nodes).toHaveLength(4);
      for (const node of nodes) {
        expect(node.icon).toBe(branch.icon);
        expect(node.iconKey).toBe(branch.icon);
        expect(node.cost).toBe(1);
        expect(node.name.length).toBeGreaterThan(0);
        expect(node.description.length).toBeGreaterThan(0);
      }
    }
    expect(getSkillNode('combat_reload')?.requires).toEqual([]);
    expect(getSkillNode('combat_recoil')?.requires).toEqual(['combat_reload']);
    expect(getSkillNode('logistics_sell')?.requires).toEqual(['logistics_capacity']);
    expect(getSkillNode('survival_resilience')?.requires).toEqual([
      'survival_stealth',
    ]);
    expect(isSkillNodeId('combat_reload')).toBe(true);
    expect(isSkillNodeId('node_inexistente')).toBe(false);
  });

  it('respeita pré-requisitos, rank único e falta de pontos', () => {
    let progress = createDefaultProgression();
    expect(skillNodeState(progress, 'combat_reload')).toBe('available');
    expect(skillNodeState(progress, 'combat_recoil')).toBe('locked');
    expect(canAllocate(progress, 'combat_recoil')).toBe(false);
    expect(allocateSkill(progress, 'combat_recoil')).toBe(progress);
    expect(allocateSkill(progress, 'nao_existe' as SkillNodeId)).toBe(progress);

    const before = progress;
    progress = allocateSkill(progress, 'combat_reload');
    expect(before.unspentPoints).toBe(1);
    expect(before.allocated.combat_reload).toBe(0);
    expect(progress.allocated.combat_reload).toBe(1);
    expect(progress.unspentPoints).toBe(0);
    expect(skillNodeState(progress, 'combat_reload')).toBe('allocated');
    expect(skillNodeState(progress, 'combat_recoil')).toBe('no-points');
    expect(canAllocate(progress, 'combat_recoil')).toBe(false);
    expect(allocateSkill(progress, 'combat_reload')).toBe(progress);
  });

  it('respec devolve todos os pontos e custa 25 CR por ponto alocado', () => {
    const progress = withAllocated('combat_reload', 'combat_recoil', 'logistics_capacity');
    expect(respecCostCr(createDefaultProgression())).toBe(0);
    expect(respecCostCr(progress)).toBe(75);

    const respected = respecSkills(progress);
    expect(respected.level).toBe(progress.level);
    expect(respected.xp).toBe(progress.xp);
    expect(respected.unspentPoints).toBe(progress.unspentPoints + 3);
    expect(Object.values(respected.allocated).every((rank) => rank === 0)).toBe(true);
    // Não muta: o progresso original continua com os talentos.
    expect(progress.allocated.combat_reload).toBe(1);
  });

  it('normalizeProgression canoniza entradas parciais/legadas', () => {
    expect(normalizeProgression(undefined)).toEqual(createDefaultProgression());
    const normalized = normalizeProgression({
      xp: 260,
      allocated: { combat_reload: 1, combat_recoil: 1 },
    });
    expect(normalized.level).toBe(3);
    expect(normalized.unspentPoints).toBe(1);
    expect(normalized.allocated.combat_reload).toBe(1);
    expect(normalized.allocated.survival_resilience).toBe(0);
  });
});

describe('skills — modificadores neutros e efetivos', () => {
  it('sem talentos devolve exatamente os modificadores neutros', () => {
    expect(skillModifiers(undefined)).toEqual(NEUTRAL_SKILL_MODIFIERS);
    expect(skillModifiers({})).toEqual(NEUTRAL_SKILL_MODIFIERS);
    expect(skillModifiers(createEmptyAllocations())).toEqual(NEUTRAL_SKILL_MODIFIERS);
    expect(NEUTRAL_SKILL_MODIFIERS).toMatchObject({
      reloadTimeMultiplier: 1,
      recoilMultiplier: 1,
      damageMultiplier: 1,
      weaponWearMultiplier: 1,
      maxCarryWeightBonusKg: 0,
      sellValueMultiplier: 1,
      disassemblyScrapBonus: 0,
      repairCraftCostMultiplier: 1,
      medkitHealMultiplier: 1,
      grappleRangeMultiplier: 1,
      grappleSpeedMultiplier: 1,
      footstepNoiseMultiplier: 1,
      hazardDamageMultiplier: 1,
    });
  });

  it('aplica os valores exatos de cada ramo', () => {
    const combat = skillModifiers(
      withAllocated(
        'combat_reload',
        'combat_recoil',
        'combat_damage',
        'combat_durability',
      ).allocated,
    );
    expect(combat).toMatchObject({
      reloadTimeMultiplier: 0.88,
      recoilMultiplier: 0.88,
      damageMultiplier: 1.1,
      weaponWearMultiplier: 0.85,
    });

    const logistics = skillModifiers(
      withAllocated(
        'logistics_capacity',
        'logistics_sell',
        'logistics_scrap',
        'logistics_discount',
      ).allocated,
    );
    expect(logistics).toMatchObject({
      maxCarryWeightBonusKg: 6,
      sellValueMultiplier: 1.15,
      disassemblyScrapBonus: 1,
      repairCraftCostMultiplier: 0.85,
    });

    const survival = skillModifiers(
      withAllocated(
        'survival_medkit',
        'survival_grapple',
        'survival_stealth',
        'survival_resilience',
      ).allocated,
    );
    expect(survival).toMatchObject({
      medkitHealMultiplier: 1.15,
      grappleRangeMultiplier: 1.12,
      grappleSpeedMultiplier: 1.12,
      footstepNoiseMultiplier: 0.8,
      hazardDamageMultiplier: 0.75,
    });
  });

  it('NoiseSystem.emitFootstep aplica o multiplicador de furtividade', () => {
    const emitted: { radius: number }[] = [];
    const fakeBus = {
      emit: (event: string, payload: { radius: number }) => {
        if (event === 'noise:emitted') {
          emitted.push({ radius: payload.radius });
        }
      },
    } as unknown as GameBus;
    const noise = new NoiseSystem(fakeBus);
    noise.emitFootstep(10, 20, 200, 'player');
    expect(emitted.at(-1)?.radius).toBe(200);

    noise.setFootstepNoiseMultiplierProvider(() => 0.8);
    noise.emitFootstep(10, 20, 200, 'player');
    expect(emitted.at(-1)?.radius).toBeCloseTo(160, 10);
  });
});
