/**
 * WP4.2 — matemática PURA da visibilidade ambiente (brilho/penumbra).
 *
 * Nenhuma dependência de Phaser/React/DOM: o valor `ambientVisibility` (0..100,
 * padrão 40) é global e vive na MESMA store/chave das preferências
 * (`side-extraction:settings:v1`), independente dos slots de save.
 *
 * Contrato de tuning (GDD §5 / plano P4 §4 WP4.2):
 * - 0%   → escuridão profunda: opacidade de sombra `0.96`;
 * - 40%  → penumbra equilibrada (padrão): `0.88` (quase idêntico ao legado
 *   `LIGHTING_TUNING.darknessAlpha = 0.89`, para não mudar o look default);
 * - 100% → penumbra legível em monitores escuros: `0.74`.
 *
 * As curvas são contínuas e com derivada contínua nos três nós (smoothstep),
 * monotonicamente decrescentes para a escuridão e crescentes para o fator de
 * luz/alcance. Apenas o PISO de escuridão e a luz ambiente mínima são
 * afetados: cone da lanterna, feixes, halos, visores e blockers NÃO entram
 * aqui — o contraste do núcleo iluminado fica intacto.
 */

export const AMBIENT_VISIBILITY_MIN = 0;
export const AMBIENT_VISIBILITY_MAX = 100;
export const AMBIENT_VISIBILITY_DEFAULT = 40;

/** Opacidade da sombra nos três pontos canônicos do tuning. */
export const AMBIENT_DARKNESS_AT_MIN = 0.96;
export const AMBIENT_DARKNESS_AT_DEFAULT = 0.88;
export const AMBIENT_DARKNESS_AT_MAX = 0.74;

/** Fator da luz ambiente mínima (lavagem fria abaixo da escuridão). */
export const AMBIENT_LIGHT_FACTOR_MIN = 0.7;
export const AMBIENT_LIGHT_FACTOR_MAX = 1.3;

/** Fator do alcance de percepção próxima do Fog of War (±5%, sutil). */
export const AMBIENT_FOG_SCALE_MIN = 0.95;
export const AMBIENT_FOG_SCALE_MAX = 1.05;

/** Clamp tolerante: inválidos caem no padrão documentado (40). */
export function clampAmbientVisibility(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return AMBIENT_VISIBILITY_DEFAULT;
  }
  return Math.min(
    AMBIENT_VISIBILITY_MAX,
    Math.max(AMBIENT_VISIBILITY_MIN, value),
  );
}

function smoothstep01(t: number): number {
  const x = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  return x * x * (3 - 2 * x);
}

function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * smoothstep01(t);
}

/**
 * opacidade = f(visibilidade), decrescente nos segmentos 0→40 e 40→100.
 * Os nós são devolvidos literalmente para evitar drift de ponto flutuante.
 */
export function ambientDarknessAlpha(visibility: unknown): number {
  const value = clampAmbientVisibility(visibility);
  if (value === AMBIENT_VISIBILITY_MIN) {
    return AMBIENT_DARKNESS_AT_MIN;
  }
  if (value === AMBIENT_VISIBILITY_DEFAULT) {
    return AMBIENT_DARKNESS_AT_DEFAULT;
  }
  if (value === AMBIENT_VISIBILITY_MAX) {
    return AMBIENT_DARKNESS_AT_MAX;
  }
  if (value < AMBIENT_VISIBILITY_DEFAULT) {
    return lerp(
      AMBIENT_DARKNESS_AT_MIN,
      AMBIENT_DARKNESS_AT_DEFAULT,
      value / AMBIENT_VISIBILITY_DEFAULT,
    );
  }
  return lerp(
    AMBIENT_DARKNESS_AT_DEFAULT,
    AMBIENT_DARKNESS_AT_MAX,
    (value - AMBIENT_VISIBILITY_DEFAULT) /
      (AMBIENT_VISIBILITY_MAX - AMBIENT_VISIBILITY_DEFAULT),
  );
}

/**
 * Multiplicador suave da luz ambiente mínima: 0.7 (0%) → 1 (40%) → 1.3 (100%).
 * Usado SOMENTE na lavagem fria abaixo da escuridão; não altera cone/visor.
 */
export function ambientLightFactor(visibility: unknown): number {
  const value = clampAmbientVisibility(visibility);
  if (value === AMBIENT_VISIBILITY_MIN) {
    return AMBIENT_LIGHT_FACTOR_MIN;
  }
  if (value === AMBIENT_VISIBILITY_DEFAULT) {
    return 1;
  }
  if (value === AMBIENT_VISIBILITY_MAX) {
    return AMBIENT_LIGHT_FACTOR_MAX;
  }
  if (value < AMBIENT_VISIBILITY_DEFAULT) {
    return lerp(
      AMBIENT_LIGHT_FACTOR_MIN,
      1,
      value / AMBIENT_VISIBILITY_DEFAULT,
    );
  }
  return lerp(
    1,
    AMBIENT_LIGHT_FACTOR_MAX,
    (value - AMBIENT_VISIBILITY_DEFAULT) /
      (AMBIENT_VISIBILITY_MAX - AMBIENT_VISIBILITY_DEFAULT),
  );
}

/**
 * Multiplicador suave da percepção próxima 360° do Fog of War:
 * 0.95 (0%) → 1 (40%) → 1.05 (100%).
 *
 * Decisão WP4.2: apenas a percepção próxima é modulada. O cone da lanterna,
 * os raycasts de blockers e a lógica de visibilidade permanecem idênticos
 * para não dessincronizar o que é renderizado do que é "visto" pelo jogo.
 */
export function ambientFogRangeScale(visibility: unknown): number {
  const value = clampAmbientVisibility(visibility);
  if (value === AMBIENT_VISIBILITY_MIN) {
    return AMBIENT_FOG_SCALE_MIN;
  }
  if (value === AMBIENT_VISIBILITY_DEFAULT) {
    return 1;
  }
  if (value === AMBIENT_VISIBILITY_MAX) {
    return AMBIENT_FOG_SCALE_MAX;
  }
  if (value < AMBIENT_VISIBILITY_DEFAULT) {
    return lerp(
      AMBIENT_FOG_SCALE_MIN,
      1,
      value / AMBIENT_VISIBILITY_DEFAULT,
    );
  }
  return lerp(
    1,
    AMBIENT_FOG_SCALE_MAX,
    (value - AMBIENT_VISIBILITY_DEFAULT) /
      (AMBIENT_VISIBILITY_MAX - AMBIENT_VISIBILITY_DEFAULT),
  );
}
