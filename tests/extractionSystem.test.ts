/**
 * Integração headless do WP1.1 — extração sob pressão.
 *
 * Nenhum Phaser é carregado: a cena é um dublê mínimo (containers, graphics e
 * tweens) e o sistema recebe todas as portas por injeção. Cobre a máquina de
 * estados do alarme, o canal silencioso, dano, ondas determinísticas, pausa de
 * UI, contrato de `extraction:state` e fallback de sprite do terminal.
 */
import type Phaser from 'phaser';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import { gameBus } from '../src/shared/gameBus';
import type { SectorExtractionPoint } from '../src/shared/sector';
import type { Vec2 } from '../src/shared/state';
import {
  ExtractionSystem,
  type ExtractionStatePayload,
  type ExtractionWavePayload,
} from '../src/game/systems/ExtractionSystem';

/* -------------------------------------------------------------------------- */
/* Dublês de Phaser                                                           */
/* -------------------------------------------------------------------------- */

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

function makeScene(options: { withTextures?: boolean } = {}): Phaser.Scene {
  const withTextures = options.withTextures === true;
  return {
    add: {
      container: () => new FakeContainer(),
      graphics: () => new FakeGraphics(),
      image: () => new FakeImage(),
    },
    tweens: {
      add: () => new FakeTween(),
    },
    textures: {
      exists: () => withTextures,
      getFrame: () => ({ width: 108, height: 168 }),
    },
  } as unknown as Phaser.Scene;
}

/* -------------------------------------------------------------------------- */
/* Catálogo e layout de teste                                                 */
/* -------------------------------------------------------------------------- */

function emptyCatalog(): AssetCatalog {
  return {
    version: 'test',
    grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
    assets: {},
  };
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
    fallback: { shape: 'rect', color: '#f59e0b', label: 'TERM' },
    tags: ['extraction'],
    available: true,
  };
}

function catalogWithTerminals(): AssetCatalog {
  const catalog = emptyCatalog();
  catalog.assets['prop_extraction_terminal_idle'] =
    terminalEntry('prop_extraction_terminal_idle');
  catalog.assets['prop_extraction_terminal_active'] =
    terminalEntry('prop_extraction_terminal_active');
  return catalog;
}

const NEAR_ID = 'extraction-near-0';
const FAR_ID = 'extraction-far-1';

const POINTS: readonly SectorExtractionPoint[] = [
  { id: NEAR_ID, roomId: 'hall-near', x: 200, y: 400 },
  { id: FAR_ID, roomId: 'hall-far', x: 800, y: 400 },
];

const SPAWN: Vec2 = { x: 200, y: 400 };

/* -------------------------------------------------------------------------- */
/* Harness                                                                    */
/* -------------------------------------------------------------------------- */

interface Harness {
  readonly system: ExtractionSystem;
  readonly completed: string[];
  readonly waves: ExtractionWavePayload[];
  readonly noises: { x: number; y: number; radius: number }[];
  readonly events: (ExtractionStatePayload | null)[];
  readonly setCenter: (point: Vec2) => void;
  readonly setHolding: (value: boolean) => void;
  readonly setActive: (value: boolean) => void;
}

interface HarnessOptions {
  readonly withTextures?: boolean;
  readonly catalog?: AssetCatalog;
  readonly alarmDurationMs?: number;
}

function makeHarness(options: HarnessOptions = {}): Harness {
  let center: Vec2 = { x: SPAWN.x, y: SPAWN.y };
  let holding = false;
  let active = true;
  const completed: string[] = [];
  const waves: ExtractionWavePayload[] = [];
  const noises: { x: number; y: number; radius: number }[] = [];
  const events: (ExtractionStatePayload | null)[] = [];

  const unsubscribe = gameBus.on('extraction:state', (state) => {
    events.push(state);
  });

  const alarmDurationMs = options.alarmDurationMs ?? 2_000;

  const system = new ExtractionSystem({
    scene: makeScene({ withTextures: options.withTextures }),
    catalog: options.catalog ?? emptyCatalog(),
    extractionPoints: POINTS,
    spawnPoint: SPAWN,
    getPlayerCenter: () => center,
    isGameplayActive: () => active,
    isHoldingInteract: () => holding,
    onComplete: (id) => {
      completed.push(id);
    },
    noise: {
      emit: (x, y, radius) => {
        noises.push({ x, y, radius });
      },
    },
    onReinforcementWave: (payload) => {
      waves.push(payload);
    },
    tuning: {
      alarmDurationMs,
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
    events,
    setCenter: (point) => {
      center = point;
    },
    setHolding: (value) => {
      holding = value;
    },
    setActive: (value) => {
      active = value;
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

function lastPayload(
  events: (ExtractionStatePayload | null)[],
): ExtractionStatePayload | null {
  return events.at(-1) ?? null;
}

beforeEach(() => {
  gameBus.clear();
});

/* -------------------------------------------------------------------------- */
/* Testes                                                                     */
/* -------------------------------------------------------------------------- */

describe('ExtractionSystem — variantes determinísticas', () => {
  it('o ponto mais distante do spawn é silencioso; os demais são alarme', () => {
    const harness = makeHarness();
    try {
      expect(harness.system.getVariant(FAR_ID)).toBe('silent');
      expect(harness.system.getVariant(NEAR_ID)).toBe('alarm');
      expect(harness.system.getPoints().map((point) => point.variant)).toEqual([
        'alarm',
        'silent',
      ]);
    } finally {
      harness.system.destroy();
    }
  });

  it('ativa apenas ponto de alarme dentro do raio de ativação', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 800, y: 400 });
      expect(harness.system.activate(NEAR_ID)).toBe(false);
      expect(harness.system.activate(FAR_ID)).toBe(false);

      harness.setCenter({ x: 200, y: 400 });
      expect(harness.system.activate(FAR_ID)).toBe(false);
      expect(harness.system.activate(NEAR_ID)).toBe(true);
      expect(harness.system.getAlarmPhase()).toBe('alarm');
      expect(harness.system.activate(NEAR_ID)).toBe(false);

      expect(harness.noises).toHaveLength(1);
      expect(harness.noises[0]?.radius).toBe(1_500);
    } finally {
      harness.system.destroy();
    }
  });
});

describe('ExtractionSystem — canal silencioso (variante de menor risco)', () => {
  it('completa após 3 s de E mantido no raio do ponto silencioso', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 800, y: 400 });
      expect(harness.system.getSilentLockState()).toBe('locked');
      expect(harness.system.unlockSilent()).toBe(true);
      harness.setHolding(true);

      expect(harness.system.getVariant(FAR_ID)).toBe('silent');
      advance(harness.system, 2_900);
      expect(harness.completed).toEqual([]);
      // O primeiro tick apenas registra o alvo (heldMs 0), como no WP2.
      expect(harness.system.getChannelState().heldMs).toBe(2_650);

      advance(harness.system, 350);
      expect(harness.completed).toEqual([FAR_ID]);
    } finally {
      harness.system.destroy();
    }
  });

  it('dano cancela o canal silencioso e zera o progresso', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 800, y: 400 });
      harness.system.unlockSilent();
      harness.setHolding(true);
      advance(harness.system, 1_000);

      gameBus.emit('combat:hit', {
        targetId: 'player',
        damage: 12,
        x: 800,
        y: 400,
      });
      harness.system.update(100);

      expect(harness.system.getChannelState()).toEqual({
        extractionId: null,
        heldMs: 0,
      });
      expect(harness.completed).toEqual([]);
    } finally {
      harness.system.destroy();
    }
  });

  it('soltar E ou sair do raio cancela o canal', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 800, y: 400 });
      harness.system.unlockSilent();
      harness.setHolding(true);
      advance(harness.system, 750);
      harness.setHolding(false);
      harness.system.update(100);
      expect(harness.system.getChannelState().heldMs).toBe(0);

      harness.setHolding(true);
      advance(harness.system, 750);
      harness.setCenter({ x: 800, y: 600 });
      harness.system.update(100);
      expect(harness.system.getChannelState().heldMs).toBe(0);
      expect(harness.completed).toEqual([]);
    } finally {
      harness.system.destroy();
    }
  });

  it('o ponto de alarme NÃO acumula canal com E mantido', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.setHolding(true);
      advance(harness.system, 3_000);

      expect(harness.system.getChannelState().heldMs).toBe(0);
      expect(harness.system.getAlarmPhase()).toBe('idle');
      expect(harness.completed).toEqual([]);
    } finally {
      harness.system.destroy();
    }
  });
});

describe('ExtractionSystem — alarme de sinalizador', () => {
  it('inicia a contagem, emite ruído e libera 1–2 ondas determinísticas', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      expect(harness.system.activate(NEAR_ID)).toBe(true);

      const started = lastPayload(harness.events);
      expect(started?.phase).toBe('alarm');
      expect(started?.variant).toBe('alarm');
      expect(started?.totalMs).toBe(2_000);
      expect(started?.hostileWarning).toBe(true);

      advance(harness.system, 499);
      expect(harness.waves).toHaveLength(0);

      advance(harness.system, 1);
      expect(harness.waves).toEqual([
        { extractionId: NEAR_ID, wave: 1, x: 200, y: 400 },
      ]);

      advance(harness.system, 700);
      expect(harness.waves).toHaveLength(2);
      expect(harness.waves[1]?.wave).toBe(2);

      // Ruído: ativação + uma vez por onda.
      expect(harness.noises).toHaveLength(3);
    } finally {
      harness.system.destroy();
    }
  });

  it('vira ready no fim da contagem e o embarque na zona conclui', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);

      advance(harness.system, 2_000);
      expect(harness.system.getAlarmPhase()).toBe('ready');
      expect(lastPayload(harness.events)?.phase).toBe('ready');
      expect(harness.completed).toEqual([]);

      harness.system.update(100);
      expect(harness.system.getAlarmPhase()).toBe('boarding');

      advance(harness.system, 399);
      expect(harness.completed).toEqual([]);
      advance(harness.system, 1);
      expect(harness.completed).toEqual([NEAR_ID]);
    } finally {
      harness.system.destroy();
    }
  });

  it('dano NÃO cancela o alarme nem o embarque', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      advance(harness.system, 600);

      gameBus.emit('combat:hit', {
        targetId: 'player',
        damage: 30,
        x: 200,
        y: 400,
      });
      advance(harness.system, 250);
      expect(harness.system.getAlarmPhase()).toBe('alarm');

      // Continua na zona: o alarme libera e o embarque conclui mesmo após dano.
      advance(harness.system, 2_000);
      expect(harness.completed).toEqual([NEAR_ID]);
      expect(harness.system.getAlarmPhase()).toBe('idle');
      expect(lastPayload(harness.events)).toBeNull();
    } finally {
      harness.system.destroy();
    }
  });

  it('sair da zona não cancela a contagem, mas interrompe o embarque', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      advance(harness.system, 1_000);

      harness.setCenter({ x: 800, y: 400 });
      advance(harness.system, 1_000);
      expect(harness.system.getAlarmPhase()).toBe('ready');

      // Entra na zona: começa o embarque; sair volta para ready.
      harness.setCenter({ x: 200, y: 400 });
      harness.system.update(100);
      expect(harness.system.getAlarmPhase()).toBe('boarding');

      harness.setCenter({ x: 800, y: 400 });
      harness.system.update(100);
      expect(harness.system.getAlarmPhase()).toBe('ready');
      expect(harness.completed).toEqual([]);
    } finally {
      harness.system.destroy();
    }
  });

  it('pausa de UI congela a contagem e NÃO cancela o alarme', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      advance(harness.system, 750);

      harness.setActive(false);
      advance(harness.system, 3_000);
      expect(harness.system.getAlarmPhase()).toBe('alarm');
      expect(harness.system.getState().elapsedMs).toBe(750);

      harness.setActive(true);
      advance(harness.system, 250);
      expect(harness.system.getState().elapsedMs).toBe(1_000);
    } finally {
      harness.system.destroy();
    }
  });

  it('publica o contrato completo e volta a null no reset', () => {
    const harness = makeHarness();
    try {
      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      advance(harness.system, 500);

      const payload = lastPayload(harness.events);
      expect(payload).not.toBeNull();
      expect(payload).toMatchObject({
        extractionId: NEAR_ID,
        variant: 'alarm',
        phase: 'alarm',
        totalMs: 2_000,
        hostileWarning: true,
        reinforcementWave: 1,
      });
      expect(payload?.heldMs).toBe(500);
      expect(payload?.remainingMs).toBe(1_500);
      expect(payload?.progress).toBeCloseTo(0.25, 6);

      harness.system.reset();
      expect(lastPayload(harness.events)).toBeNull();
      expect(harness.system.getAlarmPhase()).toBe('idle');
    } finally {
      harness.system.destroy();
    }
  });
});

describe('ExtractionSystem — terminal e fallback de sprite', () => {
  it('sem texturas usa fallback geométrico e ativa o anel de alarme', () => {
    const harness = makeHarness();
    try {
      const point = harness.system.getPoints()[0];
      expect(point?.isUsingFallback()).toBe(true);
      expect(point?.isTerminalActive()).toBe(false);

      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      expect(point?.getVisualPhase()).toBe('alarm');
      // Sem PNG ativo, o fallback é redesenhado; não há imagem ativa.
      expect(point?.isTerminalActive()).toBe(false);
      expect(point?.interactionPrompt).toBe('DEFENDER EXTRAÇÃO');
    } finally {
      harness.system.destroy();
    }
  });

  it('com os PNGs do catálogo troca idle → active e usa pivot base-centro', () => {
    const harness = makeHarness({
      withTextures: true,
      catalog: catalogWithTerminals(),
    });
    try {
      const point = harness.system.getPoints()[0];
      expect(point?.isUsingFallback()).toBe(false);
      expect(point?.isTerminalActive()).toBe(false);

      harness.setCenter({ x: 200, y: 400 });
      harness.system.activate(NEAR_ID);
      expect(point?.isTerminalActive()).toBe(true);
      expect(point?.getVisualPhase()).toBe('alarm');
      expect(point?.interactionPrompt).toBe('DEFENDER EXTRAÇÃO');
    } finally {
      harness.system.destroy();
    }
  });
});
