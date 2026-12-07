import type Phaser from 'phaser';
import { normalizeAngle, radToDeg } from '../../shared/math';
import type { Player } from '../entities/Player';

/**
 * Mira 360°: usa `pointer.worldX/worldY` atualizado para a câmera corrente e o
 * ombro world do rig. O corpo continua enfrentando o movimento; apenas o braço
 * e a arma seguem o cursor.
 */
export class AimSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;

  constructor(scene: Phaser.Scene, player: Player) {
    this.scene = scene;
    this.player = player;
  }

  update(): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    const shoulder = this.player.rig.getShoulderWorldPoint();
    const angle = radToDeg(
      Math.atan2(pointer.worldY - shoulder.y, pointer.worldX - shoulder.x),
    );

    this.player.setAim(normalizeAngle(angle));
  }
}
