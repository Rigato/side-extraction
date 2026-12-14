import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import type { EquipSlot } from '../../../shared/items';
import { getProceduralWeaponSpec } from './weaponVisual';
import type { ProceduralWeaponSpec } from './weaponVisual';

/** Pose de empunhadura: armas longas apoiam a coronha; pistolas dobram o braço. */
export type WeaponGripPose = 'long' | 'pistol';

const WEAPON_MOD_SLOTS: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

/**
 * Coronha dos placeholders procedurais, relativa ao grip (origem local).
 * A pistola não tem coronha; as armas longas apoiam a coronha no ombro.
 * Quando o desenho vira PNG, o socket `stock` passa a vir do catálogo; esta
 * tabela continua apenas como fallback para catálogos sem a entrada da arma.
 */
export const PROCEDURAL_STOCK_OFFSETS: Readonly<Record<string, Point | null>> = {
  weapon_pistol: null,
  weapon_smg: { x: -13, y: -8 },
  weapon_carbine: { x: -14, y: -6 },
  weapon_rifle: { x: -15, y: -6 },
  weapon_sniper: { x: -16, y: -6 },
  weapon_grenade_launcher: { x: -14, y: -5 },
  weapon_shotgun: { x: -13, y: -7 },
};

/**
 * Chave visual de catálogo para o `defId` do item de mod. O inventário usa
 * ids de item (`mod_suppressor`, `mod_optic`, ...) e o catálogo usa a arte
 * (`mod_silencer`, `mod_optic_basic`, ...).
 */
export const MOD_CATALOG_KEYS: Readonly<Record<string, string>> = {
  mod_suppressor: 'mod_silencer',
  mod_compensator: 'mod_compensator',
  mod_optic: 'mod_optic_basic',
  mod_foregrip: 'mod_grip_tactical',
  mod_extended_mag: 'mod_mag_extended',
  mod_stock_light: 'mod_stock_light',
  mod_stock_heavy: 'mod_stock_heavy',
};

export function modCatalogKey(defId: string): string | null {
  return MOD_CATALOG_KEYS[defId] ?? null;
}

/** Resolução de uma arma montada no socket `hand` do rig. */
export interface CatalogWeaponResolution {
  readonly kind: 'catalog';
  readonly entry: AssetEntry;
  /** Ponto do muzzle no espaço local da mão (grip na origem). */
  readonly muzzleLocal: Point;
  /** Ponto da coronha no espaço local da mão; `null` para armas curtas. */
  readonly stockLocal: Point | null;
  /**
   * Ponto da mão dianteira (socket `foregrip`, com fallback para
   * `underbarrel`) relativo ao grip; `null` quando a arma não tem apoio.
   */
  readonly frontGripLocal: Point | null;
  readonly gripPose: WeaponGripPose;
  /** Sockets de mods relativos ao grip (inclui `stock` quando existe). */
  readonly modSockets: Partial<Record<EquipSlot, Point>>;
}

export interface ProceduralWeaponResolution {
  readonly kind: 'procedural';
  readonly spec: ProceduralWeaponSpec;
  /** Sockets locais dos mods (grip na origem) para o fallback geométrico. */
  readonly modSockets: Partial<Record<EquipSlot, Point>>;
}

export interface HiddenWeaponResolution {
  readonly kind: 'hidden';
}

export type WeaponMountResolution =
  | CatalogWeaponResolution
  | ProceduralWeaponResolution
  | HiddenWeaponResolution;

function relativeSockets(
  sockets: Readonly<Record<string, Point>>,
  grip: Point,
): Partial<Record<EquipSlot, Point>> {
  const result: Partial<Record<EquipSlot, Point>> = {};

  for (const slot of WEAPON_MOD_SLOTS) {
    const socket = sockets[slot];
    if (socket) {
      result[slot] = { x: socket.x - grip.x, y: socket.y - grip.y };
    }
  }

  return result;
}

/**
 * Resolve QUALQUER `defId` de arma contra o catálogo, sem depender de Phaser.
 *
 * Regras (em ordem):
 * 1. entrada de catálogo com sockets `grip` e `muzzle` → visual de catálogo;
 *    `muzzleLocal`/`stockLocal` são os sockets relativos ao `grip`, e a pose é
 *    `long` quando existe socket `stock`, senão `pistol`;
 * 2. sem entrada utilizável → spec procedural (fallback obrigatório), com
 *    sockets locais proporcionais (inclusive `stock` e slots de mod);
 * 3. sem spec (inclusive `defId === null`) → visual oculto.
 *
 * Uma entrada presente mas sem `grip`/`muzzle` é tratada como ausente: nunca
 * lança, apenas cai no fallback. `available: false` continua resolvendo pelo
 * catálogo: o `WeaponMount` desenha a textura geométrica de fallback a partir
 * de `entry.fallback`/`pixelDensity` (proporcional ao catálogo). A função é
 * pura — não altera o catálogo.
 */
export function resolveWeaponMount(
  defId: string | null,
  catalog: AssetCatalog,
): WeaponMountResolution {
  if (defId !== null) {
    const entry = catalog.assets[defId];
    const grip = entry?.sockets.grip;
    const muzzle = entry?.sockets.muzzle;

    if (entry && grip && muzzle) {
      const stock = entry.sockets.stock ?? null;
      const frontGrip = entry.sockets.foregrip ?? entry.sockets.underbarrel ?? null;

      return {
        kind: 'catalog',
        entry,
        muzzleLocal: {
          x: muzzle.x - grip.x,
          y: muzzle.y - grip.y,
        },
        stockLocal: stock
          ? { x: stock.x - grip.x, y: stock.y - grip.y }
          : null,
        frontGripLocal: frontGrip
          ? { x: frontGrip.x - grip.x, y: frontGrip.y - grip.y }
          : null,
        gripPose: stock ? 'long' : 'pistol',
        modSockets: relativeSockets(entry.sockets, grip),
      };
    }

    const spec = getProceduralWeaponSpec(defId);
    if (spec) {
      const localSockets: Partial<Record<EquipSlot, Point>> = {
        muzzle: { ...spec.muzzle },
      };
      if (spec.sockets?.optic) localSockets.optic = { ...spec.sockets.optic };
      if (spec.sockets?.underbarrel) {
        localSockets.underbarrel = { ...spec.sockets.underbarrel };
      }
      if (spec.sockets?.magazine) {
        localSockets.magazine = { ...spec.sockets.magazine };
      }
      const stock = spec.sockets?.stock ?? PROCEDURAL_STOCK_OFFSETS[spec.id] ?? null;
      if (stock) {
        localSockets.stock = { ...stock };
      }
      return {
        kind: 'procedural',
        spec,
        modSockets: localSockets,
      };
    }
  }

  return { kind: 'hidden' };
}
