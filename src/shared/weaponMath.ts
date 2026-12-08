/**
 * Matemática pura de armas, dispersão, recuo, recarga e varredura de projétil.
 *
 * WP0 congela as assinaturas; a implementação é do WP2.
 */
import type { RectLike } from './combat';
import type { EquipSlot } from './items';
import type { Vec2 } from './state';
import type {
  EffectiveWeaponStats,
  ModDef,
  ProjectileSweepResult,
  SweepTarget,
  WeaponDef,
  WeaponRuntimeState,
} from './weapons';

/** Atributos base da arma com os multiplicadores de todos os mods acoplados. */
export function effectiveWeaponStats(
  weapon: WeaponDef,
  mods: Partial<Record<EquipSlot, ModDef | undefined>>,
): EffectiveWeaponStats {
  void weapon;
  void mods;
  throw new Error('not implemented');
}

/** Recupera a dispersão com o tempo, sem ficar abaixo da base nem acima do teto. */
export function updateSpread(
  current: number,
  dtSec: number,
  stats: EffectiveWeaponStats,
): number {
  void current;
  void dtSec;
  void stats;
  throw new Error('not implemented');
}

/** Dispersão após um tiro. */
export function applyShotSpread(
  current: number,
  stats: EffectiveWeaponStats,
): number {
  void current;
  void stats;
  throw new Error('not implemented');
}

/** Recupera o recuo com o tempo. */
export function updateRecoil(
  current: number,
  dtSec: number,
  stats: EffectiveWeaponStats,
): number {
  void current;
  void dtSec;
  void stats;
  throw new Error('not implemented');
}

/** Recuo após um tiro (soma, limitado a um teto seguro). */
export function applyShotRecoil(
  current: number,
  stats: EffectiveWeaponStats,
): number {
  void current;
  void stats;
  throw new Error('not implemented');
}

export function canFire(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): boolean {
  void state;
  void now;
  void stats;
  throw new Error('not implemented');
}

/** Consome munição, agenda o próximo tiro e atualiza dispersão/recuo. */
export function registerShot(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): void {
  void state;
  void now;
  void stats;
  throw new Error('not implemented');
}

export function startReload(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): boolean {
  void state;
  void now;
  void stats;
  throw new Error('not implemented');
}

/** Finaliza a recarga; muta o estado e devolve a reserva restante. */
export function finishReload(
  state: WeaponRuntimeState,
  stats: EffectiveWeaponStats,
  reserve: number,
): { ammoInMagazine: number; reserve: number } {
  void state;
  void stats;
  void reserve;
  throw new Error('not implemented');
}

/** Ângulos dos pellets distribuídos dentro da dispersão atual. */
export function pelletAngles(
  baseAngleDeg: number,
  spreadDeg: number,
  pellets: number,
  rng: () => number,
): number[] {
  void baseAngleDeg;
  void spreadDeg;
  void pellets;
  void rng;
  throw new Error('not implemented');
}

/** Primeiro contato do segmento com sólidos/alvos (sem tunelamento). */
export function sweepProjectile(
  from: Vec2,
  to: Vec2,
  solids: readonly RectLike[],
  targets: readonly SweepTarget[],
): ProjectileSweepResult {
  void from;
  void to;
  void solids;
  void targets;
  throw new Error('not implemented');
}
