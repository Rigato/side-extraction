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
  PLATFORM_TILE,
  isPlatformTile,
} from '../../shared/platformMath';
import {
  solidTileKind,
  type SectorLayout,
  type SectorTile,
  type SectorTileKind,
} from '../../shared/sector';
import { createFallbackTexture } from '../assets/fallbackFactory';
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

/** D4: barricada frágil reusa a textura de parede + marcador desenhado. */
export const FRAGILE_TEXTURE_KEY = TILE_TEXTURE_KEYS.wall;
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
}

/**
 * Dados derivados do setor que a cena precisa para montar o nível.
 *
 * `tiles` preserva exatamente a ordem de `layout.solids` (contrato do WP1) e a
 * câmera usa `layout.world`, nunca constantes locais.
 */
export interface PlannedLevel {
  readonly seed: number;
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
 * Converte o layout em dados de montagem, sem tocar em Phaser.
 *
 * A lista de tiles é uma cópia nova (cada item é um objeto novo), na mesma
 * ordem de `layout.solids`; mutar o retorno não altera o layout. A geometria
 * (x/y/largura/altura) permanece idêntica — o que muda é apenas o tipo efetivo
 * e a chave de textura de um sólido frágil.
 */
export function planLevelAssembly(layout: SectorLayout): PlannedLevel {
  const tiles: PlannedTile[] = layout.solids.map((solid) => {
    const kind = solidTileKind(solid);
    return {
      x: solid.x,
      y: solid.y,
      width: solid.width,
      height: solid.height,
      tile: solid.tile,
      kind,
      oneWay: isPlatformTile(kind),
      textureKey:
        kind === 'fragile' ? FRAGILE_TEXTURE_KEY : TILE_TEXTURE_KEYS[solid.tile],
    };
  });

  return {
    seed: layout.seed,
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

/** Resultado de `assembleLevel` para a cena. */
export interface AssembledLevel {
  /** TileSprites com corpo estático, na ordem de `layout.solids`. */
  readonly platformObjects: Phaser.GameObjects.TileSprite[];
  /**
   * Array compartilhado e mutável de sólidos (AABB em px de mundo).
   * A cena empurra os containers nele depois (WP7), como na Etapa 2.
   * Os tiles `metal` mantêm o AABB CHEIO por aqui — o drop-through atua só
   * na face superior do corpo Arcade, não neste array.
   */
  readonly solids: Phaser.Geom.Rectangle[];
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

/** Desenha o marcador de barricada frágil sobre o sprite de parede. */
function drawFragileMarker(
  scene: Phaser.Scene,
  tile: PlannedTile,
): Phaser.GameObjects.Graphics {
  const graphics = scene.add.graphics().setDepth(1);
  const inset = 3;
  const left = tile.x + inset;
  const top = tile.y + inset;
  const right = tile.x + tile.width - inset;
  const bottom = tile.y + tile.height - inset;
  const spanX = right - left;
  const spanY = bottom - top;

  graphics.lineStyle(2, FRAGILE_MARKER_COLOR, 0.95);
  graphics.strokeRect(left, top, spanX, spanY);

  // Rachaduras em zig-zag; proporções derivadas da AABB, sem asset novo.
  graphics.lineStyle(1, FRAGILE_MARKER_COLOR, 0.85);
  graphics.lineBetween(left, top + spanY * 0.18, left + spanX * 0.28, top + spanY * 0.42);
  graphics.lineBetween(left + spanX * 0.28, top + spanY * 0.42, left + spanX * 0.16, top + spanY * 0.62);
  graphics.lineBetween(left + spanX * 0.16, top + spanY * 0.62, left + spanX * 0.46, bottom);
  graphics.lineBetween(right, top + spanY * 0.3, left + spanX * 0.62, top + spanY * 0.52);
  graphics.lineBetween(left + spanX * 0.62, top + spanY * 0.52, right - spanX * 0.1, top + spanY * 0.74);

  return graphics;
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
      sprite.setTint(FRAGILE_TILE_TINT);
    }

    platformObjects.push(sprite);
    // `getBounds()` devolve uma instância real de `Phaser.Geom.Rectangle`
    // criada pelo Phaser; com origem (0,0) é exatamente o AABB do sólido.
    const bounds = sprite.getBounds();
    solids.push(bounds);

    if (tile.kind === 'fragile') {
      const marker = drawFragileMarker(scene, tile);
      fragileMarkers.push(marker);
      fragileMarkerBySolid.set(bounds, marker);
    }
  }

  registerOneWayPlatforms(scene, oneWayPlatforms);

  return {
    platformObjects,
    solids,
    oneWayPlatforms,
    fragileMarkers,
    fragileMarkerBySolid,
    spawn: {
      x: plan.spawn.x,
      y: plan.spawn.y,
    },
  };
}

export { PLATFORM_TILE, PLATFORM_VISUAL_HEIGHT };
