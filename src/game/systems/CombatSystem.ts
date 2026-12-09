/**
 * Resolução de dano entre `Damageable`s.
 *
 * O sistema é a única porta que aplica dano de combate: valida a relação de
 * facção, publica `combat:hit` e, quando o alvo tem metadados de morte de
 * inimigo, publica `enemy:died` com posição e seed determinística para o loot.
 *
 * v0.3.2 (E3): o dano hostil contra o operador passa por `applyArmorReduction`
 * com a armadura publicada no último `inventory:state`. A redução acontece
 * AQUI, antes de `Player.takeDamage` — o dono do HP continua validando
 * quantidade e i-frames, então a janela de invulnerabilidade não muda.
 */
import {
  applyArmorReduction,
  canDamage,
  type FactionId,
} from '../../shared/combat';
import { gameBus } from '../../shared/gameBus';
import { getItemDef } from '../../shared/items';
import type { Damageable } from '../../shared/ports';
import type { InventoryUiState } from '../../shared/state';

export interface CombatDeathInfo {
  readonly archetypeId: string;
  readonly seed: number;
}

/** Fachada do estado de inventário que o sistema consulta para a armadura. */
export type CombatInventoryProvider = () => InventoryUiState | null;

export interface CombatSystemOptions {
  /**
   * Inventário publicado. Default: `gameBus.getInventory()` — o
   * `InventorySystem` publica no boot e a cada commit, então as duas cenas
   * (raid e sala de teste) ganham a armadura sem wiring extra.
   */
  readonly getInventory?: CombatInventoryProvider;
}

/**
 * Fração de redução da armadura equipada (pura, testável sem Phaser).
 *
 * Lê o item de `loadout.equipment.armor` e o `EquipmentDef` correspondente;
 * sem armadura (ou com definição que não é de armadura) devolve `0`. A fração
 * é normalizada em [0, 1]: dano negativo/absurdo vindo de um save adulterado
 * não amplia o dano recebido.
 */
export function resolvePlayerArmorReduction(
  inventory: InventoryUiState | null,
): number {
  const armor = inventory?.loadout.equipment?.armor;
  if (!armor) {
    return 0;
  }

  const equipment = getItemDef(armor.defId)?.equipment;
  if (!equipment || equipment.slot !== 'armor') {
    return 0;
  }

  const reduction = equipment.damageReduction;
  if (typeof reduction !== 'number' || !Number.isFinite(reduction)) {
    return 0;
  }

  return Math.min(1, Math.max(0, reduction));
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

/**
 * Facção usada SOMENTE para atravessar a guarda `canDamage` dentro de
 * `takeDamage` de Player/Enemy. A explosão é dano ambiental: o operador se
 * fere com a própria granada e inimigos são atingidos pelo mesmo raio.
 * Nenhuma outra decisão de combate usa este valor.
 */
function hostileSourceFor(faction: FactionId): FactionId {
  return faction === 'player' ? 'scavenger' : 'player';
}

export class CombatSystem {
  private readonly targets = new Map<string, Damageable>();
  private readonly deathEmitted = new Set<string>();
  private readonly getInventory: CombatInventoryProvider;

  constructor(options: CombatSystemOptions = {}) {
    this.getInventory =
      options.getInventory ??
      ((): InventoryUiState | null => gameBus.getInventory());
  }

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

    // v0.3.2 (E3): a armadura só vale para o operador e só no dano hostil já
    // validado acima (debug/morte por relógio não passam por este caminho).
    const damage = this.applyTargetReduction(target, amount);

    target.takeDamage(damage, sourceFaction);

    const center = target.center;
    gameBus.emit('combat:hit', {
      targetId: target.id,
      damage,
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

  /**
   * Dano de ÁREA (v0.4/D3): uma explosão atinge a todos no raio,
   * **inclusive o operador que arremessou a granada** (auto-dano com queda
   * radial é o que impede a granada de ser um win-button).
   *
   * Diferenças em relação a `applyDamage`:
   *
   * - não há checagem `canDamage`: dano ambiental não respeita facções;
   * - `Player.takeDamage` e `Enemy.takeDamage` repetem a checagem de facção
   *   internamente, então o receptor recebe uma facção hostil apenas para
   *   passar por essa guarda (a granada é do jogador, mas o dano é do mundo);
   * - a armadura do operador **reduz também** — colete é proteção contra
   *   estilhaços e o dano é "dano recebido", coerente com a regra v0.3.2.
   *   A queda radial em si vem de `explosionMath`, não daqui.
   *
   * O `combat:hit` publicado é o dano efetivo (já reduzido), pelo mesmo
   * contrato de `applyDamage`.
   */
  applyExplosionDamage(target: Damageable, amount: number): boolean {
    if (!Number.isFinite(amount) || amount <= 0) {
      return false;
    }
    if (!target.isAlive()) {
      return false;
    }

    const damage = this.applyTargetReduction(target, amount);
    target.takeDamage(damage, hostileSourceFor(target.faction));

    const center = target.center;
    gameBus.emit('combat:hit', {
      targetId: target.id,
      damage,
      x: center.x,
      y: center.y,
    });

    if (!target.isAlive()) {
      this.emitDeath(target);
    }

    return true;
  }

  /**
   * Reduz o dano pela armadura do OPERADOR (facção `player`); qualquer outro
   * alvo (inimigos) recebe o valor original. O `Player` não é importado aqui:
   * a leitura é estrutural pelo estado publicado, o que mantém o sistema
   * engine-free e evita ciclo com `entities/Player`.
   */
  private applyTargetReduction(target: Damageable, amount: number): number {
    if (target.faction !== 'player') {
      return amount;
    }

    return applyArmorReduction(
      amount,
      resolvePlayerArmorReduction(this.getInventory()),
    );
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
