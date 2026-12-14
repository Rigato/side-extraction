import { describe, expect, it } from 'vitest';
import {
  LEDGE,
  findLedgeMantle,
  mantleFeetAt,
  type LedgeBody,
  type LedgeSolid,
} from '../src/shared/ledgeMath';

const BODY: LedgeBody = { halfWidth: 12, height: 50 };

/** Bloco de 1 tile: topo em y = 200, face esquerda em x = 100. */
const BLOCK: LedgeSolid = { left: 100, right: 148, top: 200, bottom: 248 };

function query(overrides: Partial<Parameters<typeof findLedgeMantle>[0]> = {}) {
  return {
    feet: { x: 80, y: 220 },
    direction: 1 as const,
    solids: [BLOCK],
    body: BODY,
    ...overrides,
  };
}

describe('LEDGE — parâmetros puros', () => {
  it('usa valores calibrados para o tile de 48 px e o operador 24×50', () => {
    expect(LEDGE.reachPx).toBe(34);
    expect(LEDGE.maxClimbPx).toBe(52);
    expect(LEDGE.belowTolerancePx).toBe(8);
    expect(LEDGE.landingMarginPx).toBe(3);
    expect(LEDGE.epsilon).toBe(0.02);
    expect(LEDGE.maxClimbPx).toBeGreaterThan(48);
  });
});

describe('findLedgeMantle — detecção da quina', () => {
  it('detecta a quina à direita e assenta o corpo inteiro sobre o topo', () => {
    const mantle = findLedgeMantle(query());
    expect(mantle).not.toBeNull();
    expect(mantle?.corner).toEqual({ x: 100, y: 200 });
    expect(mantle?.targetFeet).toEqual({ x: 115, y: 200 });
    expect(mantle?.climbHeight).toBe(20);
    expect(mantle?.solid).toBe(BLOCK);
  });

  it('detecta a quina à esquerda espelhando a face e o assentamento', () => {
    const mantle = findLedgeMantle(
      query({ feet: { x: 168, y: 220 }, direction: -1 }),
    );
    expect(mantle).not.toBeNull();
    expect(mantle?.corner).toEqual({ x: 148, y: 200 });
    expect(mantle?.targetFeet).toEqual({ x: 133, y: 200 });
  });

  it('ignora direção neutra e blocos atrás do operador', () => {
    expect(findLedgeMantle(query({ direction: 0 }))).toBeNull();
    expect(findLedgeMantle(query({ feet: { x: 180, y: 220 } }))).toBeNull();
    expect(
      findLedgeMantle(query({ feet: { x: 60, y: 220 }, direction: -1 })),
    ).toBeNull();
  });

  it('rejeita quinas além do alcance horizontal', () => {
    expect(findLedgeMantle(query({ feet: { x: 60, y: 220 } }))).toBeNull();
  });

  it('rejeita bordas altas demais e permitidas um pouco abaixo dos pés', () => {
    expect(findLedgeMantle(query({ feet: { x: 80, y: 260 } }))).toBeNull();
    expect(findLedgeMantle(query({ feet: { x: 80, y: 190 } }))).toBeNull();
    // 5 px abaixo dos pés ainda é uma borda escoreável.
    expect(
      findLedgeMantle(query({ feet: { x: 80, y: 195 } }))?.climbHeight,
    ).toBe(-5);
  });

  it('escolhe a quina mais próxima quando há dois blocos', () => {
    const near: LedgeSolid = { left: 100, right: 148, top: 200, bottom: 248 };
    const far: LedgeSolid = { left: 110, right: 158, top: 200, bottom: 248 };
    const mantle = findLedgeMantle(query({ solids: [far, near] }));
    expect(mantle?.corner.x).toBe(100);
  });
});

describe('findLedgeMantle — checagem de teto', () => {
  it('rejeita a subida quando não há espaço para o corpo acima da borda', () => {
    const ceiling: LedgeSolid = { left: 100, right: 150, top: 140, bottom: 155 };
    expect(findLedgeMantle(query({ solids: [BLOCK, ceiling] }))).toBeNull();
  });

  it('aceita a subida quando o teto está acima da altura do operador', () => {
    const ceiling: LedgeSolid = { left: 100, right: 150, top: 120, bottom: 130 };
    expect(findLedgeMantle(query({ solids: [BLOCK, ceiling] }))).not.toBeNull();
  });

  it('considera o salto da curva, não só o assentamento final', () => {
    // Teto a 145px: o corpo em pé (topo 150) caberia, mas o salto da curva
    // (topo ~137,5) atravessaria — a subida deve ser rejeitada.
    const ceiling: LedgeSolid = { left: 100, right: 150, top: 130, bottom: 145 };
    expect(findLedgeMantle(query({ solids: [BLOCK, ceiling] }))).toBeNull();
  });

  it('o próprio bloco não é considerado teto (contato exato no topo)', () => {
    expect(findLedgeMantle(query())).not.toBeNull();
  });
});

describe('mantleFeetAt — curva de subida suave', () => {
  it('começa nos pés de origem e termina exatamente no alvo', () => {
    const startFeet = { x: 80, y: 220 };
    const mantle = findLedgeMantle(query())!;
    const input = { startFeet, mantle, body: BODY };

    expect(mantleFeetAt({ ...input, progress: 0 })).toEqual(startFeet);
    expect(mantleFeetAt({ ...input, progress: 1 })).toEqual({
      x: 115,
      y: 200,
    });
  });

  it('levanta a sola acima da quina antes de avançar e nunca a afunda', () => {
    const startFeet = { x: 80, y: 220 };
    const mantle = findLedgeMantle(query())!;
    const input = { startFeet, mantle, body: BODY };

    const samples = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((progress) =>
      mantleFeetAt({ ...input, progress }),
    );

    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index]!.x).toBeGreaterThanOrEqual(samples[index - 1]!.x);
    }
    for (const sample of samples) {
      expect(sample.y).toBeLessThanOrEqual(Math.max(startFeet.y, 200));
    }
    // No meio da curva a sola está acima de ambas as extremidades.
    expect(samples[3]!.y).toBeLessThan(200);
    expect(samples[3]!.y).toBeLessThan(startFeet.y);
  });

  it('saneia progresso inválido sem produzir NaN', () => {
    const mantle = findLedgeMantle(query())!;
    const input = { startFeet: { x: 80, y: 220 }, mantle, body: BODY };

    expect(mantleFeetAt({ ...input, progress: Number.NaN })).toEqual({
      x: 80,
      y: 220,
    });
    expect(mantleFeetAt({ ...input, progress: 2 }).y).toBe(200);
  });
});
