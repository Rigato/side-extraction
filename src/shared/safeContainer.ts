/**
 * Regras puras do cofre seguro do Pet/Drone (WP1.4).
 *
 * A grade `safeGrid` (2×1) é um container persistente e independente de
 * stash/mochila/cinto. Este módulo concentra a política de capacidade usada
 * pelo backend (`InventorySystem`), pela persistência e pela UI — assim as três
 * camadas nunca divergem sobre o que pode entrar no cofre.
 *
 * Regras:
 * - o item precisa caber na grade SEM rotação (`w <= 2` e `h <= 1`);
 * - armas nunca entram, mesmo quando o footprint caberia (ex.: pistola 2×1);
 * - mods/consumíveis/munição/loot 1×1 são bem-vindos.
 *
 * Não importa Phaser nem React.
 */
import { ITEM_DEFS, SAFE_GRID } from './items';
import type { ItemDef, ItemInstance } from './items';

/** `true` quando o footprint cabe na grade 2×1 sem rotação. */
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
