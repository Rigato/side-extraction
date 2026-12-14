/**
 * Profundidade de cenário da raid (WP0.3, Arte P0.3).
 *
 * `planRaidBackdrop` é pura e determinística: escolhe, por sala, um painel
 * industrial (`bg_industrial_*`) apoiado no piso e centralizado no trecho,
 * bem abaixo de piso/props, sem colisão e sem competir com as silhuetas
 * (alpha contido + tint escuro).
 *
 * O pivot do catálogo (108,96 = base-centro) é respeitado: a posição do
 * painel é o PIVÔ, não o canto. `backdropPanelForRoom` converte sala + pivot
 * em geometria (x no centro, y na base do piso e origem normalizada), e
 * `selectBackdropLayers` isola a escolha determinística por seed de sala.
 *
 * `createRaidBackdrop` consome o plano na cena. Regra de fallback: painel cuja
 * textura não está disponível no catálogo é simplesmente OMITIDO — nada de
 * placeholder chamativo.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  biomeOf,
  parallaxKeysForBiome,
  type BiomeId,
} from '../../shared/biomes';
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

/** Dimensões lógicas dos painéis (catálogo: 216×96). */
export const RAID_BACKDROP_WIDTH = 216;
export const RAID_BACKDROP_HEIGHT = 96;

/** Espessura do tile de piso: a base do painel assenta no TOPO do piso. */
export const RAID_FLOOR_TILE_HEIGHT = 48;
/** Tiling discreto: 24 px de folga em cada extremidade da sala. */
export const RAID_BACKDROP_OVERHANG = 48;

/**
 * Geometria canônica do catálogo (pivot 108,96 = base-centro). Usada quando
 * `planRaidBackdrop` roda sem catálogo (helpers puros/testes); a cena passa o
 * catálogo real e as dimensões/pivot vêm da entrada correspondente.
 */
export const RAID_BACKDROP_PANEL: BackdropPanelSource = {
  width: RAID_BACKDROP_WIDTH,
  height: RAID_BACKDROP_HEIGHT,
  pivot: { x: 108, y: 96 },
};

export interface RaidBackdropLayerSpec {
  readonly id: RaidBackdropLayerId;
  readonly key: string;
  readonly depth: number;
  readonly alpha: number;
  readonly tint: number;
  /** Parallax sutil (1 = preso ao mundo/piso). */
  readonly scrollFactorX: number;
  readonly scrollFactorY: number;
}

/**
 * Camadas da mais distante para a mais próxima. Todas ficam à frente do
 * fundo chapado (-30), atrás do grid (-10), do piso/props (0…1.25) e dos
 * personagens/HUD. Alpha entre 0.35 e 0.55 com tint escuro: visível sem
 * competir com as silhuetas.
 */
export const RAID_BACKDROP_LAYERS: readonly RaidBackdropLayerSpec[] = [
  {
    id: 'arches',
    key: RAID_BACKDROP_KEYS.arches,
    depth: -26,
    alpha: 0.38,
    tint: 0x1d2a27,
    scrollFactorX: 0.94,
    scrollFactorY: 0.96,
  },
  {
    id: 'machinery',
    key: RAID_BACKDROP_KEYS.machinery,
    depth: -24,
    alpha: 0.46,
    tint: 0x1a2522,
    scrollFactorX: 0.97,
    scrollFactorY: 0.98,
  },
  {
    id: 'pipes',
    key: RAID_BACKDROP_KEYS.pipes,
    depth: -22,
    alpha: 0.54,
    tint: 0x182420,
    scrollFactorX: 1,
    scrollFactorY: 1,
  },
] as const;

/**
 * Camadas de parallax dos novos biomas (WP2.3). Cada bioma tem um painel
 * largo (216×96, pivot 108,96 = base-centro) próprio; o industrial mantém as
 * três camadas `RAID_BACKDROP_LAYERS` acima sem alteração.
 */
export type NonIndustrialBiome = Exclude<BiomeId, 'industrial'>;

export const RAID_BACKDROP_BIOME_SPECS: Readonly<
  Record<NonIndustrialBiome, RaidBackdropLayerSpec>
> = {
  mall: {
    // `id` é só o slot tipado; a chave real vem de `parallaxKeysForBiome`.
    id: 'arches',
    key: parallaxKeysForBiome('mall')[0] ?? 'bg_mall_storefront',
    depth: -26,
    alpha: 0.44,
    tint: 0x2a231f,
    scrollFactorX: 0.95,
    scrollFactorY: 0.97,
  },
  metro: {
    id: 'arches',
    key: parallaxKeysForBiome('metro')[0] ?? 'bg_metro_tunnel',
    depth: -26,
    alpha: 0.5,
    tint: 0x17242a,
    scrollFactorX: 0.95,
    scrollFactorY: 0.97,
  },
  labs: {
    id: 'arches',
    key: parallaxKeysForBiome('labs')[0] ?? 'bg_labs_containment',
    depth: -26,
    alpha: 0.42,
    tint: 0x1c2826,
    scrollFactorX: 0.95,
    scrollFactorY: 0.97,
  },
};

/** Dimensões/pivot lógicos lidos do catálogo. */
export interface BackdropPanelSource {
  readonly width: number;
  readonly height: number;
  readonly pivot: { readonly x: number; readonly y: number };
}

/** Geometria do painel já ancorada na sala. */
export interface BackdropPanelGeometry {
  /** X do pivot (centro do painel) em px de mundo. */
  readonly x: number;
  /** Y do pivot (base do painel, no piso) em px de mundo. */
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Origem normalizada do TileSprite = pivot / dimensões lógicas. */
  readonly originX: number;
  readonly originY: number;
}

export interface RaidBackdropPlacement extends BackdropPanelGeometry {
  readonly key: string;
  readonly id: RaidBackdropLayerId;
  readonly roomId: string;
  readonly depth: number;
  readonly alpha: number;
  readonly tint: number;
  readonly scrollFactorX: number;
  readonly scrollFactorY: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

/**
 * Posição/tamanho do painel a partir da sala + pivot (pure helper).
 *
 * `x` é o CENTRO da sala/trecho (qualquer `pivot.x` é absorvido pela origem
 * normalizada). `y` é calculado para que a BASE do sprite — e não o canto —
 * encoste no topo do piso, seja qual for o `pivot.y`:
 *
 *   base = y + (1 - originY) * height = floorTop
 *
 * Com o pivot canônico (108,96 sobre 216×96) a origem é (0.5, 1) e
 * `y === floorTop`: painel apoiado no piso, sem flutuar.
 */
export function backdropPanelForRoom(
  room: SectorRoom,
  source: BackdropPanelSource = RAID_BACKDROP_PANEL,
): BackdropPanelGeometry {
  const width = room.bounds.width + RAID_BACKDROP_OVERHANG;
  const height = source.height > 0 ? source.height : RAID_BACKDROP_HEIGHT;
  const sourceWidth = source.width > 0 ? source.width : RAID_BACKDROP_WIDTH;
  const floorTop =
    room.bounds.y + room.bounds.height - RAID_FLOOR_TILE_HEIGHT;

  const originX = clamp01(source.pivot.x / sourceWidth);
  const originY = clamp01(source.pivot.y / height);

  return {
    x: room.bounds.x + room.bounds.width / 2,
    y: floorTop - (1 - originY) * height,
    width,
    height,
    originX,
    originY,
  };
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
    case 'extraction':
      return 'arches';
    case 'vault':
      return 'machinery';
    default:
      return null;
  }
}

/**
 * Seleção determinística por seed de sala (pure helper).
 *
 * A camada primária vem do `room.kind`; salões/cofres/passadiços têm 35% de
 * chance de receber `arches` como segunda camada. O RNG é derivado de
 * `seedForRoom(layoutSeed, room.id)`, então a mesma seed ⇒ o mesmo plano.
 */
export function selectBackdropLayers(
  room: SectorRoom,
  layoutSeed: number,
  biome: BiomeId = 'industrial',
): RaidBackdropLayerId[] {
  if (biome !== 'industrial') {
    // Novos biomas têm um painel único; a sala de spawn segue limpa para
    // leitura imediata do operador, como no industrial.
    return room.kind === 'spawn' ? [] : ['arches'];
  }

  const primary = layerForRoom(room);
  if (!primary) {
    return [];
  }

  const rng = mulberry32(seedForRoom(layoutSeed, `${room.id}:backdrop`));
  const selected: RaidBackdropLayerId[] = [primary];

  const canDeepen =
    (room.kind === 'hall' || room.kind === 'vault' || room.kind === 'walkway') &&
    rng() < 0.35;

  // `arches` já é a primária em passadiços/extração: não repete camada.
  if (canDeepen && !selected.includes('arches')) {
    selected.push('arches');
  }

  return selected;
}

function specOf(id: RaidBackdropLayerId, biome: BiomeId = 'industrial'): RaidBackdropLayerSpec {
  if (biome !== 'industrial') {
    return RAID_BACKDROP_BIOME_SPECS[biome];
  }
  const spec = RAID_BACKDROP_LAYERS.find((candidate) => candidate.id === id);
  // A lista acima é exaustiva; o fallback evita `undefined` sob strict.
  return spec ?? (RAID_BACKDROP_LAYERS[0] as RaidBackdropLayerSpec);
}

function sourceFor(catalog: AssetCatalog | undefined, key: string): BackdropPanelSource {
  const entry = catalog?.assets?.[key];
  if (!entry) {
    return RAID_BACKDROP_PANEL;
  }
  return { width: entry.width, height: entry.height, pivot: entry.pivot };
}

/**
 * Plano de painéis por sala. Largura = largura da sala + 48 px (tiling
 * discreto), base alinhada ao piso e centro alinhado ao centro da sala. Em
 * salões/cofres/passadiços, uma segunda camada (arches) aparece em 35% das
 * salas para dar profundidade sem poluir.
 *
 * `catalog` é opcional para manter o helper puro em testes; a cena sempre o
 * passa, lendo dimensões/pivot reais do `asset_catalog.json`.
 */
export function planRaidBackdrop(
  layout: SectorLayout,
  catalog?: AssetCatalog,
): RaidBackdropPlacement[] {
  const placements: RaidBackdropPlacement[] = [];
  const biome = biomeOf(layout);

  for (const room of layout.rooms) {
    for (const id of selectBackdropLayers(room, layout.seed, biome)) {
      const spec = specOf(id, biome);
      const panel = backdropPanelForRoom(room, sourceFor(catalog, spec.key));
      placements.push({
        key: spec.key,
        id,
        roomId: room.id,
        x: panel.x,
        y: panel.y,
        width: panel.width,
        height: panel.height,
        originX: panel.originX,
        originY: panel.originY,
        depth: spec.depth,
        alpha: spec.alpha,
        tint: spec.tint,
        scrollFactorX: spec.scrollFactorX,
        scrollFactorY: spec.scrollFactorY,
      });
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

  for (const placement of planRaidBackdrop(layout, catalog)) {
    const entry = catalog.assets[placement.key];
    if (!entry || !entry.available || !scene.textures.exists(placement.key)) {
      continue;
    }

    const display = getCatalogDisplayScale(scene, entry);
    const sprite = scene.add
      .tileSprite(placement.x, placement.y, placement.width, placement.height, placement.key)
      // Pivot base-centro do catálogo: a posição é o pivô, não o canto.
      .setOrigin(placement.originX, placement.originY)
      .setDepth(placement.depth)
      .setAlpha(placement.alpha)
      .setTint(placement.tint)
      .setScrollFactor(placement.scrollFactorX, placement.scrollFactorY);

    sprite.setTileScale(display.x, display.y);
    sprites.push(sprite);
  }

  return sprites;
}
