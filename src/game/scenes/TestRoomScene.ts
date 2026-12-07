import Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { gameBus } from '../../shared/gameBus';
import { SceneKeys } from '../../shared/routes';
import { getGameBootContext } from '../assets/bootstrap';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { Player } from '../entities/Player';
import { AimSystem } from '../systems/AimSystem';
import { GrappleSystem } from '../systems/GrappleSystem';
import { LocomotionSystem } from '../systems/LocomotionSystem';
import { StatePublisher } from '../systems/StatePublisher';

const WORLD = { width: 3840, height: 2160 } as const;
const SPAWN = { x: 480, y: 1680 } as const;
const TEST_WEIGHT_RATIO = 0.5;

type TileKind = 'floor' | 'wall' | 'metal';

interface SolidSpec {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly tile: TileKind;
}

const TILE_KEYS: Record<TileKind, string> = {
  floor: 'tile_industrial_floor',
  wall: 'tile_industrial_wall',
  metal: 'tile_metal_platform',
};

/** Layout da seção 12.2 do plano. */
const SOLIDS: readonly SolidSpec[] = [
  { x: 0, y: 2016, width: 3840, height: 144, tile: 'floor' },
  { x: 0, y: 0, width: 48, height: 2160, tile: 'wall' },
  { x: 3792, y: 0, width: 48, height: 2160, tile: 'wall' },
  { x: 240, y: 1680, width: 720, height: 48, tile: 'metal' },
  { x: 720, y: 1440, width: 480, height: 48, tile: 'metal' },
  { x: 1200, y: 960, width: 480, height: 48, tile: 'metal' },
  { x: 1680, y: 1440, width: 480, height: 48, tile: 'metal' },
  { x: 2160, y: 1200, width: 480, height: 48, tile: 'metal' },
  { x: 2640, y: 600, width: 240, height: 16, tile: 'metal' },
  { x: 2880, y: 800, width: 720, height: 48, tile: 'metal' },
  { x: 2880, y: 1872, width: 720, height: 48, tile: 'metal' },
];

const GRAPPLE_HINTS = [
  { x: 1440, y: 1008, label: 'VÃO' },
  { x: 2760, y: 616, label: 'POÇO' },
  { x: 1680, y: 1480, label: 'PIT' },
] as const;

// Contraste de teste (Etapa 1): clareia fundo/grade/plataformas o suficiente
// para leitura em monitor comum. Não é o sistema de iluminação final.
const COLORS = {
  far: 0x0e1512,
  farB: 0x131e19,
  farC: 0x18251f,
  pipe: 0x1d2b25,
  pipeHi: 0x24342d,
  grid: 0x22312a,
  cyan: 0x4fd1c5,
  ink: '#c8d0c4',
  muted: '#7d8a80',
  dim: '#4d5e55',
  cyanText: '#4fd1c5',
} as const;

/**
 * Sala de teste assimétrica de 3840×2160 com o layout do plano, plataformas
 * TileSprite com corpos estáticos e fallback 100% geométrico.
 */
export class TestRoomScene extends Phaser.Scene {
  private catalog!: AssetCatalog;
  private player!: Player;
  private locomotion!: LocomotionSystem;
  private aim!: AimSystem;
  private grapple!: GrappleSystem;
  private statePublisher!: StatePublisher;

  private solids: Phaser.Geom.Rectangle[] = [];
  private platformObjects: Phaser.GameObjects.TileSprite[] = [];
  private crate: Phaser.GameObjects.Image | null = null;
  private unsubscribers: Array<() => void> = [];
  private cleanedUp = false;

  constructor() {
    super({ key: SceneKeys.TestRoom });
  }

  create(): void {
    const { data } = getGameBootContext(this);
    this.catalog = data.catalog;
    this.solids = [];
    this.platformObjects = [];
    this.crate = null;
    this.unsubscribers = [];
    this.cleanedUp = false;

    this.cameras.main.setBackgroundColor('#0b100e');
    this.physics.world.setBounds(0, 0, WORLD.width, WORLD.height);
    this.input.mouse?.disableContextMenu();

    this.drawBackdrop();
    this.createPlatforms();
    this.createCrate();

    this.player = new Player(this, this.catalog, SPAWN.x, SPAWN.y);
    this.physics.add.collider(this.player, this.platformObjects);
    if (this.crate) {
      this.physics.add.collider(this.player, this.crate);
    }
    this.player.setWeightRatio(TEST_WEIGHT_RATIO);

    this.setupCamera();

    this.grapple = new GrappleSystem(this, this.player, this.solids);
    this.grapple.setWeightRatio(TEST_WEIGHT_RATIO);

    this.locomotion = new LocomotionSystem(this, this.player, {
      solids: this.solids,
      isAnchored: () => this.grapple.isAttached(),
      onAnchorJump: () => this.grapple.tryAnchorJump(),
      onReset: () => {
        this.resetRoom();
      },
    });
    this.locomotion.setWeightRatio(TEST_WEIGHT_RATIO);

    this.aim = new AimSystem(this, this.player);
    this.statePublisher = new StatePublisher(
      this,
      this.player,
      () => this.grapple.phase,
      () => this.grapple.canAnchorJump(),
    );

    this.unsubscribers.push(
      gameBus.on('debug:resetRoom', () => {
        this.resetRoom();
      }),
    );

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    this.statePublisher.publish();
  }

  override update(time: number, delta: number): void {
    this.locomotion.update(delta);
    this.player.rig.root.setPosition(this.player.x, this.player.y);
    this.aim.update();
    this.grapple.update(time, delta);
    this.player.syncRig(time, delta);
    this.grapple.render();
    this.statePublisher.update(delta);
  }

  private drawBackdrop(): void {
    const far = this.add.graphics().setScrollFactor(0.2).setDepth(-30);
    far.fillStyle(COLORS.far, 1);
    far.fillRect(0, 0, WORLD.width, WORLD.height);

    for (let x = 120; x < WORLD.width; x += 420) {
      far.fillStyle(COLORS.farB, 0.9);
      far.fillRect(x, 0, 180, WORLD.height);
      far.fillStyle(COLORS.farC, 0.55);
      far.fillRect(x + 28, 120, 18, WORLD.height - 240);
      far.fillRect(x + 132, 260, 12, WORLD.height - 520);
    }

    const mid = this.add.graphics().setScrollFactor(0.4).setDepth(-20);
    mid.lineStyle(18, COLORS.pipe, 0.9);
    mid.lineBetween(0, 980, WORLD.width, 980);
    mid.lineBetween(0, 1660, WORLD.width, 1660);
    mid.lineStyle(4, COLORS.pipeHi, 0.9);
    mid.lineBetween(0, 960, WORLD.width, 960);
    mid.lineBetween(0, 1640, WORLD.width, 1640);

    for (let x = 260; x < WORLD.width; x += 620) {
      mid.lineStyle(3, COLORS.pipe, 0.8);
      mid.strokeCircle(x, 980, 46);
      mid.strokeCircle(x + 280, 1660, 36);
    }

    const grid = this.add.graphics().setDepth(-10);
    grid.lineStyle(1, COLORS.grid, 0.55);
    for (let x = 0; x <= WORLD.width; x += 96) {
      grid.lineBetween(x, 0, x, WORLD.height);
    }
    for (let y = 0; y <= WORLD.height; y += 96) {
      grid.lineBetween(0, y, WORLD.width, y);
    }
    grid.lineStyle(2, COLORS.grid, 0.75);
    for (let x = 0; x <= WORLD.width; x += 480) {
      grid.lineBetween(x, 0, x, WORLD.height);
    }
    for (let y = 0; y <= WORLD.height; y += 480) {
      grid.lineBetween(0, y, WORLD.width, y);
    }

    this.add
      .text(84, 120, 'SECTOR 01 // CALDEIRAS', {
        fontFamily: 'monospace',
        fontSize: '20px',
        color: COLORS.ink,
      })
      .setDepth(1);
    this.add
      .text(84, 148, 'TEST RIG · 3840×2160 · TILE 48', {
        fontFamily: 'monospace',
        fontSize: '11px',
        color: COLORS.muted,
      })
      .setDepth(1);

    const labels: Array<{ x: number; y: number; text: string }> = [
      { x: 268, y: 1598, text: 'SPAWN // A-01' },
      { x: 1268, y: 1372, text: 'PIT // 480PX' },
      { x: 2440, y: 1112, text: 'PLATAFORMA 04' },
      { x: 2668, y: 512, text: 'POÇO // 600PX' },
      { x: 2916, y: 1948, text: 'TÚNEL // 96PX' },
      { x: 2916, y: 736, text: 'ALTO // 800PX' },
    ];

    for (const label of labels) {
      this.add
        .text(label.x, label.y, label.text, {
          fontFamily: 'monospace',
          fontSize: '10px',
          color: COLORS.dim,
        })
        .setDepth(1);
    }

    const hints = this.add.graphics().setDepth(1);
    for (const hint of GRAPPLE_HINTS) {
      hints.lineStyle(1, COLORS.cyan, 0.38);
      hints.strokeCircle(hint.x, hint.y, 7);
      hints.lineBetween(hint.x - 11, hint.y, hint.x + 11, hint.y);
      hints.lineBetween(hint.x, hint.y - 11, hint.x, hint.y + 11);
      this.add
        .text(hint.x + 12, hint.y - 6, hint.label, {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: COLORS.cyanText,
        })
        .setAlpha(0.68)
        .setDepth(1);
    }
  }

  private createPlatforms(): void {
    this.platformObjects = [];

    for (const spec of SOLIDS) {
      const key = this.ensureTileTexture(spec.tile);
      const tile = this.add
        .tileSprite(spec.x, spec.y, spec.width, spec.height, key)
        .setOrigin(0, 0)
        .setDepth(0);

      this.physics.add.existing(tile, true);
      const body = tile.body as Phaser.Physics.Arcade.StaticBody;
      body.updateFromGameObject();

      this.platformObjects.push(tile);
      this.solids.push(
        new Phaser.Geom.Rectangle(spec.x, spec.y, spec.width, spec.height),
      );
    }
  }

  private createCrate(): void {
    const key = 'prop_crate';
    const entry = this.catalog.assets[key];
    if (!entry) {
      return;
    }

    if (!this.textures.exists(key)) {
      createFallbackTexture(this, entry);
    }

    const x = 600 + entry.pivot.x;
    const y = 1632 + entry.pivot.y;

    const crate = this.add
      .image(x, y, key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setDepth(1);

    // O caixote é decorativo, mas serve de degrau: com weightRatio 0,5 o pulo
    // nominal (~212 px) não alcança os 240 px do spawn até a plataforma 2.
    // O corpo estático mantém a rota "correr e pular" do aceite jogável.
    this.physics.add.existing(crate, true);
    const body = crate.body as Phaser.Physics.Arcade.StaticBody;
    body.updateFromGameObject();
    this.solids.push(new Phaser.Geom.Rectangle(600, 1632, 48, 48));
    this.crate = crate;
  }

  private ensureTileTexture(kind: TileKind): string {
    const key = TILE_KEYS[kind];
    const entry = this.catalog.assets[key];

    if (!entry) {
      throw new Error(`Tile "${key}" ausente no catálogo.`);
    }

    if (!this.textures.exists(key)) {
      createFallbackTexture(this, entry);
    }

    return key;
  }

  private setupCamera(): void {
    const camera = this.cameras.main;
    camera.setBounds(0, 0, WORLD.width, WORLD.height);
    camera.setDeadzone(320, 180);
    camera.startFollow(this.player, true, 0.12, 0.12);
    camera.centerOn(SPAWN.x, SPAWN.y - 120);
  }

  private resetRoom(): void {
    this.locomotion.reset();
    this.grapple.reset();
    this.player.resetTo(SPAWN.x, SPAWN.y);

    const camera = this.cameras.main;
    camera.stopFollow();
    camera.startFollow(this.player, true, 0.12, 0.12);
    camera.setDeadzone(320, 180);
    camera.centerOn(SPAWN.x, SPAWN.y - 120);

    this.player.syncRig(this.time.now, 16);
    this.statePublisher.publish();
  }

  private cleanup(): void {
    if (this.cleanedUp) {
      return;
    }
    this.cleanedUp = true;

    for (const unsubscribe of this.unsubscribers) {
      unsubscribe();
    }
    this.unsubscribers = [];

    this.grapple?.destroy();
  }
}
