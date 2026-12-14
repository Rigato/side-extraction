/**
 * Sistema de Cargas de Demolição plantáveis (WP2.1).
 *
 * Responsabilidades:
 * - plantar uma carga no alvo elegível mais próximo via `breachMath`
 *   (recusa sem consumir item quando não há alvo dentro do alcance);
 * - avançar o temporizador por delta, mantendo múltiplas cargas coexistentes
 *   e congelando quando a UI pausa o gameplay (`setPaused`);
 * - ao zerar, detonar UMA vez pelo pipeline existente
 *   (`ExplosionSystem.detonatePoint` injetado como porta `explode`), marcar os
 *   frágeis destruídos, reconstruir blockers de visão, avisar o chamador para
 *   FX/fogo/porta reforçada, aplicar shake e remover o visual.
 *
 * O módulo roda headless no Vitest: não importa Phaser em runtime e recebe
 * todas as dependências da cena por portas. Nenhum `Math.random()`.
 */
import type { FactionId } from '../../shared/combat';
import {
  BREACH_CHARGE_EXPLOSION,
  BREACH_CHARGE_MAX_ACTIVE,
  BREACH_CHARGE_REACH_PX,
  BREACH_CHARGE_SHAKE,
  BREACH_CHARGE_TIMER_MS,
  selectBreachTarget,
  type BreachChargePlacement,
  type BreachTarget,
  type BreachTargetKind,
} from '../../shared/breachMath';
import type { ExplosionSpec } from '../../shared/explosionMath';
import type { Facing, Vec2 } from '../../shared/state';

/** Estado público de uma carga plantada. */
export interface BreachChargeState {
  readonly id: string;
  readonly targetId: string;
  readonly targetKind: BreachTargetKind;
  readonly x: number;
  readonly y: number;
  readonly side: BreachChargePlacement['side'];
  readonly totalMs: number;
  remainingMs: number;
  /** Tempo decorrido desde o plantio (fase determinística do LED). */
  elapsedMs: number;
}

/** Visual mínimo controlado pelo sistema (fábrica real: `breachChargeView`). */
export interface BreachChargeVisual {
  update(charge: BreachChargeState): void;
  destroy(): void;
}

/** Posição/facing do operador no instante do plantio. */
export interface BreachPlayerSnapshot {
  readonly center: Vec2;
  readonly facing: Facing | number;
}

/** Subconjunto do retorno de `ExplosionSystem.detonatePoint` usado aqui. */
export interface BreachExplosionResult {
  readonly destroyedSolidIds?: readonly string[];
}

export interface BreachDetonation {
  readonly chargeId: string;
  readonly targetId: string;
  readonly targetKind: BreachTargetKind;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
  readonly destroyedSolidIds: readonly string[];
}

export interface BreachChargeSystemOptions {
  /** Snapshot do jogador; `null` quando morto/ausente. */
  readonly getPlayer: () => BreachPlayerSnapshot | null;
  /** Alvos elegíveis vivos (barricadas frágeis + porta reforçada). */
  readonly getTargets: () => readonly BreachTarget[];
  /** Pipeline existente de explosão: `ExplosionSystem.detonatePoint`. */
  readonly explode: (
    center: Vec2,
    spec: ExplosionSpec,
    faction: FactionId,
  ) => BreachExplosionResult | null;
  /** `RaidScene.markFragileDestroyed`; devolve `true` se mudou o estado. */
  readonly onFragileDestroyed?: (id: string) => boolean;
  /** `RaidScene.rebuildVisionBlockers`, chamado uma vez por detonação. */
  readonly onVisionBlockersDirty?: () => void;
  /** FX, `fireHazards.handleExplosion` e porta reforçada (cena). */
  readonly onDetonation?: (detonation: BreachDetonation) => void;
  readonly createVisual?: (charge: BreachChargeState) => BreachChargeVisual | null;
  readonly shake?: (intensity: number, durationMs: number) => void;
  readonly spec?: ExplosionSpec;
  readonly timerMs?: number;
  readonly reachPx?: number;
  readonly maxActive?: number;
  readonly faction?: FactionId;
}

export type BreachPlantFailure =
  | 'no-player'
  | 'no-target'
  | 'max-charges'
  | 'disabled';

export type BreachPlantResult =
  | { readonly ok: true; readonly charge: BreachChargeState }
  | { readonly ok: false; readonly reason: BreachPlantFailure };

/** Mensagens explicativas para o toast de recusa (item NÃO consumido). */
export const BREACH_PLANT_FAILURE_MESSAGES: Readonly<
  Record<BreachPlantFailure, string>
> = {
  'no-player':
    'NÃO É POSSÍVEL PLANTAR A CARGA AGORA.',
  'no-target':
    'SEM ALVO — APROXIME-SE DE BARRICADA FRÁGIL OU PORTA REFORÇADA.',
  'max-charges':
    'LIMITE DE CARGAS PLANTADAS ATINGIDO — AGUARDE UMA DETONAÇÃO.',
  disabled:
    'CARGA DE DEMOLIÇÃO INDISPONÍVEL NESTA CENA.',
};

function positiveOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export class BreachChargeSystem {
  private readonly options: BreachChargeSystemOptions;
  private readonly spec: ExplosionSpec;
  private readonly timerMs: number;
  private readonly reachPx: number;
  private readonly maxActive: number;
  private readonly faction: FactionId;
  private readonly activeCharges: BreachChargeState[] = [];
  private readonly visuals = new Map<string, BreachChargeVisual>();
  private nextId = 0;
  private paused = false;
  private destroyed = false;
  private lastDetonation: BreachDetonation | null = null;

  constructor(options: BreachChargeSystemOptions) {
    this.options = options;
    this.spec = options.spec ?? BREACH_CHARGE_EXPLOSION;
    this.timerMs = positiveOr(options.timerMs, BREACH_CHARGE_TIMER_MS);
    this.reachPx = positiveOr(options.reachPx, BREACH_CHARGE_REACH_PX);
    this.maxActive = Math.max(
      1,
      Math.floor(positiveOr(options.maxActive, BREACH_CHARGE_MAX_ACTIVE)),
    );
    this.faction = options.faction ?? 'player';
  }

  getCharges(): readonly BreachChargeState[] {
    return this.activeCharges;
  }

  getActiveCount(): number {
    return this.activeCharges.length;
  }

  getLastDetonation(): BreachDetonation | null {
    return this.lastDetonation;
  }

  getSpec(): ExplosionSpec {
    return this.spec;
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Pausa de UI (`uiMode !== 'game'`) congela o temporizador sem perder estado. */
  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /**
   * Tenta plantar uma carga no alvo elegível mais próximo. Só cria estado e
   * retorna `ok: true` quando há alvo dentro do alcance; o chamador usa esse
   * resultado para decidir se consome o item do inventário.
   */
  tryPlant(): BreachPlantResult {
    if (this.destroyed) {
      return { ok: false, reason: 'disabled' };
    }
    if (this.activeCharges.length >= this.maxActive) {
      return { ok: false, reason: 'max-charges' };
    }

    const player = this.options.getPlayer();
    if (!player) {
      return { ok: false, reason: 'no-player' };
    }

    const selection = selectBreachTarget(
      player.center,
      player.facing,
      this.options.getTargets(),
      this.reachPx,
    );
    if (!selection) {
      return { ok: false, reason: 'no-target' };
    }

    const charge: BreachChargeState = {
      id: `breach-${this.nextId++}`,
      targetId: selection.target.id,
      targetKind: selection.target.kind,
      x: selection.placement.x,
      y: selection.placement.y,
      side: selection.placement.side,
      totalMs: this.timerMs,
      remainingMs: this.timerMs,
      elapsedMs: 0,
    };
    this.activeCharges.push(charge);

    const visual = this.options.createVisual?.(charge) ?? null;
    if (visual) {
      this.visuals.set(charge.id, visual);
      visual.update(charge);
    }

    return { ok: true, charge };
  }

  /**
   * Avança os temporizadores. Retorna as detonações ocorridas neste update.
   * Pausado, zerado ou sem cargas, não altera nada.
   */
  update(deltaMs: number): readonly BreachDetonation[] {
    if (this.destroyed || this.paused || this.activeCharges.length === 0) {
      return [];
    }

    const delta = Number.isFinite(deltaMs) ? Math.max(0, deltaMs) : 0;
    if (delta === 0) {
      return [];
    }

    const detonations: BreachDetonation[] = [];
    for (const charge of [...this.activeCharges]) {
      charge.remainingMs = Math.max(0, charge.remainingMs - delta);
      charge.elapsedMs += delta;

      if (charge.remainingMs <= 0) {
        const detonation = this.detonate(charge);
        if (detonation) {
          detonations.push(detonation);
        }
        continue;
      }

      this.visuals.get(charge.id)?.update(charge);
    }

    return detonations;
  }

  /** Remove todas as cargas e visuais sem detonar (reset de cena). */
  clear(): void {
    for (const visual of this.visuals.values()) {
      visual.destroy();
    }
    this.visuals.clear();
    this.activeCharges.length = 0;
    this.nextId = 0;
    this.lastDetonation = null;
    this.paused = false;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clear();
  }

  private detonate(charge: BreachChargeState): BreachDetonation | null {
    if (this.destroyed) {
      return null;
    }

    const index = this.activeCharges.indexOf(charge);
    if (index < 0) {
      return null;
    }
    this.activeCharges.splice(index, 1);

    const center: Vec2 = { x: charge.x, y: charge.y };
    const result = this.options.explode(center, this.spec, this.faction);
    const destroyedSolidIds = [...(result?.destroyedSolidIds ?? [])];

    let blockersChanged = false;
    for (const id of destroyedSolidIds) {
      if (this.options.onFragileDestroyed?.(id)) {
        blockersChanged = true;
      }
    }
    if (blockersChanged) {
      this.options.onVisionBlockersDirty?.();
    }

    const detonation: BreachDetonation = {
      chargeId: charge.id,
      targetId: charge.targetId,
      targetKind: charge.targetKind,
      x: center.x,
      y: center.y,
      radiusPx: this.spec.radiusPx,
      destroyedSolidIds,
    };

    this.lastDetonation = detonation;
    this.options.shake?.(
      BREACH_CHARGE_SHAKE.intensity,
      BREACH_CHARGE_SHAKE.durationMs,
    );
    this.options.onDetonation?.(detonation);

    this.disposeVisual(charge.id);
    return detonation;
  }

  private disposeVisual(chargeId: string): void {
    const visual = this.visuals.get(chargeId);
    if (!visual) {
      return;
    }
    visual.destroy();
    this.visuals.delete(chargeId);
  }
}
