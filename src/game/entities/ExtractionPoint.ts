/**
 * Ponto de extração: beacon ciano (sprite `fx_extraction_beacon` com fallback
 * procedural) e alvo interativo.
 *
 * A entidade é passiva. Ela existe para (a) dar visual ao ponto do layout e
 * (b) ser registrada no `InteractionSystem`, exibindo "EXTRAIR [SEGURE E]"
 * quando o jogador chega perto. Quem mede o raio de 64 px, acumula o canal e
 * decide a conclusão é o `ExtractionSystem`; a tecla `E` não é lida aqui.
 *
 * Sem corpo físico (como `LootPickup`) e sem luz real (FoW não existe): o
 * brilho é só alpha de `Graphics` na família de ciano 0x22d3ee. A base fica em
 * `options.y` (piso); com sprite o beacon tem 48 px lógicos, e o pilar
 * procedural de 96 px segue como fallback — a âncora de distância não muda.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import type { Vec2 } from '../../shared/state';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import type { Interactable } from '../systems/InteractionSystem';

/** Chave do beacon do catálogo (PNG HD 3×, 24×48 lógicos). */
export const EXTRACTION_BEACON_SPRITE_KEY = 'fx_extraction_beacon';

/** Altura visual do pilar acima da base, em px. */
export const EXTRACTION_BEACON_HEIGHT = 96;

/** Ciano de extração (GDD §5) e realce interno do núcleo. */
export const EXTRACTION_BEACON_COLOR = 0x22d3ee;
export const EXTRACTION_BEACON_CORE_COLOR = 0x8ef2ff;

/** Profundidade: acima dos tiles (1) e containers (2), abaixo do player (10). */
export const EXTRACTION_POINT_DEPTH = 3;

/**
 * Prompt do ponto. `InteractionSystem` mede até 72 px dos pés e só troca o
 * alvo ao apertar `E`; o canal exige segurar a tecla dentro de 64 px do centro.
 */
export const EXTRACTION_POINT_PROMPT = 'EXTRAIR [SEGURE E]';

export interface ExtractionPointOptions {
  readonly id: string;
  /** Sala de origem no `SectorLayout`; só para debug/inspeção. */
  readonly roomId?: string;
  /** Base do beacon, apoiada no piso (px de mundo). */
  readonly x: number;
  readonly y: number;
  readonly depth?: number;
  /** Catálogo para resolver o sprite `fx_extraction_beacon` (sem ele, fallback). */
  readonly catalog?: AssetCatalog;
  /**
   * Hook opcional do `interact()` (borda do `E`). O `ExtractionSystem` não
   * depende dele: o canal usa `isHoldingInteract` injetado pela cena.
   */
  readonly onInteract?: (point: ExtractionPoint) => void;
}

export class ExtractionPoint implements Interactable {
  /**
   * `Interactable` só conhece 'container' | 'pickup'. 'pickup' é o valor que
   * faz o `InteractionSystem.interact()` chamar `interact()` direto, sem
   * rotear abertura de painel de container.
   */
  readonly interactionKind = 'pickup' as const;

  readonly id: string;
  readonly roomId: string | null;
  readonly x: number;
  readonly y: number;

  private readonly onInteract: ((point: ExtractionPoint) => void) | null;
  private visual: Phaser.GameObjects.Container | null = null;
  private pulseTween: Phaser.Tweens.Tween | null = null;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: ExtractionPointOptions) {
    this.id = options.id;
    this.roomId = options.roomId ?? null;
    this.x = options.x;
    this.y = options.y;
    this.onInteract = options.onInteract ?? null;

    // Sprite do catálogo (HD 3×) com fallback para o pilar procedural abaixo.
    // A âncora de interação continua sendo a base em `options.y`.
    const beaconEntry = options.catalog?.assets[EXTRACTION_BEACON_SPRITE_KEY];
    const beaconReady = Boolean(
      beaconEntry && scene.textures.exists(EXTRACTION_BEACON_SPRITE_KEY),
    );

    const visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? EXTRACTION_POINT_DEPTH);

    // Pilar: três camadas de alpha + núcleo claro, sem blend mode especial.
    const beam = scene.add.graphics();
    beam.fillStyle(EXTRACTION_BEACON_COLOR, 0.07);
    beam.fillRect(-14, -EXTRACTION_BEACON_HEIGHT, 28, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_COLOR, 0.16);
    beam.fillRect(-7, -EXTRACTION_BEACON_HEIGHT, 14, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_CORE_COLOR, 0.9);
    beam.fillRect(-2, -EXTRACTION_BEACON_HEIGHT, 4, EXTRACTION_BEACON_HEIGHT);
    beam.lineStyle(1, EXTRACTION_BEACON_CORE_COLOR, 0.45);
    beam.strokeRect(-7, -EXTRACTION_BEACON_HEIGHT, 14, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_CORE_COLOR, 1);
    beam.fillCircle(0, -EXTRACTION_BEACON_HEIGHT, 3);
    beam.setVisible(!beaconReady);
    visual.add(beam);

    if (beaconReady && beaconEntry) {
      const display = getCatalogDisplayScale(scene, beaconEntry);
      const origin = catalogPivotOrigin(beaconEntry);
      visual.add(
        scene.add
          .image(0, 0, beaconEntry.key)
          .setOrigin(origin.x, origin.y)
          .setScale(display.x, display.y),
      );
    }

    // Base no piso: disco escuro + anéis ciano.
    const base = scene.add.graphics();
    base.fillStyle(0x0b100e, 0.55);
    base.fillEllipse(0, 2, 58, 16);
    base.fillStyle(EXTRACTION_BEACON_COLOR, 0.14);
    base.fillEllipse(0, 0, 40, 10);
    base.lineStyle(2, EXTRACTION_BEACON_COLOR, 0.85);
    base.strokeEllipse(0, 0, 44, 12);
    base.lineStyle(1, EXTRACTION_BEACON_CORE_COLOR, 0.55);
    base.strokeEllipse(0, 0, 26, 7);
    visual.add(base);

    // Anel pulsante (alpha/escala) por cima da base.
    const pulse = scene.add.graphics();
    pulse.lineStyle(2, EXTRACTION_BEACON_COLOR, 0.8);
    pulse.strokeEllipse(0, 0, 54, 16);
    visual.add(pulse);

    this.pulseTween = scene.tweens.add({
      targets: pulse,
      alpha: { from: 0.85, to: 0.2 },
      scaleX: { from: 1, to: 1.35 },
      scaleY: { from: 1, to: 1.35 },
      duration: 1200,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });

    this.visual = visual;
  }

  /** Base do beacon — a âncora usada por `extractionMath`. */
  get point(): Vec2 {
    return { x: this.x, y: this.y };
  }

  get interactionId(): string {
    return this.id;
  }

  get interactionPoint(): Vec2 {
    return this.point;
  }

  get interactionPrompt(): string {
    return EXTRACTION_POINT_PROMPT;
  }

  get interactionEnabled(): boolean {
    return !this.destroyed;
  }

  /**
   * Borda do `E` no `InteractionSystem`. Não inicia o canal por si só — o
   * progresso exige a tecla mantida e é medido no `update` do sistema.
   */
  interact(): void {
    if (this.destroyed) {
      return;
    }

    this.onInteract?.(this);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.pulseTween?.remove();
    this.pulseTween = null;
    this.visual?.destroy(true);
    this.visual = null;
  }
}
