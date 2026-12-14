/**
 * Sistema de extração da raid: dono do estado do canal/alarme e dos pontos.
 *
 * WP1.1 — Extração sob Pressão:
 * - cada ponto recebe uma variante determinística (`silent` no ponto mais
 *   distante do spawn; `alarm` nos demais — ver `assignExtractionVariants`);
 * - `alarm` é ativado pela borda do `E` no terminal (`ExtractionPoint.interact`
 *   → `activate`), dispara contagem regressiva de 18 s, ruído de grande alcance
 *   e 1–2 ondas determinísticas de reforço (`onReinforcementWave`);
 * - dano/saída da zona NÃO cancelam o alarme; ao terminar a contagem a
 *   extração é liberada (`ready`) e entrar na zona inicia o embarque curto;
 * - `silent` mantém o canal de 3 s segurando `E` (`tickChannel`), cancelável
 *   por dano/saída, e continua existindo como opção de menor risco;
 * - publica `extraction:state` somente quando o payload muda (compatível com
 *   os consumidores atuais: `heldMs`/`totalMs` continuam no contrato).
 *
 * O sistema não lê teclado: a cena injeta `isHoldingInteract` e só chama
 * `update` enquanto o modo de UI é `game`. Nada aqui importa a `RaidScene`.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
import type { FactionId } from '../../shared/combat';
import {
  EXTRACTION_ALARM_CONFIG,
  IDLE_EXTRACTION_RUN_STATE,
  advanceExtraction,
  assignExtractionVariants,
  beginBoarding,
  cancelAlarmBoarding,
  extractionProgress,
  extractionRemainingMs,
  isExtractionComplete,
  startAlarmState,
  startSilentState,
  type ExtractionAlarmConfig,
  type ExtractionPhase,
  type ExtractionRunState,
  type ExtractionVariant,
  type ExtractionVariantAssignment,
} from '../../shared/extractionAlarm';
import { getGameBootContext } from '../assets/bootstrap';
import { gameBus } from '../../shared/gameBus';
import {
  RAID_CONFIG,
  tickChannel,
  type ExtractionChannelState,
} from '../../shared/raid';
import type { SectorExtractionPoint } from '../../shared/sector';
import type { Vec2 } from '../../shared/state';
import { ExtractionPoint } from '../entities/ExtractionPoint';
import type { Interactable } from './InteractionSystem';
import { isPlayerInRange, isPlayerWithin, nearestExtraction } from './extractionMath';

/** Emissor mínimo de ruído aceito (facilita dublês headless). */
export interface ExtractionNoisePort {
  emit(x: number, y: number, radius: number, faction: FactionId): void;
}

/** Onda de reforço liberada pelo alarme (1-based). */
export interface ExtractionWavePayload {
  readonly extractionId: string;
  readonly wave: number;
  readonly x: number;
  readonly y: number;
}

export interface ExtractionSystemOptions {
  readonly scene: Phaser.Scene;
  /**
   * Catálogo para sprites do terminal/beacon. Ausente = lido do registry do
   * Phaser (`getGameBootContext`); sem boot data, o ponto usa o fallback.
   */
  readonly catalog?: AssetCatalog;
  /** Pontos do `SectorLayout`; o sistema cria e é dono das entidades. */
  readonly extractionPoints: readonly SectorExtractionPoint[];
  /** Spawn da raid; define o ponto mais distante como extração silenciosa. */
  readonly spawnPoint?: Vec2 | null;
  /** Override determinístico das variantes (debug/QA/testes). */
  readonly variants?: readonly ExtractionVariantAssignment[];
  /** Centro do corpo do jogador (`() => this.player.center`). */
  readonly getPlayerCenter: () => Vec2;
  /**
   * `true` apenas em `uiMode === 'game'` com a run ativa. Quando falso, o canal
   * silencioso é zerado; o alarme é PRESERVADO (pausa de UI não cancela).
   */
  readonly isGameplayActive: () => boolean;
  /**
   * Tecla `E` fisicamente mantida (`() => keyE.isDown`). Usada pelo canal
   * silencioso; a ativação do sinalizador vem da borda via `interact()`.
   */
  readonly isHoldingInteract: () => boolean;
  /** Conclusão da extração; chamado uma única vez até o próximo `reset()`. */
  readonly onComplete: (extractionId: string) => void;
  /**
   * Distância (px) até o ponto mais próximo, ou `null` sem pontos. Chamado
   * quando o valor muda; o WP7 guarda para `run.extractionProximity`.
   */
  readonly onProximityChange?: (distancePx: number | null) => void;
  /**
   * Porta de registro do `InteractionSystem` (ex.:
   * `(target) => this.interaction.register(target)`). Sem ela os pontos
   * existem visualmente, mas não mostram prompt.
   */
  readonly register?: (target: Interactable) => void;
  /** Executa um ruído de grande alcance ao ativar e a cada onda. */
  readonly noise?: ExtractionNoisePort | null;
  /** Libera uma onda de reforço (1-based); a cena deriva e registra os spawns. */
  readonly onReinforcementWave?: (payload: ExtractionWavePayload) => void;
  /** Alarme recém-ativado (toast/luz); opcional. */
  readonly onAlarmStart?: (payload: ExtractionWavePayload) => void;
  /** Override de tuning (QA/testes); default = `EXTRACTION_ALARM_CONFIG`. */
  readonly tuning?: Partial<ExtractionAlarmConfig>;
}

/** Payload publicado em `extraction:state` (compatível com o contrato antigo). */
export interface ExtractionStatePayload {
  readonly extractionId: string;
  readonly variant: ExtractionVariant;
  readonly phase: ExtractionPhase;
  /** Progresso da fase corrente em ms (no silencioso = `heldMs`). */
  readonly heldMs: number;
  readonly totalMs: number;
  readonly remainingMs: number;
  /** Progresso normalizado 0..1 da fase corrente. */
  readonly progress: number;
  /** Aviso de patrulha hostil (alarme ativo ou ondas já liberadas). */
  readonly hostileWarning: boolean;
  /** Ondas de reforço já liberadas (0..waveCount). */
  readonly reinforcementWave: number;
}

const IDLE_CHANNEL: ExtractionChannelState = { extractionId: null, heldMs: 0 };

function mergeConfig(
  override: Partial<ExtractionAlarmConfig> | undefined,
): ExtractionAlarmConfig {
  return override ? { ...EXTRACTION_ALARM_CONFIG, ...override } : EXTRACTION_ALARM_CONFIG;
}

export class ExtractionSystem {
  private readonly config: ExtractionAlarmConfig;
  private readonly getPlayerCenter: () => Vec2;
  private readonly isGameplayActive: () => boolean;
  private readonly isHoldingInteract: () => boolean;
  private readonly onComplete: (extractionId: string) => void;
  private readonly onProximityChange:
    | ((distancePx: number | null) => void)
    | null;
  private readonly registerTarget: ((target: Interactable) => void) | null;
  private readonly noise: ExtractionNoisePort | null;
  private readonly onReinforcementWave:
    | ((payload: ExtractionWavePayload) => void)
    | null;
  private readonly onAlarmStart: ((payload: ExtractionWavePayload) => void) | null;
  private readonly points: ExtractionPoint[] = [];
  private readonly pointsById = new Map<string, ExtractionPoint>();
  private readonly variants = new Map<string, ExtractionVariant>();
  private readonly unsubscribe: () => void;

  private channel: ExtractionChannelState = IDLE_CHANNEL;
  private alarm: ExtractionRunState = IDLE_EXTRACTION_RUN_STATE;
  private damagedThisTick = false;
  private completedId: string | null = null;

  private lastPublishedKey: string | null = null;

  private lastProximity: number | null | undefined = undefined;

  private destroyed = false;

  constructor(options: ExtractionSystemOptions) {
    this.config = mergeConfig(options.tuning);
    this.getPlayerCenter = options.getPlayerCenter;
    this.isGameplayActive = options.isGameplayActive;
    this.isHoldingInteract = options.isHoldingInteract;
    this.onComplete = options.onComplete;
    this.onProximityChange = options.onProximityChange ?? null;
    this.registerTarget = options.register ?? null;
    this.noise = options.noise ?? null;
    this.onReinforcementWave = options.onReinforcementWave ?? null;
    this.onAlarmStart = options.onAlarmStart ?? null;

    let catalog = options.catalog ?? null;
    if (!catalog) {
      try {
        catalog = getGameBootContext(options.scene).data.catalog;
      } catch {
        // Sem boot data (cenário de teste): os pontos usam fallback procedural.
        catalog = null;
      }
    }

    const assignments =
      options.variants ??
      assignExtractionVariants(
        options.extractionPoints.map((point) => ({
          id: point.id,
          x: point.x,
          y: point.y,
        })),
        options.spawnPoint ?? null,
      );
    for (const assignment of assignments) {
      this.variants.set(assignment.id, assignment.variant);
    }

    for (const definition of options.extractionPoints) {
      if (this.pointsById.has(definition.id)) {
        throw new Error(
          `ExtractionSystem: id de extração duplicado "${definition.id}".`,
        );
      }

      const variant = this.variants.get(definition.id) ?? 'alarm';
      const point = new ExtractionPoint(options.scene, {
        id: definition.id,
        roomId: definition.roomId,
        x: definition.x,
        y: definition.y,
        catalog: catalog ?? undefined,
        variant,
        onInteract: (target) => {
          this.activate(target.id);
        },
      });

      this.points.push(point);
      this.pointsById.set(point.id, point);
      this.registerTarget?.(point);
    }

    this.unsubscribe = gameBus.on('combat:hit', (payload) => {
      if (this.destroyed) {
        return;
      }

      if (payload.targetId === 'player') {
        this.damagedThisTick = true;
      }
    });
  }

  /**
   * Ativa o sinalizador de um ponto `alarm` (borda do `E` no terminal).
   *
   * Só vale com gameplay ativo, run não concluída, nenhum alarme em curso e o
   * jogador dentro de `activationRadiusPx` da base. Retorna `true` quando o
   * alarme começou. Não é usado pela variante silenciosa.
   */
  activate(extractionId: string): boolean {
    if (this.destroyed || this.completedId !== null) {
      return false;
    }
    if (this.alarm.phase !== 'idle') {
      return false;
    }
    if (!this.isGameplayActive()) {
      return false;
    }

    const point = this.pointsById.get(extractionId);
    if (!point || (this.variants.get(extractionId) ?? 'alarm') !== 'alarm') {
      return false;
    }

    const center = this.getPlayerCenter();
    if (
      !isPlayerWithin(
        center.x,
        center.y,
        point,
        this.config.activationRadiusPx,
      )
    ) {
      return false;
    }

    this.channel = IDLE_CHANNEL;
    this.alarm = startAlarmState(extractionId, this.config);
    this.applyVisuals();
    this.emitAlarmNoise(point);
    this.onAlarmStart?.({
      extractionId,
      wave: 0,
      x: point.x,
      y: point.y,
    });
    this.publishState();
    return true;
  }

  /**
   * Um passo da extração. O canal silencioso acumula com gameplay ativo,
   * jogador no raio de 64 px do ponto, `E` mantido e sem dano no tick. O
   * alarme, uma vez ativo, só avança com gameplay ativo (pausa de UI congela)
   * e ignora dano e distância até a fase liberada.
   */
  update(deltaMs: number): void {
    if (this.destroyed) {
      return;
    }

    if (!this.isGameplayActive()) {
      this.damagedThisTick = false;
      if (this.alarm.phase === 'idle') {
        this.channel = IDLE_CHANNEL;
      }
      this.publishState();
      return;
    }

    const center = this.getPlayerCenter();
    const nearest = nearestExtraction(center, this.points);
    this.reportProximity(nearest?.dist ?? null);

    if (this.alarm.phase !== 'idle' && this.completedId === null) {
      this.damagedThisTick = false;
      this.updateAlarm(deltaMs, center);
      if (this.destroyed) {
        return;
      }
      this.applyVisuals();
      this.publishState();
      return;
    }

    if (this.completedId !== null) {
      this.damagedThisTick = false;
      this.publishState();
      return;
    }

    const target = nearest ? this.pointsById.get(nearest.id) ?? null : null;
    const inRange =
      target !== null && isPlayerInRange(center.x, center.y, target);
    const variant: ExtractionVariant =
      target === null ? 'alarm' : this.variants.get(target.id) ?? 'alarm';
    const eligible = inRange && variant === 'silent' && this.isHoldingInteract();
    const damaged = this.damagedThisTick;
    this.damagedThisTick = false;

    this.channel = tickChannel(
      this.channel,
      deltaMs,
      eligible,
      damaged,
      target?.id ?? null,
    );

    if (
      this.channel.extractionId !== null &&
      this.channel.heldMs >= RAID_CONFIG.extractionChannelMs
    ) {
      this.complete(this.channel.extractionId);
    }

    this.applyVisuals();
    this.publishState();
  }

  /** Pontos vivos, na ordem do layout (debug/lab). */
  getPoints(): readonly ExtractionPoint[] {
    return [...this.points];
  }

  /** Cópia do estado atual do canal silencioso; `null` = inativo. */
  getChannelState(): ExtractionChannelState {
    return { ...this.channel };
  }

  /** Estado puro atual (alarme, embarque, silencioso ou idle). */
  getState(): ExtractionRunState {
    return this.currentState();
  }

  /** Fase do alarme; `idle` quando nenhum sinalizador está ativo. */
  getAlarmPhase(): ExtractionPhase {
    return this.alarm.phase;
  }

  /** Variante atribuída a um ponto (`alarm` default). */
  getVariant(extractionId: string): ExtractionVariant {
    return this.variants.get(extractionId) ?? 'alarm';
  }

  /**
   * Zera canal, alarme, flag de dano e latch de conclusão. Os pontos e seus
   * visuais permanecem — o reset é do estado da run, não do layout.
   */
  reset(): void {
    this.channel = IDLE_CHANNEL;
    this.alarm = IDLE_EXTRACTION_RUN_STATE;
    this.damagedThisTick = false;
    this.completedId = null;
    this.lastPublishedKey = null;
    this.lastProximity = undefined;
    this.applyVisuals();
    this.publishState();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.channel = IDLE_CHANNEL;
    this.alarm = IDLE_EXTRACTION_RUN_STATE;
    this.publishState();
    this.destroyed = true;
    this.unsubscribe();

    for (const point of this.points) {
      point.destroy();
    }

    this.points.length = 0;
    this.pointsById.clear();
    this.variants.clear();
    this.onProximityChange?.(null);
  }

  /* ---------------------------------------------------------------------- */

  private updateAlarm(deltaMs: number, center: Vec2): void {
    const extractionId = this.alarm.extractionId;
    if (extractionId === null) {
      return;
    }

    const point = this.pointsById.get(extractionId) ?? null;
    const inZone =
      point !== null && isPlayerInRange(center.x, center.y, point);

    if (this.alarm.phase === 'alarm') {
      const previousWave = this.alarm.wave;
      this.alarm = advanceExtraction(this.alarm, deltaMs, this.config);
      if (this.alarm.wave > previousWave) {
        for (let wave = previousWave + 1; wave <= this.alarm.wave; wave += 1) {
          this.releaseWave(extractionId, wave, point);
        }
      }
      return;
    }

    if (this.alarm.phase === 'ready') {
      if (inZone) {
        this.alarm = beginBoarding(this.alarm, this.config);
      }
      return;
    }

    if (this.alarm.phase === 'boarding') {
      if (!inZone) {
        this.alarm = cancelAlarmBoarding(this.alarm);
        return;
      }

      this.alarm = advanceExtraction(this.alarm, deltaMs, this.config);
      if (isExtractionComplete(this.alarm)) {
        this.complete(extractionId);
      }
    }
  }

  private releaseWave(
    extractionId: string,
    wave: number,
    point: ExtractionPoint | null,
  ): void {
    if (point) {
      this.emitAlarmNoise(point);
    }
    this.onReinforcementWave?.({
      extractionId,
      wave,
      x: point?.x ?? 0,
      y: point?.y ?? 0,
    });
  }

  private emitAlarmNoise(point: ExtractionPoint): void {
    this.noise?.emit(
      point.x,
      point.y,
      this.config.noiseRadiusPx,
      'player',
    );
  }

  private complete(extractionId: string): void {
    if (this.completedId !== null) {
      return;
    }
    this.completedId = extractionId;
    // A extração terminou: zera canal/alarme antes do callback para o HUD não
    // receber um último payload "boarding" depois de `run:ended`.
    this.channel = IDLE_CHANNEL;
    this.alarm = IDLE_EXTRACTION_RUN_STATE;
    this.onComplete(extractionId);
  }

  /** Estado publicado: alarme/embarque têm prioridade; senão, canal silencioso. */
  private currentState(): ExtractionRunState {
    if (this.completedId !== null) {
      return IDLE_EXTRACTION_RUN_STATE;
    }

    if (this.alarm.phase !== 'idle') {
      return this.alarm;
    }

    if (this.channel.extractionId === null) {
      return IDLE_EXTRACTION_RUN_STATE;
    }

    const silent = startSilentState(this.channel.extractionId);
    return { ...silent, elapsedMs: this.channel.heldMs };
  }

  private applyVisuals(): void {
    const current = this.currentState();
    for (const point of this.points) {
      point.setPhase(
        current.extractionId === point.id ? current.phase : 'idle',
      );
    }
  }

  /** Publica apenas quando `extraction:state` muda (fase/progresso/onda). */
  private publishState(): void {
    const state = this.currentState();
    const key =
      state.phase === 'idle' || state.extractionId === null
        ? 'null'
        : [
            state.extractionId,
            state.variant,
            state.phase,
            state.elapsedMs,
            state.totalMs,
            state.wave,
          ].join('|');

    if (key === this.lastPublishedKey) {
      return;
    }
    this.lastPublishedKey = key;

    const phase = state.phase;
    if (phase === 'idle' || state.extractionId === null) {
      gameBus.emit('extraction:state', null);
      return;
    }

    const payload: ExtractionStatePayload = {
      extractionId: state.extractionId,
      variant: state.variant ?? 'alarm',
      phase,
      heldMs: state.elapsedMs,
      totalMs: state.totalMs,
      remainingMs: extractionRemainingMs(state),
      progress: extractionProgress(state),
      hostileWarning:
        state.variant === 'alarm' &&
        (state.phase === 'alarm' || state.wave > 0),
      reinforcementWave: state.wave,
    };
    gameBus.emit('extraction:state', payload);
  }

  private reportProximity(distancePx: number | null): void {
    if (this.lastProximity === distancePx) {
      return;
    }

    this.lastProximity = distancePx;
    this.onProximityChange?.(distancePx);
  }
}
