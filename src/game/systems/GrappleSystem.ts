import Phaser from 'phaser';
import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { GrapplePhase } from '../../shared/state';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import {
  GRAPPLE,
  initialRopeLength,
  pathClearsSolids,
  raycastInDirection,
  wheelRopeLength,
} from './grappleMath';
import { isGrappleAllowed } from './WeightSystem';

export { GRAPPLE, raycastSolids } from './grappleMath';
export type { GrappleRayHit } from './grappleMath';

const STANDING_EPSILON = 0.02;

/**
 * Grappling hook com corda rígida, balanço por A/D e comprimento controlado
 * pela roda do mouse. O input é toggle: pressionar ancora; pressionar de novo
 * solta (cooldown); soltar o botão não solta a corda. A âncora vem de um
 * raycast direcional da mão na direção do cursor (não exige cursor sobre o
 * sólido). A corda visual sai do socket `hand` do rig.
 */
export class GrappleSystem {
  phase: GrapplePhase = 'idle';

  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly solids: readonly Phaser.Geom.Rectangle[];
  private readonly keyE: Phaser.Input.Keyboard.Key;
  private readonly keyA: Phaser.Input.Keyboard.Key;
  private readonly keyD: Phaser.Input.Keyboard.Key;
  private readonly ropeGraphics: Phaser.GameObjects.Graphics;
  private readonly feedbackText: Phaser.GameObjects.Text;

  private anchor: Point | null = null;
  private ropeLength = 0;
  private cooldownUntil = 0;
  private weightRatio = 0.5;
  private wasHeld = false;
  private interactionGuard: (() => boolean) | null = null;
  private feedbackUntil = 0;
  private reelVisualUntil = 0;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    solids: readonly Phaser.Geom.Rectangle[],
  ) {
    this.scene = scene;
    this.player = player;
    this.solids = solids;

    const keyboard = scene.input.keyboard;
    if (!keyboard) {
      throw new Error('Teclado indisponível para o grappling hook.');
    }
    this.keyE = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.keyA = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
    this.keyD = keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);

    scene.input.on('wheel', this.onWheel, this);

    this.ropeGraphics = scene.add.graphics().setDepth(9);
    this.feedbackText = scene.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: '#d9a441',
        backgroundColor: 'rgba(8, 10, 9, 0.82)',
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5, 1)
      .setDepth(20)
      .setVisible(false);
  }

  setWeightRatio(ratio: number): void {
    this.weightRatio = ratio;
  }

  /**
   * Prioridade do `E` para interação (WP9): enquanto o guard devolver `true`,
   * o `E` não ancora/solta a corda. O botão direito não é afetado.
   */
  setInteractionGuard(guard: (() => boolean) | null): void {
    this.interactionGuard = guard;
  }

  isAttached(): boolean {
    return this.phase === 'attached' || this.phase === 'reeling';
  }

  update(time: number, delta: number): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    // O guard bloqueia a borda do `E` quando há interação. A tecla bloqueada
    // continua contando como "held" para o edge detector: soltar a interação
    // ainda com `E` pressionado não ancora a corda no frame seguinte.
    const eDown = this.keyE.isDown;
    const eBlocked = eDown && (this.interactionGuard?.() ?? false);
    const held = pointer.rightButtonDown() || (eDown && !eBlocked);
    const pressed = held && !this.wasHeld;
    this.wasHeld = held || eBlocked;

    if (this.phase === 'cooldown' && time >= this.cooldownUntil) {
      this.phase = 'idle';
    }

    if (this.phase === 'reeling' && time >= this.reelVisualUntil) {
      this.phase = 'attached';
    }

    if (pressed) {
      if (this.phase === 'idle') {
        this.tryAttach(pointer.worldX, pointer.worldY, time);
      } else if (this.isAttached()) {
        // Segundo clique solta a corda; não reancora no mesmo input.
        this.release(time);
      } else {
        this.showFeedback('RECARREGANDO', time);
      }
    }

    // Toggle: enquanto ancorado, A/D e a roda funcionam mesmo com o botão
    // solto; a corda só sai por novo clique ou pelo pulo ancorado.
    if (this.isAttached()) {
      // Sem auto-reel: o comprimento só muda pela roda do mouse.
      this.applySwing(delta);
      this.applyConstraint();
    }

    this.updateFeedback(time);
  }

  /** Desenha a corda; chamado depois que o rig sincronizou com a física. */
  render(): void {
    this.drawRope();
  }

  /** Solta a corda; usado pelo pulo ancorado e por um novo clique. */
  release(time = this.scene.time.now): void {
    if (!this.isAttached()) {
      return;
    }

    this.reelVisualUntil = 0;
    this.phase = 'cooldown';
    this.cooldownUntil = time + GRAPPLE.cooldownMs;
    this.anchor = null;
    this.ropeLength = 0;
  }

  reset(): void {
    this.phase = 'idle';
    this.anchor = null;
    this.ropeLength = 0;
    this.cooldownUntil = 0;
    this.feedbackUntil = 0;
    this.reelVisualUntil = 0;
    this.wasHeld =
      this.scene.input.activePointer.rightButtonDown() || this.keyE.isDown;
    this.feedbackText.setVisible(false);
    this.ropeGraphics.clear();
  }

  destroy(): void {
    this.scene.input.off('wheel', this.onWheel, this);
    this.interactionGuard = null;
    this.ropeGraphics.destroy();
    this.feedbackText.destroy();
  }

  private tryAttach(targetX: number, targetY: number, time: number): void {
    if (!isGrappleAllowed(this.weightRatio)) {
      this.showFeedback('PESO CRÍTICO', time);
      return;
    }

    const origin = this.player.rig.getHandWorldPoint();
    const hit = raycastInDirection(
      origin,
      { x: targetX, y: targetY },
      GRAPPLE.maxRange,
      this.solids,
    );

    if (!hit) {
      this.showFeedback('SEM ÂNCORA', time);
      return;
    }

    const feetDistance = Math.hypot(hit.x - this.player.x, hit.y - this.player.y);
    this.anchor = { x: hit.x, y: hit.y };
    this.ropeLength = initialRopeLength(feetDistance);
    this.reelVisualUntil = 0;
    this.phase = 'attached';
  }

  /** A/D bombeiam o balanço; a restrição rígida converte o impulso em tangente. */
  private applySwing(delta: number): void {
    const left = this.keyA.isDown;
    const right = this.keyD.isDown;

    if (left === right) {
      return;
    }

    const axis: -1 | 1 = right ? 1 : -1;
    const body = this.player.arcadeBody;
    const deltaSeconds = Math.min(delta, 50) / 1000;
    body.velocity.x += axis * GRAPPLE.swingAcceleration * deltaSeconds;
    this.player.setFacing(axis);
  }

  /**
   * Roda do mouse: scroll up (`deltaY < 0`) recolhe, scroll down solta.
   * Marca `reeling` por `reelVisualMs` apenas como feedback de HUD.
   */
  private onWheel(
    _pointer: Phaser.Input.Pointer,
    _currentlyOver: Phaser.GameObjects.GameObject[],
    _deltaX: number,
    deltaY: number,
    _deltaZ: number,
  ): void {
    if (!this.isAttached() || deltaY === 0) {
      return;
    }

    this.ropeLength = wheelRopeLength(this.ropeLength, deltaY);
    this.phase = 'reeling';
    this.reelVisualUntil = this.scene.time.now + GRAPPLE.reelVisualMs;
  }

  private applyConstraint(): void {
    if (!this.anchor) {
      return;
    }

    const body = this.player.arcadeBody;
    const dx = this.anchor.x - this.player.x;
    const dy = this.anchor.y - this.player.y;
    const distance = Math.hypot(dx, dy);

    if (distance > this.ropeLength && distance > 0.0001) {
      const nx = dx / distance;
      const ny = dy / distance;
      const targetX = this.anchor.x - nx * this.ropeLength;
      const targetY = this.anchor.y - ny * this.ropeLength;

      if (this.canReach(targetX, targetY)) {
        this.player.setPosition(targetX, targetY);
        body.updateFromGameObject();
        // O reposicionamento manual acontece antes do postUpdate do Arcade.
        // Sem sincronizar os snapshots, o postUpdate aplicaria a correção duas
        // vezes no sprite (podendo empurrar o player para dentro de sólidos).
        body.prev.copy(body.position);
        body.prevFrame.copy(body.position);
      }

      const radial = body.velocity.x * nx + body.velocity.y * ny;
      if (radial < 0) {
        body.velocity.x -= radial * nx;
        body.velocity.y -= radial * ny;
      }
    }

    body.velocity.x *= GRAPPLE.damping;
    body.velocity.y *= GRAPPLE.damping;
  }

  /**
   * Checa a correção com varredura contínua do collider contra os sólidos.
   * Um delta grande de roda não pode atravessar uma viga/parede fina.
   */
  private canReach(targetX: number, targetY: number): boolean {
    const height = this.player.crouching
      ? PLAYER_PHYSICS.crouchHeight
      : PLAYER_PHYSICS.height;

    return pathClearsSolids(
      { x: this.player.x, y: this.player.y },
      { x: targetX, y: targetY },
      this.solids,
      { halfWidth: PLAYER_PHYSICS.width / 2, height },
      STANDING_EPSILON,
    );
  }

  private showFeedback(message: string, time: number): void {
    this.feedbackText.setText(message);
    this.feedbackText.setAlpha(1);
    this.feedbackText.setVisible(true);
    this.feedbackUntil = time + 800;
  }

  private updateFeedback(time: number): void {
    if (this.feedbackUntil <= 0) {
      return;
    }

    const remaining = this.feedbackUntil - time;
    if (remaining <= 0) {
      this.feedbackUntil = 0;
      this.feedbackText.setVisible(false);
      return;
    }

    this.feedbackText.setPosition(this.player.x, this.player.y - 176);
    this.feedbackText.setAlpha(clamp(remaining / 260, 0, 1));
  }

  private drawRope(): void {
    this.ropeGraphics.clear();

    if (
      (this.phase !== 'attached' && this.phase !== 'reeling') ||
      !this.anchor
    ) {
      return;
    }

    const origin = this.player.rig.getHandWorldPoint();
    const distance = Math.hypot(this.anchor.x - this.player.x, this.anchor.y - this.player.y);
    const slack = Math.max(0, this.ropeLength - distance);
    const sag = clamp(7 + slack * 0.14, 6, 30);
    const controlX = (origin.x + this.anchor.x) / 2;
    const controlY = (origin.y + this.anchor.y) / 2 + sag;

    const points: Phaser.Types.Math.Vector2Like[] = [];
    const segments = 18;
    for (let index = 0; index <= segments; index += 1) {
      const t = index / segments;
      const inv = 1 - t;
      points.push({
        x: inv * inv * origin.x + 2 * inv * t * controlX + t * t * this.anchor.x,
        y: inv * inv * origin.y + 2 * inv * t * controlY + t * t * this.anchor.y,
      });
    }

    this.ropeGraphics.lineStyle(4, 0x0b1412, 0.55);
    this.ropeGraphics.strokePoints(points, false);
    this.ropeGraphics.lineStyle(2, GRAPPLE.color, 0.95);
    this.ropeGraphics.strokePoints(points, false);

    this.ropeGraphics.fillStyle(GRAPPLE.color, 1);
    this.ropeGraphics.fillCircle(this.anchor.x, this.anchor.y, 4);
    this.ropeGraphics.lineStyle(1, 0x080a09, 0.9);
    this.ropeGraphics.strokeCircle(this.anchor.x, this.anchor.y, 4);
    this.ropeGraphics.lineStyle(1, GRAPPLE.color, 0.65);
    this.ropeGraphics.lineBetween(
      this.anchor.x - 8,
      this.anchor.y,
      this.anchor.x + 8,
      this.anchor.y,
    );
    this.ropeGraphics.lineBetween(
      this.anchor.x,
      this.anchor.y - 8,
      this.anchor.x,
      this.anchor.y + 8,
    );
  }
}
