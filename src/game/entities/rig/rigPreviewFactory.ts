import type { IRigPreview, RigPreviewFactory } from './rigTypes';
import { PlayerRig, type RigFaction } from '../PlayerRig';

/**
 * Factory usada pelo Asset Lab: devolve o rig modular real (o mesmo desenhado
 * na sala de teste), montado a partir do catálogo e de uma facção.
 */
export const createRigPreview: RigPreviewFactory = (scene, catalog, faction) => {
  return new PlayerRig(scene, catalog, faction);
};
