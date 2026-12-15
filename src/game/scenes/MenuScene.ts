/**
 * WP4.1 — cena "vazia" por trás do Menu Principal.
 *
 * Não roda gameplay: desenha apenas um fundo Noir Industrial sutil e aguarda
 * `cmd:selectSlot` da UI (React nunca acessa a cena diretamente). Ao receber
 * um slot, marca-o como ativo e inicia SEMPRE a `BaseScene`.
 */
import Phaser from 'phaser';
import { gameBus } from '../../shared/gameBus';
import type { SaveSlotId } from '../../shared/persistence';
import { SceneKeys } from '../../shared/routes';
import {
  clearActiveSlot,
  getActiveSlot,
  migrateLegacySaveToSlot1,
  resolveSlotStorage,
  setActiveSlot,
} from '../../shared/saveSlots';

const COLORS = {
  void: 0x080a09,
  rust: 0x6b3a22,
  amber: 0xd9a441,
} as const;

export class MenuScene extends Phaser.Scene {
  private unsubscribe: (() => void) | null = null;

  constructor() {
    super({ key: SceneKeys.Menu });
  }

  create(): void {
    migrateLegacySaveToSlot1(resolveSlotStorage());
    clearActiveSlot();
    gameBus.publishActiveSlot(null);
    gameBus.publishBaseScene({ active: false, prompt: null });
    gameBus.publishUiMode('game');

    this.drawBackdrop();

    this.unsubscribe = gameBus.on('cmd:selectSlot', (payload) => {
      if (payload?.slot) {
        this.startSlot(payload.slot, payload.fresh === true);
      }
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);

    // A UI pode ter selecionado um slot antes do Phaser terminar o boot.
    const pending = getActiveSlot();
    if (pending) {
      this.startSlot(pending);
    }
  }

  private drawBackdrop(): void {
    const { width, height } = this.scale;
    const g = this.add.graphics();
    g.fillStyle(COLORS.void, 1);
    g.fillRect(0, 0, width, height);

    // Painéis industriais muito discretos; o overlay React faz o resto.
    g.fillStyle(0x12100d, 0.55);
    for (let x = 0; x < width; x += 320) {
      g.fillRect(x + 24, 0, 180, height);
    }
    g.lineStyle(2, COLORS.rust, 0.22);
    for (let x = 0; x < width; x += 160) {
      g.lineBetween(x, 0, x, height);
    }
    g.lineStyle(1, COLORS.amber, 0.12);
    g.lineBetween(0, height * 0.72, width, height * 0.72);
    for (let x = 96; x < width; x += 420) {
      g.fillStyle(COLORS.amber, 0.05);
      g.fillCircle(x, height * 0.22, 72);
    }
  }

  private startSlot(slot: SaveSlotId, fresh = false): void {
    setActiveSlot(slot);
    gameBus.publishActiveSlot(slot);
    this.scene.start(SceneKeys.Base, { slot, fresh });
  }

  private cleanup(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
