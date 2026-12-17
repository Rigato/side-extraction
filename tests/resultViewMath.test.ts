import { describe, expect, it } from 'vitest';
import {
  CLOCK_CRITICAL_MS,
  CLOCK_WARN_MS,
  PX_PER_METER,
  RESULT_DEATH_POLICY_NOTE,
  RESULT_KILLS_LABEL,
  clockTone,
  formatElapsedMs,
  formatProximityMeters,
  formatSeed,
  groupLostRows,
  lostTotalQuantity,
  resultCauseLabel,
  resultDeathPolicyNote,
  resultEyebrow,
  resultHeadline,
  resultKitNotice,
  resultSubheadline,
} from '../src/ui/raid/resultViewMath';
import { RUN_STATS_DEAD, RUN_STATS_EXTRACTED } from './fixtures/etapa3';

describe('resultViewMath — tempo', () => {
  it('formata zero como 00:00', () => {
    expect(formatElapsedMs(0)).toBe('00:00');
    expect(formatElapsedMs(999)).toBe('00:00');
  });

  it('trunca segundos (59_999 ainda é 00:59)', () => {
    expect(formatElapsedMs(59_999)).toBe('00:59');
    expect(formatElapsedMs(60_000)).toBe('01:00');
  });

  it('formata minutos e segundos (90_000 = 01:30)', () => {
    expect(formatElapsedMs(90_000)).toBe('01:30');
    expect(formatElapsedMs(359_999)).toBe('05:59');
  });

  it('permite minutos acima de 99 (3_600_000 = 60:00)', () => {
    expect(formatElapsedMs(3_600_000)).toBe('60:00');
    expect(formatElapsedMs(6_000_000)).toBe('100:00');
  });

  it('normaliza negativos e entradas não finitas para 00:00', () => {
    expect(formatElapsedMs(-500)).toBe('00:00');
    expect(formatElapsedMs(Number.NaN)).toBe('00:00');
    expect(formatElapsedMs(Number.POSITIVE_INFINITY)).toBe('00:00');
  });
});

describe('resultViewMath — seed', () => {
  it('formata a seed como hex de 8 dígitos', () => {
    expect(formatSeed(4242)).toBe('0x00001092');
    expect(formatSeed(0xdeadbeef)).toBe('0xDEADBEEF');
  });

  it('normaliza zero, máximo uint32 e frações', () => {
    expect(formatSeed(0)).toBe('0x00000000');
    expect(formatSeed(0xffffffff)).toBe('0xFFFFFFFF');
    expect(formatSeed(3.7)).toBe('0x00000003');
  });

  it('normaliza negativos e entradas não finitas', () => {
    expect(formatSeed(-1)).toBe('0xFFFFFFFF');
    expect(formatSeed(Number.NaN)).toBe('0x00000000');
    expect(formatSeed(Number.POSITIVE_INFINITY)).toBe('0x00000000');
  });
});

describe('resultViewMath — distância de extração', () => {
  it('usa 1 tile (48 px) como 1 metro de apresentação', () => {
    expect(PX_PER_METER).toBe(48);
    expect(formatProximityMeters(0)).toBe('0.0 m');
    expect(formatProximityMeters(24)).toBe('0.5 m');
    expect(formatProximityMeters(240)).toBe('5.0 m');
  });

  it('arredonda distâncias maiores para inteiro', () => {
    expect(formatProximityMeters(480)).toBe('10 m');
    expect(formatProximityMeters(960)).toBe('20 m');
  });

  it('devolve — para entradas inválidas ou negativas', () => {
    expect(formatProximityMeters(-1)).toBe('—');
    expect(formatProximityMeters(Number.NaN)).toBe('—');
  });
});

describe('resultViewMath — loot perdido', () => {
  it('agrupa por defId somando quantidades', () => {
    const rows = groupLostRows([
      { defId: 'loot_scrap', name: 'Sucata', quantity: 2 },
      { defId: 'ammo_9mm', name: 'Munição 9mm', quantity: 30 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 3 },
    ]);

    expect(rows).toEqual([
      { defId: 'ammo_9mm', name: 'Munição 9mm', quantity: 30 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 5 },
    ]);
  });

  it('ordena por nome e usa defId como desempate', () => {
    const rows = groupLostRows([
      { defId: 'z_item', name: 'Igual', quantity: 1 },
      { defId: 'a_item', name: 'Igual', quantity: 2 },
      { defId: 'b_item', name: 'Antes', quantity: 4 },
    ]);

    expect(rows.map((row) => row.defId)).toEqual(['b_item', 'a_item', 'z_item']);
  });

  it('aceita lista vazia, null e undefined', () => {
    expect(groupLostRows([])).toEqual([]);
    expect(groupLostRows(null)).toEqual([]);
    expect(groupLostRows(undefined)).toEqual([]);
  });

  it('não muta a lista de entrada', () => {
    const input = [
      { defId: 'loot_scrap', name: 'Sucata', quantity: 2 },
      { defId: 'loot_scrap', name: 'Sucata', quantity: 3 },
    ];
    const snapshot = input.map((entry) => ({ ...entry }));

    groupLostRows(input);

    expect(input).toEqual(snapshot);
  });

  it('funciona com as fixtures de RunStats', () => {
    expect(groupLostRows(RUN_STATS_DEAD.lost)).toEqual([
      { defId: 'loot_scrap', name: 'Sucata', quantity: 2 },
    ]);
    expect(groupLostRows(RUN_STATS_EXTRACTED.lost)).toEqual([]);
  });

  it('soma o total de quantidades perdidas', () => {
    expect(
      lostTotalQuantity([
        { defId: 'a', name: 'A', quantity: 2 },
        { defId: 'b', name: 'B', quantity: 3 },
      ]),
    ).toBe(5);
    expect(lostTotalQuantity(RUN_STATS_DEAD.lost)).toBe(2);
    expect(lostTotalQuantity(null)).toBe(0);
  });
});

describe('resultViewMath — faixa do relógio', () => {
  it('mantém normal acima de 3:00', () => {
    expect(CLOCK_WARN_MS).toBe(180_000);
    expect(clockTone(900_000)).toBe('normal');
    expect(clockTone(180_001)).toBe('normal');
  });

  it('entra em warn exatamente em 3:00 e permanece acima de 0:30', () => {
    expect(clockTone(180_000)).toBe('warn');
    expect(clockTone(30_001)).toBe('warn');
  });

  it('entra em critical exatamente em 0:30', () => {
    expect(CLOCK_CRITICAL_MS).toBe(30_000);
    expect(clockTone(30_000)).toBe('critical');
    expect(clockTone(0)).toBe('critical');
  });

  it('trata tempo negativo como critical e não finito como normal', () => {
    expect(clockTone(-1)).toBe('critical');
    expect(clockTone(Number.NaN)).toBe('normal');
    expect(clockTone(Number.POSITIVE_INFINITY)).toBe('normal');
  });
});

describe('resultViewMath — textos do resultado', () => {
  it('tem cabeçalho por outcome', () => {
    expect(resultHeadline('extracted')).toBe('EXTRAÍDO');
    expect(resultHeadline('dead')).toBe('OPERADOR MORTO');
    expect(resultHeadline(RUN_STATS_EXTRACTED.outcome)).toBe('EXTRAÍDO');
    expect(resultHeadline(RUN_STATS_DEAD.outcome)).toBe('OPERADOR MORTO');
  });

  it('tem sub-cabeçalho por causa', () => {
    expect(resultSubheadline('extraction')).toBe(
      'SINAL CONFIRMADO — MOCHILA PRESERVADA',
    );
    expect(resultSubheadline('killed')).toBe(
      'SINAL PERDIDO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO',
    );
    expect(resultSubheadline('timeout')).toBe(
      'TEMPO ESGOTADO — MOCHILA E CINTO PERDIDOS · EQUIPAMENTO DANIFICADO',
    );
  });

  it('avisa que mochila e cinto foram perdidos e concede Pochete anti-softlock só em morte/timeout', () => {
    const notice =
      'MOCHILA E CINTO PERDIDOS — SEM REPOSIÇÃO AUTOMÁTICA; SEM MOCHILA, O EQUIPAMENTO BÁSICO CONCEDE 1× POCHETE DE MOCHILA (ANTI-SOFTLOCK)';

    expect(resultKitNotice('killed')).toBe(notice);
    expect(resultKitNotice('timeout')).toBe(notice);
    expect(resultKitNotice('extraction')).toBeNull();
    expect(resultKitNotice(RUN_STATS_DEAD.cause)).toBe(notice);
    expect(resultKitNotice(RUN_STATS_EXTRACTED.cause)).toBeNull();
    expect(notice).not.toContain('KIT PADRÃO RESTAURADO');
    expect(notice).toContain('1× POCHETE DE MOCHILA');
  });

  it('expõe a política de morte P5.10 só em morte/timeout', () => {
    expect(RESULT_DEATH_POLICY_NOTE).toBe(
      'MORTE/ABANDONO: MOCHILA E CINTO EQUIPADOS (+ CONTEÚDOS) SÃO SEMPRE PERDIDOS; ARMADURA E CAPACETE TÊM 45% DE CHANCE DE PERDA; ARMAS EQUIPADAS NUNCA SÃO PERDIDAS; EQUIPAMENTO PRESERVADO (ARMAS, ARMADURA E CAPACETE SOBREVIVENTES) SOFRE 20%–60% DE DANO NA DURABILIDADE; STASH E COFRE PET PRESERVADOS.',
    );
    expect(resultDeathPolicyNote('killed')).toBe(RESULT_DEATH_POLICY_NOTE);
    expect(resultDeathPolicyNote('timeout')).toBe(RESULT_DEATH_POLICY_NOTE);
    expect(resultDeathPolicyNote('extraction')).toBeNull();
    expect(resultDeathPolicyNote(RUN_STATS_DEAD.cause)).toBe(
      RESULT_DEATH_POLICY_NOTE,
    );
    expect(resultDeathPolicyNote(RUN_STATS_EXTRACTED.cause)).toBeNull();
    expect(RESULT_DEATH_POLICY_NOTE).toContain('45% DE CHANCE DE PERDA');
    expect(RESULT_DEATH_POLICY_NOTE).toContain('20%–60% DE DANO');
    expect(RESULT_DEATH_POLICY_NOTE).toContain('ARMAS EQUIPADAS NUNCA SÃO PERDIDAS');
    expect(RESULT_DEATH_POLICY_NOTE).toContain('STASH E COFRE PET PRESERVADOS');
  });

  it('tem linha de sinal por outcome', () => {
    expect(resultEyebrow('extracted')).toBe('SIGNAL CONFIRMED');
    expect(resultEyebrow('dead')).toBe('SIGNAL LOST');
  });

  it('tem rótulo curto por causa', () => {
    expect(resultCauseLabel('extraction')).toBe('EXTRAÇÃO');
    expect(resultCauseLabel('killed')).toBe('ABATIDO');
    expect(resultCauseLabel('timeout')).toBe('TEMPO ESGOTADO');
  });

  it('rotula baixas como mortes do setor, não do jogador', () => {
    expect(RESULT_KILLS_LABEL).toBe('BAIXAS NO SETOR');
  });
});
