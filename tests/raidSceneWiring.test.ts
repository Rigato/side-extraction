import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(
  resolve(ROOT, 'src/game/scenes/RaidScene.ts'),
  'utf8',
);

function countOccurrences(needle: string): number {
  return source.split(needle).length - 1;
}

describe('WP4.4/WP4.5 — wiring na RaidScene', () => {
  it('mantém `solids` cheio e um array derivado de raycast com referência estável', () => {
    expect(source).toContain('private raycastSolids: RaycastSolidBounds[] = [];');
    expect(source).toContain('this.raycastSolids = level.raycastSolids;');
    // Campo + create: nenhum outro método troca o array (push/splice preservam a ref).
    expect(countOccurrences('this.raycastSolids =')).toBe(2);
    expect(countOccurrences('this.solids =')).toBe(2);
  });

  it('grapple e projéteis consomem as AABBs finas', () => {
    const grapple = source.indexOf('new GrappleSystem(');
    const raycastArg = source.indexOf('this.raycastSolids,', grapple);
    expect(grapple).toBeGreaterThan(-1);
    expect(raycastArg).toBeGreaterThan(grapple);
    expect(source).toContain('getSolids: () => this.raycastSolids,');
  });

  it('drops usam os sólidos reais do setor (WP4.4)', () => {
    const loot = source.indexOf('new LootSystem({');
    const getSolids = source.indexOf('getSolids: () => this.layout.solids,', loot);
    expect(loot).toBeGreaterThan(-1);
    expect(getSolids).toBeGreaterThan(loot);
    expect(getSolids - loot).toBeLessThan(400);
  });

  it('porta e barricadas espelham remoções no array de raycast', () => {
    expect(source).toContain('this.raycastSolids.push(rect);');
    expect(source).toContain(
      'removeRaycastSolidRefs(this.raycastSolids, [entry.rect]);',
    );
    expect(source).toContain(
      'for (const list of [this.solids, this.raycastSolids, this.aiSolids]) {',
    );
  });
});
