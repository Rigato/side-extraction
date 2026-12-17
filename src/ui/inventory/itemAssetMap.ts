/**
 * Mapa canônico `defId` → arte HD do `asset_catalog.json`.
 *
 * Fonte única para toda a UI que desenha itens: o `<ItemIcon />` resolve o PNG
 * real (HD 3×) por aqui, e o teste unitário valida todas as entradas contra o
 * catálogo publicado. Nenhum import de Phaser — apenas caminhos públicos.
 */

export interface ItemAssetEntry {
  /** `defId` de `ITEM_DEFS`. */
  readonly defId: string;
  /** Chave exata no `asset_catalog.json`. */
  readonly key: string;
  /** Caminho relativo à raiz pública (sem "/" inicial). */
  readonly path: string;
}

export const ITEM_ASSET_MAP: Readonly<Record<string, ItemAssetEntry>> = {
  weapon_pistol: {
    defId: 'weapon_pistol',
    key: 'weapon_pistol',
    path: 'assets/weapons/pistol.png',
  },
  weapon_smg: {
    defId: 'weapon_smg',
    key: 'weapon_smg',
    path: 'assets/weapons/smg.png',
  },
  weapon_shotgun: {
    defId: 'weapon_shotgun',
    key: 'weapon_shotgun',
    path: 'assets/weapons/shotgun.png',
  },
  weapon_carbine: {
    defId: 'weapon_carbine',
    key: 'weapon_carbine',
    path: 'assets/weapons/carbine.png',
  },
  weapon_rifle: {
    defId: 'weapon_rifle',
    key: 'weapon_rifle',
    path: 'assets/weapons/rifle.png',
  },
  weapon_sniper: {
    defId: 'weapon_sniper',
    key: 'weapon_sniper',
    path: 'assets/weapons/sniper.png',
  },
  weapon_grenade_launcher: {
    defId: 'weapon_grenade_launcher',
    key: 'weapon_grenade_launcher',
    path: 'assets/weapons/grenade_launcher.png',
  },
  mod_suppressor: {
    defId: 'mod_suppressor',
    key: 'mod_silencer',
    path: 'assets/weapons/mods/silencer.png',
  },
  mod_compensator: {
    defId: 'mod_compensator',
    key: 'mod_compensator',
    path: 'assets/weapons/mods/compensator.png',
  },
  mod_optic: {
    defId: 'mod_optic',
    key: 'mod_optic_basic',
    path: 'assets/weapons/mods/optic_basic.png',
  },
  mod_foregrip: {
    defId: 'mod_foregrip',
    key: 'mod_grip_tactical',
    path: 'assets/weapons/mods/grip_tactical.png',
  },
  mod_extended_mag: {
    defId: 'mod_extended_mag',
    key: 'mod_mag_extended',
    path: 'assets/weapons/mods/mag_extended.png',
  },
  mod_stock_light: {
    defId: 'mod_stock_light',
    key: 'mod_stock_light',
    path: 'assets/weapons/mods/stock_light.png',
  },
  mod_stock_heavy: {
    defId: 'mod_stock_heavy',
    key: 'mod_stock_heavy',
    path: 'assets/weapons/mods/stock_heavy.png',
  },
  item_medkit: {
    defId: 'item_medkit',
    key: 'icon_medkit',
    path: 'assets/ui/icons/icon_medkit.png',
  },
  item_medkit_large: {
    defId: 'item_medkit_large',
    key: 'icon_medkit_large',
    path: 'assets/ui/icons/icon_medkit_large.png',
  },
  item_grenade: {
    defId: 'item_grenade',
    key: 'icon_grenade',
    path: 'assets/ui/icons/icon_grenade.png',
  },
  item_keycard: {
    defId: 'item_keycard',
    key: 'icon_keycard',
    path: 'assets/ui/icons/icon_keycard.png',
  },
  item_arena_pass: {
    defId: 'item_arena_pass',
    key: 'icon_arena_pass',
    path: 'assets/ui/icons/icon_arena_pass.png',
  },
  item_multitool: {
    defId: 'item_multitool',
    key: 'icon_multitool',
    path: 'assets/ui/icons/icon_multitool.png',
  },
  equip_body_armor_basic: {
    defId: 'equip_body_armor_basic',
    key: 'icon_body_armor',
    path: 'assets/ui/icons/icon_body_armor.png',
  },
  equip_belt_basic: {
    defId: 'equip_belt_basic',
    key: 'icon_tactical_belt',
    path: 'assets/ui/icons/icon_tactical_belt.png',
  },
  equip_backpack_basic: {
    defId: 'equip_backpack_basic',
    key: 'icon_backpack',
    path: 'assets/ui/icons/icon_backpack.png',
  },
  equip_body_armor_light: {
    defId: 'equip_body_armor_light',
    key: 'icon_armor_light',
    path: 'assets/ui/icons/icon_armor_light.png',
  },
  equip_body_armor_tactical: {
    defId: 'equip_body_armor_tactical',
    key: 'icon_body_armor',
    path: 'assets/ui/icons/icon_body_armor.png',
  },
  equip_body_armor_heavy: {
    defId: 'equip_body_armor_heavy',
    key: 'icon_armor_heavy',
    path: 'assets/ui/icons/icon_armor_heavy.png',
  },
  equip_belt_t2: {
    defId: 'equip_belt_t2',
    key: 'icon_belt_t2',
    path: 'assets/ui/icons/icon_belt_t2.png',
  },
  equip_belt_t3: {
    defId: 'equip_belt_t3',
    key: 'icon_belt_t3',
    path: 'assets/ui/icons/icon_belt_t3.png',
  },
  equip_backpack_small: {
    defId: 'equip_backpack_small',
    key: 'icon_backpack_small',
    path: 'assets/ui/icons/icon_backpack_small.png',
  },
  equip_backpack_large: {
    defId: 'equip_backpack_large',
    key: 'icon_backpack_large',
    path: 'assets/ui/icons/icon_backpack_large.png',
  },
  equip_backpack_pouch: {
    defId: 'equip_backpack_pouch',
    key: 'icon_backpack_pouch',
    path: 'assets/ui/icons/icon_backpack_pouch.png',
  },
  equip_backpack_expedition: {
    defId: 'equip_backpack_expedition',
    key: 'icon_backpack_expedition',
    path: 'assets/ui/icons/icon_backpack_expedition.png',
  },
  equip_helmet_tactical: {
    defId: 'equip_helmet_tactical',
    key: 'icon_helmet_tactical',
    path: 'assets/ui/icons/icon_helmet_tactical.png',
  },
  equip_gas_mask: {
    defId: 'equip_gas_mask',
    key: 'icon_gas_mask',
    path: 'assets/ui/icons/icon_gas_mask.png',
  },
  ammo_9mm: {
    defId: 'ammo_9mm',
    key: 'icon_ammo_9mm',
    path: 'assets/ui/icons/icon_ammo_9mm.png',
  },
  ammo_12g: {
    defId: 'ammo_12g',
    key: 'icon_ammo_12g',
    path: 'assets/ui/icons/icon_ammo_12g.png',
  },
  ammo_556: {
    defId: 'ammo_556',
    key: 'icon_ammo_556',
    path: 'assets/ui/icons/icon_ammo_556.png',
  },
  ammo_762: {
    defId: 'ammo_762',
    key: 'icon_ammo_762',
    path: 'assets/ui/icons/icon_ammo_762.png',
  },
  ammo_40mm: {
    defId: 'ammo_40mm',
    key: 'icon_ammo_40mm',
    path: 'assets/ui/icons/icon_ammo_40mm.png',
  },
  item_breach_charge: {
    defId: 'item_breach_charge',
    key: 'icon_breach_charge',
    path: 'assets/ui/icons/icon_breach_charge.png',
  },
  loot_scrap: {
    defId: 'loot_scrap',
    key: 'icon_scrap',
    path: 'assets/ui/icons/icon_scrap.png',
  },
  loot_electronics: {
    defId: 'loot_electronics',
    key: 'icon_electronics',
    path: 'assets/ui/icons/icon_electronics.png',
  },
  loot_medsupplies: {
    defId: 'loot_medsupplies',
    key: 'icon_medsupplies',
    path: 'assets/ui/icons/icon_medsupplies.png',
  },
  loot_copper_coil: {
    defId: 'loot_copper_coil',
    key: 'icon_loot_copper_coil',
    path: 'assets/ui/icons/icon_loot_copper_coil.png',
  },
  loot_ration_tin: {
    defId: 'loot_ration_tin',
    key: 'icon_loot_ration_tin',
    path: 'assets/ui/icons/icon_loot_ration_tin.png',
  },
  loot_dosimeter: {
    defId: 'loot_dosimeter',
    key: 'icon_loot_dosimeter',
    path: 'assets/ui/icons/icon_loot_dosimeter.png',
  },
  loot_pressure_valve: {
    defId: 'loot_pressure_valve',
    key: 'icon_loot_pressure_valve',
    path: 'assets/ui/icons/icon_loot_pressure_valve.png',
  },
  loot_data_tape: {
    defId: 'loot_data_tape',
    key: 'icon_loot_data_tape',
    path: 'assets/ui/icons/icon_loot_data_tape.png',
  },
  loot_silver_watch: {
    defId: 'loot_silver_watch',
    key: 'icon_loot_silver_watch',
    path: 'assets/ui/icons/icon_loot_silver_watch.png',
  },
  loot_gold_relay: {
    defId: 'loot_gold_relay',
    key: 'icon_loot_gold_relay',
    path: 'assets/ui/icons/icon_loot_gold_relay.png',
  },
  loot_turbine_core: {
    defId: 'loot_turbine_core',
    key: 'icon_loot_turbine_core',
    path: 'assets/ui/icons/icon_loot_turbine_core.png',
  },
  loot_cryo_vial: {
    defId: 'loot_cryo_vial',
    key: 'icon_loot_cryo_vial',
    path: 'assets/ui/icons/icon_loot_cryo_vial.png',
  },
  loot_blackbox: {
    defId: 'loot_blackbox',
    key: 'icon_loot_blackbox',
    path: 'assets/ui/icons/icon_loot_blackbox.png',
  },
};

/** Arte de um item; `null` para defId desconhecido (fixtures/testes). */
export function itemAssetEntry(defId: string | null | undefined): ItemAssetEntry | null {
  if (!defId) {
    return null;
  }

  return ITEM_ASSET_MAP[defId] ?? null;
}

/**
 * Resolve um caminho público respeitando `import.meta.env.BASE_URL`.
 *
 * O build publica com `base: './'` no GitHub Pages (`/side-extraction/`), então
 * nunca usamos caminhos absolutos (`/assets/...`). A mesma função serve para
 * `localhost` e para o Pages.
 */
export function uiAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  const origin =
    typeof window !== 'undefined' && window.location
      ? window.location.href
      : 'http://localhost/';

  return new URL(`${base}${path}`, origin).toString();
}
