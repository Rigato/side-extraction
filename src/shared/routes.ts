export type GameMode = 'test' | 'lab' | 'raid';

export const SceneKeys = {
  Boot: 'BootScene',
  TestRoom: 'TestRoomScene',
  Lab: 'LabScene',
  Raid: 'RaidScene',
} as const;

export type SceneKey = (typeof SceneKeys)[keyof typeof SceneKeys];

/**
 * Resolve o modo a partir de `window.location.search`.
 * Sem react-router: `/` abre a raid (default); `?test=1` abre a sala de teste;
 * `?lab=1` abre o Asset Lab; `?raid=1` é aceito como alias do default.
 */
export function resolveMode(search: string): GameMode {
  const params = new URLSearchParams(search);

  if (params.get('lab') === '1') {
    return 'lab';
  }

  if (params.get('test') === '1') {
    return 'test';
  }

  return 'raid';
}
