/**
 * Matemática pura do abrigo (`UiMode 'base'`).
 *
 * O gate do EQUIPAMENTO BÁSICO espelha o backend: computa a munição real de
 * mochila + cinto por tipo e chama `buildBasicKitGrant` (o mesmo grant do
 * `InventorySystem`). A convenção de arma do grant é a primeira arma válida na
 * ordem dos slots (slot 0, depois slot 1) — `activeIndex` NÃO reordena, igual
 * ao backend. Munição parada na stash não conta: não é utilizável na raid.
 */
import {
  AMMO_TYPES,
  getItemDef,
  type AmmoType,
  type GridItem,
  type ItemInstance,
} from '../../shared/items';
import { buildBasicKitGrant, type BasicKitGrant } from '../../shared/raid';

/** Visão mínima do loadout: só a dupla de slots (0/1) importa. */
export interface LoadoutWeaponsView {
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
}

/** Visão mínima de uma grade: só os itens importam para as contas. */
export interface GridItemsView {
  readonly items: readonly GridItem[];
}

/** Visão mínima do cinto vestível (o snapshot publica `{ grid, slots }`). */
export interface BeltGridView {
  readonly grid: GridItemsView;
}

/** Visão mínima do inventário necessária para decidir o kit básico. */
export interface BasicKitView {
  readonly loadout: LoadoutWeaponsView;
  readonly backpack: GridItemsView;
  /** Conteúdo do cinto equipado; também conta como reserva utilizável. */
  readonly belt?: BeltGridView | null;
}

/** Visão do abrigo: grades de stash/mochila e loadout. */
export interface BaseShelterView extends BasicKitView {
  readonly stash: GridItemsView;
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
 * Soma a munição de UMA grade por tipo. Mantida com o nome histórico; para a
 * reserva real usada na raid (mochila + cinto) use `collectCarriedAmmo`.
 */
export function collectBackpackAmmo(
  backpack: GridItemsView | null | undefined,
): Readonly<Record<AmmoType, number>> {
  const totals: Record<AmmoType, number> = {
    '9mm': 0,
    '12g': 0,
    '5.56': 0,
    '7.62': 0,
    '40mm': 0,
  };

  if (!backpack) {
    return totals;
  }

  for (const entry of backpack.items) {
    const def = getItemDef(entry.instance.defId);
    if (def?.ammoType) {
      totals[def.ammoType] += entry.instance.quantity;
    }
  }

  return totals;
}

/**
 * Reserva utilizável na raid: mochila + cinto (WP0.2), espelhando
 * `InventorySystem.countAmmo`.
 */
export function collectCarriedAmmo(
  backpack: GridItemsView | null | undefined,
  belt: GridItemsView | null | undefined,
): Readonly<Record<AmmoType, number>> {
  const totals = { ...collectBackpackAmmo(backpack) };

  if (belt) {
    const beltTotals = collectBackpackAmmo(belt);
    for (const type of AMMO_TYPES) {
      totals[type] += beltTotals[type];
    }
  }

  return totals;
}

/** O grant não entrega nada? Mesma checagem de "empty" do backend. */
export function isBasicKitGrantEmpty(grant: BasicKitGrant): boolean {
  return (
    !grant.equipPistol &&
    grant.ammo9mm <= 0 &&
    grant.ammo12g <= 0 &&
    grant.medkits <= 0
  );
}

/**
 * Grant real do kit para a visão do abrigo. Puro e sem estado: pode ser usado
 * tanto pelo botão quanto por previews/testes.
 */
export function computeBasicKitGrant(view: BasicKitView): BasicKitGrant {
  return buildBasicKitGrant(
    view.loadout.weapons,
    collectCarriedAmmo(view.backpack, view.belt?.grid ?? null),
  );
}

/**
 * O botão EQUIPAMENTO BÁSICO deve ficar habilitado?
 *
 * `true` quando o grant real é não-vazio: desarmado (pistola + munição +
 * medkit) ou armado sem munição do tipo da primeira arma válida (só munição).
 * Armado e com munição do tipo ⇒ `false`. Inventário indisponível ⇒ `true`
 * (fallback antigo: o backend valida e responde com toast).
 */
export function isBasicKitNeeded(
  view: BasicKitView | null | undefined,
): boolean {
  if (!view) {
    return true;
  }

  return !isBasicKitGrantEmpty(computeBasicKitGrant(view));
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

  return {
    stashItems: state.stash.items.length,
    backpackItems: state.backpack.items.length,
    armedSlots: countArmedSlots(state.loadout),
    basicKitNeeded: isBasicKitNeeded(state),
  };
}
