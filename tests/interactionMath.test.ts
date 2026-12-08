import { describe, expect, it } from 'vitest';
import {
  INTERACTION_RANGE_PX,
  interactionDistance,
  interactionDistanceSquared,
  isWithinInteractionRange,
  nearestInteraction,
} from '../src/game/systems/interactionMath';

describe('interactionMath', () => {
  it('expõe o alcance de 72 px da seção 5.5', () => {
    expect(INTERACTION_RANGE_PX).toBe(72);
  });

  it('calcula distância euclidiana e ao quadrado', () => {
    expect(interactionDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(interactionDistanceSquared({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(25);
    expect(
      interactionDistance({ x: 100, y: 100 }, { x: 100, y: 100 }),
    ).toBe(0);
  });

  it('aceita exatamente a borda de 72 px', () => {
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 72, y: 0 }),
    ).toBe(true);
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 0, y: -72 }),
    ).toBe(true);
    expect(
      isWithinInteractionRange({ x: 10, y: 20 }, { x: 10, y: 92 }),
    ).toBe(true);
  });

  it('rejeita um pouco além de 72 px', () => {
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 72.01, y: 0 }),
    ).toBe(false);
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 0, y: 72.0001 }),
    ).toBe(false);
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 51, y: 51 }),
    ).toBe(false);
  });

  it('respeita um alcance customizado', () => {
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 30, y: 0 }, 30),
    ).toBe(true);
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 30.5, y: 0 }, 30),
    ).toBe(false);
    expect(
      isWithinInteractionRange({ x: 0, y: 0 }, { x: 0, y: 0 }, 0),
    ).toBe(true);
  });

  it('seleciona o alvo mais próximo dentro do alcance', () => {
    const result = nearestInteraction({ x: 100, y: 100 }, [
      { id: 'longe', x: 100, y: 160 },
      { id: 'perto', x: 110, y: 100 },
      { id: 'medio', x: 100, y: 140 },
    ]);

    expect(result).not.toBeNull();
    expect(result?.target.id).toBe('perto');
    expect(result?.distance).toBe(10);
  });

  it('ignora alvos fora do alcance e devolve null se nenhum sobra', () => {
    const result = nearestInteraction({ x: 0, y: 0 }, [
      { id: 'a', x: 100, y: 0 },
      { id: 'b', x: 0, y: -90 },
    ]);

    expect(result).toBeNull();
    expect(nearestInteraction({ x: 0, y: 0 }, [])).toBeNull();
  });

  it('inclui o alvo exatamente na borda de 72 px', () => {
    const result = nearestInteraction({ x: 0, y: 0 }, [
      { id: 'borda', x: 72, y: 0 },
    ]);

    expect(result?.target.id).toBe('borda');
    expect(result?.distance).toBe(72);
  });

  it('exclui o alvo logo após a borda de 72 px', () => {
    const result = nearestInteraction({ x: 0, y: 0 }, [
      { id: 'fora', x: 72.0001, y: 0 },
    ]);

    expect(result).toBeNull();
  });

  it('mantém o primeiro candidato em caso de empate', () => {
    const result = nearestInteraction({ x: 0, y: 0 }, [
      { id: 'primeiro', x: 0, y: 40 },
      { id: 'segundo', x: 40, y: 0 },
    ]);

    expect(result?.target.id).toBe('primeiro');
    expect(result?.distance).toBe(40);
  });

  it('ignora coordenadas não finitas e entradas inválidas', () => {
    const result = nearestInteraction({ x: 0, y: 0 }, [
      { id: 'nan', x: Number.NaN, y: 0 },
      { id: 'inf', x: Number.POSITIVE_INFINITY, y: 0 },
      { id: 'valido', x: 10, y: 0 },
    ]);

    expect(result?.target.id).toBe('valido');

    expect(
      nearestInteraction({ x: Number.NaN, y: 0 }, [
        { id: 'valido', x: 0, y: 0 },
      ]),
    ).toBeNull();
    expect(
      nearestInteraction({ x: 0, y: 0 }, [{ id: 'a', x: 0, y: 0 }], -1),
    ).toBeNull();
    expect(
      isWithinInteractionRange({ x: Number.NaN, y: 0 }, { x: 0, y: 0 }),
    ).toBe(false);
  });
});
