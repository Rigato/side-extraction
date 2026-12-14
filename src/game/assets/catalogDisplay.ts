import type Phaser from 'phaser';
import type { AssetEntry } from '../../shared/assets';

export interface Scale2D {
  readonly x: number;
  readonly y: number;
}

/**
 * Origem (anchor) normalizada de uma entrada, derivada do `pivot` LÓGICO do
 * catálogo — nunca do frame físico 3×.
 *
 * `fx_muzzle_flash` (pivot 0,6 / 16×12) -> `{x: 0, y: 0.5}`;
 * `fx_explosion_*` (pivot 24,24 / 48×48) -> `{x: 0.5, y: 0.5}`;
 * `fx_grapple_hook` (pivot 10,5 / 10×10) -> `{x: 1, y: 0.5}`.
 *
 * O clamp mantém a origem dentro de [0,1] mesmo com dados de catálogo
 * inconsistentes; entradas válidas devolvem exatamente `pivot / (width,height)`.
 */
export function catalogPivotOrigin(entry: AssetEntry): Scale2D {
  const axis = (value: number, size: number): number => {
    if (!Number.isFinite(value) || !Number.isFinite(size) || size <= 0) {
      return 0.5;
    }
    return Math.min(1, Math.max(0, value / size));
  };

  return {
    x: axis(entry.pivot.x, entry.width),
    y: axis(entry.pivot.y, entry.height),
  };
}

/**
 * Escala base para uma textura (fallback 1× ou PNG HD 2×/3×) ocupar
 * exatamente `entry.width × entry.height` em unidades lógicas do Phaser.
 *
 * A fonte da verdade é o frame real da textura: se o PNG tem 108×132 e a
 * entrada declara 36×44 lógicos, a escala é 1/3. O `pixelDensity` fica como
 * fallback para quando a textura ainda não existe (ex.: preview antes do load).
 */
export function getCatalogDisplayScale(
  scene: Pick<Phaser.Scene, 'textures'>,
  entry: AssetEntry,
): Scale2D {
  if (scene.textures.exists(entry.key)) {
    const frame = scene.textures.getFrame(entry.key);
    if (frame && frame.width > 0 && frame.height > 0) {
      return {
        x: entry.width / frame.width,
        y: entry.height / frame.height,
      };
    }
  }

  const density = entry.pixelDensity ?? 1;
  return { x: 1 / density, y: 1 / density };
}
