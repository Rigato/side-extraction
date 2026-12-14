/**
 * Constantes nomeadas da v0.4/D2 + atmosfera v2 (iluminação, FoW e lanterna).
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
  /** Visor do Scavenger (plano de iluminação v2). */
  visorAmber: 0xffa834,
  /** Visor do Corporate (plano de iluminação v2). */
  visorRed: 0xff4438,
  /** Feixe volumétrico branco-esverdeado. */
  beam: 0xb8f5e0,
  /** Luminária fluorescente fria. */
  fixture: 0x9ff5dc,
} as const;

/** Chaves de arte usadas pela iluminação atmosférica v2 (fallback se faltar). */
export const LIGHT_ATMOSPHERE_ASSET_KEYS = {
  maskRadial: 'light_mask_radial',
  maskCone: 'light_mask_cone',
  beamVolumetric: 'light_beam_volumetric',
  fixtureCone: 'light_fixture_cone',
  glowSoft: 'light_glow_soft',
  visorGlow: 'light_visor_glow',
  vignette: 'fx_atmosphere_vignette',
  fogWisp: 'fx_fog_wisp',
  dustMote: 'fx_dust_mote',
} as const;

/** Facções que usam visor emissivo na iluminação. */
export type VisorFaction = 'scavenger' | 'corporate';

/** Cor do visor por facção; desconhecida/Corporate cai no vermelho tático. */
export function visorColorForFaction(faction?: string | null): number {
  return faction === 'scavenger'
    ? EMISSIVE_COLORS.visorAmber
    : EMISSIVE_COLORS.visorRed;
}

/** Hash FNV-1a determinístico para flicker/variações por id (sem Math.random). */
export function hashLightId(id: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Flicker industrial determinístico: ~25% das luminárias (hash do id) têm
 * quedas ocasionais de brilho entre `fixtureFlickerMin` e 1.0. O restante fica
 * estável em 1.0. Mesmo id + mesmo tempo ⇒ mesma intensidade.
 */
export function fixtureFlicker(id: string, elapsedMs: number): number {
  const hash = hashLightId(id);
  if (hash % 4 !== 0) {
    return 1;
  }

  const min = LIGHTING_TUNING.fixtureFlickerMin;
  const seconds = (Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0) / 1000;
  const phase = ((hash >>> 8) % 997) / 997 * Math.PI * 2;
  const gate = Math.sin(seconds * 2.1 + phase);
  if (gate <= 0.76) {
    return 1;
  }

  const intensity = (gate - 0.76) / 0.24;
  const pulse = 0.5 + 0.5 * Math.sin(seconds * 11.7 + phase * 2);
  return 1 - (1 - min) * Math.min(1, intensity) * pulse;
}

/**
 * Tuning da iluminação. "70/25/5": o overlay escuro cobre o cenário (70%), a
 * luz fria/esverdeada da lanterna abre o cone (25%) e os emissivos são pontos
 * pequenos e brilhantes desenhados ACIMA do overlay (5%).
 */
export const LIGHTING_TUNING = {
  /** Cor do overlay de escuridão (esverdeado muito escuro). */
  darknessColor: 0x050a08,
  /** Opacidade base: o mundo ainda é vagamente legível fora do cone. */
  darknessAlpha: 0.89,

  /** RenderTextures de luz em 1/2 resolução do viewport (4× menos fill-rate). */
  rtScale: 0.5,
  /** Penetração da lanterna na face frontal do blocker (leitura de cenário). */
  wallPenetrationPx: 6,

  /** Halo frio/esverdeado ao redor do operador (luz ambiente mínima). */
  ambientGlowRadiusPx: 250,
  ambientGlowAlpha: 0.2,
  /** Lavagem verde-fria aplicada abaixo do overlay (25% da paleta). */
  ambientTintAlpha: 0.06,
  /** Núcleo da lanterna, ao redor do operador. */
  lanternCoreRadiusPx: 74,
  lanternCoreAlpha: 0.92,
  /** Halos suaves (light_mask_radial) que substituem os círculos duros. */
  lanternHaloRadiusPx: 135,
  lanternHaloAlpha: 0.88,
  lanternWideHaloRadiusPx: 240,
  lanternWideHaloAlpha: 0.22,

  /** Cone da lanterna: meia-abertura e alcance em px. */
  coneHalfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
  coneRangePx: LANTERN_CONE_RANGE_PX,
  /** Raios-base regulares; cada quina de blocker contribui com ±épsilon. */
  coneRayCount: 33,
  /** Teto de raios por recompute (base + vértices, ordenados por ângulo). */
  maxConeRays: 96,
  /** Intervalo mínimo entre recomputes do raycast do cone. */
  coneRecomputeIntervalMs: 45,
  /** Recompute imediato quando o operador se move/vira além destes limiares. */
  coneMoveEpsilonPx: 4,
  coneAimEpsilonDeg: 0.8,
  /** Fator do cone interno (mais brilhante) em relação ao externo. */
  coneCoreScale: 0.62,
  coneEdgeAlpha: 0.72,
  coneCoreAlpha: 0.92,
  /** Recuo do início do feixe do muzzle em direção ao peito. */
  lanternMuzzlePullbackPx: 6,

  /** Feixe volumétrico ADD desenhado acima da escuridão. */
  beamAlpha: 0.22,
  beamTint: EMISSIVE_COLORS.beam,
  beamDepthOffset: 0.35,
  /** Peso da textura volumétrica sobre a máscara no `coneRT`. */
  beamTextureAlpha: 0.65,

  /** Profundidade do overlay e da camada de emissivos. */
  depth: 900,

  /** Duração/raio dos clarões transitórios (eventos de tiro/explosão). */
  muzzleFlashMs: 110,
  muzzleFlashRadiusPx: 44,
  explosionFlashMs: 320,
  explosionFlashRadiusPx: 180,
  maxFlashes: 12,
  flashLightAlpha: 0.92,

  /** Beacon ciano de extração. */
  beaconGlowRadiusPx: 72,
  beaconLightRadiusPx: 110,
  beaconHoleAlpha: 0.68,
  beaconGlowOuterAlpha: 0.34,
  beaconGlowCoreAlpha: 0.85,

  /** Visor do inimigo (cor por facção: âmbar Scavenger / vermelho Corporate). */
  visorRadiusPx: 5,
  visorLightRadiusPx: 26,
  visorHoleAlpha: 0.55,
  visorGlowAlpha: 0.86,
  visorGlowScale: 1.15,

  /** Luminárias fluorescentes de teto (prop_light_fixture). */
  fixtureLightRadiusPx: 165,
  fixtureLightAlpha: 0.52,
  fixtureConeAlpha: 0.22,
  fixtureConeScale: 1.2,
  fixtureConeTint: EMISSIVE_COLORS.fixture,
  fixtureGlowAlpha: 0.25,
  fixtureGlowScale: 1.7,
  fixtureGlowScaleY: 0.35,
  fixtureFlickerMin: 0.65,
  fixtureFlickerRatio: 0.25,

  /** Terminais e leitores de keycard (poças ciano sutis). */
  terminalLightRadiusPx: 64,
  terminalLightAlpha: 0.42,
  terminalGlowAlpha: 0.22,
  readerLightRadiusPx: 64,
  readerLightAlpha: 0.42,

  /** WP0.3: focos de fogo (barris/óleo) — âmbar oscilante e quente. */
  fireLightRadiusPx: 150,
  fireHoleAlpha: 0.5,
  fireGlowRadiusPx: 54,
  fireGlowAlpha: 0.36,
  fireTint: EMISSIVE_COLORS.amber,

  /** Vinheta e camadas atmosféricas. */
  vignetteAlpha: 0.4,
  vignetteDepthOffset: 3,
  fogWispAlpha: 0.11,
  fogWispTint: 0x8fb8aa,
  fogWispCount: 10,
  fogWispDriftPx: 22,
  dustMoteCount: 22,
  dustMoteAlphaMin: 0.14,
  dustMoteAlphaMax: 0.28,
  dustMoteDriftPxPerSec: 10,

  /** Período visual do pulso (somente cosmético; não afeta gameplay). */
  emissivePulseMs: 900,
} as const;

/** Tuning do Fog of War (mesmo cone da lanterna, recompute orçamentado). */
export const FOG_TUNING = {
  recomputeIntervalMs: 50,
  moveEpsilonPx: 8,
  aimEpsilonDeg: 1.5,
  /** Percepção próxima 360° com LOS livre (colados ao operador). */
  nearRadiusPx: 115,
  halfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
  rangePx: LANTERN_CONE_RANGE_PX,
} as const;

/** Aliases nomeados para o tuning usado pela IA na reação à lanterna. */
export const V04_LANTERN_CONE_HALF_ANGLE_DEG = LIGHTING_TUNING.coneHalfAngleDeg;
export const V04_LANTERN_CONE_RANGE_PX = LIGHTING_TUNING.coneRangePx;
