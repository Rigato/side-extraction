/**
 * Regras puras do cofre seguro do Pet/Drone (WP1.4 + WP3.1).
 *
 * A grade `safeGrid` é um container persistente e independente de
 * stash/mochila/cinto. Este módulo concentra a política de capacidade usada
 * pelo backend (`InventorySystem`), pela persistência e pela UI — assim as três
 * camadas nunca divergem sobre o que pode entrar no cofre.
 *
 * Regras:
 * - o item precisa caber na grade ATUAL SEM rotação (`w <= grid.w` e
 *   `h <= grid.h`), o que inclui os itens 1×2 (medkit, eletrônicos);
 * - armas nunca entram, mesmo quando o footprint caberia (ex.: pistola 2×1);
 * - mods/consumíveis/munição/loot/equipamento que caibam são bem-vindos.
 *
 * WP3.1: o Especialista em Drones (Ala 3) expande o cofre de 2×2 para 3×2.
 * `SAFE_GRID` permanece a forma padrão (2×2); `SAFE_GRID_UPGRADED` (3×2) é a
 * forma expandida. Ambas são dimensões válidas no save.
 *
 * Saves antigos gravavam o cofre como 2×1: `LEGACY_SAFE_GRID` e
 * `resolveSafeGridDimensions` promovem essa forma para 2×2 mantendo o
 * conteúdo nas mesmas coordenadas.
 *
 * Não importa Phaser nem React.
 */
import { ITEM_DEFS, SAFE_GRID, SAFE_GRID_UPGRADED } from './items';
import type { GridSize, ItemDef, ItemInstance } from './items';

function safeGridSize(grid: GridSize | null | undefined): GridSize {
  if (
    grid &&
    Number.isFinite(grid.w) &&
    Number.isFinite(grid.h) &&
    grid.w > 0 &&
    grid.h > 0
  ) {
    return grid;
  }
  return SAFE_GRID;
}

/** `true` quando o footprint cabe na grade informada (padrão 2×2) sem rotação. */
export function fitsSafeGrid(
  def: ItemDef | null | undefined,
  grid: GridSize = SAFE_GRID,
): boolean {
  if (!def) {
    return false;
  }

  const bounds = safeGridSize(grid);
  const { w, h } = def.grid;
  return w > 0 && h > 0 && w <= bounds.w && h <= bounds.h;
}

/**
 * Política do cofre: cabe fisicamente E não é arma.
 *
 * Usa a tabela canônica `ITEM_DEFS`; a UI tem um espelho em
 * `safeAcceptsInstance` (`inventoryViewMath`) para previews com fixtures.
 */
export function isSafeEligibleDef(
  def: ItemDef | null | undefined,
  grid: GridSize = SAFE_GRID,
): boolean {
  if (!def || def.category === 'weapon') {
    return false;
  }

  return fitsSafeGrid(def, grid);
}

/** Versão por instância; devolve `false` para defIds desconhecidos. */
export function isSafeEligibleInstance(
  instance: ItemInstance,
  defs: Readonly<Record<string, ItemDef>> = ITEM_DEFS,
  grid: GridSize = SAFE_GRID,
): boolean {
  return isSafeEligibleDef(defs[instance.defId], grid);
}

/** Motivo curto da recusa (vazio quando elegível). Mensagens de toast/UI. */
export function safeRejectionReason(
  def: ItemDef | null | undefined,
  grid: GridSize = SAFE_GRID,
): string | null {
  if (!def) {
    return 'Item desconhecido.';
  }

  if (def.category === 'weapon') {
    return 'O cofre do pet não aceita armas.';
  }

  const bounds = safeGridSize(grid);
  if (!fitsSafeGrid(def, bounds)) {
    return `O cofre só aceita itens até ${bounds.w}×${bounds.h} (${def.name} ocupa ${def.grid.w}×${def.grid.h}).`;
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Migração 2×1 → 2×2 e dimensões válidas (2×2 / 3×2)                        */
/* -------------------------------------------------------------------------- */

/** Forma legada do cofre, gravada antes da expansão para 4 células. */
export const LEGACY_SAFE_GRID: GridSize = { w: 2, h: 1 };

/** Dimensões reconhecidas de um cofre persistido: 2×2 padrão ou 3×2 upgrade. */
export function isSafeGridDimension(width: number, height: number): boolean {
  return (
    (width === SAFE_GRID.w && height === SAFE_GRID.h) ||
    (width === SAFE_GRID_UPGRADED.w && height === SAFE_GRID_UPGRADED.h)
  );
}

/** `true` quando o cofre já está na forma expandida 3×2 (6 células). */
export function isSafeGridUpgraded(grid: Pick<GridSize, 'w' | 'h'> | null | undefined): boolean {
  return (
    grid?.w === SAFE_GRID_UPGRADED.w && grid?.h === SAFE_GRID_UPGRADED.h
  );
}

/**
 * Dimensões efetivas de um cofre persistido.
 *
 * A forma legada 2×1 é promovida para 2×2; 3×2 é preservado como upgrade.
 * Qualquer outra dimensão volta inalterada para que a validação de save
 * continue a rejeitá-la como corrupção.
 */
export function resolveSafeGridDimensions(
  width: number,
  height: number,
): GridSize {
  if (width === LEGACY_SAFE_GRID.w && height === LEGACY_SAFE_GRID.h) {
    return SAFE_GRID;
  }

  return { w: width, h: height };
}
