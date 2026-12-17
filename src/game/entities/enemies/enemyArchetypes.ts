/**
 * Dados de gameplay dos inimigos da Onda 2.
 *
 * Os stats de combate vêm de `src/shared/combat.ts` (contrato congelado do
 * WP0). Aqui ficam somente os spawns da sala de teste, a seed determinística
 * de morte e o ajuste fino de IA que não altera o contrato do arquétipo.
 */
import type { EnemyArchetypeId } from '../../../shared/combat';
import type { Facing } from '../../../shared/state';

export interface EnemySpawnConfig {
  readonly id: string;
  readonly archetypeId: EnemyArchetypeId;
  /** Pés no topo do sólido (origem 0.5, 1 do corpo). */
  readonly x: number;
  readonly y: number;
  readonly facing: Facing;
  readonly patrolMinX: number;
  readonly patrolMaxX: number;
  /** Seed fixa por spawn: mesma morte ⇒ mesmo loot. */
  readonly deathSeed: number;
}

export interface EnemyAiTuning {
  readonly alertDurationMs: number;
  /** Pausa após terminar a rajada antes de recomeçar. */
  readonly burstRecoveryMs: number;
  readonly approachSpeedFactor: number;
  readonly alertSpeedFactor: number;
  /** Distância horizontal para considerar que chegou ao ponto de alerta. */
  readonly stopDistancePx: number;
  /** Cooldown mínimo (ms) antes de poder iniciar outro recuo tático. */
  readonly retreatCooldownMs?: number;
}

/** FNV-1a 32 bits; determinístico e independente de crypto. */
export function seedFromId(id: string): number {
  let hash = 0x811c9dc5;

  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}

type SeedlessSpawn = Omit<EnemySpawnConfig, 'deathSeed'>;

/**
 * Seis spawns da seção 7.3 do plano. As coordenadas são os pés no topo do
 * sólido; os limites de patrulha recuam das bordas das plataformas para a
 * sonda de chão conseguir virar antes de cair.
 */
const SPAWN_POINTS: readonly SeedlessSpawn[] = [
  {
    id: 'scav_1',
    archetypeId: 'scavenger',
    x: 1900,
    y: 1440,
    facing: 1,
    patrolMinX: 1710,
    patrolMaxX: 2130,
  },
  {
    id: 'scav_2',
    archetypeId: 'scavenger',
    x: 2450,
    y: 1200,
    facing: -1,
    patrolMinX: 2180,
    patrolMaxX: 2620,
  },
  {
    id: 'scav_3',
    archetypeId: 'scavenger',
    x: 2800,
    y: 2016,
    facing: 1,
    patrolMinX: 2660,
    patrolMaxX: 2850,
  },
  {
    id: 'corp_1',
    archetypeId: 'corporate',
    x: 3000,
    y: 800,
    facing: 1,
    patrolMinX: 2900,
    patrolMaxX: 3580,
  },
  {
    id: 'corp_2',
    archetypeId: 'corporate',
    x: 3500,
    y: 2016,
    facing: -1,
    patrolMinX: 2900,
    patrolMaxX: 3580,
  },
  {
    id: 'corp_3',
    archetypeId: 'corporate',
    x: 2300,
    y: 1200,
    facing: 1,
    patrolMinX: 2180,
    patrolMaxX: 2620,
  },
];

export const ENEMY_SPAWNS: readonly EnemySpawnConfig[] = Object.freeze(
  SPAWN_POINTS.map((spawn) => ({
    ...spawn,
    deathSeed: seedFromId(spawn.id),
  })),
);

/**
 * Ajuste de IA. Os valores de visão/tiro continuam exclusivamente em
 * `ENEMY_ARCHETYPES`; estes são tempos de comportamento do protótipo.
 */
export const ENEMY_AI_TUNING: Readonly<Record<EnemyArchetypeId, EnemyAiTuning>> = {
  scavenger: {
    alertDurationMs: 3500,
    burstRecoveryMs: 700,
    approachSpeedFactor: 0.85,
    alertSpeedFactor: 0.8,
    stopDistancePx: 36,
    retreatCooldownMs: 4500,
  },
  corporate: {
    alertDurationMs: 3150,
    burstRecoveryMs: 600,
    approachSpeedFactor: 1,
    alertSpeedFactor: 0.9,
    stopDistancePx: 40,
    retreatCooldownMs: 3500,
  },
  heavy: {
    alertDurationMs: 3750,
    burstRecoveryMs: 1200,
    approachSpeedFactor: 0.8,
    alertSpeedFactor: 0.75,
    stopDistancePx: 40,
  },
  researcher: {
    alertDurationMs: 3200,
    burstRecoveryMs: 1100,
    approachSpeedFactor: 0.9,
    alertSpeedFactor: 0.85,
    stopDistancePx: 44,
  },
  mutant_stalker: {
    alertDurationMs: 3150,
    burstRecoveryMs: 800,
    approachSpeedFactor: 1,
    alertSpeedFactor: 1,
    stopDistancePx: 36,
  },
  mutant_brute: {
    alertDurationMs: 3600,
    burstRecoveryMs: 900,
    approachSpeedFactor: 1,
    alertSpeedFactor: 0.9,
    stopDistancePx: 44,
  },
  boss_warden: {
    alertDurationMs: 9000,
    burstRecoveryMs: 1200,
    approachSpeedFactor: 0.85,
    alertSpeedFactor: 0.8,
    stopDistancePx: 48,
  },
};

export function getEnemySpawn(id: string): EnemySpawnConfig | null {
  return ENEMY_SPAWNS.find((spawn) => spawn.id === id) ?? null;
}
