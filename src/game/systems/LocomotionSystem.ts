import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import { clamp } from '../../shared/math';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import {
  findLedgeMantle,
  mantleFeetAt,
  type LedgeBody,
  type LedgeMantle,
} from '../../shared/ledgeMath';
import {
  advanceStamina,
  canAffordNormalJump,
  FALL_GRAVITY_MULTIPLIER,
  INITIAL_STAMINA_STATE,
  isSprintBlockedByWeight,
  resolveCrouchSpeedMultiplier,
  resolveCrouchState,
  resolveFallGravityMultiplier,
  resolveJumpVelocity,
  STAMINA,
  type StaminaState,
} from './locomotionMath';
import { getWeightProfile, type WeightProfile } from './WeightSystem';
import type { GamepadInputReader } from './GamepadSystem';

/**
 * Parâmetros de movimento do plano (seção 9.3 + P5.2).
 */
export const LOCOMOTION = {
  walkSpeed: 270,
  sprintSpeed: 414,
  /** Alias histórico de `walkSpeed` (HUD/telemetria e chamadas antigas). */
  runSpeed: 270,
  groundAcceleration: 3000,
  airAcceleration: 1800,
  groundFriction: 2400,
  jumpVelocity: -770,
  jumpCutMultiplier: 0.55,
  coyoteTimeMs: 100,
  jumpBufferMs: 120,
  maxFallSpeed: 1400,
  crouchSpeedMultiplier: 0.5,
  fallGravityMultiplier: FALL_GRAVITY_MULTIPLIER,
  staminaDrainPerSecond: STAMINA.sprintDrainPerSecond,
  staminaRegenDelayMs: STAMINA.regenDelayMs,
  staminaRegenPerSecond: STAMINA.baseRegenPerSecond,
  jumpStaminaCost: STAMINA.jumpCost,
  sprintWeightBlockRatio: 0.95,
} as const;

export { STAMINA } from './locomotionMath';

const STANDING_EPSILON = 0.02;
/** Duração da subida suave da borda (auto-mantle). */
const MANTLE_DURATION_MS = 210;

interface ActiveMantle {
  readonly mantle: LedgeMantle;
  readonly startFeet: { x: number; y: number };
  readonly body: LedgeBody;
  elapsedMs: number;
}

interface MovementKeys {
  readonly left: Phaser.Input.Keyboard.Key;
  readonly right: Phaser.Input.Keyboard.Key;
  readonly jumpW: Phaser.Input.Keyboard.Key;
  readonly jumpSpace: Phaser.Input.Keyboard.Key;
  readonly crouch: Phaser.Input.Keyboard.Key;
  readonly sprint: Phaser.Input.Keyboard.Key;
  readonly reset: Phaser.Input.Keyboard.Key;
}

export interface LocomotionOptions {
  readonly solids?: readonly Phaser.Geom.Rectangle[];
  onJump?: () => void;
  onReset?: () => void;
  /** Solta a corda quando o jogador pula ancorado; o impulso é aplicado aqui. */
  onAnchoredJump?: () => void;
  /** `true` enquanto a corda estiver ancorada (attached/reeling). */
  isAnchored?: () => boolean;
  /** Aterrissagem com queda acima do limiar (feedback visual). */
  onLand?: (fallSpeed: number) => void;
  /**
   * WP3.2: ruído de passo emitido a cada passada (base em px; o
   * `NoiseSystem.emitFootstep` aplica o talento de furtividade).
   */
  onFootstepNoise?: (x: number, y: number, radiusPx: number) => void;
  /**
   * WP3.3: multiplicador de velocidade de corrida (perk `speed` da Arena).
   * Provider lido a cada frame; ausente/ inválido equivale a 1.
   */
  getSpeedMultiplier?: () => number;
}

/** Queda mínima (px/s) para emitir a poeira de aterrissagem. */
const LANDING_FX_MIN_SPEED = 320;
/** Velocidade horizontal mínima para acumular passos. */
const FOOTSTEP_MIN_SPEED = 34;
/** Distância por passo (px) por faixa de peso. */
const FOOTSTEP_STRIDE_PX = { light: 96, heavy: 120 } as const;
/** Raio base de ruído de passos (px) por faixa de peso e agachado. */
export const FOOTSTEP_NOISE_RADIUS_PX = { light: 180, heavy: 260 } as const;
export const FOOTSTEP_CROUCH_NOISE_MULTIPLIER = 0.55;

/**
 * Raio de ruído do passo antes de talentos (o `NoiseSystem` aplica o
 * multiplicador de furtividade). Puro para testes.
 */
export function footstepNoiseRadius(
  band: WeightProfile['band'],
  crouching: boolean,
): number {
  const base =
    band === 'heavy' || band === 'overloaded'
      ? FOOTSTEP_NOISE_RADIUS_PX.heavy
      : FOOTSTEP_NOISE_RADIUS_PX.light;
  return base * (crouching ? FOOTSTEP_CROUCH_NOISE_MULTIPLIER : 1);
}

function approach(value: number, target: number, maxDelta: number): number {
  if (value < target) {
    return Math.min(value + maxDelta, target);
  }
  if (value > target) {
    return Math.max(value - maxDelta, target);
  }
  return value;
}

/**
 * Locomoção Arcade: corrida, pulo com coyote/buffer/corte (inclusive agachado),
 * agachamento com checagem de teto. O corpo físico é a fonte de verdade; o rig
 * só acompanha.
 */
export class LocomotionSystem {
  private readonly player: Player;
  private readonly keys: MovementKeys;
  private readonly solids: readonly Phaser.Geom.Rectangle[];
  private readonly onJump: (() => void) | undefined;
  private readonly onReset: (() => void) | undefined;
  private readonly onAnchoredJump: (() => void) | undefined;
  private readonly isAnchored: (() => boolean) | undefined;
  private readonly onLand: ((fallSpeed: number) => void) | undefined;
  private readonly onFootstepNoise:
    | ((x: number, y: number, radiusPx: number) => void)
    | undefined;
  private readonly getSpeedMultiplier: (() => number) | undefined;
  private readonly worldGravityY: number;
  private gamepad: GamepadInputReader | null = null;

  private profile: WeightProfile = getWeightProfile(0.5);
  private staminaState: StaminaState = INITIAL_STAMINA_STATE;
  private coyoteMs = 0;
  private jumpBufferMs = 0;
  private jumpCutAvailable = false;
  private wasGrounded = true;
  private lastFallSpeed = 0;
  private stepAccumulatorPx = 0;
  private activeMantle: ActiveMantle | null = null;

  constructor(scene: Phaser.Scene, player: Player, options: LocomotionOptions = {}) {
    this.player = player;
    this.solids = options.solids ?? [];
    this.onJump = options.onJump;
    this.onReset = options.onReset;
    this.onAnchoredJump = options.onAnchoredJump;
    this.isAnchored = options.isAnchored;
    this.onLand = options.onLand;
    this.onFootstepNoise = options.onFootstepNoise;
    this.getSpeedMultiplier = options.getSpeedMultiplier;
    const worldGravity = scene.physics?.world?.gravity?.y ?? 0;
    this.worldGravityY =
      Number.isFinite(worldGravity) && worldGravity > 0 ? worldGravity : 0;

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível na sala de teste.');
    }

    keyboard.addCapture([
      Phaser.Input.Keyboard.KeyCodes.SPACE,
      Phaser.Input.Keyboard.KeyCodes.BACKSPACE,
    ]);

    this.keys = keyboard.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
      jumpW: Phaser.Input.Keyboard.KeyCodes.W,
      jumpSpace: Phaser.Input.Keyboard.KeyCodes.SPACE,
      crouch: Phaser.Input.Keyboard.KeyCodes.S,
      sprint: Phaser.Input.Keyboard.KeyCodes.SHIFT,
      reset: Phaser.Input.Keyboard.KeyCodes.BACKSPACE,
    }) as MovementKeys;
  }

  /** Estamina real atual (0..`getMaxStamina()`). */
  getStamina(): number {
    return this.staminaState.value;
  }

  getMaxStamina(): number {
    return STAMINA.max;
  }

  /** `true` quando o sprint está bloqueado por peso, exaustão ou estamina 0. */
  isSprintBlocked(): boolean {
    return (
      isSprintBlockedByWeight(this.player.weightRatio) ||
      this.staminaState.exhausted ||
      this.staminaState.value <= 0
    );
  }

  setWeightRatio(ratio: number): void {
    this.player.setWeightRatio(ratio);
    this.profile = getWeightProfile(this.player.weightRatio);
  }

  /** WP3.4: mescla stick/botões do gamepad com A/D/S/Espaço sem alterar teclado. */
  setGamepadInput(gamepad: GamepadInputReader | null): void {
    this.gamepad = gamepad;
  }

  update(delta: number): void {
    if (Phaser.Input.Keyboard.JustDown(this.keys.reset)) {
      if (this.onReset) {
        this.onReset();
      } else {
        this.reset();
      }
      return;
    }

    const body = this.player.arcadeBody;

    // Auto-mantle em curso: a física é suspensa e os pés são interpolados pela
    // curva pura `mantleFeetAt`, sem atravessar teto nem travar na quina.
    if (this.activeMantle) {
      this.advanceMantle(delta, body);
      return;
    }

    const deltaMs = Math.min(delta, 100);
    const deltaSeconds = Math.min(delta, 50) / 1000;
    const grounded = body.blocked.down || body.touching.down;
    this.player.grounded = grounded;

    if (grounded) {
      if (!this.wasGrounded && this.lastFallSpeed > LANDING_FX_MIN_SPEED) {
        this.onLand?.(this.lastFallSpeed);
        gameBus.emit('audio:sfx', {
          key: 'land',
          volume: Math.min(1, 0.42 + this.lastFallSpeed / 1400),
        });
      }
      this.lastFallSpeed = 0;
    } else {
      this.lastFallSpeed = Math.max(this.lastFallSpeed, body.velocity.y);
    }
    this.wasGrounded = grounded;

    if (grounded) {
      this.coyoteMs = LOCOMOTION.coyoteTimeMs;
      this.jumpCutAvailable = true;
    } else {
      this.coyoteMs = Math.max(0, this.coyoteMs - deltaMs);
    }

    const pad = this.gamepad?.getSnapshot() ?? null;
    const anchored = this.isAnchored?.() ?? false;
    const crouchHeld = this.keys.crouch.isDown || (pad?.crouch ?? false);
    const wasCrouching = this.player.crouching;

    // Agachar é um estado do collider (24×50 ↔ 24×34). Ancorado nunca agacha
    // (o pêndulo usa o collider em pé); S segurado mantém o agachamento no ar
    // e na aterrissagem; soltar S só levanta se houver espaço.
    const canStand =
      !anchored && !crouchHeld && wasCrouching ? this.canStand() : true;
    this.player.setCrouching(
      resolveCrouchState({
        anchored,
        crouching: wasCrouching,
        crouchHeld,
        canStand,
      }),
    );

    const jumpPressed =
      Phaser.Input.Keyboard.JustDown(this.keys.jumpW) ||
      Phaser.Input.Keyboard.JustDown(this.keys.jumpSpace) ||
      (this.gamepad?.wasPressed('jump') ?? false);
    const jumpHeld =
      this.keys.jumpW.isDown ||
      this.keys.jumpSpace.isDown ||
      (pad?.jump ?? false);
    const axis: -1 | 0 | 1 = this.combinedAxis(
      pad?.connected ? pad.moveX : 0,
    );

    // Ledge climb (GDD §4.1): no ar, segurando W/Espaço + direção da parede,
    // uma quina superior próxima com espaço livre acima vira uma subida suave.
    // A detecção é geométrica pura (`ledgeMath`), sem depender de Phaser.
    if (
      !grounded &&
      !anchored &&
      jumpHeld &&
      axis !== 0 &&
      !this.player.crouching
    ) {
      const mantle = findLedgeMantle({
        feet: { x: this.player.x, y: this.player.y },
        direction: axis,
        solids: this.solids,
        body: this.playerBody(),
      });
      if (mantle) {
        this.beginMantle(mantle, body, axis);
        return;
      }
    }

    if (jumpPressed) {
      this.jumpBufferMs = LOCOMOTION.jumpBufferMs;
    } else {
      this.jumpBufferMs = Math.max(0, this.jumpBufferMs - deltaMs);
    }

    let jumpedNormal = false;

    if (anchored) {
      // Pular ancorado solta a corda e aplica o pulo com o redutor de saída do
      // grapple (WP0.1). O buffer/coyote são zerados para o pulo não disparar
      // de novo ao sair da corda. O custo de estamina vale só para o pulo
      // normal, então o pulo ancorado permanece sempre disponível.
      if (jumpPressed) {
        this.onAnchoredJump?.();
        body.setVelocityY(
          resolveJumpVelocity(
            LOCOMOTION.jumpVelocity,
            this.profile.jumpMultiplier,
            true,
          ),
        );
        this.jumpBufferMs = 0;
        this.coyoteMs = 0;
        this.jumpCutAvailable = true;
        gameBus.emit('audio:sfx', { key: 'jump', volume: 0.55 });
      }
    } else if (
      this.jumpBufferMs > 0 &&
      this.coyoteMs > 0 &&
      canAffordNormalJump(this.staminaState.value)
    ) {
      // Pulo agachado é permitido: o collider de 1 bloco é mantido na subida e
      // na aterrissagem enquanto S estiver segurado (ver `resolveCrouchState`).
      // Pulo normal inalterado: velocidade cheia do perfil de peso.
      body.setVelocityY(
        resolveJumpVelocity(
          LOCOMOTION.jumpVelocity,
          this.profile.jumpMultiplier,
          false,
        ),
      );
      this.jumpBufferMs = 0;
      this.coyoteMs = 0;
      this.jumpCutAvailable = true;
      jumpedNormal = true;
      this.onJump?.();
      gameBus.emit('audio:sfx', { key: 'jump', volume: 0.65 });
    }

    if (
      !jumpHeld &&
      this.jumpCutAvailable &&
      body.velocity.y < 0
    ) {
      body.setVelocityY(body.velocity.y * LOCOMOTION.jumpCutMultiplier);
      this.jumpCutAvailable = false;
    }

    const sprintHeld = this.keys.sprint.isDown || (pad?.sprint ?? false);
    const sprinting =
      sprintHeld &&
      axis !== 0 &&
      !this.player.crouching &&
      !anchored &&
      !isSprintBlockedByWeight(this.player.weightRatio) &&
      !this.staminaState.exhausted &&
      this.staminaState.value > 0;

    this.staminaState = advanceStamina({
      state: this.staminaState,
      deltaMs,
      weightRatio: this.player.weightRatio,
      sprinting: sprinting && grounded,
      jump: jumpedNormal,
    });

    if (axis !== 0) {
      this.player.setFacing(axis > 0 ? 1 : -1);
    }

    // O 0,5× do agachamento só vale no chão: no ar o crouch-jump usa a
    // velocidade plena do perfil de peso para cruzar a faixa estreita sobre o
    // degrau antes de cair fora dela (ver `resolveCrouchSpeedMultiplier`).
    const crouchMultiplier = resolveCrouchSpeedMultiplier({
      crouching: this.player.crouching,
      grounded,
      crouchMultiplier: LOCOMOTION.crouchSpeedMultiplier,
    });
    const rawSpeedMultiplier = this.getSpeedMultiplier?.() ?? 1;
    const speedMultiplier =
      Number.isFinite(rawSpeedMultiplier) && rawSpeedMultiplier > 0
        ? rawSpeedMultiplier
        : 1;
    const baseSpeed = sprinting
      ? LOCOMOTION.sprintSpeed
      : LOCOMOTION.walkSpeed;
    const maxSpeed =
      baseSpeed *
      this.profile.speedMultiplier *
      crouchMultiplier *
      speedMultiplier;
    const acceleration = grounded
      ? LOCOMOTION.groundAcceleration
      : LOCOMOTION.airAcceleration;

    // Ancorado, o horizontal é do GrappleSystem (A/D bombeiam o balanço).
    if (!anchored) {
      if (axis !== 0) {
        body.velocity.x = approach(
          body.velocity.x,
          axis * maxSpeed,
          acceleration * deltaSeconds,
        );
      } else if (grounded) {
        body.velocity.x = approach(
          body.velocity.x,
          0,
          LOCOMOTION.groundFriction * deltaSeconds,
        );
      }
    }

    if (body.velocity.y > LOCOMOTION.maxFallSpeed) {
      body.setVelocityY(LOCOMOTION.maxFallSpeed);
    }

    this.applyFallGravity(body);
    this.updateFootsteps(body.velocity.x, grounded, deltaSeconds);
  }

  /**
   * Pulo Opção B: queda (`velocity.y > 0`) usa gravidade total `1.25×`.
   * No Phaser Arcade a gravidade total é `world.gravity + body.gravity`, então
   * aplicamos apenas o excedente (+25% do mundo) em `body.gravity.y` e zeramos
   * fora da queda — o valor é reescrito todo frame (nunca acumula).
   */
  private applyFallGravity(body: Phaser.Physics.Arcade.Body): void {
    if (this.worldGravityY <= 0) {
      if (body.gravity.y !== 0) {
        body.setGravityY(0);
      }
      return;
    }
    const multiplier = resolveFallGravityMultiplier(body.velocity.y);
    const extra = this.worldGravityY * (multiplier - 1);
    if (body.gravity.y !== extra) {
      body.setGravityY(extra);
    }
  }

  /**
   * Passos por distância percorrida (não por timer): correr acelera a cadência
   * e a faixa de peso escolhe o timbre. Agachado, o passo fica mais longo e
   * baixo, como uma infiltração.
   */
  private updateFootsteps(
    velocityX: number,
    grounded: boolean,
    deltaSeconds: number,
  ): void {
    const speed = Math.abs(velocityX);
    if (!grounded || speed < FOOTSTEP_MIN_SPEED) {
      this.stepAccumulatorPx = 0;
      return;
    }

    const heavy =
      this.profile.band === 'heavy' || this.profile.band === 'overloaded';
    const crouching = this.player.crouching;
    const stride =
      (heavy ? FOOTSTEP_STRIDE_PX.heavy : FOOTSTEP_STRIDE_PX.light) *
      (crouching ? 1.65 : 1);

    this.stepAccumulatorPx += speed * deltaSeconds;
    if (this.stepAccumulatorPx < stride) {
      return;
    }
    this.stepAccumulatorPx = 0;

    const speedRatio = Math.min(1, speed / LOCOMOTION.sprintSpeed);
    gameBus.emit('audio:sfx', {
      key: heavy ? 'footstep_heavy' : 'footstep_light',
      volume: (crouching ? 0.3 : 0.5) + speedRatio * 0.38,
    });
    this.onFootstepNoise?.(
      this.player.x,
      this.player.y,
      footstepNoiseRadius(this.profile.band, crouching),
    );
  }

  reset(): void {
    this.coyoteMs = 0;
    this.jumpBufferMs = 0;
    this.jumpCutAvailable = false;
    this.staminaState = INITIAL_STAMINA_STATE;
    this.endMantle(this.player.arcadeBody);
    this.player.arcadeBody.setGravityY(0);
  }

  private playerBody(): LedgeBody {
    return {
      halfWidth: PLAYER_PHYSICS.width / 2,
      height: this.player.crouching
        ? PLAYER_PHYSICS.crouchHeight
        : PLAYER_PHYSICS.height,
    };
  }

  /** Inicia a subida: desliga a física e guarda os pés de origem. */
  private beginMantle(
    mantle: LedgeMantle,
    body: Phaser.Physics.Arcade.Body,
    direction: -1 | 1,
  ): void {
    this.activeMantle = {
      mantle,
      startFeet: { x: this.player.x, y: this.player.y },
      body: this.playerBody(),
      elapsedMs: 0,
    };
    this.player.setFacing(direction);
    this.player.setCrouching(false);
    this.player.grounded = false;
    this.jumpBufferMs = 0;
    this.coyoteMs = 0;
    this.jumpCutAvailable = false;
    body.setVelocity(0, 0);
    body.setAllowGravity(false);
    body.setGravityY(0);
    // Sem colisão durante a subida: a curva já garante folga acima da quina e
    // o assentamento final deixa o corpo inteiro sobre o topo do bloco.
    body.enable = false;
  }

  /** Avança a subida suave e assenta o corpo no topo ao terminar. */
  private advanceMantle(delta: number, body: Phaser.Physics.Arcade.Body): void {
    const active = this.activeMantle;
    if (!active) {
      return;
    }

    active.elapsedMs += Math.min(Math.max(delta, 0), 100);
    const progress = clamp(active.elapsedMs / MANTLE_DURATION_MS, 0, 1);
    const feet = mantleFeetAt({
      startFeet: active.startFeet,
      mantle: active.mantle,
      body: active.body,
      progress,
    });

    this.player.setPosition(feet.x, feet.y);
    body.updateFromGameObject();
    body.prev.copy(body.position);
    body.prevFrame.copy(body.position);
    body.setVelocity(0, 0);
    this.player.grounded = false;

    if (progress >= 1) {
      this.endMantle(body);
    }
  }

  /** Reativa a física após a subida (ou em `reset()`). */
  private endMantle(body: Phaser.Physics.Arcade.Body): void {
    if (!this.activeMantle) {
      return;
    }
    this.activeMantle = null;
    body.enable = true;
    body.setAllowGravity(true);
    body.setGravityY(0);
    body.setVelocity(0, 0);
    body.updateFromGameObject();
    body.prev.copy(body.position);
    body.prevFrame.copy(body.position);
    this.wasGrounded = true;
    this.lastFallSpeed = 0;
  }

  private readAxis(): -1 | 0 | 1 {
    const left = this.keys.left.isDown;
    const right = this.keys.right.isDown;

    if (left === right) {
      return 0;
    }

    return right ? 1 : -1;
  }

  /** Quantiza um eixo numérico para o contrato discreto −1 | 0 | 1. */
  private toAxis(value: number): -1 | 0 | 1 {
    if (!Number.isFinite(value) || Math.abs(value) < 0.15) {
      return 0;
    }
    return value > 0 ? 1 : -1;
  }

  /**
   * Teclado (±1) + stick esquerdo analógico (−1..1), somados, limitados e
   * quantizados para `-1 | 0 | 1` (contrato de `readAxis`, facing, ledge e
   * velocity). Sem gamepad o resultado é exatamente `readAxis()`.
   */
  private combinedAxis(gamepadMoveX: number): -1 | 0 | 1 {
    const keyboardAxis = this.readAxis();
    if (!Number.isFinite(gamepadMoveX) || gamepadMoveX === 0) {
      return keyboardAxis;
    }
    return this.toAxis(Math.min(1, Math.max(-1, keyboardAxis + gamepadMoveX)));
  }

  private canStand(): boolean {
    const halfWidth = PLAYER_PHYSICS.width / 2;
    const box = new Phaser.Geom.Rectangle(
      this.player.x - halfWidth + STANDING_EPSILON,
      this.player.y - PLAYER_PHYSICS.height + STANDING_EPSILON,
      PLAYER_PHYSICS.width - STANDING_EPSILON * 2,
      PLAYER_PHYSICS.height - STANDING_EPSILON * 2,
    );

    for (const solid of this.solids) {
      if (Phaser.Geom.Intersects.RectangleToRectangle(box, solid)) {
        return false;
      }
    }

    return true;
  }
}
