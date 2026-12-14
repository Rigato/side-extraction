/**
 * Regras puras do cofre seguro do Pet/Drone (WP1.4).
 *
 * A grade `safeGrid` (2×2) é um container persistente e independente de
 * stash/mochila/cinto. Este módulo concentra a política de capacidade usada
 * pelo backend (`InventorySystem`), pela persistência e pela UI — assim as três
 * camadas nunca divergem sobre o que pode entrar no cofre.
 *
 * Regras:
 * - o item precisa caber na grade SEM rotação (`w <= 2` e `h <= 2`), o que
 *   inclui os itens 1×2 (medkit, eletrônicos) e os 2×2;
 * - armas nunca entram, mesmo quando o footprint caberia (ex.: pistola 2×1);
 * - mods/consumíveis/munição/loot/equipamento que caibam são bem-vindos.
 *
 * Saves antigos gravavam o cofre como 2×1: `LEGACY_SAFE_GRID` e
 * `resolveSafeGridDimensions` promovem essa forma para 2×2 mantendo o
 * conteúdo nas mesmas coordenadas.
 *
 * Não importa Phaser nem React.
 */
import { ITEM_DEFS, SAFE_GRID } from './items';
import type { GridSize, ItemDef, ItemInstance } from './items';

/** `true` quando o footprint cabe na grade 2×2 sem rotação. */
export function fitsSafeGrid(def: ItemDef | null | undefined): boolean {
  if (!def) {
    return false;
  }

  const { w, h } = def.grid;
  return w > 0 && h > 0 && w <= SAFE_GRID.w && h <= SAFE_GRID.h;
}

/**
 * Política do cofre: cabe fisicamente E não é arma.
 *
 * Usa a tabela canônica `ITEM_DEFS`; a UI tem um espelho em
 * `safeAcceptsInstance` (`inventoryViewMath`) para previews com fixtures.
 */
export function isSafeEligibleDef(def: ItemDef | null | undefined): boolean {
  if (!def || def.category === 'weapon') {
    return false;
  }

  return fitsSafeGrid(def);
}

/** Versão por instância; devolve `false` para defIds desconhecidos. */
export function isSafeEligibleInstance(
  instance: ItemInstance,
  defs: Readonly<Record<string, ItemDef>> = ITEM_DEFS,
): boolean {
  return isSafeEligibleDef(defs[instance.defId]);
}

/** Motivo curto da recusa (vazio quando elegível). Mensagens de toast/UI. */
export function safeRejectionReason(
  def: ItemDef | null | undefined,
): string | null {
  if (!def) {
    return 'Item desconhecido.';
  }

  if (def.category === 'weapon') {
    return 'O cofre do pet não aceita armas.';
  }

  if (!fitsSafeGrid(def)) {
    return `O cofre só aceita itens até ${SAFE_GRID.w}×${SAFE_GRID.h} (${def.name} ocupa ${def.grid.w}×${def.grid.h}).`;
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/* Migração 2×1 → 2×2                                                         */
/* -------------------------------------------------------------------------- */

/** Forma legada do cofre, gravada antes da expansão para 4 células. */
export const LEGACY_SAFE_GRID: GridSize = { w: 2, h: 1 };

/**
 * Dimensões efetivas de um cofre persistido.
 *
 * A forma legada 2×1 é promovida para 2×2; como o retângulo antigo cabe
 * inteiro na grade nova, as coordenadas dos itens ficam intactas. Qualquer
 * outra dimensão volta inalterada para que a validação de save continue a
 * rejeitá-la como corrupção.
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
