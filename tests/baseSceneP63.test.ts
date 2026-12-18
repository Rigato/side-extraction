/**
 * P6.3/WP2 — auditoria do contrato de assets e do wiring da BaseScene 2D.
 *
 * Cobre:
 * - as 19 chaves novas de `BASE_SCENE_ASSET_SPECS` contra o catálogo real
 *   (dimensões/pivôs/kind/HD 3×) e o fallback local sem catálogo;
 * - os laços de parallax, iluminação, portas/LEDs, sombras, NPCs vivos,
 *   partículas, endcaps/dressing, placas, foco `[E]` e cleanup em
 *   `BaseScene.ts` (inspeção de fonte, sem Phaser real).
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type Phaser from 'phaser';
import { describe, expect, it } from 'vitest';
import { catalogPivotOrigin } from '../src/game/assets/catalogDisplay';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import { resolveBaseAsset } from '../src/game/scenes/baseAssets';
import {
  BASE_SCENE_ASSET_SPECS,
  baseAssetOrigin,
  type BaseAssetSpec,
} from '../src/shared/baseSceneMath';
import type { AssetCatalog, AssetEntry, Point } from '../src/shared/assets';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rawCatalog: unknown = JSON.parse(
  readFileSync(resolve(ROOT, 'public/assets/asset_catalog.json'), 'utf8'),
);
const catalog: AssetCatalog = validateCatalog(rawCatalog);

const source = readFileSync(
  resolve(ROOT, 'src/game/scenes/BaseScene.ts'),
  'utf8',
);

function countOccurrences(needle: string): number {
  return source.split(needle).length - 1;
}

function blockBetween(start: string, end: string): string {
  const from = source.indexOf(start);
  expect(from, `início ausente: ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `fim ausente: ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
}

const P63_NEW_KEYS = [
  'bg_industrial_arches',
  'bg_industrial_pipes',
  'bg_industrial_machinery',
  'prop_terminal',
  'prop_vault_door',
  'prop_keycard_reader',
  'light_fixture_cone',
  'light_glow_soft',
  'fx_atmosphere_vignette',
  'fx_dust_mote',
  'fx_fog_wisp',
  'tile_platform_endcap_l',
  'tile_platform_endcap_r',
  'prop_crate',
  'prop_sign_industrial',
  'prop_pipes',
  'prop_vent_duct',
  'prop_cables',
  'prop_light_fixture',
] as const;

type P63NewKey = (typeof P63_NEW_KEYS)[number];

interface ExpectedP63Asset {
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  readonly kind: BaseAssetSpec['kind'];
  readonly density: 1 | 3;
}

const EXPECTED_P63_ASSETS: Readonly<Record<P63NewKey, ExpectedP63Asset>> = {
  bg_industrial_arches: {
    width: 216,
    height: 96,
    pivot: { x: 108, y: 96 },
    kind: 'bg',
    density: 3,
  },
  bg_industrial_pipes: {
    width: 216,
    height: 96,
    pivot: { x: 108, y: 96 },
    kind: 'bg',
    density: 3,
  },
  bg_industrial_machinery: {
    width: 216,
    height: 96,
    pivot: { x: 108, y: 96 },
    kind: 'bg',
    density: 3,
  },
  prop_terminal: {
    width: 36,
    height: 40,
    pivot: { x: 18, y: 40 },
    kind: 'prop',
    density: 3,
  },
  prop_vault_door: {
    width: 48,
    height: 96,
    pivot: { x: 24, y: 96 },
    kind: 'prop',
    density: 3,
  },
  prop_keycard_reader: {
    width: 12,
    height: 16,
    pivot: { x: 6, y: 16 },
    kind: 'prop',
    density: 3,
  },
  light_fixture_cone: {
    width: 192,
    height: 160,
    pivot: { x: 96, y: 0 },
    kind: 'prop',
    density: 1,
  },
  light_glow_soft: {
    width: 128,
    height: 128,
    pivot: { x: 64, y: 64 },
    kind: 'prop',
    density: 1,
  },
  fx_atmosphere_vignette: {
    width: 640,
    height: 360,
    pivot: { x: 0, y: 0 },
    kind: 'bg',
    density: 1,
  },
  fx_dust_mote: {
    width: 16,
    height: 16,
    pivot: { x: 8, y: 8 },
    kind: 'prop',
    density: 1,
  },
  fx_fog_wisp: {
    width: 256,
    height: 96,
    pivot: { x: 128, y: 48 },
    kind: 'prop',
    density: 1,
  },
  tile_platform_endcap_l: {
    width: 6,
    height: 12,
    pivot: { x: 6, y: 0 },
    kind: 'platform',
    density: 3,
  },
  tile_platform_endcap_r: {
    width: 6,
    height: 12,
    pivot: { x: 0, y: 0 },
    kind: 'platform',
    density: 3,
  },
  prop_crate: {
    width: 48,
    height: 48,
    pivot: { x: 24, y: 48 },
    kind: 'prop',
    density: 3,
  },
  prop_sign_industrial: {
    width: 24,
    height: 16,
    pivot: { x: 12, y: 8 },
    kind: 'prop',
    density: 3,
  },
  prop_pipes: {
    width: 48,
    height: 24,
    pivot: { x: 24, y: 24 },
    kind: 'prop',
    density: 3,
  },
  prop_vent_duct: {
    width: 48,
    height: 24,
    pivot: { x: 24, y: 0 },
    kind: 'prop',
    density: 3,
  },
  prop_cables: {
    width: 48,
    height: 24,
    pivot: { x: 24, y: 0 },
    kind: 'prop',
    density: 3,
  },
  prop_light_fixture: {
    width: 48,
    height: 12,
    pivot: { x: 24, y: 0 },
    kind: 'prop',
    density: 3,
  },
};

/** Lê IHDR do PNG direto do cabeçalho (sem dependências externas). */
function pngSize(path: string): { width: number; height: number } {
  const buffer = readFileSync(resolve(ROOT, 'public', path));
  expect(buffer.subarray(1, 4).toString(), `assinatura PNG: ${path}`).toBe(
    'PNG',
  );
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function catalogEntry(key: string): AssetEntry {
  const entry = catalog.assets[key];
  expect(entry, `asset ausente no catálogo: ${key}`).toBeDefined();
  if (!entry) {
    throw new Error(`asset ausente no catálogo: ${key}`);
  }
  return entry;
}

interface FakeFrame {
  readonly width: number;
  readonly height: number;
}

interface FakeSceneResult {
  readonly scene: Phaser.Scene;
  readonly generated: Array<{ key: string; width: number; height: number }>;
}

/** Cena mínima para exercitar `resolveBaseAsset`/fallback local sem Phaser real. */
function fakeBaseScene(frames: Map<string, FakeFrame>): FakeSceneResult {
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

describe('P6.3 — contrato das 19 chaves novas de BASE_SCENE_ASSET_SPECS', () => {
  it('todas as 19 chaves existem, estão publicadas no catálogo e espelham dimensão/pivô/densidade/kind', () => {
    expect(P63_NEW_KEYS).toHaveLength(19);
    expect(new Set(P63_NEW_KEYS).size).toBe(19);

    for (const key of P63_NEW_KEYS) {
      const entry = catalogEntry(key);
      const expected = EXPECTED_P63_ASSETS[key];
      const spec = BASE_SCENE_ASSET_SPECS[key];
      expect(spec, `${key} sem spec local`).toBeDefined();
      if (!spec) {
        continue;
      }

      expect(entry.key, key).toBe(key);
      expect(entry.available, key).toBe(true);
      expect(entry.pixelDensity ?? 1, key).toBe(expected.density);
      expect(entry.width, key).toBe(expected.width);
      expect(entry.height, key).toBe(expected.height);
      expect(entry.pivot, key).toEqual(expected.pivot);
      expect(entry.category, key).toBe(
        key.startsWith('tile_') ? 'world/tiles' : 'world/props',
      );
      expect(entry.path, key).toMatch(
        /^assets\/world\/(?:tiles|props)\/[a-z0-9_]+\.png$/,
      );
      expect(entry.path, key).not.toContain('..');

      const physical = pngSize(entry.path);
      expect(physical.width, `${key} largura física`).toBe(
        expected.width * expected.density,
      );
      expect(physical.height, `${key} altura física`).toBe(
        expected.height * expected.density,
      );

      expect(spec.key, key).toBe(key);
      expect(spec.width, key).toBe(entry.width);
      expect(spec.height, key).toBe(entry.height);
      expect(spec.pivot, key).toEqual(entry.pivot);
      expect(spec.kind, key).toBe(expected.kind);
      expect(baseAssetOrigin(spec), key).toEqual(catalogPivotOrigin(entry));

      // Kind coerente com a categoria: tiles ⇒ tile/platform; fundos ⇒ bg;
      // demais props/iluminação/FX ⇒ prop.
      if (entry.category === 'world/tiles') {
        expect(['tile', 'platform'], key).toContain(spec.kind);
      } else if (key.startsWith('bg_') || key === 'fx_atmosphere_vignette') {
        expect(spec.kind, key).toBe('bg');
      } else {
        expect(spec.kind, key).toBe('prop');
      }
    }
  });

  it('cena consome as 19 chaves publicadas com escala lógica 1/densidade e origem do catálogo', () => {
    const frames = new Map<string, FakeFrame>();
    for (const key of P63_NEW_KEYS) {
      const entry = catalogEntry(key);
      const density = EXPECTED_P63_ASSETS[key].density;
      frames.set(key, {
        width: entry.width * density,
        height: entry.height * density,
      });
    }
    const { scene, generated } = fakeBaseScene(frames);

    for (const key of P63_NEW_KEYS) {
      const entry = catalogEntry(key);
      const expected = catalogPivotOrigin(entry);
      const density = EXPECTED_P63_ASSETS[key].density;
      const resolved = resolveBaseAsset(scene, catalog, key);

      expect(resolved.key, key).toBe(key);
      expect(resolved.scaleX, key).toBeCloseTo(1 / density, 10);
      expect(resolved.scaleY, key).toBeCloseTo(1 / density, 10);
      expect(resolved.originX, key).toBeCloseTo(expected.x, 10);
      expect(resolved.originY, key).toBeCloseTo(expected.y, 10);
    }
    expect(generated).toHaveLength(0);
  });

  it('sem as chaves no catálogo, o fallback local de cada uma preserva dimensões/pivô lógicos', () => {
    const removed = new Set<string>(P63_NEW_KEYS);
    const assets = Object.fromEntries(
      Object.entries(catalog.assets).filter(([key]) => !removed.has(key)),
    );
    const withoutP63: AssetCatalog = { ...catalog, assets };

    for (const key of P63_NEW_KEYS) {
      const spec = BASE_SCENE_ASSET_SPECS[key];
      expect(withoutP63.assets[key], key).toBeUndefined();
      expect(spec, `${key} sem spec local`).toBeDefined();
      if (!spec) {
        continue;
      }

      const { scene, generated } = fakeBaseScene(new Map());
      const resolved: ReturnType<typeof resolveBaseAsset> = resolveBaseAsset(
        scene,
        withoutP63,
        key,
      );

      expect(resolved.key, key).toBe(key);
      expect(resolved.scaleX, key).toBe(1);
      expect(resolved.scaleY, key).toBe(1);
      expect(resolved.originX, key).toBeCloseTo(spec.pivot.x / spec.width, 10);
      expect(resolved.originY, key).toBeCloseTo(spec.pivot.y / spec.height, 10);
      expect(generated, key).toContainEqual({
        key,
        width: spec.width,
        height: spec.height,
      });
    }
  });
});

describe('P6.3 — wiring da BaseScene 2D (inspeção de fonte)', () => {
  const create = blockBetween('  create(): void {', '  override update(');
  const drawBackdrop = blockBetween(
    '  private drawBackdrop(): void {',
    '  private createCeiling(): void {',
  );
  const createCeiling = blockBetween(
    '  private createCeiling(): void {',
    '  private createWingDoors(): void {',
  );
  const createWingDoors = blockBetween(
    '  private createWingDoors(): void {',
    '  private createTerrain(): void {',
  );
  const createTerrain = blockBetween(
    '  private createTerrain(): void {',
    '  private createAmbientFx(): void {',
  );
  const createAmbientFx = blockBetween(
    '  private createAmbientFx(): void {',
    '  private createVignette(): void {',
  );
  const createVignette = blockBetween(
    '  private createVignette(): void {',
    '  private createPlayerShadow(): void {',
  );
  const createPlayerShadow = blockBetween(
    '  private createPlayerShadow(): void {',
    '  private updateNpcLife(): void {',
  );
  const updateNpcLife = blockBetween(
    '  private updateNpcLife(): void {',
    '  private updateStationFocus(',
  );
  const updateStationFocus = blockBetween(
    '  private updateStationFocus(',
    '  private updatePlayerShadow(): void {',
  );
  const updatePlayerShadow = blockBetween(
    '  private updatePlayerShadow(): void {',
    '  private updateAmbientFx(): void {',
  );
  const updateAmbientFx = blockBetween(
    '  private updateAmbientFx(): void {',
    '  private registerSolid(',
  );
  const createPromptText = blockBetween(
    '  private createPromptText(): void {',
    '  private createWingBanners(): void {',
  );
  const createWingBanners = blockBetween(
    '  private createWingBanners(): void {',
    '  private refreshWingBanners(',
  );
  const refreshWingBanners = blockBetween(
    '  private refreshWingBanners(',
    '  private rebuildStations(): void {',
  );
  const rebuildStations = blockBetween(
    '  private rebuildStations(): void {',
    '  private promptPresentation(',
  );
  const update = blockBetween(
    '  override update(time: number, delta: number): void {',
    '  /* ---------------------------------------------------------------------- */',
  );
  const cleanup = source.slice(source.indexOf('  private cleanup(): void {'));

  it('substitui Graphics/listras por parallax real BASE_PARALLAX_LAYERS com setScrollFactor', () => {
    expect(source).toContain('BASE_PARALLAX_LAYERS,');
    expect(source).not.toContain('add.graphics');
    expect(source).not.toContain('.make.graphics');

    expect(drawBackdrop).toContain('for (const layer of BASE_PARALLAX_LAYERS)');
    expect(drawBackdrop).toContain('addBaseTileSprite(');
    expect(drawBackdrop).toContain('.setScrollFactor(layer.scrollFactor, 1)');
    expect(drawBackdrop).toContain('.setDepth(layer.depth)');
    expect(drawBackdrop).toContain('.setAlpha(layer.alpha)');
    expect(drawBackdrop).toContain('.setTint(layer.tint)');
    expect(drawBackdrop).toContain("layer.key === 'bg_base_bunker'");
    expect(drawBackdrop).not.toMatch(/for \(let x/);
    expect(create).toContain('this.drawBackdrop();');
    expect(create.indexOf('this.drawBackdrop();')).toBeLessThan(
      create.indexOf('this.createTerrain();'),
    );
  });

  it('ilumina por Ala com light_fixture_cone/light_glow_soft e vinheta scrollFactor 0 abaixo do prompt', () => {
    expect(source).toContain('BASE_CEILING_LIGHTS,');
    expect(createCeiling).toContain(
      'BASE_CEILING_LIGHTS.forEach((lightDef, index) => {',
    );
    expect(createCeiling).toContain("'prop_light_fixture'");
    expect(createCeiling).toContain("'light_fixture_cone'");
    expect(createCeiling).toContain("'light_glow_soft'");
    expect(createCeiling).toContain('BASE_ARENA_LIGHT_PALETTE.glow');
    expect(createCeiling).toContain('if (lightDef.pulse) {');
    expect(createCeiling).toContain('this.pulseLights.push({');
    expect(createCeiling).toContain('Phaser.BlendModes.ADD');
    expect(create).toContain('this.createCeiling();');

    expect(source).toContain('BASE_SCENE_ASSET_SPECS.fx_atmosphere_vignette');
    expect(createVignette).toContain("'fx_atmosphere_vignette'");
    expect(createVignette).toContain('.setScrollFactor(0)');
    expect(createVignette).toContain('.setDepth(20)');
    expect(createVignette).toContain('this.sceneryObjects.push(vignette);');
    expect(createPromptText).toContain('.setDepth(30)');

    const vignetteDepth = Number(
      /\.setDepth\((\d+)\)/.exec(createVignette)?.[1],
    );
    const promptDepth = Number(
      /\.setDepth\((\d+)\)/.exec(createPromptText)?.[1],
    );
    expect(Number.isFinite(vignetteDepth)).toBe(true);
    expect(Number.isFinite(promptDepth)).toBe(true);
    expect(vignetteDepth).toBe(20);
    expect(promptDepth).toBe(30);
    expect(vignetteDepth).toBeLessThan(promptDepth);
    expect(create).toContain('this.createVignette();');
  });

  it('portas blindadas com prop_vault_door + prop_keycard_reader, LED dinâmico e shades 2/3', () => {
    expect(source).toContain('BASE_WING_DOORS,');
    expect(source).toContain('BASE_WING_SHADE_DEFS,');
    expect(source).toContain('BASE_WING_LED_COLORS,');
    expect(source).toContain('BASE_VAULT_DOOR_SCALE,');

    expect(drawBackdrop).toContain('for (const shadeDef of BASE_WING_SHADE_DEFS)');
    expect(drawBackdrop).toContain('this.wingShades.push({ wing: shadeDef.wing, rect });');
    expect(create).toContain('this.createWingDoors();');

    expect(createWingDoors).toContain(
      "const doorEntry = this.catalog.assets['prop_vault_door'];",
    );
    expect(createWingDoors).toContain('doorEntry?.sockets.reader');
    expect(createWingDoors).toContain('doorEntry?.pivot');
    expect(createWingDoors).toContain('for (const def of BASE_WING_DOORS)');
    expect(createWingDoors).toContain("'prop_vault_door'");
    expect(createWingDoors).toContain("'prop_keycard_reader'");
    expect(createWingDoors).toContain('BASE_VAULT_DOOR_SCALE');
    expect(createWingDoors).toContain('BASE_WING_LED_COLORS.locked');
    expect(createWingDoors).toContain('BASE_WING_LED_COLORS.wing2Unlocked');
    expect(createWingDoors).toContain('BASE_WING_LED_COLORS.wing3Unlocked');
    expect(createWingDoors).toContain('this.doorVisuals.push({');
    expect(createWingDoors).toContain(
      'this.sceneryObjects.push(bulkhead, shadow, sprite, reader, glow, led);',
    );

    expect(rebuildStations).toContain('this.refreshWingBanners(wings);');
    expect(refreshWingBanners).toContain('for (const shade of this.wingShades)');
    expect(refreshWingBanners).toContain(
      'shade.rect.setVisible(!isWingUnlocked(wings, shade.wing));',
    );
    expect(refreshWingBanners).toContain('for (const door of this.doorVisuals)');
    expect(refreshWingBanners).toContain(
      'const unlocked = isWingUnlocked(wings, door.wing);',
    );
    expect(refreshWingBanners).toContain(
      'const color = unlocked ? door.unlockedColor : BASE_WING_LED_COLORS.locked;',
    );
    expect(refreshWingBanners).toContain('door.led.setFillStyle(color, 1);');
    expect(refreshWingBanners).toContain('door.glow.setTint(color);');
    expect(refreshWingBanners).toContain('door.sprite.setTint(unlocked ? 0xffffff : 0xa89a8c);');
  });

  it('sombras de contato sob portas/estações/NPCs e jogador (com posição/alpha/escala dinâmicos)', () => {
    expect(createWingDoors).toContain('.ellipse(def.x, floorTop + 4,');
    expect(rebuildStations).toContain('.ellipse(');
    expect(rebuildStations).toContain('station.y + 3,');
    expect(rebuildStations).toContain(
      'this.stationObjects.push(shadow, glow, sprite, label, indicator);',
    );

    expect(create).toContain('this.createPlayerShadow();');
    expect(create.indexOf('this.player = new Player(')).toBeLessThan(
      create.indexOf('this.createPlayerShadow();'),
    );
    expect(createPlayerShadow).toContain('.ellipse(this.player.x, this.player.y + 4,');
    expect(createPlayerShadow).toContain('this.sceneryObjects.push(this.playerShadow);');
    expect(updatePlayerShadow).toContain('this.playerShadow.setPosition(px, surfaceY + 4);');
    expect(updatePlayerShadow).toContain('this.playerShadow.setAlpha(');
    expect(updatePlayerShadow).toContain('this.playerShadow.setScale(scale, 1);');
  });

  it('NPCs vivos: breathing senoidal por scaleY e flipX para o jogador próximo', () => {
    expect(rebuildStations).toContain("if (station.kind === 'npc') {");
    expect(rebuildStations).toContain('this.npcAnims.push({');
    expect(updateNpcLife).toContain(
      'const breath = Math.sin(this.visualTimeMs * 0.0024 + npc.phase);',
    );
    expect(updateNpcLife).toContain(
      'npc.sprite.scaleY = npc.baseScaleY * (1 + breath * 0.022);',
    );
    expect(updateNpcLife).toContain('if (Math.abs(dx) <= 280) {');
    expect(updateNpcLife).toContain('npc.sprite.setFlipX(dx < 0);');
    expect(updateNpcLife).not.toContain('Math.random');
  });

  it('partículas fx_dust_mote/fx_fog_wisp determinísticas; Math.random só em randomRunSeed', () => {
    expect(createAmbientFx).toContain('for (const mote of BASE_DUST_MOTES)');
    expect(createAmbientFx).toContain("'fx_dust_mote'");
    expect(createAmbientFx).toContain('this.ambientDust.push({');
    expect(createAmbientFx).toContain('this.sceneryObjects.push(image);');
    expect(createCeiling).toContain("'fx_fog_wisp'");
    expect(createCeiling).toContain('this.ambientWisps.push({');
    expect(create).toContain('this.createAmbientFx();');

    expect(updateAmbientFx).toContain('for (const dust of this.ambientDust)');
    expect(updateAmbientFx).toContain('for (const wisp of this.ambientWisps)');
    expect(updateAmbientFx).toContain('for (const pulse of this.pulseLights)');
    expect(updateAmbientFx).toContain('dust.image.x =');
    expect(updateAmbientFx).toContain('wisp.image.x =');
    expect(updateAmbientFx).toContain('pulse.image.setAlpha(pulse.baseAlpha * factor);');

    expect(countOccurrences('Math.random')).toBe(1);
    const randomRunSeed = blockBetween(
      'function randomRunSeed(): number {',
      'interface Destroyable',
    );
    expect(randomRunSeed).toContain('Math.random');
  });

  it('plataformas recebem endcaps l/r e set dressing BASE_PLATFORM_DRESSING sem colisão', () => {
    expect(source).toContain('BASE_PLATFORM_DRESSING,');
    expect(create).toContain('this.createTerrain();');
    expect(createTerrain).toContain('for (const platform of BASE_PLATFORMS)');
    expect(createTerrain).toContain("'tile_platform_endcap_l'");
    expect(createTerrain).toContain("'tile_platform_endcap_r'");
    expect(createTerrain).toContain('platform.x + platform.width');
    expect(createTerrain).toContain('this.sceneryObjects.push(capLeft, capRight);');
    expect(createTerrain).toContain('for (const dressing of BASE_PLATFORM_DRESSING)');
    expect(createTerrain).toContain('this.sceneryObjects.push(prop);');
  });

  it('placas de Ala em BASE_WING_BANNER_Y (560–620) com moldura metálica e estado bloqueado', () => {
    expect(source).toContain('BASE_WING_BANNERS,');
    expect(source).toContain('BASE_WING_BANNER_Y,');
    expect(createWingBanners).toContain('for (const def of BASE_WING_BANNERS)');
    expect(createWingBanners).toContain('BASE_WING_BANNER_Y');
    expect(createWingBanners).toContain('.setStrokeStyle(1, 0x8a6230, 0.75)');
    expect(createWingBanners).toContain(
      'this.wingBanners.push({ wing: def.wing, frame, title, lock });',
    );
    expect(create).toContain('this.createWingBanners();');
    expect(create.indexOf('this.createWingBanners();')).toBeLessThan(
      create.indexOf('this.rebuildStations();'),
    );

    expect(refreshWingBanners).toContain(
      "banner.title.setColor(unlocked ? COLORS.amberText : '#7a6548');",
    );
    expect(refreshWingBanners).toContain('banner.frame.setStrokeStyle(');
    expect(refreshWingBanners).toContain(
      "'BLOQUEADA · USE O TERMINAL DA BASE [E]'",
    );
  });

  it('foco [E] destaca a estação atual com pulso no glow, rótulo claro e seta', () => {
    expect(update).toContain('this.updateStationFocus(this.nearestStation);');
    expect(rebuildStations).toContain("'▼'");
    expect(rebuildStations).toContain('this.stationVisuals.push({');
    expect(updateStationFocus).toContain('const focusedId = station?.id ?? null;');
    expect(updateStationFocus).toContain(
      'const focused = visual.station.id === focusedId;',
    );
    expect(updateStationFocus).toContain('visual.glow.setAlpha(');
    expect(updateStationFocus).toContain(
      'visual.glow.setScale(focusScale, focusScale);',
    );
    expect(updateStationFocus).toContain("visual.label.setColor('#fff1c9');");
    expect(updateStationFocus).toContain(
      'visual.indicator.setAlpha(0.45 + 0.55 * pulse);',
    );
    expect(updateStationFocus).toContain('visual.indicator.setY(');
    expect(updateStationFocus).toContain('visual.label.setColor(visual.baseLabelColor);');
    expect(updateStationFocus).toContain('visual.indicator.setAlpha(0);');
  });

  it('cleanup destrói e zera todos os novos objetos/arrays e é ligado a SHUTDOWN/DESTROY', () => {
    expect(countOccurrences('this.cleanup, this);')).toBe(2);
    expect(source).toContain('Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this');
    expect(source).toContain('Phaser.Scenes.Events.DESTROY, this.cleanup, this');

    expect(cleanup).toContain('for (const object of this.stationObjects) {');
    expect(cleanup).toContain('for (const banner of this.wingBanners) {');
    expect(cleanup).toContain('banner.frame.destroy();');
    expect(cleanup).toContain('banner.title.destroy();');
    expect(cleanup).toContain('banner.lock.destroy();');
    expect(cleanup).toContain('for (const object of this.sceneryObjects) {');
    for (const reset of [
      'this.wingBanners = [];',
      'this.wingShades = [];',
      'this.doorVisuals = [];',
      'this.ambientDust = [];',
      'this.ambientWisps = [];',
      'this.pulseLights = [];',
      'this.sceneryObjects = [];',
      'this.stationVisuals = [];',
      'this.npcAnims = [];',
      'this.playerShadow = null;',
      'this.vignette = null;',
    ]) {
      expect(cleanup, reset).toContain(reset);
    }
  });
});
