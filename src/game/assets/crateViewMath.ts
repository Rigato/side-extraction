/**
 * WP4.9 — Cálculo puro da renderização dos caixotes temáticos.
 *
 * Toda dimensão/origem vem da entrada do catálogo; a cena apenas aplica os
 * números. Mantém a escala lógica (1/pixelDensity — 1/3 nos PNGs HD) e o pivot
 * base apoiado no piso do AABB 48×48, sem `setDisplaySize` que esticaria a
 * arte 36×28 para 48×48.
 */
import type Phaser from 'phaser';
import type { AssetEntry } from '../../shared/assets';
import { catalogPivotOrigin, getCatalogDisplayScale, type Scale2D } from './catalogDisplay';

export interface CrateSpriteFrame {
  /** Origem normalizada derivada do pivot lógico do catálogo. */
  readonly origin: Scale2D;
  /** Escala que faz o frame HD ocupar `width × height` lógicos. */
  readonly scale: Scale2D;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
}

export interface CrateBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Frame de exibição de um caixote com textura presente no catálogo. */
export function crateSpriteFrame(
  scene: Pick<Phaser.Scene, 'textures'>,
  entry: AssetEntry,
): CrateSpriteFrame {
  return {
    origin: catalogPivotOrigin(entry),
    scale: getCatalogDisplayScale(scene, entry),
    logicalWidth: entry.width,
    logicalHeight: entry.height,
  };
}

/**
 * Ponto do mundo onde o pivot da arte encosta: centro horizontal do AABB e
 * face inferior (piso). Com pivot base `{x: 0.5, y: 1}`, a caixa cresce para
 * cima e nunca invade o tile abaixo.
 */
export function crateBasePoint(bounds: CrateBounds): Scale2D {
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height,
  };
}

/** Cor de fallback lida do catálogo (hex `#RRGGBB`). */
export function crateFallbackColor(entry: AssetEntry | null | undefined): number {
  const raw = entry?.fallback.color;
  if (typeof raw !== 'string') {
    return 0x39463f;
  }
  const parsed = Number.parseInt(raw.replace(/^#/, ''), 16);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 0xffffff ? parsed : 0x39463f;
}
