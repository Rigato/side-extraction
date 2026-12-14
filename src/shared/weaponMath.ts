/**
 * Matemática pura de armas, dispersão, recuo, recarga e varredura de projétil.
 *
 * Nenhuma função aqui conhece Phaser/React: o sistema de armas injeta o
 * relógio da cena (ms) e aplica o estado mutado ao runtime.
 */
import type { RectLike } from './combat';
import { durabilitySpreadMultiplier } from './durability';
import { getItemDef, type EquipSlot } from './items';
import { clamp, degToRad } from './math';
import { NEUTRAL_SKILL_MODIFIERS, type SkillModifiers } from './skills';
import type { Vec2 } from './state';
import type {
  EffectiveWeaponStats,
  ModDef,
  ProjectileSweepResult,
  RecoilState,
  SweepTarget,
  WeaponDef,
  WeaponRuntimeState,
} from './weapons';

/**
 * Teto de segurança do recuo vertical.
 *
 * Mesmo com fogo automático contínuo, a mira nunca sobe mais do que isso.
 */
export const RECOIL_SAFE_MAX_DEG = 24;

/** Teto do desvio lateral acumulado (graus, em cada lado). */
export const RECOIL_LATERAL_SAFE_MAX_DEG = 12;

/** Abertura mínima da retícula (meio-ângulo, em graus). */
export const RETICLE_GAP_MIN_DEG = 1;

/** Abertura máxima da retícula (meio-ângulo, em graus). */
export const RETICLE_GAP_MAX_DEG = 7.5;

/** Distância mínima entre o ombro e a retícula, em px. */
export const RETICLE_DISTANCE_MIN_PX = 120;

/** Distância máxima entre o ombro e a retícula, em px. */
export const RETICLE_DISTANCE_MAX_PX = 420;

/** Intensidade máxima do screen shake (0..1 na escala da câmera Phaser). */
export const SHAKE_MAX_INTENSITY = 0.024;

/** Contribuição do coice do tiro para a intensidade do shake, por grau. */
export const SHAKE_KICK_PER_DEG = 0.0016;

/** Contribuição do recuo acumulado para a intensidade do shake, por grau. */
export const SHAKE_ACCUMULATED_PER_DEG = 0.0006;

/** Duração mínima do shake de um tiro, em ms. */
export const SHAKE_DURATION_MIN_MS = 50;

/** Duração máxima do shake de um tiro, em ms. */
export const SHAKE_DURATION_MAX_MS = 140;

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

/** Estado opcional de durabilidade aplicado à dispersão efetiva (P2.1). */
export interface WeaponDurabilityInput {
  readonly current: number;
  readonly max: number;
}

/**
 * WP3.3: multiplicadores temporários de sessão (perks da Arena) aplicados
 * DEPOIS dos mods e dos talentos. Ausente/neutro preserva os números atuais.
 */
export interface WeaponCombatModifiers {
  readonly fireRateMultiplier?: number;
  readonly reloadMultiplier?: number;
  readonly damageMultiplier?: number;
}

/**
 * Atributos base da arma com os multiplicadores de todos os mods acoplados.
 *
 * Com `durability` abaixo de 25% (`LOW_DURABILITY_RATIO`), a dispersão base,
 * por tiro e máxima é multiplicada por `LOW_DURABILITY_SPREAD_MULTIPLIER`
 * (×1,5). Sem durabilidade informada (ou em arma sem durabilidade), os stats
 * ficam idênticos ao produto dos mods.
 */
export function effectiveWeaponStats(
  weapon: WeaponDef,
  mods: Partial<Record<EquipSlot, ModDef | undefined>>,
  durability?: WeaponDurabilityInput,
  skills?: SkillModifiers,
  combat?: WeaponCombatModifiers,
): EffectiveWeaponStats {
  let damage = weapon.damage;
  let rpm = weapon.rpm;
  let spreadBaseDeg = weapon.spreadBaseDeg;
  let spreadPerShotDeg = weapon.spreadPerShotDeg;
  let spreadMaxDeg = weapon.spreadMaxDeg;
  let recoilKickDeg = weapon.recoilKickDeg;
  let recoilLateralDeg = weapon.recoilLateralDeg;
  let noiseRadius = weapon.noiseRadius;
  let reloadMs = weapon.reloadMs;
  let magazineMultiplier = 1;
  let weightKg = weapon.weightKg ?? getItemDef(weapon.id)?.weightKg ?? 0;
  let aimMs = weapon.aimMs ?? 0;

  for (const mod of Object.values(mods)) {
    if (!mod) {
      continue;
    }

    damage *= modifier(mod.damageMultiplier);
    spreadBaseDeg *= modifier(mod.spreadMultiplier);
    spreadPerShotDeg *= modifier(mod.spreadMultiplier);
    spreadMaxDeg *= modifier(mod.spreadMultiplier);
    recoilKickDeg *= modifier(mod.recoilMultiplier);
    recoilLateralDeg *= modifier(mod.recoilMultiplier);
    noiseRadius *= modifier(mod.noiseMultiplier);
    reloadMs *= modifier(mod.reloadMultiplier);
    magazineMultiplier *= modifier(mod.magazineMultiplier);
    weightKg *= modifier(mod.weightMultiplier);
    aimMs *= modifier(mod.aimTimeMultiplier);
  }

  const durabilitySpread = durability
    ? durabilitySpreadMultiplier(durability.current, durability.max)
    : 1;
  spreadBaseDeg *= durabilitySpread;
  spreadPerShotDeg *= durabilitySpread;
  spreadMaxDeg *= durabilitySpread;

  // WP3.2: talentos de combate (default neutro = mesmos números da tabela).
  const skillMods = skills ?? NEUTRAL_SKILL_MODIFIERS;
  damage *= modifier(skillMods.damageMultiplier);
  reloadMs *= modifier(skillMods.reloadTimeMultiplier);
  recoilKickDeg *= modifier(skillMods.recoilMultiplier);
  recoilLateralDeg *= modifier(skillMods.recoilMultiplier);

  // WP3.3: perks da Arena (cadência/recarga/dano) entram por cima.
  if (combat) {
    damage *= modifier(combat.damageMultiplier);
    reloadMs *= modifier(combat.reloadMultiplier);
    rpm *= modifier(combat.fireRateMultiplier);
  }

  return {
    damage,
    pellets: weapon.pellets,
    rpm,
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
    recoilLateralDeg,
    recoilRecoveryDegPerSec: weapon.recoilRecoveryDegPerSec,
    recoilLateralRecoveryDegPerSec:
      weapon.recoilLateralRecoveryDegPerSec,
    noiseRadius,
    ttlMs: weapon.ttlMs,
    weightKg,
    aimMs,
    penetration: weapon.penetration ?? 0,
    explosion: weapon.explosion ? { ...weapon.explosion } : null,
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

/** Recuo saneado dentro dos limites seguros. */
function sanitizeRecoil(recoil: RecoilState): RecoilState {
  return {
    verticalDeg: clamp(
      Number.isFinite(recoil.verticalDeg) ? recoil.verticalDeg : 0,
      0,
      RECOIL_SAFE_MAX_DEG,
    ),
    lateralDeg: clamp(
      Number.isFinite(recoil.lateralDeg) ? recoil.lateralDeg : 0,
      -RECOIL_LATERAL_SAFE_MAX_DEG,
      RECOIL_LATERAL_SAFE_MAX_DEG,
    ),
  };
}

/**
 * Recupera os dois componentes do recuo com o tempo.
 *
 * O vertical nunca fica negativo; o lateral caminha para zero preservando o
 * sinal (sem cruzar para o lado oposto).
 */
export function updateRecoil(
  current: RecoilState,
  dtSec: number,
  stats: EffectiveWeaponStats,
): RecoilState {
  const safe = sanitizeRecoil(current);

  if (!Number.isFinite(dtSec) || dtSec <= 0) {
    return safe;
  }

  const verticalRecovery = Math.max(
    0,
    Number.isFinite(stats.recoilRecoveryDegPerSec)
      ? stats.recoilRecoveryDegPerSec
      : 0,
  );
  const lateralRecovery = Math.max(
    0,
    Number.isFinite(stats.recoilLateralRecoveryDegPerSec)
      ? stats.recoilLateralRecoveryDegPerSec
      : 0,
  );
  const lateralMagnitude = Math.max(
    0,
    Math.abs(safe.lateralDeg) - lateralRecovery * dtSec,
  );
  const lateral =
    lateralMagnitude === 0 ? 0 : Math.sign(safe.lateralDeg) * lateralMagnitude;

  return {
    verticalDeg: clamp(
      safe.verticalDeg - verticalRecovery * dtSec,
      0,
      RECOIL_SAFE_MAX_DEG,
    ),
    lateralDeg: clamp(
      lateral,
      -RECOIL_LATERAL_SAFE_MAX_DEG,
      RECOIL_LATERAL_SAFE_MAX_DEG,
    ),
  };
}

/**
 * Recuo após um tiro: coice vertical fixo + jitter lateral determinístico.
 *
 * O RNG entra apenas no eixo lateral; a mesma seed produz exatamente o mesmo
 * desvio. O chamador deve passar o RNG da sessão.
 */
export function applyShotRecoil(
  current: RecoilState,
  stats: EffectiveWeaponStats,
  rng: () => number,
): RecoilState {
  const safe = sanitizeRecoil(current);
  const rawRoll = rng();
  const roll = Number.isFinite(rawRoll) ? clamp(rawRoll, 0, 1) : 0.5;
  const lateralKick =
    Math.max(0, Number.isFinite(stats.recoilLateralDeg) ? stats.recoilLateralDeg : 0) *
    (roll * 2 - 1);
  const verticalKick = Math.max(
    0,
    Number.isFinite(stats.recoilKickDeg) ? stats.recoilKickDeg : 0,
  );

  return {
    verticalDeg: clamp(
      safe.verticalDeg + verticalKick,
      0,
      RECOIL_SAFE_MAX_DEG,
    ),
    lateralDeg: clamp(
      safe.lateralDeg + lateralKick,
      -RECOIL_LATERAL_SAFE_MAX_DEG,
      RECOIL_LATERAL_SAFE_MAX_DEG,
    ),
  };
}

/**
 * Offset angular (graus) somado à mira pelo provider do AimSystem.
 *
 * O coice vertical sobe na tela independentemente do lado para onde o operador
 * aponta: em 0°/180° ele rende o offset máximo e em ±90° não altera o ângulo
 * (o ponto sobe sobre a própria linha de mira). O lateral entra direto.
 */
export function recoilAimOffsetDeg(
  recoil: RecoilState,
  aimAngleDeg = 0,
): number {
  const safe = sanitizeRecoil(recoil);
  const aim = Number.isFinite(aimAngleDeg) ? aimAngleDeg : 0;

  return safe.lateralDeg - safe.verticalDeg * Math.cos(degToRad(aim));
}

/* -------------------------------------------------------------------------- */
/* Feedback visual: retícula e screen shake                                    */
/* -------------------------------------------------------------------------- */

/**
 * Abertura da retícula em graus (meio-ângulo), derivada da dispersão atual.
 *
 * A retícula representa o cone de tiro: metade da dispersão para cada lado.
 * O clamp garante que ela continue legível com spreads minúsculos (pistola
 * parada) e não exploda com modificadores extremos.
 */
export function reticleGapDeg(spreadDeg: number): number {
  const spread = Number.isFinite(spreadDeg) ? Math.max(0, spreadDeg) : 0;

  return clamp(spread * 0.5, RETICLE_GAP_MIN_DEG, RETICLE_GAP_MAX_DEG);
}

/**
 * Distância cursor↔ombro clampada para o raio de desenho da retícula.
 *
 * Valores inválidos caem no mínimo; o retículo nunca encosta no ombro nem
 * foge para fora da tela quando o cursor está no limite do canvas.
 */
export function reticleDistancePx(rawDistancePx: number): number {
  const distance = Number.isFinite(rawDistancePx)
    ? rawDistancePx
    : RETICLE_DISTANCE_MIN_PX;

  return clamp(distance, RETICLE_DISTANCE_MIN_PX, RETICLE_DISTANCE_MAX_PX);
}

/**
 * Abertura da retícula em pixels na distância informada.
 *
 * Projeção plana (`tan`) do meio-ângulo; a distância deve vir de
 * {@link reticleDistancePx} para manter o desenho no intervalo previsto.
 */
export function reticleGapPx(spreadDeg: number, distancePx: number): number {
  const distance = Number.isFinite(distancePx) ? Math.max(0, distancePx) : 0;

  return distance * Math.tan(degToRad(reticleGapDeg(spreadDeg)));
}

/**
 * Intensidade do screen shake de um tiro (0..`SHAKE_MAX_INTENSITY`).
 *
 * Combina o coice da arma (personalidade por calibre) com o recuo já
 * acumulado (rajadas). O cap mantém o efeito pequeno mesmo com a SMG em
 * carga cheia; o chamador só aplica em gameplay.
 */
export function shakeIntensity(
  kickDeg: number,
  accumulatedRecoilDeg: number,
): number {
  const kick = Number.isFinite(kickDeg) ? Math.max(0, kickDeg) : 0;
  const accumulated = Number.isFinite(accumulatedRecoilDeg)
    ? Math.max(0, accumulatedRecoilDeg)
    : 0;
  const raw =
    kick * SHAKE_KICK_PER_DEG + accumulated * SHAKE_ACCUMULATED_PER_DEG;

  return clamp(raw, 0, SHAKE_MAX_INTENSITY);
}

/** Duração do shake de um tiro, curta e crescente com o coice da arma. */
export function shakeDurationMs(kickDeg: number): number {
  const kick = Number.isFinite(kickDeg) ? Math.max(0, kickDeg) : 0;

  return clamp(
    SHAKE_DURATION_MIN_MS + kick * 7,
    SHAKE_DURATION_MIN_MS,
    SHAKE_DURATION_MAX_MS,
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
 * dispersão/recuo. O chamador deve ter validado {@link canFire} antes e passa
 * o RNG da sessão para o jitter lateral.
 */
export function registerShot(
  state: WeaponRuntimeState,
  now: number,
  stats: EffectiveWeaponStats,
  rng: () => number,
): void {
  state.ammoInMagazine = Math.max(0, state.ammoInMagazine - 1);
  state.nextShotAt = now + shotIntervalMs(stats);
  state.spreadDeg = applyShotSpread(state.spreadDeg, stats);
  state.recoil = applyShotRecoil(state.recoil, stats, rng);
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
