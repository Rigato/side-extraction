import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Ambientes node sem Phaser/Canvas: exercita EnemyAiSystem/tacticalAiMath
// reais com um Enemy fake de corpo Arcade mínimo e integração de movimento
// determinística (x += velocity.x * delta).
vi.mock('phaser', () => ({ default: {} }));

vi.mock('../src/game/entities/Enemy', () => {
  class FakeBody {
    owner: { x: number; y: number };
    velocity = { x: 0, y: 0 };
    blocked = { up: false, down: true, left: false, right: false };
    touching = { up: false, down: true, left: false, right: false };
    enable = true;
    constructor(owner: { x: number; y: number }) {
      this.owner = owner;
    }
    get bottom(): number {
      return this.owner.y;
    }
    get center(): { x: number; y: number } {
      return { x: this.owner.x, y: this.owner.y - 25 };
    }
    setVelocityX(value: number): void {
      this.velocity.x = value;
    }
    setVelocityY(value: number): void {
      this.velocity.y = value;
    }
    setVelocity(x: number, y: number): void {
      this.velocity.x = x;
      this.velocity.y = y;
    }
    reset(x: number, y: number): void {
      this.owner.x = x;
      this.owner.y = y;
      this.velocity.x = 0;
      this.velocity.y = 0;
    }
    setSize(): void {}
    setOffset(): void {}
    setAllowGravity(): void {}
  }

  class FakeEnemy {
    readonly id: string;
    readonly archetype: {
      id: string;
      faction: string;
      hp: number;
      speed: number;
      sightRange: number;
      sightConeDeg: number;
      fireRange: number;
      behavior?: string;
      burst: number;
      damage: number;
      rpm: number;
      spreadDeg: number;
      projectileSpeed: number;
      melee?: unknown;
      boss?: unknown;
      reactToLight?: boolean;
    };
    readonly faction: string;
    readonly spawn: {
      id: string;
      archetypeId: string;
      x: number;
      y: number;
      facing: 1 | -1;
      patrolMinX: number;
      patrolMaxX: number;
      deathSeed: number;
    };
    readonly deathInfo: { archetypeId: string; seed: number };
    readonly maxHp: number;
    hp: number;
    x: number;
    y: number;
    facing: 1 | -1;
    aimAngle = 0;
    aiState = 'patrol';
    carriedLoot: unknown[] = [];
    private dead = false;
    readonly body: FakeBody;

    constructor(
      _scene: unknown,
      spawn: FakeEnemy['spawn'],
      archetype: FakeEnemy['archetype'],
      _catalog: unknown,
    ) {
      this.id = spawn.id;
      this.archetype = archetype;
      this.faction = archetype.faction;
      this.spawn = spawn;
      this.deathInfo = { archetypeId: archetype.id, seed: spawn.deathSeed };
      this.maxHp = archetype.hp;
      this.hp = archetype.hp;
      this.x = spawn.x;
      this.y = spawn.y;
      this.facing = spawn.facing;
      this.body = new FakeBody(this);
    }

    get arcadeBody(): FakeBody {
      return this.body;
    }
    get center(): { x: number; y: number } {
      return { x: this.x, y: this.y - 25 };
    }
    get eye(): { x: number; y: number } {
      return { x: this.x, y: this.y - 30 };
    }
    isAlive(): boolean {
      return !this.dead;
    }
    setFacing(facing: 1 | -1): void {
      this.facing = facing;
    }
    setAimAngle(angle: number): void {
      this.aimAngle = angle;
    }
    setAimTarget(target: { x: number; y: number }): number {
      this.aimAngle = Math.atan2(target.y - this.eye.y, target.x - this.x) * (180 / Math.PI);
      if (Math.abs(target.x - this.x) >= 2) {
        this.facing = target.x < this.x ? -1 : 1;
      }
      return this.aimAngle;
    }
    getMuzzlePoint(): { x: number; y: number } {
      return { x: this.x, y: this.y - 30 };
    }
    triggerRecoil(): void {}
    setEquippedWeapon(): void {}
    setCarriedLoot(rolls: unknown[]): void {
      this.carriedLoot = rolls;
    }
    applyKnockback(vx: number, vy: number): void {
      if (Number.isFinite(vx)) this.body.setVelocityX(vx);
      if (Number.isFinite(vy)) this.body.setVelocityY(vy);
    }
    setFogAlpha(): void {}
    setAiState(state: string): void {
      this.aiState = state as FakeEnemy['aiState'];
    }
    updateVisual(): void {}
    takeDamage(amount: number, sourceFaction: string): void {
      if (this.dead || !Number.isFinite(amount) || amount <= 0) return;
      if (sourceFaction === this.faction) return;
      this.hp = Math.max(0, this.hp - amount);
      if (this.hp <= 0) this.dead = true;
    }
    heal(amount: number): number {
      if (this.dead || !Number.isFinite(amount) || amount <= 0) return 0;
      const before = this.hp;
      this.hp = Math.min(this.maxHp, this.hp + amount);
      return this.hp - before;
    }
    reset(): void {
      this.dead = false;
      this.hp = this.maxHp;
      this.aiState = 'patrol';
      this.aimAngle = 0;
      this.facing = this.spawn.facing;
      this.body.reset(this.spawn.x, this.spawn.y);
      this.body.enable = true;
    }
    destroy(): void {}
  }

  return {
    Enemy: FakeEnemy,
    ENEMY_PHYSICS: { width: 24, height: 50, eyeHeight: 30, visualHeight: 52 },
  };
});

import type { AssetCatalog } from '../src/shared/assets';
import type { EnemyArchetypeId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import type { Damageable } from '../src/shared/ports';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';
import type { Enemy } from '../src/game/entities/Enemy';
import type { EnemySpawnConfig } from '../src/game/entities/enemies/enemyArchetypes';
import {
  registerOneWayPlatforms,
  type OneWayPlatform,
} from '../src/game/entities/playerPhysics';
import type { CombatSystem } from '../src/game/systems/CombatSystem';
import {
  EnemyAiSystem,
  type EnemyAiSystemOptions,
} from '../src/game/systems/EnemyAiSystem';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FLOOR_SOLID = { x: 0, y: 240, width: 1500, height: 60 };

interface FakeScene {
  time: { now: number };
  physics: {
    add: {
      collider: () => { destroy: () => void };
    };
  };
}

function makeScene(startNow = 1000): FakeScene {
  return {
    time: {
      get now() {
        return startNow;
      },
      set now(value: number) {
        startNow = value;
      },
    },
    physics: {
      add: {
        collider: () => ({ destroy: () => undefined }),
      },
    },
  };
}

function makeLayout(): SectorLayout {
  const room = (
    id: string,
    kind: SectorRoom['kind'],
    x: number,
    width: number,
    adjacent: string[],
    doorways: SectorRoom['doorways'],
  ): SectorRoom => ({
    id,
    kind,
    bounds: { x, y: 0, width, height: 300 },
    solids: [],
    doorways,
    adjacentRoomIds: adjacent,
  });
  return {
    seed: 99,
    world: { width: 1500, height: 600 },
    spawn: { x: 100, y: 240 },
    rooms: [
      room('A', 'corridor', 0, 500, ['B'], [
        { x: 452, y: 192, width: 48, height: 48, side: 'right' },
      ]),
      room('B', 'hall', 500, 500, ['A', 'C', 'vault'], [
        { x: 500, y: 192, width: 48, height: 48, side: 'left' },
        { x: 952, y: 192, width: 48, height: 48, side: 'right' },
        { x: 700, y: 300, width: 48, height: 48, side: 'bottom' },
      ]),
      room('C', 'extraction', 1000, 500, ['B'], [
        { x: 1000, y: 192, width: 48, height: 48, side: 'left' },
      ]),
      {
        id: 'vault',
        kind: 'vault',
        bounds: { x: 500, y: 300, width: 500, height: 240 },
        solids: [],
        doorways: [{ x: 700, y: 300, width: 48, height: 48, side: 'top' }],
        adjacentRoomIds: ['B'],
      },
    ],
    solids: [
      { x: 0, y: 240, width: 1500, height: 60, tile: 'floor' },
    ],
    extractionPoints: [
      { id: 'ex', roomId: 'C', x: 1250, y: 240, adjacentRoomIds: ['B'] },
    ],
    vaultRoomId: 'vault',
    enemySpawns: [],
    containers: [],
    connections: [
      {
        id: 'cAB',
        edgeId: 'eAB',
        fromRoomId: 'A',
        toRoomId: 'B',
        stitchRoomId: null,
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
      {
        id: 'cBC',
        edgeId: 'eBC',
        fromRoomId: 'B',
        toRoomId: 'C',
        stitchRoomId: null,
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
      {
        id: 'cBV',
        edgeId: 'eBV',
        fromRoomId: 'B',
        toRoomId: 'vault',
        stitchRoomId: null,
        kind: 'vertical',
        fromSide: 'bottom',
        toSide: 'top',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
    ],
  };
}

/** Layout com portas cujo piso fica em y=220 (20 px abaixo do spawn y=200). */
function makeLowerDoorLayout(): SectorLayout {
  const base = makeLayout();
  return {
    ...base,
    rooms: base.rooms.map((room) => {
      if (room.id !== 'A' && room.id !== 'B') {
        return room;
      }
      return {
        ...room,
        doorways: room.doorways.map((doorway) => ({
          ...doorway,
          y: 172,
        })),
      };
    }),
  };
}

let seedCounter = 1;
function spawn(
  id: string,
  archetypeId: EnemyArchetypeId,
  x: number,
  y: number,
  facing: 1 | -1 = 1,
): EnemySpawnConfig {
  const seed = seedCounter++;
  return {
    id,
    archetypeId,
    x,
    y,
    facing,
    patrolMinX: x - 60,
    patrolMaxX: x + 60,
    deathSeed: seed,
  };
}

interface GuessRuntime {
  enemy: Enemy;
  state: string;
  roomId: string | null;
  assaultOrder: boolean;
  assaultUntilMs: number;
  flankReached: boolean;
  repositionTarget: { readonly x: number; readonly y: number } | null;
}

const activeSystems: EnemyAiSystem[] = [];

afterEach(() => {
  for (const system of activeSystems.splice(0)) {
    system.destroy();
  }
  gameBus.clear();
});

interface SystemHarness {
  scene: FakeScene;
  system: EnemyAiSystem;
  layout: SectorLayout | null;
}

function createSystem(options: {
  spawns?: EnemySpawnConfig[];
  layout?: SectorLayout | null;
  solids?: readonly { x: number; y: number; width: number; height: number }[];
  scene?: FakeScene;
} = {}): SystemHarness {
  const scene = options.scene ?? makeScene(1000);
  const catalog = { assets: {} } as unknown as AssetCatalog;
  const combat = {
    register: () => undefined,
    unregister: () => undefined,
    getTargets: () => [],
    applyDamageById: () => true,
  } as unknown as CombatSystem;
  const layout = options.layout === undefined ? makeLayout() : options.layout;
  const systemOptions: EnemyAiSystemOptions = {
    solids: options.solids ?? [FLOOR_SOLID],
    projectileSpawner: { spawn: () => undefined },
    getPlayerTarget: () => null as Damageable | null,
    combat,
    platforms: [{} as never],
    catalog,
    spawns: options.spawns ?? [],
    getLayout: layout ? () => layout : undefined,
  };
  const system = new EnemyAiSystem(scene as never, systemOptions);
  activeSystems.push(system);
  return { scene, system, layout };
}

function advance(
  harness: SystemHarness,
  totalMs: number,
  stepMs = 100,
): void {
  let remaining = totalMs;
  while (remaining > 0) {
    const delta = Math.min(stepMs, remaining);
    harness.scene.time.now += delta;
    harness.system.update(delta);
    remaining -= delta;
  }
}

function runtimeOf(harness: SystemHarness, id: string): GuessRuntime {
  const runtimes = (
    harness.system as unknown as { runtimes: GuessRuntime[] }
  ).runtimes;
  const runtime = runtimes.find((candidate) => candidate.enemy.id === id);
  if (!runtime) {
    throw new Error(`runtime ${id} ausente`);
  }
  return runtime;
}

function enemyOf(harness: SystemHarness, id: string): Enemy {
  const enemy = harness.system.getEnemies().find((candidate) => candidate.id === id);
  if (!enemy) {
    throw new Error(`enemy ${id} ausente`);
  }
  return enemy;
}

/** Tick com integração simples de velocidade no eixo X. */
function stepWithMovement(
  harness: SystemHarness,
  deltaMs: number,
  onStep?: (enemy: Enemy, runtime: GuessRuntime) => void,
): void {
  harness.scene.time.now += deltaMs;
  harness.system.update(deltaMs);
  for (const runtime of (
    harness.system as unknown as { runtimes: GuessRuntime[] }
  ).runtimes) {
    const enemy = runtime.enemy;
    enemy.x += enemy.arcadeBody.velocity.x * (deltaMs / 1000);
    enemy.y += enemy.arcadeBody.velocity.y * (deltaMs / 1000);
    onStep?.(enemy, runtime);
  }
}

describe('P5.5 (#6) — ondas de extração atravessam salas até o objetivo', () => {
  it('ASSAULT_ORDER_DURATION_MS é 45_000 ms no contrato do EnemyAiSystem', () => {
    const source = readFileSync(
      resolve(ROOT, 'src/game/systems/EnemyAiSystem.ts'),
      'utf8',
    );
    expect(source).toContain('const ASSAULT_ORDER_DURATION_MS = 45_000;');
  });

  it('assalto de spawnReinforcements continua ativo além de 15s e expira só aos ~45s', () => {
    const harness = createSystem();
    const spawned = harness.system.spawnReinforcements(
      [spawn('eng_dur', 'corporate', 100, 240, 1)],
      {
        initialMode: 'engage',
        targetPoint: { x: 1250, y: 240 },
        entryDirections: ['left'],
      },
    );
    expect(spawned).toHaveLength(1);
    expect(harness.system.getEnemyState('eng_dur')).toBe('engage');

    advance(harness, 15_100, 100);
    expect(harness.scene.time.now).toBe(16_100);
    // O bug antigo (15_000 ms) já teria virado investigate neste ponto.
    expect(harness.system.getEnemyState('eng_dur')).toBe('engage');

    advance(harness, 5_000, 100); // ~20.1s desde o spawn
    expect(harness.system.getEnemyState('eng_dur')).toBe('engage');
    expect(runtimeOf(harness, 'eng_dur').assaultOrder).toBe(true);

    advance(harness, 23_900, 100); // ~44.0s desde o spawn
    expect(harness.system.getEnemyState('eng_dur')).toBe('engage');

    advance(harness, 2_000, 100); // ultrapassa 45_000 ms
    expect(harness.system.getEnemyState('eng_dur')).toBe('investigate');
  });

  it('engage em sala distante não cancela o assalto na 1ª porta e chega à extração', () => {
    const harness = createSystem();
    harness.system.spawnReinforcements(
      [spawn('wave_engage', 'corporate', 100, 240, 1)],
      {
        initialMode: 'engage',
        targetPoint: { x: 1250, y: 240 },
        entryDirections: ['left'],
      },
    );

    let crossedIntoBWhileAssaulting = false;
    let crossedIntoCWhileAssaulting = false;
    let lastX = enemyOf(harness, 'wave_engage').x;
    let maxX = lastX;
    let minXAfterStart = lastX;
    let reached = false;
    let elapsedMs = 0;
    const stepMs = 50;

    while (elapsedMs < 25_000) {
      stepWithMovement(harness, stepMs, (enemy, runtime) => {
        const x = enemy.x;
        lastX = x;
        maxX = Math.max(maxX, x);
        minXAfterStart = Math.min(minXAfterStart, x);

        if (x >= 500 && x < 1000) {
          // Já cruzou a primeira fronteira (A→B). A ordem de assalto não pode
          // ter sido cancelada na porta intermediária.
          if (runtime.state === 'engage' && runtime.assaultOrder) {
            crossedIntoBWhileAssaulting = true;
          }
        }
        if (x >= 1000 && x < 1200) {
          if (runtime.state === 'engage' && runtime.assaultOrder) {
            crossedIntoCWhileAssaulting = true;
          }
        }
        if (
          runtime.roomId === 'C' &&
          !runtime.assaultOrder &&
          Math.hypot(1250 - enemy.x, 240 - enemy.y) <= 48
        ) {
          reached = true;
        }
      });
      elapsedMs += stepMs;
      if (reached) {
        break;
      }
    }

    expect(crossedIntoBWhileAssaulting).toBe(true);
    expect(crossedIntoCWhileAssaulting).toBe(true);
    expect(reached).toBe(true);
    expect(elapsedMs).toBeLessThan(25_000);
    // Percurso contínuo para a direita, sem oscilar/travar na soleira.
    expect(maxX).toBeGreaterThanOrEqual(1200);
    expect(minXAfterStart).toBeGreaterThanOrEqual(100);
    expect(lastX).toBeGreaterThanOrEqual(1200);
    expect(runtimeOf(harness, 'wave_engage').roomId).toBe('C');
    expect(runtimeOf(harness, 'wave_engage').assaultOrder).toBe(false);
  });

  it('reposition_flank com alvo em outra sala atravessa A→B→C e alcança a extração', () => {
    const harness = createSystem();
    harness.system.spawnReinforcements(
      [spawn('wave_flank', 'corporate', 100, 240, 1)],
      {
        initialMode: 'reposition_flank',
        targetPoint: { x: 1250, y: 240 },
        entryDirections: ['left'],
      },
    );
    expect(harness.system.getEnemyState('wave_flank')).toBe('reposition_flank');

    let visitedB = false;
    let visitedC = false;
    let movedRight = false;
    let reached = false;
    let elapsedMs = 0;
    const stepMs = 50;

    while (elapsedMs < 25_000) {
      stepWithMovement(harness, stepMs, (enemy, runtime) => {
        if (enemy.x >= 500 && enemy.x < 1000) {
          visitedB = true;
        }
        if (enemy.x >= 1000) {
          visitedC = true;
        }
        if (enemy.arcadeBody.velocity.x > 0) {
          movedRight = true;
        }
        if (
          runtime.roomId === 'C' &&
          Math.hypot(1250 - enemy.x, 240 - enemy.y) <= 48
        ) {
          reached = true;
        }
      });
      elapsedMs += stepMs;
      if (reached) {
        break;
      }
    }

    expect(movedRight).toBe(true);
    expect(visitedB).toBe(true);
    expect(visitedC).toBe(true);
    expect(reached).toBe(true);
    expect(elapsedMs).toBeLessThan(25_000);
    expect(runtimeOf(harness, 'wave_flank').roomId).toBe('C');
  });

  it('flankStep usa nextRoomToward/roomTransitionPoint por sala e só marca flankReached na sala/alcance', () => {
    const harness = createSystem();
    harness.system.spawnReinforcements(
      [spawn('flank_route', 'corporate', 100, 240, 1)],
      {
        initialMode: 'reposition_flank',
        targetPoint: { x: 1250, y: 240 },
        entryDirections: ['left'],
      },
    );
    const runtime = runtimeOf(harness, 'flank_route');
    const enemy = enemyOf(harness, 'flank_route');
    expect(runtime.repositionTarget).toEqual({ x: 1390, y: 240 });
    expect(runtime.roomId).toBe('A');

    // Em A: alvo em C (2 transições) → move para a porta A→B (x≈548).
    advance(harness, 50, 50);
    expect(runtime.roomId).toBe('A');
    expect(enemy.arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(runtime.flankReached).toBe(false);

    // Teleporta para B (mantendo o estado reposition_flank no início do tick):
    // deve mirar a porta B→C, não voltar/oscilar na parede.
    enemy.arcadeBody.reset(600, 240);
    advance(harness, 50, 50);
    expect(runtime.roomId).toBe('B');
    expect(harness.system.getEnemyState('flank_route')).toBe('reposition_flank');
    expect(enemy.arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(runtime.flankReached).toBe(false);

    // Em C, ainda longe do ponto de flanco: continua em reposition_flank.
    enemy.arcadeBody.reset(1050, 240);
    advance(harness, 50, 50);
    expect(runtime.roomId).toBe('C');
    expect(harness.system.getEnemyState('flank_route')).toBe('reposition_flank');
    expect(enemy.arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(runtime.flankReached).toBe(false);

    // Em C e dentro de FLANK_REACHED_DISTANCE_PX (30 px): marca chegada e
    // transita para engage.
    enemy.arcadeBody.reset(1370, 240);
    advance(harness, 50, 50);
    expect(runtime.roomId).toBe('C');
    expect(runtime.flankReached).toBe(true);
    expect(harness.system.getEnemyState('flank_route')).toBe('engage');
  });
});

describe('P5.5 (#6) — moveToward floor vs center', () => {
  it('ponto de transição no piso (floor) não soma +halfHeight e não dispara drop-through indevido', () => {
    const scene = makeScene(1000);
    const toggles: boolean[] = [];
    const platform: OneWayPlatform = {
      kind: 'metal',
      bounds: { left: 40, right: 260, top: 200, bottom: 212 },
      setTopCollision: (enabled: boolean) => {
        toggles.push(enabled);
      },
    };
    registerOneWayPlatforms(scene, [platform]);
    const harness = createSystem({
      scene,
      layout: makeLowerDoorLayout(),
      solids: [{ x: 0, y: 200, width: 1500, height: 60 }],
      spawns: [spawn('scav_floor', 'scavenger', 100, 200)],
    });

    // A porta A→B tem piso em y=220 (20 px abaixo dos pés do inimigo).
    // Em modo floor: dy=20 <= dropBelowDeltaPx (36) → apenas anda.
    // Com o antigo +halfHeight (25): dy=45 > 36 → derrubaria pela plataforma.
    gameBus.emit('noise:emitted', {
      x: 700,
      y: 220,
      radius: 1200,
      faction: 'player',
    });
    harness.scene.time.now += 100;
    harness.system.update(100);

    const enemy = enemyOf(harness, 'scav_floor');
    expect(harness.system.getEnemyState('scav_floor')).toBe('investigate');
    expect(enemy.arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(enemy.arcadeBody.velocity.y).toBe(0);
    expect(toggles).toEqual([]);
  });

  it('ponto center no mesmo Y soma +halfHeight e dispara drop-through quando o alvo está abaixo', () => {
    const scene = makeScene(1000);
    const toggles: boolean[] = [];
    const platform: OneWayPlatform = {
      kind: 'metal',
      bounds: { left: 40, right: 260, top: 200, bottom: 212 },
      setTopCollision: (enabled: boolean) => {
        toggles.push(enabled);
      },
    };
    registerOneWayPlatforms(scene, [platform]);
    const harness = createSystem({
      scene,
      layout: makeLayout(),
      solids: [{ x: 0, y: 200, width: 1500, height: 60 }],
      spawns: [spawn('scav_center', 'scavenger', 100, 200)],
    });

    // Ruído na mesma sala: investigação normal usa referencial center
    // (y=220 → pés 245, 45 px abaixo > 36) e derruba pela one-way.
    gameBus.emit('noise:emitted', {
      x: 200,
      y: 220,
      radius: 1200,
      faction: 'player',
    });
    harness.scene.time.now += 100;
    harness.system.update(100);

    const enemy = enemyOf(harness, 'scav_center');
    expect(harness.system.getEnemyState('scav_center')).toBe('investigate');
    expect(toggles).toEqual([false]);
    expect(enemy.arcadeBody.velocity.y).toBeGreaterThan(0);
  });
});
