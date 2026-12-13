import type Phaser from 'phaser';
import type { AssetEntry } from '../../shared/assets';

export interface Scale2D {
  readonly x: number;
  readonly y: number;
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
