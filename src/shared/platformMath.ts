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

/** `true` apenas para o bloco plataforma. */
export function isPlatformTile(tile: SectorTileKind): boolean {
  return tile === PLATFORM_TILE;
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
