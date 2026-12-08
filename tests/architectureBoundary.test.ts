import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const GAME = join(SRC, 'game');
const MAIN_BRIDGE = join(GAME, 'main.ts');

function walk(dir: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }

  return out;
}

function importSpecifiers(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  const specifiers: string[] = [];
  const fromRegex = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null = fromRegex.exec(source);

  while (match) {
    if (match[1]) {
      specifiers.push(match[1]);
    }
    match = fromRegex.exec(source);
  }

  return specifiers;
}

function resolvesInside(file: string, specifier: string, targetDir: string): boolean {
  if (!specifier.startsWith('.')) {
    return false;
  }

  const resolved = resolve(dirname(file), specifier);
  const rel = relative(targetDir, resolved);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(`..${sep}`);
}

function isBare(specifier: string, pkg: string): boolean {
  return specifier === pkg || specifier.startsWith(`${pkg}/`);
}

describe('fronteiras de arquitetura', () => {
  it('src/shared não importa phaser, react nem src/game', () => {
    const violations: string[] = [];

    for (const file of walk(join(SRC, 'shared'))) {
      for (const specifier of importSpecifiers(file)) {
        if (
          isBare(specifier, 'phaser') ||
          isBare(specifier, 'react') ||
          isBare(specifier, 'react-dom') ||
          resolvesInside(file, specifier, GAME)
        ) {
          violations.push(`${relative(ROOT, file)} -> ${specifier}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('src/ui não importa phaser nem src/game (exceto a ponte main.ts)', () => {
    const violations: string[] = [];

    for (const file of walk(join(SRC, 'ui'))) {
      for (const specifier of importSpecifiers(file)) {
        if (isBare(specifier, 'phaser')) {
          violations.push(`${relative(ROOT, file)} -> ${specifier}`);
          continue;
        }

        if (resolvesInside(file, specifier, GAME)) {
          const resolved = resolve(dirname(file), specifier);
          const isMain = resolved === MAIN_BRIDGE || `${resolved}.ts` === MAIN_BRIDGE;
          if (!isMain) {
            violations.push(`${relative(ROOT, file)} -> ${specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
