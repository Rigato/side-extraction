/**
 * P4/WP4.4 — posicionamento puro dos drops (sem Phaser).
 *
 * Cobre piso plano, plataforma one-way, parede lateral, vazio, múltiplos
 * sólidos, bordas e o fallback quando não há superfície no alcance.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DROP_HORIZONTAL_TOLERANCE_PX,
  resolveDropPosition,
} from '../src/shared/lootDropMath';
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

  it('piso fora da tolerância X não atrai o drop: usa fallback sem snap vertical', () => {
    // P5.4/BUG #1: antes o piso distante em x=0..240 puxava o drop para x=233
    // e y=432 (outra sala). Agora não há superfície próxima em X ⇒ fallback.
    const solids = [floor(0, 240)];
    const drop = resolveDropPosition(500, 393, solids);
    expect(drop).toEqual({ x: 500, y: 393 });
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

describe('resolveDropPosition — P5.4/BUG #1 (filtro horizontal em X)', () => {
  it('expõe a tolerância horizontal padrão de 72 px', () => {
    expect(DEFAULT_DROP_HORIZONTAL_TOLERANCE_PX).toBe(72);
  });

  it('dois pisos em salas distantes: não assenta no piso distante', () => {
    const solids = [floor(0, 240), floor(480, 240)];
    // x=360 está no vão entre as salas, a 120 px de cada piso (> 72).
    expect(resolveDropPosition(360, 393, solids)).toEqual({ x: 360, y: 393 });
    expect(
      resolveDropPosition(360, 393, solids, { offsetX: 12, fallbackY: 429 }),
    ).toEqual({ x: 372, y: 429 });
  });

  it('ignora piso distante de outra altura e escolhe o piso próximo', () => {
    // Piso distante (x=0..240) em y=432; piso próximo (x=480..720) em y=480.
    // Sem o filtro X o distante venceria por ser mais raso; com ele, o único
    // candidato próximo fica em y=480.
    const solids = [floor(0, 240, 432), floor(480, 240, 480)];
    expect(resolveDropPosition(500, 393, solids)).toEqual({
      x: 500,
      y: 480,
    });
  });

  it('superfície dentro da tolerância X assenta e clampa no segmento próximo', () => {
    const solids = [floor(0, 240)];
    // x=290 está 50 px à direita da borda 240 (< 72): assenta e clampa.
    expect(resolveDropPosition(290, 393, solids)).toEqual({
      x: 240 - 7,
      y: 432,
    });
    // x=313 está 73 px à direita (> 72): fallback sem snap.
    expect(resolveDropPosition(313, 393, solids)).toEqual({
      x: 313,
      y: 393,
    });
  });

  it('superfície que apenas soma/sombreia a janela X em torno do inimigo assenta', () => {
    // Sólido 0..240; x=300 com tolerância 72: a janela [228, 372] sobrepõe
    // 228..240, então o piso é candidato e o drop assenta/clampa na borda.
    expect(
      resolveDropPosition(300, 393, [floor(0, 240)], {
        offsetX: 0,
        fallbackY: 429,
      }),
    ).toEqual({ x: 240 - 7, y: 432 });
  });

  it('respeita horizontalTolerance customizada', () => {
    const solids = [floor(0, 240)];
    // x=300 está a 60 px da borda; 60 cabe em 72 mas não em 40.
    expect(resolveDropPosition(300, 393, solids)).toEqual({
      x: 240 - 7,
      y: 432,
    });
    expect(
      resolveDropPosition(300, 393, solids, { horizontalTolerance: 40 }),
    ).toEqual({ x: 300, y: 393 });
    expect(
      resolveDropPosition(300, 393, solids, { horizontalTolerance: 60 }),
    ).toEqual({ x: 240 - 7, y: 432 });
  });

  it('mantém x/y/offset/determinismo no cenário de duas salas', () => {
    const solids = [floor(0, 240), floor(480, 240)];
    const snapshot = structuredClone(solids);
    const first = resolveDropPosition(540, 393, solids, {
      offsetX: -16,
      fallbackY: 429,
    });
    expect(first).toEqual({ x: 524, y: 432 });
    expect(
      resolveDropPosition(540, 393, solids, { offsetX: -16, fallbackY: 429 }),
    ).toEqual(first);
    expect(solids).toEqual(snapshot);
  });
});
