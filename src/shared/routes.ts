import { DEFAULT_BIOME, isBiomeId, type BiomeId } from './biomes';

export type GameMode = 'menu' | 'test' | 'lab' | 'raid' | 'base' | 'arena';

export const SceneKeys = {
  Boot: 'BootScene',
  Menu: 'MenuScene',
  TestRoom: 'TestRoomScene',
  Lab: 'LabScene',
  Raid: 'RaidScene',
  Base: 'BaseScene',
  Arena: 'ArenaScene',
} as const;

export type SceneKey = (typeof SceneKeys)[keyof typeof SceneKeys];

/**
 * Resolve o modo a partir de `window.location.search`. Sem react-router:
 * - WP4.1: `/` (sem query de jogo) abre o **Menu Principal** com 3 slots;
 * - rotas de QA/depuração continuam diretas: `?test=1`, `?lab=1`, `?base=1`,
 *   `?arena=1`, `?raid=1`, `?seed=N` e `?biome=` abrem a raid/Base/Sala de
 *   Teste como antes (contrato de smoke e telemetria preservado);
 * - precedência: lab > arena > base > test > raid > menu.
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

  // Rotas explícitas de raid/QA não passam pelo Menu Principal.
  if (
    params.get('raid') === '1' ||
    params.has('seed') ||
    params.has('biome')
  ) {
    return 'raid';
  }

  return 'menu';
}

/** Cena inicial de cada modo de boot/rota (testável sem Phaser). */
export function sceneKeyForMode(mode: GameMode): SceneKey {
  switch (mode) {
    case 'menu':
      return SceneKeys.Menu;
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
