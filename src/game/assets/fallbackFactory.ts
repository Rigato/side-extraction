import type Phaser from 'phaser';
import type { AssetEntry } from '../../shared/assets';

const FALLBACK_COLOR = 0x777777;

function parseColor(color: string): number {
  const parsed = Number.parseInt(color.replace(/^#/, ''), 16);
  return Number.isFinite(parsed) ? parsed : FALLBACK_COLOR;
}

function clampChannel(value: number): number {
  return Math.min(255, Math.max(0, value));
}

function shade(color: number, delta: number): number {
  const red = clampChannel(((color >> 16) & 0xff) + delta);
  const green = clampChannel(((color >> 8) & 0xff) + delta);
  const blue = clampChannel((color & 0xff) + delta);
  return (red << 16) | (green << 8) | blue;
}

function drawRect(
  graphics: Phaser.GameObjects.Graphics,
  color: number,
  width: number,
  height: number,
): void {
  const inset = 1;
  const drawWidth = Math.max(1, width - inset * 2);
  const drawHeight = Math.max(1, height - inset * 2);

  graphics.fillStyle(color, 1);
  graphics.fillRect(inset, inset, drawWidth, drawHeight);
  graphics.lineStyle(1, shade(color, -46), 1);
  graphics.strokeRect(inset, inset, drawWidth, drawHeight);
}

function drawCapsule(
  graphics: Phaser.GameObjects.Graphics,
  color: number,
  width: number,
  height: number,
): void {
  const inset = 1;
  const drawWidth = Math.max(1, width - inset * 2);
  const drawHeight = Math.max(1, height - inset * 2);
  const radius = Math.max(1, Math.min(drawWidth, drawHeight) / 2);

  graphics.fillStyle(color, 1);
  graphics.fillRoundedRect(inset, inset, drawWidth, drawHeight, radius);
  graphics.lineStyle(1, shade(color, -46), 1);
  graphics.strokeRoundedRect(inset, inset, drawWidth, drawHeight, radius);
}

function drawCircle(
  graphics: Phaser.GameObjects.Graphics,
  color: number,
  width: number,
  height: number,
): void {
  const radius = Math.max(1, Math.min(width, height) / 2 - 1);
  const centerX = width / 2;
  const centerY = height / 2;

  graphics.fillStyle(color, 1);
  graphics.fillCircle(centerX, centerY, radius);
  graphics.lineStyle(1, shade(color, -46), 1);
  graphics.strokeCircle(centerX, centerY, radius);
}

/**
 * Silhueta proporcional de arma: corpo, cano, carregador, empunhadura e coronha.
 * Todos os pontos são frações de width/height do catálogo.
 */
function drawWeapon(
  graphics: Phaser.GameObjects.Graphics,
  color: number,
  width: number,
  height: number,
): void {
  const outline = shade(color, -50);
  const drawPart = (
    x: number,
    y: number,
    partWidth: number,
    partHeight: number,
    outlined = true,
  ): void => {
    graphics.fillStyle(color, 1);
    graphics.fillRect(x, y, Math.max(1, partWidth), Math.max(1, partHeight));
    if (outlined) {
      graphics.lineStyle(1, outline, 1);
      graphics.strokeRect(x, y, Math.max(1, partWidth), Math.max(1, partHeight));
    }
  };

  // Coronha.
  drawPart(0, height * 0.26, width * 0.08, height * 0.22);
  // Corpo.
  drawPart(width * 0.08, height * 0.22, width * 0.56, height * 0.34);
  // Cano.
  drawPart(width * 0.62, height * 0.3, width * 0.34, height * 0.1);
  // Empunhadura.
  drawPart(width * 0.16, height * 0.54, width * 0.1, height * 0.24);
  // Carregador.
  drawPart(width * 0.3, height * 0.56, width * 0.13, height * 0.36);
}

function drawTileGrid(
  graphics: Phaser.GameObjects.Graphics,
  color: number,
  width: number,
  height: number,
): void {
  graphics.lineStyle(1, shade(color, 38), 0.3);
  graphics.lineBetween(width / 2, 1, width / 2, height - 1);
  graphics.lineBetween(1, height / 2, width - 1, height / 2);
}

/**
 * Cria a textura geométrica de fallback para uma entrada do catálogo.
 * Não recria se a chave já existir (fallback prévio ou PNG carregado).
 */
export function createFallbackTexture(scene: Phaser.Scene, entry: AssetEntry): void {
  if (scene.textures.exists(entry.key)) {
    return;
  }

  const width = entry.width;
  const height = entry.height;
  const color = parseColor(entry.fallback.color);
  const graphics = scene.make.graphics({ x: 0, y: 0 }, false);

  switch (entry.fallback.shape) {
    case 'rect':
      drawRect(graphics, color, width, height);
      break;
    case 'capsule':
      drawCapsule(graphics, color, width, height);
      break;
    case 'circle':
      drawCircle(graphics, color, width, height);
      break;
    case 'weapon':
      drawWeapon(graphics, color, width, height);
      break;
  }

  if (entry.key.startsWith('tile_')) {
    drawTileGrid(graphics, color, width, height);
  }

  graphics.generateTexture(entry.key, width, height);
  graphics.destroy();
}
