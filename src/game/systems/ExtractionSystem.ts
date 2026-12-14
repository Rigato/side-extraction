/**
 * Sistema de extração da raid: dono do estado do canal e dos pontos.
 *
 * Responsabilidades:
 * - criar um `ExtractionPoint` por item de `SectorLayout.extractionPoints` e
 *   registrá-lo no `InteractionSystem` pela porta `register` injetada;
 * - a cada `update`, medir o ponto mais próximo do centro do jogador, acumular
 *   o canal com `tickChannel` (regra pura do WP2) e publicar `extraction:state`;
 * - cancelar o canal ao sair do raio, soltar `E` ou levar dano
 *   (`combat:hit` com `targetId === 'player'`);
 * - disparar `onComplete` UMA vez por run quando `heldMs >= 3 s` (latch até
 *   `reset()`).
 *
 * O sistema não lê teclado: a cena injeta `isHoldingInteract` (por exemplo
 * `() => keyE.isDown`) e só chama `update` enquanto o modo de UI é `game`.
 * Nada aqui importa ou conhece a `RaidScene`.
 */
import type Phaser from 'phaser';
import type { AssetCatalog } from '../../shared/assets';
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
import { isPlayerInRange, nearestExtraction } from './extractionMath';

export interface ExtractionSystemOptions {
  readonly scene: Phaser.Scene;
  /**
   * Catálogo para o sprite do beacon. Ausente = lido do registry do Phaser
   * (`getGameBootContext`); sem boot data, o ponto usa o fallback procedural.
   */
  readonly catalog?: AssetCatalog;
  /** Pontos do `SectorLayout`; o sistema cria e é dono das entidades. */
  readonly extractionPoints: readonly SectorExtractionPoint[];
  /** Centro do corpo do jogador (`() => this.player.center`). */
  readonly getPlayerCenter: () => Vec2;
  /**
   * `true` apenas em `uiMode === 'game'` com a run ativa. Quando falso, o
   * sistema cancela o canal e publica `null` (pausa de UI não acumula).
   */
  readonly isGameplayActive: () => boolean;
  /**
   * Tecla `E` fisicamente mantida (`() => keyE.isDown`). Um `JustDown` não
   * serve: o canal exige segurar por 3 s.
   */
  readonly isHoldingInteract: () => boolean;
  /** Conclusão do canal; chamado uma única vez até o próximo `reset()`. */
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
}

const IDLE_CHANNEL: ExtractionChannelState = { extractionId: null, heldMs: 0 };

export class ExtractionSystem {
  private readonly getPlayerCenter: () => Vec2;
  private readonly isGameplayActive: () => boolean;
  private readonly isHoldingInteract: () => boolean;
  private readonly onComplete: (extractionId: string) => void;
  private readonly onProximityChange:
    | ((distancePx: number | null) => void)
    | null;
  private readonly registerTarget: ((target: Interactable) => void) | null;
  private readonly points: ExtractionPoint[] = [];
  private readonly pointsById = new Map<string, ExtractionPoint>();
  private readonly unsubscribe: () => void;

  private channel: ExtractionChannelState = IDLE_CHANNEL;
  private damagedThisTick = false;
  private completedId: string | null = null;

  private hasPublished = false;
  private publishedExtractionId: string | null = null;
  private publishedHeldMs = 0;

  private lastProximity: number | null | undefined = undefined;

  private destroyed = false;

  constructor(options: ExtractionSystemOptions) {
    this.getPlayerCenter = options.getPlayerCenter;
    this.isGameplayActive = options.isGameplayActive;
    this.isHoldingInteract = options.isHoldingInteract;
    this.onComplete = options.onComplete;
    this.onProximityChange = options.onProximityChange ?? null;
    this.registerTarget = options.register ?? null;

    let catalog = options.catalog ?? null;
    if (!catalog) {
      try {
        catalog = getGameBootContext(options.scene).data.catalog;
      } catch {
        // Sem boot data (cenário de teste): o beacon usa o pilar procedural.
        catalog = null;
      }
    }

    for (const definition of options.extractionPoints) {
      if (this.pointsById.has(definition.id)) {
        throw new Error(
          `ExtractionSystem: id de extração duplicado "${definition.id}".`,
        );
      }

      const point = new ExtractionPoint(options.scene, {
        id: definition.id,
        roomId: definition.roomId,
        x: definition.x,
        y: definition.y,
        catalog: catalog ?? undefined,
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
   * Um passo do canal. Só acumula com gameplay ativo, jogador no raio de 64 px
   * do ponto mais próximo, `E` mantido e sem dano no tick.
   */
  update(deltaMs: number): void {
    if (this.destroyed) {
      return;
    }

    if (!this.isGameplayActive()) {
      this.damagedThisTick = false;
      this.channel = IDLE_CHANNEL;
      this.publishChannel();
      return;
    }

    const center = this.getPlayerCenter();
    const nearest = nearestExtraction(center, this.points);
    this.reportProximity(nearest?.dist ?? null);

    const target = nearest ? this.pointsById.get(nearest.id) ?? null : null;
    const inRange =
      target !== null && isPlayerInRange(center.x, center.y, target);
    const eligible = inRange && this.isHoldingInteract();
    const damaged = this.damagedThisTick;
    this.damagedThisTick = false;

    this.channel = tickChannel(
      this.channel,
      deltaMs,
      eligible,
      damaged,
      target?.id ?? null,
    );
    this.publishChannel();

    if (
      this.completedId === null &&
      this.channel.extractionId !== null &&
      this.channel.heldMs >= RAID_CONFIG.extractionChannelMs
    ) {
      this.completedId = this.channel.extractionId;
      this.onComplete(this.completedId);
    }
  }

  /** Pontos vivos, na ordem do layout (debug/lab). */
  getPoints(): readonly ExtractionPoint[] {
    return [...this.points];
  }

  /** Cópia do estado atual do canal; `extractionId: null` = inativo. */
  getChannelState(): ExtractionChannelState {
    return { ...this.channel };
  }

  /**
   * Zera canal, flag de dano e latch de conclusão. Os pontos e seus visuais
   * permanecem — o reset é do estado da run, não do layout.
   */
  reset(): void {
    this.channel = IDLE_CHANNEL;
    this.damagedThisTick = false;
    this.completedId = null;
    this.lastProximity = undefined;
    this.publishChannel();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.channel = IDLE_CHANNEL;
    this.publishChannel();
    this.destroyed = true;
    this.unsubscribe();

    for (const point of this.points) {
      point.destroy();
    }

    this.points.length = 0;
    this.pointsById.clear();
    this.onProximityChange?.(null);
  }

  /** Publica apenas quando `extraction:state` muda (id ou heldMs). */
  private publishChannel(): void {
    const { extractionId, heldMs } = this.channel;

    if (
      this.hasPublished &&
      extractionId === this.publishedExtractionId &&
      heldMs === this.publishedHeldMs
    ) {
      return;
    }

    this.hasPublished = true;
    this.publishedExtractionId = extractionId;
    this.publishedHeldMs = heldMs;

    gameBus.emit(
      'extraction:state',
      extractionId === null
        ? null
        : { extractionId, heldMs, totalMs: RAID_CONFIG.extractionChannelMs },
    );
  }

  private reportProximity(distancePx: number | null): void {
    if (this.lastProximity === distancePx) {
      return;
    }

    this.lastProximity = distancePx;
    this.onProximityChange?.(distancePx);
  }
}
