import { describe, expect, it } from 'vitest';
import { RAID_CONFIG } from '../src/shared/raid';
import {
  PIXELS_PER_METER,
  channelProgress,
  isPlayerInRange,
  isPlayerWithin,
  nearestExtraction,
  proximityMeters,
} from '../src/game/systems/extractionMath';
import {
  EXTRACTION_ALARM_CONFIG,
  IDLE_EXTRACTION_RUN_STATE,
  advanceExtraction,
  alarmPulseAlpha,
  assignExtractionVariants,
  beginBoarding,
  cancelAlarmBoarding,
  extractionProgress,
  extractionRemainingMs,
  isExtractionComplete,
  startAlarmState,
  startSilentState,
  wavesReleased,
} from '../src/shared/extractionAlarm';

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

describe('extractionMath — isPlayerWithin (ativação do sinalizador)', () => {
  it('usa o raio arbitrário com borda inclusiva', () => {
    expect(isPlayerWithin(0, 0, { x: 120, y: 0 }, 120)).toBe(true);
    expect(isPlayerWithin(0, 0, { x: 121, y: 0 }, 120)).toBe(false);
    expect(isPlayerWithin(0, 0, { x: 0, y: 120 }, 120)).toBe(true);
  });

  it('rejeita raio inválido e coordenadas não finitas', () => {
    expect(isPlayerWithin(0, 0, { x: 0, y: 0 }, Number.NaN)).toBe(false);
    expect(isPlayerWithin(0, 0, { x: 0, y: 0 }, -1)).toBe(false);
    expect(isPlayerWithin(Number.NaN, 0, { x: 0, y: 0 }, 64)).toBe(false);
    expect(isPlayerWithin(0, 0, { x: Number.POSITIVE_INFINITY, y: 0 }, 64)).toBe(
      false,
    );
  });
});

describe('WP1.1 — variantes explícitas de extração', () => {
  const points = [
    { id: 'perto', x: 100, y: 0 },
    { id: 'longe', x: 900, y: 0 },
    { id: 'meio', x: 400, y: 0 },
  ];

  it('faz do ponto MAIS DISTANTE do spawn a extração silenciosa', () => {
    const assignments = assignExtractionVariants(points, { x: 0, y: 0 });

    expect(assignments).toEqual([
      { id: 'perto', variant: 'alarm' },
      { id: 'longe', variant: 'silent' },
      { id: 'meio', variant: 'alarm' },
    ]);
  });

  it('com um único ponto, o sinalizador é a variante padrão', () => {
    expect(
      assignExtractionVariants([{ id: 'unico', x: 0, y: 0 }], { x: 0, y: 0 }),
    ).toEqual([{ id: 'unico', variant: 'alarm' }]);
    expect(assignExtractionVariants([], { x: 0, y: 0 })).toEqual([]);
  });

  it('empate de distância mantém o primeiro ponto como silencioso', () => {
    const assignments = assignExtractionVariants(
      [
        { id: 'a', x: 100, y: 0 },
        { id: 'b', x: -100, y: 0 },
      ],
      { x: 0, y: 0 },
    );

    expect(assignments[0]?.variant).toBe('silent');
    expect(assignments[1]?.variant).toBe('alarm');
  });

  it('sem spawn válido cai no último ponto, de forma determinística', () => {
    const assignments = assignExtractionVariants(points, null);

    expect(assignments.map((entry) => entry.variant)).toEqual([
      'alarm',
      'alarm',
      'silent',
    ]);
    expect(assignExtractionVariants(points, null)).toEqual(assignments);
  });
});

describe('WP1.1 — tuning do alarme', () => {
  it('mantém a contagem entre 15 e 20 s e 1–2 ondas leves', () => {
    expect(EXTRACTION_ALARM_CONFIG.alarmDurationMs).toBeGreaterThanOrEqual(
      15_000,
    );
    expect(EXTRACTION_ALARM_CONFIG.alarmDurationMs).toBeLessThanOrEqual(20_000);
    expect(EXTRACTION_ALARM_CONFIG.waveCount).toBeGreaterThanOrEqual(1);
    expect(EXTRACTION_ALARM_CONFIG.waveCount).toBeLessThanOrEqual(2);
    expect(EXTRACTION_ALARM_CONFIG.waveSizes).toHaveLength(
      EXTRACTION_ALARM_CONFIG.waveCount,
    );
    expect(EXTRACTION_ALARM_CONFIG.waveMarksMs).toHaveLength(
      EXTRACTION_ALARM_CONFIG.waveCount,
    );
    expect(EXTRACTION_ALARM_CONFIG.sirenCadenceMs).toBeGreaterThan(0);
    expect(EXTRACTION_ALARM_CONFIG.noiseRadiusPx).toBeGreaterThan(
      RAID_CONFIG.extractionRadiusPx,
    );
  });

  it('P5.9: ondas adiantadas em 3,0 s e 8,5 s (2+2 inimigos) dentro do alarme de 18 s', () => {
    expect(EXTRACTION_ALARM_CONFIG.alarmDurationMs).toBe(18_000);
    expect(EXTRACTION_ALARM_CONFIG.waveMarksMs).toEqual([3_000, 8_500]);
    expect(EXTRACTION_ALARM_CONFIG.waveSizes).toEqual([2, 2]);
  });

  it('marcos de onda são crescentes e anteriores ao fim da contagem', () => {
    const marks = EXTRACTION_ALARM_CONFIG.waveMarksMs;
    for (let index = 1; index < marks.length; index += 1) {
      const previous = marks[index - 1];
      const current = marks[index];
      expect(previous).toBeDefined();
      expect(current).toBeDefined();
      expect(current).toBeGreaterThan(previous ?? 0);
      expect(current).toBeLessThan(EXTRACTION_ALARM_CONFIG.alarmDurationMs);
    }
  });
});

describe('WP1.1 — máquina de estados do alarme', () => {
  function tick(
    state: ReturnType<typeof startAlarmState>,
    totalMs: number,
    stepMs = 250,
  ) {
    let current = state;
    let remaining = totalMs;
    while (remaining > 0) {
      const step = Math.min(stepMs, remaining);
      current = advanceExtraction(current, step);
      remaining -= step;
    }
    return current;
  }

  it('começa em alarm e libera a extração ao fim do total', () => {
    const start = startAlarmState('extraction-a');

    expect(start.phase).toBe('alarm');
    expect(start.variant).toBe('alarm');
    expect(start.totalMs).toBe(EXTRACTION_ALARM_CONFIG.alarmDurationMs);
    expect(start.wave).toBe(0);

    const almost = tick(start, EXTRACTION_ALARM_CONFIG.alarmDurationMs - 250);
    expect(almost.phase).toBe('alarm');
    expect(almost.wave).toBe(EXTRACTION_ALARM_CONFIG.waveCount);

    const ready = advanceExtraction(almost, 250);
    expect(ready.phase).toBe('ready');
    expect(ready.totalMs).toBe(0);
    expect(ready.wave).toBe(EXTRACTION_ALARM_CONFIG.waveCount);
    expect(extractionProgress(ready)).toBe(1);
    expect(extractionRemainingMs(ready)).toBe(0);
  });

  it('libera as ondas exatamente nos marcos e nunca além do configurado', () => {
    const first = EXTRACTION_ALARM_CONFIG.waveMarksMs[0] ?? 0;
    const second = EXTRACTION_ALARM_CONFIG.waveMarksMs[1] ?? 0;

    expect(wavesReleased(first - 1)).toBe(0);
    expect(wavesReleased(first)).toBe(1);
    expect(wavesReleased(second - 1)).toBe(1);
    expect(wavesReleased(second)).toBe(2);
    expect(wavesReleased(Number.MAX_SAFE_INTEGER)).toBe(
      EXTRACTION_ALARM_CONFIG.waveCount,
    );
    expect(wavesReleased(Number.NaN)).toBe(0);
  });

  it('clampa delta grande a 250 ms (anti-salto)', () => {
    const start = startAlarmState('extraction-a');
    const next = advanceExtraction(start, 10_000);

    expect(next.elapsedMs).toBe(250);
    expect(next.phase).toBe('alarm');
  });

  it('dano não altera o estado puro do alarme; a saída da zona também não', () => {
    const start = startAlarmState('extraction-a');
    const half = tick(start, 9_000);

    // O estado não conhece dano/distância: só o tempo o move.
    expect(tick(start, 9_000)).toEqual(half);
    expect(half.phase).toBe('alarm');
    expect(half.elapsedMs).toBe(9_000);
  });

  it('ready → boarding curto e cancelamento volta para ready', () => {
    const ready: ReturnType<typeof startAlarmState> = {
      ...startAlarmState('extraction-a'),
      phase: 'ready',
      elapsedMs: 0,
      totalMs: 0,
      wave: EXTRACTION_ALARM_CONFIG.waveCount,
    };

    const boarding = beginBoarding(ready);
    expect(boarding.phase).toBe('boarding');
    expect(boarding.totalMs).toBe(EXTRACTION_ALARM_CONFIG.boardingChannelMs);

    const almost = tick(boarding, boarding.totalMs - 1);
    expect(isExtractionComplete(almost)).toBe(false);

    const complete = tick(boarding, boarding.totalMs);
    expect(isExtractionComplete(complete)).toBe(true);

    expect(cancelAlarmBoarding(boarding).phase).toBe('ready');
  });

  it('total zero (tuning inválido) conclui imediatamente em vez de travar', () => {
    const zeroAlarm = {
      ...startAlarmState('extraction-a'),
      totalMs: 0,
    };
    expect(advanceExtraction(zeroAlarm, 250).phase).toBe('ready');

    const zeroBoarding = {
      ...startSilentState('extraction-b'),
      totalMs: 0,
    };
    expect(isExtractionComplete(zeroBoarding)).toBe(true);
    expect(extractionProgress(zeroBoarding)).toBe(1);
  });

  it('o canal silencioso usa o total de 3 s do RAID_CONFIG', () => {
    const silent = startSilentState('extraction-b');

    expect(silent.variant).toBe('silent');
    expect(silent.phase).toBe('boarding');
    expect(silent.totalMs).toBe(RAID_CONFIG.extractionChannelMs);

    const done = tick(silent, RAID_CONFIG.extractionChannelMs, 250);
    expect(isExtractionComplete(done)).toBe(true);
    expect(extractionProgress(IDLE_EXTRACTION_RUN_STATE)).toBe(0);
  });
});

describe('WP1.1 — pulso de alerta', () => {
  it('fica entre 0,35 e 1 e é determinístico no tempo', () => {
    for (let ms = 0; ms < 8_000; ms += 37) {
      const value = alarmPulseAlpha(ms);
      expect(value).toBeGreaterThanOrEqual(0.35);
      expect(value).toBeLessThanOrEqual(1);
      expect(alarmPulseAlpha(ms)).toBe(value);
    }
  });

  it('reinicia o pulso na cadência da sirene', () => {
    const cadence = EXTRACTION_ALARM_CONFIG.sirenCadenceMs;
    expect(alarmPulseAlpha(0)).toBeCloseTo(alarmPulseAlpha(cadence), 9);
    expect(alarmPulseAlpha(100)).toBeCloseTo(
      alarmPulseAlpha(cadence + 100),
      9,
    );
  });

  it('entradas inválidas caem no piso do pulso', () => {
    expect(alarmPulseAlpha(Number.NaN)).toBeCloseTo(0.35, 9);
    expect(alarmPulseAlpha(-500)).toBeCloseTo(0.35, 9);
    expect(alarmPulseAlpha(100, 0)).toBeCloseTo(0.35, 9);
  });
});
