/**
 * Gatilho secreto da extração silenciosa (WP4.11): alavanca/disjuntor,
 * terminal do "hacker" ou painel de override.
 *
 * Renderiza os sprites P4 do catálogo (`prop_silent_lever_*`,
 * `prop_hacker_terminal_*`, `prop_override_panel_*`) com escala lógica 1/3 e
 * pivot base-centro lidos de `asset_catalog.json`; se a textura faltar, gera
 * o fallback declarado via `createFallbackTexture` ou, em cenas headless sem
 * `make.graphics`, desenha um fallback geométrico proporcional.
 *
 * A entidade só cuida do visual, do prompt e do gate de ativação. A regra de
 * custo (CR/itens) e o destrave da saída silenciosa vivem na cena/sistemas.
 */
import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../shared/assets';
import {
  SILENT_TRIGGER_PROMPTS,
  SILENT_TRIGGER_SPRITES,
  silentTriggerHint,
  silentTriggerPrompt,
  type SilentTriggerKind,
} from '../../shared/silentExtractionMath';
import type { Vec2 } from '../../shared/state';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import type { Interactable } from '../systems/InteractionSystem';
import type { LightingPoint } from '../systems/LightingSystem';

export const SILENT_TRIGGER_DEPTH = 3;

export interface SilentTriggerOptions {
  readonly id: string;
  readonly kind: SilentTriggerKind;
  /** Sala do layout; só para debug/inspeção. */
  readonly roomId?: string | null;
  /** Base do gatilho apoiada na superfície (px de mundo). */
  readonly x: number;
  readonly y: number;
  readonly depth?: number;
  readonly catalog?: AssetCatalog;
  readonly activated?: boolean;
  /**
   * Tenta ativar o gatilho. Devolver `true` confirma o consumo/ação e troca o
   * sprite para o estado ativo; `false` mantém o gatilho intacto (ex.: CR ou
   * item insuficiente, som negado e toast ficam a cargo do callback/cena).
   */
  readonly onActivate: (trigger: SilentTrigger) => boolean;
}

function ensureCatalogTexture(
  scene: Phaser.Scene,
  key: string,
  entry: AssetEntry | undefined,
): boolean {
  if (!entry || entry.available === false) {
    return false;
  }
  if (scene.textures.exists(key)) {
    return true;
  }
  const make = (
    scene as unknown as {
      make?: { graphics?: unknown };
    }
  ).make;
  if (typeof make?.graphics !== 'function') {
    return false;
  }
  try {
    createFallbackTexture(scene, entry);
  } catch {
    return false;
  }
  return scene.textures.exists(key);
}

function strokeLine(
  graphics: Phaser.GameObjects.Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  graphics.beginPath();
  graphics.moveTo(x1, y1);
  graphics.lineTo(x2, y2);
  graphics.strokePath();
}

export class SilentTrigger implements Interactable {
  readonly interactionKind = 'pickup' as const;

  readonly id: string;
  readonly kind: SilentTriggerKind;
  readonly roomId: string | null;
  readonly x: number;
  readonly y: number;

  private readonly onActivate: (trigger: SilentTrigger) => boolean;
  private readonly inactiveKey: string;
  private readonly activeKey: string;
  private readonly inactiveReady: boolean;
  private readonly activeReady: boolean;
  private visual: Phaser.GameObjects.Container | null = null;
  private shadow: Phaser.GameObjects.Graphics | null = null;
  private inactiveImage: Phaser.GameObjects.Image | null = null;
  private activeImage: Phaser.GameObjects.Image | null = null;
  private fallback: Phaser.GameObjects.Graphics | null = null;
  private activated: boolean;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: SilentTriggerOptions) {
    this.id = options.id;
    this.kind = options.kind;
    this.roomId = options.roomId ?? null;
    this.x = options.x;
    this.y = options.y;
    this.onActivate = options.onActivate;
    this.activated = options.activated === true;

    const sprites = SILENT_TRIGGER_SPRITES[options.kind];
    this.inactiveKey = sprites.inactive;
    this.activeKey = sprites.active;
    const catalog = options.catalog;
    const inactiveEntry = catalog?.assets[this.inactiveKey];
    const activeEntry = catalog?.assets[this.activeKey];
    const inactiveReady = ensureCatalogTexture(
      scene,
      this.inactiveKey,
      inactiveEntry,
    );
    const activeReady = ensureCatalogTexture(scene, this.activeKey, activeEntry);
    this.inactiveReady = inactiveReady;
    this.activeReady = activeReady;

    const visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? SILENT_TRIGGER_DEPTH);

    const shadow = scene.add.graphics();
    shadow.fillStyle(0x000000, 0.32);
    shadow.fillEllipse(0, 0, 34, 8);
    visual.add(shadow);
    this.shadow = shadow;

    if (inactiveReady && inactiveEntry) {
      const display = getCatalogDisplayScale(scene, inactiveEntry);
      const origin = catalogPivotOrigin(inactiveEntry);
      this.inactiveImage = scene.add
        .image(0, 0, inactiveEntry.key)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y)
        .setDepth(0.1);
      visual.add(this.inactiveImage);
    }

    if (activeReady && activeEntry) {
      const display = getCatalogDisplayScale(scene, activeEntry);
      const origin = catalogPivotOrigin(activeEntry);
      this.activeImage = scene.add
        .image(0, 0, activeEntry.key)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y)
        .setDepth(0.1)
        .setVisible(false);
      visual.add(this.activeImage);
    }

    if (!inactiveReady || !activeReady) {
      const fallback = scene.add.graphics();
      visual.add(fallback);
      this.fallback = fallback;
    }

    this.visual = visual;
    this.applyVisualState();
  }

  get interactionId(): string {
    return this.id;
  }

  get interactionPoint(): Vec2 {
    return { x: this.x, y: this.y };
  }

  get interactionPrompt(): string {
    return this.activated
      ? silentTriggerPrompt(this.kind, true)
      : this.kind === 'override'
        ? SILENT_TRIGGER_PROMPTS.override.inactive
        : silentTriggerPrompt(this.kind, false);
  }

  get interactionEnabled(): boolean {
    return !this.destroyed && !this.activated;
  }

  get hint(): string {
    return silentTriggerHint(this.kind);
  }

  getInactiveSpriteKey(): string {
    return this.inactiveKey;
  }

  getActiveSpriteKey(): string {
    return this.activeKey;
  }

  isActivated(): boolean {
    return this.activated;
  }

  isUsingFallback(): boolean {
    return this.fallback !== null || this.inactiveImage === null;
  }

  /** `true` quando o sprite do estado ativo está visível (troca de estado). */
  isActiveVisualVisible(): boolean {
    return this.activeImage?.visible === true;
  }

  /** Ponto de luz/sinal sutil do gatilho para o `LightingSystem`. */
  getLightPoint(): LightingPoint {
    const lockedColor =
      this.kind === 'hacker' ? 0x22d3ee : 0xffb347;
    return {
      id: `silent-trigger-${this.id}`,
      x: this.x,
      y: this.y - 14,
      color: this.activated ? 0x22d3ee : lockedColor,
      alpha: this.activated ? 0.16 : 0.68,
    };
  }

  interact(): void {
    if (this.destroyed || this.activated) {
      return;
    }
    if (this.onActivate(this)) {
      this.activated = true;
      this.applyVisualState();
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.visual?.destroy(true);
    this.visual = null;
    this.shadow = null;
    this.inactiveImage = null;
    this.activeImage = null;
    this.fallback = null;
  }

  private applyVisualState(): void {
    if (this.inactiveImage) {
      this.inactiveImage.setVisible(!this.activated && this.inactiveReady);
    }
    if (this.activeImage) {
      this.activeImage.setVisible(this.activated && this.activeReady);
    }
    if (this.fallback) {
      const showFallback = this.activated
        ? !this.activeReady
        : !this.inactiveReady;
      this.fallback.setVisible(showFallback);
      if (showFallback) {
        this.drawFallback(this.fallback, this.activated);
      }
    }
  }

  /** Fallback geométrico proporcional (sem PNG do catálogo). */
  private drawFallback(
    graphics: Phaser.GameObjects.Graphics,
    active: boolean,
  ): void {
    const accent =
      this.kind === 'hacker'
        ? active
          ? 0x22d3ee
          : 0x38bdf8
        : active
          ? 0x22d3ee
          : 0xffb347;
    const body = active ? 0x24322f : 0x1b2422;

    graphics.clear();
    if (this.kind === 'lever') {
      // 28×36 lógicos: caixa + alavanca inclinada.
      graphics.fillStyle(body, 1);
      graphics.fillRect(-10, -24, 20, 24);
      graphics.lineStyle(1, accent, 0.85);
      graphics.strokeRect(-10, -24, 20, 24);
      graphics.lineStyle(3, accent, active ? 1 : 0.7);
      graphics.beginPath();
      graphics.moveTo(0, -22);
      graphics.lineTo(active ? 8 : -8, -34);
      graphics.strokePath();
      graphics.fillStyle(accent, 1);
      graphics.fillCircle(active ? 8 : -8, -34, 3);
    } else if (this.kind === 'hacker') {
      // 36×42 lógicos: terminal com tela e teclado.
      graphics.fillStyle(body, 1);
      graphics.fillRect(-14, -32, 28, 32);
      graphics.fillStyle(0x0b1110, 1);
      graphics.fillRect(-10, -29, 20, 13);
      graphics.lineStyle(1, accent, 0.9);
      graphics.strokeRect(-10, -29, 20, 13);
      graphics.fillStyle(accent, active ? 0.85 : 0.4);
      graphics.fillRect(-8, -27, 16, 9);
      graphics.fillStyle(0x2f3b37, 1);
      graphics.fillRect(-15, -4, 30, 4);
      graphics.fillStyle(accent, active ? 1 : 0.55);
      graphics.fillCircle(0, -35, 2);
    } else {
      // 28×38 lógicos: painel com trava/abertura.
      graphics.fillStyle(body, 1);
      graphics.fillRect(-11, -30, 22, 30);
      graphics.fillStyle(0x0b1110, 1);
      graphics.fillRect(-8, -27, 16, 14);
      graphics.lineStyle(1, accent, 0.9);
      graphics.strokeRect(-8, -27, 16, 14);
      if (active) {
        graphics.fillStyle(accent, 0.85);
        graphics.fillRect(-6, -25, 12, 10);
        graphics.lineStyle(2, 0x8ef2ff, 0.95);
        graphics.beginPath();
        graphics.moveTo(-4, -20);
        graphics.lineTo(-1, -17);
        graphics.lineTo(5, -24);
        graphics.strokePath();
      } else {
        graphics.lineStyle(2, accent, 0.85);
        graphics.strokeRect(-4, -20, 8, 7);
        graphics.fillStyle(accent, 0.7);
        graphics.fillRect(-1, -18, 2, 3);
      }
    }
  }
}
