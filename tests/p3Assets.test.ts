/**
 * Auditoria forward-compatible das 24 chaves P3 (WP3.1–WP3.4).
 *
 * O lote P3 já foi publicado: com P4, os 2 ícones P5.3, o ícone P5.9 e o lote
 * P5.11 o catálogo real tem 211 entradas (202 HD 3× + 9 texturas 1×). As 24 chaves P3 são auditadas no ramo `PRESENTE`
 * (available/density/dims/pivot/path/PNG físico); o ramo `AUSENTE` permanece
 * disponível para o caso de um checkout parcial, sem `it.skip`. A disponibilidade
 * das 14 chaves P4 também é conferida aqui (contrato em `p4Contract.ts`).
 *
 * Nenhuma arte é alterada: somente leitura de `public/assets/asset_catalog.json`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import {
  addBaseSprite,
  addBaseTileSprite,
  resolveBaseAsset,
  type ResolvedBaseAsset,
} from '../src/game/scenes/baseAssets';
import {
  BASE_SCENE_ASSET_SPECS,
  baseAssetOrigin,
} from '../src/shared/baseSceneMath';
import { SKILL_BRANCHES } from '../src/shared/skills';
import { CATALOG_ICON_KEYS } from '../src/ui/components/CraftIcons';
import { ITEM_ASSET_MAP } from '../src/ui/inventory/itemAssetMap';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import {
  EXPECTED_CATALOG_HD3,
  EXPECTED_CATALOG_LEGACY_1X,
  EXPECTED_CATALOG_TOTAL,
  P3_KEYS,
  P3_SCENE_KEYS,
  P3_UI_KEYS,
  p3SyntheticCatalog,
  type ExpectedP3,
} from './p3Contract';
import { P4_KEYS } from './p4Contract';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAW: unknown = JSON.parse(
  readFileSync(join(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
);
const catalog: AssetCatalog = validateCatalog(RAW);

const PRESENT: readonly ExpectedP3[] = P3_KEYS.filter((expected) =>
  Boolean(catalog.assets[expected.key]),
);
const ABSENT: readonly ExpectedP3[] = P3_KEYS.filter(
  (expected) => !catalog.assets[expected.key],
);

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset P3 ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset P3 ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Lê IHDR do PNG direto do cabeçalho (sem dependências externas). */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(ROOT, 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * Dublê local do frame: só expomos o que a lógica de escala lê. O frame real
 * do Phaser não tem `x`/`y` públicos, então o cast para `Phaser.Textures.Frame`
 * acontece apenas na borda da cena fake (`getFrame`).
 */
interface FakeFrame {
  readonly width: number;
  readonly height: number;
  readonly cutX?: number;
  readonly cutY?: number;
}

/** Vetor 2D do dublê de GameObject (origem/escala), distinto de `FakeFrame`. */
interface FakeVec2 {
  x: number;
  y: number;
}

interface FakeSceneResult {
  readonly scene: Phaser.Scene;
  readonly generated: Array<{ key: string; width: number; height: number }>;
}

/**
 * Cena Phaser mínima: registra frames já carregados e captura as texturas
 * geradas pelo fallback (`createLocalFallbackTexture`/`createFallbackTexture`).
 */
function fakeTextureScene(frames: Map<string, FakeFrame>): FakeSceneResult {
  const generated: Array<{ key: string; width: number; height: number }> = [];
  const graphics = () => {
    const go: Record<string, unknown> = {};
    for (const method of [
      'clear',
      'setVisible',
      'setPosition',
      'setAlpha',
      'fillStyle',
      'fillRect',
      'lineStyle',
      'strokeRect',
      'lineBetween',
      'fillCircle',
      'strokeCircle',
      'fillEllipse',
      'fillRoundedRect',
      'strokeRoundedRect',
      'fillTriangle',
    ]) {
      go[method] = () => go;
    }
    go.generateTexture = (key: string, width: number, height: number) => {
      generated.push({ key, width, height });
      frames.set(key, { width, height });
      return go;
    };
    go.destroy = () => undefined;
    return go;
  };
  const scene = {
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) =>
        (frames.get(key) ?? null) as unknown as Phaser.Textures.Frame | null,
    },
    make: {
      graphics: (_config: unknown, _fromManager?: boolean) => graphics(),
    },
  } as unknown as Phaser.Scene;
  return { scene, generated };
}

interface AddedObject {
  key: string;
  origin: FakeVec2;
  scale: FakeVec2;
}

/** Cena fake com `scene.add.image/tileSprite` para exercitar as cenas P3. */
function fakeSceneWithAdd(frames: Map<string, FakeFrame>) {
  const base = fakeTextureScene(frames);
  const added: AddedObject[] = [];
  const gameObject = (key: string) => {
    const object: AddedObject & {
      setOrigin(x: number, y: number): unknown;
      setScale(x: number, y: number): unknown;
      setTileScale(x: number, y: number): unknown;
    } = {
      key,
      origin: { x: 0, y: 0 },
      scale: { x: 1, y: 1 },
      setOrigin(x, y) {
        object.origin = { x, y };
        return object;
      },
      setScale(x, y) {
        object.scale = { x, y };
        return object;
      },
      setTileScale(x, y) {
        object.scale = { x, y };
        return object;
      },
    };
    added.push(object);
    return object;
  };
  const scene = Object.assign(base.scene, {
    add: {
      image: (_x: number, _y: number, key: string) => gameObject(key),
      tileSprite: (
        _x: number,
        _y: number,
        _width: number,
        _height: number,
        key: string,
      ) => gameObject(key),
    },
  }) as unknown as Phaser.Scene;
  return { scene, added };
}

describe('P3 — invariante do catálogo real e contrato das 24 chaves', () => {
  it('validateCatalog OK: 211 entradas = 202 HD 3× + 9 legadas 1×, todas available', () => {
    const entries = Object.values(catalog.assets);
    const total = entries.length;
    const hd3 = entries.filter((entry) => entry.pixelDensity === 3).length;
    const legacy = entries.filter(
      (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
    ).length;

    expect(total).toBe(EXPECTED_CATALOG_TOTAL);
    expect(hd3).toBe(EXPECTED_CATALOG_HD3);
    expect(legacy).toBe(EXPECTED_CATALOG_LEGACY_1X);
    expect(total).toBe(hd3 + legacy);
    for (const entry of entries) {
      expect(
        entry.pixelDensity === undefined ||
          entry.pixelDensity === 1 ||
          entry.pixelDensity === 3,
        `pixelDensity inesperado em ${entry.key}`,
      ).toBe(true);
      expect(entry.available, `available inesperado em ${entry.key}`).toBe(true);
    }
  });

  it('as 24 chaves P3 e as 14 chaves P4 estão publicadas com available:true', () => {
    const total = Object.keys(catalog.assets).length;
    expect(total).toBe(EXPECTED_CATALOG_TOTAL);
    expect(P3_KEYS).toHaveLength(24);
    expect(new Set(P3_KEYS.map((expected) => expected.key)).size).toBe(24);
    expect(PRESENT.length + ABSENT.length).toBe(24);
    expect(P4_KEYS).toHaveLength(14);
    for (const expected of P4_KEYS) {
      expect(catalog.assets[expected.key]?.available, expected.key).toBe(true);
    }

    if (total >= 184) {
      expect(PRESENT, 'catálogo com 184+ entradas deve conter as 24 chaves P3').toHaveLength(24);
      for (const expected of P3_KEYS) {
        expect(catalog.assets[expected.key]?.available, expected.key).toBe(true);
      }
    } else {
      expect(PRESENT.length).toBeLessThan(24);
      // Checkout parcial: cada chave ausente tem fallback declarado.
      for (const expected of ABSENT) {
        expect(expected.fallback, expected.key).toBeTruthy();
      }
    }
  });

  it('as 8 chaves de UI têm dono declarado no código (CatalogIcon/ItemIcon/NpcPortrait)', () => {
    expect(P3_UI_KEYS).toHaveLength(8);
    expect(CATALOG_ICON_KEYS.quickStack).toBe('icon_quick_stack');
    expect(SKILL_BRANCHES.map((branch) => branch.icon).sort()).toEqual([
      'icon_skill_combat',
      'icon_skill_logistics',
      'icon_skill_survival',
    ]);
    expect(ITEM_ASSET_MAP.item_arena_pass).toMatchObject({
      defId: 'item_arena_pass',
      key: 'icon_arena_pass',
      path: 'assets/ui/icons/icon_arena_pass.png',
    });
    for (const expected of P3_UI_KEYS) {
      expect(
        ['npcPortrait', 'catalogIcon', 'itemIcon'],
        `${expected.key} sem dono de fallback`,
      ).toContain(expected.fallback);
    }
  });
});

describe.each(
  PRESENT.map((expected) => ({
    label: `${expected.key} — RAMO PRESENTE no catálogo (HD 3×)`,
    expected,
  })),
)('$label', ({ expected }) => {
  it('available/density/dimensão/pivot/categoria/path e PNG físico 3×', () => {
    const entry = entryOf(expected.key);
    expect(entry.key, expected.key).toBe(expected.key);
    expect(entry.available, expected.key).toBe(true);
    expect(entry.pixelDensity, expected.key).toBe(3);
    expect(entry.width, expected.key).toBe(expected.width);
    expect(entry.height, expected.key).toBe(expected.height);
    expect(entry.pivot, expected.key).toEqual(expected.pivot);
    expect(entry.category, expected.key).toBe(expected.category);
    expect(entry.path, expected.key).toMatch(/^assets\/[a-zA-Z0-9_/-]+\.png$/);
    expect(entry.path, expected.key).not.toContain('..');

    const physical = pngSize(entry.path);
    expect(physical.width, `largura física de ${expected.key}`).toBe(expected.width * 3);
    expect(physical.height, `altura física de ${expected.key}`).toBe(expected.height * 3);
  });

  it('escala e origem vêm do catálogo (1/3 + pivot/tamanho lógico)', () => {
    const entry = entryOf(expected.key);
    const physical = pngSize(entry.path);

    expect(catalogPivotOrigin(entry), expected.key).toEqual(expected.origin);
    const beforeLoad = getCatalogDisplayScale(
      fakeTextureScene(new Map<string, FakeFrame>()).scene,
      entry,
    );
    expect(beforeLoad.x, expected.key).toBeCloseTo(1 / 3, 10);
    expect(beforeLoad.y, expected.key).toBeCloseTo(1 / 3, 10);

    const loaded = fakeTextureScene(new Map([[entry.key, physical]]));
    const scale = getCatalogDisplayScale(loaded.scene, entry);
    expect(scale.x, expected.key).toBeCloseTo(1 / 3, 10);
    expect(scale.y, expected.key).toBeCloseTo(1 / 3, 10);
    expect(scale.x * physical.width, expected.key).toBeCloseTo(expected.width, 10);
    expect(scale.y * physical.height, expected.key).toBeCloseTo(expected.height, 10);
  });

  it('cena Phaser consome a entrada publicada', () => {
    if (expected.fallback !== 'baseSceneSpec') {
      // Chave de UI: coberta por tests/ui/P3Fallbacks.test.tsx e demais UI tests.
      expect(P3_UI_KEYS.some((entry) => entry.key === expected.key)).toBe(true);
      return;
    }
    const entry = entryOf(expected.key);
    const physical = pngSize(entry.path);
    const { scene } = fakeTextureScene(new Map([[entry.key, physical]]));
    const resolved = resolveBaseAsset(scene, catalog, expected.key);
    expect(resolved.key, expected.key).toBe(entry.key);
    expect(resolved.scaleX, expected.key).toBeCloseTo(1 / 3, 10);
    expect(resolved.scaleY, expected.key).toBeCloseTo(1 / 3, 10);
    expect(resolved.originX, expected.key).toBeCloseTo(expected.origin.x, 10);
    expect(resolved.originY, expected.key).toBeCloseTo(expected.origin.y, 10);
  });
});

describe.each(
  ABSENT.map((expected) => ({
    label: `${expected.key} — RAMO AUSENTE no catálogo → fallback ${expected.fallback}`,
    expected,
  })),
)('$label', ({ expected }) => {
  it('fallback resolve sem lançar e preserva dimensões/pivô lógicos', () => {
    expect(catalog.assets[expected.key]).toBeUndefined();

    if (expected.fallback === 'baseSceneSpec') {
      const spec = BASE_SCENE_ASSET_SPECS[expected.key];
      expect(spec, `spec local de ${expected.key}`).toBeDefined();
      if (!spec) {
        return;
      }
      expect(spec.width, expected.key).toBe(expected.width);
      expect(spec.height, expected.key).toBe(expected.height);
      expect(spec.pivot, expected.key).toEqual(expected.pivot);
      expect(baseAssetOrigin(spec), expected.key).toEqual(expected.origin);

      const { scene, generated } = fakeTextureScene(new Map<string, FakeFrame>());
      // Chamada encapsulada em função tipada: evita o narrowing para `never`
      // que o `expect(...).not.toThrow()` faria sobre uma variável `let`.
      const resolve = (): ResolvedBaseAsset =>
        resolveBaseAsset(scene, catalog, expected.key);
      expect(resolve, expected.key).not.toThrow();
      const resolved: ResolvedBaseAsset = resolve();
      expect(resolved.key, expected.key).toBe(expected.key);
      expect(resolved.originX, expected.key).toBeCloseTo(expected.origin.x, 10);
      expect(resolved.originY, expected.key).toBeCloseTo(expected.origin.y, 10);
      expect(resolved.scaleX, expected.key).toBe(1);
      expect(resolved.scaleY, expected.key).toBe(1);
      expect(generated, expected.key).toContainEqual({
        key: expected.key,
        width: expected.width,
        height: expected.height,
      });
      return;
    }

    // Chaves de UI não passam por BASE_SCENE_ASSET_SPECS: o fallback é SVG e
    // é renderizado nos testes `tests/ui/**` com o catálogo sem a chave.
    expect(P3_UI_KEYS.some((entry) => entry.key === expected.key)).toBe(true);
    expect(['npcPortrait', 'catalogIcon', 'itemIcon'], expected.key).toContain(
      expected.fallback,
    );
    expect(BASE_SCENE_ASSET_SPECS[expected.key], expected.key).toBeUndefined();
  });
});

describe('P3 — forward compatibility quando o lote de arte for publicado', () => {
  it('as 24 chaves sintéticas são consumidas automaticamente com escala 1/3', () => {
    const future = p3SyntheticCatalog(catalog);
    for (const expected of P3_KEYS) {
      const entry = future.assets[expected.key]!;
      const frame = {
        width: expected.width * 3,
        height: expected.height * 3,
      };
      const { scene } = fakeTextureScene(new Map([[entry.key, frame]]));

      expect(entry.available, expected.key).toBe(true);
      expect(catalogPivotOrigin(entry), expected.key).toEqual(expected.origin);
      const scale = getCatalogDisplayScale(scene, entry);
      expect(scale.x, expected.key).toBeCloseTo(1 / 3, 10);
      expect(scale.y, expected.key).toBeCloseTo(1 / 3, 10);

      if (expected.fallback === 'baseSceneSpec') {
        const resolved = resolveBaseAsset(scene, future, expected.key);
        expect(resolved.key, expected.key).toBe(entry.key);
        expect(resolved.scaleX, expected.key).toBeCloseTo(1 / 3, 10);
        expect(resolved.originX, expected.key).toBeCloseTo(expected.origin.x, 10);
        expect(resolved.originY, expected.key).toBeCloseTo(expected.origin.y, 10);
      }
    }
  });

  it('BaseScene/ArenaScene: addBaseSprite/addBaseTileSprite cobrem as 16 chaves nos dois ramos', () => {
    expect(P3_SCENE_KEYS).toHaveLength(16);

    // Ramo ausente (hoje): fallback geométrico 1× sem lançar.
    const absent = fakeSceneWithAdd(new Map<string, FakeFrame>());
    for (const expected of P3_SCENE_KEYS) {
      expect(() =>
        addBaseSprite(absent.scene, catalog, expected.key, 0, 0),
      ).not.toThrow();
      expect(() =>
        addBaseTileSprite(absent.scene, catalog, expected.key, 0, 0, 48, 48),
      ).not.toThrow();
    }
    expect(absent.added).toHaveLength(P3_SCENE_KEYS.length * 2);
    for (const object of absent.added) {
      expect(object.scale).toEqual({ x: 1, y: 1 });
    }

    // Ramo publicado (futuro): origem/escala vêm do catálogo (1/3).
    const future = p3SyntheticCatalog(catalog);
    const frames = new Map(
      P3_SCENE_KEYS.map((expected) => [
        expected.key,
        { width: expected.width * 3, height: expected.height * 3 },
      ]),
    );
    const published = fakeSceneWithAdd(frames);
    for (const expected of P3_SCENE_KEYS) {
      addBaseSprite(published.scene, future, expected.key, 0, 0);
      addBaseTileSprite(
        published.scene,
        future,
        expected.key,
        0,
        0,
        expected.width,
        expected.height,
      );
    }
    for (const expected of P3_SCENE_KEYS) {
      // O primeiro objeto desta chave é o `addBaseSprite` (o segundo é o
      // TileSprite, cuja origem é fixada em 0,0 por contrato).
      const sprite = published.added.find((object) => object.key === expected.key)!;
      expect(sprite.scale.x, expected.key).toBeCloseTo(1 / 3, 10);
      expect(sprite.scale.y, expected.key).toBeCloseTo(1 / 3, 10);
      expect(sprite.origin.x, expected.key).toBeCloseTo(expected.origin.x, 10);
      expect(sprite.origin.y, expected.key).toBeCloseTo(expected.origin.y, 10);
    }
  });
});

describe('P5.3 — ícones HD 3× das mochilas publicados no catálogo real', () => {
  const P53_ICONS = [
    ['icon_backpack_pouch', 'assets/ui/icons/icon_backpack_pouch.png'],
    ['icon_backpack_expedition', 'assets/ui/icons/icon_backpack_expedition.png'],
  ] as const;

  it.each(P53_ICONS)(
    '%s: available:true, pixelDensity 3, 32×32 lógicos, pivot central e PNG físico 96×96',
    (key, path) => {
      const entry = catalog.assets[key];
      expect(entry, key).toBeDefined();
      expect(entry!.key, key).toBe(key);
      expect(entry!.available, key).toBe(true);
      expect(entry!.pixelDensity, key).toBe(3);
      expect(entry!.width, key).toBe(32);
      expect(entry!.height, key).toBe(32);
      expect(entry!.pivot, key).toEqual({ x: 16, y: 16 });
      expect(entry!.category, key).toBe('ui/icons');
      expect(entry!.path, key).toBe(path);

      const physical = pngSize(entry!.path);
      expect(physical.width, `${key} largura física`).toBe(96);
      expect(physical.height, `${key} altura física`).toBe(96);
    },
  );
});

describe('P5.9 — ícone HD 3× do Medkit Tático publicado no catálogo real', () => {
  it('icon_medkit_large: available:true, pixelDensity 3, 32×32 lógicos, pivot central e PNG físico 96×96', () => {
    const key = 'icon_medkit_large';
    const path = 'assets/ui/icons/icon_medkit_large.png';
    const entry = catalog.assets[key];
    expect(entry, key).toBeDefined();
    expect(entry!.key, key).toBe(key);
    expect(entry!.available, key).toBe(true);
    expect(entry!.pixelDensity, key).toBe(3);
    expect(entry!.width, key).toBe(32);
    expect(entry!.height, key).toBe(32);
    expect(entry!.pivot, key).toEqual({ x: 16, y: 16 });
    expect(entry!.category, key).toBe('ui/icons');
    expect(entry!.path, key).toBe(path);

    const physical = pngSize(entry!.path);
    expect(physical.width, `${key} largura física`).toBe(96);
    expect(physical.height, `${key} altura física`).toBe(96);
  });
});

describe('P5.11 — ícones HD 3× dos 10 itens valiosos e retratos IA dos NPCs', () => {
  const LOOT_ICON_KEYS = [
    'icon_loot_copper_coil',
    'icon_loot_ration_tin',
    'icon_loot_dosimeter',
    'icon_loot_pressure_valve',
    'icon_loot_data_tape',
    'icon_loot_silver_watch',
    'icon_loot_gold_relay',
    'icon_loot_turbine_core',
    'icon_loot_cryo_vial',
    'icon_loot_blackbox',
  ] as const;

  it.each(LOOT_ICON_KEYS)(
    '%s: available:true, pixelDensity 3, 32×32 lógicos, pivot central, ui/icons e PNG físico 96×96',
    (key) => {
      const path = `assets/ui/icons/${key}.png`;
      const entry = catalog.assets[key];
      expect(entry, key).toBeDefined();
      expect(entry!.key, key).toBe(key);
      expect(entry!.available, key).toBe(true);
      expect(entry!.pixelDensity, key).toBe(3);
      expect(entry!.width, key).toBe(32);
      expect(entry!.height, key).toBe(32);
      expect(entry!.pivot, key).toEqual({ x: 16, y: 16 });
      expect(entry!.category, key).toBe('ui/icons');
      expect(entry!.path, key).toBe(path);

      const physical = pngSize(entry!.path);
      expect(physical.width, `${key} largura física`).toBe(96);
      expect(physical.height, `${key} altura física`).toBe(96);
    },
  );

  const PORTRAITS = [
    ['ui_portrait_mechanic', 'assets/ui/icons/portrait_mechanic.png'],
    ['ui_portrait_medic', 'assets/ui/icons/portrait_medic.png'],
    ['ui_portrait_pet_handler', 'assets/ui/icons/portrait_pet_handler.png'],
  ] as const;

  it.each(PORTRAITS)(
    '%s: retrato IA HD 3× (96×112 lógicos, PNG 288×336) sem tag ai-upgrade-pending',
    (key, path) => {
      const entry = catalog.assets[key];
      expect(entry, key).toBeDefined();
      expect(entry!.key, key).toBe(key);
      expect(entry!.available, key).toBe(true);
      expect(entry!.pixelDensity, key).toBe(3);
      expect(entry!.width, key).toBe(96);
      expect(entry!.height, key).toBe(112);
      expect(entry!.pivot, key).toEqual({ x: 48, y: 112 });
      expect(entry!.category, key).toBe('ui/icons');
      expect(entry!.path, key).toBe(path);
      expect(entry!.tags, key).not.toContain('ai-upgrade-pending');

      const physical = pngSize(entry!.path);
      expect(physical.width, `${key} largura física`).toBe(288);
      expect(physical.height, `${key} altura física`).toBe(336);
    },
  );

  it('os 10 defIds valiosos apontam para as chaves icon_loot_* publicadas', () => {
    const expected: ReadonlyArray<readonly [string, string]> = [
      ['loot_copper_coil', 'icon_loot_copper_coil'],
      ['loot_ration_tin', 'icon_loot_ration_tin'],
      ['loot_dosimeter', 'icon_loot_dosimeter'],
      ['loot_pressure_valve', 'icon_loot_pressure_valve'],
      ['loot_data_tape', 'icon_loot_data_tape'],
      ['loot_silver_watch', 'icon_loot_silver_watch'],
      ['loot_gold_relay', 'icon_loot_gold_relay'],
      ['loot_turbine_core', 'icon_loot_turbine_core'],
      ['loot_cryo_vial', 'icon_loot_cryo_vial'],
      ['loot_blackbox', 'icon_loot_blackbox'],
    ];
    for (const [defId, key] of expected) {
      expect(ITEM_ASSET_MAP[defId], defId).toMatchObject({
        defId,
        key,
        path: `assets/ui/icons/${key}.png`,
      });
      expect(catalog.assets[key]?.available, key).toBe(true);
    }
  });
});
