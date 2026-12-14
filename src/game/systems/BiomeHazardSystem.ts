/**
 * Sistema HEADLESS dos hazards exclusivos de bioma (WP2.3 — C2).
 *
 * Não importa Phaser em runtime: a cena injeta os atores, o caminho de dano
 * (`CombatSystem.applyExplosionDamage`), a resistência a gás do capacete, o
 * emissor de ruído (`NoiseSystem`) e o shake de câmera. A matemática pura vive
 * em `src/shared/biomeHazardMath.ts`; a renderização em
 * `src/game/entities/fx/biomeHazardView.ts`.
 *
 * Regras aplicadas:
 * - **broken_glass (mall):** só o jogador (`id === 'player'`) quebra/acessa os
 *   cacos. O primeiro contato quebra a peça UMA vez (ruído alto 900 px + dano 8
 *   + evento `glassShattered`); depois, caminhar/correr sobre os cacos gera
 *   ruído periódico (520 px correndo / 260 px andando) e ticks de dano leve.
 * - **electrified_water (metro):** ciclo `idle→telegraph→shock→cooldown`;
 *   durante `shock` aplica tick de 460 ms (acima dos 400 ms de i-frames) a
 *   jogador e inimigos, com lentidão opcional via porta `applySlow`.
 * - **toxic_gas (labs):** nuvem persistente com tick de 480 ms a jogador e
 *   inimigos; o dano é mitigado por `getGasResistance` (`× (1-r)`, zerado em
 *   `r >= 0.8`).
 *
 * Um gate por alvo (`minHitIntervalMs`, default 300 ms) evita que zonas
 * sobrepostas multipliquem o mesmo tick; o i-frame do combate continua sendo
 * o árbitro final (o port devolve `false` quando bloqueia).
 */
import type { FactionId } from '../../shared/combat';
import {
  BIOME_HAZARD_DAMAGE,
  BIOME_HAZARD_TUNING,
  GLASS_HAZARD_TUNING,
  WATER_HAZARD_CYCLE,
  biomeHazardFramePlan,
  gasDamageWithResistance,
  glassDamageForMotion,
  glassIsRunning,
  glassNoiseRadiusForSpeed,
  glassPhase,
  glassShatterDamage,
  hazardDamageToPoint,
  hazardLightPointFor,
  hazardLightPulse,
  hazardSfxCadenceMs,
  hazardSfxDue,
  hazardTickCount,
  hazardZoneDistance,
  waterHazardPhaseAt,
  type BiomeHazardDamageSpec,
  type BiomeHazardKind,
  type BiomeHazardLightPoint,
  type BiomeHazardPhase,
  type BiomeHazardZoneDefinition,
  type WaterHazardPhase,
} from '../../shared/biomeHazardMath';
import type { Damageable } from '../../shared/ports';

/** Porta de dano — na cena, `CombatSystem.applyExplosionDamage`. */
export type BiomeHazardDamageFn = (
  target: Damageable,
  amount: number,
  kind: BiomeHazardKind,
) => boolean;

/** Movimento do ator (para cacos de vidro). */
export interface BiomeHazardActorMotion {
  readonly grounded: boolean;
  /** Velocidade horizontal absoluta em px/s. */
  readonly speedPx: number;
  readonly crouching?: boolean;
}

export interface BiomeHazardSystemOptions {
  /** Alvos vivos do combate (jogador + inimigos). */
  readonly getActors: () => readonly Damageable[];
  readonly applyDamage: BiomeHazardDamageFn;
  /** Resistência a gás do alvo (0..1; default 0). */
  readonly getGasResistance?: (target: Damageable) => number;
  /** Emissor de ruído (`NoiseSystem.emit`). */
  readonly emitNoise?: (
    x: number,
    y: number,
    radiusPx: number,
    faction: FactionId,
  ) => void;
  readonly shake?: (intensity: number, durationMs: number) => void;
  /** Pausa de UI: quando `false`, o update congela tudo. */
  readonly isGameplayActive?: () => boolean;
  /** Movimento do ator; ausente/inválido = cacos não são acionados. */
  readonly getMotion?: (target: Damageable) => BiomeHazardActorMotion | null;
  /** Lentidão opcional da água eletrificada (paralisia curta). */
  readonly applySlow?: (
    target: Damageable,
    durationMs: number,
    factor: number,
  ) => void;
  /** Gate anti-stack entre zonas sobrepostas (default 300 ms). */
  readonly minHitIntervalMs?: number;
  /**
   * WP3.2: escala opcional do dano por alvo (talento `survival_resilience`
   * aplica ×0,75 apenas no jogador na cena). Ausente/inválido = ×1.
   */
  readonly targetDamageMultiplier?: (target: Damageable) => number;
}

/** Estado mutável de uma zona de hazard de bioma. */
export interface BiomeHazardZoneState extends BiomeHazardZoneDefinition {
  phase: BiomeHazardPhase;
  phaseElapsedMs: number;
  phaseRemainingMs: number;
  progress: number;
  index: number;
  cycleElapsedMs: number;
  tickAccumulatorMs: number;
  noiseAccumulatorMs: number;
  shattered: boolean;
  hits: number;
}

/** Snapshot imutável consumido pela view. */
export interface BiomeHazardViewZone {
  readonly id: string;
  readonly kind: BiomeHazardKind;
  readonly x: number;
  readonly y: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly radiusPx: number;
  readonly seed: number;
  readonly phase: BiomeHazardPhase;
  readonly progress: number;
  readonly alpha: number;
  readonly frame: number;
  readonly frameMs: number;
  readonly fps: number;
  readonly shattered: boolean;
}

/** Eventos pontuais drenados pela cena para FX/áudio. */
export type BiomeHazardEvent =
  | {
      readonly type: 'glassShattered';
      readonly zoneId: string;
      readonly kind: 'broken_glass';
      readonly x: number;
      readonly y: number;
      readonly widthPx: number;
      readonly heightPx: number;
      readonly radiusPx: number;
      readonly noiseRadiusPx: number;
    }
  | {
      readonly type: 'glassStepped';
      readonly zoneId: string;
      readonly kind: 'broken_glass';
      readonly x: number;
      readonly y: number;
      readonly running: boolean;
      readonly noiseRadiusPx: number;
    }
  | {
      readonly type: 'waterShock';
      readonly zoneId: string;
      readonly kind: 'electrified_water';
      readonly x: number;
      readonly y: number;
      readonly radiusPx: number;
    }
  | {
      readonly type: 'gasHiss';
      readonly zoneId: string;
      readonly kind: 'toxic_gas';
      readonly x: number;
      readonly y: number;
      readonly intensity: number;
    }
  | {
      readonly type: 'hazardHit';
      readonly zoneId: string;
      readonly kind: BiomeHazardKind;
      readonly targetId: string;
      readonly damage: number;
      readonly x: number;
      readonly y: number;
    };

const SHAKE_WATER_INTENSITY = 0.0022;
const SHAKE_WATER_MS = 90;
const SHAKE_GLASS_INTENSITY = 0.003;
const SHAKE_GLASS_MS = 110;
const DEFAULT_MIN_HIT_INTERVAL_MS = 300;

function clampDelta(deltaMs: number): number {
  if (!Number.isFinite(deltaMs)) {
    return 0;
  }
  return Math.min(500, Math.max(0, deltaMs));
}

function specForZone(zone: BiomeHazardZoneState): BiomeHazardDamageSpec {
  const base = BIOME_HAZARD_DAMAGE[zone.kind];
  return { ...base, radiusPx: zone.radiusPx };
}

function pointInsideZone(
  zone: BiomeHazardZoneState,
  point: { readonly x: number; readonly y: number },
  spec: BiomeHazardDamageSpec,
): boolean {
  const distance = hazardZoneDistance(zone, point, spec.verticalTolerancePx);
  return distance !== null && distance <= zone.radiusPx;
}

export class BiomeHazardSystem {
  private readonly options: BiomeHazardSystemOptions;
  private readonly zones: BiomeHazardZoneState[] = [];
  private readonly events: BiomeHazardEvent[] = [];
  private readonly lastHitAt = new Map<string, number>();
  private readonly minHitIntervalMs: number;
  private elapsedMs = 0;
  private lastGasHissAt = -Infinity;
  private destroyed = false;

  constructor(options: BiomeHazardSystemOptions) {
    this.options = options;
    this.minHitIntervalMs =
      typeof options.minHitIntervalMs === 'number' &&
      Number.isFinite(options.minHitIntervalMs)
        ? Math.max(0, options.minHitIntervalMs)
        : DEFAULT_MIN_HIT_INTERVAL_MS;
  }

  /** Registra uma zona; devolve `null` em duplicata/dados inválidos. */
  addZone(definition: BiomeHazardZoneDefinition): BiomeHazardZoneState | null {
    if (
      this.destroyed ||
      !Number.isFinite(definition.x) ||
      !Number.isFinite(definition.y) ||
      !Number.isFinite(definition.widthPx) ||
      !Number.isFinite(definition.heightPx) ||
      !Number.isFinite(definition.radiusPx) ||
      definition.radiusPx <= 0 ||
      definition.widthPx <= 0 ||
      definition.heightPx <= 0
    ) {
      return null;
    }
    if (this.zones.some((zone) => zone.id === definition.id)) {
      return null;
    }

    const seed = Number.isFinite(definition.seed) ? definition.seed : 0;
    const offsetBase = Number.isFinite(definition.phaseOffsetMs)
      ? definition.phaseOffsetMs
      : 0;

    let phase: BiomeHazardPhase;
    let phaseElapsedMs = 0;
    let phaseRemainingMs = 0;
    let progress = 0;
    let index = 0;
    let cycleElapsedMs = 0;
    let phaseOffsetMs = 0;

    if (definition.kind === 'electrified_water') {
      phaseOffsetMs = Math.max(0, offsetBase);
      const initial = waterHazardPhaseAt(phaseOffsetMs);
      phase = initial.phase;
      phaseElapsedMs = initial.phaseElapsedMs;
      phaseRemainingMs = initial.phaseRemainingMs;
      progress = initial.progress;
      index = initial.index;
      cycleElapsedMs = initial.cycleElapsedMs;
    } else if (definition.kind === 'broken_glass') {
      phase = glassPhase(false);
    } else {
      phase = 'persistent';
    }

    const zone: BiomeHazardZoneState = {
      ...definition,
      seed,
      phaseOffsetMs,
      phase,
      phaseElapsedMs,
      phaseRemainingMs,
      progress,
      index,
      cycleElapsedMs,
      tickAccumulatorMs: 0,
      noiseAccumulatorMs: 0,
      shattered: false,
      hits: 0,
    };
    this.zones.push(zone);
    return zone;
  }

  getZones(): readonly BiomeHazardZoneState[] {
    return this.zones;
  }

  getElapsedMs(): number {
    return this.elapsedMs;
  }

  /** Pontos de luz consumidos pelo provider `getBiomeHazardPoints`. */
  getLightPoints(): readonly BiomeHazardLightPoint[] {
    const points: BiomeHazardLightPoint[] = [];
    for (const zone of this.zones) {
      const alpha =
        zone.kind === 'electrified_water'
          ? hazardLightPointFor(
              {
                id: zone.id,
                kind: zone.kind,
                x: zone.x,
                y: zone.y,
                seed: zone.seed,
                phase: zone.phase as WaterHazardPhase,
                progress: zone.progress,
              },
              this.elapsedMs,
            )
          : hazardLightPointFor(
              {
                id: zone.id,
                kind: zone.kind,
                x: zone.x,
                y: zone.y,
                seed: zone.seed,
                shattered: zone.shattered,
              },
              this.elapsedMs,
            );
      if (alpha.alpha <= 0) {
        continue;
      }
      points.push(alpha);
    }
    return points;
  }

  /** Snapshots com frame do loop (~8 FPS) já resolvido para a view. */
  getViewZones(): readonly BiomeHazardViewZone[] {
    return this.zones.map((zone) => {
      const frames =
        zone.kind === 'broken_glass'
          ? 1
          : BIOME_HAZARD_TUNING.frameCount;
      const plan = biomeHazardFramePlan(zone.seed, this.elapsedMs, frames);
      let alpha: number;
      if (zone.kind === 'electrified_water') {
        alpha = hazardLightPointFor(
          {
            id: zone.id,
            kind: zone.kind,
            x: zone.x,
            y: zone.y,
            seed: zone.seed,
            phase: zone.phase as WaterHazardPhase,
            progress: zone.progress,
          },
          this.elapsedMs,
        ).alpha;
      } else if (zone.kind === 'toxic_gas') {
        alpha = Math.min(1, 0.82 * hazardLightPulse(zone.seed, this.elapsedMs));
      } else {
        alpha = zone.shattered ? 0.62 : 0.86;
      }

      return {
        id: zone.id,
        kind: zone.kind,
        x: zone.x,
        y: zone.y,
        widthPx: zone.widthPx,
        heightPx: zone.heightPx,
        radiusPx: zone.radiusPx,
        seed: zone.seed,
        phase: zone.phase,
        progress: zone.progress,
        alpha,
        frame: plan.frame,
        frameMs: plan.frameMs,
        fps: plan.fps,
        shattered: zone.shattered,
      };
    });
  }

  drainEvents(): readonly BiomeHazardEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    return this.events.splice(0, this.events.length);
  }

  /** Avança ciclos, ticks de dano, ruído e eventos. Pausa congela tudo. */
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
      if (zone.kind === 'electrified_water') {
        this.updateWaterZone(zone, delta);
      } else if (zone.kind === 'toxic_gas') {
        this.updateGasZone(zone, delta);
      } else {
        this.updateGlassZone(zone, delta);
      }
    }

    this.updateGasHiss();
  }

  clear(): void {
    this.zones.length = 0;
    this.events.length = 0;
    this.lastHitAt.clear();
    this.elapsedMs = 0;
    this.lastGasHissAt = -Infinity;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clear();
  }

  /* ---------------------------------------------------------------------- */
  /* Água eletrificada                                                       */
  /* ---------------------------------------------------------------------- */

  private updateWaterZone(zone: BiomeHazardZoneState, delta: number): void {
    const next = waterHazardPhaseAt(this.elapsedMs + zone.phaseOffsetMs);
    const changed = next.index !== zone.index;
    const prevPhase = zone.phase;

    if (changed) {
      if (next.phase === 'shock' && prevPhase !== 'shock') {
        this.events.push({
          type: 'waterShock',
          zoneId: zone.id,
          kind: 'electrified_water',
          x: zone.x,
          y: zone.y,
          radiusPx: zone.radiusPx,
        });
        this.options.shake?.(SHAKE_WATER_INTENSITY, SHAKE_WATER_MS);
      }
      zone.tickAccumulatorMs = next.phase === 'shock' ? next.phaseElapsedMs : 0;
    } else if (next.phase === 'shock') {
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

    if (next.phase !== 'shock') {
      return;
    }

    const spec = specForZone(zone);
    const { ticks, remainderMs } = hazardTickCount(
      zone.tickAccumulatorMs,
      WATER_HAZARD_CYCLE.tickMs,
    );
    zone.tickAccumulatorMs = remainderMs;
    for (let index = 0; index < ticks; index += 1) {
      this.applyWaterTick(zone, spec);
    }
  }

  private applyWaterTick(
    zone: BiomeHazardZoneState,
    spec: BiomeHazardDamageSpec,
  ): void {
    for (const actor of this.options.getActors()) {
      if (!actor.isAlive()) {
        continue;
      }
      const damage = this.scaleDamage(
        actor,
        hazardDamageToPoint(zone, actor.center, spec),
      );
      if (damage <= 0) {
        continue;
      }
      if (!this.canHit(actor.id)) {
        continue;
      }
      if (!this.options.applyDamage(actor, damage, 'electrified_water')) {
        continue;
      }

      this.lastHitAt.set(actor.id, this.elapsedMs);
      zone.hits += 1;
      this.options.applySlow?.(
        actor,
        spec.slowDurationMs ?? 0,
        spec.slowFactor ?? 1,
      );
      this.events.push({
        type: 'hazardHit',
        zoneId: zone.id,
        kind: 'electrified_water',
        targetId: actor.id,
        damage,
        x: actor.center.x,
        y: actor.center.y,
      });
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Gás tóxico                                                              */
  /* ---------------------------------------------------------------------- */

  private updateGasZone(zone: BiomeHazardZoneState, delta: number): void {
    const spec = specForZone(zone);
    zone.tickAccumulatorMs += delta;
    const { ticks, remainderMs } = hazardTickCount(
      zone.tickAccumulatorMs,
      spec.tickMs,
    );
    zone.tickAccumulatorMs = remainderMs;
    for (let index = 0; index < ticks; index += 1) {
      this.applyGasTick(zone, spec);
    }
  }

  private applyGasTick(
    zone: BiomeHazardZoneState,
    spec: BiomeHazardDamageSpec,
  ): void {
    for (const actor of this.options.getActors()) {
      if (!actor.isAlive()) {
        continue;
      }
      const base = hazardDamageToPoint(zone, actor.center, spec);
      if (base <= 0) {
        continue;
      }
      const resistance = this.options.getGasResistance?.(actor) ?? 0;
      const damage = this.scaleDamage(
        actor,
        gasDamageWithResistance(base, resistance),
      );
      if (damage <= 0) {
        continue;
      }
      if (!this.canHit(actor.id)) {
        continue;
      }
      if (!this.options.applyDamage(actor, damage, 'toxic_gas')) {
        continue;
      }

      this.lastHitAt.set(actor.id, this.elapsedMs);
      zone.hits += 1;
      this.events.push({
        type: 'hazardHit',
        zoneId: zone.id,
        kind: 'toxic_gas',
        targetId: actor.id,
        damage,
        x: actor.center.x,
        y: actor.center.y,
      });
    }
  }

  private updateGasHiss(): void {
    const cadence = hazardSfxCadenceMs('gas_hiss');
    if (!hazardSfxDue(this.lastGasHissAt, this.elapsedMs, cadence)) {
      return;
    }

    let source: BiomeHazardZoneState | null = null;
    let exposedActors = 0;
    const actors = this.options.getActors().filter((actor) => actor.isAlive());
    for (const zone of this.zones) {
      if (zone.kind !== 'toxic_gas') {
        continue;
      }
      const spec = specForZone(zone);
      for (const actor of actors) {
        if (pointInsideZone(zone, actor.center, spec)) {
          source = source ?? zone;
          exposedActors += 1;
        }
      }
    }
    if (!source) {
      return;
    }

    this.lastGasHissAt = this.elapsedMs;
    this.events.push({
      type: 'gasHiss',
      zoneId: source.id,
      kind: 'toxic_gas',
      x: source.x,
      y: source.y,
      intensity: Math.min(1, 0.55 + 0.25 * exposedActors),
    });
  }

  /* ---------------------------------------------------------------------- */
  /* Cacos de vidro                                                          */
  /* ---------------------------------------------------------------------- */

  private updateGlassZone(zone: BiomeHazardZoneState, delta: number): void {
    const spec = specForZone(zone);
    const player = this.options
      .getActors()
      .find((actor) => actor.id === 'player' && actor.isAlive());
    if (!player) {
      zone.tickAccumulatorMs = 0;
      zone.noiseAccumulatorMs = 0;
      return;
    }

    const motion = this.options.getMotion?.(player) ?? null;
    if (!motion || !motion.grounded) {
      zone.tickAccumulatorMs = 0;
      zone.noiseAccumulatorMs = 0;
      return;
    }
    if (!pointInsideZone(zone, player.center, spec)) {
      zone.tickAccumulatorMs = 0;
      zone.noiseAccumulatorMs = 0;
      return;
    }

    const speed = Math.abs(
      Number.isFinite(motion.speedPx) ? motion.speedPx : 0,
    );
    const crouching = motion.crouching === true;

    if (!zone.shattered) {
      zone.shattered = true;
      zone.phase = glassPhase(true);
      zone.progress = 1;
      zone.tickAccumulatorMs = 0;
      zone.noiseAccumulatorMs = 0;

      this.options.emitNoise?.(
        zone.x,
        zone.y,
        GLASS_HAZARD_TUNING.shatterNoiseRadiusPx,
        player.faction,
      );
      this.events.push({
        type: 'glassShattered',
        zoneId: zone.id,
        kind: 'broken_glass',
        x: zone.x,
        y: zone.y,
        widthPx: zone.widthPx,
        heightPx: zone.heightPx,
        radiusPx: zone.radiusPx,
        noiseRadiusPx: GLASS_HAZARD_TUNING.shatterNoiseRadiusPx,
      });
      this.options.shake?.(SHAKE_GLASS_INTENSITY, SHAKE_GLASS_MS);

      if (this.canHit(player.id)) {
        const damage = this.scaleDamage(player, glassShatterDamage());
        if (damage > 0 && this.options.applyDamage(player, damage, 'broken_glass')) {
          this.lastHitAt.set(player.id, this.elapsedMs);
          zone.hits += 1;
          this.events.push({
            type: 'hazardHit',
            zoneId: zone.id,
            kind: 'broken_glass',
            targetId: player.id,
            damage,
            x: player.center.x,
            y: player.center.y,
          });
        }
      }
      return;
    }

    if (speed < GLASS_HAZARD_TUNING.minMoveSpeedPxPerSec) {
      zone.noiseAccumulatorMs = 0;
      return;
    }

    const running = !crouching && glassIsRunning(speed);
    zone.noiseAccumulatorMs += delta;
    while (zone.noiseAccumulatorMs >= GLASS_HAZARD_TUNING.noiseCadenceMs) {
      zone.noiseAccumulatorMs -= GLASS_HAZARD_TUNING.noiseCadenceMs;
      const noiseRadiusPx = glassNoiseRadiusForSpeed(speed, crouching);
      this.options.emitNoise?.(
        zone.x,
        zone.y,
        noiseRadiusPx,
        player.faction,
      );
      this.events.push({
        type: 'glassStepped',
        zoneId: zone.id,
        kind: 'broken_glass',
        x: zone.x,
        y: zone.y,
        running,
        noiseRadiusPx,
      });
    }

    zone.tickAccumulatorMs += delta;
    const { ticks, remainderMs } = hazardTickCount(
      zone.tickAccumulatorMs,
      spec.tickMs,
    );
    zone.tickAccumulatorMs = remainderMs;
    for (let index = 0; index < ticks; index += 1) {
      if (!this.canHit(player.id)) {
        continue;
      }
      const tickSpec: BiomeHazardDamageSpec = {
        ...spec,
        tickDamage: glassDamageForMotion(speed, crouching),
      };
      const damage = this.scaleDamage(
        player,
        hazardDamageToPoint(zone, player.center, tickSpec),
      );
      if (damage <= 0) {
        continue;
      }
      if (!this.options.applyDamage(player, damage, 'broken_glass')) {
        continue;
      }
      this.lastHitAt.set(player.id, this.elapsedMs);
      zone.hits += 1;
      this.events.push({
        type: 'hazardHit',
        zoneId: zone.id,
        kind: 'broken_glass',
        targetId: player.id,
        damage,
        x: player.center.x,
        y: player.center.y,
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

  private canHit(targetId: string): boolean {
    const last = this.lastHitAt.get(targetId) ?? Number.NEGATIVE_INFINITY;
    return this.elapsedMs - last >= this.minHitIntervalMs;
  }
}
