/**
 * Decisão pura do estado de agachamento (sem Phaser).
 *
 * Agachar é um estado do corpo físico, não só da pose: `Player.setCrouching`
 * troca o collider entre 20×78 (em pé) e 20×47 (agachado). Esta função decide,
 * a cada frame, se o corpo deve estar agachado.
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
