import type Phaser from 'phaser';
import { canDamage, type FactionId, type RectLike } from '../../shared/combat';
import { gameBus } from '../../shared/gameBus';
import type { ExplosionSpec } from '../../shared/explosionMath';
import type {
  ProjectileSpawnOptions,
  ProjectileSpawner,
} from '../../shared/ports';
import type { Vec2 } from '../../shared/state';
import type { SweepTarget } from '../../shared/weapons';
import { sweepProjectile } from '../../shared/weaponMath';
import {
  PROJECTILE_POOL_SIZE,
  ProjectilePool,
  type Projectile,
} from '../entities/Projectile';

/** Alvo de projétil: retângulo de varredura + facção para friendly fire. */
export interface ProjectileTarget extends SweepTarget {
  readonly faction: FactionId;
  /**
   * WP0.3: alvo de cenário (barril explosivo) — a bala de QUALQUER facção
   * acerta, ignorando a matriz de relações (mas nunca aliados vivos).
   */
  readonly neutral?: boolean;
}

/** Adapta um corpo/retângulo (Phaser Body, Enemy, Player) para alvo de sweep. */
export function makeProjectileTarget(
  id: string,
  faction: FactionId,
  rect: RectLike,
  neutral = false,
): ProjectileTarget {
  return {
    id,
    faction,
    ...(neutral ? { neutral: true } : {}),
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Elegibilidade de alvo para a varredura: alvos neutros (barril de cenário)
 * são atingidos por qualquer facção; o restante respeita `canDamage`.
 */
export function canProjectileHit(
  faction: FactionId,
  target: ProjectileTarget,
): boolean {
  return target.neutral === true || canDamage(faction, target.faction);
}

/** Hit resolvido por um projétil, com contexto para o CombatSystem (WP7). */
export interface ProjectileHit {
  readonly targetId: string;
  readonly damage: number;
  readonly x: number;
  readonly y: number;
  readonly faction: FactionId;
  readonly ownerId: string;
  /** Penetração do projétil (0..1); usada por projéteis de sniper. */
  readonly penetration?: number;
}

/** Callbacks de mundo; a cena/CombatSystem fornece os dados correntes. */
export interface ProjectileSystemOptions {
  readonly getSolids: () => readonly RectLike[];
  readonly getTargets: () => readonly ProjectileTarget[];
  /**
   * Quando presente, o consumidor resolve o dano (tipicamente
   * `CombatSystem.applyDamageById`) e é o dono do `combat:hit` canônico.
   * Sem o callback, o ProjectileSystem publica `combat:hit` diretamente.
   */
  readonly onTargetHit?: (hit: ProjectileHit) => void;
  /**
   * Detonação de projétil explosivo (lança-granadas 40mm) ao impactar sólido,
   * alvo ou expirar o TTL. A cena injeta `ExplosionSystem.detonatePoint`, de
   * modo que dano radial, frágeis, ruído e clarão usam o pipeline existente.
   */
  readonly onExplosion?: (
    center: Vec2,
    spec: ExplosionSpec,
    faction: FactionId,
  ) => void;
}

const PROJECTILE_WIDTH = 7;
const PROJECTILE_HEIGHT = 2;
const PROJECTILE_DEPTH = 12;

const FACTION_COLORS: Readonly<Record<FactionId, number>> = {
  player: 0xffd27a,
  scavenger: 0xff8a5c,
  corporate: 0x6ec8ff,
  // WP2.2: projétil/ataque mutante em verde tóxico (hostil a todas as facções).
  mutant: 0x8fe36b,
};

/**
 * Pool de projéteis com varredura contínua.
 *
 * Cada passo usa `sweepProjectile` (WP2) entre a posição anterior e a nova, com
 * os sólidos e alvos devolvidos pelos callbacks. Um projétil atinge no máximo
 * um alvo: em hit de alvo entrega o `ProjectileHit` ao callback (quando
 * fornecido) ou publica `combat:hit`; em sólido, apenas despawna. Visual é
 * procedural (retângulo) até existir arte.
 */
export class ProjectileSystem implements ProjectileSpawner {
  private readonly options: ProjectileSystemOptions;
  private readonly pool = new ProjectilePool(PROJECTILE_POOL_SIZE);
  private readonly visuals = new Map<
    Projectile,
    Phaser.GameObjects.Rectangle
  >();
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: ProjectileSystemOptions) {
    this.options = options;

    for (const projectile of this.pool.all) {
      const visual = scene.add
        .rectangle(0, 0, PROJECTILE_WIDTH, PROJECTILE_HEIGHT, 0xffd27a)
        .setOrigin(0.5, 0.5)
        .setDepth(PROJECTILE_DEPTH)
        .setActive(false)
        .setVisible(false);

      projectile.attachVisual(visual);
      this.visuals.set(projectile, visual);
    }
  }

  /** Implementação de `ProjectileSpawner` (WeaponSystem e EnemyAiSystem). */
  spawn(options: ProjectileSpawnOptions): void {
    if (this.destroyed) {
      return;
    }

    let projectile = this.pool.acquire();

    // Pool cheio: recicla o projétil mais próximo de expirar em vez de
    // silenciosamente descartar o disparo.
    if (!projectile) {
      projectile = this.pool.nextToExpire();
      if (!projectile) {
        return;
      }
      this.pool.release(projectile);
    }

    projectile.activate(options);

    const visual = this.visuals.get(projectile);
    if (visual) {
      visual.setFillStyle(FACTION_COLORS[options.faction]);
      visual.setScale(1, 1);
    }

    projectile.syncVisual();
  }

  /** Avança todos os projéteis ativos com varredura contínua e TTL. */
  update(delta: number): void {
    if (this.destroyed) {
      return;
    }

    const dt = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    const active = this.pool.active();

    if (active.length === 0) {
      return;
    }

    const solids = this.options.getSolids();
    const rawTargets = this.options.getTargets();
    const targetsByFaction = new Map<FactionId, readonly ProjectileTarget[]>();

    const targetsFor = (faction: FactionId): readonly ProjectileTarget[] => {
      const cached = targetsByFaction.get(faction);
      if (cached) {
        return cached;
      }

      const filtered = rawTargets.filter((target) =>
        canProjectileHit(faction, target),
      );
      targetsByFaction.set(faction, filtered);
      return filtered;
    };

    for (const projectile of active) {
      const step = projectile.advance(dt);
      const result = sweepProjectile(
        step.from,
        step.to,
        solids,
        targetsFor(projectile.faction),
      );

      if (result.hit === 'target' && result.targetId !== null) {
        if (this.tryDetonate(projectile, result.x, result.y)) {
          this.pool.release(projectile);
          continue;
        }

        // Impacto de projétil: carne em atores, metal em cenário (barril).
        const target = rawTargets.find((entry) => entry.id === result.targetId);
        gameBus.emit('audio:sfx', {
          key: target?.neutral === true ? 'impact_metal' : 'impact_flesh',
          volume: target?.neutral === true ? 0.5 : 0.6,
          x: result.x,
          y: result.y,
        });

        const hit: ProjectileHit = {
          targetId: result.targetId,
          damage: projectile.damage,
          x: result.x,
          y: result.y,
          faction: projectile.faction,
          ownerId: projectile.ownerId,
          ...(projectile.penetration > 0
            ? { penetration: projectile.penetration }
            : {}),
        };

        if (this.options.onTargetHit) {
          this.options.onTargetHit(hit);
        } else {
          gameBus.emit('combat:hit', {
            targetId: hit.targetId,
            damage: hit.damage,
            x: hit.x,
            y: hit.y,
          });
        }

        this.pool.release(projectile);
        continue;
      }

      if (result.hit === 'solid') {
        if (this.tryDetonate(projectile, result.x, result.y)) {
          this.pool.release(projectile);
          continue;
        }
        gameBus.emit('audio:sfx', {
          key: 'impact_metal',
          volume: 0.42,
          x: result.x,
          y: result.y,
        });
        this.pool.release(projectile);
        continue;
      }

      projectile.syncVisual();

      if (step.expired) {
        this.tryDetonate(projectile, projectile.x, projectile.y);
        this.pool.release(projectile);
      }
    }
  }

  /** Explode o projétil no ponto dado, se ele carrega spec e há pipeline. */
  private tryDetonate(
    projectile: Projectile,
    x: number,
    y: number,
  ): boolean {
    const spec = projectile.explosion;
    const onExplosion = this.options.onExplosion;
    if (!spec || !onExplosion) {
      return false;
    }
    onExplosion({ x, y }, spec, projectile.faction);
    return true;
  }

  getActiveCount(): number {
    return this.pool.active().length;
  }

  /** Desativa todos (reset de sala), sem destruir os visuais do pool. */
  reset(): void {
    this.pool.releaseAll();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.pool.releaseAll();

    for (const visual of this.visuals.values()) {
      visual.destroy();
    }
    this.visuals.clear();
  }
}
