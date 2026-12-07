import Phaser from 'phaser';
import type { Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { GrapplePhase } from '../../shared/state';
import { PLAYER_PHYSICS, type Player } from '../entities/Player';
import { isGrappleAllowed } from './WeightSystem';

export const GRAPPLE = {
  maxRange: 640,
  minRopeLength: 160,
  reelSpeed: 1050,
  cooldownMs: 150,
  damping: 0.995,
  color: 0x4fd1c5,
} as const;

export interface GrappleRayHit {
  x: number;
  y: number;
  /** Distância em px a partir da origem do raio. */
  distance: number;
  /** Parâmetro 0..1 ao longo do segmento. */
  t: number;
}

const RAY_EPSILON = 0.0001;
const STANDING_EPSILON = 0.02;

/** Interseção de um segmento com um AABB. Devolve `t` (0..1) ou `null`. */
function segmentRectangleT(origin: Point, delta: Point, rect: Phaser.Geom.Rectangle): number | null {
  let tMin = 0;
  let tMax = 1;

  const axes = [
    { origin: origin.x, direction: delta.x, min: rect.left, max: rect.right },
    { origin: origin.y, direction: delta.y, min: rect.top, max: rect.bottom },
  ];

  for (const axis of axes) {
    if (Math.abs(axis.direction) < 1e-9) {
      if (axis.origin < axis.min || axis.origin > axis.max) {
        return null;
      }
      continue;
    }

    let t1 = (axis.min - axis.origin) / axis.direction;
    let t2 = (axis.max - axis.origin) / axis.direction;

    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }

    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);

    if (tMin > tMax) {
      return null;
    }
  }

  // Origem dentro de um sólido não é uma âncora válida.
  return tMin > RAY_EPSILON ? tMin : null;
}

/**
 * Raycast do grappling contra os retângulos sólidos da sala.
 * Devolve a interseção mais próxima ou `null` se nenhum sólido for atingido.
 */
export function raycastSolids(
  origin: Point,
  target: Point,
  solids: readonly Phaser.Geom.Rectangle[],
): GrappleRayHit | null {
  const delta = { x: target.x - origin.x, y: target.y - origin.y };
  let best: GrappleRayHit | null = null;

  for (const solid of solids) {
    const t = segmentRectangleT(origin, delta, solid);
    if (t === null) {
      continue;
    }

    if (best === null || t < best.t) {
      best = {
        x: origin.x + delta.x * t,
        y: origin.y + delta.y * t,
        distance: Math.hypot(delta.x * t, delta.y * t),
        t,
      };
    }
  }

  return best;
}

/**
 * Grappling hook com corda rígida, projeção de velocidade tangencial, recolhimento
 * e cooldown. A corda visual sai do socket `hand` do rig.
 */
export class GrappleSystem {
  phase: GrapplePhase = 'idle';

  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly solids: readonly Phaser.Geom.Rectangle[];
  private readonly keyE: Phaser.Input.Keyboard.Key;
  private readonly ropeGraphics: Phaser.GameObjects.Graphics;
  private readonly feedbackText: Phaser.GameObjects.Text;

  private anchor: Point | null = null;
  private ropeLength = 0;
  private cooldownUntil = 0;
  private weightRatio = 0.5;
  private wasHeld = false;
  private feedbackUntil = 0;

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

  isAttached(): boolean {
    return this.phase === 'attached' || this.phase === 'reeling';
  }

  update(time: number, delta: number): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    const held = pointer.rightButtonDown() || this.keyE.isDown;
    const pressed = held && !this.wasHeld;
    this.wasHeld = held;

    if (this.phase === 'cooldown' && time >= this.cooldownUntil) {
      this.phase = 'idle';
    }

    if (pressed) {
      if (this.phase === 'idle') {
        this.tryAttach(pointer.worldX, pointer.worldY, time);
      } else if (this.phase === 'cooldown') {
        this.showFeedback('RECARREGANDO', time);
      }
    }

    if (this.phase === 'attached' || this.phase === 'reeling') {
      if (!held) {
        this.release(time);
      } else {
        this.phase = 'reeling';
        this.ropeLength = Math.max(
          GRAPPLE.minRopeLength,
          this.ropeLength - GRAPPLE.reelSpeed * (Math.min(delta, 50) / 1000),
        );
        this.applyConstraint();
      }
    }

    if (this.phase === 'cooldown' && time >= this.cooldownUntil) {
      this.phase = 'idle';
    }

    this.updateFeedback(time);
  }

  /** Desenha a corda; chamado depois que o rig sincronizou com a física. */
  render(): void {
    this.drawRope();
  }

  /** Solta a corda; usado pelo pulo e pelo reset. */
  release(time = this.scene.time.now): void {
    if (this.phase === 'idle' || this.phase === 'cooldown') {
      this.anchor = null;
      this.ropeLength = 0;
      this.phase = 'idle';
      return;
    }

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
    this.feedbackText.setVisible(false);
    this.ropeGraphics.clear();
  }

  destroy(): void {
    this.ropeGraphics.destroy();
    this.feedbackText.destroy();
  }

  private tryAttach(targetX: number, targetY: number, time: number): void {
    if (!isGrappleAllowed(this.weightRatio)) {
      this.showFeedback('PESO CRÍTICO', time);
      return;
    }

    const origin = this.player.rig.getHandWorldPoint();
    const distance = Math.hypot(targetX - origin.x, targetY - origin.y);

    if (distance > GRAPPLE.maxRange) {
      this.showFeedback('FORA DE ALCANCE', time);
      return;
    }

    const hit = raycastSolids(origin, { x: targetX, y: targetY }, this.solids);
    if (!hit) {
      this.showFeedback('SEM ÂNCORA', time);
      return;
    }

    const feetDistance = Math.hypot(hit.x - this.player.x, hit.y - this.player.y);
    this.anchor = { x: hit.x, y: hit.y };
    this.ropeLength = clamp(
      feetDistance,
      GRAPPLE.minRopeLength,
      GRAPPLE.maxRange,
    );
    this.phase = 'attached';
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

  private overlapsSolid(feetX: number, feetY: number): boolean {
    const height = this.player.crouching
      ? PLAYER_PHYSICS.crouchHeight
      : PLAYER_PHYSICS.height;
    const box = new Phaser.Geom.Rectangle(
      feetX - PLAYER_PHYSICS.width / 2 + STANDING_EPSILON,
      feetY - height + STANDING_EPSILON,
      PLAYER_PHYSICS.width - STANDING_EPSILON * 2,
      height - STANDING_EPSILON * 2,
    );

    for (const solid of this.solids) {
      if (Phaser.Geom.Intersects.RectangleToRectangle(box, solid)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Checa a correção em passos intermediários para não atravessar paredes
   * finas em um único frame (a correção rígida pode ser grande no recolhimento).
   */
  private canReach(targetX: number, targetY: number): boolean {
    const steps = 4;
    const startX = this.player.x;
    const startY = this.player.y;

    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const x = startX + (targetX - startX) * t;
      const y = startY + (targetY - startY) * t;
      if (this.overlapsSolid(x, y)) {
        return false;
      }
    }

    return true;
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
