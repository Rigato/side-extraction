import { GRAPPLE } from './grappleMath';

/**
 * Decisões puras de locomoção (sem Phaser).
 *
 * Agachar é um estado do corpo físico, não só da pose: `Player.setCrouching`
 * troca o collider entre 20×78 (em pé) e 20×44 (agachado). `resolveCrouchState`
 * decide, a cada frame, se o corpo deve estar agachado.
 *
 * Regras (v0.3.1):
 * - Ancorado no grapple nunca agacha (o pêndulo usa o collider em pé).
 * - S segurado mantém o agachamento — inclusive no ar e na aterrissagem de um
 *   pulo agachado: não existe noção de "chão" nesta decisão.
 * - Soltar S só levanta se houver espaço para o collider em pé (`canStand`);
 *   sob teto baixo o corpo continua agachado mesmo sem a tecla.
 *
 * `canStand` só é consultado quando o corpo estava agachado e S foi solto; o
 * chamador pode passá-lo como `true` nos demais casos.
 */
export interface CrouchStateInput {
  /** `true` enquanto a corda está ancorada (attached/reeling). */
  readonly anchored: boolean;
  /** `true` se o corpo estava agachado no frame anterior. */
  readonly crouching: boolean;
  /** `true` enquanto S está pressionado. */
  readonly crouchHeld: boolean;
  /** `true` se o collider em pé cabe na posição atual. */
  readonly canStand: boolean;
}

/** Estado desejado do collider agachado para o frame. */
export function resolveCrouchState(input: CrouchStateInput): boolean {
  if (input.anchored) {
    return false;
  }

  if (input.crouchHeld) {
    return true;
  }

  return input.crouching && !input.canStand;
}

/**
 * Multiplicador de velocidade horizontal do agachamento.
 *
 * O 0,5× do agachamento só vale com os pés no chão. No ar, o crouch-jump usa a
 * velocidade plena do perfil de peso: a faixa vertical para atravessar um
 * degrau de 1 bloco sob teto de 2 blocos é estreita (4 px), então o controle
 * aéreo precisa ser rápido para cruzar a quina antes de cair fora da faixa.
 */
export interface CrouchSpeedInput {
  /** `true` se o corpo está agachado neste frame. */
  readonly crouching: boolean;
  /** `true` se os pés estão apoiados (blocked/touching down). */
  readonly grounded: boolean;
  /** Multiplicador de agachamento no chão (hoje `LOCOMOTION.crouchSpeedMultiplier`). */
  readonly crouchMultiplier: number;
}

/** Multiplicador aplicado à velocidade horizontal no frame. */
export function resolveCrouchSpeedMultiplier(input: CrouchSpeedInput): number {
  return input.crouching && input.grounded ? input.crouchMultiplier : 1;
}

/**
 * Velocidade vertical do pulo (Y crescendo para baixo, então negativo sobe).
 *
 * O pulo normal do chão usa `baseJumpVelocity * profileJumpMultiplier`
 * integralmente. O pulo disparado enquanto a corda está ancorada (o "pulo de
 * saída" do grapple) aplica `GRAPPLE.releaseJumpMultiplier` para não somar
 * 100% da força do pulo normal ao impulso do pêndulo — o redutor é exclusivo
 * desse caso (WP0.1).
 */
export function resolveJumpVelocity(
  baseJumpVelocity: number,
  profileJumpMultiplier: number,
  anchored: boolean,
): number {
  const base = baseJumpVelocity * profileJumpMultiplier;
  return anchored ? base * GRAPPLE.releaseJumpMultiplier : base;
}
