import { describe, expect, it } from 'vitest';
import {
  ANOMALIES_OVERRIDE_PARAM,
  ENABLE_ANOMALIES,
  areAnomaliesEnabled,
} from '../src/shared/features';

describe('WP4.3 — feature flag de anomalias', () => {
  it('é DESLIGADA por padrão', () => {
    expect(ENABLE_ANOMALIES).toBe(false);
    expect(areAnomaliesEnabled('')).toBe(false);
    expect(areAnomaliesEnabled('?seed=42')).toBe(false);
    expect(areAnomaliesEnabled('?raid=1&test=1')).toBe(false);
  });

  it('?anomalies=1 religa a flag', () => {
    expect(areAnomaliesEnabled('?anomalies=1')).toBe(true);
    expect(areAnomaliesEnabled('?seed=42&anomalies=1')).toBe(true);
  });

  it('ignora valores diferentes de 1 e nomes parecidos', () => {
    expect(areAnomaliesEnabled('?anomalies=0')).toBe(false);
    expect(areAnomaliesEnabled('?anomalies=true')).toBe(false);
    expect(areAnomaliesEnabled('?anomalies=')).toBe(false);
    expect(areAnomaliesEnabled('?anomalies')).toBe(false);
    expect(areAnomaliesEnabled('?anomaly=1')).toBe(false);
  });

  it('usa o nome canônico do parâmetro', () => {
    expect(ANOMALIES_OVERRIDE_PARAM).toBe('anomalies');
  });
});
