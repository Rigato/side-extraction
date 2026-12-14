/**
 * Progressão RPG (WP3.2): XP, níveis 1–15, árvore de 3 ramos × 4 nós e Respec.
 *
 * Módulo PURO: sem Phaser, React, Event Bus ou `localStorage`. O
 * `InventorySystem` é o dono do estado persistido; a UI e a cena leem os
 * modificadores derivados por `skillModifiers(allocated)`.
 *
 * Decisões de contrato (documentadas e testadas):
 * - Curva: o XP necessário para subir do nível L para L+1 é
 *   `100 + (L − 1) × 50` (100, 150, 200, …, 750). `xp` no save é o XP TOTAL
 *   acumulado (nasce em 0); o nível é derivado de `xp` e satura em 15.
 * - Pontos: o nível 1 já nasce com 1 ponto de talento e cada nível ganho
 *   concede +1 ponto (total = nível; 15 pontos no nível 15, suficientes para
 *   alocar os 12 nós). `unspentPoints = level − pontos alocados`.
 * - Ramos: 4 nós por ramo, custo 1 ponto, rank máximo 1, em cadeia simples
 *   (o nó seguinte exige o anterior do mesmo ramo).
 * - XP por run: extração bem-sucedida paga base + abates + valor de loot
 *   extraído + salas visitadas + bônus de chefe + ondas da Arena. Morte ou
 *   timeout pagam XP parcial (abates/salas/ondas reduzidos, sem base nem
 *   loot). Abandono por reload não emite `run:ended`, portanto rende 0 XP.
 * - `combat_damage` foi implementado como **+10% de dano** nas armas
 *   (`effectiveWeaponStats`, campo `damageMultiplier`).
 */
import type { RunEndCause, RunOutcome } from './raid';

export type SkillBranchId = 'combat' | 'logistics' | 'survival';

export type SkillIconKey =
  | 'icon_skill_combat'
  | 'icon_skill_logistics'
  | 'icon_skill_survival';

export type SkillNodeId =
  | 'combat_reload'
  | 'combat_recoil'
  | 'combat_damage'
  | 'combat_durability'
  | 'logistics_capacity'
  | 'logistics_sell'
  | 'logistics_scrap'
  | 'logistics_discount'
  | 'survival_medkit'
  | 'survival_grapple'
  | 'survival_stealth'
  | 'survival_resilience';

export interface SkillNodeDef {
  readonly id: SkillNodeId;
  readonly branch: SkillBranchId;
  readonly name: string;
  readonly description: string;
  /** Chave do catálogo (`icon_skill_*`), com fallback SVG na UI. */
  readonly icon: SkillIconKey;
  /** Alias de `icon` no padrão `iconKey` usado por crafting/receitas. */
  readonly iconKey: SkillIconKey;
  /** Custo em pontos de talento (sempre 1 no v0.1). */
  readonly cost: 1;
  /** Rank máximo por nó (1 = alocado/bloqueado). */
  readonly maxRank: 1;
  /** Prerequisitos simples: todos precisam estar alocados. */
  readonly requires: readonly SkillNodeId[];
}

export interface SkillBranchDef {
  readonly id: SkillBranchId;
  readonly name: string;
  readonly description: string;
  readonly icon: SkillIconKey;
}

export const SKILL_MAX_LEVEL = 15;
export const SKILL_POINTS_PER_LEVEL = 1;
/** O nível 1 já nasce com 1 ponto (pontos totais = nível). */
export const SKILL_INITIAL_POINTS = 1;
export const SKILL_NODE_COST = 1;
/** Taxa do RESPEC: 25 CR por ponto atualmente alocado. */
export const SKILL_RESPEC_CR_PER_POINT = 25;

export const SKILL_BRANCHES: readonly SkillBranchDef[] = [
  {
    id: 'combat',
    name: 'Combate',
    description: 'Recarga, recuo, dano e durabilidade das armas.',
    icon: 'icon_skill_combat',
  },
  {
    id: 'logistics',
    name: 'Logística',
    description: 'Peso, venda, desmontagem e custos de oficina.',
    icon: 'icon_skill_logistics',
  },
  {
    id: 'survival',
    name: 'Sobrevivência & Mobilidade',
    description: 'Cura, grapple, furtividade e resistência a hazards.',
    icon: 'icon_skill_survival',
  },
];

export const SKILL_NODES: readonly SkillNodeDef[] = [
  {
    id: 'combat_reload',
    branch: 'combat',
    name: 'Recarga Tática',
    description: '−12% no tempo de recarga das armas.',
    icon: 'icon_skill_combat',
    iconKey: 'icon_skill_combat',
    cost: 1,
    maxRank: 1,
    requires: [],
  },
  {
    id: 'combat_recoil',
    branch: 'combat',
    name: 'Empunhadura Firme',
    description: '−12% no recuo vertical e lateral.',
    icon: 'icon_skill_combat',
    iconKey: 'icon_skill_combat',
    cost: 1,
    maxRank: 1,
    requires: ['combat_reload'],
  },
  {
    id: 'combat_damage',
    branch: 'combat',
    name: 'Munição Precisa',
    description: '+10% de dano das armas.',
    icon: 'icon_skill_combat',
    iconKey: 'icon_skill_combat',
    cost: 1,
    maxRank: 1,
    requires: ['combat_recoil'],
  },
  {
    id: 'combat_durability',
    branch: 'combat',
    name: 'Manutenção de Campo',
    description: '−15% no desgaste de durabilidade das armas.',
    icon: 'icon_skill_combat',
    iconKey: 'icon_skill_combat',
    cost: 1,
    maxRank: 1,
    requires: ['combat_damage'],
  },
  {
    id: 'logistics_capacity',
    branch: 'logistics',
    name: 'Mochila Reforçada',
    description: '+6 kg de capacidade de peso.',
    icon: 'icon_skill_logistics',
    iconKey: 'icon_skill_logistics',
    cost: 1,
    maxRank: 1,
    requires: [],
  },
  {
    id: 'logistics_sell',
    branch: 'logistics',
    name: 'Rede de Contatos',
    description: '+15% no valor de venda no comerciante.',
    icon: 'icon_skill_logistics',
    iconKey: 'icon_skill_logistics',
    cost: 1,
    maxRank: 1,
    requires: ['logistics_capacity'],
  },
  {
    id: 'logistics_scrap',
    branch: 'logistics',
    name: 'Canibalismo Técnico',
    description: '+1 sucata extra em desmontagens.',
    icon: 'icon_skill_logistics',
    iconKey: 'icon_skill_logistics',
    cost: 1,
    maxRank: 1,
    requires: ['logistics_sell'],
  },
  {
    id: 'logistics_discount',
    branch: 'logistics',
    name: 'Oficina Eficiente',
    description: '−15% no custo de reparo e crafting.',
    icon: 'icon_skill_logistics',
    iconKey: 'icon_skill_logistics',
    cost: 1,
    maxRank: 1,
    requires: ['logistics_scrap'],
  },
  {
    id: 'survival_medkit',
    branch: 'survival',
    name: 'Primeiros Socorros',
    description: '+15% na cura de medkits.',
    icon: 'icon_skill_survival',
    iconKey: 'icon_skill_survival',
    cost: 1,
    maxRank: 1,
    requires: [],
  },
  {
    id: 'survival_grapple',
    branch: 'survival',
    name: 'Cabo Reforçado',
    description: '+12% no alcance e na velocidade do grapple.',
    icon: 'icon_skill_survival',
    iconKey: 'icon_skill_survival',
    cost: 1,
    maxRank: 1,
    requires: ['survival_medkit'],
  },
  {
    id: 'survival_stealth',
    branch: 'survival',
    name: 'Passos Silenciosos',
    description: '−20% no raio de ruído dos passos.',
    icon: 'icon_skill_survival',
    iconKey: 'icon_skill_survival',
    cost: 1,
    maxRank: 1,
    requires: ['survival_grapple'],
  },
  {
    id: 'survival_resilience',
    branch: 'survival',
    name: 'Traje Blindado',
    description: '−25% no dano de hazards ambientais.',
    icon: 'icon_skill_survival',
    iconKey: 'icon_skill_survival',
    cost: 1,
    maxRank: 1,
    requires: ['survival_stealth'],
  },
];

const SKILL_NODE_BY_ID: ReadonlyMap<SkillNodeId, SkillNodeDef> = new Map(
  SKILL_NODES.map((node) => [node.id, node]),
);

export function isSkillNodeId(value: unknown): value is SkillNodeId {
  return typeof value === 'string' && SKILL_NODE_BY_ID.has(value as SkillNodeId);
}

export function getSkillNode(nodeId: string): SkillNodeDef | undefined {
  return isSkillNodeId(nodeId) ? SKILL_NODE_BY_ID.get(nodeId) : undefined;
}

export function createEmptyAllocations(): Record<SkillNodeId, number> {
  return {
    combat_reload: 0,
    combat_recoil: 0,
    combat_damage: 0,
    combat_durability: 0,
    logistics_capacity: 0,
    logistics_sell: 0,
    logistics_scrap: 0,
    logistics_discount: 0,
    survival_medkit: 0,
    survival_grapple: 0,
    survival_stealth: 0,
    survival_resilience: 0,
  };
}

export interface Progression {
  /** XP total acumulado (não é XP dentro do nível). */
  readonly xp: number;
  /** Nível derivado de `xp` em 1..15. */
  readonly level: number;
  /** Pontos ainda não gastos (`level − alocados`). */
  readonly unspentPoints: number;
  /** Rank 0/1 de cada nó (Record completo, sempre com as 12 chaves). */
  readonly allocated: Record<SkillNodeId, number>;
}

export function createDefaultProgression(): Progression {
  return {
    xp: 0,
    level: 1,
    unspentPoints: SKILL_INITIAL_POINTS,
    allocated: createEmptyAllocations(),
  };
}

/* -------------------------------------------------------------------------- */
/* Curva de níveis e XP                                                       */
/* -------------------------------------------------------------------------- */

/**
 * XP necessário para avançar do nível `level` para `level + 1`.
 * Retorna 0 no nível máximo ou para entrada inválida.
 */
export function xpToNextLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level >= SKILL_MAX_LEVEL) {
    return 0;
  }
  return 100 + (level - 1) * 50;
}

/** XP total necessário para atingir `level` (1–15); nível 1 = 0 XP. */
export function xpForLevel(level: number): number {
  const safe = Number.isFinite(level)
    ? Math.min(SKILL_MAX_LEVEL, Math.max(1, Math.floor(level)))
    : 1;
  let total = 0;
  for (let current = 1; current < safe; current += 1) {
    total += xpToNextLevel(current);
  }
  return total;
}

/** Nível (1–15) correspondente ao XP total informado. */
export function levelForXp(totalXp: number): number {
  const safeXp =
    Number.isFinite(totalXp) && totalXp > 0 ? Math.floor(totalXp) : 0;
  let level = 1;
  for (let candidate = 2; candidate <= SKILL_MAX_LEVEL; candidate += 1) {
    if (safeXp >= xpForLevel(candidate)) {
      level = candidate;
    } else {
      break;
    }
  }
  return level;
}

export interface XpProgressView {
  readonly level: number;
  readonly totalXp: number;
  readonly levelFloorXp: number;
  readonly nextLevelXp: number | null;
  readonly xpInLevel: number;
  readonly xpForNext: number;
  /** 0..1; 1 no nível máximo. */
  readonly ratio: number;
  readonly maxLevel: boolean;
}

/** Dados de barra de XP/nível para HUD/overlay. */
export function xpProgress(progress: Progression): XpProgressView {
  const level = levelForXp(progress.xp);
  const levelFloorXp = xpForLevel(level);
  const nextLevelXp =
    level >= SKILL_MAX_LEVEL ? null : xpForLevel(level + 1);
  const xpForNext = nextLevelXp === null ? 0 : nextLevelXp - levelFloorXp;
  const xpInLevel =
    nextLevelXp === null ? 0 : Math.max(0, progress.xp - levelFloorXp);
  const ratio =
    nextLevelXp === null
      ? 1
      : Math.min(1, Math.max(0, xpForNext > 0 ? xpInLevel / xpForNext : 1));

  return {
    level,
    totalXp: progress.xp,
    levelFloorXp,
    nextLevelXp,
    xpInLevel,
    xpForNext,
    ratio,
    maxLevel: nextLevelXp === null,
  };
}

export interface XpRewards {
  readonly extractionBase: number;
  readonly kill: number;
  readonly lootValueDivisor: number;
  readonly roomVisited: number;
  readonly bossKilled: number;
  readonly arenaWave: number;
  /** Morte/timeout: abates valem menos e não há base/loot/chefe. */
  readonly killOnDeath: number;
  readonly roomVisitedOnDeath: number;
  readonly arenaWaveOnDeath: number;
}

export const XP_REWARDS: XpRewards = {
  extractionBase: 100,
  kill: 8,
  lootValueDivisor: 5,
  roomVisited: 5,
  bossKilled: 50,
  arenaWave: 15,
  killOnDeath: 3,
  roomVisitedOnDeath: 2,
  arenaWaveOnDeath: 10,
};

/** Entrada de `xpForRun`: aceita `RunStats` e campos extras opcionais. */
export interface XpRunStatsInput {
  readonly outcome: RunOutcome | 'extracted' | 'dead';
  readonly cause?: RunEndCause | string;
  readonly kills?: number;
  readonly carried?: { readonly value?: number } | null;
  readonly lost?: readonly unknown[] | null;
  readonly roomsVisited?: number;
  readonly bossKilled?: boolean;
  /** Ondas vencidas na Arena (WP3.3 preparado; ausente = 0). */
  readonly arenaWaves?: number;
}

function nonNegativeInt(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * XP concedido por uma run encerrada (puro e determinístico).
 *
 * `outcome === 'extracted'`: 100 base + 8/abate + 1 por cada 5 CR do loot
 * extraído + 5/sala visitada + 50 se chefe abatido + 15/onda da Arena.
 * Morte/timeout: 3/abate + 2/sala visitada + 10/onda da Arena (XP parcial,
 * sem base/loot/chefe). Abandono não chama esta função (0 XP).
 */
export function xpForRun(stats: XpRunStatsInput): number {
  const kills = nonNegativeInt(stats.kills);
  const rooms = nonNegativeInt(stats.roomsVisited);
  const waves = nonNegativeInt(stats.arenaWaves);

  if (stats.outcome === 'extracted') {
    const lootValue =
      stats.carried && typeof stats.carried.value === 'number' &&
      Number.isFinite(stats.carried.value) && stats.carried.value > 0
        ? stats.carried.value
        : 0;
    let total =
      XP_REWARDS.extractionBase +
      kills * XP_REWARDS.kill +
      Math.floor(lootValue / XP_REWARDS.lootValueDivisor) +
      rooms * XP_REWARDS.roomVisited +
      waves * XP_REWARDS.arenaWave;
    if (stats.bossKilled === true) {
      total += XP_REWARDS.bossKilled;
    }
    return Math.max(0, Math.floor(total));
  }

  return Math.max(
    0,
    Math.floor(
      kills * XP_REWARDS.killOnDeath +
        rooms * XP_REWARDS.roomVisitedOnDeath +
        waves * XP_REWARDS.arenaWaveOnDeath,
    ),
  );
}

export interface XpApplication {
  readonly progress: Progression;
  readonly xpGained: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  readonly pointsGained: number;
  readonly leveledUp: boolean;
}

/**
 * Aplica XP ao progresso, devolvendo um NOVO objeto (nunca muta a entrada).
 * `xp` inválido/negativo é sanitizado para 0; o nível satura em 15.
 */
export function applyXp(progress: Progression, xp: number): XpApplication {
  const gained =
    typeof xp === 'number' && Number.isFinite(xp) && xp > 0
      ? Math.floor(xp)
      : 0;
  const levelBefore = progress.level;
  const nextXp = Math.max(0, progress.xp) + gained;
  const levelAfter = Math.max(levelBefore, levelForXp(nextXp));
  const pointsGained = Math.max(0, levelAfter - levelBefore);

  return {
    progress: {
      xp: nextXp,
      level: levelAfter,
      unspentPoints: progress.unspentPoints + pointsGained,
      allocated: { ...progress.allocated },
    },
    xpGained: gained,
    levelBefore,
    levelAfter,
    pointsGained,
    leveledUp: levelAfter > levelBefore,
  };
}

/* -------------------------------------------------------------------------- */
/* Alocação e Respec                                                          */
/* -------------------------------------------------------------------------- */

export type SkillNodeState = 'allocated' | 'available' | 'locked' | 'no-points';

export function allocatedPoints(progress: Progression): number {
  let total = 0;
  for (const node of SKILL_NODES) {
    if ((progress.allocated[node.id] ?? 0) > 0) {
      total += 1;
    }
  }
  return total;
}

export function prerequisitesMet(
  progress: Progression,
  nodeId: SkillNodeId,
): boolean {
  const def = SKILL_NODE_BY_ID.get(nodeId);
  if (!def) {
    return false;
  }
  return def.requires.every((required) => (progress.allocated[required] ?? 0) > 0);
}

/** Pode alocar o nó agora? (não alocado, pontos > 0 e prerequisitos). */
export function canAllocate(progress: Progression, nodeId: string): boolean {
  if (!isSkillNodeId(nodeId)) {
    return false;
  }
  if ((progress.allocated[nodeId] ?? 0) > 0) {
    return false;
  }
  if (progress.unspentPoints <= 0) {
    return false;
  }
  return prerequisitesMet(progress, nodeId);
}

/** Estado visual/testável do nó. */
export function skillNodeState(
  progress: Progression,
  nodeId: SkillNodeId,
): SkillNodeState {
  if ((progress.allocated[nodeId] ?? 0) > 0) {
    return 'allocated';
  }
  if (!prerequisitesMet(progress, nodeId)) {
    return 'locked';
  }
  return progress.unspentPoints > 0 ? 'available' : 'no-points';
}

/**
 * Aloca um nó (custo 1 ponto). Inválido/bloqueado/sem pontos devolve a própria
 * entrada inalterada; sucesso devolve um progresso novo sem mutação.
 */
export function allocateSkill(
  progress: Progression,
  nodeId: string,
): Progression {
  if (!isSkillNodeId(nodeId) || !canAllocate(progress, nodeId)) {
    return progress;
  }

  return {
    xp: progress.xp,
    level: progress.level,
    unspentPoints: progress.unspentPoints - SKILL_NODE_COST,
    allocated: {
      ...progress.allocated,
      [nodeId]: 1,
    },
  };
}

/** Custo em CR do RESPEC: 25 CR por ponto alocado (0 sem pontos gastos). */
export function respecCostCr(progress: Progression): number {
  return allocatedPoints(progress) * SKILL_RESPEC_CR_PER_POINT;
}

/** Devolve TODOS os pontos alocados; XP e nível são preservados. */
export function respecSkills(progress: Progression): Progression {
  return {
    xp: progress.xp,
    level: progress.level,
    unspentPoints: progress.unspentPoints + allocatedPoints(progress),
    allocated: createEmptyAllocations(),
  };
}

/**
 * Normalização defensiva do progresso persistido (usada no serialize e ao
 * carregar um SaveData legado/sem o campo). Mantém o invariante
 * `unspentPoints = level − alocados`, deriva o nível do XP e ignora ranks
 * inválidos. O `parseSave` valida estritamente antes de aceitar um campo
 * presente; esta função é a canonização da escrita.
 */
export function normalizeProgression(raw: unknown): Progression {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultProgression();
  }
  const record = raw as Record<string, unknown>;
  const xpRaw = record['xp'];
  const xp =
    typeof xpRaw === 'number' && Number.isFinite(xpRaw) && xpRaw > 0
      ? Math.floor(xpRaw)
      : 0;
  const level = levelForXp(xp);
  const allocated = createEmptyAllocations();
  const rawAllocated = record['allocated'];
  if (rawAllocated && typeof rawAllocated === 'object' && !Array.isArray(rawAllocated)) {
    const entries = rawAllocated as Record<string, unknown>;
    for (const node of SKILL_NODES) {
      const rank = entries[node.id];
      allocated[node.id] = rank === 1 ? 1 : 0;
    }
  }
  const spent = SKILL_NODES.reduce((total, node) => total + allocated[node.id], 0);
  return {
    xp,
    level,
    unspentPoints: Math.max(0, level - spent),
    allocated,
  };
}

/* -------------------------------------------------------------------------- */
/* Modificadores efetivos                                                     */
/* -------------------------------------------------------------------------- */

export interface SkillModifiers {
  /** Multiplicador de `reloadMs` (combat_reload = 0.88). */
  readonly reloadTimeMultiplier: number;
  /** Multiplicador de recuo vertical/lateral (combat_recoil = 0.88). */
  readonly recoilMultiplier: number;
  /** Multiplicador de dano das armas (combat_damage = 1.10). */
  readonly damageMultiplier: number;
  /** Multiplicador do desgaste de arma (combat_durability = 0.85). */
  readonly weaponWearMultiplier: number;
  /** Bônus em kg na capacidade nominal (logistics_capacity = 6). */
  readonly maxCarryWeightBonusKg: number;
  /** Multiplicador do valor de venda (logistics_sell = 1.15). */
  readonly sellValueMultiplier: number;
  /** Sucata extra por desmontagem (logistics_scrap = 1). */
  readonly disassemblyScrapBonus: number;
  /** Multiplicador de custo de reparo/crafting (logistics_discount = 0.85). */
  readonly repairCraftCostMultiplier: number;
  /** Multiplicador da cura do medkit (survival_medkit = 1.15). */
  readonly medkitHealMultiplier: number;
  /** Multiplicador do alcance do grapple (survival_grapple = 1.12). */
  readonly grappleRangeMultiplier: number;
  /** Multiplicador da velocidade de recolhimento (survival_grapple = 1.12). */
  readonly grappleSpeedMultiplier: number;
  /** Multiplicador do raio de ruído de passos (survival_stealth = 0.80). */
  readonly footstepNoiseMultiplier: number;
  /** Multiplicador do dano de hazards (survival_resilience = 0.75). */
  readonly hazardDamageMultiplier: number;
}

export const NEUTRAL_SKILL_MODIFIERS: SkillModifiers = {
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
};

function isAllocated(
  allocated: Readonly<Partial<Record<SkillNodeId, number>>>,
  nodeId: SkillNodeId,
): boolean {
  return (allocated[nodeId] ?? 0) > 0;
}

/**
 * Modificadores efetivos para um mapa de nós alocados. Sem talentos devolve
 * os valores neutros (×1 / +0), preservando o comportamento atual do jogo.
 */
export function skillModifiers(
  allocated: Readonly<Partial<Record<SkillNodeId, number>>> | null | undefined,
): SkillModifiers {
  if (!allocated || typeof allocated !== 'object') {
    return NEUTRAL_SKILL_MODIFIERS;
  }

  const hasAny = SKILL_NODES.some((node) => isAllocated(allocated, node.id));
  if (!hasAny) {
    return NEUTRAL_SKILL_MODIFIERS;
  }

  return {
    reloadTimeMultiplier: isAllocated(allocated, 'combat_reload') ? 0.88 : 1,
    recoilMultiplier: isAllocated(allocated, 'combat_recoil') ? 0.88 : 1,
    damageMultiplier: isAllocated(allocated, 'combat_damage') ? 1.1 : 1,
    weaponWearMultiplier: isAllocated(allocated, 'combat_durability') ? 0.85 : 1,
    maxCarryWeightBonusKg: isAllocated(allocated, 'logistics_capacity') ? 6 : 0,
    sellValueMultiplier: isAllocated(allocated, 'logistics_sell') ? 1.15 : 1,
    disassemblyScrapBonus: isAllocated(allocated, 'logistics_scrap') ? 1 : 0,
    repairCraftCostMultiplier: isAllocated(allocated, 'logistics_discount')
      ? 0.85
      : 1,
    medkitHealMultiplier: isAllocated(allocated, 'survival_medkit') ? 1.15 : 1,
    grappleRangeMultiplier: isAllocated(allocated, 'survival_grapple') ? 1.12 : 1,
    grappleSpeedMultiplier: isAllocated(allocated, 'survival_grapple') ? 1.12 : 1,
    footstepNoiseMultiplier: isAllocated(allocated, 'survival_stealth') ? 0.8 : 1,
    hazardDamageMultiplier: isAllocated(allocated, 'survival_resilience')
      ? 0.75
      : 1,
  };
}

/** Origem do resumo de XP publicado (`progression:xpGained`). */
export type XpSource = 'run' | 'grant' | 'arena';

/** Payload do evento retido `progression:xpGained` (ResultOverlay). */
export interface XpGainedSummary {
  readonly xp: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  readonly pointsGained: number;
  readonly leveledUp: boolean;
  readonly source: XpSource;
}
