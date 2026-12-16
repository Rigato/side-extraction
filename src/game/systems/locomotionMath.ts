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
 * saída" do grapple) aplica `GRAPPLE.releaseJumpMultiplier` (P5.4 #2: 1,22,
 * +70% sobre o antigo redutor 0,72), exclusivo desse caso — com o pulo base
 * de -770 px/s resulta em -939,4 px/s.
 */
export function resolveJumpVelocity(
  baseJumpVelocity: number,
  profileJumpMultiplier: number,
  anchored: boolean,
): number {
  const base = baseJumpVelocity * profileJumpMultiplier;
  return anchored ? base * GRAPPLE.releaseJumpMultiplier : base;
}

/* -------------------------------------------------------------------------- */
/* P5.2 — Sprint, estamina real e gravidade assimétrica na queda               */
/* -------------------------------------------------------------------------- */

/** Regras de estamina (P5.2, Seção 4 do plano). */
export const STAMINA = {
  max: 100,
  sprintDrainPerSecond: 26,
  regenDelayMs: 600,
  baseRegenPerSecond: 22,
  exhaustionRecoveryThreshold: 15,
  jumpCost: 12,
} as const;

/** Sprint bloqueado a partir de 95% do peso nominal. */
export const SPRINT_WEIGHT_BLOCK_RATIO = 0.95;

/** Multiplicador de gravidade total durante a queda (`vy > 0`). */
export const FALL_GRAVITY_MULTIPLIER = 1.25;

/**
 * Multiplicador da taxa base de regeneração conforme o peso carregado.
 *
 * Limites (P5.2):
 * - `< 0.50`: 1.00× (22.0/s)
 * - `0.50–<0.75`: 0.70× (15.4/s)
 * - `0.75–<0.90`: 0.45× (9.9/s)
 * - `0.90–<0.95`: 0.25× (5.5/s)
 * - `>= 0.95`: 0.15× (3.3/s), com sprint bloqueado
 */
export function resolveStaminaRegenMultiplier(weightRatio: number): number {
  const ratio = Number.isFinite(weightRatio) ? weightRatio : 0;
  if (ratio < 0.5) {
    return 1;
  }
  if (ratio < 0.75) {
    return 0.7;
  }
  if (ratio < 0.9) {
    return 0.45;
  }
  if (ratio < 0.95) {
    return 0.25;
  }
  return 0.15;
}

/** `true` quando o peso atual bloqueia o sprint (`weightRatio >= 0.95`). */
export function isSprintBlockedByWeight(weightRatio: number): boolean {
  return Number.isFinite(weightRatio) && weightRatio >= SPRINT_WEIGHT_BLOCK_RATIO;
}

/**
 * Multiplicador de gravidade total para a velocidade vertical atual:
 * `1.25×` caindo (`vy > 0`, Y para baixo) e `1×` subindo/parado.
 */
export function resolveFallGravityMultiplier(vy: number): number {
  return Number.isFinite(vy) && vy > 0 ? FALL_GRAVITY_MULTIPLIER : 1;
}

/** `true` se há estamina suficiente para o pulo normal (custo 12). */
export function canAffordNormalJump(stamina: number): boolean {
  return Number.isFinite(stamina) && stamina >= STAMINA.jumpCost;
}

export interface StaminaState {
  /** Estamina atual em 0..100. */
  readonly value: number;
  /** Histerese de exaustão: bloqueia sprint até recuperar 15. */
  readonly exhausted: boolean;
  /** Tempo restante (ms) antes de iniciar a regeneração. */
  readonly regenDelayMs: number;
}

export const INITIAL_STAMINA_STATE: StaminaState = Object.freeze({
  value: STAMINA.max,
  exhausted: false,
  regenDelayMs: 0,
});

export interface AdvanceStaminaInput {
  readonly state: StaminaState;
  /** Delta do frame em milissegundos (>= 0). */
  readonly deltaMs: number;
  /** Peso carregado (`currentKg / nominalKg`). */
  readonly weightRatio: number;
  /** `true` quando o sprint está ativo e drenando (em movimento no chão). */
  readonly sprinting: boolean;
  /** `true` quando um pulo normal foi executado neste frame. */
  readonly jump?: boolean;
}

function clampStamina(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(STAMINA.max, Math.max(0, value));
}

/**
 * Avança um frame de estamina de forma pura:
 * - dreno de sprint `26/s` (só quando `sprinting`);
 * - pulo normal custa `12`;
 * - ambos reiniciam o delay de regeneração para `600 ms`;
 * - `600 ms` após parar, regenera `22/s × resolveStaminaRegenMultiplier(peso)`;
 * - ao chegar em 0 marca `exhausted`, que só libera ao recuperar `>= 15`.
 */
export function advanceStamina(input: AdvanceStaminaInput): StaminaState {
  const deltaMs =
    Number.isFinite(input.deltaMs) && input.deltaMs > 0 ? input.deltaMs : 0;
  let value = clampStamina(input.state.value);
  let exhausted = input.state.exhausted;
  let regenDelayMs =
    Number.isFinite(input.state.regenDelayMs) && input.state.regenDelayMs > 0
      ? input.state.regenDelayMs
      : 0;

  const jumped = input.jump === true;
  const draining = input.sprinting === true;

  if (jumped) {
    value = Math.max(0, value - STAMINA.jumpCost);
  }
  if (draining) {
    const drainSeconds = deltaMs / 1000;
    value = Math.max(
      0,
      value - STAMINA.sprintDrainPerSecond * drainSeconds,
    );
  }

  if (jumped || draining) {
    regenDelayMs = STAMINA.regenDelayMs;
  } else {
    const consumed = Math.min(regenDelayMs, deltaMs);
    regenDelayMs -= consumed;
    const remainingMs = deltaMs - consumed;
    if (regenDelayMs <= 0 && remainingMs > 0 && value < STAMINA.max) {
      const multiplier = resolveStaminaRegenMultiplier(input.weightRatio);
      value = Math.min(
        STAMINA.max,
        value +
          STAMINA.baseRegenPerSecond * multiplier * (remainingMs / 1000),
      );
    }
  }

  // Histerese anti-flicker: zerar marca exausto; recuperar 15 libera.
  if (value <= 0) {
    value = 0;
    exhausted = true;
  } else if (exhausted && value >= STAMINA.exhaustionRecoveryThreshold) {
    exhausted = false;
  }

  return { value, exhausted, regenDelayMs };
}
