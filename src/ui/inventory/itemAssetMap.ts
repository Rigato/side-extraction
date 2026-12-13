/**
 * Mapa canônico `defId` → arte HD do `asset_catalog.json`.
 *
 * Fonte única para toda a UI que desenha itens: o `<ItemIcon />` resolve o PNG
 * real (HD 3×) por aqui, e o teste unitário valida as 19 entradas contra o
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
  item_medkit: {
    defId: 'item_medkit',
    key: 'icon_medkit',
    path: 'assets/ui/icons/icon_medkit.png',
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
