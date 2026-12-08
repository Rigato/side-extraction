/**
 * Inimigo da sala de teste.
 *
 * O corpo físico é um Arcade Sprite invisível de 20×78 px com origem nos pés,
 * o mesmo collider do operador. A silhueta visual de 80 px segue o esquema
 * canônico de `enemyProportions.ts` (cabeça 26, tronco 28, pernas 26) e é um
 * placeholder procedural por facção, sem catálogo.
 */
import Phaser from 'phaser';
import {
  canDamage,
  type EnemyArchetype,
  type FactionId,
} from '../../shared/combat';
import { normalizeAngle } from '../../shared/math';
import type { Damageable } from '../../shared/ports';
import type { Facing, Vec2 } from '../../shared/state';
import { aimAngleDeg, type EnemyAiState } from '../systems/enemyAiMath';
import type { EnemySpawnConfig } from './enemies/enemyArchetypes';
import {
  ENEMY_RIG,
  HUMANOID_COLLIDER,
  HUMANOID_TOTAL_HEIGHT,
} from './enemies/enemyProportions';
import { EnemyVisual } from './enemies/enemyVisual';

export const ENEMY_PHYSICS = {
  width: HUMANOID_COLLIDER.width,
  height: HUMANOID_COLLIDER.height,
  eyeHeight: ENEMY_RIG.eyeHeight,
  visualHeight: HUMANOID_TOTAL_HEIGHT,
} as const;

const BODY_TEXTURE_KEY = 'fx:enemy-body';
const MUZZLE_LENGTH = ENEMY_RIG.muzzleReach;
const SHOULDER_X = ENEMY_RIG.shoulderX;
const SHOULDER_Y = ENEMY_RIG.shoulderY;

function ensureBodyTexture(scene: Phaser.Scene): string {
  if (!scene.textures.exists(BODY_TEXTURE_KEY)) {
    const texture = scene.textures.createCanvas(
      BODY_TEXTURE_KEY,
      ENEMY_PHYSICS.width,
      ENEMY_PHYSICS.height,
    );

    if (!texture) {
      throw new Error('Falha ao criar a textura invisível do corpo do inimigo.');
    }

    texture.refresh();
  }

  return BODY_TEXTURE_KEY;
}

export class Enemy extends Phaser.Physics.Arcade.Sprite implements Damageable {
  readonly id: string;
  readonly archetype: EnemyArchetype;
  readonly faction: FactionId;
  readonly deathInfo: { readonly archetypeId: string; readonly seed: number };
  readonly spawn: EnemySpawnConfig;
  readonly visual: EnemyVisual;
  readonly maxHp: number;

  hp: number;
  facing: Facing;
  aiState: EnemyAiState = 'patrol';
  aimAngle = 0;

  private dead = false;

  constructor(
    scene: Phaser.Scene,
    spawn: EnemySpawnConfig,
    archetype: EnemyArchetype,
  ) {
    super(scene, spawn.x, spawn.y, ensureBodyTexture(scene));

    this.id = spawn.id;
    this.archetype = archetype;
    this.faction = archetype.faction;
    this.spawn = spawn;
    this.maxHp = archetype.hp;
    this.hp = archetype.hp;
    this.facing = spawn.facing;
    this.deathInfo = {
      archetypeId: archetype.id,
      seed: spawn.deathSeed,
    };

    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.setOrigin(0.5, 1);
    this.setVisible(false);
    this.setActive(true);
    this.setCollideWorldBounds(true);
    this.setMaxVelocity(600, 1400);

    const body = this.arcadeBody;
    body.setAllowGravity(true);
    body.setSize(ENEMY_PHYSICS.width, ENEMY_PHYSICS.height, false);
    body.setOffset(0, 0);

    this.visual = new EnemyVisual(scene, archetype);
    this.visual.root.setPosition(spawn.x, spawn.y);
    this.visual.setFacing(spawn.facing);
    this.visual.setAim(0);
    this.visual.setState('patrol');
  }

  get arcadeBody(): Phaser.Physics.Arcade.Body {
    return this.body as Phaser.Physics.Arcade.Body;
  }

  /** Centro do corpo físico, usado como alvo de dano/projéteis. */
  get center(): Vec2 {
    const body = this.arcadeBody;
    return { x: body.center.x, y: body.center.y };
  }

  /** Olho para percepção/LOS, acima do centro do corpo. */
  get eye(): Vec2 {
    return {
      x: this.x,
      y: this.y - ENEMY_PHYSICS.eyeHeight,
    };
  }

  isAlive(): boolean {
    return !this.dead;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
    this.visual.setFacing(facing);
  }

  setAimAngle(angleDeg: number): void {
    this.aimAngle = normalizeAngle(angleDeg);
    this.visual.setAim(this.aimAngle);
  }

  /**
   * Aponta a arma para o alvo e vira o corpo para o lado dele.
   * Retorna o ângulo aplicado para o sistema de IA reutilizar no disparo.
   */
  setAimTarget(target: Vec2): number {
    const angle = aimAngleDeg(this.eye, target);
    const dx = target.x - this.x;

    if (Math.abs(dx) >= 2) {
      this.setFacing(dx < 0 ? -1 : 1);
    }

    this.setAimAngle(angle);
    return this.aimAngle;
  }

  /** Ponto aproximado da boca do cano, alinhado ao braço procedural. */
  getMuzzlePoint(): Vec2 {
    const radians = (this.aimAngle * Math.PI) / 180;

    return {
      x: this.x + this.facing * SHOULDER_X + Math.cos(radians) * MUZZLE_LENGTH,
      y: this.y + SHOULDER_Y + Math.sin(radians) * MUZZLE_LENGTH,
    };
  }

  setAiState(state: EnemyAiState): void {
    if (this.aiState === state) {
      return;
    }

    this.aiState = state;
    this.visual.setState(state);
  }

  /** Sincroniza o visual procedural com o corpo físico. */
  updateVisual(deltaMs: number): void {
    this.visual.root.setPosition(this.x, this.y);
    const speedRatio =
      Math.abs(this.arcadeBody.velocity.x) / Math.max(1, this.archetype.speed);
    this.visual.update(deltaMs, speedRatio);
  }

  takeDamage(amount: number, sourceFaction: FactionId): void {
    if (
      this.dead ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !canDamage(sourceFaction, this.faction)
    ) {
      return;
    }

    this.hp = Math.max(0, this.hp - amount);

    if (this.hp <= 0) {
      this.die();
    } else {
      this.visual.flashHit();
    }
  }

  /** Restaura HP, corpo e visual no spawn original (reset da sala). */
  reset(): void {
    this.dead = false;
    this.hp = this.maxHp;
    this.aiState = 'patrol';
    this.aimAngle = 0;
    this.facing = this.spawn.facing;

    this.setActive(true);
    this.setVisible(false);

    const body = this.arcadeBody;
    body.enable = true;
    body.reset(this.spawn.x, this.spawn.y);
    body.setVelocity(0, 0);

    this.visual.reset();
    this.visual.root.setPosition(this.spawn.x, this.spawn.y);
    this.visual.setFacing(this.facing);
    this.visual.setAim(0);
    this.visual.setState('patrol');
  }

  override destroy(fromScene?: boolean): void {
    this.visual.destroy();
    super.destroy(fromScene);
  }

  private die(): void {
    this.dead = true;
    this.hp = 0;
    this.aiState = 'dead';
    this.setActive(false);
    this.arcadeBody.setVelocity(0, 0);
    this.arcadeBody.enable = false;
    this.visual.setDead();
    this.visual.root.setPosition(this.x, this.y);
  }
}
