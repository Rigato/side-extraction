/**
 * Fog of War da v0.4/D2 — lógica PURA (sem Phaser/React), testável em Node.
 *
 * O sistema não importa a cena: recebe origem (jogador), ângulo da mira, os
 * retângulos opacos do setor e uma lista estável de alvos (inimigos/containers)
 * com callbacks opcionais de visibilidade. Decide quais alvos estão dentro do
 * cone da lanterna e com linha de visão livre, usando `visibilityMath`:
 * `metal` (bloco plataforma) NÃO bloqueia; `wall`/`floor`/`fragile` e a porta
 * do cofre fechada bloqueiam.
 *
 * Orçamento: o raycast só roda a cada `recomputeIntervalMs` (ou quando
 * origem/ângulo mudam o suficiente). Nada de `Math.random`; a ordem dos arrays
 * de entrada é preservada e nenhum resultado depende do tempo de frame.
 *
 * A Onda 3 instancia na RaidScene, chama `setBlockers`/`setTargets` no create e
 * `update(delta, origem, mira)` no loop; `shutdown()` no SHUTDOWN/DESTROY.
 */
import { solidTileKind, type SectorSolid, type SectorVaultDoor } from '../../shared/sector';
import type { Vec2 } from '../../shared/state';
import {
  angleDeltaDeg,
  isEntityVisible,
  isPointVisible,
  tileBlocksVision,
  type VisionCone,
  type VisionRect,
} from '../../shared/visibilityMath';
import { FOG_TUNING } from './lightingTuning';

/** Alias semântico para os blockers consumidos pelo módulo. */
export type FogBlocker = VisionRect;

/**
 * Alvo rastreado pelo FoW. `x`/`y` são o centro do alvo; `radiusPx` permite
 * que uma borda iluminada já conte como visível (vide `isEntityVisible`).
 * `setVisible` é chamado SOMENTE na transição de estado.
 */
export interface FogTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly radiusPx?: number;
  /** Alvos inativos (inimigo morto) ficam ocultos sem callback de transição. */
  readonly isActive?: () => boolean;
  readonly setVisible?: (visible: boolean) => void;
}

export interface FogOfWarOptions {
  readonly recomputeIntervalMs?: number;
  readonly moveEpsilonPx?: number;
  readonly aimEpsilonDeg?: number;
  readonly halfAngleDeg?: number;
  readonly rangePx?: number;
}

/** Cone mutável reaproveitado (evita alocação por frame). */
interface MutableCone {
  angleDeg: number;
  halfAngleDeg: number;
  rangePx: number;
}

function sanitizeMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function finiteVec(point: Vec2): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * Converte os sólidos do setor em retângulos de visão. A porta do cofre entra
 * como `vault_door` (opaca) enquanto fechada; a Onda 3 chama esta função de
 * novo quando a porta abre. Não muta o layout.
 */
export function visionBlockersFromSector(
  solids: readonly SectorSolid[],
  vaultDoor?: SectorVaultDoor | null,
): FogBlocker[] {
  const blockers: FogBlocker[] = solids.map((solid) => ({
    x: solid.x,
    y: solid.y,
    width: solid.width,
    height: solid.height,
    tile: solidTileKind(solid),
  }));

  if (vaultDoor) {
    blockers.push({
      x: vaultDoor.x,
      y: vaultDoor.y,
      width: vaultDoor.width,
      height: vaultDoor.height,
      tile: 'vault_door',
    });
  }

  return blockers;
}

/**
 * Distância do ponto `from` até o primeiro blocker opaco ao longo de `angleDeg`.
 * Slab method (Liang–Barsky) com retorno de `tMin`; retorna `maxPx` se o raio
 * estiver livre. `metal` é ignorado: a laje fina não bloqueia visão/lanterna.
 */
export function raycastDistance(
  from: Vec2,
  angleDeg: number,
  maxPx: number,
  blockers: readonly FogBlocker[],
): number {
  if (
    !finiteVec(from) ||
    !Number.isFinite(angleDeg) ||
    !Number.isFinite(maxPx) ||
    maxPx <= 0
  ) {
    return 0;
  }

  const radians = (angleDeg * Math.PI) / 180;
  const dirX = Math.cos(radians);
  const dirY = Math.sin(radians);
  let nearest = maxPx;

  for (const blocker of blockers) {
    if (!tileBlocksVision(blocker.tile)) {
      continue;
    }

    let tMin = 0;
    let tMax = nearest;
    const right = blocker.x + blocker.width;
    const bottom = blocker.y + blocker.height;

    if (dirX === 0) {
      if (from.x < blocker.x || from.x > right) {
        continue;
      }
    } else {
      let t1 = (blocker.x - from.x) / dirX;
      let t2 = (right - from.x) / dirX;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        continue;
      }
    }

    if (dirY === 0) {
      if (from.y < blocker.y || from.y > bottom) {
        continue;
      }
    } else {
      let t1 = (blocker.y - from.y) / dirY;
      let t2 = (bottom - from.y) / dirY;
      if (t1 > t2) {
        const swap = t1;
        t1 = t2;
        t2 = swap;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) {
        continue;
      }
    }

    if (tMin >= 0 && tMin <= nearest && tMax >= 0) {
      nearest = Math.max(0, tMin);
    }
  }

  return nearest;
}

export class FogOfWarSystem {
  private readonly intervalMs: number;
  private readonly moveEpsilonPx: number;
  private readonly aimEpsilonDeg: number;
  private readonly cone: MutableCone;

  private blockers: readonly FogBlocker[] = [];
  private targets: readonly FogTarget[] = [];
  private visibleIds = new Set<string>();
  private nextIds = new Set<string>();

  private elapsedMs = 0;
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private lastAimDeg = Number.NaN;
  private dirty = true;
  private shutdownDone = false;

  constructor(options: FogOfWarOptions = {}) {
    this.intervalMs = sanitizeMs(
      options.recomputeIntervalMs ?? FOG_TUNING.recomputeIntervalMs,
    );
    this.moveEpsilonPx = Math.max(
      0,
      options.moveEpsilonPx ?? FOG_TUNING.moveEpsilonPx,
    );
    this.aimEpsilonDeg = Math.max(
      0,
      options.aimEpsilonDeg ?? FOG_TUNING.aimEpsilonDeg,
    );
    this.cone = {
      angleDeg: 0,
      halfAngleDeg: options.halfAngleDeg ?? FOG_TUNING.halfAngleDeg,
      rangePx: options.rangePx ?? FOG_TUNING.rangePx,
    };
  }

  /** Substitui a lista de blockers (array novo é aceito ao abrir a porta). */
  setBlockers(blockers: readonly FogBlocker[]): void {
    if (this.shutdownDone) {
      return;
    }
    this.blockers = blockers;
    this.dirty = true;
  }

  /** Lista estável de alvos;Callbacks só disparam na mudança de visibilidade. */
  setTargets(targets: readonly FogTarget[]): void {
    if (this.shutdownDone) {
      return;
    }
    this.targets = targets;
    this.dirty = true;
  }

  /**
   * Avança o orçamento e recompute quando necessário. Origem/ângulo são
   * providers da cena (normalmente o jogador e `player.aimAngle`).
   */
  update(deltaMs: number, origin: Vec2, aimDeg: number): void {
    if (this.shutdownDone || !finiteVec(origin) || !Number.isFinite(aimDeg)) {
      return;
    }

    this.elapsedMs += sanitizeMs(deltaMs);

    const moved =
      !Number.isFinite(this.lastX) ||
      Math.hypot(origin.x - this.lastX, origin.y - this.lastY) >
        this.moveEpsilonPx;
    const turned =
      !Number.isFinite(this.lastAimDeg) ||
      Math.abs(angleDeltaDeg(aimDeg, this.lastAimDeg)) > this.aimEpsilonDeg;

    if (!this.dirty && moved === false && turned === false && this.elapsedMs < this.intervalMs) {
      return;
    }

    this.recompute(origin, aimDeg);
  }

  /** `true` quando o alvo está visível no último recompute. */
  isVisible(id: string): boolean {
    return this.visibleIds.has(id);
  }

  /** Cópia dos ids visíveis (alarme/UI); alocação fora do caminho quente. */
  getVisibleIds(): string[] {
    return Array.from(this.visibleIds);
  }

  /** Libera referências; idempotente e seguro no SHUTDOWN de restart. */
  shutdown(): void {
    if (this.shutdownDone) {
      return;
    }
    this.shutdownDone = true;
    this.blockers = [];
    this.targets = [];
    this.visibleIds.clear();
    this.nextIds.clear();
  }

  /**
   * Verificação pontual (sem cache) para quem precisa decidir agora — por
   * exemplo a renderização de um emissivo. Não muta o estado do sistema.
   */
  isPointLit(point: Vec2, origin: Vec2, aimDeg: number): boolean {
    if (!finiteVec(point) || !finiteVec(origin) || !Number.isFinite(aimDeg)) {
      return false;
    }

    const cone: VisionCone = {
      angleDeg: aimDeg,
      halfAngleDeg: this.cone.halfAngleDeg,
      rangePx: this.cone.rangePx,
    };
    return isPointVisible(origin, point, cone, this.blockers);
  }

  private recompute(origin: Vec2, aimDeg: number): void {
    this.elapsedMs = 0;
    this.dirty = false;
    this.lastX = origin.x;
    this.lastY = origin.y;
    this.lastAimDeg = aimDeg;
    this.cone.angleDeg = aimDeg;

    this.nextIds.clear();
    for (const target of this.targets) {
      if (target.isActive?.() === false) {
        continue;
      }
      if (
        isEntityVisible(
          origin,
          { x: target.x, y: target.y, radiusPx: target.radiusPx },
          this.cone,
          this.blockers,
        )
      ) {
        this.nextIds.add(target.id);
      }
    }

    for (const target of this.targets) {
      const wasVisible = this.visibleIds.has(target.id);
      const isVisible = this.nextIds.has(target.id);
      if (wasVisible !== isVisible) {
        target.setVisible?.(isVisible);
      }
    }

    const previous = this.visibleIds;
    this.visibleIds = this.nextIds;
    this.nextIds = previous;
  }
}
