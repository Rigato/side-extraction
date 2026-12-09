/**
 * Montagem da cena de raid a partir do `SectorLayout` (v0.3, WP4).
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
 * O `import type Phaser` é intencional: os testes importam a parte pura sem
 * carregar o Phaser (que exige `window`). As instâncias reais de
 * `Phaser.Geom.Rectangle` são criadas pelo próprio Phaser via
 * `GameObject.getBounds()` — mesma geometria que `createPlatforms` montava com
 * `new Phaser.Geom.Rectangle(...)` na `TestRoomScene`.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import type { SectorLayout, SectorTile } from '../../shared/sector';
import { createFallbackTexture } from '../assets/fallbackFactory';

/** Tamanho do tile do catálogo/procgen; sólidos são múltiplos dele. */
export const TILE_SIZE = 48;

/** Chaves de textura do catálogo por tipo de sólido do setor. */
export const TILE_TEXTURE_KEYS: Readonly<Record<SectorTile, string>> = {
  floor: 'tile_industrial_floor',
  wall: 'tile_industrial_wall',
  metal: 'tile_metal_platform',
} as const;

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
  readonly tile: SectorTile;
  /** Chave de textura do catálogo resolvida a partir de `tile`. */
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
 * ordem de `layout.solids`; mutar o retorno não altera o layout.
 */
export function planLevelAssembly(layout: SectorLayout): PlannedLevel {
  const tiles: PlannedTile[] = layout.solids.map((solid) => ({
    x: solid.x,
    y: solid.y,
    width: solid.width,
    height: solid.height,
    tile: solid.tile,
    textureKey: TILE_TEXTURE_KEYS[solid.tile],
  }));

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
   */
  readonly solids: Phaser.Geom.Rectangle[];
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

    platformObjects.push(sprite);
    // `getBounds()` devolve uma instância real de `Phaser.Geom.Rectangle`
    // criada pelo Phaser; com origem (0,0) é exatamente o AABB do sólido.
    solids.push(sprite.getBounds());
  }

  return {
    platformObjects,
    solids,
    spawn: {
      x: plan.spawn.x,
      y: plan.spawn.y,
    },
  };
}
