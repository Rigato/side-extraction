import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../src/game/assets/catalogValidator';

type RawRecord = Record<string, unknown>;

function validEntry(overrides: RawRecord = {}): RawRecord {
  return {
    key: 'char_operator_head',
    category: 'characters',
    path: 'assets/characters/operator/head.png',
    width: 34,
    height: 36,
    pivot: { x: 17, y: 34 },
    sockets: { neck: { x: 17, y: 36 } },
    fallback: { shape: 'rect', color: '#8a8f7a', label: 'HEAD' },
    tags: ['player', 'rig:head'],
    available: false,
    ...overrides,
  };
}

function validCatalog(overrides: RawRecord = {}): RawRecord {
  return {
    version: '0.1.0',
    grid: { tileSize: 48, characterHeight: 144, unit: 'px' },
    assets: { char_operator_head: validEntry() },
    ...overrides,
  };
}

function entryWith(overrides: RawRecord): RawRecord {
  return { assets: { char_operator_head: validEntry(overrides) } };
}

describe('validateCatalog', () => {
  it('aceita um catálogo válido e devolve a estrutura tipada', () => {
    const catalog = validateCatalog(validCatalog());

    expect(catalog.version).toBe('0.1.0');
    expect(catalog.grid).toEqual({ tileSize: 48, characterHeight: 144, unit: 'px' });

    const entry = catalog.assets.char_operator_head;
    expect(entry).toBeDefined();
    expect(entry?.key).toBe('char_operator_head');
    expect(entry?.category).toBe('characters');
    expect(entry?.path).toBe('assets/characters/operator/head.png');
    expect(entry?.width).toBe(34);
    expect(entry?.height).toBe(36);
    expect(entry?.pivot).toEqual({ x: 17, y: 34 });
    expect(entry?.sockets).toEqual({ neck: { x: 17, y: 36 } });
    expect(entry?.fallback).toEqual({ shape: 'rect', color: '#8a8f7a', label: 'HEAD' });
    expect(entry?.tags).toEqual(['player', 'rig:head']);
    expect(entry?.available).toBe(false);
  });

  it('aceita pivot/sockets fracionários, sockets vazios e tags vazias', () => {
    const catalog = validateCatalog(
      validCatalog({
        assets: {
          char_operator_leg_lower: validEntry({
            key: 'char_operator_leg_lower',
            width: 15,
            height: 32,
            pivot: { x: 7.5, y: 2 },
            sockets: {},
            fallback: { shape: 'capsule', color: '#3f473b' },
            tags: [],
            available: true,
          }),
        },
      }),
    );

    const entry = catalog.assets.char_operator_leg_lower;
    expect(entry?.pivot).toEqual({ x: 7.5, y: 2 });
    expect(entry?.sockets).toEqual({});
    expect(entry?.available).toBe(true);
  });

  it('valida o JSON real: available:true implica PNG existente no path declarado', () => {
    const raw: unknown = JSON.parse(
      readFileSync(new URL('../public/assets/asset_catalog.json', import.meta.url), 'utf8'),
    );
    const catalog = validateCatalog(raw);

    // Contrato durável do rig Chibi 1.6H: as 3 peças canônicas do operador
    // mais a mochila compartilhada continuam presentes; as armas/tiles/props
    // seguem obrigatórios.
    const canonicalKeys = [
      'char_operator_body',
      'char_operator_foot',
      'char_operator_hand',
      'char_operator_backpack',
      'weapon_smg',
      'tile_industrial_floor',
      'tile_industrial_wall',
      'tile_metal_platform',
      'prop_crate',
    ] as const;
    for (const key of canonicalKeys) {
      expect(catalog.assets[key], `entrada canônica "${key}"`).toBeDefined();
    }
    expect(Object.keys(catalog.assets).length).toBeGreaterThanOrEqual(12);
    // As armas do lote 1 também precisam estar integradas para o mount consumir.
    for (const key of ['weapon_pistol', 'weapon_shotgun'] as const) {
      expect(catalog.assets[key], `entrada de arma "${key}"`).toBeDefined();
      expect(catalog.assets[key]?.available).toBe(true);
    }
    // Contrato do AGENTS.md (fronteira Antigravity): `available:true` só quando
    // o PNG final existe no `path` declarado (relativo a `public/`).
    for (const entry of Object.values(catalog.assets)) {
      if (entry.available) {
        const png = new URL(`../public/${entry.path}`, import.meta.url);
        expect(existsSync(png)).toBe(true);
      }
    }
  });

  it('rejeita raiz que não é objeto', () => {
    expect(() => validateCatalog(null)).toThrow('catálogo: deve ser um objeto');
    expect(() => validateCatalog([])).toThrow('catálogo: deve ser um objeto');
    expect(() => validateCatalog('catálogo')).toThrow('catálogo: deve ser um objeto');
  });

  it('rejeita version e grid inválidos', () => {
    expect(() => validateCatalog(validCatalog({ version: 1 }))).toThrow(
      'version: deve ser uma string',
    );
    expect(() => validateCatalog(validCatalog({ version: '   ' }))).toThrow(
      'version: não pode ser vazia',
    );
    expect(() => validateCatalog(validCatalog({ grid: { tileSize: 0, characterHeight: 144, unit: 'px' } }))).toThrow(
      'grid.tileSize: deve ser um inteiro positivo',
    );
    expect(() =>
      validateCatalog(validCatalog({ grid: { tileSize: 48, characterHeight: 4.5, unit: 'px' } })),
    ).toThrow('grid.characterHeight: deve ser um inteiro positivo');
    expect(() =>
      validateCatalog(validCatalog({ grid: { tileSize: 48, characterHeight: 144, unit: 'em' } })),
    ).toThrow('grid.unit: deve ser "px"');
  });

  it('rejeita catálogo sem assets', () => {
    expect(() => validateCatalog(validCatalog({ assets: {} }))).toThrow(
      'assets: deve conter ao menos uma entrada',
    );
  });

  it('rejeita key diferente da chave do mapa', () => {
    expect(() => validateCatalog(validCatalog({ assets: { outra_chave: validEntry() } }))).toThrow(
      'assets.outra_chave.key: deve ser igual à chave "outra_chave"',
    );
  });

  it('rejeita categoria fora do enum', () => {
    expect(() => validateCatalog(validCatalog(entryWith({ category: 'enemies' })))).toThrow(
      'assets.char_operator_head.category: deve ser uma destas categorias',
    );
  });

  it('rejeita path absoluto, com .. ou sem .png', () => {
    expect(() => validateCatalog(validCatalog(entryWith({ path: '/assets/head.png' })))).toThrow(
      'assets.char_operator_head.path: não pode começar com "/"',
    );
    expect(() =>
      validateCatalog(validCatalog(entryWith({ path: 'assets/../head.png' }))),
    ).toThrow('assets.char_operator_head.path: não pode conter ".."');
    expect(() => validateCatalog(validCatalog(entryWith({ path: 'assets/head.webp' })))).toThrow(
      'assets.char_operator_head.path: deve terminar em ".png"',
    );
  });

  it('rejeita width/height não inteiros ou não positivos', () => {
    expect(() => validateCatalog(validCatalog(entryWith({ width: 0 })))).toThrow(
      'assets.char_operator_head.width: deve ser um inteiro positivo',
    );
    expect(() => validateCatalog(validCatalog(entryWith({ height: 3.2 })))).toThrow(
      'assets.char_operator_head.height: deve ser um inteiro positivo',
    );
    expect(() => validateCatalog(validCatalog(entryWith({ width: '34' })))).toThrow(
      'assets.char_operator_head.width: deve ser um inteiro positivo',
    );
  });

  it('rejeita pivot fora dos limites e com o caminho do campo na mensagem', () => {
    expect(() =>
      validateCatalog(validCatalog(entryWith({ pivot: { x: 35, y: 10 } }))),
    ).toThrow('assets.char_operator_head.pivot.x: deve estar entre 0 e width');
    expect(() =>
      validateCatalog(validCatalog(entryWith({ pivot: { x: 10, y: -1 } }))),
    ).toThrow('assets.char_operator_head.pivot.y: deve estar entre 0 e height');
    expect(() =>
      validateCatalog(validCatalog(entryWith({ pivot: { y: 10 } }))),
    ).toThrow('assets.char_operator_head.pivot.x: deve ser um número finito');
  });

  it('rejeita sockets inválidos', () => {
    expect(() => validateCatalog(validCatalog(entryWith({ sockets: [] })))).toThrow(
      'assets.char_operator_head.sockets: deve ser um objeto',
    );
    expect(() =>
      validateCatalog(validCatalog(entryWith({ sockets: { '': { x: 1, y: 1 } } }))),
    ).toThrow('assets.char_operator_head.sockets: nomes de socket não podem ser vazios');
    expect(() =>
      validateCatalog(validCatalog(entryWith({ sockets: { neck: { x: 17, y: 37 } } }))),
    ).toThrow('assets.char_operator_head.sockets.neck.y: deve estar entre 0 e height');
  });

  it('rejeita fallback com shape/cor/label inválidos', () => {
    expect(() =>
      validateCatalog(validCatalog(entryWith({ fallback: { shape: 'triangle', color: '#8a8f7a' } }))),
    ).toThrow('assets.char_operator_head.fallback.shape: deve ser uma destas formas');
    expect(() =>
      validateCatalog(validCatalog(entryWith({ fallback: { shape: 'rect', color: '8a8f7a' } }))),
    ).toThrow('assets.char_operator_head.fallback.color: deve estar no formato "#RRGGBB"');
    expect(() =>
      validateCatalog(
        validCatalog(entryWith({ fallback: { shape: 'rect', color: '#8a8f7a', label: 3 } })),
      ),
    ).toThrow('assets.char_operator_head.fallback.label: deve ser uma string');
  });

  it('rejeita available ausente ou não booleano', () => {
    const missing: RawRecord = validEntry();
    delete missing['available'];

    expect(() => validateCatalog(validCatalog({ assets: { char_operator_head: missing } }))).toThrow(
      'assets.char_operator_head.available: deve ser um boolean',
    );
    expect(() => validateCatalog(validCatalog(entryWith({ available: 'false' })))).toThrow(
      'assets.char_operator_head.available: deve ser um boolean',
    );
  });

  it('rejeita tags que não são array de strings', () => {
    expect(() => validateCatalog(validCatalog(entryWith({ tags: 'player' })))).toThrow(
      'assets.char_operator_head.tags: deve ser um array de strings',
    );
    expect(() => validateCatalog(validCatalog(entryWith({ tags: ['player', 7] })))).toThrow(
      'assets.char_operator_head.tags[1]: deve ser uma string',
    );
  });

  it('aceita pixelDensity positivo e o preserva na entrada tipada', () => {
    const catalog = validateCatalog(validCatalog(entryWith({ pixelDensity: 3 })));

    expect(catalog.assets.char_operator_head?.pixelDensity).toBe(3);
  });

  it('omite pixelDensity quando ausente (retrocompatível com 1×)', () => {
    const catalog = validateCatalog(validCatalog());

    expect(catalog.assets.char_operator_head?.pixelDensity).toBeUndefined();
  });

  it('rejeita pixelDensity zero, negativo, NaN ou não numérico', () => {
    for (const value of [0, -1, Number.NaN, '3']) {
      expect(() =>
        validateCatalog(validCatalog(entryWith({ pixelDensity: value }))),
      ).toThrow('assets.char_operator_head.pixelDensity: deve ser um número positivo');
    }
  });
});
