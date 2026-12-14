/**
 * Sistema de granadas e explosões da v0.4 (D3/D4).
 *
 * Dono de duas coisas apenas:
 *
 * 1.granadas em voo — `throwGrenade()` recebe o ponto de mira (contrato
 *    `cmd:throwGrenade`) e `update(delta)` integra o voo até o fusível;
 * 2.detonação — dano radial a inimigos e ao operador, destruição de sólidos
 *    `fragile`, ruído grande e evento `combat:explosion` (clarão âmbar).
 *
 * A matemática vem de `src/shared/explosionMath` (sem Phaser/React e sem RNG).
 * O sistema não importa a cena: recebe as portas por parâmetro no construtor
 * e o chamador (Onda 3) fornece os arrays mutáveis de `solids`/`aiSolids` e os
 * objetos de render — o mesmo padrão mutável das caixas atravessáveis v0.3.1.
 * Toda remoção é null-safe e por identidade/posição, nunca por índice cego.
 */
import type { AssetCatalog } from '../../shared/assets';
import type { FactionId, RectLike } from '../../shared/combat';
import {
  destructibleSolidsInExplosion,
  entitiesHitByExplosion,
  GRENADE_EXPLOSION,
  type ExplosionHit,
  type ExplosionSolid,
  type ExplosionSpec,
  type ExplosionTarget,
} from '../../shared/explosionMath';
import { gameBus, type GameBus } from '../../shared/gameBus';
import type { InventoryGrid } from '../../shared/items';
import type { Damageable } from '../../shared/ports';
import type { TacticalHudState, Vec2 } from '../../shared/state';
import { tacticalHudFromGrids } from '../../shared/tacticalHudMath';
import { GRENADE_THROW } from '../../shared/weapons';
import {
  Grenade,
  type GrenadeThrowOptions,
  type GrenadeVisual,
} from '../entities/Grenade';
import { withGrenadeSprite } from '../entities/fx/grenadeFx';
import type { CombatSystem } from './CombatSystem';
import type { NoiseSystem } from './NoiseSystem';

/** Portas mínimas: sistemas são injetados, não importados em runtime. */
export type ExplosionDamagePort = Pick<CombatSystem, 'applyExplosionDamage'>;
export type ExplosionNoisePort = Pick<NoiseSystem, 'emitExplosion'>;
export type ExplosionBus = Pick<GameBus, 'emit'>;

/** Objeto de render que precisa desaparecer junto com o sólido frágil. */
export interface ExplosionRenderObject extends RectLike {
  destroy(): void;
}

/**
 * Arrays mutáveis da cena. `null` em qualquer campo é ignorado (cleanup
 * null-safe). As referências de `solids`/`aiSolids` DEVEM ser as mesmas usadas
 * por Grapple/Locomotion/Projectile/IA.
 */
export interface ExplosionWorld {
  readonly solids: RectLike[] | null;
  readonly aiSolids: RectLike[] | null;
  readonly renderObjects: ExplosionRenderObject[] | null;
}

/** Sólido frágil registrado com a referência exata que vive na cena. */
export interface FragileSolidRef extends Omit<ExplosionSolid, 'id'> {
  /** Identidade estável (gerada por contador, sem RNG). */
  readonly id: string;
  readonly worldRect: RectLike;
}

export interface ExplosionSystemOptions {
  readonly combat: ExplosionDamagePort;
  readonly noise: ExplosionNoisePort;
  /** Alvos vivos (Player + inimigos); a cena fornece o snapshot da run. */
  readonly getTargets: () => readonly Damageable[];
  /** Sólidos usados pela física da granada (quiciamento). */
  readonly getSolids: () => readonly RectLike[];
  /** Arrays a mutate na destruição (ausente = só resolve o dano). */
  readonly world?: ExplosionWorld;
  readonly bus?: ExplosionBus;
  /** Default: `GRENADE_EXPLOSION` (dano 60, raio 160). */
  readonly spec?: ExplosionSpec;
  /** Visual procedural opcional (fallback geométrico, zero PNG). */
  readonly createVisual?: (grenade: Grenade) => GrenadeVisual | null;
  /**
   * Catálogo opcional para promover o fallback ao sprite `fx_grenade`.
   * Ausente = lido do registry da cena pelo visual injetado; em testes node
   * (visual sem `.scene`) o fallback permanece como antes.
   */
  readonly catalog?: AssetCatalog;
  /** Teto de granadas em voo; acima disso a mais antiga é descartada. */
  readonly maxActiveGrenades?: number;
}

export interface ExplosionDetonation extends Vec2 {
  readonly radiusPx: number;
  readonly hits: readonly ExplosionHit[];
  readonly destroyedSolidIds: readonly string[];
}

export interface ExplosionResolution {
  readonly hits: readonly ExplosionHit[];
  readonly destroyed: readonly FragileSolidRef[];
}

/** Opções de uma explosão pontual disparada fora do pipeline de granada. */
export interface ExplosionPointOptions {
  /** Dono do ruído (default: `player`). */
  readonly faction?: FactionId;
  /** Raio de ruído em px (default: `GRENADE_THROW.noiseRadiusPx`). */
  readonly noiseRadiusPx?: number;
  /**
   * WP3.2: escala opcional do dano por alvo (ex.: explosão de barril com
   * `survival_resilience` aplica ×0,75 só no jogador). Ausente = ×1.
   */
  readonly damageMultiplier?: (target: Damageable) => number;
}

/**
 * Resolve uma explosão sem efeitos colaterais: quem leva dano e quais
 * frágeis são atingidos. A cena/sistema aplica os efeitos depois, na ordem.
 */
export function resolveExplosion(
  center: Vec2,
  targets: readonly Damageable[],
  fragileSolids: readonly FragileSolidRef[],
  spec: ExplosionSpec = GRENADE_EXPLOSION,
): ExplosionResolution {
  const points: ExplosionTarget[] = [];
  for (const target of targets) {
    if (!target.isAlive()) {
      continue;
    }
    const point = target.center;
    points.push({ id: target.id, x: point.x, y: point.y });
  }

  const hits = entitiesHitByExplosion(center, points, spec);
  // `destructibleSolidsInExplosion` devolve as MESMAS referências recebidas;
  // o cast só estreita `ExplosionSolid` para o subtipo registrado.
  const destroyed = destructibleSolidsInExplosion(
    center,
    fragileSolids,
    spec,
  ) as readonly FragileSolidRef[];

  return { hits, destroyed };
}

function matchesRect(candidate: RectLike, rect: RectLike): boolean {
  return (
    candidate.x === rect.x &&
    candidate.y === rect.y &&
    candidate.width === rect.width &&
    candidate.height === rect.height
  );
}

/** Remove por identidade (não por índice) do array mutável da cena. */
export function removeRectsFromArray(
  target: RectLike[] | null | undefined,
  rects: readonly RectLike[],
): number {
  if (!target) {
    return 0;
  }

  let removed = 0;
  for (const rect of rects) {
    const index = target.indexOf(rect);
    if (index >= 0) {
      target.splice(index, 1);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Remove e destrói os renderizados que ocupam a mesma AABB dos sólidos
 * abatidos. Identidade não serve aqui (os sprites não são os retângulos),
 * então a correspondência é geométrica e a ordem de entrada é preservada.
 */
export function removeMatchingRenderObjects(
  objects: ExplosionRenderObject[] | null | undefined,
  rects: readonly RectLike[],
): number {
  if (!objects) {
    return 0;
  }

  let removed = 0;
  for (const rect of rects) {
    const index = objects.findIndex((object) => matchesRect(object, rect));
    if (index < 0) {
      continue;
    }

    const object = objects[index];
    if (object) {
      object.destroy();
    }
    objects.splice(index, 1);
    removed += 1;
  }
  return removed;
}

/**
 * Publica o HUD tático a partir das grades atuais. A leitura é a de
 * `tacticalHudMath` — a contagem de granadas NÃO é reimplementada aqui e o
 * consumo da unidade fica na Onda 3 (que também chama esta função ao abrir
 * inventário / arremessar).
 */
export function publishTacticalHud(
  backpack: InventoryGrid,
  belt: InventoryGrid | null,
  vaultDoorOpen: boolean,
  bus: Pick<GameBus, 'publishTacticalHud'> = gameBus,
): TacticalHudState {
  const state = tacticalHudFromGrids(backpack, belt, vaultDoorOpen);
  bus.publishTacticalHud(state);
  return state;
}

export class ExplosionSystem {
  private readonly options: ExplosionSystemOptions;
  private readonly activeGrenades: Grenade[] = [];
  private readonly fragiles: FragileSolidRef[] = [];
  private readonly bus: ExplosionBus;
  private readonly spec: ExplosionSpec;
  private readonly maxActive: number;
  private nextId = 0;
  private nextFragileId = 0;
  private destroyed = false;
  private lastDetonation: ExplosionDetonation | null = null;

  constructor(options: ExplosionSystemOptions) {
    this.options = options;
    this.bus = options.bus ?? gameBus;
    this.spec = options.spec ?? GRENADE_EXPLOSION;
    this.maxActive =
      typeof options.maxActiveGrenades === 'number' && options.maxActiveGrenades > 0
        ? Math.floor(options.maxActiveGrenades)
        : 12;
  }

  /**
   * Registra um sólido frágil já presente em `world.solids`/`world.aiSolids`.
   * A referência `rect` é a que será removida na detonação; o `tile` efetivo
   * de `SectorSolid.kind` é fornecido pela cena (Onda 3) — por isso o tipo
   * `SectorTileKind` aparece apenas como documentação do contrato.
   */
  registerFragile(rect: RectLike, id?: string): void {
    if (this.destroyed || this.fragiles.some((entry) => entry.worldRect === rect)) {
      return;
    }

    this.fragiles.push({
      id: id ?? `fragile-${this.nextFragileId++}`,
      tile: 'fragile',
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      worldRect: rect,
    });
  }

  /** Solta os registros de frágeis num restart de cena (novo layout). */
  clearFragiles(): void {
    this.fragiles.length = 0;
    this.nextFragileId = 0;
  }

  getRegisteredFragileCount(): number {
    return this.fragiles.length;
  }

  getActiveCount(): number {
    return this.activeGrenades.length;
  }

  getLastDetonation(): ExplosionDetonation | null {
    return this.lastDetonation;
  }

  /**
   * Arremessa a granada mirando no ponto de mundo recebido. O consumo da
   * unidade do inventário é da Onda 3; aqui apenas se cria o Projétil.
   */
  throwGrenade(options: GrenadeThrowOptions): Grenade | null {
    if (this.destroyed) {
      return null;
    }

    if (this.activeGrenades.length >= this.maxActive) {
      const oldest = this.activeGrenades.shift();
      oldest?.deactivate();
      oldest?.disposeVisual();
    }

    const grenade = new Grenade(this.nextId++);
    const fallback = this.options.createVisual?.(grenade) ?? null;
    grenade.attachVisual(withGrenadeSprite(fallback, this.options.catalog));
    grenade.throwGrenade(options);
    this.activeGrenades.push(grenade);
    return grenade;
  }

  /** Avança todas as granadas e detona as que esgotaram o fusível. */
  update(deltaMs: number): readonly ExplosionDetonation[] {
    if (this.destroyed || this.activeGrenades.length === 0) {
      return [];
    }

    const solids = this.options.getSolids();
    const ready = [...this.activeGrenades];
    const detonations: ExplosionDetonation[] = [];

    for (const grenade of ready) {
      const step = grenade.advance(deltaMs, solids);
      if (!step.detonated) {
        continue;
      }

      detonations.push(this.detonate(grenade));
      const index = this.activeGrenades.indexOf(grenade);
      if (index >= 0) {
        this.activeGrenades.splice(index, 1);
      }
      grenade.disposeVisual();
    }

    return detonations;
  }

  /** Detona imediatamente no ponto atual (útil em testes e smoke). */
  detonateNow(grenade: Grenade): ExplosionDetonation | null {
    if (this.destroyed || !grenade.active) {
      return null;
    }

    const detonation = this.detonate(grenade);
    const index = this.activeGrenades.indexOf(grenade);
    if (index >= 0) {
      this.activeGrenades.splice(index, 1);
    }
    grenade.disposeVisual();
    return detonation;
  }

  /**
   * WP0.3: explosão pontual genérica (barril inflamável, futuros hazards).
   *
   * Reutiliza EXATAMENTE o pipeline da granada — dano radial via
   * `CombatSystem.applyExplosionDamage`, destruição de frágeis em
   * `solids`/`aiSolids`/render, ruído e `combat:explosion` (clarão âmbar) —
   * sem criar uma segunda rota de dano. O spec permite que o barril use dano
   * e raio próprios (menores que a granada).
   */
  detonatePoint(
    center: Vec2,
    spec: ExplosionSpec = this.spec,
    options: ExplosionPointOptions = {},
  ): ExplosionDetonation | null {
    if (this.destroyed) {
      return null;
    }
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) {
      return null;
    }

    return this.applyDetonation(
      { x: center.x, y: center.y },
      spec,
      options.faction ?? 'player',
      options.noiseRadiusPx ?? GRENADE_THROW.noiseRadiusPx,
      options.damageMultiplier,
    );
  }

  /** Cancela todas as granadas sem detonar (reset de cena). */
  clear(): void {
    for (const grenade of this.activeGrenades) {
      grenade.deactivate();
      grenade.disposeVisual();
    }
    this.activeGrenades.length = 0;
    this.lastDetonation = null;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.clear();
    this.clearFragiles();
  }

  private detonate(grenade: Grenade): ExplosionDetonation {
    return this.applyDetonation(
      { x: grenade.x, y: grenade.y },
      this.spec,
      grenade.faction,
      GRENADE_THROW.noiseRadiusPx,
    );
  }

  /**
   * Coração da detonação: dano, destruição de frágeis, evento de luz e ruído.
   * Compartilhado por granada (`detonate`) e explosão pontual (`detonatePoint`).
   */
  private applyDetonation(
    center: Vec2,
    spec: ExplosionSpec,
    faction: FactionId,
    noiseRadiusPx: number,
    damageMultiplier?: (target: Damageable) => number,
  ): ExplosionDetonation {
    const targets = this.options.getTargets() ?? [];
    const { hits, destroyed } = resolveExplosion(center, targets, this.fragiles, spec);

    // Dano primeiro: a parede pode cair, mas o alvo ainda é o mesmo deste frame.
    const byId = new Map(targets.map((target) => [target.id, target]));
    for (const hit of hits) {
      const target = byId.get(hit.id);
      if (target) {
        const raw = damageMultiplier?.(target) ?? 1;
        const multiplier =
          typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 1;
        const damage = hit.damage * multiplier;
        if (damage > 0) {
          this.options.combat.applyExplosionDamage(target, damage);
        }
      }
    }

    // Destruição consistente: mesmos retângulos saem de solids, aiSolids e
    // render; o registro interno também é limpo para não detonar duas vezes.
    const rects = destroyed.map((entry) => entry.worldRect);
    const world = this.options.world;
    removeRectsFromArray(world?.solids, rects);
    removeRectsFromArray(world?.aiSolids, rects);
    removeMatchingRenderObjects(world?.renderObjects, rects);
    for (const entry of destroyed) {
      const index = this.fragiles.indexOf(entry);
      if (index >= 0) {
        this.fragiles.splice(index, 1);
      }
    }

    this.bus.emit('combat:explosion', {
      x: center.x,
      y: center.y,
      radiusPx: spec.radiusPx,
    });
    this.options.noise.emitExplosion(center.x, center.y, faction, noiseRadiusPx);

    const detonation: ExplosionDetonation = {
      x: center.x,
      y: center.y,
      radiusPx: spec.radiusPx,
      hits,
      destroyedSolidIds: destroyed.map((entry) => entry.id),
    };
    this.lastDetonation = detonation;
    return detonation;
  }
}
