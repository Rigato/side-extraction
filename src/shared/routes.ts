import { DEFAULT_BIOME, isBiomeId, type BiomeId } from './biomes';

export type GameMode = 'test' | 'lab' | 'raid' | 'base' | 'arena';

export const SceneKeys = {
  Boot: 'BootScene',
  TestRoom: 'TestRoomScene',
  Lab: 'LabScene',
  Raid: 'RaidScene',
  Base: 'BaseScene',
  Arena: 'ArenaScene',
} as const;

export type SceneKey = (typeof SceneKeys)[keyof typeof SceneKeys];

/**
 * Resolve o modo a partir de `window.location.search`.
 * Sem react-router: `/` abre a raid (default); `?test=1` abre a sala de teste;
 * `?lab=1` abre o Asset Lab; `?base=1` abre a Base 2D (WP3.1); `?arena=1`
 * abre a Arena de Sobrevivência direto para QA (WP3.3); `?raid=1` é aceito
 * como alias do default. Precedência: lab > arena > base > test > raid.
 */
export function resolveMode(search: string): GameMode {
  const params = new URLSearchParams(search);

  if (params.get('lab') === '1') {
    return 'lab';
  }

  if (params.get('arena') === '1') {
    return 'arena';
  }

  if (params.get('base') === '1') {
    return 'base';
  }

  if (params.get('test') === '1') {
    return 'test';
  }

  return 'raid';
}

/** Cena inicial de cada modo de boot/rota (testável sem Phaser). */
export function sceneKeyForMode(mode: GameMode): SceneKey {
  switch (mode) {
    case 'lab':
      return SceneKeys.Lab;
    case 'test':
      return SceneKeys.TestRoom;
    case 'base':
      return SceneKeys.Base;
    case 'arena':
      return SceneKeys.Arena;
    case 'raid':
      return SceneKeys.Raid;
  }
}

/**
 * Contrato WP3.1 de transição de cenas por comando do Event Bus:
 * `cmd:goToBase` (resultado/fim de raid) → BaseScene; `cmd:startRun` → RaidScene.
 * As cenas usam este helper para não divergirem do contrato testado.
 */
export type SceneTransitionCommand = 'cmd:goToBase' | 'cmd:startRun';

export function sceneForCommand(command: SceneTransitionCommand): SceneKey {
  return command === 'cmd:goToBase' ? SceneKeys.Base : SceneKeys.Raid;
}

/**
 * Bioma pedido na URL (`?biome=mall|metro|labs|industrial`). Qualquer valor
 * ausente ou desconhecido cai no default `industrial` (o setor legado).
 */
export function parseBiome(search: string): BiomeId {
  const raw = new URLSearchParams(search).get('biome');
  return isBiomeId(raw) ? raw : DEFAULT_BIOME;
}

/**
 * WP2.3: modo de teste do seletor de setor.
 *
 * `?test=1` (sala de teste) ou a presença de `?biome=` liberam TODOS os cards
 * do Abrigo, sem débito e sem requisito — apenas na UI. O fluxo normal
 * (`?raid=1`/sem query) continua obedecendo a extrações/CR no backend.
 */
export function isBiomeUnlockBypass(search?: string): boolean {
  const raw =
    search ??
    (typeof window === 'undefined' ? '' : window.location.search);
  const params = new URLSearchParams(raw);
  return resolveMode(raw) === 'test' || params.has('biome');
}

/**
 * Resolve o bioma efetivo de uma run na ordem do contrato C1b:
 * `cmd:startRun.biome` (via init da cena) → `?biome=` da URL → `industrial`.
 * Valores inválidos em qualquer etapa são ignorados para a próxima fonte.
 */
export function resolveRaidBiome(
  requested: unknown,
  search: string = '',
): BiomeId {
  if (isBiomeId(requested)) {
    return requested;
  }
  const raw = new URLSearchParams(search).get('biome');
  return isBiomeId(raw) ? raw : DEFAULT_BIOME;
}
