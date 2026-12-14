import Phaser from 'phaser';
import { gameBus } from '../shared/gameBus';
import type { GameMode } from '../shared/routes';
import { loadGameData } from './assets/bootstrap';
import { createGameConfig } from './config';
import { startAudioHost, stopAudioHost } from './systems/AudioSystem';

/**
 * Única ponte de criação autorizada para a UI.
 * O catálogo é carregado antes do jogo para a BootScene já receber material pronto.
 */
export async function createGame(
  mode: GameMode,
  parent: HTMLElement,
): Promise<Phaser.Game> {
  gameBus.publishCatalogStatus({
    state: 'loading',
    total: 0,
    loaded: 0,
    fallback: 0,
    failed: 0,
  });

  try {
    const data = await loadGameData();
    // O mixer é único por App Phaser: sobrevive a restarts de cena (Raid →
    // Abrigo → Raid) e é descartado junto com o jogo.
    startAudioHost();
    const game = new Phaser.Game(createGameConfig(parent, { mode, data }));
    game.events.once(Phaser.Core.Events.DESTROY, () => {
      stopAudioHost();
    });
    return game;
  } catch (error) {
    // Sem jogo não há destroy para limpar o mixer.
    stopAudioHost();
    const message = error instanceof Error ? error.message : String(error);
    gameBus.publishCatalogStatus({
      state: 'error',
      total: 0,
      loaded: 0,
      fallback: 0,
      failed: 0,
      error: message,
    });
    throw error;
  }
}
