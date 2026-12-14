/**
 * Especificação pura do visual dos inimigos (WP2.2).
 *
 * Sem Phaser: os testes de rig/fallback e o `EnemyVisual` compartilham a
 * mesma fonte de chaves do catálogo, escalas lógicas e frames dos mutantes.
 * Todos os assets continuam vindo do `asset_catalog.json`.
 */
import type { EnemyArchetypeId } from '../../../shared/combat';

export interface EnemyRigSpec {
  readonly kind: 'rig';
  readonly body: string;
  readonly backpack: string;
  readonly foot: string;
  readonly hand: string;
  readonly weapon: string;
  /** Escala lógica do container do rig (heavy ~1.10×, boss ~1.45×). */
  readonly scale: number;
}

export interface EnemyMutantSpriteSpec {
  readonly kind: 'mutant';
  readonly idle: string;
  readonly move: string;
  readonly eyeSocket: string;
  readonly feetSocket: string;
  /** O PNG HD vem em 3×; a exibição usa a escala de catálogo (1/3). */
  readonly pixelDensity: 3;
  /** Origem base-centro normalizada (pivot do catálogo). */
  readonly originX: 0.5;
  readonly originY: 1;
}

export type EnemyVisualSpec = EnemyRigSpec | EnemyMutantSpriteSpec;

export const ENEMY_VISUAL_SPECS: Readonly<
  Record<EnemyArchetypeId, EnemyVisualSpec>
> = {
  scavenger: {
    kind: 'rig',
    body: 'char_scavenger_body',
    backpack: 'char_scavenger_backpack_scrap',
    foot: 'char_scavenger_foot',
    hand: 'char_scavenger_hand',
    weapon: 'weapon_shotgun',
    scale: 1,
  },
  corporate: {
    kind: 'rig',
    body: 'char_corporate_body',
    backpack: 'char_corporate_backpack_radio',
    foot: 'char_corporate_foot',
    hand: 'char_corporate_hand',
    weapon: 'weapon_smg',
    scale: 1,
  },
  heavy: {
    kind: 'rig',
    body: 'char_heavy_body',
    backpack: 'char_heavy_backpack',
    foot: 'char_heavy_foot',
    hand: 'char_heavy_hand',
    weapon: 'weapon_rifle',
    scale: 1.1,
  },
  researcher: {
    kind: 'rig',
    body: 'char_researcher_body',
    backpack: 'char_researcher_backpack',
    foot: 'char_researcher_foot',
    hand: 'char_researcher_hand',
    weapon: 'weapon_pistol',
    scale: 1,
  },
  mutant_stalker: {
    kind: 'mutant',
    idle: 'enemy_mutant_stalker_idle',
    move: 'enemy_mutant_stalker_move',
    eyeSocket: 'eye',
    feetSocket: 'feet_origin',
    pixelDensity: 3,
    originX: 0.5,
    originY: 1,
  },
  mutant_brute: {
    kind: 'mutant',
    idle: 'enemy_mutant_brute_idle',
    move: 'enemy_mutant_brute_move',
    eyeSocket: 'eye',
    feetSocket: 'feet_origin',
    pixelDensity: 3,
    originX: 0.5,
    originY: 1,
  },
  boss_warden: {
    kind: 'rig',
    body: 'boss_warden_body',
    backpack: 'boss_warden_backpack',
    foot: 'boss_warden_foot',
    hand: 'boss_warden_hand',
    weapon: 'weapon_grenade_launcher',
    scale: 1.45,
  },
};

export function enemyVisualSpecFor(archetypeId: string): EnemyVisualSpec {
  if (archetypeId in ENEMY_VISUAL_SPECS) {
    return ENEMY_VISUAL_SPECS[archetypeId as EnemyArchetypeId];
  }
  return ENEMY_VISUAL_SPECS.scavenger;
}

/** Escala de exibição do frame HD 3× dos mutantes (1/3). */
export function mutantCatalogDisplayScale(pixelDensity = 3): number {
  return Number.isFinite(pixelDensity) && pixelDensity > 0 ? 1 / pixelDensity : 1;
}

/**
 * Perfis de fallback geométrico (usados quando a chave falta no catálogo).
 * Mantém silhuetas proporcionais e cores distintas por arquétipo.
 */
export interface EnemyFallbackProfile {
  readonly shape: 'capsule' | 'circle' | 'rect';
  readonly color: string;
  readonly label: string;
  readonly width: number;
  readonly height: number;
}

export const ENEMY_FALLBACK_PROFILES: Readonly<
  Record<EnemyArchetypeId, EnemyFallbackProfile>
> = {
  scavenger: { shape: 'capsule', color: '#9c5a34', label: 'SCAV', width: 36, height: 44 },
  corporate: { shape: 'capsule', color: '#6f7f4c', label: 'CORP', width: 36, height: 44 },
  heavy: { shape: 'capsule', color: '#36424a', label: 'HEAVY', width: 36, height: 44 },
  researcher: { shape: 'capsule', color: '#8a844a', label: 'TECH', width: 36, height: 44 },
  mutant_stalker: { shape: 'capsule', color: '#6c746e', label: 'STALKER', width: 36, height: 28 },
  mutant_brute: { shape: 'capsule', color: '#584c4a', label: 'BRUTE', width: 44, height: 48 },
  boss_warden: { shape: 'capsule', color: '#5c4238', label: 'WARDEN', width: 52, height: 64 },
};
