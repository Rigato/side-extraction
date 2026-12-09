import { describe, expect, it } from 'vitest';
import {
  MAX_TICK_DELTA_MS,
  RAID_CONFIG,
  tickChannel,
} from '../src/shared/raid';
import type { ExtractionChannelState } from '../src/shared/raid';

const EXTRACTION_ID = 'extraction-east';
const TOTAL_MS = RAID_CONFIG.extractionChannelMs;
const IDLE: ExtractionChannelState = { extractionId: null, heldMs: 0 };

function start(id = EXTRACTION_ID): ExtractionChannelState {
  return tickChannel(IDLE, 0, true, false, id);
}

function progress(
  state: ExtractionChannelState,
  ticks: number,
  deltaMs = 100,
  id = EXTRACTION_ID,
): ExtractionChannelState {
  let current = state;
  for (let index = 0; index < ticks; index += 1) {
    current = tickChannel(current, deltaMs, true, false, id);
  }
  return current;
}

describe('tickChannel — início e progresso', () => {
  it('registra o alvo com heldMs 0 no tick de início', () => {
    expect(start()).toEqual({ extractionId: EXTRACTION_ID, heldMs: 0 });
  });

  it('acumula em ticks contínuos', () => {
    let state = start();

    state = tickChannel(state, 100, true, false, EXTRACTION_ID);
    expect(state.heldMs).toBe(100);

    state = tickChannel(state, 150, true, false, EXTRACTION_ID);
    expect(state.heldMs).toBe(250);

    state = tickChannel(state, 250, true, false, EXTRACTION_ID);
    expect(state.heldMs).toBe(500);
  });

  it('completa 3 s exatamente no tick que cruza o total', () => {
    let state = start();
    state = progress(state, (TOTAL_MS - MAX_TICK_DELTA_MS) / MAX_TICK_DELTA_MS, MAX_TICK_DELTA_MS);

    expect(state.heldMs).toBe(TOTAL_MS - MAX_TICK_DELTA_MS);
    expect(state.heldMs >= TOTAL_MS).toBe(false);

    state = tickChannel(state, MAX_TICK_DELTA_MS, true, false, EXTRACTION_ID);

    expect(state.heldMs).toBe(TOTAL_MS);
    expect(state.heldMs >= TOTAL_MS).toBe(true);
  });

  it('satura no total em vez de acumular além de 3 s', () => {
    const state = progress(start(), 20, MAX_TICK_DELTA_MS);
    expect(state.heldMs).toBe(TOTAL_MS);
  });

  it('satura um heldMs de entrada acima do total', () => {
    const state = tickChannel(
      { extractionId: EXTRACTION_ID, heldMs: 10_000 },
      100,
      true,
      false,
      EXTRACTION_ID,
    );
    expect(state.heldMs).toBe(TOTAL_MS);
  });

  it('não muta o estado de entrada', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 500 };
    const next = tickChannel(state, 100, true, false, EXTRACTION_ID);

    expect(state).toEqual({ extractionId: EXTRACTION_ID, heldMs: 500 });
    expect(next).not.toBe(state);
    expect(next.heldMs).toBe(600);
  });

  it('delta zero ou negativo não avança o canal', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 500 };

    expect(tickChannel(state, 0, true, false, EXTRACTION_ID).heldMs).toBe(500);
    expect(tickChannel(state, -100, true, false, EXTRACTION_ID).heldMs).toBe(500);
    expect(tickChannel(state, Number.NaN, true, false, EXTRACTION_ID).heldMs).toBe(500);
  });

  it('limita um delta grande a MAX_TICK_DELTA_MS (anti-salto)', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 0 };

    expect(tickChannel(state, 5_000, true, false, EXTRACTION_ID).heldMs).toBe(
      MAX_TICK_DELTA_MS,
    );
    expect(
      tickChannel({ extractionId: EXTRACTION_ID, heldMs: 2_000 }, 5_000, true, false, EXTRACTION_ID)
        .heldMs,
    ).toBe(2_000 + MAX_TICK_DELTA_MS);
  });
});

describe('tickChannel — cancelamento', () => {
  it('zera ao sair do raio', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 1_500 };
    expect(tickChannel(state, 100, false, false, EXTRACTION_ID)).toEqual({
      extractionId: null,
      heldMs: 0,
    });
  });

  it('zera quando o alvo é nulo', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 1_500 };
    expect(tickChannel(state, 100, true, false, null)).toEqual({
      extractionId: null,
      heldMs: 0,
    });
  });

  it('zera ao levar dano, mesmo dentro do raio e com delta positivo', () => {
    const state: ExtractionChannelState = { extractionId: EXTRACTION_ID, heldMs: 2_000 };
    expect(tickChannel(state, 250, true, true, EXTRACTION_ID)).toEqual({
      extractionId: null,
      heldMs: 0,
    });
  });

  it('dano tem precedência sobre início de canal', () => {
    expect(tickChannel(IDLE, 100, true, true, EXTRACTION_ID)).toEqual({
      extractionId: null,
      heldMs: 0,
    });
  });

  it('reinicia do zero ao voltar ao raio depois de sair', () => {
    let state = progress(start(), 3, 250);
    expect(state.heldMs).toBe(750);

    state = tickChannel(state, 100, false, false, EXTRACTION_ID);
    expect(state).toEqual({ extractionId: null, heldMs: 0 });

    state = tickChannel(state, 250, true, false, EXTRACTION_ID);
    expect(state).toEqual({ extractionId: EXTRACTION_ID, heldMs: 0 });

    state = tickChannel(state, 100, true, false, EXTRACTION_ID);
    expect(state.heldMs).toBe(100);
  });
});

describe('tickChannel — troca de ponto', () => {
  it('troca de extractionId reinicia heldMs em 0 no tick da troca', () => {
    const state = progress(start(), 4, 250);
    expect(state.heldMs).toBe(1_000);

    const switched = tickChannel(state, 250, true, false, 'extraction-north');

    expect(switched).toEqual({ extractionId: 'extraction-north', heldMs: 0 });
  });

  it('acumula no novo ponto a partir do zero', () => {
    let state = progress(start(), 4, 250);
    state = tickChannel(state, 250, true, false, 'extraction-north');
    state = tickChannel(state, 250, true, false, 'extraction-north');

    expect(state).toEqual({ extractionId: 'extraction-north', heldMs: 250 });
  });

  it('voltar ao ponto original depois da troca também recomeça', () => {
    let state = progress(start(), 4, 250);
    state = tickChannel(state, 250, true, false, 'extraction-north');
    state = tickChannel(state, 250, true, false, EXTRACTION_ID);

    expect(state).toEqual({ extractionId: EXTRACTION_ID, heldMs: 0 });
  });
});
