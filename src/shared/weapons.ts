/**
 * Contratos de armas, mods e consumíveis.
 *
 * WP0 congela os tipos; as definições (WEAPON_DEFS/MOD_DEFS) e a matemática
 * são do WP2.
 */
import type { AmmoType, EquipSlot, ItemId } from './items';
import type { Vec2 } from './state';

/** Reexport do helper canônico de calibre → munição (definido em `./items`). */
export { ammoItemIdForType } from './items';

export type FireMode = 'semi' | 'auto';

/**
 * Recuo acumulado de uma arma, em dois componentes.
 *
 * `verticalDeg` guarda o coice (sempre ≥ 0; sobe na tela) e `lateralDeg` o
 * desvio lateral com sinal. Os dois decaem com o tempo a taxas próprias.
 */
export interface RecoilState {
  verticalDeg: number;
  lateralDeg: number;
}

/** Especificação de explosão de um projétil de arma (ex.: lança-granadas). */
export interface WeaponExplosionSpec {
  readonly damage: number;
  readonly radiusPx: number;
}

export interface WeaponDef {
  readonly id: ItemId;
  readonly ammoType: AmmoType;
  readonly fireMode: FireMode;
  /** Slots de mod suportados por esta arma (P5.2 #4). */
  readonly allowedModSlots: readonly EquipSlot[];
  readonly damage: number;
  readonly pellets: number;
  readonly rpm: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  readonly projectileSpeed: number;
  readonly spreadBaseDeg: number;
  readonly spreadPerShotDeg: number;
  readonly spreadMaxDeg: number;
  readonly spreadRecoveryDegPerSec: number;
  /** Coice vertical por tiro (graus). */
  readonly recoilKickDeg: number;
  /** Magnitude máxima do jitter lateral por tiro (graus, ±). */
  readonly recoilLateralDeg: number;
  /** Recuperação vertical por segundo. */
  readonly recoilRecoveryDegPerSec: number;
  /** Recuperação lateral por segundo (aproxima o desvio de zero). */
  readonly recoilLateralRecoveryDegPerSec: number;
  readonly noiseRadius: number;
  readonly ttlMs: number;
  /** Peso base da arma (kg); se omitido, `effectiveWeaponStats` lê de ITEM_DEFS. */
  readonly weightKg?: number;
  /** Tempo base de mira (ms) usado pelos mods de coronha; opcional em fixtures. */
  readonly aimMs?: number;
  /** Penetração de armadura (0..1); opcional, default 0. */
  readonly penetration?: number;
  /** Presente em projéteis explosivos (lança-granadas); dano/raio próprios. */
  readonly explosion?: WeaponExplosionSpec;
}

export interface ModDef {
  readonly id: ItemId;
  readonly slot: EquipSlot;
  readonly spreadMultiplier?: number;
  readonly recoilMultiplier?: number;
  readonly noiseMultiplier?: number;
  readonly damageMultiplier?: number;
  readonly magazineMultiplier?: number;
  readonly reloadMultiplier?: number;
  /** Multiplicador de peso da arma (coronha leve). */
  readonly weightMultiplier?: number;
  /** Multiplicador do tempo de mira/aimMs (coronha leve). */
  readonly aimTimeMultiplier?: number;
}

export interface ConsumableDef {
  readonly id: ItemId;
  readonly healAmount?: number;
  readonly cooldownMs: number;
}

/** Atributos da arma já com os multiplicadores dos mods aplicados. */
export interface EffectiveWeaponStats {
  readonly damage: number;
  readonly pellets: number;
  readonly rpm: number;
  readonly magazineSize: number;
  readonly reloadMs: number;
  readonly projectileSpeed: number;
  readonly spreadBaseDeg: number;
  readonly spreadPerShotDeg: number;
  readonly spreadMaxDeg: number;
  readonly spreadRecoveryDegPerSec: number;
  readonly recoilKickDeg: number;
  readonly recoilLateralDeg: number;
  readonly recoilRecoveryDegPerSec: number;
  readonly recoilLateralRecoveryDegPerSec: number;
  readonly noiseRadius: number;
  readonly ttlMs: number;
  /** Peso efetivo da arma com mods de coronha (kg). */
  readonly weightKg: number;
  /** Tempo de mira efetivo em ms (mods de coronha). */
  readonly aimMs: number;
  /** Penetração efetiva (0..1). */
  readonly penetration: number;
  /** Spec de explosão do projétil, ou `null` para armas balísticas. */
  readonly explosion: WeaponExplosionSpec | null;
}

/** Estado volátil de uma arma equipada durante a run. */
export interface WeaponRuntimeState {
  instanceId: string;
  ammoInMagazine: number;
  /** Relógio da cena (ms). 0 = não recarregando. */
  reloadingUntil: number;
  nextShotAt: number;
  spreadDeg: number;
  recoil: RecoilState;
}

/** Alvo retangular para a varredura contínua de projétil. */
export interface SweepTarget {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ProjectileSweepResult {
  readonly hit: 'solid' | 'target' | null;
  readonly targetId: string | null;
  readonly x: number;
  readonly y: number;
  readonly distance: number;
  /**
   * Normal da superfície no ponto de entrada, apontando para o lado de origem
   * (ex.: deslocamento em +X ⇒ `(-1, 0)`). Origem dentro do AABB devolve a
   * direção oposta normalizada (ou `{ x: 0, y: 0 }` se o segmento é nulo).
   * `null` quando não há contato.
   */
  readonly normal: Vec2 | null;
}

/* -------------------------------------------------------------------------- */
/* Conteúdo inicial — seção 7.1 do plano da Etapa 2                            */
/* -------------------------------------------------------------------------- */

/**
 * Números de balística que não estão tabelados no plano.
 *
 * Os valores tabelados (dano, rpm, carregador e recarga) estão repetidos aqui
 * para manter uma única fonte de tuning. `damage` é por projétil/pellet, então
 * a shotgun causa `damage × pellets` quando todos os pellets acertam.
 *
 * `ttlMs` é o tempo de vida do projétil; junto de `projectileSpeed`, define o
 * alcance máximo aproximado em px.
 */
export const WEAPON_TUNING = {
  weapon_pistol: {
    damage: 12,
    pellets: 1,
    rpm: 190,
    magazineSize: 12,
    reloadMs: 1100,
    projectileSpeed: 1150,
    spreadBaseDeg: 1.2,
    spreadPerShotDeg: 1.0,
    spreadMaxDeg: 6.0,
    spreadRecoveryDegPerSec: 6.0,
    // Pistola: coice único e seco, recuperação rápida entre os ~316 ms do ciclo.
    // O coice subiu para 4,2°; 18°/s devolvem 5,7° no intervalo, então a mira
    // ainda volta ao cursor antes do próximo tiro — só que o tranco é visível.
    recoilKickDeg: 4.2,
    recoilLateralDeg: 1.15,
    recoilRecoveryDegPerSec: 18,
    recoilLateralRecoveryDegPerSec: 14,
    noiseRadius: 550,
    ttlMs: 565,
    aimMs: 160,
  },
  weapon_smg: {
    damage: 13,
    pellets: 1,
    rpm: 680,
    magazineSize: 28,
    reloadMs: 1600,
    projectileSpeed: 1200,
    spreadBaseDeg: 1.6,
    spreadPerShotDeg: 0.55,
    spreadMaxDeg: 8.0,
    spreadRecoveryDegPerSec: 7.0,
    // SMG: subida rápida acumulada; recuperação baixa no intervalo de ~88 ms.
    // Cada tiro sobe 1,1° e devolve só ~0,46° até o próximo, então uma rajada
    // de 10 tiros desloca a mira ~6,4° (teto de 24° em carga cheia).
    recoilKickDeg: 1.1,
    recoilLateralDeg: 0.85,
    recoilRecoveryDegPerSec: 5.2,
    recoilLateralRecoveryDegPerSec: 8.0,
    noiseRadius: 700,
    ttlMs: 717,
    aimMs: 140,
  },
  weapon_shotgun: {
    // 11 por pellet × 6 pellets = 66 no total.
    damage: 11,
    pellets: 6,
    rpm: 70,
    magazineSize: 6,
    reloadMs: 2300,
    projectileSpeed: 1050,
    spreadBaseDeg: 5.5,
    spreadPerShotDeg: 2.0,
    spreadMaxDeg: 12.0,
    spreadRecoveryDegPerSec: 9.0,
    // Shotgun: coice pesado, quase recuperado no intervalo de ~857 ms.
    // 10,5° de coice com 14°/s (12° no ciclo) mantém o tranco de escopeta
    // sem deixar a mira presa acima do cursor.
    recoilKickDeg: 10.5,
    recoilLateralDeg: 4.0,
    recoilRecoveryDegPerSec: 14,
    recoilLateralRecoveryDegPerSec: 12,
    noiseRadius: 950,
    ttlMs: 686,
    aimMs: 220,
  },
  weapon_carbine: {
    // Carabina 5.56 automática: precisa, cadência alta com recuo controlável.
    damage: 21,
    pellets: 1,
    rpm: 540,
    magazineSize: 30,
    reloadMs: 1500,
    projectileSpeed: 1650,
    spreadBaseDeg: 0.8,
    spreadPerShotDeg: 0.55,
    spreadMaxDeg: 6.5,
    spreadRecoveryDegPerSec: 8.5,
    recoilKickDeg: 1.6,
    recoilLateralDeg: 0.9,
    recoilRecoveryDegPerSec: 7.5,
    recoilLateralRecoveryDegPerSec: 8.5,
    noiseRadius: 720,
    ttlMs: 879,
    aimMs: 230,
  },
  weapon_rifle: {
    // Rifle 7.62 semiautomático: tiro seco e pesado, alto recuo sem mods.
    damage: 34,
    pellets: 1,
    rpm: 280,
    magazineSize: 20,
    reloadMs: 1900,
    projectileSpeed: 1750,
    spreadBaseDeg: 1.4,
    spreadPerShotDeg: 1.2,
    spreadMaxDeg: 7.0,
    spreadRecoveryDegPerSec: 6.5,
    recoilKickDeg: 5.6,
    recoilLateralDeg: 1.8,
    recoilRecoveryDegPerSec: 14,
    recoilLateralRecoveryDegPerSec: 12,
    noiseRadius: 900,
    ttlMs: 943,
    aimMs: 280,
  },
  weapon_sniper: {
    // Sniper 7.62 (documentado: mesmo calibre do rifle): dano/pentração
    // altos, cadência lenta e coice forte.
    damage: 130,
    pellets: 1,
    rpm: 50,
    magazineSize: 5,
    reloadMs: 2600,
    projectileSpeed: 2200,
    spreadBaseDeg: 0.15,
    spreadPerShotDeg: 1.5,
    spreadMaxDeg: 4.0,
    spreadRecoveryDegPerSec: 5.0,
    recoilKickDeg: 14,
    recoilLateralDeg: 3,
    recoilRecoveryDegPerSec: 6,
    recoilLateralRecoveryDegPerSec: 5,
    noiseRadius: 1200,
    ttlMs: 1091,
    aimMs: 420,
    penetration: 0.8,
  },
  weapon_grenade_launcher: {
    // Lança-granadas 40mm: arma pesada, cadência lentíssima (~1 tiro/1,67 s),
    // carregador de 1 carga (recarrega 1× 40mm por recarga) e projétil
    // explosivo com dano/raio próprios (pipeline de explosão existente).
    damage: 60,
    pellets: 1,
    rpm: 36,
    magazineSize: 1,
    reloadMs: 2600,
    projectileSpeed: 850,
    spreadBaseDeg: 1.0,
    spreadPerShotDeg: 0.5,
    spreadMaxDeg: 3.0,
    spreadRecoveryDegPerSec: 3.0,
    recoilKickDeg: 12,
    recoilLateralDeg: 2,
    recoilRecoveryDegPerSec: 8,
    recoilLateralRecoveryDegPerSec: 6,
    noiseRadius: 1100,
    ttlMs: 1082,
    aimMs: 460,
    explosion: { damage: 80, radiusPx: 130 },
  },
} as const;

/** Definições das três armas do conteúdo inicial. */
export const WEAPON_DEFS = {
  weapon_pistol: {
    id: 'weapon_pistol',
    ammoType: '9mm',
    fireMode: 'semi',
    allowedModSlots: ['muzzle', 'optic', 'magazine'],
    ...WEAPON_TUNING.weapon_pistol,
  },
  weapon_smg: {
    id: 'weapon_smg',
    ammoType: '9mm',
    fireMode: 'auto',
    allowedModSlots: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    ...WEAPON_TUNING.weapon_smg,
  },
  weapon_shotgun: {
    id: 'weapon_shotgun',
    ammoType: '12g',
    fireMode: 'semi',
    allowedModSlots: ['muzzle', 'optic', 'underbarrel', 'stock'],
    ...WEAPON_TUNING.weapon_shotgun,
  },
  weapon_carbine: {
    id: 'weapon_carbine',
    ammoType: '5.56',
    fireMode: 'auto',
    allowedModSlots: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    ...WEAPON_TUNING.weapon_carbine,
  },
  weapon_rifle: {
    id: 'weapon_rifle',
    ammoType: '7.62',
    fireMode: 'semi',
    allowedModSlots: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    ...WEAPON_TUNING.weapon_rifle,
  },
  weapon_sniper: {
    id: 'weapon_sniper',
    ammoType: '7.62',
    fireMode: 'semi',
    allowedModSlots: ['muzzle', 'optic', 'magazine', 'stock'],
    ...WEAPON_TUNING.weapon_sniper,
  },
  weapon_grenade_launcher: {
    id: 'weapon_grenade_launcher',
    ammoType: '40mm',
    fireMode: 'semi',
    allowedModSlots: ['optic', 'stock'],
    ...WEAPON_TUNING.weapon_grenade_launcher,
  },
} as const satisfies Readonly<Record<string, WeaponDef>>;

/**
 * Mods do conteúdo inicial.
 *
 * `mod_suppressor` e `mod_compensator` disputam o slot `muzzle` (o inventário
 * não permite acoplar os dois ao mesmo tempo).
 */
export const MOD_DEFS = {
  mod_suppressor: {
    id: 'mod_suppressor',
    slot: 'muzzle',
    noiseMultiplier: 0.55,
    damageMultiplier: 0.95,
  },
  mod_compensator: {
    id: 'mod_compensator',
    slot: 'muzzle',
    spreadMultiplier: 0.8,
    recoilMultiplier: 0.9,
  },
  mod_optic: {
    id: 'mod_optic',
    slot: 'optic',
    spreadMultiplier: 0.85,
  },
  mod_foregrip: {
    id: 'mod_foregrip',
    slot: 'underbarrel',
    recoilMultiplier: 0.75,
  },
  mod_extended_mag: {
    id: 'mod_extended_mag',
    slot: 'magazine',
    magazineMultiplier: 1.5,
    reloadMultiplier: 1.15,
  },
  // 5º slot (coronha): efeitos reais em `effectiveWeaponStats`.
  // - leve: -20% peso, -25% aimMs e -10% spread (mira/movimento);
  // - pesada: -45% recuo vertical e lateral (recoilMultiplier 0.55).
  mod_stock_light: {
    id: 'mod_stock_light',
    slot: 'stock',
    weightMultiplier: 0.8,
    aimTimeMultiplier: 0.75,
    spreadMultiplier: 0.9,
  },
  mod_stock_heavy: {
    id: 'mod_stock_heavy',
    slot: 'stock',
    recoilMultiplier: 0.55,
  },
} as const satisfies Readonly<Record<string, ModDef>>;

/** Cura do medkit leve, conforme seção 7.1. */
export const MEDKIT_HEAL_AMOUNT = 35;

/** Cura do medkit tático (P5.9). */
export const MEDKIT_LARGE_HEAL_AMOUNT = 75;

/** Intervalo mínimo entre usos do medkit (evita spam no mesmo frame). */
export const MEDKIT_COOLDOWN_MS = 800;

/** Granada (stretch): dano, raio e fusível da seção 7.1. */
export const GRENADE_DAMAGE = 60;
export const GRENADE_RADIUS_PX = 160;
export const GRENADE_FUSE_MS = 1600;

/**
 * Estatísticas da granada.
 *
 * O tipo `ConsumableDef` só carrega cura/cooldown; os números de explosão
 * ficam aqui para o sistema de projéteis/explosão consumir sem hardcode.
 */
export const GRENADE_DEF = {
  id: 'item_grenade',
  damage: GRENADE_DAMAGE,
  radiusPx: GRENADE_RADIUS_PX,
  fuseMs: GRENADE_FUSE_MS,
} as const;

/**
 * Parâmetros de arremesso (v0.4/D3) para a Onda 2C: mira do mouse, trajetória
 * balística e ruído da explosão. Convenção de ângulo igual à de `aimAngle`:
 * 0° = direita, positivo = horário na tela (Y crescendo para baixo), então
 * arremessos para cima usam ângulos negativos.
 *
 * `noiseRadiusPx` é maior que o de qualquer arma (`WEAPON_DEFS`): a explosão
 * atrai inimigos muito além do tiroteio, integrando-se a `noise:emitted`.
 */
export const GRENADE_THROW = {
  speedPxPerSec: 900,
  minAngleDeg: -80,
  maxAngleDeg: 5,
  gravityPxPerSecSq: 2200,
  noiseRadiusPx: 1200,
} as const;

/**
 * Consumíveis e explosivos.
 *
 * A granada aparece aqui para que o inventário encontre a definição pelo
 * `defId`; `cooldownMs` representa o intervalo/fusível entre arremessos.
 */
export const CONSUMABLE_DEFS = {
  item_medkit: {
    id: 'item_medkit',
    healAmount: MEDKIT_HEAL_AMOUNT,
    cooldownMs: MEDKIT_COOLDOWN_MS,
  },
  item_medkit_large: {
    id: 'item_medkit_large',
    healAmount: MEDKIT_LARGE_HEAL_AMOUNT,
    cooldownMs: MEDKIT_COOLDOWN_MS,
  },
  item_grenade: {
    id: 'item_grenade',
    cooldownMs: GRENADE_FUSE_MS,
  },
} as const satisfies Readonly<Record<string, ConsumableDef>>;

/** Resolve uma arma por `defId`; devolve `undefined` para id desconhecido. */
export function getWeaponDef(defId: ItemId): WeaponDef | undefined {
  return Object.hasOwn(WEAPON_DEFS, defId)
    ? WEAPON_DEFS[defId as keyof typeof WEAPON_DEFS]
    : undefined;
}

/** Resolve um mod por `defId`; devolve `undefined` para id desconhecido. */
export function getModDef(defId: ItemId): ModDef | undefined {
  return Object.hasOwn(MOD_DEFS, defId)
    ? MOD_DEFS[defId as keyof typeof MOD_DEFS]
    : undefined;
}

/** Resolve um consumível/explosivo por `defId`. */
export function getConsumableDef(defId: ItemId): ConsumableDef | undefined {
  return Object.hasOwn(CONSUMABLE_DEFS, defId)
    ? CONSUMABLE_DEFS[defId as keyof typeof CONSUMABLE_DEFS]
    : undefined;
}
