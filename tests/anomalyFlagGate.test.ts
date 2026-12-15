import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { areAnomaliesEnabled } from '../src/shared/features';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scene = readFileSync(
  resolve(ROOT, 'src/game/scenes/RaidScene.ts'),
  'utf8',
);

describe('WP4.3 — gate de anomalias na RaidScene', () => {
  it('verifica a flag ANTES de instanciar o sistema (sem apagá-lo)', () => {
    const gate = scene.indexOf('if (!areAnomaliesEnabled())');
    const system = scene.indexOf('new AnomalySystem(');
    const zones = scene.indexOf('generateAnomalyZones(this.layout)');
    const view = scene.indexOf('new AnomalyView(');

    expect(gate).toBeGreaterThan(-1);
    expect(system).toBeGreaterThan(gate);
    expect(zones).toBeGreaterThan(gate);
    expect(view).toBeGreaterThan(gate);
  });

  it('sem override a criação de anomalias não acontece; com override a flag liga', () => {
    expect(areAnomaliesEnabled('')).toBe(false);
    expect(areAnomaliesEnabled('?anomalies=1')).toBe(true);
  });

  it('mantém os módulos e testes unitários de anomalias no código', () => {
    const files = [
      'src/game/systems/AnomalySystem.ts',
      'src/game/entities/fx/anomalyView.ts',
      'src/shared/anomalyMath.ts',
      'tests/anomalySystem.test.ts',
    ];
    for (const file of files) {
      expect(() => readFileSync(resolve(ROOT, file), 'utf8')).not.toThrow();
    }
  });
});
