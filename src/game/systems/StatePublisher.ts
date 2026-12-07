import type Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { GameState, PlayerState, RunState, RunStatus } from '../../shared/state';
import type { Player } from '../entities/Player';
import { weightRatioToKg } from './WeightSystem';

const PUBLISH_INTERVAL_MS = 100;

export interface StatePublisherOptions {
  hp?: number;
  maxHp?: number;
  stamina?: number;
  maxStamina?: number;
  ammo?: number;
  reserveAmmo?: number;
  maxBackpackWeightKg?: number;
  status?: RunStatus;
}

interface ResolvedRunConfig {
  readonly hp: number;
  readonly maxHp: number;
  readonly stamina: number;
  readonly maxStamina: number;
  readonly ammo: number;
  readonly reserveAmmo: number;
  readonly maxBackpackWeightKg: number;
  readonly status: RunStatus;
}

/**
 * Publica `GameState` a 10 Hz no Event Bus.
 *
 * Cada snapshot é um objeto novo (incluindo `player` e `run`), porque o React
 * usa `useSyncExternalStore` e compara a referência.
 */
export class StatePublisher {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly getGrapplePhase: () => GameState['player']['grapple'];
  private readonly getAnchorJumpAvailable: () => boolean;
  private readonly config: ResolvedRunConfig;

  private tick = 0;
  private elapsedMs = 0;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    getGrapplePhase: () => GameState['player']['grapple'],
    getAnchorJumpAvailable: () => boolean,
    options: StatePublisherOptions = {},
  ) {
    this.scene = scene;
    this.player = player;
    this.getGrapplePhase = getGrapplePhase;
    this.getAnchorJumpAvailable = getAnchorJumpAvailable;
    this.config = {
      hp: options.hp ?? 100,
      maxHp: options.maxHp ?? 100,
      stamina: options.stamina ?? 100,
      maxStamina: options.maxStamina ?? 100,
      ammo: options.ammo ?? 30,
      reserveAmmo: options.reserveAmmo ?? 120,
      maxBackpackWeightKg: options.maxBackpackWeightKg ?? 40,
      status: options.status ?? 'idle',
    };
  }

  update(delta: number): void {
    this.elapsedMs += Math.min(delta, 250);
    if (this.elapsedMs < PUBLISH_INTERVAL_MS) {
      return;
    }

    this.elapsedMs %= PUBLISH_INTERVAL_MS;
    this.publish();
  }

  /** Publica imediatamente (reset, boot, evento de debug). */
  publish(): void {
    const state = this.createState();
    this.tick += 1;
    gameBus.publishState(state);
  }

  private createState(): GameState {
    const body = this.player.arcadeBody;
    const weightRatio = this.player.weightRatio;

    const player: PlayerState = {
      position: { x: this.player.x, y: this.player.y },
      velocity: { x: body.velocity.x, y: body.velocity.y },
      grounded: this.player.grounded,
      crouching: this.player.crouching,
      facing: this.player.facing,
      aimAngle: this.player.aimAngle,
      weightRatio,
      grapple: this.getGrapplePhase(),
      anchorJumpAvailable: this.getAnchorJumpAvailable(),
    };

    const run: RunState = {
      hp: this.config.hp,
      maxHp: this.config.maxHp,
      stamina: this.config.stamina,
      maxStamina: this.config.maxStamina,
      ammo: this.config.ammo,
      reserveAmmo: this.config.reserveAmmo,
      backpackWeightKg: weightRatioToKg(weightRatio),
      maxBackpackWeightKg: this.config.maxBackpackWeightKg,
      extractionProximity: null,
      status: this.config.status,
    };

    return {
      tick: this.tick,
      player,
      run,
      fps: Math.round(this.scene.game.loop.actualFps),
    };
  }
}
