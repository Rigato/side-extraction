import { describe, expect, it } from 'vitest';
import {
  DUCK_ATTACK_MS,
  DUCK_DB,
  DUCK_RELEASE_MS,
  DEFAULT_AUDIO_SETTINGS,
  SFX_KEYS,
  SFX_VARIATION,
  approachGain,
  clamp01,
  dbToGain,
  duckTargetForMode,
  duckTauMs,
  formatSliderDb,
  gainToDb,
  parseAudioSettings,
  pitchRatioFromSemitones,
  serializeAudioSettings,
  sliderToDb,
  sliderToGain,
  smoothDuckGain,
  variationForKey,
  volumeScaleFromDb,
} from '../src/shared/audio';
import { mulberry32 } from '../src/shared/rng';
import {
  SFX_RECIPES,
  getSfxDuration,
} from '../src/game/audio/proceduralSfx';

describe('curvas de volume (slider 0..1 → ganho/dB)', () => {
  it('quadra o slider para espalhar a mudança audível pelo curso', () => {
    expect(sliderToGain(0)).toBe(0);
    expect(sliderToGain(0.5)).toBeCloseTo(0.25, 10);
    expect(sliderToGain(1)).toBe(1);
  });

  it('clampa entradas inválidas', () => {
    expect(sliderToGain(-1)).toBe(0);
    expect(sliderToGain(2)).toBe(1);
    expect(sliderToGain(Number.NaN)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('converte ganho para dB e vice-versa', () => {
    expect(gainToDb(1)).toBe(0);
    expect(gainToDb(0)).toBe(-Infinity);
    expect(gainToDb(-0.5)).toBe(-Infinity);
    expect(gainToDb(0.5)).toBeCloseTo(-6.0206, 3);
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6.0206)).toBeCloseTo(0.5, 4);
    expect(dbToGain(-Infinity)).toBe(0);
  });

  it('sliderToDb acompanha a curva quadrática', () => {
    expect(sliderToDb(1)).toBe(0);
    expect(sliderToDb(0)).toBe(-Infinity);
    expect(sliderToDb(0.5)).toBeCloseTo(gainToDb(0.25), 10);
  });

  it('formata o dB para a UI e trata o silêncio', () => {
    expect(formatSliderDb(1)).toBe('0.0 dB');
    expect(formatSliderDb(0)).toBe('-∞ dB');
    expect(formatSliderDb(0.5, 1)).toBe(`${sliderToDb(0.5).toFixed(1)} dB`);
  });
});

describe('ducking da ambiência em overlays', () => {
  it('só o modo game fica sem duck', () => {
    expect(duckTargetForMode('game')).toBe(1);
    const ducked = dbToGain(DUCK_DB);
    expect(ducked).toBeGreaterThan(0.3);
    expect(ducked).toBeLessThan(0.33);

    for (const mode of ['inventory', 'container', 'dead', 'result', 'base'] as const) {
      expect(duckTargetForMode(mode)).toBeCloseTo(ducked, 10);
    }
  });

  it('usa ataque curto ao abrir e release longo ao fechar', () => {
    expect(duckTauMs(dbToGain(DUCK_DB))).toBe(DUCK_ATTACK_MS);
    expect(duckTauMs(1)).toBe(DUCK_RELEASE_MS);
    expect(DUCK_ATTACK_MS).toBeLessThan(DUCK_RELEASE_MS);
  });

  it('aproxima exponencialmente sem overshoot', () => {
    const target = duckTargetForMode('inventory');
    let level = 1;

    for (let step = 0; step < 200; step += 1) {
      const next = smoothDuckGain(level, target, 16);
      expect(next).toBeLessThanOrEqual(level);
      expect(next).toBeGreaterThanOrEqual(target);
      level = next;
    }

    expect(level).toBeCloseTo(target, 4);
  });

  it('release volta a 1 sem passar do alvo', () => {
    let level = duckTargetForMode('base');
    for (let step = 0; step < 400; step += 1) {
      const next = smoothDuckGain(level, 1, 16);
      expect(next).toBeGreaterThanOrEqual(level);
      expect(next).toBeLessThanOrEqual(1);
      level = next;
    }
    expect(level).toBeCloseTo(1, 4);
  });

  it('approachGain trata dt/tau inválidos sem explodir', () => {
    expect(approachGain(0.4, 0.8, 0, 100)).toBe(0.4);
    expect(approachGain(0.4, 0.8, -10, 100)).toBe(0.4);
    expect(approachGain(0.4, 0.8, 100, 0)).toBeGreaterThan(0.4);
    expect(approachGain(Number.NaN, 0.3, 10, 100)).toBeCloseTo(0.3, 10);
  });
});

describe('variação determinística de SFX', () => {
  it('cobre todas as chaves do catálogo', () => {
    for (const key of SFX_KEYS) {
      expect(SFX_VARIATION[key]).toBeDefined();
    }
  });

  it('mesma seed ⇒ mesma variação', () => {
    for (const key of ['pistol_shot', 'footstep_heavy', 'ui_click'] as const) {
      const first = variationForKey(key, mulberry32(1234));
      const second = variationForKey(key, mulberry32(1234));
      expect(first).toEqual(second);
    }
  });

  it('mantém pitch/volume/pan dentro da faixa configurada', () => {
    const rng = mulberry32(9);

    for (let index = 0; index < 120; index += 1) {
      for (const key of SFX_KEYS) {
        const cfg = SFX_VARIATION[key];
        const variation = variationForKey(key, rng);
        const maxPitch = pitchRatioFromSemitones(cfg.semitones);
        const minPitch = pitchRatioFromSemitones(-cfg.semitones);
        const maxVolume = volumeScaleFromDb(cfg.volumeDb);
        const minVolume = volumeScaleFromDb(-cfg.volumeDb);

        expect(variation.pitch).toBeGreaterThanOrEqual(minPitch - 1e-12);
        expect(variation.pitch).toBeLessThanOrEqual(maxPitch + 1e-12);
        expect(variation.volume).toBeGreaterThanOrEqual(minVolume - 1e-12);
        expect(variation.volume).toBeLessThanOrEqual(maxVolume + 1e-12);
        expect(Math.abs(variation.pan)).toBeLessThanOrEqual(cfg.pan + 1e-12);
      }
    }
  });

  it('converte semitons em razão de frequência', () => {
    expect(pitchRatioFromSemitones(0)).toBe(1);
    expect(pitchRatioFromSemitones(12)).toBeCloseTo(2, 10);
    expect(pitchRatioFromSemitones(-12)).toBeCloseTo(0.5, 10);
    expect(pitchRatioFromSemitones(Number.NaN)).toBe(1);
  });
});

describe('persistência de configurações de áudio', () => {
  it('serializa e relê os três campos', () => {
    const raw = serializeAudioSettings({ muted: true, sfx: 0.35, ambience: 0.9 });
    expect(parseAudioSettings(raw)).toEqual({
      muted: true,
      sfx: 0.35,
      ambience: 0.9,
    });
  });

  it('clampa volumes fora de 0..1 ao ler', () => {
    const parsed = parseAudioSettings(
      JSON.stringify({ v: 1, muted: false, sfx: 4, ambience: -2 }),
    );
    expect(parsed.sfx).toBe(1);
    expect(parsed.ambience).toBe(0);
  });

  it('entrada ausente/corrompida cai no default', () => {
    expect(parseAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('{oops')).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(parseAudioSettings('42')).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('campos parciais/inválidos usam o default por campo', () => {
    const parsed = parseAudioSettings(
      JSON.stringify({ muted: 'sim', sfx: Number.NaN }),
    );
    expect(parsed.muted).toBe(DEFAULT_AUDIO_SETTINGS.muted);
    expect(parsed.sfx).toBe(DEFAULT_AUDIO_SETTINGS.sfx);
    expect(parsed.ambience).toBe(DEFAULT_AUDIO_SETTINGS.ambience);
  });
});

describe('WP2.3/C2 — chaves procedurais dos hazards de bioma', () => {
  const NEW_KEYS = ['water_shock', 'gas_hiss', 'glass_break'] as const;

  it('as 3 chaves estão no catálogo e têm variação configurada', () => {
    for (const key of NEW_KEYS) {
      expect(SFX_KEYS).toContain(key);
      expect(SFX_VARIATION[key]).toBeDefined();
      expect(SFX_VARIATION[key].semitones).toBeGreaterThan(0);
    }
  });

  it('cada chave tem receita procedural não vazia e duração curta', () => {
    for (const key of NEW_KEYS) {
      const recipe = SFX_RECIPES[key];
      expect(recipe, key).toBeDefined();
      expect(recipe.tones.length + recipe.noises.length, key).toBeGreaterThan(0);
      const duration = getSfxDuration(key);
      expect(duration, key).toBeGreaterThan(0.05);
      expect(duration, key).toBeLessThan(1.5);
    }
  });

  it('a variação determinística é finita para as novas chaves', () => {
    for (const key of NEW_KEYS) {
      const variation = variationForKey(key, mulberry32(42));
      expect(Number.isFinite(variation.pitch)).toBe(true);
      expect(variation.pitch).toBeGreaterThan(0);
      expect(Number.isFinite(variation.volume)).toBe(true);
      expect(variation.volume).toBeGreaterThan(0);
      expect(Math.abs(variation.pan)).toBeLessThanOrEqual(1);
    }
  });
});
