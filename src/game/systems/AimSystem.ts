import type Phaser from 'phaser';
import { normalizeAngle, radToDeg } from '../../shared/math';
import type { Player } from '../entities/Player';

/** Offset de recuo visual em graus, somado à mira base. */
export type AimRecoilProvider = () => number;

/**
 * Mira 360°: usa `pointer.worldX/worldY` atualizado para a câmera corrente e o
 * ombro world do rig. O corpo continua enfrentando o movimento; apenas o braço
 * e a arma seguem o cursor.
 *
 * O provider de recuo é opcional. Sem ele, o comportamento é idêntico ao da
 * Etapa 1; com ele, o offset é somado apenas no `setAim` deste frame, sem
 * alterar o ângulo base calculado a partir do cursor.
 */
export class AimSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private recoilProvider: AimRecoilProvider | null = null;

  constructor(scene: Phaser.Scene, player: Player) {
    this.scene = scene;
    this.player = player;
  }

  /** Instala/remove o provider de recuo (WP6). `null` restaura a mira base. */
  setRecoilProvider(provider: AimRecoilProvider | null): void {
    this.recoilProvider = provider;
  }

  update(): void {
    const pointer = this.scene.input.activePointer;
    pointer.updateWorldPoint(this.scene.cameras.main);

    const shoulder = this.player.rig.getShoulderWorldPoint();
    const angle = radToDeg(
      Math.atan2(pointer.worldY - shoulder.y, pointer.worldX - shoulder.x),
    );

    const rawRecoil = this.recoilProvider?.() ?? 0;
    const recoil = Number.isFinite(rawRecoil) ? rawRecoil : 0;

    this.player.setAim(normalizeAngle(angle + recoil));
  }
}
