/**
 * Regressão v0.5: caixas de loot são atravessáveis por projéteis.
 *
 * A varredura pura (`sweepProjectile`) usa só o terreno/paredes/portas. As
 * cenas não podem empilhar `container.bounds` (nem o caixote decorativo da
 * sala de teste) em `solids`/`aiSolids`; estes testes travam esse contrato
 * sem carregar Phaser em Node.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { RectLike } from '../src/shared/combat';
import { sweepProjectile } from '../src/shared/weaponMath';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Caixa 48×48 de loot (mesmas dimensões de `CONTAINER_SIZE`). */
const CONTAINER_BOX: RectLike = { x: 200, y: 100, width: 48, height: 48 };
const WALL_BEHIND: RectLike = { x: 500, y: 60, width: 48, height: 120 };
const WALL_BEFORE: RectLike = { x: 120, y: 60, width: 24, height: 120 };

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
}

function methodBody(source: string, signature: string): string {
  const start = source.indexOf(signature);
  expect(start, `assinatura ausente: ${signature}`).toBeGreaterThanOrEqual(0);
  const open = source.indexOf('{', start);
  expect(open, `corpo ausente: ${signature}`).toBeGreaterThanOrEqual(0);

  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(open, index + 1);
      }
    }
  }

  throw new Error(`corpo não fechado: ${signature}`);
}

function sceneSource(relativePath: string): string {
  return readFileSync(`${ROOT}${relativePath}`, 'utf8');
}

describe('projétil × caixa de loot', () => {
  it('atravessa a caixa e para na parede atrás', () => {
    // Sólidos de terreno: só a parede; a caixa não está na lista.
    const result = sweepProjectile(
      { x: 100, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      { x: 700, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      [WALL_BEHIND],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(WALL_BEHIND.x, 10);
  });

  it('continua parando quando a parede está antes da caixa', () => {
    const result = sweepProjectile(
      { x: 60, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      { x: 700, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      [WALL_BEFORE, WALL_BEHIND],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(WALL_BEFORE.x, 10);
  });

  it('o cenário de regressão seria barrado se a caixa entrasse em solids', () => {
    const result = sweepProjectile(
      { x: 100, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      { x: 700, y: CONTAINER_BOX.y + CONTAINER_BOX.height / 2 },
      [CONTAINER_BOX, WALL_BEHIND],
      [],
    );

    expect(result.hit).toBe('solid');
    expect(result.x).toBeCloseTo(CONTAINER_BOX.x, 10);
  });
});

describe('cenas não tratam caixas como sólidos de projétil', () => {
  const scenes = [
    {
      name: 'RaidScene',
      path: '/src/game/scenes/RaidScene.ts',
      create: 'private createContainers(',
    },
    {
      name: 'TestRoomScene',
      path: '/src/game/scenes/TestRoomScene.ts',
      create: 'private createContainers(',
    },
  ] as const;

  for (const scene of scenes) {
    it(`${scene.name}.createContainers não empilha bounds em solids/aiSolids`, () => {
      const source = stripComments(sceneSource(scene.path));
      const body = methodBody(source, scene.create);

      expect(body).not.toMatch(/\.(?:solids|aiSolids)\.push\s*\(/);
      expect(body).not.toMatch(/container\.bounds/);
    });

    it(`${scene.name} usa apenas a lista de terreno em getSolids`, () => {
      const source = stripComments(sceneSource(scene.path));
      const callbacks = [
        ...source.matchAll(/getSolids\s*:\s*\(\)\s*=>\s*this\.(\w+)/g),
      ].map((match) => match[1] ?? '');

      expect(callbacks.length).toBeGreaterThan(0);
      // WP4.4/4.5: além de `solids`, o raycast de projéteis usa `raycastSolids`
      // (AABBs finos das plataformas) e o assentamento de drops usa
      // `layout.solids`. Todas são listas de terreno — nunca bounds de caixa.
      const terrainGetters = new Set(['solids', 'raycastSolids', 'layout']);
      for (const callback of callbacks) {
        expect(terrainGetters.has(callback), `getter inesperado: ${callback}`).toBe(true);
        expect(callback).not.toMatch(/container|bounds/i);
      }
      // As listas de terreno não podem ganhar bounds de container em outro ponto.
      const pushed = [
        ...source.matchAll(/this\.(?:solids|raycastSolids)\.push\s*\(([^)]*)\)/g),
      ].map((match) => match[1] ?? '');
      for (const value of pushed) {
        expect(value).not.toMatch(/container|bounds/i);
      }
    });
  }

  it('TestRoomScene.createCrate não adiciona AABB do caixote aos sólidos', () => {
    const source = stripComments(
      sceneSource('/src/game/scenes/TestRoomScene.ts'),
    );
    const body = methodBody(source, 'private createCrate(');

    expect(body).not.toMatch(/\.(?:solids|aiSolids)\.push\s*\(/);
    expect(body).not.toMatch(/Phaser\.Geom\.Rectangle/);
  });
});
