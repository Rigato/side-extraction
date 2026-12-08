/**
 * Visual procedural dos inimigos (placeholder documentado).
 *
 * Não usa catálogo nem PNG: a silhueta é desenhada em Graphics/Rectangles com
 * o esquema canônico de 80 px (cabeça 26, tronco 28, pernas 26), pés em y=0.
 * Os dois arquétipos compartilham exatamente a mesma geometria; só mudam
 * paleta, equipamento e acessórios. Quando o Antigravity entregar os PNGs e o
 * catálogo ganhar as chaves, este módulo é substituído sem mudar os contratos
 * de gameplay.
 */
import Phaser from 'phaser';
import type { EnemyArchetype, FactionId } from '../../../shared/combat';
import { degToRad } from '../../../shared/math';
import type { Facing } from '../../../shared/state';
import type { EnemyAiState } from '../../systems/enemyAiMath';
import { ENEMY_RIG, HUMANOID_SCHEME } from './enemyProportions';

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

export function getEnemyPalette(faction: FactionId): EnemyVisualPalette {
  return faction === 'scavenger' ? PALETTES.scavenger : PALETTES.corporate;
}

const STATE_COLORS = {
  alert: '#f2c14e',
  combat: '#e06c5a',
} as const;

/** Meia largura do tronco; cabeça e tronco compartilham esse centro. */
const HALF_TORSO = ENEMY_RIG.torsoWidth / 2;
/** Altura da cabeça = largura da cabeça no esquema canônico. */
const HEAD_SIZE = HUMANOID_SCHEME.head;
const TORSO_HEIGHT = HUMANOID_SCHEME.torso;
const LEG_HEIGHT = HUMANOID_SCHEME.legs;
const GUN_START = ENEMY_RIG.armUpperLength + ENEMY_RIG.armLowerLength;

/**
 * Container com pés na origem local (0, 0). O corpo físico é separado e
 * invisível; este visual só acompanha posição, direção, mira e estado da FSM.
 */
export class EnemyVisual {
  readonly root: Phaser.GameObjects.Container;

  private readonly scene: Phaser.Scene;
  private readonly body: Phaser.GameObjects.Graphics;
  private readonly arm: Phaser.GameObjects.Container;
  private readonly legBack: Phaser.GameObjects.Rectangle;
  private readonly legFront: Phaser.GameObjects.Rectangle;
  private readonly stateMark: Phaser.GameObjects.Text;

  private facing: Facing = 1;
  private state: EnemyAiState = 'patrol';
  private walkPhase = 0;
  private dead = false;

  constructor(scene: Phaser.Scene, archetype: EnemyArchetype) {
    this.scene = scene;
    const palette = getEnemyPalette(archetype.faction);
    const scavenger = archetype.faction === 'scavenger';

    // Pernas: 26 px do quadril (-26) aos pés (0). O pivô no topo deixa a
    // rotação da caminhada acontecer no quadril, sem mudar o comprimento.
    this.legBack = scene.add
      .rectangle(
        -ENEMY_RIG.legStanceX,
        ENEMY_RIG.hipY,
        ENEMY_RIG.legWidth,
        LEG_HEIGHT,
        palette.secondary,
      )
      .setOrigin(0.5, 0);
    this.legFront = scene.add
      .rectangle(
        ENEMY_RIG.legStanceX,
        ENEMY_RIG.hipY,
        ENEMY_RIG.legWidth,
        LEG_HEIGHT,
        palette.primary,
      )
      .setOrigin(0.5, 0);

    this.body = scene.add.graphics();
    this.drawBody(palette, scavenger);

    this.arm = this.createArm(scene, palette, scavenger);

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
      .container(0, 0, [
        this.legBack,
        this.legFront,
        this.body,
        this.arm,
        this.stateMark,
      ])
      .setDepth(8);
  }

  /**
   * Desenha a silhueta de 80 px. A caixa de cada segmento é idêntica nos dois
   * arquétipos; `scavenger` só troca placas, correias e detalhes de equipamento.
   */
  private drawBody(palette: EnemyVisualPalette, scavenger: boolean): void {
    const body = this.body;

    // Mochila atrás do tronco: mesma caixa de 20×24 nos dois arquétipos.
    body.fillStyle(palette.dark, 1);
    body.fillRoundedRect(-HALF_TORSO - 6, ENEMY_RIG.neckY + 2, 20, 24, 3);
    body.fillStyle(palette.secondary, 1);
    body.fillRect(-HALF_TORSO - 5, ENEMY_RIG.neckY + 3, 18, 22);

    if (scavenger) {
      // Cilindro de sucata e correias desalinhadas.
      body.fillStyle(palette.primary, 0.9);
      body.fillRect(-HALF_TORSO - 4, ENEMY_RIG.neckY + 5, 5, 18);
      body.fillStyle(palette.dark, 0.85);
      body.fillRect(-HALF_TORSO - 4, ENEMY_RIG.neckY + 10, 5, 2);
      body.fillRect(-HALF_TORSO - 4, ENEMY_RIG.neckY + 17, 5, 2);
      body.fillStyle(palette.accent, 0.55);
      body.fillRect(-HALF_TORSO - 5, ENEMY_RIG.neckY + 4, 2, 20);
    } else {
      // Mochila reta com faixa de unidade.
      body.fillStyle(palette.accent, 0.8);
      body.fillRect(-HALF_TORSO - 5, ENEMY_RIG.neckY + 6, 18, 2);
      body.fillStyle(palette.dark, 0.9);
      body.fillRect(-HALF_TORSO - 2, ENEMY_RIG.neckY + 10, 10, 4);
    }

    // Tronco: exatamente 28 px, do pescoço (-54) ao quadril (-26).
    body.fillStyle(palette.dark, 1);
    body.fillRoundedRect(
      -HALF_TORSO,
      ENEMY_RIG.neckY,
      ENEMY_RIG.torsoWidth,
      TORSO_HEIGHT,
      3,
    );
    body.fillStyle(palette.secondary, 1);
    body.fillRect(
      -HALF_TORSO + 2,
      ENEMY_RIG.neckY + 2,
      ENEMY_RIG.torsoWidth - 4,
      TORSO_HEIGHT - 4,
    );
    body.fillStyle(palette.primary, 0.96);
    body.fillRect(
      -HALF_TORSO + 3,
      ENEMY_RIG.neckY + 4,
      ENEMY_RIG.torsoWidth - 6,
      TORSO_HEIGHT - 8,
    );

    // Cinto no quadril.
    body.fillStyle(palette.dark, 0.95);
    body.fillRect(
      -HALF_TORSO + 1,
      ENEMY_RIG.hipY - 4,
      ENEMY_RIG.torsoWidth - 2,
      4,
    );

    if (scavenger) {
      // Placa soldada no ombro esquerdo e remendo no peito.
      body.fillStyle(palette.secondary, 1);
      body.fillRect(-HALF_TORSO + 1, ENEMY_RIG.neckY + 5, 8, 11);
      body.fillStyle(palette.accent, 0.75);
      body.fillRect(-HALF_TORSO + 2, ENEMY_RIG.neckY + 6, 5, 3);
      body.fillStyle(palette.dark, 0.6);
      body.fillRect(2, ENEMY_RIG.neckY + 12, 6, 5);
      body.lineStyle(1, palette.accent, 0.4);
      body.lineBetween(
        -HALF_TORSO + 3,
        ENEMY_RIG.neckY + 18,
        HALF_TORSO - 3,
        ENEMY_RIG.neckY + 18,
      );
    } else {
      // Peitoral limpo, placa de ombro e faixa ciano de unidade.
      body.fillStyle(palette.dark, 1);
      body.fillRect(-HALF_TORSO + 7, ENEMY_RIG.neckY + 5, 16, 12);
      body.fillStyle(palette.accent, 0.9);
      body.fillRect(-2, ENEMY_RIG.neckY + 7, 8, 2);
      body.fillStyle(palette.secondary, 1);
      body.fillRect(HALF_TORSO - 8, ENEMY_RIG.neckY + 3, 7, 6);
      body.fillStyle(palette.accent, 0.7);
      body.fillRect(HALF_TORSO - 7, ENEMY_RIG.neckY + 4, 5, 2);
    }

    // Pescoço curto entre tronco e cabeça.
    body.fillStyle(palette.dark, 1);
    body.fillRect(-4, ENEMY_RIG.topY + HEAD_SIZE - 2, 8, 3);

    // Cabeça/elmo: 26 px exatos, topo em -80 e base no pescoço (-54).
    body.fillStyle(palette.dark, 1);
    body.fillRoundedRect(
      -HEAD_SIZE / 2,
      ENEMY_RIG.topY,
      HEAD_SIZE,
      HEAD_SIZE,
      5,
    );
    body.fillStyle(palette.primary, 1);
    body.fillRect(-10, ENEMY_RIG.topY + 3, 20, 19);
    body.fillStyle(palette.secondary, 1);
    body.fillRect(-10, ENEMY_RIG.topY + 3, 20, 4);

    // Visor sempre apontando para +x; o Graphics inteiro espelha por facing.
    body.fillStyle(palette.visor, 1);
    body.fillRect(1, ENEMY_RIG.topY + 10, scavenger ? 7 : 10, 3);

    if (scavenger) {
      // Filtro de máscara e antena curta, ambos dentro do elmo.
      body.fillStyle(palette.dark, 1);
      body.fillRect(7, ENEMY_RIG.topY + 15, 5, 4);
      body.lineStyle(2, palette.accent, 0.65);
      body.lineBetween(-10, ENEMY_RIG.topY + 8, -10, ENEMY_RIG.topY + 4);
      body.fillStyle(palette.accent, 0.5);
      body.fillRect(-9, ENEMY_RIG.topY + 20, 12, 1);
    } else {
      // Módulo de comunicação lateral, queixeira e detalhe do elmo.
      body.fillStyle(palette.secondary, 1);
      body.fillRect(-11, ENEMY_RIG.topY + 9, 3, 7);
      body.fillStyle(palette.accent, 0.8);
      body.fillRect(-10, ENEMY_RIG.topY + 11, 1, 3);
      body.fillStyle(palette.accent, 0.45);
      body.fillRect(2, ENEMY_RIG.topY + 4, 8, 1);
      body.fillStyle(palette.dark, 1);
      body.fillRect(-8, ENEMY_RIG.topY + 20, 16, 3);
    }
  }

  /**
   * Braço curto na escala do operador: 12 + 10 px, mais 16 px de arma e 4 px
   * de ponta. O pivô fica no ombro e gira junto com a mira em 360°.
   */
  private createArm(
    scene: Phaser.Scene,
    palette: EnemyVisualPalette,
    scavenger: boolean,
  ): Phaser.GameObjects.Container {
    const arm = scene.add.container(ENEMY_RIG.shoulderX, ENEMY_RIG.shoulderY);
    const sleeve = scene.add
      .rectangle(0, 0, ENEMY_RIG.armUpperLength, 7, palette.primary)
      .setOrigin(0, 0.5);
    const forearm = scene.add
      .rectangle(
        ENEMY_RIG.armUpperLength,
        0,
        ENEMY_RIG.armLowerLength,
        6,
        palette.secondary,
      )
      .setOrigin(0, 0.5);
    const glove = scene.add
      .rectangle(GUN_START, 0, 4, 5, palette.dark)
      .setOrigin(0, 0.5);
    const gun = scene.add
      .rectangle(
        GUN_START,
        0,
        ENEMY_RIG.weaponLength,
        scavenger ? 5 : 4,
        palette.dark,
      )
      .setOrigin(0, 0.5);
    const muzzle = scene.add
      .rectangle(
        GUN_START + ENEMY_RIG.weaponLength,
        0,
        ENEMY_RIG.weaponTipLength,
        2,
        palette.accent,
      )
      .setOrigin(0, 0.5);

    arm.add([sleeve, forearm, glove, gun, muzzle]);

    if (scavenger) {
      // Carregador improvisado pendurado sob o cano.
      arm.add(
        scene.add
          .rectangle(GUN_START + 4, 3, 4, 5, palette.secondary)
          .setOrigin(0, 0.5),
      );
    } else {
      // Óptica compacta sobre o cano.
      arm.add(
        scene.add
          .rectangle(GUN_START + 6, -3, 5, 2, palette.accent)
          .setOrigin(0, 0.5),
      );
    }

    return arm;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
    this.body.setScale(facing, 1);
    this.arm.setX(facing * ENEMY_RIG.shoulderX);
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

    this.legBack.setRotation(-swing);
    this.legFront.setRotation(swing);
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
    this.legBack.setRotation(0);
    this.legFront.setRotation(0);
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
