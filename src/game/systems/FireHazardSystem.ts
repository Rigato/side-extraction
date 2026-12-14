/**
 * Ambiente reativo e inflamável (WP0.3, estilo *Noita*).
 *
 * O sistema é o dono do estado de **barris explosivos**, **poças de óleo** e
 * **zonas de fogo**; a matemática fica em `src/shared/fireMath.ts` (pura) e a
 * renderização em `src/game/entities/fx/fireHazardView.ts`.
 *
 * Integrações (nenhum pipeline de dano duplicado):
 * - projéteis → `hitBarrel(id, damage)` via `ProjectileSystem.onTargetHit`;
 * - explosões → os barris expõem adaptadores `Damageable` em
 *   `getExplosionTargets()`, então a granada e o próprio barril passam pelo
 *   `ExplosionSystem`/`CombatSystem` existentes;
 * - dano contínuo → `FireDamagePort` (na cena: `CombatSystem.applyExplosionDamage`)
 *   aplica armadura, `combat:hit` e morte pelo mesmo caminho do combate;
 * - detonação → `explode` (na cena: `ExplosionSystem.detonatePoint`) resolve
 *   dano radial, frágeis, ruído e `combat:explosion` (clarão âmbar na luz).
 *
 * O sistema NÃO importa Phaser em runtime: a cena/view é injetada por portas e
 * o módulo roda headless no Vitest.
 */
import type { FactionId } from '../../shared/combat';
import type { ExplosionSpec } from '../../shared/explosionMath';
import {
  BARREL_EXPLOSION,
  BARREL_EXPLOSION_FX,
  BARREL_HP,
  FIRE_DAMAGE_SPEC,
  FIRE_TUNING,
  chainDelayMs,
  fireDamageToPoint,
  fireLifecycleAlpha,
  fireLightPulse,
  fireSpreadRadiusForPool,
  fireTickCount,
  oilBurnDurationMs,
  oilIgnitionDelayMs,
  withinRadius,
  type FireDamageSpec,
} from '../../shared/fireMath';
import { gameBus, type GameBus } from '../../shared/gameBus';
import type { Damageable } from '../../shared/ports';
import type { Vec2 } from '../../shared/state';

/** Aplica dano contínuo por um caminho de combate já existente. */
export interface FireDamagePort {
  applyFireDamage(target: Damageable, amount: number): boolean;
}

/**
 * Resolve uma explosão pontual. Na cena: `ExplosionSystem.detonatePoint`
 * (dano radial + frágeis + ruído + `combat:explosion`). Devolve os ids de
 * sólidos frágeis destruídos para a cena sincronizar os blockers de visão.
 */
export type FireExplosionPort = (
  center: Vec2,
  spec: ExplosionSpec,
  faction: FactionId,
) => readonly string[] | void;

/** Estado mutável de um barril explosivo. */
export interface FireBarrelState {
  readonly id: string;
  readonly roomId: string;
  /** Centro horizontal do barril (px de mundo). */
  readonly x: number;
  /** Base do barril no piso (px de mundo). */
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly maxHp: number;
  hp: number;
  status: FireBarrelStatus;
  /** Contagem regressiva até detonar; `null` quando não agendado. */
  fuseMs: number | null;
}

export type FireBarrelStatus = 'idle' | 'triggered' | 'destroyed';

/** Definição de barril vinda do planejamento puro de `roomProps`. */
export interface FireBarrelDefinition {
  readonly id: string;
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly hp?: number;
}

/** Estado mutável de uma poça de óleo. */
export interface FireOilPoolState {
  readonly id: string;
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly burnDurationMs: number;
  burning: boolean;
  /** Poça já consumida pelo fogo: não reacende (evita loop entre vizinhas). */
  spent: boolean;
  /** Contagem regressiva até incendiar após um impacto; `null` = apagada. */
  pendingIgniteMs: number | null;
}

/** Definição de poça de óleo vinda de `roomProps`. */
export interface FireOilPoolDefinition {
  readonly id: string;
  readonly roomId: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}

export type FireZoneKind = 'barrel' | 'oil' | 'ambient';

/** Zona de fogo ativa (piso + raio + timer de tick). */
export interface FireZoneState {
  readonly id: string;
  /** Id do barril/poça que originou a zona (para apagar a poça ao fim). */
  readonly sourceId: string;
  readonly kind: FireZoneKind;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
  readonly tickDamage: number;
  readonly tickMs: number;
  readonly seed: number;
  readonly totalMs: number;
  remainingMs: number;
  tickAccumulatorMs: number;
}

/** Ponto de luz âmbar consumido pelo `LightingSystem`. */
export interface FireLightPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Intensidade oscilante (0,82–1) multiplicada pelo fade de vida. */
  readonly alpha: number;
}

/** Eventos pontuais drenados pela cena para FX/som (sem novo evento no bus). */
export type FireHazardEvent =
  | {
      readonly type: 'barrelExploded';
      readonly barrelId: string;
      readonly x: number;
      readonly y: number;
      readonly radiusPx: number;
      /** Frágeis derrubados pela explosão (mesmo pipeline da granada). */
      readonly destroyedSolidIds: readonly string[];
    }
  | {
      readonly type: 'oilIgnited';
      readonly oilId: string;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: 'fireEnded';
      readonly zoneId: string;
      readonly sourceId: string;
      readonly kind: FireZoneKind;
    };

/** Alvo de projétil estruturalmente compatível com `ProjectileTarget`. */
export interface FireBarrelProjectileTarget {
  readonly id: string;
  readonly faction: FactionId;
  /** Tabulação sempre verdadeira: o barril é cenário, não uma facção. */
  readonly neutral: true;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FireHazardSystemOptions {
  /** Alvos vivos do combate (jogador + inimigos). */
  readonly getActors: () => readonly Damageable[];
  readonly damage: FireDamagePort;
  readonly explode?: FireExplosionPort;
  readonly bus?: Pick<GameBus, 'emit'>;
  readonly shake?: (intensity: number, durationMs: number) => void;
  /** Default: `FIRE_DAMAGE_SPEC`. */
  readonly spec?: FireDamageSpec;
  /**
   * WP3.2: escala opcional do dano por alvo (talento `survival_resilience`
   * aplica ×0,75 apenas no jogador na cena). Ausente/inválido = ×1.
   */
  readonly targetDamageMultiplier?: (target: Damageable) => number;
}

/** Detonação atribuída ao ambiente (ruído investigado por todos). */
const ENVIRONMENT_FACTION: FactionId = 'player';

export class FireHazardSystem {
  private readonly options: FireHazardSystemOptions;
  private readonly bus: Pick<GameBus, 'emit'>;
  private readonly spec: FireDamageSpec;
  private readonly barrels: FireBarrelState[] = [];
  private readonly oils: FireOilPoolState[] = [];
  private zones: FireZoneState[] = [];
  private readonly events: FireHazardEvent[] = [];
  private elapsedMs = 0;
  private nextZoneId = 0;
  private destroyed = false;

  constructor(options: FireHazardSystemOptions) {
    this.options = options;
    this.bus = options.bus ?? gameBus;
    this.spec = options.spec ?? FIRE_DAMAGE_SPEC;
  }

  addBarrel(definition: FireBarrelDefinition): FireBarrelState | null {
    if (this.destroyed || !Number.isFinite(definition.x) || !Number.isFinite(definition.y)) {
      return null;
    }
    if (this.barrels.some((barrel) => barrel.id === definition.id)) {
      return null;
    }

    const hp =
      definition.hp !== undefined && Number.isFinite(definition.hp) && definition.hp > 0
        ? definition.hp
        : BARREL_HP;
    const barrel: FireBarrelState = {
      id: definition.id,
      roomId: definition.roomId,
      x: definition.x,
      y: definition.y,
      width: Math.max(1, definition.width),
      height: Math.max(1, definition.height),
      seed: definition.seed,
      maxHp: hp,
      hp,
      status: 'idle',
      fuseMs: null,
    };
    this.barrels.push(barrel);
    return barrel;
  }

  addOilPool(definition: FireOilPoolDefinition): FireOilPoolState | null {
    if (this.destroyed || !Number.isFinite(definition.x) || !Number.isFinite(definition.y)) {
      return null;
    }
    if (this.oils.some((oil) => oil.id === definition.id)) {
      return null;
    }

    const oil: FireOilPoolState = {
      id: definition.id,
      roomId: definition.roomId,
      x: definition.x,
      y: definition.y,
      width: Math.max(1, definition.width),
      height: Math.max(1, definition.height),
      seed: definition.seed,
      burnDurationMs: oilBurnDurationMs(definition.seed),
      burning: false,
      spent: false,
      pendingIgniteMs: null,
    };
    this.oils.push(oil);
    return oil;
  }

  getBarrels(): readonly FireBarrelState[] {
    return this.barrels;
  }

  getOilPools(): readonly FireOilPoolState[] {
    return this.oils;
  }

  getFireZones(): readonly FireZoneState[] {
    return this.zones;
  }

  /**
   * Intensidade normalizada do incêndio (0 = apagado, 1 = 3+ focos).
   * A cena publica em `audio:fire` para o crepitar procedural; o `AudioSystem`
   * faz o gate de tempo e sorteia a variação de cada estalo.
   */
  getFireIntensity(): number {
    if (this.zones.length === 0) {
      return 0;
    }
    return Math.min(1, this.zones.length / 3);
  }

  getElapsedMs(): number {
    return this.elapsedMs;
  }

  /** Pontos de luz âmbar oscilantes (consumidos pelo `LightingSystem`). */
  getLightPoints(): readonly FireLightPoint[] {
    const points: FireLightPoint[] = [];
    for (const zone of this.zones) {
      const pulse = fireLightPulse(zone.seed, this.elapsedMs);
      const life = fireLifecycleAlpha(zone.remainingMs, zone.totalMs);
      const alpha = pulse * life;
      if (alpha <= 0) {
        continue;
      }
      points.push({
        id: `fire-${zone.id}`,
        x: zone.x,
        y: zone.y - 18,
        alpha,
      });
    }
    return points;
  }

  /**
   * AABBs dos barris vivos para a varredura de projéteis. `neutral: true`
   * fura o filtro de facção do `ProjectileSystem` (a bala de qualquer facção
   * estraga o barril).
   */
  getProjectileTargets(): readonly FireBarrelProjectileTarget[] {
    const targets: FireBarrelProjectileTarget[] = [];
    for (const barrel of this.barrels) {
      if (barrel.status === 'destroyed') {
        continue;
      }
      targets.push({
        id: barrel.id,
        faction: 'corporate',
        neutral: true,
        x: barrel.x - barrel.width / 2,
        y: barrel.y - barrel.height,
        width: barrel.width,
        height: barrel.height,
      });
    }
    return targets;
  }

  /** Adaptadores `Damageable` para o `ExplosionSystem` (granada/barril). */
  getExplosionTargets(): readonly Damageable[] {
    const targets: Damageable[] = [];
    for (const barrel of this.barrels) {
      if (barrel.status === 'destroyed') {
        continue;
      }
      targets.push(this.makeBarrelDamageable(barrel));
    }
    return targets;
  }

  /** Dano de projétil/fogo em um barril. `false` = id desconhecido. */
  hitBarrel(id: string, damage: number): boolean {
    const barrel = this.barrels.find((candidate) => candidate.id === id);
    if (!barrel) {
      return false;
    }
    if (barrel.status === 'destroyed' || !Number.isFinite(damage) || damage <= 0) {
      return true;
    }

    barrel.hp = Math.max(0, barrel.hp - damage);
    if (barrel.hp <= 0) {
      this.triggerBarrel(barrel, 0);
    }
    return true;
  }

  /**
   * Incendeia poças dentro do raio (explosão/fogo). Cada poça recebe um
   * pequeno atraso determinístico para a propagação ser legível. Devolve
   * quantas poças foram agendadas.
   */
  igniteOilAt(center: Vec2, radiusPx: number): number {
    if (!Number.isFinite(radiusPx) || radiusPx < 0) {
      return 0;
    }

    let ignited = 0;
    for (const oil of this.oils) {
      if (oil.spent || oil.burning || oil.pendingIgniteMs !== null) {
        continue;
      }
      const reach = radiusPx + oil.width / 2;
      if (!withinRadius(center, { x: oil.x, y: oil.y }, reach)) {
        continue;
      }
      oil.pendingIgniteMs = oilIgnitionDelayMs(oil.seed);
      ignited += 1;
    }
    return ignited;
  }

  /**
   * Reação a uma explosão qualquer (granada/barril): incendeia óleo. O dano
   * dos barris já chega pelos adaptadores de `getExplosionTargets`.
   */
  handleExplosion(center: Vec2, radiusPx: number): void {
    if (this.destroyed) {
      return;
    }
    this.igniteOilAt(center, radiusPx);
  }

  /** Avança fusíveis, queima, ticks de dano, propagação e luz. */
  update(deltaMs: number): void {
    if (this.destroyed) {
      return;
    }

    const delta = Number.isFinite(deltaMs) ? Math.min(Math.max(0, deltaMs), 500) : 0;
    this.elapsedMs += delta;

    // 1) Fusíveis da cadeia (agendados com atraso determinístico).
    for (const barrel of this.barrels) {
      if (barrel.status !== 'triggered' || barrel.fuseMs === null) {
        continue;
      }
      barrel.fuseMs -= delta;
      if (barrel.fuseMs <= 0) {
        this.detonateBarrel(barrel);
      }
    }

    // 2) Poças agendadas pegam fogo.
    for (const oil of this.oils) {
      if (oil.pendingIgniteMs === null) {
        continue;
      }
      oil.pendingIgniteMs -= delta;
      if (oil.pendingIgniteMs <= 0) {
        oil.pendingIgniteMs = null;
        this.startOilFire(oil);
      }
    }

    // 3) Vida das zonas + ticks de dano/propagação.
    const survivors: FireZoneState[] = [];
    for (const zone of this.zones) {
      zone.remainingMs -= delta;
      if (zone.remainingMs <= 0) {
        this.endZone(zone);
        continue;
      }

      zone.tickAccumulatorMs += delta;
      const { ticks, remainderMs } = fireTickCount(zone.tickAccumulatorMs, zone.tickMs);
      zone.tickAccumulatorMs = remainderMs;
      for (let index = 0; index < ticks; index += 1) {
        this.applyFireTick(zone);
      }

      survivors.push(zone);
    }
    this.zones = survivors;
  }

  /** Drena eventos pontuais para a cena criar FX/som. */
  drainEvents(): readonly FireHazardEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    const drained = this.events.splice(0, this.events.length);
    return drained;
  }

  /** Reset sem destruir a instância (restart de cena). */
  clear(): void {
    for (const barrel of this.barrels) {
      barrel.status = 'destroyed';
      barrel.fuseMs = null;
    }
    for (const oil of this.oils) {
      oil.burning = false;
      oil.pendingIgniteMs = null;
    }
    this.barrels.length = 0;
    this.oils.length = 0;
    this.zones = [];
    this.events.length = 0;
    this.elapsedMs = 0;
    this.nextZoneId = 0;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clear();
  }

  /* ---------------------------------------------------------------------- */

  private triggerBarrel(barrel: FireBarrelState, delayMs: number): void {
    if (barrel.status !== 'idle') {
      return;
    }
    barrel.status = 'triggered';
    barrel.fuseMs = Math.max(0, delayMs);
  }

  private detonateBarrel(barrel: FireBarrelState): void {
    if (barrel.status === 'destroyed') {
      return;
    }

    barrel.status = 'destroyed';
    barrel.fuseMs = null;
    barrel.hp = 0;

    const center: Vec2 = { x: barrel.x, y: barrel.y };

    // Fogo residual no chão em volta do barril.
    this.addZone({
      kind: 'barrel',
      sourceId: barrel.id,
      x: barrel.x,
      y: barrel.y,
      radiusPx: FIRE_TUNING.barrelFireRadiusPx,
      totalMs: FIRE_TUNING.barrelFireDurationMs,
      seed: barrel.seed,
    });

    // Óleo adjacente pega fogo pela explosão.
    this.igniteOilAt(center, BARREL_EXPLOSION.radiusPx);

    // Reação em cadeia: vizinhos são agendados com atraso 180–250 ms.
    let chainIndex = 0;
    for (const other of this.barrels) {
      if (other === barrel || other.status !== 'idle') {
        continue;
      }
      const otherCenter: Vec2 = { x: other.x, y: other.y - other.height / 2 };
      if (!withinRadius(center, otherCenter, FIRE_TUNING.chainRadiusPx)) {
        continue;
      }
      this.triggerBarrel(other, chainDelayMs(other.seed, chainIndex));
      chainIndex += 1;
    }

    // Dano radial/evento de luz/ruído pelo pipeline de explosão existente.
    const destroyedSolidIds = this.explodeAt(center, BARREL_EXPLOSION);
    this.options.shake?.(
      BARREL_EXPLOSION_FX.shakeIntensity,
      BARREL_EXPLOSION_FX.shakeDurationMs,
    );

    this.events.push({
      type: 'barrelExploded',
      barrelId: barrel.id,
      x: center.x,
      y: center.y,
      radiusPx: BARREL_EXPLOSION.radiusPx,
      destroyedSolidIds,
    });
  }

  private explodeAt(center: Vec2, spec: ExplosionSpec): readonly string[] {
    if (this.options.explode) {
      return this.options.explode(center, spec, ENVIRONMENT_FACTION) ?? [];
    }

    // Fallback headless: mesmo modelo radial, sem frágeis/ruído (a cena sempre
    // injeta `explode`; os testes usam este caminho para validar a cadeia).
    this.bus.emit('combat:explosion', {
      x: center.x,
      y: center.y,
      radiusPx: spec.radiusPx,
    });

    for (const actor of this.options.getActors()) {
      if (!actor.isAlive()) {
        continue;
      }
      const distance = Math.hypot(actor.center.x - center.x, actor.center.y - center.y);
      if (distance >= spec.radiusPx) {
        continue;
      }
      const damage = this.scaleDamage(
        actor,
        spec.damage * (1 - distance / spec.radiusPx),
      );
      if (damage > 0) {
        this.options.damage.applyFireDamage(actor, damage);
      }
    }

    for (const other of this.barrels) {
      if (other.status === 'destroyed') {
        continue;
      }
      const otherCenter: Vec2 = { x: other.x, y: other.y - other.height / 2 };
      const distance = Math.hypot(otherCenter.x - center.x, otherCenter.y - center.y);
      if (distance >= spec.radiusPx) {
        continue;
      }
      this.hitBarrel(other.id, spec.damage * (1 - distance / spec.radiusPx));
    }

    return [];
  }

  private startOilFire(oil: FireOilPoolState): void {
    const zone = this.addZone({
      kind: 'oil',
      sourceId: oil.id,
      x: oil.x,
      y: oil.y,
      radiusPx: fireSpreadRadiusForPool(oil.width),
      totalMs: oil.burnDurationMs,
      seed: oil.seed,
    });
    if (!zone) {
      return;
    }

    oil.burning = true;
    this.events.push({
      type: 'oilIgnited',
      oilId: oil.id,
      x: oil.x,
      y: oil.y,
    });
  }

  private addZone(definition: {
    readonly kind: FireZoneKind;
    readonly sourceId: string;
    readonly x: number;
    readonly y: number;
    readonly radiusPx: number;
    readonly totalMs: number;
    readonly seed: number;
  }): FireZoneState | null {
    if (this.zones.length >= FIRE_TUNING.maxZones) {
      return null;
    }

    const totalMs = Math.max(1, definition.totalMs);
    const zone: FireZoneState = {
      id: `${definition.kind}-${definition.sourceId}-${this.nextZoneId++}`,
      sourceId: definition.sourceId,
      kind: definition.kind,
      x: definition.x,
      y: definition.y,
      radiusPx: Math.max(1, definition.radiusPx),
      tickDamage: this.spec.tickDamage,
      tickMs: FIRE_TUNING.tickMs,
      seed: definition.seed,
      totalMs,
      remainingMs: totalMs,
      tickAccumulatorMs: 0,
    };
    this.zones.push(zone);
    return zone;
  }

  private endZone(zone: FireZoneState): void {
    if (zone.kind === 'oil') {
      const oil = this.oils.find((candidate) => candidate.id === zone.sourceId);
      if (oil) {
        oil.burning = false;
        oil.spent = true;
      }
    }

    this.events.push({
      type: 'fireEnded',
      zoneId: zone.id,
      sourceId: zone.sourceId,
      kind: zone.kind,
    });
  }

  private applyFireTick(zone: FireZoneState): void {
    const spec: FireDamageSpec = {
      tickDamage: zone.tickDamage,
      radiusPx: zone.radiusPx,
      verticalTolerancePx: this.spec.verticalTolerancePx,
    };

    for (const actor of this.options.getActors()) {
      if (!actor.isAlive()) {
        continue;
      }
      const damage = this.scaleDamage(
        actor,
        fireDamageToPoint(zone, actor.center, spec),
      );
      if (damage > 0) {
        this.options.damage.applyFireDamage(actor, damage);
      }
    }

    for (const barrel of this.barrels) {
      if (barrel.status === 'destroyed') {
        continue;
      }
      const center: Vec2 = { x: barrel.x, y: barrel.y - barrel.height / 2 };
      const damage = fireDamageToPoint(zone, center, spec);
      if (damage > 0) {
        this.hitBarrel(barrel.id, damage);
      }
    }

    // Fogo propaga para poças sobrepostas/adjacentes.
    this.igniteOilAt(zone, zone.radiusPx);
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

  private makeBarrelDamageable(barrel: FireBarrelState): Damageable {
    const system = this;
    return {
      id: barrel.id,
      faction: 'corporate',
      get center(): Vec2 {
        return { x: barrel.x, y: barrel.y - barrel.height / 2 };
      },
      takeDamage(amount: number): void {
        system.hitBarrel(barrel.id, amount);
      },
      isAlive(): boolean {
        return barrel.status !== 'destroyed';
      },
    };
  }
}
