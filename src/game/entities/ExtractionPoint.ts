/**
 * Ponto de extração: terminal de sinalizador (sprites do catálogo
 * `prop_extraction_terminal_idle` / `prop_extraction_terminal_active`, com
 * fallback geométrico proporcional) + beacon de luz e alvo interativo.
 *
 * A entidade é passiva. Ela existe para (a) dar visual ao ponto do layout e
 * (b) ser registrada no `InteractionSystem`, exibindo o prompt da variante
 * (`silent` = segurar E; `alarm` = ativar o sinalizador). Quem mede o raio,
 * acumula o canal/alarme e decide a conclusão é o `ExtractionSystem`; a tecla
 * `E` não é lida aqui.
 *
 * Sem corpo físico (como `LootPickup`). A base fica em `options.y` (piso); o
 * pivot do terminal é base-centro, então o sprite cresce 56 px acima da âncora
 * e a distância de interação não muda (continua na base).
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import type {
  ExtractionPhase,
  ExtractionVariant,
} from '../../shared/extractionAlarm';
import type { Vec2 } from '../../shared/state';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import type { Interactable } from '../systems/InteractionSystem';

/** Chave do beacon do catálogo (PNG HD 3×, 24×48 lógicos). */
export const EXTRACTION_BEACON_SPRITE_KEY = 'fx_extraction_beacon';

/** Terminal de extração: repouso e alarme ativo (36×56 lógicos). */
export const EXTRACTION_TERMINAL_IDLE_KEY = 'prop_extraction_terminal_idle';
export const EXTRACTION_TERMINAL_ACTIVE_KEY = 'prop_extraction_terminal_active';

/** Altura visual do pilar acima da base, em px. */
export const EXTRACTION_BEACON_HEIGHT = 96;

/** Ciano de extração (GDD §5), realce interno e âmbar do alarme. */
export const EXTRACTION_BEACON_COLOR = 0x22d3ee;
export const EXTRACTION_BEACON_CORE_COLOR = 0x8ef2ff;
export const EXTRACTION_ALARM_COLOR = 0xffb347;

/** Profundidade: acima dos tiles (1) e containers (2), abaixo do player (10). */
export const EXTRACTION_POINT_DEPTH = 3;

/** Prompt do ponto silencioso (mantido para compatibilidade de imports). */
export const EXTRACTION_POINT_PROMPT = 'EXTRAIR [SEGURE E]';

/** Prompt do sinalizador antes de ser ativado. */
export const EXTRACTION_ALARM_PROMPT = 'ATIVAR SINALIZADOR [E]';

/** Prompts táticos por fase da extração. */
export const EXTRACTION_PHASE_PROMPTS: Readonly<Record<ExtractionPhase, string>> = {
  idle: EXTRACTION_ALARM_PROMPT,
  alarm: 'DEFENDER EXTRAÇÃO',
  ready: 'EMBARCAR — ENTRE NA ZONA',
  boarding: 'EMBARQUE EM CURSO',
};

export interface ExtractionPointOptions {
  readonly id: string;
  /** Sala de origem no `SectorLayout`; só para debug/inspeção. */
  readonly roomId?: string;
  /** Base do terminal, apoiada no piso (px de mundo). */
  readonly x: number;
  readonly y: number;
  readonly depth?: number;
  /** Catálogo para resolver sprites do terminal/beacon (sem ele, fallback). */
  readonly catalog?: AssetCatalog;
  /** Variante determinística do ponto; default `alarm` (alto risco). */
  readonly variant?: ExtractionVariant;
  /**
   * Hook opcional do `interact()` (borda do `E`). O `ExtractionSystem` usa
   * para ativar o sinalizador; o canal silencioso continua via hold.
   */
  readonly onInteract?: (point: ExtractionPoint) => void;
}

export class ExtractionPoint implements Interactable {
  /**
   * `Interactable` só conhece 'container' | 'pickup' | 'vaultDoor'. 'pickup'
   * faz o `InteractionSystem.interact()` chamar `interact()` direto.
   */
  readonly interactionKind = 'pickup' as const;

  readonly id: string;
  readonly roomId: string | null;
  readonly variant: ExtractionVariant;
  readonly x: number;
  readonly y: number;

  private readonly onInteract: ((point: ExtractionPoint) => void) | null;
  private visual: Phaser.GameObjects.Container | null = null;
  private beam: Phaser.GameObjects.Graphics | null = null;
  private idlePulse: Phaser.GameObjects.Graphics | null = null;
  private alarmPulse: Phaser.GameObjects.Graphics | null = null;
  private terminalFallback: Phaser.GameObjects.Graphics | null = null;
  private terminalIdle: Phaser.GameObjects.Image | null = null;
  private terminalActive: Phaser.GameObjects.Image | null = null;
  private idleTween: Phaser.Tweens.Tween | null = null;
  private alarmTween: Phaser.Tweens.Tween | null = null;

  private phase: ExtractionPhase = 'idle';
  private prompt: string;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: ExtractionPointOptions) {
    this.id = options.id;
    this.roomId = options.roomId ?? null;
    this.x = options.x;
    this.y = options.y;
    this.variant = options.variant ?? 'alarm';
    this.onInteract = options.onInteract ?? null;
    this.prompt =
      this.variant === 'silent'
        ? EXTRACTION_POINT_PROMPT
        : EXTRACTION_ALARM_PROMPT;

    const catalog = options.catalog;
    const idleEntry = catalog?.assets[EXTRACTION_TERMINAL_IDLE_KEY];
    const activeEntry = catalog?.assets[EXTRACTION_TERMINAL_ACTIVE_KEY];
    const idleReady = Boolean(
      idleEntry &&
        idleEntry.available !== false &&
        scene.textures.exists(EXTRACTION_TERMINAL_IDLE_KEY),
    );
    const activeReady = Boolean(
      activeEntry &&
        activeEntry.available !== false &&
        scene.textures.exists(EXTRACTION_TERMINAL_ACTIVE_KEY),
    );
    const beaconEntry = catalog?.assets[EXTRACTION_BEACON_SPRITE_KEY];
    const beaconReady = Boolean(
      beaconEntry &&
        beaconEntry.available !== false &&
        scene.textures.exists(EXTRACTION_BEACON_SPRITE_KEY),
    );

    const visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? EXTRACTION_POINT_DEPTH);

    // Pilar: três camadas de alpha + núcleo claro, sem blend mode especial.
    // Continua visível atrás do terminal para o ponto ler na escuridão.
    const beam = scene.add.graphics();
    beam.fillStyle(EXTRACTION_BEACON_COLOR, 0.06);
    beam.fillRect(-14, -EXTRACTION_BEACON_HEIGHT, 28, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_COLOR, 0.13);
    beam.fillRect(-7, -EXTRACTION_BEACON_HEIGHT, 14, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_CORE_COLOR, 0.75);
    beam.fillRect(-2, -EXTRACTION_BEACON_HEIGHT, 4, EXTRACTION_BEACON_HEIGHT);
    beam.lineStyle(1, EXTRACTION_BEACON_CORE_COLOR, 0.32);
    beam.strokeRect(-7, -EXTRACTION_BEACON_HEIGHT, 14, EXTRACTION_BEACON_HEIGHT);
    beam.fillStyle(EXTRACTION_BEACON_CORE_COLOR, 1);
    beam.fillCircle(0, -EXTRACTION_BEACON_HEIGHT, 3);
    // O beacon antigo é o fallback do pilar; o terminal é a leitura primária.
    beam.setVisible(!beaconReady);
    visual.add(beam);
    this.beam = beam;

    if (beaconReady && beaconEntry) {
      const display = getCatalogDisplayScale(scene, beaconEntry);
      const origin = catalogPivotOrigin(beaconEntry);
      visual.add(
        scene.add
          .image(-27, 0, beaconEntry.key)
          .setOrigin(origin.x, origin.y)
          .setScale(display.x, display.y)
          .setAlpha(terminalFallbackAlpha(idleReady)),
      );
    }

    // Terminal base-centro: pivot do catálogo (18,56) ⇒ origem (0.5, 1).
    if (idleReady && idleEntry) {
      const display = getCatalogDisplayScale(scene, idleEntry);
      const origin = catalogPivotOrigin(idleEntry);
      this.terminalIdle = scene.add
        .image(0, 0, idleEntry.key)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y)
        .setDepth(0.1);
      visual.add(this.terminalIdle);
    }

    if (activeReady && activeEntry) {
      const display = getCatalogDisplayScale(scene, activeEntry);
      const origin = catalogPivotOrigin(activeEntry);
      this.terminalActive = scene.add
        .image(0, 0, activeEntry.key)
        .setOrigin(origin.x, origin.y)
        .setScale(display.x, display.y)
        .setDepth(0.1)
        .setVisible(false);
      visual.add(this.terminalActive);
    }

    if (!idleReady) {
      // Fallback geométrico proporcional (caixa/pilar de terminal).
      const fallback = scene.add.graphics();
      this.drawTerminalFallback(fallback, false);
      visual.add(fallback);
      this.terminalFallback = fallback;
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

    // Anel pulsante silencioso (ciano) e anel de alarme (âmbar).
    const pulse = scene.add.graphics();
    pulse.lineStyle(2, EXTRACTION_BEACON_COLOR, 0.8);
    pulse.strokeEllipse(0, 0, 54, 16);
    visual.add(pulse);
    this.idlePulse = pulse;

    this.idleTween = scene.tweens.add({
      targets: pulse,
      alpha: { from: 0.85, to: 0.2 },
      scaleX: { from: 1, to: 1.35 },
      scaleY: { from: 1, to: 1.35 },
      duration: 1200,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });

    const alarmPulse = scene.add.graphics();
    alarmPulse.lineStyle(2, EXTRACTION_ALARM_COLOR, 0.95);
    alarmPulse.strokeEllipse(0, 0, 62, 18);
    alarmPulse.setVisible(false);
    visual.add(alarmPulse);
    this.alarmPulse = alarmPulse;

    this.alarmTween = scene.tweens.add({
      targets: alarmPulse,
      alpha: { from: 1, to: 0.18 },
      scaleX: { from: 1, to: 1.5 },
      scaleY: { from: 1, to: 1.5 },
      duration: 620,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });

    this.visual = visual;
  }

  /** Base do terminal — a âncora usada por `extractionMath`. */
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
    return this.prompt;
  }

  get interactionEnabled(): boolean {
    return !this.destroyed;
  }

  /** Fase visual atual (idle/alarm/ready/boarding), para debug e testes. */
  getVisualPhase(): ExtractionPhase {
    return this.phase;
  }

  /** `true` quando o sprite ativo do terminal está visível. */
  isTerminalActive(): boolean {
    return this.terminalActive?.visible === true;
  }

  /** `true` quando o terminal está usando o fallback geométrico. */
  isUsingFallback(): boolean {
    return this.terminalFallback !== null || this.terminalIdle === null;
  }

  /**
   * Atualiza o visual/prompt conforme a fase da extração. Idempotente: a
   * mesma fase não redesenha nada (chamado todo frame pelo sistema).
   */
  setPhase(phase: ExtractionPhase): void {
    if (this.destroyed || this.phase === phase) {
      return;
    }

    this.phase = phase;
    const alarmVisual =
      this.variant === 'alarm' && phase !== 'idle';

    if (this.terminalActive) {
      this.terminalActive.setVisible(alarmVisual);
      this.terminalIdle?.setVisible(!alarmVisual);
    } else if (this.terminalIdle) {
      // Sem PNG ativo: mantém o idle legível, com o anel âmbar por cima.
      this.terminalIdle.setVisible(true);
    }
    if (this.terminalFallback) {
      this.drawTerminalFallback(this.terminalFallback, alarmVisual);
    }

    this.idlePulse?.setVisible(!alarmVisual);
    this.alarmPulse?.setVisible(alarmVisual);

    if (this.beam) {
      this.beam.setAlpha(alarmVisual ? 1 : 0.82);
    }

    this.prompt = this.promptForPhase(phase);
  }

  /**
   * Borda do `E` no `InteractionSystem`. Para a variante `alarm`, o sistema
   * usa o hook para iniciar a contagem; no modo silencioso o progresso exige
   * a tecla mantida e é medido no `update` do sistema.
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
    this.idleTween?.remove();
    this.idleTween = null;
    this.alarmTween?.remove();
    this.alarmTween = null;
    this.visual?.destroy(true);
    this.visual = null;
    this.beam = null;
    this.idlePulse = null;
    this.alarmPulse = null;
    this.terminalFallback = null;
    this.terminalIdle = null;
    this.terminalActive = null;
  }

  private promptForPhase(phase: ExtractionPhase): string {
    if (this.variant === 'silent') {
      return phase === 'boarding'
        ? 'EXTRAINDO — MANTENHA A POSIÇÃO'
        : EXTRACTION_POINT_PROMPT;
    }

    return EXTRACTION_PHASE_PROMPTS[phase];
  }

  /** Caixa/pilar proporcional do terminal (18×56 lógicos) sem PNG. */
  private drawTerminalFallback(
    graphics: Phaser.GameObjects.Graphics,
    active: boolean,
  ): void {
    const screenColor = active ? EXTRACTION_ALARM_COLOR : EXTRACTION_BEACON_COLOR;
    const screenCore = active ? 0xffe2b0 : EXTRACTION_BEACON_CORE_COLOR;

    graphics.clear();
    // Corpo e pés.
    graphics.fillStyle(0x1b2422, 1);
    graphics.fillRect(-15, -44, 30, 44);
    graphics.fillStyle(0x2f3b37, 1);
    graphics.fillRect(-17, -6, 34, 6);
    graphics.fillRect(-11, -2, 22, 2);
    // Tela e moldura.
    graphics.fillStyle(0x0d1412, 1);
    graphics.fillRect(-11, -38, 22, 18);
    graphics.lineStyle(1, screenColor, 0.85);
    graphics.strokeRect(-11, -38, 22, 18);
    graphics.fillStyle(screenColor, active ? 0.9 : 0.45);
    graphics.fillRect(-8, -35, 16, 12);
    // Núcleo/antena do sinalizador.
    graphics.fillStyle(screenCore, active ? 1 : 0.75);
    graphics.fillCircle(0, -49, active ? 4 : 3);
    graphics.lineStyle(2, screenColor, active ? 0.95 : 0.6);
    graphics.beginPath();
    graphics.moveTo(0, -49);
    graphics.lineTo(0, -56);
    graphics.strokePath();
  }
}

/** Beacon antigo fica mais discreto quando o terminal HD está presente. */
function terminalFallbackAlpha(terminalReady: boolean): number {
  return terminalReady ? 0.55 : 0.9;
}
