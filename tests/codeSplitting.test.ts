import { describe, expect, it } from 'vitest';
import { GAME_BRIDGE_ALIAS, resolveManualChunk } from '../vite.config';

describe('code splitting — onda 4F', () => {
  it('mantém o código da aplicação fora dos chunks de vendor', () => {
    expect(resolveManualChunk('/repo/src/main.tsx')).toBeUndefined();
    expect(resolveManualChunk('/repo/src/ui/App.tsx')).toBeUndefined();
    expect(resolveManualChunk('/repo/src/game/main.ts')).toBeUndefined();
    expect(resolveManualChunk('/repo/src/shared/routes.ts')).toBeUndefined();
  });

  it('isola o runtime do Phaser em chunk próprio', () => {
    expect(resolveManualChunk('/repo/node_modules/phaser/src/phaser.js')).toBe('phaser');
    expect(resolveManualChunk('/repo/node_modules/phaser/package.json')).toBe('phaser');
  });

  it('agrupa React, ReactDOM e scheduler no vendor de React', () => {
    expect(resolveManualChunk('/repo/node_modules/react/index.js')).toBe('react-vendor');
    expect(resolveManualChunk('/repo/node_modules/react/jsx-runtime.js')).toBe('react-vendor');
    expect(resolveManualChunk('/repo/node_modules/react-dom/client.js')).toBe('react-vendor');
    expect(resolveManualChunk('/repo/node_modules/scheduler/index.js')).toBe('react-vendor');
  });

  it('não classifica outros vendors', () => {
    expect(resolveManualChunk('/repo/node_modules/zod/index.js')).toBeUndefined();
    expect(resolveManualChunk('/repo/node_modules/@vitejs/plugin-react/index.js')).toBeUndefined();
  });

  it('redireciona apenas a ponte ui→game para o entry', () => {
    expect(GAME_BRIDGE_ALIAS.test('../../game/main')).toBe(true);
    expect(GAME_BRIDGE_ALIAS.test('./game/main')).toBe(false);
    expect(GAME_BRIDGE_ALIAS.test('../game/main')).toBe(false);
    expect(GAME_BRIDGE_ALIAS.test('../../game/config')).toBe(false);
  });
});
