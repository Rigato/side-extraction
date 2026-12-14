/**
 * Cliques/arrastes da UI como `audio:sfx` no GameBus.
 *
 * A UI não importa o `AudioSystem` (fronteira do AGENTS.md): ela só publica o
 * pedido tipado e o mixer do Phaser decide se há contexto/volume para tocar.
 * Chamar sem mixer é um no-op.
 */
import type { SfxKey } from '../../shared/audio';
import { gameBus } from '../../shared/gameBus';

export function emitUiSfx(key: SfxKey, volume = 1): void {
  gameBus.emit('audio:sfx', { key, volume });
}

export function emitUiClick(volume = 0.75): void {
  emitUiSfx('ui_click', volume);
}
