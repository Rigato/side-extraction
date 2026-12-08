/**
 * Contratos de armas, mods e consumíveis.
 *
 * WP0 congela os tipos; as definições (WEAPON_DEFS/MOD_DEFS) e a matemática
 * são do WP2.
 */
import type { AmmoType, EquipSlot, ItemId } from './items';

export type FireMode = 'semi' | 'auto';

export interface WeaponDef {
  readonly id: ItemId;
  readonly ammoType: AmmoType;
  readonly fireMode: FireMode;
  readonly damage: number;
  readonly pellets: number;
  readonly rpm: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  readonly projectileSpeed: number;
  readonly spreadBaseDeg: number;
  readonly spreadPerShotDeg: number;
  readonly spreadMaxDeg: number;
  readonly spreadRecoveryDegPerSec: number;
  readonly recoilKickDeg: number;
  readonly recoilRecoveryDegPerSec: number;
  readonly noiseRadius: number;
  readonly ttlMs: number;
}

export interface ModDef {
  readonly id: ItemId;
  readonly slot: EquipSlot;
  readonly spreadMultiplier?: number;
  readonly recoilMultiplier?: number;
  readonly noiseMultiplier?: number;
  readonly damageMultiplier?: number;
  readonly magazineMultiplier?: number;
  readonly reloadMultiplier?: number;
}

export interface ConsumableDef {
  readonly id: ItemId;
  readonly healAmount?: number;
  readonly cooldownMs: number;
}

/** Atributos da arma já com os multiplicadores dos mods aplicados. */
export interface EffectiveWeaponStats {
  readonly damage: number;
  readonly pellets: number;
  readonly rpm: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  readonly projectileSpeed: number;
  readonly spreadBaseDeg: number;
  readonly spreadPerShotDeg: number;
  readonly spreadMaxDeg: number;
  readonly spreadRecoveryDegPerSec: number;
  readonly recoilKickDeg: number;
  readonly recoilRecoveryDegPerSec: number;
  readonly noiseRadius: number;
  readonly ttlMs: number;
}

/** Estado volátil de uma arma equipada durante a run. */
export interface WeaponRuntimeState {
  instanceId: string;
  ammoInMagazine: number;
  /** Relógio da cena (ms). 0 = não recarregando. */
  reloadingUntil: number;
  nextShotAt: number;
  spreadDeg: number;
  recoilOffsetDeg: number;
}

/** Alvo retangular para a varredura contínua de projétil. */
export interface SweepTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ProjectileSweepResult {
  readonly hit: 'solid' | 'target' | null;
  readonly targetId: string | null;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
}
