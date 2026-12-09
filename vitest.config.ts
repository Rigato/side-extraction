import { defineConfig } from 'vitest/config';

/**
 * Dois projetos isolados:
 *
 * - `node`: toda a suíte existente (`tests/**\/*.test.ts`), sem React/Phaser —
 *   o ambiente padrão permanece exatamente o de antes da v0.4;
 * - `ui`: testes de componente (`tests/ui/**\/*.test.tsx`) em jsdom, com
 *   Testing Library e cleanup automático (ver `tests/ui/setup.ts`).
 *
 * `npm run test:run` executa os dois numa única passada; `vitest --project ui`
 * roda somente a suíte de componentes.
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['tests/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'ui',
          environment: 'jsdom',
          include: ['tests/ui/**/*.test.tsx'],
          setupFiles: ['./tests/ui/setup.ts'],
        },
      },
    ],
  },
});
