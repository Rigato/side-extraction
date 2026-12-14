import type Phaser from 'phaser';
import type { EquipSlot } from '../../../shared/items';
import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../../assets/catalogDisplay';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import {
  MUZZLE_FLASH_DURATION_MS,
  drawMuzzleFlash,
  drawProceduralWeapon,
} from './weaponVisual';
import { modCatalogKey, resolveWeaponMount } from './weaponMountResolution';
import type { WeaponGripPose } from './weaponMountResolution';
import { CHIBI_POSE } from '../rig/rigMath';

/** Chave do catálogo reservada aos marcadores do Asset Lab. */
export const SMG_CATALOG_KEY = 'weapon_smg';
/** Chave do flash de disparo (lote v4, F4). */
export const MUZZLE_FLASH_KEY = 'fx_muzzle_flash';

const MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

export interface WeaponMountOptions {
  /** Luva da facção (`char_operator_hand`, etc.). Sem ela, sem mãos. */
  readonly handKey?: string | null;
}

/**
 * Encaixe visual da arma no anchor do rig Chibi.
 *
 * Responsabilidades:
 * - montar QUALQUER arma do catálogo, com `grip` na origem do mount;
 * - desenhar armas sem entrada de catálogo como placeholders procedurais;
 * - posicionar as luvas rear/front (grip + foregrip ?? underbarrel);
 * - aplicar recuo visual curto (posição + ângulo) com recuperação suave;
 * - exibir o muzzle flash no socket `muzzle`.
 *
 * A escala de exibição vem de `getCatalogDisplayScale`: PNG HD 3× fica com
 * `scale = 1/3` e o fallback 1× com `scale = 1`, sem mudar nenhuma matemática
 * de sockets.
 */
export class WeaponMount {
  /** Container externo: posição/rotação da órbita, flip de mira. */
  readonly container: Phaser.GameObjects.Container;

  private readonly recoilRoot: Phaser.GameObjects.Container;
  /** Coronha: camada própria, inserida ANTES do corpo da arma (z-order atrás). */
  private readonly stockLayer: Phaser.GameObjects.Container;
  private readonly modLayer: Phaser.GameObjects.Container;
  private readonly modImages = new Map<EquipSlot, Phaser.GameObjects.Image>();
  private readonly modKeys: Partial<Record<EquipSlot, string>> = {};
  private activeEntry: AssetEntry | null = null;
  private activeModSockets: Partial<Record<EquipSlot, Point>> = {};
  private readonly smgImage: Phaser.GameObjects.Image;
  private readonly weaponImage: Phaser.GameObjects.Image;
  private readonly proceduralGraphics: Phaser.GameObjects.Graphics;
  private readonly flashGraphics: Phaser.GameObjects.Graphics;
  private readonly flashImage: Phaser.GameObjects.Image | null;
  private readonly handRearImage: Phaser.GameObjects.Image | null;
  private readonly handFrontImage: Phaser.GameObjects.Image | null;
  private readonly smgEntry: AssetEntry;
  private readonly catalog: AssetCatalog;
  private readonly scene: Phaser.Scene;

  private activeDefId: string | null | undefined = undefined;
  private muzzleLocal: Point = { x: 0, y: 0 };
  private stockLocal: Point | null = null;
  private frontGripLocal: Point | null = null;
  private gripPose: WeaponGripPose = 'long';
  private flashRemainingMs = 0;
  private hasVisual = false;
  private recoilPx = 0;
  private recoilDegrees = 0;

  constructor(
    scene: Phaser.Scene,
    catalog: AssetCatalog,
    initialDefId: string | null = SMG_CATALOG_KEY,
    options: WeaponMountOptions = {},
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

    this.catalog = catalog;
    this.scene = scene;
    this.smgEntry = entry;

    const smgScale = getCatalogDisplayScale(scene, entry);
    const smgOrigin = catalogPivotOrigin(entry);
    const originX = smgOrigin.x;
    const originY = smgOrigin.y;
    const originPositionX = entry.pivot.x - grip.x;
    const originPositionY = entry.pivot.y - grip.y;

    this.smgImage = scene.add
      .image(originPositionX, originPositionY, entry.key)
      .setOrigin(originX, originY)
      .setScale(smgScale.x, smgScale.y);
    this.weaponImage = scene.add
      .image(originPositionX, originPositionY, entry.key)
      .setOrigin(originX, originY)
      .setScale(smgScale.x, smgScale.y)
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
      const flashScale = getCatalogDisplayScale(scene, flashEntry);
      const flashOrigin = catalogPivotOrigin(flashEntry);
      this.flashImage = scene.add
        .image(0, 0, flashEntry.key)
        .setOrigin(flashOrigin.x, flashOrigin.y)
        .setScale(flashScale.x, flashScale.y)
        .setVisible(false);
    } else {
      this.flashImage = null;
    }

    const handEntry = options.handKey ? catalog.assets[options.handKey] : undefined;
    this.handRearImage = handEntry ? this.createHand(scene, handEntry) : null;
    this.handFrontImage = handEntry ? this.createHand(scene, handEntry) : null;
    this.handFrontImage?.setVisible(false);

    this.recoilRoot = scene.add.container(0, 0);
    this.stockLayer = scene.add.container(0, 0);
    this.modLayer = scene.add.container(0, 0);
    this.recoilRoot.add([
      ...(this.handRearImage ? [this.handRearImage] : []),
      // Coronha atrás do receptor: nunca cobre o corpo da arma.
      this.stockLayer,
      this.smgImage,
      this.weaponImage,
      this.proceduralGraphics,
      this.modLayer,
      ...(this.handFrontImage ? [this.handFrontImage] : []),
      this.flashGraphics,
      ...(this.flashImage ? [this.flashImage] : []),
    ]);

    this.container = scene.add.container(0, 0);
    this.container.add(this.recoilRoot);

    this.setWeapon(initialDefId);
  }

  private createHand(
    scene: Phaser.Scene,
    entry: AssetEntry,
  ): Phaser.GameObjects.Image {
    if (!scene.textures.exists(entry.key)) {
      createFallbackTexture(scene, entry);
    }
    const scale = getCatalogDisplayScale(scene, entry);
    const origin = catalogPivotOrigin(entry);
    return scene.add
      .image(0, 0, entry.key)
      .setOrigin(origin.x, origin.y)
      .setScale(scale.x, scale.y);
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
    this.recoilPx = 0;
    this.recoilDegrees = 0;

    const resolution = resolveWeaponMount(defId, this.catalog);

    if (resolution.kind === 'catalog') {
      const { entry } = resolution;
      const grip = entry.sockets.grip;
      if (!grip) {
        this.hideAllVisuals();
        return;
      }

      if (!this.scene.textures.exists(entry.key)) {
        createFallbackTexture(this.scene, entry);
      }

      const scale = getCatalogDisplayScale(this.scene, entry);
      const origin = catalogPivotOrigin(entry);
      const useSmgImage = entry.key === SMG_CATALOG_KEY;
      const image = useSmgImage ? this.smgImage : this.weaponImage;
      const other = useSmgImage ? this.weaponImage : this.smgImage;
      other.setVisible(false);

      image
        .setTexture(entry.key)
        .setOrigin(origin.x, origin.y)
        .setPosition(entry.pivot.x - grip.x, entry.pivot.y - grip.y)
        .setScale(scale.x, scale.y)
        .setVisible(true);

      this.proceduralGraphics.clear();
      this.proceduralGraphics.setVisible(false);
      this.muzzleLocal = { ...resolution.muzzleLocal };
      this.stockLocal = resolution.stockLocal ? { ...resolution.stockLocal } : null;
      this.frontGripLocal = resolution.frontGripLocal
        ? { ...resolution.frontGripLocal }
        : null;
      this.gripPose = resolution.gripPose;
      this.hasVisual = true;
      this.activeEntry = entry;
      this.activeModSockets = { ...resolution.modSockets };
      this.applyHands();
      this.applyMods();
      return;
    }

    this.smgImage.setVisible(false);
    this.weaponImage.setVisible(false);

    if (resolution.kind === 'procedural') {
      const spec = resolution.spec;
      this.proceduralGraphics.setVisible(true);
      drawProceduralWeapon(this.proceduralGraphics, spec);
      this.muzzleLocal = { x: spec.muzzle.x, y: spec.muzzle.y };
      const stockOffset = resolution.modSockets.stock ?? null;
      this.stockLocal = stockOffset ? { ...stockOffset } : null;
      const frontGrip =
        spec.sockets?.foregrip ?? spec.sockets?.underbarrel ?? null;
      this.frontGripLocal = frontGrip ? { ...frontGrip } : null;
      this.gripPose = stockOffset ? 'long' : 'pistol';
      this.hasVisual = true;
      this.activeEntry = null;
      this.activeModSockets = { ...resolution.modSockets };
      this.applyHands();
      this.applyMods();
      return;
    }

    this.hideAllVisuals();
  }

  /** Posiciona as luvas conforme a pose atual (grip + foregrip). */
  private applyHands(): void {
    const rear = this.handRearImage;
    if (rear) {
      rear.setPosition(0, 0).setVisible(this.hasVisual);
    }

    const front = this.handFrontImage;
    if (!front) {
      return;
    }

    const showFront = this.hasVisual && this.gripPose === 'long' && this.frontGripLocal !== null;
    if (showFront && this.frontGripLocal) {
      front.setPosition(this.frontGripLocal.x, this.frontGripLocal.y).setVisible(true);
    } else {
      front.setVisible(false);
    }
  }

  /** Esconde todos os visuais e zera o estado de arma equipada. */
  private hideAllVisuals(): void {
    this.smgImage.setVisible(false);
    this.weaponImage.setVisible(false);
    this.proceduralGraphics.clear();
    this.proceduralGraphics.setVisible(false);
    this.flashGraphics.setVisible(false);
    this.flashImage?.setVisible(false);
    this.handRearImage?.setVisible(false);
    this.handFrontImage?.setVisible(false);
    this.muzzleLocal = { x: 0, y: 0 };
    this.stockLocal = null;
    this.frontGripLocal = null;
    this.activeModSockets = {};
    this.activeEntry = null;
    this.gripPose = 'pistol';
    this.hasVisual = false;
    this.applyMods();
  }

  /**
   * Ponto de sincronização dos mods visuais (chamado por `PlayerRig.setWeaponMods`).
   *
   * Aceita **defIds canônicos de `MOD_DEFS`** (usados pelo Lab) e também chaves
   * de arte do catálogo (já convertidas por `WeaponSystem.syncWeaponMods`).
   * A normalização via `modCatalogKey` é idempotente: `mod_stock_light` e
   * `mod_stock_heavy` são ambas chave e defId. A imagem da coronha entra na
   * camada `stockLayer`, atrás do corpo da arma.
   */
  setMods(mods: Partial<Record<EquipSlot, string>>): void {
    let changed = false;

    for (const slot of MOD_SLOTS) {
      const next = mods[slot] ?? null;
      const catalogKey = next === null ? null : (modCatalogKey(next) ?? next);
      if ((this.modKeys[slot] ?? null) === catalogKey) {
        continue;
      }
      changed = true;
      if (catalogKey === null) {
        this.modKeys[slot] = undefined;
        this.modImages.get(slot)?.setVisible(false);
        continue;
      }

      const entry = this.catalog.assets[catalogKey];
      if (!entry) {
        this.modKeys[slot] = undefined;
        this.modImages.get(slot)?.setVisible(false);
        continue;
      }

      this.modKeys[slot] = catalogKey;
      let image = this.modImages.get(slot);
      if (!image) {
        if (!this.scene.textures.exists(entry.key)) {
          createFallbackTexture(this.scene, entry);
        }
        const display = getCatalogDisplayScale(this.scene, entry);
        const origin = catalogPivotOrigin(entry);
        image = this.scene.add
          .image(0, 0, entry.key)
          .setOrigin(origin.x, origin.y)
          .setScale(display.x, display.y)
          .setVisible(false);
        (slot === 'stock' ? this.stockLayer : this.modLayer).add(image);
        this.modImages.set(slot, image);
      } else {
        image.setTexture(entry.key);
        const display = getCatalogDisplayScale(this.scene, entry);
        const origin = catalogPivotOrigin(entry);
        image.setOrigin(origin.x, origin.y).setScale(display.x, display.y);
      }
    }

    if (changed) {
      this.applyMods();
    }
  }

  /**
   * Posição de fallback da coronha quando a arma não tem socket `stock` no
   * catálogo: atrás do corpo/empunhadura, proporcional à largura/altura da
   * arma. Mantém armas antigas funcionando sem quebrar o encaixe visual.
   */
  private fallbackStockSocket(): Point {
    if (this.stockLocal) {
      return { ...this.stockLocal };
    }
    if (this.activeEntry) {
      return {
        x: -Math.max(8, this.activeEntry.width * 0.22),
        y: -Math.max(2, this.activeEntry.height * 0.22),
      };
    }
    return { x: -12, y: -5 };
  }

  /** Acopla cada mod ao socket homônimo (catálogo ou fallback geométrico). */
  private applyMods(): void {
    const show = this.hasVisual;

    for (const slot of MOD_SLOTS) {
      const image = this.modImages.get(slot);
      if (!image) {
        continue;
      }

      const key = this.modKeys[slot];
      if (!show || !key) {
        image.setVisible(false);
        continue;
      }

      const socket =
        this.activeModSockets[slot] ??
        (slot === 'stock' ? this.fallbackStockSocket() : null);
      if (!socket) {
        image.setVisible(false);
        continue;
      }

      image.setPosition(socket.x, socket.y).setVisible(true);
    }
  }

  /** Pose de empunhadura: armas longas apoiam a coronha; pistolas dobram. */
  getGripPose(): WeaponGripPose {
    return this.gripPose;
  }

  /** Offset local da coronha em relação ao grip; `null` para armas curtas. */
  getStockLocalPoint(): Point | null {
    return this.stockLocal ? { ...this.stockLocal } : null;
  }

  /** Rotação do conjunto arma+luva na órbita. */
  setRotation(radians: number): void {
    this.container.setRotation(radians);
  }

  /**
   * Espelha o conjunto quando a mira passa de ±90° locais. O espelhamento é
   * HORIZONTAL (scaleX): a arma aponta para o lado oposto mantendo o topo para
   * cima e o carregador para baixo. `scaleY` deixaria a arma de ponta-cabeça.
   */
  setFlipped(flipped: boolean): void {
    this.container.setScale(flipped ? -1 : 1, 1);
  }

  /** Recuo visual curto; chamado no disparo (jogador e inimigos). */
  triggerRecoil(strength = 1): void {
    const factor = Number.isFinite(strength) ? Math.max(0, strength) : 1;
    this.recoilPx = CHIBI_POSE.recoilKickPx * factor;
    this.recoilDegrees = CHIBI_POSE.recoilKickDegrees * factor;
  }

  /** Ponto local do muzzle, com a empunhadura como origem. */
  getMuzzleLocalPoint(): Point {
    return { x: this.muzzleLocal.x, y: this.muzzleLocal.y };
  }

  /** Ponto world do muzzle (respeita órbita, tronco, facing e recoil). */
  getMuzzleWorldPoint(): Point {
    const matrix = this.recoilRoot.getWorldTransformMatrix();
    const point = matrix.transformPoint(this.muzzleLocal.x, this.muzzleLocal.y);
    return { x: point.x, y: point.y };
  }

  /** Ponto world da luva traseira (origem visual da corda do grapple). */
  getHandWorldPoint(): Point {
    if (!this.handRearImage) {
      const matrix = this.recoilRoot.getWorldTransformMatrix();
      const point = matrix.transformPoint(0, 0);
      return { x: point.x, y: point.y };
    }

    const matrix = this.handRearImage.getWorldTransformMatrix();
    const point = matrix.transformPoint(0, 0);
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

  /** Atualiza flash + recuperação do recuo; chamado pelo rig por frame. */
  update(delta: number): void {
    const step = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    const deltaSeconds = Math.min(step, 50) / 1000;
    const decay = Math.exp(-CHIBI_POSE.recoilDecayRate * deltaSeconds);
    this.recoilPx *= decay;
    this.recoilDegrees *= decay;
    this.recoilRoot.setPosition(-this.recoilPx, 0);
    this.recoilRoot.setRotation((-this.recoilDegrees * Math.PI) / 180);

    if (this.flashRemainingMs <= 0) {
      return;
    }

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
