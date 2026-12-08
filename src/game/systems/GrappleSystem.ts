import Phaser from 'phaser';
import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { GrapplePhase } from '../../shared/state';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import {
  GRAPPLE,
  attemptRopeChange,
  constrainRopeVelocity,
  grapplePressAction,
  initialRopeLength,
  isRopeTaut,
  pathClearsSolids,
  raycastInDirection,
  reelRopeLength,
  swingTangent,
  tautTarget,
  wheelRopeLength,
} from './grappleMath';
import type { SweptBox } from './grappleMath';
import { isGrappleAllowed } from './WeightSystem';

export { GRAPPLE, raycastSolids } from './grappleMath';
export type { GrappleRayHit } from './grappleMath';

const STANDING_EPSILON = 0.02;
const MAX_STEP_MS = 50;

/**
 * Grappling hook com corda rígida, balanço tangencial por A/D e recolhimento
 * contínuo enquanto RMB/E fica pressionado. O input continua toggle:
 * pressionar ancora; manter pressionado recolhe; soltar para de recolher e
 * mantém a corda presa; um novo pressionar solta (cooldown). A roda ajusta o
 * comprimento e a âncora vem de um raycast direcional da mão na direção do
 * cursor (não exige cursor sobre o sólido). A corda visual sai do socket
 * `hand` do rig.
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
  private reelHeld = false;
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

  /**
   * `true` enquanto o recolhimento contínuo estiver ativo (corda presa e
   * RMB/E mantido). Exposto para o HUD; o pulso da roda continua na fase.
   */
  isReeling(): boolean {
    return this.isAttached() && this.reelHeld;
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

    if (this.phase === 'cooldown' && time >= this.cooldownUntil) {
      this.phase = 'idle';
    }

    const action = grapplePressAction(this.phase, held, this.wasHeld);
    this.wasHeld = held || eBlocked;

    if (action === 'attach') {
      this.tryAttach(pointer.worldX, pointer.worldY, time);
    } else if (action === 'release') {
      // Segundo clique solta a corda; não reancora no mesmo input.
      this.release(time);
    } else if (action === 'busy') {
      this.showFeedback('RECARREGANDO', time);
    }

    this.reelHeld = false;

    // Toggle: enquanto ancorado, A/D e a roda funcionam mesmo com o botão
    // solto; a corda só sai por novo clique ou pelo pulo ancorado.
    if (this.isAttached()) {
      // Manter RMB/E pressionado recolhe continuamente. Soltar só interrompe
      // o recolhimento: a corda continua presa.
      if (held) {
        this.reelHeld = true;
        this.reelBy(delta, time);
      }

      this.applySwing(delta);
      this.applyConstraint();

      this.phase =
        this.reelHeld || time < this.reelVisualUntil ? 'reeling' : 'attached';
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

    this.reelHeld = false;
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
    this.reelHeld = false;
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

  /** A/D bombeiam o balanço na direção tangente à corda, em qualquer ângulo. */
  private applySwing(delta: number): void {
    const left = this.keyA.isDown;
    const right = this.keyD.isDown;

    if (left === right || !this.anchor) {
      return;
    }

    const axis: -1 | 1 = right ? 1 : -1;
    const body = this.player.arcadeBody;
    const deltaSeconds = Math.min(delta, MAX_STEP_MS) / 1000;
    const tangent = swingTangent(
      this.anchor,
      { x: this.player.x, y: this.player.y },
      axis,
    );
    const impulse = GRAPPLE.swingAcceleration * deltaSeconds;

    body.velocity.x += tangent.x * impulse;
    body.velocity.y += tangent.y * impulse;
    this.player.setFacing(axis);
  }

  /**
   * Recolhimento contínuo de RMB/E: encurta a corda a `reelSpeed` até
   * `minRopeLength`, sem atravessar sólidos.
   */
  private reelBy(delta: number, time: number): void {
    if (!this.anchor) {
      return;
    }

    const deltaSeconds = Math.min(delta, MAX_STEP_MS) / 1000;
    this.applyRopeLength(reelRopeLength(this.ropeLength, deltaSeconds), time);
    this.reelVisualUntil = time + GRAPPLE.reelVisualMs;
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

    const now = this.scene.time.now;
    if (this.applyRopeLength(wheelRopeLength(this.ropeLength, deltaY), now)) {
      this.phase = 'reeling';
      this.reelVisualUntil = now + GRAPPLE.reelVisualMs;
    }
  }

  /**
   * Aplica o novo comprimento somente se o destino do encurtamento estiver
   * livre. Devolve `false` quando um sólido bloqueia o recolhimento.
   */
  private applyRopeLength(requested: number, time: number): boolean {
    if (!this.anchor) {
      return false;
    }

    const change = attemptRopeChange(
      this.anchor,
      { x: this.player.x, y: this.player.y },
      this.ropeLength,
      requested,
      this.solids,
      this.playerBox(),
      STANDING_EPSILON,
    );

    if (change.blocked) {
      this.showFeedback('CORDA BLOQUEADA', time);
      return false;
    }

    this.ropeLength = change.length;
    return true;
  }

  private applyConstraint(): void {
    if (!this.anchor) {
      return;
    }

    const body = this.player.arcadeBody;
    const position = { x: this.player.x, y: this.player.y };
    const distance = Math.hypot(
      this.anchor.x - position.x,
      this.anchor.y - position.y,
    );
    const taut = isRopeTaut(distance, this.ropeLength);

    // Em folga não há restrição: a gravidade e o Arcade cuidam da queda.
    if (distance > this.ropeLength) {
      const target = tautTarget(this.anchor, position, this.ropeLength);

      if (this.canReach(target.x, target.y)) {
        this.player.setPosition(target.x, target.y);
        body.updateFromGameObject();
        // O reposicionamento manual acontece antes do postUpdate do Arcade.
        // Sem sincronizar os snapshots, o postUpdate aplicaria a correção duas
        // vezes no sprite (podendo empurrar o player para dentro de sólidos).
        body.prev.copy(body.position);
        body.prevFrame.copy(body.position);
      }
    }

    const constrained = constrainRopeVelocity(
      body.velocity,
      this.anchor,
      { x: this.player.x, y: this.player.y },
      this.ropeLength,
    );
    body.velocity.x = constrained.x;
    body.velocity.y = constrained.y;

    if (taut) {
      // Após remover a radial só resta a tangencial; o damping suave preserva
      // o balanço e não interfere na queda em folga.
      body.velocity.x *= GRAPPLE.damping;
      body.velocity.y *= GRAPPLE.damping;
    }
  }

  private playerBox(): SweptBox {
    return {
      halfWidth: PLAYER_PHYSICS.width / 2,
      height: this.player.crouching
        ? PLAYER_PHYSICS.crouchHeight
        : PLAYER_PHYSICS.height,
    };
  }

  /**
   * Checa a correção com varredura contínua do collider contra os sólidos.
   * Um delta grande de roda não pode atravessar uma viga/parede fina.
   */
  private canReach(targetX: number, targetY: number): boolean {
    return pathClearsSolids(
      { x: this.player.x, y: this.player.y },
      { x: targetX, y: targetY },
      this.solids,
      this.playerBox(),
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
