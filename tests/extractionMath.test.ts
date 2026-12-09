import { describe, expect, it } from 'vitest';
import { RAID_CONFIG } from '../src/shared/raid';
import {
  PIXELS_PER_METER,
  channelProgress,
  isPlayerInRange,
  nearestExtraction,
  proximityMeters,
} from '../src/game/systems/extractionMath';

describe('extractionMath — isPlayerInRange', () => {
  it('aceita o centro do jogador exatamente sobre a base do beacon', () => {
    expect(isPlayerInRange(120, 240, { x: 120, y: 240 })).toBe(true);
  });

  it('expõe o raio de 64 px do RAID_CONFIG', () => {
    expect(RAID_CONFIG.extractionRadiusPx).toBe(64);
  });

  it('aceita a borda inclusiva de 64 px nos eixos', () => {
    expect(isPlayerInRange(0, 0, { x: 64, y: 0 })).toBe(true);
    expect(isPlayerInRange(0, 0, { x: 0, y: -64 })).toBe(true);
  });

  it('rejeita 1 px além do raio', () => {
    expect(isPlayerInRange(0, 0, { x: 65, y: 0 })).toBe(false);
    expect(isPlayerInRange(0, 0, { x: 0, y: 64.0001 })).toBe(false);
  });

  it('usa distância euclidiana na diagonal', () => {
    // sqrt(45² + 45²) ≈ 63,64 px (dentro); sqrt(46² + 46²) ≈ 65,05 px (fora).
    expect(isPlayerInRange(0, 0, { x: 45, y: 45 })).toBe(true);
    expect(isPlayerInRange(0, 0, { x: 46, y: 46 })).toBe(false);
    expect(isPlayerInRange(0, 0, { x: 40, y: 48 })).toBe(true);
    expect(isPlayerInRange(0, 0, { x: 40, y: 50 })).toBe(false);
  });

  it('mede do CENTRO do jogador à BASE do beacon (não ao topo de 96 px)', () => {
    // Em pé no mesmo piso, o centro do collider fica ~39 px acima da base:
    // 39 px na vertical + 50 px na horizontal ≈ 63,4 px (dentro).
    expect(isPlayerInRange(0, -39, { x: 50, y: 0 })).toBe(true);
    expect(isPlayerInRange(0, -39, { x: 51, y: 0 })).toBe(false);
  });

  it('nunca considera coordenadas não finitas dentro do raio', () => {
    expect(isPlayerInRange(Number.NaN, 0, { x: 0, y: 0 })).toBe(false);
    expect(isPlayerInRange(0, Number.POSITIVE_INFINITY, { x: 0, y: 0 })).toBe(
      false,
    );
    expect(isPlayerInRange(0, 0, { x: Number.NaN, y: 0 })).toBe(false);
    expect(isPlayerInRange(0, 0, { x: 0, y: Number.NEGATIVE_INFINITY })).toBe(
      false,
    );
  });
});

describe('extractionMath — nearestExtraction', () => {
  it('devolve o ponto mais próximo com a distância euclidiana', () => {
    const result = nearestExtraction({ x: 0, y: 0 }, [
      { id: 'longe', x: 200, y: 0 },
      { id: 'perto', x: 0, y: 60 },
      { id: 'medio', x: 0, y: 120 },
    ]);

    expect(result).toEqual({ id: 'perto', dist: 60 });
  });

  it('devolve null para lista vazia', () => {
    expect(nearestExtraction({ x: 10, y: 20 }, [])).toBeNull();
  });

  it('não filtra pelo raio de extração (HUD de proximidade)', () => {
    const result = nearestExtraction({ x: 0, y: 0 }, [
      { id: 'distante', x: 300, y: 0 },
    ]);

    expect(result).toEqual({ id: 'distante', dist: 300 });
  });

  it('mantém o primeiro ponto em caso de empate', () => {
    const result = nearestExtraction({ x: 0, y: 0 }, [
      { id: 'primeiro', x: 40, y: 0 },
      { id: 'segundo', x: 0, y: 40 },
    ]);

    expect(result?.id).toBe('primeiro');
    expect(result?.dist).toBe(40);
  });

  it('ignora pontos com coordenadas não finitas', () => {
    const result = nearestExtraction({ x: 0, y: 0 }, [
      { id: 'nan', x: Number.NaN, y: 0 },
      { id: 'inf', x: 0, y: Number.POSITIVE_INFINITY },
      { id: 'valido', x: 12, y: 0 },
    ]);

    expect(result).toEqual({ id: 'valido', dist: 12 });
  });

  it('devolve null para centro não finito', () => {
    expect(
      nearestExtraction({ x: Number.NaN, y: 0 }, [{ id: 'a', x: 0, y: 0 }]),
    ).toBeNull();
    expect(
      nearestExtraction({ x: 0, y: Number.POSITIVE_INFINITY }, [
        { id: 'a', x: 0, y: 0 },
      ]),
    ).toBeNull();
  });
});

describe('extractionMath — channelProgress', () => {
  it('devolve 0 no início e 1 no total', () => {
    expect(channelProgress(0)).toBe(0);
    expect(channelProgress(RAID_CONFIG.extractionChannelMs)).toBe(1);
  });

  it('devolve 0,5 na metade dos 3 s', () => {
    expect(channelProgress(1_500)).toBe(0.5);
    expect(channelProgress(750)).toBe(0.25);
  });

  it('satura em 1 acima do total', () => {
    expect(channelProgress(RAID_CONFIG.extractionChannelMs + 1)).toBe(1);
    expect(channelProgress(60_000)).toBe(1);
  });

  it('trata negativo e não finito como 0', () => {
    expect(channelProgress(-1)).toBe(0);
    expect(channelProgress(Number.NaN)).toBe(0);
    expect(channelProgress(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('extractionMath — proximityMeters', () => {
  it('usa a escala de 48 px por metro', () => {
    expect(PIXELS_PER_METER).toBe(48);
    expect(proximityMeters(48)).toBe(1);
    expect(proximityMeters(96)).toBe(2);
    expect(proximityMeters(72)).toBe(1.5);
    expect(proximityMeters(768)).toBe(16);
  });

  it('devolve null sem ponto e 0 na distância zero', () => {
    expect(proximityMeters(null)).toBeNull();
    expect(proximityMeters(0)).toBe(0);
  });

  it('devolve null para distância negativa ou não finita', () => {
    expect(proximityMeters(-1)).toBeNull();
    expect(proximityMeters(Number.NaN)).toBeNull();
    expect(proximityMeters(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
