/**
 * Matemática pura de visão (v0.4, Onda 1) — usada pelo cone da lanterna e pelo
 * Fog of War na Onda 2B. Nenhuma dependência de Phaser/React e nenhuma
 * aleatoriedade: mesmas entradas ⇒ mesmo resultado.
 *
 * Convenção: px, eixo Y crescendo para baixo, ângulos em graus com 0° =
 * direita e positivo = horário na tela (igual a `PlayerState.aimAngle`).
 */
import type { SectorTileKind } from './sector';
import type { Vec2 } from './state';

/** Retângulo de mundo (borda inclusiva nas interseções). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Sólido do setor com o tipo efetivo já resolvido (`solidTileKind`). */
export interface VisionRect extends Rect {
  readonly tile: SectorTileKind;
}

/** Cone de visão: direção, meia-abertura e alcance. */
export interface VisionCone {
  /** Graus; 0 = direita, positivo = horário. */
  readonly angleDeg: number;
  /** Graus; o cone cobre `angleDeg ± halfAngleDeg`. */
  readonly halfAngleDeg: number;
  /** Alcance máximo em px. */
  readonly rangePx: number;
}

/** Defaults de tuning do cone (a Onda 2B pode sobrescrever via `config.ts`). */
export const LANTERN_CONE_HALF_ANGLE_DEG = 32;
export const LANTERN_CONE_RANGE_PX = 640;

/** Plataforma `metal` é uma laje fina: não bloqueia visão nem lanterna. */
export function tileBlocksVision(tile: SectorTileKind): boolean {
  return tile === 'wall' || tile === 'floor' || tile === 'fragile' || tile === 'vault_door';
}

function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Diferença angular normalizada para [-180, 180]. */
export function angleDeltaDeg(a: number, b: number): number {
  let delta = (a - b) % 360;
  if (delta > 180) {
    delta -= 360;
  }
  if (delta < -180) {
    delta += 360;
  }
  return delta;
}

/** `true` quando `target` está dentro do alcance e da abertura do cone. */
export function pointInCone(origin: Vec2, target: Vec2, cone: VisionCone): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const distance = Math.hypot(dx, dy);

  if (distance > cone.rangePx) {
    return false;
  }
  if (distance === 0) {
    return true;
  }

  const targetAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return Math.abs(angleDeltaDeg(targetAngle, cone.angleDeg)) <= cone.halfAngleDeg;
}

/**
 * Teste de oclusão de segmento contra um retângulo (Liang–Barsky).
 *
 * Inclui contato na borda e origem dentro do retângulo. Segmento nulo dentro
 * do retângulo também conta como interseção.
 */
export function segmentIntersectsRect(from: Vec2, to: Vec2, rect: Rect): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let tMin = 0;
  let tMax = 1;

  const edges: readonly (readonly [number, number])[] = [
    [-dx, from.x - rect.x],
    [dx, rect.x + rect.width - from.x],
    [-dy, from.y - rect.y],
    [dy, rect.y + rect.height - from.y],
  ];

  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
      continue;
    }

    const t = q / p;
    if (p < 0) {
      if (t > tMax) {
        return false;
      }
      if (t > tMin) {
        tMin = t;
      }
    } else {
      if (t < tMin) {
        return false;
      }
      if (t < tMax) {
        tMax = t;
      }
    }
  }

  return true;
}

/**
 * `true` quando algum sólido opaco (`floor`/`wall`/`fragile`/`vault_door`)
 * corta o segmento. Plataformas `metal` são ignoradas — a laje é fina e a
 * lanterna as atravessa (D1/D2). Ordens de array são preservadas e a varredura
 * é estável; a função não muta os retângulos recebidos.
 */
export function isSegmentOccluded(
  from: Vec2,
  to: Vec2,
  blockers: readonly VisionRect[],
): boolean {
  for (const blocker of blockers) {
    if (tileBlocksVision(blocker.tile) && segmentIntersectsRect(from, to, blocker)) {
      return true;
    }
  }
  return false;
}

/** Um ponto é visível se está no cone e o segmento até ele não é ocluído. */
export function isPointVisible(
  origin: Vec2,
  target: Vec2,
  cone: VisionCone,
  blockers: readonly VisionRect[],
): boolean {
  if (!pointInCone(origin, target, cone)) {
    return false;
  }
  return !isSegmentOccluded(origin, target, blockers);
}

/** Entidade retangular/circular: basta uma amostra visível (centro ou bordas). */
export interface VisionEntity extends Vec2 {
  readonly radiusPx?: number;
}

/**
 * Visibilidade de entidade (inimigo/container): testa o centro e, quando há
 * `radiusPx`, duas bordas perpendiculares à linha de visão. Isso evita esconder
 * um alvo que está parcialmente iluminado no limite do cone.
 */
export function isEntityVisible(
  origin: Vec2,
  entity: VisionEntity,
  cone: VisionCone,
  blockers: readonly VisionRect[],
): boolean {
  const radius = entity.radiusPx ?? 0;
  if (radius <= 0) {
    return isPointVisible(origin, entity, cone, blockers);
  }

  const dx = entity.x - origin.x;
  const dy = entity.y - origin.y;
  const distance = Math.hypot(dx, dy);
  const samples: readonly Vec2[] =
    distance === 0
      ? [entity]
      : [
          entity,
          {
            x: entity.x + (-dy / distance) * radius,
            y: entity.y + (dx / distance) * radius,
          },
          {
            x: entity.x - (-dy / distance) * radius,
            y: entity.y - (dx / distance) * radius,
          },
        ];

  for (const sample of samples) {
    if (isPointVisible(origin, sample, cone, blockers)) {
      return true;
    }
  }
  return false;
}

/** Cone padrão da lanterna, conveniente para testes e para `config.ts`. */
export function lanternCone(angleDeg: number): VisionCone {
  return {
    angleDeg,
    halfAngleDeg: LANTERN_CONE_HALF_ANGLE_DEG,
    rangePx: LANTERN_CONE_RANGE_PX,
  };
}

/** Converte graus para radianos (exportado para sistemas que precisarem). */
export { degreesToRadians };
