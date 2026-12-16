/**
 * Regras puras da raid: relógio, canal de extração, stats e kit básico.
 *
 * WP0 congelou os tipos, constantes e assinaturas; o WP2 implementou as
 * funções. Este módulo não importa Phaser nem React e não guarda estado.
 */
import type { BaseWings, PreRaidBuff } from './baseExpansion';
import type { BiomeProgress } from './biomes';
import { BACKPACK_GRID, getItemDef, ITEM_DEFS } from './items';
import type { GridItem, ItemInstance } from './items';
import { itemWeight } from './inventoryMath';
import { createEmptyBelt, type SerializedGrid } from './persistence';
import type { SaveV3 } from './persistence';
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
}

/**
 * Contexto global (todas as grades: loadout, mochila, cinto, stash, safeGrid)
 * para a regra estrita do kit básico (P5.1).
 */
export interface BasicKitContext {
  readonly hasAnyWeapon: boolean;
  readonly totalAmmo: number;
  readonly totalMedkits: number;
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
 * Regra estrita do kit básico (P5.1).
 *
 * Elegível somente quando `!hasAnyWeapon && totalAmmo <= 0`:
 * equipa a pistola, entrega `BASIC_KIT.ammo9mm` (45× 9mm) e `1` medkit apenas
 * se `totalMedkits === 0`; `ammo12g` é sempre 0. Com qualquer arma ou munição
 * total positiva, devolve grant vazio (o chamador não entrega nada).
 */
export function buildBasicKitGrant(context: BasicKitContext): BasicKitGrant {
  if (context.hasAnyWeapon || context.totalAmmo > 0) {
    return emptyGrant();
  }

  return {
    equipPistol: true,
    ammo9mm: BASIC_KIT.ammo9mm,
    ammo12g: 0,
    medkits: context.totalMedkits === 0 ? 1 : 0,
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
/* Política de run abandonada (D14)                                           */
/* -------------------------------------------------------------------------- */

/**
 * Aplica a política D14 no boot: `raidWasActive === true` significa reload no
 * meio de uma run, então a mochila e o cinto são esvaziados (como na morte),
 * preservando as dimensões das grades. `stash`, `loadout` (armas/equipamento),
 * `safeGrid`, `credits`, `biomeProgress`, `progression`, `baseWings`,
 * `preRaidBuff` e `petUnlocked` são preservados.
 *
 * Retorna um save NOVO (não muta a entrada) e zera `raidWasActive`. Sem a flag,
 * devolve o mesmo save sem alterações — o chamador pode usar a função no boot
 * sem checar a flag antes. `savedAt` é renovado a partir de `now`.
 *
 * WP1.4: `safeGrid` (cofre do Pet) é preservado junto de `credits`.
 * WP2.3: `biomeProgress` também é preservado: abandono não é extração.
 * P5.1: a mochila volta VAZIA (sem `INITIAL_BACKPACK_KIT`), usando a grade da
 * mochila equipada (fallback: dimensões existentes ou `BACKPACK_GRID`).
 */
export function applyAbandonedRun(
  save: SaveV3,
  now: Date = new Date(),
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

  // P2.1/P5.1: a mochila esvaziada acompanha a grade da mochila equipada
  // (6×5/8×6/10×7); sem equipamento, preserva as dimensões existentes ou cai
  // na grade padrão 8×6.
  const equipment = (
    save.loadout as unknown as {
      equipment?: { backpack?: ItemInstance | null };
    }
  ).equipment;
  const equippedBackpackDef = equipment?.backpack
    ? getItemDef(equipment.backpack.defId)
    : undefined;
  const backpackGrid = equippedBackpackDef?.equipment?.backpackGrid;
  const existingBackpack = (
    save as SaveV3 & { readonly backpack?: SerializedGrid }
  ).backpack;
  const backpackWidth = backpackGrid?.w ?? existingBackpack?.width ?? BACKPACK_GRID.w;
  const backpackHeight = backpackGrid?.h ?? existingBackpack?.height ?? BACKPACK_GRID.h;

  const existingBelt = (
    save as SaveV3 & { readonly belt?: SerializedGrid }
  ).belt;
  const belt: SerializedGrid = existingBelt
    ? { width: existingBelt.width, height: existingBelt.height, items: [] }
    : createEmptyBelt();

  return {
    version: save.version,
    savedAt: now.toISOString(),
    stash: save.stash,
    backpack: { width: backpackWidth, height: backpackHeight, items: [] },
    belt,
    loadout: save.loadout,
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
