import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import {
  MUZZLE_FLASH_DURATION_MS,
  drawMuzzleFlash,
  drawProceduralWeapon,
  getProceduralWeaponSpec,
} from './weaponVisual';

/** Chave do catálogo usada pela SMG; as outras armas são placeholders. */
export const SMG_CATALOG_KEY = 'weapon_smg';

export type WeaponGripPose = 'long' | 'pistol';

/**
 * Coronha dos placeholders procedurais, relativa ao grip (origem local).
 * A pistola não tem coronha; a shotgun apoia a coronha no ombro como a SMG.
 * Quando esses desenhos virarem PNGs, o socket `stock` passa a vir do catálogo.
 */
const PROCEDURAL_STOCK_OFFSETS: Readonly<Record<string, Point | null>> = {
  weapon_pistol: null,
  weapon_shotgun: { x: -13, y: -7 },
};

/**
 * Encaixe visual da arma no socket `hand` do rig.
 *
 * Responsabilidades:
 * - montar a SMG a partir do catálogo (`weapon_smg`), com `grip` na mão;
 * - desenhar pistola/shotgun como placeholders procedurais documentados;
 * - guardar o ponto local do muzzle e convertê-lo para mundo;
 * - exibir um muzzle flash curto no socket `muzzle`.
 *
 * O container fica na origem do `handPivot`; a arma é desenhada com a
 * empunhadura em `(0, 0)`. O `PlayerRig` resolve a IK e informa a rotação do
 * conjunto no espaço local da mão; o espelhamento do braço vale para a arma.
 */
export class WeaponMount {
  readonly container: Phaser.GameObjects.Container;

  private readonly catalogImage: Phaser.GameObjects.Image;
  private readonly proceduralGraphics: Phaser.GameObjects.Graphics;
  private readonly flashGraphics: Phaser.GameObjects.Graphics;
  private readonly smgEntry: AssetEntry;
  private readonly smgMuzzleLocal: Point;
  private readonly smgStockLocal: Point;

  private activeDefId: string | null | undefined = undefined;
  private muzzleLocal: Point = { x: 0, y: 0 };
  private stockLocal: Point | null = null;
  private gripPose: WeaponGripPose = 'long';
  private flashRemainingMs = 0;
  private hasVisual = false;

  constructor(
    scene: Phaser.Scene,
    catalog: AssetCatalog,
    initialDefId: string | null = SMG_CATALOG_KEY,
  ) {
    const entry = catalog.assets[SMG_CATALOG_KEY];
    if (!entry) {
      throw new Error(`Asset "${SMG_CATALOG_KEY}" ausente no catálogo da arma.`);
    }

    const grip = entry.sockets.grip;
    const muzzle = entry.sockets.muzzle;
    const stock = entry.sockets.stock;
    if (!grip || !muzzle || !stock) {
      throw new Error(
        `Sockets "grip"/"stock"/"muzzle" ausentes em "${SMG_CATALOG_KEY}".`,
      );
    }

    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }

    this.smgEntry = entry;
    this.smgMuzzleLocal = {
      x: muzzle.x - grip.x,
      y: muzzle.y - grip.y,
    };
    this.smgStockLocal = {
      x: stock.x - grip.x,
      y: stock.y - grip.y,
    };

    this.catalogImage = scene.add
      .image(0, 0, entry.key)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setPosition(entry.pivot.x - grip.x, entry.pivot.y - grip.y);

    this.proceduralGraphics = scene.add.graphics();
    this.proceduralGraphics.setVisible(false);

    this.flashGraphics = scene.add.graphics();
    this.flashGraphics.setVisible(false);

    this.container = scene.add.container(0, 0);
    this.container.add([
      this.catalogImage,
      this.proceduralGraphics,
      this.flashGraphics,
    ]);

    this.setWeapon(initialDefId);
  }

  /**
   * Definição do catálogo exposta para os marcadores do Asset Lab.
   *
   * A imagem da SMG é mantida viva mesmo quando outra arma está ativa, para
   * que os marcadores de pivot/sockets do lab continuem válidos.
   */
  getCatalogPart(): { entry: AssetEntry; image: Phaser.GameObjects.Image } {
    return { entry: this.smgEntry, image: this.catalogImage };
  }

  /** Troca a arma exibida; `null` esconde o visual (arma desequipada). */
  setWeapon(defId: string | null): void {
    if (defId === this.activeDefId) {
      return;
    }

    this.activeDefId = defId;
    this.flashRemainingMs = 0;
    this.flashGraphics.setVisible(false);

    if (defId === SMG_CATALOG_KEY) {
      this.catalogImage.setVisible(true);
      this.proceduralGraphics.clear();
      this.proceduralGraphics.setVisible(false);
      this.muzzleLocal = { ...this.smgMuzzleLocal };
      this.stockLocal = { ...this.smgStockLocal };
      this.gripPose = 'long';
      this.hasVisual = true;
      return;
    }

    const spec = defId === null ? null : getProceduralWeaponSpec(defId);

    if (spec) {
      this.catalogImage.setVisible(false);
      this.proceduralGraphics.setVisible(true);
      drawProceduralWeapon(this.proceduralGraphics, spec);
      this.muzzleLocal = { x: spec.muzzle.x, y: spec.muzzle.y };
      const stockOffset = PROCEDURAL_STOCK_OFFSETS[spec.id] ?? null;
      this.stockLocal = stockOffset ? { ...stockOffset } : null;
      this.gripPose = stockOffset ? 'long' : 'pistol';
      this.hasVisual = true;
      return;
    }

    this.catalogImage.setVisible(false);
    this.proceduralGraphics.clear();
    this.proceduralGraphics.setVisible(false);
    this.muzzleLocal = { x: 0, y: 0 };
    this.stockLocal = null;
    this.gripPose = 'pistol';
    this.hasVisual = false;
  }

  /** Pose de empunhadura: armas longas apoiam a coronha; pistolas dobram o braço. */
  getGripPose(): WeaponGripPose {
    return this.gripPose;
  }

  /**
   * Offset local da coronha em relação ao grip; `null` para armas curtas.
   * A SMG lê o socket `stock` do catálogo; os placeholders procedurais usam
   * a tabela local acima até virarem PNGs.
   */
  getStockLocalPoint(): Point | null {
    return this.stockLocal ? { ...this.stockLocal } : null;
  }

  /** Rotação do conjunto arma+mira no espaço local da mão. */
  setRotation(radians: number): void {
    this.container.setRotation(radians);
  }

  /** Ponto local do muzzle, com a empunhadura como origem. */
  getMuzzleLocalPoint(): Point {
    return { x: this.muzzleLocal.x, y: this.muzzleLocal.y };
  }

  /** Ponto world do muzzle (respeita braço, tronco, facing e escala). */
  getMuzzleWorldPoint(): Point {
    const matrix = this.container.getWorldTransformMatrix();
    const point = matrix.transformPoint(this.muzzleLocal.x, this.muzzleLocal.y);
    return { x: point.x, y: point.y };
  }

  /** Dispara um flash curto no muzzle; sem efeito se não há arma visível. */
  flash(): void {
    if (!this.hasVisual) {
      return;
    }

    this.flashRemainingMs = MUZZLE_FLASH_DURATION_MS;
    this.flashGraphics.setPosition(this.muzzleLocal.x, this.muzzleLocal.y);
    this.flashGraphics.setAlpha(1).setVisible(true);
    drawMuzzleFlash(this.flashGraphics);
  }

  /** Atualiza o fade do muzzle flash; chamado pelo `PlayerRig.update`. */
  update(delta: number): void {
    if (this.flashRemainingMs <= 0) {
      return;
    }

    const step = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    this.flashRemainingMs = Math.max(0, this.flashRemainingMs - step);

    if (this.flashRemainingMs <= 0) {
      this.flashGraphics.setVisible(false);
      return;
    }

    this.flashGraphics.setAlpha(this.flashRemainingMs / MUZZLE_FLASH_DURATION_MS);
  }

  destroy(): void {
    this.container.destroy(true);
  }
}
