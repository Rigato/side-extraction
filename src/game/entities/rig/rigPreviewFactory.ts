import type { IRigPreview, RigPreviewFactory } from './rigTypes';
import { PlayerRig } from '../PlayerRig';

/**
 * Factory usada pelo Asset Lab: devolve o rig modular real (o mesmo desenhado
 * na sala de teste), montado a partir do catálogo.
 */
export const createRigPreview: RigPreviewFactory = (scene, catalog): IRigPreview => {
  return new PlayerRig(scene, catalog);
};
