import {
  ITEM_DEFS,
  type ContainerId,
  type EquipSlot,
  type GridItem,
  type ItemDef,
  type ItemInstance,
} from '../../shared/items';
import type { WeaponSlotIndex } from '../../shared/state';
import {
  formatWeightKg,
  instanceWeightKg,
  itemFootprint,
  modSlotForDef,
  resolveItemDef,
  slotAcceptsMod,
  type ItemDefLookup,
} from './inventoryViewMath';
import {
  EQUIP_SLOT_LABEL,
  EQUIP_SLOT_ORDER,
  EQUIP_SLOT_SHORT,
} from './LoadoutPanel';
import { DiscardAction } from '../components/DiscardAction';

export interface ItemDetailsProps {
  item: GridItem | null;
  def?: ItemDef | null;
  container?: ContainerId | null;
  /**
   * Origem usada pelo `DiscardAction`. O padrão é o `container` exibido e,
   * sem ele, `'backpack'` (contrato do WP3). Passe explicitamente quando o
   * painel mostrar um item fora das grades (ex.: arma equipada no futuro).
   */
  from?: ContainerId;
  defs?: ItemDefLookup;
  equippedWeapon?: ItemInstance | null;
  equipped?: boolean;
  /** Slot em que a arma selecionada está equipada, quando houver. */
  equippedSlot?: WeaponSlotIndex | null;
  /** Slot que receberá EQUIPAR; segue o loadout ativo. */
  activeWeaponSlot?: WeaponSlotIndex;
  onMove?: (to: ContainerId) => void;
  onEquip?: (slot?: WeaponSlotIndex) => void;
  onUse?: () => void;
  onAttachMod?: (slot: EquipSlot) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  onUnequip?: () => void;
  className?: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION = `border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-ink/50 hover:text-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/80 ${FOCUS_RING}`;

const PRIMARY_ACTION = `border border-cyan/50 px-2 py-1.5 text-[9px] tracking-[0.16em] text-cyan transition-colors hover:bg-cyan/10 disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/80 ${FOCUS_RING}`;

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right text-ink">{value}</dd>
    </div>
  );
}

/**
 * Detalhes e ações do item selecionado. Todos os comandos chegam por callback;
 * este componente não conhece o Event Bus.
 */
export function ItemDetails({
  item,
  def,
  container,
  from,
  defs: defsOverride,
  equippedWeapon,
  equipped = false,
  equippedSlot = null,
  activeWeaponSlot = 0,
  onMove,
  onEquip,
  onUse,
  onAttachMod,
  onDetachMod,
  onUnequip,
  className,
}: ItemDetailsProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const category = def?.category ?? null;
  const name = def?.name ?? item?.instance.defId ?? '';
  const footprint = itemFootprint(def);
  const targetContainer: ContainerId | null =
    container === 'backpack' ? 'stash' : container === 'stash' ? 'backpack' : null;
  /** O descarte sempre precisa de uma origem concreta; ver prop `from`. */
  const discardFrom: ContainerId = from ?? container ?? 'backpack';
  const canMove = Boolean(item && targetContainer && onMove);
  const canEquip = Boolean(item && category === 'weapon' && onEquip && !equipped);
  const canUse = Boolean(
    item && (category === 'consumable' || category === 'explosive') && onUse,
  );
  const weight = item ? instanceWeightKg(item.instance, defs) : 0;
  const value = item ? (def?.value ?? 0) * item.instance.quantity : 0;
  const modSlot =
    item && category === 'mod'
      ? modSlotForDef(item.instance.defId)
      : null;
  const activeWeaponName = equippedWeapon
    ? (resolveItemDef(defs, equippedWeapon.defId)?.name ??
      equippedWeapon.defId)
    : null;

  return (
    <section className={`border border-line bg-panel-2/50 p-3 ${className ?? ''}`}>
      <div className="flex items-center justify-between border-b border-line pb-1.5">
        <p className="text-[10px] tracking-[0.22em] text-muted">ITEM // DETALHES</p>
        {def && (
          <span className="border border-line px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-muted">
            {def.category.toUpperCase()}
          </span>
        )}
      </div>

      {!item ? (
        <div className="mt-3 border border-dashed border-line px-3 py-5 text-center">
          <p className="text-[9px] tracking-[0.18em] text-muted">NENHUM ITEM SELECIONADO</p>
          <p className="mt-1.5 text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
            Clique em um item para inspecionar e agir.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-2.5">
            <p className="truncate text-[13px] tracking-[0.08em] text-ink">{name}</p>
            <p className="mt-1 truncate text-[9px] tracking-[0.08em] text-muted/85">
              {item.instance.instanceId}
            </p>
          </div>

          <dl className="mt-2.5 space-y-1 text-[9px] tracking-[0.06em]">
            <StatRow label="PESO" value={formatWeightKg(weight)} />
            <StatRow label="VALOR" value={`${value.toFixed(0)} CR`} />
            <StatRow label="GRADE" value={`${footprint.w}×${footprint.h}`} />
            <StatRow
              label="QUANTIDADE"
              value={
                def && def.stackMax > 1
                  ? `${item.instance.quantity} / ${def.stackMax}`
                  : `${item.instance.quantity}`
              }
            />
            {equippedSlot !== null && (
              <StatRow label="LOADOUT" value={`SLOT ${equippedSlot + 1}`} />
            )}
          </dl>

          {category === 'weapon' && (
            <div className="mt-2.5 border-t border-line pt-2">
              <p className="text-[8px] tracking-[0.16em] text-muted">MODS ACOPLADOS</p>
              <ul className="mt-1 space-y-0.5 text-[9px]">
                {EQUIP_SLOT_ORDER.map((slot) => {
                  const mod = item.instance.mods?.[slot] ?? null;
                  const modDef = mod ? resolveItemDef(defs, mod.defId) : null;

                  return (
                    <li key={slot} className="flex items-center justify-between gap-2">
                      <span className="text-muted">{EQUIP_SLOT_LABEL[slot]}</span>
                      <span
                        className={`flex min-w-0 items-center gap-1 ${
                          mod ? 'text-cyan' : 'text-muted/85'
                        }`}
                      >
                        <span className="truncate">
                          {mod ? (modDef?.name ?? mod.defId) : '—'}
                        </span>
                        {mod && onDetachMod && (
                          <button
                            type="button"
                            onClick={() => onDetachMod(slot)}
                            aria-label={`Remover ${EQUIP_SLOT_LABEL[slot]}`}
                            className={`shrink-0 px-0.5 text-[11px] leading-none text-muted transition-colors hover:text-rust ${FOCUS_RING}`}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="mt-2.5 space-y-1.5 border-t border-line pt-2">
            {canMove && targetContainer && (
              <button
                type="button"
                onClick={() => onMove?.(targetContainer)}
                className={`w-full ${PRIMARY_ACTION}`}
              >
                MOVER PARA {targetContainer === 'backpack' ? 'MOCHILA' : 'STASH'}
              </button>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              {canEquip && (
                <>
                  {[0, 1].map((slot) => (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => onEquip?.(slot === 0 ? 0 : 1)}
                      className={
                        slot === activeWeaponSlot
                          ? `border border-amber/55 px-2 py-1.5 text-[9px] tracking-[0.16em] text-amber transition-colors hover:bg-amber/10`
                          : ACTION
                      }
                      aria-label={`Equipar no slot ${slot + 1} do loadout`}
                      title={`Equipar no slot ${slot + 1}${
                        slot === activeWeaponSlot ? ' (ativo)' : ''
                      }`}
                    >
                      EQUIPAR S{slot + 1}
                    </button>
                  ))}
                </>
              )}
              {canUse && (
                <button type="button" onClick={onUse} className={ACTION}>
                  USAR
                </button>
              )}
              {equipped && onUnequip && (
                <button type="button" onClick={onUnequip} className={ACTION}>
                  DESEQUIPAR
                </button>
              )}
            </div>

            {category === 'mod' && (
              <div className="border-t border-line pt-2">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-[8px] tracking-[0.16em] text-muted">
                    ACOPLAR NA ARMA ATIVA
                  </p>
                  <span className="shrink-0 text-[8px] tracking-[0.1em] text-muted/85">
                    TIPO {modSlot ? EQUIP_SLOT_LABEL[modSlot] : '?'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[9px] tracking-[0.06em] text-ink">
                  {activeWeaponName ?? 'SEM ARMA ATIVA'}
                </p>
                <div className="mt-1 grid grid-cols-4 gap-1">
                  {EQUIP_SLOT_ORDER.map((slot) => {
                    const compatible = slotAcceptsMod(
                      slot,
                      item.instance.defId,
                    );
                    const enabled = Boolean(
                      equippedWeapon && onAttachMod && compatible,
                    );
                    const title = !equippedWeapon
                      ? 'Equipe uma arma antes de acoplar mods.'
                      : !compatible
                        ? `Incompatível: o mod é ${
                            modSlot ? EQUIP_SLOT_LABEL[modSlot] : 'desconhecido'
                          }.`
                        : `Acoplar em ${EQUIP_SLOT_LABEL[slot]}`;

                    return (
                      <button
                        key={slot}
                        type="button"
                        disabled={!enabled}
                        onClick={() => onAttachMod?.(slot)}
                        title={title}
                        aria-label={title}
                        className={`border px-1 py-1 text-[8px] tracking-[0.08em] transition-colors ${FOCUS_RING} ${
                          enabled
                            ? 'border-cyan/50 text-cyan hover:bg-cyan/10'
                            : 'cursor-not-allowed border-line bg-void/30 text-muted/80'
                        }`}
                      >
                        {EQUIP_SLOT_SHORT[slot]}
                      </button>
                    );
                  })}
                </div>
                {!equippedWeapon ? (
                  <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                    Sem arma equipada para receber o mod.
                  </p>
                ) : !modSlot ? (
                  <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                    Mod sem slot conhecido; não é possível acoplar.
                  </p>
                ) : (
                  <p className="mt-1 text-[8px] leading-relaxed text-muted/85">
                    Compatível com {EQUIP_SLOT_LABEL[modSlot]} · duplo clique na
                    grade também acopla.
                  </p>
                )}
              </div>
            )}

            <div className="border-t border-line pt-2">
              <p className="text-[8px] tracking-[0.16em] text-muted">
                DESCARTE // PERMANENTE
              </p>
              <DiscardAction
                className="mt-1"
                from={discardFrom}
                instanceId={item.instance.instanceId}
                itemLabel={name}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
