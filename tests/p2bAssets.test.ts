/**
 * Auditoria final dos 20 assets P2-B (catálogo real, 160 entradas).
 *
 * Cobre as 4 peças modulares de heavy/researcher/boss, os 4 frames de mutantes
 * (2 por arquétipo) e os 4 frames de anomalia (2 por família). Nenhuma arte é
 * alterada: o teste lê `public/assets/asset_catalog.json`, valida com
 * `validateCatalog` e confere dimensão lógica, densidade 3×, `available`, pivot,
 * path, PNG físico, escala/origem de exibição e a integração com `EnemyVisual`.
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
import { EnemyVisual } from '../src/game/entities/enemies/enemyVisual';
import { createRigPreview } from '../src/game/entities/rig/rigPreviewFactory';
import {
  ENEMY_FALLBACK_PROFILES,
  ENEMY_VISUAL_SPECS,
  enemyVisualSpecFor,
  mutantCatalogDisplayScale,
} from '../src/game/entities/enemies/enemyRigSpec';
import { ANOMALY_FRAME_KEYS, ANOMALY_TUNING, anomalyFramePlan } from '../src/shared/anomalyMath';
import { getEnemyArchetype, type EnemyArchetypeId } from '../src/shared/combat';
import type { AssetCatalog, AssetEntry, Point } from '../src/shared/assets';

const CATALOG_PATH = join(process.cwd(), 'public/assets/asset_catalog.json');
const RAW: unknown = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'));
const catalog: AssetCatalog = validateCatalog(RAW);

interface ExpectedP2B {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  /** Origem normalizada do preview (pivot / tamanho LÓGICO). */
  readonly origin: Scale2D;
  readonly path: string;
  readonly category: AssetEntry['category'];
  readonly sockets: readonly string[];
}

const CENTER: Scale2D = { x: 0.5, y: 0.5 };
const BASE_CENTER_BODY: Point = { x: 18, y: 44 };
const BASE_CENTER_foot: Point = { x: 7, y: 10 };
const CENTER_HAND: Point = { x: 5, y: 5 };
const PACK_PIVOT: Point = { x: 16, y: 12 };
const STALKER_PIVOT: Point = { x: 18, y: 28 };
const BRUTE_PIVOT: Point = { x: 22, y: 48 };
const ANOMALY_PIVOT: Point = { x: 24, y: 24 };
const BOSS_BODY_PIVOT: Point = { x: 26, y: 64 };
const BOSS_PACK_PIVOT: Point = { x: 22.5, y: 17 };
const BOSS_FOOT_PIVOT: Point = { x: 10, y: 14 };
const BOSS_HAND_PIVOT: Point = { x: 7, y: 7 };

const BODY_SOCKETS = ['back', 'weapon_anchor', 'eye', 'feet_origin'] as const;
const PACK_SOCKETS = ['back'] as const;
const FOOT_SOCKETS = ['sole', 'ankle'] as const;
const HAND_SOCKETS = ['grip'] as const;
const MUTANT_SOCKETS = ['eye', 'feet_origin'] as const;

/** 4 heavy + 4 researcher + 4 mutantes + 4 anomalias + 4 boss = 20 chaves. */
const P2B_KEYS: readonly ExpectedP2B[] = [
  // Juggernaut (heavy) — corpo 36×44 @3×, peças auxiliares proporcionais.
  {
    key: 'char_heavy_body', width: 36, height: 44, pivot: BASE_CENTER_BODY,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/heavy/body.png',
    category: 'characters', sockets: BODY_SOCKETS,
  },
  {
    key: 'char_heavy_backpack', width: 20, height: 24, pivot: PACK_PIVOT,
    origin: { x: 16 / 20, y: 12 / 24 }, path: 'assets/characters/heavy/backpack.png',
    category: 'characters', sockets: PACK_SOCKETS,
  },
  {
    key: 'char_heavy_foot', width: 14, height: 10, pivot: BASE_CENTER_foot,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/heavy/foot.png',
    category: 'characters', sockets: FOOT_SOCKETS,
  },
  {
    key: 'char_heavy_hand', width: 10, height: 10, pivot: CENTER_HAND,
    origin: CENTER, path: 'assets/characters/heavy/hand.png',
    category: 'characters', sockets: HAND_SOCKETS,
  },
  // Pesquisador (researcher).
  {
    key: 'char_researcher_body', width: 36, height: 44, pivot: BASE_CENTER_BODY,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/researcher/body.png',
    category: 'characters', sockets: BODY_SOCKETS,
  },
  {
    key: 'char_researcher_backpack', width: 20, height: 24, pivot: PACK_PIVOT,
    origin: { x: 16 / 20, y: 12 / 24 }, path: 'assets/characters/researcher/backpack.png',
    category: 'characters', sockets: PACK_SOCKETS,
  },
  {
    key: 'char_researcher_foot', width: 14, height: 10, pivot: BASE_CENTER_foot,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/researcher/foot.png',
    category: 'characters', sockets: FOOT_SOCKETS,
  },
  {
    key: 'char_researcher_hand', width: 10, height: 10, pivot: CENTER_HAND,
    origin: CENTER, path: 'assets/characters/researcher/hand.png',
    category: 'characters', sockets: HAND_SOCKETS,
  },
  // Mutantes: 2 frames, pivot base-centro.
  {
    key: 'enemy_mutant_stalker_idle', width: 36, height: 28, pivot: STALKER_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/mutants/stalker_idle.png',
    category: 'characters', sockets: MUTANT_SOCKETS,
  },
  {
    key: 'enemy_mutant_stalker_move', width: 36, height: 28, pivot: STALKER_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/mutants/stalker_move.png',
    category: 'characters', sockets: MUTANT_SOCKETS,
  },
  {
    key: 'enemy_mutant_brute_idle', width: 44, height: 48, pivot: BRUTE_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/mutants/brute_idle.png',
    category: 'characters', sockets: MUTANT_SOCKETS,
  },
  {
    key: 'enemy_mutant_brute_move', width: 44, height: 48, pivot: BRUTE_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/mutants/brute_move.png',
    category: 'characters', sockets: MUTANT_SOCKETS,
  },
  // Anomalias: 48×48, pivot exato no centro.
  {
    key: 'fx_anomaly_electric_1', width: 48, height: 48, pivot: ANOMALY_PIVOT,
    origin: CENTER, path: 'assets/world/props/fx_anomaly_electric_1.png',
    category: 'world/props', sockets: [],
  },
  {
    key: 'fx_anomaly_electric_2', width: 48, height: 48, pivot: ANOMALY_PIVOT,
    origin: CENTER, path: 'assets/world/props/fx_anomaly_electric_2.png',
    category: 'world/props', sockets: [],
  },
  {
    key: 'fx_anomaly_thermal_1', width: 48, height: 48, pivot: ANOMALY_PIVOT,
    origin: CENTER, path: 'assets/world/props/fx_anomaly_thermal_1.png',
    category: 'world/props', sockets: [],
  },
  {
    key: 'fx_anomaly_thermal_2', width: 48, height: 48, pivot: ANOMALY_PIVOT,
    origin: CENTER, path: 'assets/world/props/fx_anomaly_thermal_2.png',
    category: 'world/props', sockets: [],
  },
  // Boss Warden: silhueta maior (52×64) e peças own-size.
  {
    key: 'boss_warden_body', width: 52, height: 64, pivot: BOSS_BODY_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/boss_warden/body.png',
    category: 'characters', sockets: BODY_SOCKETS,
  },
  {
    key: 'boss_warden_backpack', width: 28, height: 34, pivot: BOSS_PACK_PIVOT,
    origin: { x: 22.5 / 28, y: 17 / 34 }, path: 'assets/characters/boss_warden/backpack.png',
    category: 'characters', sockets: PACK_SOCKETS,
  },
  {
    key: 'boss_warden_foot', width: 20, height: 14, pivot: BOSS_FOOT_PIVOT,
    origin: { x: 0.5, y: 1 }, path: 'assets/characters/boss_warden/foot.png',
    category: 'characters', sockets: FOOT_SOCKETS,
  },
  {
    key: 'boss_warden_hand', width: 14, height: 14, pivot: BOSS_HAND_PIVOT,
    origin: CENTER, path: 'assets/characters/boss_warden/hand.png',
    category: 'characters', sockets: HAND_SOCKETS,
  },
] as const;

function entryOf(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

/** Lê IHDR do PNG sem dependências externas. */
function pngSize(path: string): { width: number; height: number } {
  const absolute = join(process.cwd(), 'public', path);
  expect(existsSync(absolute), `PNG ausente: ${path}`).toBe(true);
  const buffer = readFileSync(absolute);
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function sceneWithFrames(): Pick<Phaser.Scene, 'textures'> {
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
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

function emptyScene(): Pick<Phaser.Scene, 'textures'> {
  return {
    textures: { exists: () => false, getFrame: () => null },
  } as unknown as Pick<Phaser.Scene, 'textures'>;
}

describe('catálogo P2-B — contagem e validade', () => {
  it('validateCatalog OK: >=160 assets = >=151 HD 3× + 9 texturas 1× (forward-compat P3)', () => {
    const entries = Object.values(catalog.assets);
    const hd3 = entries.filter((entry) => entry.pixelDensity === 3);
    const legacy = entries.filter(
      (entry) => entry.pixelDensity === undefined || entry.pixelDensity === 1,
    );
    // Invariante preservada quando o lote P3 entrar (160 → 184 entradas HD).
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

  it('audita exatamente as 20 chaves P2-B sem duplicatas', () => {
    expect(P2B_KEYS).toHaveLength(20);
    expect(new Set(P2B_KEYS.map((item) => item.key)).size).toBe(20);
    expect(P2B_KEYS.filter((item) => item.key.startsWith('char_heavy_'))).toHaveLength(4);
    expect(P2B_KEYS.filter((item) => item.key.startsWith('char_researcher_'))).toHaveLength(4);
    expect(P2B_KEYS.filter((item) => item.key.startsWith('enemy_mutant_'))).toHaveLength(4);
    expect(P2B_KEYS.filter((item) => item.key.startsWith('fx_anomaly_'))).toHaveLength(4);
    expect(P2B_KEYS.filter((item) => item.key.startsWith('boss_warden_'))).toHaveLength(4);
  });

  it('as 20 chaves existem com density 3, available, dimensão, pivot, path, categoria e sockets', () => {
    for (const expected of P2B_KEYS) {
      const entry = entryOf(expected.key);
      expect(entry.key, expected.key).toBe(expected.key);
      expect(entry.available, expected.key).toBe(true);
      expect(entry.pixelDensity, expected.key).toBe(3);
      expect(entry.width, expected.key).toBe(expected.width);
      expect(entry.height, expected.key).toBe(expected.height);
      expect(entry.pivot, expected.key).toEqual(expected.pivot);
      expect(entry.path, expected.key).toBe(expected.path);
      expect(entry.category, expected.key).toBe(expected.category);
      expect(Object.keys(entry.sockets).sort(), expected.key).toEqual(
        [...expected.sockets].sort(),
      );
    }
  });

  it('cada PNG P2-B existe e mede exatamente 3× o tamanho lógico', () => {
    for (const expected of P2B_KEYS) {
      const physical = pngSize(entryOf(expected.key).path);
      expect(physical.width, `largura física de ${expected.key}`).toBe(expected.width * 3);
      expect(physical.height, `altura física de ${expected.key}`).toBe(expected.height * 3);
    }
  });
});

describe('catálogo P2-B — escala lógica e origem (Asset Lab)', () => {
  it('preview com PNG carregado usa escala 1/3 e ocupa width×height lógicos', () => {
    const scene = sceneWithFrames();
    for (const expected of P2B_KEYS) {
      const entry = entryOf(expected.key);
      const physical = pngSize(entry.path);
      const scale = getCatalogDisplayScale(scene, entry);
      expect(scale.x, `scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.x * physical.width, `displayWidth de ${expected.key}`).toBeCloseTo(
        expected.width, 10,
      );
      expect(scale.y * physical.height, `displayHeight de ${expected.key}`).toBeCloseTo(
        expected.height, 10,
      );
    }
  });

  it('preview antes do load também usa 1/pixelDensity', () => {
    for (const expected of P2B_KEYS) {
      const scale = getCatalogDisplayScale(emptyScene(), entryOf(expected.key));
      expect(scale.x, `fallback scale.x de ${expected.key}`).toBeCloseTo(1 / 3, 10);
      expect(scale.y, `fallback scale.y de ${expected.key}`).toBeCloseTo(1 / 3, 10);
    }
  });

  it('origem vem do pivot lógico: mutantes/base-centro, anomalias centro', () => {
    for (const expected of P2B_KEYS) {
      expect(catalogPivotOrigin(entryOf(expected.key)), expected.key).toEqual(expected.origin);
    }
    for (const key of [
      'enemy_mutant_stalker_idle', 'enemy_mutant_stalker_move',
      'enemy_mutant_brute_idle', 'enemy_mutant_brute_move',
    ] as const) {
      expect(catalogPivotOrigin(entryOf(key)), key).toEqual({ x: 0.5, y: 1 });
    }
    for (const key of [
      'fx_anomaly_electric_1', 'fx_anomaly_electric_2',
      'fx_anomaly_thermal_1', 'fx_anomaly_thermal_2',
    ] as const) {
      expect(catalogPivotOrigin(entryOf(key)), key).toEqual(CENTER);
    }
  });

  it('todas as 20 chaves aparecem na grade do Lab (sem filtro por categoria/tag)', () => {
    const visible = Object.values(catalog.assets).map((entry) => entry.key);
    for (const expected of P2B_KEYS) {
      expect(visible, `card do Lab para ${expected.key}`).toContain(expected.key);
    }
  });
});

describe('WP2.2 — especificação pura dos rigs/mutantes', () => {
  it('heavy/researcher/boss usam 4 chaves + arma com escalas 1.10× / 1× / 1.45×', () => {
    const cases = [
      ['heavy', ['char_heavy_body', 'char_heavy_backpack', 'char_heavy_foot', 'char_heavy_hand'], 1.1],
      ['researcher', ['char_researcher_body', 'char_researcher_backpack', 'char_researcher_foot', 'char_researcher_hand'], 1],
      ['boss_warden', ['boss_warden_body', 'boss_warden_backpack', 'boss_warden_foot', 'boss_warden_hand'], 1.45],
    ] as const;

    for (const [id, keys, scale] of cases) {
      const spec = ENEMY_VISUAL_SPECS[id];
      expect(spec.kind, id).toBe('rig');
      if (spec.kind !== 'rig') {
        continue;
      }
      expect([spec.body, spec.backpack, spec.foot, spec.hand], id).toEqual([...keys]);
      expect(spec.scale, id).toBeCloseTo(scale, 10);
      expect(entryOf(spec.weapon).available, id).toBe(true);
      for (const key of keys) {
        expect(entryOf(key).available, key).toBe(true);
      }
    }
  });

  it('mutantes declaram idle/move, origem base-centro e densidade 3', () => {
    for (const [id, keys] of [
      ['mutant_stalker', ['enemy_mutant_stalker_idle', 'enemy_mutant_stalker_move']],
      ['mutant_brute', ['enemy_mutant_brute_idle', 'enemy_mutant_brute_move']],
    ] as const) {
      const spec = enemyVisualSpecFor(id);
      expect(spec.kind, id).toBe('mutant');
      if (spec.kind !== 'mutant') {
        continue;
      }
      expect([spec.idle, spec.move], id).toEqual([...keys]);
      expect(spec.originX).toBe(0.5);
      expect(spec.originY).toBe(1);
      expect(spec.pixelDensity).toBe(3);
    }
    expect(mutantCatalogDisplayScale(3)).toBeCloseTo(1 / 3, 10);
    expect(mutantCatalogDisplayScale(1)).toBe(1);
  });

  it('perfis de fallback são proporcionais ao tamanho lógico declarado', () => {
    expect(ENEMY_FALLBACK_PROFILES.heavy).toMatchObject({ width: 36, height: 44 });
    expect(ENEMY_FALLBACK_PROFILES.researcher).toMatchObject({ width: 36, height: 44 });
    expect(ENEMY_FALLBACK_PROFILES.mutant_stalker).toMatchObject({ width: 36, height: 28 });
    expect(ENEMY_FALLBACK_PROFILES.mutant_brute).toMatchObject({ width: 44, height: 48 });
    expect(ENEMY_FALLBACK_PROFILES.boss_warden).toMatchObject({ width: 52, height: 64 });
  });

  it('as 4 chaves de anomalia são exatamente as do catálogo (2 frames por família)', () => {
    const frames = Object.values(ANOMALY_FRAME_KEYS).flat();
    expect(frames).toHaveLength(4);
    const p2bKeys = new Set(P2B_KEYS.map((item) => item.key));
    for (const key of frames) {
      expect(p2bKeys.has(key), key).toBe(true);
    }
    expect(ANOMALY_TUNING.frameCount).toBe(2);
    expect(anomalyFramePlan(11, 0).frame).toBeGreaterThanOrEqual(0);
    expect(anomalyFramePlan(11, 0).frame).toBeLessThan(2);
  });
});

/* -------------------------------------------------------------------------- */
/* Cena Phaser mínima: verifica a integração real de EnemyVisual sem canvas.   */
/* -------------------------------------------------------------------------- */

interface FakeGo {
  key: string;
  x: number;
  y: number;
  originX: number;
  originY: number;
  scaleX: number;
  scaleY: number;
  visible: boolean;
  alpha: number;
  flipX: boolean;
  depth: number;
  rotation: number;
  tint: number | null;
  tintFill: number | null;
  text: string;
  color: string;
  children: FakeGo[];
  setOrigin(x: number, y: number): FakeGo;
  setScale(x: number, y: number): FakeGo;
  setPosition(x: number, y: number): FakeGo;
  setVisible(value: boolean): FakeGo;
  setFlipX(value: boolean): FakeGo;
  setAlpha(value: number): FakeGo;
  setDepth(value: number): FakeGo;
  setRotation(value: number): FakeGo;
  setStroke(): FakeGo;
  setText(value: string): FakeGo;
  setColor(value: string): FakeGo;
  setTexture(key: string): FakeGo;
  setTint(value: number): FakeGo;
  setTintFill(value: number): FakeGo;
  clearTint(): FakeGo;
  setBlendMode(): FakeGo;
  setRadius(): FakeGo;
  add(...items: Array<FakeGo | readonly FakeGo[]>): FakeGo;
  destroy(): void;
  clear(): FakeGo;
  lineStyle(): FakeGo;
  fillStyle(): FakeGo;
  fillRect(): FakeGo;
  strokeRect(): FakeGo;
  fillCircle(): FakeGo;
  strokeCircle(): FakeGo;
  fillEllipse(): FakeGo;
  fillRoundedRect(): FakeGo;
  strokeRoundedRect(): FakeGo;
  lineBetween(): FakeGo;
  generateTexture(key: string, width: number, height: number): FakeGo;
}

type OnGenerate = (key: string, width: number, height: number) => void;

/** `Array.isArray` não estreita `readonly T[]`; use um guard explícito. */
function isFakeGoArray(
  item: FakeGo | readonly FakeGo[],
): item is readonly FakeGo[] {
  return Array.isArray(item);
}

function fakeGo(key: string, onGenerate?: OnGenerate): FakeGo {
  return {
    key,
    x: 0, y: 0,
    originX: 0.5, originY: 0.5,
    scaleX: 1, scaleY: 1,
    visible: true, alpha: 1, flipX: false,
    depth: 0, rotation: 0, tint: null, tintFill: null, text: '', color: '',
    children: [],
    setOrigin(x, y) { this.originX = x; this.originY = y; return this; },
    setScale(x, y) { this.scaleX = x; this.scaleY = y; return this; },
    setPosition(x, y) { this.x = x; this.y = y; return this; },
    setVisible(value) { this.visible = value; return this; },
    setFlipX(value) { this.flipX = value; return this; },
    setAlpha(value) { this.alpha = value; return this; },
    setDepth(value) { this.depth = value; return this; },
    setRotation(value) { this.rotation = value; return this; },
    setStroke() { return this; },
    setText(value) { this.text = value; return this; },
    setColor(value) { this.color = value; return this; },
    setTexture(next) { this.key = next; return this; },
    setTint(value) { this.tint = value; this.tintFill = null; return this; },
    setTintFill(value) { this.tintFill = value; this.tint = null; return this; },
    clearTint() { this.tint = null; this.tintFill = null; return this; },
    setBlendMode() { return this; },
    setRadius() { return this; },
    add(...items) {
      for (const item of items) {
        if (isFakeGoArray(item)) {
          this.children.push(...item);
        } else {
          this.children.push(item);
        }
      }
      return this;
    },
    destroy() { /* noop */ },
    clear() { return this; },
    lineStyle() { return this; },
    fillStyle() { return this; },
    fillRect() { return this; },
    strokeRect() { return this; },
    fillCircle() { return this; },
    strokeCircle() { return this; },
    fillEllipse() { return this; },
    fillRoundedRect() { return this; },
    strokeRoundedRect() { return this; },
    lineBetween() { return this; },
    generateTexture(key, width, height) {
      onGenerate?.(key, width, height);
      return this;
    },
  };
}

interface FakeTimerEvent {
  readonly delayMs: number;
  readonly callback: () => void;
  removed: boolean;
  fired: boolean;
  remove(dispatch?: boolean): void;
}

interface FakeSceneResult {
  readonly scene: Phaser.Scene;
  readonly images: FakeGo[];
  readonly generated: Map<string, { width: number; height: number }>;
  readonly timers: FakeTimerEvent[];
}

/** Só registra texturas HD para entradas `available`; as demais viram fallback 1×. */
function fakeEnemyScene(assets: Record<string, AssetEntry>): FakeSceneResult {
  const images: FakeGo[] = [];
  const generated = new Map<string, { width: number; height: number }>();
  const textures = new Map<string, { width: number; height: number }>();
  const timers: FakeTimerEvent[] = [];

  for (const [key, entry] of Object.entries(assets)) {
    if (entry.key !== key || entry.available === false) {
      continue;
    }
    const density = entry.pixelDensity ?? 1;
    textures.set(key, { width: entry.width * density, height: entry.height * density });
  }

  const registerGenerated: OnGenerate = (key, width, height) => {
    textures.set(key, { width, height });
    generated.set(key, { width, height });
  };
  const makeGraphics = () => fakeGo('graphics', registerGenerated);
  const addImage = (x: number, y: number, key: string) => {
    const image = fakeGo(key, registerGenerated);
    image.x = x;
    image.y = y;
    images.push(image);
    return image;
  };
  const addContainer = (x: number, y: number, children?: FakeGo[] | FakeGo[][]) => {
    const container = fakeGo('container');
    container.x = x;
    container.y = y;
    if (children) {
      container.add(...children);
    }
    return container;
  };

  const scene = {
    textures: {
      exists: (key: string) => textures.has(key),
      getFrame: (key: string) => textures.get(key) ?? null,
    },
    make: { graphics: () => makeGraphics() },
    add: {
      image: addImage,
      text: (x: number, y: number, text: string) => {
        const label = fakeGo('text');
        label.x = x;
        label.y = y;
        label.text = text;
        return label;
      },
      container: addContainer,
      graphics: () => makeGraphics(),
    },
    time: {
      delayedCall: (delayMs: number, callback: () => void) => {
        const timer: FakeTimerEvent = {
          delayMs,
          callback,
          removed: false,
          fired: false,
          remove(dispatch = false) {
            if (timer.removed) {
              return;
            }
            timer.removed = true;
            if (dispatch) {
              timer.fired = true;
              timer.callback();
            }
          },
        };
        timers.push(timer);
        return timer;
      },
    },
    tweens: { killTweensOf: () => undefined, add: () => undefined },
  } as unknown as Phaser.Scene;

  return { scene, images, generated, timers };
}

function archetypeOf(id: EnemyArchetypeId) {
  const archetype = getEnemyArchetype(id);
  expect(archetype, id).not.toBeNull();
  if (!archetype) {
    throw new Error(`arquétipo ausente: ${id}`);
  }
  return archetype;
}

describe('WP2.2 — integração visual em EnemyVisual (cena fake)', () => {
  it('rigs usam as 4 chaves com escala 1/3, origem por pivot e escala do container', () => {
    const cases = [
      ['heavy', ['char_heavy_body', 'char_heavy_backpack', 'char_heavy_foot', 'char_heavy_hand'], 1.1],
      ['researcher', ['char_researcher_body', 'char_researcher_backpack', 'char_researcher_foot', 'char_researcher_hand'], 1],
      ['boss_warden', ['boss_warden_body', 'boss_warden_backpack', 'boss_warden_foot', 'boss_warden_hand'], 1.45],
    ] as const;

    for (const [id, keys, rigScale] of cases) {
      const { scene, images } = fakeEnemyScene(catalog.assets);
      const visual = new EnemyVisual(scene, archetypeOf(id), catalog);
      const rigBody = (visual.root as unknown as FakeGo).children[0];
      expect(rigBody, `rigBody de ${id}`).toBeDefined();
      expect(rigBody!.scaleX, `escala X de ${id}`).toBeCloseTo(rigScale, 10);
      expect(rigBody!.scaleY, `escala Y de ${id}`).toBeCloseTo(rigScale, 10);

      for (const key of keys) {
        const parts = images.filter((image) => image.key === key);
        expect(parts.length, `peças ${key}`).toBeGreaterThan(0);
        const entry = entryOf(key);
        for (const part of parts) {
          expect(part.scaleX, `scale.x de ${key}`).toBeCloseTo(1 / 3, 10);
          expect(part.scaleY, `scale.y de ${key}`).toBeCloseTo(1 / 3, 10);
          expect(part.originX, `origin.x de ${key}`).toBeCloseTo(entry.pivot.x / entry.width, 10);
          expect(part.originY, `origin.y de ${key}`).toBeCloseTo(entry.pivot.y / entry.height, 10);
        }
      }
      visual.destroy();
    }
  });

  it('mutantes alternam idle/move com flipX e origem base-centro', () => {
    for (const id of ['mutant_stalker', 'mutant_brute'] as const) {
      const spec = enemyVisualSpecFor(id);
      if (spec.kind !== 'mutant') {
        throw new Error(`esperado spec mutante: ${id}`);
      }
      const { scene, images } = fakeEnemyScene(catalog.assets);
      const visual = new EnemyVisual(scene, archetypeOf(id), catalog);
      const idle = images.find((image) => image.key === spec.idle);
      const move = images.find((image) => image.key === spec.move);
      expect(idle, `${id} idle`).toBeDefined();
      expect(move, `${id} move`).toBeDefined();

      for (const frame of [idle!, move!]) {
        expect(frame.originX, `${id} origin.x`).toBeCloseTo(0.5, 10);
        expect(frame.originY, `${id} origin.y`).toBeCloseTo(1, 10);
        expect(frame.scaleX, `${id} scale.x`).toBeCloseTo(1 / 3, 10);
        expect(frame.scaleY, `${id} scale.y`).toBeCloseTo(1 / 3, 10);
      }
      expect(move!.visible, `${id} idle inicial`).toBe(false);
      expect(idle!.visible, `${id} idle inicial`).toBe(true);

      visual.setFacing(-1);
      expect(idle!.flipX, `${id} flipX esquerda`).toBe(true);
      expect(move!.flipX, `${id} flipX esquerda`).toBe(true);
      visual.setFacing(1);
      expect(idle!.flipX, `${id} flipX direita`).toBe(false);
      expect(move!.flipX, `${id} flipX direita`).toBe(false);

      visual.update(16, 0.5);
      expect(move!.visible, `${id} move ao correr`).toBe(true);
      expect(idle!.visible, `${id} idle ao correr`).toBe(false);
      visual.update(16, 0);
      expect(move!.visible, `${id} move parado`).toBe(false);
      expect(idle!.visible, `${id} idle parado`).toBe(true);
      visual.destroy();
    }
  });

  it('cai no fallback geométrico quando a chave falta ou está indisponível', () => {
    const body = entryOf('char_heavy_body');
    for (const mode of ['missing', 'unavailable'] as const) {
      const assets: Record<string, AssetEntry> = { ...catalog.assets };
      if (mode === 'missing') {
        delete assets['char_heavy_body'];
      } else {
        assets['char_heavy_body'] = { ...body, available: false };
      }
      const reduced: AssetCatalog = { ...catalog, assets };
      const { scene, images, generated } = fakeEnemyScene(assets);
      const visual = new EnemyVisual(scene, archetypeOf('heavy'), reduced);

      expect(generated.has('char_heavy_body'), `${mode}: textura de fallback`).toBe(true);
      expect(generated.get('char_heavy_body'), `${mode}: dimensão do fallback`).toEqual({
        width: 36, height: 44,
      });
      const fallbackPart = images.find((image) => image.key === 'char_heavy_body');
      expect(fallbackPart, `${mode}: imagem de fallback`).toBeDefined();
      // Textura de fallback é 1×: escala 1 preserva 36×44 lógicos.
      expect(fallbackPart!.scaleX, `${mode}: escala lógica`).toBeCloseTo(1, 10);
      expect(fallbackPart!.scaleY, `${mode}: escala lógica`).toBeCloseTo(1, 10);
      expect(fallbackPart!.originX, `${mode}: origem por pivot`).toBeCloseTo(0.5, 10);
      expect(fallbackPart!.originY, `${mode}: origem por pivot`).toBeCloseTo(1, 10);
      visual.destroy();
    }
  });

  it('createRigPreview monta os 5 previews P2-B com a arte de gameplay correta', () => {
    for (const [faction, keys] of [
      ['heavy', ['char_heavy_body', 'char_heavy_backpack', 'char_heavy_foot', 'char_heavy_hand']],
      ['researcher', ['char_researcher_body', 'char_researcher_backpack', 'char_researcher_foot', 'char_researcher_hand']],
      ['mutant_stalker', ['enemy_mutant_stalker_idle', 'enemy_mutant_stalker_move']],
      ['mutant_brute', ['enemy_mutant_brute_idle', 'enemy_mutant_brute_move']],
      ['boss_warden', ['boss_warden_body', 'boss_warden_backpack', 'boss_warden_foot', 'boss_warden_hand']],
    ] as const) {
      const { scene, images } = fakeEnemyScene(catalog.assets);
      const preview = createRigPreview(scene, catalog, faction);
      expect(preview.root, `preview ${faction}`).toBeDefined();
      for (const key of keys) {
        expect(
          images.some((image) => image.key === key),
          `${faction}: arte ${key} no preview`,
        ).toBe(true);
      }
      preview.update(0, 16);
      preview.destroy();
    }
  });
});

describe('P5.5 (#10) — hit-flash branco em EnemyVisual', () => {
  const TRACKED_HEAVY_KEYS = new Set([
    'char_heavy_body',
    'char_heavy_backpack',
    'char_heavy_foot',
  ]);

  function trackedParts(images: FakeGo[]): FakeGo[] {
    return images.filter((image) => TRACKED_HEAVY_KEYS.has(image.key));
  }

  it('flashHit aplica setTintFill(0xffffff) nas partImages e restaura o tint base após ~75ms', () => {
    const { scene, images, timers } = fakeEnemyScene(catalog.assets);
    const visual = new EnemyVisual(scene, archetypeOf('heavy'), catalog);
    visual.setSelectedAsset('char_heavy_body');
    const parts = trackedParts(images);
    expect(parts.length).toBeGreaterThanOrEqual(4);

    visual.flashHit();

    expect(timers).toHaveLength(1);
    expect(timers[0]?.delayMs).toBe(75);
    for (const part of parts) {
      expect(part.tintFill, `${part.key} em flash`).toBe(0xffffff);
    }

    timers[0]?.callback();
    // Restaura o tint base: seleção do lab, bota traseira e clearTint demais.
    const body = parts.find((part) => part.key === 'char_heavy_body');
    const backpack = parts.find((part) => part.key === 'char_heavy_backpack');
    const feet = parts.filter((part) => part.key === 'char_heavy_foot');
    expect(body?.tint).toBe(0xfff0a0);
    expect(body?.tintFill).toBeNull();
    expect(backpack?.tint).toBeNull();
    expect(backpack?.tintFill).toBeNull();
    expect(feet.map((foot) => foot.tint).sort()).toEqual(
      [0xc4ccc4, null].sort(),
    );
    for (const foot of feet) {
      expect(foot.tintFill).toBeNull();
    }
    expect(() => {
      visual.destroy();
      visual.destroy();
    }).not.toThrow();
  });

  it('setDead, reset e destroy cancelam o timer e restauram o tint sem deixar flash preso', () => {
    const first = fakeEnemyScene(catalog.assets);
    const visual = new EnemyVisual(first.scene, archetypeOf('heavy'), catalog);
    visual.setSelectedAsset('char_heavy_body');
    const parts = trackedParts(first.images);

    visual.flashHit();
    const deadTimer = first.timers[0];
    expect(deadTimer).toBeDefined();
    visual.setDead();
    expect(deadTimer?.removed).toBe(true);
    for (const part of parts) {
      expect(part.tintFill, `${part.key} após setDead`).toBeNull();
    }

    visual.reset();
    expect(visual.getState()).toBe('patrol');
    const body = parts.find((part) => part.key === 'char_heavy_body');
    expect(body?.tint).toBe(0xfff0a0);

    visual.flashHit();
    const resetTimer = first.timers.at(-1);
    expect(resetTimer).not.toBe(deadTimer);
    expect(resetTimer?.delayMs).toBe(75);
    visual.reset();
    expect(resetTimer?.removed).toBe(true);
    expect(body?.tint).toBe(0xfff0a0);

    visual.flashHit();
    const destroyTimer = first.timers.at(-1);
    visual.destroy();
    expect(destroyTimer?.removed).toBe(true);
    // flashHit após destroy é no-op (não agenda novo timer).
    const timersBefore = first.timers.length;
    visual.flashHit();
    expect(first.timers.length).toBe(timersBefore);
  });

  it('fallback sem setTintFill/time não lança e restaura o tint base; fallback geométrico também pisca', () => {
    const { scene, images, timers } = fakeEnemyScene(catalog.assets);
    delete (scene as unknown as { time?: unknown }).time;
    const visual = new EnemyVisual(scene, archetypeOf('heavy'), catalog);
    visual.setSelectedAsset('char_heavy_body');
    const parts = trackedParts(images);
    for (const part of parts) {
      delete (part as unknown as { setTintFill?: unknown }).setTintFill;
    }
    const body = parts.find((part) => part.key === 'char_heavy_body');
    expect(body).toBeDefined();
    const seenTints: number[] = [];
    const originalSetTint = body!.setTint;
    body!.setTint = function setTintSpy(value: number): FakeGo {
      seenTints.push(value);
      return originalSetTint.call(this, value);
    };

    expect(() => visual.flashHit()).not.toThrow();
    expect(seenTints).toEqual([0xffffff, 0xfff0a0]);
    expect(body!.tint).toBe(0xfff0a0);
    expect(timers).toHaveLength(0);
    visual.destroy();

    const reducedCatalog: AssetCatalog = {
      ...catalog,
      assets: (() => {
        const assets: Record<string, AssetEntry> = { ...catalog.assets };
        assets['char_heavy_body'] = {
          ...entryOf('char_heavy_body'),
          available: false,
        };
        return assets;
      })(),
    };
    const geometric = fakeEnemyScene(reducedCatalog.assets);
    const fallbackVisual = new EnemyVisual(
      geometric.scene,
      archetypeOf('heavy'),
      reducedCatalog,
    );
    const fallbackBody = geometric.images.find(
      (image) => image.key === 'char_heavy_body',
    );
    expect(fallbackBody).toBeDefined();
    fallbackVisual.flashHit();
    expect(fallbackBody?.tintFill).toBe(0xffffff);
    geometric.timers.at(-1)?.callback();
    expect(fallbackBody?.tintFill).toBeNull();
    fallbackVisual.destroy();
  });
});
