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

export type AmmoType = '9mm' | '12g' | '5.56' | '7.62' | '40mm';

/** Calibres suportados, na ordem canônica de exibição/agregação. */
export const AMMO_TYPES: readonly AmmoType[] = [
  '9mm',
  '12g',
  '5.56',
  '7.62',
  '40mm',
];

/** Mapa exaustivo calibre → defId da munição correspondente (P5.12). */
const AMMO_ITEM_ID_BY_TYPE: Readonly<Record<AmmoType, ItemId>> = {
  '9mm': 'ammo_9mm',
  '12g': 'ammo_12g',
  '5.56': 'ammo_556',
  '7.62': 'ammo_762',
  '40mm': 'ammo_40mm',
};

/** Resolve o `defId` da munição de um calibre (helper puro, P5.12). */
export function ammoItemIdForType(ammoType: AmmoType): ItemId {
  return AMMO_ITEM_ID_BY_TYPE[ammoType];
}

export type EquipSlot =
  | 'muzzle'
  | 'optic'
  | 'underbarrel'
  | 'magazine'
  | 'stock';

/** Ordem canônica dos cinco sockets de mod de arma (inclui a coronha). */
export const MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

/**
 * Slots de equipamento vestível (v0.3.2, E3): armadura, cinto e mochila.
 *
 * Diferente de `EquipSlot` (mods de arma), estes slots guardam o item
 * equipado (`LoadoutState.equipment`), não um mod.
 */
export type EquipmentSlotId = 'armor' | 'helmet' | 'belt' | 'backpack';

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
  /**
   * Capacidade de carga em kg (P5.5): bônus ADITIVO sobre a base de 14 kg do
   * operador (mochila ou cinto; ausente = 0). Nunca é um total absoluto.
   */
  readonly carryCapacityKg?: number;
  /**
   * Capacete/máscara: fração de resistência a gás tóxico (0,85 = 85%).
   * Reservado para os hazards/biomas futuros (WP2.3) — o combate ignora.
   */
  readonly gasResistance?: number;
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
  /**
   * Durabilidade máxima (P2.1): armas e armaduras/capacetes/máscaras.
   * Ausente em itens não duráveis (mods, munição, loot, cintos, mochilas).
   */
  readonly maxDurability?: number;
}

/** Instância concreta de um item dentro de uma grade ou equipada. */
export interface ItemInstance {
  instanceId: string;
  defId: ItemId;
  quantity: number;
  /** Apenas armas: mods acoplados por slot. */
  mods?: Partial<Record<EquipSlot, ItemInstance>>;
  /**
   * Durabilidade atual (P2.1). Opcional e ADITIVA no save v4: ausente em
   * saves antigos/itens intactos equivale a `maxDurability` da definição.
   */
  durability?: number;
  /**
   * Balas no carregador (P5.12). Apenas armas: opcional e ADITIVA, persistida
   * em saves/reloads para impedir o exploit de descarregar e recarregar cheia.
   * Ausente/undefined = carregador cheio no 1º uso; `0` é valor válido e é
   * preservado no save (nunca coagido para "ausente").
   */
  ammoInMagazine?: number;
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

/**
 * Mochila: grade legada/padrão 8×6 (usada em migrações). As grades por tier
 * da P5.3 estão em `BACKPACK_GRID_POUCH/SMALL/BASIC/LARGE/EXPEDITION`.
 */
export const BACKPACK_GRID: GridSize = { w: 8, h: 6 };

/** Stash: grade 12×8, sem limite prático de peso no v0.2. */
export const STASH_GRID: GridSize = { w: 12, h: 8 };

/** Capacidade legada da mochila em kg para ratio 1,0 (P5.3 usa a capacidade da mochila). */
export const MAX_CARRY_WEIGHT_KG = 40;

/** Capacidade nominal base do operador sem cinto/mochila (P5.5): 14 kg. */
export const BASE_OPERATOR_CARRY_CAPACITY_KG = 14;

/** Capacidade nominal sem mochila equipada (alias da base do operador): 14 kg. */
export const NO_BACKPACK_CARRY_CAPACITY_KG = BASE_OPERATOR_CARRY_CAPACITY_KG;

/** Ratio máximo aceito pelo WeightSystem (teto = nominal × 1,2). */
export const MAX_WEIGHT_RATIO = 1.2;

/** Redução de dano do colete básico (E3): 25% fixo, sem durabilidade. */
export const BODY_ARMOR_BASIC_REDUCTION = 0.25;

/** Tiers de armadura P2.1 (starter/legado básico permanece em 25%). */
export const BODY_ARMOR_LIGHT_REDUCTION = 0.2;
export const BODY_ARMOR_TACTICAL_REDUCTION = 0.35;
export const BODY_ARMOR_HEAVY_REDUCTION = 0.5;

/** Slots de armazenamento do cinto básico (E3) e tiers P2.1. */
export const BELT_SLOTS_BASIC = 3;
export const BELT_SLOTS_T2 = 4;
export const BELT_SLOTS_T3 = 5;

/** Grades das mochilas P5.3: pochete (3×3), compacta (5×4), tática (6×5), carga (8×6) e expedição (10×7). */
export const BACKPACK_GRID_POUCH: GridSize = { w: 3, h: 3 };
export const BACKPACK_GRID_SMALL: GridSize = { w: 5, h: 4 };
export const BACKPACK_GRID_BASIC: GridSize = { w: 6, h: 5 };
export const BACKPACK_GRID_LARGE: GridSize = { w: 8, h: 6 };
export const BACKPACK_GRID_EXPEDITION: GridSize = { w: 10, h: 7 };

/** Capacete tático: redução de dano/crítico (~8%). */
export const HELMET_TACTICAL_REDUCTION = 0.08;
/** Máscara de gás: proteção física baixa e resistência alta a gás. */
export const GAS_MASK_REDUCTION = 0.05;
export const GAS_MASK_GAS_RESISTANCE = 0.85;

/**
 * Id canônico do cartão que abre a porta do cofre (v0.4, D5).
 *
 * Item comum: vai na mochila/cinto, perde na morte, preserva na extração —
 * nenhum caso especial no save (D6).
 */
export const KEYCARD_ITEM_ID = 'item_keycard' as const;

/**
 * WP3.3: ticket consumível da Arena de Sobrevivência.
 *
 * Ocupa 1×1, empilha até 5 e é consumido (1 unidade) ao entrar pelo Portão da
 * Arena na Base. Não é vendável (como o cartão-chave, para não ser perdido no
 * "VENDER TODO LOOT" nem virar arbitragem de compra/venda) e não é
 * desmontável (a desmontagem só cobre arma/mod/equipamento). A entrada aceita
 * o passe na Stash ou na Mochila — o cinto é reserva tática de combate e não
 * é consultado (padrão do jogo para compras/custos).
 */
export const ARENA_PASS_ITEM_ID = 'item_arena_pass' as const;

/**
 * WP4.7: ID canônico da Multitool Tática.
 *
 * Ferramenta de 3 cargas (`maxDurability: 3`) usada para desmontar itens em
 * campo. A durabilidade **atual** vive em `ItemInstance.durability`, seguindo o
 * schema aditivo do save v4 — uma instância recém-criada (sem o campo) já tem 3
 * cargas via `getItemDurability`. Categoria `consumable`: não é desmontável
 * (a tabela de desmontagem cobre só weapon/mod/equipment), aceita o cofre do
 * Pet e não entra no atalho "vender todo o loot".
 */
export const MULTITOOL_ITEM_ID = 'item_multitool' as const;

/**
 * Grade do cinto básico: uma linha de 3 células 1×1.
 *
 * O cinto é montado como grade por `slots` (WP1); a constante documenta a
 * forma do cinto básico para fixtures e UI. Cintos futuros podem variar.
 */
export const BELT_GRID: GridSize = { w: BELT_SLOTS_BASIC, h: 1 };

/**
 * Grade do cofre seguro do Pet/Drone ("COFRE PET").
 *
 * Quatro células (2×2), SEM rotação — como no resto do inventário. Aceita
 * itens cujo footprint caiba na grade (inclusive 1×2, como medkit/eletrônicos)
 * e nunca armas (`isSafeEligibleDef` em `safeContainer.ts`). O conteúdo
 * sobrevive à morte/abandono e NÃO conta no peso carregado.
 *
 * Saves da versão anterior guardavam o cofre como 2×1; `safeContainer.ts`
 * expõe `resolveSafeGridDimensions` para promovê-los a 2×2 preservando as
 * coordenadas dos itens (o retângulo 2×1 cabe inteiro na grade nova).
 */
export const SAFE_GRID: GridSize = { w: 2, h: 2 };

/**
 * WP3.1: grade do cofre após o upgrade do Especialista em Drones (Ala 3).
 * 3×2 = 6 células; o cofre legado 2×2 continua válido e é expandido sem
 * mover os itens existentes (o retângulo 2×2 cabe inteiro no 3×2).
 */
export const SAFE_GRID_UPGRADED: GridSize = { w: 3, h: 2 };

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
    maxDurability: 110,
  },
  weapon_smg: {
    id: 'weapon_smg',
    name: 'SMG 9mm',
    category: 'weapon',
    grid: { w: 2, h: 2 },
    weightKg: 2.6,
    stackMax: 1,
    value: 320,
    maxDurability: 160,
  },
  weapon_shotgun: {
    id: 'weapon_shotgun',
    name: 'Shotgun 12g',
    category: 'weapon',
    grid: { w: 4, h: 1 },
    weightKg: 4.4,
    stackMax: 1,
    value: 450,
    maxDurability: 100,
  },
  weapon_carbine: {
    id: 'weapon_carbine',
    name: 'Carabina 5.56',
    description:
      'Carabina automática de calibre 5.56, precisa a média distância.',
    category: 'weapon',
    grid: { w: 3, h: 2 },
    weightKg: 3.1,
    stackMax: 1,
    value: 380,
    maxDurability: 130,
  },
  weapon_rifle: {
    id: 'weapon_rifle',
    name: 'Rifle de Assalto 7.62',
    description:
      'Rifle 7.62 semiautomático de alto impacto; o recuo forte pede coronha ou compensador.',
    category: 'weapon',
    grid: { w: 4, h: 2 },
    weightKg: 3.8,
    stackMax: 1,
    value: 520,
    maxDurability: 140,
  },
  weapon_sniper: {
    id: 'weapon_sniper',
    name: 'Rifle Sniper 7.62',
    description:
      'Rifle de ferrolho 7.62 de altíssimo dano e penetração, cadência lenta e coice forte.',
    category: 'weapon',
    grid: { w: 5, h: 1 },
    weightKg: 5.4,
    stackMax: 1,
    value: 680,
    maxDurability: 60,
  },
  weapon_grenade_launcher: {
    id: 'weapon_grenade_launcher',
    name: 'Lança-Granadas 40mm',
    description:
      'Arma pesada de 40mm: dispara um projétil explosivo por carga que destrói frágeis.',
    category: 'weapon',
    grid: { w: 4, h: 2 },
    weightKg: 6.8,
    stackMax: 1,
    value: 750,
    maxDurability: 35,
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
  mod_stock_light: {
    id: 'mod_stock_light',
    name: 'Coronha Leve',
    description: 'Coronha leve: reduz peso, tempo de mira e dispersão.',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 1,
    value: 65,
  },
  mod_stock_heavy: {
    id: 'mod_stock_heavy',
    name: 'Coronha Pesada',
    description: 'Coronha pesada: reduz drasticamente o recuo da arma.',
    category: 'mod',
    grid: { w: 1, h: 1 },
    weightKg: 0.55,
    stackMax: 1,
    value: 85,
  },
  item_medkit: {
    id: 'item_medkit',
    name: 'Medkit',
    category: 'consumable',
    grid: { w: 1, h: 1 },
    weightKg: 0.45,
    stackMax: 2,
    value: 60,
  },
  item_medkit_large: {
    id: 'item_medkit_large',
    name: 'Medkit Tático',
    description: 'Kit médico tático avançado: restaura 75 HP.',
    category: 'consumable',
    grid: { w: 2, h: 1 },
    weightKg: 1.1,
    stackMax: 1,
    value: 160,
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
  item_breach_charge: {
    id: 'item_breach_charge',
    name: 'Carga de Demolição',
    description:
      'Explosivo plantável em paredes frágeis ou portas reforçadas com detonação temporizada.',
    category: 'explosive',
    grid: { w: 1, h: 1 },
    weightKg: 0.8,
    stackMax: 1,
    value: 120,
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
  item_arena_pass: {
    id: ARENA_PASS_ITEM_ID,
    name: 'Passe da Arena',
    description:
      'Ingresso consumível da Arena de Sobrevivência. Um passe libera uma sessão de ondas; o Portão da Arena fica na Ala 3 da Base.',
    category: 'consumable',
    grid: { w: 1, h: 1 },
    weightKg: 0.1,
    stackMax: 5,
    value: 350,
    assetKey: 'icon_arena_pass',
  },
  item_multitool: {
    id: MULTITOOL_ITEM_ID,
    name: 'Multitool Tática',
    description:
      'Ferramenta de campo com 3 cargas: desmonta itens durante a raid. Na Base a desmontagem é gratuita e rende +20%.',
    category: 'consumable',
    grid: { w: 1, h: 1 },
    weightKg: 0.45,
    stackMax: 1,
    value: 150,
    maxDurability: 3,
    assetKey: 'icon_multitool',
  },
  equip_body_armor_basic: {
    id: 'equip_body_armor_basic',
    name: 'Colete Balístico',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 4.0,
    stackMax: 1,
    value: 120,
    maxDurability: 105,
    equipment: {
      slot: 'armor',
      damageReduction: BODY_ARMOR_BASIC_REDUCTION,
    },
  },
  equip_body_armor_light: {
    id: 'equip_body_armor_light',
    name: 'Armadura Leve',
    description: 'Placas leves: reduz 20% do dano com pouco peso.',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 2.5,
    stackMax: 1,
    value: 75,
    maxDurability: 85,
    equipment: {
      slot: 'armor',
      damageReduction: BODY_ARMOR_LIGHT_REDUCTION,
    },
  },
  equip_body_armor_tactical: {
    id: 'equip_body_armor_tactical',
    name: 'Armadura Tática',
    description: 'Placas táticas: reduz 35% do dano com proteção equilibrada.',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 5.0,
    stackMax: 1,
    value: 220,
    maxDurability: 135,
    equipment: {
      slot: 'armor',
      damageReduction: BODY_ARMOR_TACTICAL_REDUCTION,
    },
  },
  equip_body_armor_heavy: {
    id: 'equip_body_armor_heavy',
    name: 'Armadura Pesada',
    description: 'Placas pesadas: reduz 50% do dano ao custo de 9 kg.',
    category: 'equipment',
    grid: { w: 2, h: 3 },
    weightKg: 9.0,
    stackMax: 1,
    value: 420,
    maxDurability: 180,
    equipment: {
      slot: 'armor',
      damageReduction: BODY_ARMOR_HEAVY_REDUCTION,
    },
  },
  equip_belt_basic: {
    id: 'equip_belt_basic',
    name: 'Cinto Tático',
    category: 'equipment',
    grid: { w: 2, h: 1 },
    weightKg: 0.35,
    stackMax: 1,
    value: 25,
    equipment: {
      slot: 'belt',
      beltSlots: BELT_SLOTS_BASIC,
      carryCapacityKg: 2,
    },
  },
  equip_belt_t2: {
    id: 'equip_belt_t2',
    name: 'Cinto Reforçado',
    description: 'Cinto tático de 4 slots 1×1 para reserva de campo.',
    category: 'equipment',
    grid: { w: 2, h: 1 },
    weightKg: 0.45,
    stackMax: 1,
    value: 70,
    equipment: {
      slot: 'belt',
      beltSlots: BELT_SLOTS_T2,
      carryCapacityKg: 4,
    },
  },
  equip_belt_t3: {
    id: 'equip_belt_t3',
    name: 'Cinto de Assalto',
    description: 'Cinto de assalto com 5 slots 1×1 para munição e itens rápidos.',
    category: 'equipment',
    grid: { w: 2, h: 1 },
    weightKg: 0.55,
    stackMax: 1,
    value: 140,
    equipment: {
      slot: 'belt',
      beltSlots: BELT_SLOTS_T3,
      carryCapacityKg: 6,
    },
  },
  equip_backpack_pouch: {
    id: 'equip_backpack_pouch',
    name: 'Pochete Improvisada',
    description: 'Pochete leve de 3×3 com capacidade total de 18 kg para o início da jornada.',
    category: 'equipment',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 1,
    value: 25,
    equipment: {
      slot: 'backpack',
      backpackGrid: { ...BACKPACK_GRID_POUCH },
      carryCapacityKg: 4,
    },
  },
  equip_backpack_basic: {
    id: 'equip_backpack_basic',
    name: 'Mochila Tática',
    description: 'Mochila tática de 6×5 com capacidade total de 27 kg.',
    category: 'equipment',
    grid: { w: 1, h: 1 },
    weightKg: 0.65,
    stackMax: 1,
    value: 110,
    equipment: {
      slot: 'backpack',
      backpackGrid: { ...BACKPACK_GRID_BASIC },
      carryCapacityKg: 13,
    },
  },
  equip_backpack_small: {
    id: 'equip_backpack_small',
    name: 'Mochila Compacta',
    description: 'Mochila leve de 5×4 com capacidade total de 22 kg para cargas enxutas.',
    category: 'equipment',
    grid: { w: 1, h: 1 },
    weightKg: 0.45,
    stackMax: 1,
    value: 55,
    equipment: {
      slot: 'backpack',
      backpackGrid: { ...BACKPACK_GRID_SMALL },
      carryCapacityKg: 8,
    },
  },
  equip_backpack_large: {
    id: 'equip_backpack_large',
    name: 'Mochila de Carga',
    description: 'Mochila grande de 8×6 com capacidade total de 34 kg para extrações longas.',
    category: 'equipment',
    grid: { w: 1, h: 1 },
    weightKg: 0.9,
    stackMax: 1,
    value: 190,
    equipment: {
      slot: 'backpack',
      backpackGrid: { ...BACKPACK_GRID_LARGE },
      carryCapacityKg: 20,
    },
  },
  equip_backpack_expedition: {
    id: 'equip_backpack_expedition',
    name: 'Mochila de Expedição',
    description: 'Mochila de expedição de 10×7 com capacidade total de 42 kg; não vendida no Comerciante.',
    category: 'equipment',
    grid: { w: 1, h: 1 },
    weightKg: 1.2,
    stackMax: 1,
    value: 400,
    equipment: {
      slot: 'backpack',
      backpackGrid: { ...BACKPACK_GRID_EXPEDITION },
      carryCapacityKg: 28,
    },
  },
  equip_helmet_tactical: {
    id: 'equip_helmet_tactical',
    name: 'Capacete Tático',
    description: 'Capacete balístico: reduz cerca de 8% do dano recebido.',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 1.2,
    stackMax: 1,
    value: 150,
    maxDurability: 70,
    equipment: {
      slot: 'helmet',
      damageReduction: HELMET_TACTICAL_REDUCTION,
    },
  },
  equip_gas_mask: {
    id: 'equip_gas_mask',
    name: 'Máscara de Gás',
    description: 'Máscara com filtro: resistência alta a gases e proteção física leve.',
    category: 'equipment',
    grid: { w: 2, h: 2 },
    weightKg: 0.9,
    stackMax: 1,
    value: 170,
    maxDurability: 60,
    equipment: {
      slot: 'helmet',
      damageReduction: GAS_MASK_REDUCTION,
      gasResistance: GAS_MASK_GAS_RESISTANCE,
    },
  },
  ammo_9mm: {
    id: 'ammo_9mm',
    name: 'Munição 9mm',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.015,
    stackMax: 120,
    value: 1,
    ammoType: '9mm',
  },
  ammo_12g: {
    id: 'ammo_12g',
    name: 'Munição 12g',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.06,
    stackMax: 40,
    value: 3,
    ammoType: '12g',
  },
  ammo_556: {
    id: 'ammo_556',
    name: 'Munição 5.56',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.025,
    stackMax: 90,
    value: 2,
    ammoType: '5.56',
  },
  ammo_762: {
    id: 'ammo_762',
    name: 'Munição 7.62',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.035,
    stackMax: 60,
    value: 3,
    ammoType: '7.62',
  },
  ammo_40mm: {
    id: 'ammo_40mm',
    name: 'Munição 40mm',
    category: 'ammo',
    grid: { w: 1, h: 1 },
    weightKg: 0.35,
    stackMax: 10,
    value: 25,
    ammoType: '40mm',
  },
  loot_scrap: {
    id: 'loot_scrap',
    name: 'Sucata',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.45,
    stackMax: 3,
    value: 10,
  },
  loot_electronics: {
    id: 'loot_electronics',
    name: 'Eletrônicos',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.2,
    stackMax: 5,
    value: 35,
  },
  loot_medsupplies: {
    id: 'loot_medsupplies',
    name: 'Suprimentos médicos',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 4,
    value: 20,
  },
  loot_copper_coil: {
    id: 'loot_copper_coil',
    name: 'Bobina de Cobre Selada',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.35,
    stackMax: 3,
    value: 150,
  },
  loot_ration_tin: {
    id: 'loot_ration_tin',
    name: 'Ração Corporativa Lacrada',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.3,
    stackMax: 4,
    value: 190,
  },
  loot_dosimeter: {
    id: 'loot_dosimeter',
    name: 'Dosímetro de Bolso',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.25,
    stackMax: 2,
    value: 280,
  },
  loot_pressure_valve: {
    id: 'loot_pressure_valve',
    name: 'Válvula de Titânio',
    category: 'loot',
    grid: { w: 2, h: 2 },
    weightKg: 2.4,
    stackMax: 1,
    value: 340,
  },
  loot_data_tape: {
    id: 'loot_data_tape',
    name: 'Fita Magnética Criptografada',
    category: 'loot',
    grid: { w: 1, h: 2 },
    weightKg: 0.4,
    stackMax: 3,
    value: 420,
  },
  loot_silver_watch: {
    id: 'loot_silver_watch',
    name: 'Relógio Mecânico de Diretor',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.15,
    stackMax: 2,
    value: 460,
  },
  loot_gold_relay: {
    id: 'loot_gold_relay',
    name: 'Relé de Contatos de Ouro',
    category: 'loot',
    grid: { w: 1, h: 1 },
    weightKg: 0.2,
    stackMax: 5,
    value: 520,
  },
  loot_turbine_core: {
    id: 'loot_turbine_core',
    name: 'Rotor de Turbina Auxiliar',
    category: 'loot',
    grid: { w: 3, h: 3 },
    weightKg: 5.8,
    stackMax: 1,
    value: 950,
  },
  loot_cryo_vial: {
    id: 'loot_cryo_vial',
    name: 'Ampola Criogênica Selada',
    category: 'loot',
    grid: { w: 1, h: 2 },
    weightKg: 0.5,
    stackMax: 1,
    value: 1450,
  },
  loot_blackbox: {
    id: 'loot_blackbox',
    name: 'Caixa-Preta da Diretoria',
    category: 'loot',
    grid: { w: 3, h: 2 },
    weightKg: 3.2,
    stackMax: 1,
    value: 2400,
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

/**
 * Capacidade nominal de carga do operador (P5.5): base 14 kg + bônus aditivo
 * de cinto + bônus aditivo de mochila + bônus de talento sanitizado (finito e
 * positivo; caso contrário 0).
 *
 * Aceita estruturalmente `EquipmentState`, `inventory.loadout.equipment` ou
 * objetos parciais `{ belt?, backpack? }`.
 */
export function computeCarryCapacityKg(
  equipment:
    | {
        readonly belt?: { readonly defId: ItemId } | null;
        readonly backpack?: { readonly defId: ItemId } | null;
      }
    | null
    | undefined,
  skillBonusKg = 0,
): number {
  const beltDefId = equipment?.belt?.defId;
  const backpackDefId = equipment?.backpack?.defId;
  const beltBonusKg = beltDefId
    ? (getItemDef(beltDefId)?.equipment?.carryCapacityKg ?? 0)
    : 0;
  const backpackBonusKg = backpackDefId
    ? (getItemDef(backpackDefId)?.equipment?.carryCapacityKg ?? 0)
    : 0;
  const safeSkillBonusKg =
    typeof skillBonusKg === 'number' &&
    Number.isFinite(skillBonusKg) &&
    skillBonusKg > 0
      ? skillBonusKg
      : 0;
  return (
    BASE_OPERATOR_CARRY_CAPACITY_KG +
    beltBonusKg +
    backpackBonusKg +
    safeSkillBonusKg
  );
}

/**
 * Capacidade nominal TOTAL considerando só a mochila informada (sem cinto e
 * sem talento): base 14 kg + bônus da mochila (18/22/27/34/42 kg).
 * Sem mochila (ou defId desconhecido/não-mochila) = 14 kg.
 * Consumidores novos devem usar `computeCarryCapacityKg`.
 */
export function getBackpackCarryCapacityKg(
  defId: string | null | undefined,
): number {
  return computeCarryCapacityKg({ backpack: defId ? { defId } : null }, 0);
}
