import { describe, expect, it } from 'vitest';
import {
  clampTorsoLean,
  headAimInfluence,
  isAimFlipped,
  resolveArmPose,
  torsoLeanDegrees,
  worldAimToLocal,
} from '../src/game/entities/rig/rigMath';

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
