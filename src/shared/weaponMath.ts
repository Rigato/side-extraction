/**
 * Matemática pura de armas, dispersão, recuo, recarga e varredura de projétil.
 *
 * Nenhuma função aqui conhece Phaser/React: o sistema de armas injeta o
 * relógio da cena (ms) e aplica o estado mutado ao runtime.
 */
import type { RectLike } from './combat';
import type { EquipSlot } from './items';
import { clamp } from './math';
import type { Vec2 } from './state';
import type {
  EffectiveWeaponStats,
  ModDef,
  ProjectileSweepResult,
  SweepTarget,
  WeaponDef,
  WeaponRuntimeState,
} from './weapons';

/**
 * Teto de segurança do recuo visual.
 *
 * Mesmo com fogo automático contínuo, a mira nunca desvia mais do que isso.
 */
export const RECOIL_SAFE_MAX_DEG = 24;

/** Multiplicador opcional; ausência/valor inválido equivale a 1. */
function modifier(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? value : 1;
}

/** Intervalo entre tiros em ms. `Infinity` bloqueia tiros se rpm for inválido. */
function shotIntervalMs(stats: EffectiveWeaponStats): number {
  return stats.rpm > 0 ? 60_000 / stats.rpm : Number.POSITIVE_INFINITY;
}

/** Capacidade efetiva: arredonda para baixo e nunca fica abaixo de 1. */
function effectiveMagazineSize(stats: EffectiveWeaponStats): number {
  return Math.max(1, Math.floor(stats.magazineSize));
}

/** Atributos base da arma com os multiplicadores de todos os mods acoplados. */
export function effectiveWeaponStats(
  weapon: WeaponDef,
  mods: Partial<Record<EquipSlot, ModDef | undefined>>,
): EffectiveWeaponStats {
  let damage = weapon.damage;
  let spreadBaseDeg = weapon.spreadBaseDeg;
  let spreadPerShotDeg = weapon.spreadPerShotDeg;
  let spreadMaxDeg = weapon.spreadMaxDeg;
  let recoilKickDeg = weapon.recoilKickDeg;
  let noiseRadius = weapon.noiseRadius;
  let reloadMs = weapon.reloadMs;
  let magazineMultiplier = 1;

  for (const mod of Object.values(mods)) {
    if (!mod) {
      continue;
    }

    damage *= modifier(mod.damageMultiplier);
    spreadBaseDeg *= modifier(mod.spreadMultiplier);
    spreadPerShotDeg *= modifier(mod.spreadMultiplier);
    spreadMaxDeg *= modifier(mod.spreadMultiplier);
    recoilKickDeg *= modifier(mod.recoilMultiplier);
    noiseRadius *= modifier(mod.noiseMultiplier);
    reloadMs *= modifier(mod.reloadMultiplier);
    magazineMultiplier *= modifier(mod.magazineMultiplier);
  }

  return {
    damage,
    pellets: weapon.pellets,
    rpm: weapon.rpm,
    magazineSize: Math.max(
      1,
      Math.floor(weapon.magazineSize * magazineMultiplier),
    ),
    reloadMs,
    projectileSpeed: weapon.projectileSpeed,
    spreadBaseDeg,
    spreadPerShotDeg,
    spreadMaxDeg,
    spreadRecoveryDegPerSec: weapon.spreadRecoveryDegPerSec,
    recoilKickDeg,
    recoilRecoveryDegPerSec: weapon.recoilRecoveryDegPerSec,
    noiseRadius,
    ttlMs: weapon.ttlMs,
  };
}

/** Recupera a dispersão com o tempo, sem ficar abaixo da base nem acima do teto. */
export function updateSpread(
  current: number,
  dtSec: number,
  stats: EffectiveWeaponStats,
): number {
  const base = stats.spreadBaseDeg;
  const ceiling = Math.max(base, stats.spreadMaxDeg);
  const safeCurrent = Number.isFinite(current) ? current : base;

  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return clamp(safeCurrent, base, ceiling);
  }

  const recovery = Math.max(0, stats.spreadRecoveryDegPerSec);
  return clamp(safeCurrent - recovery * dtSec, base, ceiling);
}

/** Dispersão após um tiro. */
export function applyShotSpread(
  current: number,
  stats: EffectiveWeaponStats,
): number {
  const base = stats.spreadBaseDeg;
  const ceiling = Math.max(base, stats.spreadMaxDeg);
  const safeCurrent = Number.isFinite(current) ? current : base;

  return clamp(safeCurrent + stats.spreadPerShotDeg, base, ceiling);
}

/** Recupera o recuo com o tempo. */
export function updateRecoil(
  current: number,
  dtSec: number,
  stats: EffectiveWeaponStats,
): number {
  const safeCurrent = Number.isFinite(current) ? current : 0;

  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return clamp(safeCurrent, 0, RECOIL_SAFE_MAX_DEG);
  }

  const recovery = Math.max(0, stats.recoilRecoveryDegPerSec);
  return clamp(
    safeCurrent - recovery * dtSec,
    0,
    RECOIL_SAFE_MAX_DEG,
  );
}

/** Recuo após um tiro (soma, limitado a um teto seguro). */
export function applyShotRecoil(
  current: number,
  stats: EffectiveWeaponStats,
): number {
  const safeCurrent = Number.isFinite(current) ? current : 0;

  return clamp(
    safeCurrent + stats.recoilKickDeg,
    0,
    RECOIL_SAFE_MAX_DEG,
  );
}

/**
 * Pode disparar agora?
 *
 * `stats` fica na assinatura para o chamador manter o mesmo contexto de tiro;
 * a cadência real já está materializada em `state.nextShotAt` por
 * {@link registerShot}.
 */
export function canFire(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): boolean {
  void stats;

  return (
    state.ammoInMagazine > 0 &&
    now >= state.nextShotAt &&
    !(state.reloadingUntil > now)
  );
}

/**
 * Registra um tiro: consome 1 munição, agenda o próximo tiro e atualiza
 * dispersão/recuo. O chamador deve ter validado {@link canFire} antes.
 */
export function registerShot(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): void {
  state.ammoInMagazine = Math.max(0, state.ammoInMagazine - 1);
  state.nextShotAt = now + shotIntervalMs(stats);
  state.spreadDeg = applyShotSpread(state.spreadDeg, stats);
  state.recoilOffsetDeg = applyShotRecoil(state.recoilOffsetDeg, stats);
}

/**
 * Inicia a recarga se o carregador não estiver cheio e não houver recarga em
 * andamento.
 *
 * A assinatura não recebe a reserva; o chamador deve confirmar `reserve > 0`
 * antes de chamar. O término é responsabilidade de {@link finishReload}.
 */
export function startReload(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
): boolean {
  if (state.reloadingUntil > now) {
    return false;
  }

  if (state.ammoInMagazine >= effectiveMagazineSize(stats)) {
    return false;
  }

  state.reloadingUntil = now + Math.max(1, stats.reloadMs);
  return true;
}

/**
 * Finaliza a recarga: completa o carregador com a reserva disponível, zera o
 * marcador de recarga e devolve a reserva restante.
 */
export function finishReload(
  state: WeaponRuntimeState,
  stats: EffectiveWeaponStats,
  reserve: number,
): { ammoInMagazine: number; reserve: number } {
  const capacity = effectiveMagazineSize(stats);
  const current = Number.isFinite(state.ammoInMagazine)
    ? Math.max(0, Math.floor(state.ammoInMagazine))
    : 0;
  const available = Number.isFinite(reserve)
    ? Math.max(0, Math.floor(reserve))
    : 0;

  const needed = Math.max(0, capacity - current);
  const loaded = Math.min(needed, available);

  state.ammoInMagazine = current + loaded;
  state.reloadingUntil = 0;

  return {
    ammoInMagazine: state.ammoInMagazine,
    reserve: available - loaded,
  };
}

/**
 * Distribui `pellets` ângulos uniformemente dentro do cone `spreadDeg`
 * (metade para cada lado do ângulo base), consumindo um valor do RNG por
 * pellet. A mesma seed produz exatamente os mesmos ângulos.
 */
export function pelletAngles(
  baseAngleDeg: number,
  spreadDeg: number,
  pellets: number,
  rng: () => number,
): number[] {
  const count = Number.isFinite(pellets)
    ? Math.max(0, Math.floor(pellets))
    : 0;

  if (count === 0) {
    return [];
  }

  const base = Number.isFinite(baseAngleDeg) ? baseAngleDeg : 0;
  const halfSpread = Number.isFinite(spreadDeg)
    ? Math.max(0, spreadDeg) / 2
    : 0;
  const angles = new Array<number>(count);

  for (let index = 0; index < count; index += 1) {
    const roll = clamp(rng(), 0, 1);
    angles[index] = base + (roll * 2 - 1) * halfSpread;
  }

  return angles;
}

interface SlabInterval {
  readonly enter: number;
  readonly exit: number;
}

interface RectEntry {
  readonly t: number;
  readonly normal: Vec2;
}

/** Intervalo `t` em que o raio cruza um slab (eixo), ou `null` se paralelo fora. */
function slabInterval(
  origin: number,
  delta: number,
  min: number,
  max: number,
): SlabInterval | null {
  if (delta === 0) {
    return origin < min || origin > max
      ? null
      : { enter: Number.NEGATIVE_INFINITY, exit: Number.POSITIVE_INFINITY };
  }

  const first = (min - origin) / delta;
  const second = (max - origin) / delta;

  return first <= second
    ? { enter: first, exit: second }
    : { enter: second, exit: first };
}

/**
 * Entrada do segmento num AABB (slab method), em `t ∈ [0, 1]`, com a normal
 * da face de entrada.
 *
 * A normal aponta para o lado de origem: deslocamento em +X entra por `(-1,0)`,
 * em -X por `(1,0)`, em +Y por `(0,-1)` e em -Y por `(0,1)`. O eixo escolhido é
 * o que determinou o `t` de entrada; em empate o eixo X vence. Origem já dentro
 * do retângulo devolve `t = 0` e a direção oposta normalizada (ou `{0,0}` para
 * segmento nulo). AABB com largura ou altura negativa é normalizado. Retorna
 * `null` se não houver interseção no trecho.
 */
function segmentRectEntry(
  originX: number,
  originY: number,
  dx: number,
  dy: number,
  rect: RectLike,
): RectEntry | null {
  const minX = Math.min(rect.x, rect.x + rect.width);
  const maxX = Math.max(rect.x, rect.x + rect.width);
  const minY = Math.min(rect.y, rect.y + rect.height);
  const maxY = Math.max(rect.y, rect.y + rect.height);

  const xSlab = slabInterval(originX, dx, minX, maxX);
  const ySlab = slabInterval(originY, dy, minY, maxY);

  if (xSlab === null || ySlab === null) {
    return null;
  }

  const enter = Math.max(xSlab.enter, ySlab.enter);
  const exit = Math.min(xSlab.exit, ySlab.exit);

  if (enter > exit || exit < 0 || enter > 1) {
    return null;
  }

  if (enter <= 0) {
    const length = Math.hypot(dx, dy);
    return {
      t: 0,
      normal:
        length === 0
          ? { x: 0, y: 0 }
          : {
              x: dx === 0 ? 0 : -dx / length,
              y: dy === 0 ? 0 : -dy / length,
            },
    };
  }

  const useX = xSlab.enter >= ySlab.enter;
  const normal: Vec2 = useX
    ? { x: dx > 0 ? -1 : 1, y: 0 }
    : { x: 0, y: dy > 0 ? -1 : 1 };

  return { t: enter, normal };
}

/**
 * Primeiro contato do segmento com sólidos/alvos, sem tunelamento.
 *
 * A varredura é contínua (segmento × AABB), então uma viga fina de 16 px é
 * detectada mesmo que o passo do projétil seja maior que ela. Em empate de
 * distância, o sólido vence o alvo (a parede esconde o alvo).
 */
export function sweepProjectile(
  from: Vec2,
  to: Vec2,
  solids: readonly RectLike[],
  targets: readonly SweepTarget[],
): ProjectileSweepResult {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);

  let bestT = Number.POSITIVE_INFINITY;
  let hit: 'solid' | 'target' | null = null;
  let targetId: string | null = null;
  let bestNormal: Vec2 | null = null;

  for (const solid of solids) {
    const entry = segmentRectEntry(from.x, from.y, dx, dy, solid);
    if (entry !== null && entry.t < bestT) {
      bestT = entry.t;
      hit = 'solid';
      targetId = null;
      bestNormal = entry.normal;
    }
  }

  for (const target of targets) {
    const entry = segmentRectEntry(from.x, from.y, dx, dy, target);
    if (entry !== null && entry.t < bestT) {
      bestT = entry.t;
      hit = 'target';
      targetId = target.id;
      bestNormal = entry.normal;
    }
  }

  if (hit === null) {
    return {
      hit: null,
      targetId: null,
      x: to.x,
      y: to.y,
      distance: length,
      normal: null,
    };
  }

  return {
    hit,
    targetId,
    x: from.x + dx * bestT,
    y: from.y + dy * bestT,
    distance: length * bestT,
    normal: bestNormal,
  };
}
