/**
 * Contrato congelado das 14 chaves P4 (Seção 3 do plano
 * `docs/plano-p4-fluxo-level-design-ia-tatica.md`, somente leitura).
 *
 * Compartilhado entre a auditoria Node (`tests/p4Assets.test.ts`) e os testes
 * de UI (`tests/ui/**`). Nenhuma arte/catálogo é alterado aqui: este arquivo
 * apenas descreve o contrato e constrói entradas sintéticas para simular o
 * catálogo sem o lote (ramo de fallback, sem `it.skip`).
 *
 * Todas as chaves são HD 3× (`pixelDensity: 3`); o catálogo atual tem 211
 * entradas (202 HD 3× + 9 legadas) — ver `EXPECTED_CATALOG_*` em
 * `p3Contract.ts`.
 */
import type { Scale2D } from '../src/game/assets/catalogDisplay';
import type {
  AssetCatalog,
  AssetCategory,
  AssetEntry,
  Point,
} from '../src/shared/assets';

export interface ExpectedP4 {
  readonly key: string;
  readonly width: number;
  readonly height: number;
  readonly pivot: Point;
  readonly origin: Scale2D;
  readonly category: AssetCategory;
  /** Onde o consumidor aplica o fallback quando o PNG ainda não existe. */
  readonly fallback: 'catalogIcon' | 'catalogFallback';
}

function p4(
  key: string,
  width: number,
  height: number,
  pivot: Point,
  category: AssetCategory,
  fallback: ExpectedP4['fallback'],
): ExpectedP4 {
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

const CENTER_ICON: Point = { x: 16, y: 16 };

/** 14 chaves: 3 ícones UI + 8 gatilhos/terminais + 3 caixas temáticas. */
export const P4_KEYS: readonly ExpectedP4[] = [
  // Multitool & UI Menu/Config (3) — 32×32 → 96×96, pivot {16,16}.
  p4('icon_multitool', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  p4('icon_save_slot', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  p4('icon_brightness', 32, 32, CENTER_ICON, 'ui/icons', 'catalogIcon'),
  // Caixas temáticas de loot (3) — 36×28 → 108×84, pivot {18,28}.
  p4('prop_crate_military', 36, 28, { x: 18, y: 28 }, 'world/props', 'catalogFallback'),
  p4('prop_crate_medical', 36, 28, { x: 18, y: 28 }, 'world/props', 'catalogFallback'),
  p4('prop_crate_tech', 36, 28, { x: 18, y: 28 }, 'world/props', 'catalogFallback'),
  // Gatilhos da extração silenciosa (6).
  p4('prop_silent_lever_off', 28, 36, { x: 14, y: 36 }, 'world/props', 'catalogFallback'),
  p4('prop_silent_lever_on', 28, 36, { x: 14, y: 36 }, 'world/props', 'catalogFallback'),
  p4('prop_hacker_terminal_idle', 36, 42, { x: 18, y: 42 }, 'world/props', 'catalogFallback'),
  p4('prop_hacker_terminal_done', 36, 42, { x: 18, y: 42 }, 'world/props', 'catalogFallback'),
  p4('prop_override_panel_locked', 28, 38, { x: 14, y: 38 }, 'world/props', 'catalogFallback'),
  p4('prop_override_panel_open', 28, 38, { x: 14, y: 38 }, 'world/props', 'catalogFallback'),
  // Terminal de extração silenciosa (2) — 36×56 → 108×168, pivot {18,56}.
  p4('prop_extraction_silent_locked', 36, 56, { x: 18, y: 56 }, 'world/props', 'catalogFallback'),
  p4('prop_extraction_silent_ready', 36, 56, { x: 18, y: 56 }, 'world/props', 'catalogFallback'),
];

export const P4_ICON_KEYS: readonly ExpectedP4[] = P4_KEYS.filter(
  (entry) => entry.fallback === 'catalogIcon',
);
export const P4_PROP_KEYS: readonly ExpectedP4[] = P4_KEYS.filter(
  (entry) => entry.fallback === 'catalogFallback',
);

/**
 * Caminho público plausível (espelha `art-raw/p4-vector/`), usado apenas para
 * catálogos sintéticos de teste. A auditoria do catálogo real valida o `path`
 * declarado, não este.
 */
export function p4SyntheticPath(expected: ExpectedP4): string {
  if (expected.key.startsWith('icon_')) {
    return `assets/ui/icons/${expected.key}.png`;
  }
  return `assets/world/props/${expected.key.slice('prop_'.length)}.png`;
}

/** Entrada válida HD 3× para simular o lote P4 publicado. */
export function p4SyntheticEntry(expected: ExpectedP4): AssetEntry {
  return {
    key: expected.key,
    category: expected.category,
    path: p4SyntheticPath(expected),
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
    tags: ['p4', ...(expected.category === 'ui/icons' ? (['ui', 'icon'] as const) : [])],
    available: true,
  };
}

/** Catálogo sintético: o real + as 14 chaves P4 publicadas. */
export function p4SyntheticCatalog(base: AssetCatalog): AssetCatalog {
  const assets: Record<string, AssetEntry> = { ...base.assets };
  for (const expected of P4_KEYS) {
    assets[expected.key] = p4SyntheticEntry(expected);
  }
  return { ...base, assets };
}

/** Catálogo sem as chaves P4 — força o ramo de fallback de forma determinística. */
export function catalogWithoutP4(base: AssetCatalog): AssetCatalog {
  const assets: Record<string, AssetEntry> = { ...base.assets };
  for (const expected of P4_KEYS) {
    delete assets[expected.key];
  }
  return { ...base, assets };
}
