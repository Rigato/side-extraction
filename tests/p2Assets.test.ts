/**
 * Auditoria final dos 19 assets P2-A (catálogo e fallbacks).
 *
 * Fonte: `public/assets/asset_catalog.json` REAL, lida somente aqui (mesmo
 * contrato de `p1Assets.test.ts`/`catalogHdScale.test.ts`), validada por
 * `validateCatalog`. Nenhuma arte é alterada: o teste apenas confirma
 * existência, `available`, dimensão lógica, densidade 3×, PNG físico,
 * pivot/sockets e os caminhos de fallback de UI/armas/FX.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import { WeaponMount } from '../src/game/entities/weapons/WeaponMount';
import {
  modCatalogKey,
  PROCEDURAL_STOCK_OFFSETS,
  resolveWeaponMount,
} from '../src/game/entities/weapons/weaponMountResolution';
import { getProceduralWeaponSpec } from '../src/game/entities/weapons/weaponVisual';
import { planBreachChargeVisual } from '../src/game/entities/fx/breachChargeView';
import type { AssetCatalog, AssetEntry, Point } from '../src/shared/assets';
import { ITEM_DEFS } from '../src/shared/items';
import {
  ITEM_ASSET_MAP,
  itemAssetEntry,
} from '../src/ui/inventory/itemAssetMap';
import { LAB_MOD_PRESETS } from '../src/ui/lab/labModPresets';

const CATALOG_PATH = join(process.cwd(), 'public/assets/asset_catalog.json');
const RAW: unknown = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
const catalog: AssetCatalog = validateCatalog(RAW);

interface ExpectedP2 {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  readonly origin: Scale2D;
  readonly path: string;
  readonly category: AssetEntry['category'];
  /** Sockets esperados, em ordem, no espaço lógico da entrada. */
  readonly sockets: readonly string[];
}

const CENTER: Scale2D = { x: 0.5, y: 0.5 };
const ICON_PIVOT: Point = { x: 16, y: 16 };

/** 4 armas + 2 coronhas + 1 FX + 12 ícones = 19 chaves P2-A. */
const P2_KEYS: readonly ExpectedP2[] = [
  {
    key: 'weapon_carbine',
    width: 44,
    height: 18,
    pivot: { x: 13, y: 12.5 },
    origin: { x: 13 / 44, y: 12.5 / 18 },
    path: 'assets/weapons/carbine.png',
    category: 'weapons',
    sockets: ['grip', 'foregrip', 'stock', 'muzzle', 'optic', 'underbarrel', 'magazine'],
  },
  {
    key: 'weapon_rifle',
    width: 48,
    height: 20,
    pivot: { x: 13.5, y: 13.5 },
    origin: { x: 13.5 / 48, y: 13.5 / 20 },
    path: 'assets/weapons/rifle.png',
    category: 'weapons',
    sockets: ['grip', 'foregrip', 'stock', 'muzzle', 'optic', 'underbarrel', 'magazine'],
  },
  {
    key: 'weapon_sniper',
    width: 56,
    height: 18,
    pivot: { x: 14.5, y: 12.5 },
    origin: { x: 14.5 / 56, y: 12.5 / 18 },
    path: 'assets/weapons/sniper.png',
    category: 'weapons',
    sockets: ['grip', 'foregrip', 'stock', 'muzzle', 'optic', 'underbarrel', 'magazine'],
  },
  {
    key: 'weapon_grenade_launcher',
    width: 44,
    height: 22,
    pivot: { x: 11.5, y: 16 },
    origin: { x: 11.5 / 44, y: 16 / 22 },
    path: 'assets/weapons/grenade_launcher.png',
    category: 'weapons',
    sockets: ['grip', 'foregrip', 'stock', 'muzzle', 'optic', 'underbarrel', 'magazine'],
  },
  {
    key: 'mod_stock_light',
    width: 14,
    height: 10,
    pivot: { x: 13.5, y: 4.5 },
    origin: { x: 13.5 / 14, y: 4.5 / 10 },
    path: 'assets/weapons/mods/stock_light.png',
    category: 'weapons',
    sockets: ['stock'],
  },
  {
    key: 'mod_stock_heavy',
    width: 16,
    height: 12,
    pivot: { x: 15.5, y: 5 },
    origin: { x: 15.5 / 16, y: 5 / 12 },
    path: 'assets/weapons/mods/stock_heavy.png',
    category: 'weapons',
    sockets: ['stock'],
  },
  {
    key: 'fx_breach_charge',
    width: 16,
    height: 18,
    pivot: { x: 8, y: 9 },
    origin: CENTER,
    path: 'assets/world/props/fx_breach_charge.png',
    category: 'world/props',
    sockets: [],
  },
  // Ícones 32×32 lógicos, pivot central (16/16) e origem 0,5/0,5.
  ...[
    ['icon_ammo_556', 'assets/ui/icons/icon_ammo_556.png'],
    ['icon_ammo_762', 'assets/ui/icons/icon_ammo_762.png'],
    ['icon_ammo_40mm', 'assets/ui/icons/icon_ammo_40mm.png'],
    ['icon_breach_charge', 'assets/ui/icons/icon_breach_charge.png'],
    ['icon_armor_light', 'assets/ui/icons/icon_armor_light.png'],
    ['icon_armor_heavy', 'assets/ui/icons/icon_armor_heavy.png'],
    ['icon_belt_t2', 'assets/ui/icons/icon_belt_t2.png'],
    ['icon_belt_t3', 'assets/ui/icons/icon_belt_t3.png'],
    ['icon_backpack_small', 'assets/ui/icons/icon_backpack_small.png'],
    ['icon_backpack_large', 'assets/ui/icons/icon_backpack_large.png'],
    ['icon_helmet_tactical', 'assets/ui/icons/icon_helmet_tactical.png'],
    ['icon_gas_mask', 'assets/ui/icons/icon_gas_mask.png'],
  ].map(
    ([key, path]): ExpectedP2 => ({
      key: key!,
      width: 32,
      height: 32,
      pivot: ICON_PIVOT,
      origin: CENTER,
      path: path!,
      category: 'ui/icons',
      sockets: [],
    }),
  ),
] as const;

const WEAPON_KEYS = P2_KEYS.filter((item) => item.key.startsWith('weapon_'));
const STOCK_MOD_KEYS = ['mod_stock_light', 'mod_stock_heavy'] as const;
const ICON_KEYS = P2_KEYS.filter((item) => item.key.startsWith('icon_'));

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Lê a dimensão física do PNG direto do cabeçalho IHDR (sem dependências). */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(process.cwd(), 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

type TextureScene = Pick<Phaser.Scene, 'textures'>;

function sceneWithFrames(): TextureScene {
  const frames = new Map<string, { width: number; height: number }>();
  for (const entry of Object.values(catalog.assets)) {
    frames.set(entry.key, {
      width: entry.width * (entry.pixelDensity ?? 1),
      height: entry.height * (entry.pixelDensity ?? 1),
    });
  }
  return {
    textures: {
      exists: (key: string) => frames.has(key),
      getFrame: (key: string) => frames.get(key) ?? null,
    },
  } as unknown as TextureScene;
}

function emptyScene(): TextureScene {
  return {
    textures: { exists: () => false, getFrame: () => null },
  } as unknown as TextureScene;
}

function minimalCatalog(assets: Record<string, AssetEntry>): AssetCatalog {
  return {
    version: '0.2.0',
    grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
    assets,
  };
}

describe('catálogo P2-A — contagem e validade', () => {
  it('catálogo válido e forward-compatible: >=160 assets (>=151 HD 3× + 9 texturas 1×)', () => {
    const entries = Object.values(catalog.assets);
    const hd3 = entries.filter((entry) => entry.pixelDensity === 3);
    const legacy = entries.filter(
      (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
    );
    // O lote P3 adiciona 24 entradas HD 3× (160 → 184); contagens exatas
    // de P2-A/P1 permanecem abaixo, o total apenas cresce.
    expect(entries.length).toBe(hd3.length + legacy.length);
    expect(entries.length).toBeGreaterThanOrEqual(160);
    expect(hd3.length).toBeGreaterThanOrEqual(151);
    expect(legacy).toHaveLength(9);
    for (const entry of entries) {
      expect(
        entry.pixelDensity === undefined || entry.pixelDensity === 3,
        `pixelDensity inesperado em ${entry.key}`,
      ).toBe(true);
      expect(entry.available, `available inesperado em ${entry.key}`).toBe(true);
    }
  });

  it('audita exatamente as 19 chaves P2-A (4 armas + 2 mods + 1 FX + 12 ícones)', () => {
    expect(P2_KEYS).toHaveLength(19);
    expect(WEAPON_KEYS).toHaveLength(4);
    expect(STOCK_MOD_KEYS).toHaveLength(2);
    expect(ICON_KEYS).toHaveLength(12);
    expect(new Set(P2_KEYS.map((item) => item.key)).size).toBe(19);
  });

  it('as 19 chaves existem com dimensão lógica, density 3, available, path e categoria corretos', () => {
    for (const expected of P2_KEYS) {
      const entry = entryOf(expected.key);
      expect(entry.key, expected.key).toBe(expected.key);
      expect(entry.available, expected.key).toBe(true);
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(entry.width, expected.key).toBe(expected.width);
      expect(entry.height, expected.key).toBe(expected.height);
      expect(entry.pivot, expected.key).toEqual(expected.pivot);
      expect(entry.path, expected.key).toBe(expected.path);
      expect(entry.category, expected.key).toBe(expected.category);
    }
  });

  it('cada PNG P2-A existe e mede exatamente 3× o tamanho lógico', () => {
    for (const expected of P2_KEYS) {
      const physical = pngSize(entryOf(expected.key).path);
      expect(physical.width, `largura física de ${expected.key}`).toBe(expected.width * 3);
      expect(physical.height, `altura física de ${expected.key}`).toBe(expected.height * 3);
    }
  });

  it('as 12 chaves de ícone ficam em ui/icons com tags ui+icon', () => {
    for (const expected of ICON_KEYS) {
      const entry = entryOf(expected.key);
      expect(entry.path, expected.key).toMatch(/^assets\/ui\/icons\/icon_[a-z0-9_]+\.png$/);
      expect(entry.tags, expected.key).toContain('ui');
      expect(entry.tags, expected.key).toContain('icon');
    }
  });

  it('FX de brecha fica em world/props com tag fx e sem sockets', () => {
    const entry = entryOf('fx_breach_charge');
    expect(entry.category).toBe('world/props');
    expect(entry.path).toBe('assets/world/props/fx_breach_charge.png');
    expect(entry.tags).toContain('fx');
    expect(entry.sockets).toEqual({});
  });
});

describe('catálogo P2-A — escala lógica e origem (Asset Lab)', () => {
  it('preview com PNG carregado usa escala 1/3 e ocupa width×height lógicos', () => {
    const scene = sceneWithFrames();
    for (const expected of P2_KEYS) {
      const entry = entryOf(expected.key);
      const physical = pngSize(entry.path);
      const scale = getCatalogDisplayScale(scene, entry);
      expect(scale.x, `scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.x * physical.width, `displayWidth de ${expected.key}`).toBeCloseTo(
        expected.width,
        10,
      );
      expect(scale.y * physical.height, `displayHeight de ${expected.key}`).toBeCloseTo(
        expected.height,
        10,
      );
    }
  });

  it('preview antes do load também usa 1/pixelDensity', () => {
    const scene = emptyScene();
    for (const expected of P2_KEYS) {
      const scale = getCatalogDisplayScale(scene, entryOf(expected.key));
      expect(scale.x, `fallback scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `fallback scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
    }
  });

  it('origem do preview vem do pivot lógico: armas/mods no encaixe, ícones/FX no centro', () => {
    for (const expected of P2_KEYS) {
      expect(catalogPivotOrigin(entryOf(expected.key)), expected.key).toEqual(expected.origin);
    }
    // Casos legíveis de leitura humana do laboratório.
    expect(catalogPivotOrigin(entryOf('fx_breach_charge'))).toEqual(CENTER);
    for (const expected of ICON_KEYS) {
      expect(catalogPivotOrigin(entryOf(expected.key)), expected.key).toEqual(CENTER);
    }
  });

  it('todas as 19 chaves aparecem na grade do Lab (sem filtro por categoria/tag)', () => {
    const visible = Object.values(catalog.assets).map((entry) => entry.key);
    for (const expected of P2_KEYS) {
      expect(visible, `card do Lab para ${expected.key}`).toContain(expected.key);
    }
  });
});

describe('catálogo P2-A — sockets de armas e coronhas', () => {
  it('armas têm grip/muzzle/stock, muzzle à frente, stock atrás e tudo dentro do frame', () => {
    for (const expected of WEAPON_KEYS) {
      const entry = entryOf(expected.key);
      expect(Object.keys(entry.sockets).sort(), expected.key).toEqual(
        [...expected.sockets].sort(),
      );

      const grip = entry.sockets.grip!;
      const muzzle = entry.sockets.muzzle!;
      const stock = entry.sockets.stock!;
      // Pivot coincide com o grip: a origem local da mão é o ponto de empunhadura.
      expect(entry.pivot, expected.key).toEqual(grip);
      expect(muzzle.x, expected.key).toBeGreaterThan(grip.x);
      expect(stock.x, expected.key).toBeLessThan(grip.x);

      for (const [name, point] of Object.entries(entry.sockets)) {
        expect(point.x, `${expected.key}.${name}.x`).toBeGreaterThanOrEqual(0);
        expect(point.x, `${expected.key}.${name}.x`).toBeLessThanOrEqual(entry.width);
        expect(point.y, `${expected.key}.${name}.y`).toBeGreaterThanOrEqual(0);
        expect(point.y, `${expected.key}.${name}.y`).toBeLessThanOrEqual(entry.height);
      }
    }
  });

  it('coronhas têm socket `stock` no próprio pivot (ponto de encaixe à direita)', () => {
    for (const key of STOCK_MOD_KEYS) {
      const entry = entryOf(key);
      expect(Object.keys(entry.sockets)).toEqual(['stock']);
      expect(entry.sockets.stock).toEqual(entry.pivot);
      expect(entry.sockets.stock!.x).toBeGreaterThan(entry.width / 2);
    }
  });

  it('resolveWeaponMount usa sockets do catálogo nas 4 armas novas', () => {
    for (const expected of WEAPON_KEYS) {
      const result = resolveWeaponMount(expected.key, catalog);
      expect(result.kind, expected.key).toBe('catalog');
      if (result.kind !== 'catalog') {
        continue;
      }
      const entry = entryOf(expected.key);
      expect(result.entry.key, expected.key).toBe(entry.key);
      expect(result.gripPose, expected.key).toBe('long');
      const grip = entry.sockets.grip!;
      expect(result.muzzleLocal, expected.key).toEqual({
        x: entry.sockets.muzzle!.x - grip.x,
        y: entry.sockets.muzzle!.y - grip.y,
      });
      expect(result.stockLocal, expected.key).toEqual(result.modSockets.stock);
      expect(result.modSockets.stock, expected.key).not.toBeNull();
      expect(result.modSockets.optic, expected.key).not.toBeNull();
    }
  });

  it('armas ausentes do catálogo caem em spec procedural com muzzle e stock', () => {
    const empty = minimalCatalog({});
    for (const expected of WEAPON_KEYS) {
      const spec = getProceduralWeaponSpec(expected.key);
      expect(spec, `spec procedural de ${expected.key}`).not.toBeNull();
      expect(PROCEDURAL_STOCK_OFFSETS[expected.key], expected.key).toBeDefined();

      const result = resolveWeaponMount(expected.key, empty);
      expect(result.kind, expected.key).toBe('procedural');
      if (result.kind !== 'procedural') {
        continue;
      }
      expect(result.spec.muzzle.x, expected.key).toBeGreaterThan(0);
      expect(result.modSockets.muzzle, expected.key).toEqual(result.spec.muzzle);
      expect(result.modSockets.stock, expected.key).toBeDefined();
      expect(result.modSockets.optic, expected.key).toBeDefined();
      expect(result.spec.shapes.length, expected.key).toBeGreaterThanOrEqual(4);
    }
  });

  it('modCatalogKey cobre as duas coronhas e mantém os mods legados', () => {
    expect(modCatalogKey('mod_stock_light')).toBe('mod_stock_light');
    expect(modCatalogKey('mod_stock_heavy')).toBe('mod_stock_heavy');
    expect(modCatalogKey('mod_suppressor')).toBe('mod_silencer');
    expect(modCatalogKey('mod_extended_mag')).toBe('mod_mag_extended');
    expect(modCatalogKey('weapon_carbine')).toBeNull();
  });
});

/** Stubs mínimos para instanciar `WeaponMount` sem canvas/Phaser em runtime. */
interface FakeImage {
  readonly key: string;
  x: number;
  y: number;
  origin: Scale2D;
  scale: Scale2D;
  visible: boolean;
  setTexture(key: string): FakeImage;
  setOrigin(x: number, y: number): FakeImage;
  setPosition(x: number, y: number): FakeImage;
  setScale(x: number, y: number): FakeImage;
  setVisible(value: boolean): FakeImage;
}

function fakeImage(key: string): FakeImage {
  return {
    key,
    x: 0,
    y: 0,
    origin: { x: 0.5, y: 0.5 },
    scale: { x: 1, y: 1 },
    visible: true,
    setTexture(next) {
      (this as { key: string }).key = next;
      return this;
    },
    setOrigin(x, y) {
      this.origin = { x, y };
      return this;
    },
    setPosition(x, y) {
      this.x = x;
      this.y = y;
      return this;
    },
    setScale(x, y) {
      this.scale = { x, y };
      return this;
    },
    setVisible(value) {
      this.visible = value;
      return this;
    },
  };
}

interface FakeContainer {
  readonly index: number;
  readonly children: unknown[];
  add(...items: unknown[]): void;
  setPosition(): FakeContainer;
  setRotation(): FakeContainer;
  setScale(): FakeContainer;
  destroy(): void;
}

function fakeWeaponScene(): {
  scene: Phaser.Scene;
  images: FakeImage[];
  containers: FakeContainer[];
} {
  const images: FakeImage[] = [];
  const containers: FakeContainer[] = [];
  const graphics = () =>
    ({
      setVisible: () => undefined,
      clear: () => undefined,
      lineStyle: () => undefined,
      fillStyle: () => undefined,
      fillRect: () => undefined,
      strokeRect: () => undefined,
      fillCircle: () => undefined,
      fillTriangle: () => undefined,
      setPosition: () => undefined,
      setAlpha: () => undefined,
    }) as unknown as Phaser.GameObjects.Graphics;
  const container = () => {
    const value: FakeContainer = {
      index: containers.length,
      children: [],
      add(...items: unknown[]) {
        for (const item of items) {
          // Phaser aceita tanto `add(child)` quanto `add([child, ...])`.
          if (Array.isArray(item)) {
            this.children.push(...item);
          } else {
            this.children.push(item);
          }
        }
      },
      setPosition: () => value,
      setRotation: () => value,
      setScale: () => value,
      destroy: () => undefined,
    };
    containers.push(value);
    return value as unknown as Phaser.GameObjects.Container;
  };

  const scene = {
    textures: {
      exists: () => true,
      getFrame: (key: string) => {
        const entry = catalog.assets[key];
        return entry
          ? {
              width: entry.width * (entry.pixelDensity ?? 1),
              height: entry.height * (entry.pixelDensity ?? 1),
            }
          : null;
      },
    },
    add: {
      image: (_x: number, _y: number, key: string) => {
        const image = fakeImage(key);
        images.push(image);
        return image;
      },
      graphics,
      container,
    },
  } as unknown as Phaser.Scene;
  return { scene, images, containers };
}

describe('WeaponMount — mods de coronha P2-A', () => {
  it('acopla a coronha no socket `stock` da arma com escala/origem do catálogo', () => {
    const { scene, images } = fakeWeaponScene();
    const mount = new WeaponMount(scene, catalog, 'weapon_carbine');
    mount.setMods({ stock: 'mod_stock_light' });

    const mod = images.find((image) => image.key === 'mod_stock_light');
    expect(mod, 'imagem do mod de coronha').toBeDefined();
    const carbine = entryOf('weapon_carbine');
    const grip = carbine.sockets.grip!;
    const stock = carbine.sockets.stock!;
    expect(mod!.visible).toBe(true);
    expect(mod!.x).toBeCloseTo(stock.x - grip.x, 10);
    expect(mod!.y).toBeCloseTo(stock.y - grip.y, 10);
    expect(mod!.origin).toEqual(catalogPivotOrigin(entryOf('mod_stock_light')));
    expect(mod!.scale.x).toBeCloseTo(1 / 3, 10);
    expect(mod!.scale.y).toBeCloseTo(1 / 3, 10);
    mount.destroy();
  });

  it('sem socket `stock` no catálogo, usa fallback proporcional sem quebrar', () => {
    const carbine = entryOf('weapon_carbine');
    const sockets = { ...carbine.sockets };
    delete sockets.stock;
    const withoutStock: AssetCatalog = minimalCatalog({
      [carbine.key]: { ...carbine, sockets },
      'mod_stock_heavy': entryOf('mod_stock_heavy'),
      'weapon_smg': entryOf('weapon_smg'),
      'fx_muzzle_flash': entryOf('fx_muzzle_flash'),
    });

    const { scene, images } = fakeWeaponScene();
    const mount = new WeaponMount(scene, withoutStock, 'weapon_carbine');
    mount.setMods({ stock: 'mod_stock_heavy' });

    const mod = images.find((image) => image.key === 'mod_stock_heavy');
    expect(mod, 'imagem do mod de coronha').toBeDefined();
    expect(mod!.visible).toBe(true);
    expect(mod!.x).toBeCloseTo(-Math.max(8, carbine.width * 0.22), 10);
    expect(mod!.y).toBeCloseTo(-Math.max(2, carbine.height * 0.22), 10);
    mount.destroy();
  });
});

describe('WeaponMount — fechamento P2-A nas 4 armas longas', () => {
  const LONG_WEAPONS = [
    'weapon_carbine',
    'weapon_rifle',
    'weapon_sniper',
    'weapon_grenade_launcher',
  ] as const;

  for (const defId of LONG_WEAPONS) {
    it(`${defId}: coronha alinhada, escala 1/3 e z-order atrás do receptor`, () => {
      const { scene, images, containers } = fakeWeaponScene();
      const mount = new WeaponMount(scene, catalog, defId);
      // Payload do Lab: defIds canônicos de MOD_DEFS (não chaves de arte).
      mount.setMods({ ...LAB_MOD_PRESETS.kit });

      const weapon = entryOf(defId);
      const grip = weapon.sockets.grip!;
      const stock = weapon.sockets.stock!;
      const body = images.find((image) => image.key === defId);
      const mod = images.find((image) => image.key === 'mod_stock_light');
      expect(body, 'imagem do corpo da arma').toBeDefined();
      expect(mod, 'imagem da coronha').toBeDefined();
      expect(mod!.visible).toBe(true);

      // O socket `stock` da coronha coincide com o próprio pivot (borda
      // direita). Com origem no pivot, basta posicionar no socket da arma:
      // o ponto de encaixe cai exatamente em stock − grip (espaço local da mão).
      const modEntry = entryOf('mod_stock_light');
      const modStock = modEntry.sockets.stock!;
      expect(modStock).toEqual(modEntry.pivot);
      expect(mod!.origin).toEqual(catalogPivotOrigin(modEntry));
      expect(mod!.scale.x).toBeCloseTo(1 / 3, 10);
      expect(mod!.scale.y).toBeCloseTo(1 / 3, 10);
      expect(mod!.x + (modStock.x - modEntry.pivot.x) * mod!.scale.x).toBeCloseTo(
        stock.x - grip.x,
        10,
      );
      expect(mod!.y + (modStock.y - modEntry.pivot.y) * mod!.scale.y).toBeCloseTo(
        stock.y - grip.y,
        10,
      );

      // z-order: a camada da coronha entra ANTES do corpo na lista de desenho.
      const recoilRoot = containers.find((item) => item.children.includes(body))!;
      const stockLayer = containers.find((item) => item.children.includes(mod))!;
      expect(recoilRoot.children.indexOf(stockLayer)).toBeLessThan(
        recoilRoot.children.indexOf(body),
      );

      // defId canônico do Lab convertido para a chave de arte real.
      const silencer = images.find((image) => image.key === 'mod_silencer');
      expect(silencer, 'mod_suppressor → mod_silencer').toBeDefined();
      expect(silencer!.visible).toBe(true);
      mount.destroy();
    });
  }

  it('coronha pesada também resolve por defId e mantém escala lógica', () => {
    const { scene, images } = fakeWeaponScene();
    const mount = new WeaponMount(scene, catalog, 'weapon_rifle');
    mount.setMods({ stock: 'mod_stock_heavy' });

    const mod = images.find((image) => image.key === 'mod_stock_heavy');
    expect(mod, 'imagem da coronha pesada').toBeDefined();
    expect(mod!.visible).toBe(true);
    expect(mod!.scale.x).toBeCloseTo(1 / 3, 10);
    expect(mod!.scale.y).toBeCloseTo(1 / 3, 10);
    expect(mod!.origin).toEqual(catalogPivotOrigin(entryOf('mod_stock_heavy')));
    mount.destroy();
  });

  it('defId do Lab e chave já convertida pelo WeaponSystem chegam ao mesmo mod', () => {
    // O Lab emite `mod_suppressor`; o WeaponSystem emite `mod_silencer`.
    // `WeaponMount.setMods` (via PlayerRig) normaliza os dois para a mesma arte.
    for (const payload of ['mod_suppressor', 'mod_silencer'] as const) {
      const { scene, images } = fakeWeaponScene();
      const mount = new WeaponMount(scene, catalog, 'weapon_carbine');
      mount.setMods({ muzzle: payload });
      const art = images.find((image) => image.key === 'mod_silencer');
      expect(art, payload).toBeDefined();
      expect(art!.visible, payload).toBe(true);
      expect(art!.scale.x, payload).toBeCloseTo(1 / 3, 10);
      mount.destroy();
    }
  });
});

describe('breachChargeView — auditoria da chave fx_breach_charge', () => {
  it('plano sprite usa o catálogo com escala 1/3 e origem centro', () => {
    const plan = planBreachChargeVisual(sceneWithFrames(), catalog);
    expect(plan.mode).toBe('sprite');
    expect(plan.key).toBe('fx_breach_charge');
    expect(plan.width).toBe(16);
    expect(plan.height).toBe(18);
    expect(plan.origin).toEqual(CENTER);
    expect(plan.scale.x).toBeCloseTo(1 / 3, 10);
    expect(plan.scale.y).toBeCloseTo(1 / 3, 10);
  });

  it('plano fallback preserva 16×18 quando a textura não existe', () => {
    const plan = planBreachChargeVisual(emptyScene(), catalog);
    expect(plan.mode).toBe('fallback');
    expect(plan.key).toBeNull();
    expect(plan.width).toBe(16);
    expect(plan.height).toBe(18);
    expect(plan.origin).toEqual(CENTER);
  });
});

describe('itemAssetMap — cobertura dos novos defIds P2-A', () => {
  it('ITEM_DEFS e ITEM_ASSET_MAP seguem 1:1 sem sobra nem falta', () => {
    const defIds = Object.keys(ITEM_DEFS);
    const mapped = Object.values(ITEM_ASSET_MAP);
    expect(mapped).toHaveLength(defIds.length);
    expect(new Set(mapped.map((entry) => entry.defId))).toEqual(new Set(defIds));
  });

  it('mapeia os 19 novos defIds para as chaves certas do catálogo', () => {
    const expected: ReadonlyArray<readonly [string, string, string]> = [
      ['weapon_carbine', 'weapon_carbine', 'assets/weapons/carbine.png'],
      ['weapon_rifle', 'weapon_rifle', 'assets/weapons/rifle.png'],
      ['weapon_sniper', 'weapon_sniper', 'assets/weapons/sniper.png'],
      ['weapon_grenade_launcher', 'weapon_grenade_launcher', 'assets/weapons/grenade_launcher.png'],
      ['mod_stock_light', 'mod_stock_light', 'assets/weapons/mods/stock_light.png'],
      ['mod_stock_heavy', 'mod_stock_heavy', 'assets/weapons/mods/stock_heavy.png'],
      ['ammo_556', 'icon_ammo_556', 'assets/ui/icons/icon_ammo_556.png'],
      ['ammo_762', 'icon_ammo_762', 'assets/ui/icons/icon_ammo_762.png'],
      ['ammo_40mm', 'icon_ammo_40mm', 'assets/ui/icons/icon_ammo_40mm.png'],
      ['item_breach_charge', 'icon_breach_charge', 'assets/ui/icons/icon_breach_charge.png'],
      ['equip_body_armor_light', 'icon_armor_light', 'assets/ui/icons/icon_armor_light.png'],
      ['equip_body_armor_tactical', 'icon_body_armor', 'assets/ui/icons/icon_body_armor.png'],
      ['equip_body_armor_heavy', 'icon_armor_heavy', 'assets/ui/icons/icon_armor_heavy.png'],
      ['equip_belt_t2', 'icon_belt_t2', 'assets/ui/icons/icon_belt_t2.png'],
      ['equip_belt_t3', 'icon_belt_t3', 'assets/ui/icons/icon_belt_t3.png'],
      ['equip_backpack_small', 'icon_backpack_small', 'assets/ui/icons/icon_backpack_small.png'],
      ['equip_backpack_large', 'icon_backpack_large', 'assets/ui/icons/icon_backpack_large.png'],
      ['equip_helmet_tactical', 'icon_helmet_tactical', 'assets/ui/icons/icon_helmet_tactical.png'],
      ['equip_gas_mask', 'icon_gas_mask', 'assets/ui/icons/icon_gas_mask.png'],
    ];

    expect(expected).toHaveLength(19);
    for (const [defId, key, path] of expected) {
      expect(ITEM_DEFS[defId!], `ITEM_DEFS.${defId}`).toBeDefined();
      expect(itemAssetEntry(defId), defId).toMatchObject({ defId, key, path });
      const asset = entryOf(key!);
      expect(asset.available, key).toBe(true);
      expect(asset.path, key).toBe(path);
    }
  });

  it('defId desconhecido devolve null (caminho de fallback da UI)', () => {
    expect(itemAssetEntry('def_inexistente')).toBeNull();
    expect(itemAssetEntry(null)).toBeNull();
  });

  it('os 12 ícones P2-A estão mapeados no itemAssetMap', () => {
    const mappedKeys = new Set(Object.values(ITEM_ASSET_MAP).map((entry) => entry.key));
    for (const expected of ICON_KEYS) {
      expect(mappedKeys.has(expected.key), expected.key).toBe(true);
    }
    expect(mappedKeys.size).toBeGreaterThanOrEqual(ICON_KEYS.length);
  });
});
