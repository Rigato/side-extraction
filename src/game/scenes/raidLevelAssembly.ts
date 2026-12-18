/**
 * Montagem da cena de raid a partir do `SectorLayout` (v0.3, WP4; v0.4/D1).
 *
 * O módulo tem duas camadas:
 *
 * - `planLevelAssembly(layout)` é **pura** (nenhum valor de Phaser em runtime)
 *   e roda em Node/Vitest: converte o setor em dados prontos de render,
 *   spawn e câmera.
 * - `assembleLevel(scene, layout, catalog)` usa a cena para criar TileSprites
 *   estáticos, corpos Arcade e o array `solids` compartilhado — o MESMO padrão
 *   mutável das Etapas 1–2 (`Grapple`, `Locomotion`, `Projectile`, `EnemyAi` e,
 *   depois, os containers leem/escrevem nele). O array é construído ANTES de
 *   qualquer sistema da cena ser instanciado.
 *
 * D1 (bloco plataforma): o tile `metal` mantém o AABB cheio em `solids` — o
 * grapple, a IA, os projéteis e o `aiSolids` continuam lendo a geometria
 * original — mas o **corpo Arcade** recebe só a colisão por face superior
 * (`platformMath`). A laje fina é visual (textura `tile_metal_platform`
 * redesenhada em `fallbackFactory`), alinhada ao topo: a superfície de
 * caminhada não muda de altura.
 *
 * O `import type Phaser` é intencional: os testes importam a parte pura sem
 * carregar o Phaser (que exige `window`). As instâncias reais de
 * `Phaser.Geom.Rectangle` são criadas pelo próprio Phaser via
 * `GameObject.getBounds()` — mesma geometria que `createPlatforms` montava com
 * `new Phaser.Geom.Rectangle(...)` na `TestRoomScene`.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import {
  biomeOf,
  tileKeysForBiome,
  type BiomeId,
  type BiomeTileKeys,
} from '../../shared/biomes';
import {
  PLATFORM_THICKNESS_PX,
  PLATFORM_TILE,
  isPlatformTile,
  raycastBoundsForTile,
  type RaycastSolidBounds,
} from '../../shared/platformMath';
import {
  solidTileKind,
  type SectorLayout,
  type SectorSolid,
  type SectorTile,
  type SectorTileKind,
} from '../../shared/sector';
import { mulberry32 } from '../../shared/rng';
import { seedForRoom } from '../../shared/procgen/seedMath';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { getCatalogDisplayScale } from '../assets/catalogDisplay';
import {
  PLATFORM_VISUAL_HEIGHT,
  registerOneWayPlatforms,
  solidCollisionFlags,
  type OneWayPlatform,
  type PlatformFootprint,
} from '../entities/playerPhysics';

/** Tamanho do tile do catálogo/procgen; sólidos são múltiplos dele. */
export const TILE_SIZE = 48;

/** Chaves de textura do catálogo por tipo de sólido do setor. */
export const TILE_TEXTURE_KEYS: Readonly<Record<SectorTile, string>> = {
  floor: 'tile_industrial_floor',
  wall: 'tile_industrial_wall',
  metal: 'tile_metal_platform',
} as const;

/** Variações de tile do lote v4 (F5), escolhidas por sala/seed. */
export const TILE_VARIANT_KEYS = {
  floorB: 'tile_industrial_floor_b',
  wallB: 'tile_industrial_wall_b',
  grate: 'tile_grate_floor',
} as const;

/** Suportes rebitados do Lote 2B nas pontas livres das plataformas metal. */
export const PLATFORM_ENDCAP_KEYS = {
  left: 'tile_platform_endcap_l',
  right: 'tile_platform_endcap_r',
} as const;

/** Colocação pura de um endcap visual (sem collider) em coordenadas de mundo. */
export interface PlatformEndcapPlacement {
  readonly side: 'left' | 'right';
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

/** Fração de salas que usa a variação B de piso/parede. */
const TILE_VARIANT_CHANCE = 0.34;

/** D4: barricada frágil usa a arte própria do lote v4 (48×48 marcada). */
export const FRAGILE_TEXTURE_KEY = 'prop_barricade_fragile';
/** Tom âmbar do marcador de "barricada marcada" (GDD §4.4). */
export const FRAGILE_MARKER_COLOR = 0xd9a441;
/** Tom âmbar discreto aplicado ao sprite da barricada. */
export const FRAGILE_TILE_TINT = 0xc49a5b;
/** Deadzone da câmera, igual à sala de teste (320×180). */
export const CAMERA_DEADZONE_WIDTH = 320;
export const CAMERA_DEADZONE_HEIGHT = 180;

/** Lerp da câmera, igual à sala de teste. */
export const CAMERA_LERP = 0.12;

/** Deslocamento vertical do centro inicial da câmera acima dos pés. */
export const CAMERA_CENTER_OFFSET_Y = 120;

/** Sólido pronto para virar TileSprite, na ordem de `layout.solids`. */
export interface PlannedTile {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Tipo base do render (v0.3). */
  readonly tile: SectorTile;
  /** Tipo efetivo da v0.4 (`kind` substitui `tile` quando presente). */
  readonly kind: SectorTileKind;
  /** `true` somente para o bloco plataforma (`metal`). */
  readonly oneWay: boolean;
  /** Chave de textura do catálogo resolvida a partir de `tile`/`kind`. */
  readonly textureKey: string;
  /** P6.2/WP2: meia-cobertura real (~34 px); mantém geometria/altura reais. */
  readonly halfCover?: boolean;
}

/**
 * Dados derivados do setor que a cena precisa para montar o nível.
 *
 * `tiles` preserva exatamente a ordem de `layout.solids` (contrato do WP1) e a
 * câmera usa `layout.world`, nunca constantes locais.
 */
export interface PlannedLevel {
  readonly seed: number;
  /** WP2.3: bioma efetivo do layout (industrial em layouts legados). */
  readonly biome: BiomeId;
  readonly world: { readonly width: number; readonly height: number };
  readonly spawn: { readonly x: number; readonly y: number };
  readonly cameraBounds: {
    readonly x: 0;
    readonly y: 0;
    readonly width: number;
    readonly height: number;
  };
  readonly cameraCenter: { readonly x: number; readonly y: number };
  readonly tiles: readonly PlannedTile[];
}

/**
 * Mapa sólido → textura de variação, decidido por sala. Só se aplica a
 * layouts reais (`layout.rooms` preenchido); fixtures sem salas continuam nas
 * texturas base. A escolha é determinística por `seed + roomId`.
 */
export function variantTextureMap(layout: SectorLayout): Map<SectorSolid, string> {
  const variants = new Map<SectorSolid, string>();
  const biome = biomeOf(layout);
  const biomeTiles = tileKeysForBiome(biome);

  for (const room of layout.rooms) {
    const rng = mulberry32(seedForRoom(layout.seed, `${room.id}:tiles`));
    const floorRoll = rng();
    const wallRoll = rng();
    // O lote industrial legado mantém exatamente as chaves/variações v4;
    // novos biomas só usam variações quando o metadata do bioma as declara.
    const useGrate = biome === 'industrial' && room.kind === 'shaft';
    const floorVariant = biome === 'industrial' ? TILE_VARIANT_KEYS.floorB : biomeTiles.floorVariant;
    const wallVariant = biome === 'industrial' ? TILE_VARIANT_KEYS.wallB : biomeTiles.wallVariant;
    const useFloorB = floorVariant !== undefined && floorRoll < TILE_VARIANT_CHANCE;
    const useWallB = wallVariant !== undefined && wallRoll < TILE_VARIANT_CHANCE;

    for (const solid of room.solids) {
      if (solid.kind === 'fragile' || solid.tile === 'metal') {
        continue;
      }

      if (solid.tile === 'floor' && useGrate) {
        variants.set(solid, TILE_VARIANT_KEYS.grate);
      } else if (solid.tile === 'floor' && useFloorB && floorVariant !== undefined) {
        variants.set(solid, floorVariant);
      } else if (solid.tile === 'wall' && useWallB && wallVariant !== undefined) {
        variants.set(solid, wallVariant);
      }
    }
  }

  return variants;
}

function tileKeyForKind(keys: BiomeTileKeys, tile: SectorTile): string {
  switch (tile) {
    case 'floor':
      return keys.floor;
    case 'wall':
      return keys.wall;
    case 'metal':
      return keys.platform;
  }
}

/** Mapa sólido → textura base do bioma (industrial = `TILE_TEXTURE_KEYS`). */
export function tileTextureKeysForBiome(
  biome: BiomeId = 'industrial',
): Readonly<Record<SectorTile, string>> {
  const keys = tileKeysForBiome(biome);
  return {
    floor: keys.floor,
    wall: keys.wall,
    metal: keys.platform,
  };
}

/**
 * Converte o layout em dados de montagem, sem tocar em Phaser.
 *
 * A lista de tiles é uma cópia nova (cada item é um objeto novo), na mesma
 * ordem de `layout.solids`; mutar o retorno não altera o layout. A geometria
 * (x/y/largura/altura) permanece idêntica — o que muda é apenas o tipo efetivo
 * e a chave de textura de um sólido frágil.
 */
export function planLevelAssembly(layout: SectorLayout): PlannedLevel {
  const variants = variantTextureMap(layout);
  const biome = biomeOf(layout);
  const biomeTiles = tileKeysForBiome(biome);
  const tiles: PlannedTile[] = layout.solids.map((solid) => {
    const kind = solidTileKind(solid);
    // Frágil no industrial mantém a arte própria da barricada; nos novos
    // biomas o `textureKey` do layout (parede do bioma) prevalece.
    const textureKey =
      kind === 'fragile'
        ? solid.textureKey ?? FRAGILE_TEXTURE_KEY
        : variants.get(solid) ??
          solid.textureKey ??
          tileKeyForKind(biomeTiles, solid.tile);
    return {
      x: solid.x,
      y: solid.y,
      width: solid.width,
      height: solid.height,
      tile: solid.tile,
      kind,
      oneWay: isPlatformTile(kind),
      textureKey,
      ...(solid.halfCover ? { halfCover: true } : {}),
    };
  });

  return {
    seed: layout.seed,
    biome,
    world: {
      width: layout.world.width,
      height: layout.world.height,
    },
    spawn: {
      x: layout.spawn.x,
      y: layout.spawn.y,
    },
    cameraBounds: {
      x: 0,
      y: 0,
      width: layout.world.width,
      height: layout.world.height,
    },
    cameraCenter: {
      x: layout.spawn.x,
      y: layout.spawn.y - CAMERA_CENTER_OFFSET_Y,
    },
    tiles,
  };
}

/**
 * P4/WP4.5: AABBs derivadas para raycast do grapple e varredura de projéteis.
 *
 * Puramente derivado de `layout.solids`, na MESMA ordem: plataformas (`metal`)
 * viram lajes de `PLATFORM_THICKNESS_PX` alinhadas ao topo; todos os outros
 * sólidos mantêm a geometria original. A face superior é idêntica à de
 * `solids` — só a face inferior da plataforma sobe para a laje visual.
 */
export function planRaycastSolids(
  layout: SectorLayout,
): readonly RaycastSolidBounds[] {
  return layout.solids.map((solid) =>
    raycastBoundsForTile(
      solid.x,
      solid.y,
      solid.width,
      solid.height,
      solidTileKind(solid),
    ),
  );
}

/**
 * Remove do array derivado as referências que saíram de `solids` (barricadas
 * destruídas, porta do cofre aberta). As lajes finas tem identidade própria e
 * permanecem intactas; só as referências compartilhadas são espelhadas.
 */
export function removeRaycastSolidRefs(
  raycastSolids: RaycastSolidBounds[],
  removed: readonly object[],
): void {
  for (const rect of removed) {
    const index = raycastSolids.indexOf(rect as RaycastSolidBounds);
    if (index >= 0) {
      raycastSolids.splice(index, 1);
    }
  }
}

/** Resultado de `assembleLevel` para a cena. */
export interface AssembledLevel {
  /** TileSprites com corpo estático, na ordem de `layout.solids`. */
  readonly platformObjects: Phaser.GameObjects.TileSprite[];
  /** Suportes HD 3× nas pontas livres das plataformas (somente visual). */
  readonly platformEndcaps: Phaser.GameObjects.Image[];
  /**
   * Array compartilhado e mutável de sólidos (AABB em px de mundo).
   * A cena empurra os containers nele depois (WP7), como na Etapa 2.
   * Os tiles `metal` mantêm o AABB CHEIO por aqui — o drop-through atua só
   * na face superior do corpo Arcade, não neste array.
   */
  readonly solids: Phaser.Geom.Rectangle[];
  /**
   * P4/WP4.5: AABBs derivadas para o raycast do `GrappleSystem` e a varredura
   * do `ProjectileSystem`. `metal` vira laje fina de `PLATFORM_THICKNESS_PX`
   * alinhada ao topo; os demais sólidos REUTILIZAM o mesmo retângulo de
   * `solids` (idêntidade preservada para remoção de frágeis/porta).
   *
   * A cena deve ligar ESTE array ao grapple/projéteis (o integrador recebe o
   * trecho exato no relatório); `solids` continua cheio para locomoção/IA/
   * containers e não sofre alteração de geometria.
   */
  readonly raycastSolids: RaycastSolidBounds[];
  /**
   * Plataformas one-way registradas para a cena (via `playerPhysics`), com a
   * AABB cheia e o acesso à face superior do corpo. A Onda 3 não precisa
   * fazer wiring extra: `Player.setCrouching(true)` e `requestDropThrough()`
   * consultam esse registro diretamente.
   */
  readonly oneWayPlatforms: readonly OneWayPlatform[];
  /** Marcadores de barricada frágil (destruídos junto com a cena). */
  readonly fragileMarkers: Phaser.GameObjects.Graphics[];
  /**
   * Mapa do retângulo em `solids` → marcador visual. A Onda 2C/3 remove os
   * três em conjunto ao destruir uma barricada (`solids`, `aiSolids`, marker).
   */
  readonly fragileMarkerBySolid: ReadonlyMap<
    Phaser.Geom.Rectangle,
    Phaser.GameObjects.Graphics
  >;
  /** Pés do jogador no piso da sala de spawn. */
  readonly spawn: { readonly x: number; readonly y: number };
}

/** Garante a textura do tile (PNG carregado ou fallback geométrico). */
function ensureTileTexture(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  key: string,
): void {
  const entry = catalog.assets[key];

  if (!entry) {
    throw new Error(`Tile "${key}" ausente no catálogo.`);
  }

  if (!scene.textures.exists(key)) {
    createFallbackTexture(scene, entry);
  }
}

/**
 * Há um sólido encostado naquele lado da plataforma, na faixa visual do topo?
 * Um vizinho metal no mesmo nível também conta (não queremos endcap no meio de
 * uma faixa contínua). Pisos abaixo da laje não bloqueiam o suporte.
 */
function hasSolidAtPlatformSide(
  solids: readonly SectorSolid[],
  index: number,
  side: 'left' | 'right',
): boolean {
  const solid = solids[index];
  if (!solid) {
    return false;
  }

  const top = solid.y;
  const bottom = solid.y + PLATFORM_VISUAL_HEIGHT;
  for (let otherIndex = 0; otherIndex < solids.length; otherIndex += 1) {
    if (otherIndex === index) {
      continue;
    }
    const other = solids[otherIndex];
    if (!other) {
      continue;
    }
    if (other.y >= bottom || other.y + other.height <= top) {
      continue;
    }

    if (side === 'left') {
      if (Math.abs(other.x + other.width - solid.x) <= 0.5) {
        return true;
      }
    } else if (Math.abs(other.x - (solid.x + solid.width)) <= 0.5) {
      return true;
    }
  }

  return false;
}

/**
 * Planeja os endcaps visuais (`tile_platform_endcap_l/r`) nas pontas livres
 * de cada bloco `metal`. Função pura e determinística: a cena apenas consome.
 */
export function planPlatformEndcaps(
  solids: readonly SectorSolid[],
): PlatformEndcapPlacement[] {
  const placements: PlatformEndcapPlacement[] = [];

  for (let index = 0; index < solids.length; index += 1) {
    const solid = solids[index];
    if (!solid || !isPlatformTile(solidTileKind(solid))) {
      continue;
    }

    if (!hasSolidAtPlatformSide(solids, index, 'left')) {
      placements.push({
        side: 'left',
        key: PLATFORM_ENDCAP_KEYS.left,
        x: solid.x,
        y: solid.y,
      });
    }
    if (!hasSolidAtPlatformSide(solids, index, 'right')) {
      placements.push({
        side: 'right',
        key: PLATFORM_ENDCAP_KEYS.right,
        x: solid.x + solid.width,
        y: solid.y,
      });
    }
  }

  return placements;
}

/**
 * Instancia os endcaps planejados (somente visual, depth 0, SEM corpo). Usa o
 * pivô do catálogo e a escala HD 3× via `getCatalogDisplayScale`.
 */
export function createPlatformEndcaps(
  scene: Phaser.Scene,
  solids: readonly SectorSolid[],
  catalog: AssetCatalog,
): Phaser.GameObjects.Image[] {
  const images: Phaser.GameObjects.Image[] = [];

  for (const placement of planPlatformEndcaps(solids)) {
    const entry = catalog.assets[placement.key];
    if (!entry) {
      continue;
    }
    if (!scene.textures.exists(placement.key)) {
      createFallbackTexture(scene, entry);
    }

    const display = getCatalogDisplayScale(scene, entry);
    images.push(
      scene.add
        .image(placement.x, placement.y, placement.key)
        .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
        .setScale(display.x, display.y)
        .setDepth(0),
    );
  }

  return images;
}

/**
 * Monta tiles/sólidos do setor na cena e devolve o array compartilhado.
 *
 * Segue `TestRoomScene.createPlatforms`: `add.tileSprite` (origem 0,0, depth
 * 0), `physics.add.existing(tile, true)` + `updateFromGameObject()`, push em
 * `platformObjects` e no array `solids`. Também aplica os bounds do mundo
 * físico e da câmera (deadzone 320×180, centro inicial); o `startFollow` fica
 * na cena, depois de criar o player.
 */
export function assembleLevel(
  scene: Phaser.Scene,
  layout: SectorLayout,
  catalog: AssetCatalog,
): AssembledLevel {
  const plan = planLevelAssembly(layout);
  const platformObjects: Phaser.GameObjects.TileSprite[] = [];
  const solids: Phaser.Geom.Rectangle[] = [];
  const raycastSolids: RaycastSolidBounds[] = [];
  const oneWayPlatforms: OneWayPlatform[] = [];
  const fragileMarkers: Phaser.GameObjects.Graphics[] = [];
  const fragileMarkerBySolid = new Map<
    Phaser.Geom.Rectangle,
    Phaser.GameObjects.Graphics
  >();

  scene.physics.world.setBounds(0, 0, plan.world.width, plan.world.height);

  const camera = scene.cameras.main;
  camera.setBounds(
    plan.cameraBounds.x,
    plan.cameraBounds.y,
    plan.cameraBounds.width,
    plan.cameraBounds.height,
  );
  camera.setDeadzone(CAMERA_DEADZONE_WIDTH, CAMERA_DEADZONE_HEIGHT);
  camera.centerOn(plan.cameraCenter.x, plan.cameraCenter.y);

  for (const tile of plan.tiles) {
    ensureTileTexture(scene, catalog, tile.textureKey);

    const sprite = scene.add
      .tileSprite(tile.x, tile.y, tile.width, tile.height, tile.textureKey)
      .setOrigin(0, 0)
      .setDepth(0);

    // PNG HD 3×: a textura tem 144×144 e precisa repetir a cada 48 px lógicos.
    const display = getCatalogDisplayScale(scene, catalog.assets[tile.textureKey]!);
    sprite.setTileScale(display.x, display.y);

    scene.physics.add.existing(sprite, true);
    const body = sprite.body as Phaser.Physics.Arcade.StaticBody;
    body.updateFromGameObject();

    if (tile.oneWay) {
      const flags = solidCollisionFlags(tile.kind);
      body.checkCollision.up = flags.up;
      body.checkCollision.down = flags.down;
      body.checkCollision.left = flags.left;
      body.checkCollision.right = flags.right;

      const bounds: PlatformFootprint = {
        left: tile.x,
        right: tile.x + tile.width,
        top: tile.y,
        bottom: tile.y + tile.height,
      };
      oneWayPlatforms.push({
        kind: tile.kind,
        bounds,
        setTopCollision: (enabled: boolean): void => {
          body.checkCollision.up = enabled;
        },
      });
    } else if (tile.kind === 'fragile') {
      // A própria arte da barricada carrega as rachaduras âmbar (GDD §4.4).
    }

    platformObjects.push(sprite);
    // `getBounds()` devolve uma instância real de `Phaser.Geom.Rectangle`
    // criada pelo Phaser; com origem (0,0) é exatamente o AABB do sólido.
    const bounds = sprite.getBounds();
    solids.push(bounds);
    // WP4.5: grapple/projétil enxergam a laje fina; o array de locomoção/IA
    // mantém a AABB cheia. Fora da plataforma, reutilizamos o MESMO objeto.
    raycastSolids.push(
      tile.oneWay
        ? raycastBoundsForTile(
            tile.x,
            tile.y,
            tile.width,
            tile.height,
            tile.kind,
          )
        : bounds,
    );
  }

  registerOneWayPlatforms(scene, oneWayPlatforms);

  // Endcaps são criados DEPOIS dos tiles: mesma profundidade 0, por cima da
  // faixa metal, sem entrar em `solids`/corpos estáticos.
  const platformEndcaps = createPlatformEndcaps(scene, layout.solids, catalog);

  return {
    platformObjects,
    platformEndcaps,
    solids,
    raycastSolids,
    oneWayPlatforms,
    fragileMarkers,
    fragileMarkerBySolid,
    spawn: {
      x: plan.spawn.x,
      y: plan.spawn.y,
    },
  };
}

export {
  PLATFORM_THICKNESS_PX,
  PLATFORM_TILE,
  PLATFORM_VISUAL_HEIGHT,
  type RaycastSolidBounds,
};
