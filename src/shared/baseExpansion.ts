/**
 * WP3.1 — expansão da Base 2D: 3 alas construíveis, Serviços dos NPCs e
 * buff pré-raid do Médico.
 *
 * Módulo PURO (sem Phaser, React, Event Bus ou localStorage): as mesmas
 * regras alimentam o backend (`InventorySystem`), a persistência
 * (`persistence.ts`), a UI (`BaseOverlay`, `BaseHud`) e os testes.
 *
 * Decisões documentadas:
 * - Ala 1 (Abrigo Inicial) sempre desbloqueada.
 * - Ala 2 (Oficina & Arsenal): 1.200 CR + 10 Sucata + 3 Eletrônicos. Bônus
 *   persistente escolhido: −10% no custo de reparo e crafting (multiplicativo
 *   com o talento `logistics_discount`, aplicado no backend e nos previews da
 *   UI).
 * - Ala 3 (Ala Médica, Doca do Drone & Portão da Arena): 3.200 CR +
 *   12 Sucata + 8 Eletrônicos + 6 Suprimentos médicos. Libera Médico/Armário
 *   Médico, Especialista em Drones/Doca e o Portão da Arena.
 * - Upgrade do cofre do Drone (2×2 → 3×2): exige Ala 3 + 900 CR + 4 Eletrônicos.
 * - Buff pré-raid do Médico: 250 CR por raid; `max_hp` (+15 HP máximo) ou
 *   `resistance` (+10% resistência = dano recebido ×0,9). Um buff por vez,
 *   persistido em `preRaidBuff` e consumido ao iniciar a próxima raid.
 */
import { formatCredits } from './economy';
import { ITEM_DEFS, getItemDef, type GridItem, type GridSize, type ItemId } from './items';

export type BaseWingId = 1 | 2 | 3;
export const BASE_WING_IDS: readonly BaseWingId[] = [1, 2, 3];

export interface BaseWings {
  /** Alas liberadas, sempre em ordem crescente e com a Ala 1 presente. */
  readonly unlocked: readonly BaseWingId[];
}

export interface BaseCostItem {
  readonly defId: ItemId;
  readonly quantity: number;
}

export interface BaseCost {
  readonly credits: number;
  readonly items: readonly BaseCostItem[];
}

export const BASE_WING_COSTS: Readonly<Record<2 | 3, BaseCost>> = {
  2: {
    credits: 1200,
    items: [
      { defId: 'loot_scrap', quantity: 10 },
      { defId: 'loot_electronics', quantity: 3 },
    ],
  },
  3: {
    credits: 3200,
    items: [
      { defId: 'loot_scrap', quantity: 12 },
      { defId: 'loot_electronics', quantity: 8 },
      { defId: 'loot_medsupplies', quantity: 6 },
    ],
  },
};

/** WP3.1: custo do upgrade do cofre do Especialista em Drones. */
export const DRONE_SAFE_UPGRADE_COST: BaseCost = {
  credits: 900,
  items: [{ defId: 'loot_electronics', quantity: 4 }],
};

export const BASE_WING_DEFINITIONS: Readonly<
  Record<
    BaseWingId,
    {
      readonly id: BaseWingId;
      readonly name: string;
      readonly subtitle: string;
      readonly unlocks: readonly string[];
      readonly bonus: string | null;
    }
  >
> = {
  1: {
    id: 1,
    name: 'ALA 1 — ABRIGO INICIAL',
    subtitle: 'Elevador de incursão, comerciante, caixa de munição e stash.',
    unlocks: [
      'Elevador de Incursão',
      'Comerciante',
      'Caixa de Munição',
      'Stash principal',
    ],
    bonus: null,
  },
  2: {
    id: 2,
    name: 'ALA 2 — OFICINA & ARSENAL',
    subtitle: 'Mecânico, bancada de fabricação e rack de armas.',
    unlocks: ['Mecânico', 'Bancada', 'Rack de Armas'],
    bonus: '−10% no custo de reparo e fabricação',
  },
  3: {
    id: 3,
    name: 'ALA 3 — ALA MÉDICA, DOCA DO DRONE & PORTÃO DA ARENA',
    subtitle: 'Médico, armário médico, doca do drone e acesso à Arena.',
    unlocks: [
      'Médico',
      'Armário Médico',
      'Especialista em Drones',
      'Doca do Drone (cofre 2×2 → 3×2)',
      'Portão da Arena',
    ],
    bonus: 'Buff pré-raid do Médico e acesso ao Portão da Arena',
  },
};

/** Multiplicador de reparo/crafting concedido pela Ala 2. */
export const WING_2_COST_MULTIPLIER = 0.9;

/** Multiplicador efetivo de reparo/crafting (talento × bônus da Ala 2). */
export function baseRepairCraftCostMultiplier(
  wings: BaseWings | null | undefined,
): number {
  return isWingUnlocked(wings, 2) ? WING_2_COST_MULTIPLIER : 1;
}

export function createDefaultBaseWings(): BaseWings {
  return { unlocked: [1] };
}

export function isBaseWingId(value: unknown): value is BaseWingId {
  return value === 1 || value === 2 || value === 3;
}

/**
 * Canoniza as alas: valida ids, remove duplicatas, ordena e garante a Ala 1
 * (Abrigo Inicial sempre disponível). Valores inválidos são descartados aqui;
 * a validação estrita de save corrompido acontece no `parseSave`.
 */
export function normalizeBaseWings(
  raw: unknown,
): BaseWings {
  const source =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as { readonly unlocked?: unknown }).unlocked
      : Array.isArray(raw)
        ? raw
        : undefined;
  const set = new Set<BaseWingId>([1]);
  if (Array.isArray(source)) {
    for (const value of source) {
      if (isBaseWingId(value)) {
        set.add(value);
      }
    }
  }
  return { unlocked: [...set].sort((a, b) => a - b) };
}

export function isWingUnlocked(
  wings: BaseWings | null | undefined,
  wing: BaseWingId,
): boolean {
  if (wing === 1) {
    return true;
  }
  return wings?.unlocked.includes(wing) ?? false;
}

export function withWingUnlocked(wings: BaseWings, wing: BaseWingId): BaseWings {
  const unlocked = new Set<BaseWingId>([...wings.unlocked, 1, wing]);
  return { unlocked: [...unlocked].sort((a, b) => a - b) };
}

export function isArenaGateUnlocked(wings: BaseWings | null | undefined): boolean {
  return isWingUnlocked(wings, 3);
}

/* -------------------------------------------------------------------------- */
/* Buff pré-raid do Médico (Ala 3)                                            */
/* -------------------------------------------------------------------------- */

export type PreRaidBuffKind = 'max_hp' | 'resistance';

export interface PreRaidBuff {
  readonly kind: PreRaidBuffKind;
}

export const MEDIC_BUFF_COST_CR = 250;

export interface PreRaidBuffDef {
  readonly kind: PreRaidBuffKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly maxHpBonus: number;
  /** Multiplicador do dano recebido pelo operador na raid (0,9 = −10%). */
  readonly incomingDamageMultiplier: number;
}

export const PRE_RAID_BUFF_DEFS: Readonly<
  Record<PreRaidBuffKind, PreRaidBuffDef>
> = {
  max_hp: {
    kind: 'max_hp',
    label: '+15 HP MÁXIMO',
    shortLabel: '+15 HP',
    description: 'Aumenta o HP máximo do operador em 15 na próxima raid.',
    maxHpBonus: 15,
    incomingDamageMultiplier: 1,
  },
  resistance: {
    kind: 'resistance',
    label: '+10% RESISTÊNCIA',
    shortLabel: '+10% RES',
    description: 'Reduz em 10% todo o dano recebido na próxima raid.',
    maxHpBonus: 0,
    incomingDamageMultiplier: 0.9,
  },
};

export const PRE_RAID_BUFF_KINDS: readonly PreRaidBuffKind[] = [
  'max_hp',
  'resistance',
];

export function isPreRaidBuffKind(value: unknown): value is PreRaidBuffKind {
  return value === 'max_hp' || value === 'resistance';
}

export function normalizePreRaidBuff(raw: unknown): PreRaidBuff | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    !Array.isArray(raw) &&
    isPreRaidBuffKind((raw as { readonly kind?: unknown }).kind)
  ) {
    return { kind: (raw as { readonly kind: PreRaidBuffKind }).kind };
  }
  return null;
}

export interface PreRaidBuffEffect {
  readonly maxHpBonus: number;
  readonly incomingDamageMultiplier: number;
}

export function resolvePreRaidBuffEffect(
  buff: PreRaidBuff | null | undefined,
): PreRaidBuffEffect {
  if (!buff) {
    return { maxHpBonus: 0, incomingDamageMultiplier: 1 };
  }
  const def = PRE_RAID_BUFF_DEFS[buff.kind];
  return {
    maxHpBonus: def.maxHpBonus,
    incomingDamageMultiplier: def.incomingDamageMultiplier,
  };
}

/* -------------------------------------------------------------------------- */
/* Custos / materiais                                                        */
/* -------------------------------------------------------------------------- */

export interface GridItemsView {
  readonly items: readonly GridItem[];
}

/** Soma unidades de `defId` em uma grade (Stash, Mochila, Cinto etc.). */
export function countDefInGrid(
  grid: GridItemsView | null | undefined,
  defId: ItemId,
): number {
  if (!grid) {
    return 0;
  }
  let total = 0;
  for (const entry of grid.items) {
    if (entry.instance.defId === defId) {
      total += entry.instance.quantity;
    }
  }
  return total;
}

/**
 * Soma unidades de `defId` em Stash + Mochila + Cinto (P6.4: paridade total
 * do cinto). O `belt` é opcional e retrocompatível — omitido, preserva a
 * contagem legada apenas Stash/Mochila.
 */
export function countDefInBaseMaterials(
  defId: ItemId,
  stash: GridItemsView | null | undefined,
  backpack: GridItemsView | null | undefined,
  belt: GridItemsView | null | undefined = null,
): number {
  return (
    countDefInGrid(stash, defId) +
    countDefInGrid(backpack, defId) +
    countDefInGrid(belt, defId)
  );
}

export interface BaseCostCheck {
  readonly creditsShort: number;
  readonly missing: readonly BaseCostItem[];
  readonly affordable: boolean;
}

/**
 * Verifica saldo e materiais (Stash + Mochila + Cinto opcional) sem mutar
 * nada. O `belt` opcional preserva chamadas antigas com 4 argumentos.
 */
export function checkBaseCost(
  cost: BaseCost,
  credits: number,
  stash: GridItemsView | null | undefined,
  backpack: GridItemsView | null | undefined,
  belt: GridItemsView | null | undefined = null,
): BaseCostCheck {
  const creditsShort = Math.max(0, cost.credits - Math.max(0, credits));
  const missing: BaseCostItem[] = [];
  for (const item of cost.items) {
    const have = countDefInBaseMaterials(item.defId, stash, backpack, belt);
    if (have < item.quantity) {
      missing.push({ defId: item.defId, quantity: item.quantity - have });
    }
  }
  return {
    creditsShort,
    missing,
    affordable: creditsShort === 0 && missing.length === 0,
  };
}

/** Rótulo curto de custo: `1.200 CR + 10× Sucata + 3× Eletrônicos`. */
export function formatBaseCost(cost: BaseCost): string {
  const parts = [formatCredits(cost.credits)];
  for (const item of cost.items) {
    const def = getItemDef(item.defId);
    parts.push(`${item.quantity}× ${def?.name ?? item.defId}`);
  }
  return parts.join(' + ');
}

/** Rótulo de item de custo (fallback seguro para defIds desconhecidos). */
export function baseCostItemName(defId: ItemId): string {
  return ITEM_DEFS[defId]?.name ?? getItemDef(defId)?.name ?? defId;
}

/**
 * Grade-alvo do cofre após upgrade (2×2 → 3×2). Exposta aqui para a UI e o
 * backend não divergirem do contrato.
 */
export const DRONE_UPGRADED_SAFE_GRID: GridSize = { w: 3, h: 2 };
