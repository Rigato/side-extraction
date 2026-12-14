/**
 * Visual da granada em voo (`fx_grenade`), com o círculo procedural existente
 * como fallback. O módulo não importa Phaser em runtime: a cena é obtida do
 * próprio GameObject de fallback injetado por `ExplosionSystem.createVisual`,
 * para que os testes node continuem funcionando sem canvas.
 *
 * O sprite HD 3× é dimensionado por `getCatalogDisplayScale` (12×16 lógicos,
 * frame físico 36×48) e ancorado pelo `pivot` normalizado do catálogo — o
 * mesmo centro usado por `GRENADE_BODY_RADIUS_PX` na física.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../../shared/assets';
import { getGameBootContext } from '../../assets/bootstrap';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
} from '../../assets/catalogDisplay';
import type { GrenadeVisual } from '../Grenade';

/** Chave do sprite de granada do catálogo. */
export const GRENADE_SPRITE_KEY = 'fx_grenade';

/** Mesma profundidade do fallback procedural usado hoje pela RaidScene. */
const GRENADE_SPRITE_DEPTH = 6;

interface SceneBearingVisual {
  readonly scene?: Phaser.Scene;
}

/** Um visual de fallback criado por `scene.add.*` sempre expõe `.scene`. */
function sceneOf(fallback: GrenadeVisual): Phaser.Scene | null {
  const scene = (fallback as unknown as SceneBearingVisual).scene;
  if (!scene || typeof scene.textures?.exists !== 'function') {
    return null;
  }
  return scene;
}

/** Catálogo explícito ou, na cena real, o boot data do registry do Phaser. */
function catalogOf(
  scene: Phaser.Scene,
  catalog: AssetCatalog | null | undefined,
): AssetCatalog | null {
  if (catalog) {
    return catalog;
  }
  try {
    return getGameBootContext(scene).data.catalog;
  } catch {
    return null;
  }
}

/**
 * Compõe sprite + fallback: o fallback fica escondido (mas vivo) e é
 * destruído junto com o sprite em `disposeVisual()`.
 */
class GrenadeSpriteVisual implements GrenadeVisual {
  constructor(
    private readonly sprite: GrenadeVisual,
    private readonly fallback: GrenadeVisual | null,
  ) {
    fallback?.setVisible(false);
  }

  setPosition(x: number, y: number): void {
    this.sprite.setPosition(x, y);
    this.fallback?.setPosition(x, y);
  }

  setRotation(radians: number): void {
    this.sprite.setRotation(radians);
    this.fallback?.setRotation(radians);
  }

  setVisible(visible: boolean): void {
    this.sprite.setVisible(visible);
  }

  setActive(active: boolean): void {
    this.sprite.setActive(active);
    this.fallback?.setActive(active);
  }

  destroy(): void {
    this.sprite.destroy?.();
    this.fallback?.destroy?.();
  }
}

/** Cria o sprite `fx_grenade`; `null` quando a textura/catálogo não existe. */
export function createGrenadeSpriteVisual(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
): GrenadeVisual | null {
  const entry = catalog.assets[GRENADE_SPRITE_KEY];
  if (!entry || !scene.textures.exists(entry.key)) {
    return null;
  }

  const display = getCatalogDisplayScale(scene, entry);
  const origin = catalogPivotOrigin(entry);
  const sprite = scene.add
    .image(0, 0, entry.key)
    .setDepth(GRENADE_SPRITE_DEPTH)
    .setOrigin(origin.x, origin.y)
    .setScale(display.x, display.y)
    .setVisible(false);

  return {
    setPosition: (x, y) => {
      sprite.setPosition(x, y);
    },
    setRotation: (radians) => {
      sprite.setRotation(radians);
    },
    setVisible: (visible) => {
      sprite.setVisible(visible);
    },
    setActive: (active) => {
      sprite.setActive(active);
    },
    destroy: () => {
      sprite.destroy();
    },
  };
}

/**
 * Visual completo: sprite real quando disponível, fallback procedural quando
 * não há catálogo/PNG. Cenas podem chamar isto diretamente no `createVisual`.
 */
export function createGrenadeVisual(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  fallback: GrenadeVisual | null = null,
): GrenadeVisual | null {
  const sprite = createGrenadeSpriteVisual(scene, catalog);
  if (!sprite) {
    return fallback;
  }
  return fallback ? new GrenadeSpriteVisual(sprite, fallback) : sprite;
}

/**
 * Promove o fallback injetado por `ExplosionSystem` ao sprite do catálogo
 * quando a cena/catálogo estiverem disponíveis. Sem eles, devolve o fallback
 * original — comportamento anterior intacto (inclusive nos testes node).
 */
export function withGrenadeSprite(
  fallback: GrenadeVisual | null,
  catalog?: AssetCatalog | null,
): GrenadeVisual | null {
  if (!fallback) {
    return null;
  }

  const scene = sceneOf(fallback);
  if (!scene) {
    return fallback;
  }

  const resolved = catalogOf(scene, catalog);
  if (!resolved) {
    return fallback;
  }

  return createGrenadeVisual(scene, resolved, fallback);
}
