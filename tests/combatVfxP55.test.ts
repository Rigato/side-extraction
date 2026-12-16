import { describe, expect, it, vi } from 'vitest';

// Sem canvas/Phaser real: os métodos de feedback visual de Player/PlayerRig
// são exercitados sobre instâncias mínimas com o protótipo real.
vi.mock('phaser', () => ({
  default: { Physics: { Arcade: { Sprite: class {} } } },
}));

import { Player } from '../src/game/entities/Player';
import { PlayerRig } from '../src/game/entities/PlayerRig';

interface FakeImage {
  tint: number | null;
  clearCount: number;
  ops: string[];
  setTint(value: number): FakeImage;
  clearTint(): FakeImage;
}

function fakeImage(): FakeImage {
  const image: FakeImage = {
    tint: null,
    clearCount: 0,
    ops: [],
    setTint(value: number) {
      image.tint = value;
      image.ops.push(`set:${value.toString(16)}`);
      return image;
    },
    clearTint() {
      image.tint = null;
      image.clearCount += 1;
      image.ops.push('clear');
      return image;
    },
  };
  return image;
}

interface FakeTimerEvent {
  readonly delayMs: number;
  readonly callback: () => void;
  removed: boolean;
  fired: boolean;
  remove(dispatch?: boolean): void;
}

function makeTimerList(): {
  timers: FakeTimerEvent[];
  delayedCall: (delayMs: number, callback: () => void) => FakeTimerEvent;
} {
  const timers: FakeTimerEvent[] = [];
  return {
    timers,
    delayedCall(delayMs, callback) {
      const timer: FakeTimerEvent = {
        delayMs,
        callback,
        removed: false,
        fired: false,
        remove(dispatch = false) {
          if (timer.removed) {
            return;
          }
          timer.removed = true;
          if (dispatch) {
            timer.fired = true;
            timer.callback();
          }
        },
      };
      timers.push(timer);
      return timer;
    },
  };
}

describe('P5.5 (#9) — flash vermelho no PlayerRig', () => {
  interface RigInternals {
    destroyed: boolean;
    damageFlashTimer: FakeTimerEvent | null;
    damageFlashActive: boolean;
    parts: Array<{ key: string; image: FakeImage }>;
    footBackImage: FakeImage;
    selectedKey: string | null;
    scene: { time: { delayedCall: (ms: number, cb: () => void) => FakeTimerEvent } };
    root: { destroy: ReturnType<typeof vi.fn> };
  }

  const rigProto = PlayerRig.prototype as unknown as {
    flashDamage(this: RigInternals, durationMs?: number): void;
    clearDamageFlash(this: RigInternals): void;
    setSelectedAsset(this: RigInternals, key: string | null): void;
    destroy(this: RigInternals): void;
  };

  function makeRig() {
    const timerApi = makeTimerList();
    const body = fakeImage();
    const foot = fakeImage();
    const backpack = fakeImage();
    const rootDestroy = vi.fn();
    const rig = Object.create(PlayerRig.prototype) as RigInternals;
    rig.destroyed = false;
    rig.damageFlashTimer = null;
    rig.damageFlashActive = false;
    rig.parts = [
      { key: 'char_operator_body', image: body },
      { key: 'char_operator_backpack', image: backpack },
      { key: 'char_operator_foot', image: foot },
    ];
    rig.footBackImage = foot;
    rig.selectedKey = null;
    rig.scene = { time: { delayedCall: timerApi.delayedCall } };
    rig.root = { destroy: rootDestroy };
    return { rig, body, foot, backpack, timers: timerApi.timers, rootDestroy };
  }

  it('flashDamage(120) aplica tint vermelho em todas as partes e restaura tint base no timer', () => {
    const { rig, body, foot, backpack, timers } = makeRig();
    rigProto.flashDamage.call(rig, 120);

    expect(body.tint).toBe(0xff5555);
    expect(foot.tint).toBe(0xff5555);
    expect(backpack.tint).toBe(0xff5555);
    expect(rig.damageFlashActive).toBe(true);
    expect(timers).toHaveLength(1);
    expect(timers[0]?.delayMs).toBe(120);

    timers[0]?.callback();
    expect(body.tint).toBeNull();
    expect(backpack.tint).toBeNull();
    expect(foot.tint).toBe(0xc4ccc4); // bota traseira base
    expect(rig.damageFlashActive).toBe(false);
  });

  it('preserva seleção do Asset Lab e usa 120ms como default', () => {
    const { rig, body, foot, timers } = makeRig();
    rigProto.setSelectedAsset.call(rig, 'char_operator_body');
    expect(body.tint).toBe(0xfff0a0);
    expect(foot.tint).toBe(0xc4ccc4);

    rigProto.flashDamage.call(rig);
    expect(body.tint).toBe(0xff5555);
    expect(timers[0]?.delayMs).toBe(120);

    timers[0]?.callback();
    expect(body.tint).toBe(0xfff0a0);
    expect(foot.tint).toBe(0xc4ccc4);
  });

  it('repetir o flash cancela o timer anterior; clearDamageFlash/destroy restauram e são seguros', () => {
    const { rig, body, foot, timers, rootDestroy } = makeRig();
    rigProto.flashDamage.call(rig, 120);
    const first = timers[0];
    rigProto.flashDamage.call(rig, 200);
    const second = timers[1];

    expect(first?.removed).toBe(true);
    expect(second?.delayMs).toBe(200);
    expect(timers).toHaveLength(2);

    rigProto.clearDamageFlash.call(rig);
    expect(second?.removed).toBe(true);
    expect(rig.damageFlashTimer).toBeNull();
    expect(body.tint).toBeNull();
    expect(foot.tint).toBe(0xc4ccc4);

    rigProto.flashDamage.call(rig, 120);
    const third = timers[2];
    rigProto.destroy.call(rig);
    expect(third?.removed).toBe(true);
    expect(rig.destroyed).toBe(true);
    expect(rootDestroy).toHaveBeenCalledWith(true);

    const timersBefore = timers.length;
    rigProto.flashDamage.call(rig, 120);
    expect(timers).toHaveLength(timersBefore);
    rigProto.destroy.call(rig);
    expect(rootDestroy).toHaveBeenCalledTimes(1);
  });
});

describe('P5.5 (#9) — Player.takeDamage usa flash no rig, mantém i-frames e alpha de morte', () => {
  interface PlayerInternals {
    hp: number;
    maxHp: number;
    faction: 'player';
    invulnerableUntil: number;
    incomingDamageMultiplier: number;
    dropPlatform: null;
    dropUntil: number;
    scene: { time: { now: number } };
    rig: {
      flashDamage: ReturnType<typeof vi.fn>;
      clearDamageFlash: ReturnType<typeof vi.fn>;
      root: { setAlpha: ReturnType<typeof vi.fn> };
    };
    body: { setVelocity: ReturnType<typeof vi.fn> };
  }

  function makePlayer(): PlayerInternals {
    const player = Object.create(Player.prototype) as PlayerInternals;
    player.hp = 100;
    player.maxHp = 100;
    player.faction = 'player';
    player.invulnerableUntil = 0;
    player.incomingDamageMultiplier = 1;
    player.dropPlatform = null;
    player.dropUntil = 0;
    player.scene = { time: { now: 1000 } };
    player.rig = {
      flashDamage: vi.fn(),
      clearDamageFlash: vi.fn(),
      root: { setAlpha: vi.fn() },
    };
    player.body = { setVelocity: vi.fn() };
    return player;
  }

  function takeDamage(player: PlayerInternals, amount: number, source: 'corporate' | 'player'): void {
    Player.prototype.takeDamage.call(
      player as unknown as Player,
      amount,
      source,
    );
  }

  it('chama rig.flashDamage(120) sem aplicar alpha 0.35 e respeita i-frames de 400ms', () => {
    const player = makePlayer();
    takeDamage(player, 10, 'corporate');

    expect(player.hp).toBe(90);
    expect(player.rig.flashDamage).toHaveBeenCalledTimes(1);
    expect(player.rig.flashDamage).toHaveBeenCalledWith(120);
    expect(player.rig.root.setAlpha).not.toHaveBeenCalled();
    expect(player.rig.clearDamageFlash).not.toHaveBeenCalled();

    // Dentro dos i-frames (400ms) ignora o segundo golpe.
    player.scene.time.now = 1399;
    takeDamage(player, 10, 'corporate');
    expect(player.hp).toBe(90);
    expect(player.rig.flashDamage).toHaveBeenCalledTimes(1);

    // Ao fim dos i-frames aceita novo dano e re-flasha.
    player.scene.time.now = 1400;
    takeDamage(player, 5, 'corporate');
    expect(player.hp).toBe(85);
    expect(player.rig.flashDamage).toHaveBeenCalledTimes(2);

    // Dano amigável/inválido não consome HP nem flash.
    takeDamage(player, 10, 'player');
    takeDamage(player, 0, 'corporate');
    expect(player.hp).toBe(85);
    expect(player.rig.flashDamage).toHaveBeenCalledTimes(2);
  });

  it('debugKill aplica DEAD_ALPHA 0.55 e limpa flash; revive restaura alpha 1 e HP', () => {
    const player = makePlayer();
    Player.prototype.debugKill.call(player as unknown as Player);

    expect(player.hp).toBe(0);
    expect(player.rig.clearDamageFlash).toHaveBeenCalledTimes(1);
    expect(player.rig.root.setAlpha).toHaveBeenCalledWith(0.55);
    expect(player.body.setVelocity).toHaveBeenCalledWith(0, 0);

    Player.prototype.revive.call(player as unknown as Player);
    expect(player.hp).toBe(100);
    expect(player.invulnerableUntil).toBe(0);
    expect(player.rig.clearDamageFlash).toHaveBeenCalledTimes(2);
    expect(player.rig.root.setAlpha).toHaveBeenLastCalledWith(1);
  });
});
