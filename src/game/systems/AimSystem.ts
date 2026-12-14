import type Phaser from 'phaser';
import { normalizeAngle, radToDeg } from '../../shared/math';
import type { Player } from '../entities/Player';
import type { GamepadInputReader } from './GamepadSystem';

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
  private gamepad: GamepadInputReader | null = null;
  private wasGamepadAim = false;

  constructor(scene: Phaser.Scene, player: Player) {
    this.scene = scene;
    this.player = player;
  }

  /** Instala/remove o provider de recuo (WP6). `null` restaura a mira base. */
  setRecoilProvider(provider: AimRecoilProvider | null): void {
    this.recoilProvider = provider;
  }

  /** WP3.4: mira 360° do stick direito quando o último input foi gamepad. */
  setGamepadInput(gamepad: GamepadInputReader | null): void {
    this.gamepad = gamepad;
    this.wasGamepadAim = false;
  }

  update(): void {
    let baseAngle: number;
    const gamepad = this.gamepad;
    const padActive = gamepad?.usesGamepadAim() ?? false;

    if (padActive && gamepad) {
      if (!this.wasGamepadAim) {
        const aim = gamepad.getAimState();
        // Botão sem stick (ex.: atirar): preserva a mira atual do mouse em
        // vez de saltar para 0°. Com stick ativo, usa a direção calculada.
        if (!aim.hasInput) {
          gamepad.alignAimAngle(this.player.aimAngle);
        }
      }
      this.wasGamepadAim = true;
      baseAngle = gamepad.getAimState().angleDeg;
    } else {
      this.wasGamepadAim = false;
      const pointer = this.scene.input.activePointer;
      pointer.updateWorldPoint(this.scene.cameras.main);

      const shoulder = this.player.rig.getShoulderWorldPoint();
      baseAngle = radToDeg(
        Math.atan2(pointer.worldY - shoulder.y, pointer.worldX - shoulder.x),
      );
    }

    const rawRecoil = this.recoilProvider?.() ?? 0;
    const recoil = Number.isFinite(rawRecoil) ? rawRecoil : 0;

    this.player.setAim(normalizeAngle(baseAngle + recoil));
  }
}
