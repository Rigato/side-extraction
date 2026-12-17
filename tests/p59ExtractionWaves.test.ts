/**
 * P5.9 (#7) — integração determinística das ondas da extração ruidosa.
 *
 * Simula um setor multi-sala em "A → stitch-* (degrau vertical de 144 px) → B"
 * usando o `ExtractionSystem` real (alarme padrão de 18 s, ondas em 3,0 s e
 * 8,5 s, 2+2 inimigos), a derivação determinística de reforços e o
 * `EnemyAiSystem` real com um corpo Arcade fake + física mínima determinística.
 */
import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));

vi.mock('../src/game/entities/Enemy', () => {
  class FakeBody {
    owner: { x: number; y: number };
    velocity = { x: 0, y: 0 };
    blocked = { up: false, down: true, left: false, right: false };
    touching = { up: false, down: true, left: false, right: false };
    enable = true;
    airZeroCalls = 0;
    constructor(owner: { x: number; y: number }) {
      this.owner = owner;
    }
    get bottom(): number {
      return this.owner.y;
    }
    get center(): { x: number; y: number } {
      return { x: this.owner.x, y: this.owner.y - 25 };
    }
    private recordAirZero(value: number): void {
      if (value === 0 && !this.blocked.down && !this.touching.down) {
        this.airZeroCalls += 1;
      }
    }
    setVelocityX(value: number): void {
      this.recordAirZero(value);
      this.velocity.x = value;
    }
    setVelocityY(value: number): void {
      this.velocity.y = value;
    }
    setVelocity(x: number, y: number): void {
      this.recordAirZero(x);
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
      pellets?: number;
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
import type { FactionId } from '../src/shared/combat';
import { EXTRACTION_ALARM_CONFIG } from '../src/shared/extractionAlarm';
import { gameBus } from '../src/shared/gameBus';
import type { Damageable } from '../src/shared/ports';
import { REINFORCEMENT_MIN_DISTANCE_PX } from '../src/shared/reinforcementPlacementMath';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';
import type { Enemy } from '../src/game/entities/Enemy';
import type { EnemySpawnConfig } from '../src/game/entities/enemies/enemyArchetypes';
import type { CombatSystem } from '../src/game/systems/CombatSystem';
import { EnemyAiSystem } from '../src/game/systems/EnemyAiSystem';
import { ExtractionSystem } from '../src/game/systems/ExtractionSystem';
import { visionBlockersFromSector } from '../src/game/systems/FogOfWarSystem';
import { deriveExtractionReinforcements } from '../src/game/systems/raidPopulation';
import {
  buildSectorNavigation,
  roomIdAtPoint,
} from '../src/game/systems/tacticalAiMath';

const GRAVITY_PX_PER_SEC_SQ = 2200;
const BODY_HALF_WIDTH = 12;
const BODY_HEIGHT = 50;
const STEP_MS = 10;
const START_NOW = 1000;
const PLAYER_CENTER = { x: 960, y: 72 } as const;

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

interface FakeScene {
  time: { now: number };
  physics: {
    add: {
      collider: () => { destroy: () => void };
    };
  };
  add: {
    container: () => FakeContainer;
    graphics: () => FakeGraphics;
    image: () => FakeImage;
  };
  tweens: { add: () => FakeTween };
  textures: {
    exists: () => boolean;
    getFrame: () => { width: number; height: number };
  };
}

function makeScene(startNow = START_NOW): FakeScene {
  let now = startNow;
  return {
    time: {
      get now() {
        return now;
      },
      set now(value: number) {
        now = value;
      },
    },
    physics: {
      add: {
        collider: () => ({ destroy: () => undefined }),
      },
    },
    add: {
      container: () => new FakeContainer(),
      graphics: () => new FakeGraphics(),
      image: () => new FakeImage(),
    },
    tweens: { add: () => new FakeTween() },
    textures: {
      exists: () => false,
      getFrame: () => ({ width: 108, height: 168 }),
    },
  };
}

/**
 * Setor multi-sala com costura vertical de 144 px (3 tiles):
 * A (piso y=240) → stitch-ab (piso 240, plataforma metal topo y=96) → B (piso
 * y=96, extração em x=960/y=96). A conexão lógica A↔B tem `stitchRoomId`.
 */
function makeStitchLayout(): SectorLayout {
  const lowA: SectorRoom = {
    id: 'A',
    kind: 'corridor',
    bounds: { x: 0, y: 0, width: 480, height: 288 },
    solids: [{ x: 0, y: 240, width: 480, height: 60, tile: 'floor' }],
    doorways: [
      { x: 432, y: 192, width: 48, height: 48, side: 'right', levelTiles: 0 },
    ],
    adjacentRoomIds: ['B'],
  };
  const stitch: SectorRoom = {
    id: 'stitch-ab',
    kind: 'corridor',
    bounds: { x: 480, y: 0, width: 192, height: 288 },
    solids: [
      { x: 480, y: 240, width: 192, height: 60, tile: 'floor' },
      { x: 528, y: 96, width: 144, height: 48, tile: 'metal' },
    ],
    doorways: [
      { x: 480, y: 192, width: 48, height: 48, side: 'left', levelTiles: 0 },
      { x: 624, y: 48, width: 48, height: 48, side: 'right', levelTiles: 3 },
    ],
    adjacentRoomIds: ['A', 'B'],
  };
  const highB: SectorRoom = {
    id: 'B',
    kind: 'extraction',
    bounds: { x: 672, y: 0, width: 480, height: 144 },
    solids: [{ x: 672, y: 96, width: 480, height: 204, tile: 'floor' }],
    doorways: [
      { x: 672, y: 48, width: 48, height: 48, side: 'left', levelTiles: 0 },
    ],
    adjacentRoomIds: ['A'],
  };
  return {
    seed: 5907,
    world: { width: 1200, height: 320 },
    spawn: { x: 60, y: 240 },
    rooms: [lowA, stitch, highB],
    solids: [...lowA.solids, ...stitch.solids, ...highB.solids],
    extractionPoints: [
      {
        id: 'ex-p59',
        roomId: 'B',
        x: 960,
        y: 96,
        entryDirections: ['left'],
        adjacentRoomIds: ['A'],
      },
    ],
    vaultRoomId: 'missing',
    enemySpawns: [],
    containers: [],
    connections: [
      {
        id: 'conn-ab',
        edgeId: 'edge-ab',
        fromRoomId: 'A',
        toRoomId: 'B',
        stitchRoomId: 'stitch-ab',
        kind: 'floor',
        fromSide: 'right',
        toSide: 'left',
        fromLevelTiles: 0,
        toLevelTiles: 0,
        cycle: false,
      },
    ],
  };
}

function makePlayer(x: number, y: number): Damageable {
  return {
    id: 'player',
    faction: 'player' as FactionId,
    center: { x, y },
    takeDamage: () => undefined,
    isAlive: () => true,
  };
}

interface FakeBodyView {
  velocity: { x: number; y: number };
  blocked: { up: boolean; down: boolean; left: boolean; right: boolean };
  touching: { up: boolean; down: boolean; left: boolean; right: boolean };
  airZeroCalls: number;
}

interface RuntimeView {
  readonly enemy: Enemy;
  roomId: string | null;
  state: string;
}

function runtimesOf(system: EnemyAiSystem): readonly RuntimeView[] {
  return (system as unknown as { runtimes: readonly RuntimeView[] }).runtimes;
}

function bodyOf(enemy: Enemy): FakeBodyView {
  return enemy.arcadeBody as unknown as FakeBodyView;
}

/** Física mínima determinística: gravidade 2200, AABB 24×50, apoio top-down. */
function stepPhysics(
  enemy: Enemy,
  dtMs: number,
  solids: SectorLayout['solids'],
): void {
  const body = bodyOf(enemy);
  const dt = dtMs / 1000;
  let vx = body.velocity.x;
  let vy = body.velocity.y;
  const prevY = enemy.y;

  // Horizontal: sólidos espessos (piso/paredes) bloqueiam; metal é one-way.
  let nextX = enemy.x + vx * dt;
  for (const solid of solids) {
    if (solid.tile === 'metal') {
      continue;
    }
    const overlapX =
      nextX + BODY_HALF_WIDTH > solid.x &&
      nextX - BODY_HALF_WIDTH < solid.x + solid.width;
    const overlapY =
      enemy.y > solid.y && enemy.y - BODY_HEIGHT < solid.y + solid.height;
    if (!overlapX || !overlapY) {
      continue;
    }
    if (vx > 0) {
      nextX = Math.min(nextX, solid.x - BODY_HALF_WIDTH);
    } else if (vx < 0) {
      nextX = Math.max(nextX, solid.x + solid.width + BODY_HALF_WIDTH);
    }
    vx = 0;
  }
  enemy.x = nextX;

  // Vertical: gravidade + aterrissagem no topo mais alto cruzado de cima p/ baixo.
  vy += GRAVITY_PX_PER_SEC_SQ * dt;
  let nextY = enemy.y + vy * dt;
  let landed = false;
  if (vy >= 0) {
    let bestTop = Number.NEGATIVE_INFINITY;
    for (const solid of solids) {
      const overlapX =
        nextX + BODY_HALF_WIDTH > solid.x &&
        nextX - BODY_HALF_WIDTH < solid.x + solid.width;
      if (!overlapX) {
        continue;
      }
      if (prevY <= solid.y + 1e-6 && nextY >= solid.y && solid.y > bestTop) {
        bestTop = solid.y;
      }
    }
    if (bestTop !== Number.NEGATIVE_INFINITY) {
      nextY = bestTop;
      vy = 0;
      landed = true;
    }
  }
  enemy.y = nextY;
  body.velocity.x = vx;
  body.velocity.y = vy;
  body.blocked.up = false;
  body.blocked.left = false;
  body.blocked.right = false;
  body.blocked.down = landed;
  body.touching.up = false;
  body.touching.left = false;
  body.touching.right = false;
  body.touching.down = landed;
}

interface EnemyTrace {
  readonly id: string;
  readonly archetypeId: string;
  readonly spawnElapsedMs: number;
  readonly spawnY: number;
  minY: number;
  minProductionVy: number;
  sawJump: boolean;
  sawStitchPhysical: boolean;
  landedOnStitchPlatform: boolean;
  sawExtractionRoom: boolean;
  airborneTicks: number;
  airZeroTicks: number;
  bodyAirZeroCalls: number;
  readonly physicalRooms: Set<string>;
  readonly runtimeRooms: Set<string>;
  arrivalElapsedMs: number | null;
  finalRoom: string | null;
}

const aiSystems: EnemyAiSystem[] = [];
const extractionSystems: ExtractionSystem[] = [];

afterEach(() => {
  for (const system of aiSystems.splice(0)) {
    system.destroy();
  }
  for (const system of extractionSystems.splice(0)) {
    system.destroy();
  }
  gameBus.clear();
});

describe('P5.9 (#7) — ondas da extração ruidosa cruzam o stitch de 144 px e chegam em < 18 s', () => {
  it('alarme real (3,0 s/8,5 s, 2+2) + IA real: cruza stitch-ab, sobe a plataforma de 144 px sem congelar no ar e alcança a extração', () => {
    expect(EXTRACTION_ALARM_CONFIG.alarmDurationMs).toBe(18_000);
    expect(EXTRACTION_ALARM_CONFIG.waveMarksMs).toEqual([3_000, 8_500]);
    expect(EXTRACTION_ALARM_CONFIG.waveSizes).toEqual([2, 2]);

    const scene = makeScene(START_NOW);
    const layout = makeStitchLayout();
    const nav = buildSectorNavigation(layout);
    const player = makePlayer(PLAYER_CENTER.x, PLAYER_CENTER.y);
    const point = layout.extractionPoints[0];
    expect(point).toBeDefined();
    if (!point) {
      return;
    }

    const catalog: AssetCatalog = {
      version: 'test',
      grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
      assets: {},
    };
    const combat = {
      register: () => undefined,
      unregister: () => undefined,
      getTargets: () => [],
      applyDamageById: () => true,
    } as unknown as CombatSystem;
    const shots: unknown[] = [];
    const ai = new EnemyAiSystem(scene as unknown as Phaser.Scene, {
      solids: layout.solids,
      projectileSpawner: { spawn: (shot) => shots.push(shot) },
      getPlayerTarget: () => player,
      combat,
      platforms: [{} as never],
      catalog,
      spawns: [],
      getLayout: () => layout,
    });
    aiSystems.push(ai);

    interface WaveRecord {
      readonly wave: number;
      readonly timeMs: number;
      readonly spawns: readonly EnemySpawnConfig[];
      readonly ids: readonly string[];
    }
    const waveRecords: WaveRecord[] = [];
    const viewport = {
      x: PLAYER_CENTER.x - 480,
      y: PLAYER_CENTER.y - 270,
      width: 960,
      height: 540,
    };
    const blockers = visionBlockersFromSector(layout.solids, layout.vaultDoor);

    const extraction = new ExtractionSystem({
      scene: scene as unknown as Phaser.Scene,
      catalog,
      extractionPoints: layout.extractionPoints,
      spawnPoint: layout.spawn,
      getPlayerCenter: () => player.center,
      isGameplayActive: () => true,
      isHoldingInteract: () => false,
      onComplete: () => undefined,
      onReinforcementWave: (payload) => {
        const timeMs = scene.time.now - START_NOW;
        const spawns = deriveExtractionReinforcements(
          layout,
          payload.extractionId,
          payload.wave,
          EXTRACTION_ALARM_CONFIG,
          {
            player: player.center,
            viewport,
            visionBlockers: blockers,
            minDistancePx: REINFORCEMENT_MIN_DISTANCE_PX,
          },
        );
        const spawned = ai.spawnReinforcements(spawns, {
          initialMode: payload.wave % 2 === 1 ? 'engage' : 'reposition_flank',
          targetPoint: { x: point.x, y: point.y },
          entryDirections: point.entryDirections,
        });
        waveRecords.push({
          wave: payload.wave,
          timeMs,
          spawns,
          ids: spawned.map((enemy) => enemy.id),
        });
      },
    });
    extractionSystems.push(extraction);

    expect(extraction.activate(point.id)).toBe(true);

    const traces = new Map<string, EnemyTrace>();
    const ensureTraces = (elapsedMs: number): void => {
      for (const runtime of runtimesOf(ai)) {
        const enemy = runtime.enemy;
        if (traces.has(enemy.id)) {
          continue;
        }
        traces.set(enemy.id, {
          id: enemy.id,
          archetypeId: enemy.archetype.id,
          spawnElapsedMs: elapsedMs,
          spawnY: enemy.y,
          minY: enemy.y,
          minProductionVy: 0,
          sawJump: false,
          sawStitchPhysical: false,
          landedOnStitchPlatform: false,
          sawExtractionRoom: false,
          airborneTicks: 0,
          airZeroTicks: 0,
          bodyAirZeroCalls: 0,
          physicalRooms: new Set<string>(),
          runtimeRooms: new Set<string>(),
          arrivalElapsedMs: null,
          finalRoom: null,
        });
      }
    };

    let elapsedMs = 0;
    while (elapsedMs < EXTRACTION_ALARM_CONFIG.alarmDurationMs) {
      elapsedMs += STEP_MS;
      scene.time.now = START_NOW + elapsedMs;
      extraction.update(STEP_MS);
      ensureTraces(elapsedMs);

      const wasAirborne = new Map<string, boolean>();
      for (const runtime of runtimesOf(ai)) {
        const body = bodyOf(runtime.enemy);
        wasAirborne.set(
          runtime.enemy.id,
          !body.blocked.down && !body.touching.down,
        );
      }

      ai.update(STEP_MS);

      for (const runtime of runtimesOf(ai)) {
        const enemy = runtime.enemy;
        const trace = traces.get(enemy.id);
        if (!trace) {
          continue;
        }
        const body = bodyOf(enemy);
        if (wasAirborne.get(enemy.id) === true && body.velocity.x === 0) {
          trace.airZeroTicks += 1;
        }
        trace.minProductionVy = Math.min(
          trace.minProductionVy,
          body.velocity.y,
        );
        if (body.velocity.y <= -800) {
          trace.sawJump = true;
        }
        if (runtime.roomId) {
          trace.runtimeRooms.add(runtime.roomId);
        }
      }

      for (const runtime of runtimesOf(ai)) {
        const enemy = runtime.enemy;
        const trace = traces.get(enemy.id);
        if (!trace) {
          continue;
        }
        const body = bodyOf(enemy);
        stepPhysics(enemy, STEP_MS, layout.solids);
        const physicalRoom = roomIdAtPoint(nav, { x: enemy.x, y: enemy.y });
        if (physicalRoom) {
          trace.physicalRooms.add(physicalRoom);
          if (physicalRoom === 'stitch-ab') {
            trace.sawStitchPhysical = true;
          }
          if (physicalRoom === 'B') {
            trace.sawExtractionRoom = true;
          }
        }
        trace.finalRoom = physicalRoom;
        trace.minY = Math.min(trace.minY, enemy.y);

        const grounded = body.blocked.down || body.touching.down;
        if (!grounded) {
          trace.airborneTicks += 1;
        }
        if (
          grounded &&
          Math.abs(enemy.y - 96) <= 0.01 &&
          physicalRoom === 'stitch-ab' &&
          enemy.x >= 528 - BODY_HALF_WIDTH &&
          enemy.x <= 672 + BODY_HALF_WIDTH
        ) {
          trace.landedOnStitchPlatform = true;
        }
        if (
          trace.arrivalElapsedMs === null &&
          physicalRoom === 'B' &&
          Math.hypot(enemy.x - point.x, enemy.y - point.y) <= 48
        ) {
          trace.arrivalElapsedMs = elapsedMs;
        }
        trace.bodyAirZeroCalls = Math.max(
          trace.bodyAirZeroCalls,
          body.airZeroCalls,
        );
      }
    }

    // Ondas liberadas nos marcos exatos, 2+2 inimigos determinísticos.
    expect(waveRecords.map((wave) => wave.wave)).toEqual([1, 2]);
    expect(waveRecords.map((wave) => wave.timeMs)).toEqual([3_000, 8_500]);
    expect(waveRecords.map((wave) => wave.spawns.length)).toEqual([2, 2]);
    expect(waveRecords.map((wave) => wave.ids.length)).toEqual([2, 2]);
    const allIds = waveRecords.flatMap((wave) => wave.ids);
    expect(new Set(allIds).size).toBe(4);
    expect(traces.size).toBe(4);

    for (const wave of waveRecords) {
      for (const spawn of wave.spawns) {
        expect(spawn.x).toBeGreaterThanOrEqual(0);
        expect(spawn.x).toBeLessThanOrEqual(480);
        expect(spawn.y).toBe(240);
      }
    }

    for (const id of allIds) {
      const trace = traces.get(id);
      expect(trace, id).toBeDefined();
      if (!trace) {
        continue;
      }
      const label = `${trace.id} (${trace.archetypeId})`;

      expect(trace.sawStitchPhysical, `${label}: cruzar stitch-ab`).toBe(true);
      expect(
        trace.runtimeRooms.has('stitch-ab'),
        `${label}: runtime em stitch-ab (${[...trace.runtimeRooms].join(',')})`,
      ).toBe(true);
      expect(trace.sawExtractionRoom, `${label}: alcançar sala B`).toBe(true);
      expect(trace.runtimeRooms.has('B'), `${label}: runtime em B`).toBe(true);

      // Pulou de verdade (velocidade vertical de produção ≤ -800 px/s), subiu
      // 144 px (piso 240 → plataforma topo 96) e aterrissou na plataforma.
      expect(trace.sawJump, `${label}: impulso de pulo`).toBe(true);
      expect(trace.minProductionVy, `${label}: vy mínima`).toBeLessThanOrEqual(
        -800,
      );
      expect(trace.landedOnStitchPlatform, `${label}: pousar na plataforma 96`).toBe(
        true,
      );
      expect(trace.spawnY - trace.minY, `${label}: subida`).toBeGreaterThanOrEqual(
        144,
      );
      expect(trace.airborneTicks, `${label}: ticks no ar`).toBeGreaterThan(0);

      // Sem congelamento horizontal no ar: nada de setVelocityX(0) aéreo e a
      // velocidade horizontal nunca é zerada enquanto o corpo está solto.
      expect(trace.airZeroTicks, `${label}: vx zero no ar`).toBe(0);
      expect(trace.bodyAirZeroCalls, `${label}: setVelocityX(0) no ar`).toBe(0);

      expect(trace.arrivalElapsedMs, `${label}: chegada`).not.toBeNull();
      expect(trace.arrivalElapsedMs ?? Infinity).toBeGreaterThan(
        trace.spawnElapsedMs,
      );
      expect(trace.arrivalElapsedMs ?? Infinity, `${label}: < 18 s`).toBeLessThan(
        EXTRACTION_ALARM_CONFIG.alarmDurationMs,
      );
      expect(trace.finalRoom, `${label}: sala final`).toBe('B');
    }

    // A frota inteira (todas as ondas) chega antes do fim do alarme de 18 s.
    const latestArrival = Math.max(
      ...allIds.map((id) => traces.get(id)?.arrivalElapsedMs ?? Infinity),
    );
    expect(latestArrival).toBeLessThan(EXTRACTION_ALARM_CONFIG.alarmDurationMs);
    expect(extraction.getAlarmPhase()).toBe('ready');
  });
});
