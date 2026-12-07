import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { normalizeAngle } from '../../shared/math';
import type { Facing } from '../../shared/state';
import { clampWeightRatio } from '../systems/WeightSystem';
import { PlayerRig } from './PlayerRig';

export const PLAYER_PHYSICS = {
  width: 28,
  height: 140,
  crouchHeight: 96,
} as const;

const BODY_TEXTURE_KEY = 'fx:player-body';

/**
 * Textura invisível do corpo físico. O sprite é escondido; quem desenha é o
 * rig modular posicionado nos pés.
 */
function ensureBodyTexture(scene: Phaser.Scene): string {
  if (!scene.textures.exists(BODY_TEXTURE_KEY)) {
    const texture = scene.textures.createCanvas(
      BODY_TEXTURE_KEY,
      PLAYER_PHYSICS.width,
      PLAYER_PHYSICS.height,
    );

    if (!texture) {
      throw new Error('Falha ao criar a textura invisível do corpo do player.');
    }

    texture.refresh();
  }

  return BODY_TEXTURE_KEY;
}

/**
 * Player da sala de teste: corpo Arcade 28×140 (96 agachado) com origem nos
 * pés, rig modular pendurado na mesma posição e estado de locomoção/mira.
 */
export class Player extends Phaser.Physics.Arcade.Sprite {
  readonly rig: PlayerRig;

  facing: Facing = 1;
  grounded = false;
  crouching = false;
  aimAngle = 0;
  weightRatio = 0.5;

  constructor(scene: Phaser.Scene, catalog: AssetCatalog, x: number, y: number) {
    super(scene, x, y, ensureBodyTexture(scene));

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setOrigin(0.5, 1);
    this.setVisible(false);
    this.setActive(true);
    this.setCollideWorldBounds(true);
    this.setMaxVelocity(1200, 1400);

    const body = this.arcadeBody;
    body.setAllowGravity(true);
    body.setSize(PLAYER_PHYSICS.width, PLAYER_PHYSICS.height, false);
    body.setOffset(0, 0);

    this.rig = new PlayerRig(scene, catalog);
    this.rig.root.setPosition(x, y);
    this.rig.root.setDepth(10);
    this.rig.setWeightRatio(this.weightRatio);
    this.rig.setAim(this.aimAngle, this.facing);
  }

  get arcadeBody(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
  }

  /** Ajusta o corpo físico e a pose. A base do collider continua nos pés. */
  setCrouching(crouching: boolean): void {
    if (this.crouching === crouching) {
      return;
    }

    this.crouching = crouching;
    const body = this.arcadeBody;

    if (crouching) {
      body.setSize(PLAYER_PHYSICS.width, PLAYER_PHYSICS.crouchHeight, false);
      body.setOffset(0, PLAYER_PHYSICS.height - PLAYER_PHYSICS.crouchHeight);
    } else {
      body.setSize(PLAYER_PHYSICS.width, PLAYER_PHYSICS.height, false);
      body.setOffset(0, 0);
    }

    body.updateFromGameObject();
    // O corpo mudou de altura sem mover o GameObject; sincroniza os snapshots
    // para o Arcade não interpretar o deslocamento como movimento e arrastar
    // os pés para baixo (o personagem cairia da plataforma ao agachar).
    body.prev.copy(body.position);
    body.prevFrame.copy(body.position);
  }

  setWeightRatio(ratio: number): void {
    this.weightRatio = clampWeightRatio(ratio);
    this.rig.setWeightRatio(this.weightRatio);
  }

  setAim(angle: number): void {
    this.aimAngle = normalizeAngle(angle);
    this.rig.setAim(this.aimAngle, this.facing);
  }

  /** Sincroniza o rig com o corpo físico (chamado depois das correções). */
  syncRig(time: number, delta: number): void {
    const body = this.arcadeBody;

    this.rig.root.setPosition(this.x, this.y);
    this.rig.setAim(this.aimAngle, this.facing);
    this.rig.setLocomotion({
      vx: body.velocity.x,
      vy: body.velocity.y,
      grounded: this.grounded,
      crouching: this.crouching,
    });
    this.rig.update(time, delta);
  }

  resetTo(x: number, y: number): void {
    this.setCrouching(false);
    this.arcadeBody.reset(x, y);
    this.facing = 1;
    this.grounded = false;
    this.aimAngle = 0;
    this.rig.setAim(this.aimAngle, this.facing);
    this.rig.root.setPosition(x, y);
  }
}
