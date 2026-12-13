/**
 * Efeitos visuais pontuais do lote v4 (F4), sem estado próprio.
 *
 * Cada função cria um GameObject, anima com tween/timer e se autodestrói.
 * Se a textura não existir (catálogo ausente/carregamento falhou), a função
 * não faz nada — o gameplay nunca depende de FX.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../../shared/assets';
import { getCatalogDisplayScale } from '../../assets/catalogDisplay';

/** Poeira de aterrissagem/pouso. Origem no chão (pivot base). */
export function spawnDustPuff(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  x: number,
  y: number,
  strength = 1,
): void {
  if (!scene.textures.exists('fx_dust_puff')) {
    return;
  }

  const entry = catalog.assets['fx_dust_puff'];
  const base = entry ? getCatalogDisplayScale(scene, entry).x : 1;
  const image = scene.add
    .image(x, y, 'fx_dust_puff')
    .setDepth(4)
    .setAlpha(0.75)
    .setScale(base * 0.7 * strength);

  if (entry) {
    image.setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height);
  } else {
    image.setOrigin(0.5, 1);
  }

  scene.tweens.add({
    targets: image,
    alpha: 0,
    scale: base * 1.25 * strength,
    duration: 380,
    ease: 'Quad.easeOut',
    onComplete: () => image.destroy(),
  });
}

/** Sequência de três frames da explosão (âmbar), escalada pelo raio. */
export function spawnExplosionBurst(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  x: number,
  y: number,
  radius: number,
): void {
  const frames = ['fx_explosion_1', 'fx_explosion_2', 'fx_explosion_3'];
  const first = frames[0];
  if (!first || !scene.textures.exists(first)) {
    return;
  }

  const entry = catalog.assets[first];
  const base = entry ? getCatalogDisplayScale(scene, entry).x : 1;
  const scale = Math.max(1, radius / 48) * base;
  const image = scene.add
    .image(x, y, first)
    .setDepth(7)
    .setScale(scale * 0.55)
    .setAlpha(0.95);

  scene.tweens.add({
    targets: image,
    scale,
    duration: 150,
    ease: 'Quad.easeOut',
  });

  const advance = (index: number): void => {
    const next = frames[index];
    if (!next || !scene.textures.exists(next)) {
      scene.tweens.add({
        targets: image,
        alpha: 0,
        scale: scale * 1.15,
        duration: 140,
        onComplete: () => image.destroy(),
      });
      return;
    }

    image.setTexture(next);
    scene.time.delayedCall(70, () => advance(index + 1));
  };

  scene.time.delayedCall(70, () => advance(1));
}
