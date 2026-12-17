/**
 * Matemática pura do abrigo (`UiMode 'base'`).
 *
 * O gate do EQUIPAMENTO BÁSICO espelha o backend (P5.1/P5.10): contabiliza
 * TODAS as posses do jogador — armas em `loadout.weapons[0..1]`, mochila,
 * cinto, stash e cofre do Pet; munição e medkits em mochila, cinto, stash e
 * cofre do Pet — e chama `buildBasicKitGrant` (o mesmo grant do
 * `InventorySystem`). O botão só fica habilitado quando o grant não é vazio
 * (anti-exploit): sem arma/munição/medkit e/ou sem nenhuma mochila (equipada
 * ou em qualquer grade), o grant concede a `Pochete de mochila` anti-softlock.
 */
import {
  AMMO_TYPES,
  getItemDef,
  type AmmoType,
  type GridItem,
  type ItemInstance,
} from '../../shared/items';
import { buildBasicKitGrant, type BasicKitGrant } from '../../shared/raid';
import { getWeaponDef } from '../../shared/weapons';

/** Visão mínima dos slots de equipamento vestível (só a mochila importa aqui). */
export interface LoadoutEquipmentView {
  readonly backpack?: ItemInstance | null;
  readonly armor?: ItemInstance | null;
  readonly helmet?: ItemInstance | null;
  readonly belt?: ItemInstance | null;
}

/** Visão mínima do loadout: a dupla de slots (0/1) + mochila equipada. */
export interface LoadoutWeaponsView {
  readonly weapons: readonly [ItemInstance | null, ItemInstance | null];
  /** `equipment.backpack` equipada: conta como posse de mochila (P5.10). */
  readonly equipment?: LoadoutEquipmentView | null;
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
  /**
   * Stash persistente (P5.1): esconder armas/munição aqui NÃO libera o kit.
   * Ausente (fixtures antigas) é tratado como vazio.
   */
  readonly stash?: GridItemsView | null;
  /**
   * Cofre seguro do Pet (P5.1): também entra na contagem global.
   * Ausente (snapshots antigos) é tratado como vazio.
   */
  readonly safeGrid?: GridItemsView | null;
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

/** Uma instância é arma quando seu `defId` resolve em `getWeaponDef`. */
function isWeaponInstance(
  instance: ItemInstance | null | undefined,
): boolean {
  return !!instance && getWeaponDef(instance.defId) !== undefined;
}

/** A grade contém alguma arma (por `defId`, não por posição)? */
function gridHasWeapon(grid: GridItemsView | null | undefined): boolean {
  if (!grid) {
    return false;
  }
  return grid.items.some((entry) => isWeaponInstance(entry.instance));
}

/** Total de munição (todos os calibres) em uma grade. */
function gridAmmoTotal(grid: GridItemsView | null | undefined): number {
  const totals = collectBackpackAmmo(grid);
  let total = 0;
  for (const type of AMMO_TYPES) {
    total += totals[type];
  }
  return total;
}

/** Total de medkits (leve ou tático) em uma grade. */
function gridMedkitTotal(grid: GridItemsView | null | undefined): number {
  if (!grid) {
    return 0;
  }
  let total = 0;
  for (const entry of grid.items) {
    if (
      entry.instance.defId === 'item_medkit' ||
      entry.instance.defId === 'item_medkit_large'
    ) {
      total += entry.instance.quantity;
    }
  }
  return total;
}

/** Um `defId` é mochila quando o item é `equipment` do slot `backpack`. */
function isBackpackDefId(defId: string): boolean {
  const def = getItemDef(defId);
  if (!def || def.category !== 'equipment' || !def.equipment) {
    return false;
  }
  return (
    def.equipment.slot === 'backpack' ||
    def.equipment.backpackGrid !== undefined
  );
}

/** A grade contém alguma mochila (por `defId`/`getItemDef`)? */
function gridHasBackpack(grid: GridItemsView | null | undefined): boolean {
  if (!grid) {
    return false;
  }
  return grid.items.some((entry) => isBackpackDefId(entry.instance.defId));
}

/**
 * O bit do grant não entrega nada? Espelha o "empty" do backend incluindo o
 * anti-softlock P5.10: um grant só com `equipPouch: true` NÃO é vazio.
 */
export function isBasicKitGrantEmpty(grant: BasicKitGrant): boolean {
  return (
    grant.equipPouch !== true &&
    !grant.equipPistol &&
    grant.ammo9mm <= 0 &&
    grant.ammo12g <= 0 &&
    grant.medkits <= 0
  );
}

/**
 * Grant real do kit para a visão do abrigo. Puro e sem estado: pode ser usado
 * tanto pelo botão quanto por previews/testes.
 *
 * Espelha a contagem global do backend: qualquer arma em
 * `loadout.weapons[0..1]`/mochila/cinto/stash/cofre do Pet já bloqueia o kit;
 * munição e medkits são somados em mochila/cinto/stash/cofre do Pet. Grades
 * ausentes (fixtures antigas) contam como vazias.
 *
 * P5.10: `hasAnyBackpack` é real — verdadeiro com mochila equipada
 * (`loadout.equipment.backpack`) ou item de mochila em qualquer grade. Sem
 * nenhuma mochila o grant inclui `equipPouch: true` (mesmo com arma/munição),
 * evitando softlock após a morte.
 */
export function computeBasicKitGrant(view: BasicKitView): BasicKitGrant {
  const grids: readonly (GridItemsView | null | undefined)[] = [
    view.backpack,
    view.belt?.grid ?? null,
    view.stash ?? null,
    view.safeGrid ?? null,
  ];

  const hasAnyWeapon =
    (view.loadout?.weapons ?? []).some((weapon) => isWeaponInstance(weapon)) ||
    grids.some((grid) => gridHasWeapon(grid));
  const hasAnyBackpack =
    (view.loadout?.equipment?.backpack ?? null) !== null ||
    grids.some((grid) => gridHasBackpack(grid));

  let totalAmmo = 0;
  let totalMedkits = 0;
  for (const grid of grids) {
    totalAmmo += gridAmmoTotal(grid);
    totalMedkits += gridMedkitTotal(grid);
  }

  return buildBasicKitGrant({
    hasAnyWeapon,
    totalAmmo,
    totalMedkits,
    hasAnyBackpack,
  });
}

/**
 * O botão EQUIPAMENTO BÁSICO deve ficar habilitado?
 *
 * `true` quando o grant real é não-vazio: sem arma/munição/medkit em TODAS as
 * grades (pistola + 45× 9mm + 1 medkit se não houver medkits) e/ou sem nenhuma
 * mochila (equipada ou em grade ⇒ inclui Pochete de mochila anti-softlock).
 * Com todas as posses presentes ⇒ grant vazio e botão desabilitado.
 * Inventário indisponível ⇒ `true` (fallback antigo: o backend valida e
 * responde com toast).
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
