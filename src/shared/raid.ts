/**
 * Regras puras da raid: relógio, canal de extração, stats e kit básico.
 *
 * WP0 congelou os tipos, constantes e assinaturas; o WP2 implementou as
 * funções. Este módulo não importa Phaser nem React e não guarda estado.
 */
import type { BaseWings, PreRaidBuff } from './baseExpansion';
import type { BiomeProgress } from './biomes';
import { getItemDef, ITEM_DEFS } from './items';
import type { AmmoType, GridItem, ItemInstance } from './items';
import { itemWeight } from './inventoryMath';
import { createDefaultBackpack } from './persistence';
import type { SaveV3, SerializedGrid } from './persistence';
import type { Progression } from './skills';
import { getWeaponDef } from './weapons';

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

/**
 * Localiza a arma "ativa" do loadout para o kit básico.
 *
 * A assinatura congelada recebe apenas os slots (sem `activeIndex`); a
 * convenção adotada é a primeira arma válida na ordem dos slots. O chamador
 * que quiser priorizar outro slot deve reordenar o array antes da chamada.
 */
function findEquippedWeaponAmmoType(
  weapons: ReadonlyArray<ItemInstance | null>,
): AmmoType | null {
  for (const weapon of weapons) {
    if (!weapon) {
      continue;
    }

    const def = getWeaponDef(weapon.defId);
    if (def) {
      return def.ammoType;
    }
  }

  return null;
}

function emptyGrant(): BasicKitGrant {
  return { equipPistol: false, ammo9mm: 0, ammo12g: 0, medkits: 0 };
}

/**
 * Regra D17 do kit básico.
 *
 * (a) Sem nenhuma arma válida nos slots: equipa a pistola e entrega o kit
 *     completo (45× 9mm + 1 medkit; nada de 12g).
 * (b) Armado, mas a munição do tipo da arma ativa é 0 ou negativa: entrega
 *     somente munição do tipo certo (45× 9mm ou 16× 12g), sem pistola/medkit.
 * (c) Armado e com munição do tipo: grant vazio.
 *
 * "Arma presente" é uma instância não-nula cujo `defId` resolve em
 * `WEAPON_DEFS`; itens de outra categoria no slot são ignorados. `weapons` e
 * `activeAmmoByType` não são mutados.
 */
export function buildBasicKitGrant(
  weapons: ReadonlyArray<ItemInstance | null>,
  activeAmmoByType: Readonly<Record<string, number>>,
): BasicKitGrant {
  const ammoType = findEquippedWeaponAmmoType(weapons);

  if (!ammoType) {
    return {
      equipPistol: true,
      ammo9mm: BASIC_KIT.ammo9mm,
      ammo12g: 0,
      medkits: BASIC_KIT.medkits,
    };
  }

  const reserve = activeAmmoByType[ammoType] ?? 0;
  if (reserve > 0) {
    return emptyGrant();
  }

  // O kit básico só fornece os calibres legados (9mm/12g). Armas dos novos
  // calibres (5.56/7.62/40mm) não recebem munição de outro calibre.
  if (ammoType === '9mm') {
    return { equipPistol: false, ammo9mm: BASIC_KIT.ammo9mm, ammo12g: 0, medkits: 0 };
  }
  if (ammoType === '12g') {
    return { equipPistol: false, ammo9mm: 0, ammo12g: BASIC_KIT.ammo12g, medkits: 0 };
  }
  return emptyGrant();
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

/** Coleta os instanceIds de uma instância e dos mods aninhados. */
function collectInstanceIds(instance: ItemInstance, into: Set<string>): void {
  into.add(instance.instanceId);

  if (instance.mods) {
    for (const mod of Object.values(instance.mods)) {
      if (mod) {
        collectInstanceIds(mod, into);
      }
    }
  }
}

function collectTakenIds(save: SaveV3): Set<string> {
  const taken = new Set<string>();

  for (const entry of save.stash.items) {
    collectInstanceIds(entry.instance, taken);
  }

  for (const weapon of save.loadout.weapons) {
    if (weapon) {
      collectInstanceIds(weapon, taken);
    }
  }

  // v4/P2.1: equipamento vestível também reserva instanceIds (inclui helmet).
  const equipment = (
    save.loadout as unknown as {
      equipment?: Partial<Record<string, ItemInstance | null>>;
    }
  ).equipment;
  if (equipment) {
    for (const slot of ['armor', 'helmet', 'belt', 'backpack']) {
      const instance = equipment[slot];
      if (instance) {
        collectInstanceIds(instance, taken);
      }
    }
  }

  // WP1.4/P2.1: o cofre seguro sobrevive ao abandono — os ids das instâncias
  // preservadas precisam entrar em `taken` para o kit novo (`kit-0001..`) não
  // duplicar um id já gravado no cofre. O conteúdo do cinto é descartado no
  // abandono, mas reservar seus ids também evita colisões futuras.
  const belt = (
    save as SaveV3 & {
      readonly belt?: {
        readonly items?: readonly { readonly instance: ItemInstance }[];
      };
    }
  ).belt;
  if (belt?.items) {
    for (const entry of belt.items) {
      collectInstanceIds(entry.instance, taken);
    }
  }
  if (save.safeGrid) {
    for (const entry of save.safeGrid.items) {
      collectInstanceIds(entry.instance, taken);
    }
  }

  return taken;
}

/**
 * Aplica a política D14 no boot: `raidWasActive === true` significa reload no
 * meio de uma run, então a mochila é perdida (como na morte) e volta ao kit
 * inicial. `stash` e `loadout` são preservados por referência; a mochila é
 * recriada com `createDefaultBackpack`, evitando colisão de `instanceId` com
 * instâncias do stash/loadout (inclusive mods).
 *
 * Retorna um save NOVO (não muta a entrada) e zera `raidWasActive`. Sem a flag,
 * devolve o mesmo save sem alterações — o chamador pode usar a função no boot
 * sem checar a flag antes. `savedAt` é renovado a partir de `now`; o default
 * `new Date()` espelha `createDefaultSave`, e os testes injetam uma data fixa.
 *
 * WP1.4: `safeGrid` (cofre do Pet) é preservado junto de `credits` — abandonar
 * a run é uma morte, e o cofre é imune a ela. O `belt` continua fora do shell
 * v3, então o cinto esvazia na regravação, como antes.
 *
 * WP2.3: `biomeProgress` também é preservado: abandono não é extração (não
 * incrementa), mas não desfaz os desbloqueios já conquistados.
 */
export function applyAbandonedRun(
  save: SaveV3,
  now: Date = new Date(),
): SaveV3 & {
  readonly credits?: number;
  readonly safeGrid?: SerializedGrid;
  readonly biomeProgress?: BiomeProgress;
  readonly progression?: Progression;
  readonly baseWings?: BaseWings;
  readonly preRaidBuff?: PreRaidBuff | null;
} {
  if (!save.raidWasActive) {
    return save;
  }

  // WP0.4: `credits` é aditivo na v4 (fora do tipo SaveV3). Preservá-lo aqui
  // evita que abandonar uma run zere o saldo do comerciante na regravação.
  const credits = (save as SaveV3 & { readonly credits?: number }).credits;
  // WP1.4: o cofre do Pet SOBREVIVE ao abandono (assim como à morte). `belt`
  // não é preservado: o conteúdo do cinto da run se perde, como antes.
  const safeGrid = save.safeGrid;
  // WP2.3: o progresso de biomas também SOBREVIVE ao abandono (assim como
  // credits/safeGrid). Abandonar não conta como extração, mas não pode zerar
  // os desbloqueios já conquistados.
  const biomeProgress = (
    save as SaveV3 & { readonly biomeProgress?: BiomeProgress }
  ).biomeProgress;
  // WP3.2: XP/níveis/talentos também SOBREVIVEM ao abandono (abandonar não
  // concede XP, mas não pode desfazer a progressão já conquistada).
  const progression = (
    save as SaveV3 & { readonly progression?: Progression }
  ).progression;
  // WP3.1: alas construídas e buff pré-raid do Médico também sobrevivem ao
  // abandono (o buff não é devolvido se já foi consumido ao iniciar a raid;
  // um buff ainda presente no save é preservado).
  const baseWings = (
    save as SaveV3 & { readonly baseWings?: BaseWings }
  ).baseWings;
  const preRaidBuff = (
    save as SaveV3 & { readonly preRaidBuff?: PreRaidBuff | null }
  ).preRaidBuff;
  // P2.1: a mochila recriada acompanha a grade da mochila equipada (6×5/8×6/10×7).
  const equipment = (
    save.loadout as unknown as {
      equipment?: { backpack?: ItemInstance | null };
    }
  ).equipment;
  const equippedBackpackDef = equipment?.backpack
    ? getItemDef(equipment.backpack.defId)
    : undefined;
  const backpackGrid = equippedBackpackDef?.equipment?.backpackGrid;

  return {
    version: save.version,
    savedAt: now.toISOString(),
    stash: save.stash,
    backpack: createDefaultBackpack({
      takenIds: collectTakenIds(save),
      ...(backpackGrid ? { grid: backpackGrid } : {}),
    }),
    loadout: save.loadout,
    raidWasActive: false,
    ...(credits === undefined ? {} : { credits }),
    ...(safeGrid === undefined ? {} : { safeGrid }),
    ...(biomeProgress === undefined ? {} : { biomeProgress }),
    ...(progression === undefined ? {} : { progression }),
    ...(baseWings === undefined ? {} : { baseWings }),
    ...(preRaidBuff === undefined ? {} : { preRaidBuff }),
  };
}
