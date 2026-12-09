/**
 * Constantes nomeadas da v0.4/D2 (iluminação, FoW e lanterna).
 *
 * Módulo PURO: sem Phaser/React, testável em Node. O `src/game/config.ts`
 * reexporta estes valores para o wiring da cena; os sistemas consomem a fonte
 * única daqui. Nenhum valor depende de seed/tempo — são apenas tuning de
 * playtest (GDD §5, paleta 70/25/5).
 */
import {
  LANTERN_CONE_HALF_ANGLE_DEG,
  LANTERN_CONE_RANGE_PX,
} from '../../shared/visibilityMath';

/** Emissivos funcionais (GDD §5): âmbar/vermelho/ciano/frio. */
export const EMISSIVE_COLORS = {
  amber: 0xffb347,
  red: 0xff5545,
  cyan: 0x22d3ee,
  cyanCore: 0x8ef2ff,
  cold: 0x9fe8d5,
} as const;

/**
 * Tuning da iluminação. "70/25/5": o overlay escuro cobre o cenário (70%), a
 * luz fria/esverdeada da lanterna abre o cone (25%) e os emissivos são pontos
 * pequenos e brilhantes desenhados ACIMA do overlay (5%).
 */
export const LIGHTING_TUNING = {
  /** Cor do overlay de escuridão (esverdeado muito escuro). */
  darknessColor: 0x030806,
  /** Opacidade base: o mundo ainda é vagamente legível fora do cone. */
  darknessAlpha: 0.92,

  /** Halo frio/esverdeado ao redor do operador (luz ambiente mínima). */
  ambientGlowRadiusPx: 250,
  ambientGlowAlpha: 0.2,
  /** Lavagem verde-fria aplicada abaixo do overlay (25% da paleta). */
  ambientTintAlpha: 0.06,
  /** Núcleo da lanterna, ao redor do operador. */
  lanternCoreRadiusPx: 74,
  lanternCoreAlpha: 0.95,

  /** Cone da lanterna: meia-abertura e alcance em px. */
  coneHalfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
  coneRangePx: LANTERN_CONE_RANGE_PX,
  /** Raios por polígono (ímpar para simetria); orçamento fixo por recompute. */
  coneRayCount: 25,
  /** Intervalo mínimo entre recomputes do raycast do cone. */
  coneRecomputeIntervalMs: 90,
  /** Recompute imediato quando o operador se move/vira além destes limiares. */
  coneMoveEpsilonPx: 16,
  coneAimEpsilonDeg: 3,
  /** Fator do cone interno (mais brilhante) em relação ao externo. */
  coneCoreScale: 0.62,
  coneEdgeAlpha: 0.72,
  coneCoreAlpha: 0.92,

  /** Profundidade do overlay e da camada de emissivos. */
  depth: 900,

  /** Duração/raio dos clarões transitórios (eventos de tiro/explosão). */
  muzzleFlashMs: 110,
  muzzleFlashRadiusPx: 44,
  explosionFlashMs: 320,
  explosionFlashRadiusPx: 180,
  maxFlashes: 12,

  /** Beacon ciano de extração. */
  beaconGlowRadiusPx: 72,
  beaconHoleAlpha: 0.55,
  /** Visor vermelho do inimigo. */
  visorRadiusPx: 5,
  visorHoleAlpha: 0.7,
  /** Período visual do pulso (somente cosmético; não afeta gameplay). */
  emissivePulseMs: 900,
} as const;

/** Tuning do Fog of War (mesmo cone da lanterna, recompute orçamentado). */
export const FOG_TUNING = {
  recomputeIntervalMs: 100,
  moveEpsilonPx: 18,
  aimEpsilonDeg: 4,
  halfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
  rangePx: LANTERN_CONE_RANGE_PX,
} as const;

/** Aliases nomeados para o tuning usado pela IA na reação à lanterna. */
export const V04_LANTERN_CONE_HALF_ANGLE_DEG = LIGHTING_TUNING.coneHalfAngleDeg;
export const V04_LANTERN_CONE_RANGE_PX = LIGHTING_TUNING.coneRangePx;
