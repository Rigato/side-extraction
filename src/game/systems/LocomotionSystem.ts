import Phaser from 'phaser';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import {
  resolveCrouchSpeedMultiplier,
  resolveCrouchState,
} from './locomotionMath';
import { getWeightProfile, type WeightProfile } from './WeightSystem';

/**
 * Parâmetros de movimento do plano (seção 9.3).
 */
export const LOCOMOTION = {
  runSpeed: 360,
  groundAcceleration: 3000,
  airAcceleration: 1800,
  groundFriction: 2400,
  jumpVelocity: -1050,
  jumpCutMultiplier: 0.55,
  coyoteTimeMs: 100,
  jumpBufferMs: 120,
  maxFallSpeed: 1400,
  crouchSpeedMultiplier: 0.5,
} as const;

const STANDING_EPSILON = 0.02;

interface MovementKeys {
  readonly left: Phaser.Input.Keyboard.Key;
  readonly right: Phaser.Input.Keyboard.Key;
  readonly jumpW: Phaser.Input.Keyboard.Key;
  readonly jumpSpace: Phaser.Input.Keyboard.Key;
  readonly crouch: Phaser.Input.Keyboard.Key;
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
}

/** Queda mínima (px/s) para emitir a poeira de aterrissagem. */
const LANDING_FX_MIN_SPEED = 320;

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

  private profile: WeightProfile = getWeightProfile(0.5);
  private coyoteMs = 0;
  private jumpBufferMs = 0;
  private jumpCutAvailable = false;
  private wasGrounded = true;
  private lastFallSpeed = 0;

  constructor(scene: Phaser.Scene, player: Player, options: LocomotionOptions = {}) {
    this.player = player;
    this.solids = options.solids ?? [];
    this.onJump = options.onJump;
    this.onReset = options.onReset;
    this.onAnchoredJump = options.onAnchoredJump;
    this.isAnchored = options.isAnchored;
    this.onLand = options.onLand;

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
      reset: Phaser.Input.Keyboard.KeyCodes.BACKSPACE,
    }) as MovementKeys;
  }

  setWeightRatio(ratio: number): void {
    this.player.setWeightRatio(ratio);
    this.profile = getWeightProfile(this.player.weightRatio);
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
    const deltaMs = Math.min(delta, 100);
    const deltaSeconds = Math.min(delta, 50) / 1000;
    const grounded = body.blocked.down || body.touching.down;
    this.player.grounded = grounded;

    if (grounded) {
      if (!this.wasGrounded && this.lastFallSpeed > LANDING_FX_MIN_SPEED) {
        this.onLand?.(this.lastFallSpeed);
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

    const anchored = this.isAnchored?.() ?? false;
    const crouchHeld = this.keys.crouch.isDown;
    const wasCrouching = this.player.crouching;

    // Agachar é um estado do collider (20×78 ↔ 20×44). Ancorado nunca agacha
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
      Phaser.Input.Keyboard.JustDown(this.keys.jumpSpace);
    const jumpHeld = this.keys.jumpW.isDown || this.keys.jumpSpace.isDown;

    if (jumpPressed) {
      this.jumpBufferMs = LOCOMOTION.jumpBufferMs;
    } else {
      this.jumpBufferMs = Math.max(0, this.jumpBufferMs - deltaMs);
    }

    if (anchored) {
      // Pular ancorado solta a corda e aplica o pulo normal. O buffer/coyote
      // são zerados para o pulo não disparar de novo ao sair da corda.
      if (jumpPressed) {
        this.onAnchoredJump?.();
        body.setVelocityY(LOCOMOTION.jumpVelocity * this.profile.jumpMultiplier);
        this.jumpBufferMs = 0;
        this.coyoteMs = 0;
        this.jumpCutAvailable = true;
      }
    } else if (this.jumpBufferMs > 0 && this.coyoteMs > 0) {
      // Pulo agachado é permitido: o collider de 1 bloco é mantido na subida e
      // na aterrissagem enquanto S estiver segurado (ver `resolveCrouchState`).
      // Mesma velocidade do perfil de peso atual — sem multiplicador próprio
      // por enquanto; um ajuste fica para o playtest.
      body.setVelocityY(LOCOMOTION.jumpVelocity * this.profile.jumpMultiplier);
      this.jumpBufferMs = 0;
      this.coyoteMs = 0;
      this.jumpCutAvailable = true;
      this.onJump?.();
    }

    if (
      !jumpHeld &&
      this.jumpCutAvailable &&
      body.velocity.y < 0
    ) {
      body.setVelocityY(body.velocity.y * LOCOMOTION.jumpCutMultiplier);
      this.jumpCutAvailable = false;
    }

    const axis = this.readAxis();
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
    const maxSpeed = LOCOMOTION.runSpeed * this.profile.speedMultiplier * crouchMultiplier;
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
  }

  reset(): void {
    this.coyoteMs = 0;
    this.jumpBufferMs = 0;
    this.jumpCutAvailable = false;
  }

  private readAxis(): -1 | 0 | 1 {
    const left = this.keys.left.isDown;
    const right = this.keys.right.isDown;

    if (left === right) {
      return 0;
    }

    return right ? 1 : -1;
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
