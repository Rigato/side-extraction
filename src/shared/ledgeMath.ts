/**
 * Geometria pura do LEDGE CLIMB (GDD §4.1 — "W/Espaço: pular/escalar bordas
 * baixas"). Nenhuma função aqui conhece Phaser: recebe AABBs dos sólidos e a
 * caixa do operador, e devolve a quina e o alvo de mantle. O sistema de
 * locomoção apenas consome o resultado e interpola os pés.
 *
 * Convenção: eixo Y crescendo para baixo; os pés do operador são o centro da
 * base do collider e o corpo se estende até `feet.y - height`.
 */

/** AABB de um sólido (compatível com `Phaser.Geom.Rectangle`). */
export interface LedgeSolid {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Corpo do operador em torno dos pés. */
export interface LedgeBody {
  /** Metade da largura do collider (px). */
  readonly halfWidth: number;
  /** Altura do collider (em pé ou agachado, px). */
  readonly height: number;
}

/** Parâmetros de tolerância; sobrescrevíveis em testes/calibração. */
export interface LedgeTuning {
  /** Distância horizontal máxima entre os pés e a quina (px). */
  readonly reachPx: number;
  /** Altura máxima da borda acima dos pés (px). */
  readonly maxClimbPx: number;
  /** Quanta margem abaixo dos pés ainda conta como borde (px). */
  readonly belowTolerancePx: number;
  /** Recuo do alvo para dentro do topo do bloco (px). */
  readonly landingMarginPx: number;
  /** Folga para não tratar contato exato como sobreposição (px). */
  readonly epsilon: number;
}

/** Valores padrão calibrados para o tile de 48 px e o operador 24×50. */
export const LEDGE: Readonly<LedgeTuning> = {
  reachPx: 34,
  maxClimbPx: 52,
  belowTolerancePx: 8,
  landingMarginPx: 3,
  epsilon: 0.02,
} as const;

export interface LedgeQuery extends Partial<LedgeTuning> {
  /** Pés do operador (centro da base do collider). */
  readonly feet: { readonly x: number; readonly y: number };
  /** Direção do movimento: -1 esquerda, +1 direita, 0 nenhum. */
  readonly direction: -1 | 0 | 1;
  readonly solids: readonly LedgeSolid[];
  readonly body: LedgeBody;
}

/** Quina detectada e alvo já assentado sobre o topo do bloco. */
export interface LedgeMantle {
  readonly solid: LedgeSolid;
  /** Ponto world da quina (face frontal no topo do bloco). */
  readonly corner: { readonly x: number; readonly y: number };
  /** Pés finais, com o corpo inteiro apoiado no topo. */
  readonly targetFeet: { readonly x: number; readonly y: number };
  /** Quantos px a borda estava acima dos pés (pode ser negativo). */
  readonly climbHeight: number;
}

/** Interseção AABB estrita (com folga), usada na checagem de teto. */
function overlaps(
  box: LedgeSolid,
  solid: LedgeSolid,
  epsilon: number,
): boolean {
  return (
    box.left < solid.right - epsilon &&
    box.right > solid.left + epsilon &&
    box.top < solid.bottom - epsilon &&
    box.bottom > solid.top + epsilon
  );
}

function lerp(from: number, to: number, factor: number): number {
  return from + (to - from) * factor;
}

/**
 * Encontra a quina superior de um bloco sólido à frente do operador.
 *
 * Condições (todas necessárias):
 * 1. direção é ±1 e a face frontal do bloco está à frente dos pés, dentro de
 *    `reachPx` (pequena sobreposição é tolerada para não travar em quinas);
 * 2. o topo do bloco está entre `feet.y - maxClimbPx` e
 *    `feet.y + belowTolerancePx` — ou seja, é uma borda baixa escalável;
 * 3. o collider em pé cabe acima da borda: nenhum sólido intercepta a caixa
 *    de assentamento (checagem de teto);
 * 4. entre candidatos, vence o mais próximo (menor `gap`), desempatando pela
 *    menor subida.
 *
 * A função é pura: não muta `solids`, `feet` nem `body`.
 */
export function findLedgeMantle(query: LedgeQuery): LedgeMantle | null {
  const direction = query.direction;
  if (
    (direction !== 1 && direction !== -1) ||
    !Number.isFinite(query.feet.x) ||
    !Number.isFinite(query.feet.y)
  ) {
    return null;
  }

  const halfWidth = Math.max(0, query.body.halfWidth);
  const height = Math.max(0, query.body.height);
  const reach = Math.max(0, query.reachPx ?? LEDGE.reachPx);
  const maxClimb = Math.max(0, query.maxClimbPx ?? LEDGE.maxClimbPx);
  const below = Math.max(0, query.belowTolerancePx ?? LEDGE.belowTolerancePx);
  const margin = Math.max(0, query.landingMarginPx ?? LEDGE.landingMarginPx);
  const epsilon = Math.max(0, query.epsilon ?? LEDGE.epsilon);

  let best: LedgeMantle | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const solid of query.solids) {
    // Facefrontal do bloco no sentido do movimento.
    const face = direction > 0 ? solid.left : solid.right;
    // Positivo quando o bloco está à frente dos pés; negativo quando atrás.
    const gap = (face - query.feet.x) * direction;
    if (gap < -epsilon || gap > reach) {
      continue;
    }

    // Positivo quando a borda está acima dos pés.
    const climbHeight = query.feet.y - solid.top;
    if (climbHeight < -below || climbHeight > maxClimb) {
      continue;
    }

    // Assenta o centro do collider a uma meia-largura + margem dentro do topo.
    const targetX =
      direction > 0
        ? solid.left + halfWidth + margin
        : solid.right - halfWidth - margin;
    const targetFeet = { x: targetX, y: solid.top };

    // Checagem de teto: a caixa em pé sobre a borda precisa estar livre. O
    // fundo fica epsilon acima do topo, então o próprio bloco não conta. O topo
    // é inchado pelo "salto" da curva `mantleFeetAt`, para a subida nunca
    // atravessar um teto que só caberia no assentamento final.
    const clearance = Math.max(4, height * 0.25);
    const box: LedgeSolid = {
      left: targetX - halfWidth + epsilon,
      right: targetX + halfWidth - epsilon,
      top: solid.top - height - clearance + epsilon,
      bottom: solid.top - epsilon,
    };
    if (box.right <= box.left || box.bottom <= box.top) {
      continue;
    }

    let blocked = false;
    for (const other of query.solids) {
      if (overlaps(box, other, epsilon)) {
        blocked = true;
        break;
      }
    }
    if (blocked) {
      continue;
    }

    const score = gap + climbHeight * 0.01;
    if (score < bestScore) {
      bestScore = score;
      best = {
        solid,
        corner: { x: face, y: solid.top },
        targetFeet,
        climbHeight,
      };
    }
  }

  return best;
}

export interface MantlePathInput {
  readonly startFeet: { readonly x: number; readonly y: number };
  readonly mantle: LedgeMantle;
  readonly body: LedgeBody;
  /** Progresso 0..1 da subida. */
  readonly progress: number;
}

/**
 * Posição dos pés ao longo da subida (curva pura e determinística).
 *
 * `smoothstep` suaviza entrada/saída e um "salto" senoidal garante que a sola
 * passe acima da quina antes de avançar sobre o bloco — sem atravessar teto e
 * sem prender na borda. Em `progress = 0` devolve os pés de origem; em `1`,
 * exatamente `targetFeet`.
 */
export function mantleFeetAt(input: MantlePathInput): {
  x: number;
  y: number;
} {
  const progress = clamp01(input.progress);
  const eased = progress * progress * (3 - 2 * progress);
  const top = input.mantle.targetFeet.y;
  const clearance = Math.max(4, input.body.height * 0.25);
  const lift = clearance * Math.sin(Math.PI * progress);

  return {
    x: lerp(input.startFeet.x, input.mantle.targetFeet.x, eased),
    y: lerp(input.startFeet.y, top, eased) - lift,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
