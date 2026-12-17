/**
 * Regras puras da raid: relógio, canal de extração, stats e kit básico.
 *
 * WP0 congelou os tipos, constantes e assinaturas; o WP2 implementou as
 * funções. Este módulo não importa Phaser nem React e não guarda estado.
 */
import type { BaseWings, PreRaidBuff } from './baseExpansion';
import type { BiomeProgress } from './biomes';
import {
  getItemDurability,
  getItemMaxDurability,
} from './durability';
import { BACKPACK_GRID, getItemDef, ITEM_DEFS } from './items';
import type { GridItem, ItemInstance } from './items';
import { itemWeight } from './inventoryMath';
import { createEmptyBelt, type SerializedGrid } from './persistence';
import type { SaveV3 } from './persistence';
import { mulberry32 } from './rng';
import type { Progression } from './skills';

export type RunOutcome = 'extracted' | 'dead';

export type RunEndCause = 'killed' | 'timeout' | 'extraction';

export interface RaidClockState {
  remainingMs: number;
}

export interface ExtractionChannelState {
  extractionId: string | null;
  heldMs: number;
}

export interface RaidConfig {
  clockDefaultMs: number;
  /** Avisos em ordem decrescente: 3:00 e 0:30. */
  clockWarnMs: [number, number];
  extractionRadiusPx: number;
  extractionChannelMs: number;
  minRooms: number;
  maxRooms: number;
}

export const RAID_CONFIG: RaidConfig = {
  clockDefaultMs: 900_000,
  clockWarnMs: [180_000, 30_000],
  extractionRadiusPx: 64,
  extractionChannelMs: 3_000,
  minRooms: 8,
  maxRooms: 12,
};

export interface BasicKitConfig {
  pistolDefId: 'weapon_pistol';
  ammo9mm: 45;
  ammo12g: 16;
  medkits: 1;
}

export const BASIC_KIT: BasicKitConfig = {
  pistolDefId: 'weapon_pistol',
  ammo9mm: 45,
  ammo12g: 16,
  medkits: 1,
};

export interface RunStats {
  outcome: RunOutcome;
  cause: RunEndCause;
  seed: number;
  elapsedMs: number;
  kills: number;
  /** Extração: o que está indo no personagem. */
  carried: { itemCount: number; weightKg: number; value: number } | null;
  /** Morte: o que foi perdido (capturado antes de limpar a mochila). */
  lost: { defId: string; name: string; quantity: number }[] | null;
}

export interface BasicKitGrant {
  equipPistol: boolean;
  ammo9mm: number;
  ammo12g: number;
  medkits: number;
  /**
   * P5.10 (anti-softlock): presente como `true` somente quando o contexto
   * sinaliza `hasAnyBackpack === false`. O chamador deve conceder
   * `1× equip_backpack_pouch` equipada no slot de mochila (grade 3×3).
   * Ausente nos grants legados/contextos sem a informação.
   */
  equipPouch?: boolean;
}

/**
 * Contexto global (todas as grades: loadout, mochila, cinto, stash, safeGrid)
 * para a regra estrita do kit básico (P5.1/P5.10).
 */
export interface BasicKitContext {
  readonly hasAnyWeapon: boolean;
  readonly totalAmmo: number;
  readonly totalMedkits: number;
  /**
   * P5.10: `false` explicita que o jogador não possui NENHUMA mochila (nem
   * equipada nem na stash/outras grades) ⇒ o grant inclui `equipPouch: true`.
   * Ausente/`true` preserva o contrato legado (sem `equipPouch`).
   */
  readonly hasAnyBackpack?: boolean;
}

/* -------------------------------------------------------------------------- */
/* Implementação do WP2                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Limite de avanço por tick, em ms.
 *
 * Espelha o padrão anti-salto do `StatePublisher` (`Math.min(delta, 250)`):
 * um frame lento (troca de aba, GC, breakpoint) não deve drenar o relógio nem
 * pular o canal de extração. O efeito residual de um delta maior é perdido de
 * propósito — é preferível perder alguns milissegundos a aceitar um salto.
 */
export const MAX_TICK_DELTA_MS = 250;

/**
 * Normaliza o delta de entrada: negativo, zero, `NaN` e infinito viram 0;
 * qualquer valor positivo é limitado a `MAX_TICK_DELTA_MS`.
 */
function clampDeltaMs(deltaMs: number): number {
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) {
    return 0;
  }

  return Math.min(deltaMs, MAX_TICK_DELTA_MS);
}

function clampRemainingMs(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Decrementa o relógio da raid em até `MAX_TICK_DELTA_MS`.
 *
 * `state` não é mutado: o retorno é sempre um objeto novo. O restante nunca
 * fica negativo — o relógio satura em 0 e o chamador decide o fim da run.
 */
export function tickClock(state: RaidClockState, deltaMs: number): RaidClockState {
  const remainingMs = Math.max(0, clampRemainingMs(state.remainingMs) - clampDeltaMs(deltaMs));
  return { remainingMs };
}

/**
 * Próximo aviso de relógio recém-cruzado, ou `null`.
 *
 * Considera apenas os marcos de `RAID_CONFIG.clockWarnMs` que já foram
 * cruzados (`remainingMs <= marco`) e ainda não estão em `warned`. Quando mais
 * de um marco foi cruzado de uma vez (delta grande, pausa), devolve o MAIOR
 * primeiro; o chamador registra o retorno em `warned` e pergunta de novo no
 * tick seguinte para receber o marco menor. Assim cada marco dispara uma
 * única vez e na ordem decrescente.
 */
export function shouldWarn(
  remainingMs: number,
  warned: ReadonlyArray<number>,
): number | null {
  let next: number | null = null;

  for (const markMs of RAID_CONFIG.clockWarnMs) {
    if (remainingMs <= markMs && !warned.includes(markMs)) {
      if (next === null || markMs > next) {
        next = markMs;
      }
    }
  }

  return next;
}

/**
 * Avança o canal de extração em até `MAX_TICK_DELTA_MS`.
 *
 * - `extractionId === null`, `inRange === false` ou `damaged === true` cancelam
 *   o canal: `{ extractionId: null, heldMs: 0 }`.
 * - Um tick que (re)inicia o canal em um `extractionId` diferente do estado
 *   apenas registra o alvo com `heldMs: 0`; o progresso começa no tick
 *   seguinte. Isso vale para começar do zero e para trocar de ponto.
 * - Enquanto o mesmo ponto permanece elegível, `heldMs` acumula até o total de
 *   `RAID_CONFIG.extractionChannelMs` (saturação no total).
 *
 * A conclusão é responsabilidade do chamador (`heldMs >= extractionChannelMs`).
 * `state` não é mutado.
 */
export function tickChannel(
  state: ExtractionChannelState,
  deltaMs: number,
  inRange: boolean,
  damaged: boolean,
  extractionId: string | null,
): ExtractionChannelState {
  if (extractionId === null || !inRange || damaged) {
    return { extractionId: null, heldMs: 0 };
  }

  if (state.extractionId !== extractionId) {
    return { extractionId, heldMs: 0 };
  }

  const heldMs = Math.min(
    RAID_CONFIG.extractionChannelMs,
    clampRemainingMs(state.heldMs) + clampDeltaMs(deltaMs),
  );

  return { extractionId, heldMs };
}

function emptyGrant(): BasicKitGrant {
  return { equipPistol: false, ammo9mm: 0, ammo12g: 0, medkits: 0 };
}

/**
 * Regra estrita do kit básico (P5.1) + anti-softlock de mochila (P5.10).
 *
 * Elegível a pistola/munição/medkit somente quando `!hasAnyWeapon &&
 * totalAmmo <= 0`: equipa a pistola, entrega `BASIC_KIT.ammo9mm` (45× 9mm) e
 * `1` medkit apenas se `totalMedkits === 0`; `ammo12g` é sempre 0. Com
 * qualquer arma ou munição total positiva, os campos de pistol/ammo/medkits
 * ficam zerados (grant vazio legado).
 *
 * P5.10: `equipPouch: true` é decidido FORA desse early-return — sempre que
 * `context.hasAnyBackpack === false` (inclusive com arma/munição presentes,
 * para não travar o jogador após perder a mochila na morte). Quando o campo
 * `hasAnyBackpack` é omitido ou `true`, a chave `equipPouch` NÃO aparece no
 * retorno, preservando `toEqual` e o comportamento dos grants legados.
 */
export function buildBasicKitGrant(context: BasicKitContext): BasicKitGrant {
  const equipPouch = context.hasAnyBackpack === false;
  const pouchField = equipPouch ? { equipPouch: true } : {};

  if (context.hasAnyWeapon || context.totalAmmo > 0) {
    return { ...emptyGrant(), ...pouchField };
  }

  return {
    equipPistol: true,
    ammo9mm: BASIC_KIT.ammo9mm,
    ammo12g: 0,
    medkits: context.totalMedkits === 0 ? 1 : 0,
    ...pouchField,
  };
}

/** Valor de uma instância, incluindo mods acoplados recursivamente. */
function instanceValue(instance: ItemInstance): number {
  const def = getItemDef(instance.defId);
  let total = (def?.value ?? 0) * instance.quantity;

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        total += instanceValue(mod);
      }
    }
  }

  return total;
}

/**
 * Resumo do que o personagem está carregando ao extrair.
 *
 * `itemCount` conta instâncias (não unidades de pilha); peso soma quantidade ×
 * peso unitário e mods acoplados (via `itemWeight`); valor soma quantidade ×
 * valor unitário e mods. A mochila não é mutada.
 */
export function computeCarried(
  items: ReadonlyArray<GridItem>,
): { itemCount: number; weightKg: number; value: number } {
  let weightKg = 0;
  let value = 0;

  for (const item of items) {
    weightKg += itemWeight(item.instance, ITEM_DEFS);
    value += instanceValue(item.instance);
  }

  return { itemCount: items.length, weightKg, value };
}

/**
 * Resumo do que é perdido na morte/expiração: agrega por `defId`, somando as
 * quantidades das pilhas. A ordem é determinística e independente de locale
 * (comparação binária de `defId`).
 *
 * Mods acoplados a uma arma não viram linhas separadas: a arma é listada como
 * um item só (o valor/peso deles entra em `computeCarried`). Entradas com
 * `defId` desconhecido usam o próprio id como nome, em vez de lançar.
 */
export function computeLost(
  items: ReadonlyArray<GridItem>,
): { defId: string; name: string; quantity: number }[] {
  const byDefId = new Map<string, number>();

  for (const item of items) {
    const { defId, quantity } = item.instance;
    byDefId.set(defId, (byDefId.get(defId) ?? 0) + quantity);
  }

  return [...byDefId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([defId, quantity]) => ({
      defId,
      name: getItemDef(defId)?.name ?? defId,
      quantity,
    }));
}

/* -------------------------------------------------------------------------- */
/* Política de morte/abandono determinística (P5.10)                          */
/* -------------------------------------------------------------------------- */

/** Chance de perda de armadura ou capacete equipados na morte/abandono. */
export const DEATH_ARMOR_LOSS_CHANCE = 0.45;

/** Fração mínima da durabilidade atual perdida por peça sobrevivente/arma. */
export const DEATH_DURABILITY_DAMAGE_MIN = 0.2;

/** Fração máxima da durabilidade atual perdida por peça sobrevivente/arma. */
export const DEATH_DURABILITY_DAMAGE_MAX = 0.6;

/** Snapshot estrutural dos slots de equipamento (Save V4/V3 sem equipment). */
export interface DeathPenaltyEquipmentSnapshot {
  readonly armor?: ItemInstance | null;
  readonly helmet?: ItemInstance | null;
  readonly belt?: ItemInstance | null;
  readonly backpack?: ItemInstance | null;
}

export interface DeathPenaltyInput {
  /** Seed determinística: inteiro truncado `>>> 0` ou string via FNV-1a. */
  readonly seed: number | string;
  readonly equipment?: DeathPenaltyEquipmentSnapshot | null;
  /** Slots equipados `[0]` e `[1]` (extras são ignorados). */
  readonly weapons?: readonly (ItemInstance | null | undefined)[];
}

export interface DeathPenaltyLostItem {
  readonly defId: string;
  readonly name: string;
  readonly quantity: number;
}

export type DeathPenaltyDamageSlot = 'armor' | 'helmet' | 'weapon0' | 'weapon1';

export interface DeathPenaltyDamage {
  readonly slot: DeathPenaltyDamageSlot;
  readonly instanceId: string;
  readonly defId: string;
  readonly before: number;
  readonly after: number;
  /** Perda efetiva (`before - after`, ≥ 0). */
  readonly loss: number;
}

export interface DeathPenaltyEquipmentResult {
  readonly armor: ItemInstance | null;
  readonly helmet: ItemInstance | null;
  readonly belt: null;
  readonly backpack: null;
}

export interface DeathPenaltyResult {
  /** Equipamento normalizado: backpack/belt sempre null; armor/helmet conforme rolagem. */
  readonly equipment: DeathPenaltyEquipmentResult;
  /** Armas clonadas/danificadas (nunca perdidas); sempre dois slots. */
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
  /** Mochila, cinto e peças de armadura/capacete perdidas (quantidade 1). */
  readonly lostEquipped: DeathPenaltyLostItem[];
  /** Peças que sofreram dano de durabilidade (antes/depois), em ordem de rolagem. */
  readonly damaged: DeathPenaltyDamage[];
}

/**
 * Normaliza a seed de morte: número truncado/`>>> 0`; string via FNV-1a
 * 32-bit sobre as unidades UTF-16 (determinístico, sem locale). Inválidos ⇒ 0.
 */
function normalizeDeathPenaltySeed(seed: number | string): number {
  if (typeof seed === 'number') {
    return Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0;
  }
  const text = typeof seed === 'string' ? seed : String(seed);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function cloneItemInstance(instance: ItemInstance): ItemInstance {
  const clone: ItemInstance = { ...instance };
  if (instance.mods) {
    const mods: NonNullable<ItemInstance['mods']> = {};
    const keys = Object.keys(instance.mods) as Array<
      keyof NonNullable<ItemInstance['mods']>
    >;
    for (const key of keys) {
      const mod = instance.mods[key];
      if (mod) {
        mods[key] = cloneItemInstance(mod);
      }
    }
    clone.mods = mods;
  }
  return clone;
}

function lostEquippedEntry(instance: ItemInstance): DeathPenaltyLostItem {
  return {
    defId: instance.defId,
    name: getItemDef(instance.defId)?.name ?? instance.defId,
    quantity: 1,
  };
}

function applyDeathDurabilityDamage(
  instance: ItemInstance,
  roll: number,
  slot: DeathPenaltyDamageSlot,
  damaged: DeathPenaltyDamage[],
): ItemInstance {
  const clone = cloneItemInstance(instance);
  const def = getItemDef(instance.defId);
  const max = getItemMaxDurability(def ?? instance.defId);
  if (max <= 0) {
    // Sem durabilidade declarada: comportamento seguro, sem alterar a instância.
    return clone;
  }

  const current = getItemDurability(instance, def ?? null);
  const safeRoll = Number.isFinite(roll) ? Math.min(1, Math.max(0, roll)) : 0;
  const ratio =
    DEATH_DURABILITY_DAMAGE_MIN +
    safeRoll * (DEATH_DURABILITY_DAMAGE_MAX - DEATH_DURABILITY_DAMAGE_MIN);
  const loss = Math.max(1, Math.round(current * ratio));
  const after = Math.max(0, current - loss);
  clone.durability = after;

  if (after < current) {
    damaged.push({
      slot,
      instanceId: instance.instanceId,
      defId: instance.defId,
      before: current,
      after,
      loss: current - after,
    });
  }

  return clone;
}

/**
 * Política de morte/abandono pura e determinística (P5.10).
 *
 * PRNG `mulberry32` derivado de `seed`; NUNCA usa `Math.random`/`Date.now` e
 * nunca muta as instâncias de entrada. Regras:
 * 1. `backpack` e `belt` equipados são SEMPRE perdidos (sem rolagem) e entram
 *    em `lostEquipped` (ordem: backpack, belt).
 * 2. `armor` e `helmet` equipados rolam perda com `DEATH_ARMOR_LOSS_CHANCE`
 *    (`roll < 0.45` perde; `>= 0.45` preserva). Se perdidos, entram em
 *    `lostEquipped` logo após backpack/belt (ordem: armor, helmet). Se
 *    preservados, sofrem dano de 20%–60% da durabilidade atual.
 * 3. Armas `weapons[0]`/`weapons[1]` nunca são perdidas, apenas danificadas
 *    em 20%–60% da durabilidade atual.
 * 4. Ordem FIXA de consumo do PRNG:
 *    a) rolagem de perda da armadura (se equipada);
 *    b) rolagem de perda do capacete (se equipado);
 *    c) rolagem de dano da armadura sobrevivente (se houver);
 *    d) rolagem de dano do capacete sobrevivente (se houver);
 *    e) rolagem de dano da arma do slot 0 (se houver);
 *    f) rolagem de dano da arma do slot 1 (se houver).
 *    Cada rolagem de dano usa `ratio = 0.20 + roll × 0.40`;
 *    `loss = max(1, round(current × ratio))`; `after = max(0, current - loss)`.
 * 5. Stash e Cofre Pet não são conhecidos aqui e nunca são tocados.
 *
 * Saída estável para WP2/WP3: `equipment` normalizado (backpack/belt null),
 * `weapons` em tupla de 2 slots clonados, `lostEquipped` no formato
 * `{ defId, name, quantity: 1 }` e `damaged` (aditivo) com `slot/instanceId/
 * defId/before/after/loss`.
 */
export function resolveDeathPenalty(input: DeathPenaltyInput): DeathPenaltyResult {
  const rng = mulberry32(normalizeDeathPenaltySeed(input.seed));
  const equipmentInput = input.equipment ?? {};
  const lostEquipped: DeathPenaltyLostItem[] = [];
  const damaged: DeathPenaltyDamage[] = [];

  if (equipmentInput.backpack) {
    lostEquipped.push(lostEquippedEntry(equipmentInput.backpack));
  }
  if (equipmentInput.belt) {
    lostEquipped.push(lostEquippedEntry(equipmentInput.belt));
  }

  const armorInstance = equipmentInput.armor ?? null;
  const helmetInstance = equipmentInput.helmet ?? null;

  // (a) e (b): rolagens de perda de armadura e capacete, nesta ordem.
  const armorLost = armorInstance ? rng() < DEATH_ARMOR_LOSS_CHANCE : false;
  const helmetLost = helmetInstance ? rng() < DEATH_ARMOR_LOSS_CHANCE : false;

  let armor: ItemInstance | null = null;
  if (armorInstance) {
    if (armorLost) {
      lostEquipped.push(lostEquippedEntry(armorInstance));
    } else {
      // (c): dano da armadura sobrevivente.
      armor = applyDeathDurabilityDamage(
        armorInstance,
        rng(),
        'armor',
        damaged,
      );
    }
  }

  let helmet: ItemInstance | null = null;
  if (helmetInstance) {
    if (helmetLost) {
      lostEquipped.push(lostEquippedEntry(helmetInstance));
    } else {
      // (d): dano do capacete sobrevivente.
      helmet = applyDeathDurabilityDamage(
        helmetInstance,
        rng(),
        'helmet',
        damaged,
      );
    }
  }

  const weaponsInput = input.weapons ?? [];
  const weapon0Input = weaponsInput[0] ?? null;
  const weapon1Input = weaponsInput[1] ?? null;

  // (e) e (f): dano das armas equipadas, nunca perda.
  const weapon0 = weapon0Input
    ? applyDeathDurabilityDamage(weapon0Input, rng(), 'weapon0', damaged)
    : null;
  const weapon1 = weapon1Input
    ? applyDeathDurabilityDamage(weapon1Input, rng(), 'weapon1', damaged)
    : null;

  return {
    equipment: {
      armor,
      helmet,
      belt: null,
      backpack: null,
    },
    weapons: [weapon0, weapon1],
    lostEquipped,
    damaged,
  };
}

/* -------------------------------------------------------------------------- */
/* Política de run abandonada (D14)                                           */
/* -------------------------------------------------------------------------- */

/**
 * Aplica a política D14 no boot: `raidWasActive === true` significa reload no
 * meio de uma run, então a penalidade de morte P5.10 é aplicada ao loadout e
 * as grades de mochila e cinto são esvaziadas (sem refill de kit). Regras:
 *
 * - Mochila e cinto EQUIPADOS são sempre perdidos (`equipment.backpack = null`,
 *   `equipment.belt = null`) e a grade da mochila zera com dimensão segura
 *   (preserva 8×6/6×5/10×7 existentes; caso contrário `BACKPACK_GRID` 8×6).
 *   O cinto zerado usa 3×1 (sem cinto equipado). `belt.items = []`.
 * - Armadura/capacete equipados: 45% de perda; se sobreviverem, 20%–60% de
 *   dano de durabilidade. Armas equipadas: nunca perdidas, 20%–60% de dano.
 *   Tudo via `resolveDeathPenalty` (determinístico por seed; instâncias
 *   clonadas — o save/loadout de entrada não são mutados).
 * - `stash`, `safeGrid` (cofre do Pet), `credits`, `biomeProgress`,
 *   `progression`, `baseWings`, `preRaidBuff`, `petUnlocked` e `flags` são
 *   preservados. `savedAt` é renovado a partir de `now`, e `raidWasActive` é
 *   zerado. Sem a flag, devolve o mesmo save sem alterações.
 * - Save V3 sem `loadout.equipment` continua suportado: apenas as armas são
 *   danificadas e as grades zeradas, sem inventar `equipment`.
 *
 * Compatibilidade: `(save)`, `(save, now)` e `(save, now, seed)` são válidas.
 * `seed` opcional (`number | string`); quando omitida, deriva-se de forma
 * determinística de `now.toISOString()/getTime()` + `save.savedAt` (nunca
 * `Math.random`/`Date.now`). `now` continua com default `new Date()`.
 */
export function applyAbandonedRun(
  save: SaveV3,
  now: Date = new Date(),
  seed?: number | string,
): SaveV3 & {
  readonly belt?: SerializedGrid;
  readonly credits?: number;
  readonly safeGrid?: SerializedGrid;
  readonly biomeProgress?: BiomeProgress;
  readonly progression?: Progression;
  readonly baseWings?: BaseWings;
  readonly preRaidBuff?: PreRaidBuff | null;
  readonly petUnlocked?: boolean;
} {
  if (!save.raidWasActive) {
    return save;
  }

  // WP0.4: `credits` é aditivo na v4 (fora do tipo SaveV3). Preservá-lo aqui
  // evita que abandonar uma run zere o saldo do comerciante na regravação.
  const credits = (save as SaveV3 & { readonly credits?: number }).credits;
  // WP1.4: o cofre do Pet SOBREVIVE ao abandono (assim como à morte).
  const safeGrid = save.safeGrid;
  // WP2.3: o progresso de biomas também SOBREVIVE ao abandono.
  const biomeProgress = (
    save as SaveV3 & { readonly biomeProgress?: BiomeProgress }
  ).biomeProgress;
  // WP3.2: XP/níveis/talentos também SOBREVIVEM ao abandono.
  const progression = (
    save as SaveV3 & { readonly progression?: Progression }
  ).progression;
  // WP3.1: alas construídas e buff pré-raid do Médico também sobrevivem.
  const baseWings = (
    save as SaveV3 & { readonly baseWings?: BaseWings }
  ).baseWings;
  const preRaidBuff = (
    save as SaveV3 & { readonly preRaidBuff?: PreRaidBuff | null }
  ).preRaidBuff;
  // P5.3: desbloqueio do Pet também SOBREVIVE ao abandono.
  const petUnlocked = (
    save as SaveV3 & { readonly petUnlocked?: boolean }
  ).petUnlocked;

  const rawLoadout = save.loadout as SaveV3['loadout'] & {
    readonly equipment?: DeathPenaltyEquipmentSnapshot | null;
  };
  const hadEquipment =
    rawLoadout.equipment !== undefined && rawLoadout.equipment !== null;

  const nowMs = now instanceof Date ? now.getTime() : Number.NaN;
  const fallbackSeed = `${save.savedAt}|${
    Number.isFinite(nowMs) ? nowMs : 0
  }`;
  const penalty = resolveDeathPenalty({
    seed: seed ?? fallbackSeed,
    equipment: rawLoadout.equipment ?? undefined,
    weapons: rawLoadout.weapons,
  });

  const nextLoadout = (
    hadEquipment
      ? {
          weapons: penalty.weapons,
          activeIndex: rawLoadout.activeIndex,
          equipment: penalty.equipment,
        }
      : {
          weapons: penalty.weapons,
          activeIndex: rawLoadout.activeIndex,
        }
  ) as SaveV3['loadout'] & {
    readonly equipment?: DeathPenaltyEquipmentResult;
  };

  // P5.10: a mochila equipada é perdida; sem equipamento, a grade precisa ser
  // uma dimensão aceita pelo parse (8×6 alvo ou grades legadas conhecidas).
  const existingBackpack = (
    save as SaveV3 & { readonly backpack?: SerializedGrid }
  ).backpack;
  let backpackWidth = BACKPACK_GRID.w;
  let backpackHeight = BACKPACK_GRID.h;
  if (existingBackpack) {
    const width = existingBackpack.width;
    const height = existingBackpack.height;
    if (
      (width === BACKPACK_GRID.w && height === BACKPACK_GRID.h) ||
      (width === 6 && height === 5) ||
      (width === 10 && height === 7)
    ) {
      backpackWidth = width;
      backpackHeight = height;
    }
  }

  // O cinto equipado também é sempre perdido; sem cinto, a grade segura é 3×1.
  const belt: SerializedGrid = createEmptyBelt();

  return {
    ...save,
    version: save.version,
    savedAt: now.toISOString(),
    stash: save.stash,
    backpack: { width: backpackWidth, height: backpackHeight, items: [] },
    belt,
    loadout: nextLoadout,
    raidWasActive: false,
    ...(credits === undefined ? {} : { credits }),
    ...(safeGrid === undefined ? {} : { safeGrid }),
    ...(biomeProgress === undefined ? {} : { biomeProgress }),
    ...(progression === undefined ? {} : { progression }),
    ...(baseWings === undefined ? {} : { baseWings }),
    ...(preRaidBuff === undefined ? {} : { preRaidBuff }),
    ...(petUnlocked === undefined ? {} : { petUnlocked }),
  };
}
