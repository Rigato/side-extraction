/**
 * Estatísticas efetivas da bancada de arma.
 *
 * Deriva tudo de `WEAPON_DEFS` + `MOD_DEFS` (fonte da verdade de gameplay):
 * nenhum número é inventado na UI. As barras recebem um `percent` 0–100
 * normalizado por tetos de leitura e um `delta` opcional quando um mod muda o
 * atributo em relação à arma "crua".
 */
import type { EquipSlot, ItemInstance } from '../../shared/items';
import {
  getModDef,
  getWeaponDef,
  type EffectiveWeaponStats,
  type ModDef,
  type WeaponDef,
} from '../../shared/weapons';

/** Referências de escala das barras (apenas leitura visual). */
const SCALE = {
  damage: 60,
  rpm: 900,
  magazine: 48,
} as const;

export interface WeaponStatBar {
  readonly id: 'damage' | 'stability' | 'rpm' | 'magazine';
  readonly label: string;
  /** Valor efetivo legível (ex.: 54, 100%, 720, 45). */
  readonly display: string;
  /** 0–100 para a barra segmentada. */
  readonly percent: number;
  /** Variação percentual vs. arma sem mods; `null` quando não muda. */
  readonly deltaPercent: number | null;
}

export interface WeaponBenchView {
  readonly weapon: WeaponDef;
  readonly stats: EffectiveWeaponStats;
  readonly bars: readonly WeaponStatBar[];
  /** Mods acoplados por slot (somente os presentes). */
  readonly mods: Partial<Record<EquipSlot, ItemInstance>>;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

/** Aplica os multiplicadores de todos os mods acoplados, na mesma ordem do backend. */
export function effectiveWeaponStats(
  weapon: WeaponDef,
  mods: Partial<Record<EquipSlot, ItemInstance>> | null | undefined,
): EffectiveWeaponStats {
  const applied: ModDef[] = [];

  for (const slot of ['muzzle', 'optic', 'underbarrel', 'magazine'] as const) {
    const mod = mods?.[slot];
    const def = mod ? getModDef(mod.defId) : undefined;
    if (def) {
      applied.push(def);
    }
  }

  return applied.reduce<EffectiveWeaponStats>(
    (stats, mod) => ({
      damage: stats.damage * (mod.damageMultiplier ?? 1),
      pellets: stats.pellets,
      rpm: stats.rpm,
      magazineSize: Math.max(
        1,
        Math.round(stats.magazineSize * (mod.magazineMultiplier ?? 1)),
      ),
      reloadMs: stats.reloadMs * (mod.reloadMultiplier ?? 1),
      projectileSpeed: stats.projectileSpeed,
      spreadBaseDeg: stats.spreadBaseDeg * (mod.spreadMultiplier ?? 1),
      spreadPerShotDeg: stats.spreadPerShotDeg,
      spreadMaxDeg: stats.spreadMaxDeg,
      spreadRecoveryDegPerSec: stats.spreadRecoveryDegPerSec,
      recoilKickDeg: stats.recoilKickDeg * (mod.recoilMultiplier ?? 1),
      recoilLateralDeg: stats.recoilLateralDeg,
      recoilRecoveryDegPerSec: stats.recoilRecoveryDegPerSec,
      recoilLateralRecoveryDegPerSec: stats.recoilLateralRecoveryDegPerSec,
      noiseRadius: stats.noiseRadius * (mod.noiseMultiplier ?? 1),
      ttlMs: stats.ttlMs,
    }),
    { ...weapon },
  );
}

function delta(base: number, effective: number): number | null {
  if (!Number.isFinite(base) || base === 0) {
    return null;
  }
  const change = ((effective - base) / base) * 100;
  return Math.abs(change) < 0.5 ? null : change;
}

/**
 * Visão pronta da bancada: stats efetivos + quatro barras.
 *
 * ESTABILIDADE combina o inverso do coice vertical (60%) e da dispersão base
 * (40%); é a leitura que o jogador sente ao mirar, sem esconder os números
 * reais mostrados em cada card.
 */
export function buildWeaponBench(
  item: ItemInstance | null,
  mods: Partial<Record<EquipSlot, ItemInstance>> | null | undefined = item?.mods,
): WeaponBenchView | null {
  if (!item) {
    return null;
  }

  const weapon = getWeaponDef(item.defId);
  if (!weapon) {
    return null;
  }

  const stats = effectiveWeaponStats(weapon, mods);
  const baseDamage = weapon.damage * weapon.pellets;
  const damage = stats.damage * stats.pellets;
  const baseStability =
    1 - Math.min(1, weapon.recoilKickDeg / 12) * 0.6 - Math.min(1, weapon.spreadBaseDeg / 12) * 0.4;
  const stability =
    1 - Math.min(1, stats.recoilKickDeg / 12) * 0.6 - Math.min(1, stats.spreadBaseDeg / 12) * 0.4;

  const attached: Partial<Record<EquipSlot, ItemInstance>> = {};
  for (const slot of ['muzzle', 'optic', 'underbarrel', 'magazine'] as const) {
    const mod = mods?.[slot];
    if (mod) {
      attached[slot] = mod;
    }
  }

  const bars: WeaponStatBar[] = [
    {
      id: 'damage',
      label: 'DANO',
      display: damage.toFixed(0),
      percent: clampPercent((damage / SCALE.damage) * 100),
      deltaPercent: delta(baseDamage, damage),
    },
    {
      id: 'stability',
      label: 'ESTABILIDADE',
      display: `${Math.round(clampPercent(stability * 100))}%`,
      percent: clampPercent(stability * 100),
      deltaPercent: delta(baseStability, stability),
    },
    {
      id: 'rpm',
      label: 'CADÊNCIA',
      display: `${Math.round(stats.rpm)} RPM`,
      percent: clampPercent((stats.rpm / SCALE.rpm) * 100),
      deltaPercent: delta(weapon.rpm, stats.rpm),
    },
    {
      id: 'magazine',
      label: 'CAPACIDADE',
      display: `${stats.magazineSize}`,
      percent: clampPercent((stats.magazineSize / SCALE.magazine) * 100),
      deltaPercent: delta(weapon.magazineSize, stats.magazineSize),
    },
  ];

  return { weapon, stats, bars, mods: attached };
}
