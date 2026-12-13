import type { AssetCatalog, AssetEntry, Point } from '../../../shared/assets';
import { getProceduralWeaponSpec } from './weaponVisual';
import type { ProceduralWeaponSpec } from './weaponVisual';

/** Pose de empunhadura: armas longas apoiam a coronha; pistolas dobram o braço. */
export type WeaponGripPose = 'long' | 'pistol';

/**
 * Coronha dos placeholders procedurais, relativa ao grip (origem local).
 * A pistola não tem coronha; a shotgun apoia a coronha no ombro como a SMG.
 * Quando o desenho vira PNG, o socket `stock` passa a vir do catálogo; esta
 * tabela continua apenas como fallback para catálogos sem a entrada da arma.
 */
export const PROCEDURAL_STOCK_OFFSETS: Readonly<Record<string, Point | null>> = {
  weapon_pistol: null,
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
}

export interface ProceduralWeaponResolution {
  readonly kind: 'procedural';
  readonly spec: ProceduralWeaponSpec;
}

export interface HiddenWeaponResolution {
  readonly kind: 'hidden';
}

export type WeaponMountResolution =
  | CatalogWeaponResolution
  | ProceduralWeaponResolution
  | HiddenWeaponResolution;

/**
 * Resolve QUALQUER `defId` de arma contra o catálogo, sem depender de Phaser.
 *
 * Regras (em ordem):
 * 1. entrada de catálogo com sockets `grip` e `muzzle` → visual de catálogo;
 *    `muzzleLocal`/`stockLocal` são os sockets relativos ao `grip`, e a pose é
 *    `long` quando existe socket `stock`, senão `pistol`;
 * 2. sem entrada utilizável → spec procedural legado (fallback obrigatório);
 * 3. sem spec (inclusive `defId === null`) → visual oculto.
 *
 * Uma entrada presente mas sem `grip`/`muzzle` é tratada como ausente: nunca
 * lança, apenas cai no fallback. A função é pura — não altera o catálogo.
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
      };
    }

    const spec = getProceduralWeaponSpec(defId);
    if (spec) {
      return { kind: 'procedural', spec };
    }
  }

  return { kind: 'hidden' };
}
