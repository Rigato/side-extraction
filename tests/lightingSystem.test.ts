import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AssetEntry } from '../src/shared/assets';
import type {
  LightingPoint,
  LightingSystemOptions,
} from '../src/game/systems/LightingSystem';
import {
  BIOME_HAZARD_LIGHT_TINTS,
  hazardLightPointFor,
} from '../src/shared/biomeHazardMath';
import {
  EMISSIVE_COLORS,
  LIGHT_ATMOSPHERE_ASSET_KEYS,
  LIGHTING_TUNING,
  alarmColorForProgress,
  effectiveDarknessAlpha,
  fixtureFlicker,
  hashLightId,
  mixColor,
  visorColorForFaction,
} from '../src/game/systems/lightingTuning';
import {
  ambientDarknessAlpha,
  ambientFogRangeScale,
  ambientLightFactor,
} from '../src/shared/ambientLightingMath';
import {
  DANGER_PHASE_TUNING,
  emergencyDarknessAlpha,
  emergencyPulseAlpha,
  type DangerPhase,
} from '../src/shared/dangerPhase';
import { settingsStore } from '../src/shared/settings';
import {
  EXTRACTION_ALARM_CONFIG,
  alarmPulseAlpha,
} from '../src/shared/extractionAlarm';
import { silentTriggerPulseAlpha } from '../src/shared/silentExtractionMath';

interface CatalogFile {
  readonly assets: Record<string, AssetEntry>;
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

describe('WP1.2 — flicker e emergência por fase de perigo', () => {
  const SAMPLE_IDS = Array.from({ length: 60 }, (_, index) => `fixture-${index}`);

  function floorOf(phase: DangerPhase): number {
    let floor = 1;
    for (const id of SAMPLE_IDS) {
      for (let ms = 0; ms < 12_000; ms += 25) {
        floor = Math.min(floor, fixtureFlicker(id, ms, phase));
      }
    }
    return floor;
  }

  it('mantém a fase 1 no tuning da v0.4 (piso 0.65 e ~25% instáveis)', () => {
    expect(DANGER_PHASE_TUNING[1].flicker.min).toBe(0.65);
    expect(LIGHTING_TUNING.fixtureFlickerMin).toBe(
      DANGER_PHASE_TUNING[1].flicker.min,
    );
    expect(floorOf(1)).toBeGreaterThanOrEqual(0.65 - 1e-9);
  });

  it('fase 2 e fase 3 piscam mais fundo e mais frequentemente', () => {
    const floorOne = floorOf(1);
    const floorTwo = floorOf(2);
    const floorThree = floorOf(3);

    expect(floorTwo).toBeLessThan(floorOne);
    expect(floorTwo).toBeLessThanOrEqual(0.45);
    expect(floorThree).toBeLessThan(floorTwo);
    expect(floorThree).toBeLessThanOrEqual(0.25);
    expect(floorThree).toBeGreaterThanOrEqual(
      DANGER_PHASE_TUNING[3].flicker.min - 1e-9,
    );

    function unstableCount(phase: DangerPhase): number {
      let unstable = 0;
      for (const id of SAMPLE_IDS) {
        const values = new Set<number>();
        for (let ms = 0; ms < 8_000; ms += 50) {
          values.add(fixtureFlicker(id, ms, phase));
        }
        if (values.size > 1) {
          unstable += 1;
        }
      }
      return unstable;
    }

    expect(unstableCount(3)).toBeGreaterThan(unstableCount(1));
    expect(unstableCount(3)).toBeGreaterThan(unstableCount(2));
  });

  it('é determinística para o mesmo id/tempo/fase e default é a fase 1', () => {
    for (const id of SAMPLE_IDS) {
      const value = fixtureFlicker(id, 1_234, 3);
      expect(fixtureFlicker(id, 1_234, 3)).toBe(value);
      expect(fixtureFlicker(id, 1_234)).toBe(
        fixtureFlicker(id, 1_234, 1),
      );
    }
  });

  it('liga o pulso de emergência e o escurecimento só na fase 3', () => {
    expect(LIGHTING_TUNING.emergencyOverlayAlpha).toBeGreaterThan(0);

    for (let ms = 0; ms < 4_000; ms += 100) {
      expect(emergencyPulseAlpha(ms, 1)).toBe(0);
      expect(emergencyPulseAlpha(ms, 2)).toBe(0);
    }

    let peak = 0;
    for (let ms = 0; ms < 4_000; ms += 25) {
      peak = Math.max(peak, emergencyPulseAlpha(ms, 3));
    }
    expect(peak).toBeGreaterThan(0);

    expect(emergencyDarknessAlpha(LIGHTING_TUNING.darknessAlpha, 1)).toBe(
      LIGHTING_TUNING.darknessAlpha,
    );
    expect(emergencyDarknessAlpha(LIGHTING_TUNING.darknessAlpha, 3)).toBeGreaterThan(
      LIGHTING_TUNING.darknessAlpha,
    );
  });
});

describe('WP1.1 — pulso ciano/âmbar do sinalizador de extração', () => {
  it('tem os dois PNGs de terminal registrados e disponíveis no catálogo', () => {
    const keys = [
      'prop_extraction_terminal_idle',
      'prop_extraction_terminal_active',
    ];

    for (const key of keys) {
      const entry = catalog.assets[key];
      expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
      expect(entry?.available, `asset indisponível: ${key}`).toBe(true);
      expect(entry?.width).toBe(36);
      expect(entry?.height).toBe(56);
      expect(entry?.pixelDensity).toBe(3);
      expect(entry?.pivot).toEqual({ x: 18, y: 56 });
    }
  });

  it('preserva o ciano no início, vira âmbar no fim e nunca sai da paleta', () => {
    expect(alarmColorForProgress(0)).toBe(EMISSIVE_COLORS.cyan);
    expect(alarmColorForProgress(1)).toBe(EMISSIVE_COLORS.amber);

    const middle = alarmColorForProgress(0.5);
    expect(middle).not.toBe(EMISSIVE_COLORS.cyan);
    expect(middle).not.toBe(EMISSIVE_COLORS.amber);
    expect(mixColor(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });

  it('clampa a mistura e a cor para entradas inválidas', () => {
    expect(mixColor(0x000000, 0xffffff, -1)).toBe(0x000000);
    expect(mixColor(0x000000, 0xffffff, 2)).toBe(0xffffff);
    expect(mixColor(0x000000, 0xffffff, Number.NaN)).toBe(0x000000);
    expect(alarmColorForProgress(Number.NaN)).toBe(EMISSIVE_COLORS.cyan);
  });

  it('o novo provider de alarme tem raio/alpha de tuning positivos', () => {
    expect(LIGHTING_TUNING.alarmLightRadiusPx).toBeGreaterThan(
      LIGHTING_TUNING.terminalLightRadiusPx,
    );
    expect(LIGHTING_TUNING.alarmHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.alarmHoleAlpha).toBeLessThanOrEqual(1);
    expect(LIGHTING_TUNING.alarmGlowAlpha).toBeGreaterThan(0);
  });

  it('o pulso de luz usa a mesma cadência da sirene do alarme', () => {
    const cadence = EXTRACTION_ALARM_CONFIG.sirenCadenceMs;
    expect(cadence).toBeGreaterThan(0);

    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (let ms = 0; ms < cadence * 2; ms += 25) {
      const value = alarmPulseAlpha(ms, cadence);
      min = Math.min(min, value);
      max = Math.max(max, value);
    }

    expect(min).toBeGreaterThanOrEqual(0.35 - 1e-9);
    expect(max).toBeLessThanOrEqual(1);
    expect(max - min).toBeGreaterThan(0.4);
  });
});

describe('WP2.2 — provider de anomalias na iluminação', () => {
  it('tem tuning positivo e cores frias/quentes distintas do fogo', () => {
    expect(LIGHTING_TUNING.anomalyElectricLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.anomalyThermalLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.anomalyHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.anomalyHoleAlpha).toBeLessThanOrEqual(1);
    expect(LIGHTING_TUNING.anomalyGlowRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.anomalyGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.anomalyElectricTint).toBe(EMISSIVE_COLORS.anomalyElectric);
    expect(LIGHTING_TUNING.anomalyThermalTint).toBe(EMISSIVE_COLORS.anomalyThermal);
    expect(EMISSIVE_COLORS.anomalyElectric).not.toBe(LIGHTING_TUNING.fireTint);
    expect(EMISSIVE_COLORS.anomalyThermal).not.toBe(EMISSIVE_COLORS.cyan);
  });

  it('LightingPoint aceita cor/alpha do AnomalySystem sem provider', () => {
    // Ausência do provider é substituída por EMPTY_POINTS no `update` da cena.
    const electric: LightingPoint = {
      id: 'anomaly-z1',
      x: 300,
      y: 460,
      color: EMISSIVE_COLORS.anomalyElectric,
      alpha: 0.7,
    };
    const thermal: LightingPoint = {
      id: 'anomaly-z2',
      x: 800,
      y: 460,
      color: EMISSIVE_COLORS.anomalyThermal,
      alpha: 1,
    };

    expect(electric.color).toBe(LIGHTING_TUNING.anomalyElectricTint);
    expect(thermal.color).toBe(LIGHTING_TUNING.anomalyThermalTint);
    expect(electric.alpha).toBeGreaterThan(0);
    expect(thermal.alpha).toBeLessThanOrEqual(1);
  });

  it('os PNGs das duas famílias estão no catálogo', () => {
    const keys = [
      'fx_anomaly_electric_1',
      'fx_anomaly_electric_2',
      'fx_anomaly_thermal_1',
      'fx_anomaly_thermal_2',
    ];
    for (const key of keys) {
      const entry = catalog.assets[key];
      expect(entry, `asset ausente: ${key}`).toBeDefined();
      expect(entry?.available, `asset indisponível: ${key}`).toBe(true);
      expect(entry?.pixelDensity).toBe(3);
      expect(entry?.pivot).toEqual({ x: 24, y: 24 });
    }
  });

  it('glow tóxico do Bruto tem tuning discreto e cor própria (provider opcional)', () => {
    expect(EMISSIVE_COLORS.toxic).toBe(LIGHTING_TUNING.toxicTint);
    expect(LIGHTING_TUNING.toxicLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.toxicHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.toxicHoleAlpha).toBeLessThan(LIGHTING_TUNING.anomalyHoleAlpha);
    expect(LIGHTING_TUNING.toxicGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.toxicGlowAlpha).toBeLessThan(LIGHTING_TUNING.anomalyGlowAlpha);
    expect(EMISSIVE_COLORS.toxic).not.toBe(EMISSIVE_COLORS.cyan);
    const toxicPoint: LightingPoint = {
      id: 'toxic-brute-1',
      x: 100,
      y: 200,
      color: EMISSIVE_COLORS.toxic,
      alpha: 0.8,
    };
    expect(toxicPoint.color).toBe(LIGHTING_TUNING.toxicTint);
  });
});

describe('WP2.3/C2 — provider de hazards de bioma na iluminação', () => {
  it('tem tuning positivo e cores distintas para água, gás e cacos', () => {
    expect(LIGHTING_TUNING.biomeHazardWaterLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardGasLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardGlassLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardWaterLightRadiusPx).toBeGreaterThan(
      LIGHTING_TUNING.biomeHazardGasLightRadiusPx,
    );
    expect(LIGHTING_TUNING.biomeHazardGasLightRadiusPx).toBeGreaterThan(
      LIGHTING_TUNING.biomeHazardGlassLightRadiusPx,
    );
    expect(LIGHTING_TUNING.biomeHazardHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardHoleAlpha).toBeLessThanOrEqual(1);
    expect(LIGHTING_TUNING.biomeHazardGlowRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardGasGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.biomeHazardGlassGlowAlpha).toBeGreaterThan(0);

    expect(LIGHTING_TUNING.biomeHazardWaterTint).toBe(
      BIOME_HAZARD_LIGHT_TINTS.electrified_water,
    );
    expect(LIGHTING_TUNING.biomeHazardGasTint).toBe(
      BIOME_HAZARD_LIGHT_TINTS.toxic_gas,
    );
    expect(LIGHTING_TUNING.biomeHazardGlassTint).toBe(
      BIOME_HAZARD_LIGHT_TINTS.broken_glass,
    );
    expect(LIGHTING_TUNING.biomeHazardWaterTint).toBe(EMISSIVE_COLORS.biomeWater);
    expect(LIGHTING_TUNING.biomeHazardGasTint).toBe(EMISSIVE_COLORS.biomeGas);
    expect(LIGHTING_TUNING.biomeHazardGlassTint).toBe(EMISSIVE_COLORS.biomeGlass);
    expect(new Set([
      LIGHTING_TUNING.biomeHazardWaterTint,
      LIGHTING_TUNING.biomeHazardGasTint,
      LIGHTING_TUNING.biomeHazardGlassTint,
    ]).size).toBe(3);
  });

  it('o provider getBiomeHazardPoints é opcional e preserva os providers antigos', () => {
    const points: LightingPoint[] = [
      hazardLightPointFor(
        {
          id: 'w1',
          kind: 'electrified_water',
          x: 300,
          y: 480,
          seed: 7,
          phase: 'shock',
          progress: 0.5,
        },
        1200,
      ),
      hazardLightPointFor(
        { id: 'g1', kind: 'toxic_gas', x: 600, y: 480, seed: 11 },
        1200,
      ),
      hazardLightPointFor(
        { id: 'v1', kind: 'broken_glass', x: 900, y: 480, seed: 13, shattered: true },
        1200,
      ),
    ];

    const options: LightingSystemOptions = {
      getOrigin: () => ({ x: 0, y: 0 }),
      getAimAngleDeg: () => 0,
      getBlockers: () => [],
      getBeaconPoints: () => [],
      getVisorPoints: () => [],
      getFixturePoints: () => [],
      getTerminalPoints: () => [],
      getReaderPoints: () => [],
      getAlarmPoints: () => [],
      getWispPoints: () => [],
      getFirePoints: () => [],
      getAnomalyPoints: () => [],
      getToxicPoints: () => [],
      getBiomeHazardPoints: () => points,
      getDangerPhase: () => 1,
    };

    expect(options.getBiomeHazardPoints?.()).toHaveLength(3);
    expect(points[0]?.color).toBe(LIGHTING_TUNING.biomeHazardWaterTint);
    expect(points[1]?.color).toBe(LIGHTING_TUNING.biomeHazardGasTint);
    expect(points[2]?.color).toBe(LIGHTING_TUNING.biomeHazardGlassTint);
    for (const point of points) {
      expect(point.alpha).toBeGreaterThanOrEqual(0);
      expect(point.alpha).toBeLessThanOrEqual(1);
    }

    // Sem o provider (cenários antigos), nada muda.
    const legacy: LightingSystemOptions = {
      getOrigin: () => ({ x: 0, y: 0 }),
      getAimAngleDeg: () => 0,
      getBlockers: () => [],
    };
    expect(legacy.getBiomeHazardPoints).toBeUndefined();
  });
});

describe('WP4.2 — piso de escuridão x visibilidade ambiente', () => {
  it('passa EXATAMENTE pelos três pontos do tuning (0 / 40 / 100)', () => {
    expect(ambientDarknessAlpha(0)).toBe(0.96);
    expect(ambientDarknessAlpha(40)).toBe(0.88);
    expect(ambientDarknessAlpha(100)).toBe(0.74);
    // Ausência/inválido cai no default documentado (40 → 0.88).
    expect(ambientDarknessAlpha(undefined)).toBe(0.88);
    expect(ambientDarknessAlpha(Number.NaN)).toBe(0.88);
    expect(ambientDarknessAlpha(-30)).toBe(0.96);
    expect(ambientDarknessAlpha(400)).toBe(0.74);
  });

  it('é contínua, sem saltos, e monotonicamente decrescente', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let visibility = 0; visibility <= 100; visibility += 0.5) {
      const alpha = ambientDarknessAlpha(visibility);
      expect(alpha).toBeGreaterThanOrEqual(0.74 - 1e-12);
      expect(alpha).toBeLessThanOrEqual(0.96 + 1e-12);
      expect(alpha).toBeLessThanOrEqual(previous + 1e-12);
      if (Number.isFinite(previous)) {
        expect(previous - alpha).toBeLessThan(0.01);
      }
      previous = alpha;
    }
    // Derivada suave nos nós (smoothstep): sem quebra de penumbra ao cruzar 40.
    expect(ambientDarknessAlpha(39.5) - ambientDarknessAlpha(40)).toBeLessThan(
      0.001,
    );
    expect(ambientDarknessAlpha(40.5) - ambientDarknessAlpha(40)).toBeGreaterThan(
      -0.001,
    );
  });

  it('a emergência da fase 3 só reforça o piso (nunca clareia nem estoura 1)', () => {
    for (const visibility of [0, 40, 100]) {
      expect(effectiveDarknessAlpha(visibility, 1)).toBe(
        ambientDarknessAlpha(visibility),
      );
      expect(effectiveDarknessAlpha(visibility, 3)).toBeGreaterThanOrEqual(
        effectiveDarknessAlpha(visibility, 1),
      );
      expect(effectiveDarknessAlpha(visibility, 3)).toBeLessThanOrEqual(1);
    }
    expect(emergencyDarknessAlpha(0.96, 3)).toBe(1);
  });

  it('preserva o contraste: cone, feixe, halo e visor NÃO são renormalizados', () => {
    // Valores canônicos congelados da v0.4/v2 — o slider altera só o piso.
    expect(LIGHTING_TUNING.coneCoreAlpha).toBe(0.92);
    expect(LIGHTING_TUNING.coneEdgeAlpha).toBe(0.72);
    expect(LIGHTING_TUNING.beamAlpha).toBe(0.22);
    expect(LIGHTING_TUNING.beamTextureAlpha).toBe(0.65);
    expect(LIGHTING_TUNING.lanternHaloAlpha).toBe(0.88);
    expect(LIGHTING_TUNING.visorGlowAlpha).toBe(0.86);
    expect(LIGHTING_TUNING.fixtureLightAlpha).toBe(0.52);
    // A luz ambiente mínima é discreta e neutra no padrão.
    expect(ambientLightFactor(40)).toBe(1);
    expect(ambientLightFactor(0)).toBe(0.7);
    expect(ambientLightFactor(100)).toBe(1.3);
    expect(LIGHTING_TUNING.ambientTintAlpha).toBe(0.06);
    // O FoW acompanha com a mesma curva sutil (0.95 / 1 / 1.05).
    expect(ambientFogRangeScale(0)).toBe(0.95);
    expect(ambientFogRangeScale(40)).toBe(1);
    expect(ambientFogRangeScale(100)).toBe(1.05);
  });

  it('o provider padrão do sistema é o valor global persistido em settingsStore', () => {
    const options: LightingSystemOptions = {
      getOrigin: () => ({ x: 0, y: 0 }),
      getAimAngleDeg: () => 0,
      getBlockers: () => [],
    };
    // Cenários legados seguem válidos sem o novo provider.
    expect(options.getAmbientVisibility).toBeUndefined();

    expect(settingsStore.getSnapshot().ambientVisibility).toBe(40);
    expect(ambientDarknessAlpha(settingsStore.getSnapshot().ambientVisibility)).toBe(
      0.88,
    );

    // Mudança em runtime (o slider chama setAmbientVisibility) é vista pelo
    // LightingSystem na próxima chamada de update(), sem recriar a cena.
    settingsStore.setAmbientVisibility(0);
    expect(ambientDarknessAlpha(settingsStore.getSnapshot().ambientVisibility)).toBe(
      0.96,
    );
    settingsStore.setAmbientVisibility(100);
    expect(ambientDarknessAlpha(settingsStore.getSnapshot().ambientVisibility)).toBe(
      0.74,
    );

    // Provider injetado (testes/depuração) tem precedência sobre a store.
    let visibility = 12;
    const injected: LightingSystemOptions = {
      ...options,
      getAmbientVisibility: () => visibility,
    };
    expect(ambientDarknessAlpha(injected.getAmbientVisibility?.() ?? 40)).toBe(
      ambientDarknessAlpha(12),
    );
    visibility = 87;
    expect(ambientDarknessAlpha(injected.getAmbientVisibility?.() ?? 40)).toBe(
      ambientDarknessAlpha(87),
    );

    settingsStore.resetPreferences();
    expect(settingsStore.getSnapshot().ambientVisibility).toBe(40);
  });
});

describe('WP4.11 — pulso luminoso discreto do gatilho secreto', () => {
  it('tem tuning sutil (menor que alarme/terminal) e pulso lento em faixa baixa', () => {
    expect(LIGHTING_TUNING.silentTriggerLightRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.silentTriggerLightRadiusPx).toBeLessThan(
      LIGHTING_TUNING.alarmLightRadiusPx,
    );
    expect(LIGHTING_TUNING.silentTriggerLightRadiusPx).toBeLessThanOrEqual(
      LIGHTING_TUNING.terminalLightRadiusPx,
    );
    expect(LIGHTING_TUNING.silentTriggerHoleAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.silentTriggerHoleAlpha).toBeLessThanOrEqual(0.3);
    expect(LIGHTING_TUNING.silentTriggerHoleAlpha).toBeLessThan(
      LIGHTING_TUNING.alarmHoleAlpha,
    );
    expect(LIGHTING_TUNING.silentTriggerGlowRadiusPx).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.silentTriggerGlowRadiusPx).toBeLessThan(
      LIGHTING_TUNING.alarmGlowRadiusPx,
    );
    expect(LIGHTING_TUNING.silentTriggerGlowAlpha).toBeGreaterThan(0);
    expect(LIGHTING_TUNING.silentTriggerGlowAlpha).toBeLessThanOrEqual(0.22);
    expect(LIGHTING_TUNING.silentTriggerGlowAlpha).toBeLessThan(
      LIGHTING_TUNING.alarmGlowAlpha,
    );

    for (let ms = 0; ms <= 6000; ms += 40) {
      const alpha = silentTriggerPulseAlpha(ms);
      expect(alpha).toBeGreaterThanOrEqual(0.22 - 1e-9);
      expect(alpha).toBeLessThanOrEqual(0.55 + 1e-9);
      expect(alpha).toBe(silentTriggerPulseAlpha(ms));
    }
    expect(silentTriggerPulseAlpha(6000)).toBeCloseTo(
      silentTriggerPulseAlpha(0),
      6,
    );
  });

  it('aceita provider opcional getSilentTriggerPoints sem quebrar opções legadas', () => {
    const trigger: LightingPoint = {
      id: 'silent-trigger-t1',
      x: 720,
      y: 486,
      color: EMISSIVE_COLORS.amber,
      alpha: 0.68,
    };
    const withProvider: LightingSystemOptions = {
      getOrigin: () => ({ x: 0, y: 0 }),
      getAimAngleDeg: () => 0,
      getBlockers: () => [],
      getSilentTriggerPoints: () => [trigger],
    };
    expect(withProvider.getSilentTriggerPoints?.()).toEqual([trigger]);

    // Gatilho confirmado reduz o alpha (fica quase apagado).
    const activated: LightingPoint = { ...trigger, alpha: 0.16 };
    expect(activated.alpha).toBeLessThan(trigger.alpha ?? 1);

    const legacy: LightingSystemOptions = {
      getOrigin: () => ({ x: 0, y: 0 }),
      getAimAngleDeg: () => 0,
      getBlockers: () => [],
    };
    expect(legacy.getSilentTriggerPoints).toBeUndefined();
  });
});
