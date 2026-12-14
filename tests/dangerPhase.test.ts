import { describe, expect, it } from 'vitest';
import {
  DANGER_PHASE_CRITICAL_RATIO,
  DANGER_PHASE_STABLE_RATIO,
  DANGER_PHASE_TUNING,
  aggressionMultiplier,
  dangerPhaseRatio,
  dangerPhaseTuning,
  detectionRangeMultiplier,
  emergencyDarknessAlpha,
  emergencyPulseAlpha,
  extraPatrolsForPhase,
  isDangerPhase,
  normalizeDangerPhase,
  resolveDangerPhase,
  shouldPlaySiren,
  sirenIntervalForPhase,
} from '../src/shared/dangerPhase';

const TOTAL_MS = 900_000;

describe('thresholds da escalada de perigo (WP1.2)', () => {
  it('fixa as fronteiras em 50% e 20% do tempo restante', () => {
    expect(DANGER_PHASE_STABLE_RATIO).toBe(0.5);
    expect(DANGER_PHASE_CRITICAL_RATIO).toBe(0.2);
  });

  it('resolve as bordas exatas: tempo cheio, 50%, 20% e 0', () => {
    expect(resolveDangerPhase(TOTAL_MS, TOTAL_MS)).toBe(1);
    expect(resolveDangerPhase(450_000, TOTAL_MS)).toBe(2);
    expect(resolveDangerPhase(450_001, TOTAL_MS)).toBe(1);
    expect(resolveDangerPhase(449_999, TOTAL_MS)).toBe(2);
    expect(resolveDangerPhase(180_000, TOTAL_MS)).toBe(2);
    expect(resolveDangerPhase(179_999, TOTAL_MS)).toBe(3);
    expect(resolveDangerPhase(0, TOTAL_MS)).toBe(3);
  });

  it('trata entradas inválidas sem inventar colapso', () => {
    expect(resolveDangerPhase(Number.NaN, TOTAL_MS)).toBe(1);
    expect(resolveDangerPhase(TOTAL_MS, Number.NaN)).toBe(1);
    expect(resolveDangerPhase(TOTAL_MS, 0)).toBe(1);
    expect(resolveDangerPhase(TOTAL_MS, -1)).toBe(1);
    expect(resolveDangerPhase(Number.POSITIVE_INFINITY, TOTAL_MS)).toBe(1);
    // Restante negativo é 0: o relógio já colapsou.
    expect(resolveDangerPhase(-1, TOTAL_MS)).toBe(3);
  });

  it('é monotônica: descer o relógio nunca regride a fase', () => {
    let previous = 1;
    for (let remaining = TOTAL_MS; remaining >= 0; remaining -= 1_000) {
      const phase = resolveDangerPhase(remaining, TOTAL_MS);
      expect(phase, `remaining ${remaining}`).toBeGreaterThanOrEqual(previous);
      previous = phase;
    }
    expect(previous).toBe(3);
  });

  it('clampa a fração restante em 0..1', () => {
    expect(dangerPhaseRatio(TOTAL_MS, TOTAL_MS)).toBe(1);
    expect(dangerPhaseRatio(TOTAL_MS * 2, TOTAL_MS)).toBe(1);
    expect(dangerPhaseRatio(-50, TOTAL_MS)).toBe(0);
    expect(dangerPhaseRatio(Number.NaN, TOTAL_MS)).toBe(1);
    expect(dangerPhaseRatio(1, 0)).toBe(1);
  });

  it('normaliza e valida o literal 1 | 2 | 3', () => {
    expect(isDangerPhase(1)).toBe(true);
    expect(isDangerPhase(2)).toBe(true);
    expect(isDangerPhase(3)).toBe(true);
    expect(isDangerPhase(0)).toBe(false);
    expect(isDangerPhase(4)).toBe(false);
    expect(isDangerPhase('2')).toBe(false);
    expect(isDangerPhase(null)).toBe(false);

    expect(normalizeDangerPhase(2)).toBe(2);
    expect(normalizeDangerPhase(3)).toBe(3);
    expect(normalizeDangerPhase(undefined)).toBe(1);
    expect(normalizeDangerPhase(99)).toBe(1);
    expect(dangerPhaseTuning('x')).toBe(DANGER_PHASE_TUNING[1]);
  });
});

describe('tuning por fase', () => {
  it('escala luz, detecção, agressão, patrulhas e sirene em ordem', () => {
    const [one, two, three] = [
      DANGER_PHASE_TUNING[1],
      DANGER_PHASE_TUNING[2],
      DANGER_PHASE_TUNING[3],
    ];

    expect(one.detectionRange).toBe(1);
    expect(two.detectionRange).toBeGreaterThan(one.detectionRange);
    expect(three.detectionRange).toBeGreaterThan(two.detectionRange);

    expect(one.aggression).toBe(1);
    expect(two.aggression).toBeGreaterThan(one.aggression);
    expect(three.aggression).toBeGreaterThan(two.aggression);

    expect(one.extraPatrols).toBe(0);
    expect(two.extraPatrols).toBe(1);
    expect(three.extraPatrols).toBe(2);

    expect(one.sirenIntervalMs).toBe(0);
    expect(two.sirenIntervalMs).toBe(0);
    expect(three.sirenIntervalMs).toBe(18_000);

    expect(two.flicker.ratio).toBeGreaterThan(one.flicker.ratio);
    expect(three.flicker.ratio).toBeGreaterThan(two.flicker.ratio);
    expect(two.flicker.min).toBeLessThan(one.flicker.min);
    expect(three.flicker.min).toBeLessThan(two.flicker.min);

    expect(one.droneTensionGain).toBe(0);
    expect(three.droneTensionGain).toBeGreaterThan(two.droneTensionGain);
    expect(two.droneTensionGain).toBeGreaterThan(0);
  });

  it('expõe multiplicadores e cadência pelas funções puras', () => {
    expect(detectionRangeMultiplier(1)).toBe(1);
    expect(detectionRangeMultiplier(2)).toBe(
      DANGER_PHASE_TUNING[2].detectionRange,
    );
    expect(detectionRangeMultiplier(3)).toBe(
      DANGER_PHASE_TUNING[3].detectionRange,
    );
    expect(detectionRangeMultiplier(42)).toBe(1);

    expect(aggressionMultiplier(1)).toBe(1);
    expect(aggressionMultiplier(3)).toBe(DANGER_PHASE_TUNING[3].aggression);
    expect(aggressionMultiplier(undefined)).toBe(1);

    expect(extraPatrolsForPhase(1)).toBe(0);
    expect(extraPatrolsForPhase(2)).toBe(1);
    expect(extraPatrolsForPhase(3)).toBe(2);
    expect(extraPatrolsForPhase('3')).toBe(0);

    expect(sirenIntervalForPhase(1)).toBe(0);
    expect(sirenIntervalForPhase(3)).toBe(18_000);
  });

  it('só toca a sirene na fase 3 e respeita a cadência', () => {
    expect(shouldPlaySiren(1, Number.POSITIVE_INFINITY)).toBe(false);
    expect(shouldPlaySiren(2, Number.POSITIVE_INFINITY)).toBe(false);

    expect(shouldPlaySiren(3, 0)).toBe(false);
    expect(shouldPlaySiren(3, 17_999)).toBe(false);
    expect(shouldPlaySiren(3, 18_000)).toBe(true);
    expect(shouldPlaySiren(3, Number.POSITIVE_INFINITY)).toBe(true);
    expect(shouldPlaySiren(3, Number.NaN)).toBe(false);
  });
});

describe('emergência luminosa da fase 3', () => {
  it('não pulsa nas fases 1 e 2 e pulsa em 0..1 na fase 3', () => {
    for (const ms of [0, 500, 5_000, 60_000]) {
      expect(emergencyPulseAlpha(ms, 1)).toBe(0);
      expect(emergencyPulseAlpha(ms, 2)).toBe(0);
    }

    let max = 0;
    for (let ms = 0; ms < 8_000; ms += 25) {
      const alpha = emergencyPulseAlpha(ms, 3);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
      max = Math.max(max, alpha);
    }
    expect(max).toBeGreaterThan(0.5);
  });

  it('é determinística e tolerante a tempo inválido', () => {
    expect(emergencyPulseAlpha(3_210, 3)).toBe(emergencyPulseAlpha(3_210, 3));
    expect(emergencyPulseAlpha(Number.NaN, 3)).toBe(
      emergencyPulseAlpha(0, 3),
    );
  });

  it('escurece o ambiente progressivamente, saturando em 1', () => {
    const base = 0.89;
    expect(emergencyDarknessAlpha(base, 1)).toBe(base);
    expect(emergencyDarknessAlpha(base, 2)).toBeGreaterThan(base);
    expect(emergencyDarknessAlpha(base, 3)).toBeGreaterThan(
      emergencyDarknessAlpha(base, 2),
    );
    expect(emergencyDarknessAlpha(1, 3)).toBe(1);
    expect(emergencyDarknessAlpha(Number.NaN, 1)).toBe(0);
  });
});
