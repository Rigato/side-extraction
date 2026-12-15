/**
 * P4/WP4.4 — posicionamento puro dos drops (sem Phaser).
 *
 * Cobre piso plano, plataforma one-way, parede lateral, vazio, múltiplos
 * sólidos, bordas e o fallback quando não há superfície no alcance.
 */
import { describe, expect, it } from 'vitest';
import { resolveDropPosition } from '../src/shared/lootDropMath';
import type { SectorSolid } from '../src/shared/sector';

const floor = (x: number, width: number, y = 432): SectorSolid => ({
  x,
  y,
  width,
  height: 48,
  tile: 'floor',
});
const wall = (x: number, y = 384, width = 48): SectorSolid => ({
  x,
  y,
  width,
  height: 48,
  tile: 'wall',
});
const platform = (x: number, width: number, y = 240): SectorSolid => ({
  x,
  y,
  width,
  height: 48,
  tile: 'metal',
});

describe('resolveDropPosition — snap vertical', () => {
  it('pousa exatamente na face superior do piso (offsetY = 0)', () => {
    const solids = [floor(0, 960)];
    // y é o centro do corpo (~39 px acima dos pés); offsetX é o spread.
    expect(resolveDropPosition(500, 393, solids, { offsetX: 16 })).toEqual({
      x: 516,
      y: 432,
    });
    // Se o chamador passar y já no piso, continua idêntico (sem afundar).
    expect(resolveDropPosition(500, 432, solids)).toEqual({ x: 500, y: 432 });
  });

  it('considera a face superior de uma plataforma one-way', () => {
    const solids = [floor(0, 960), platform(480, 240)];
    expect(resolveDropPosition(600, 201, solids)).toEqual({ x: 600, y: 240 });
  });

  it('escolhe a superfície imediatamente abaixo, não a mais profunda', () => {
    const solids = [platform(480, 240), floor(0, 960, 480)];
    expect(resolveDropPosition(600, 201, solids).y).toBe(240);
  });

  it('respeita maxDropDistance e mantém fallbackY quando não há apoio', () => {
    const solids = [floor(0, 960, 600)];
    expect(
      resolveDropPosition(500, 393, solids, { fallbackY: 429 }),
    ).toEqual({ x: 500, y: 429 });
    // Sem sólidos, nada é inventado.
    expect(
      resolveDropPosition(500, 393, [], { offsetX: 8, fallbackY: 429 }),
    ).toEqual({ x: 508, y: 429 });
  });
});

describe('resolveDropPosition — clamp horizontal', () => {
  it('não empurra o pickup para dentro de parede lateral', () => {
    const solids = [floor(0, 960), wall(96)];
    // Centro cai dentro da parede (96..144): escolhe o lado com mais espaço.
    const drop = resolveDropPosition(110, 393, solids);
    expect(drop.y).toBe(432);
    // Vai para o intervalo livre mais próximo, sempre fora da parede 96..144.
    expect(drop.x).toBeLessThan(96);
    expect(drop.x).toBeGreaterThanOrEqual(7);
  });

  it('respeita parede à esquerda e à direita do segmento', () => {
    const solids = [floor(0, 240), wall(0), wall(192)];
    const left = resolveDropPosition(40, 393, solids);
    expect(left.x).toBeGreaterThanOrEqual(48 + 7);
    expect(left.x).toBeLessThanOrEqual(192 - 7);

    const right = resolveDropPosition(230, 393, solids);
    expect(right.x).toBeLessThanOrEqual(192 - 7);
  });

  it('não cai no vazio: clamp no segmento de chão mais próximo', () => {
    const solids = [floor(0, 240)];
    const drop = resolveDropPosition(500, 393, solids);
    expect(drop.x).toBeLessThanOrEqual(240 - 7);
    expect(drop.x).toBeGreaterThanOrEqual(0 + 7);
  });

  it('unifica tiles adjacentes em um único segmento livre', () => {
    const solids = [floor(0, 48), floor(48, 48), floor(96, 48)];
    // Sem parede, o spread cruza a fronteira entre tiles sem recuar.
    expect(resolveDropPosition(60, 393, solids, { offsetX: 24 })).toEqual({
      x: 84,
      y: 432,
    });
  });

  it('mantém vários sólidos e bordas dentro do segmento correto', () => {
    const solids = [floor(0, 144), wall(96), floor(480, 96), wall(528)];
    const inFirst = resolveDropPosition(120, 393, solids);
    expect(inFirst).toEqual({ x: 96 - 7, y: 432 });

    const inSecond = resolveDropPosition(600, 393, solids);
    expect(inSecond.x).toBeLessThanOrEqual(528 - 7);
  });

  it('clampa nas bordas externas com offset negativo e positivo', () => {
    const solids = [floor(0, 48)];
    expect(resolveDropPosition(20, 393, solids, { offsetX: -30 }).x).toBe(7);
    expect(resolveDropPosition(20, 393, solids, { offsetX: 30 }).x).toBe(41);
  });

  it('é determinístico e não muta os sólidos', () => {
    const solids = [floor(0, 960), wall(96)];
    const snapshot = structuredClone(solids);
    const first = resolveDropPosition(110, 393, solids);
    expect(resolveDropPosition(110, 393, solids)).toEqual(first);
    expect(solids).toEqual(snapshot);
  });
});
