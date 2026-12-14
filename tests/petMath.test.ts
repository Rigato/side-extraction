import { describe, expect, it } from 'vitest';
import {
  PET_MATH,
  PET_SPRITE_KEYS,
  clampPetToBounds,
  hoverOffsetPx,
  petFlipX,
  petFollowTarget,
  petMotionState,
  stepPetFollow,
} from '../src/shared/petMath';

describe('petMath — alvo e flip', () => {
  it('posiciona o drone atrás do facing e acima dos pés', () => {
    const player = { x: 100, y: 200 };

    expect(petFollowTarget(player, 1)).toEqual({
      x: 100 - PET_MATH.followOffsetX,
      y: 200 - PET_MATH.followOffsetY,
    });
    expect(petFollowTarget(player, -1)).toEqual({
      x: 100 + PET_MATH.followOffsetX,
      y: 200 - PET_MATH.followOffsetY,
    });
  });

  it('sprites nativos olham para a direita: só o facing -1 espelha', () => {
    expect(petFlipX(1)).toBe(false);
    expect(petFlipX(-1)).toBe(true);
  });

  it('aceita offsets customizados (QA de posicionamento)', () => {
    expect(petFollowTarget({ x: 0, y: 0 }, 1, { offsetX: 10, offsetY: 12 })).toEqual({
      x: -10,
      y: -12,
    });
  });

  it('as chaves do catálogo são as publicadas pelo P1', () => {
    expect(PET_SPRITE_KEYS.idle).toBe('pet_companion_idle');
    expect(PET_SPRITE_KEYS.move).toBe('pet_companion_move');
  });
});

describe('petMath — hover vertical', () => {
  it('é zero no início, sobe um quarto de período e desce no oposto', () => {
    const period = PET_MATH.hoverPeriodMs;

    expect(hoverOffsetPx(0)).toBeCloseTo(0);
    expect(hoverOffsetPx(period / 4)).toBeCloseTo(PET_MATH.hoverAmplitudePx);
    expect(hoverOffsetPx(period / 2)).toBeCloseTo(0);
    expect(hoverOffsetPx((period * 3) / 4)).toBeCloseTo(-PET_MATH.hoverAmplitudePx);
    expect(hoverOffsetPx(period)).toBeCloseTo(0);
  });

  it('nunca passa da amplitude e repete por período', () => {
    const period = PET_MATH.hoverPeriodMs;
    let max = 0;

    for (let t = 0; t <= period * 2; t += 25) {
      const offset = hoverOffsetPx(t);
      max = Math.max(max, Math.abs(offset));
      expect(hoverOffsetPx(t + period)).toBeCloseTo(offset, 5);
    }

    expect(max).toBeLessThanOrEqual(PET_MATH.hoverAmplitudePx + 1e-9);
  });

  it('sanitiza entradas inválidas sem lançar', () => {
    expect(hoverOffsetPx(Number.NaN)).toBe(0);
    expect(hoverOffsetPx(100, 0)).toBe(0);
    expect(hoverOffsetPx(0, PET_MATH.hoverAmplitudePx, 0)).toBe(0);
  });
});

describe('petMath — idle ↔ move com histerese', () => {
  it('entra em move no limiar e permanece até abaixo do limiar de saída', () => {
    expect(petMotionState(0)).toBe('idle');
    expect(petMotionState(PET_MATH.moveEnterPx - 0.1)).toBe('idle');
    expect(petMotionState(PET_MATH.moveEnterPx)).toBe('move');

    // Histerese: acima da saída continua em move, mesmo abaixo da entrada.
    expect(petMotionState(PET_MATH.moveExitPx + 0.1, 'move')).toBe('move');
    expect(petMotionState(PET_MATH.moveExitPx, 'move')).toBe('idle');
    expect(petMotionState(0, 'move')).toBe('idle');
  });

  it('não pisca com o drone praticamente parado', () => {
    let motion: 'idle' | 'move' = 'idle';
    for (const distance of [0, 2, 3, 1, 0.5, 4, 0.2]) {
      motion = petMotionState(distance, motion);
      expect(motion).toBe('idle');
    }
  });

  it('sanitiza distância inválida', () => {
    expect(petMotionState(Number.NaN)).toBe('idle');
    expect(petMotionState(Number.POSITIVE_INFINITY, 'move')).toBe('idle');
  });
});

describe('petMath — suavização com limite de velocidade', () => {
  it('converge para o alvo sem ultrapassar', () => {
    const target = { x: 100, y: 50 };
    let pet = { x: 0, y: 0 };

    for (let frame = 0; frame < 120; frame += 1) {
      const step = stepPetFollow(pet, target, 16);
      pet = { x: step.x, y: step.y };
      expect(step.x).toBeLessThanOrEqual(target.x + 1e-9);
      expect(step.y).toBeLessThanOrEqual(target.y + 1e-9);
    }

    expect(pet.x).toBeCloseTo(target.x, 2);
    expect(pet.y).toBeCloseTo(target.y, 2);
  });

  it('a suavização é independente do framerate (1×100 ms ≈ 2×50 ms)', () => {
    const target = { x: 20, y: -6 };
    const start = { x: 0, y: 0 };

    const coarse = stepPetFollow(start, target, 100);
    const mid = stepPetFollow(start, target, 50);
    const fine = stepPetFollow({ x: mid.x, y: mid.y }, target, 50);

    expect(fine.x).toBeCloseTo(coarse.x, 5);
    expect(fine.y).toBeCloseTo(coarse.y, 5);
  });

  it('clampa o deslocamento por maxSpeed·dt (sem teleportar)', () => {
    const step = stepPetFollow({ x: 0, y: 0 }, { x: 10_000, y: 0 }, 100, {
      maxSpeedPxPerSec: 500,
    });

    // dt máximo = 100 ms ⇒ passo máximo = 50 px.
    expect(step.x).toBeCloseTo(50, 5);
    expect(step.y).toBe(0);
  });

  it('limita dt a 100 ms para não saltar em um tab travado', () => {
    const start = { x: 0, y: 0 };
    const target = { x: 1000, y: 0 };
    const stalled = stepPetFollow(start, target, 5000);
    const capped = stepPetFollow(start, target, 100, {
      maxSpeedPxPerSec: PET_MATH.maxSpeedPxPerSec,
    });

    expect(stalled.x).toBeCloseTo(capped.x, 10);
  });

  it('encosta exatamente no alvo quando a distância é sub-pixel', () => {
    const target = { x: 10, y: 10 };
    const step = stepPetFollow({ x: 9.95, y: 9.95 }, target, 16);

    expect(step.x).toBe(target.x);
    expect(step.y).toBe(target.y);
    expect(step.motion).toBe('idle');
  });

  it('reporta move durante o deslocamento e idle ao chegar', () => {
    const moving = stepPetFollow({ x: 0, y: 0 }, { x: 40, y: 0 }, 16);
    expect(moving.motion).toBe('move');

    const settled = stepPetFollow({ x: 40, y: 0 }, { x: 40, y: 0 }, 16, {
      previousMotion: 'move',
    });
    expect(settled.motion).toBe('idle');
    expect(settled.x).toBe(40);
  });

  it('dt zero não move e mantém o estado coerente', () => {
    const step = stepPetFollow({ x: 5, y: 5 }, { x: 50, y: 50 }, 0);

    expect(step.x).toBe(5);
    expect(step.y).toBe(5);
    expect(step.motion).toBe('move');
  });
});

describe('petMath — clamp de limites', () => {
  it('prende o drone dentro do retângulo do mundo', () => {
    const bounds = { minX: 0, minY: 0, maxX: 100, maxY: 50 };

    expect(clampPetToBounds({ x: -10, y: 20 }, bounds)).toEqual({ x: 0, y: 20 });
    expect(clampPetToBounds({ x: 120, y: 80 }, bounds)).toEqual({ x: 100, y: 50 });
    expect(clampPetToBounds({ x: 40, y: 25 }, bounds)).toEqual({ x: 40, y: 25 });
  });

  it('normaliza bounds invertidos em vez de produzir NaN', () => {
    const bounds = { minX: 100, minY: 50, maxX: 0, maxY: 0 };

    expect(clampPetToBounds({ x: -5, y: -5 }, bounds)).toEqual({ x: 0, y: 0 });
    expect(clampPetToBounds({ x: 200, y: 200 }, bounds)).toEqual({ x: 100, y: 50 });
  });
});
