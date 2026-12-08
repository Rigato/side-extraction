/**
 * Visual procedural dos inimigos (placeholder documentado).
 *
 * Não usa catálogo nem PNG: a silhueta é desenhada em Graphics/Rectangles com
 * ~110 px de altura e paleta por facção (sucateiro ferrugem, corporativo
 * oliva/ciano). Quando o Antigravity entregar os PNGs e o catálogo ganhar as
 * chaves, este módulo é substituído sem mudar os contratos de gameplay.
 */
import Phaser from 'phaser';
import type { EnemyArchetype, FactionId } from '../../../shared/combat';
import { degToRad } from '../../../shared/math';
import type { Facing } from '../../../shared/state';
import type { EnemyAiState } from '../../systems/enemyAiMath';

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

    this.legBack = scene.add
      .rectangle(-5, -44, 9, 44, palette.secondary)
      .setOrigin(0.5, 0);
    this.legFront = scene.add
      .rectangle(5, -44, 9, 44, palette.secondary)
      .setOrigin(0.5, 0);

    this.body = scene.add.graphics();
    this.drawBody(palette);

    this.arm = this.createArm(scene, palette);

    this.stateMark = scene.add
      .text(0, -120, '!', {
        fontFamily: 'monospace',
        fontSize: '15px',
        fontStyle: 'bold',
        color: STATE_COLORS.alert,
      })
      .setOrigin(0.5, 1)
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

  private drawBody(palette: EnemyVisualPalette): void {
    const body = this.body;

    // Pernas/torso com silhueta assimétrica leve; o espelhamento fica no
    // Graphics inteiro para a mochila continuar atrás em ambas as direções.
    body.fillStyle(palette.dark, 1);
    body.fillRoundedRect(-14, -91, 28, 49, 3);
    body.fillStyle(palette.secondary, 1);
    body.fillRect(-11, -87, 22, 42);
    body.fillStyle(palette.primary, 0.96);
    body.fillRect(-9, -83, 18, 34);

    // Mochila/caixa de sucata atrás do tronco.
    body.fillStyle(palette.secondary, 1);
    body.fillRect(-17, -84, 6, 27);
    body.fillStyle(palette.dark, 0.9);
    body.fillRect(-16, -80, 4, 8);

    // Peitoral e faixa de facção.
    body.fillStyle(palette.accent, 0.92);
    body.fillRect(2, -78, 6, 8);
    body.fillStyle(palette.dark, 0.85);
    body.fillRect(-9, -66, 18, 3);

    // Cabeça/elmo.
    body.fillStyle(palette.dark, 1);
    body.fillRoundedRect(-11, -111, 22, 22, 4);
    body.fillStyle(palette.primary, 1);
    body.fillRect(-8, -108, 16, 13);
    body.fillStyle(palette.secondary, 1);
    body.fillRect(-8, -108, 16, 4);

    // Visor apontando para +x (o Graphics é espelhado por facing).
    body.fillStyle(palette.visor, 1);
    body.fillRect(1, -102, 7, 3);

    // Antena curta; detalhe de leitura no escuro.
    body.lineStyle(2, palette.accent, 0.7);
    body.lineBetween(-1, -111, -1, -116);
  }

  private createArm(
    scene: Phaser.Scene,
    palette: EnemyVisualPalette,
  ): Phaser.GameObjects.Container {
    const arm = scene.add.container(6, -78);
    const sleeve = scene.add
      .rectangle(0, 0, 13, 7, palette.primary)
      .setOrigin(0, 0.5);
    const glove = scene.add
      .rectangle(13, 0, 5, 6, palette.secondary)
      .setOrigin(0, 0.5);
    const gun = scene.add
      .rectangle(14, 0, 24, 5, palette.dark)
      .setOrigin(0, 0.5);
    const muzzle = scene.add
      .rectangle(31, 0, 6, 2, palette.accent)
      .setOrigin(0, 0.5);

    arm.add([sleeve, glove, gun, muzzle]);
    return arm;
  }

  setFacing(facing: Facing): void {
    this.facing = facing;
    this.body.setScale(facing, 1);
    this.arm.setX(facing * 6);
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
