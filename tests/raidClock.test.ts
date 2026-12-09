import { describe, expect, it } from 'vitest';
import {
  MAX_TICK_DELTA_MS,
  RAID_CONFIG,
  shouldWarn,
  tickClock,
} from '../src/shared/raid';
import type { RaidClockState } from '../src/shared/raid';

const FULL_CLOCK_MS = RAID_CONFIG.clockDefaultMs;
const [WARN_3_MIN_MS, WARN_30_SEC_MS] = RAID_CONFIG.clockWarnMs;

describe('RAID_CONFIG — relógio', () => {
  it('mantém o relógio padrão de 15:00 e os marcos 3:00/0:30', () => {
    expect(FULL_CLOCK_MS).toBe(900_000);
    expect(RAID_CONFIG.clockWarnMs).toEqual([180_000, 30_000]);
    expect(WARN_3_MIN_MS).toBe(180_000);
    expect(WARN_30_SEC_MS).toBe(30_000);
  });

  it('expõe o clamp de delta por tick usado por clock e canal', () => {
    expect(MAX_TICK_DELTA_MS).toBe(250);
  });
});

describe('tickClock — decremento e saturação', () => {
  it('decrementa pelo delta', () => {
    expect(tickClock({ remainingMs: 10_000 }, 250)).toEqual({ remainingMs: 9_750 });
    expect(tickClock({ remainingMs: 900_000 }, 100)).toEqual({ remainingMs: 899_900 });
  });

  it('não muta o estado de entrada e devolve um objeto novo', () => {
    const state: RaidClockState = { remainingMs: 5_000 };
    const next = tickClock(state, 250);

    expect(state.remainingMs).toBe(5_000);
    expect(next).not.toBe(state);
    expect(next.remainingMs).toBe(4_750);
  });

  it('satura em zero e nunca fica negativo', () => {
    expect(tickClock({ remainingMs: 100 }, 250).remainingMs).toBe(0);
    expect(tickClock({ remainingMs: 0 }, 250).remainingMs).toBe(0);
    expect(tickClock({ remainingMs: 1 }, 5_000).remainingMs).toBe(0);
  });

  it('trata restante negativo de entrada como zero', () => {
    expect(tickClock({ remainingMs: -500 }, 100)).toEqual({ remainingMs: 0 });
  });

  it('delta zero mantém o restante', () => {
    expect(tickClock({ remainingMs: 12_345 }, 0)).toEqual({ remainingMs: 12_345 });
  });

  it('delta negativo não avança o relógio', () => {
    expect(tickClock({ remainingMs: 12_345 }, -1_000)).toEqual({ remainingMs: 12_345 });
  });

  it('delta não finito não avança o relógio', () => {
    expect(tickClock({ remainingMs: 12_345 }, Number.NaN)).toEqual({ remainingMs: 12_345 });
    expect(tickClock({ remainingMs: 12_345 }, Number.POSITIVE_INFINITY)).toEqual({
      remainingMs: 12_345,
    });
  });

  it('limita um delta grande a MAX_TICK_DELTA_MS (anti-salto)', () => {
    expect(tickClock({ remainingMs: 10_000 }, 5_000)).toEqual({
      remainingMs: 10_000 - MAX_TICK_DELTA_MS,
    });
    expect(tickClock({ remainingMs: 10_000 }, MAX_TICK_DELTA_MS + 1)).toEqual({
      remainingMs: 10_000 - MAX_TICK_DELTA_MS,
    });
    expect(tickClock({ remainingMs: 10_000 }, MAX_TICK_DELTA_MS)).toEqual({
      remainingMs: 10_000 - MAX_TICK_DELTA_MS,
    });
  });

  it('esvazia 15:00 em ticks de 250 ms sem passar de zero', () => {
    let state: RaidClockState = { remainingMs: FULL_CLOCK_MS };
    const ticks = FULL_CLOCK_MS / MAX_TICK_DELTA_MS;

    for (let index = 0; index < ticks; index += 1) {
      state = tickClock(state, MAX_TICK_DELTA_MS);
      expect(state.remainingMs).toBeGreaterThanOrEqual(0);
    }

    expect(state.remainingMs).toBe(0);
    expect(tickClock(state, MAX_TICK_DELTA_MS).remainingMs).toBe(0);
  });
});

describe('shouldWarn — marcos 3:00 e 0:30', () => {
  it('não avisa acima do maior marco', () => {
    expect(shouldWarn(FULL_CLOCK_MS, [])).toBeNull();
    expect(shouldWarn(WARN_3_MIN_MS + 1, [])).toBeNull();
  });

  it('avisa exatamente ao cruzar 3:00', () => {
    expect(shouldWarn(WARN_3_MIN_MS, [])).toBe(WARN_3_MIN_MS);
    expect(shouldWarn(WARN_3_MIN_MS - 1, [])).toBe(WARN_3_MIN_MS);
  });

  it('devolve o maior marco cruzado primeiro quando ambos foram cruzados', () => {
    expect(shouldWarn(WARN_30_SEC_MS, [])).toBe(WARN_3_MIN_MS);
    expect(shouldWarn(0, [])).toBe(WARN_3_MIN_MS);
  });

  it('não repete um marco já avisado', () => {
    expect(shouldWarn(WARN_3_MIN_MS - 1, [WARN_3_MIN_MS])).toBeNull();
    expect(shouldWarn(WARN_30_SEC_MS + 1, [WARN_3_MIN_MS])).toBeNull();
  });

  it('avisa 0:30 depois de 3:00 já registrado', () => {
    expect(shouldWarn(WARN_30_SEC_MS, [WARN_3_MIN_MS])).toBe(WARN_30_SEC_MS);
    expect(shouldWarn(0, [WARN_3_MIN_MS])).toBe(WARN_30_SEC_MS);
  });

  it('não avisa nada com os dois marcos registrados', () => {
    expect(shouldWarn(0, [WARN_3_MIN_MS, WARN_30_SEC_MS])).toBeNull();
    expect(shouldWarn(-1, [WARN_3_MIN_MS, WARN_30_SEC_MS])).toBeNull();
  });

  it('não muta a lista de avisos', () => {
    const warned: number[] = [];
    shouldWarn(0, warned);
    expect(warned).toEqual([]);
  });

  it('dispara cada marco uma única vez numa descida completa de 15:00', () => {
    let state: RaidClockState = { remainingMs: FULL_CLOCK_MS };
    const warned: number[] = [];
    const announced: number[] = [];

    for (let index = 0; index < FULL_CLOCK_MS / 100; index += 1) {
      state = tickClock(state, 100);
      const mark = shouldWarn(state.remainingMs, warned);
      if (mark !== null) {
        warned.push(mark);
        announced.push(mark);
      }
    }

    expect(announced).toEqual([WARN_3_MIN_MS, WARN_30_SEC_MS]);
    expect(warned).toEqual([WARN_3_MIN_MS, WARN_30_SEC_MS]);
    expect(state.remainingMs).toBe(0);
    expect(shouldWarn(state.remainingMs, warned)).toBeNull();
  });
});
