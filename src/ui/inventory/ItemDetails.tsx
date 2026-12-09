import {
  ITEM_DEFS,
  type ContainerId,
  type EquipmentSlotId,
  type EquipSlot,
  type GridItem,
  type ItemDef,
  type ItemInstance,
} from '../../shared/items';
import type { WeaponSlotIndex } from '../../shared/state';
import {
  EQUIP_SLOT_LABEL,
  EQUIP_SLOT_ORDER,
  EQUIP_SLOT_SHORT,
  WEARABLE_SLOT_LABEL,
  containerLabel,
  equipmentSlotForDef,
  formatWeightKg,
  instanceWeightKg,
  itemFootprint,
  modSlotForDef,
  modsVisibleForDef,
  resolveItemDef,
  slotAcceptsMod,
  type ItemDefLookup,
} from './inventoryViewMath';
import { DiscardAction } from '../components/DiscardAction';

export interface ItemDetailsProps {
  /** Item selecionado. `null` mostra o placeholder (nunca redimensiona). */
  item: GridItem | null;
  def?: ItemDef | null;
  /** Container de origem (grade). `null` para item equipado. */
  container?: ContainerId | null;
  /** Origem usada pelo `DiscardAction`; padrão é `container`. */
  from?: ContainerId;
  defs?: ItemDefLookup;
  /** Arma ativa do loadout (recebe mods). */
  equippedWeapon?: ItemInstance | null;
  /** A arma selecionada está equipada? */
  equipped?: boolean;
  /** Slot (0/1) da arma equipada selecionada. */
  equippedSlot?: WeaponSlotIndex | null;
  /** Slot do loadout que receberá EQUIPAR. */
  activeWeaponSlot?: WeaponSlotIndex;
  /** Slot vestível da armadura/cinto/mochila selecionada e equipada. */
  equippedEquipmentSlot?: EquipmentSlotId | null;
  /** Destinos de MOVER contextuais, na ordem dos botões. */
  moveTargets?: readonly ContainerId[];
  onMove?: (to: ContainerId) => void;
  onEquip?: (slot?: WeaponSlotIndex) => void;
  onEquipEquipment?: (slot: EquipmentSlotId) => void;
  onUse?: () => void;
  onAttachMod?: (slot: EquipSlot) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  /** Desequipa a arma selecionada. */
  onUnequip?: () => void;
  /** Desequipa armadura/cinto/mochila (v0.3.2). */
  onUnequipEquipment?: (slot: EquipmentSlotId) => void;
  /** `false` esconde o descarte (item equipado não está em grade). */
  discardable?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
  className?: string;
}

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

const ACTION = `border border-line px-2 py-1.5 text-[9px] tracking-[0.16em] text-muted transition-colors hover:border-ink/50 hover:text-ink disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/80 ${FOCUS_RING}`;

const PRIMARY_ACTION = `border border-cyan/50 px-2 py-1.5 text-[9px] tracking-[0.16em] text-cyan transition-colors hover:bg-cyan/10 disabled:cursor-not-allowed disabled:border-line disabled:bg-void/30 disabled:text-muted/80 ${FOCUS_RING}`;

const AMBER_ACTION = `border border-amber/55 px-2 py-1.5 text-[9px] tracking-[0.16em] text-amber transition-colors hover:bg-amber/10 ${FOCUS_RING}`;

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="truncate text-right text-ink">{value}</dd>
    </div>
  );
}

/**
 * Coluna ITEM // DETALHES do inventário v0.3.2 (E2).
 *
 * Painel de tamanho fixo: o conteúdo rola por dentro e o estado vazio tem
 * placeholder próprio, então selecionar um item NUNCA redimensiona o overlay.
 * A seção de mods existe apenas para armas (equipadas ou na grade); mods
 * avulsos mostram a ação de acoplar na arma ativa. Todos os comandos chegam
 * por callback — o componente não conhece o Event Bus.
 */
export function ItemDetails({
  item,
  def,
  container = null,
  from,
  defs: defsOverride,
  equippedWeapon,
  equipped = false,
  equippedSlot = null,
  activeWeaponSlot = 0,
  equippedEquipmentSlot = null,
  moveTargets = [],
  onMove,
  onEquip,
  onEquipEquipment,
  onUse,
  onAttachMod,
  onDetachMod,
  onUnequip,
  onUnequipEquipment,
  discardable = container !== null,
  emptyTitle = 'SELECIONE UM ITEM',
  emptyHint = 'Clique em um item da mochila, do cinto ou da stash para inspecionar e agir.',
  className,
}: ItemDetailsProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const category = def?.category ?? null;
  const name = def?.name ?? item?.instance.defId ?? '';
  const footprint = itemFootprint(def);
  const discardFrom: ContainerId = from ?? container ?? 'backpack';
  const isWeapon = modsVisibleForDef(def);
  const wearableSlot = equipmentSlotForDef(def);
  const isEquippedWearable =
    wearableSlot !== null && equippedEquipmentSlot === wearableSlot;
  const canEquip = Boolean(item && category === 'weapon' && onEquip && !equipped);
  const canEquipWearable = Boolean(
    item && wearableSlot && onEquipEquipment && !isEquippedWearable,
  );
  const canUse = Boolean(
    item && (category === 'consumable' || category === 'explosive') && onUse,
  );
  const weight = item ? instanceWeightKg(item.instance, defs) : 0;
  const value = item ? (def?.value ?? 0) * item.instance.quantity : 0;
  const modSlot =
    item && category === 'mod' ? modSlotForDef(item.instance.defId) : null;
  const activeWeaponName = equippedWeapon
    ? (resolveItemDef(defs, equippedWeapon.defId)?.name ?? equippedWeapon.defId)
    : null;
  const hasActions =
    (moveTargets.length > 0 && onMove) ||
    canEquip ||
    canEquipWearable ||
    canUse ||
    (equipped && onUnequip) ||
    (isEquippedWearable && onUnequipEquipment) ||
    (category === 'mod' && onAttachMod);

  return (
    <section
      className={`flex h-full min-h-0 flex-col border border-line bg-panel-2/50 p-3 ${
        className ?? ''
      }`}
      aria-label="Item e detalhes"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line pb-1.5">
        <p className="text-[10px] tracking-[0.22em] text-muted">ITEM // DETALHES</p>
        {def && (
          <span className="border border-line px-1.5 py-0.5 text-[8px] tracking-[0.14em] text-muted">
            {def.category.toUpperCase()}
          </span>
        )}
      </div>

      {!item ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col items-center justify-center border border-dashed border-line px-3 py-5 text-center">
          <p className="text-[9px] tracking-[0.18em] text-muted">{emptyTitle}</p>
          <p className="mt-1.5 max-w-[15rem] text-[9px] leading-relaxed tracking-[0.08em] text-muted/85">
            {emptyHint}
          </p>
        </div>
      ) : (
        <div className="mt-2.5 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          <div>
            <p className="truncate text-[13px] tracking-[0.08em] text-ink">{name}</p>
            <p className="mt-0.5 truncate text-[9px] tracking-[0.08em] text-muted/85">
              {item.instance.instanceId}
            </p>
            {container && (
              <p className="mt-0.5 text-[8px] tracking-[0.14em] text-muted/70">
                ORIGEM {containerLabel(container)}
              </p>
            )}
            {equippedSlot !== null && (
              <p className="mt-0.5 text-[8px] tracking-[0.14em] text-amber/85">
                EQUIPADA · SLOT {equippedSlot + 1}
              </p>
            )}
            {isEquippedWearable && wearableSlot && (
              <p className="mt-0.5 text-[8px] tracking-[0.14em] text-amber/85">
                EQUIPADO · {WEARABLE_SLOT_LABEL[wearableSlot]}
              </p>
            )}
          </div>

          <dl className="space-y-1 text-[9px] tracking-[0.06em]">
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
            {wearableSlot && (
              <StatRow label="SLOT" value={WEARABLE_SLOT_LABEL[wearableSlot]} />
            )}
            {def?.equipment?.damageReduction !== undefined && (
              <StatRow
                label="REDUÇÃO"
                value={`${(def.equipment.damageReduction * 100).toFixed(0)}%`}
              />
            )}
            {def?.equipment?.beltSlots !== undefined && (
              <StatRow
                label="CAPACIDADE"
                value={`${def.equipment.beltSlots} × 1×1`}
              />
            )}
            {def?.equipment?.backpackGrid && (
              <StatRow
                label="CAPACIDADE"
                value={`${def.equipment.backpackGrid.w}×${def.equipment.backpackGrid.h}`}
              />
            )}
          </dl>

          {isWeapon && (
            <div className="border-t border-line pt-2">
              <p className="text-[8px] tracking-[0.16em] text-muted">
                MODS ACOPLADOS
              </p>
              <ul className="mt-1 space-y-0.5 text-[9px]">
                {EQUIP_SLOT_ORDER.map((slot) => {
                  const mod = item.instance.mods?.[slot] ?? null;
                  const modDef = mod ? resolveItemDef(defs, mod.defId) : null;

                  return (
                    <li key={slot} className="flex items-center justify-between gap-2">
                      <span className="shrink-0 text-muted">
                        {EQUIP_SLOT_LABEL[slot]}
                      </span>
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
              {!onDetachMod && (
                <p className="mt-1 text-[8px] leading-relaxed text-muted/70">
                  SOLTAR MODS EXIGE A ARMA ATIVA
                </p>
              )}
            </div>
          )}

          {hasActions && (
            <div className="space-y-1.5 border-t border-line pt-2">
              {onMove &&
                moveTargets.map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => onMove(target)}
                    className={`w-full ${PRIMARY_ACTION}`}
                  >
                    MOVER PARA {containerLabel(target)}
                  </button>
                ))}

              <div className="grid grid-cols-2 gap-1.5">
                {canEquip && (
                  <>
                    {[0, 1].map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => onEquip?.(slot === 0 ? 0 : 1)}
                        className={
                          slot === activeWeaponSlot ? AMBER_ACTION : ACTION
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

                {canEquipWearable && wearableSlot && (
                  <button
                    type="button"
                    onClick={() => onEquipEquipment?.(wearableSlot)}
                    className={`col-span-2 ${AMBER_ACTION}`}
                    aria-label={`Equipar ${WEARABLE_SLOT_LABEL[wearableSlot]}`}
                  >
                    EQUIPAR {WEARABLE_SLOT_LABEL[wearableSlot]}
                  </button>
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

                {isEquippedWearable && onUnequipEquipment && wearableSlot && (
                  <button
                    type="button"
                    onClick={() => onUnequipEquipment(wearableSlot)}
                    className={`col-span-2 ${ACTION}`}
                  >
                    DESEQUIPAR {WEARABLE_SLOT_LABEL[wearableSlot]}
                  </button>
                )}
              </div>

              {category === 'mod' && onAttachMod && (
                <div className="border-t border-line pt-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[8px] tracking-[0.16em] text-muted">
                      ACOPLAR MOD NA ARMA ATIVA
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
                        equippedWeapon !== null && onAttachMod !== undefined && compatible,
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
                          onClick={() => onAttachMod(slot)}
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
            </div>
          )}

          {discardable && (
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
          )}
        </div>
      )}
    </section>
  );
}
