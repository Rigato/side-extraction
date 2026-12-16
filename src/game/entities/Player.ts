import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import type { PreRaidBuffEffect } from '../../shared/baseExpansion';
import { canDamage, type FactionId } from '../../shared/combat';
import { normalizeAngle } from '../../shared/math';
import type { Damageable } from '../../shared/ports';
import type { Facing, Vec2 } from '../../shared/state';
import { canDropThrough } from '../../shared/platformMath';
import { clampWeightRatio } from '../systems/WeightSystem';
import {
  DROP_THROUGH_MS,
  PLAYER_PHYSICS,
  findPlatformUnderFeet,
  getOneWayPlatforms,
  type OneWayPlatform,
} from './playerPhysics';
import { PlayerRig } from './PlayerRig';
import { CHIBI_PROPORTIONS } from './rig/rigMath';

// Reexportado para manter a API histórica de `Player.ts`; a definição pura
// fica em `playerPhysics.ts` para ser testada sem Phaser.
export { PLAYER_PHYSICS } from './playerPhysics';

/** HP e janela de invulnerabilidade do operador (plano, seção 5.4). */
export const PLAYER_COMBAT = {
  maxHp: 100,
  invulnerabilityMs: 400,
} as const;

/** Duração do feedback visual de dano (flash vermelho), abaixo dos i-frames. */
const HIT_FLASH_MS = 120;
const DEAD_ALPHA = 0.55;

const BODY_TEXTURE_KEY = 'fx:player-body';
/** Impulso mínimo para iniciar a queda através da laje (px/s). */
const DROP_FALL_VELOCITY = 40;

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
 * Player da sala de teste: corpo Arcade 24×50 (34 agachado, 1 bloco com 14 px
 * de folga) com origem nos pés, rig Chibi 1.6H de 52 px pendurado na mesma
 * posição e estado de locomoção/mira.
 *
 * Implementa `Damageable` para o `CombatSystem`: HP real, i-frames de 400 ms,
 * flash visual, cura, revive e morte por debug.
 */
export class Player extends Phaser.Physics.Arcade.Sprite implements Damageable {
  readonly rig: PlayerRig;
  readonly id = 'player';
  readonly faction: FactionId = 'player';
  /** WP3.1: mutável para o buff pré-raid `+15 HP máximo` do Médico. */
  maxHp: number = PLAYER_COMBAT.maxHp;

  hp: number = PLAYER_COMBAT.maxHp;
  /** WP3.1: multiplicador de dano recebido (buff resistência = 0,9). */
  private incomingDamageMultiplier = 1;
  facing: Facing = 1;
  grounded = false;
  crouching = false;
  aimAngle = 0;
  weightRatio = 0.5;

  private invulnerableUntil = 0;
  /** Plataforma com a face superior temporariamente desligada (D1). */
  private dropPlatform: OneWayPlatform | null = null;
  private dropUntil = 0;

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

  /**
   * Olho/visor do Chibi para lanterna, FoW e percepção: 34 px em pé, 24 px
   * agachado. Substitui o antigo `center` (39 px) para o feixe não sair
   * flutuando acima do capacete de 52 px.
   */
  get eye(): Vec2 {
    return {
      x: this.x,
      y: this.y - (this.crouching ? CHIBI_PROPORTIONS.crouchEyeHeight : CHIBI_PROPORTIONS.eyeHeight),
    };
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
    const effectiveDamage = amount * this.incomingDamageMultiplier;
    this.hp = Math.max(0, this.hp - effectiveDamage);

    if (!this.isAlive()) {
      this.applyDeathVisual();
      return;
    }

    this.flashHit();
  }

  /**
   * WP3.1: aplica o buff pré-raid comprado no Médico (consumido na criação
   * da RaidScene). `max_hp` soma +15 ao máximo e ao HP atual; `resistance`
   * reduz em 10% todo o dano recebido (armadura/hazards inclusos, pois passa
   * por `takeDamage`).
   */
  applyPreRaidBuff(effect: PreRaidBuffEffect): void {
    if (Number.isFinite(effect.maxHpBonus) && effect.maxHpBonus > 0) {
      this.maxHp += effect.maxHpBonus;
      if (this.isAlive()) {
        this.hp = Math.min(this.maxHp, this.hp + effect.maxHpBonus);
      }
    }
    if (
      Number.isFinite(effect.incomingDamageMultiplier) &&
      effect.incomingDamageMultiplier > 0 &&
      effect.incomingDamageMultiplier <= 1
    ) {
      this.incomingDamageMultiplier = effect.incomingDamageMultiplier;
    }
  }

  /**
   * WP3.3: aumenta o HP máximo (perk `+25 HP máximo` da Arena) e cura a mesma
   * quantidade enquanto o operador está vivo.
   */
  increaseMaxHp(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      return;
    }
    const bonus = Math.floor(amount);
    if (bonus <= 0) {
      return;
    }
    this.maxHp += bonus;
    if (this.isAlive()) {
      this.hp = Math.min(this.maxHp, this.hp + bonus);
    }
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
    this.releaseDropThrough();
    this.rig.clearDamageFlash?.();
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

  /**
   * Ajusta o corpo físico e a pose. A base do collider continua nos pés.
   *
   * v0.4/D1: sobre um bloco plataforma **não existe agachar** — `S` derruba
   * através. O `LocomotionSystem` continua calculando o estado desejado a
   * partir da tecla `S` (arquivo fora da posse desta onda); a decisão de não
   * agachar e derrubar é tomada aqui, no dono do collider. O latch por janela
   * temporal impede re-disparos no mesmo frame, mas permite cair através de
   * outra plataforma se `S` continuar pressionado após aterrissar.
   */
  setCrouching(crouching: boolean): void {
    const platform = crouching ? this.standingPlatform() : null;
    if (platform && this.scene.time.now >= this.dropUntil) {
      this.requestDropThrough();
    }

    // D1: sobre plataforma não existe agachar. Mesmo quem já estava agachado
    // ao pisar a laje (ou durante a janela de drop) volta ao collider de 50 px;
    // só o `requestDropThrough` acima permanece como efeito da tecla `S`.
    const desiredCrouching = crouching && platform === null;
    if (this.crouching === desiredCrouching) {
      return;
    }

    this.crouching = desiredCrouching;
    const body = this.arcadeBody;

    if (desiredCrouching) {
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

  /**
   * D1: derruba através da plataforma pisada. A face superior do corpo da
   * plataforma é desligada por `DROP_THROUGH_MS`; o corpo do player, o array
   * `solids`, a IA e o grapple não são alterados. Devolve `false` quando não
   * há plataforma sob os pés (comportamento padrão do `S`: agachar).
   *
   * API deixada pronta para a Onda 3 ligar diretamente no input; o caminho
   * `LocomotionSystem → setCrouching(true)` já a aciona sem wiring extra.
   */
  requestDropThrough(durationMs = DROP_THROUGH_MS): boolean {
    const platform = this.standingPlatform();
    if (!platform || !canDropThrough(platform.kind)) {
      return false;
    }

    if (this.dropPlatform && this.dropPlatform !== platform) {
      this.releaseDropThrough();
    }

    const body = this.arcadeBody;
    this.dropPlatform = platform;
    this.dropUntil = this.scene.time.now + Math.max(0, durationMs);
    platform.setTopCollision(false);

    if (body.velocity.y < DROP_FALL_VELOCITY) {
      body.setVelocityY(DROP_FALL_VELOCITY);
    }
    return true;
  }

  /** `true` enquanto a laje pisada está temporariamente atravessável. */
  get isDroppingThrough(): boolean {
    return this.dropPlatform !== null;
  }

  /** Plataforma one-way cuja face superior coincide com os pés do player. */
  private standingPlatform(): OneWayPlatform | null {
    const body = this.arcadeBody;
    if (!body.blocked.down && !body.touching.down) {
      return null;
    }
    return findPlatformUnderFeet(
      getOneWayPlatforms(this.scene),
      body.center.x,
      body.bottom,
      PLAYER_PHYSICS.width / 2,
    );
  }

  private releaseDropThrough(): void {
    if (!this.dropPlatform) {
      return;
    }
    this.dropPlatform.setTopCollision(true);
    this.dropPlatform = null;
    this.dropUntil = 0;
  }

  private updateDropThrough(time: number): void {
    if (this.dropPlatform && time >= this.dropUntil) {
      this.releaseDropThrough();
    }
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
    this.updateDropThrough(time);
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
    this.releaseDropThrough();
    this.arcadeBody.reset(x, y);
    this.facing = 1;
    this.grounded = false;
    this.aimAngle = 0;
    this.rig.clearDamageFlash?.();
    this.rig.root.setAlpha(1);
    this.rig.setAim(this.aimAngle, this.facing);
    this.rig.root.setPosition(x, y);
  }

  private flashHit(): void {
    // Flash vermelho no rig (~120 ms, sem alpha 0.35); o alpha de morte
    // (`DEAD_ALPHA`) continua sendo aplicado só em `applyDeathVisual`.
    this.rig.flashDamage?.(HIT_FLASH_MS);
  }

  private applyDeathVisual(): void {
    this.arcadeBody.setVelocity(0, 0);
    this.rig.clearDamageFlash?.();
    this.rig.root.setAlpha(DEAD_ALPHA);
  }
}
