/**
 * Camada visual dos hazards exclusivos de bioma (WP2.3 — C2).
 *
 * Sincroniza o estado puro do `BiomeHazardSystem` com objetos Phaser:
 * - **água eletrificada:** `prop_water_electrified_1/2` em loop de 2 frames
 *   (~8 FPS), pivô base-centro do catálogo, glow ciano aditivo;
 * - **gás tóxico:** `fx_gas_cloud_1/2` em loop de 2 frames, pivô base-centro,
 *   glow esverdeado;
 * - **cacos de vidro:** desenho geométrico persistente no piso e
 *   `fx_mall_glass_shatter` (escala 1/3 do PNG HD 3×) disparado no evento de
 *   quebra, com fade/expansão curtos.
 *
 * Toda arte é lida do catálogo (`getCatalogDisplayScale` + `catalogPivotOrigin`).
 * Sem PNG HD real carregado, cada kind cai num fallback geométrico animado.
 * A view SÓ lê estado e nunca decide dano/ciclo; a cena drena os eventos do
 * sistema e chama `triggerShatter` no evento de quebra.
 *
 * Profundidades: acima do piso/props (≤1.25), abaixo do operador (rig 10).
 */
import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../../shared/assets';
import {
  BIOME_HAZARD_FRAME_KEYS,
  BIOME_HAZARD_LIGHT_TINTS,
  BIOME_HAZARD_TUNING,
  hazardLightPulse,
  shouldUseHazardFallback,
  type BiomeHazardKind,
} from '../../../shared/biomeHazardMath';
import { fitSpriteToBox } from '../../../shared/fireMath';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../../assets/catalogDisplay';
import type {
  BiomeHazardEvent,
  BiomeHazardSystem,
  BiomeHazardViewZone,
} from '../../systems/BiomeHazardSystem';

const GLASS_DEPTH = 1.4;
const GLASS_GLOW_DEPTH = 1.35;
const WATER_DEPTH = 1.5;
const WATER_GLOW_DEPTH = 1.45;
const GAS_DEPTH = 2.15;
const GAS_GLOW_DEPTH = 2.1;
const SHATTER_FX_DEPTH = 2.35;

interface HazardFrameEntry {
  readonly key: string;
  readonly entry: AssetEntry;
  readonly origin: Scale2D;
}

interface HazardVisual {
  readonly id: string;
  readonly kind: BiomeHazardKind;
  image: Phaser.GameObjects.Image | null;
  graphics: Phaser.GameObjects.Graphics | null;
  readonly glow: Phaser.GameObjects.Arc;
  readonly seed: number;
  lastFrame: number;
}

interface ShatterFx {
  readonly zoneId: string;
  readonly x: number;
  readonly y: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly seed: number;
  readonly startedAtMs: number;
  readonly image: Phaser.GameObjects.Image | null;
  readonly graphics: Phaser.GameObjects.Graphics | null;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
}

type ShatterEvent = Extract<BiomeHazardEvent, { type: 'glassShattered' }>;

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

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

export class BiomeHazardView {
  private readonly scene: Phaser.Scene;
  private readonly visuals = new Map<string, HazardVisual>();
  private readonly shatterFx: ShatterFx[] = [];
  private readonly frames: Record<BiomeHazardKind, HazardFrameEntry[]> = {
    broken_glass: [],
    electrified_water: [],
    toxic_gas: [],
  };
  private readonly fallback: Record<BiomeHazardKind, boolean> = {
    broken_glass: true,
    electrified_water: true,
    toxic_gas: true,
  };
  private destroyed = false;

  constructor(scene: Phaser.Scene, catalog: AssetCatalog) {
    this.scene = scene;

    for (const kind of [
      'broken_glass',
      'electrified_water',
      'toxic_gas',
    ] as const) {
      const entries: HazardFrameEntry[] = [];
      for (const key of BIOME_HAZARD_FRAME_KEYS[kind]) {
        const entry = catalog.assets[key];
        if (!entry || !hasRealHdTexture(scene, catalog, key)) {
          continue;
        }
        entries.push({ key, entry, origin: catalogPivotOrigin(entry) });
      }
      this.frames[kind] = entries;
      this.fallback[kind] = shouldUseHazardFallback(entries.length);
    }
  }

  /** Cria/atualiza/remove os visuais conforme o estado atual do sistema. */
  sync(system: BiomeHazardSystem): void {
    if (this.destroyed) {
      return;
    }
    const elapsedMs = system.getElapsedMs();
    const seen = new Set<string>();

    for (const zone of system.getViewZones()) {
      seen.add(zone.id);
      let visual = this.visuals.get(zone.id);
      if (!visual) {
        visual = this.create(zone);
        this.visuals.set(zone.id, visual);
      }
      this.update(visual, zone, elapsedMs);
    }

    for (const [id, visual] of this.visuals) {
      if (!seen.has(id)) {
        this.removeVisual(id, visual);
      }
    }

    this.updateShatterFx(elapsedMs);
  }

  /** Dispara o FX único de estilhaço no evento de quebra dos cacos. */
  triggerShatter(event: ShatterEvent, elapsedMs: number): void {
    if (this.destroyed) {
      return;
    }
    if (this.shatterFx.some((fx) => fx.zoneId === event.zoneId)) {
      return;
    }

    const frame = this.frames.broken_glass[0];
    let image: Phaser.GameObjects.Image | null = null;
    let graphics: Phaser.GameObjects.Graphics | null = null;
    let baseScaleX = 1;
    let baseScaleY = 1;

    if (frame) {
      image = this.scene.add
        .image(event.x, event.y, frame.key)
        .setOrigin(frame.origin.x, frame.origin.y)
        .setDepth(SHATTER_FX_DEPTH);
      this.applyLogicalSize(
        image,
        frame.entry,
        fitSpriteToBox(
          frame.entry.width,
          frame.entry.height,
          frame.entry.width,
          frame.entry.height,
        ),
      );
      baseScaleX = image.scaleX;
      baseScaleY = image.scaleY;
    } else {
      graphics = this.scene.add
        .graphics()
        .setDepth(SHATTER_FX_DEPTH);
    }

    this.shatterFx.push({
      zoneId: event.zoneId,
      x: event.x,
      y: event.y,
      widthPx: event.widthPx,
      heightPx: event.heightPx,
      seed: event.zoneId.length * 97 + Math.round(event.x) + Math.round(event.y),
      startedAtMs: elapsedMs,
      image,
      graphics,
      baseScaleX,
      baseScaleY,
    });
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const [id, visual] of this.visuals) {
      this.removeVisual(id, visual);
    }
    this.visuals.clear();
    for (const fx of this.shatterFx) {
      fx.image?.destroy();
      fx.graphics?.destroy();
    }
    this.shatterFx.length = 0;
  }

  /* ---------------------------------------------------------------------- */

  private create(zone: BiomeHazardViewZone): HazardVisual {
    const frames = this.frames[zone.kind];
    const primary = frames[0];
    // Cacos usam sprite só no evento de quebra; o chão é sempre geométrico.
    const image =
      zone.kind !== 'broken_glass' && primary
        ? this.scene.add.image(zone.x, zone.y, primary.key)
        : null;
    if (image && primary) {
      image
        .setOrigin(primary.origin.x, primary.origin.y)
        .setDepth(zone.kind === 'toxic_gas' ? GAS_DEPTH : WATER_DEPTH);
      this.applyLogicalSize(
        image,
        primary.entry,
        this.spriteSize(zone.kind, primary.entry, zone),
      );
    }

    const needsGraphics =
      zone.kind === 'broken_glass' || this.fallback[zone.kind];
    const graphicsDepth =
      zone.kind === 'broken_glass'
        ? GLASS_DEPTH
        : zone.kind === 'toxic_gas'
          ? GAS_DEPTH
          : WATER_DEPTH;
    const graphics = needsGraphics
      ? this.scene.add.graphics().setDepth(graphicsDepth)
      : null;

    const glowDepth =
      zone.kind === 'broken_glass'
        ? GLASS_GLOW_DEPTH
        : zone.kind === 'toxic_gas'
          ? GAS_GLOW_DEPTH
          : WATER_GLOW_DEPTH;
    const glow = this.scene.add
      .circle(zone.x, zone.y, 1, BIOME_HAZARD_LIGHT_TINTS[zone.kind], 0.12)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(glowDepth);

    return {
      id: zone.id,
      kind: zone.kind,
      image,
      graphics,
      glow,
      seed: zone.seed,
      lastFrame: -1,
    };
  }

  private update(
    visual: HazardVisual,
    zone: BiomeHazardViewZone,
    elapsedMs: number,
  ): void {
    const alpha = clamp01(zone.alpha);

    if (visual.image) {
      const frames = this.frames[zone.kind];
      if (frames.length > 0) {
        const frameEntry = frames[zone.frame % frames.length];
        if (frameEntry && zone.frame !== visual.lastFrame) {
          visual.image.setTexture(frameEntry.key);
          visual.image.setOrigin(frameEntry.origin.x, frameEntry.origin.y);
          this.applyLogicalSize(
            visual.image,
            frameEntry.entry,
            this.spriteSize(zone.kind, frameEntry.entry, zone),
          );
          visual.lastFrame = zone.frame;
        }
      }
      visual.image.setPosition(zone.x, zone.y);
      visual.image.setAlpha(
        zone.kind === 'toxic_gas' ? alpha * 0.92 : Math.max(0.2, alpha),
      );
      if (zone.kind === 'electrified_water') {
        visual.image.setTint(
          zone.phase === 'shock' ? 0xcffafe : 0xffffff,
        );
      }
    }

    if (visual.graphics) {
      this.drawPersistent(visual.graphics, zone, elapsedMs, alpha);
    }

    const glowY =
      zone.kind === 'toxic_gas'
        ? zone.y - zone.heightPx * 0.45
        : zone.kind === 'electrified_water'
          ? zone.y - 4
          : zone.y - 3;
    visual.glow.setPosition(zone.x, glowY);
    visual.glow.setRadius(
      zone.kind === 'electrified_water'
        ? Math.max(12, zone.widthPx * 0.58)
        : zone.kind === 'toxic_gas'
          ? Math.max(16, zone.widthPx * 0.55)
          : Math.max(10, zone.widthPx * 0.45),
    );
    const glowAlpha =
      zone.kind === 'electrified_water'
        ? 0.1 + 0.26 * alpha
        : zone.kind === 'toxic_gas'
          ? 0.2 * alpha
          : 0.16 * alpha;
    visual.glow.setAlpha(glowAlpha);
  }

  private updateShatterFx(elapsedMs: number): void {
    for (let index = this.shatterFx.length - 1; index >= 0; index -= 1) {
      const fx = this.shatterFx[index];
      if (!fx) {
        continue;
      }
      const age = Math.max(0, elapsedMs - fx.startedAtMs);
      const t = clamp01(age / BIOME_HAZARD_TUNING.shatterFxMs);
      if (t >= 1) {
        fx.image?.destroy();
        fx.graphics?.destroy();
        this.shatterFx.splice(index, 1);
        continue;
      }

      if (fx.image) {
        fx.image.setAlpha(1 - t);
        const grow = 1 + 0.35 * t;
        fx.image.setScale(fx.baseScaleX * grow, fx.baseScaleY * grow);
      } else if (fx.graphics) {
        this.drawShatterFallback(fx.graphics, fx, t);
      }
    }
  }

  private applyLogicalSize(
    image: Phaser.GameObjects.Image,
    entry: AssetEntry,
    size: { readonly width: number; readonly height: number },
  ): void {
    const display = getCatalogDisplayScale(this.scene, entry);
    const baseWidth = Math.max(1, entry.width);
    const baseHeight = Math.max(1, entry.height);
    image.setScale(
      (display.x * size.width) / baseWidth,
      (display.y * size.height) / baseHeight,
    );
  }

  private spriteSize(
    kind: BiomeHazardKind,
    entry: AssetEntry,
    zone: BiomeHazardViewZone,
  ): { readonly width: number; readonly height: number } {
    const width = Math.max(24, zone.widthPx);
    if (kind === 'electrified_water') {
      // Preserva a proporção 64×14 do catálogo; a poça larga só na horizontal.
      const height = (width * entry.height) / Math.max(1, entry.width);
      return { width, height };
    }
    if (kind === 'toxic_gas') {
      const height = Math.max(32, zone.heightPx);
      return fitSpriteToBox(entry.width, entry.height, width, height);
    }
    return fitSpriteToBox(entry.width, entry.height, width, zone.heightPx);
  }

  private drawPersistent(
    graphics: Phaser.GameObjects.Graphics,
    zone: BiomeHazardViewZone,
    elapsedMs: number,
    alpha: number,
  ): void {
    graphics.clear();
    if (zone.kind === 'broken_glass') {
      this.drawGlassFloor(graphics, zone, elapsedMs, alpha);
      return;
    }
    if (!this.fallback[zone.kind]) {
      return;
    }
    if (zone.kind === 'electrified_water') {
      this.drawWaterFallback(graphics, zone, elapsedMs, alpha);
    } else {
      this.drawGasFallback(graphics, zone, elapsedMs, alpha);
    }
  }

  private drawWaterFallback(
    graphics: Phaser.GameObjects.Graphics,
    zone: BiomeHazardViewZone,
    elapsedMs: number,
    alpha: number,
  ): void {
    const color = BIOME_HAZARD_LIGHT_TINTS.electrified_water;
    const width = zone.widthPx;
    const height = Math.max(8, zone.heightPx);
    const cy = zone.y - height / 2;
    const wobble = 0.5 + 0.5 * Math.sin(elapsedMs * 0.012 + zone.seed);

    graphics.fillStyle(color, 0.28 + 0.2 * alpha);
    graphics.fillEllipse(zone.x, cy, width, height);
    graphics.lineStyle(1, 0xcffafe, 0.35 + 0.4 * alpha);
    graphics.strokeEllipse(zone.x, cy, width * 0.86, height * 0.7);

    if (zone.phase === 'shock') {
      for (let index = 0; index < 3; index += 1) {
        const offset = (index - 1) * width * 0.24;
        const jitter = Math.sin(elapsedMs * 0.04 + index * 2.1) * 3;
        graphics.lineStyle(1.5, 0xcffafe, 0.9);
        graphics.lineBetween(
          zone.x + offset - 6,
          cy - 2,
          zone.x + offset + jitter,
          cy - 7,
        );
        graphics.lineBetween(
          zone.x + offset + jitter,
          cy - 7,
          zone.x + offset + 5,
          cy + 1,
        );
      }
    } else if (zone.phase === 'telegraph') {
      const pulse = 0.35 + 0.5 * wobble;
      graphics.lineStyle(1, color, pulse);
      graphics.strokeEllipse(zone.x, cy - 5, width * 0.5, height * 0.45);
    }
  }

  private drawGasFallback(
    graphics: Phaser.GameObjects.Graphics,
    zone: BiomeHazardViewZone,
    elapsedMs: number,
    alpha: number,
  ): void {
    const color = BIOME_HAZARD_LIGHT_TINTS.toxic_gas;
    const puff = hazardLightPulse(zone.seed, elapsedMs);
    const radius = Math.max(12, zone.widthPx * 0.3);
    const baseY = zone.y - Math.min(zone.heightPx * 0.4, 22);

    for (let index = 0; index < 4; index += 1) {
      const phase = (index * 1.7 + (zone.seed % 53) / 53) * Math.PI;
      const driftX = Math.sin(elapsedMs * 0.0014 + phase) * 6;
      const driftY = Math.cos(elapsedMs * 0.0011 + phase) * 4;
      const offsetX = (index - 1.5) * radius * 0.72;
      const cy = baseY + (index % 2 === 0 ? -radius * 0.2 : radius * 0.25);
      graphics.fillStyle(color, 0.16 * puff * alpha);
      graphics.fillCircle(
        zone.x + offsetX + driftX,
        cy + driftY,
        radius * (index % 2 === 0 ? 1 : 0.78),
      );
    }
  }

  private drawGlassFloor(
    graphics: Phaser.GameObjects.Graphics,
    zone: BiomeHazardViewZone,
    elapsedMs: number,
    alpha: number,
  ): void {
    const color = BIOME_HAZARD_LIGHT_TINTS.broken_glass;
    const span = Math.max(24, zone.widthPx * 0.78);
    const count = zone.shattered ? 7 : 5;
    const glint = 0.7 + 0.3 * Math.sin(elapsedMs * 0.006 + zone.seed);

    if (!zone.shattered) {
      // Peça intacta: contorno translúcido baixo no piso.
      graphics.fillStyle(color, 0.24 * alpha);
      graphics.fillRect(zone.x - span / 2, zone.y - 7, span, 6);
      graphics.lineStyle(1, 0xf2fbfb, 0.5 * alpha * glint);
      graphics.strokeRect(zone.x - span / 2, zone.y - 7, span, 6);
    }

    for (let index = 0; index < count; index += 1) {
      const ratio = (index + 0.5) / count;
      const jitter =
        (((zone.seed >>> (index % 16)) & 0xff) / 0xff - 0.5) * 8;
      const cx = zone.x - span / 2 + span * ratio + jitter;
      const baseY = zone.y - 2 + (index % 2) * 1;
      const size = zone.shattered ? 5 + (index % 3) * 1.5 : 4 + (index % 2);
      const fillAlpha = (zone.shattered ? 0.32 : 0.45) * alpha;
      graphics.fillStyle(color, fillAlpha);
      graphics.fillTriangle(
        cx - size,
        baseY,
        cx + size,
        baseY - 1,
        cx + (index % 2 === 0 ? 2 : -2),
        baseY - size,
      );
      if (zone.shattered && index % 2 === 0) {
        graphics.lineStyle(1, 0xf2fbfb, 0.4 * alpha * glint);
        graphics.lineBetween(cx, baseY - size, cx + size * 0.6, baseY - 1);
      }
    }
  }

  private drawShatterFallback(
    graphics: Phaser.GameObjects.Graphics,
    fx: ShatterFx,
    t: number,
  ): void {
    graphics.clear();
    const color = BIOME_HAZARD_LIGHT_TINTS.broken_glass;
    const alpha = 1 - t;
    const spread = 10 + t * 22;
    const count = 7;
    for (let index = 0; index < count; index += 1) {
      const angle = -Math.PI * (0.1 + 0.8 * (index / (count - 1)));
      const distance = spread * (0.55 + 0.45 * ((index * 37 + fx.seed) % 10) / 10);
      const cx = fx.x + Math.cos(angle) * distance;
      const cy = fx.y - 4 + Math.sin(angle) * distance * 0.6;
      const size = 3 + (index % 3);
      graphics.fillStyle(color, 0.7 * alpha);
      graphics.fillTriangle(
        cx - size,
        cy + size * 0.4,
        cx + size,
        cy,
        cx,
        cy - size,
      );
    }
    graphics.lineStyle(1, 0xf2fbfb, 0.6 * alpha);
    graphics.lineBetween(fx.x - spread * 0.4, fx.y - 6, fx.x, fx.y - 18 - t * 8);
    graphics.lineBetween(fx.x + spread * 0.4, fx.y - 5, fx.x, fx.y - 18 - t * 8);
  }

  private removeVisual(id: string, visual: HazardVisual): void {
    visual.image?.destroy();
    visual.graphics?.destroy();
    visual.glow.destroy();
    this.visuals.delete(id);
  }
}
