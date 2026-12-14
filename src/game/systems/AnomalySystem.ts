/**
 * Anomalias ambientais telegrafadas (WP2.2 — elétrica e térmica).
 *
 * Sistema HEADLESS: não importa Phaser em runtime. A cena injeta os atores e
 * o caminho de dano (o mesmo `CombatSystem.applyExplosionDamage` usado por
 * fogo/granada), além de callbacks opcionais de efeito (slow/queimadura).
 * A matemática pura fica em `src/shared/anomalyMath.ts`; a renderização em
 * `src/game/entities/fx/anomalyView.ts`.
 *
 * Integrações:
 * - `getActors()` → jogador + inimigos vivos;
 * - `damage.applyAnomalyDamage(target, amount)` → pipeline de combate (respeita
 *   armadura, i-frames e morte) e devolve `false` quando o acerto é bloqueado;
 * - `effects.applySlow/applyBurn` → paralisia elétrica / DoT térmico na cena;
 * - `getLightPoints()` → provider `getAnomalyPoints` do `LightingSystem`;
 * - `getViewZones()` → `AnomalyView.sync`;
 * - `drainEvents()` → FX de descarga e `audio:anomaly` na cena.
 */
import {
  ANOMALY_CYCLES,
  ANOMALY_DAMAGE,
  ANOMALY_LIGHT_TINT,
  anomalyDamageToPoint,
  anomalyFramePlan,
  anomalyLightAlpha,
  anomalyPhaseAt,
  anomalyPhaseOffsetMs,
  anomalyTickCount,
  type AnomalyDamageSpec,
  type AnomalyKind,
  type AnomalyPhase,
  type AnomalyZoneDefinition,
} from '../../shared/anomalyMath';
import type { Damageable } from '../../shared/ports';

/** Porta de dano — na cena, `CombatSystem.applyExplosionDamage`. */
export interface AnomalyDamagePort {
  applyAnomalyDamage(target: Damageable, amount: number): boolean;
}

/**
 * Efeitos opcionais. Sem eles o sistema ainda causa dano (modo headless):
 * - elétrica: lentidão/paralisia breve (`slowFactor`, `slowDurationMs`);
 * - térmica: queimadura/DoT curto (`burnTickDamage`, `burnDurationMs`).
 * `applyKnockback` fica disponível para variações térmicas com empurrão.
 */
export interface AnomalyEffectPort {
  applySlow?(target: Damageable, durationMs: number, factor: number): void;
  applyBurn?(target: Damageable, durationMs: number, tickDamage: number): void;
  applyKnockback?(target: Damageable, dx: number, dy: number): void;
}

export interface AnomalySystemOptions {
  /** Alvos vivos do combate (jogador + inimigos). */
  readonly getActors: () => readonly Damageable[];
  readonly damage: AnomalyDamagePort;
  readonly effects?: AnomalyEffectPort;
  /**
   * Pausa de UI: quando devolve `false` o `update` não avança relógio/fase/tick.
   * Ausente = sempre ativo (padrão dos testes headless).
   */
  readonly isGameplayActive?: () => boolean;
  readonly shake?: (intensity: number, durationMs: number) => void;
  /**
   * Gate extra por alvo (ms) para zonas sobrepostas não stackarem dano.
   * Default 300 ms: menor que os 400 ms de i-frame do combate, que continua
   * sendo o árbitro final (o port devolve `false` quando bloqueia).
   */
  readonly minHitIntervalMs?: number;
  /**
   * WP3.2: escala opcional do dano por alvo (talento `survival_resilience`
   * aplica ×0,75 apenas no jogador na cena). Ausente/inválido = ×1.
   */
  readonly targetDamageMultiplier?: (target: Damageable) => number;
}

/** Estado mutável de uma zona recorrente (nunca termina; cicla para sempre). */
export interface AnomalyZoneState extends AnomalyZoneDefinition {
  phase: AnomalyPhase;
  phaseElapsedMs: number;
  phaseRemainingMs: number;
  progress: number;
  index: number;
  cycleElapsedMs: number;
  /** Acumulador de ticks, ativo somente na fase `active`. */
  tickAccumulatorMs: number;
  /** Nº de acertos bem-sucedidos (debug/telemetria). */
  hits: number;
}

/** Ponto de luz colorido consumido pelo `LightingSystem`. */
export interface AnomalyLightPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly color: number;
  /** Já inclui telegrafia/pulso (0..1). */
  readonly alpha: number;
}

/** Snapshot imutável para a view (sem expor objetos mutáveis do sistema). */
export interface AnomalyViewZone {
  readonly id: string;
  readonly kind: AnomalyKind;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
  readonly seed: number;
  readonly phase: AnomalyPhase;
  readonly progress: number;
  readonly alpha: number;
  readonly frame: number;
  readonly frameMs: number;
  readonly fps: number;
}

/** Eventos pontuais drenados pela cena para FX/áudio. */
export type AnomalyEvent =
  | {
      readonly type: 'anomalyArmed';
      readonly zoneId: string;
      readonly kind: AnomalyKind;
      readonly x: number;
      readonly y: number;
      readonly radiusPx: number;
    }
  | {
      readonly type: 'anomalyDischarged';
      readonly zoneId: string;
      readonly kind: AnomalyKind;
      readonly x: number;
      readonly y: number;
      readonly radiusPx: number;
    }
  | {
      readonly type: 'anomalyCooldown';
      readonly zoneId: string;
      readonly kind: AnomalyKind;
      readonly x: number;
      readonly y: number;
      readonly radiusPx: number;
    }
  | {
      readonly type: 'anomalyHit';
      readonly zoneId: string;
      readonly kind: AnomalyKind;
      readonly targetId: string;
      readonly damage: number;
      readonly x: number;
      readonly y: number;
    };

const SHAKE_INTENSITY = 0.0035;
const SHAKE_DURATION_MS = 150;

function clampDelta(deltaMs: number): number {
  if (!Number.isFinite(deltaMs)) {
    return 0;
  }
  return Math.min(500, Math.max(0, deltaMs));
}

export class AnomalySystem {
  private readonly options: AnomalySystemOptions;
  private readonly zones: AnomalyZoneState[] = [];
  private readonly events: AnomalyEvent[] = [];
  /** Último acerto por alvo (gate anti-stack entre zonas sobrepostas). */
  private readonly lastHitAt = new Map<string, number>();
  private readonly minHitIntervalMs: number;
  private elapsedMs = 0;
  private destroyed = false;

  constructor(options: AnomalySystemOptions) {
    this.options = options;
    this.minHitIntervalMs =
      Number.isFinite(options.minHitIntervalMs) && options.minHitIntervalMs !== undefined
        ? Math.max(0, options.minHitIntervalMs)
        : 300;
  }

  /** Registra uma zona; devolve `null` em caso de id duplicado/dados inválidos. */
  addZone(definition: AnomalyZoneDefinition): AnomalyZoneState | null {
    if (
      this.destroyed ||
      !Number.isFinite(definition.x) ||
      !Number.isFinite(definition.y) ||
      !Number.isFinite(definition.radiusPx) ||
      definition.radiusPx <= 0
    ) {
      return null;
    }
    if (this.zones.some((zone) => zone.id === definition.id)) {
      return null;
    }

    const seed = Number.isFinite(definition.seed) ? definition.seed : 0;
    const offset = Number.isFinite(definition.phaseOffsetMs)
      ? definition.phaseOffsetMs
      : anomalyPhaseOffsetMs(seed);
    const initial = anomalyPhaseAt(definition.kind, offset);
    const zone: AnomalyZoneState = {
      ...definition,
      seed,
      phaseOffsetMs: offset,
      phase: initial.phase,
      phaseElapsedMs: initial.phaseElapsedMs,
      phaseRemainingMs: initial.phaseRemainingMs,
      progress: initial.progress,
      index: initial.index,
      cycleElapsedMs: initial.cycleElapsedMs,
      tickAccumulatorMs: 0,
      hits: 0,
    };
    this.zones.push(zone);
    return zone;
  }

  getZones(): readonly AnomalyZoneState[] {
    return this.zones;
  }

  getElapsedMs(): number {
    return this.elapsedMs;
  }

  /**
   * Intensidade agregada (0..1) para a cadência do áudio procedural: uma zona
   * em telegrafia/descarga já conta; 3+ zonas saturam.
   */
  getAnomalyIntensity(): number {
    if (this.zones.length === 0) {
      return 0;
    }
    let active = 0;
    for (const zone of this.zones) {
      if (zone.phase === 'telegraph' || zone.phase === 'active') {
        active += 1;
      }
    }
    return Math.min(1, active / 3);
  }

  /** Pontos de luz (cor por família + alpha de telegrafia/pulso). */
  getLightPoints(): readonly AnomalyLightPoint[] {
    const points: AnomalyLightPoint[] = [];
    for (const zone of this.zones) {
      const alpha = anomalyLightAlpha(
        zone.phase,
        zone.progress,
        zone.seed,
        this.elapsedMs,
      );
      if (alpha <= 0) {
        continue;
      }
      points.push({
        id: `anomaly-${zone.id}`,
        x: zone.x,
        y: zone.y - 20,
        color: ANOMALY_LIGHT_TINT[zone.kind],
        alpha,
      });
    }
    return points;
  }

  /** Snapshots imutáveis (frame do loop já resolvido) para a camada visual. */
  getViewZones(): readonly AnomalyViewZone[] {
    return this.zones.map((zone) => {
      const plan = anomalyFramePlan(zone.seed, this.elapsedMs);
      return {
        id: zone.id,
        kind: zone.kind,
        x: zone.x,
        y: zone.y,
        radiusPx: zone.radiusPx,
        seed: zone.seed,
        phase: zone.phase,
        progress: zone.progress,
        alpha: anomalyLightAlpha(
          zone.phase,
          zone.progress,
          zone.seed,
          this.elapsedMs,
        ),
        frame: plan.frame,
        frameMs: plan.frameMs,
        fps: plan.fps,
      };
    });
  }

  /** Drena eventos pontuais para a cena criar FX/áudio. */
  drainEvents(): readonly AnomalyEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    return this.events.splice(0, this.events.length);
  }

  /** Avança fases, ticks de dano e efeitos. Pausa congela tudo. */
  update(deltaMs: number): void {
    if (this.destroyed) {
      return;
    }
    if (this.options.isGameplayActive && !this.options.isGameplayActive()) {
      return;
    }

    const delta = clampDelta(deltaMs);
    this.elapsedMs += delta;

    for (const zone of this.zones) {
      const next = anomalyPhaseAt(zone.kind, this.elapsedMs + zone.phaseOffsetMs);
      const changed = next.index !== zone.index;

      if (changed) {
        this.pushTransition(zone, next.phase);
        // Ao entrar na active, o tempo desde o início da fase já conta como
        // acumulador: um frame longo não perde nem duplica o primeiro tick.
        zone.tickAccumulatorMs = next.phase === 'active' ? next.phaseElapsedMs : 0;
      } else if (next.phase === 'active') {
        zone.tickAccumulatorMs += delta;
      } else {
        zone.tickAccumulatorMs = 0;
      }

      zone.phase = next.phase;
      zone.phaseElapsedMs = next.phaseElapsedMs;
      zone.phaseRemainingMs = next.phaseRemainingMs;
      zone.progress = next.progress;
      zone.index = next.index;
      zone.cycleElapsedMs = next.cycleElapsedMs;

      if (next.phase !== 'active') {
        continue;
      }

      const tickMs = ANOMALY_CYCLES[zone.kind].tickMs;
      const { ticks, remainderMs } = anomalyTickCount(zone.tickAccumulatorMs, tickMs);
      zone.tickAccumulatorMs = remainderMs;
      for (let index = 0; index < ticks; index += 1) {
        this.applyTick(zone);
      }
    }
  }

  /** Reset sem destruir a instância (restart de cena). */
  clear(): void {
    this.zones.length = 0;
    this.events.length = 0;
    this.lastHitAt.clear();
    this.elapsedMs = 0;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clear();
  }

  /* ---------------------------------------------------------------------- */

  private pushTransition(zone: AnomalyZoneState, phase: AnomalyPhase): void {
    if (phase === 'telegraph') {
      this.events.push({
        type: 'anomalyArmed',
        zoneId: zone.id,
        kind: zone.kind,
        x: zone.x,
        y: zone.y,
        radiusPx: zone.radiusPx,
      });
    } else if (phase === 'active') {
      this.events.push({
        type: 'anomalyDischarged',
        zoneId: zone.id,
        kind: zone.kind,
        x: zone.x,
        y: zone.y,
        radiusPx: zone.radiusPx,
      });
      this.options.shake?.(SHAKE_INTENSITY, SHAKE_DURATION_MS);
    } else if (phase === 'cooldown') {
      this.events.push({
        type: 'anomalyCooldown',
        zoneId: zone.id,
        kind: zone.kind,
        x: zone.x,
        y: zone.y,
        radiusPx: zone.radiusPx,
      });
    }
  }

  private scaleDamage(target: Damageable, amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) {
      return 0;
    }
    const raw = this.options.targetDamageMultiplier?.(target) ?? 1;
    const multiplier =
      typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 1;
    return amount * multiplier;
  }

  private applyTick(zone: AnomalyZoneState): void {
    const spec: AnomalyDamageSpec = ANOMALY_DAMAGE[zone.kind];

    for (const actor of this.options.getActors()) {
      if (!actor.isAlive()) {
        continue;
      }
      const damage = this.scaleDamage(
        actor,
        anomalyDamageToPoint(zone, actor.center, spec),
      );
      if (damage <= 0) {
        continue;
      }
      const last = this.lastHitAt.get(actor.id) ?? Number.NEGATIVE_INFINITY;
      if (this.elapsedMs - last < this.minHitIntervalMs) {
        continue;
      }
      if (!this.options.damage.applyAnomalyDamage(actor, damage)) {
        continue;
      }

      this.lastHitAt.set(actor.id, this.elapsedMs);
      zone.hits += 1;

      const effects = this.options.effects;
      if (zone.kind === 'electric') {
        effects?.applySlow?.(
          actor,
          spec.slowDurationMs ?? 0,
          spec.slowFactor ?? 1,
        );
      } else {
        effects?.applyBurn?.(
          actor,
          spec.burnDurationMs ?? 0,
          spec.burnTickDamage ?? 0,
        );
      }

      this.events.push({
        type: 'anomalyHit',
        zoneId: zone.id,
        kind: zone.kind,
        targetId: actor.id,
        damage,
        x: actor.center.x,
        y: actor.center.y,
      });
    }
  }
}
