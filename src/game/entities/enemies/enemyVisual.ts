/**
 * Visual dos inimigos com as peças reais do catálogo (lote v4).
 *
 * O corpo físico continua sendo um Arcade Sprite invisível de 20×78 px com os
 * pés em y=0; este módulo só monta a silhueta modular das facções a partir de
 * `char_<facção>_*` (cabeça, tronco, mochila, braços e pernas) e dos acessórios
 * `acc_*`. As posições vêm exclusivamente de `pivot`/`sockets` do catálogo,
 * exatamente como no rig do operador.
 *
 * Contratos preservados de gameplay:
 * - raiz nos pés, silhueta dentro dos 80 px do esquema canônico;
 * - braço pivota no socket `shoulder` do tronco e a boca do cano fica a
 *   `ENEMY_RIG.muzzleReach` (42 px) do ombro, como no esquema anterior;
 * - caminhada, morte, flash de dano e reset continuam controlados pela IA.
 *
 * Mochilas de facção: usamos as versões v4 (`backpack_scrap`/`backpack_radio`),
 * que já têm a âncora `back` corrigida para encostar no tronco. As mochilas
 * antigas (`char_*_backpack`) seguem no catálogo para o Lab até a correção das
 * âncoras.
 */
import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import type { EnemyArchetype } from '../../../shared/combat';
import { degToRad } from '../../../shared/math';
import type { Facing, Vec2 } from '../../../shared/state';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import type { EnemyAiState } from '../../systems/enemyAiMath';
import { ENEMY_RIG } from './enemyProportions';

export interface EnemyVisualPalette {
  readonly primary: number;
  readonly secondary: number;
  readonly accent: number;
  readonly dark: number;
  readonly visor: number;
}

const PALETTES: Readonly<Record<'scavenger' | 'corporate', EnemyVisualPalette>> = {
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
};

export function getEnemyPalette(faction: 'scavenger' | 'corporate'): EnemyVisualPalette {
  return faction === 'scavenger' ? PALETTES.scavenger : PALETTES.corporate;
}

interface FactionRigKeys {
  readonly head: string;
  readonly torso: string;
  readonly backpack: string;
  readonly armUpper: string;
  readonly armLower: string;
  readonly legUpper: string;
  readonly legLower: string;
  readonly accessory: string;
}

/** Chaves do catálogo por facção (lote v4). */
export const ENEMY_RIG_KEYS: Readonly<Record<'scavenger' | 'corporate', FactionRigKeys>> = {
  scavenger: {
    head: 'char_scavenger_head',
    torso: 'char_scavenger_torso',
    backpack: 'char_scavenger_backpack_scrap',
    armUpper: 'char_scavenger_arm_upper',
    armLower: 'char_scavenger_arm_lower',
    legUpper: 'char_scavenger_leg_upper',
    legLower: 'char_scavenger_leg_lower',
    accessory: 'acc_scavenger_pauldron',
  },
  corporate: {
    head: 'char_corporate_head',
    torso: 'char_corporate_torso',
    backpack: 'char_corporate_backpack_radio',
    armUpper: 'char_corporate_arm_upper',
    armLower: 'char_corporate_arm_lower',
    legUpper: 'char_corporate_leg_upper',
    legLower: 'char_corporate_leg_lower',
    accessory: 'acc_corporate_armband',
  },
};

/** Meia largura do tronco usada pelos retângulos procedurais da arma. */
const HALF_TORSO = ENEMY_RIG.torsoWidth / 2;
/** Punho (fim do antebraço) alinhado ao cano de 16 px + ponta de 4 px. */
const HAND_REACH = ENEMY_RIG.muzzleReach - ENEMY_RIG.weaponLength - ENEMY_RIG.weaponTipLength;
const GUN_START = HAND_REACH;
const MUZZLE_LOCAL_X = ENEMY_RIG.muzzleReach;

const STATE_COLORS = {
  alert: '#f2c14e',
  combat: '#e06c5a',
} as const;

function entryFor(catalog: AssetCatalog, key: string): AssetEntry {
  const entry = catalog.assets[key];
  if (!entry) {
    throw new Error(`Asset "${key}" ausente no catálogo do inimigo.`);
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

interface LegRig {
  readonly root: Phaser.GameObjects.Container;
  readonly kneePivot: Phaser.GameObjects.Container;
  readonly phaseOffset: number;
}

/**
 * Container com pés na origem local (0, 0). O corpo físico é separado e
 * invisível; este visual acompanha posição, direção, mira e estado da FSM.
 */
export class EnemyVisual {
  readonly root: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly bodyContainer: Phaser.GameObjects.Container;
  private readonly arm: Phaser.GameObjects.Container;
  private readonly legs: LegRig[] = [];
  private readonly stateMark: Phaser.GameObjects.Text;
  private readonly shoulder: Point;

  private facing: Facing = 1;
  private state: EnemyAiState = 'patrol';
  private walkPhase = 0;
  private dead = false;

  constructor(
    scene: Phaser.Scene,
    archetype: EnemyArchetype,
    catalog: AssetCatalog,
  ) {
    this.scene = scene;
    const factionId = archetype.faction;
    if (factionId !== 'scavenger' && factionId !== 'corporate') {
      throw new Error(`Facção "${factionId}" não tem peças de inimigo no catálogo.`);
    }
    const faction = factionId;
    const palette = getEnemyPalette(faction);
    const keys = ENEMY_RIG_KEYS[faction];

    const head = entryFor(catalog, keys.head);
    const torso = entryFor(catalog, keys.torso);
    const backpack = entryFor(catalog, keys.backpack);
    const armUpper = entryFor(catalog, keys.armUpper);
    const armLower = entryFor(catalog, keys.armLower);
    const legUpper = entryFor(catalog, keys.legUpper);
    const legLower = entryFor(catalog, keys.legLower);
    const accessory = entryFor(catalog, keys.accessory);

    // Pernas: 26 px do quadril (-26) aos pés (0). O pivô no topo deixa a
    // rotação da caminhada acontecer no quadril, sem mudar o comprimento.
    this.bodyContainer = scene.add.container(0, 0);
    const legBack = this.createLeg(scene, legUpper, legLower, -ENEMY_RIG.legStanceX, Math.PI);
    const legFront = this.createLeg(scene, legUpper, legLower, ENEMY_RIG.legStanceX, 0);

    this.bodyContainer.add([legBack.root, this.createTorsoGroup(scene, palette, torso, head, backpack), legFront.root]);

    // Braço: pivota no socket `shoulder` do tronco e gira com a mira em 360°.
    this.shoulder = {
      x: socketRelative(torso, 'shoulder').x,
      y: ENEMY_RIG.hipY + socketRelative(torso, 'shoulder').y,
    };
    this.arm = this.createArm(scene, palette, faction, armUpper, armLower, accessory, this.shoulder);

    // Indicador de alerta/combate compacto, dentro do topo dos 80 px.
    this.stateMark = scene.add
      .text(0, ENEMY_RIG.topY + 8, '!', {
        fontFamily: 'monospace',
        fontSize: '12px',
        fontStyle: 'bold',
        color: STATE_COLORS.alert,
      })
      .setOrigin(0.5, 0.5)
      .setStroke('#080a09', 3)
      .setVisible(false);

    this.root = scene.add
      .container(0, 0, [this.bodyContainer, this.arm, this.stateMark])
      .setDepth(8);
  }

  /** Posição world da boca do cano, derivada do braço montado. */
  getMuzzleWorldPoint(): Vec2 {
    const matrix = this.arm.getWorldTransformMatrix();
    const point = matrix.transformPoint(MUZZLE_LOCAL_X, 0);
    return { x: point.x, y: point.y };
  }

  private addPart(
    scene: Phaser.Scene,
    entry: AssetEntry,
  ): Phaser.GameObjects.Image {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }

    return scene.add
      .image(0, 0, entry.key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height);
  }

  /**
   * Grupo do tronco no quadril (-26): mochila atrás, tronco, acessório e
   * cabeça. A ordem de render repete a do operador (mochila primeiro).
   */
  private createTorsoGroup(
    scene: Phaser.Scene,
    palette: EnemyVisualPalette,
    torso: AssetEntry,
    head: AssetEntry,
    backpack: AssetEntry,
  ): Phaser.GameObjects.Container {
    const group = scene.add.container(0, ENEMY_RIG.hipY);

    const backpackImage = this.addPart(scene, backpack);
    const backPoint = socketRelative(torso, 'back');
    const backOffset = socketOffset(backpack, 'back', backPoint);
    backpackImage.setPosition(backOffset.x, backOffset.y);

    const torsoImage = this.addPart(scene, torso);
    torsoImage.setPosition(0, 0);

    const neckPoint = socketRelative(torso, 'neck');
    const headImage = this.addPart(scene, head);
    const headOffset = socketOffset(head, 'neck', neckPoint);
    headImage.setPosition(headOffset.x, headOffset.y);

    // Detalhes procedurais mínimos sobre a arte (cinto e visor continuam na
    // cabeça/elmo desenhados pelo Antigravity; aqui só o cinto de leitura).
    const belt = scene.add.graphics();
    belt.fillStyle(palette.dark, 0.55);
    belt.fillRect(-HALF_TORSO + 1, -4, HALF_TORSO * 2 - 2, 3);

    group.add([backpackImage, torsoImage, belt, headImage]);
    return group;
  }

  private createLeg(
    scene: Phaser.Scene,
    upperEntry: AssetEntry,
    lowerEntry: AssetEntry,
    stanceX: number,
    phaseOffset: number,
  ): LegRig {
    const root = scene.add.container(stanceX, ENEMY_RIG.hipY);

    const upper = this.addPart(scene, upperEntry);
    const upperOffset = socketOffset(upperEntry, 'hip', { x: 0, y: 0 });
    upper.setPosition(upperOffset.x, upperOffset.y);

    const knee = socketRelative(upperEntry, 'knee');
    const kneePivot = scene.add.container(knee.x, knee.y);
    const lower = this.addPart(scene, lowerEntry);
    const lowerOffset = socketOffset(lowerEntry, 'knee', { x: 0, y: 0 });
    lower.setPosition(lowerOffset.x, lowerOffset.y);

    kneePivot.add(lower);
    root.add([upper, kneePivot]);

    const leg: LegRig = { root, kneePivot, phaseOffset };
    this.legs.push(leg);
    return leg;
  }

  /**
   * Braço no socket `shoulder`: arte dos dois segmentos + arma procedural na
   * escala do esquema (cano 16 px + ponta 4 px, boca a 42 px do ombro).
   */
  private createArm(
    scene: Phaser.Scene,
    palette: EnemyVisualPalette,
    faction: 'scavenger' | 'corporate',
    upperEntry: AssetEntry,
    lowerEntry: AssetEntry,
    accessory: AssetEntry,
    shoulder: Point,
  ): Phaser.GameObjects.Container {
    const arm = scene.add.container(shoulder.x, shoulder.y);

    const accessoryImage = this.addPart(scene, accessory);
    if (faction === 'scavenger') {
      // Ombreira na base do ombro, atrás do braço.
      accessoryImage.setPosition(0, 0);
    } else {
      // Braçadeira sobre o braço superior (centrada na manga).
      accessoryImage.setPosition(6, accessory.height / 2);
    }

    const upper = this.addPart(scene, upperEntry);
    const upperOffset = socketOffset(upperEntry, 'shoulder', { x: 0, y: 0 });
    upper.setPosition(upperOffset.x, upperOffset.y);

    const elbow = socketRelative(upperEntry, 'elbow');
    const elbowPivot = scene.add.container(elbow.x, elbow.y);
    const lower = this.addPart(scene, lowerEntry);
    const lowerOffset = socketOffset(lowerEntry, 'elbow', { x: 0, y: 0 });
    lower.setPosition(lowerOffset.x, lowerOffset.y);
    elbowPivot.add(lower);

    const gun = scene.add.graphics();
    gun.fillStyle(palette.dark, 1);
    gun.fillRect(GUN_START, -2.5, 4, 5);
    gun.fillStyle(palette.dark, 1);
    gun.fillRect(GUN_START + 4, -2, ENEMY_RIG.weaponLength - 4, 4);
    gun.fillStyle(palette.secondary, 1);
    gun.fillRect(GUN_START + 5, -1, 6, 1);
    gun.fillStyle(palette.accent, 1);
    gun.fillRect(
      GUN_START + ENEMY_RIG.weaponLength - 1,
      -1,
      ENEMY_RIG.weaponTipLength + 1,
      2,
    );

    if (faction === 'scavenger') {
      // Carregador improvisado pendurado sob o cano.
      gun.fillStyle(palette.secondary, 1);
      gun.fillRect(GUN_START + 8, 2, 4, 5);
    } else {
      // Óptica compacta sobre o cano.
      gun.fillStyle(palette.accent, 1);
      gun.fillRect(GUN_START + 10, -4, 5, 2);
    }

    if (faction === 'scavenger') {
      // Ombreira atrás do braço.
      arm.add([accessoryImage, upper, elbowPivot, gun]);
    } else {
      // Braçadeira por cima da manga.
      arm.add([upper, elbowPivot, gun, accessoryImage]);
    }
    return arm;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
    this.bodyContainer.setScale(facing, 1);
    this.arm.setX(facing * this.shoulder.x);
  }

  setAim(angleDeg: number): void {
    this.arm.setRotation(degToRad(angleDeg));
  }

  setState(state: EnemyAiState): void {
    this.state = state;

    if (state === 'alert' || state === 'combat') {
      const color = state === 'alert' ? STATE_COLORS.alert : STATE_COLORS.combat;
      this.stateMark.setText('!').setColor(color).setVisible(true);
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
    this.walkPhase += Math.max(0, deltaMs) * 0.014 * (0.5 + ratio);
    const swing = Math.sin(this.walkPhase) * 0.28 * ratio;

    for (const leg of this.legs) {
      const direction = leg.phaseOffset > 0 ? -1 : 1;
      leg.root.setRotation(direction * swing);
    }
  }

  flashHit(): void {
    if (this.dead) {
      return;
    }

    this.scene.tweens.killTweensOf(this.root);
    this.root.setAlpha(1);
    this.scene.tweens.add({
      targets: this.root,
      alpha: 0.35,
      duration: 45,
      yoyo: true,
      onComplete: () => {
        if (!this.dead) {
          this.root.setAlpha(1);
        }
      },
    });
  }

  setDead(): void {
    this.dead = true;
    this.state = 'dead';
    this.scene.tweens.killTweensOf(this.root);
    this.root.setAlpha(0.55);
    // Rotação em torno dos pés: a silhueta cai sem ultrapassar os 80 px.
    this.root.setRotation(this.facing * 1.35);
    this.stateMark.setVisible(false);
  }

  reset(): void {
    this.dead = false;
    this.state = 'patrol';
    this.walkPhase = 0;
    this.scene.tweens.killTweensOf(this.root);
    this.root.setAlpha(1);
    this.root.setRotation(0);
    for (const leg of this.legs) {
      leg.root.setRotation(0);
      leg.kneePivot.setRotation(0);
    }
    this.arm.setRotation(0);
    this.stateMark.setVisible(false);
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.root);
    this.root.destroy(true);
  }

  /** Exposto para debug/QA sem tornar o estado mutável publicamente. */
  getState(): EnemyAiState {
    return this.state;
  }
}
