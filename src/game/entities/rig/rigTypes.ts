import type Phaser from 'phaser';
import type { AssetCatalog } from '../../../shared/assets';
import type { EquipSlot } from '../../../shared/items';
import type { Facing } from '../../../shared/state';

/**
 * Contrato de preview do rig usado pelo Asset Lab.
 * WP1 entrega o stub visual; WP3 implementa o rig modular real.
 */
export interface IRigPreview {
  root: Phaser.GameObjects.Container;
  setAim(angle: number, facing: Facing): void;
  setWeightRatio(ratio: number): void;
  setMarkersVisible(visible: boolean): void;
  setSelectedAsset(key: string | null): void;
  setWeaponMods?(
    mods: Partial<Record<EquipSlot, string>>,
  ): void;
  update(time: number, delta: number): void;
  destroy(): void;
}

export type RigPreviewFaction =
  | 'operator'
  | 'scavenger'
  | 'corporate'
  | 'heavy'
  | 'researcher'
  | 'mutant_stalker'
  | 'mutant_brute'
  | 'boss_warden';

export type RigPreviewFactory = (
  scene: Phaser.Scene,
  catalog: AssetCatalog,
  faction?: RigPreviewFaction,
) => IRigPreview;
