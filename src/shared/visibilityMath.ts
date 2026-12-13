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

  // Liang–Barsky com os quatro semi-planos INLINE (zero alocação no hot path
  // de raycast). A semântica é idêntica à versão anterior com array `edges`:
  // contato na borda conta, origem dentro do retângulo conta e p=0 com q<0
  // rejeita o segmento.

  // Esquerda: -dx * t <= from.x - rect.x
  let p = -dx;
  let q = from.x - rect.x;
  if (p === 0) {
    if (q < 0) {
      return false;
    }
  } else {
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

  // Direita: dx * t <= rect.x + rect.width - from.x
  p = dx;
  q = rect.x + rect.width - from.x;
  if (p === 0) {
    if (q < 0) {
      return false;
    }
  } else {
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

  // Topo: -dy * t <= from.y - rect.y
  p = -dy;
  q = from.y - rect.y;
  if (p === 0) {
    if (q < 0) {
      return false;
    }
  } else {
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

  // Base: dy * t <= rect.y + rect.height - from.y
  p = dy;
  q = rect.y + rect.height - from.y;
  if (p === 0) {
    if (q < 0) {
      return false;
    }
    return true;
  }

  const t = q / p;
  if (p < 0) {
    return t <= tMax;
  }
  return t >= tMin;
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

/**
 * Distância do ponto `from` até o primeiro blocker opaco ao longo de `angleDeg`.
 * Slab method (Liang–Barsky) com retorno de `tMin`; retorna `maxPx` se o raio
 * estiver livre. `metal` é ignorado: a laje fina não bloqueia visão/lanterna.
 *
 * Vive em `shared` para o cálculo puro de raios do cone (`computeVisibilityConeRays`)
 * e para o FoW usarem exatamente a mesma matemática, sem depender de Phaser.
 */
export function raycastDistance(
  from: Vec2,
  angleDeg: number,
  maxPx: number,
  blockers: readonly VisionRect[],
): number {
  if (
    !Number.isFinite(from.x) ||
    !Number.isFinite(from.y) ||
    !Number.isFinite(angleDeg) ||
    !Number.isFinite(maxPx) ||
    maxPx <= 0
  ) {
    return 0;
  }

  const radians = (angleDeg * Math.PI) / 180;
  const dirX = Math.cos(radians);
  const dirY = Math.sin(radians);
  let nearest = maxPx;

  for (const blocker of blockers) {
    if (!tileBlocksVision(blocker.tile)) {
      continue;
    }

    let tMin = 0;
    let tMax = nearest;
    const right = blocker.x + blocker.width;
    const bottom = blocker.y + blocker.height;

    if (dirX === 0) {
      if (from.x < blocker.x || from.x > right) {
        continue;
      }
    } else {
      let t1 = (blocker.x - from.x) / dirX;
      let t2 = (right - from.x) / dirX;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        continue;
      }
    }

    if (dirY === 0) {
      if (from.y < blocker.y || from.y > bottom) {
        continue;
      }
    } else {
      let t1 = (blocker.y - from.y) / dirY;
      let t2 = (bottom - from.y) / dirY;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        continue;
      }
    }

    if (tMin >= 0 && tMin <= nearest && tMax >= 0) {
      nearest = Math.max(0, tMin);
    }
  }

  return nearest;
}

/**
 * Percepção próxima: dentro do raio (distância euclidiana) E com linha de
 * visão livre para os blockers. `metal` continua transparente.
 */
export function isPointInNearRadius(
  origin: Vec2,
  target: Vec2,
  radiusPx: number,
  blockers: readonly VisionRect[],
): boolean {
  if (
    !Number.isFinite(origin.x) ||
    !Number.isFinite(origin.y) ||
    !Number.isFinite(target.x) ||
    !Number.isFinite(target.y) ||
    !Number.isFinite(radiusPx) ||
    radiusPx <= 0
  ) {
    return false;
  }

  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  if (dx * dx + dy * dy > radiusPx * radiusPx) {
    return false;
  }

  return !isSegmentOccluded(origin, target, blockers);
}

/** Buffer reaproveitável de raios do cone (evita GC no recompute). */
export interface ConeRayBuffer {
  /** Ângulos absolutos em graus, ordenados pelo offset em relação à mira. */
  readonly angles: number[];
  /** Distância até o primeiro opaco (ou `rangePx`) para cada ângulo. */
  readonly distances: number[];
  /** Quantidade válida em `angles`/`distances` (as arrays podem ser maiores). */
  count: number;
  /** Teto de raios (inclui os raios base). */
  readonly maxRays: number;
}

/** Cria um buffer de raios com teto fixo; arrays crescem só no warm-up. */
export function createConeRayBuffer(maxRays = 96): ConeRayBuffer {
  return {
    angles: [],
    distances: [],
    count: 0,
    maxRays: Math.max(4, Math.floor(maxRays)),
  };
}

/** Épsilon angular (rad) usado para revelar as duas faces de cada vértice. */
export const CONE_VERTEX_EPSILON_RAD = 0.0008;

function isFiniteVec(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function offsetFromAim(angleDeg: number, aimDeg: number): number {
  let delta = (angleDeg - aimDeg) % 360;
  if (delta > 180) {
    delta -= 360;
  }
  if (delta < -180) {
    delta += 360;
  }
  return delta;
}

/**
 * Raios do cone híbrido para a lanterna: `baseRayCount` raios regulares +
 * ângulos dos vértices (±`CONE_VERTEX_EPSILON_RAD`) dos blockers cuja AABB
 * cruza o alcance. Os ângulos saem ordenados pelo offset da mira e as
 * distâncias já vêm do `raycastDistance`.
 *
 * A função é pura e testável em Node; quando recebe `out`, reaproveita as
 * arrays e não aloca no caminho quente. O teto (`maxRays`) preserva os raios
 * base e trunca vértices extras de bloqueadores posteriores.
 */
export function computeVisibilityConeRays(
  origin: Vec2,
  cone: VisionCone,
  blockers: readonly VisionRect[],
  baseRayCount: number,
  out: ConeRayBuffer = createConeRayBuffer(),
): ConeRayBuffer {
  const angles = out.angles;
  angles.length = 0;

  if (
    !isFiniteVec(origin) ||
    !Number.isFinite(cone.angleDeg) ||
    !Number.isFinite(cone.halfAngleDeg) ||
    !Number.isFinite(cone.rangePx) ||
    cone.rangePx <= 0
  ) {
    out.count = 0;
    out.distances.length = 0;
    return out;
  }

  const range = cone.rangePx;
  const half = Math.max(0, Math.min(180, cone.halfAngleDeg));
  const requestedBase = Number.isFinite(baseRayCount)
    ? Math.floor(baseRayCount)
    : 33;
  const baseCount = Math.max(2, Math.min(out.maxRays, requestedBase));

  if (half === 0) {
    angles.push(cone.angleDeg);
  } else {
    const step = (half * 2) / (baseCount - 1);
    for (let index = 0; index < baseCount; index += 1) {
      angles.push(cone.angleDeg - half + index * step);
    }
  }

  const epsilonDeg = (CONE_VERTEX_EPSILON_RAD * 180) / Math.PI;
  const rangeSquared = range * range;

  for (const blocker of blockers) {
    if (!tileBlocksVision(blocker.tile) || angles.length >= out.maxRays) {
      continue;
    }

    const right = blocker.x + blocker.width;
    const bottom = blocker.y + blocker.height;
    const closestX = Math.max(blocker.x, Math.min(origin.x, right));
    const closestY = Math.max(blocker.y, Math.min(origin.y, bottom));
    const nearDx = closestX - origin.x;
    const nearDy = closestY - origin.y;
    if (nearDx * nearDx + nearDy * nearDy > rangeSquared) {
      continue;
    }

    // Quatro cantos; cada um entra com dois raios muito próximos para que o
    // quad de sombra encoste na quina sem vazar luz para trás da parede.
    for (let corner = 0; corner < 4; corner += 1) {
      if (angles.length >= out.maxRays) {
        break;
      }
      const cornerX = corner === 0 || corner === 3 ? blocker.x : right;
      const cornerY = corner < 2 ? blocker.y : bottom;
      const dx = cornerX - origin.x;
      const dy = cornerY - origin.y;
      const distance = Math.hypot(dx, dy);
      if (distance === 0 || distance > range + 0.5) {
        continue;
      }

      const cornerAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const offset = offsetFromAim(cornerAngle, cone.angleDeg);
      if (Math.abs(offset) > half + epsilonDeg * 2) {
        continue;
      }

      angles.push(cornerAngle - epsilonDeg);
      if (angles.length < out.maxRays) {
        angles.push(cornerAngle + epsilonDeg);
      }
    }
  }

  angles.sort(
    (a, b) => offsetFromAim(a, cone.angleDeg) - offsetFromAim(b, cone.angleDeg),
  );

  // Compacta ângulos praticamente idênticos (base × vértice, quinas coladas).
  let write = 0;
  let previousOffset = Number.NaN;
  for (let read = 0; read < angles.length; read += 1) {
    const angle = angles[read];
    if (angle === undefined) {
      continue;
    }
    const offset = offsetFromAim(angle, cone.angleDeg);
    if (write > 0 && Math.abs(offset - previousOffset) < 0.0001) {
      continue;
    }
    angles[write] = angle;
    write += 1;
    previousOffset = offset;
  }
  angles.length = write;

  const distances = out.distances;
  distances.length = write;
  for (let index = 0; index < write; index += 1) {
    const angle = angles[index];
    distances[index] =
      angle === undefined ? range : raycastDistance(origin, angle, range, blockers);
  }

  out.count = write;
  return out;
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
