import { describe, expect, it } from 'vitest';
import { resolveMode, SceneKeys } from '../src/shared/routes';

describe('resolveMode', () => {
  it('abre a sala de teste sem query string', () => {
    expect(resolveMode('')).toBe('test');
  });

  it('abre o lab com ?lab=1', () => {
    expect(resolveMode('?lab=1')).toBe('lab');
  });

  it('abre o lab com outros parâmetros presentes', () => {
    expect(resolveMode('?debug=true&lab=1')).toBe('lab');
    expect(resolveMode('?lab=1&foo=bar')).toBe('lab');
  });

  it('ignora valores diferentes de 1', () => {
    expect(resolveMode('?lab=0')).toBe('test');
    expect(resolveMode('?lab=true')).toBe('test');
    expect(resolveMode('?lab=')).toBe('test');
    expect(resolveMode('?lab')).toBe('test');
  });

  it('abre a sala de teste para query strings sem lab', () => {
    expect(resolveMode('?foo=bar')).toBe('test');
  });
});

describe('SceneKeys', () => {
  it('define chaves únicas para as três cenas', () => {
    const values = Object.values(SceneKeys);
    expect(values).toHaveLength(3);
    expect(new Set(values).size).toBe(values.length);
  });
});
