export interface Vec2 {
  x: number;
  y: number;
}

export type Facing = -1 | 1;

export type GrapplePhase = 'idle' | 'attached' | 'reeling' | 'cooldown';

export type RunStatus = 'idle' | 'active' | 'extracted' | 'dead';

export interface PlayerState {
  position: Vec2;
  velocity: Vec2;
  grounded: boolean;
  crouching: boolean;
  facing: Facing;
  /** Graus, 0 = direita, positivo = horário na tela. */
  aimAngle: number;
  /** 0..1.2 */
  weightRatio: number;
  grapple: GrapplePhase;
  /** Pulo extra disponível enquanto a corda está ancorada (1× por ancoragem). */
  anchorJumpAvailable: boolean;
}

export interface RunState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  ammo: number;
  reserveAmmo: number;
  backpackWeightKg: number;
  maxBackpackWeightKg: number;
  extractionProximity: number | null;
  status: RunStatus;
}

export interface GameState {
  tick: number;
  player: PlayerState;
  run: RunState;
  fps: number;
}
