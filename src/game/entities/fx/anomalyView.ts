/**
 * Camada visual das anomalias ambientais (WP2.2).
 *
 * Sincroniza o estado puro do `AnomalySystem` com objetos Phaser: sprite do
 * catálogo `fx_anomaly_electric_1..2` / `fx_anomaly_thermal_1..2` (loop de 2
 * frames, escala 1/3 e pivô centro), telegrafia crescente, flash geométrico no
 * disparo e glow colorido. Sem PNG real, cai num desenho procedural concêntrico.
 *
 * A view SÓ lê estado: não aplica dano nem consome os eventos do sistema (a
 * cena drena eventos para áudio/extras). Profundidade: acima do piso, atrás do
 * operador (rig depth 10) e abaixo de qualquer HUD (que vive no DOM).
 */
import Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../../shared/assets';
import {
  ANOMALY_FRAME_KEYS,
  ANOMALY_LIGHT_TINT,
  shouldUseProceduralAnomalies,
  type AnomalyKind,
} from '../../../shared/anomalyMath';
import { fitSpriteToBox } from '../../../shared/fireMath';
import {
  catalogPivotOrigin,
  getCatalogDisplayScale,
  type Scale2D,
} from '../../assets/catalogDisplay';
import { createFallbackTexture } from '../../assets/fallbackFactory';
import type { AnomalySystem, AnomalyViewZone } from '../../systems/AnomalySystem';

/** Acima do piso (~1) e das chamas fracas, atrás do operador (10). */
const ANOMALY_GLOW_DEPTH = 1.9;
const ANOMALY_SPRITE_DEPTH = 2;
const ANOMALY_FLASH_DEPTH = 2.05;
/** Teto lógico do sprite: não cobre o operador de 78 px. */
const ANOMALY_MAX_HEIGHT_PX = 92;
const FLASH_DURATION_MS = 190;

interface AnomalyFrameEntry {
  readonly key: string;
  readonly entry: AssetEntry;
  readonly origin: Scale2D;
}

interface AnomalyVisual {
  readonly id: string;
  readonly kind: AnomalyKind;
  image: Phaser.GameObjects.Image | null;
  graphics: Phaser.GameObjects.Graphics | null;
  readonly glow: Phaser.GameObjects.Arc;
  readonly flash: Phaser.GameObjects.Graphics;
  readonly seed: number;
  lastFrame: number;
  lastPhase: string;
  flashMs: number;
}

/**
 * Textura HD real (não o fallback 1×): compare o frame carregado com a
 * densidade declarada no catálogo. Sem arte real, a zona usa geometria.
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
  return frame.width >= entry.width * (entry.pixelDensity ?? 1) - 1;
}

export class AnomalyView {
  private readonly scene: Phaser.Scene;
  private readonly catalog: AssetCatalog;
  private readonly visuals = new Map<string, AnomalyVisual>();
  private readonly frames: Readonly<Record<AnomalyKind, AnomalyFrameEntry[]>> = {
    electric: [],
    thermal: [],
  };
  private readonly procedural: Readonly<Record<AnomalyKind, boolean>> = {
    electric: true,
    thermal: true,
  };
  private destroyed = false;

  constructor(scene: Phaser.Scene, catalog: AssetCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    for (const kind of ['electric', 'thermal'] as const) {
      const entries: AnomalyFrameEntry[] = [];
      for (const key of ANOMALY_FRAME_KEYS[kind]) {
        const entry = catalog.assets[key];
        if (!entry || !hasRealHdTexture(scene, catalog, key)) {
          continue;
        }
        entries.push({ key, entry, origin: catalogPivotOrigin(entry) });
      }
      (this.frames as Record<AnomalyKind, AnomalyFrameEntry[]>)[kind] = entries;
      (this.procedural as Record<AnomalyKind, boolean>)[kind] =
        shouldUseProceduralAnomalies(entries.length);
    }
  }

  /** Cria/atualiza/remove os visuais conforme o estado atual do sistema. */
  sync(system: AnomalySystem): void {
    if (this.destroyed) {
      return;
    }
    const seen = new Set<string>();
    for (const zone of system.getViewZones()) {
      seen.add(zone.id);
      let visual = this.visuals.get(zone.id);
      if (!visual) {
        visual = this.create(zone);
        this.visuals.set(zone.id, visual);
      }
      this.update(visual, zone, system.getElapsedMs());
    }
    for (const [id, visual] of this.visuals) {
      if (!seen.has(id)) {
        this.remove(id, visual);
      }
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    for (const [id, visual] of this.visuals) {
      this.remove(id, visual);
    }
    this.visuals.clear();
  }

  /* ---------------------------------------------------------------------- */

  private create(zone: AnomalyViewZone): AnomalyVisual {
    const primary = this.frames[zone.kind][0];
    const image = primary
      ? this.scene.add.image(zone.x, zone.y, primary.key)
      : null;
    if (image && primary) {
      image
        .setOrigin(primary.origin.x, primary.origin.y)
        .setDepth(ANOMALY_SPRITE_DEPTH);
      this.applyLogicalSize(image, primary.entry, this.spriteSize(zone.radiusPx));
    }

    const graphics = this.procedural[zone.kind]
      ? this.scene.add.graphics().setDepth(ANOMALY_SPRITE_DEPTH)
      : null;
    const glow = this.scene.add
      .circle(zone.x, zone.y - 20, 1, ANOMALY_LIGHT_TINT[zone.kind], 0.12)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(ANOMALY_GLOW_DEPTH);
    const flash = this.scene.add
      .graphics()
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(ANOMALY_FLASH_DEPTH);

    return {
      id: zone.id,
      kind: zone.kind,
      image,
      graphics,
      glow,
      flash,
      seed: zone.seed,
      lastFrame: -1,
      lastPhase: zone.phase,
      flashMs: 0,
    };
  }

  private update(
    visual: AnomalyVisual,
    zone: AnomalyViewZone,
    elapsedMs: number,
  ): void {
    if (visual.flashMs > 0) {
      visual.flashMs = Math.max(0, visual.flashMs - 16);
    }
    if (visual.lastPhase !== 'active' && zone.phase === 'active') {
      visual.flashMs = FLASH_DURATION_MS;
    }
    visual.lastPhase = zone.phase;

    if (visual.image) {
      const frames = this.frames[zone.kind];
      const frameEntry = frames[zone.frame];
      if (frameEntry && zone.frame !== visual.lastFrame) {
        visual.image.setTexture(frameEntry.key);
        visual.image.setOrigin(frameEntry.origin.x, frameEntry.origin.y);
        this.applyLogicalSize(
          visual.image,
          frameEntry.entry,
          this.spriteSize(zone.radiusPx),
        );
        visual.lastFrame = zone.frame;
      }
      visual.image.setPosition(zone.x, zone.y);
      visual.image.setAlpha(zone.alpha);
    }

    if (visual.graphics) {
      this.drawFallback(visual.graphics, zone, elapsedMs);
    }

    visual.glow.setPosition(zone.x, zone.y - 20);
    visual.glow.setRadius(zone.radiusPx);
    visual.glow.setAlpha(0.22 * zone.alpha);

    visual.flash.clear();
    if (visual.flashMs > 0) {
      const ratio = visual.flashMs / FLASH_DURATION_MS;
      const color = ANOMALY_LIGHT_TINT[zone.kind];
      visual.flash.fillStyle(color, 0.5 * ratio);
      visual.flash.fillCircle(zone.x, zone.y - 20, zone.radiusPx * (0.5 + 0.6 * ratio));
      visual.flash.lineStyle(2, color, 0.8 * ratio);
      for (let index = 0; index < 6; index += 1) {
        const angle = (index / 6) * Math.PI * 2 + (visual.seed % 360) / 360;
        const inner = zone.radiusPx * 0.18;
        const outer = zone.radiusPx * (0.85 + 0.3 * ratio);
        visual.flash.lineBetween(
          zone.x + Math.cos(angle) * inner,
          zone.y - 20 + Math.sin(angle) * inner,
          zone.x + Math.cos(angle) * outer,
          zone.y - 20 + Math.sin(angle) * outer,
        );
      }
    }
  }

  /**
   * Escala de exibição a partir da arte real: `display` (1/3 no PNG HD 3×)
   * converte a fração lógica (`size / entry`) em escala do frame físico.
   */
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

  /** Caixa quadrada do sprite: ocupa o diâmetro da zona, sem passar de 92 px. */
  private spriteSize(radiusPx: number): { readonly width: number; readonly height: number } {
    const radius = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 24;
    return fitSpriteToBox(48, 48, radius * 1.6, ANOMALY_MAX_HEIGHT_PX);
  }

  /** Fallback geométrico: anéis concêntricos pulsantes na cor da família. */
  private drawFallback(
    graphics: Phaser.GameObjects.Graphics,
    zone: AnomalyViewZone,
    elapsedMs: number,
  ): void {
    graphics.clear();
    const color = ANOMALY_LIGHT_TINT[zone.kind];
    const wobble = 0.5 + 0.5 * Math.sin(elapsedMs * 0.008 + (zone.seed % 97));
    const cy = zone.y - 20;

    graphics.fillStyle(color, 0.14 * zone.alpha);
    graphics.fillCircle(zone.x, cy, zone.radiusPx * (0.85 + 0.15 * wobble));
    graphics.lineStyle(2, color, 0.55 * zone.alpha);
    graphics.strokeCircle(zone.x, cy, zone.radiusPx * 0.62);
    graphics.lineStyle(1, color, 0.8 * zone.alpha);
    graphics.strokeCircle(zone.x, cy, zone.radiusPx * 0.3);

    if (zone.kind === 'electric') {
      for (let index = 0; index < 4; index += 1) {
        const angle = (index / 4) * Math.PI * 2 + wobble;
        graphics.lineBetween(
          zone.x + Math.cos(angle) * zone.radiusPx * 0.32,
          cy + Math.sin(angle) * zone.radiusPx * 0.32,
          zone.x + Math.cos(angle) * zone.radiusPx * 0.9,
          cy + Math.sin(angle) * zone.radiusPx * 0.9,
        );
      }
    } else {
      graphics.fillStyle(color, 0.2 * zone.alpha);
      graphics.fillEllipse(zone.x, zone.y - 4, zone.radiusPx * 1.4, zone.radiusPx * 0.5);
    }
  }

  private remove(id: string, visual: AnomalyVisual): void {
    visual.image?.destroy();
    visual.graphics?.destroy();
    visual.glow.destroy();
    visual.flash.destroy();
    this.visuals.delete(id);
  }
}
