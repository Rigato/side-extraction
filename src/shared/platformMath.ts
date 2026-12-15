/**
 * Regras puras do BLOCO PLATAFORMA (v0.4, D1), extraídas para que a física da
 * Onda 2A e os testes possam consumir as mesmas decisões sem Phaser.
 *
 * Convenção de coordenadas: eixo Y crescendo para baixo, então `velocityY < 0`
 * significa **subindo**. `velocityY >= 0` cobre descida e repouso sobre a
 * superfície (colisão por cima).
 */
import type { SectorTileKind } from './sector';

/** O tile `metal` é o bloco plataforma (laje fina alinhada ao topo). */
export const PLATFORM_TILE: SectorTileKind = 'metal';

/**
 * Espessura real (px) da laje visual da passarela (P4/WP4.5).
 *
 * O tile ocupa 48 px no grid, mas a laje desenhada usa só os 12 px superiores.
 * Esta é a constante canônica: o render/corpo Arcade, o raycast do grapple e a
 * varredura de projéteis a reutilizam — nunca duplicar o número 12.
 */
export const PLATFORM_THICKNESS_PX = 12;

/** `true` apenas para o bloco plataforma. */
export function isPlatformTile(tile: SectorTileKind): boolean {
  return tile === PLATFORM_TILE;
}

/**
 * AABB usado por raycast (grapple) e varredura (projétil).
 *
 * Plataformas viram uma laje fina **alinhada ao topo do tile**: a face superior
 * (superfície de caminhada) não muda de altura, a face inferior visual fica em
 * `y + PLATFORM_THICKNESS_PX` e o espaço abaixo fica livre para tiros. Qualquer
 * outro sólido mantém a AABB cheia original.
 */
export interface RaycastSolidBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Forma canônica consumida por `grappleMath` (`SolidBounds`). */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Constrói a AABB de raycast de um tile em coordenadas de mundo. */
export function raycastBoundsForTile(
  x: number,
  y: number,
  width: number,
  height: number,
  tile: SectorTileKind,
): RaycastSolidBounds {
  const h = isPlatformTile(tile) ? Math.min(height, PLATFORM_THICKNESS_PX) : height;
  return {
    x,
    y,
    width,
    height: h,
    left: x,
    right: x + width,
    top: y,
    bottom: y + h,
  };
}

/**
 * Passagem permitida **somente** subindo através de uma plataforma.
 * Qualquer outro sólido (`floor`/`wall`/`fragile`/`vault_door`) é cheio e
 * nunca deixa passar; descender sobre `metal` colide normalmente.
 */
export function canPassFromBelow(tile: SectorTileKind, velocityY: number): boolean {
  return isPlatformTile(tile) && velocityY < 0;
}

/** Verdadeiro quando a resolução vertical deve tratar o sólido como colisão. */
export function collidesVertically(tile: SectorTileKind, velocityY: number): boolean {
  return !canPassFromBelow(tile, velocityY);
}

/**
 * Estar em cima de um bloco plataforma e pressionar `S` sempre derruba:
 * não há agachar sobre a plataforma (decisão do usuário, D1).
 */
export function canDropThrough(tile: SectorTileKind): boolean {
  return isPlatformTile(tile);
}

/**
 * O grapple prende em qualquer sólido, **inclusive na plataforma vinda de
 * baixo** (D1). A direção de aproximação não altera a resposta aqui; a cena
 * decide o ângulo de ancoragem.
 */
export function canGrappleAnchor(_tile: SectorTileKind): boolean {
  return true;
}
