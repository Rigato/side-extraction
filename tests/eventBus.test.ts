import { describe, expect, it, vi } from 'vitest';
import type { CatalogReport, CatalogStatus } from '../src/shared/assets';
import { TypedEventBus } from '../src/shared/eventBus';
import type { GameEventMap } from '../src/shared/events';
import { GameBus } from '../src/shared/gameBus';
import type { RunStats } from '../src/shared/raid';
import type { GameState, TacticalHudState } from '../src/shared/state';

interface TestEvents {
  ping: { value: number };
  reset: undefined;
}

function makeState(tick: number): GameState {
  return {
    tick,
    fps: 60,
    player: {
      position: { x: 480, y: 1680 },
      velocity: { x: 0, y: 0 },
      grounded: true,
      crouching: false,
      facing: 1,
      aimAngle: 0,
      weightRatio: 0.5,
      grapple: 'idle',
    },
    run: {
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      ammo: 30,
      reserveAmmo: 120,
      backpackWeightKg: 20,
      maxBackpackWeightKg: 40,
      extractionProximity: null,
      raidSeed: 4242,
      raidClockMs: 840_000,
      extractionChannelMs: null,
      status: 'active',
      inventory: {
        weightKg: 20,
        maxWeightKg: 40,
        usedSlots: 0,
        totalSlots: 48,
        itemCount: 0,
      },
      weapon: null,
      interactPrompt: null,
      enemiesAlive: 0,
    },
  };
}

const catalogReport: CatalogReport = {
  catalog: {
    version: '0.1.0',
    grid: {
      tileSize: 48,
      characterHeight: 144,
      unit: 'px',
    },
    assets: {},
  },
  fallbackKeys: [],
  failedKeys: [],
};

describe('TypedEventBus', () => {
  it('entrega o payload e permite unsubscribe idempotente', () => {
    const bus = new TypedEventBus<TestEvents>();
    const handler = vi.fn();
    const unsubscribe = bus.on('ping', handler);

    bus.emit('ping', { value: 1 });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ value: 1 });

    unsubscribe();
    unsubscribe();
    bus.emit('ping', { value: 2 });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('aceita payload undefined para eventos de comando', () => {
    const bus = new TypedEventBus<TestEvents>();
    const handler = vi.fn();

    bus.on('reset', handler);
    bus.emit('reset', undefined);

    expect(handler).toHaveBeenCalledWith(undefined);
  });

  it('once dispara uma única vez', () => {
    const bus = new TypedEventBus<TestEvents>();
    const handler = vi.fn();

    bus.once('ping', handler);
    bus.emit('ping', { value: 1 });
    bus.emit('ping', { value: 2 });

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ value: 1 });
  });

  it('once pode ser cancelado antes do emit', () => {
    const bus = new TypedEventBus<TestEvents>();
    const handler = vi.fn();
    const unsubscribe = bus.once('ping', handler);

    unsubscribe();
    bus.emit('ping', { value: 1 });

    expect(handler).not.toHaveBeenCalled();
  });

  it('off remove apenas o handler informado', () => {
    const bus = new TypedEventBus<TestEvents>();
    const first = vi.fn();
    const second = vi.fn();

    bus.on('ping', first);
    bus.on('ping', second);
    bus.off('ping', first);
    bus.emit('ping', { value: 1 });

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('clear remove todos os listeners', () => {
    const bus = new TypedEventBus<TestEvents>();
    const handler = vi.fn();

    bus.on('ping', handler);
    bus.clear();
    bus.emit('ping', { value: 1 });

    expect(handler).not.toHaveBeenCalled();
  });

  it('mantém a rodada de emit estável quando um handler cancela outro', () => {
    const bus = new TypedEventBus<TestEvents>();
    const calls: string[] = [];
    const second: { remove: () => void } = { remove: () => undefined };
    let removeFirst: () => void = () => undefined;

    removeFirst = bus.on('ping', () => {
      calls.push('first');
      removeFirst();
      second.remove();
    });
    second.remove = bus.on('ping', () => {
      calls.push('second');
    });

    bus.emit('ping', { value: 1 });
    bus.emit('ping', { value: 2 });

    expect(calls).toEqual(['first', 'second']);
  });

  it('aceita os payloads de raid do contrato v0.3', () => {
    const bus = new TypedEventBus<GameEventMap>();
    const started = vi.fn();
    const ended = vi.fn();
    const stats: RunStats = {
      outcome: 'dead',
      cause: 'killed',
      seed: 4242,
      elapsedMs: 120_000,
      kills: 1,
      carried: null,
      lost: [{ defId: 'loot_scrap', name: 'Sucata', quantity: 2 }],
    };

    bus.on('run:started', started);
    bus.on('run:ended', ended);

    bus.emit('cmd:startRun', { seed: 42 });
    bus.emit('run:started', { seed: 4242 });
    bus.emit('run:ended', { outcome: 'dead', cause: 'killed', stats });
    bus.emit('extraction:state', null);

    expect(started).toHaveBeenCalledWith({ seed: 4242 });
    expect(ended).toHaveBeenCalledWith({
      outcome: 'dead',
      cause: 'killed',
      stats,
    });
  });

  it('aceita o payload de extração sob pressão do WP1.1', () => {
    const bus = new TypedEventBus<GameEventMap>();
    const handler = vi.fn();
    bus.on('extraction:state', handler);

    const payload = {
      extractionId: 'extraction-north-0',
      variant: 'alarm' as const,
      phase: 'alarm' as const,
      heldMs: 6_000,
      totalMs: 18_000,
      remainingMs: 12_000,
      progress: 1 / 3,
      hostileWarning: true,
      reinforcementWave: 1,
    };

    bus.emit('extraction:state', payload);
    expect(handler).toHaveBeenCalledWith(payload);
  });

  it('aceita os payloads tático/granada/cofre do contrato v0.4', () => {
    const bus = new TypedEventBus<GameEventMap>();
    const thrown = vi.fn();
    const opened = vi.fn();
    const exploded = vi.fn();
    const hud = vi.fn();
    const tactical: TacticalHudState = {
      grenadeCount: 2,
      hasKeycard: true,
      vaultDoorOpen: false,
    };

    bus.on('cmd:throwGrenade', thrown);
    bus.on('cmd:openVaultDoor', opened);
    bus.on('combat:explosion', exploded);
    bus.on('hud:tactical', hud);
    bus.emit('cmd:throwGrenade', { x: 960, y: 540 });
    bus.emit('cmd:openVaultDoor', { doorId: 'vault-door-1' });
    bus.emit('combat:explosion', { x: 960, y: 540, radiusPx: 160 });
    bus.emit('hud:tactical', tactical);

    expect(thrown).toHaveBeenCalledWith({ x: 960, y: 540 });
    expect(opened).toHaveBeenCalledWith({ doorId: 'vault-door-1' });
    expect(exploded).toHaveBeenCalledWith({ x: 960, y: 540, radiusPx: 160 });
    expect(hud).toHaveBeenCalledWith(tactical);
  });

  it('aceita os payloads de progressão RPG (WP3.2)', () => {
    const bus = new TypedEventBus<GameEventMap>();
    const allocate = vi.fn();
    const respec = vi.fn();
    const grant = vi.fn();
    const skillTree = vi.fn();
    const xp = vi.fn();
    bus.on('cmd:allocateSkill', allocate);
    bus.on('cmd:respecSkills', respec);
    bus.on('cmd:grantXp', grant);
    bus.on('ui:skillTree', skillTree);
    bus.on('progression:xpGained', xp);

    bus.emit('cmd:allocateSkill', { nodeId: 'combat_reload' });
    bus.emit('cmd:respecSkills', undefined);
    bus.emit('cmd:grantXp', { amount: 120 });
    bus.emit('ui:skillTree', { open: true });
    const summary = {
      xp: 120,
      levelBefore: 1,
      levelAfter: 2,
      pointsGained: 1,
      leveledUp: true,
      source: 'grant' as const,
    };
    bus.emit('progression:xpGained', summary);

    expect(allocate).toHaveBeenCalledWith({ nodeId: 'combat_reload' });
    expect(respec).toHaveBeenCalledWith(undefined);
    expect(grant).toHaveBeenCalledWith({ amount: 120 });
    expect(skillTree).toHaveBeenCalledWith({ open: true });
    expect(xp).toHaveBeenCalledWith(summary);
  });
});

describe('GameBus', () => {
  it('retém o último snapshot e notifica os listeners', () => {
    const bus = new GameBus();
    const listener = vi.fn();
    const state = makeState(7);

    const unsubscribe = bus.on('state:snapshot', listener);
    bus.publishState(state);

    expect(bus.getSnapshot()).toBe(state);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(state);

    unsubscribe();
    bus.publishState(makeState(8));

    expect(bus.getSnapshot()?.tick).toBe(8);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('retém catálogo e status independentemente', () => {
    const bus = new GameBus();
    const catalogListener = vi.fn();
    const statusListener = vi.fn();
    const status: CatalogStatus = {
      state: 'ready',
      total: 12,
      loaded: 0,
      fallback: 12,
      failed: 0,
    };

    bus.on('catalog:loaded', catalogListener);
    bus.on('catalog:status', statusListener);

    bus.publishCatalog(catalogReport);
    bus.publishCatalogStatus(status);

    expect(bus.getCatalog()).toBe(catalogReport);
    expect(bus.getCatalogStatus()).toBe(status);
    expect(catalogListener).toHaveBeenCalledWith(catalogReport);
    expect(statusListener).toHaveBeenCalledWith(status);
  });

  it('clear também descarta os valores retidos', () => {
    const bus = new GameBus();

    bus.publishState(makeState(1));
    bus.publishCatalog(catalogReport);
    bus.publishCatalogStatus({
      state: 'ready',
      total: 0,
      loaded: 0,
      fallback: 0,
      failed: 0,
    });

    bus.clear();

    expect(bus.getSnapshot()).toBeNull();
    expect(bus.getCatalog()).toBeNull();
    expect(bus.getCatalogStatus()).toBeNull();
  });

  it('retém e substitui o último hud:tactical (granadas/keycard/porta)', () => {
    const bus = new GameBus();
    const listener = vi.fn();
    const unsubscribe = bus.on('hud:tactical', listener);
    const first: TacticalHudState = {
      grenadeCount: 3,
      hasKeycard: true,
      vaultDoorOpen: false,
    };

    expect(bus.getTacticalHud()).toBeNull();
    bus.publishTacticalHud(first);
    expect(bus.getTacticalHud()).toBe(first);
    expect(listener).toHaveBeenCalledWith(first);

    const second: TacticalHudState = {
      grenadeCount: 2,
      hasKeycard: false,
      vaultDoorOpen: true,
    };
    bus.publishTacticalHud(second);
    expect(bus.getTacticalHud()).toBe(second);
    unsubscribe();
    bus.publishTacticalHud(first);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(bus.getTacticalHud()).toBe(first);
  });

  it('clear também descarta o hud:tactical retido', () => {
    const bus = new GameBus();
    bus.publishTacticalHud({ grenadeCount: 1, hasKeycard: true, vaultDoorOpen: false });
    expect(bus.getTacticalHud()).not.toBeNull();

    bus.clear();
    expect(bus.getTacticalHud()).toBeNull();
  });

  it('permite retry de boot depois de um status de erro', () => {
    const bus = new GameBus();

    bus.publishCatalogStatus({
      state: 'error',
      total: 0,
      loaded: 0,
      fallback: 0,
      failed: 0,
      error: 'falha de teste',
    });
    expect(bus.getCatalogStatus()?.state).toBe('error');

    bus.publishCatalogStatus({
      state: 'loading',
      total: 0,
      loaded: 0,
      fallback: 0,
      failed: 0,
    });
    expect(bus.getCatalogStatus()?.state).toBe('loading');
  });
});
