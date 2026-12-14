import type Phaser from 'phaser';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { resolveMode, type GameMode } from './shared/routes';
import { App } from './ui/App';
import './index.css';

/**
 * Ponte ui→game canônica (vite.config.ts redireciona o import de PhaserCanvas
 * para cá). O runtime do Phaser entra num chunk separado, carregado apenas
 * quando a rota pede o jogo — a UI não importa `phaser` em tempo de execução.
 */
export async function createGame(
  mode: GameMode,
  parent: HTMLElement,
): Promise<Phaser.Game> {
  const gameModule = await import('./game/main');
  return gameModule.createGame(mode, parent);
}

/**
 * Modos que pedem o runtime do Phaser. Hoje as três rotas públicas (`/`,
 * `/?test=1`, `/?lab=1`) caem aqui; o helper deixa a ponte explícita para que
 * um modo apenas-UI (abrigo/base sem canvas) não pague o custo do jogo.
 */
export function needsGameBundle(mode: GameMode): boolean {
  return mode === 'raid' || mode === 'test' || mode === 'lab' || mode === 'base';
}

/** Bootstrap chamado pelo entry do index.html; guardado para permitir testes Node. */
export function bootstrap(): void {
  const rootElement = document.getElementById('root');

  if (!rootElement) {
    throw new Error('Elemento #root não encontrado em index.html.');
  }

  const mode = resolveMode(window.location.search);

  // Ponte ui→game: o bundle do jogo é solicitado sob demanda conforme a rota,
  // em paralelo ao boot da UI. A falha de carregamento é tratada pela
  // ErrorPanel do PhaserCanvas (que consome o mesmo módulo), evitando uma
  // promise rejeitada sem tratamento aqui.
  if (needsGameBundle(mode)) {
    void import('./game/main').catch(() => undefined);
  }

  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

if (typeof document !== 'undefined') {
  bootstrap();
}
