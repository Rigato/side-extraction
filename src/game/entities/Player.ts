import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { canDamage, type FactionId } from '../../shared/combat';
import { normalizeAngle } from '../../shared/math';
import type { Damageable } from '../../shared/ports';
import type { Facing, Vec2 } from '../../shared/state';
import { clampWeightRatio } from '../systems/WeightSystem';
import { PLAYER_PHYSICS } from './playerPhysics';
import { PlayerRig } from './PlayerRig';

// Reexportado para manter a API histórica de `Player.ts`; a definição pura
// fica em `playerPhysics.ts` para ser testada sem Phaser.
export { PLAYER_PHYSICS } from './playerPhysics';

/** HP e janela de invulnerabilidade do operador (plano, seção 5.4). */
export const PLAYER_COMBAT = {
  maxHp: 100,
  invulnerabilityMs: 400,
} as const;

/** Duração do feedback visual de dano, abaixo dos i-frames. */
const HIT_FLASH_MS = 130;
const DEAD_ALPHA = 0.55;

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
 * Player da sala de teste: corpo Arcade 20×78 (47 agachado, 1 bloco com 1 px
 * de folga) com origem nos pés, rig modular de 80 px pendurado na mesma
 * posição e estado de locomoção/mira.
 *
 * Implementa `Damageable` para o `CombatSystem`: HP real, i-frames de 400 ms,
 * flash visual, cura, revive e morte por debug.
 */
export class Player extends Phaser.Physics.Arcade.Sprite implements Damageable {
  readonly rig: PlayerRig;
  readonly id = 'player';
  readonly faction: FactionId = 'player';
  readonly maxHp: number = PLAYER_COMBAT.maxHp;

  hp: number = PLAYER_COMBAT.maxHp;
  facing: Facing = 1;
  grounded = false;
  crouching = false;
  aimAngle = 0;
  weightRatio = 0.5;

  private invulnerableUntil = 0;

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

  /** Centro do corpo físico, alvo de projéteis/dano. */
  get center(): Vec2 {
    const body = this.arcadeBody;
    return { x: body.center.x, y: body.center.y };
  }

  isAlive(): boolean {
    return this.hp > 0;
  }

  /**
   * Recebe dano somente de facção hostil, com i-frames de 400 ms.
   * O `CombatSystem` já valida a relação; a checagem local protege chamadas
   * diretas e mantém a regra no dono do HP.
   */
  takeDamage(amount: number, sourceFaction: FactionId): void {
    if (
      !this.isAlive() ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !canDamage(sourceFaction, this.faction)
    ) {
      return;
    }

    const now = this.scene.time.now;
    if (now < this.invulnerableUntil) {
      return;
    }

    this.invulnerableUntil = now + PLAYER_COMBAT.invulnerabilityMs;
    this.hp = Math.max(0, this.hp - amount);

    if (!this.isAlive()) {
      this.applyDeathVisual();
      return;
    }

    this.flashHit();
  }

  /** Cura até o máximo; devolve o HP efetivamente recuperado. */
  heal(amount: number): number {
    if (!this.isAlive() || !Number.isFinite(amount) || amount <= 0) {
      return 0;
    }

    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  /** Restaura o operador para o respawn (reset rápido/OVERLAY de morte). */
  revive(): void {
    this.hp = this.maxHp;
    this.invulnerableUntil = 0;
    this.rig.root.setAlpha(1);
    this.arcadeBody.setVelocity(0, 0);
  }

  /** Botão/atalho de debug de morte; ignora i-frames. */
  debugKill(): void {
    if (!this.isAlive()) {
      return;
    }

    this.hp = 0;
    this.invulnerableUntil = 0;
    this.applyDeathVisual();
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
    this.rig.root.setAlpha(1);
    this.rig.setAim(this.aimAngle, this.facing);
    this.rig.root.setPosition(x, y);
  }

  private flashHit(): void {
    this.rig.root.setAlpha(0.35);
    this.scene.time.delayedCall(HIT_FLASH_MS, () => {
      if (this.isAlive()) {
        this.rig.root.setAlpha(1);
      }
    });
  }

  private applyDeathVisual(): void {
    this.arcadeBody.setVelocity(0, 0);
    this.rig.root.setAlpha(DEAD_ALPHA);
  }
}
