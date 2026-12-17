import { afterEach, describe, expect, it, vi } from 'vitest';

// O ambiente node não carrega Phaser/Canvas. A IA é exercitada com um Enemy
// fake com corpo Arcade mínimo; toda a lógica real de EnemyAiSystem/tacticalAiMath
// permanece executando.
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
import { angleDeltaDeg, type EnemyArchetypeId } from '../src/shared/combat';
import { gameBus } from '../src/shared/gameBus';
import type { Damageable } from '../src/shared/ports';
import type { SectorLayout, SectorRoom } from '../src/shared/sector';
import type { Vec2 } from '../src/shared/state';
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
  type RadioAlertEvent,
} from '../src/game/systems/EnemyAiSystem';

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

function makePlayer(x: number, y: number): Damageable {
  return {
    id: 'player',
    faction: 'player',
    center: { x, y },
    takeDamage: () => undefined,
    isAlive: () => true,
  };
}

const activeSystems: EnemyAiSystem[] = [];

afterEach(() => {
  for (const system of activeSystems.splice(0)) {
    system.destroy();
  }
});

interface SystemHarness {
  scene: FakeScene;
  system: EnemyAiSystem;
  shots: unknown[];
  radioEvents: RadioAlertEvent[];
  catalog: AssetCatalog;
  combat: CombatSystem;
}

function createSystem(options: {
  spawns?: EnemySpawnConfig[];
  layout?: SectorLayout | null;
  player?: Damageable | null;
  solids?: readonly { x: number; y: number; width: number; height: number }[];
  scene?: FakeScene;
  onRadioAlert?: (event: RadioAlertEvent) => void;
  platforms?: boolean;
  lantern?: { origin: Vec2; aimDeg: number };
} = {}): SystemHarness {
  const scene = options.scene ?? makeScene(1000);
  const shots: unknown[] = [];
  const radioEvents: RadioAlertEvent[] = [];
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
    projectileSpawner: { spawn: (shot) => shots.push(shot) },
    getPlayerTarget: () => options.player ?? null,
    combat,
    // Plataforma fake não-vazia evita o fallback de zonas do Phaser.
    platforms: options.platforms === false ? [{} as never] : [{} as never],
    catalog,
    spawns: options.spawns ?? [],
    getLayout: layout ? () => layout : undefined,
    getLanternOrigin: options.lantern ? () => options.lantern?.origin ?? null : undefined,
    getLanternAimDeg: options.lantern ? () => options.lantern?.aimDeg ?? 0 : undefined,
    onRadioAlert: (event) => {
      radioEvents.push(event);
      options.onRadioAlert?.(event);
    },
  };
  const system = new EnemyAiSystem(scene as never, systemOptions);
  activeSystems.push(system);
  return { scene, system, shots, radioEvents, catalog, combat };
}

function advance(
  harness: { scene: FakeScene; system: EnemyAiSystem },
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

function enemyOf(harness: SystemHarness, id: string): Enemy {
  const enemy = harness.system.getEnemies().find((candidate) => candidate.id === id);
  if (!enemy) {
    throw new Error(`enemy ${id} ausente`);
  }
  return enemy;
}

interface CapturedShot {
  readonly x: number;
  readonly y: number;
  readonly angleDeg: number;
  readonly speed: number;
  readonly damage: number;
  readonly faction: string;
  readonly ownerId: string;
  readonly ttlMs: number;
}

interface AiRuntimeView {
  readonly enemy: Enemy;
  readonly retreatCooldownUntilMs: number;
  readonly shotsFiredInEngage: boolean;
  readonly flankReadyAtMs: number;
}

function runtimeOf(harness: SystemHarness, id: string): AiRuntimeView {
  const runtimes = (
    harness.system as unknown as { runtimes: AiRuntimeView[] }
  ).runtimes;
  const runtime = runtimes.find((candidate) => candidate.enemy.id === id);
  if (!runtime) {
    throw new Error(`runtime ${id} ausente`);
  }
  return runtime;
}

describe('EnemyAiSystem WP4.10 — tática, rádio, cura e reforços (headless)', () => {
  it('sem layout cai na patrulha legada e mantém o estado patrol', () => {
    const harness = createSystem({
      layout: null,
      spawns: [spawn('scav_1', 'scavenger', 100, 240)],
    });
    expect(harness.system.getEnemyState('scav_1')).toBe('patrol');
    advance(harness, 100);
    expect(harness.system.getEnemyState('scav_1')).toBe('patrol');
    expect(Math.abs(enemyOf(harness, 'scav_1').arcadeBody.velocity.x)).toBeGreaterThan(0);
  });

  it('com layout: scavenger entra em roam e heavy permanece em patrol de guarda', () => {
    const harness = createSystem({
      spawns: [
        spawn('scav_1', 'scavenger', 100, 240),
        spawn('heavy_1', 'heavy', 140, 240, -1),
      ],
    });
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('scav_1')).toBe('roam');
    expect(harness.system.getEnemyState('heavy_1')).toBe('patrol');
    // Roam escolhe a sala B (direita) e move em direção à porta.
    expect(enemyOf(harness, 'scav_1').arcadeBody.velocity.x).toBeGreaterThan(0);
  });

  it('brute investiga ruído em outra sala usando o grafo de portas', () => {
    const harness = createSystem({
      spawns: [spawn('brute_1', 'mutant_brute', 100, 240)],
    });
    gameBus.emit('noise:emitted', { x: 700, y: 240, radius: 1200, faction: 'player' });
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('brute_1')).toBe('investigate');
    expect(enemyOf(harness, 'brute_1').arcadeBody.velocity.x).toBeGreaterThan(0);
  });

  it('researcher foge pelo grafo para a sala com escolta corporativa', () => {
    const harness = createSystem({
      player: makePlayer(250, 215),
      spawns: [
        spawn('res_1', 'researcher', 100, 240, 1),
        spawn('corp_ally', 'corporate', 650, 240, 1),
      ],
    });
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('res_1')).toBe('retreat_cover');
    const researcher = enemyOf(harness, 'res_1');
    // Fogem para a direita (sala B, onde está a escolta), apesar de a ameaça
    // estar à direita: a rota vem do grafo, não do eixo horizontal local.
    expect(researcher.arcadeBody.velocity.x).toBeGreaterThan(0);
  });

  it('rádio corporativo alerta aliados em salas vizinhas, emite callback e respeita cooldown', () => {
    const harness = createSystem({
      // Parede entre A e B impede LOS do aliado, mantendo-o em investigate.
      solids: [FLOOR_SOLID, { x: 490, y: 0, width: 10, height: 240 }],
      player: makePlayer(220, 215),
      spawns: [
        spawn('corp_emit', 'corporate', 100, 240, 1),
        spawn('corp_ally', 'corporate', 650, 240, 1),
        spawn('scav_b', 'scavenger', 700, 240, 1),
        spawn('corp_far', 'corporate', 1150, 240, 1),
      ],
    });
    harness.scene.time.now += 100;
    harness.system.update(100);

    expect(harness.system.getEnemyState('corp_emit')).toBe('engage');
    expect(harness.radioEvents).toHaveLength(1);
    const event = harness.radioEvents[0];
    expect(event).toMatchObject({
      enemyId: 'corp_emit',
      roomId: 'A',
      targetRoomIds: ['B'],
      x: 100,
      y: 240,
      sourceX: 220,
      sourceY: 215,
    });
    expect(harness.system.getEnemyState('corp_ally')).toBe('investigate');
    expect(harness.system.getEnemyState('scav_b')).not.toBe('investigate');
    expect(harness.system.getEnemyState('corp_far')).not.toBe('investigate');

    // Throttle: novos ticks dentro do cooldown não reemitem.
    for (let i = 0; i < 5; i += 1) {
      harness.scene.time.now += 100;
      harness.system.update(100);
    }
    expect(harness.radioEvents).toHaveLength(1);
    expect(harness.system.getEnemyState('corp_ally')).toBe('investigate');
  });

  it('rádio não explode nem emite sem layout', () => {
    const harness = createSystem({
      layout: null,
      player: makePlayer(220, 215),
      spawns: [spawn('corp_emit', 'corporate', 100, 240, 1)],
    });
    harness.scene.time.now += 100;
    expect(() => harness.system.update(100)).not.toThrow();
    expect(harness.system.getEnemyState('corp_emit')).toBe('engage');
    expect(harness.radioEvents).toHaveLength(0);
  });

  it('cura 1×: inicia em HP crítico seguro, conclui e não repete', () => {
    const harness = createSystem({
      layout: null,
      spawns: [spawn('scav_heal', 'scavenger', 100, 240)],
    });
    const enemy = enemyOf(harness, 'scav_heal');
    enemy.hp = 10;
    advance(harness, 700, 100); // passa a janela de segurança pós-dano
    expect(harness.system.getEnemyState('scav_heal')).toBe('heal');

    advance(harness, 1200, 100);
    expect(enemy.hp).toBe(31); // 10 + round(60 * 0.35)
    expect(harness.system.getEnemyState('scav_heal')).not.toBe('heal');

    enemy.hp = 5;
    advance(harness, 1000, 100);
    expect(harness.system.getEnemyState('scav_heal')).not.toBe('heal');
    expect(enemy.hp).toBe(5);
  });

  it('cura cancela ao levar dano durante o canal e não restaura HP', () => {
    const harness = createSystem({
      layout: null,
      spawns: [spawn('scav_heal', 'scavenger', 100, 240)],
    });
    const enemy = enemyOf(harness, 'scav_heal');
    enemy.hp = 12;
    advance(harness, 700, 100);
    expect(harness.system.getEnemyState('scav_heal')).toBe('heal');
    advance(harness, 300, 100);
    expect(harness.system.getEnemyState('scav_heal')).toBe('heal');

    enemy.hp = 6;
    advance(harness, 100, 100);
    expect(harness.system.getEnemyState('scav_heal')).not.toBe('heal');
    expect(enemy.hp).toBe(6);

    advance(harness, 2000, 100);
    expect(harness.system.getEnemyState('scav_heal')).not.toBe('heal');
    expect(enemy.hp).toBe(6);
  });

  it('mutantes não entram em heal mesmo com HP crítico', () => {
    const harness = createSystem({
      layout: null,
      spawns: [spawn('stalker_1', 'mutant_stalker', 100, 240)],
    });
    const enemy = enemyOf(harness, 'stalker_1');
    enemy.hp = 5;
    advance(harness, 1500, 100);
    expect(harness.system.getEnemyState('stalker_1')).not.toBe('heal');
    expect(enemy.hp).toBe(5);
  });

  it('spawnReinforcements mantém patrol sem options e nasce em engage/reposition com options', () => {
    const harness = createSystem({ layout: makeLayout() });
    const legacy = harness.system.spawnReinforcements([
      spawn('legacy_1', 'scavenger', 100, 240),
    ]);
    expect(legacy).toHaveLength(1);
    expect(harness.system.getEnemyState('legacy_1')).toBe('patrol');

    const engaged = harness.system.spawnReinforcements(
      [
        spawn('eng_1', 'corporate', 100, 240, -1),
        spawn('eng_2', 'corporate', 700, 240, 1),
      ],
      {
        initialMode: 'engage',
        targetPoint: { x: 600, y: 240 },
        entryDirections: ['left', 'right'],
      },
    );
    expect(engaged).toHaveLength(2);
    expect(harness.system.getEnemyState('eng_1')).toBe('engage');
    expect(harness.system.getEnemyState('eng_2')).toBe('engage');
    expect(enemyOf(harness, 'eng_1').facing).toBe(1);
    expect(enemyOf(harness, 'eng_2').facing).toBe(-1);

    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('eng_1')).toBe('engage');
    expect(harness.system.getEnemyState('eng_2')).toBe('engage');
    expect(enemyOf(harness, 'eng_1').arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(enemyOf(harness, 'eng_2').arcadeBody.velocity.x).toBeLessThan(0);

    const flanking = harness.system.spawnReinforcements(
      [
        spawn('flk_1', 'corporate', 100, 240, 1),
        spawn('flk_2', 'corporate', 700, 240, -1),
      ],
      {
        initialMode: 'reposition_flank',
        targetPoint: { x: 600, y: 240 },
        entryDirections: ['left', 'right'],
      },
    );
    expect(flanking).toHaveLength(2);
    expect(harness.system.getEnemyState('flk_1')).toBe('reposition_flank');
    expect(harness.system.getEnemyState('flk_2')).toBe('reposition_flank');
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('flk_1')).toBe('reposition_flank');
    expect(harness.system.getEnemyState('flk_2')).toBe('reposition_flank');
    expect(enemyOf(harness, 'flk_1').arcadeBody.velocity.x).toBeGreaterThan(0);
    expect(enemyOf(harness, 'flk_2').arcadeBody.velocity.x).toBeLessThan(0);
  });

  it('drop-through: desce pela plataforma one-way em direção a alvo abaixo e restaura a colisão', () => {
    const scene = makeScene(1000);
    const toggles: boolean[] = [];
    const platform: OneWayPlatform = {
      kind: 'metal',
      bounds: { left: 40, right: 260, top: 200, bottom: 248 },
      setTopCollision: (enabled: boolean) => {
        toggles.push(enabled);
      },
    };
    registerOneWayPlatforms(scene, [platform]);
    const harness = createSystem({
      scene,
      layout: null,
      solids: [],
      spawns: [spawn('scav_drop', 'scavenger', 120, 200)],
    });
    gameBus.emit('noise:emitted', { x: 120, y: 340, radius: 1000, faction: 'player' });
    harness.scene.time.now += 16;
    harness.system.update(16);
    expect(harness.system.getEnemyState('scav_drop')).toBe('investigate');
    expect(toggles).toEqual([false]);
    expect(enemyOf(harness, 'scav_drop').arcadeBody.velocity.y).toBeGreaterThan(0);

    harness.scene.time.now += 300;
    harness.system.update(16);
    expect(toggles).toEqual([false, true]);
  });

  it('stalker iluminado pela lanterna vai investigar em direção às costas do jogador', () => {
    const harness = createSystem({
      layout: null,
      solids: [FLOOR_SOLID],
      spawns: [spawn('stalker_1', 'mutant_stalker', 100, 240, 1)],
      lantern: { origin: { x: 300, y: 210 }, aimDeg: 180 },
    });
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('stalker_1')).toBe('investigate');
    // Mira atrás do jogador (que olha para a esquerda → costas à direita).
    expect(enemyOf(harness, 'stalker_1').arcadeBody.velocity.x).toBeGreaterThan(0);
  });

  it('scavenger: dano leve não aciona recuo; dano pesado recua para cobertura e morte é terminal', () => {
    const harness = createSystem({
      player: makePlayer(220, 215),
      spawns: [spawn('scav_1', 'scavenger', 100, 240, 1)],
    });
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('scav_1')).toBe('engage');

    const enemy = enemyOf(harness, 'scav_1');
    // 4/60 = 0,067 < heavyDamageRatio (0,15): dano leve não recua.
    enemy.takeDamage(4, 'player');
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('scav_1')).toBe('engage');
    expect(enemy.hp).toBe(56);

    // 10/60 = 0,167 >= 0,15: dano pesado inicia o recuo tático.
    enemy.takeDamage(10, 'player');
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('scav_1')).toBe('retreat_cover');
    expect(runtimeOf(harness, 'scav_1').retreatCooldownUntilMs).toBe(
      harness.scene.time.now + 4500,
    );

    enemy.takeDamage(999, 'player');
    harness.scene.time.now += 100;
    harness.system.update(100);
    expect(harness.system.getEnemyState('scav_1')).toBe('dead');
  });

  it('scavenger dispara rajada real de 4 pellets de shotgun (5 de dano, leque 10°, alcance 360 px)', () => {
    const harness = createSystem({
      layout: null,
      player: makePlayer(220, 215),
      spawns: [spawn('scav_shot', 'scavenger', 100, 240, 1)],
    });
    advance(harness, 100, 100); // agora = 1100, entra em engage e dispara a 1ª rajada
    expect(harness.system.getEnemyState('scav_shot')).toBe('engage');
    expect(harness.shots).toHaveLength(4);

    const enemy = enemyOf(harness, 'scav_shot');
    const burst = harness.shots as readonly CapturedShot[];
    const deltas: number[] = [];
    for (const shot of burst) {
      expect(shot).toMatchObject({
        speed: 900,
        damage: 5,
        faction: 'scavenger',
        ownerId: 'scav_shot',
        // 360 px × 1,35 / 900 px/s = 540 ms (> 360 px de alcance real).
        ttlMs: 540,
      });
      const delta = angleDeltaDeg(shot.angleDeg, enemy.aimAngle);
      expect(Math.abs(delta)).toBeLessThanOrEqual(5 + 1e-9);
      deltas.push(delta);
    }
    // Leque total de 10° (±5°) e pellets distintos, sem perder pellets.
    expect(Math.max(...deltas) - Math.min(...deltas)).toBeLessThanOrEqual(10);
    expect(new Set(burst.map((shot) => shot.angleDeg.toFixed(6))).size).toBe(4);

    // Após burstRecoveryMs (700 ms) vem outra rajada completa de 4 pellets.
    advance(harness, 700, 100);
    expect(harness.shots).toHaveLength(8);
  });

  it('scavenger não flanqueia no 1º frame de visão nem antes do atraso inicial de 2200 ms', () => {
    const harness = createSystem({
      layout: makeLayout(),
      player: makePlayer(400, 215),
      spawns: [spawn('scav_flank', 'scavenger', 100, 240, 1)],
    });
    advance(harness, 100, 100); // 1º frame de visão (agora = 1100)
    expect(harness.system.getEnemyState('scav_flank')).toBe('engage');
    expect(harness.shots).toHaveLength(4);
    expect(runtimeOf(harness, 'scav_flank').shotsFiredInEngage).toBe(true);
    expect(runtimeOf(harness, 'scav_flank').flankReadyAtMs).toBe(3300);

    advance(harness, 2000, 100); // agora = 3100, ainda antes de 3300
    expect(harness.system.getEnemyState('scav_flank')).toBe('engage');

    advance(harness, 300, 100); // agora = 3400 ≥ 3300 e já há 1 rajada disparada
    expect(harness.system.getEnemyState('scav_flank')).toBe('reposition_flank');
  });

  it('scavenger em HP crítico recua uma vez, respeita cooldown de 4500 ms e volta a engajar/atirar sem travar', () => {
    const harness = createSystem({
      layout: null,
      player: makePlayer(300, 215),
      spawns: [spawn('scav_fsm', 'scavenger', 100, 240, 1)],
    });
    advance(harness, 100, 100); // agora = 1100; engage + 1ª rajada
    const enemy = enemyOf(harness, 'scav_fsm');
    expect(harness.system.getEnemyState('scav_fsm')).toBe('engage');
    expect(harness.shots).toHaveLength(4);

    // Dano leve (4/60 < 15%) não recua.
    enemy.takeDamage(4, 'player');
    advance(harness, 100, 100); // agora = 1200
    expect(harness.system.getEnemyState('scav_fsm')).toBe('engage');

    // Dano pesado + HP crítico (18/60 = 30% ≤ 35%): recua e arma cooldown.
    enemy.hp = 18;
    advance(harness, 100, 100); // agora = 1300
    expect(harness.system.getEnemyState('scav_fsm')).toBe('retreat_cover');
    expect(runtimeOf(harness, 'scav_fsm').retreatCooldownUntilMs).toBe(5800);
    const shotsInRetreat = harness.shots.length;

    // Sai do recuo após retreatDurationMs (900 ms), mesmo crítico, e volta a atirar.
    advance(harness, 900, 50); // agora = 2200
    expect(harness.system.getEnemyState('scav_fsm')).toBe('engage');
    expect(harness.shots.length).toBeGreaterThan(shotsInRetreat);

    // Permanece engajado (sem novo recuo) durante todo o cooldown, mesmo crítico.
    const step = 50;
    for (let elapsed = 0; elapsed < 3500; elapsed += step) {
      advance(harness, step, step);
      expect(harness.system.getEnemyState('scav_fsm')).toBe('engage');
    }
    expect(harness.scene.time.now).toBe(5700);
    expect(enemy.hp).toBe(18);

    // 5800 = 1300 + 4500: só então um novo recuo é permitido.
    advance(harness, 100, 50);
    expect(harness.system.getEnemyState('scav_fsm')).toBe('retreat_cover');
    expect(runtimeOf(harness, 'scav_fsm').retreatCooldownUntilMs).toBe(10300);

    // E novamente destrava após a duração do recuo (nunca fica preso).
    advance(harness, 1000, 50);
    expect(harness.system.getEnemyState('scav_fsm')).toBe('engage');
  });

  it('pulo: usa impulso vertical para alcançar plataforma one-way acima', () => {
    const scene = makeScene(1000);
    const toggles: boolean[] = [];
    const platform: OneWayPlatform = {
      kind: 'metal',
      bounds: { left: 40, right: 260, top: 120, bottom: 132 },
      setTopCollision: (enabled: boolean) => {
        toggles.push(enabled);
      },
    };
    registerOneWayPlatforms(scene, [platform]);
    const harness = createSystem({
      scene,
      layout: null,
      solids: [],
      spawns: [spawn('scav_jump', 'scavenger', 120, 200)],
    });
    gameBus.emit('noise:emitted', { x: 120, y: 120, radius: 1000, faction: 'player' });
    harness.scene.time.now += 16;
    harness.system.update(16);
    expect(harness.system.getEnemyState('scav_jump')).toBe('investigate');
    expect(enemyOf(harness, 'scav_jump').arcadeBody.velocity.y).toBeLessThan(-400);
    expect(toggles).toEqual([]);
  });
});
