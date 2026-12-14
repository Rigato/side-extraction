/**
 * Granada da v0.4 (D3) — entidade de estado puro, sem Phaser em runtime.
 *
 * O arremesso usa SOMENTE `GRENADE_THROW` (`speedPxPerSec`, `minAngleDeg`,
 * `maxAngleDeg`, `gravityPxPerSecSq`) e o fusível vem de `GRENADE_FUSE_MS`:
 * nenhum número de arremesso/dano é repetido aqui. A mira é o ponto de mundo
 * do evento `cmd:throwGrenade`; a Onda 3 liga a tecla `G` e consome a unidade
 * do inventário — esta entidade apenas executa a trajetória.
 *
 * O visual é injetado como interface (mesmo padrão de `Projectile`), o que
 * mantém a física testável em Vitest/node e permite fallback geométrico sem
 * criar PNGs.
 */
import type { FactionId, RectLike } from '../../shared/combat';
import { clamp, degToRad } from '../../shared/math';
import type { Vec2 } from '../../shared/state';
import { GRENADE_DEF, GRENADE_THROW } from '../../shared/weapons';

/** Raio do corpo da granada (colisão/visual), em px — não é o raio da explosão. */
export const GRENADE_BODY_RADIUS_PX = 7;

/** Quiciamento e atrito: apenas amortecimento da física, sem balanceamento de dano. */
export const GRENADE_RESTITUTION = 0.42;
export const GRENADE_GROUND_FRITCTION = 0.72;
export const GRENADE_REST_SPEED_PX_PER_SEC = 40;

/** Subpasso máximo de integração (evita tunelizar em vigas finas de 48 px). */
export const GRENADE_MAX_STEP_MS = 8;

/** Interface mínima de visual; um `Phaser.GameObjects.Rectangle` a satisfaz. */
export interface GrenadeVisual {
  setPosition(x: number, y: number): void;
  setRotation(radians: number): void;
  setVisible(visible: boolean): void;
  setActive(active: boolean): void;
  /** Opcional para visuais de cena que precisam liberar o GameObject. */
  destroy?(): void;
}

export interface GrenadeThrowOptions {
  /**origem do arremesso (px de mundo). */
  readonly x: number;
  readonly y: number;
  /** Ponto de mira do evento `cmd:throwGrenade` (px de mundo). */
  readonly aimX: number;
  readonly aimY: number;
  readonly faction?: FactionId;
  readonly ownerId?: string;
  /** Sobrescreve o fusível apenas em testes; default = `GRENADE_FUSE_MS`. */
  readonly fuseMs?: number;
  readonly visual?: GrenadeVisual | null;
}

export interface GrenadeStep {
  readonly from: Vec2;
  readonly to: Vec2;
  /** Houve quiciamento neste passo. */
  readonly bounced: boolean;
  /** Repousando sobre uma superfície (sem velocidade vertical). */
  readonly resting: boolean;
  /** O fusível zerou: o chamador deve detonar. */
  readonly detonated: boolean;
}

export interface GrenadeCollision {
  /** Normal apontando para fora do sólido. */
  readonly normal: Vec2;
  /** Profundidade de penetração a corrigir. */
  readonly depth: number;
}

/**
 * Ângulo de lançamento no formato `aimAngle` (0° = direita, positivo =
 * horário na tela). A convenção de `GRENADE_THROW.minAngleDeg/maxAngleDeg` é
 * de *elevação* acima da horizontal: elevação positiva mira para cima, e o
 * ângulo de tela correspondente é negativo à direita / `180 + elevação` à
 * esquerda. Funciona para os dois lados sem usar aleatoriedade.
 */
export function grenadeLaunchAngleDeg(origin: Vec2, aim: Vec2): number {
  const dx = Number.isFinite(aim.x) && Number.isFinite(origin.x) ? aim.x - origin.x : 0;
  const dy = Number.isFinite(aim.y) && Number.isFinite(origin.y) ? aim.y - origin.y : 0;
  const facing = dx < 0 ? -1 : 1;
  const horizontal = Math.max(1, Math.abs(dx));
  // -dy porque Y cresce para baixo: elevação positiva = mira acima.
  const rawElevation = (Math.atan2(-dy, horizontal) * 180) / Math.PI;
  const elevation = clamp(rawElevation, -GRENADE_THROW.maxAngleDeg, -GRENADE_THROW.minAngleDeg);

  return facing === 1 ? -elevation : 180 + elevation;
}

/**
 * Colisão AABB da granada contra um sólido: resolve pelo eixo de menor
 * sobreposição. Determinístico e sem `Phaser` — o `RectLike` pode ser um
 * `Phaser.Geom.Rectangle` da cena.
 */
export function grenadeCollision(
  center: Vec2,
  radiusPx: number,
  solid: RectLike,
): GrenadeCollision | null {
  const radius = Number.isFinite(radiusPx) ? Math.abs(radiusPx) : 0;
  const left = center.x - radius;
  const right = center.x + radius;
  const top = center.y - radius;
  const bottom = center.y + radius;

  if (
    right <= solid.x ||
    left >= solid.x + solid.width ||
    bottom <= solid.y ||
    top >= solid.y + solid.height
  ) {
    return null;
  }

  const overlapX = Math.min(right, solid.x + solid.width) - Math.max(left, solid.x);
  const overlapY = Math.min(bottom, solid.y + solid.height) - Math.max(top, solid.y);

  if (overlapX < overlapY) {
    return {
      normal: center.x < solid.x + solid.width / 2 ? { x: -1, y: 0 } : { x: 1, y: 0 },
      depth: overlapX,
    };
  }

  return {
    normal: center.y < solid.y + solid.height / 2 ? { x: 0, y: -1 } : { x: 0, y: 1 },
    depth: overlapY,
  };
}

/** Estado mutável de uma granada em voo. */
export class Grenade {
  active = false;
  x = 0;
  y = 0;
  velocityX = 0;
  velocityY = 0;
  angleDeg = 0;
  faction: FactionId = 'player';
  ownerId = '';
  remainingFuseMs = 0;
  resting = false;

  private visual: GrenadeVisual | null = null;

  constructor(readonly id: number = 0) {}

  attachVisual(visual: GrenadeVisual | null): void {
    this.visual = visual;
    this.syncVisual();
  }

  throwGrenade(options: GrenadeThrowOptions): void {
    const origin: Vec2 = {
      x: Number.isFinite(options.x) ? options.x : 0,
      y: Number.isFinite(options.y) ? options.y : 0,
    };
    const aim: Vec2 = {
      x: Number.isFinite(options.aimX) ? options.aimX : origin.x,
      y: Number.isFinite(options.aimY) ? options.aimY : origin.y,
    };

    this.active = true;
    this.x = origin.x;
    this.y = origin.y;
    this.angleDeg = grenadeLaunchAngleDeg(origin, aim);
    const radians = degToRad(this.angleDeg);
    this.velocityX = Math.cos(radians) * GRENADE_THROW.speedPxPerSec;
    this.velocityY = Math.sin(radians) * GRENADE_THROW.speedPxPerSec;
    this.faction = options.faction ?? 'player';
    this.ownerId = options.ownerId ?? '';
    const fuse = options.fuseMs;
    this.remainingFuseMs =
      typeof fuse === 'number' && Number.isFinite(fuse)
        ? Math.max(0, fuse)
        : GRENADE_DEF.fuseMs;
    this.resting = false;

    // `options.visual` é o caminho legado (injeção direta). Quando o sistema
    // já anexou um visual via `createVisual`/sprite, apenas sincronizamos a
    // posição inicial — sobrescrever com `null` faria a granada voar sem arte.
    if (options.visual) {
      this.attachVisual(options.visual);
    } else {
      this.syncVisual();
    }
  }

  /**
   * Integra gravidade, quiciamento e fusível. O passo é dividido em subpassos
   * (`GRENADE_MAX_STEP_MS`) para não atravessar paredes finas; a ordem dos
   * sólidos é respeitada, o que preserva o determinismo por seed.
   */
  advance(dtMs: number, solids: readonly RectLike[]): GrenadeStep {
    const from: Vec2 = { x: this.x, y: this.y };
    const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
    let remaining = dt;
    let bounced = false;

    while (remaining > 0 && this.remainingFuseMs > 0) {
      const step = Math.min(remaining, GRENADE_MAX_STEP_MS);
      remaining -= step;
      this.remainingFuseMs = Math.max(0, this.remainingFuseMs - step);
      let bouncedThisStep = false;

      const seconds = step / 1000;
      this.velocityY += GRENADE_THROW.gravityPxPerSecSq * seconds;
      this.x += this.velocityX * seconds;
      this.y += this.velocityY * seconds;

      // Primeiro contato do subpasso; resolver todos em sequência poderia
      // devolver a granada para dentro da mesma parede em casos de canto.
      for (const solid of solids) {
        const collision = grenadeCollision(
          { x: this.x, y: this.y },
          GRENADE_BODY_RADIUS_PX,
          solid,
        );

        if (!collision) {
          continue;
        }

        this.x += collision.normal.x * collision.depth;
        this.y += collision.normal.y * collision.depth;

        if (collision.normal.x !== 0) {
          this.velocityX = -this.velocityX * GRENADE_RESTITUTION;
          this.velocityY *= GRENADE_GROUND_FRITCTION;
        } else {
          this.velocityY = -this.velocityY * GRENADE_RESTITUTION;
          this.velocityX *= GRENADE_GROUND_FRITCTION;
          this.resting = Math.abs(this.velocityY) < GRENADE_REST_SPEED_PX_PER_SEC;
          if (this.resting) {
            this.velocityY = 0;
          }
        }

        bounced = true;
        bouncedThisStep = true;
        break;
      }

      if (!bouncedThisStep) {
        this.resting = false;
      }
    }

    const detonated = this.remainingFuseMs <= 0;
    if (detonated) {
      this.deactivate();
    } else {
      this.angleDeg =
        (Math.atan2(this.velocityY, this.velocityX) * 180) / Math.PI;
      this.syncVisual();
    }

    return {
      from,
      to: { x: this.x, y: this.y },
      bounced,
      resting: this.resting,
      detonated,
    };
  }

  /** Encerra sem detonar (reset de cena); libera o visual se houver. */
  deactivate(): void {
    this.active = false;
    this.remainingFuseMs = 0;
    this.resting = false;
    this.syncVisual();
  }

  disposeVisual(): void {
    this.visual?.destroy?.();
    this.visual = null;
  }

  syncVisual(): void {
    if (!this.visual) {
      return;
    }

    this.visual.setPosition(this.x, this.y);
    this.visual.setRotation(degToRad(this.angleDeg));
    this.visual.setVisible(this.active);
    this.visual.setActive(this.active);
  }
}
