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
 * empunhadura em `(0, 0)`, então a rotação/espelhamento do braço valem para o
 * conjunto sem offsets mágicos.
 */
export class WeaponMount {
  readonly container: Phaser.GameObjects.Container;

  private readonly catalogImage: Phaser.GameObjects.Image;
  private readonly proceduralGraphics: Phaser.GameObjects.Graphics;
  private readonly flashGraphics: Phaser.GameObjects.Graphics;
  private readonly smgEntry: AssetEntry;
  private readonly smgMuzzleLocal: Point;

  private activeDefId: string | null | undefined = undefined;
  private muzzleLocal: Point = { x: 0, y: 0 };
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
    if (!grip || !muzzle) {
      throw new Error(
        `Sockets "grip"/"muzzle" ausentes em "${SMG_CATALOG_KEY}".`,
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
      this.hasVisual = true;
      return;
    }

    const spec = defId === null ? null : getProceduralWeaponSpec(defId);

    if (spec) {
      this.catalogImage.setVisible(false);
      this.proceduralGraphics.setVisible(true);
      drawProceduralWeapon(this.proceduralGraphics, spec);
      this.muzzleLocal = { x: spec.muzzle.x, y: spec.muzzle.y };
      this.hasVisual = true;
      return;
    }

    this.catalogImage.setVisible(false);
    this.proceduralGraphics.clear();
    this.proceduralGraphics.setVisible(false);
    this.muzzleLocal = { x: 0, y: 0 };
    this.hasVisual = false;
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
