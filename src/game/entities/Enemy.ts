/**
 * Inimigo da sala de teste.
 *
 * O corpo físico é um Arcade Sprite invisível de 24×50 px com origem nos pés,
 * o mesmo collider do operador. A silhueta visual de 52 px segue o esquema
 * Chibi 1.6H (corpo 44 + botas 8) e é montada com as peças de facção do
 * catálogo.
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  canDamage,
  type EnemyArchetype,
  type FactionId,
} from '../../shared/combat';
import type { LootRoll } from '../../shared/loot';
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
  /** WP2.2: itens/arma saqueados que caem como loot extra ao morrer. */
  carriedLoot: LootRoll[] = [];

  private dead = false;

  constructor(
    scene: Phaser.Scene,
    spawn: EnemySpawnConfig,
    archetype: EnemyArchetype,
    catalog: AssetCatalog,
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

    this.visual = new EnemyVisual(scene, archetype, catalog);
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

  /** Boca do cano world, alinhada ao braço montado pelo catálogo. */
  getMuzzlePoint(): Vec2 {
    return this.visual.getMuzzleWorldPoint();
  }

  /** Recuo visual no disparo. */
  triggerRecoil(): void {
    this.visual.triggerRecoil(1);
  }

  /** WP2.2: troca a arma exibida (upgrade autônomo de looting). */
  setEquippedWeapon(defId: string | null): void {
    this.visual.setWeapon(defId);
  }

  /** WP2.2: guarda o inventário interno que cai ao morrer. */
  setCarriedLoot(rolls: readonly LootRoll[]): void {
    this.carriedLoot = rolls.map((roll) => ({
      defId: roll.defId,
      quantity: roll.quantity,
    }));
  }

  /** WP2.2: empurrão de ataque melee/investida. */
  applyKnockback(vx: number, vy: number): void {
    if (this.dead) {
      return;
    }
    if (Number.isFinite(vx)) {
      this.arcadeBody.setVelocityX(vx);
    }
    if (Number.isFinite(vy)) {
      this.arcadeBody.setVelocityY(vy);
    }
  }

  /** Alpha suave do Fog of War (0 = oculto, 1 = plenamente visível). */
  setFogAlpha(alpha: number): void {
    this.visual.setFogAlpha(alpha);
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

  /**
   * WP4.10: cura breve (estado `heal` dos humanos). Clampa em `maxHp`,
   * ignora mortos/valores inválidos e devolve o HP efetivamente restaurado.
   */
  heal(amount: number): number {
    if (this.dead || !Number.isFinite(amount) || amount <= 0) {
      return 0;
    }
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  /** Restaura HP, corpo e visual no spawn original (reset da sala). */
  reset(): void {
    this.dead = false;
    this.hp = this.maxHp;
    this.aiState = 'patrol';
    this.aimAngle = 0;
    this.facing = this.spawn.facing;
    this.carriedLoot = [];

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
