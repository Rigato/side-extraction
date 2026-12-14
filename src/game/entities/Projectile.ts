import type { FactionId } from '../../shared/combat';
import type { ExplosionSpec } from '../../shared/explosionMath';
import { degToRad } from '../../shared/math';
import type { Vec2 } from '../../shared/state';

/** Quantidade de projéteis do pool. */
export const PROJECTILE_POOL_SIZE = 64;

/** Interface mínima de visual; um `Phaser.GameObjects.Rectangle` a satisfaz. */
export interface ProjectileVisual {
  setPosition(x: number, y: number): void;
  setRotation(radians: number): void;
  setVisible(visible: boolean): void;
  setActive(active: boolean): void;
}

export interface ProjectileSpawnParams {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly speed: number;
  readonly damage: number;
  readonly faction: FactionId;
  readonly ownerId: string;
  readonly ttlMs: number;
  readonly penetration?: number;
  readonly explosion?: ExplosionSpec;
}

export interface ProjectileAdvance {
  readonly from: Vec2;
  readonly to: Vec2;
  /** Distância percorrida no passo (já limitada ao TTL restante). */
  readonly distance: number;
  /** O TTL chegou a zero neste passo. */
  readonly expired: boolean;
}

/**
 * Estado puro de um projétil.
 *
 * Não importa Phaser em runtime: o visual é injetado como interface, o que
 * permite testar pool e TTL em Vitest (ambiente node) e mantém o sistema
 * livre de detalhes de renderização.
 */
export class Projectile {
  readonly id: number;

  active = false;
  x = 0;
  y = 0;
  angleDeg = 0;
  speed = 0;
  damage = 0;
  penetration = 0;
  explosion: ExplosionSpec | null = null;
  faction: FactionId = 'player';
  ownerId = '';
  remainingTtlMs = 0;

  private visual: ProjectileVisual | null = null;

  constructor(id: number) {
    this.id = id;
  }

  attachVisual(visual: ProjectileVisual | null): void {
    this.visual = visual;
    this.syncVisual();
  }

  activate(params: ProjectileSpawnParams): void {
    this.active = true;
    this.x = Number.isFinite(params.x) ? params.x : 0;
    this.y = Number.isFinite(params.y) ? params.y : 0;
    this.angleDeg = Number.isFinite(params.angleDeg) ? params.angleDeg : 0;
    this.speed = Number.isFinite(params.speed) ? Math.max(0, params.speed) : 0;
    this.damage = Number.isFinite(params.damage) ? Math.max(0, params.damage) : 0;
    this.penetration =
      typeof params.penetration === 'number' && Number.isFinite(params.penetration)
        ? Math.min(1, Math.max(0, params.penetration))
        : 0;
    this.explosion = params.explosion
      ? {
          damage: Math.max(0, params.explosion.damage),
          radiusPx: Math.max(0, params.explosion.radiusPx),
        }
      : null;
    this.faction = params.faction;
    this.ownerId = params.ownerId;
    this.remainingTtlMs = Number.isFinite(params.ttlMs)
      ? Math.max(0, params.ttlMs)
      : 0;

    this.syncVisual();
  }

  deactivate(): void {
    this.active = false;
    this.remainingTtlMs = 0;
    this.penetration = 0;
    this.explosion = null;
    this.syncVisual();
  }

  /**
   * Avança o projétil por `dtMs` (limitado ao TTL restante) e devolve o
   * segmento percorrido. A varredura contínua do sistema usa esse segmento,
   * então mesmo um passo maior que uma viga fina não tuneliza.
   */
  advance(dtMs: number): ProjectileAdvance {
    const from: Vec2 = { x: this.x, y: this.y };
    const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
    const stepMs = Math.min(dt, this.remainingTtlMs);
    const distance = this.speed * (stepMs / 1000);
    const radians = degToRad(this.angleDeg);

    this.x += Math.cos(radians) * distance;
    this.y += Math.sin(radians) * distance;
    this.remainingTtlMs = Math.max(0, this.remainingTtlMs - dt);

    return {
      from,
      to: { x: this.x, y: this.y },
      distance,
      expired: this.remainingTtlMs <= 0,
    };
  }

  get isExpired(): boolean {
    return this.remainingTtlMs <= 0;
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

/**
 * Pool fixo com reciclagem LIFO por cursor circular.
 *
 * `acquire` devolve `null` com o pool cheio; o ProjectileSystem recicla o
 * projétil mais próximo de expirar para nunca perder um spawn.
 */
export class ProjectilePool {
  readonly capacity: number;

  private readonly items: Projectile[];
  private cursor = 0;

  constructor(capacity: number = PROJECTILE_POOL_SIZE) {
    const size = Number.isFinite(capacity)
      ? Math.max(1, Math.floor(capacity))
      : PROJECTILE_POOL_SIZE;

    this.capacity = size;
    this.items = new Array<Projectile>(size);

    for (let index = 0; index < size; index += 1) {
      this.items[index] = new Projectile(index);
    }
  }

  /** Todos os slots, ativos ou não (para injetar os visuais uma vez). */
  get all(): readonly Projectile[] {
    return this.items;
  }

  acquire(): Projectile | null {
    for (let offset = 0; offset < this.capacity; offset += 1) {
      const index = (this.cursor + offset) % this.capacity;
      const projectile = this.items[index];

      if (projectile && !projectile.active) {
        this.cursor = (index + 1) % this.capacity;
        return projectile;
      }
    }

    return null;
  }

  release(projectile: Projectile): void {
    projectile.deactivate();
  }

  releaseAll(): void {
    for (const projectile of this.items) {
      projectile.deactivate();
    }
    this.cursor = 0;
  }

  active(): Projectile[] {
    return this.items.filter((projectile) => projectile.active);
  }

  /** Projétil ativo mais próximo de expirar (para reciclagem de emergência). */
  nextToExpire(): Projectile | null {
    let candidate: Projectile | null = null;

    for (const projectile of this.items) {
      if (!projectile.active) {
        continue;
      }

      if (!candidate || projectile.remainingTtlMs < candidate.remainingTtlMs) {
        candidate = projectile;
      }
    }

    return candidate;
  }
}
