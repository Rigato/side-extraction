/**
 * WP4.11 — extração silenciosa trancada por padrão, dica por gatilho,
 * destrave explícito e canal de 3 s sem ondas/alarme.
 */
import type Phaser from 'phaser';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import { gameBus } from '../src/shared/gameBus';
import type { SectorExtractionPoint } from '../src/shared/sector';
import type { Vec2 } from '../src/shared/state';
import {
  EXTRACTION_ALARM_LABEL,
  EXTRACTION_SILENT_LOCKED_LABEL,
  EXTRACTION_SILENT_READY_LABEL,
  SILENT_TRIGGER_HINTS,
  SILENT_TRIGGER_KINDS,
  type SilentExtractionStatePayload,
  type SilentTriggerKind,
} from '../src/shared/silentExtractionMath';
import {
  ExtractionSystem,
  type ExtractionStatePayload,
  type ExtractionWavePayload,
  type SilentLockedInteractPayload,
  type SilentUnlockedPayload,
} from '../src/game/systems/ExtractionSystem';

class FakeGraphics {
  visible = true;
  alpha = 1;

  fillStyle(): this {
    return this;
  }
  lineStyle(): this {
    return this;
  }
  fillRect(): this {
    return this;
  }
  strokeRect(): this {
    return this;
  }
  fillCircle(): this {
    return this;
  }
  fillEllipse(): this {
    return this;
  }
  strokeEllipse(): this {
    return this;
  }
  beginPath(): this {
    return this;
  }
  moveTo(): this {
    return this;
  }
  lineTo(): this {
    return this;
  }
  strokePath(): this {
    return this;
  }
  clear(): this {
    return this;
  }
  setVisible(value: boolean): this {
    this.visible = value;
    return this;
  }
  setAlpha(value: number): this {
    this.alpha = value;
    return this;
  }
  destroy(): void {}
}

class FakeImage extends FakeGraphics {
  readonly key: string;
  constructor(key = '') {
    super();
    this.key = key;
  }
  setOrigin(): this {
    return this;
  }
  setScale(): this {
    return this;
  }
  setTint(): this {
    return this;
  }
  setDepth(): this {
    return this;
  }
}

class FakeContainer {
  readonly children: unknown[] = [];
  setDepth(): this {
    return this;
  }
  add(child: unknown): this {
    this.children.push(child);
    return this;
  }
  destroy(): void {}
}

class FakeTween {
  remove(): void {}
}

function makeScene(withTextures: boolean): Phaser.Scene {
  return {
    add: {
      container: () => new FakeContainer(),
      graphics: () => new FakeGraphics(),
      image: (_x: number, _y: number, key?: string) => new FakeImage(key),
    },
    tweens: { add: () => new FakeTween() },
    textures: {
      exists: () => withTextures,
      getFrame: () => ({ width: 108, height: 168 }),
    },
  } as unknown as Phaser.Scene;
}

function terminalEntry(key: string): AssetEntry {
  return {
    key,
    category: 'world/props',
    path: `assets/world/props/${key}.png`,
    width: 36,
    height: 56,
    pixelDensity: 3,
    pivot: { x: 18, y: 56 },
    sockets: {},
    fallback: { shape: 'rect', color: '#6b6b6b', label: 'TERM' },
    tags: ['extraction'],
    available: true,
  };
}

function catalogAllTerminals(): AssetCatalog {
  const assets: Record<string, AssetEntry> = {};
  for (const key of [
    'prop_extraction_terminal_idle',
    'prop_extraction_terminal_active',
    'prop_extraction_silent_locked',
    'prop_extraction_silent_ready',
  ]) {
    assets[key] = terminalEntry(key);
  }
  return {
    version: 'test',
    grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
    assets,
  };
}

const NEAR_ID = 'extraction-near-0';
const FAR_ID = 'extraction-far-1';
const POINTS: readonly SectorExtractionPoint[] = [
  { id: NEAR_ID, roomId: 'hall-near', x: 200, y: 400 },
  { id: FAR_ID, roomId: 'hall-far', x: 800, y: 400 },
];
const SPAWN: Vec2 = { x: 200, y: 400 };

interface HarnessOptions {
  readonly kind?: SilentTriggerKind;
  readonly withTextures?: boolean;
  readonly catalog?: AssetCatalog;
  readonly withLockedCallback?: boolean;
}

function makeHarness(options: HarnessOptions = {}) {
  let center: Vec2 = { x: SPAWN.x, y: SPAWN.y };
  let holding = false;
  let active = true;
  const completed: string[] = [];
  const waves: ExtractionWavePayload[] = [];
  const noises: { x: number; y: number; radius: number }[] = [];
  const extractionEvents: (ExtractionStatePayload | null)[] = [];
  const silentEvents: (SilentExtractionStatePayload | null)[] = [];
  const lockedInteractions: SilentLockedInteractPayload[] = [];
  const unlockedEvents: SilentUnlockedPayload[] = [];
  const toasts: string[] = [];

  const unsubs = [
    gameBus.on('extraction:state', (state) => extractionEvents.push(state)),
    gameBus.on('silentExtraction:state', (state) => silentEvents.push(state)),
    gameBus.on('ui:toast', (payload) => toasts.push(payload.message)),
  ];

  const system = new ExtractionSystem({
    scene: makeScene(options.withTextures === true),
    catalog: options.catalog ?? {
      version: 'test',
      grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
      assets: {},
    },
    extractionPoints: POINTS,
    spawnPoint: SPAWN,
    silentTriggerKind: options.kind ?? 'lever',
    getPlayerCenter: () => center,
    isGameplayActive: () => active,
    isHoldingInteract: () => holding,
    onComplete: (id) => completed.push(id),
    noise: {
      emit: (x, y, radius) => noises.push({ x, y, radius }),
    },
    onReinforcementWave: (payload) => waves.push(payload),
    ...(options.withLockedCallback === false
      ? {}
      : {
          onSilentLockedInteract: (payload) => lockedInteractions.push(payload),
        }),
    onSilentUnlocked: (payload) => unlockedEvents.push(payload),
    tuning: {
      alarmDurationMs: 2_000,
      boardingChannelMs: 400,
      waveCount: 2,
      waveMarksMs: [500, 1_200],
      waveSizes: [1, 1],
      sirenCadenceMs: 500,
      noiseRadiusPx: 1_500,
    },
  });

  return {
    system,
    completed,
    waves,
    noises,
    extractionEvents,
    silentEvents,
    lockedInteractions,
    unlockedEvents,
    toasts,
    getPoint: (id: string) =>
      system.getPoints().find((point) => point.id === id) ?? null,
    setCenter: (point: Vec2) => {
      center = point;
    },
    setHolding: (value: boolean) => {
      holding = value;
    },
    setActive: (value: boolean) => {
      active = value;
    },
    cleanup: () => {
      system.destroy();
      for (const unsubscribe of unsubs) {
        unsubscribe();
      }
    },
  };
}

function advance(system: ExtractionSystem, totalMs: number, stepMs = 250): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(stepMs, remaining);
    system.update(step);
    remaining -= step;
  }
}

beforeEach(() => {
  gameBus.clear();
});

describe('ExtractionSystem — WP4.11 trava da extração silenciosa', () => {
  it('começa trancada, publica lockState/hint e identifica alarm vs silent', () => {
    for (const kind of SILENT_TRIGGER_KINDS) {
      const harness = makeHarness({ kind });
      try {
        expect(harness.system.getSilentPointId()).toBe(FAR_ID);
        expect(harness.system.getSilentLockState()).toBe('locked');
        expect(harness.system.isSilentLocked()).toBe(true);
        expect(harness.system.getSilentTriggerKind()).toBe(kind);
        expect(harness.system.getSilentHint()).toBe(SILENT_TRIGGER_HINTS[kind]);

        const lockedPoint = harness.getPoint(FAR_ID);
        expect(lockedPoint?.isLocked()).toBe(true);
        expect(lockedPoint?.getHint()).toBe(SILENT_TRIGGER_HINTS[kind]);
        expect(lockedPoint?.getLabel()).toBe(EXTRACTION_SILENT_LOCKED_LABEL);
        expect(lockedPoint?.interactionPrompt).toContain(
          EXTRACTION_SILENT_LOCKED_LABEL,
        );

        const alarmPoint = harness.getPoint(NEAR_ID);
        expect(alarmPoint?.isLocked()).toBe(false);
        expect(alarmPoint?.getLabel()).toBe(EXTRACTION_ALARM_LABEL);

        expect(harness.silentEvents.at(-1)).toEqual({
          extractionId: FAR_ID,
          kind,
          lockState: 'locked',
          hint: SILENT_TRIGGER_HINTS[kind],
        });
        expect(gameBus.getSilentExtractionState()).toEqual({
          extractionId: FAR_ID,
          kind,
          lockState: 'locked',
          hint: SILENT_TRIGGER_HINTS[kind],
        });
      } finally {
        harness.cleanup();
      }
    }
  });

  it('interagir trancada devolve a dica exata do gatilho sem destravar', () => {
    for (const kind of SILENT_TRIGGER_KINDS) {
      gameBus.clear();
      const harness = makeHarness({ kind });
      try {
        harness.getPoint(FAR_ID)?.interact();
        expect(harness.lockedInteractions.at(-1)).toEqual({
          extractionId: FAR_ID,
          kind,
          hint: SILENT_TRIGGER_HINTS[kind],
        });
        expect(harness.system.isSilentLocked()).toBe(true);
        expect(harness.unlockedEvents).toHaveLength(0);
      } finally {
        harness.cleanup();
      }
    }
  });

  it('sem callback dedicado, a dica ainda é publicada como toast', () => {
    const harness = makeHarness({ kind: 'override', withLockedCallback: false });
    try {
      harness.getPoint(FAR_ID)?.interact();
      expect(harness.toasts).toEqual([SILENT_TRIGGER_HINTS.override]);
      expect(harness.system.isSilentLocked()).toBe(true);
    } finally {
      harness.cleanup();
    }
  });

  it('trancada não acumula canal nem completa mesmo segurando E por 3 s', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 800, y: 400 });
      harness.setHolding(true);
      advance(harness.system, 3_500);
      expect(harness.system.getChannelState().heldMs).toBe(0);
      expect(harness.completed).toEqual([]);
      expect(harness.waves).toEqual([]);
      expect(harness.noises).toEqual([]);
    } finally {
      harness.cleanup();
    }
  });

  it('unlockSilent troca visual/prompt/estado, publica e libera o canal de 3 s sem ondas', () => {
    const harness = makeHarness({
      kind: 'hacker',
      withTextures: true,
      catalog: catalogAllTerminals(),
    });
    try {
      const point = harness.getPoint(FAR_ID);
      expect(point?.isUsingFallback()).toBe(false);
      expect(point?.isTerminalActive()).toBe(false);
      expect(point?.isLocked()).toBe(true);

      expect(harness.system.unlockSilent()).toBe(true);
      expect(harness.system.unlockSilent()).toBe(true); // idempotente
      expect(point?.isLocked()).toBe(false);
      expect(point?.isTerminalActive()).toBe(true);
      expect(point?.getLabel()).toBe(EXTRACTION_SILENT_READY_LABEL);
      expect(point?.interactionPrompt).toContain(
        EXTRACTION_SILENT_READY_LABEL,
      );
      expect(harness.unlockedEvents).toEqual([
        { extractionId: FAR_ID, kind: 'hacker' },
      ]);
      expect(harness.silentEvents.at(-1)).toMatchObject({
        extractionId: FAR_ID,
        lockState: 'ready',
      });
      expect(gameBus.getSilentExtractionState()?.lockState).toBe('ready');

      harness.setCenter({ x: 800, y: 400 });
      harness.setHolding(true);
      advance(harness.system, 1_000);
      const active = harness.extractionEvents.at(-1);
      expect(active).toMatchObject({
        extractionId: FAR_ID,
        variant: 'silent',
        lockState: 'ready',
        hint: SILENT_TRIGGER_HINTS.hacker,
        triggerKind: 'hacker',
        hostileWarning: false,
      });
      expect(harness.completed).toEqual([]);

      advance(harness.system, 2_300);
      expect(harness.completed).toEqual([FAR_ID]);
      expect(harness.extractionEvents.at(-1)).toBeNull();
      expect(harness.waves).toEqual([]);
      expect(harness.noises).toEqual([]);
    } finally {
      harness.cleanup();
    }
  });

  it('reset volta a trancar a saída silenciosa e limpa canal/eventos', () => {
    const harness = makeHarness({ kind: 'lever' });
    try {
      harness.setCenter({ x: 800, y: 400 });
      harness.system.unlockSilent();
      harness.setHolding(true);
      advance(harness.system, 500);
      expect(harness.system.getSilentLockState()).toBe('ready');

      harness.system.reset();
      expect(harness.system.getSilentLockState()).toBe('locked');
      expect(harness.getPoint(FAR_ID)?.isLocked()).toBe(true);
      expect(harness.system.getChannelState().heldMs).toBe(0);
      expect(harness.silentEvents.at(-1)?.lockState).toBe('locked');
      expect(harness.extractionEvents.at(-1)).toBeNull();

      // Não acumula mais enquanto trancada.
      advance(harness.system, 3_500);
      expect(harness.completed).toEqual([]);
    } finally {
      harness.cleanup();
    }
  });

  it('fallback geométrico do terminal silencioso funciona sem catálogo/texturas', () => {
    const harness = makeHarness({ withTextures: false });
    try {
      const point = harness.getPoint(FAR_ID);
      expect(point?.isUsingFallback()).toBe(true);
      expect(point?.isTerminalActive()).toBe(false);
      expect(harness.system.unlockSilent()).toBe(true);
      expect(point?.isLocked()).toBe(false);
      expect(point?.isTerminalActive()).toBe(false);
      expect(point?.interactionPrompt).toContain(
        EXTRACTION_SILENT_READY_LABEL,
      );
    } finally {
      harness.cleanup();
    }
  });

  it('não afeta o fluxo de alarme existente', () => {
    const harness = makeHarness({ kind: 'lever' });
    try {
      harness.setCenter({ x: 200, y: 400 });
      expect(harness.system.isSilentLocked()).toBe(true);
      expect(harness.system.activate(NEAR_ID)).toBe(true);
      expect(harness.system.getAlarmPhase()).toBe('alarm');
      expect(harness.getPoint(NEAR_ID)?.getLabel()).toBe(EXTRACTION_ALARM_LABEL);
      advance(harness.system, 2_100);
      expect(harness.waves).toHaveLength(2);
      expect(harness.system.isSilentLocked()).toBe(true);
    } finally {
      harness.cleanup();
    }
  });
});
