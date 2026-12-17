/**
 * Contratos de combate, facções e arquétipos de inimigo.
 * WP0 congela os tipos; relações e matemática são do WP3.
 */
import type { Vec2 } from './state';

export type FactionId = 'player' | 'scavenger' | 'corporate' | 'mutant';

export type Relation = 'friendly' | 'hostile' | 'neutral';

export interface RectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Ataque corpo-a-corpo de mutantes (WP2.2). */
export interface EnemyMeleeSpec {
  readonly rangePx: number;
  readonly damage: number;
  readonly cooldownMs: number;
  readonly knockbackPx: number;
  /** Distância máxima em que a investida acelera (ex.: Brute). */
  readonly chargeRangePx?: number;
  /** Multiplicador de velocidade durante a investida. */
  readonly chargeSpeedFactor?: number;
}

/** Ritmo do morteiro 40mm telegrafado do chefe (WP2.2). */
export interface EnemyBossSpec {
  readonly telegraphMs: number;
  readonly enragedTelegraphMs: number;
  readonly cooldownMs: number;
  readonly enragedCooldownMs: number;
  /** Fase 2 (fúria) quando HP/HPmax <= threshold. */
  readonly enrageThreshold: number;
  readonly explosionDamage: number;
  readonly explosionRadiusPx: number;
  readonly mortarRangePx: number;
}

export type EnemyBehavior = 'standard' | 'evasive' | 'melee' | 'boss';

export interface EnemyArchetype {
  readonly id: string;
  readonly name: string;
  readonly faction: FactionId;
  readonly hp: number;
  readonly speed: number;
  readonly sightRange: number;
  readonly sightConeDeg: number;
  readonly fireRange: number;
  readonly damage: number;
  /** Projéteis por disparo (ex.: scavenger com espingarda = 4). Omitido = 1. */
  readonly pellets?: number;
  readonly rpm: number;
  readonly burst: number;
  readonly spreadDeg: number;
  readonly projectileSpeed: number;
  readonly lootTableId: string;
  /** Redução percentual de dano (armadura própria, 0..1). */
  readonly damageReduction?: number;
  /** Comportamento tático; omitido = 'standard' (ranged clássico). */
  readonly behavior?: EnemyBehavior;
  /** Configuração de ataque melee (mutantes). */
  readonly melee?: EnemyMeleeSpec;
  /** Reage agressivamente à lanterna do jogador (mutantes). */
  readonly reactToLight?: boolean;
  /** Configuração do chefe (morteiro 40mm telegrafado/fases). */
  readonly boss?: EnemyBossSpec;
  /** Capacidade do inventário interno de looting autônomo (itens). */
  readonly lootCapacity?: number;
  /** Arma visual/upgrade inicial via catálogo (`weapon_*`). */
  readonly weaponKey?: string;
}

export interface PerceptionInput {
  readonly eye: Vec2;
  readonly facingDeg: number;
  readonly coneDeg: number;
  readonly range: number;
  readonly target: Vec2;
  readonly solids: readonly RectLike[];
}

/**
 * Matriz simétrica de relações entre facções.
 * Jogador é hostil às duas facções de inimigos; sucateiros e corporativos
 * também se atacam entre si. Mesma facção é sempre amigável.
 */
export const FACTION_RELATIONS = {
  player: {
    player: 'friendly',
    scavenger: 'hostile',
    corporate: 'hostile',
    mutant: 'hostile',
  },
  scavenger: {
    player: 'hostile',
    scavenger: 'friendly',
    corporate: 'hostile',
    mutant: 'hostile',
  },
  corporate: {
    player: 'hostile',
    scavenger: 'hostile',
    corporate: 'friendly',
    mutant: 'hostile',
  },
  mutant: {
    player: 'hostile',
    scavenger: 'hostile',
    corporate: 'hostile',
    mutant: 'friendly',
  },
} as const satisfies Readonly<Record<FactionId, Readonly<Record<FactionId, Relation>>>>;

export function getRelation(source: FactionId, target: FactionId): Relation {
  return FACTION_RELATIONS[source][target];
}

/** Só há dano entre facções hostis; aliados e a própria facção são imunes. */
export function canDamage(source: FactionId, target: FactionId): boolean {
  return getRelation(source, target) === 'hostile';
}

export type EnemyArchetypeId =
  | 'scavenger'
  | 'corporate'
  | 'heavy'
  | 'researcher'
  | 'mutant_stalker'
  | 'mutant_brute'
  | 'boss_warden';

/**
 * Stats da seção 7.3 do plano da Etapa 2 + arquétipos P2.2 (WP2.2).
 *
 * Balanceamento documentado (vida/base):
 * - heavy: Juggernaut corporativo, 190 HP, 35% de armadura própria, lento,
 *   rifle de assalto; protege cofres/áreas de alto tier.
 * - researcher: técnico evasivo, 50 HP, pistola de autodefesa, foge quando
 *   pressionado e carrega 4 itens (eletrônicos/med suprimentos/keycard).
 * - mutant_stalker: mutante rápido (145 px/s), melee 11 de dano com 650 ms de
 *   recarga; reage agressivamente à lanterna.
 * - mutant_brute: mutante pesado (180 HP), investida melee de 18 de dano,
 *   empurrão forte (340 px/s) e recarga de 1350 ms.
 * - boss_warden: "Vigia de Caldeira", 520 HP, 45% de armadura, morteiro 40mm
 *   telegrafado (950 ms; 650 ms na fúria) e explosão de raio 120 px.
 */
export const ENEMY_ARCHETYPES: Readonly<Record<EnemyArchetypeId, EnemyArchetype>> = {
  scavenger: {
    id: 'scavenger',
    name: 'Sucateiro',
    faction: 'scavenger',
    hp: 60,
    speed: 70,
    sightRange: 420,
    sightConeDeg: 140,
    fireRange: 360,
    damage: 5,
    pellets: 4,
    rpm: 120,
    burst: 1,
    spreadDeg: 10,
    projectileSpeed: 900,
    lootTableId: 'scavenger_loot',
  },
  corporate: {
    id: 'corporate',
    name: 'Soldado Corporativo',
    faction: 'corporate',
    hp: 98,
    speed: 95,
    sightRange: 560,
    sightConeDeg: 120,
    fireRange: 480,
    damage: 10,
    rpm: 500,
    burst: 3,
    spreadDeg: 2.5,
    projectileSpeed: 1100,
    lootTableId: 'corporate_loot',
  },
  heavy: {
    id: 'heavy',
    name: 'Juggernaut Corporativo',
    faction: 'corporate',
    hp: 190,
    speed: 55,
    sightRange: 520,
    sightConeDeg: 110,
    fireRange: 430,
    damage: 14,
    rpm: 220,
    burst: 2,
    spreadDeg: 4,
    projectileSpeed: 1000,
    lootTableId: 'heavy_loot',
    damageReduction: 0.35,
    behavior: 'standard',
    lootCapacity: 2,
    weaponKey: 'weapon_rifle',
  },
  researcher: {
    id: 'researcher',
    name: 'Pesquisador Técnico',
    faction: 'corporate',
    hp: 50,
    speed: 105,
    sightRange: 470,
    sightConeDeg: 130,
    fireRange: 300,
    damage: 5,
    rpm: 90,
    burst: 1,
    spreadDeg: 6,
    projectileSpeed: 850,
    lootTableId: 'researcher_loot',
    behavior: 'evasive',
    lootCapacity: 4,
    weaponKey: 'weapon_pistol',
  },
  mutant_stalker: {
    id: 'mutant_stalker',
    name: 'Stalker Mutante',
    faction: 'mutant',
    hp: 65,
    speed: 145,
    sightRange: 500,
    sightConeDeg: 145,
    fireRange: 0,
    damage: 11,
    rpm: 60,
    burst: 1,
    spreadDeg: 0,
    projectileSpeed: 0,
    lootTableId: 'mutant_stalker_loot',
    behavior: 'melee',
    reactToLight: true,
    melee: {
      rangePx: 36,
      damage: 11,
      cooldownMs: 650,
      knockbackPx: 150,
    },
  },
  mutant_brute: {
    id: 'mutant_brute',
    name: 'Bruto Mutante',
    faction: 'mutant',
    hp: 180,
    speed: 74,
    sightRange: 440,
    sightConeDeg: 115,
    fireRange: 0,
    damage: 18,
    rpm: 60,
    burst: 1,
    spreadDeg: 0,
    projectileSpeed: 0,
    lootTableId: 'mutant_brute_loot',
    behavior: 'melee',
    reactToLight: true,
    melee: {
      rangePx: 44,
      damage: 18,
      cooldownMs: 1350,
      knockbackPx: 340,
      chargeRangePx: 220,
      chargeSpeedFactor: 2,
    },
  },
  boss_warden: {
    id: 'boss_warden',
    name: 'Vigia de Caldeira',
    faction: 'corporate',
    hp: 520,
    speed: 48,
    sightRange: 640,
    sightConeDeg: 140,
    fireRange: 620,
    damage: 24,
    rpm: 35,
    burst: 1,
    spreadDeg: 0,
    projectileSpeed: 720,
    lootTableId: 'boss_warden_loot',
    damageReduction: 0.45,
    behavior: 'boss',
    lootCapacity: 3,
    weaponKey: 'weapon_grenade_launcher',
    boss: {
      telegraphMs: 950,
      enragedTelegraphMs: 650,
      cooldownMs: 1800,
      enragedCooldownMs: 1150,
      enrageThreshold: 0.5,
      explosionDamage: 34,
      explosionRadiusPx: 120,
      mortarRangePx: 620,
    },
  },
};

/** Busca por id sem cast; devolve null para ids desconhecidos. */
export function getEnemyArchetype(id: string): EnemyArchetype | null {
  if (Object.prototype.hasOwnProperty.call(ENEMY_ARCHETYPES, id)) {
    return ENEMY_ARCHETYPES[id as EnemyArchetypeId];
  }
  return null;
}

const DEG_PER_RAD = 180 / Math.PI;
const CONE_EPSILON_DEG = 1e-9;
const SEGMENT_EPSILON = 1e-12;

/** Normaliza graus para [0, 360); valores não finitos viram 0. */
export function normalizeAngleDeg(angleDeg: number): number {
  if (!Number.isFinite(angleDeg)) {
    return 0;
  }

  const wrapped = angleDeg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

/**
 * Menor diferença assinada entre dois ângulos, em [-180, 180].
 * Positivo = sentido horário na tela (Y para baixo).
 */
export function angleDeltaDeg(aDeg: number, bDeg: number): number {
  const diff = normalizeAngleDeg(aDeg) - normalizeAngleDeg(bDeg);

  if (diff > 180) {
    return diff - 360;
  }
  if (diff < -180) {
    return diff + 360;
  }

  return diff;
}

/**
 * `coneDeg` é o ângulo total do cone (ex.: 140 = ±70 em torno da mira).
 * Bordas contam como dentro; alvo coincidente com a origem também.
 */
export function coneContains(
  origin: Vec2,
  facingDeg: number,
  coneDeg: number,
  target: Vec2,
): boolean {
  if (!Number.isFinite(facingDeg) || !Number.isFinite(coneDeg) || coneDeg < 0) {
    return false;
  }

  const dx = target.x - origin.x;
  const dy = target.y - origin.y;

  if (dx === 0 && dy === 0) {
    return true;
  }

  const targetDeg = Math.atan2(dy, dx) * DEG_PER_RAD;
  return Math.abs(angleDeltaDeg(targetDeg, facingDeg)) <= coneDeg / 2 + CONE_EPSILON_DEG;
}

/** Segmento × AABB, inclusivo nas bordas. */
export function segmentIntersectsRect(from: Vec2, to: Vec2, rect: RectLike): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) <= SEGMENT_EPSILON) {
    if (from.x < rect.x || from.x > rect.x + rect.width) {
      return false;
    }
  } else {
    const inverseDx = 1 / dx;
    let t1 = (rect.x - from.x) * inverseDx;
    let t2 = (rect.x + rect.width - from.x) * inverseDx;

    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }

    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);

    if (tMin > tMax) {
      return false;
    }
  }

  if (Math.abs(dy) <= SEGMENT_EPSILON) {
    if (from.y < rect.y || from.y > rect.y + rect.height) {
      return false;
    }
  } else {
    const inverseDy = 1 / dy;
    let t1 = (rect.y - from.y) * inverseDy;
    let t2 = (rect.y + rect.height - from.y) * inverseDy;

    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }

    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);

    if (tMin > tMax) {
      return false;
    }
  }

  return true;
}

/**
 * linha de visão livre quando nenhum sólido intersecta o segmento `from → to`.
 * Um sólido que contém uma das pontas também bloqueia (caso conservador).
 */
export function hasLineOfSight(from: Vec2, to: Vec2, solids: readonly RectLike[]): boolean {
  for (const solid of solids) {
    if (segmentIntersectsRect(from, to, solid)) {
      return false;
    }
  }

  return true;
}

/**
 * Aplica a redução de dano da armadura equipada (v0.3.2, E3).
 *
 * A fração vem do `EquipmentDef.damageReduction` do item efetivamente
 * equipado (`equip_body_armor_basic` ⇒ 0,25); esta função é pura e
 * multiplicativa, com clamp em 0 para nunca devolver dano negativo.
 * Reduções fora de [0, 1] são toleradas: valores maiores que 1 zeram o dano e
 * valores negativos o aumentam (o chamador valida o `EquipmentDef` no save).
 */
export function applyArmorReduction(damage: number, reduction: number): number {
  return Math.max(0, damage * (1 - reduction));
}

/** Teto combinado de redução física do operador (armadura + capacete). */
export const MAX_PLAYER_DAMAGE_REDUCTION = 0.65;

/** Normaliza uma fração de redução/resistência para [0, 1] (não finitos = 0). */
export function clampReduction(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Soma a redução de armadura e capacete com clamp no teto do operador.
 *
 * A fração é única e aplicada uma vez por `applyArmorReduction`; a penetração
 * multiplica o TOTAL depois da soma (nunca cada peça em separado).
 */
export function combineDamageReduction(
  armorReduction: number,
  helmetReduction: number,
  maxReduction: number = MAX_PLAYER_DAMAGE_REDUCTION,
): number {
  const cap = clampReduction(maxReduction);
  const total = clampReduction(armorReduction) + clampReduction(helmetReduction);
  return Math.min(cap, total);
}

/** Aplica resistência a gás (0 = sem proteção, 1 = imune) sem dano negativo. */
export function applyGasResistance(damage: number, gasResistance: number): number {
  return Math.max(0, damage * (1 - clampReduction(gasResistance)));
}
