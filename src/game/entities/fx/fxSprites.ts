/**
 * Efeitos visuais pontuais do lote v4 (F4), sem estado próprio.
 *
 * Cada função cria um GameObject, anima com tween/timer e se autodestrói.
 * Se a textura não existir (catálogo ausente/carregamento falhou), a função
 * usa a forma geométrica do `fallback` do catálogo — o gameplay nunca depende
 * de FX.
 *
 * Escala: `getCatalogDisplayScale` converte o frame físico 3× em tamanho
 * lógico (1/3), e `catalogPivotOrigin` converte o pivot lógico do catálogo em
 * origem normalizada. Nenhum caminho multiplica pelo `pixelDensity` de novo.
 */
import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../../shared/assets';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../../assets/catalogDisplay';

const DUST_KEY = 'fx_dust_puff';
const FLASH_KEY = 'fx_explosion_flash';
const EXPLOSION_FRAMES = ['fx_explosion_1', 'fx_explosion_2', 'fx_explosion_3'];

/** Origem padrão quando a entrada de catálogo não está disponível. */
const DEFAULT_ORIGIN = { x: 0.5, y: 1 };

function originOf(entry: AssetEntry | undefined): { x: number; y: number } {
  return entry ? catalogPivotOrigin(entry) : DEFAULT_ORIGIN;
}

/** Escala lógica de um sprite cujo tamanho desejado é `logicalWidth`. */
function scaledToWidth(
  scene: Phaser.Scene,
  entry: AssetEntry,
  logicalWidth: number,
): number {
  const base = getCatalogDisplayScale(scene, entry).x;
  return Math.max(1, logicalWidth / entry.width) * base;
}

/** Poeira de aterrissagem/pouso. Origem no chão (pivot base). */
export function spawnDustPuff(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  x: number,
  y: number,
  strength = 1,
): void {
  if (!scene.textures.exists(DUST_KEY)) {
    return;
  }

  const entry = catalog.assets[DUST_KEY];
  const base = entry ? getCatalogDisplayScale(scene, entry).x : 1;
  const image = scene.add
    .image(x, y, DUST_KEY)
    .setDepth(4)
    .setAlpha(0.75)
    .setScale(base * 0.7 * strength);

  const origin = originOf(entry);
  image.setOrigin(origin.x, origin.y);

  scene.tweens.add({
    targets: image,
    alpha: 0,
    scale: base * 1.25 * strength,
    duration: 380,
    ease: 'Quad.easeOut',
    onComplete: () => image.destroy(),
  });
}

/**
 * Clarão âmbar do primeiro estágio da explosão (`fx_explosion_flash`).
 * Com PNG ausente, cai num círculo proporcional usando a cor do `fallback`.
 */
function spawnExplosionFlash(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  x: number,
  y: number,
  radius: number,
): void {
  const entry = catalog.assets[FLASH_KEY];

  if (entry && scene.textures.exists(FLASH_KEY)) {
    const scale = scaledToWidth(scene, entry, radius);
    const origin = catalogPivotOrigin(entry);
    const image = scene.add
      .image(x, y, FLASH_KEY)
      .setDepth(7)
      .setOrigin(origin.x, origin.y)
      .setScale(scale * 0.55)
      .setAlpha(0.95);

    scene.tweens.add({
      targets: image,
      alpha: 0,
      scale,
      duration: 160,
      ease: 'Quad.easeOut',
      onComplete: () => image.destroy(),
    });
    return;
  }

  // Fallback geométrico: mesmo clarão curto, sem depender de textura carregada.
  const parsed = Number.parseInt((entry?.fallback.color ?? '#fef08a').replace('#', ''), 16);
  const color = Number.isFinite(parsed) ? parsed : 0xfef08a;
  const circleRadius = Math.max(8, Math.min(radius * 0.5, 48));
  const graphics = scene.add.graphics().setDepth(7).setAlpha(0.9);
  graphics.fillStyle(color, 1);
  graphics.fillCircle(x, y, circleRadius);

  scene.tweens.add({
    targets: graphics,
    alpha: 0,
    duration: 160,
    ease: 'Quad.easeOut',
    onComplete: () => graphics.destroy(),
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
  spawnExplosionFlash(scene, catalog, x, y, radius);

  const first = EXPLOSION_FRAMES[0];
  if (!first || !scene.textures.exists(first)) {
    return;
  }

  const entry = catalog.assets[first];
  const scale = entry ? scaledToWidth(scene, entry, radius) : Math.max(1, radius / 48);
  const image = scene.add
    .image(x, y, first)
    .setDepth(7)
    .setScale(scale * 0.55)
    .setAlpha(0.95);
  const origin = originOf(entry);
  image.setOrigin(origin.x, origin.y);

  scene.tweens.add({
    targets: image,
    scale,
    duration: 150,
    ease: 'Quad.easeOut',
  });

  const advance = (index: number): void => {
    const next = EXPLOSION_FRAMES[index];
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
