/**
 * WP2.3/C1b — fluxo do bioma da run: contrato do Event Bus, estado publicado
 * e resolução URL/startRun (sem Phaser em runtime).
 */
import { describe, expect, it } from 'vitest';
import type { GameEventMap } from '../src/shared/events';
import { GameBus, gameBus } from '../src/shared/gameBus';
import { buildSector } from '../src/shared/procgen/sectorBuilder';
import { resolveRaidBiome } from '../src/shared/routes';
import type { GameState } from '../src/shared/state';
import { StatePublisher } from '../src/game/systems/StatePublisher';

describe('bioma da run — contrato do Event Bus', () => {
  it('cmd:startRun aceita { seed, biome } e run:started carrega o bioma opcional', () => {
    const bus = new GameBus();
    const started: GameEventMap['cmd:startRun'][] = [];
    const runStarted: GameEventMap['run:started'][] = [];
    bus.on('cmd:startRun', (payload) => started.push(payload));
    bus.on('run:started', (payload) => runStarted.push(payload));

    bus.emit('cmd:startRun', { seed: 42, biome: 'labs' });
    bus.emit('cmd:startRun', {});
    bus.emit('run:started', { seed: 42, biome: 'labs' });
    bus.emit('run:started', { seed: 1 });

    expect(started).toEqual([{ seed: 42, biome: 'labs' }, {}]);
    expect(runStarted).toEqual([
      { seed: 42, biome: 'labs' },
      { seed: 1 },
    ]);
  });

  it('resolve o bioma efetivo com a mesma ordem do RaidScene.create', () => {
    // cmd:startRun.biome (init) vence a URL; sem ele, a URL vence o default.
    expect(resolveRaidBiome('labs', '?biome=mall')).toBe('labs');
    expect(resolveRaidBiome(undefined, '?biome=mall')).toBe('mall');
    expect(resolveRaidBiome(undefined, '?biome=invalido')).toBe('industrial');
    expect(resolveRaidBiome('invalido', '')).toBe('industrial');
  });

  it('buildSector(seed, bioma resolvido) gera o setor do bioma', () => {
    const biome = resolveRaidBiome('metro', '?biome=mall');
    const layout = buildSector(42, biome);
    expect(layout.biome).toBe('metro');
    expect(layout.solids.every((solid) => solid.textureKey?.startsWith('tile_metro_'))).toBe(
      true,
    );
  });
});

describe('bioma da run — snapshot publicado', () => {
  it('StatePublisher publica run.biome quando o provider é fornecido', () => {
    const snapshots: GameState[] = [];
    const unsubscribe = gameBus.on('state:snapshot', (state) => snapshots.push(state));

    const scene = {
      game: { loop: { actualFps: 60 } },
    } as unknown as ConstructorParameters<typeof StatePublisher>[0];
    const player = {
      x: 0,
      y: 0,
      arcadeBody: { velocity: { x: 0, y: 0 } },
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0,
    } as unknown as ConstructorParameters<typeof StatePublisher>[1];

    try {
      const publisher = new StatePublisher(scene, player, () => 'idle', {
        status: () => 'active',
        raidSeed: () => 42,
        biome: () => 'mall',
      });
      publisher.publish();
      const last = snapshots.at(-1);
      expect(last?.run.biome).toBe('mall');
      expect(last?.run.raidSeed).toBe(42);
    } finally {
      unsubscribe();
    }
  });
});
