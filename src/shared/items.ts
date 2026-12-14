/**
 * Contratos base de itens e inventário.
 *
 * WP0 congelou tipos e constantes; o WP1 adiciona a tabela canônica de itens
 * (`ITEM_DEFS`) e os helpers de item. Este módulo não importa Phaser nem React.
 */

export type ItemId = string;

export type ItemCategory =
  | 'weapon'
  | 'mod'
  | 'ammo'
  | 'consumable'
  | 'explosive'
  | 'equipment'
  | 'loot';

export type AmmoType = '9mm' | '12g';

export type EquipSlot = 'muzzle' | 'optic' | 'underbarrel' | 'magazine';

/**
 * Slots de equipamento vestível (v0.3.2, E3): armadura, cinto e mochila.
 *
 * Diferente de `EquipSlot` (mods de arma), estes slots guardam o item
 * equipado (`LoadoutState.equipment`), não um mod.
 */
export type EquipmentSlotId = 'armor' | 'belt' | 'backpack';

/**
 * Conteúdo do inventário: stash, mochila e cinto vestível (v0.3.2).
 *
 * O cinto é a terceira grade de armazenamento e só aceita itens 1×1 (E3).
 */
export type ContainerId = 'stash' | 'backpack' | 'belt';

export interface GridSize {
  readonly w: number;
  readonly h: number;
}

/** Metadados de equipamento vestível anexados ao `ItemDef` (E3). */
export interface EquipmentDef {
  readonly slot: EquipmentSlotId;
  /** Armadura: fração de redução de dano (0,25 = 25%). */
  readonly damageReduction?: number;
  /** Cinto: quantidade de slots 1×1 de armazenamento vestível. */
  readonly beltSlots?: number;
  /** Mochila: grade de armazenamento que ela fornece ao ser equipada. */
  readonly backpackGrid?: GridSize;
}

/** Metadados visuais e de inventário de um item (sem atributos de gameplay). */
export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly category: ItemCategory;
  readonly grid: GridSize;
  /** kg por unidade; pilhas multiplicam pela quantidade. */
  readonly weightKg: number;
  readonly stackMax: number;
  readonly value: number;
  /** Texto curto de inventário/UI (v0.4); ausente nos itens legados. */
  readonly description?: string;
  readonly assetKey?: string;
  readonly ammoType?: AmmoType;
  /** Presente apenas em itens da categoria `equipment`. */
  readonly equipment?: EquipmentDef;
}

/** Instância concreta de um item dentro de uma grade ou equipada. */
export interface ItemInstance {
  instanceId: string;
  defId: ItemId;
  quantity: number;
  /** Apenas armas: mods acoplados por slot. */
  mods?: Partial<Record<EquipSlot, ItemInstance>>;
}

export interface GridItem {
  instance: ItemInstance;
  x: number;
  y: number;
}

export interface InventoryGrid {
  width: number;
  height: number;
  items: GridItem[];
}

/** Mochila: grade 8×6, limite de 40 kg (ratio 1,0). */
export const BACKPACK_GRID: GridSize = { w: 8, h: 6 };

/** Stash: grade 12×8, sem limite prático de peso no v0.2. */
export const STASH_GRID: GridSize = { w: 12, h: 8 };

/** Capacidade da mochila em kg para ratio 1,0. */
export const MAX_CARRY_WEIGHT_KG = 40;

/** Ratio máximo aceito pelo WeightSystem (48 kg). */
export const MAX_WEIGHT_RATIO = 1.2;

/** Redução de dano do colete básico (E3): 25% fixo, sem durabilidade. */
export const BODY_ARMOR_BASIC_REDUCTION = 0.25;

/** Slots de armazenamento do cinto básico (E3). */
export const BELT_SLOTS_BASIC = 3;

/**
 * Id canônico do cartão que abre a porta do cofre (v0.4, D5).
 *
 * Item comum: vai na mochila/cinto, perde na morte, preserva na extração —
 * nenhum caso especial no save (D6).
 */
export const KEYCARD_ITEM_ID = 'item_keycard' as const;

/**
 * Grade do cinto básico: uma linha de 3 células 1×1.
 *
 * O cinto é montado como grade por `slots` (WP1); a constante documenta a
 * forma do cinto básico para fixtures e UI. Cintos futuros podem variar.
 */
export const BELT_GRID: GridSize = { w: BELT_SLOTS_BASIC, h: 1 };

/**
 * WP1.4: grade do cofre seguro do Pet/Drone ("COFRE PET").
 *
 * Duas células em linha (2×1), SEM rotação — como no resto do inventário. Só
 * aceita itens cujo footprint caiba na grade e nunca armas (`isSafeEligibleDef`
 * em `safeContainer.ts`). Deliberadamente pequena para manter o risco da raid
 * alto: o conteúdo sobrevive à morte e NÃO conta no peso carregado.
 */
export const SAFE_GRID: GridSize = { w: 2, h: 1 };

/**
 * Definições canônicas de todos os itens do v0.2 (plano, seção 7.1).
 *
 * Apenas metadados de inventário; atributos de arma/mod/consumível vivem em
 * `weapons.ts` (WP2). Mods soltos ocupam a grade normalmente.
 */
const ITEM_DEFINITIONS = {
  weapon_pistol: {
    id: 'weapon_pistol',
    name: 'Pistola 9mm',
    category: 'weapon',
    grid: { w: 2, h: 1 },
    weightKg: 1.2,
    stackMax: 1,
    value: 180,
  },
  weapon_smg: {
    id: 'weapon_smg',
    name: 'SMG 9mm',
    category: 'weapon',
    grid: { w: 3, h: 2 },
    weightKg: 2.6,
    stackMax: 1,
    value: 320,
  },
  weapon_shotgun: {
    id: 'weapon_shotgun',
    name: 'Shotgun 12g',
    category: 'weapon',
    grid: { w: 4, h: 2 },
    weightKg: 4.4,
    stackMax: 1,
    value: 450,
  },
  mod_suppressor: {
    id: 'mod_suppressor',
    name: 'Silenciador',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.4,
    stackMax: 1,
    value: 70,
  },
  mod_compensator: {
    id: 'mod_compensator',
    name: 'Compensador',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.3,
    stackMax: 1,
    value: 50,
  },
  mod_optic: {
    id: 'mod_optic',
    name: 'Mira óptica',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 1,
    value: 65,
  },
  mod_foregrip: {
    id: 'mod_foregrip',
    name: 'Empunhadura',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.3,
    stackMax: 1,
    value: 45,
  },
  mod_extended_mag: {
    id: 'mod_extended_mag',
    name: 'Carregador estendido',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.35,
    stackMax: 1,
    value: 90,
  },
  item_medkit: {
    id: 'item_medkit',
    name: 'Medkit',
    category: 'consumable',
    grid: { w: 1, h: 2 },
    weightKg: 0.9,
    stackMax: 1,
    value: 60,
  },
  item_grenade: {
    id: 'item_grenade',
    name: 'Granada',
    category: 'explosive',
    grid: { w: 1, h: 1 },
    weightKg: 0.5,
    stackMax: 1,
    value: 80,
  },
  item_keycard: {
    id: KEYCARD_ITEM_ID,
    name: 'Cartão-chave',
    description:
      'Cartão de acesso ao cofre. Ocupa a mochila ou o cinto como qualquer loot; abre a porta e é consumido.',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.1,
    stackMax: 1,
    value: 40,
  },
  equip_body_armor_basic: {
    id: 'equip_body_armor_basic',
    name: 'Colete Balístico',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 4.0,
    stackMax: 1,
    value: 60,
    equipment: {
      slot: 'armor',
      damageReduction: BODY_ARMOR_BASIC_REDUCTION,
    },
  },
  equip_belt_basic: {
    id: 'equip_belt_basic',
    name: 'Cinto Tático',
    category: 'equipment',
    grid: { w: 2, h: 1 },
    weightKg: 0.8,
    stackMax: 1,
    value: 25,
    equipment: {
      slot: 'belt',
      beltSlots: BELT_SLOTS_BASIC,
    },
  },
  equip_backpack_basic: {
    id: 'equip_backpack_basic',
    name: 'Mochila Padrão',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 1.0,
    stackMax: 1,
    value: 40,
    equipment: {
      slot: 'backpack',
      backpackGrid: { w: 8, h: 6 },
    },
  },
  ammo_9mm: {
    id: 'ammo_9mm',
    name: 'Munição 9mm',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.01,
    stackMax: 120,
    value: 1,
    ammoType: '9mm',
  },
  ammo_12g: {
    id: 'ammo_12g',
    name: 'Munição 12g',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.04,
    stackMax: 40,
    value: 3,
    ammoType: '12g',
  },
  loot_scrap: {
    id: 'loot_scrap',
    name: 'Sucata',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.5,
    stackMax: 1,
    value: 10,
  },
  loot_electronics: {
    id: 'loot_electronics',
    name: 'Eletrônicos',
    category: 'loot',
    grid: { w: 1, h: 2 },
    weightKg: 0.8,
    stackMax: 1,
    value: 35,
  },
  loot_medsupplies: {
    id: 'loot_medsupplies',
    name: 'Suprimentos médicos',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.4,
    stackMax: 1,
    value: 20,
  },
} as const satisfies Readonly<Record<ItemId, ItemDef>>;

/** IDs conhecidos da tabela canônica. */
export type KnownItemId = keyof typeof ITEM_DEFINITIONS;

/** Tabela única de itens; imutável para os consumidores. */
export const ITEM_DEFS: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFINITIONS;

/** Busca uma definição; devolve `undefined` para defId desconhecido. */
export function getItemDef(
  defId: ItemId,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): ItemDef | undefined {
  return defs[defId];
}

/** Busca uma definição e lança se o defId não existir na tabela. */
export function requireItemDef(
  defId: ItemId,
  defs: Readonly<Record<ItemId, ItemDef>> = ITEM_DEFS,
): ItemDef {
  const def = getItemDef(defId, defs);
  if (!def) {
    throw new Error(`Item desconhecido: ${defId}`);
  }
  return def;
}

/** Um item só empilha quando `stackMax > 1`. */
export function isStackable(def: ItemDef): boolean {
  return def.stackMax > 1;
}
