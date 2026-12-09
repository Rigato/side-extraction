import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const MAIN_ENTRY = fileURLToPath(new URL('./src/main.tsx', import.meta.url));

/** Especificador da ponte ui→game que é redirecionado para o entry. */
export const GAME_BRIDGE_ALIAS = /^\.\.\/\.\.\/game\/main$/;

/**
 * Separa os vendors do código da aplicação para que o boot da UI (React + um
 * único chunk de aplicação) não precise avaliar o runtime inteiro do Phaser.
 * O Phaser 3.90 é distribuído como um módulo monolítico (~1,4 MB minificado),
 * impossível de fatiar com manualChunks — por isso o limite de aviso é
 * justificado abaixo, em vez de silenciado globalmente sem explicação.
 */
export function resolveManualChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) {
    return undefined;
  }

  if (id.includes('/node_modules/phaser/')) {
    return 'phaser';
  }

  if (
    id.includes('/node_modules/react/') ||
    id.includes('/node_modules/react-dom/') ||
    id.includes('/node_modules/scheduler/')
  ) {
    return 'react-vendor';
  }

  return undefined;
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // A ponte ui→game passa a residir no entry (src/main.tsx), que carrega
      // o jogo com import() dinâmico. Nenhum arquivo de src/ui/** é alterado.
      { find: GAME_BRIDGE_ALIAS, replacement: MAIN_ENTRY },
    ],
  },
  build: {
    target: 'es2022',
    // Único chunk acima do padrão: o vendor Phaser, monolítico por construção.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: resolveManualChunk,
      },
    },
  },
});
