export type GameMode = 'test' | 'lab';

export const SceneKeys = {
  Boot: 'BootScene',
  TestRoom: 'TestRoomScene',
  Lab: 'LabScene',
} as const;

export type SceneKey = (typeof SceneKeys)[keyof typeof SceneKeys];

/**
 * Resolve o modo a partir de `window.location.search`.
 * Sem react-router: `/?lab=1` abre o Asset Lab; qualquer outro valor abre a sala de teste.
 */
export function resolveMode(search: string): GameMode {
  return new URLSearchParams(search).get('lab') === '1' ? 'lab' : 'test';
}
