import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import {
  MUZZLE_FLASH_DURATION_MS,
  drawMuzzleFlash,
  drawProceduralWeapon,
} from './weaponVisual';
import {
  PROCEDURAL_STOCK_OFFSETS,
  resolveWeaponMount,
} from './weaponMountResolution';
import type { WeaponGripPose } from './weaponMountResolution';

/** Chave do catálogo reservada aos marcadores do Asset Lab. */
export const SMG_CATALOG_KEY = 'weapon_smg';
/** Chave do flash de disparo (lote v4, F4). */
export const MUZZLE_FLASH_KEY = 'fx_muzzle_flash';

export type { WeaponGripPose } from './weaponMountResolution';

/**
 * Encaixe visual da arma no socket `hand` do rig.
 *
 * Responsabilidades:
 * - montar QUALQUER arma do catálogo (`weapon_smg`, `weapon_pistol`,
 *   `weapon_shotgun`), com `grip` na mão e sockets relativos ao grip;
 * - desenhar armas sem entrada de catálogo como placeholders procedurais;
 * - guardar o ponto local do muzzle e convertê-lo para mundo;
 * - exibir um muzzle flash curto no socket `muzzle`.
 *
 * A resolução pura (`resolveWeaponMount`) vive em `weaponMountResolution.ts`
 * para ser testável em Node sem Phaser; aqui só se aplica o resultado.
 *
 * O container fica na origem do `handPivot`; a arma é desenhada com a
 * empunhadura em `(0, 0)`. O `PlayerRig` resolve a IK e informa a rotação do
 * conjunto no espaço local da mão; o espelhamento do braço vale para a arma.
 */
export class WeaponMount {
  readonly container: Phaser.GameObjects.Container;

  /**
   * Imagem SMG dedicada, mantida viva para os marcadores do Asset Lab.
   * Nunca troca de textura/transform, mesmo quando outra arma está ativa.
   */
  private readonly smgImage: Phaser.GameObjects.Image;
  /** Imagem da arma de catálogo ativa (qualquer chave de arma). */
  private readonly weaponImage: Phaser.GameObjects.Image;
  private readonly proceduralGraphics: Phaser.GameObjects.Graphics;
  private readonly flashGraphics: Phaser.GameObjects.Graphics;
  /** Sprite do muzzle flash do lote v4; `null` = desenho procedural. */
  private readonly flashImage: Phaser.GameObjects.Image | null;
  private readonly smgEntry: AssetEntry;
  private readonly catalog: AssetCatalog;
  private readonly scene: Phaser.Scene;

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

    this.catalog = catalog;
    this.scene = scene;
    this.smgEntry = entry;

    // Origem da imagem = pivot; posição = pivot − grip (a empunhadura na mão).
    const originX = entry.pivot.x / entry.width;
    const originY = entry.pivot.y / entry.height;
    const originPositionX = entry.pivot.x - grip.x;
    const originPositionY = entry.pivot.y - grip.y;

    this.smgImage = scene.add
      .image(originPositionX, originPositionY, entry.key)
      .setOrigin(originX, originY);
    this.weaponImage = scene.add
      .image(originPositionX, originPositionY, entry.key)
      .setOrigin(originX, originY)
      .setVisible(false);

    this.proceduralGraphics = scene.add.graphics();
    this.proceduralGraphics.setVisible(false);

    this.flashGraphics = scene.add.graphics();
    this.flashGraphics.setVisible(false);

    const flashEntry = catalog.assets[MUZZLE_FLASH_KEY];
    if (flashEntry) {
      if (!scene.textures.exists(flashEntry.key)) {
        createFallbackTexture(scene, flashEntry);
      }
      this.flashImage = scene.add
        .image(0, 0, flashEntry.key)
        .setOrigin(
          flashEntry.pivot.x / flashEntry.width,
          flashEntry.pivot.y / flashEntry.height,
        )
        .setVisible(false);
    } else {
      this.flashImage = null;
    }

    this.container = scene.add.container(0, 0);
    this.container.add([
      this.smgImage,
      this.weaponImage,
      this.proceduralGraphics,
      this.flashGraphics,
      ...(this.flashImage ? [this.flashImage] : []),
    ]);

    this.setWeapon(initialDefId);
  }

  /**
   * Definição do catálogo exposta para os marcadores do Asset Lab.
   *
   * A imagem da SMG é mantida viva (e com transform estável) mesmo quando
   * outra arma está ativa, para que os marcadores de pivot/sockets do lab
   * continuem válidos.
   */
  getCatalogPart(): { entry: AssetEntry; image: Phaser.GameObjects.Image } {
    return { entry: this.smgEntry, image: this.smgImage };
  }

  /** Troca a arma exibida; `null` esconde o visual (arma desequipada). */
  setWeapon(defId: string | null): void {
    if (defId === this.activeDefId) {
      return;
    }

    this.activeDefId = defId;
    this.flashRemainingMs = 0;
    this.flashGraphics.setVisible(false);
    this.flashImage?.setVisible(false);

    const resolution = resolveWeaponMount(defId, this.catalog);

    if (resolution.kind === 'catalog') {
      const { entry } = resolution;
      const grip = entry.sockets.grip;
      if (!grip) {
        // Resolver garante o grip; guarda defensiva para não quebrar o mount.
        this.hideAllVisuals();
        return;
      }

      if (!this.scene.textures.exists(entry.key)) {
        createFallbackTexture(this.scene, entry);
      }

      const useSmgImage = entry.key === SMG_CATALOG_KEY;
      const image = useSmgImage ? this.smgImage : this.weaponImage;
      const other = useSmgImage ? this.weaponImage : this.smgImage;
      other.setVisible(false);

      image
        .setTexture(entry.key)
        .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
        .setPosition(entry.pivot.x - grip.x, entry.pivot.y - grip.y)
        .setVisible(true);

      this.proceduralGraphics.clear();
      this.proceduralGraphics.setVisible(false);
      this.muzzleLocal = { ...resolution.muzzleLocal };
      this.stockLocal = resolution.stockLocal
        ? { ...resolution.stockLocal }
        : null;
      this.gripPose = resolution.gripPose;
      this.hasVisual = true;
      return;
    }

    this.smgImage.setVisible(false);
    this.weaponImage.setVisible(false);

    if (resolution.kind === 'procedural') {
      const spec = resolution.spec;
      this.proceduralGraphics.setVisible(true);
      drawProceduralWeapon(this.proceduralGraphics, spec);
      this.muzzleLocal = { x: spec.muzzle.x, y: spec.muzzle.y };
      const stockOffset = PROCEDURAL_STOCK_OFFSETS[spec.id] ?? null;
      this.stockLocal = stockOffset ? { ...stockOffset } : null;
      this.gripPose = stockOffset ? 'long' : 'pistol';
      this.hasVisual = true;
      return;
    }

    this.hideAllVisuals();
  }

  /** Esconde todos os visuais e zera o estado de arma equipada. */
  private hideAllVisuals(): void {
    this.smgImage.setVisible(false);
    this.weaponImage.setVisible(false);
    this.proceduralGraphics.clear();
    this.proceduralGraphics.setVisible(false);
    this.flashGraphics.setVisible(false);
    this.flashImage?.setVisible(false);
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
   * Vem do socket `stock` do catálogo ou da tabela procedural de fallback.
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

    if (this.flashImage) {
      this.flashImage
        .setPosition(this.muzzleLocal.x, this.muzzleLocal.y)
        .setAlpha(1)
        .setVisible(true);
      this.flashGraphics.setVisible(false);
      return;
    }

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
      this.flashImage?.setVisible(false);
      return;
    }

    const alpha = this.flashRemainingMs / MUZZLE_FLASH_DURATION_MS;
    this.flashGraphics.setAlpha(alpha);
    this.flashImage?.setAlpha(alpha);
  }

  destroy(): void {
    this.container.destroy(true);
  }
}
