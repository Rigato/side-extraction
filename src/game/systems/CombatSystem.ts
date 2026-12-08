/**
 * Resolução de dano entre `Damageable`s.
 *
 * O sistema é a única porta que aplica dano de combate: valida a relação de
 * facção, publica `combat:hit` e, quando o alvo tem metadados de morte de
 * inimigo, publica `enemy:died` com posição e seed determinística para o loot.
 */
import { canDamage, type FactionId } from '../../shared/combat';
import { gameBus } from '../../shared/gameBus';
import type { Damageable } from '../../shared/ports';

export interface CombatDeathInfo {
  readonly archetypeId: string;
  readonly seed: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/**
 * Lê `deathInfo` de forma estrutural, sem exigir que o alvo importe este
 * módulo. Jogador e outros `Damageable` simplesmente não emitem `enemy:died`.
 */
function readDeathInfo(target: Damageable): CombatDeathInfo | null {
  if (!('deathInfo' in target)) {
    return null;
  }

  const raw: unknown = target.deathInfo;
  if (!isRecord(raw)) {
    return null;
  }

  const archetypeId = raw.archetypeId;
  const seed = raw.seed;

  if (typeof archetypeId !== 'string' || archetypeId === '') {
    return null;
  }
  if (typeof seed !== 'number' || !Number.isFinite(seed)) {
    return null;
  }

  return { archetypeId, seed };
}

export class CombatSystem {
  private readonly targets = new Map<string, Damageable>();
  private readonly deathEmitted = new Set<string>();

  /** Registra ou substitui um alvo pelo `id`. Reabilita emissão de morte. */
  register(target: Damageable): void {
    this.targets.set(target.id, target);
    this.deathEmitted.delete(target.id);
  }

  unregister(id: string): boolean {
    return this.targets.delete(id);
  }

  clear(): void {
    this.targets.clear();
    this.deathEmitted.clear();
  }

  /** Alvos vivos registrados; mortos ficam fora até um novo `register`. */
  getTargets(): readonly Damageable[] {
    return [...this.targets.values()].filter((target) => target.isAlive());
  }

  getTarget(id: string): Damageable | null {
    return this.targets.get(id) ?? null;
  }

  isHostile(source: FactionId, target: FactionId): boolean {
    return canDamage(source, target);
  }

  /**
   * Aplica dano se as facções forem hostis e o alvo estiver vivo.
   * Retorna `false` sem efeitos colaterais quando a regra não permite.
   */
  applyDamage(
    target: Damageable,
    amount: number,
    sourceFaction: FactionId,
  ): boolean {
    if (!Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    if (!target.isAlive()) {
      return false;
    }
    if (!canDamage(sourceFaction, target.faction)) {
      return false;
    }

    target.takeDamage(amount, sourceFaction);

    const center = target.center;
    gameBus.emit('combat:hit', {
      targetId: target.id,
      damage: amount,
      x: center.x,
      y: center.y,
    });

    if (!target.isAlive()) {
      this.emitDeath(target);
    }

    return true;
  }

  /** Conveniência para projéteis que carregam somente o `id` do alvo. */
  applyDamageById(
    targetId: string,
    amount: number,
    sourceFaction: FactionId,
  ): boolean {
    const target = this.targets.get(targetId);
    if (!target) {
      return false;
    }

    return this.applyDamage(target, amount, sourceFaction);
  }

  private emitDeath(target: Damageable): void {
    if (this.deathEmitted.has(target.id)) {
      return;
    }

    const info = readDeathInfo(target);
    if (!info) {
      return;
    }

    this.deathEmitted.add(target.id);
    const center = target.center;
    gameBus.emit('enemy:died', {
      archetypeId: info.archetypeId,
      x: center.x,
      y: center.y,
      seed: info.seed,
    });
  }
}
