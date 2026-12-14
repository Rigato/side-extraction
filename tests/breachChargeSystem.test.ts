/**
 * WP2.1 — `BreachChargeSystem` headless com dublês + pipeline real do
 * `ExplosionSystem` (combat/noise falsos). Cobre plantio, recusa sem alvo,
 * contagem regressiva, detonação única, múltiplas cargas, pausa e reset.
 */
import { describe, expect, it } from 'vitest';
import type { FactionId } from '../src/shared/combat';
import {
  BREACH_CHARGE_EXPLOSION,
  BREACH_CHARGE_ITEM_ID,
  BREACH_CHARGE_SHAKE,
  BREACH_CHARGE_TIMER_MS,
  type BreachTarget,
} from '../src/shared/breachMath';
import type { Damageable } from '../src/shared/ports';
import type { RectLike } from '../src/shared/combat';
import { GameBus } from '../src/shared/gameBus';
import { createDefaultSave } from '../src/shared/persistence';
import {
  ExplosionSystem,
  type ExplosionDamagePort,
  type ExplosionNoisePort,
} from '../src/game/systems/ExplosionSystem';
import { InventorySystem } from '../src/game/systems/InventorySystem';
import {
  BreachChargeSystem,
  type BreachChargeState,
  type BreachChargeVisual,
  type BreachDetonation,
  type BreachExplosionResult,
} from '../src/game/systems/BreachChargeSystem';

interface FakeVisual extends BreachChargeVisual {
  updates: BreachChargeState[];
  destroyed: boolean;
}

function makeVisual(): FakeVisual {
  return {
    updates: [],
    destroyed: false,
    update(charge: BreachChargeState): void {
      this.updates.push(charge);
    },
    destroy(): void {
      this.destroyed = true;
    },
  };
}

class FakeDamage implements ExplosionDamagePort {
  readonly calls: { id: string; damage: number }[] = [];

  applyExplosionDamage(target: Damageable, amount: number): boolean {
    this.calls.push({ id: target.id, damage: amount });
    return true;
  }
}

class FakeNoise implements ExplosionNoisePort {
  readonly calls: number[] = [];

  emitExplosion(): void {
    this.calls.push(1);
  }
}

function target(
  id: string,
  x: number,
  y = 0,
  kind: BreachTarget['kind'] = 'fragile',
): BreachTarget {
  return { id, kind, x, y, width: 48, height: 96 };
}

interface Harness {
  system: BreachChargeSystem;
  readonly visuals: FakeVisual[];
  readonly explodeCalls: { x: number; y: number; damage: number; radiusPx: number }[];
  readonly destroyedIds: string[];
  readonly fragileMarked: string[];
  readonly detonations: BreachDetonation[];
  readonly shakes: number[];
  player: { center: { x: number; y: number }; facing: number };
  targets: BreachTarget[];
  fragileResult: string[];
  visionDirtyCalls: number;
}

function makeHarness(): Harness {
  const visuals: FakeVisual[] = [];
  const explodeCalls: Harness['explodeCalls'] = [];
  const destroyedIds: string[] = [];
  const fragileMarked: string[] = [];
  const detonations: BreachDetonation[] = [];
  const shakes: number[] = [];
  const marked = new Set<string>();

  const harness: Harness = {
    visuals,
    explodeCalls,
    destroyedIds,
    fragileMarked,
    detonations,
    shakes,
    player: { center: { x: 90, y: 40 }, facing: 1 },
    targets: [target('fragile-0', 100, 0)],
    fragileResult: ['fragile-0'],
    visionDirtyCalls: 0,
    system: null as unknown as BreachChargeSystem,
  };

  const system = new BreachChargeSystem({
    getPlayer: () =>
      harness.player
        ? { center: harness.player.center, facing: harness.player.facing }
        : null,
    getTargets: () => harness.targets,
    explode: (center, spec, faction: FactionId): BreachExplosionResult => {
      explodeCalls.push({
        x: center.x,
        y: center.y,
        damage: spec.damage,
        radiusPx: spec.radiusPx,
      });
      expect(faction).toBe('player');
      return { destroyedSolidIds: harness.fragileResult };
    },
    onFragileDestroyed: (id) => {
      if (marked.has(id)) {
        return false;
      }
      marked.add(id);
      fragileMarked.push(id);
      return true;
    },
    onVisionBlockersDirty: () => {
      harness.visionDirtyCalls += 1;
    },
    onDetonation: (detonation) => {
      detonations.push(detonation);
    },
    createVisual: () => {
      const visual = makeVisual();
      visuals.push(visual);
      return visual;
    },
    shake: (intensity) => {
      shakes.push(intensity);
    },
  });
  harness.system = system;
  return harness;
}

describe('BreachChargeSystem — plantio e recusa', () => {
  it('planta no alvo elegível e cria visual com timer cheio', () => {
    const h = makeHarness();
    const result = h.system.tryPlant();

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.charge).toMatchObject({
      targetId: 'fragile-0',
      targetKind: 'fragile',
      x: 98,
      y: 40,
      side: 'left',
      totalMs: BREACH_CHARGE_TIMER_MS,
      remainingMs: BREACH_CHARGE_TIMER_MS,
      elapsedMs: 0,
    });
    expect(h.system.getActiveCount()).toBe(1);
    expect(h.visuals).toHaveLength(1);
    expect(h.visuals[0]?.updates).toHaveLength(1);
  });

  it('recusa sem alvo, sem jogador ou no limite sem criar visual', () => {
    const h = makeHarness();
    h.targets = [];
    expect(h.system.tryPlant()).toEqual({ ok: false, reason: 'no-target' });
    expect(h.visuals).toHaveLength(0);

    h.targets = [target('fragile-0', 100, 0)];
    h.player = null as unknown as Harness['player'];
    expect(h.system.tryPlant()).toEqual({ ok: false, reason: 'no-player' });

    h.player = { center: { x: 90, y: 40 }, facing: 1 };
    const limited = new BreachChargeSystem({
      getPlayer: () => ({ center: { x: 90, y: 40 }, facing: 1 }),
      getTargets: () => [target('fragile-0', 100, 0)],
      explode: () => ({ destroyedSolidIds: [] }),
      maxActive: 1,
      createVisual: makeVisual,
    });
    expect(limited.tryPlant().ok).toBe(true);
    expect(limited.tryPlant()).toEqual({ ok: false, reason: 'max-charges' });
    expect(limited.getActiveCount()).toBe(1);
  });

  it('useItem via InventorySystem não consome a carga fora de alcance', () => {
    const h = makeHarness();
    h.targets = [];

    const bus = new GameBus();
    const save = {
      ...createDefaultSave(),
      backpack: {
        width: 8,
        height: 6,
        items: [
          {
            instance: {
              instanceId: 'charge-bag',
              defId: BREACH_CHARGE_ITEM_ID,
              quantity: 1,
            },
            x: 0,
            y: 0,
          },
        ],
      },
    };
    const inventory = new InventorySystem({
      bus,
      initialSave: save,
      saveSink: null,
      onUseItem: (_item, def) => {
        if (def.id !== BREACH_CHARGE_ITEM_ID) {
          return false;
        }
        return h.system.tryPlant().ok;
      },
    });

    expect(inventory.useItem('charge-bag')).toBe(false);
    expect(
      inventory.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'charge-bag',
      ),
    ).toBe(true);
    expect(h.system.getActiveCount()).toBe(0);

    h.targets = [target('fragile-0', 100, 0)];
    expect(inventory.useItem('charge-bag')).toBe(true);
    expect(
      inventory.getBackpack().items.some(
        (entry) => entry.instance.instanceId === 'charge-bag',
      ),
    ).toBe(false);
    expect(h.system.getActiveCount()).toBe(1);

    // Consumido uma única vez: segunda chamada não encontra o item.
    expect(inventory.useItem('charge-bag')).toBe(false);
    expect(h.system.getActiveCount()).toBe(1);
    inventory.dispose();
  });
});

describe('BreachChargeSystem — contagem regressiva e detonação', () => {
  it('conta o tempo, detona uma única vez e remove o visual', () => {
    const h = makeHarness();
    const planted = h.system.tryPlant();
    expect(planted.ok).toBe(true);

    expect(h.system.update(BREACH_CHARGE_TIMER_MS - 1)).toEqual([]);
    const charge = h.system.getCharges()[0];
    expect(charge?.remainingMs).toBe(1);
    expect(h.explodeCalls).toHaveLength(0);
    expect(h.visuals[0]?.destroyed).toBe(false);

    const detonations = h.system.update(1);
    expect(detonations).toHaveLength(1);
    expect(detonations[0]).toMatchObject({
      targetId: 'fragile-0',
      targetKind: 'fragile',
      radiusPx: BREACH_CHARGE_EXPLOSION.radiusPx,
      destroyedSolidIds: ['fragile-0'],
    });
    expect(h.explodeCalls).toEqual([
      {
        x: 98,
        y: 40,
        damage: BREACH_CHARGE_EXPLOSION.damage,
        radiusPx: BREACH_CHARGE_EXPLOSION.radiusPx,
      },
    ]);
    expect(h.fragileMarked).toEqual(['fragile-0']);
    expect(h.visionDirtyCalls).toBe(1);
    expect(h.detonations).toHaveLength(1);
    expect(h.shakes).toEqual([BREACH_CHARGE_SHAKE.intensity]);
    expect(h.system.getActiveCount()).toBe(0);
    expect(h.system.getLastDetonation()?.chargeId).toBe(
      detonations[0]?.chargeId,
    );
    expect(h.visuals[0]?.destroyed).toBe(true);

    // Updates seguintes não detonam de novo.
    expect(h.system.update(1000)).toEqual([]);
    expect(h.explodeCalls).toHaveLength(1);
    expect(h.visionDirtyCalls).toBe(1);
  });

  it('múltiplas cargas coexistem e detonam cada uma no seu tempo', () => {
    const h = makeHarness();
    h.targets = [target('fragile-a', 100, 0), target('fragile-b', 300, 0)];

    h.player = { center: { x: 90, y: 40 }, facing: 1 };
    expect(h.system.tryPlant().ok).toBe(true);

    h.system.update(1000);
    h.player = { center: { x: 290, y: 40 }, facing: 1 };
    expect(h.system.tryPlant().ok).toBe(true);
    expect(h.system.getActiveCount()).toBe(2);
    expect(h.visuals).toHaveLength(2);

    expect(h.system.update(2999)).toEqual([]);
    const first = h.system.update(1);
    expect(first).toHaveLength(1);
    expect(first[0]?.targetId).toBe('fragile-a');
    expect(h.system.getActiveCount()).toBe(1);
    expect(h.visuals[0]?.destroyed).toBe(true);
    expect(h.visuals[1]?.destroyed).toBe(false);

    const second = h.system.update(1000);
    expect(second).toHaveLength(1);
    expect(second[0]?.targetId).toBe('fragile-b');
    expect(h.system.getActiveCount()).toBe(0);
    expect(h.visuals[1]?.destroyed).toBe(true);
    expect(h.explodeCalls).toHaveLength(2);
  });

  it('pausa congela o temporizador; retomar continua do ponto exato', () => {
    const h = makeHarness();
    h.system.tryPlant();
    h.system.update(1500);
    expect(h.system.getCharges()[0]?.remainingMs).toBe(2500);

    h.system.setPaused(true);
    expect(h.system.update(10_000)).toEqual([]);
    expect(h.system.getCharges()[0]?.remainingMs).toBe(2500);
    expect(h.explodeCalls).toHaveLength(0);
    expect(h.visuals[0]?.destroyed).toBe(false);

    h.system.setPaused(false);
    expect(h.system.update(2499)).toEqual([]);
    expect(h.system.getCharges()[0]?.remainingMs).toBe(1);
    expect(h.system.update(1)).toHaveLength(1);
    expect(h.explodeCalls).toHaveLength(1);
  });

  it('clear/destroy removem cargas e visuais sem detonar', () => {
    const h = makeHarness();
    h.system.tryPlant();
    h.system.clear();
    expect(h.system.getActiveCount()).toBe(0);
    expect(h.visuals[0]?.destroyed).toBe(true);
    expect(h.explodeCalls).toHaveLength(0);

    expect(h.system.tryPlant().ok).toBe(true);
    const secondVisual = h.visuals[1];
    h.system.destroy();
    expect(secondVisual?.destroyed).toBe(true);
    expect(h.system.getActiveCount()).toBe(0);
    expect(h.system.tryPlant()).toEqual({ ok: false, reason: 'disabled' });
    expect(h.system.update(5000)).toEqual([]);
  });
});

describe('BreachChargeSystem — integração com pipeline da explosão', () => {
  it('detona via ExplosionSystem.detonatePoint e destrói o frágil registrado', () => {
    const rect: RectLike = { x: 100, y: 0, width: 48, height: 96 };
    const solids: RectLike[] = [rect];
    // Como na cena real, `aiSolids` é uma cópia rasa: compartilha as refs.
    const aiSolids: RectLike[] = [...solids];
    const render = {
      ...rect,
      destroyed: false,
      destroy(): void {
        this.destroyed = true;
      },
    };
    const renderObjects = [render];
    const damage = new FakeDamage();
    const noise = new FakeNoise();
    const explosions = new ExplosionSystem({
      combat: damage,
      noise,
      getTargets: () => [],
      getSolids: () => solids,
      world: { solids, aiSolids, renderObjects },
    });
    explosions.registerFragile(solids[0]!, 'fragile-0');

    const visual = makeVisual();
    const detonations: BreachDetonation[] = [];
    const marked = new Set<string>();
    const system = new BreachChargeSystem({
      getPlayer: () => ({ center: { x: 90, y: 40 }, facing: 1 }),
      getTargets: () => [target('fragile-0', 100, 0)],
      explode: (center, spec, faction) =>
        explosions.detonatePoint(center, spec, { faction }),
      onFragileDestroyed: (id) => {
        if (marked.has(id)) {
          return false;
        }
        marked.add(id);
        return true;
      },
      onDetonation: (detonation) => detonations.push(detonation),
      createVisual: () => visual,
    });

    expect(system.tryPlant().ok).toBe(true);
    system.update(BREACH_CHARGE_TIMER_MS);

    expect(detonations).toHaveLength(1);
    expect(detonations[0]?.destroyedSolidIds).toEqual(['fragile-0']);
    expect(solids).toHaveLength(0);
    expect(aiSolids).toHaveLength(0);
    expect(renderObjects).toHaveLength(0);
    expect(render.destroyed).toBe(true);
    expect(explosions.getRegisteredFragileCount()).toBe(0);
    expect(noise.calls).toHaveLength(1);
    expect(visual.destroyed).toBe(true);
    explosions.destroy();
  });
});
