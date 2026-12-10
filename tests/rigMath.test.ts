import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import type { AssetEntry, Point } from '../src/shared/assets';
import {
  RIG_PROPORTIONS,
  clampTorsoLean,
  headAimInfluence,
  isAimFlipped,
  resolveArmPose,
  rotatePoint,
  solveElbowDown,
  torsoLeanDegrees,
  weaponHandTarget,
  worldAimToLocal,
} from '../src/game/entities/rig/rigMath';

const catalogJson: unknown = JSON.parse(
  readFileSync(
    new URL('../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
);
const catalog = validateCatalog(catalogJson);

function requireEntry(key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`Entrada "${key}" ausente no catálogo de teste.`);
  }
  return entry;
}

function requireSocket(entry: AssetEntry, name: string): Point {
  const socket = entry.sockets[name];
  if (!socket) {
    throw new Error(`Socket "${name}" ausente em "${entry.key}".`);
  }
  return socket;
}

function boneLengthY(entry: AssetEntry, from: string, to: string): number {
  return requireSocket(entry, to).y - requireSocket(entry, from).y;
}

function boneLengthX(entry: AssetEntry, from: string, to: string): number {
  return requireSocket(entry, to).x - requireSocket(entry, from).x;
}

/** Socket no espaço do pivot, exatamente como `PlayerRig.socketRelative`. */
function socketRelative(entry: AssetEntry, name: string): Point {
  const socket = requireSocket(entry, name);
  return { x: socket.x - entry.pivot.x, y: socket.y - entry.pivot.y };
}

describe('worldAimToLocal', () => {
  it('normaliza o ângulo para o intervalo (-180, 180]', () => {
    expect(worldAimToLocal(0, 1)).toBe(0);
    expect(worldAimToLocal(180, 1)).toBe(180);
    expect(worldAimToLocal(-180, 1)).toBe(180);
    expect(worldAimToLocal(190, 1)).toBe(-170);
    expect(worldAimToLocal(540, 1)).toBe(180);
    expect(worldAimToLocal(-190, 1)).toBe(170);
    expect(worldAimToLocal(360, 1)).toBe(0);
  });

  it('espelha corretamente com facing -1', () => {
    expect(worldAimToLocal(0, -1)).toBe(180);
    expect(worldAimToLocal(180, -1)).toBe(0);
    expect(worldAimToLocal(90, -1)).toBe(90);
    expect(worldAimToLocal(-90, -1)).toBe(-90);
    expect(worldAimToLocal(170, -1)).toBe(10);
    expect(worldAimToLocal(-170, -1)).toBe(-10);
    expect(worldAimToLocal(45, -1)).toBe(135);
    expect(worldAimToLocal(-45, -1)).toBe(-135);
  });

  it('produz o mesmo ângulo local para a mesma direção visual nos dois facings', () => {
    // Mirar para baixo e para cima é vertical: o espelhamento não muda o sinal.
    expect(worldAimToLocal(90, 1)).toBe(worldAimToLocal(90, -1));
    expect(worldAimToLocal(-90, 1)).toBe(worldAimToLocal(-90, -1));
  });
});

describe('isAimFlipped', () => {
  it('não flipa em ±90° e flipa acima disso', () => {
    expect(isAimFlipped(0)).toBe(false);
    expect(isAimFlipped(90)).toBe(false);
    expect(isAimFlipped(-90)).toBe(false);
    expect(isAimFlipped(90.01)).toBe(true);
    expect(isAimFlipped(-90.01)).toBe(true);
    expect(isAimFlipped(180)).toBe(true);
    expect(isAimFlipped(-180)).toBe(true);
  });
});

describe('resolveArmPose', () => {
  it('mantém a rotação local sem flip no semicírculo da frente', () => {
    expect(resolveArmPose(0)).toEqual({ flipped: false, rotationDegrees: 0 });
    expect(resolveArmPose(45)).toEqual({ flipped: false, rotationDegrees: 45 });
    expect(resolveArmPose(-90)).toEqual({ flipped: false, rotationDegrees: -90 });
    expect(resolveArmPose(90)).toEqual({ flipped: false, rotationDegrees: 90 });
  });

  it('flipa e subtrai 180° com o sinal do ângulo quando aponta para trás', () => {
    expect(resolveArmPose(100)).toEqual({ flipped: true, rotationDegrees: -80 });
    expect(resolveArmPose(-100)).toEqual({ flipped: true, rotationDegrees: 80 });
    expect(resolveArmPose(180)).toEqual({ flipped: true, rotationDegrees: 0 });
    expect(resolveArmPose(135)).toEqual({ flipped: true, rotationDegrees: -45 });
  });

  it('normaliza antes de resolver (mesma pose para ângulos equivalentes)', () => {
    expect(resolveArmPose(460)).toEqual(resolveArmPose(100));
    expect(resolveArmPose(-260)).toEqual(resolveArmPose(100));
  });
});

describe('clampTorsoLean', () => {
  it('limita a inclinação base a ±6°', () => {
    expect(clampTorsoLean(9)).toBe(6);
    expect(clampTorsoLean(-9)).toBe(-6);
    expect(clampTorsoLean(2.5)).toBe(2.5);
    expect(clampTorsoLean(0)).toBe(0);
  });
});

describe('torsoLeanDegrees', () => {
  it('inclina no sentido da corrida e soma a inclinação do peso', () => {
    expect(torsoLeanDegrees(360, 1, 0)).toBe(6);
    expect(torsoLeanDegrees(360, -1, 0)).toBe(-6);
    expect(torsoLeanDegrees(-360, -1, 0)).toBe(6);
    expect(torsoLeanDegrees(0, 1, 4)).toBe(4);
    expect(torsoLeanDegrees(360, 1, 4)).toBe(10);
  });
});

describe('headAimInfluence', () => {
  it('limita a influência da mira na cabeça a ±6°', () => {
    expect(headAimInfluence(0)).toBe(0);
    expect(headAimInfluence(20)).toBe(1);
    expect(headAimInfluence(180)).toBe(6);
    expect(headAimInfluence(-180)).toBe(-6);
  });
});

describe('proporções do rig (catálogo)', () => {
  const head = requireEntry('char_operator_head');
  const torso = requireEntry('char_operator_torso');
  const backpack = requireEntry('char_operator_backpack');
  const armUpper = requireEntry('char_operator_arm_upper');
  const armLower = requireEntry('char_operator_arm_lower');
  const legUpper = requireEntry('char_operator_leg_upper');
  const legLower = requireEntry('char_operator_leg_lower');

  const headBone = requireSocket(head, 'neck').y;
  const torsoBone = boneLengthY(torso, 'neck', 'hip');
  const legUpperBone = boneLengthY(legUpper, 'hip', 'knee');
  const legLowerBone = boneLengthY(legLower, 'knee', 'foot');

  it('soma a altura de referência em ~3 cabeças (tolerância GDD 74–84 px)', () => {
    const total = headBone + torsoBone + legUpperBone + legLowerBone;

    // GDD §5 flexibilizado (2026-12-10, autorizado pelo usuário): pixels por
    // peça são referência, não restrição; sobreposições de junta consumem
    // alguns px do total montado. Rígido: pés em y=0, ~3 cabeças, collider.
    expect(head.width).toBe(26);
    expect(head.height).toBeGreaterThanOrEqual(24);
    expect(head.height).toBeLessThanOrEqual(30);
    expect(torsoBone).toBe(28);
    expect(legUpperBone).toBe(13);
    expect(legLowerBone).toBe(13);
    expect(total).toBeGreaterThanOrEqual(74);
    expect(total).toBeLessThanOrEqual(84);
    expect(catalog.grid.characterHeight).toBe(80);
    expect(total / head.height).toBeGreaterThan(2.7);
    expect(total / head.height).toBeLessThan(3.3);
  });

  it('fecha a corrente do quadril aos pés e do pescoço ao topo', () => {
    const footY = RIG_PROPORTIONS.hipY + legUpperBone + legLowerBone;
    const neckY = RIG_PROPORTIONS.hipY - torsoBone;
    const headTopY = neckY - headBone;

    expect(RIG_PROPORTIONS.hipY).toBe(-26);
    expect(RIG_PROPORTIONS.legStanceX).toBe(4);
    // Pés na linha de base: rígido (GDD §5).
    expect(footY).toBe(0);
    // Topo da cabeça: tolerância GDD 74–84 px montado (referência 80; o
    // pescoço da arte pode mergulhar alguns px na gola do tronco).
    expect(headTopY).toBeLessThanOrEqual(-74);
    expect(headTopY).toBeGreaterThanOrEqual(-84);

    // Cadeia modular com as âncoras reais da arte: cada pivot filho cai no
    // socket do pai, e o deslocamento lateral das pernas se cancela no pé.
    expect(socketRelative(torso, 'hip')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(torso, 'neck')).toEqual({ x: -0.5, y: -28 });
    expect(socketRelative(head, 'neck')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(legUpper, 'hip')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(legUpper, 'knee')).toEqual({ x: -0.5, y: 13 });
    expect(socketRelative(legLower, 'knee')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(legLower, 'foot')).toEqual({ x: 0.5, y: 13 });

    const footOffsetX =
      socketRelative(legUpper, 'hip').x +
      socketRelative(legUpper, 'knee').x +
      socketRelative(legLower, 'foot').x;
    expect(footOffsetX).toBe(0);
    expect(RIG_PROPORTIONS.legStanceX + footOffsetX).toBe(4);
  });

  it('mantém braços e mochila compactos', () => {
    expect(armUpper.width).toBe(12);
    expect(armUpper.height).toBe(8);
    expect(armLower.width).toBe(10);
    expect(armLower.height).toBe(8);
    // A arte real encurta os ossos em 1 px: 12→11 e 10→9.
    expect(boneLengthX(armUpper, 'shoulder', 'elbow')).toBe(11);
    expect(boneLengthX(armLower, 'elbow', 'hand')).toBe(9);
    expect(socketRelative(armUpper, 'shoulder')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(armUpper, 'elbow')).toEqual({ x: 11, y: 0 });
    expect(socketRelative(armLower, 'elbow')).toEqual({ x: 0, y: 0 });
    expect(socketRelative(armLower, 'hand')).toEqual({ x: 9, y: 0 });
    expect(backpack.width).toBe(20);
    expect(backpack.height).toBe(24);
    // O corpo da mochila sobrepõe a linha das costas em 13 px (oculto atrás do
    // tronco, que renderiza na frente) — correção estrutural do vão visível
    // diagnosticado pelos QAs de visão (Gemini/GPT-6/Kimi, 2026-12-10).
    expect(socketRelative(backpack, 'back')).toEqual({ x: -13, y: 0 });
  });

  it('mantém tileSize e as 7 entradas de rig com dims/pivots/sockets canônicos (arte real)', () => {
    expect(catalog.grid.tileSize).toBe(48);
    // O rig humanoide saiu do placeholder: as 7 peças agora são PNGs reais.
    // O contrato durável é geometria (dimensões + pivots + sockets), não
    // disponibilidade. Âncoras recalibradas por QA de visão na arte real.
    // GDD §5 flexibilizado (2026-12-10): a CABEÇA tem tolerância de quadro
    // (26 de largura; altura 24–30) para acomodar pescoço com sobreposição —
    // pivots/sockets exatos dela são atualizados junto com a arte entregue.
    const canonicalRig: ReadonlyArray<
      readonly [string, number, number | 'head-height-tolerance', Point, Readonly<Record<string, Point>>]
    > = [
      ['char_operator_head', 26, 'head-height-tolerance', { x: 12.5, y: 22.5 }, { neck: { x: 12.5, y: 22.5 } }],
      [
        'char_operator_torso',
        30,
        28,
        { x: 12.5, y: 28 },
        {
          neck: { x: 12, y: 0 },
          shoulder: { x: 21.5, y: 5.5 },
          stock: { x: 21.5, y: 5.5 },
          back: { x: 2.5, y: 13 },
          hip: { x: 12.5, y: 28 },
        },
      ],
      [
        'char_operator_backpack',
        20,
        24,
        { x: 18.5, y: 11 },
        { back: { x: 5.5, y: 11 } },
      ],
      [
        'char_operator_arm_upper',
        12,
        8,
        { x: 0.5, y: 3.5 },
        { shoulder: { x: 0.5, y: 3.5 }, elbow: { x: 11.5, y: 3.5 } },
      ],
      [
        'char_operator_arm_lower',
        10,
        8,
        { x: 0.5, y: 3.5 },
        { elbow: { x: 0.5, y: 3.5 }, hand: { x: 9.5, y: 3.5 } },
      ],
      [
        'char_operator_leg_upper',
        10,
        14,
        { x: 4.5, y: 1 },
        { hip: { x: 4.5, y: 1 }, knee: { x: 4, y: 14 } },
      ],
      [
        'char_operator_leg_lower',
        10,
        14,
        { x: 3.5, y: 1 },
        { knee: { x: 3.5, y: 1 }, foot: { x: 4, y: 14 } },
      ],
    ];

    for (const [key, width, height, pivot, sockets] of canonicalRig) {
      const entry = requireEntry(key);
      expect(entry.key).toBe(key);
      expect(entry.width, `${key}.width`).toBe(width);
      if (height === 'head-height-tolerance') {
        // GDD §5 (2026-12-10): quadro da cabeça flexível para o pescoço com
        // sobreposição; atualizar pivot/sockets acima junto com a arte nova.
        expect(entry.height, `${key}.height`).toBeGreaterThanOrEqual(24);
        expect(entry.height, `${key}.height`).toBeLessThanOrEqual(30);
      } else {
        expect(entry.height, `${key}.height`).toBe(height);
      }
      expect(entry.pivot, `${key}.pivot`).toEqual(pivot);
      expect(entry.sockets, `${key}.sockets`).toEqual(sockets);
      expect(entry.available, `${key}.available`).toBe(true);
    }

    // Medida QA: a coronha encosta exatamente no apoio do ombro.
    expect(requireSocket(torso, 'stock')).toEqual(requireSocket(torso, 'shoulder'));
  });
});

describe('weaponHandTarget', () => {
  const support: Point = { x: 6, y: -22 };
  const stock: Point = { x: -12.5, y: -6 };

  it('posiciona o grip à frente e abaixo do apoio da coronha', () => {
    const forward = weaponHandTarget(support, stock, 0, false);
    expect(forward.x).toBeCloseTo(18.5, 6);
    expect(forward.y).toBeCloseTo(-16, 6);

    const backward = weaponHandTarget(support, stock, 180, true);
    expect(backward.x).toBeCloseTo(-6.5, 6);
    expect(backward.y).toBeCloseTo(-16, 6);

    const down = weaponHandTarget(support, stock, 90, false);
    expect(down.x).toBeCloseTo(0, 6);
    expect(down.y).toBeCloseTo(-9.5, 6);

    const up = weaponHandTarget(support, stock, -90, false);
    expect(up.x).toBeCloseTo(12, 6);
    expect(up.y).toBeCloseTo(-34.5, 6);
  });

  it('fecha o socket stock no apoio em qualquer ângulo', () => {
    for (const aim of [-180, -135, -100, -90, -45, 0, 45, 90, 100, 135, 180]) {
      const flipped = Math.abs(aim) > 90;
      const hand = weaponHandTarget(support, stock, aim, flipped);
      const effectiveStock = flipped
        ? { x: stock.x, y: -stock.y }
        : stock;
      const rotated = rotatePoint(effectiveStock, aim);
      const visualStock = {
        x: hand.x + rotated.x,
        y: hand.y + rotated.y,
      };

      expect(visualStock.x).toBeCloseTo(support.x, 6);
      expect(visualStock.y).toBeCloseTo(support.y, 6);
    }
  });

  it('usa as âncoras recalibradas do catálogo sem estourar o alcance do braço', () => {
    // Testes acima usam inputs puramente matemáticos; este lê o catálogo e
    // valida a consequência da recalibração: stock do torso == ombro, SMG
    // encaixada na mão e alvo dentro do alcance dos ossos de 11 + 9 px.
    const torso = requireEntry('char_operator_torso');
    const smg = requireEntry('weapon_smg');
    const armUpper = requireEntry('char_operator_arm_upper');
    const armLower = requireEntry('char_operator_arm_lower');
    const support = socketRelative(torso, 'stock');
    const shoulder = socketRelative(torso, 'shoulder');
    const grip = requireSocket(smg, 'grip');
    const weaponStock = requireSocket(smg, 'stock');
    const stockLocal: Point = {
      x: weaponStock.x - grip.x,
      y: weaponStock.y - grip.y,
    };
    const upper = boneLengthX(armUpper, 'shoulder', 'elbow');
    const lower = boneLengthX(armLower, 'elbow', 'hand');

    expect(support).toEqual(shoulder);
    expect(support).toEqual({ x: 9, y: -22.5 });
    expect(stockLocal).toEqual({ x: -18.5, y: -5.5 });
    expect(upper + lower).toBe(20);

    const forward = weaponHandTarget(support, stockLocal, 0, false);
    expect(forward.x).toBeCloseTo(27.5, 6);
    expect(forward.y).toBeCloseTo(-17, 6);
    expect(forward.x).toBeGreaterThan(shoulder.x);
    expect(forward.y).toBeGreaterThan(shoulder.y);

    for (const aim of [-180, -135, -100, -90, -45, 0, 45, 90, 100, 135, 180]) {
      const flipped = Math.abs(aim) > 90;
      const hand = weaponHandTarget(support, stockLocal, aim, flipped);
      const effectiveStock = flipped
        ? { x: stockLocal.x, y: -stockLocal.y }
        : stockLocal;
      const rotated = rotatePoint(effectiveStock, aim);

      expect(hand.x + rotated.x).toBeCloseTo(support.x, 6);
      expect(hand.y + rotated.y).toBeCloseTo(support.y, 6);

      const localTarget: Point = flipped
        ? { x: shoulder.x - hand.x, y: hand.y - shoulder.y }
        : { x: hand.x - shoulder.x, y: hand.y - shoulder.y };
      const distance = Math.hypot(localTarget.x, localTarget.y);
      expect(distance).toBeCloseTo(Math.hypot(stockLocal.x, stockLocal.y), 6);
      expect(distance).toBeLessThan(upper + lower);
      expect(distance).toBeGreaterThan(Math.abs(upper - lower));
    }
  });
});

describe('solveElbowDown', () => {
  const shoulder: Point = { x: 0, y: 0 };
  const upper = 12;
  const lower = 10;

  it('resolve alvo alcançável com o cotovelo abaixo da linha ombro-mão', () => {
    const target: Point = { x: 16, y: 0 };
    const solution = solveElbowDown(shoulder, target, upper, lower);

    expect(solution.reachable).toBe(true);
    expect(solution.hand.x).toBeCloseTo(target.x, 6);
    expect(solution.hand.y).toBeCloseTo(target.y, 6);
    expect(solution.elbow.y).toBeGreaterThan(0);

    const lineY =
      shoulder.y +
      ((target.y - shoulder.y) * (solution.elbow.x - shoulder.x)) /
        (target.x - shoulder.x);
    expect(solution.elbow.y).toBeGreaterThan(lineY);

    const upperSegment = Math.hypot(
      solution.elbow.x - shoulder.x,
      solution.elbow.y - shoulder.y,
    );
    const lowerSegment = Math.hypot(
      solution.hand.x - solution.elbow.x,
      solution.hand.y - solution.elbow.y,
    );
    expect(upperSegment).toBeCloseTo(upper, 6);
    expect(lowerSegment).toBeCloseTo(lower, 6);
  });

  it('limita alvo inalcançável ao braço esticado na direção', () => {
    const solution = solveElbowDown(shoulder, { x: 100, y: 0 }, upper, lower);

    expect(solution.reachable).toBe(false);
    expect(solution.hand.x).toBeCloseTo(upper + lower, 6);
    expect(solution.hand.y).toBeCloseTo(0, 6);
    expect(solution.elbow.x).toBeCloseTo(upper, 6);
    expect(solution.elbow.y).toBeCloseTo(0, 6);
    expect(solution.elbowBendDegrees).toBeCloseTo(0, 6);
  });

  it('dobra o braço quando o alvo está no ombro', () => {
    const solution = solveElbowDown(shoulder, shoulder, upper, lower);

    expect(solution.reachable).toBe(false);
    expect(solution.hand.x).toBeCloseTo(0, 6);
    expect(solution.hand.y).toBeCloseTo(upper - lower, 6);
    expect(solution.elbow.y).toBeGreaterThan(0);
    expect(Math.abs(solution.elbowBendDegrees)).toBeCloseTo(180, 6);
  });

  it('espelha cotovelo e mão ao espelhar o alvo', () => {
    const right = solveElbowDown(shoulder, { x: 16, y: 0 }, upper, lower);
    const left = solveElbowDown(shoulder, { x: -16, y: 0 }, upper, lower);

    expect(left.reachable).toBe(true);
    expect(left.elbow.x).toBeCloseTo(-right.elbow.x, 6);
    expect(left.elbow.y).toBeCloseTo(right.elbow.y, 6);
    expect(left.hand.x).toBeCloseTo(-right.hand.x, 6);
    expect(left.hand.y).toBeCloseTo(right.hand.y, 6);
  });
});
