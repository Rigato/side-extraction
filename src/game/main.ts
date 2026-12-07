import Phaser from 'phaser';
import { gameBus } from '../shared/gameBus';
import type { GameMode } from '../shared/routes';
import { loadGameData } from './assets/bootstrap';
import { createGameConfig } from './config';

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
    return new Phaser.Game(createGameConfig(parent, { mode, data }));
  } catch (error) {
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
