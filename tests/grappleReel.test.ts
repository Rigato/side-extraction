import { describe, expect, it, vi } from 'vitest';

// Ambiente node: `GrappleSystem` só é importado para exercitar o método
// `update` com um `this` headless. Nenhum GameObject Phaser é criado.
vi.mock('phaser', () => ({
  default: {
    Input: { Keyboard: { KeyCodes: { E: 69, A: 65, D: 68 } } },
    Physics: { Arcade: { Sprite: class {} } },
  },
}));
vi.mock('../src/game/entities/PlayerRig', () => ({ PlayerRig: class {} }));

import { GrappleSystem } from '../src/game/systems/GrappleSystem';
import {
  GRAPPLE,
  attemptRopeChange,
  grapplePressAction,
  initialRopeLength,
  pendulumPosition,
  reelAngularVelocity,
  reelRopeLength,
  resolveGrappleHold,
  wheelRopeLength,
  type SolidBounds,
  type SweptBox,
} from '../src/game/systems/grappleMath';

type Mutable = Record<string, unknown>;
type Phase = 'idle' | 'attached' | 'reeling' | 'cooldown';

/** `PLAYER_PHYSICS` em pé: collider de 24×50 com origem nos pés. */
const BOX: SweptBox = { halfWidth: 12, height: 50 };
const FLOOR: SolidBounds = { left: 0, right: 1000, top: 500, bottom: 548 };
/** Caixa passável: o AABB entra em `solids` só para projétil/gancho. */
const CONTAINER: SolidBounds = { left: 600, right: 660, top: 450, bottom: 500 };
const ANCHOR = { x: 500, y: 200 };

interface PointerStub {
  worldX: number;
  worldY: number;
  rightDown: boolean;
  updateWorldPoint: () => void;
  rightButtonDown: () => boolean;
}

/**
 * `this` mínimo para `GrappleSystem.prototype.update`: os métodos que tocam
 * Phaser são substituídos por spies; `isAttached` e a resolução de botões
 * continuam sendo o código real do sistema.
 */
function createHarness(initialPhase: Phase = 'attached') {
  const pointer: PointerStub = {
    worldX: 500,
    worldY: 100,
    rightDown: false,
    updateWorldPoint: () => undefined,
    rightButtonDown: () => pointer.rightDown,
  };
  const keys = { E: false, A: false, D: false };
  const guard = { active: false };
  const sys = Object.create(GrappleSystem.prototype) as Mutable;

  sys.scene = {
    input: { activePointer: pointer },
    cameras: { main: {} },
    time: { now: 0 },
  };
  sys.keyE = { get isDown() { return keys.E; } };
  sys.keyA = { get isDown() { return keys.A; } };
  sys.keyD = { get isDown() { return keys.D; } };
  sys.phase = initialPhase;
  sys.cooldownUntil = 0;
  sys.wasHeld = false;
  sys.interactionGuard = () => guard.active;
  sys.reelEngaged = false;
  sys.reelVisualUntil = 0;
  sys.reelSfxAt = 0;
  sys.anchor = { ...ANCHOR };
  sys.feedbackUntil = 0;

  const counters = {
    ropeLength: 300,
    reelCalls: 0,
    attachCalls: 0,
    releaseCalls: 0,
  };

  sys.tryAttach = () => {
    counters.attachCalls += 1;
    sys.phase = 'attached';
  };
  // Espelha o `reelBy` real: delta limitado a 50 ms + `reelRopeLength`.
  sys.reelBy = (delta: number) => {
    counters.reelCalls += 1;
    counters.ropeLength = reelRopeLength(
      counters.ropeLength,
      Math.min(delta, 50) / 1000,
    );
  };
  sys.updatePendulum = () => undefined;
  sys.showFeedback = () => undefined;
  sys.updateFeedback = () => undefined;
  sys.release = () => {
    counters.releaseCalls += 1;
  };

  const step = (delta = 16, time = 0) => {
    (
      GrappleSystem.prototype.update as unknown as (
        this: Mutable,
        t: number,
        d: number,
      ) => void
    ).call(sys, time, delta);
  };

  return {
    sys: sys as unknown as GrappleSystem,
    state: sys,
    pointer,
    keys,
    guard,
    counters,
    step,
  };
}

describe('resolveGrappleHold — guard só vale antes de ancorar', () => {
  it('sem corda: E bloqueado por interativo não vira held', () => {
    expect(resolveGrappleHold(false, false, true, true)).toEqual({
      held: false,
      eBlocked: true,
    });
  });

  it('sem corda: E livre inicia o hook', () => {
    expect(resolveGrappleHold(false, false, true, false)).toEqual({
      held: true,
      eBlocked: false,
    });
  });

  it('ancorado: E recolhe mesmo com interactionGuard=true', () => {
    expect(resolveGrappleHold(true, false, true, true)).toEqual({
      held: true,
      eBlocked: false,
    });
    expect(resolveGrappleHold(true, false, true, false)).toEqual({
      held: true,
      eBlocked: false,
    });
  });

  it('RMB sempre vale como held, ancorado ou não', () => {
    expect(resolveGrappleHold(false, true, false, true).held).toBe(true);
    expect(resolveGrappleHold(true, true, false, true).held).toBe(true);
    expect(resolveGrappleHold(true, true, true, true).held).toBe(true);
  });
});

describe('reel-in pelo update headless', () => {
  it('ancorado + RMB segurado encurta a corda continuamente', () => {
    const h = createHarness('attached');
    h.pointer.rightDown = true;

    const lengths: number[] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      h.step(16, frame * 16);
      lengths.push(h.counters.ropeLength);
    }

    expect(h.counters.reelCalls).toBe(6);
    for (let index = 1; index < lengths.length; index += 1) {
      expect(lengths[index]!).toBeLessThan(lengths[index - 1]!);
    }
    expect(lengths.at(-1)).toBeCloseTo(300 - 6 * (580 * 0.016), 5);
    expect(h.sys.isAttached()).toBe(true);
  });

  it('ancorado + E segurado encurta mesmo com guard=true perto de interativo', () => {
    const h = createHarness('attached');
    h.keys.E = true;
    h.guard.active = true;

    h.step(16, 16);
    h.step(16, 32);
    h.step(16, 48);

    expect(h.counters.reelCalls).toBe(3);
    expect(h.counters.ropeLength).toBeLessThan(300);
    expect(h.sys.isAttached()).toBe(true);
    expect(h.sys.isReeling()).toBe(true);
  });

  it('pressão nova (borda) de RMB/E ancorado recolhe e nunca solta', () => {
    const h = createHarness('attached');

    h.pointer.rightDown = true;
    h.step(16, 16);
    expect(h.counters.reelCalls).toBe(1);

    h.pointer.rightDown = false;
    h.step(16, 32);
    expect(h.counters.reelCalls).toBe(1);

    // Nova borda: reinicia o recolhimento, sem attach nem release.
    h.pointer.rightDown = true;
    h.step(16, 48);
    expect(h.counters.reelCalls).toBe(2);

    h.pointer.rightDown = false;
    h.keys.E = true;
    h.guard.active = true;
    h.step(16, 64);
    expect(h.counters.reelCalls).toBe(3);

    expect(h.counters.attachCalls).toBe(0);
    expect(h.counters.releaseCalls).toBe(0);
    expect(h.sys.isAttached()).toBe(true);
  });

  it('held não pode levar ao release em nenhuma fase presa', () => {
    expect(grapplePressAction('attached', true, false)).toBe('none');
    expect(grapplePressAction('attached', false, true)).toBe('none');
    expect(grapplePressAction('reeling', true, false)).toBe('none');
    expect(grapplePressAction('reeling', true, true)).toBe('none');
    expect(grapplePressAction('reeling', false, true)).toBe('none');
  });

  it('o único caminho de soltura é o release (pulo ancorado)', () => {
    const h = createHarness('attached');
    h.pointer.rightDown = true;
    h.keys.E = true;
    h.guard.active = true;

    for (let frame = 0; frame < 5; frame += 1) {
      h.step(16, frame * 16);
    }
    expect(h.counters.releaseCalls).toBe(0);

    // O pulo é o único chamador de `release` nas cenas.
    h.sys.release(80);
    expect(h.counters.releaseCalls).toBe(1);
  });

  it('preserva o início de hook perto de interativo (guard só bloqueia E)', () => {
    const h = createHarness('idle');
    h.keys.E = true;
    h.guard.active = true;

    h.step(16, 16);
    expect(h.counters.attachCalls).toBe(0);
    expect(h.state.wasHeld).toBe(true);

    // Soltar a interação com E ainda pressionado não gera borda de attach.
    h.guard.active = false;
    h.step(16, 32);
    expect(h.counters.attachCalls).toBe(0);

    // Borda real de E já livre ancora normalmente.
    h.keys.E = false;
    h.step(16, 48);
    h.keys.E = true;
    h.step(16, 64);
    expect(h.counters.attachCalls).toBe(1);
  });
});

describe('reel em slack e taut perto de piso/caixa', () => {
  it('slack (comprimento > distância) encurta sem mover o corpo e sem bloquear', () => {
    const position = { x: 500, y: 400 }; // distância 200 < 300
    const change = attemptRopeChange(
      ANCHOR,
      position,
      300,
      240,
      [FLOOR, CONTAINER],
      BOX,
    );

    expect(change).toEqual({ length: 240, blocked: false });
  });

  it('puxa do chão ao ar com piso e caixa por perto', () => {
    const feet = { x: 500, y: 500 }; // pés no topo do piso
    const change = attemptRopeChange(
      ANCHOR,
      feet,
      320,
      260,
      [FLOOR, CONTAINER],
      BOX,
    );

    expect(change).toEqual({ length: 260, blocked: false });
  });

  it('mantém a segurança: parede no caminho ainda bloqueia o encurtamento', () => {
    const wall: SolidBounds = { left: 480, right: 520, top: 300, bottom: 360 };
    const change = attemptRopeChange(
      ANCHOR,
      { x: 500, y: 500 },
      300,
      200,
      [wall],
      BOX,
    );

    expect(change.blocked).toBe(true);
    expect(change.length).toBe(300);
  });

  it('taut puxa o corpo na direção da âncora e conserva a velocidade tangencial', () => {
    const start = pendulumPosition(ANCHOR, 0, 200);
    const ended = pendulumPosition(ANCHOR, 0, GRAPPLE.minRopeLength);

    expect(start).toEqual({ x: 500, y: 400 });
    expect(ended).toEqual({ x: 500, y: 280 });
    expect(ended.y).toBeLessThan(start.y);
    expect(reelAngularVelocity(2, 200, GRAPPLE.minRopeLength)).toBeGreaterThan(2);
  });
});

describe('limites de comprimento com minRopeLength=80', () => {
  it('reelRopeLength satura em 80 e nunca encurta além do mínimo', () => {
    expect(GRAPPLE.minRopeLength).toBe(80);
    expect(reelRopeLength(120, 1)).toBe(GRAPPLE.minRopeLength);
    expect(reelRopeLength(GRAPPLE.minRopeLength, 1)).toBe(GRAPPLE.minRopeLength);
    expect(reelRopeLength(300, 0.016)).toBeCloseTo(300 - 580 * 0.016, 5);
  });

  it('roda, initialRopeLength e attemptRopeChange respeitam o mesmo piso', () => {
    expect(wheelRopeLength(100, -1000)).toBe(GRAPPLE.minRopeLength);
    expect(initialRopeLength(10)).toBe(GRAPPLE.minRopeLength);
    expect(
      attemptRopeChange(ANCHOR, { x: 500, y: 400 }, 300, -999, [], BOX),
    ).toEqual({ length: GRAPPLE.minRopeLength, blocked: false });
  });
});
