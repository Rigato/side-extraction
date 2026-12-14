/**
 * WP3.1 — resolução de sprites da BaseScene.
 *
 * Regra de assets (AGENTS.md §3 + plano P3):
 * - se a chave já existe no `asset_catalog.json`, origem/escala vêm SEMPRE de
 *   `catalogPivotOrigin` / `getCatalogDisplayScale` (suporta fallback 1× e PNG
 *   HD 3×); PNG ausente/`available:false` usa o fallback do catálogo;
 * - se a chave P3 ainda não estiver no catálogo (hoje 160 entradas), gera-se
 *   um fallback geométrico local com as dimensões/pivô lógicos do contrato
 *   (`BASE_SCENE_ASSET_SPECS`) — nunca string de caminho solta.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  BASE_SCENE_ASSET_SPECS,
  baseAssetOrigin,
  type BaseAssetSpec,
} from '../../shared/baseSceneMath';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import { createFallbackTexture } from '../assets/fallbackFactory';

export interface ResolvedBaseAsset {
  readonly key: string;
  readonly originX: number;
  readonly originY: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

function drawTile(
  g: Phaser.GameObjects.Graphics,
  spec: BaseAssetSpec,
): void {
  const { width: w, height: h, color, accent } = spec;
  g.fillStyle(color, 1);
  g.fillRect(0, 0, w, h);
  g.lineStyle(1, accent, 0.25);
  g.strokeRect(0.5, 0.5, w - 1, h - 1);
  g.lineStyle(1, accent, 0.14);
  g.lineBetween(w / 2, 1, w / 2, h - 1);
  g.lineBetween(1, h / 2, w - 1, h / 2);
  if (spec.key === 'tile_base_wall') {
    g.fillStyle(0x000000, 0.18);
    g.fillRect(0, h - 6, w, 6);
  }
}

function drawPlatform(
  g: Phaser.GameObjects.Graphics,
  spec: BaseAssetSpec,
): void {
  const { width: w, height: h, color, accent } = spec;
  const strip = 14;
  g.fillStyle(color, 1);
  g.fillRect(0, 0, w, strip);
  g.lineStyle(1, accent, 0.9);
  g.lineBetween(0, 1, w, 1);
  g.lineStyle(1, 0x1c140d, 1);
  g.lineBetween(0, strip - 1, w, strip - 1);
  g.fillStyle(accent, 0.75);
  for (let x = 6; x < w - 4; x += 16) {
    g.fillRect(x, 6, 2, 2);
  }
  // Suportes curtos laterais para leitura de plataforma.
  g.fillStyle(0x2b2118, 0.9);
  g.fillRect(0, strip, 4, Math.min(12, h - strip));
  g.fillRect(w - 4, strip, 4, Math.min(12, h - strip));
}

function drawBackground(
  g: Phaser.GameObjects.Graphics,
  spec: BaseAssetSpec,
): void {
  const { width: w, height: h, color, accent } = spec;
  if (spec.key === 'bg_arena_pit') {
    g.fillStyle(color, 1);
    g.fillRect(0, 0, w, h);
    // Arena industrial: grades escuras, arcos de concreto e faixas de alerta.
    g.fillStyle(0x2a1915, 0.85);
    for (let x = 14; x < w; x += 44) {
      g.fillRect(x, 10, 8, h - 18);
    }
    g.lineStyle(2, accent, 0.25);
    g.strokeRect(6, 6, w - 12, h - 12);
    g.lineStyle(1, accent, 0.18);
    for (let y = 22; y < h - 12; y += 18) {
      g.lineBetween(8, y, w - 8, y);
    }
    g.fillStyle(accent, 0.2);
    for (let x = 34; x < w; x += 72) {
      g.fillCircle(x, 24, 12);
    }
    g.fillStyle(0x090606, 0.65);
    g.fillRect(0, h - 14, w, 14);
    return;
  }
  g.fillStyle(color, 1);
  g.fillRect(0, 0, w, h);
  // Painéis/pilares quentes de bunker.
  g.fillStyle(0x2a1f15, 0.85);
  for (let x = 18; x < w; x += 54) {
    g.fillRect(x, 8, 10, h - 16);
  }
  g.lineStyle(2, accent, 0.28);
  g.strokeRect(6, 6, w - 12, h - 12);
  g.lineStyle(1, accent, 0.2);
  for (let y = 20; y < h - 10; y += 20) {
    g.lineBetween(8, y, w - 8, y);
  }
  // Faixas de luz âmbar.
  g.fillStyle(accent, 0.18);
  for (let x = 38; x < w; x += 54) {
    g.fillCircle(x, 26, 10);
  }
  g.fillStyle(0x0d0906, 0.55);
  g.fillRect(0, h - 12, w, 12);
}

function drawNpc(
  g: Phaser.GameObjects.Graphics,
  spec: BaseAssetSpec,
): void {
  const { width: w, height: h, color, accent } = spec;
  // Corpo/casaco.
  g.fillStyle(color, 1);
  g.fillRoundedRect(7, 18, w - 14, h - 20, 5);
  g.lineStyle(1, 0x120d09, 1);
  g.strokeRoundedRect(7, 18, w - 14, h - 20, 5);
  // Cabeça chibi.
  g.fillStyle(0xb9a98a, 1);
  g.fillCircle(w / 2, 12, 9);
  g.lineStyle(1, 0x2a2015, 1);
  g.strokeCircle(w / 2, 12, 9);
  // Faixa/acento do NPC.
  g.fillStyle(accent, 0.9);
  g.fillRect(9, 26, w - 18, 4);
  g.fillCircle(w / 2, 12, 3);
  g.fillStyle(accent, 0.55);
  g.fillRect(10, h - 5, 6, 4);
  g.fillRect(w - 16, h - 5, 6, 4);
}

function drawProp(
  g: Phaser.GameObjects.Graphics,
  spec: BaseAssetSpec,
): void {
  const { key, width: w, height: h, color, accent } = spec;
  g.fillStyle(0x140f0a, 0.45);
  g.fillEllipse(w / 2, h - 3, w * 0.86, 8);

  if (key === 'prop_base_elevator') {
    g.fillStyle(color, 1);
    g.fillRect(4, 4, w - 8, h - 4);
    g.lineStyle(2, accent, 0.8);
    g.strokeRect(4, 4, w - 8, h - 4);
    g.fillStyle(0x1a130d, 1);
    g.fillRect(10, 14, w - 20, h - 18);
    g.lineStyle(1, accent, 0.7);
    g.lineBetween(w / 2, 14, w / 2, h - 4);
    g.fillStyle(accent, 0.9);
    g.fillTriangle(w / 2, 8, w / 2 - 5, 14, w / 2 + 5, 14);
    return;
  }

  if (key === 'prop_base_weapon_rack') {
    g.fillStyle(color, 1);
    g.fillRect(4, 8, w - 8, h - 8);
    g.lineStyle(1, accent, 0.8);
    g.strokeRect(4, 8, w - 8, h - 8);
    for (let i = 0; i < 3; i += 1) {
      const x = 10 + i * 9;
      g.fillStyle(0x17110c, 1);
      g.fillRect(x, 12, 4, 28);
      g.fillStyle(accent, 0.6);
      g.fillRect(x, 12, 4, 2);
    }
    return;
  }

  if (key === 'prop_base_med_cabinet') {
    g.fillStyle(color, 1);
    g.fillRect(4, 4, w - 8, h - 4);
    g.lineStyle(1, accent, 0.9);
    g.strokeRect(4, 4, w - 8, h - 4);
    g.fillStyle(accent, 0.95);
    g.fillRect(w / 2 - 2, 12, 4, 16);
    g.fillRect(w / 2 - 8, 18, 16, 4);
    g.lineStyle(1, accent, 0.5);
    g.lineBetween(4, h / 2 + 4, w - 4, h / 2 + 4);
    return;
  }

  if (key === 'prop_base_ammo_crate') {
    g.fillStyle(color, 1);
    g.fillRect(2, 8, w - 4, h - 8);
    g.lineStyle(1, accent, 0.85);
    g.strokeRect(2, 8, w - 4, h - 8);
    g.fillStyle(0x1c140d, 1);
    g.fillRect(2, 8, w - 4, 6);
    g.fillStyle(accent, 0.85);
    g.fillRect(8, 20, w - 16, 3);
    return;
  }

  if (key === 'prop_base_workbench') {
    g.fillStyle(color, 1);
    g.fillRect(2, 12, w - 4, 10);
    g.fillRect(6, 22, 5, h - 22);
    g.fillRect(w - 11, 22, 5, h - 22);
    g.lineStyle(1, accent, 0.8);
    g.strokeRect(2, 12, w - 4, 10);
    g.fillStyle(accent, 0.8);
    g.fillRect(14, 4, 10, 8);
    g.fillRect(30, 6, 12, 6);
    return;
  }

  if (key === 'prop_base_pet_station') {
    g.fillStyle(color, 1);
    g.fillRect(5, 22, w - 10, h - 24);
    g.lineStyle(1, accent, 0.85);
    g.strokeRect(5, 22, w - 10, h - 24);
    g.lineStyle(2, accent, 0.8);
    g.lineBetween(12, 22, w / 2, 6);
    g.lineBetween(w / 2, 6, w - 12, 22);
    g.fillStyle(accent, 1);
    g.fillCircle(w / 2, 8, 4);
    g.fillStyle(0x15100b, 1);
    g.fillRect(w / 2 - 6, 30, 12, 6);
    return;
  }

  if (key === 'prop_arena_gate') {
    g.fillStyle(color, 1);
    g.fillRect(2, 4, w - 4, h - 4);
    g.lineStyle(2, accent, 0.9);
    g.strokeRect(2, 4, w - 4, h - 4);
    g.fillStyle(0x120c08, 1);
    g.fillRect(10, 14, w - 20, h - 14);
    g.fillStyle(accent, 0.75);
    for (let x = 15; x < w - 12; x += 10) {
      g.fillRect(x, 18, 4, h - 20);
    }
    g.fillCircle(w / 2, 9, 4);
    return;
  }

  // Fallback genérico (ex.: prop_locker presente no catálogo).
  g.fillStyle(color, 1);
  g.fillRect(4, 4, w - 8, h - 4);
  g.lineStyle(1, accent, 0.8);
  g.strokeRect(4, 4, w - 8, h - 4);
  g.fillStyle(0x17110c, 0.8);
  for (let y = 14; y < h - 10; y += 10) {
    g.fillRect(10, y, w - 20, 3);
  }
}

function createLocalFallbackTexture(
  scene: Phaser.Scene,
  spec: BaseAssetSpec,
): void {
  if (scene.textures.exists(spec.key)) {
    return;
  }
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false);
  try {
    switch (spec.kind) {
      case 'tile':
        drawTile(graphics, spec);
        break;
      case 'platform':
        drawPlatform(graphics, spec);
        break;
      case 'bg':
        drawBackground(graphics, spec);
        break;
      case 'npc':
        drawNpc(graphics, spec);
        break;
      case 'prop':
        drawProp(graphics, spec);
        break;
    }
    graphics.generateTexture(spec.key, spec.width, spec.height);
  } finally {
    graphics.destroy();
  }
}

/**
 * Garante que a chave tem textura (PNG carregado, fallback do catálogo ou
 * fallback geométrico local) e devolve origem/escala no contrato do catálogo.
 */
export function resolveBaseAsset(
  scene: Pick<Phaser.Scene, 'textures'> & { make: Phaser.GameObjects.GameObjectCreator },
  catalog: AssetCatalog | null | undefined,
  key: string,
): ResolvedBaseAsset {
  const entry = catalog?.assets?.[key] ?? null;
  const spec = BASE_SCENE_ASSET_SPECS[key];

  if (entry) {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene as Phaser.Scene, entry);
    }
    if (!scene.textures.exists(entry.key)) {
      // Último recurso: fallback local com as dimensões lógicas do contrato.
      if (spec) {
        createLocalFallbackTexture(scene as Phaser.Scene, spec);
      }
    }
    const origin = catalogPivotOrigin(entry);
    const scale = getCatalogDisplayScale(scene, entry);
    return {
      key: entry.key,
      originX: origin.x,
      originY: origin.y,
      scaleX: scale.x,
      scaleY: scale.y,
    };
  }

  if (!spec) {
    throw new Error(`Asset da Base ausente no catálogo e sem spec local: ${key}`);
  }

  createLocalFallbackTexture(scene as Phaser.Scene, spec);
  const origin = baseAssetOrigin(spec);
  return {
    key: spec.key,
    originX: origin.x,
    originY: origin.y,
    scaleX: 1,
    scaleY: 1,
  };
}

/** TileSprite estático com a escala lógica do catálogo (1/pixelDensity). */
export function addBaseTileSprite(
  scene: Phaser.Scene,
  catalog: AssetCatalog | null | undefined,
  key: string,
  x: number,
  y: number,
  width: number,
  height: number,
): Phaser.GameObjects.TileSprite {
  const resolved = resolveBaseAsset(scene, catalog, key);
  return scene.add
    .tileSprite(x, y, width, height, resolved.key)
    .setOrigin(0, 0)
    .setTileScale(resolved.scaleX, resolved.scaleY);
}

/** Image estático com pivô base-centro/escala lógica lidos do catálogo. */
export function addBaseSprite(
  scene: Phaser.Scene,
  catalog: AssetCatalog | null | undefined,
  key: string,
  x: number,
  y: number,
): Phaser.GameObjects.Image {
  const resolved = resolveBaseAsset(scene, catalog, key);
  return scene.add
    .image(x, y, resolved.key)
    .setOrigin(resolved.originX, resolved.originY)
    .setScale(resolved.scaleX, resolved.scaleY);
}
