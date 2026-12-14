/**
 * Profundidade de cenário da raid (WP0.3, Arte P0.3).
 *
 * `planRaidBackdrop` é pura e determinística: escolhe, por sala, um painel
 * industrial (`bg_industrial_*`) que será desenhado BEM abaixo de piso/props,
 * sem colisão e sem competir com as silhuetas (alpha baixo + tint escuro).
 *
 * `createRaidBackdrop` consome o plano na cena. Regra de fallback: painel cuja
 * textura não está disponível no catálogo é simplesmente OMITIDO — nada de
 * placeholder chamativo.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import { mulberry32 } from '../../shared/rng';
import { seedForRoom } from '../../shared/procgen/seedMath';
import type { SectorLayout, SectorRoom } from '../../shared/sector';
import { getCatalogDisplayScale } from '../assets/catalogDisplay';

export const RAID_BACKDROP_KEYS = {
  pipes: 'bg_industrial_pipes',
  machinery: 'bg_industrial_machinery',
  arches: 'bg_industrial_arches',
} as const;

export type RaidBackdropLayerId = keyof typeof RAID_BACKDROP_KEYS;

/** Altura lógica dos painéis (catálogo: 216×96). */
export const RAID_BACKDROP_HEIGHT = 96;

export interface RaidBackdropLayerSpec {
  readonly id: RaidBackdropLayerId;
  readonly key: string;
  readonly depth: number;
  readonly alpha: number;
  readonly tint: number;
  /** Parallax sutil (1 = preso ao mundo). */
  readonly scrollFactorX: number;
  readonly scrollFactorY: number;
}

/**
 * Camadas da mais distante para a mais próxima. Todas ficam abaixo do grid
 * (-10), do piso/props (0…1.25) e acima do fundo chapado (-30).
 */
export const RAID_BACKDROP_LAYERS: readonly RaidBackdropLayerSpec[] = [
  {
    id: 'arches',
    key: RAID_BACKDROP_KEYS.arches,
    depth: -26,
    alpha: 0.22,
    tint: 0x1d2a27,
    scrollFactorX: 0.94,
    scrollFactorY: 0.96,
  },
  {
    id: 'machinery',
    key: RAID_BACKDROP_KEYS.machinery,
    depth: -24,
    alpha: 0.16,
    tint: 0x1a2522,
    scrollFactorX: 0.97,
    scrollFactorY: 0.98,
  },
  {
    id: 'pipes',
    key: RAID_BACKDROP_KEYS.pipes,
    depth: -22,
    alpha: 0.13,
    tint: 0x182420,
    scrollFactorX: 1,
    scrollFactorY: 1,
  },
] as const;

export interface RaidBackdropPlacement {
  readonly key: string;
  readonly id: RaidBackdropLayerId;
  readonly roomId: string;
  /** Canto superior esquerdo do painel em px de mundo. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly alpha: number;
  readonly tint: number;
  readonly scrollFactorX: number;
  readonly scrollFactorY: number;
}

function layerForRoom(room: SectorRoom): RaidBackdropLayerId | null {
  switch (room.kind) {
    case 'spawn':
      // Sala inicial permanece limpa para leitura imediata do operador.
      return null;
    case 'corridor':
    case 'shaft':
      return 'pipes';
    case 'hall':
      return 'machinery';
    case 'walkway':
      return 'arches';
    case 'extraction':
      return 'arches';
    case 'vault':
      return 'machinery';
    default:
      return null;
  }
}

function specOf(id: RaidBackdropLayerId): RaidBackdropLayerSpec {
  const spec = RAID_BACKDROP_LAYERS.find((candidate) => candidate.id === id);
  // A lista acima é exaustiva; o fallback evita `undefined` sob strict.
  return spec ?? (RAID_BACKDROP_LAYERS[0] as RaidBackdropLayerSpec);
}

/**
 * Plano de painéis por sala. Largura = largura da sala + 48 px (tiling
 * discreto), base alinhada ao piso. Em salões/cofres, uma segunda camada
 * (arches) aparece em 35% das salas para dar profundidade sem poluir.
 */
export function planRaidBackdrop(layout: SectorLayout): RaidBackdropPlacement[] {
  const placements: RaidBackdropPlacement[] = [];

  for (const room of layout.rooms) {
    const primary = layerForRoom(room);
    if (!primary) {
      continue;
    }

    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:backdrop`));
    const floorTop = room.bounds.y + room.bounds.height - 48;
    const used = new Set<RaidBackdropLayerId>();
    const push = (id: RaidBackdropLayerId): void => {
      if (used.has(id)) {
        return;
      }
      const spec = specOf(id);
      used.add(id);
      placements.push({
        key: spec.key,
        id,
        roomId: room.id,
        x: room.bounds.x,
        y: floorTop - RAID_BACKDROP_HEIGHT,
        width: room.bounds.width + 48,
        height: RAID_BACKDROP_HEIGHT,
        depth: spec.depth,
        alpha: spec.alpha,
        tint: spec.tint,
        scrollFactorX: spec.scrollFactorX,
        scrollFactorY: spec.scrollFactorY,
      });
    };

    push(primary);

    const canDeepen =
      (room.kind === 'hall' || room.kind === 'vault' || room.kind === 'walkway') &&
      rng() < 0.35;
    if (canDeepen) {
      push('arches');
    }
  }

  return placements;
}

/**
 * Cria os painéis na cena. Só entra camada cuja entrada está
 * `available: true`; textura ausente/falha ⇒ omite silenciosamente.
 */
export function createRaidBackdrop(
  scene: Phaser.Scene,
  layout: SectorLayout,
  catalog: AssetCatalog,
): Phaser.GameObjects.TileSprite[] {
  const sprites: Phaser.GameObjects.TileSprite[] = [];

  for (const placement of planRaidBackdrop(layout)) {
    const entry = catalog.assets[placement.key];
    if (!entry || !entry.available || !scene.textures.exists(placement.key)) {
      continue;
    }

    const display = getCatalogDisplayScale(scene, entry);
    const sprite = scene.add
      .tileSprite(placement.x, placement.y, placement.width, placement.height, placement.key)
      .setOrigin(0, 0)
      .setDepth(placement.depth)
      .setAlpha(placement.alpha)
      .setTint(placement.tint)
      .setScrollFactor(placement.scrollFactorX, placement.scrollFactorY);

    sprite.setTileScale(display.x, display.y);
    sprites.push(sprite);
  }

  return sprites;
}
