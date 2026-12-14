import { describe, expect, it } from 'vitest';
import type { VisionRect } from '../src/shared/visibilityMath';
import {
  isLanternLit,
  resolveLanternReaction,
  stepAiState,
  type AiStateInput,
  type LanternConeBuffer,
} from '../src/game/systems/enemyAiMath';
import { ENEMY_ARCHETYPES } from '../src/shared/combat';

const wall: VisionRect = { x: 100, y: -100, width: 20, height: 200, tile: 'wall' };
const platform: VisionRect = {
  x: 0,
  y: 40,
  width: 400,
  height: 8,
  tile: 'metal',
};

function stateInput(overrides: Partial<AiStateInput> = {}): AiStateInput {
  return {
    state: 'patrol',
    alive: true,
    hasVisibleTarget: false,
    heardNoise: false,
    alertRemainingMs: 0,
    alertDurationMs: 1000,
    deltaMs: 16,
    ...overrides,
  };
}

describe('reação da IA à lanterna (visão, não ruído)', () => {
  it('ilumina dentro do cone e ignora fora dele/fora do alcance', () => {
    const lantern = { origin: { x: 0, y: 0 }, angleDeg: 0 };

    expect(isLanternLit({ x: 200, y: 0 }, lantern, [])).toBe(true);
    expect(isLanternLit({ x: -200, y: 0 }, lantern, [])).toBe(false);
    expect(isLanternLit({ x: 700, y: 0 }, lantern, [])).toBe(false);
    expect(isLanternLit({ x: 200, y: 200 }, lantern, [])).toBe(false);
  });

  it('respeita oclusão: parede bloqueia, laje metal não', () => {
    const lantern = { origin: { x: 0, y: 70 }, angleDeg: 0 };

    expect(isLanternLit({ x: 200, y: 70 }, lantern, [wall])).toBe(false);
    expect(isLanternLit({ x: 200, y: 70 }, lantern, [platform])).toBe(true);
    expect(
      isLanternLit({ x: 200, y: 70 }, lantern, [platform, wall]),
    ).toBe(false);
  });

  it('aceita ângulo/alcance explícitos e reaproveita o buffer do cone', () => {
    const buffer: LanternConeBuffer = { angleDeg: 0, halfAngleDeg: 0, rangePx: 0 };
    const lantern = {
      origin: { x: 0, y: 0 },
      angleDeg: 90,
      halfAngleDeg: 10,
      rangePx: 100,
    };

    expect(isLanternLit({ x: 0, y: 50 }, lantern, [], buffer)).toBe(true);
    expect(buffer.halfAngleDeg).toBe(10);
    expect(buffer.rangePx).toBe(100);
    expect(isLanternLit({ x: 0, y: 150 }, lantern, [], buffer)).toBe(false);
  });

  it('a lanterna leva patrulha a alerta, sem rebaixar combate', () => {
    const alerted = stepAiState(stateInput({ sawLantern: true }));
    expect(alerted).toEqual({
      state: 'alert',
      alertRemainingMs: 1000,
      lostTarget: false,
    });

    const fighting = stepAiState(
      stateInput({ sawLantern: true, hasVisibleTarget: true }),
    );
    expect(fighting.state).toBe('combat');

    // Sem o novo sinal, o comportamento da v0.3 permanece idêntico.
    expect(stepAiState(stateInput()).state).toBe('patrol');
    expect(stepAiState(stateInput({ heardNoise: true })).state).toBe('alert');
  });

  it('mutantes (stalker/brute) reagem à lanterna com agressividade e bônus de velocidade', () => {
    for (const archetype of [
      ENEMY_ARCHETYPES.mutant_stalker,
      ENEMY_ARCHETYPES.mutant_brute,
    ]) {
      const reaction = resolveLanternReaction(true, archetype.reactToLight);
      expect(reaction.alert, archetype.id).toBe(true);
      expect(reaction.aggressive, archetype.id).toBe(true);
      expect(reaction.speedFactor, archetype.id).toBeGreaterThan(1);
    }

    // Iluminar leva o mutante ao alerta (FSM) e ele investiga a luz.
    expect(stepAiState(stateInput({ sawLantern: true })).state).toBe('alert');
    expect(resolveLanternReaction(false, true).speedFactor).toBe(1);
  });
});
