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
  clampReduction,
  combineDamageReduction,
  MAX_PLAYER_DAMAGE_REDUCTION,
  type FactionId,
} from '../../shared/combat';
import {
  computeEquipmentWear,
  durabilityScaledReduction,
  type ArmorWear,
} from '../../shared/durability';
import { gameBus } from '../../shared/gameBus';
import { getItemDef, type ItemId } from '../../shared/items';
import type { LootRoll } from '../../shared/loot';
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

function slotEquipmentReduction(
  inventory: InventoryUiState | null,
  slot: 'armor' | 'helmet',
): number {
  const item = inventory?.loadout.equipment?.[slot];
  if (!item) {
    return 0;
  }

  const def = getItemDef(item.defId);
  const equipment = def?.equipment;
  if (!equipment || equipment.slot !== slot) {
    return 0;
  }

  // P2.1: redução escala linearmente com a durabilidade (0 = sem redução).
  return durabilityScaledReduction(
    clampReduction(equipment.damageReduction ?? 0),
    item,
    def,
  );
}

interface DefensePiece {
  readonly slot: 'armor' | 'helmet';
  readonly instanceId: string;
  readonly effectiveReduction: number;
}

function resolveDefensePiece(
  inventory: InventoryUiState | null,
  slot: 'armor' | 'helmet',
): DefensePiece | null {
  const item = inventory?.loadout.equipment?.[slot];
  if (!item) {
    return null;
  }

  const def = getItemDef(item.defId);
  const equipment = def?.equipment;
  if (!def || !equipment || equipment.slot !== slot) {
    return null;
  }

  const base = clampReduction(equipment.damageReduction ?? 0);
  const effectiveReduction = durabilityScaledReduction(base, item, def);
  if (effectiveReduction <= 0) {
    return null;
  }

  return {
    slot,
    instanceId: item.instanceId,
    effectiveReduction,
  };
}

/** Redução física do item no slot `armor` (puro; sem armadura = 0). */
export function resolvePlayerArmorSlotReduction(
  inventory: InventoryUiState | null,
): number {
  return slotEquipmentReduction(inventory, 'armor');
}

/** Redução física do item no slot `helmet` (puro; sem capacete = 0). */
export function resolvePlayerHelmetReduction(
  inventory: InventoryUiState | null,
): number {
  return slotEquipmentReduction(inventory, 'helmet');
}

/**
 * Redução efetiva do operador: armadura + capacete, com clamp em 0,65.
 *
 * O nome histórico é mantido porque os consumidores/testes existentes o
 * importam; a partir do P2.1 ele soma o capacete (`equipment.helmet`) sem
 * duplicar a penetração. Valores absurdos/negativos de save adulterado são
 * normalizados em [0, 1] antes da soma.
 */
export function resolvePlayerArmorReduction(
  inventory: InventoryUiState | null,
): number {
  return combineDamageReduction(
    resolvePlayerArmorSlotReduction(inventory),
    resolvePlayerHelmetReduction(inventory),
    MAX_PLAYER_DAMAGE_REDUCTION,
  );
}

/** Resistência a gás do capacete/máscara equipados (puro; sem máscara = 0). */
export function resolvePlayerGasResistance(
  inventory: InventoryUiState | null,
): number {
  const helmet = inventory?.loadout.equipment?.helmet;
  if (!helmet) {
    return 0;
  }

  const def = getItemDef(helmet.defId);
  const equipment = def?.equipment;
  if (!def || !equipment || equipment.slot !== 'helmet') {
    return 0;
  }

  // P2.1: resistência a gás também escala com a durabilidade da máscara.
  return durabilityScaledReduction(
    clampReduction(equipment.gasResistance ?? 0),
    helmet,
    def,
  );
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

/** Lê o loot carregado pelo inimigo de forma estrutural (WP2.2). */
function readCarriedLoot(target: Damageable): readonly LootRoll[] {
  if (!('carriedLoot' in target)) {
    return [];
  }
  const raw: unknown = target.carriedLoot;
  if (!Array.isArray(raw)) {
    return [];
  }
  const rolls: LootRoll[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const defId = entry.defId;
    const quantity = entry.quantity;
    if (typeof defId !== 'string' || defId === '') {
      continue;
    }
    if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) {
      continue;
    }
    const def = getItemDef(defId as ItemId);
    if (!def) {
      continue;
    }
    rolls.push({ defId: def.id, quantity: Math.floor(quantity) });
  }
  return rolls;
}

/** Redução de armadura própria do arquétipo inimigo (WP2.2). */
function readEnemyDamageReduction(target: Damageable): number {
  if (!('archetype' in target)) {
    return 0;
  }
  const raw: unknown = (target as { readonly archetype?: unknown }).archetype;
  if (!isRecord(raw)) {
    return 0;
  }
  const reduction = raw.damageReduction;
  return typeof reduction === 'number' ? clampReduction(reduction) : 0;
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
    penetration = 0,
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
    // P2.1: a redução efetiva considera a durabilidade e o golpe desgasta as
    // peças que absorveram dano.
    const { damage, wear } = this.computeTargetReduction(
      target,
      amount,
      penetration,
    );

    target.takeDamage(damage, sourceFaction);
    this.emitEquipmentWear(wear);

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
    penetration = 0,
  ): boolean {
    const target = this.targets.get(targetId);
    if (!target) {
      return false;
    }

    return this.applyDamage(target, amount, sourceFaction, penetration);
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

    const { damage, wear } = this.computeTargetReduction(target, amount, 0);
    target.takeDamage(damage, hostileSourceFor(target.faction));
    this.emitEquipmentWear(wear);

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
  private computeTargetReduction(
    target: Damageable,
    amount: number,
    penetration = 0,
  ): { readonly damage: number; readonly wear: readonly ArmorWear[] } {
    if (target.faction !== 'player') {
      const enemyReduction = readEnemyDamageReduction(target);
      if (enemyReduction <= 0) {
        return { damage: amount, wear: [] };
      }
      const pen = clampReduction(penetration);
      return {
        damage: applyArmorReduction(amount, enemyReduction * (1 - pen)),
        wear: [],
      };
    }

    const inventory = this.getInventory();
    const armor = resolveDefensePiece(inventory, 'armor');
    const helmet = resolveDefensePiece(inventory, 'helmet');
    const reduction = combineDamageReduction(
      armor?.effectiveReduction ?? 0,
      helmet?.effectiveReduction ?? 0,
      MAX_PLAYER_DAMAGE_REDUCTION,
    );
    const pen = clampReduction(penetration);
    // A penetração reduz UMA vez a fração combinada (armadura + capacete).
    const damage = applyArmorReduction(amount, reduction * (1 - pen));
    const absorbed = Math.max(0, amount - damage);

    const pieces: { slot: 'armor' | 'helmet'; instanceId: string; effectiveReduction: number }[] = [];
    if (armor) {
      pieces.push({
        slot: 'armor',
        instanceId: armor.instanceId,
        effectiveReduction: armor.effectiveReduction,
      });
    }
    if (helmet) {
      pieces.push({
        slot: 'helmet',
        instanceId: helmet.instanceId,
        effectiveReduction: helmet.effectiveReduction,
      });
    }

    return {
      damage,
      wear: computeEquipmentWear({ absorbedDamage: absorbed, pieces }),
    };
  }

  private emitEquipmentWear(wear: readonly ArmorWear[]): void {
    for (const entry of wear) {
      gameBus.emit('equipment:wear', {
        slot: entry.slot,
        instanceId: entry.instanceId,
        amount: entry.amount,
      });
    }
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
    const extraLoot = readCarriedLoot(target);
    gameBus.emit('enemy:died', {
      archetypeId: info.archetypeId,
      x: center.x,
      y: center.y,
      seed: info.seed,
      ...(extraLoot.length > 0 ? { extraLoot } : {}),
    });
  }
}
