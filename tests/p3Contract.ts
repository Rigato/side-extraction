/**
 * Contrato congelado das 24 chaves P3 (WP3.1–WP3.4), compartilhado entre a
 * auditoria Node (`tests/p3Assets.test.ts`) e os testes de UI (`tests/ui/**`)
 * para que a chegada do lote de arte não exija editar dois lugares.
 *
 * Fonte: `docs/plano-p3-meta-progressao-visao-completa.md` §3 (somente leitura).
 * Nenhuma arte/catálogo é alterado aqui: este arquivo apenas descreve o
 * contrato e constrói entradas sintéticas para simular o catálogo futuro.
 *
 * O lote P3 já foi publicado: com P4, os 2 ícones P5.3, o ícone P5.9
 * `icon_medkit_large` e o lote P5.11 (10 ícones `icon_loot_*` + 3 retratos
 * NPC HD 3×) o catálogo tem 211 entradas (202 HD 3× + 9 legadas 1×)
 * — ver `p4Contract.ts`.
 */
import type { Scale2D } from '../src/game/assets/catalogDisplay';
import type {
  AssetCatalog,
  AssetCategory,
  AssetEntry,
  Point,
} from '../src/shared/assets';

/**
 * Contagem congelada do catálogo após P3 + P4 + ícones P5.3/P5.9 + lote P5.11:
 * 211 entradas, das quais 202 em HD 3× e 9 texturas legadas 1×.
 */
export const EXPECTED_CATALOG_TOTAL = 211;
export const EXPECTED_CATALOG_HD3 = 202;
export const EXPECTED_CATALOG_LEGACY_1X = 9;

/** Onde vive o fallback enquanto a chave P3 não está publicada. */
export type P3Fallback =
  | 'baseSceneSpec'
  | 'npcPortrait'
  | 'catalogIcon'
  | 'itemIcon';

export interface ExpectedP3 {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  readonly origin: Scale2D;
  readonly category: AssetCategory;
  readonly fallback: P3Fallback;
}

function p3(
  key: string,
  width: number,
  height: number,
  pivot: Point,
  category: AssetCategory,
  fallback: P3Fallback,
): ExpectedP3 {
  return {
    key,
    width,
    height,
    pivot,
    origin: { x: pivot.x / width, y: pivot.y / height },
    category,
    fallback,
  };
}

const TOP_LEFT: Point = { x: 0, y: 0 };
const BASE_CENTER: Point = { x: 18, y: 44 };
const CENTER_ICON: Point = { x: 16, y: 16 };

/** 24 chaves: 16 consumidas pela BaseScene/ArenaScene + 8 somente de UI. */
export const P3_KEYS: readonly ExpectedP3[] = [
  // Base 2D — tiles e fundo (4).
  p3('tile_base_floor', 48, 48, TOP_LEFT, 'world/tiles', 'baseSceneSpec'),
  p3('tile_base_wall', 48, 48, TOP_LEFT, 'world/tiles', 'baseSceneSpec'),
  p3('tile_base_platform', 48, 48, TOP_LEFT, 'world/tiles', 'baseSceneSpec'),
  p3('bg_base_bunker', 216, 96, { x: 108, y: 96 }, 'world/props', 'baseSceneSpec'),
  // Estações da Base 2D (6).
  p3('prop_base_elevator', 56, 68, { x: 28, y: 68 }, 'world/props', 'baseSceneSpec'),
  p3('prop_base_weapon_rack', 44, 48, { x: 22, y: 48 }, 'world/props', 'baseSceneSpec'),
  p3('prop_base_med_cabinet', 36, 48, { x: 18, y: 48 }, 'world/props', 'baseSceneSpec'),
  p3('prop_base_ammo_crate', 40, 32, { x: 20, y: 32 }, 'world/props', 'baseSceneSpec'),
  p3('prop_base_workbench', 52, 40, { x: 26, y: 40 }, 'world/props', 'baseSceneSpec'),
  p3('prop_base_pet_station', 40, 42, { x: 20, y: 42 }, 'world/props', 'baseSceneSpec'),
  // NPCs físicos da Base (4).
  p3('npc_trader_idle', 36, 44, BASE_CENTER, 'characters', 'baseSceneSpec'),
  p3('npc_mechanic_idle', 36, 44, BASE_CENTER, 'characters', 'baseSceneSpec'),
  p3('npc_medic_idle', 36, 44, BASE_CENTER, 'characters', 'baseSceneSpec'),
  p3('npc_pet_handler_idle', 36, 44, BASE_CENTER, 'characters', 'baseSceneSpec'),
  // Retratos UI dos NPCs (3).
  p3('ui_portrait_mechanic', 96, 112, { x: 48, y: 112 }, 'ui/icons', 'npcPortrait'),
  p3('ui_portrait_medic', 96, 112, { x: 48, y: 112 }, 'ui/icons', 'npcPortrait'),
  p3('ui_portrait_pet_handler', 96, 112, { x: 48, y: 112 }, 'ui/icons', 'npcPortrait'),
  // Talentos e Quick-Stack (4).
  p3('icon_skill_combat', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  p3('icon_skill_logistics', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  p3('icon_skill_survival', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  p3('icon_quick_stack', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  // Arena / ondas (3).
  p3('icon_arena_pass', 32, 32, CENTER_ICON, 'ui/icons', 'itemIcon'),
  p3('prop_arena_gate', 56, 64, { x: 28, y: 64 }, 'world/props', 'baseSceneSpec'),
  p3('bg_arena_pit', 216, 96, { x: 108, y: 96 }, 'world/props', 'baseSceneSpec'),
];

export const P3_SCENE_KEYS: readonly ExpectedP3[] = P3_KEYS.filter(
  (entry) => entry.fallback === 'baseSceneSpec',
);
export const P3_UI_KEYS: readonly ExpectedP3[] = P3_KEYS.filter(
  (entry) => entry.fallback !== 'baseSceneSpec',
);

/**
 * Caminho público plausível (espelha `art-raw/chibi/p3-vector/staged/`), usado
 * apenas para catálogos sintéticos de teste. A arte real pode publicar outro
 * caminho — a auditoria do catálogo real valida o `path` declarado, não este.
 */
export function p3SyntheticPath(expected: ExpectedP3): string {
  const { key } = expected;
  if (key.startsWith('tile_')) {
    return `assets/world/tiles/${key.slice('tile_'.length)}.png`;
  }
  if (key.startsWith('bg_')) {
    return `assets/world/props/${key}.png`;
  }
  if (key.startsWith('prop_')) {
    return `assets/world/props/${key.slice('prop_'.length)}.png`;
  }
  if (key.startsWith('npc_')) {
    return `assets/characters/npcs/${key.slice('npc_'.length)}.png`;
  }
  if (key.startsWith('ui_portrait_')) {
    return `assets/ui/icons/${key.slice('ui_'.length)}.png`;
  }
  return `assets/ui/icons/${key}.png`;
}

/** Entrada válida HD 3× para simular o lote P3 já publicado. */
export function p3SyntheticEntry(expected: ExpectedP3): AssetEntry {
  return {
    key: expected.key,
    category: expected.category,
    path: p3SyntheticPath(expected),
    width: expected.width,
    height: expected.height,
    pixelDensity: 3,
    pivot: expected.pivot,
    sockets: {},
    fallback: {
      shape: 'rect',
      color: '#6b6b6b',
      label: expected.key.toUpperCase(),
    },
    tags: [
      'p3',
      ...(expected.category === 'ui/icons' ? (['ui', 'icon'] as const) : []),
    ],
    available: true,
  };
}

/** Catálogo sintético: o real + as 24 chaves P3 publicadas. */
export function p3SyntheticCatalog(base: AssetCatalog): AssetCatalog {
  const assets: Record<string, AssetEntry> = { ...base.assets };
  for (const expected of P3_KEYS) {
    assets[expected.key] = p3SyntheticEntry(expected);
  }
  return { ...base, assets };
}

/** Catálogo sem as chaves P3 — força o ramo de fallback de forma determinística. */
export function catalogWithoutP3(base: AssetCatalog): AssetCatalog {
  const assets: Record<string, AssetEntry> = { ...base.assets };
  for (const expected of P3_KEYS) {
    delete assets[expected.key];
  }
  return { ...base, assets };
}
