import { describe, expect, it, vi } from 'vitest';

// O projeto node não tem `window`: Player usa Phaser só como classe base/tipo.
// O rig é Phaser puro e não participa da regra do collider testada aqui.
vi.mock('phaser', () => ({
  default: { Physics: { Arcade: { Sprite: class {} } } },
}));
vi.mock('../src/game/entities/PlayerRig', () => ({ PlayerRig: class {} }));

import { Player } from '../src/game/entities/Player';
import {
  DROP_THROUGH_MS,
  PLATFORM_VISUAL_HEIGHT,
  PLAYER_PHYSICS,
  findPlatformUnderFeet,
  getOneWayPlatforms,
  registerOneWayPlatforms,
  solidCollisionFlags,
  type OneWayPlatform,
} from '../src/game/entities/playerPhysics';

/** Lado do tile do projeto (px). */
const TILE_PX = 48;
/** Vão livre acima de um degrau de 1 bloco sob teto de 2 blocos (px). */
const GAP_ABOVE_STEP_PX = TILE_PX;

describe('PLAYER_PHYSICS', () => {
  it('mantém o collider em pé do operador em 20×78', () => {
    expect(PLAYER_PHYSICS.width).toBe(20);
    expect(PLAYER_PHYSICS.height).toBe(78);
  });

  it('agachado ocupa no máximo 1 bloco de altura', () => {
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThanOrEqual(TILE_PX);
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThan(PLAYER_PHYSICS.height);
  });

  it('cabe no vão de 1 bloco acima de um degrau de 1 bloco sob teto de 2 blocos', () => {
    // Piso em 0, degrau de 48 e teto a 96: sobram 48 px livres sobre o degrau.
    expect(PLAYER_PHYSICS.crouchHeight + TILE_PX).toBeLessThan(2 * TILE_PX);
    expect(PLAYER_PHYSICS.crouchHeight).toBeLessThan(GAP_ABOVE_STEP_PX);
  });

  it('mantém faixa de travessia de pelo menos 4 px sobre o degrau', () => {
    // A faixa de pés que atravessa sem encostar no teto nem no degrau é
    // [teto + crouchHeight, topo do degrau]; em altura, a largura é
    // `gap - crouchHeight`. Os 4 px são a margem de projeto contra posições
    // fracionárias — validada em navegador com um degrau sintético.
    const traversalBand = GAP_ABOVE_STEP_PX - PLAYER_PHYSICS.crouchHeight;

    expect(traversalBand).toBeGreaterThanOrEqual(4);
    expect(PLAYER_PHYSICS.crouchHeight).toBe(44);
  });

  it('mantém folga confortável nos túneis de 96 px', () => {
    const tunnelClearance = 2 * TILE_PX - PLAYER_PHYSICS.crouchHeight;

    expect(tunnelClearance).toBeGreaterThanOrEqual(TILE_PX);
  });
});

describe('bloco plataforma (D1) — regras puras', () => {
  it('usa laje visual fina e janela de drop-through curta', () => {
    expect(PLATFORM_VISUAL_HEIGHT).toBe(12);
    expect(PLATFORM_VISUAL_HEIGHT).toBeLessThan(TILE_PX);
    expect(DROP_THROUGH_MS).toBeGreaterThan(0);
    expect(DROP_THROUGH_MS).toBeLessThan(400);
  });

  it('desliga passagem por baixo/lateral só no metal', () => {
    expect(solidCollisionFlags('metal')).toEqual({
      up: true,
      down: false,
      left: false,
      right: false,
    });
    for (const kind of ['floor', 'wall', 'fragile', 'vault_door'] as const) {
      expect(solidCollisionFlags(kind)).toEqual({
        up: true,
        down: true,
        left: true,
        right: true,
      });
    }
  });
});

function platformFixture(): OneWayPlatform {
  return {
    kind: 'metal',
    bounds: { left: 480, right: 720, top: 240, bottom: 288 },
    setTopCollision: () => undefined,
  };
}

describe('registro de plataformas one-way por cena', () => {
  it('devolve lista vazia para cenas sem montagem de raid', () => {
    const scene = {};
    expect(getOneWayPlatforms(scene)).toEqual([]);
  });

  it('substitui o registro da cena e isola cenas distintas', () => {
    const raid = {};
    const lab = {};
    const platform = platformFixture();
    registerOneWayPlatforms(raid, [platform]);

    expect(getOneWayPlatforms(raid)).toEqual([platform]);
    expect(getOneWayPlatforms(lab)).toEqual([]);

    registerOneWayPlatforms(raid, []);
    expect(getOneWayPlatforms(raid)).toEqual([]);
  });
});

describe('findPlatformUnderFeet', () => {
  it('encontra a laje quando os pés coincidem com o topo da AABB', () => {
    const platform = platformFixture();
    expect(findPlatformUnderFeet([platform], 600, 240, 10)).toBe(platform);
    expect(findPlatformUnderFeet([platform], 600, 242, 10)).toBe(platform);
    expect(findPlatformUnderFeet([platform], 600, 238, 10)).toBe(platform);
  });

  it('ignora pés distantes, laterais fora da laje e sólidos não-drop', () => {
    const platform = platformFixture();
    expect(findPlatformUnderFeet([platform], 600, 300, 10)).toBeNull();
    expect(findPlatformUnderFeet([platform], 300, 240, 10)).toBeNull();
    expect(
      findPlatformUnderFeet([{ ...platform, kind: 'wall' }], 600, 240, 10),
    ).toBeNull();
  });
});

/** Corpo Arcade mínimo: altura/offset e pés são o que `setCrouching` manipula. */
function createFakeBody(feetY: number) {
  return {
    width: PLAYER_PHYSICS.width as number,
    height: PLAYER_PHYSICS.height as number,
    offsetY: 0,
    position: { x: 600, y: feetY },
    prev: { copy: (_point: unknown) => undefined },
    prevFrame: { copy: (_point: unknown) => undefined },
    velocity: { x: 0, y: 0 },
    blocked: { down: true },
    touching: { down: false },
    setSize(width: number, height: number): void {
      this.width = width;
      this.height = height;
    },
    setOffset(_x: number, y: number): void {
      this.offsetY = y;
    },
    updateFromGameObject(): void {},
    setVelocityY(y: number): void {
      this.velocity.y = y;
    },
    get center() {
      return { x: this.position.x, y: this.position.y - this.height / 2 };
    },
    get bottom(): number {
      return this.position.y;
    },
  };
}

type FakeBody = ReturnType<typeof createFakeBody>;

function createFakePlayer(body: FakeBody, platforms: readonly OneWayPlatform[]) {
  const scene = { time: { now: 1000 } };
  registerOneWayPlatforms(scene, platforms);
  // Protótipo real: `setCrouching` chama os métodos privados `standingPlatform`
  // e `requestDropThrough`, que não existiriam num objeto literal comum.
  const player = Object.create(Player.prototype) as {
    crouching: boolean;
    scene: typeof scene;
    body: FakeBody;
    dropPlatform: OneWayPlatform | null;
    dropUntil: number;
  };
  player.crouching = false;
  player.scene = scene;
  // `arcadeBody` é getter de `this.body` na classe real.
  player.body = body;
  player.dropPlatform = null;
  player.dropUntil = 0;
  return player;
}

function setCrouching(player: unknown, value: boolean): void {
  Player.prototype.setCrouching.call(player as unknown as Player, value);
}

function platformWithSpy() {
  const calls: boolean[] = [];
  const platform: OneWayPlatform = {
    ...platformFixture(),
    setTopCollision: (enabled: boolean) => {
      calls.push(enabled);
    },
  };
  return { platform, calls };
}

describe('setCrouching (D1) — agachado sobre bloco plataforma', () => {
  it('já agachado ao pisar a plataforma volta ao collider de 78 px e derruba', () => {
    const body = createFakeBody(240);
    body.setSize(PLAYER_PHYSICS.width, PLAYER_PHYSICS.crouchHeight);
    body.setOffset(0, PLAYER_PHYSICS.height - PLAYER_PHYSICS.crouchHeight);
    const { platform, calls } = platformWithSpy();
    const player = createFakePlayer(body, [platform]);
    player.crouching = true;

    setCrouching(player, true);

    expect(player.crouching).toBe(false);
    expect(body.height).toBe(78);
    expect(body.offsetY).toBe(0);
    expect(calls).toEqual([false]);
    expect(body.velocity.y).toBeGreaterThanOrEqual(40);

    // Dentro da janela de 260 ms continua em pé, sem re-disparar o drop.
    setCrouching(player, true);
    expect(player.crouching).toBe(false);
    expect(body.height).toBe(78);
    expect(calls).toEqual([false]);
  });

  it('sem plataforma sob os pés mantém o crouch de 44 px (regra v0.3.1)', () => {
    const body = createFakeBody(300);
    const { platform, calls } = platformWithSpy();
    const player = createFakePlayer(body, [platform]);

    setCrouching(player, true);
    expect(player.crouching).toBe(true);
    expect(body.height).toBe(44);
    expect(body.offsetY).toBe(PLAYER_PHYSICS.height - PLAYER_PHYSICS.crouchHeight);
    expect(calls).toEqual([]);

    setCrouching(player, false);
    expect(player.crouching).toBe(false);
    expect(body.height).toBe(78);
    expect(body.offsetY).toBe(0);
  });
});
