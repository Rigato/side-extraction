import Phaser from 'phaser';
import type { EquipSlot } from '../../shared/items';
import type { AssetCatalog, AssetEntry, Point } from '../../shared/assets';
import { clamp } from '../../shared/math';
import type { Facing } from '../../shared/state';
import { getCatalogDisplayScale } from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { getWeightProfile } from '../systems/WeightSystem';
import {
  CHIBI_POSE,
  CHIBI_PROPORTIONS,
  advanceRunPhase,
  aimBodyTiltDegrees,
  airStretch,
  backpackSway,
  bodyBobY,
  chibiLeanDegrees,
  footOrbitPose,
  idleBreath,
  landSquash,
  resolveArmPose,
  runSpeedFactor,
  weaponOrbitOffset,
  worldAimToLocal,
} from './rig/rigMath';
import type { IRigPreview, RigPreviewFaction } from './rig/rigTypes';
import { WeaponMount } from './weapons/WeaponMount';

export type RigFaction = RigPreviewFaction;
type BaseRigFaction = 'operator' | 'scavenger' | 'corporate';

const RIG_KEYS_BY_FACTION: Readonly<Record<BaseRigFaction, {
  readonly body: string;
  readonly backpack: string;
  readonly foot: string;
  readonly hand: string;
}>> = {
  operator: {
    body: 'char_operator_body',
    backpack: 'char_operator_backpack',
    foot: 'char_operator_foot',
    hand: 'char_operator_hand',
  },
  scavenger: {
    body: 'char_scavenger_body',
    backpack: 'char_scavenger_backpack_scrap',
    foot: 'char_scavenger_foot',
    hand: 'char_scavenger_hand',
  },
  corporate: {
    body: 'char_corporate_body',
    backpack: 'char_corporate_backpack_radio',
    foot: 'char_corporate_foot',
    hand: 'char_corporate_hand',
  },
};

const WEAPON_KEY = 'weapon_smg';

/** VFX de dano no operador: tint vermelho por ~120 ms (abaixo dos i-frames). */
export const DAMAGE_FLASH_DURATION_MS = 120;
const DAMAGE_FLASH_TINT = 0xff5555;
const FOOT_BACK_TINT = 0xc4ccc4;
const SELECTED_ASSET_TINT = 0xfff0a0;

const MARKER_PIVOT_COLOR = 0xf2c14e;
const MARKER_SOCKET_COLOR = 0x4fd1c5;
const MARKER_BG = 'rgba(8, 10, 9, 0.78)';
const MARKER_LEFT_LABEL_X = -59;
const MARKER_RIGHT_LABEL_X = 98;
const MARKER_LABEL_SPACING = 7;

interface RigPart {
  readonly key: string;
  readonly entry: AssetEntry;
  readonly image: Phaser.GameObjects.Image;
  readonly suffix: string;
  /** Fator textura→lógico (frame.width / entry.width). */
  readonly textureScaleX: number;
  readonly textureScaleY: number;
}

interface PivotMarker {
  readonly part: RigPart;
  readonly label: Phaser.GameObjects.Text;
}

interface SocketMarker extends PivotMarker {
  readonly socketName: string;
  readonly localX: number;
  readonly localY: number;
  readonly column: 'left' | 'right';
}

export interface RigLocomotionState {
  vx: number;
  vy: number;
  grounded: boolean;
  crouching: boolean;
}

const IDLE_LOCOMOTION: RigLocomotionState = {
  vx: 0,
  vy: 0,
  grounded: true,
  crouching: false,
};

function entryFor(catalog: AssetCatalog, key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`Asset "${key}" ausente no catálogo do rig.`);
  }
  return entry;
}

function socketRelative(entry: AssetEntry, socketName: string): Point {
  const socket = entry.sockets[socketName];
  if (!socket) {
    throw new Error(`Socket "${socketName}" ausente em "${entry.key}".`);
  }
  return { x: socket.x - entry.pivot.x, y: socket.y - entry.pivot.y };
}

/**
 * Offset de encaixe: posiciona a imagem filha para que o socket dela coincida
 * com um ponto do pai, mantendo o pivot do filho como centro de rotação.
 */
function socketOffset(entry: AssetEntry, socketName: string, parentPoint: Point): Point {
  const socket = entry.sockets[socketName];
  if (!socket) {
    throw new Error(`Socket "${socketName}" ausente em "${entry.key}".`);
  }
  return {
    x: parentPoint.x - socket.x + entry.pivot.x,
    y: parentPoint.y - socket.y + entry.pivot.y,
  };
}

function lerp(current: number, target: number, factor: number): number {
  return current + (target - current) * clamp(factor, 0, 1);
}

/**
 * Rig Chibi 1.6H do operador (4 peças + arma).
 *
 * Hierarquia:
 * `root -> rigBody (facing) -> footBack | torsoGroup(backpack, body) |
 * footFront | weaponOrbitPivot -> WeaponMount`.
 *
 * Sem cotovelo, sem joelho e sem costura de pescoço: o `body` é a cabeça+tronco
 * unificados, as botas orbitam em elipse e a arma gira 360° em torno do
 * `weapon_anchor`, com luvas flutuantes e recuo visual.
 */
export class PlayerRig implements IRigPreview {
  readonly root: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly rigBody: Phaser.GameObjects.Container;
  private readonly torsoGroup: Phaser.GameObjects.Container;
  private readonly backpackPivot: Phaser.GameObjects.Container;
  private readonly footBackPivot: Phaser.GameObjects.Container;
  private readonly footFrontPivot: Phaser.GameObjects.Container;
  private readonly weaponOrbitPivot: Phaser.GameObjects.Container;
  private readonly weaponMount: WeaponMount;
  private readonly weaponAnchorLocal: Point;
  private readonly backpackOffset: Point;
  private readonly parts: RigPart[] = [];
  private readonly markerLayer: Phaser.GameObjects.Container;
  private readonly markerGraphics: Phaser.GameObjects.Graphics;
  private readonly pivotMarkers: PivotMarker[] = [];
  private readonly socketMarkers: SocketMarker[] = [];

  private aimAngleDegrees = 0;
  private facing: Facing = 1;
  private weightRatio = 0.5;
  private weightTiltDegrees = 0;
  private locomotion: RigLocomotionState = { ...IDLE_LOCOMOTION };
  private runPhase = 0;
  private wasGrounded = true;
  private landAt: number | null = null;
  private crouchBlend = 0;
  private torsoScaleX = 1;
  private torsoScaleY = 1;
  private markersVisible = false;
  private selectedKey: string | null = null;
  private footBackImage: Phaser.GameObjects.Image | null = null;
  private damageFlashTimer: Phaser.Time.TimerEvent | null = null;
  private damageFlashActive = false;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    catalog: AssetCatalog,
    faction: RigFaction = 'operator',
  ) {
    this.scene = scene;
    const baseFaction: BaseRigFaction =
      faction === 'scavenger' || faction === 'corporate' ? faction : 'operator';
    const keys = RIG_KEYS_BY_FACTION[baseFaction];

    const body = entryFor(catalog, keys.body);
    const backpack = entryFor(catalog, keys.backpack);
    const foot = entryFor(catalog, keys.foot);

    this.root = scene.add.container(0, 0);
    this.rigBody = scene.add.container(0, 0);
    this.root.add(this.rigBody);

    this.footBackPivot = scene.add.container(-CHIBI_PROPORTIONS.footStanceX, 0);
    this.footFrontPivot = scene.add.container(CHIBI_PROPORTIONS.footStanceX, 0);
    const footBackImage = this.createPart(scene, foot, ' B');
    const footFrontImage = this.createPart(scene, foot, ' F');
    footBackImage.setTint(FOOT_BACK_TINT);
    this.footBackImage = footBackImage;
    this.footBackPivot.add(footBackImage);
    this.footFrontPivot.add(footFrontImage);

    this.torsoGroup = scene.add.container(0, CHIBI_PROPORTIONS.bodyBaseY);

    const backPoint = socketRelative(body, 'back');
    this.backpackOffset = socketOffset(backpack, 'back', backPoint);
    this.backpackPivot = scene.add.container(
      this.backpackOffset.x,
      this.backpackOffset.y,
    );
    const backpackImage = this.createPart(scene, backpack, '');
    this.backpackPivot.add(backpackImage);

    const bodyImage = this.createPart(scene, body, '');
    this.torsoGroup.add([this.backpackPivot, bodyImage]);

    this.weaponAnchorLocal = socketRelative(body, 'weapon_anchor');

    this.weaponMount = new WeaponMount(scene, catalog, WEAPON_KEY, {
      handKey: keys.hand,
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

    const weaponPart = this.weaponMount.getCatalogPart();
    const weaponTextureScale = this.textureScaleFor(scene, weaponPart.entry);
    this.parts.push({
      key: weaponPart.entry.key,
      entry: weaponPart.entry,
      image: weaponPart.image,
      suffix: '',
      textureScaleX: weaponTextureScale.x,
      textureScaleY: weaponTextureScale.y,
    });

    this.markerLayer = scene.add.container(0, 0);
    this.markerGraphics = scene.add.graphics();
    this.markerLayer.add(this.markerGraphics);
    this.root.add(this.markerLayer);
    this.buildMarkers();
    this.markerLayer.setVisible(false);

    this.setWeightRatio(this.weightRatio);
    this.setAim(this.aimAngleDegrees, this.facing);
  }

  setAim(angle: number, facing: Facing): void {
    this.aimAngleDegrees = angle;
    this.facing = facing;
    this.rigBody.setScale(facing, 1);
    this.applyWeaponPose();
  }

  setWeightRatio(ratio: number): void {
    this.weightRatio = clamp(Number.isFinite(ratio) ? ratio : 0, 0, 1.2);
    this.weightTiltDegrees = getWeightProfile(this.weightRatio).tiltDegrees;
  }

  setMarkersVisible(visible: boolean): void {
    this.markersVisible = visible;
    this.markerLayer.setVisible(visible);
    if (visible) {
      this.updateMarkers();
    }
  }

  setSelectedAsset(key: string | null): void {
    this.selectedKey = key;
    if (!this.damageFlashActive) {
      this.restoreBaseTint();
    }
  }

  /** Restaura o tint normal (seleção do Asset Lab + bota traseira base). */
  private restoreBaseTint(): void {
    for (const part of this.parts) {
      if (this.selectedKey !== null && part.key === this.selectedKey) {
        part.image.setTint(SELECTED_ASSET_TINT);
      } else if (part.image === this.footBackImage) {
        part.image.setTint(FOOT_BACK_TINT);
      } else {
        part.image.clearTint();
      }
    }
  }

  /**
   * Flash vermelho de dano no rig inteiro (`setTint(0xff5555)`) por
   * `durationMs` (default 120 ms). Restaura o tint base depois; chamadas
   * repetidas reiniciam o timer. Seguro após `destroy()`.
   */
  flashDamage(durationMs: number = DAMAGE_FLASH_DURATION_MS): void {
    if (this.destroyed) {
      return;
    }
    this.cancelDamageFlash();
    this.damageFlashActive = true;
    for (const part of this.parts) {
      if (typeof part.image.setTint === 'function') {
        part.image.setTint(DAMAGE_FLASH_TINT);
      }
    }
    const duration =
      Number.isFinite(durationMs) && durationMs > 0
        ? durationMs
        : DAMAGE_FLASH_DURATION_MS;
    const time = this.scene?.time as
      | { delayedCall?: (ms: number, cb: () => void) => Phaser.Time.TimerEvent }
      | undefined;
    if (time && typeof time.delayedCall === 'function') {
      this.damageFlashTimer = time.delayedCall(duration, () => {
        this.damageFlashTimer = null;
        this.damageFlashActive = false;
        if (!this.destroyed) {
          this.restoreBaseTint();
        }
      });
    } else {
      this.damageFlashActive = false;
      this.restoreBaseTint();
    }
  }

  /** Cancela o flash de dano e restaura o tint base (morte/revive/reset). */
  clearDamageFlash(): void {
    this.cancelDamageFlash();
    if (!this.destroyed) {
      this.restoreBaseTint();
    }
  }

  private cancelDamageFlash(): void {
    if (this.damageFlashTimer) {
      this.damageFlashTimer.remove(false);
      this.damageFlashTimer = null;
    }
    this.damageFlashActive = false;
  }

  setLocomotion(state: RigLocomotionState): void {
    this.locomotion = { ...state };
  }

  /** Posição world do anchor da arma (usada pela mira e pelo retículo). */
  getShoulderWorldPoint(): Point {
    const matrix = this.weaponOrbitPivot.getWorldTransformMatrix();
    const point = matrix.transformPoint(0, 0);
    return { x: point.x, y: point.y };
  }

  /** Posição world da luva traseira (origem visual da corda). */
  getHandWorldPoint(): Point {
    return this.weaponMount.getHandWorldPoint();
  }

  /** Posição world do muzzle da arma equipada (origem dos projéteis). */
  getMuzzleWorldPoint(): Point {
    return this.weaponMount.getMuzzleWorldPoint();
  }

  /** Troca o visual da arma; `null` esconde quando não há arma equipada. */
  setWeaponVisual(defId: string | null): void {
    this.weaponMount.setWeapon(defId);
  }

  /** Define os mods visuais equipados na arma ativa. */
  setWeaponMods(mods: Partial<Record<EquipSlot, string>>): void {
    this.weaponMount.setMods(mods);
  }

  /** Flash + recuo curto no disparo. */
  flashMuzzle(): void {
    this.weaponMount.flash();
    this.weaponMount.triggerRecoil(1);
  }

  update(time: number, delta: number): void {
    const deltaSeconds = Math.min(delta, 50) / 1000;
    const locomotion = this.locomotion;
    const speed = Math.abs(locomotion.vx);
    const grounded = locomotion.grounded;
    const crouching = locomotion.crouching;

    if (grounded && speed > 4) {
      this.runPhase = advanceRunPhase(this.runPhase, locomotion.vx, deltaSeconds);
    }

    if (!this.wasGrounded && grounded) {
      this.landAt = time;
    }
    if (this.wasGrounded && !grounded) {
      this.landAt = null;
    }
    this.wasGrounded = grounded;

    const speedFactor = runSpeedFactor(speed);
    const running = grounded && speed > 8;
    const breath =
      grounded && speed < 8 && !crouching ? idleBreath(time) : { bobY: 0, scaleX: 1, scaleY: 1 };

    this.crouchBlend = lerp(
      this.crouchBlend,
      crouching ? 1 : 0,
      1 - Math.exp(-deltaSeconds * 14),
    );

    const stance = lerp(
      CHIBI_PROPORTIONS.footStanceX,
      CHIBI_PROPORTIONS.crouchFootStanceX,
      this.crouchBlend,
    );
    this.updateFeet(stance, running, speedFactor, grounded, locomotion.vy);

    const bob = running ? bodyBobY(this.runPhase, speedFactor) : breath.bobY;
    const crouchOffset = CHIBI_POSE.crouchBodyOffsetY * this.crouchBlend;
    const lean =
      chibiLeanDegrees(
        locomotion.vx,
        this.facing,
        this.weightTiltDegrees,
        aimBodyTiltDegrees(worldAimToLocal(this.aimAngleDegrees, this.facing)),
      ) +
      CHIBI_POSE.crouchLeanDegrees * this.crouchBlend;

    const squash = this.resolveSquash(grounded, locomotion.vy, time);
    const targetScaleX =
      lerp(1, CHIBI_POSE.crouchScaleX, this.crouchBlend) * squash.scaleX;
    const targetScaleY =
      lerp(1, CHIBI_POSE.crouchScaleY, this.crouchBlend) * squash.scaleY;

    const scaleBlend = 1 - Math.exp(-deltaSeconds * CHIBI_POSE.recoilDecayRate);
    this.torsoScaleX = lerp(this.torsoScaleX, targetScaleX, scaleBlend);
    this.torsoScaleY = lerp(this.torsoScaleY, targetScaleY, scaleBlend);

    this.torsoGroup.setPosition(0, CHIBI_PROPORTIONS.bodyBaseY + bob + crouchOffset);
    this.torsoGroup.setRotation((lean * Math.PI) / 180);
    this.torsoGroup.setScale(
      this.torsoScaleX * (running ? 1 : breath.scaleX),
      this.torsoScaleY * (running ? 1 : breath.scaleY),
    );

    const sway = running ? backpackSway(this.runPhase, speedFactor) : { y: 0, rotationDegrees: 0 };
    this.backpackPivot.setPosition(
      this.backpackOffset.x,
      this.backpackOffset.y + sway.y,
    );
    this.backpackPivot.setRotation((sway.rotationDegrees * Math.PI) / 180);

    this.applyWeaponPose();
    this.weaponMount.update(delta);

    if (this.markersVisible) {
      this.updateMarkers();
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.cancelDamageFlash();
    this.root.destroy(true);
  }

  private resolveSquash(
    grounded: boolean,
    velocityY: number,
    time: number,
  ): { scaleX: number; scaleY: number } {
    if (!grounded) {
      return airStretch(velocityY);
    }

    if (this.landAt !== null) {
      const elapsed = time - this.landAt;
      if (elapsed <= CHIBI_POSE.landRecoverMs) {
        return landSquash(elapsed);
      }
    }

    return { scaleX: 1, scaleY: 1 };
  }

  private updateFeet(
    stance: number,
    running: boolean,
    speedFactor: number,
    grounded: boolean,
    velocityY: number,
  ): void {
    if (running) {
      const back = footOrbitPose(this.runPhase, -stance, speedFactor);
      const front = footOrbitPose(this.runPhase + Math.PI, stance, speedFactor);
      this.footBackPivot.setPosition(back.x, back.y);
      this.footBackPivot.setRotation((back.angleDegrees * Math.PI) / 180);
      this.footFrontPivot.setPosition(front.x, front.y);
      this.footFrontPivot.setRotation((front.angleDegrees * Math.PI) / 180);
      return;
    }

    if (!grounded) {
      const jump = velocityY < 0;
      this.footBackPivot.setPosition(-stance, -2);
      this.footBackPivot.setRotation(((jump ? 15 : -12) * Math.PI) / 180);
      this.footFrontPivot.setPosition(stance, -2);
      this.footFrontPivot.setRotation((-12 * Math.PI) / 180);
      return;
    }

    this.footBackPivot.setPosition(-stance, 0);
    this.footBackPivot.setRotation(0);
    this.footFrontPivot.setPosition(stance, 0);
    this.footFrontPivot.setRotation(0);
  }

  /**
   * Posiciona a órbita da arma no `weapon_anchor` transformado pelo tronco
   * (bob/lean/squash) e gira o conjunto para a mira local.
   */
  private applyWeaponPose(): void {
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

    this.weaponOrbitPivot.setPosition(ax + orbit.x, ay + orbit.y);
    this.weaponMount.setRotation((pose.rotationDegrees * Math.PI) / 180);
    this.weaponMount.setFlipped(pose.flipped);
  }

  private textureScaleFor(
    scene: Phaser.Scene,
    entry: AssetEntry,
  ): { x: number; y: number } {
    const display = getCatalogDisplayScale(scene, entry);
    return { x: 1 / display.x, y: 1 / display.y };
  }

  private createPart(
    scene: Phaser.Scene,
    entry: AssetEntry,
    suffix: string,
  ): Phaser.GameObjects.Image {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }

    const display = getCatalogDisplayScale(scene, entry);
    const image = scene.add
      .image(0, 0, entry.key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setScale(display.x, display.y);

    this.parts.push({
      key: entry.key,
      entry,
      image,
      suffix,
      textureScaleX: 1 / display.x,
      textureScaleY: 1 / display.y,
    });

    return image;
  }

  private buildMarkers(): void {
    const rightColumnKeys = new Set<string>([WEAPON_KEY]);

    for (const part of this.parts) {
      const pivotLabel = this.createMarkerLabel('P', '#f2c14e');
      this.pivotMarkers.push({ part, label: pivotLabel });

      for (const [socketName, socket] of Object.entries(part.entry.sockets)) {
        const column = rightColumnKeys.has(part.key) ? 'right' : 'left';
        const label = this.createMarkerLabel(`${socketName}${part.suffix}`, '#4fd1c5');
        label.setOrigin(column === 'left' ? 1 : 0, 0.5);
        this.socketMarkers.push({
          part,
          socketName,
          localX: socket.x - part.entry.pivot.x,
          localY: socket.y - part.entry.pivot.y,
          column,
          label,
        });
      }
    }
  }

  private createMarkerLabel(text: string, color: string): Phaser.GameObjects.Text {
    const label = this.scene.add
      .text(0, 0, text, {
        fontFamily: 'monospace',
        fontSize: '7px',
        color,
      })
      .setOrigin(0, 0.5);
    label.setBackgroundColor(MARKER_BG);
    label.setPadding(1, 0, 2, 0);
    this.markerLayer.add(label);
    return label;
  }

  private updateMarkers(): void {
    const graphics = this.markerGraphics;
    graphics.clear();

    if (this.parts.length === 0) {
      return;
    }

    const rootInverse = this.root.getWorldTransformMatrix();

    for (const part of this.parts) {
      const matrix = part.image.getWorldTransformMatrix();
      const pivotWorld = matrix.transformPoint(0, 0);
      const pivot = rootInverse.applyInverse(pivotWorld.x, pivotWorld.y);
      const tx = part.textureScaleX;
      const ty = part.textureScaleY;

      const corners: Point[] = [
        matrix.transformPoint(-part.entry.pivot.x * tx, -part.entry.pivot.y * ty),
        matrix.transformPoint(
          (part.entry.width - part.entry.pivot.x) * tx,
          -part.entry.pivot.y * ty,
        ),
        matrix.transformPoint(
          (part.entry.width - part.entry.pivot.x) * tx,
          (part.entry.height - part.entry.pivot.y) * ty,
        ),
        matrix.transformPoint(
          -part.entry.pivot.x * tx,
          (part.entry.height - part.entry.pivot.y) * ty,
        ),
      ].map((corner) => {
        const local = rootInverse.applyInverse(corner.x, corner.y);
        return { x: local.x, y: local.y };
      });

      graphics.lineStyle(1, MARKER_SOCKET_COLOR, 0.24);
      graphics.strokePoints(corners, true);

      for (const socket of Object.values(part.entry.sockets)) {
        const socketWorld = matrix.transformPoint(
          (socket.x - part.entry.pivot.x) * tx,
          (socket.y - part.entry.pivot.y) * ty,
        );
        const socketLocal = rootInverse.applyInverse(socketWorld.x, socketWorld.y);

        graphics.fillStyle(MARKER_SOCKET_COLOR, 1);
        graphics.fillRect(socketLocal.x - 2.5, socketLocal.y - 2.5, 5, 5);
        graphics.lineStyle(1, 0x080a09, 0.9);
        graphics.strokeRect(socketLocal.x - 2.5, socketLocal.y - 2.5, 5, 5);
      }

      graphics.fillStyle(MARKER_PIVOT_COLOR, 1);
      graphics.fillCircle(pivot.x, pivot.y, 4);
      graphics.lineStyle(1, 0x080a09, 0.9);
      graphics.strokeCircle(pivot.x, pivot.y, 4);
    }

    for (const marker of this.pivotMarkers) {
      const matrix = marker.part.image.getWorldTransformMatrix();
      const pivotWorld = matrix.transformPoint(0, 0);
      const pivot = rootInverse.applyInverse(pivotWorld.x, pivotWorld.y);
      marker.label.setPosition(pivot.x + 7, pivot.y - 7);
    }

    const socketPositions: Array<{ marker: SocketMarker; x: number; y: number }> = [];

    for (const marker of this.socketMarkers) {
      const matrix = marker.part.image.getWorldTransformMatrix();
      const socketWorld = matrix.transformPoint(
        marker.localX * marker.part.textureScaleX,
        marker.localY * marker.part.textureScaleY,
      );
      const socketLocal = rootInverse.applyInverse(socketWorld.x, socketWorld.y);
      socketPositions.push({
        marker,
        x: socketLocal.x,
        y: socketLocal.y,
      });
    }

    for (const column of ['left', 'right'] as const) {
      const labelX = column === 'left' ? MARKER_LEFT_LABEL_X : MARKER_RIGHT_LABEL_X;
      const isLeft = column === 'left';
      const entries = socketPositions
        .filter((entry) => entry.marker.column === column)
        .sort((first, second) => first.y - second.y);

      let lastLabelY = Number.NEGATIVE_INFINITY;
      for (const entry of entries) {
        const labelY = Math.max(entry.y, lastLabelY + MARKER_LABEL_SPACING);
        lastLabelY = labelY;

        entry.marker.label.setPosition(labelX, labelY);
        graphics.lineStyle(1, MARKER_SOCKET_COLOR, 0.22);
        graphics.lineBetween(
          entry.x,
          entry.y,
          labelX + (isLeft ? 4 : -4),
          labelY,
        );
      }
    }
  }
}
