/**
 * Camada visual do ambiente inflamável (WP0.3).
 *
 * Sincroniza, a cada frame, o estado puro do `FireHazardSystem` com objetos
 * Phaser: barril explosivo, poça de óleo, chamas `fx_fire_1..3` (com fallback
 * procedural em triângulos) e brilho âmbar aditivo.
 *
 * A view só lê estado e desenha — nunca decide dano ou ignite. Se a arte não
 * estiver disponível, `createFallbackTexture` cobre barril/óleo e as chamas
 * caem num desenho geométrico animado, sem placeholder chamativo.
 */
import Phaser from 'phaser';
import type { AssetCatalog } from '../../../shared/assets';
import {
  fireAnimationFrame,
  fireLifecycleAlpha,
  fireLightPulse,
  flameDensity,
} from '../../../shared/fireMath';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import type {
  FireBarrelState,
  FireHazardSystem,
  FireOilPoolState,
  FireZoneState,
} from '../../systems/FireHazardSystem';

const OIL_DEPTH = 0.55;
const BARREL_DEPTH = 1.25;
const GLOW_DEPTH = 2.3;
const FLAME_DEPTH = 2.4;

const FIRE_TEXTURE_KEYS = ['fx_fire_1', 'fx_fire_2', 'fx_fire_3'] as const;
const BARREL_TEXTURE_KEY = 'prop_barrel_explosive';
const OIL_TEXTURE_KEY = 'prop_oil_pool';

const FIRE_FALLBACK_KEYS = {
  outer: 0xff6a1a,
  inner: 0xffb347,
  core: 0xfff3c4,
} as const;

interface BarrelVisual {
  readonly image: Phaser.GameObjects.Image;
}

interface OilVisual {
  readonly image: Phaser.GameObjects.Image;
}

interface FireVisual {
  readonly zoneId: string;
  image: Phaser.GameObjects.Image | null;
  graphics: Phaser.GameObjects.Graphics | null;
  readonly glow: Phaser.GameObjects.Arc;
  readonly seed: number;
  lastFrame: number;
}

/**
 * Textura HD real (não o fallback 1×): compara o frame carregado com a
 * densidade declarada no catálogo. Sem art real, as chamas caem no procedural.
 */
function hasRealHdTexture(
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  key: string,
): boolean {
  const entry = catalog.assets[key];
  if (!entry || !scene.textures.exists(key)) {
    return false;
  }
  const frame = scene.textures.getFrame(key);
  if (!frame) {
    return false;
  }
  const expected = entry.width * (entry.pixelDensity ?? 1);
  return frame.width >= expected - 1;
}

export class FireHazardView {
  private readonly scene: Phaser.Scene;
  private readonly catalog: AssetCatalog;
  private readonly barrels = new Map<string, BarrelVisual>();
  private readonly oils = new Map<string, OilVisual>();
  private readonly fires = new Map<string, FireVisual>();
  private readonly fireTextures: string[] = [];
  private destroyed = false;

  constructor(scene: Phaser.Scene, catalog: AssetCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    for (const key of FIRE_TEXTURE_KEYS) {
      if (hasRealHdTexture(scene, catalog, key)) {
        this.fireTextures.push(key);
      }
    }
  }

  /** Cria/atualiza/remove os visuais conforme o estado atual do sistema. */
  sync(system: FireHazardSystem): void {
    if (this.destroyed) {
      return;
    }
    this.syncBarrels(system.getBarrels(), system.getElapsedMs());
    this.syncOils(system.getOilPools());
    this.syncFires(system.getFireZones(), system.getElapsedMs());
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;

    for (const visual of this.barrels.values()) {
      visual.image.destroy();
    }
    for (const visual of this.oils.values()) {
      visual.image.destroy();
    }
    for (const visual of this.fires.values()) {
      visual.image?.destroy();
      visual.graphics?.destroy();
      visual.glow.destroy();
    }
    this.barrels.clear();
    this.oils.clear();
    this.fires.clear();
  }

  /* ---------------------------------------------------------------------- */

  private syncBarrels(
    barrels: readonly FireBarrelState[],
    elapsedMs: number,
  ): void {
    const seen = new Set<string>();

    for (const barrel of barrels) {
      seen.add(barrel.id);
      if (barrel.status === 'destroyed') {
        this.removeBarrel(barrel.id);
        continue;
      }

      let visual = this.barrels.get(barrel.id);
      if (!visual) {
        const created = this.createBarrel(barrel);
        if (!created) {
          continue;
        }
        visual = created;
        this.barrels.set(barrel.id, visual);
      }

      if (barrel.status === 'triggered') {
        // Pulso rápido de perigo antes de detonar.
        const pulse = 0.6 + 0.4 * Math.abs(Math.sin(elapsedMs * 0.02));
        visual.image.setAlpha(pulse);
        visual.image.setTint(0xffd9a0);
      } else {
        visual.image.setAlpha(1);
        visual.image.setTint(barrel.hp < barrel.maxHp ? 0xffcf8f : 0xffffff);
      }
    }

    for (const id of this.barrels.keys()) {
      if (!seen.has(id)) {
        this.removeBarrel(id);
      }
    }
  }

  private createBarrel(barrel: FireBarrelState): BarrelVisual | null {
    const entry = this.catalog.assets[BARREL_TEXTURE_KEY];
    if (!entry) {
      return null;
    }
    if (!this.scene.textures.exists(BARREL_TEXTURE_KEY)) {
      createFallbackTexture(this.scene, entry);
    }

    const image = this.scene.add
      .image(barrel.x, barrel.y, BARREL_TEXTURE_KEY)
      .setOrigin(entry.pivot.x / entry.width, entry.pivot.y / entry.height)
      .setDisplaySize(barrel.width, barrel.height)
      .setDepth(BARREL_DEPTH);

    return { image };
  }

  private removeBarrel(id: string): void {
    const visual = this.barrels.get(id);
    if (!visual) {
      return;
    }
    visual.image.destroy();
    this.barrels.delete(id);
  }

  private syncOils(oils: readonly FireOilPoolState[]): void {
    const seen = new Set<string>();

    for (const oil of oils) {
      seen.add(oil.id);
      let visual = this.oils.get(oil.id);
      if (!visual) {
        const created = this.createOil(oil);
        if (!created) {
          continue;
        }
        visual = created;
        this.oils.set(oil.id, visual);
      }

      visual.image.setTint(oil.burning ? 0xff9a3c : 0xffffff);
      visual.image.setAlpha(oil.burning ? 0.95 : 0.9);
    }

    for (const id of this.oils.keys()) {
      if (!seen.has(id)) {
        const visual = this.oils.get(id);
        visual?.image.destroy();
        this.oils.delete(id);
      }
    }
  }

  private createOil(oil: FireOilPoolState): OilVisual | null {
    const entry = this.catalog.assets[OIL_TEXTURE_KEY];
    if (!entry) {
      return null;
    }
    if (!this.scene.textures.exists(OIL_TEXTURE_KEY)) {
      createFallbackTexture(this.scene, entry);
    }

    const image = this.scene.add
      .image(oil.x, oil.y, OIL_TEXTURE_KEY)
      .setOrigin(0.5, 1)
      .setDisplaySize(oil.width, oil.height)
      .setDepth(OIL_DEPTH);

    return { image };
  }

  private syncFires(
    zones: readonly FireZoneState[],
    elapsedMs: number,
  ): void {
    const seen = new Set<string>();

    for (const zone of zones) {
      seen.add(zone.id);
      let visual = this.fires.get(zone.id);
      if (!visual) {
        visual = this.createFire(zone);
        this.fires.set(zone.id, visual);
      }
      this.updateFire(visual, zone, elapsedMs);
    }

    for (const [id, visual] of this.fires) {
      if (seen.has(id)) {
        continue;
      }
      visual.image?.destroy();
      visual.graphics?.destroy();
      visual.glow.destroy();
      this.fires.delete(id);
    }
  }

  private createFire(zone: FireZoneState): FireVisual {
    const image = this.fireTextures.length
      ? this.scene.add
          .image(zone.x, zone.y + 4, this.fireTextures[0] ?? 'fx_fire_1')
          .setOrigin(0.5, 1)
          .setDepth(FLAME_DEPTH)
      : null;
    const graphics = image ? null : this.scene.add.graphics().setDepth(FLAME_DEPTH);
    const glow = this.scene.add
      .circle(zone.x, zone.y - 16, 1, 0xffb347, 0.18)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(GLOW_DEPTH);

    return {
      zoneId: zone.id,
      image,
      graphics,
      glow,
      seed: zone.seed,
      lastFrame: -1,
    };
  }

  private updateFire(
    visual: FireVisual,
    zone: FireZoneState,
    elapsedMs: number,
  ): void {
    const life = fireLifecycleAlpha(zone.remainingMs, zone.totalMs);
    const pulse = fireLightPulse(zone.seed, elapsedMs);
    const frame = fireAnimationFrame(zone.seed, elapsedMs, this.fireTextures.length || 3);

    if (visual.image) {
      if (frame !== visual.lastFrame) {
        const key = this.fireTextures[frame];
        if (key) {
          visual.image.setTexture(key);
        }
        visual.lastFrame = frame;
      }
      visual.image.setPosition(zone.x, zone.y + 4);
      visual.image.setDisplaySize(zone.radiusPx * 1.2, zone.radiusPx * 0.95);
      visual.image.setAlpha(0.92 * life);
    }

    if (visual.graphics) {
      this.drawFallbackFlames(visual.graphics, zone, elapsedMs, life);
    }

    visual.glow.setPosition(zone.x, zone.y - 16);
    visual.glow.setRadius(zone.radiusPx * 1.15);
    visual.glow.setAlpha(0.2 * life * pulse);
  }

  /** Chamas geométricas animadas (fallback de `fx_fire_1..3`). */
  private drawFallbackFlames(
    graphics: Phaser.GameObjects.Graphics,
    zone: FireZoneState,
    elapsedMs: number,
    life: number,
  ): void {
    graphics.clear();
    const count = flameDensity(zone.radiusPx);
    const spread = zone.radiusPx * 1.1;
    const baseY = zone.y + 2;

    for (let index = 0; index < count; index += 1) {
      const phase = index * 1.7 + (zone.seed % 97) / 97;
      const wobble = Math.sin(elapsedMs * 0.009 + phase);
      const h = zone.radiusPx * (0.75 + 0.35 * (0.5 + 0.5 * wobble));
      const w = spread / count + 6;
      const cx = zone.x - spread / 2 + (spread / count) * (index + 0.5) + wobble * 4;

      graphics.fillStyle(FIRE_FALLBACK_KEYS.outer, 0.55 * life);
      graphics.fillTriangle(cx - w / 2, baseY, cx + w / 2, baseY, cx, baseY - h);
      graphics.fillStyle(FIRE_FALLBACK_KEYS.inner, 0.8 * life);
      graphics.fillTriangle(
        cx - w / 3.2,
        baseY,
        cx + w / 3.2,
        baseY,
        cx,
        baseY - h * 0.72,
      );
      graphics.fillStyle(FIRE_FALLBACK_KEYS.core, 0.85 * life);
      graphics.fillTriangle(
        cx - w / 7,
        baseY,
        cx + w / 7,
        baseY,
        cx,
        baseY - h * 0.36,
      );
    }
  }
}
