import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { GrapplePhase } from '../../shared/state';

/**
 * Parâmetros do grappling hook (plano, seção 10.1; revisados no polish da
 * etapa 2 e na correção do pêndulo).
 *
 * O alcance é o comprimento máximo do raio disparado da mão na direção do
 * cursor. O comprimento da corda sempre fica dentro de
 * `[minRopeLength, maxRange]`.
 *
 * Com a corda taut o movimento é um pêndulo explícito integrado em
 * coordenadas angulares: `theta` é medido a partir da vertical para baixo
 * (0 = abaixo da âncora) e cresce para +x. Nesse modo a gravidade do corpo
 * Arcade fica desligada e a gravidade real entra na equação angular, evitando
 * o equilíbrio parado no ar causado pela remoção da componente radial.
 */
export const GRAPPLE = {
  /** Alcance máximo do raio (~10,5 tiles); rebalanceado de 768 no WP0.1. */
  maxRange: 504,
  /**
   * Comprimento mínimo da corda (px). Reduzido de 160 para 80 no WP de reel:
   * com o collider de 50 px do Chibi, 80 px de corda deixam a cabeça a 30 px
   * da âncora — espaço suficiente para puxar de verdade junto de tetos,
   * paredes e caixas (que também entram em `solids` como âncora).
   */
  minRopeLength: 80,
  cooldownMs: 150,
  /** Aceleração de A/D: tangencial no pêndulo taut e horizontal no ar em folga (px/s²). */
  swingAcceleration: 880,
  /** Recolhimento contínuo enquanto RMB/E fica pressionado (px/s). */
  reelSpeed: 580,
  /** Pixels de corda por unidade de deltaY da roda do mouse. */
  wheelReelFactor: 0.55,
  /** Tempo em fase `reeling` após um ajuste/passo de recolhimento (feedback). */
  reelVisualMs: 120,
  /** Gravidade de referência do jogo (px/s²); espelha `config.ts`. */
  gravity: 2200,
  /** Amortecimento angular do pêndulo taut (1/s). */
  angularDamping: 0.35,
  /** Limite de segurança para |omega| (rad/s). */
  maxOmega: 6.0,
  /**
   * Multiplicador do pulo disparado enquanto a corda está ancorada (P5.4 #2).
   * Aplicado EXCLUSIVAMENTE no solto do grapple via `resolveJumpVelocity`;
   * o pulo normal do chão mantém 100% da velocidade do perfil de peso.
   * Era 0,72 (redutor do WP0.1), foi elevado para `1,22` na P5.4 e ajustado
   * suavemente para `1,05` na P5.7 (`-770 × 1,05 = -808,5 px/s`), mantendo o
   * Grappling Hook útil na mobilidade vertical sem ficar apelão.
   */
  releaseJumpMultiplier: 1.05,
  color: 0x4fd1c5,
} as const;

export interface GrappleRayHit {
  x: number;
  y: number;
  /** Distância em px a partir da origem do raio. */
  distance: number;
  /** Parâmetro 0..1 ao longo do segmento. */
  t: number;
}

/** AABB mínimo aceito pelo raycast; `Phaser.Geom.Rectangle` é compatível. */
export interface SolidBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface SweptBox {
  /** Metade da largura do collider (já sem o epsilon de folga). */
  readonly halfWidth: number;
  /** Altura do collider (em pé ou agachado). */
  readonly height: number;
}

/** Resultado de uma tentativa de mudar o comprimento da corda. */
export interface RopeChange {
  /** Comprimento resultante (igual ao atual quando bloqueado). */
  readonly length: number;
  /** `true` quando o encurtamento cruzaria um sólido. */
  readonly blocked: boolean;
}

/** Ação resolvida pela borda de pressionar do botão/tecla do grapple. */
export type GrapplePressAction = 'attach' | 'busy' | 'none';

/** Estado angular do pêndulo taut. */
export interface PendulumState {
  /** Ângulo a partir da vertical para baixo; positivo para +x. */
  readonly theta: number;
  /** Velocidade angular (rad/s); positivo aumenta `theta`. */
  readonly omega: number;
}

/** Overrides numéricos do passo do pêndulo (testes e ajuste de feel). */
export interface PendulumStepOptions {
  readonly gravity?: number;
  readonly angularDamping?: number;
  readonly maxOmega?: number;
}

const RAY_EPSILON = 0.0001;
const AIM_EPSILON = 1e-6;
const ROPE_EPSILON = 0.0001;
const SWEEP_EPSILON = 0.02;
const MIN_PENDULUM_LENGTH = 1;
const MIN_GRAVITY = 1e-6;

/** Interseção de um segmento com um AABB. Devolve `t` (0..1) ou `null`. */
function segmentRectangleT(
  origin: Point,
  delta: Point,
  rect: SolidBounds,
): number | null {
  let tMin = 0;
  let tMax = 1;

  const axes = [
    { origin: origin.x, direction: delta.x, min: rect.left, max: rect.right },
    { origin: origin.y, direction: delta.y, min: rect.top, max: rect.bottom },
  ];

  for (const axis of axes) {
    if (Math.abs(axis.direction) < 1e-9) {
      if (axis.origin < axis.min || axis.origin > axis.max) {
        return null;
      }
      continue;
    }

    let t1 = (axis.min - axis.origin) / axis.direction;
    let t2 = (axis.max - axis.origin) / axis.direction;

    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }

    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);

    if (tMin > tMax) {
      return null;
    }
  }

  // Origem dentro de um sólido não é uma âncora válida.
  return tMin > RAY_EPSILON ? tMin : null;
}

/**
 * Raycast de um segmento contra os retângulos sólidos da sala.
 * Devolve a interseção mais próxima ou `null` se nenhum sólido for atingido.
 */
export function raycastSolids(
  origin: Point,
  target: Point,
  solids: readonly SolidBounds[],
): GrappleRayHit | null {
  const delta = { x: target.x - origin.x, y: target.y - origin.y };
  let best: GrappleRayHit | null = null;

  for (const solid of solids) {
    const t = segmentRectangleT(origin, delta, solid);
    if (t === null) {
      continue;
    }

    if (best === null || t < best.t) {
      best = {
        x: origin.x + delta.x * t,
        y: origin.y + delta.y * t,
        distance: Math.hypot(delta.x * t, delta.y * t),
        t,
      };
    }
  }

  return best;
}

/**
 * Raycast direcional do grappling: calcula a direção normalizada de `origin`
 * para `aim` e estende o raio até `maxRange`, independentemente de onde o
 * cursor parou. O gancho prende no primeiro sólido ao longo da mira mesmo que
 * o cursor esteja no vazio antes ou depois dele; se o cursor estiver além do
 * alcance, o raio termina em `maxRange`.
 *
 * Devolve `null` quando a mira coincide com a origem (direção indefinida),
 * quando `maxRange` não é positivo ou quando nenhum sólido é atingido.
 */
export function raycastInDirection(
  origin: Point,
  aim: Point,
  maxRange: number,
  solids: readonly SolidBounds[],
): GrappleRayHit | null {
  const dx = aim.x - origin.x;
  const dy = aim.y - origin.y;
  const aimLength = Math.hypot(dx, dy);

  if (aimLength < AIM_EPSILON || maxRange <= 0) {
    return null;
  }

  const directionX = dx / aimLength;
  const directionY = dy / aimLength;

  return raycastSolids(
    origin,
    {
      x: origin.x + directionX * maxRange,
      y: origin.y + directionY * maxRange,
    },
    solids,
  );
}

/** Comprimento inicial da corda a partir da distância dos pés até a âncora. */
export function initialRopeLength(
  distance: number,
  maxRange: number = GRAPPLE.maxRange,
): number {
  const ceiling =
    Number.isFinite(maxRange) && maxRange >= GRAPPLE.minRopeLength
      ? maxRange
      : GRAPPLE.maxRange;
  return clamp(distance, GRAPPLE.minRopeLength, ceiling);
}

/** `true` quando a distância alcança o comprimento; folga é estritamente menor. */
export function isRopeTaut(distance: number, ropeLength: number): boolean {
  return distance >= ropeLength;
}

/**
 * Ponto dos pés na corda esticada para um comprimento.
 *
 * Em folga devolve a posição atual: encurtar a corda ainda não move o corpo.
 */
export function tautTarget(
  anchor: Point,
  position: Point,
  ropeLength: number,
): Point {
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const distance = Math.hypot(dx, dy);

  if (distance <= ropeLength || distance < ROPE_EPSILON) {
    return { x: position.x, y: position.y };
  }

  return {
    x: anchor.x + (dx / distance) * ropeLength,
    y: anchor.y + (dy / distance) * ropeLength,
  };
}

/**
 * Comprimento após um passo de recolhimento contínuo. Nunca estende: sem
 * `deltaSeconds` positivo mantém o comprimento atual.
 */
export function reelRopeLength(
  currentLength: number,
  deltaSeconds: number,
  speedMultiplier = 1,
  maxRange: number = GRAPPLE.maxRange,
): number {
  const ceiling =
    Number.isFinite(maxRange) && maxRange >= GRAPPLE.minRopeLength
      ? maxRange
      : GRAPPLE.maxRange;
  const current = clamp(currentLength, GRAPPLE.minRopeLength, ceiling);

  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return current;
  }

  const speed =
    Number.isFinite(speedMultiplier) && speedMultiplier > 0
      ? speedMultiplier
      : 1;

  return clamp(
    current - GRAPPLE.reelSpeed * speed * deltaSeconds,
    GRAPPLE.minRopeLength,
    current,
  );
}

/**
 * Ajusta a corda pela roda do mouse: `deltaY < 0` (scroll up) recolhe e
 * `deltaY > 0` (scroll down) solta, sempre dentro dos limites.
 */
export function wheelRopeLength(
  currentLength: number,
  deltaY: number,
  maxRange: number = GRAPPLE.maxRange,
): number {
  const ceiling =
    Number.isFinite(maxRange) && maxRange >= GRAPPLE.minRopeLength
      ? maxRange
      : GRAPPLE.maxRange;
  return clamp(
    currentLength + deltaY * GRAPPLE.wheelReelFactor,
    GRAPPLE.minRopeLength,
    ceiling,
  );
}

/**
 * Posição dos pés no círculo do pêndulo.
 * `theta = 0` fica abaixo da âncora; `theta = +pi/2` fica à direita.
 */
export function pendulumPosition(
  anchor: Point,
  theta: number,
  length: number,
): Point {
  return {
    x: anchor.x + Math.sin(theta) * length,
    y: anchor.y + Math.cos(theta) * length,
  };
}

/**
 * Tangente unitária no sentido de `theta` crescente: `(cos theta, -sin theta)`.
 * No ponto mais baixo aponta para +x.
 */
export function pendulumTangent(theta: number): Point {
  return { x: Math.cos(theta), y: -Math.sin(theta) };
}

/**
 * Deriva o estado angular a partir da posição e da velocidade atuais quando a
 * corda fica taut. A componente radial da velocidade é absorvida pela corda;
 * só a tangencial vira `omega`, preservando o balanço que o jogador já tinha.
 */
export function pendulumStateFromPosition(
  anchor: Point,
  position: Point,
  velocity: Point,
  ropeLength: number,
): PendulumState {
  const dx = position.x - anchor.x;
  const dy = position.y - anchor.y;
  const distance = Math.hypot(dx, dy);
  const theta = distance < AIM_EPSILON ? 0 : Math.atan2(dx, dy);
  const length = Math.max(ropeLength, MIN_PENDULUM_LENGTH);
  const tangent = pendulumTangent(theta);
  const tangentialSpeed = velocity.x * tangent.x + velocity.y * tangent.y;

  return {
    theta,
    omega: clamp(tangentialSpeed / length, -GRAPPLE.maxOmega, GRAPPLE.maxOmega),
  };
}

/** `-1` para A, `+1` para D e `0` quando nenhuma ou ambas estão pressionadas. */
export function swingInput(left: boolean, right: boolean): -1 | 0 | 1 {
  if (left === right) {
    return 0;
  }

  return right ? 1 : -1;
}

/**
 * Aceleração angular do pêndulo:
 * `-(g/L)·sin(theta) + input·(swingAcceleration/L) - angularDamping·omega`.
 */
export function pendulumAcceleration(
  state: PendulumState,
  length: number,
  input: -1 | 0 | 1,
  options: PendulumStepOptions = {},
): number {
  const safeLength = Math.max(length, MIN_PENDULUM_LENGTH);
  const gravity = options.gravity ?? GRAPPLE.gravity;
  const angularDamping = options.angularDamping ?? GRAPPLE.angularDamping;

  return (
    -(gravity / safeLength) * Math.sin(state.theta) +
    (input * GRAPPLE.swingAcceleration) / safeLength -
    angularDamping * state.omega
  );
}

/** Normaliza o ângulo para [-pi, pi] mantendo seno/cosseno contínuos. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

/**
 * Um passo semi-implícito do pêndulo:
 * `omega += alpha·dt; theta += omega·dt`.
 *
 * `omega` é limitado por `maxOmega` como proteção numérica. `theta` é
 * normalizado para não crescer sem limite em balanços longos.
 */
export function stepPendulum(
  state: PendulumState,
  length: number,
  input: -1 | 0 | 1,
  deltaSeconds: number,
  options: PendulumStepOptions = {},
): PendulumState {
  const maxOmega = options.maxOmega ?? GRAPPLE.maxOmega;
  const omega = clamp(state.omega, -maxOmega, maxOmega);

  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) {
    return { theta: wrapAngle(state.theta), omega };
  }

  const alpha = pendulumAcceleration(
    { theta: state.theta, omega },
    length,
    input,
    options,
  );
  const nextOmega = clamp(omega + alpha * deltaSeconds, -maxOmega, maxOmega);
  const nextTheta = wrapAngle(state.theta + nextOmega * deltaSeconds);

  return { theta: nextTheta, omega: nextOmega };
}

/**
 * Energia mecânica específica do pêndulo (px²/s²), com potencial zero no
 * ponto mais baixo: `0,5·(L·omega)² + g·L·(1 - cos theta)`.
 */
export function pendulumEnergy(
  state: PendulumState,
  length: number,
  gravity = GRAPPLE.gravity,
): number {
  const speed = state.omega * length;
  return 0.5 * speed * speed + gravity * length * (1 - Math.cos(state.theta));
}

/** Período de pequena amplitude: `2·pi·sqrt(L/g)`. */
export function smallAmplitudePeriod(
  length: number,
  gravity = GRAPPLE.gravity,
): number {
  return (
    2 *
    Math.PI *
    Math.sqrt(
      Math.max(length, MIN_PENDULUM_LENGTH) / Math.max(gravity, MIN_GRAVITY),
    )
  );
}

/**
 * `omega` após encurtar a corda de `oldLength` para `newLength` conservando a
 * velocidade tangencial (`omega·L`): `omega·oldLength/newLength`.
 *
 * É a conservação usada pelo recolhimento para o balanço ganhar energia ao
 * puxar o jogador para perto da âncora.
 */
export function reelAngularVelocity(
  omega: number,
  oldLength: number,
  newLength: number,
  maxOmega = GRAPPLE.maxOmega,
): number {
  if (
    !Number.isFinite(omega) ||
    !Number.isFinite(oldLength) ||
    !Number.isFinite(newLength) ||
    oldLength <= 0 ||
    newLength <= 0
  ) {
    return clamp(omega, -maxOmega, maxOmega);
  }

  return clamp((omega * oldLength) / newLength, -maxOmega, maxOmega);
}

/**
 * Velocidade linear ao soltar a corda: `omega·L·tangente`, sem somar
 * gravidade de novo (o pêndulo já a contabilizou na aceleração angular).
 */
export function pendulumReleaseVelocity(
  state: PendulumState,
  length: number,
): Point {
  const speed = state.omega * length;
  const tangent = pendulumTangent(state.theta);

  return { x: tangent.x * speed, y: tangent.y * speed };
}

/** Resultado da resolução dos botões de hook num frame. */
export interface GrappleHold {
  /** Algum botão de hook está pressionado → recolher (e nunca soltar). */
  readonly held: boolean;
  /** `E` foi bloqueado pelo guard de interação (só importa em `idle`). */
  readonly eBlocked: boolean;
}

/**
 * Resolve `held`/`eBlocked` dos botões de hook de forma pura (testável sem
 * Phaser).
 *
 * O `interactionGuard` existe apenas para impedir que `E` INICIE a corda
 * durante uma interação (WP9). Assim que a corda está ancorada, `E` vale como
 * `held` incondicionalmente — junto com RMB, ele deve recolher sem parar.
 * O `eBlocked` continua sendo propagado ao edge detector para que soltar uma
 * interação com `E` ainda pressionado não gere uma borda de attach.
 */
export function resolveGrappleHold(
  attached: boolean,
  rightButtonDown: boolean,
  eDown: boolean,
  interactionGuardActive: boolean,
): GrappleHold {
  const eBlocked = eDown && !attached && interactionGuardActive;
  return {
    held: rightButtonDown || (eDown && !eBlocked),
    eBlocked,
  };
}

/**
 * Resolve a borda de pressionar do grapple a partir da fase e do histórico.
 *
 * RMB/E nunca solta a corda: `idle` ancora; preso (attached/reeling) uma nova
 * borda apenas reinicia o recolhimento contínuo; durante o cooldown a pressão
 * é ignorada com feedback. Soltar é responsabilidade do pulo (Espaço).
 */
export function grapplePressAction(
  phase: GrapplePhase,
  held: boolean,
  wasHeld: boolean,
): GrapplePressAction {
  if (!held || wasHeld) {
    return 'none';
  }

  switch (phase) {
    case 'idle':
      return 'attach';
    case 'cooldown':
      return 'busy';
    case 'attached':
    case 'reeling':
      return 'none';
  }
}

/**
 * Testa se o collider do player pode transladar de `start` até `target` sem
 * sobrepor nenhum sólido.
 *
 * A caixa é varrida de forma contínua: para cada sólido, expandimos o
 * retângulo pelas meias-extensões do collider e testamos o segmento dos pés
 * contra o retângulo expandido. Isso é exato para translação AABB e não deixa
 * uma viga/parede fina escapar entre amostras fixas.
 *
 * Sólidos que já contêm o ponto inicial são ignorados: o player pode sair de
 * uma sobreposição existente (ex.: correção do Arcade no frame anterior).
 */
export function pathClearsSolids(
  start: Point,
  target: Point,
  solids: readonly SolidBounds[],
  box: SweptBox,
  epsilon = SWEEP_EPSILON,
): boolean {
  const delta = { x: target.x - start.x, y: target.y - start.y };
  const contactEpsilon = 0.0001;

  for (const solid of solids) {
    const expanded = {
      left: solid.left - box.halfWidth + epsilon + contactEpsilon,
      right: solid.right + box.halfWidth - epsilon - contactEpsilon,
      top: solid.top + epsilon + contactEpsilon,
      bottom: solid.bottom + box.height - epsilon - contactEpsilon,
    };

    if (expanded.right <= expanded.left || expanded.bottom <= expanded.top) {
      continue;
    }

    const startInside =
      start.x > expanded.left &&
      start.x < expanded.right &&
      start.y > expanded.top &&
      start.y < expanded.bottom;

    if (startInside) {
      continue;
    }

    if (segmentRectangleT(start, delta, expanded) !== null) {
      return false;
    }
  }

  return true;
}

/**
 * Tenta mudar o comprimento da corda validando o destino do encurtamento
 * contra os sólidos. Se o novo ponto taut cruzar uma viga/parede, mantém o
 * comprimento atual e sinaliza o bloqueio. Estender é sempre permitido: o
 * corpo não se move ao ganhar folga.
 */
export function attemptRopeChange(
  anchor: Point,
  position: Point,
  currentLength: number,
  requestedLength: number,
  solids: readonly SolidBounds[],
  box: SweptBox,
  epsilon = SWEEP_EPSILON,
): RopeChange {
  const targetLength = clamp(
    requestedLength,
    GRAPPLE.minRopeLength,
    GRAPPLE.maxRange,
  );

  if (targetLength >= currentLength) {
    return { length: targetLength, blocked: false };
  }

  const target = tautTarget(anchor, position, targetLength);

  if (!pathClearsSolids(position, target, solids, box, epsilon)) {
    return { length: currentLength, blocked: true };
  }

  return { length: targetLength, blocked: false };
}
