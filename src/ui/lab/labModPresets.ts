import type { EquipSlot } from '../../shared/items';
import { MOD_DEFS } from '../../shared/weapons';

/**
 * Presets de mod do Asset Lab — fonte única, tipada contra `MOD_DEFS`.
 *
 * Os valores são **defIds canônicos** (`mod_suppressor`, `mod_optic`, ...), não
 * chaves de arte do catálogo (`mod_silencer`, `mod_optic_basic`, ...). O Lab emite
 * esses defIds em `debug:setWeaponMods`; `WeaponMount.setMods` normaliza
 * defId→chave via `modCatalogKey` antes de consultar o catálogo (o
 * `WeaponSystem` já faz a mesma conversão em `syncWeaponMods`).
 *
 * Presets:
 * - `off`   — sem mods;
 * - `kit`   — supressor + optic + foregrip + mag estendido + coronha LEVE;
 * - `comp`  — compensador + optic + foregrip + mag estendido + coronha PESADA;
 * - `stock` — só a coronha leve, isolada, para inspecionar encaixe/z-order.
 */
export type ModDefId = keyof typeof MOD_DEFS;
export type LabModPreset = 'off' | 'kit' | 'comp' | 'stock';

export const LAB_MOD_PRESET_ORDER: readonly LabModPreset[] = [
  'off',
  'kit',
  'comp',
  'stock',
];

export const LAB_MOD_PRESET_LABEL: Readonly<Record<LabModPreset, string>> = {
  off: 'OFF',
  kit: 'KIT',
  comp: 'COMP',
  stock: 'STOCK',
};

export const LAB_MOD_PRESETS: Readonly<
  Record<LabModPreset, Partial<Record<EquipSlot, ModDefId>>>
> = {
  off: {},
  kit: {
    muzzle: 'mod_suppressor',
    optic: 'mod_optic',
    underbarrel: 'mod_foregrip',
    magazine: 'mod_extended_mag',
    stock: 'mod_stock_light',
  },
  comp: {
    muzzle: 'mod_compensator',
    optic: 'mod_optic',
    underbarrel: 'mod_foregrip',
    magazine: 'mod_extended_mag',
    stock: 'mod_stock_heavy',
  },
  stock: {
    stock: 'mod_stock_light',
  },
};
