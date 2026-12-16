import { describe, expect, it } from 'vitest';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import type { SaveSink } from '../src/game/systems/SaveSystem';
import {
  BIOMES,
  createDefaultBiomeProgress,
  isBiomeUnlocked,
  normalizeBiomeProgress,
  remainingExtractionsForBiome,
  unlockForBiome,
  withBiomeUnlocked,
  withExtractionRecorded,
  type BiomeId,
  type BiomeProgress,
} from '../src/shared/biomes';
import type { ToastPayload } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import { STARTING_CREDITS } from '../src/shared/economy';
import { createDefaultSave, parseSave, serializeSave } from '../src/shared/persistence';
import type { SaveData, SaveV3, SaveV4 } from '../src/shared/persistence';
import { applyAbandonedRun } from '../src/shared/raid';
import type { RunEndCause, RunOutcome, RunStats } from '../src/shared/raid';

function statsFor(outcome: RunOutcome, cause: RunEndCause): RunStats {
  return {
    outcome,
    cause,
    seed: 42,
    elapsedMs: 1000,
    kills: 2,
    carried: outcome === 'extracted' ? { itemCount: 1, weightKg: 1, value: 10 } : null,
    lost: outcome === 'dead' ? [] : null,
  };
}

function emitRunEnd(bus: GameBus, outcome: RunOutcome, cause: RunEndCause): void {
  bus.emit('run:ended', { outcome, cause, stats: statsFor(outcome, cause) });
}

function makeSave(progress: BiomeProgress, credits: number): SaveV4 {
  return { ...createDefaultSave(), credits, biomeProgress: progress };
}

class RecordingSink implements SaveSink {
  readonly saves: SaveData[] = [];
  resets = 0;
  flushes = 0;

  schedule(save: SaveData): void {
    this.saves.push(save);
  }
  reset(): void {
    this.resets += 1;
  }
  flush(): void {
    this.flushes += 1;
  }
}

function makeSystem(
  progress: BiomeProgress = createDefaultBiomeProgress(),
  credits = STARTING_CREDITS,
) {
  const bus = new GameBus();
  const sink = new RecordingSink();
  const toasts: ToastPayload[] = [];
  bus.on('ui:toast', (payload) => toasts.push(payload));
  const system = new InventorySystem({
    bus,
    initialSave: makeSave(progress, credits),
    saveSink: sink,
  });
  return { system, bus, sink, toasts };
}

function expectUnlocked(progress: BiomeProgress, biomes: readonly BiomeId[]): void {
  expect(progress.unlocked).toEqual(biomes);
}

describe('WP2.3 — helpers puros de desbloqueio', () => {
  it('industrial é livre e não exige extração nem CR', () => {
    const requirement = unlockForBiome('industrial');
    expect(requirement).toMatchObject({ extractions: 0, costCr: 0, mode: 'free' });
    expect(isBiomeUnlocked(createDefaultBiomeProgress(), 'industrial')).toBe(true);
  });

  it('limiares 3/7/12 com custos 1.800/4.200/8.500 CR', () => {
    expect(unlockForBiome('mall')).toMatchObject({ extractions: 3, costCr: 1800 });
    expect(unlockForBiome('metro')).toMatchObject({ extractions: 7, costCr: 4200 });
    expect(unlockForBiome('labs')).toMatchObject({ extractions: 12, costCr: 8500 });
    expect(BIOMES.mall.unlock.label).toContain('3 vezes');
    expect(BIOMES.metro.unlock.label).toContain('7 vezes');
    expect(BIOMES.labs.unlock.label).toContain('12 vezes');
  });

  it('extrações desbloqueiam mall (3) → metro (7) → labs (12)', () => {
    let progress = createDefaultBiomeProgress();
    expectUnlocked(progress, ['industrial']);

    for (let extraction = 1; extraction <= 3; extraction += 1) {
      progress = withExtractionRecorded(progress);
      expect(progress.extractions).toBe(extraction);
      expectUnlocked(
        progress,
        extraction < 3 ? ['industrial'] : ['industrial', 'mall'],
      );
    }

    for (let extraction = 4; extraction <= 7; extraction += 1) {
      progress = withExtractionRecorded(progress);
      expect(progress.extractions).toBe(extraction);
      expectUnlocked(
        progress,
        extraction < 7 ? ['industrial', 'mall'] : ['industrial', 'mall', 'metro'],
      );
    }

    for (let extraction = 8; extraction <= 12; extraction += 1) {
      progress = withExtractionRecorded(progress);
      expect(progress.extractions).toBe(extraction);
      expectUnlocked(
        progress,
        extraction < 12
          ? ['industrial', 'mall', 'metro']
          : ['industrial', 'mall', 'metro', 'labs'],
      );
    }

    // Não muta a entrada.
    expect(createDefaultBiomeProgress().extractions).toBe(0);
  });

  it('falta de extração e custo são calculados a partir do progresso', () => {
    const progress = createDefaultBiomeProgress();
    expect(remainingExtractionsForBiome(progress, 'mall')).toBe(3);
    expect(remainingExtractionsForBiome(progress, 'metro')).toBe(7);
    expect(remainingExtractionsForBiome(progress, 'labs')).toBe(12);
    expect(remainingExtractionsForBiome({ extractions: 7, unlocked: ['industrial'] }, 'labs')).toBe(5);
    expect(remainingExtractionsForBiome({ extractions: 12, unlocked: ['industrial'] }, 'labs')).toBe(0);
    expect(isBiomeUnlocked(progress, 'labs')).toBe(false);
    expect(isBiomeUnlocked(withBiomeUnlocked(progress, 'labs'), 'labs')).toBe(true);
  });

  it('normalização inclui industrial, deduplica e reflete limiares atingidos', () => {
    expect(
      normalizeBiomeProgress({ extractions: 7, unlocked: ['metro', 'metro'] }),
    ).toEqual({ extractions: 7, unlocked: ['industrial', 'mall', 'metro'] });
    expect(
      normalizeBiomeProgress({ extractions: 12, unlocked: [] }),
    ).toEqual({ extractions: 12, unlocked: ['industrial', 'mall', 'metro', 'labs'] });
  });
});

describe('WP2.3 — cmd:unlockBiome (backend)', () => {
  it('paga, desbloqueia e persiste atomicamente', () => {
    const { system, bus, sink, toasts } = makeSystem(createDefaultBiomeProgress(), 2000);

    bus.emit('cmd:unlockBiome', { biome: 'mall' });

    expect(system.getBiomeProgress().extractions).toBe(0);
    expect(system.getBiomeProgress().unlocked).toEqual(['industrial', 'mall']);
    expect(system.getInventoryUiState().credits).toBe(200);
    expect(sink.saves.length).toBeGreaterThan(0);
    expect(sink.saves.at(-1)?.biomeProgress?.unlocked).toEqual(['industrial', 'mall']);
    expect(toasts.some((toast) => toast.tone === 'success' && /Acesso liberado/.test(toast.message))).toBe(true);
  });

  it('sem saldo: nada é debitado nem desbloqueado e nenhum save é agendado', () => {
    const { system, bus, sink, toasts } = makeSystem(createDefaultBiomeProgress(), 100);
    const before = sink.saves.length;

    bus.emit('cmd:unlockBiome', { biome: 'metro' });

    expect(system.getBiomeProgress().unlocked).toEqual(['industrial']);
    expect(system.getInventoryUiState().credits).toBe(100);
    expect(sink.saves.length).toBe(before);
    expect(toasts.some((toast) => toast.tone === 'warning' && /Créditos insuficientes/.test(toast.message))).toBe(true);
  });

  it('já desbloqueado e bioma inválido não debitam', () => {
    const { system, bus, sink } = makeSystem(
      { extractions: 0, unlocked: ['industrial', 'mall'] },
      5000,
    );

    bus.emit('cmd:unlockBiome', { biome: 'mall' });
    bus.emit('cmd:unlockBiome', { biome: 'nether' as BiomeId });

    expect(system.getInventoryUiState().credits).toBe(5000);
    expect(system.getBiomeProgress().unlocked).toEqual(['industrial', 'mall']);
    expect(sink.saves.length).toBe(0);
  });

  it('industrial já livre não pode ser "comprado"', () => {
    const { system, bus, sink } = makeSystem(createDefaultBiomeProgress(), 5000);
    bus.emit('cmd:unlockBiome', { biome: 'industrial' });
    expect(system.getInventoryUiState().credits).toBe(5000);
    expect(sink.saves.length).toBe(0);
  });

  it('método público devolve false em todas as falhas (atomicidade)', () => {
    const { system } = makeSystem(createDefaultBiomeProgress(), 10);
    expect(system.unlockBiome('mall')).toBe(false);
    expect(system.unlockBiome('nether' as BiomeId)).toBe(false);
    expect(system.getBiomeProgress()).toEqual(createDefaultBiomeProgress());
    expect(system.getInventoryUiState().credits).toBe(10);
  });
});

describe('WP2.3 — progresso por extração no Inventário', () => {
  it('run:ended extracted incrementa e libera nos limiares 3/7/12', () => {
    const { system, bus, sink } = makeSystem();

    for (let count = 1; count <= 12; count += 1) {
      emitRunEnd(bus, 'extracted', 'extraction');
      const expectedUnlocked =
        count < 3
          ? ['industrial']
          : count < 7
            ? ['industrial', 'mall']
            : count < 12
              ? ['industrial', 'mall', 'metro']
              : ['industrial', 'mall', 'metro', 'labs'];
      expect(system.getBiomeProgress()).toEqual({
        extractions: count,
        unlocked: expectedUnlocked,
      });
    }

    // Publicado na UI e gravado no save.
    expect(bus.getInventory()?.biomeProgress).toEqual(system.getBiomeProgress());
    expect(sink.saves.at(-1)?.biomeProgress?.extractions).toBe(12);
  });

  it('morte e timeout NÃO incrementam', () => {
    const { system, bus } = makeSystem();
    emitRunEnd(bus, 'dead', 'killed');
    emitRunEnd(bus, 'dead', 'timeout');
    expect(system.getBiomeProgress()).toEqual(createDefaultBiomeProgress());
  });

  it('abandono não incrementa e preserva o progresso já conquistado', () => {
    const progress: BiomeProgress = { extractions: 2, unlocked: ['industrial', 'mall', 'metro'] };
    const save = { ...makeSave(progress, 700), raidWasActive: true };
    const abandoned = applyAbandonedRun(save as unknown as SaveV3);

    expect(abandoned.biomeProgress).toEqual(progress);
    expect(abandoned.raidWasActive).toBe(false);
    expect(abandoned.credits).toBe(700);
  });

  it('roundtrip: progresso após extração sobrevive a save/load', () => {
    const { system, bus } = makeSystem();
    for (let count = 0; count < 7; count += 1) {
      emitRunEnd(bus, 'extracted', 'extraction');
    }

    const parsed = parseSave(serializeSave(system.createSaveData()));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.save.biomeProgress).toEqual({
      extractions: 7,
      unlocked: ['industrial', 'mall', 'metro'],
    });

    const reloaded = new InventorySystem({ bus: new GameBus(), initialSave: parsed.save });
    expect(reloaded.getBiomeProgress()).toEqual(parsed.save.biomeProgress);
  });

  it('HARD RESET zera extrações e desbloqueios', () => {
    const { system, bus } = makeSystem({ extractions: 3, unlocked: ['industrial', 'mall', 'metro', 'labs'] }, 2500);
    bus.emit('cmd:resetSave', undefined);
    expect(system.getBiomeProgress()).toEqual(createDefaultBiomeProgress());
  });
});
