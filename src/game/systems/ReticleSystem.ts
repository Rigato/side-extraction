import Phaser from 'phaser';
import { degToRad } from '../../shared/math';
import type { UiMode } from '../../shared/state';
import {
  reticleDistancePx,
  reticleGapPx,
} from '../../shared/weaponMath';
import type { Player } from '../entities/Player';
import type { GamepadInputReader } from './GamepadSystem';

/** Acima do rig (10), do grapple (20) e dos projéteis (12). */
const RETICLE_DEPTH = 1000;
const RETICLE_COLOR = 0xf6e7c8;
const RETICLE_LINE_WIDTH = 1.5;
const RETICLE_ALPHA = 0.95;
const TICK_LENGTH_PX = 9;
const CENTER_DOT_RADIUS = 1.7;

/**
 * Retícula world-space desenhada no ponto de mira real.
 *
 * A origem é o ombro world do rig e a direção é `player.aimAngle`, que já
 * inclui o offset de recuo aplicado pelo AimSystem. A distância até o cursor
 * é clampada (120..420 px) para a retícula não encostar no operador nem sair
 * da área útil. A abertura dos quatro traços acompanha a dispersão atual. O
 * cursor do sistema permanece visível o tempo todo.
 *
 * O sistema não altera o rig nem o ângulo de mira: é somente feedback visual.
 * `update` deve ser chamado em todo frame (inclusive fora do modo jogo) para
 * exibir/esconder a retícula conforme o modo de UI.
 */
export class ReticleSystem {
  private readonly scene: Phaser.Scene;
  private readonly player: Player;
  private readonly uiMode: () => UiMode;
  private readonly getSpreadDeg: () => number;
  private readonly graphics: Phaser.GameObjects.Graphics;
  private gamepad: GamepadInputReader | null = null;
  private destroyed = false;

  constructor(
    scene: Phaser.Scene,
    player: Player,
    uiMode: () => UiMode,
    getSpreadDeg: () => number,
  ) {
    this.scene = scene;
    this.player = player;
    this.uiMode = uiMode;
    this.getSpreadDeg = getSpreadDeg;
    this.graphics = scene.add
      .graphics()
      .setDepth(RETICLE_DEPTH)
      .setVisible(false);

    // Segurança: garante a limpeza do graphics mesmo que a cena seja encerrada
    // sem chamar `destroy` explicitamente.
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    scene.events.once(Phaser.Scenes.Events.DESTROY, this.destroy, this);
  }

  /** WP3.4: usa a distância da retícula assistida do stick direito. */
  setGamepadInput(gamepad: GamepadInputReader | null): void {
    this.gamepad = gamepad;
  }

  update(delta: number): void {
    if (this.destroyed) {
      return;
    }

    const gameplay = this.uiMode() === 'game';

    if (!gameplay) {
      this.graphics.setVisible(false);
      return;
    }

    const shoulder = this.player.rig.getShoulderWorldPoint();
    const pad = this.gamepad;
    const padAim = pad && pad.usesGamepadAim() ? pad.getAimState() : null;
    let distance: number;
    if (padAim) {
      distance = reticleDistancePx(padAim.distancePx);
    } else {
      const pointer = this.scene.input.activePointer;
      pointer.updateWorldPoint(this.scene.cameras.main);
      distance = reticleDistancePx(
        Math.hypot(pointer.worldX - shoulder.x, pointer.worldY - shoulder.y),
      );
    }
    const angle = degToRad(this.player.aimAngle);
    const x = shoulder.x + Math.cos(angle) * distance;
    const y = shoulder.y + Math.sin(angle) * distance;
    const gap = reticleGapPx(this.getSpreadDeg(), distance);

    this.graphics.setVisible(true);
    this.draw(x, y, gap);
    void delta;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.scene.events.off(Phaser.Scenes.Events.SHUTDOWN, this.destroy, this);
    this.scene.events.off(Phaser.Scenes.Events.DESTROY, this.destroy, this);
    this.graphics.destroy();
  }

  /** Quatro traços cardeais, ponto central e abertura = gap em px. */
  private draw(x: number, y: number, gap: number): void {
    const graphics = this.graphics;
    const outer = gap + TICK_LENGTH_PX;

    graphics.clear();
    graphics.lineStyle(RETICLE_LINE_WIDTH, RETICLE_COLOR, RETICLE_ALPHA);
    graphics.beginPath();

    for (let index = 0; index < 4; index += 1) {
      const angle = (index * Math.PI) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      graphics.moveTo(x + cos * gap, y + sin * gap);
      graphics.lineTo(x + cos * outer, y + sin * outer);
    }

    graphics.strokePath();
    graphics.fillStyle(RETICLE_COLOR, 1);
    graphics.fillCircle(x, y, CENTER_DOT_RADIUS);
  }
}
