import { describe, expect, it } from 'vitest';
import {
  isBiomeUnlockBypass,
  parseBiome,
  resolveMode,
  resolveRaidBiome,
  sceneForCommand,
  sceneKeyForMode,
  SceneKeys,
} from '../src/shared/routes';

describe('resolveMode', () => {
  it('WP4.1: abre o Menu Principal sem query string (boot padrão)', () => {
    expect(resolveMode('')).toBe('menu');
    expect(sceneKeyForMode('menu')).toBe('MenuScene');
  });

  it('abre a raid com ?raid=1', () => {
    expect(resolveMode('?raid=1')).toBe('raid');
  });

  it('mantém ?seed / ?biome como rotas diretas de raid (smoke/QA)', () => {
    expect(resolveMode('?seed=42')).toBe('raid');
    expect(resolveMode('?biome=mall')).toBe('raid');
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

  it('ignora valores diferentes de 1 (cai no menu padrão)', () => {
    expect(resolveMode('?lab=0')).toBe('menu');
    expect(resolveMode('?lab=true')).toBe('menu');
    expect(resolveMode('?lab=')).toBe('menu');
    expect(resolveMode('?lab')).toBe('menu');
    expect(resolveMode('?test=0')).toBe('menu');
    expect(resolveMode('?test=true')).toBe('menu');
    expect(resolveMode('?test=')).toBe('menu');
    expect(resolveMode('?test')).toBe('menu');
  });

  it('abre o menu para query strings sem função de rota', () => {
    expect(resolveMode('?foo=bar')).toBe('menu');
  });

  it('abre a Base 2D com ?base=1 (WP3.1) e ignora valores diferentes de 1', () => {
    expect(resolveMode('?base=1')).toBe('base');
    expect(resolveMode('?base=1&foo=bar')).toBe('base');
    expect(resolveMode('?base=0')).toBe('menu');
    expect(resolveMode('?base=true')).toBe('menu');
    expect(resolveMode('?base=')).toBe('menu');
    expect(resolveMode('?base')).toBe('menu');
    // Precedência: lab > base > test > raid.
    expect(resolveMode('?lab=1&base=1&test=1')).toBe('lab');
    expect(resolveMode('?base=1&test=1')).toBe('base');
  });

  it('abre a Arena direto com ?arena=1 (WP3.3) com precedência lab > arena > base', () => {
    expect(resolveMode('?arena=1')).toBe('arena');
    expect(resolveMode('?arena=1&seed=7')).toBe('arena');
    expect(resolveMode('?arena=0')).toBe('menu');
    expect(resolveMode('?arena=true')).toBe('menu');
    expect(resolveMode('?arena=1&base=1&test=1')).toBe('arena');
    expect(resolveMode('?lab=1&arena=1')).toBe('lab');
    expect(sceneKeyForMode('arena')).toBe('ArenaScene');
  });
});

describe('parseBiome / resolveRaidBiome (WP2.3/C1b)', () => {
  it('lê ?biome=mall|metro|labs|industrial', () => {
    expect(parseBiome('?biome=industrial')).toBe('industrial');
    expect(parseBiome('?biome=mall')).toBe('mall');
    expect(parseBiome('?biome=metro')).toBe('metro');
    expect(parseBiome('?biome=labs')).toBe('labs');
    expect(parseBiome('?seed=42&biome=labs&debug=true')).toBe('labs');
  });

  it('cai em industrial para ausente ou valor inválido', () => {
    expect(parseBiome('')).toBe('industrial');
    expect(parseBiome('?seed=42')).toBe('industrial');
    expect(parseBiome('?biome=')).toBe('industrial');
    expect(parseBiome('?biome=unknown')).toBe('industrial');
    expect(parseBiome('?biome=MALL')).toBe('industrial');
  });

  it('resolve na ordem cmd:startRun.biome → ?biome= → industrial', () => {
    expect(resolveRaidBiome('labs', '?biome=mall')).toBe('labs');
    expect(resolveRaidBiome('industrial', '?biome=mall')).toBe('industrial');
    expect(resolveRaidBiome(undefined, '?biome=mall')).toBe('mall');
    expect(resolveRaidBiome('invalid', '?biome=metro')).toBe('metro');
    expect(resolveRaidBiome(undefined, '')).toBe('industrial');
    expect(resolveRaidBiome(undefined, '?biome=nope')).toBe('industrial');
    expect(resolveRaidBiome(null, '?biome=nope')).toBe('industrial');
  });

  it('?test=1 continua resolvendo o modo de teste', () => {
    expect(resolveMode('?test=1')).toBe('test');
    expect(resolveMode('?test=1&biome=mall')).toBe('test');
  });
});

describe('isBiomeUnlockBypass (WP2.3)', () => {
  it('libera tudo no modo teste e com ?biome=', () => {
    expect(isBiomeUnlockBypass('?test=1')).toBe(true);
    expect(isBiomeUnlockBypass('?test=1&biome=mall')).toBe(true);
    expect(isBiomeUnlockBypass('?biome=mall')).toBe(true);
    expect(isBiomeUnlockBypass('?seed=42&biome=labs')).toBe(true);
  });

  it('fluxo normal permanece com as regras de desbloqueio', () => {
    expect(isBiomeUnlockBypass('')).toBe(false);
    expect(isBiomeUnlockBypass('?raid=1')).toBe(false);
    expect(isBiomeUnlockBypass('?seed=42')).toBe(false);
    expect(isBiomeUnlockBypass('?lab=1')).toBe(false);
  });
});

describe('SceneKeys', () => {
  it('define chaves únicas para as sete cenas (inclui MenuScene, Base e Arena)', () => {
    const values = Object.values(SceneKeys);
    expect(values).toHaveLength(7);
    expect(new Set(values).size).toBe(values.length);
    expect(SceneKeys.Raid).toBe('RaidScene');
    expect(SceneKeys.Base).toBe('BaseScene');
    expect(SceneKeys.Arena).toBe('ArenaScene');
  });

  it('mapeia o modo de boot para a cena inicial', () => {
    expect(sceneKeyForMode('base')).toBe('BaseScene');
    expect(sceneKeyForMode('raid')).toBe('RaidScene');
    expect(sceneKeyForMode('test')).toBe('TestRoomScene');
    expect(sceneKeyForMode('lab')).toBe('LabScene');
    expect(sceneKeyForMode('arena')).toBe('ArenaScene');
  });

  it('contrato de transição: cmd:goToBase → BaseScene e cmd:startRun → RaidScene', () => {
    expect(sceneForCommand('cmd:goToBase')).toBe('BaseScene');
    expect(sceneForCommand('cmd:startRun')).toBe('RaidScene');
  });
});
