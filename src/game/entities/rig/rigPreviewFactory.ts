import type Phaser from 'phaser';
import type { AssetCatalog } from '../../../shared/assets';
import { getEnemyArchetype, type EnemyArchetype } from '../../../shared/combat';
import type { EquipSlot } from '../../../shared/items';
import type { Facing } from '../../../shared/state';
import { PlayerRig } from '../PlayerRig';
import { EnemyVisual } from '../enemies/enemyVisual';
import type {
  IRigPreview,
  RigPreviewFactory,
  RigPreviewFaction,
} from './rigTypes';

/** Facções do Lab que usam o visual real dos inimigos (WP2.2). */
const ENEMY_PREVIEW_ARCHETYPES: Readonly<
  Partial<Record<RigPreviewFaction, string>>
> = {
  heavy: 'heavy',
  researcher: 'researcher',
  mutant_stalker: 'mutant_stalker',
  mutant_brute: 'mutant_brute',
  boss_warden: 'boss_warden',
};

/** Adaptador do `EnemyVisual` para o contrato IRigPreview do Asset Lab. */
class EnemyLabPreview implements IRigPreview {
  readonly root: Phaser.GameObjects.Container;
  private readonly visual: EnemyVisual;

  constructor(
    scene: Phaser.Scene,
    catalog: AssetCatalog,
    archetype: EnemyArchetype,
  ) {
    this.visual = new EnemyVisual(scene, archetype, catalog);
    this.root = this.visual.root;
    this.root.setDepth(10);
  }

  setAim(angle: number, facing: Facing): void {
    this.visual.setFacing(facing);
    this.visual.setAim(angle);
  }

  setWeightRatio(_ratio: number): void {
    // Inimigos não têm peso de mochila no preview.
  }

  setMarkersVisible(_visible: boolean): void {
    // O preview de inimigo usa o visual de gameplay (sem sockets do operador).
  }

  setSelectedAsset(key: string | null): void {
    this.visual.setSelectedAsset(key);
  }

  setWeaponMods(_mods: Partial<Record<EquipSlot, string>>): void {
    // Armas de inimigo não recebem mods do operador.
  }

  update(_time: number, delta: number): void {
    // Pequeno ciclo de passada para inspecionar frames idle/move e rigs.
    this.visual.update(delta, 0.35);
  }

  destroy(): void {
    this.visual.destroy();
  }
}

/**
 * Factory usada pelo Asset Lab: devolve o rig modular real (operador/facções
 * clássicas) ou o visual de gameplay dos novos inimigos/mutantes/chefe.
 */
export const createRigPreview: RigPreviewFactory = (scene, catalog, faction) => {
  const archetypeId = faction ? ENEMY_PREVIEW_ARCHETYPES[faction] : undefined;
  if (archetypeId) {
    const archetype = getEnemyArchetype(archetypeId);
    if (archetype) {
      return new EnemyLabPreview(scene, catalog, archetype);
    }
  }
  return new PlayerRig(scene, catalog, faction);
};
