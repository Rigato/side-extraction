import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LightingPoint } from '../src/game/systems/LightingSystem';
import {
  EMISSIVE_COLORS,
  LIGHT_ATMOSPHERE_ASSET_KEYS,
  LIGHTING_TUNING,
  fixtureFlicker,
  hashLightId,
  visorColorForFaction,
} from '../src/game/systems/lightingTuning';

interface CatalogEntry {
  readonly available?: boolean;
  readonly path?: string;
}

interface CatalogFile {
  readonly assets: Record<string, CatalogEntry>;
}

const catalog = JSON.parse(
  readFileSync(new URL('../public/assets/asset_catalog.json', import.meta.url), 'utf8'),
) as CatalogFile;

describe('LightingSystem v2 — tuning de RenderTexture e atmosfera', () => {
  it('usa RT em 1/2 resolução, penetração de parede e feixe ADD', () => {
    expect(LIGHTING_TUNING.rtScale).toBe(0.5);
    expect(LIGHTING_TUNING.wallPenetrationPx).toBe(6);
    expect(LIGHTING_TUNING.beamTint).toBe(EMISSIVE_COLORS.beam);
    expect(LIGHTING_TUNING.beamAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.vignetteAlpha).toBeGreaterThan(0);
  });

  it('reserva raios-base e vértices dentro do orçamento do cone', () => {
    expect(LIGHTING_TUNING.coneRayCount).toBe(33);
    expect(LIGHTING_TUNING.maxConeRays).toBeGreaterThan(
      LIGHTING_TUNING.coneRayCount,
    );
    expect(LIGHTING_TUNING.coneRecomputeIntervalMs).toBeLessThanOrEqual(50);
    expect(LIGHTING_TUNING.coneAimEpsilonDeg).toBeLessThan(1);
  });
});

describe('LightingSystem v2 — fallback de textura', () => {
  it('tem as 9 chaves de luz/atmosfera registradas e disponíveis no catálogo', () => {
    const keys = Object.values(LIGHT_ATMOSPHERE_ASSET_KEYS);
    expect(keys).toHaveLength(9);

    for (const key of keys) {
      const entry = catalog.assets[key];
      expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
      expect(entry?.available, `asset indisponível: ${key}`).toBe(true);
      expect(entry?.path, `asset sem path: ${key}`).toMatch(/^assets\/.+\.png$/);
    }
  });
});

describe('LightingSystem v2 — visores por facção', () => {
  it('Scavenger brilha âmbar e Corporate brilha vermelho', () => {
    expect(visorColorForFaction('scavenger')).toBe(EMISSIVE_COLORS.visorAmber);
    expect(visorColorForFaction('corporate')).toBe(EMISSIVE_COLORS.visorRed);
    expect(visorColorForFaction(undefined)).toBe(EMISSIVE_COLORS.visorRed);
  });

  it('LightingPoint aceita cor explícita e facção', () => {
    const point: LightingPoint = {
      id: 'scav-1',
      x: 10,
      y: 20,
      faction: 'scavenger',
      color: EMISSIVE_COLORS.visorAmber,
    };

    expect(point.color).toBe(EMISSIVE_COLORS.visorAmber);
    expect(visorColorForFaction(point.faction)).toBe(EMISSIVE_COLORS.visorAmber);
  });
});

describe('LightingSystem v2 — flicker industrial determinístico', () => {
  it('é estável para o mesmo id/tempo e fica em [0.65, 1]', () => {
    const id = 'fixture-42';
    expect(fixtureFlicker(id, 1234)).toBe(fixtureFlicker(id, 1234));

    for (let ms = 0; ms < 5000; ms += 37) {
      const value = fixtureFlicker(id, ms);
      expect(value).toBeGreaterThanOrEqual(LIGHTING_TUNING.fixtureFlickerMin);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('só ~25% dos ids recebem oscilação (hash), sem Math.random', () => {
    let unstable = 0;
    const sample = 400;
    for (let index = 0; index < sample; index += 1) {
      const id = `fixture-${index}`;
      const values = new Set<number>();
      for (let ms = 0; ms < 4000; ms += 50) {
        values.add(fixtureFlicker(id, ms));
      }
      if (values.size > 1) {
        unstable += 1;
      }
    }

    expect(unstable).toBeGreaterThan(0);
    expect(unstable / sample).toBeLessThan(0.35);
    expect(hashLightId('fixture-1')).toBe(hashLightId('fixture-1'));
  });
});

describe('LightingSystem v2 — luz âmbar do fogo (WP0.3)', () => {
  it('tem tuning de foco de fogo positivo e quente', () => {
    expect(LIGHTING_TUNING.fireLightRadiusPx).toBeGreaterThan(
      LIGHTING_TUNING.visorLightRadiusPx,
    );
    expect(LIGHTING_TUNING.fireHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.fireHoleAlpha).toBeLessThanOrEqual(1);
    expect(LIGHTING_TUNING.fireGlowRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.fireGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.fireTint).toBe(EMISSIVE_COLORS.amber);
  });

  it('os assets de fogo/hazard/fundo do WP0.3 estão disponíveis no catálogo', () => {
    const keys = [
      'prop_barrel_explosive',
      'prop_oil_pool',
      'fx_fire_1',
      'fx_fire_2',
      'fx_fire_3',
      'bg_industrial_pipes',
      'bg_industrial_machinery',
      'bg_industrial_arches',
    ];

    for (const key of keys) {
      const entry = catalog.assets[key];
      expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
      expect(entry?.available, `asset indisponível: ${key}`).toBe(true);
      expect(entry?.path, `asset sem path: ${key}`).toMatch(/^assets\/.+\.png$/);
    }
  });
});
