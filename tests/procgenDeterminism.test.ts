import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildSector, buildSectorAttempt } from '../src/shared/procgen/sectorBuilder';
import {
  fnv1a,
  mulberry32,
  seedForAttempt,
  seedForContainer,
  seedForEnemy,
  seedForRoom,
} from '../src/shared/procgen/seedMath';

const SEEDS = Array.from({ length: 24 }, (_, index) => 1 + index * 71);

describe('determinismo do layout', () => {
  it('mesma seed ⇒ layout deep-equal (24 seeds)', () => {
    for (const seed of SEEDS) {
      const first = buildSector(seed);
      const second = buildSector(seed);

      expect(JSON.stringify(second), `seed ${seed}`).toBe(JSON.stringify(first));
      expect(second, `seed ${seed}`).toEqual(first);
    }
  });

  it('mantém a ordem dos arrays estável entre chamadas', () => {
    const seed = 4242;
    const first = buildSector(seed);
    const second = buildSector(seed);

    expect(second.rooms.map((room) => room.id)).toEqual(first.rooms.map((room) => room.id));
    expect(second.rooms.map((room) => room.solids.length)).toEqual(
      first.rooms.map((room) => room.solids.length),
    );
    expect(second.solids.map((solid) => `${solid.x},${solid.y},${solid.tile}`)).toEqual(
      first.solids.map((solid) => `${solid.x},${solid.y},${solid.tile}`),
    );
    expect(second.enemySpawns.map((enemy) => enemy.roomId)).toEqual(
      first.enemySpawns.map((enemy) => enemy.roomId),
    );
    expect(second.containers.map((container) => container.id)).toEqual(
      first.containers.map((container) => container.id),
    );
    expect(second.extractionPoints.map((point) => point.id)).toEqual(
      first.extractionPoints.map((point) => point.id),
    );
  });

  it('não muda de resultado depois de gerar outras seeds (sem estado global)', () => {
    const before = JSON.stringify(buildSector(99));
    for (let seed = 0; seed < 10; seed += 1) {
      buildSector(seed + 500);
    }
    const after = JSON.stringify(buildSector(99));
    expect(after).toBe(before);
  });

  it('seeds diferentes geram layouts diferentes', () => {
    const signatures = new Set(SEEDS.map((seed) => JSON.stringify(buildSector(seed))));
    expect(signatures.size).toBe(SEEDS.length);
  });

  it('ids de container são determinísticos e variam com a seed (BUG #8)', () => {
    const allIds = new Set<string>();
    let total = 0;

    for (const seed of SEEDS) {
      const firstIds = buildSector(seed).containers.map((container) => container.id);
      const secondIds = buildSector(seed).containers.map((container) => container.id);
      expect(secondIds, `seed ${seed}`).toEqual(firstIds);

      for (const id of firstIds) {
        expect(id, `seed ${seed}`).toMatch(/^container-.+-\d+-[0-9a-z]+$/);
        allIds.add(id);
        total += 1;
      }
    }

    // Nenhum container de seeds distintas compartilha o mesmo id (sufixo da
    // seed/contentSeed diferencia runs equivalentes).
    expect(allIds.size).toBe(total);
    const a = buildSector(SEEDS[0]!).containers.map((container) => container.id);
    const b = buildSector(SEEDS[1]!).containers.map((container) => container.id);
    expect(b).not.toEqual(a);
  });

  it('a seed do layout é determinística e uint32', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const layout = buildSector(seed);
      expect(layout.seed).toBe(buildSector(seed).seed);
      expect(layout.seed >>> 0).toBe(layout.seed);
    }
  });

  it('ordem de geração não depende da ordem dos containers/inimigos', () => {
    // Compara duas gerações completas campo a campo além do JSON.
    const a = buildSector(777);
    const b = buildSector(777);

    expect(b.world).toEqual(a.world);
    expect(b.spawn).toEqual(a.spawn);
    expect(b.vaultRoomId).toBe(a.vaultRoomId);
    expect(b.enemySpawns).toEqual(a.enemySpawns);
    expect(b.containers).toEqual(a.containers);
  });

  it('?seed=42 ×2 reproduz frágeis, keycard e porta do cofre', () => {
    const first = buildSector(42);
    const second = buildSector(42);
    expect(second.vaultDoor).toEqual(first.vaultDoor);
    expect(second.containers).toEqual(first.containers);
    expect(second.solids).toEqual(first.solids);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('monta uma tentativa única (sem retentativa) de forma estável', () => {
    const first = buildSectorAttempt(42);
    const second = buildSectorAttempt(42);

    expect(first.seed).toBe(42);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('buildSector(layout.seed) reproduz o mesmo layout (round-trip da seed)', () => {
    for (const seed of SEEDS.slice(0, 12)) {
      const layout = buildSector(seed);
      const again = buildSector(layout.seed);
      expect(JSON.stringify(again), `seed ${seed} -> ${layout.seed}`).toBe(JSON.stringify(layout));
    }
  });
});

describe('seedMath — FNV-1a', () => {
  it('bate com os valores de referência do FNV-1a de 32 bits', () => {
    expect(fnv1a(0, '')).toBe(2166136261);
    expect(fnv1a(0, 'a')).toBe(3826002220);
    expect(fnv1a(42, 'room:main-1')).toBe(3166505829);
    expect(fnv1a(1, 'attempt:1')).toBe(3090770796);
    expect(fnv1a(42, 'container:a')).toBe(1128433667);
    expect(fnv1a(123456789, 'x')).toBe(172226680);
  });

  it('é estável e sensível à seed e ao id', () => {
    expect(fnv1a(7, 'abc')).toBe(fnv1a(7, 'abc'));
    expect(fnv1a(7, 'abc')).not.toBe(fnv1a(8, 'abc'));
    expect(fnv1a(7, 'abc')).not.toBe(fnv1a(7, 'abd'));
    expect(fnv1a(7, '')).not.toBe(fnv1a(8, ''));
  });

  it('sempre devolve uint32', () => {
    for (const seed of [0, 1, 42, 4294967295, 999999]) {
      const value = fnv1a(seed, `id-${seed}`);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffffff);
      expect(value >>> 0).toBe(value);
    }
  });
});

describe('seedMath — seeds derivadas', () => {
  it('deriva seeds estáveis por sala, container e inimigo', () => {
    for (const seed of [0, 1, 42, 999]) {
      expect(seedForRoom(seed, 'main-1')).toBe(seedForRoom(seed, 'main-1'));
      expect(seedForContainer(seed, 'container-x')).toBe(seedForContainer(seed, 'container-x'));
      expect(seedForEnemy(seed, 'main-2:0')).toBe(seedForEnemy(seed, 'main-2:0'));
    }
  });

  it('ids diferentes ⇒ seeds diferentes', () => {
    const seed = 123;
    const rooms = new Set(['main-1', 'main-2', 'main-3'].map((id) => seedForRoom(seed, id)));
    expect(rooms.size).toBe(3);

    const containers = new Set(['a', 'b', 'c'].map((id) => seedForContainer(seed, id)));
    expect(containers.size).toBe(3);

    const enemies = new Set(['a', 'b', 'c'].map((id) => seedForEnemy(seed, id)));
    expect(enemies.size).toBe(3);
  });

  it('categorias não colidem entre si', () => {
    const seed = 55;
    const values = [
      seedForRoom(seed, 'x'),
      seedForContainer(seed, 'x'),
      seedForEnemy(seed, 'x'),
    ];
    expect(new Set(values).size).toBe(3);
  });

  it('seedForAttempt(0) devolve a própria seed; demais derivam', () => {
    expect(seedForAttempt(42, 0)).toBe(42);
    expect(seedForAttempt(42, -1)).toBe(42);
    expect(seedForAttempt(42, 1)).toBe(fnv1a(42, 'attempt:1'));

    const attempts = new Set(Array.from({ length: 64 }, (_, index) => seedForAttempt(42, index)));
    expect(attempts.size).toBe(64);
  });

  it('mulberry32 reexportado é o RNG compartilhado', () => {
    const a = mulberry32(1234);
    const b = mulberry32(1234);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('sem aleatoriedade fora da seed', () => {
  const PROCGen = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    'src',
    'shared',
    'procgen',
  );

  it('nenhum arquivo de src/shared/procgen usa Math.random, Date.now ou crypto', () => {
    const files = readdirSync(PROCGen).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(5);

    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(PROCGen, file), 'utf8');
      if (/Math\.random\s*\(/.test(source)) {
        violations.push(`${file}: Math.random`);
      }
      if (/Date\.now\s*\(/.test(source)) {
        violations.push(`${file}: Date.now`);
      }
      if (/performance\.now\s*\(/.test(source)) {
        violations.push(`${file}: performance.now`);
      }
      if (/\bcrypto\./.test(source)) {
        violations.push(`${file}: crypto`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('nenhum arquivo de src/shared/procgen importa Phaser, React ou src/game', () => {
    const files = readdirSync(PROCGen).filter((name) => name.endsWith('.ts'));
    const violations: string[] = [];

    for (const file of files) {
      const source = readFileSync(join(PROCGen, file), 'utf8');
      if (/(?:from|import)\s*\(?\s*['"](?:phaser|react|react-dom)['"]/.test(source)) {
        violations.push(`${file}: importa Phaser/React`);
      }
      if (/(?:from|import)\s*\(?\s*['"][^'"]*\/game\//.test(source)) {
        violations.push(`${file}: importa src/game`);
      }
    }

    expect(violations).toEqual([]);
  });
});
