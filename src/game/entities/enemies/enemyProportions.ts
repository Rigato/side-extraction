/**
 * Esquema canônico dos humanoides do jogo (operador e inimigos).
 *
 * Puro, sem Phaser: pode ser importado por testes de Node e por qualquer
 * entidade. A altura visual é a soma cabeça + tronco + pernas; o collider
 * repete o volume do operador (20×78), deixando 2 px do topo da cabeça fora
 * do corpo físico, exatamente como no jogador.
 *
 * Medidas em px, pés em y=0 e Y para cima negativo (convenção do Phaser).
 */

export interface HumanoidScheme {
  /** Altura da cabeça/elmo: topo ao pescoço. */
  readonly head: number;
  /** Altura do tronco: pescoço ao quadril. */
  readonly torso: number;
  /** Altura das pernas: quadril aos pés. */
  readonly legs: number;
}

/** Esquema do operador, replicado por todos os inimigos humanoides. */
export const HUMANOID_SCHEME: HumanoidScheme = Object.freeze({
  head: 26,
  torso: 28,
  legs: 26,
});

/** Altura visual total: 26 + 28 + 26 = 80 px. */
export const HUMANOID_TOTAL_HEIGHT = 80;

/** Collider do operador (20×78); inimigos usam o mesmo volume físico. */
export const HUMANOID_COLLIDER = Object.freeze({
  width: 20,
  height: 78,
});

/** Proporção-alvo arredondada: 80 / 26 = 3,0769... ≈ 3,08 cabeças. */
export const HUMANOID_TARGET_HEAD_COUNT = 3.08;

/**
 * Geometria de desenho derivada do esquema. O rig do inimigo usa os mesmos
 * pontos do operador (quadril, pescoço, topo e ombro) e braços curtos de
 * 12 + 10 px, na escala do rig modular do jogador.
 */
export const ENEMY_RIG = Object.freeze({
  /** Altura do quadril acima dos pés. */
  hipY: -HUMANOID_SCHEME.legs,
  /** Altura do pescoço (base da cabeça). */
  neckY: -(HUMANOID_SCHEME.legs + HUMANOID_SCHEME.torso),
  /** Topo da cabeça; também o limite superior dos 80 px. */
  topY: -HUMANOID_TOTAL_HEIGHT,
  /** Altura do olho acima dos pés: centro da cabeça. */
  eyeHeight:
    HUMANOID_SCHEME.legs + HUMANOID_SCHEME.torso + HUMANOID_SCHEME.head / 2,
  /** Largura do tronco do operador; a cabeça tem 26 px (esquema). */
  torsoWidth: 30,
  /** Espessura das pernas e afastamento dos quadris (igual ao operador). */
  legWidth: 10,
  legStanceX: 4,
  /** Apoio do ombro: 5 px abaixo do pescoço, como o socket do operador. */
  shoulderY: -(HUMANOID_SCHEME.legs + HUMANOID_SCHEME.torso) + 5,
  shoulderX: 9,
  /** Braços na escala do operador: 12 (superior) + 10 (inferior). */
  armUpperLength: 12,
  armLowerLength: 10,
  /** Cano da arma e ponta emissiva, ambos dentro da silhueta. */
  weaponLength: 16,
  weaponTipLength: 4,
  /** Ombro até a boca do cano: 12 + 10 + 16 + 4 = 42 px. */
  muzzleReach: 12 + 10 + 16 + 4,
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
 * Valida um esquema contra o canônico: segmentos positivos, soma de 80 px e
 * proporção de 3,08 cabeças. Usado pelos testes e por QA de novas entidades.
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
