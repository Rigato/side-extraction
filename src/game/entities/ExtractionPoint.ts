/**
 * Ponto de extração: terminal de sinalizador ou terminal silencioso (sprites
 * do catálogo `prop_extraction_terminal_*` / `prop_extraction_silent_*`, com
 * fallback geométrico proporcional) + beacon de luz e alvo interativo.
 *
 * WP4.11 — identificação cristalina:
 * - `alarm` (EXTRAÇÃO RUIDOSA): `prop_extraction_terminal_idle/active`;
 * - `silent` (EXTRAÇÃO SILENCIOSA): `prop_extraction_silent_locked` (trancada)
 *   ↔ `prop_extraction_silent_ready` (liberada). Toda raid começa trancada; o
 *   `ExtractionSystem` destrava quando o gatilho secreto da raid é ativado.
 *
 * A entidade é passiva. Quem mede raio, acumula canal/alarme, controla trava e
 * decide a conclusão é o `ExtractionSystem`; a tecla `E` não é lida aqui.
 */
import type Phaser from 'phaser';
import type { AssetCatalog, AssetEntry } from '../../shared/assets';
import type {
  ExtractionPhase,
  ExtractionVariant,
} from '../../shared/extractionAlarm';
import {
  EXTRACTION_ALARM_LABEL,
  EXTRACTION_SILENT_LOCKED_LABEL,
  EXTRACTION_SILENT_READY_LABEL,
} from '../../shared/silentExtractionMath';
import type { Vec2 } from '../../shared/state';
import { createFallbackTexture } from '../assets/fallbackFactory';
import { catalogPivotOrigin, getCatalogDisplayScale } from '../assets/catalogDisplay';
import type { Interactable } from '../systems/InteractionSystem';

/** Chave do beacon do catálogo (PNG HD 3×, 24×48 lógicos). */
export const EXTRACTION_BEACON_SPRITE_KEY = 'fx_extraction_beacon';

/** Terminal de extração ruidosa: repouso e alarme ativo (36×56 lógicos). */
export const EXTRACTION_TERMINAL_IDLE_KEY = 'prop_extraction_terminal_idle';
export const EXTRACTION_TERMINAL_ACTIVE_KEY = 'prop_extraction_terminal_active';

/** Terminal de extração silenciosa: trancado e liberado (36×56 lógicos). */
export const EXTRACTION_SILENT_LOCKED_KEY = 'prop_extraction_silent_locked';
export const EXTRACTION_SILENT_READY_KEY = 'prop_extraction_silent_ready';

/** Altura visual do pilar acima da base, em px. */
export const EXTRACTION_BEACON_HEIGHT = 96;

/** Ciano de extração (GDD §5), realce interno, âmbar do alarme e cinza da trava. */
export const EXTRACTION_BEACON_COLOR = 0x22d3ee;
export const EXTRACTION_BEACON_CORE_COLOR = 0x8ef2ff;
export const EXTRACTION_ALARM_COLOR = 0xffb347;
export const EXTRACTION_SILENT_LOCKED_COLOR = 0x94a3b8;

/** Profundidade: acima dos tiles (1) e containers (2), abaixo do player (10). */
export const EXTRACTION_POINT_DEPTH = 3;

/** Prompt antigo do ponto silencioso (mantido para compatibilidade de imports). */
export const EXTRACTION_POINT_PROMPT = 'EXTRAIR [SEGURE E]';

/** Prompt do sinalizador antes de ser ativado. */
export const EXTRACTION_ALARM_PROMPT = 'ATIVAR SINALIZADOR [E]';

/** Prompt do terminal silencioso trancado (interagir exibe a dica da raid). */
export const EXTRACTION_SILENT_LOCKED_PROMPT = `${EXTRACTION_SILENT_LOCKED_LABEL} — INTERAGIR [E]`;

/** Prompt do terminal silencioso liberado (segurar E por 3 s). */
export const EXTRACTION_SILENT_READY_PROMPT = `${EXTRACTION_SILENT_READY_LABEL} — SEGURE E`;

/** Prompts táticos por fase da extração (alarme). */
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
   * WP4.11: trava inicial da extração silenciosa. Default = `true` para
   * `silent` (toda raid começa trancada) e ignorado em `alarm`.
   */
  readonly locked?: boolean;
  /** WP4.11: dica atmosférica da condição sorteada na raid (silent). */
  readonly hint?: string | null;
  /**
   * Hook opcional do `interact()` (borda do `E`). O `ExtractionSystem` usa
   * para ativar o sinalizador ou mostrar a dica da trava; o canal silencioso
   * continua via hold.
   */
  readonly onInteract?: (point: ExtractionPoint) => void;
}

/** Gera a textura-fallback do catálogo quando a cena suporta `make.graphics`. */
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
  private baseRing: Phaser.GameObjects.Graphics | null = null;
  private idlePulse: Phaser.GameObjects.Graphics | null = null;
  private alarmPulse: Phaser.GameObjects.Graphics | null = null;
  private terminalFallback: Phaser.GameObjects.Graphics | null = null;
  private terminalIdle: Phaser.GameObjects.Image | null = null;
  private terminalActive: Phaser.GameObjects.Image | null = null;
  private idleTween: Phaser.Tweens.Tween | null = null;
  private alarmTween: Phaser.Tweens.Tween | null = null;

  private readonly idleVisualReady: boolean;
  private readonly activeVisualReady: boolean;
  private phase: ExtractionPhase = 'idle';
  private locked: boolean;
  private hint: string | null;
  private prompt: string;
  private destroyed = false;

  constructor(scene: Phaser.Scene, options: ExtractionPointOptions) {
    this.id = options.id;
    this.roomId = options.roomId ?? null;
    this.x = options.x;
    this.y = options.y;
    this.variant = options.variant ?? 'alarm';
    this.locked = this.variant === 'silent' ? options.locked ?? true : false;
    this.hint = options.hint ?? null;
    this.onInteract = options.onInteract ?? null;
    this.prompt = this.promptForState();

    const catalog = options.catalog;
    const idleKey =
      this.variant === 'silent'
        ? EXTRACTION_SILENT_LOCKED_KEY
        : EXTRACTION_TERMINAL_IDLE_KEY;
    const activeKey =
      this.variant === 'silent'
        ? EXTRACTION_SILENT_READY_KEY
        : EXTRACTION_TERMINAL_ACTIVE_KEY;
    const idleEntry = catalog?.assets[idleKey];
    const activeEntry = catalog?.assets[activeKey];
    const idleReady = ensureCatalogTexture(scene, idleKey, idleEntry);
    const activeReady = ensureCatalogTexture(scene, activeKey, activeEntry);
    this.idleVisualReady = idleReady;
    this.activeVisualReady = activeReady;
    const beaconEntry = catalog?.assets[EXTRACTION_BEACON_SPRITE_KEY];
    const beaconReady = ensureCatalogTexture(
      scene,
      EXTRACTION_BEACON_SPRITE_KEY,
      beaconEntry,
    );

    const visual = scene.add
      .container(options.x, options.y)
      .setDepth(options.depth ?? EXTRACTION_POINT_DEPTH);

    // Pilar: três camadas de alpha + núcleo claro, sem blend mode especial.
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
          .setAlpha(terminalFallbackAlpha(idleReady || activeReady)),
      );
    }

    // Terminais base-centro: pivot do catálogo (18,56) ⇒ origem (0.5, 1).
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

    if (!idleReady || !activeReady) {
      // Fallback geométrico proporcional (caixa/pilar de terminal).
      const fallback = scene.add.graphics();
      visual.add(fallback);
      this.terminalFallback = fallback;
    }

    // Base no piso: disco escuro + anéis ciano/cinza conforme variante/trava.
    const base = scene.add.graphics();
    visual.add(base);
    this.baseRing = base;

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
    this.applyVisualState();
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

  /** `true` quando o sprite ativo (alarme ativo ou silencioso liberado) está visível. */
  isTerminalActive(): boolean {
    return this.terminalActive?.visible === true;
  }

  /** `true` quando o terminal está usando o fallback geométrico. */
  isUsingFallback(): boolean {
    return this.terminalFallback !== null || this.terminalIdle === null;
  }

  /** Chave do sprite inativo/trancado (catálogo P4/terminal legado). */
  getInactiveSpriteKey(): string {
    return this.variant === 'silent'
      ? EXTRACTION_SILENT_LOCKED_KEY
      : EXTRACTION_TERMINAL_IDLE_KEY;
  }

  /** Chave do sprite ativo/liberado (catálogo P4/terminal legado). */
  getActiveSpriteKey(): string {
    return this.variant === 'silent'
      ? EXTRACTION_SILENT_READY_KEY
      : EXTRACTION_TERMINAL_ACTIVE_KEY;
  }

  /** WP4.11: extração silenciosa ainda trancada? (`alarm` sempre `false`). */
  isLocked(): boolean {
    return this.variant === 'silent' && this.locked;
  }

  /** WP4.11: dica da condição sorteada (silent) ou `null`. */
  getHint(): string | null {
    return this.hint;
  }

  /** WP4.11: rótulo explícito para HUD/prompt/debug. */
  getLabel(): string {
    if (this.variant === 'alarm') {
      return EXTRACTION_ALARM_LABEL;
    }
    return this.locked
      ? EXTRACTION_SILENT_LOCKED_LABEL
      : EXTRACTION_SILENT_READY_LABEL;
  }

  /** WP4.11: atualiza a trava da extração silenciosa (idempotente). */
  setLocked(locked: boolean): void {
    if (this.variant !== 'silent' || this.locked === locked) {
      return;
    }
    this.locked = locked;
    this.applyVisualState();
  }

  /** WP4.11: atualiza a dica atmosférica exibida ao interagir trancada. */
  setHint(hint: string | null): void {
    this.hint = hint;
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
    this.applyVisualState();
  }

  /**
   * Borda do `E` no `InteractionSystem`. Para `alarm`, inicia a contagem; para
   * `silent` trancada, o sistema mostra a dica; liberada, o progresso exige a
   * tecla mantida e é medido no `update` do sistema.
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
    this.baseRing = null;
    this.idlePulse = null;
    this.alarmPulse = null;
    this.terminalFallback = null;
    this.terminalIdle = null;
    this.terminalActive = null;
  }

  private applyVisualState(): void {
    const activeVisual =
      this.variant === 'silent' ? !this.locked : this.phase !== 'idle';
    const alarmVisual = this.variant === 'alarm' && activeVisual;

    if (this.terminalIdle) {
      this.terminalIdle.setVisible(!activeVisual);
    }
    if (this.terminalActive) {
      this.terminalActive.setVisible(activeVisual);
    }
    if (this.terminalFallback) {
      const missingCurrent =
        activeVisual ? !this.activeVisualReady : !this.idleVisualReady;
      this.terminalFallback.setVisible(missingCurrent);
      if (missingCurrent) {
        if (this.variant === 'silent') {
          this.drawSilentTerminalFallback(this.terminalFallback, activeVisual);
        } else {
          this.drawTerminalFallback(this.terminalFallback, alarmVisual);
        }
      }
    }

    this.drawBaseRing(activeVisual);
    if (this.idlePulse) {
      if (this.variant === 'silent') {
        this.idlePulse.setVisible(true);
      } else {
        this.idlePulse.setVisible(!alarmVisual);
      }
    }
    this.alarmPulse?.setVisible(alarmVisual);

    if (this.beam) {
      if (this.variant === 'silent') {
        this.beam.setAlpha(this.locked ? 0.35 : 0.82);
      } else {
        this.beam.setAlpha(alarmVisual ? 1 : 0.82);
      }
    }

    this.prompt = this.promptForState();
  }

  private drawBaseRing(activeVisual: boolean): void {
    const base = this.baseRing;
    if (!base) {
      return;
    }
    const ringColor =
      this.variant === 'silent'
        ? this.locked
          ? EXTRACTION_SILENT_LOCKED_COLOR
          : EXTRACTION_BEACON_COLOR
        : EXTRACTION_BEACON_COLOR;
    base.clear();
    base.fillStyle(0x0b100e, 0.55);
    base.fillEllipse(0, 2, 58, 16);
    base.fillStyle(ringColor, 0.14);
    base.fillEllipse(0, 0, 40, 10);
    base.lineStyle(2, ringColor, activeVisual ? 0.9 : 0.75);
    base.strokeEllipse(0, 0, 44, 12);
    base.lineStyle(1, EXTRACTION_BEACON_CORE_COLOR, activeVisual ? 0.6 : 0.35);
    base.strokeEllipse(0, 0, 26, 7);
  }

  private promptForState(): string {
    if (this.variant === 'silent') {
      if (this.phase === 'boarding') {
        return 'EXTRAINDO — MANTENHA A POSIÇÃO';
      }
      return this.locked
        ? EXTRACTION_SILENT_LOCKED_PROMPT
        : EXTRACTION_SILENT_READY_PROMPT;
    }

    return EXTRACTION_PHASE_PROMPTS[this.phase];
  }

  /** Caixa/pilar proporcional do terminal ruidoso (36×56 lógicos) sem PNG. */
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

  /** Fallback geométrico do terminal silencioso (36×56 lógicos): trava vs livre. */
  private drawSilentTerminalFallback(
    graphics: Phaser.GameObjects.Graphics,
    ready: boolean,
  ): void {
    const accent = ready ? EXTRACTION_BEACON_COLOR : EXTRACTION_SILENT_LOCKED_COLOR;
    const core = ready ? EXTRACTION_BEACON_CORE_COLOR : 0xcbd5e1;

    graphics.clear();
    graphics.fillStyle(0x151d1c, 1);
    graphics.fillRect(-14, -46, 28, 46);
    graphics.fillStyle(0x273230, 1);
    graphics.fillRect(-17, -6, 34, 6);
    graphics.fillRect(-10, -2, 20, 2);
    graphics.fillStyle(0x0b1110, 1);
    graphics.fillRect(-10, -40, 20, 18);
    graphics.lineStyle(1, accent, 0.9);
    graphics.strokeRect(-10, -40, 20, 18);
    graphics.fillStyle(accent, ready ? 0.85 : 0.35);
    graphics.fillRect(-7, -37, 14, 12);
    // Antena curta + cadeado/check estilizado.
    graphics.fillStyle(core, ready ? 1 : 0.7);
    graphics.fillCircle(0, -50, 3);
    graphics.lineStyle(2, accent, 0.9);
    graphics.beginPath();
    graphics.moveTo(0, -50);
    graphics.lineTo(0, -56);
    graphics.strokePath();
    if (ready) {
      graphics.beginPath();
      graphics.moveTo(-6, -31);
      graphics.lineTo(-2, -27);
      graphics.lineTo(6, -35);
      graphics.strokePath();
    } else {
      graphics.strokeRect(-4, -31, 8, 7);
    }
  }
}

/** Beacon antigo fica mais discreto quando o terminal HD está presente. */
function terminalFallbackAlpha(terminalReady: boolean): number {
  return terminalReady ? 0.55 : 0.9;
}
