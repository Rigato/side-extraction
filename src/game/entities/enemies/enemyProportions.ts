/**
 * Esquema canônico dos humanoides Chibi 1.6H (operador e inimigos).
 *
 * Puro, sem Phaser: pode ser importado por testes de Node e por qualquer
 * entidade. A altura visual é 52 px (corpo de 44 + 8 px de bota/folga), com
 * collider de 24×50 — 2 px do topo do capacete ficam fora do corpo físico,
 * a mesma margem da v0.1.
 *
 * Medidas em px, pés em y=0 e Y para cima negativo (convenção do Phaser).
 */

export interface HumanoidScheme {
  /** Altura visual da cabeça dentro do body unificado. */
  readonly head: number;
  /** Altura do tronco dentro do body unificado. */
  readonly torso: number;
  /** Altura de bota + folga abaixo da base do body. */
  readonly legs: number;
}

/** Esquema Chibi 1.6H replicado por todos os humanoides. */
export const HUMANOID_SCHEME: HumanoidScheme = Object.freeze({
  head: 32,
  torso: 12,
  legs: 8,
});

/** Altura visual total: 32 + 12 + 8 = 52 px. */
export const HUMANOID_TOTAL_HEIGHT = 52;

/** Collider humanoide (24×50); operador e inimigos usam o mesmo volume. */
export const HUMANOID_COLLIDER = Object.freeze({
  width: 24,
  height: 50,
});

/** Proporção-alvo: 52 / 32 = 1,625 cabeças (1.6H). */
export const HUMANOID_TARGET_HEAD_COUNT = 1.625;

/**
 * Geometria de desenho derivada do esquema chibi.
 *
 * O `body` tem 36×44 com pivot na base (18, 44); a base fica em
 * `bodyBaseY = -8` para deixar 8 px de bota visíveis e 2 px de sobreposição
 * sob a barra do body. O topo do capacete fecha em -52 px.
 */
export const ENEMY_RIG = Object.freeze({
  /** Topo do capacete; limite superior dos 52 px. */
  topY: -HUMANOID_TOTAL_HEIGHT,
  /** Base do `body` acima dos pés. */
  bodyBaseY: -8,
  /** Altura do olho/visor acima dos pés (em pé). */
  eyeHeight: 34,
  /** Largura/altura lógicas do body unificado. */
  bodyWidth: 36,
  bodyHeight: 44,
  /** Botas. */
  footWidth: 14,
  footHeight: 10,
  footStanceX: 5,
  /** Anchor da arma relativo ao pivot do body (18, 44). */
  weaponAnchorX: 7,
  weaponAnchorY: -10,
  /** Distância do anchor até o muzzle (armas chibi ~36 px). */
  muzzleReach: 36,
});

/** Soma os três segmentos do esquema (padrão: o canônico). */
export function sumHumanoidSegments(
  scheme: HumanoidScheme = HUMANOID_SCHEME,
): number {
  return scheme.head + scheme.torso + scheme.legs;
}

/** Proporção em cabeças; devolve 0 para uma cabeça inválida. */
export function humanoidHeadCount(
  scheme: HumanoidScheme = HUMANOID_SCHEME,
): number {
  if (!Number.isFinite(scheme.head) || scheme.head <= 0) {
    return 0;
  }

  return sumHumanoidSegments(scheme) / scheme.head;
}

export interface HumanoidSchemeValidation {
  readonly totalHeight: number;
  readonly headCount: number;
  readonly positiveSegments: boolean;
  readonly matchesCanonicalHeight: boolean;
  readonly matchesCanonicalHeadCount: boolean;
  readonly valid: boolean;
}

/**
 * Valida um esquema contra o canônico: segmentos positivos, soma de 52 px e
 * proporção de 1,625 cabeças. Usado pelos testes e por QA de novas entidades.
 */
export function validateHumanoidScheme(
  scheme: HumanoidScheme = HUMANOID_SCHEME,
): HumanoidSchemeValidation {
  const totalHeight = sumHumanoidSegments(scheme);
  const headCount = humanoidHeadCount(scheme);
  const positiveSegments =
    Number.isFinite(scheme.head) &&
    Number.isFinite(scheme.torso) &&
    Number.isFinite(scheme.legs) &&
    scheme.head > 0 &&
    scheme.torso > 0 &&
    scheme.legs > 0;
  const matchesCanonicalHeight =
    Math.abs(totalHeight - HUMANOID_TOTAL_HEIGHT) < 1e-9;
  const matchesCanonicalHeadCount =
    Math.abs(headCount - HUMANOID_TARGET_HEAD_COUNT) < 0.005;

  return {
    totalHeight,
    headCount,
    positiveSegments,
    matchesCanonicalHeight,
    matchesCanonicalHeadCount,
    valid:
      positiveSegments && matchesCanonicalHeight && matchesCanonicalHeadCount,
  };
}
