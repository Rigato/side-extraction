/**
 * WP3.3 — matemática pura do modo secundário Arena de Sobrevivência/Ondas.
 *
 * Sem Phaser, React, Event Bus ou localStorage. Centraliza:
 * - composição determinística das ondas (1..5 + loop escalado a partir da 6),
 *   spawns laterais telegrafados e recompensas acumuladas por onda;
 * - perks roguelike (1 entre 3) e modificadores efetivos da sessão;
 * - drops instantâneos entre ondas (cura + munição);
 * - XP da sessão via `xpForRun(arenaWaves)` (sem tocar `biomeProgress`);
 * - decisão pura do Portão da Arena (Ala 3 + passe na Stash/Mochila/Cinto).
 */
import type { BaseWings } from './baseExpansion';
import { isArenaGateUnlocked } from './baseExpansion';
import type { EnemyArchetypeId } from './combat';
import type { AmmoType, ItemId } from './items';
import { mulberry32, type Rng } from './rng';
import { xpForRun, type XpGainedSummary } from './skills';

export const ARENA_WAVE_BASE_MAX = 5;
/** Teto de acréscimo do loop 6+ para manter a sala jogável (máx. 32 spawns). */
export const ARENA_WAVE_LOOP_CAP = 6;

export interface ArenaWorldConfig {
  readonly width: number;
  readonly height: number;
  readonly floorTop: number;
  readonly ceilingY: number;
  readonly wallWidth: number;
  readonly tileSize: number;
}

/** Sala fechada única de 1920×1080 (câmera 16:9 mostra a arena inteira). */
export const ARENA_WORLD: ArenaWorldConfig = {
  width: 1920,
  height: 1080,
  floorTop: 936,
  ceilingY: 96,
  wallWidth: 48,
  tileSize: 48,
};

export interface ArenaPlatformDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Plataformas multi-nível alcançáveis por pulo (topo em y). */
export const ARENA_PLATFORMS: readonly ArenaPlatformDef[] = [
  { id: 'arena-left', x: 260, y: 760, width: 360, height: 24 },
  { id: 'arena-right', x: 1300, y: 760, width: 360, height: 24 },
  { id: 'arena-high', x: 720, y: 560, width: 480, height: 24 },
];

export const ARENA_SPAWN = { x: 960, y: ARENA_WORLD.floorTop } as const;

/** Fundo HD 3× do catálogo (216×96, pivot base-centro 108,96). */
export const ARENA_BACKDROP_KEY = 'bg_arena_pit';
export const ARENA_BACKDROP_WIDTH = 216;
export const ARENA_BACKDROP_HEIGHT = 96;

/* -------------------------------------------------------------------------- */
/* Gate / passe                                                               */
/* -------------------------------------------------------------------------- */

/** Item consumível da entrada (definido em `items.ts`). */
export const ARENA_PASS_DEF_ID = 'item_arena_pass' as const;

export interface ArenaPassGridLike {
  readonly items: readonly {
    readonly instance: { readonly defId: string; readonly quantity: number };
  }[];
}

/**
 * Soma passes na Stash + Mochila + Cinto (P6.4: paridade total do cinto).
 * O terceiro parâmetro é opcional e retrocompatível: chamadas antigas com só
 * Stash/Mochila preservam exatamente o resultado legado.
 */
export function countArenaPasses(
  stash: ArenaPassGridLike | null | undefined,
  backpack: ArenaPassGridLike | null | undefined,
  belt: ArenaPassGridLike | null | undefined = null,
): number {
  let total = 0;
  for (const grid of [stash, backpack, belt]) {
    if (!grid) {
      continue;
    }
    for (const entry of grid.items) {
      if (entry.instance.defId === ARENA_PASS_DEF_ID) {
        const qty = entry.instance.quantity;
        if (Number.isFinite(qty) && qty > 0) {
          total += Math.floor(qty);
        }
      }
    }
  }
  return total;
}

export type ArenaGateDecision = 'locked' | 'no-pass' | 'enter';

/**
 * Decisão pura do Portão da Arena na Base:
 * - Ala 3 bloqueada ⇒ `locked`;
 * - sem passe na Stash/Mochila/Cinto ⇒ `no-pass`;
 * - caso contrário ⇒ `enter` (o backend ainda consome 1 passe atomicamente).
 */
export function resolveArenaGateDecision(
  wings: BaseWings | null | undefined,
  ticketCount: number,
): ArenaGateDecision {
  if (!isArenaGateUnlocked(wings)) {
    return 'locked';
  }
  if (!Number.isFinite(ticketCount) || ticketCount < 1) {
    return 'no-pass';
  }
  return 'enter';
}

/* -------------------------------------------------------------------------- */
/* Ondas e spawns telegrafados                                                */
/* -------------------------------------------------------------------------- */

export type ArenaSpawnSide = 'left' | 'right';

export interface ArenaSpawnAnchor {
  readonly x: number;
  readonly y: number;
  readonly patrolMinX: number;
  readonly patrolMaxX: number;
}

const LEFT_SPAWN_ANCHORS: readonly ArenaSpawnAnchor[] = [
  { x: 120, y: ARENA_WORLD.floorTop, patrolMinX: 64, patrolMaxX: 460 },
  { x: 250, y: ARENA_WORLD.floorTop, patrolMinX: 64, patrolMaxX: 460 },
  { x: 340, y: 760, patrolMinX: 280, patrolMaxX: 600 },
  { x: 520, y: 760, patrolMinX: 280, patrolMaxX: 600 },
  { x: 820, y: 560, patrolMinX: 740, patrolMaxX: 940 },
];

const RIGHT_SPAWN_ANCHORS: readonly ArenaSpawnAnchor[] = LEFT_SPAWN_ANCHORS.map(
  (anchor) => ({
    x: ARENA_WORLD.width - anchor.x,
    y: anchor.y,
    patrolMinX: ARENA_WORLD.width - anchor.patrolMaxX,
    patrolMaxX: ARENA_WORLD.width - anchor.patrolMinX,
  }),
);

export const ARENA_SPAWN_ANCHORS: Readonly<
  Record<ArenaSpawnSide, readonly ArenaSpawnAnchor[]>
> = {
  left: LEFT_SPAWN_ANCHORS,
  right: RIGHT_SPAWN_ANCHORS,
};

export interface ArenaSpawnPlan {
  readonly id: string;
  readonly archetypeId: EnemyArchetypeId;
  readonly side: ArenaSpawnSide;
  readonly x: number;
  readonly y: number;
  readonly facing: -1 | 1;
  readonly patrolMinX: number;
  readonly patrolMaxX: number;
  /** Ordem de spawn dentro da onda (0-based). */
  readonly order: number;
  /** Atraso antes de o telegrafo aparecer (ms). */
  readonly delayMs: number;
  /** Tempo visível do telegrafo antes do inimigo surgir (ms). */
  readonly telegraphMs: number;
  /** Seed determinística de morte/loot do inimigo. */
  readonly deathSeed: number;
}

export interface ArenaWavePlan {
  readonly wave: number;
  readonly spawns: readonly ArenaSpawnPlan[];
}

function normalizeWaveNumber(wave: number): number {
  return Number.isFinite(wave) ? Math.max(1, Math.floor(wave)) : 1;
}

function normalizeSeedUint(seed: number): number {
  return Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0;
}

function hashSeedText(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function waveRng(seed: number, wave: number, salt: number): Rng {
  const mixed =
    (normalizeSeedUint(seed) ^
      Math.imul(normalizeWaveNumber(wave), 0x9e3779b1) ^
      Math.imul(salt >>> 0, 0x85ebca6b)) >>>
    0;
  return mulberry32(mixed);
}

/**
 * Composição-base (arquétipo × quantidade) por onda:
 * 1 scavengers; 2 + corporate; 3 + mutant_stalker; 4 + mutant_brute;
 * 5 + heavy; 6+ loop escalado (cap suave `ARENA_WAVE_LOOP_CAP`).
 */
export function waveEnemyCounts(
  wave: number,
): ReadonlyArray<readonly [EnemyArchetypeId, number]> {
  const safeWave = normalizeWaveNumber(wave);
  switch (safeWave) {
    case 1:
      return [['scavenger', 3]];
    case 2:
      return [
        ['scavenger', 3],
        ['corporate', 2],
      ];
    case 3:
      return [
        ['scavenger', 2],
        ['corporate', 2],
        ['mutant_stalker', 2],
      ];
    case 4:
      return [
        ['scavenger', 2],
        ['corporate', 2],
        ['mutant_stalker', 2],
        ['mutant_brute', 2],
      ];
    default: {
      const loop = Math.min(safeWave - 5, ARENA_WAVE_LOOP_CAP);
      return [
        ['scavenger', 2 + loop],
        ['corporate', 2 + loop],
        ['mutant_stalker', 2 + loop],
        ['mutant_brute', 1 + Math.floor((loop + 1) / 2)],
        ['heavy', 1 + Math.floor(loop / 2)],
      ];
    }
  }
}

function shuffleDeterministic<T>(values: T[], rng: Rng): void {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1));
    const current = values[index];
    const other = values[swapIndex];
    if (current !== undefined && other !== undefined) {
      values[index] = other;
      values[swapIndex] = current;
    }
  }
}

/**
 * Composição determinística de uma onda: mesma seed + onda ⇒ mesmos spawns,
 * lados, atrasos, telegrafos e seeds de morte. A seed varia lados/ordem/atrasos.
 */
export function waveComposition(wave: number, seed: number): ArenaWavePlan {
  const safeWave = normalizeWaveNumber(wave);
  const rng = waveRng(seed, safeWave, 0x1f3d5b79);

  const archetypes: EnemyArchetypeId[] = [];
  for (const [archetypeId, quantity] of waveEnemyCounts(safeWave)) {
    for (let count = 0; count < quantity; count += 1) {
      archetypes.push(archetypeId);
    }
  }
  shuffleDeterministic(archetypes, rng);

  const sides: ArenaSpawnSide[] = archetypes.map((_, index) =>
    index % 2 === 0 ? 'left' : 'right',
  );
  shuffleDeterministic(sides, rng);
  const sideSlots: Record<ArenaSpawnSide, number> = { left: 0, right: 0 };

  const spawns: ArenaSpawnPlan[] = archetypes.map((archetypeId, order) => {
    const side = sides[order] ?? 'left';
    const slot = sideSlots[side];
    sideSlots[side] += 1;
    const anchors = ARENA_SPAWN_ANCHORS[side];
    const anchor = anchors[slot % anchors.length] ?? anchors[0]!;
    const telegraphMs = 600 + Math.floor(rng() * 300);
    const deathSeed = hashSeedText(
      `${normalizeSeedUint(seed)}:${safeWave}:${order}:${archetypeId}:${side}:${slot}`,
    );

    return {
      id: `arena-w${safeWave}-${order}`,
      archetypeId,
      side,
      x: anchor.x,
      y: anchor.y,
      facing: side === 'left' ? 1 : -1,
      patrolMinX: anchor.patrolMinX,
      patrolMaxX: anchor.patrolMaxX,
      order,
      delayMs: order * 160,
      telegraphMs,
      deathSeed,
    };
  });

  return { wave: safeWave, spawns };
}

/* -------------------------------------------------------------------------- */
/* Recompensas, drops e XP                                                    */
/* -------------------------------------------------------------------------- */

export interface ArenaRewardItem {
  readonly defId: ItemId;
  readonly quantity: number;
}

export interface ArenaReward {
  readonly credits: number;
  readonly items: readonly ArenaRewardItem[];
}

export const ARENA_RARE_REWARD_ITEM_ID: ItemId = 'mod_optic';
export const ARENA_RARE_REWARD_EVERY_WAVES = 5;
export const ARENA_INTERWAVE_HEAL = 20;

export function emptyArenaReward(): ArenaReward {
  return { credits: 0, items: [] };
}

/**
 * Prêmio de UMA onda (acumula por onda; a extração soma todas as ondas
 * vencidas). Onda 5+ entra em loop com créditos crescentes e item raro
 * (`mod_optic`) a cada múltiplo de 5 ondas.
 */
export function arenaWaveReward(wave: number): ArenaReward {
  if (!Number.isFinite(wave) || wave < 1) {
    return emptyArenaReward();
  }
  const safeWave = Math.floor(wave);
  const credits =
    safeWave <= ARENA_WAVE_BASE_MAX
      ? 30 + safeWave * 10
      : 80 + (safeWave - ARENA_WAVE_BASE_MAX) * 30;

  const items: ArenaRewardItem[] = [];
  const add = (defId: ItemId, quantity: number): void => {
    if (quantity > 0) {
      items.push({ defId, quantity });
    }
  };

  switch (safeWave) {
    case 1:
      add('loot_scrap', 1);
      break;
    case 2:
      add('loot_scrap', 1);
      add('loot_medsupplies', 1);
      break;
    case 3:
      add('loot_scrap', 1);
      add('loot_electronics', 1);
      break;
    case 4:
      add('loot_scrap', 2);
      add('loot_medsupplies', 1);
      add('item_medkit', 1);
      break;
    default:
      add('loot_scrap', 2);
      add('loot_electronics', 1);
      add('loot_medsupplies', 1);
      break;
  }

  if (safeWave % ARENA_RARE_REWARD_EVERY_WAVES === 0) {
    add(ARENA_RARE_REWARD_ITEM_ID, 1);
  }

  return { credits, items };
}

/** Soma determinística dos prêmios das ondas 1..N (ordenada por defId). */
export function arenaReward(wavesCleared: number): ArenaReward {
  if (!Number.isFinite(wavesCleared) || wavesCleared < 1) {
    return emptyArenaReward();
  }
  const totalWaves = Math.min(500, Math.floor(wavesCleared));
  const itemTotals = new Map<ItemId, number>();
  let credits = 0;

  for (let wave = 1; wave <= totalWaves; wave += 1) {
    const reward = arenaWaveReward(wave);
    credits += reward.credits;
    for (const item of reward.items) {
      itemTotals.set(item.defId, (itemTotals.get(item.defId) ?? 0) + item.quantity);
    }
  }

  const items = [...itemTotals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([defId, quantity]) => ({ defId, quantity }));

  return { credits, items };
}

export interface ArenaInterWaveDrop {
  readonly heal: number;
  readonly ammo: Readonly<Record<AmmoType, number>>;
}

const AMMO_DROP_BASE: Readonly<Record<AmmoType, number>> = {
  '9mm': 30,
  '12g': 8,
  '5.56': 24,
  '7.62': 16,
  '40mm': 2,
};

export const ARENA_AMMO_ITEM_IDS: Readonly<Record<AmmoType, ItemId>> = {
  '9mm': 'ammo_9mm',
  '12g': 'ammo_12g',
  '5.56': 'ammo_556',
  '7.62': 'ammo_762',
  '40mm': 'ammo_40mm',
};

/**
 * Drops instantâneos entre ondas: cura fixa + munição de todos os calibres
 * (o cenário aplica apenas a munição da arma equipada), escalando levemente
 * a cada 2 ondas.
 */
export function arenaInterWaveDrop(wave: number): ArenaInterWaveDrop {
  const safeWave = normalizeWaveNumber(wave);
  const bonus = Math.min(4, Math.floor((safeWave - 1) / 2));
  const scale = (base: number): number => Math.max(1, Math.round(base * (1 + bonus * 0.25)));
  return {
    heal: ARENA_INTERWAVE_HEAL,
    ammo: {
      '9mm': scale(AMMO_DROP_BASE['9mm']),
      '12g': scale(AMMO_DROP_BASE['12g']),
      '5.56': scale(AMMO_DROP_BASE['5.56']),
      '7.62': scale(AMMO_DROP_BASE['7.62']),
      '40mm': scale(AMMO_DROP_BASE['40mm']),
    },
  };
}

export interface ArenaXpInput {
  readonly outcome: 'extracted' | 'dead';
  readonly wavesCleared: number;
  readonly kills: number;
}

/**
 * XP da sessão da Arena: usa `xpForRun` com `arenaWaves` (extração paga base +
 * 15/onda + 8/abate; morte paga parcial 10/onda + 3/abate). Não dispara
 * `run:ended`, portanto NUNCA incrementa `biomeProgress`/extrações de bioma.
 */
export function arenaXpFor(input: ArenaXpInput): number {
  const waves = Number.isFinite(input.wavesCleared)
    ? Math.max(0, Math.floor(input.wavesCleared))
    : 0;
  const kills = Number.isFinite(input.kills)
    ? Math.max(0, Math.floor(input.kills))
    : 0;
  return xpForRun({
    outcome: input.outcome,
    arenaWaves: waves,
    kills,
  });
}

/* -------------------------------------------------------------------------- */
/* Perks roguelike                                                            */
/* -------------------------------------------------------------------------- */

export const ARENA_PERK_IDS = [
  'fire_rate',
  'max_hp',
  'incendiary',
  'fast_reload',
  'speed',
  'damage',
] as const;

export type ArenaPerkId = (typeof ARENA_PERK_IDS)[number];

export type ArenaPerkCounts = Partial<Record<ArenaPerkId, number>>;

export interface ArenaPerkDef {
  readonly id: ArenaPerkId;
  readonly name: string;
  readonly description: string;
  readonly maxStacks: number;
}

export const ARENA_BURN = {
  damagePerTick: 4,
  ticks: 4,
  intervalMs: 400,
} as const;

export const ARENA_PERKS: readonly ArenaPerkDef[] = [
  {
    id: 'fire_rate',
    name: 'CADÊNCIA +20%',
    description: 'Aumenta a taxa de disparo das armas em +20% por acúmulo (máx. 3).',
    maxStacks: 3,
  },
  {
    id: 'max_hp',
    name: '+25 HP MÁXIMO',
    description: 'Soma +25 ao HP máximo e cura +25 imediatamente (máx. 4).',
    maxStacks: 4,
  },
  {
    id: 'incendiary',
    name: 'MUNIÇÃO INCENDIÁRIA',
    description:
      'Projéteis do operador incendeiam o alvo: 4 de dano a cada 400 ms por 1,6 s.',
    maxStacks: 1,
  },
  {
    id: 'fast_reload',
    name: 'RECARGA RÁPIDA',
    description: '−25% no tempo de recarga das armas por acúmulo (máx. 2).',
    maxStacks: 2,
  },
  {
    id: 'speed',
    name: 'VELOCIDADE +15%',
    description: 'Aumenta a velocidade de movimento em +15% por acúmulo (máx. 3).',
    maxStacks: 3,
  },
  {
    id: 'damage',
    name: '+10% DANO',
    description: 'Aumenta o dano das armas em +10% por acúmulo (máx. 3).',
    maxStacks: 3,
  },
];

const ARENA_PERK_BY_ID: ReadonlyMap<ArenaPerkId, ArenaPerkDef> = new Map(
  ARENA_PERKS.map((perk) => [perk.id, perk]),
);

export function isArenaPerkId(value: unknown): value is ArenaPerkId {
  return typeof value === 'string' && ARENA_PERK_BY_ID.has(value as ArenaPerkId);
}

export function getArenaPerk(perkId: string): ArenaPerkDef | undefined {
  return isArenaPerkId(perkId) ? ARENA_PERK_BY_ID.get(perkId) : undefined;
}

function perkStack(counts: ArenaPerkCounts | null | undefined, id: ArenaPerkId): number {
  const def = ARENA_PERK_BY_ID.get(id);
  const raw = counts?.[id];
  if (!def || typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.min(def.maxStacks, Math.floor(raw));
}

export function normalizeArenaPerkCounts(raw: unknown): ArenaPerkCounts {
  const result: ArenaPerkCounts = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const record = raw as Record<string, unknown>;
  for (const perk of ARENA_PERKS) {
    const value = record[perk.id];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[perk.id] = Math.min(perk.maxStacks, Math.floor(value));
    }
  }
  return result;
}

/** Aplica 1 acúmulo do perk (sem mutar); desconhecido/no teto devolve cópia igual. */
export function applyArenaPerk(
  counts: ArenaPerkCounts,
  perkId: ArenaPerkId,
): ArenaPerkCounts {
  const next: ArenaPerkCounts = { ...counts };
  const def = ARENA_PERK_BY_ID.get(perkId);
  if (!def) {
    return next;
  }
  const current = perkStack(counts, perkId);
  if (current >= def.maxStacks) {
    return next;
  }
  next[perkId] = current + 1;
  return next;
}

export interface ArenaModifiers {
  readonly fireRateMultiplier: number;
  readonly reloadTimeMultiplier: number;
  readonly damageMultiplier: number;
  readonly moveSpeedMultiplier: number;
  readonly maxHpBonus: number;
  readonly incendiary: boolean;
  readonly burnDamagePerTick: number;
  readonly burnTicks: number;
  readonly burnIntervalMs: number;
}

export const NEUTRAL_ARENA_MODIFIERS: ArenaModifiers = {
  fireRateMultiplier: 1,
  reloadTimeMultiplier: 1,
  damageMultiplier: 1,
  moveSpeedMultiplier: 1,
  maxHpBonus: 0,
  incendiary: false,
  burnDamagePerTick: ARENA_BURN.damagePerTick,
  burnTicks: ARENA_BURN.ticks,
  burnIntervalMs: ARENA_BURN.intervalMs,
};

/** Efeitos reais acumulados dos perks da sessão (puro e testável). */
export function arenaModifiers(counts: ArenaPerkCounts | null | undefined): ArenaModifiers {
  if (!counts) {
    return NEUTRAL_ARENA_MODIFIERS;
  }
  const fireRate = perkStack(counts, 'fire_rate');
  const maxHp = perkStack(counts, 'max_hp');
  const fastReload = perkStack(counts, 'fast_reload');
  const speed = perkStack(counts, 'speed');
  const damage = perkStack(counts, 'damage');
  const incendiary = perkStack(counts, 'incendiary') > 0;

  if (
    fireRate === 0 &&
    maxHp === 0 &&
    fastReload === 0 &&
    speed === 0 &&
    damage === 0 &&
    !incendiary
  ) {
    return NEUTRAL_ARENA_MODIFIERS;
  }

  return {
    fireRateMultiplier: 1 + 0.2 * fireRate,
    reloadTimeMultiplier: Math.max(0.4, 1 - 0.25 * fastReload),
    damageMultiplier: 1 + 0.1 * damage,
    moveSpeedMultiplier: 1 + 0.15 * speed,
    maxHpBonus: 25 * maxHp,
    incendiary,
    burnDamagePerTick: ARENA_BURN.damagePerTick,
    burnTicks: ARENA_BURN.ticks,
    burnIntervalMs: ARENA_BURN.intervalMs,
  };
}

export interface ArenaBurnTickState {
  readonly ticksLeft: number;
  readonly timerMs: number;
  readonly damage: number;
}

export function createArenaBurnState(
  mods: ArenaModifiers,
): ArenaBurnTickState | null {
  if (!mods.incendiary || mods.burnTicks <= 0) {
    return null;
  }
  return {
    ticksLeft: mods.burnTicks,
    timerMs: mods.burnIntervalMs,
    damage: mods.burnDamagePerTick,
  };
}

export interface ArenaBurnAdvance {
  readonly next: ArenaBurnTickState | null;
  readonly ticks: number;
  readonly damage: number;
}

/** Avança o estado de queimadura puro (efeito da munição incendiária). */
export function advanceArenaBurn(
  state: ArenaBurnTickState,
  deltaMs: number,
  intervalMs: number = ARENA_BURN.intervalMs,
): ArenaBurnAdvance {
  const dt = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
  const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 400;
  let timerMs = state.timerMs - dt;
  let ticksLeft = Math.max(0, Math.floor(state.ticksLeft));
  let ticks = 0;
  while (timerMs <= 0 && ticksLeft > 0) {
    ticks += 1;
    ticksLeft -= 1;
    timerMs += interval;
  }
  return {
    next:
      ticksLeft > 0
        ? { ticksLeft, timerMs, damage: state.damage }
        : null,
    ticks,
    damage: state.damage,
  };
}

/** Perks ainda disponíveis (abaixo do teto de acúmulos). */
export function availableArenaPerks(counts: ArenaPerkCounts): ArenaPerkId[] {
  return ARENA_PERKS.filter((perk) => perkStack(counts, perk.id) < perk.maxStacks).map(
    (perk) => perk.id,
  );
}

/**
 * Sorteio determinístico de até `count` perks distintos para a onda. Mesma
 * seed + onda + acúmulos ⇒ mesma oferta. Perks no teto são excluídos.
 */
export function rollArenaPerkChoices(
  seed: number,
  wave: number,
  counts: ArenaPerkCounts,
  count = 3,
): ArenaPerkId[] {
  const wanted = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 3;
  const pool = availableArenaPerks(counts);
  if (wanted === 0 || pool.length === 0) {
    return [];
  }
  const rng = waveRng(seed, wave, 0x51ed270b);
  shuffleDeterministic(pool, rng);
  return pool.slice(0, Math.min(wanted, pool.length));
}

/* -------------------------------------------------------------------------- */
/* Estado HUD / encerramento                                                  */
/* -------------------------------------------------------------------------- */

export type ArenaPhase = 'idle' | 'combat' | 'perk' | 'choice' | 'ended';
export type ArenaOutcome = 'extracted' | 'dead';

export interface ArenaHudState {
  readonly active: boolean;
  readonly seed: number;
  /** Onda atual (1-based; 0 quando inativo). */
  readonly wave: number;
  readonly wavesCleared: number;
  readonly phase: ArenaPhase;
  readonly hp: number;
  readonly maxHp: number;
  /** Inimigos vivos + spawns ainda telegrafados. */
  readonly enemiesAlive: number;
  readonly kills: number;
  readonly elapsedMs: number;
  /** Prêmio acumulado que será creditado se extrair agora. */
  readonly reward: ArenaReward;
  readonly perkCounts: ArenaPerkCounts;
  readonly perkChoices: readonly ArenaPerkId[];
  readonly outcome: ArenaOutcome | null;
}

export function createInactiveArenaState(): ArenaHudState {
  return {
    active: false,
    seed: 0,
    wave: 0,
    wavesCleared: 0,
    phase: 'idle',
    hp: 0,
    maxHp: 0,
    enemiesAlive: 0,
    kills: 0,
    elapsedMs: 0,
    reward: emptyArenaReward(),
    perkCounts: {},
    perkChoices: [],
    outcome: null,
  };
}

export interface ArenaSettlementInput {
  readonly outcome: ArenaOutcome;
  readonly seed: number;
  readonly wavesCleared: number;
  readonly kills: number;
  readonly elapsedMs?: number;
}

export interface ArenaSettlementGrant {
  readonly credits: number;
  readonly items: readonly ArenaRewardItem[];
  /** Itens que não couberam em Stash/Mochila e viraram CR pelo valor de tabela. */
  readonly convertedItems: readonly ArenaRewardItem[];
  readonly convertedCredits: number;
}

export interface ArenaSettlementResult {
  readonly outcome: ArenaOutcome;
  readonly seed: number;
  readonly wavesCleared: number;
  readonly kills: number;
  readonly reward: ArenaReward;
  readonly granted: ArenaSettlementGrant | null;
  readonly xp: number;
  readonly xpSummary: XpGainedSummary;
}

export interface ArenaEndedPayload {
  readonly outcome: ArenaOutcome;
  readonly seed: number;
  readonly wavesCleared: number;
  readonly kills: number;
  readonly elapsedMs: number;
  readonly reward: ArenaReward;
  readonly granted: ArenaSettlementGrant | null;
  readonly xp: number;
  readonly xpSummary: XpGainedSummary;
}

/** Utilitário puro de apresentação para HUD/overlay. */
export function rewardItemDisplayName(
  item: ArenaRewardItem,
  defs: Readonly<Record<string, { readonly name: string }>>,
): string {
  return defs[item.defId]?.name ?? item.defId;
}
