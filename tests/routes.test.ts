import { describe, expect, it } from 'vitest';
import { resolveMode, SceneKeys } from '../src/shared/routes';

describe('resolveMode', () => {
  it('abre a raid sem query string (default da v0.3)', () => {
    expect(resolveMode('')).toBe('raid');
  });

  it('abre a raid com ?raid=1', () => {
    expect(resolveMode('?raid=1')).toBe('raid');
  });

  it('abre a sala de teste com ?test=1', () => {
    expect(resolveMode('?test=1')).toBe('test');
  });

  it('abre o lab com ?lab=1', () => {
    expect(resolveMode('?lab=1')).toBe('lab');
  });

  it('abre o lab com outros parâmetros presentes', () => {
    expect(resolveMode('?debug=true&lab=1')).toBe('lab');
    expect(resolveMode('?lab=1&foo=bar')).toBe('lab');
  });

  it('dá precedência ao lab quando lab e test estão presentes', () => {
    expect(resolveMode('?lab=1&test=1')).toBe('lab');
  });

  it('ignora valores diferentes de 1', () => {
    expect(resolveMode('?lab=0')).toBe('raid');
    expect(resolveMode('?lab=true')).toBe('raid');
    expect(resolveMode('?lab=')).toBe('raid');
    expect(resolveMode('?lab')).toBe('raid');
    expect(resolveMode('?test=0')).toBe('raid');
    expect(resolveMode('?test=true')).toBe('raid');
    expect(resolveMode('?test=')).toBe('raid');
    expect(resolveMode('?test')).toBe('raid');
  });

  it('abre a raid para query strings sem lab/test', () => {
    expect(resolveMode('?foo=bar')).toBe('raid');
    expect(resolveMode('?seed=42')).toBe('raid');
  });
});

describe('SceneKeys', () => {
  it('define chaves únicas para as quatro cenas', () => {
    const values = Object.values(SceneKeys);
    expect(values).toHaveLength(4);
    expect(new Set(values).size).toBe(values.length);
    expect(SceneKeys.Raid).toBe('RaidScene');
  });
});
