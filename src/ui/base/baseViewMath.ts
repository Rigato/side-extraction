/**
 * Matemática pura do abrigo (`UiMode 'base'`).
 *
 * Decide apenas apresentação: se o botão de kit básico deve ficar habilitado,
 * rótulos de loadout e contagens das grades. O gate definitivo do kit é do
 * backend (`buildBasicKitGrant` em `src/game`, WP7), que responde com toast
 * quando o grant é vazio; aqui a heurística é "nenhum dos 2 slots tem arma".
 */
import type { GridItem, ItemInstance } from '../../shared/items';

/** Visão mínima do loadout: só a dupla de slots (0/1) importa. */
export interface LoadoutWeaponsView {
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
}

/** Visão mínima do inventário publicada no abrigo. */
export interface BaseShelterView {
  readonly stash: { readonly items: readonly GridItem[] };
  readonly backpack: { readonly items: readonly GridItem[] };
  readonly loadout: LoadoutWeaponsView;
}

export interface BaseSummary {
  readonly stashItems: number;
  readonly backpackItems: number;
  readonly armedSlots: number;
  readonly basicKitNeeded: boolean;
}

/** Quantos dos dois slots de loadout têm arma (0..2). */
export function countArmedSlots(
  loadout: LoadoutWeaponsView | null | undefined,
): number {
  if (!loadout) {
    return 0;
  }

  const [first, second] = loadout.weapons;
  return (first ? 1 : 0) + (second ? 1 : 0);
}

/**
 * O jogador está desarmado? `true` quando nenhum dos dois slots tem arma.
 * Loadout indisponível também libera o botão (o backend decide com o grant).
 */
export function isBasicKitNeeded(
  loadout: LoadoutWeaponsView | null | undefined,
): boolean {
  return countArmedSlots(loadout) === 0;
}

/** Rótulo curto do loadout para os chips do cabeçalho do abrigo. */
export function baseLoadoutLabel(
  loadout: LoadoutWeaponsView | null | undefined,
): string {
  const armed = countArmedSlots(loadout);

  if (armed === 0) {
    return 'DESARMADO';
  }

  return armed === 1 ? '1 ARMA' : '2 ARMAS';
}

/**
 * Contagens usadas no cabeçalho/rodapé do abrigo. Aceita `SaveV3` e
 * `InventoryUiState` estruturalmente (ambos têm stash/backpack/loadout).
 */
export function summarizeBase(
  state: BaseShelterView | null | undefined,
): BaseSummary {
  if (!state) {
    return {
      stashItems: 0,
      backpackItems: 0,
      armedSlots: 0,
      basicKitNeeded: true,
    };
  }

  const armedSlots = countArmedSlots(state.loadout);

  return {
    stashItems: state.stash.items.length,
    backpackItems: state.backpack.items.length,
    armedSlots,
    basicKitNeeded: armedSlots === 0,
  };
}
