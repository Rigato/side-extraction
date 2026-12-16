/**
 * Visual dos inimigos (WP2.2).
 *
 * Humanos/elites usam o rig Chibi 1.6H (4 peças + arma) do catálogo:
 * Scavenger, Corporate, Heavy (~1.10×), Researcher e Boss Warden (~1.45×).
 * Mutantes usam sprites de 2 frames (idle/move), flipX por direção, origem
 * base-centro e escala de exibição do catálogo (1/3 no PNG HD 3×).
 * Quando uma chave/textura falta no catálogo, cai num fallback geométrico
 * proporcional em vez de lançar.
 */
import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import type { EnemyArchetype, FactionId } from '../../../shared/combat';
import { degToRad } from '../../../shared/math';
import type { Facing, Vec2 } from '../../../shared/state';
import { getCatalogDisplayScale } from '../../assets/catalogDisplay';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import type { EnemyAiState } from '../../systems/enemyAiMath';
import {
  CHIBI_POSE,
  CHIBI_PROPORTIONS,
  advanceRunPhase,
  backpackSway,
  bodyBobY,
  footOrbitPose,
  resolveArmPose,
  runSpeedFactor,
  weaponOrbitOffset,
  worldAimToLocal,
} from '../rig/rigMath';
import { WeaponMount } from '../weapons/WeaponMount';
import {
  ENEMY_FALLBACK_PROFILES,
  enemyVisualSpecFor,
  mutantCatalogDisplayScale,
  type EnemyFallbackProfile,
  type EnemyMutantSpriteSpec,
  type EnemyRigSpec,
} from './enemyRigSpec';

export interface EnemyVisualPalette {
  readonly primary: number;
  readonly secondary: number;
  readonly accent: number;
  readonly dark: number;
  readonly visor: number;
}

const PALETTES: Readonly<Record<'scavenger' | 'corporate' | 'mutant', EnemyVisualPalette>> = {
  scavenger: {
    primary: 0x9c5a34,
    secondary: 0x5e3924,
    accent: 0xd08a4e,
    dark: 0x1b1410,
    visor: 0xe0a15c,
  },
  corporate: {
    primary: 0x6f7f4c,
    secondary: 0x3f4a2e,
    accent: 0x4fd1c5,
    dark: 0x111914,
    visor: 0x8ff4ea,
  },
  mutant: {
    primary: 0x6c746e,
    secondary: 0x3c433e,
    accent: 0x8fe36b,
    dark: 0x101612,
    visor: 0xa6ef7c,
  },
};

export function getEnemyPalette(
  faction: FactionId | 'scavenger' | 'corporate' | 'mutant',
): EnemyVisualPalette {
  if (faction === 'scavenger') {
    return PALETTES.scavenger;
  }
  if (faction === 'mutant') {
    return PALETTES.mutant;
  }
  return PALETTES.corporate;
}

interface FactionRigKeys {
  readonly body: string;
  readonly backpack: string;
  readonly foot: string;
  readonly hand: string;
  readonly weapon: string;
}

/** Chaves do catálogo por facção (mantido para consumidores/testes legados). */
export const ENEMY_RIG_KEYS: Readonly<
  Record<'scavenger' | 'corporate', FactionRigKeys>
> = {
  scavenger: {
    body: 'char_scavenger_body',
    backpack: 'char_scavenger_backpack_scrap',
    foot: 'char_scavenger_foot',
    hand: 'char_scavenger_hand',
    weapon: 'weapon_shotgun',
  },
  corporate: {
    body: 'char_corporate_body',
    backpack: 'char_corporate_backpack_radio',
    foot: 'char_corporate_foot',
    hand: 'char_corporate_hand',
    weapon: 'weapon_smg',
  },
};

const HIT_FLASH_DURATION_MS = 75;
const HIT_FLASH_TINT = 0xffffff;
const SELECTED_ASSET_TINT = 0xfff0a0;
const FOOT_BACK_TINT = 0xc4ccc4;

const STATE_COLORS = {
  alert: '#f2c14e',
  combat: '#e06c5a',
  heal: '#7fd18b',
} as const;

function fallbackProfileFor(archetype: EnemyArchetype): EnemyFallbackProfile {
  const key = archetype.id as keyof typeof ENEMY_FALLBACK_PROFILES;
  return ENEMY_FALLBACK_PROFILES[key] ?? {
    shape: 'capsule',
    color: archetype.faction === 'scavenger' ? '#9c5a34' : '#6f7f4c',
    label: archetype.name.slice(0, 6).toUpperCase(),
    width: 36,
    height: 44,
  };
}

function syntheticEntry(
  key: string,
  width: number,
  height: number,
  fallback: EnemyFallbackProfile,
  sockets: Record<string, Point> = {},
  pivot: Point = { x: width / 2, y: height },
): AssetEntry {
  return {
    key,
    category: 'characters',
    path: `fallback/${key}.png`,
    width,
    height,
    pixelDensity: 1,
    pivot,
    sockets,
    fallback: {
      shape: fallback.shape,
      color: fallback.color,
      label: fallback.label,
    },
    tags: ['fallback', 'enemy'],
    available: false,
  };
}

function entryOrFallback(
  catalog: AssetCatalog,
  key: string,
  width: number,
  height: number,
  fallback: EnemyFallbackProfile,
  sockets: Record<string, Point> = {},
  pivot?: Point,
): AssetEntry {
  return (
    catalog.assets[key] ??
    syntheticEntry(key, width, height, fallback, sockets, pivot)
  );
}

function syntheticBodySockets(width: number, height: number): Record<string, Point> {
  const pivot = { x: width / 2, y: height };
  return {
    back: { x: pivot.x * 0.42, y: height * 0.7 },
    weapon_anchor: { x: pivot.x + width * 0.18, y: height * 0.76 },
    eye: { x: pivot.x + width * 0.16, y: height * 0.32 },
    feet_origin: { x: pivot.x, y: height },
  };
}

function rigEntries(
  catalog: AssetCatalog,
  spec: EnemyRigSpec,
  profile: EnemyFallbackProfile,
): Record<string, AssetEntry> {
  const boss = spec.body.includes('boss_warden');
  const bodyWidth = boss ? 52 : 36;
  const bodyHeight = boss ? 64 : profile.height;
  const footWidth = boss ? 20 : 14;
  const footHeight = boss ? 14 : 10;
  const packWidth = boss ? 28 : 20;
  const packHeight = boss ? 34 : 24;
  const handSize = boss ? 14 : 10;

  const body = catalog.assets[spec.body] ?? syntheticEntry(
    spec.body,
    bodyWidth,
    bodyHeight,
    { ...profile, width: bodyWidth, height: bodyHeight },
    syntheticBodySockets(bodyWidth, bodyHeight),
  );
  const backpack = catalog.assets[spec.backpack] ?? syntheticEntry(
    spec.backpack,
    packWidth,
    packHeight,
    { ...profile, shape: 'rect', width: packWidth, height: packHeight },
    { back: { x: packWidth * 0.8, y: packHeight / 2 } },
    { x: packWidth * 0.8, y: packHeight / 2 },
  );
  const foot = entryOrFallback(
    catalog,
    spec.foot,
    footWidth,
    footHeight,
    { ...profile, width: footWidth, height: footHeight },
  );
  const hand = entryOrFallback(
    catalog,
    spec.hand,
    handSize,
    handSize,
    { ...profile, shape: 'circle', width: handSize, height: handSize },
    { grip: { x: handSize / 2, y: handSize / 2 } },
    { x: handSize / 2, y: handSize / 2 },
  );

  return {
    [spec.body]: body,
    [spec.backpack]: backpack,
    [spec.foot]: foot,
    [spec.hand]: hand,
  };
}

/** Catálogo seguro para o WeaponMount (exige `weapon_smg` como base). */
function weaponCatalogFor(
  catalog: AssetCatalog,
  entries: Record<string, AssetEntry>,
): AssetCatalog {
  const assets: Record<string, AssetEntry> = { ...catalog.assets, ...entries };

  if (!assets.weapon_smg) {
    const smg = syntheticEntry(
      'weapon_smg',
      36,
      14,
      { shape: 'capsule', color: '#6f7f4c', label: 'SMG', width: 36, height: 14 },
      {
        grip: { x: 10, y: 8 },
        muzzle: { x: 34, y: 8 },
        stock: { x: 2, y: 8 },
        foregrip: { x: 20, y: 8 },
      },
      { x: 12, y: 9 },
    );
    smg.fallback.shape = 'weapon';
    assets.weapon_smg = smg;
  }

  return { ...catalog, assets };
}

function socketRelative(entry: AssetEntry, socketName: string): Point {
  const socket = entry.sockets[socketName];
  if (!socket) {
    return { x: 0, y: 0 };
  }
  return { x: socket.x - entry.pivot.x, y: socket.y - entry.pivot.y };
}

function socketOffset(entry: AssetEntry, socketName: string, parentPoint: Point): Point {
  const socket = entry.sockets[socketName];
  if (!socket) {
    return { x: parentPoint.x, y: parentPoint.y };
  }
  return {
    x: parentPoint.x - socket.x + entry.pivot.x,
    y: parentPoint.y - socket.y + entry.pivot.y,
  };
}

/**
 * Container com pés na origem local (0, 0). O corpo físico é separado e
 * invisível; este visual acompanha posição, direção, mira e estado da FSM.
 */
export class EnemyVisual {
  readonly root: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly archetype: EnemyArchetype;
  private readonly rigBody: Phaser.GameObjects.Container;
  private readonly torsoGroup: Phaser.GameObjects.Container;
  private readonly backpackPivot: Phaser.GameObjects.Container;
  private readonly footBackPivot: Phaser.GameObjects.Container;
  private readonly footFrontPivot: Phaser.GameObjects.Container;
  private readonly weaponOrbitPivot: Phaser.GameObjects.Container | null;
  private readonly weaponMount: WeaponMount | null;
  private readonly weaponAnchorLocal: Point;
  private readonly backpackOffset: Point;
  private readonly stateMark: Phaser.GameObjects.Text;
  private readonly rigScale: number;
  private readonly initialWeaponDefId: string | null;
  private readonly partImages: Array<{ readonly key: string; readonly image: Phaser.GameObjects.Image }> = [];

  private mutantIdle: Phaser.GameObjects.Image | null = null;
  private mutantMove: Phaser.GameObjects.Image | null = null;
  private mutantHeight = 44;

  private facing: Facing = 1;
  private aimAngleDegrees = 0;
  private state: EnemyAiState = 'patrol';
  private walkPhase = 0;
  private dead = false;
  private destroyed = false;
  private selectedKey: string | null = null;
  private footBackImage: Phaser.GameObjects.Image | null = null;
  private hitFlashTimer: Phaser.Time.TimerEvent | null = null;
  private hitFlashActive = false;

  constructor(
    scene: Phaser.Scene,
    archetype: EnemyArchetype,
    catalog: AssetCatalog,
  ) {
    this.scene = scene;
    this.archetype = archetype;
    const spec = enemyVisualSpecFor(archetype.id);
    const profile = fallbackProfileFor(archetype);
    const palette = getEnemyPalette(archetype.faction);

    this.rigBody = scene.add.container(0, 0);
    this.rigScale = spec.kind === 'rig' ? spec.scale : 1;
    this.initialWeaponDefId = spec.kind === 'rig' ? spec.weapon : null;

    if (spec.kind === 'mutant') {
      this.buildMutant(scene, catalog, spec, profile);
      this.torsoGroup = scene.add.container(0, 0);
      this.backpackPivot = scene.add.container(0, 0);
      this.footBackPivot = scene.add.container(0, 0);
      this.footFrontPivot = scene.add.container(0, 0);
      this.weaponOrbitPivot = null;
      this.weaponMount = null;
      this.weaponAnchorLocal = { x: 0, y: 0 };
      this.backpackOffset = { x: 0, y: 0 };

      this.stateMark = scene.add
        .text(0, -this.mutantHeight - 6, '!', {
          fontFamily: 'monospace',
          fontSize: '12px',
          fontStyle: 'bold',
          color: STATE_COLORS.alert,
        })
        .setOrigin(0.5, 0.5)
        .setStroke('#080a09', 3)
        .setVisible(false);

      this.root = scene.add
        .container(0, 0, [this.rigBody, this.stateMark])
        .setDepth(8);

      this.setFacing(1);
      this.setAim(0);
      this.setState('patrol');
      void palette;
      return;
    }

    const entries = rigEntries(catalog, spec, profile);
    const body = entries[spec.body];
    const backpack = entries[spec.backpack];
    const foot = entries[spec.foot];
    const hand = entries[spec.hand];
    if (!body || !backpack || !foot || !hand) {
      throw new Error(`Peças do rig "${archetype.id}" indisponíveis.`);
    }

    this.footBackPivot = scene.add.container(-CHIBI_PROPORTIONS.footStanceX, 0);
    this.footFrontPivot = scene.add.container(CHIBI_PROPORTIONS.footStanceX, 0);
    const footBack = this.createPart(scene, foot);
    const footFront = this.createPart(scene, foot);
    footBack.setTint(FOOT_BACK_TINT);
    this.footBackImage = footBack;
    this.footBackPivot.add(footBack);
    this.footFrontPivot.add(footFront);
    this.trackPart(foot, footBack);
    this.trackPart(foot, footFront);

    this.torsoGroup = scene.add.container(
      0,
      CHIBI_PROPORTIONS.bodyBaseY,
    );

    const backPoint = socketRelative(body, 'back');
    this.backpackOffset = socketOffset(backpack, 'back', backPoint);
    this.backpackPivot = scene.add.container(
      this.backpackOffset.x,
      this.backpackOffset.y,
    );
    const backpackImage = this.createPart(scene, backpack);
    this.backpackPivot.add(backpackImage);
    this.trackPart(backpack, backpackImage);

    const bodyImage = this.createPart(scene, body);
    this.torsoGroup.add([this.backpackPivot, bodyImage]);
    this.trackPart(body, bodyImage);

    this.weaponAnchorLocal = socketRelative(body, 'weapon_anchor');
    const weaponCatalog = weaponCatalogFor(catalog, entries);
    this.weaponMount = new WeaponMount(scene, weaponCatalog, spec.weapon, {
      handKey: spec.hand,
    });
    this.weaponOrbitPivot = scene.add.container(
      this.weaponAnchorLocal.x,
      CHIBI_PROPORTIONS.bodyBaseY + this.weaponAnchorLocal.y,
    );
    this.weaponOrbitPivot.add(this.weaponMount.container);

    this.rigBody.add([
      this.footBackPivot,
      this.torsoGroup,
      this.footFrontPivot,
      this.weaponOrbitPivot,
    ]);

    const visualTop =
      (CHIBI_PROPORTIONS.bodyBaseY - body.height) * this.rigScale;
    this.stateMark = scene.add
      .text(0, visualTop + 8, '!', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: STATE_COLORS.alert,
      })
      .setOrigin(0.5, 0.5)
      .setStroke('#080a09', 3)
      .setVisible(false);

    this.root = scene.add
      .container(0, 0, [this.rigBody, this.stateMark])
      .setDepth(8);

    this.setFacing(1);
    this.setAim(0);
    this.setState('patrol');
    void palette;
  }

  private buildMutant(
    scene: Phaser.Scene,
    catalog: AssetCatalog,
    spec: EnemyMutantSpriteSpec,
    profile: EnemyFallbackProfile,
  ): void {
    const idleEntry = catalog.assets[spec.idle] ?? syntheticEntry(
      spec.idle,
      profile.width,
      profile.height,
      profile,
      {
        [spec.eyeSocket]: { x: profile.width * 0.78, y: profile.height * 0.4 },
        [spec.feetSocket]: { x: profile.width / 2, y: profile.height },
      },
      { x: profile.width / 2, y: profile.height },
    );
    const moveEntry = catalog.assets[spec.move] ?? syntheticEntry(
      spec.move,
      profile.width,
      profile.height,
      { ...profile, label: `${profile.label} M` },
      {
        [spec.eyeSocket]: { x: profile.width * 0.8, y: profile.height * 0.38 },
        [spec.feetSocket]: { x: profile.width / 2, y: profile.height },
      },
      { x: profile.width / 2, y: profile.height },
    );

    this.mutantHeight = Math.max(idleEntry.height, moveEntry.height);

    const idle = this.createMutantImage(scene, idleEntry, spec);
    const move = this.createMutantImage(scene, moveEntry, spec).setVisible(false);
    this.trackPart(idleEntry, idle);
    this.trackPart(moveEntry, move);
    this.mutantIdle = idle;
    this.mutantMove = move;
    this.rigBody.add([idle, move]);
  }

  private createMutantImage(
    scene: Phaser.Scene,
    entry: AssetEntry,
    spec: EnemyMutantSpriteSpec,
  ): Phaser.GameObjects.Image {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }
    const display = getCatalogDisplayScale(scene, entry);
    const fallbackScale = mutantCatalogDisplayScale(spec.pixelDensity);
    const scaleX = Number.isFinite(display.x) && display.x > 0 ? display.x : fallbackScale;
    const scaleY = Number.isFinite(display.y) && display.y > 0 ? display.y : fallbackScale;
    return scene.add
      .image(0, 0, entry.key)
      .setOrigin(spec.originX, spec.originY)
      .setScale(scaleX, scaleY);
  }

  private createPart(scene: Phaser.Scene, entry: AssetEntry): Phaser.GameObjects.Image {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }

    const display = getCatalogDisplayScale(scene, entry);
    return scene.add
      .image(0, 0, entry.key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setScale(display.x, display.y);
  }

  private trackPart(entry: AssetEntry, image: Phaser.GameObjects.Image): void {
    this.partImages.push({ key: entry.key, image });
  }

  /** Posição world da boca do cano, derivada do mount da arma. */
  getMuzzleWorldPoint(): Vec2 {
    if (this.weaponMount) {
      return this.weaponMount.getMuzzleWorldPoint();
    }
    return {
      x: this.root.x + this.facing * 16,
      y: this.root.y - this.mutantHeight * 0.5,
    };
  }

  /** Troca a arma exibida (upgrade de looting em inimigos humanos). */
  setWeapon(defId: string | null): void {
    this.weaponMount?.setWeapon(defId);
  }

  setSelectedAsset(key: string | null): void {
    this.selectedKey = key;
    if (!this.hitFlashActive) {
      this.restoreBaseTint();
    }
  }

  /** Restaura o tint normal (seleção de asset + bota traseira base). */
  private restoreBaseTint(): void {
    for (const part of this.partImages) {
      if (this.selectedKey !== null && part.key === this.selectedKey) {
        part.image.setTint(SELECTED_ASSET_TINT);
      } else if (part.image === this.footBackImage) {
        part.image.setTint(FOOT_BACK_TINT);
      } else {
        part.image.clearTint();
      }
    }
  }

  private cancelHitFlash(): void {
    if (this.hitFlashTimer) {
      this.hitFlashTimer.remove(false);
      this.hitFlashTimer = null;
    }
    this.hitFlashActive = false;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
    if (this.weaponMount === null) {
      this.mutantIdle?.setFlipX(facing === -1);
      this.mutantMove?.setFlipX(facing === -1);
      return;
    }
    this.rigBody.setScale(facing * this.rigScale, this.rigScale);
    this.applyWeaponPose();
  }

  setAim(angleDeg: number): void {
    this.aimAngleDegrees = angleDeg;
    if (this.weaponMount) {
      this.applyWeaponPose();
    }
  }

  /**
   * Alpha do Fog of War: fade-in/fade-out da silhueta inteira (inclui arma e
   * visor). Abaixo de 0.02 o root some para não custar render.
   */
  setFogAlpha(alpha: number): void {
    const clamped = Number.isFinite(alpha)
      ? Math.max(0, Math.min(1, alpha))
      : 0;
    this.root.setAlpha(clamped);
    this.root.setVisible(clamped > 0.02);
  }

  setState(state: EnemyAiState): void {
    this.state = state;

    if (state === 'alert' || state === 'investigate') {
      // Legado `alert` e tático `investigate` compartilham o marcador âmbar.
      this.stateMark
        .setText(state === 'investigate' ? '?' : '!')
        .setColor(STATE_COLORS.alert)
        .setVisible(true);
    } else if (
      state === 'combat' ||
      state === 'engage' ||
      state === 'reposition_flank' ||
      state === 'retreat_cover'
    ) {
      this.stateMark
        .setText('!')
        .setColor(STATE_COLORS.combat)
        .setVisible(true);
    } else if (state === 'heal') {
      this.stateMark
        .setText('+')
        .setColor(STATE_COLORS.heal)
        .setVisible(true);
    } else {
      this.stateMark.setVisible(false);
    }
  }

  /** Atualiza a passada; `speedRatio` 0..1 modula a amplitude. */
  update(deltaMs: number, speedRatio: number): void {
    if (this.dead) {
      return;
    }

    const ratio = Math.max(0, Math.min(1, speedRatio));

    if (this.weaponMount === null) {
      const moving = ratio > 0.05;
      this.mutantMove?.setVisible(moving);
      this.mutantIdle?.setVisible(!moving);
      return;
    }

    this.walkPhase = advanceRunPhase(
      this.walkPhase,
      ratio * 360,
      Math.max(0, deltaMs) / 1000,
    );
    const speedFactor = runSpeedFactor(ratio * 360);
    const running = ratio > 0.05;

    if (running) {
      const back = footOrbitPose(this.walkPhase, -CHIBI_PROPORTIONS.footStanceX, speedFactor);
      const front = footOrbitPose(
        this.walkPhase + Math.PI,
        CHIBI_PROPORTIONS.footStanceX,
        speedFactor,
      );
      this.footBackPivot.setPosition(back.x, back.y);
      this.footBackPivot.setRotation(degToRad(back.angleDegrees));
      this.footFrontPivot.setPosition(front.x, front.y);
      this.footFrontPivot.setRotation(degToRad(front.angleDegrees));

      const bob = bodyBobY(this.walkPhase, speedFactor);
      this.torsoGroup.setPosition(0, CHIBI_PROPORTIONS.bodyBaseY + bob);
      const sway = backpackSway(this.walkPhase, speedFactor);
      this.backpackPivot.setPosition(
        this.backpackOffset.x,
        this.backpackOffset.y + sway.y,
      );
      this.backpackPivot.setRotation(degToRad(sway.rotationDegrees));
    } else {
      this.footBackPivot.setPosition(-CHIBI_PROPORTIONS.footStanceX, 0);
      this.footFrontPivot.setPosition(CHIBI_PROPORTIONS.footStanceX, 0);
      this.footBackPivot.setRotation(0);
      this.footFrontPivot.setRotation(0);
      this.torsoGroup.setPosition(0, CHIBI_PROPORTIONS.bodyBaseY);
      this.backpackPivot.setPosition(
        this.backpackOffset.x,
        this.backpackOffset.y,
      );
      this.backpackPivot.setRotation(0);
    }

    this.applyWeaponPose();
    this.weaponMount.update(deltaMs);
  }

  private applyWeaponPose(): void {
    if (!this.weaponMount) {
      return;
    }
    const localAim = worldAimToLocal(this.aimAngleDegrees, this.facing);
    const pose = resolveArmPose(localAim);
    const torso = this.torsoGroup;
    const radians = torso.rotation;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const ax = torso.x +
      (this.weaponAnchorLocal.x * torso.scaleX) * cos -
      (this.weaponAnchorLocal.y * torso.scaleY) * sin;
    const ay = torso.y +
      (this.weaponAnchorLocal.x * torso.scaleX) * sin +
      (this.weaponAnchorLocal.y * torso.scaleY) * cos;

    const radius =
      this.weaponMount.getGripPose() === 'long'
        ? CHIBI_POSE.longWeaponOrbitRadius
        : CHIBI_POSE.pistolOrbitRadius;
    const orbit = weaponOrbitOffset(localAim, radius);

    this.weaponOrbitPivot?.setPosition(ax + orbit.x, ay + orbit.y);
    this.weaponMount.setRotation(degToRad(pose.rotationDegrees));
    this.weaponMount.setFlipped(pose.flipped);
  }

  /** Recuo visual no disparo (chamado pela IA). */
  triggerRecoil(strength = 1): void {
    this.weaponMount?.triggerRecoil(strength);
  }

  /**
   * Hit-flash branco brilhante: `setTintFill(0xffffff)` em todas as peças
   * (rig, mutante ou fallback geométrico) por ~75 ms, restaurando o tint base
   * (seleção do Asset Lab e bota traseira) em seguida.
   */
  flashHit(): void {
    if (this.dead || this.destroyed) {
      return;
    }

    this.cancelHitFlash();
    this.hitFlashActive = true;
    for (const part of this.partImages) {
      if (typeof part.image.setTintFill === 'function') {
        part.image.setTintFill(HIT_FLASH_TINT);
      } else if (typeof part.image.setTint === 'function') {
        part.image.setTint(HIT_FLASH_TINT);
      }
    }

    const time = this.scene?.time as
      | { delayedCall?: (ms: number, cb: () => void) => Phaser.Time.TimerEvent }
      | undefined;
    if (time && typeof time.delayedCall === 'function') {
      this.hitFlashTimer = time.delayedCall(HIT_FLASH_DURATION_MS, () => {
        this.hitFlashTimer = null;
        this.hitFlashActive = false;
        if (!this.dead && !this.destroyed) {
          this.restoreBaseTint();
        }
      });
    } else {
      // Cena fake/minimal sem relógio: restaura imediatamente sem travar tint.
      this.hitFlashActive = false;
      this.restoreBaseTint();
    }
  }

  setDead(): void {
    this.dead = true;
    this.state = 'dead';
    this.cancelHitFlash();
    this.restoreBaseTint();
    this.scene.tweens.killTweensOf(this.root);
    this.root.setAlpha(0.55);
    this.root.setRotation(this.facing * 1.35);
    this.stateMark.setVisible(false);
  }

  reset(): void {
    this.dead = false;
    this.state = 'patrol';
    this.walkPhase = 0;
    this.cancelHitFlash();
    this.restoreBaseTint();
    this.scene.tweens.killTweensOf(this.root);
    this.root.setAlpha(1);
    this.root.setRotation(0);
    this.footBackPivot.setRotation(0);
    this.footFrontPivot.setRotation(0);
    this.torsoGroup.setScale(1, 1);
    this.backpackPivot.setRotation(0);
    this.weaponMount?.setRotation(0);
    this.weaponMount?.setFlipped(false);
    this.weaponMount?.setWeapon(this.initialWeaponDefId);
    this.mutantIdle?.setVisible(true);
    this.mutantMove?.setVisible(false);
    this.stateMark.setVisible(false);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.cancelHitFlash();
    this.scene.tweens.killTweensOf(this.root);
    this.root.destroy(true);
  }

  /** Exposto para debug/QA sem tornar o estado mutável publicamente. */
  getState(): EnemyAiState {
    return this.state;
  }
}

void ENEMY_RIG_KEYS;
