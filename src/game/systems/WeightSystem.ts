import { clamp } from '../../shared/math';
import type { WeightBand } from '../../shared/state';

/**
 * Faixas de peso do GDD (plano, seção 9.4).
 *
 * `weightRatio` é um número de debug 0..1.2: 1.0 = 100% da capacidade
 * (40 kg). Acima de 1.0 o operador fica sobrecarregado e não pode usar o
 * grappling hook.
 *
 * O tipo canônico vive em `state.ts` (contrato do snapshot) e é reexportado
 * aqui para consumidores do WeightSystem.
 */
export type { WeightBand };

export interface WeightProfile {
  readonly band: WeightBand;
  readonly speedMultiplier: number;
  readonly jumpMultiplier: number;
  readonly grappleEnabled: boolean;
  readonly tiltDegrees: number;
}

export const WEIGHT_LIMITS = {
  minRatio: 0,
  maxRatio: 1.2,
  maxKg: 40,
} as const;

const PROFILES: Record<WeightBand, WeightProfile> = {
  light: {
    band: 'light',
    speedMultiplier: 1,
    jumpMultiplier: 1,
    grappleEnabled: true,
    tiltDegrees: 0,
  },
  nominal: {
    band: 'nominal',
    speedMultiplier: 0.85,
    jumpMultiplier: 0.92,
    grappleEnabled: true,
    tiltDegrees: 2,
  },
  heavy: {
    band: 'heavy',
    speedMultiplier: 0.65,
    jumpMultiplier: 0.78,
    grappleEnabled: true,
    tiltDegrees: 4,
  },
  overloaded: {
    band: 'overloaded',
    speedMultiplier: 0.45,
    jumpMultiplier: 0.65,
    grappleEnabled: false,
    tiltDegrees: 6,
  },
};

/** Normaliza o ratio para 0..1.2. Valores não finitos caem em 0. */
export function clampWeightRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) {
    return WEIGHT_LIMITS.minRatio;
  }

  return clamp(ratio, WEIGHT_LIMITS.minRatio, WEIGHT_LIMITS.maxRatio);
}

/**
 * Faixa do ratio normalizado.
 *
 * Limites: `<0.5` leve; `0.5–<0.85` nominal; `0.85–1.0` pesado; `>1.0`
 * sobrecarregado. Os cortes coincidem com o overlay do lab.
 */
export function getWeightBand(ratio: number): WeightBand {
  const value = clampWeightRatio(ratio);

  if (value < 0.5) {
    return 'light';
  }

  if (value < 0.85) {
    return 'nominal';
  }

  if (value <= 1) {
    return 'heavy';
  }

  return 'overloaded';
}

export function getWeightProfile(ratio: number): WeightProfile {
  return PROFILES[getWeightBand(ratio)];
}

/** Aplica o multiplicador de velocidade da faixa. */
export function applyWeightToSpeed(baseSpeed: number, ratio: number): number {
  return baseSpeed * getWeightProfile(ratio).speedMultiplier;
}

/** Aplica o multiplicador de impulso de pulo da faixa. */
export function applyWeightToJump(baseJumpVelocity: number, ratio: number): number {
  return baseJumpVelocity * getWeightProfile(ratio).jumpMultiplier;
}

/** Grapple só é permitido até 100% da capacidade. */
export function isGrappleAllowed(ratio: number): boolean {
  return getWeightProfile(ratio).grappleEnabled;
}

/**
 * Capacidade nominal efetiva em kg (40 kg + bônus de talento, ex.: +6 kg do
 * `logistics_capacity`). Bônus inválido/negativo é ignorado.
 */
export function effectiveNominalWeightKg(bonusKg = 0): number {
  const bonus =
    typeof bonusKg === 'number' && Number.isFinite(bonusKg) && bonusKg > 0
      ? bonusKg
      : 0;
  return WEIGHT_LIMITS.maxKg + bonus;
}

/** Teto absoluto efetivo em kg (nominal × 1,2; 48 kg sem talento). */
export function effectiveMaxWeightKg(bonusKg = 0): number {
  return effectiveNominalWeightKg(bonusKg) * WEIGHT_LIMITS.maxRatio;
}

/** Peso em kg exibido no HUD: 1.0 = capacidade nominal, saturado nela. */
export function weightRatioToKg(
  ratio: number,
  nominalCapacityKg: number = WEIGHT_LIMITS.maxKg,
): number {
  const capacity =
    Number.isFinite(nominalCapacityKg) && nominalCapacityKg > 0
      ? nominalCapacityKg
      : WEIGHT_LIMITS.maxKg;
  return Math.min(clampWeightRatio(ratio), 1) * capacity;
}

/**
 * Converte massa em kg para o ratio de peso: `clamp(kg / capacidade, 0, 1.2)`.
 *
 * Sem bônus: 40 kg ⇒ 1.0 (capacidade nominal) e 48 kg ⇒ 1.2 (teto). Com o
 * talento de +6 kg a capacidade nominal vira 46 kg (1.0) e o teto 55,2 kg.
 * `NaN` cai em 0; infinito satura no limite correspondente.
 */
export function kgToWeightRatio(
  kg: number,
  nominalCapacityKg: number = WEIGHT_LIMITS.maxKg,
): number {
  if (Number.isNaN(kg)) {
    return WEIGHT_LIMITS.minRatio;
  }

  const capacity =
    Number.isFinite(nominalCapacityKg) && nominalCapacityKg > 0
      ? nominalCapacityKg
      : WEIGHT_LIMITS.maxKg;

  return clamp(kg / capacity, WEIGHT_LIMITS.minRatio, WEIGHT_LIMITS.maxRatio);
}
