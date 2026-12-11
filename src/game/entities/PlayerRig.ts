import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../shared/assets';
import { degToRad, radToDeg, clamp, normalizeAngle } from '../../shared/math';
import type { Facing } from '../../shared/state';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { getWeightProfile } from '../systems/WeightSystem';
import {
  RIG_POSE,
  RIG_PROPORTIONS,
  headAimInfluence,
  isAimFlipped,
  solveElbowDown,
  torsoLeanDegrees,
  weaponHandTarget,
  worldAimToLocal,
} from './rig/rigMath';
import type { IRigPreview } from './rig/rigTypes';
import { WeaponMount } from './weapons/WeaponMount';

const RIG_KEYS = {
  head: 'char_operator_head',
  torso: 'char_operator_torso',
  backpack: 'char_operator_backpack',
  armUpper: 'char_operator_arm_upper',
  armLower: 'char_operator_arm_lower',
  legUpper: 'char_operator_leg_upper',
  legLower: 'char_operator_leg_lower',
  weapon: 'weapon_smg',
} as const;

const HIP_Y = RIG_PROPORTIONS.hipY;
const LEG_STANCE_X = RIG_PROPORTIONS.legStanceX;
const CROUCH_SCALE = RIG_POSE.crouchScale;
const CROUCH_TORSO_LEAN = RIG_POSE.crouchTorsoLeanDegrees;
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
}

interface LegRig {
  readonly root: Phaser.GameObjects.Container;
  readonly kneePivot: Phaser.GameObjects.Container;
  readonly phaseOffset: number;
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

interface LegPose {
  readonly backUpper: number;
  readonly backLower: number;
  readonly frontUpper: number;
  readonly frontLower: number;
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

const ZERO: Point = { x: 0, y: 0 };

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

function toRadians(degrees: number): number {
  return degToRad(degrees);
}

/**
 * Rig modular real (7 partes do catálogo + arma).
 *
 * O `root` fica nos pés; o container interno `rigBody` aplica facing e squash
 * de agachamento sem interferir no escala/posição externa usada pelo lab.
 * Os encaixes vêm exclusivamente de `pivot`/`sockets` do catálogo.
 */
export class PlayerRig implements IRigPreview {
  readonly root: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly rigBody: Phaser.GameObjects.Container;
  private readonly torsoPivot: Phaser.GameObjects.Container;
  private readonly headImage: Phaser.GameObjects.Image;
  private readonly armPivot: Phaser.GameObjects.Container;
  private readonly armUpperPivot: Phaser.GameObjects.Container;
  private readonly armUpperImage: Phaser.GameObjects.Image;
  private readonly elbowPivot: Phaser.GameObjects.Container;
  private readonly handPivot: Phaser.GameObjects.Container;
  private readonly weaponMount: WeaponMount;
  private readonly shoulderLocal: Point;
  private readonly stockSupportLocal: Point;
  private readonly armUpperLength: number;
  private readonly armLowerLength: number;
  private readonly legs: LegRig[];
  private readonly parts: RigPart[];
  private readonly markerLayer: Phaser.GameObjects.Container;
  private readonly markerGraphics: Phaser.GameObjects.Graphics;
  private readonly pivotMarkers: PivotMarker[];
  private readonly socketMarkers: SocketMarker[];

  private aimAngleDegrees = 0;
  private facing: Facing = 1;
  private weightRatio = 0.5;
  private weightTiltDegrees = 0;
  private locomotion: RigLocomotionState = { ...IDLE_LOCOMOTION };
  private runPhase = 0;
  private armBehind = false;
  private markersVisible = false;
  private selectedKey: string | null = null;

  constructor(scene: Phaser.Scene, catalog: AssetCatalog) {
    this.scene = scene;
    this.parts = [];
    this.pivotMarkers = [];
    this.socketMarkers = [];
    this.legs = [];

    const entries = {
      head: entryFor(catalog, RIG_KEYS.head),
      torso: entryFor(catalog, RIG_KEYS.torso),
      backpack: entryFor(catalog, RIG_KEYS.backpack),
      armUpper: entryFor(catalog, RIG_KEYS.armUpper),
      armLower: entryFor(catalog, RIG_KEYS.armLower),
      legUpper: entryFor(catalog, RIG_KEYS.legUpper),
      legLower: entryFor(catalog, RIG_KEYS.legLower),
    };

    this.root = scene.add.container(0, 0);
    this.rigBody = scene.add.container(0, 0);
    this.root.add(this.rigBody);

    // Pernas são irmãs do tronco: não inclinam com ele. A de trás fica atrás
    // do tronco; a da frente, à frente.
    const legBack = this.createLeg(entries.legUpper, entries.legLower, -LEG_STANCE_X, Math.PI);
    const legFront = this.createLeg(entries.legUpper, entries.legLower, LEG_STANCE_X, 0);

    this.torsoPivot = scene.add.container(0, HIP_Y);

    const backpack = this.createPart(entries.backpack, ' B');
    backpack.setPosition(
      socketOffset(entries.backpack, 'back', socketRelative(entries.torso, 'back')).x,
      socketOffset(entries.backpack, 'back', socketRelative(entries.torso, 'back')).y,
    );

    const torso = this.createPart(entries.torso, '');
    torso.setPosition(
      socketOffset(entries.torso, 'hip', ZERO).x,
      socketOffset(entries.torso, 'hip', ZERO).y,
    );

    this.headImage = this.createPart(entries.head, '');
    this.headImage.setPosition(
      socketOffset(entries.head, 'neck', socketRelative(entries.torso, 'neck')).x,
      socketOffset(entries.head, 'neck', socketRelative(entries.torso, 'neck')).y,
    );

    this.shoulderLocal = socketRelative(entries.torso, 'shoulder');
    this.stockSupportLocal = socketRelative(entries.torso, 'stock');
    const armUpperBone = socketRelative(entries.armUpper, 'elbow');
    const armLowerBone = socketRelative(entries.armLower, 'hand');
    this.armUpperLength = Math.hypot(armUpperBone.x, armUpperBone.y);
    this.armLowerLength = Math.hypot(armLowerBone.x, armLowerBone.y);

    this.armPivot = scene.add.container(this.shoulderLocal.x, this.shoulderLocal.y);
    this.armUpperPivot = scene.add.container(0, 0);
    this.armUpperImage = this.createPart(entries.armUpper, '');
    this.armUpperImage.setPosition(
      socketOffset(entries.armUpper, 'shoulder', ZERO).x,
      socketOffset(entries.armUpper, 'shoulder', ZERO).y,
    );

    this.elbowPivot = scene.add.container(
      socketRelative(entries.armUpper, 'elbow').x,
      socketRelative(entries.armUpper, 'elbow').y,
    );
    const armLower = this.createPart(entries.armLower, '');
    armLower.setPosition(
      socketOffset(entries.armLower, 'elbow', ZERO).x,
      socketOffset(entries.armLower, 'elbow', ZERO).y,
    );

    this.handPivot = scene.add.container(
      socketRelative(entries.armLower, 'hand').x,
      socketRelative(entries.armLower, 'hand').y,
    );

    // O encaixe da arma é encapsulado no WeaponMount: a SMG vem do catálogo e
    // pistola/shotgun usam placeholder procedural. A empunhadura fica na mão.
    this.weaponMount = new WeaponMount(scene, catalog, RIG_KEYS.weapon);
    this.handPivot.add(this.weaponMount.container);
    const weaponPart = this.weaponMount.getCatalogPart();
    this.parts.push({
      key: weaponPart.entry.key,
      entry: weaponPart.entry,
      image: weaponPart.image,
      suffix: '',
    });

    // O cotovelo é filho do pivô do braço superior: girar o braço carrega o
    // antebraço e a mão. A IK então só resolve ombro e flexão do cotovelo.
    this.elbowPivot.add([armLower, this.handPivot]);
    this.armUpperPivot.add([this.armUpperImage, this.elbowPivot]);
    this.armPivot.add(this.armUpperPivot);
    // Ordem de render da junta: a cabeça fica ATRÁS do tronco (lote v4 QA).
    // A base do capacete (5,5 px abaixo do pescoço) some atrás do ombro em vez
    // de desenhar a costura escura por cima do peito.
    this.torsoPivot.add([backpack, this.headImage, torso, this.armPivot]);

    this.rigBody.add([legBack.root, this.torsoPivot, legFront.root]);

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
    this.rigBody.setScale(facing, this.rigBody.scaleY);
    this.applyArmPose();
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
    for (const part of this.parts) {
      if (key !== null && part.key === key) {
        part.image.setTint(0xfff0a0);
      } else {
        part.image.clearTint();
      }
    }
  }

  setLocomotion(state: RigLocomotionState): void {
    this.locomotion = { ...state };
  }

  /** Posição world do ombro (usada pela mira e pelo fallback da corda). */
  getShoulderWorldPoint(): Point {
    const matrix = this.armPivot.getWorldTransformMatrix();
    const point = matrix.transformPoint(0, 0);
    return { x: point.x, y: point.y };
  }

  /** Posição world do socket `hand` (origem visual da corda). */
  getHandWorldPoint(): Point {
    const matrix = this.handPivot.getWorldTransformMatrix();
    const point = matrix.transformPoint(0, 0);
    return { x: point.x, y: point.y };
  }

  /** Posição world do muzzle da arma equipada (origem dos projéteis). */
  getMuzzleWorldPoint(): Point {
    return this.weaponMount.getMuzzleWorldPoint();
  }

  /** Troca o visual da arma; `null` esconde quando não há arma equipada. */
  setWeaponVisual(defId: string | null): void {
    this.weaponMount.setWeapon(defId);
  }

  /** Flash curto no socket muzzle da arma equipada. */
  flashMuzzle(): void {
    this.weaponMount.flash();
  }

  update(time: number, delta: number): void {
    const deltaSeconds = Math.min(delta, 50) / 1000;
    const locomotion = this.locomotion;
    const speed = Math.abs(locomotion.vx);
    const grounded = locomotion.grounded;
    const crouching = locomotion.crouching;

    if (grounded && speed > 4) {
      this.runPhase += (speed / 120) * deltaSeconds * Math.PI * 2;
    } else if (!grounded) {
      this.runPhase = 0;
    }

    const breathing =
      grounded && speed < 8 && !crouching ? Math.sin(time * 0.0022) * 0.5 : 0;
    this.rigBody.setScale(this.facing, crouching ? CROUCH_SCALE : 1);
    this.torsoPivot.y = HIP_Y + breathing;

    let torsoDegrees = torsoLeanDegrees(
      locomotion.vx,
      this.facing,
      this.weightTiltDegrees,
    );

    if (!grounded) {
      torsoDegrees += locomotion.vy < 0 ? -3 : 3;
    }
    if (crouching) {
      torsoDegrees += CROUCH_TORSO_LEAN;
    }
    torsoDegrees = clamp(torsoDegrees, -20, 40);

    this.torsoPivot.setRotation(toRadians(torsoDegrees));

    const localAim = worldAimToLocal(this.aimAngleDegrees, this.facing);
    this.headImage.setRotation(
      toRadians(clamp(-torsoDegrees * 0.5 + headAimInfluence(localAim), -30, 30)),
    );

    const pose = this.resolveLegPose(speed, grounded, crouching);
    this.applyLegPose(pose);
    this.applyArmPose();
    this.weaponMount.update(delta);

    if (this.markersVisible) {
      this.updateMarkers();
    }
  }

  destroy(): void {
    this.root.destroy(true);
  }

  private createPart(entry: AssetEntry, suffix: string): Phaser.GameObjects.Image {
    if (!this.scene.textures.exists(entry.key)) {
      createFallbackTexture(this.scene, entry);
    }

    const image = this.scene.add
      .image(0, 0, entry.key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height);

    this.parts.push({
      key: entry.key,
      entry,
      image,
      suffix,
    });

    return image;
  }

  private createLeg(
    upperEntry: AssetEntry,
    lowerEntry: AssetEntry,
    stanceX: number,
    phaseOffset: number,
  ): LegRig {
    const legRoot = this.scene.add.container(stanceX, HIP_Y);

    const upper = this.createPart(upperEntry, stanceX < 0 ? ' B' : ' F');
    upper.setPosition(
      socketOffset(upperEntry, 'hip', ZERO).x,
      socketOffset(upperEntry, 'hip', ZERO).y,
    );

    const kneePivot = this.scene.add.container(
      socketRelative(upperEntry, 'knee').x,
      socketRelative(upperEntry, 'knee').y,
    );
    const lower = this.createPart(lowerEntry, stanceX < 0 ? ' B' : ' F');
    lower.setPosition(
      socketOffset(lowerEntry, 'knee', ZERO).x,
      socketOffset(lowerEntry, 'knee', ZERO).y,
    );

    kneePivot.add(lower);
    legRoot.add([upper, kneePivot]);

    const leg: LegRig = { root: legRoot, kneePivot, phaseOffset };
    this.legs.push(leg);
    return leg;
  }

  private resolveLegPose(speed: number, grounded: boolean, crouching: boolean): LegPose {
    if (crouching) {
      return { backUpper: -22, backLower: 48, frontUpper: -28, frontLower: 56 };
    }

    if (!grounded) {
      if (this.locomotion.vy < 0) {
        return { backUpper: -14, backLower: 40, frontUpper: -26, frontLower: 48 };
      }
      return { backUpper: 6, backLower: 8, frontUpper: 10, frontLower: 16 };
    }

    if (speed > 8) {
      const backPhase = this.runPhase + Math.PI;
      return {
        backUpper: Math.sin(backPhase) * 30,
        backLower: Math.max(0, -Math.sin(backPhase + 0.4)) * 35,
        frontUpper: Math.sin(this.runPhase) * 30,
        frontLower: Math.max(0, -Math.sin(this.runPhase + 0.4)) * 35,
      };
    }

    return { backUpper: 0, backLower: 0, frontUpper: 0, frontLower: 0 };
  }

  private applyLegPose(pose: LegPose): void {
    for (const leg of this.legs) {
      const isBack = leg.phaseOffset > 0;
      const upper = isBack ? pose.backUpper : pose.frontUpper;
      const lower = isBack ? pose.backLower : pose.frontLower;
      leg.root.setRotation(toRadians(upper));
      leg.kneePivot.setRotation(toRadians(lower));
    }
  }

  private applyArmPose(): void {
    const localAim = worldAimToLocal(this.aimAngleDegrees, this.facing);
    const torsoDegrees = radToDeg(this.torsoPivot.rotation);
    // A mira é resolvida no espaço do tronco, que é o pai do ombro. O flip
    // também é relativo ao tronco: é ele que carrega o braço e a arma.
    const aimTorso = normalizeAngle(localAim - torsoDegrees);
    const flipped = isAimFlipped(aimTorso);
    // Ângulo da arma no espaço local do braço. No flip, o espelhamento do
    // armPivot transforma `aimFrame` de volta em `aimTorso` no mundo.
    const aimFrame = flipped ? normalizeAngle(180 - aimTorso) : aimTorso;

    const stockLocal =
      this.weaponMount.getGripPose() === 'long'
        ? this.weaponMount.getStockLocalPoint()
        : null;

    let target: Point;
    if (stockLocal) {
      // Arma longa: a coronha fica no apoio do ombro e a mão fecha no grip.
      target = weaponHandTarget(
        this.stockSupportLocal,
        stockLocal,
        aimTorso,
        flipped,
      );
    } else {
      // Arma curta: mão à frente do peito, com o braço dobrado.
      const reach =
        (this.armUpperLength + this.armLowerLength) * RIG_POSE.pistolReachRatio;
      const aimRadians = toRadians(aimTorso);
      target = {
        x: this.shoulderLocal.x + Math.cos(aimRadians) * reach,
        y: this.shoulderLocal.y + Math.sin(aimRadians) * reach,
      };
    }

    const localTarget: Point = flipped
      ? { x: this.shoulderLocal.x - target.x, y: target.y - this.shoulderLocal.y }
      : { x: target.x - this.shoulderLocal.x, y: target.y - this.shoulderLocal.y };
    const solution = solveElbowDown(
      ZERO,
      localTarget,
      this.armUpperLength,
      this.armLowerLength,
    );

    this.armPivot.setScale(flipped ? -1 : 1, 1);
    this.armPivot.setRotation(0);
    this.armUpperPivot.setRotation(toRadians(solution.upperAngleDegrees));
    this.elbowPivot.setRotation(toRadians(solution.elbowBendDegrees));
    this.weaponMount.setRotation(
      toRadians(normalizeAngle(aimFrame - solution.lowerAngleDegrees)),
    );

    if (flipped !== this.armBehind) {
      this.armBehind = flipped;
      if (flipped) {
        // Entre a mochila e o torso: arma atrás do corpo, à frente da mochila.
        this.torsoPivot.moveTo(this.armPivot, 1);
      } else {
        this.torsoPivot.bringToTop(this.armPivot);
      }
    }
  }

  private buildMarkers(): void {
    const rightColumnKeys = new Set<string>([
      RIG_KEYS.armUpper,
      RIG_KEYS.armLower,
      RIG_KEYS.weapon,
    ]);

    for (const part of this.parts) {
      const pivotLabel = this.createMarkerLabel('P', '#f2c14e');
      this.pivotMarkers.push({ part, label: pivotLabel });

      for (const [socketName, socket] of Object.entries(part.entry.sockets)) {
        const column = rightColumnKeys.has(part.key) ? 'right' : 'left';
        const label = this.createMarkerLabel(
          `${socketName}${part.suffix}`,
          '#4fd1c5',
        );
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

    const rootInverse = this.root.getWorldTransformMatrix();

    for (const part of this.parts) {
      const matrix = part.image.getWorldTransformMatrix();
      const pivotWorld = matrix.transformPoint(0, 0);
      const pivot = rootInverse.applyInverse(pivotWorld.x, pivotWorld.y);

      // Contorno da imagem (pivot como origem local).
      const corners: Point[] = [
        matrix.transformPoint(-part.entry.pivot.x, -part.entry.pivot.y),
        matrix.transformPoint(
          part.entry.width - part.entry.pivot.x,
          -part.entry.pivot.y,
        ),
        matrix.transformPoint(
          part.entry.width - part.entry.pivot.x,
          part.entry.height - part.entry.pivot.y,
        ),
        matrix.transformPoint(-part.entry.pivot.x, part.entry.height - part.entry.pivot.y),
      ].map((corner) => {
        const local = rootInverse.applyInverse(corner.x, corner.y);
        return { x: local.x, y: local.y };
      });

      graphics.lineStyle(1, MARKER_SOCKET_COLOR, 0.24);
      graphics.strokePoints(corners, true);

      for (const socket of Object.entries(part.entry.sockets)) {
        const socketWorld = matrix.transformPoint(
          socket[1].x - part.entry.pivot.x,
          socket[1].y - part.entry.pivot.y,
        );
        const socketLocal = rootInverse.applyInverse(socketWorld.x, socketWorld.y);

        graphics.fillStyle(MARKER_SOCKET_COLOR, 1);
        graphics.fillRect(socketLocal.x - 3, socketLocal.y - 3, 6, 6);
        graphics.lineStyle(1, 0x080a09, 0.9);
        graphics.strokeRect(socketLocal.x - 3, socketLocal.y - 3, 6, 6);
      }

      graphics.fillStyle(MARKER_PIVOT_COLOR, 1);
      graphics.fillCircle(pivot.x, pivot.y, 5);
      graphics.lineStyle(1, 0x080a09, 0.9);
      graphics.strokeCircle(pivot.x, pivot.y, 5);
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
      const socketWorld = matrix.transformPoint(marker.localX, marker.localY);
      const socketLocal = rootInverse.applyInverse(socketWorld.x, socketWorld.y);
      socketPositions.push({
        marker,
        x: socketLocal.x,
        y: socketLocal.y,
      });
    }

    for (const column of ['left', 'right'] as const) {
      const labelX =
        column === 'left' ? MARKER_LEFT_LABEL_X : MARKER_RIGHT_LABEL_X;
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
