/**
 * Regras de facção em runtime.
 *
 * A matriz em si é um contrato congelado (`src/shared/combat.ts`). Este
 * sistema apenas a expõe para os sistemas de gameplay, sem guardar estado:
 * mesma facção nunca se ataca; jogador, sucateiros e corporativos são hostis
 * entre si; alvos mortos são ignorados.
 */
import {
  canDamage as factionsCanDamage,
  getRelation as getFactionRelation,
  type FactionId,
  type Relation,
} from '../../shared/combat';
import type { Damageable } from '../../shared/ports';
import type { Vec2 } from '../../shared/state';

function distanceSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export class FactionSystem {
  /** Relação direcional entre duas facções. */
  getRelation(source: FactionId, target: FactionId): Relation {
    return getFactionRelation(source, target);
  }

  /** `true` somente para relação hostil. */
  isHostile(source: FactionId, target: FactionId): boolean {
    return factionsCanDamage(source, target);
  }

  /** Alias semântico para consumidores que falam em dano. */
  canDamage(source: FactionId, target: FactionId): boolean {
    return factionsCanDamage(source, target);
  }

  /** Hostil e vivo; o alvo é qualquer `Damageable` registrado. */
  isHostileTarget(source: FactionId, target: Damageable): boolean {
    return target.isAlive() && factionsCanDamage(source, target.faction);
  }

  /** Filtra alvos hostis e vivos preservando a ordem recebida. */
  filterHostiles(
    source: FactionId,
    targets: readonly Damageable[],
  ): Damageable[] {
    return targets.filter((target) => this.isHostileTarget(source, target));
  }

  /**
   * Hostil vivo mais próximo de `from`; empate resolvido por `id` para
   * determinismo. `maxRange` é inclusivo.
   */
  findNearestHostile(
    source: FactionId,
    from: Vec2,
    targets: readonly Damageable[],
    maxRange = Number.POSITIVE_INFINITY,
  ): Damageable | null {
    const maxRangeSq = maxRange * maxRange;
    let best: Damageable | null = null;
    let bestDistanceSq = Number.POSITIVE_INFINITY;

    for (const target of targets) {
      if (!this.isHostileTarget(source, target)) {
        continue;
      }

      const candidateDistanceSq = distanceSq(from, target.center);
      if (candidateDistanceSq > maxRangeSq) {
        continue;
      }

      if (
        best === null ||
        candidateDistanceSq < bestDistanceSq ||
        (candidateDistanceSq === bestDistanceSq && target.id < best.id)
      ) {
        best = target;
        bestDistanceSq = candidateDistanceSq;
      }
    }

    return best;
  }
}
