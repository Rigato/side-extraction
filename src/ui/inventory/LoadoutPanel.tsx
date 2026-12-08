import {
  ITEM_DEFS,
  type EquipSlot,
  type ItemInstance,
} from '../../shared/items';
import type { LoadoutState, WeaponSlotIndex } from '../../shared/state';
import {
  activeLoadoutWeapon,
  attachedModCount,
  formatWeightKg,
  instanceWeightKg,
  modSlotForDef,
  resolveItemDef,
  type ItemDefLookup,
} from './inventoryViewMath';

export const EQUIP_SLOT_ORDER: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
];

export const EQUIP_SLOT_LABEL: Record<EquipSlot, string> = {
  muzzle: 'MUZZLE',
  optic: 'OPTIC',
  underbarrel: 'UNDERBARREL',
  magazine: 'MAGAZINE',
};

export const EQUIP_SLOT_SHORT: Record<EquipSlot, string> = {
  muzzle: 'MUZ',
  optic: 'OPT',
  underbarrel: 'UND',
  magazine: 'MAG',
};

export interface LoadoutPanelProps {
  loadout: LoadoutState;
  defs?: ItemDefLookup;
  /**
   * Mod selecionado na grade. Quando presente, só o socket declarado em
   * `MOD_DEFS` fica habilitado e os demais mostram o motivo.
   */
  selectedMod?: ItemInstance | null;
  /** Clique em um card: ativa o slot (0/1) via `cmd:switchWeapon`. */
  onActivateSlot?: (index: WeaponSlotIndex) => void;
  onUnequip?: (index: WeaponSlotIndex) => void;
  /** Acopla o mod selecionado ao socket compatível (`cmd:attachMod`). */
  onAttachMod?: (slot: EquipSlot) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  className?: string;
}

const SLOT_INDEXES: readonly WeaponSlotIndex[] = [0, 1];

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus';

/**
 * Dois cards de arma + os quatro sockets de mod da arma ativa. O painel só
 * emite intenção via callbacks; o overlay decide qual comando publicar.
 */
export function LoadoutPanel({
  loadout,
  defs: defsOverride,
  selectedMod = null,
  onActivateSlot,
  onUnequip,
  onAttachMod,
  onDetachMod,
  className,
}: LoadoutPanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const activeWeapon = activeLoadoutWeapon(loadout);
  const activeDef = activeWeapon
    ? resolveItemDef(defs, activeWeapon.defId)
    : null;
  const activeMods = attachedModCount(activeWeapon);
  const hasSelectedMod = selectedMod !== null;
  const selectedModName = selectedMod
    ? (resolveItemDef(defs, selectedMod.defId)?.name ?? selectedMod.defId)
    : null;
  const selectedModSlot = selectedMod
    ? modSlotForDef(selectedMod.defId)
    : null;

  return (
    <section className={`border border-line bg-panel-2/50 p-3 ${className ?? ''}`}>
      <div className="flex items-center justify-between border-b border-line pb-1.5">
        <p className="text-[10px] tracking-[0.22em] text-muted">
          LOADOUT // DUAS ARMAS
        </p>
        <span className="text-[9px] tracking-[0.12em] text-muted">
          SLOT {loadout.activeIndex + 1} ATIVO
        </span>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {SLOT_INDEXES.map((index) => (
          <WeaponSlotCard
            key={index}
            index={index}
            weapon={loadout.weapons[index]}
            active={loadout.activeIndex === index}
            defs={defs}
            onActivate={onActivateSlot}
          />
        ))}
      </div>

      <div className="mt-2.5 border-t border-line pt-2">
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[9px] tracking-[0.12em] text-ink">
            {activeWeapon
              ? `MODS // ${activeDef?.name ?? activeWeapon.defId}`
              : 'MODS // SEM ARMA ATIVA'}
          </p>
          <span className="shrink-0 text-[9px] tracking-[0.12em] text-muted">
            {activeMods}/4
          </span>
        </div>

        <p className="mt-1 text-[8px] leading-relaxed tracking-[0.08em] text-muted/85">
          MODS FICAM NA ARMA ATIVA
          {selectedModName ? ` · ${selectedModName} SELECIONADO` : ''}
        </p>
        <p
          className={`mt-0.5 text-[8px] leading-relaxed tracking-[0.08em] ${
            hasSelectedMod && activeWeapon ? 'text-cyan' : 'text-muted/85'
          }`}
        >
          {!activeWeapon
            ? 'EQUIPE UMA ARMA PARA RECEBER MODS'
            : hasSelectedMod
              ? selectedModSlot
                ? `SLOT COMPATÍVEL: ${EQUIP_SLOT_LABEL[selectedModSlot]}`
                : 'MOD SEM SLOT CONHECIDO'
              : 'SELECIONE UM MOD E CLIQUE NO SLOT COMPATÍVEL'}
        </p>

        <div className="mt-1.5 grid grid-cols-2 gap-1">
          {EQUIP_SLOT_ORDER.map((slot) => {
            const mod = activeWeapon?.mods?.[slot] ?? null;
            const modName = mod
              ? (resolveItemDef(defs, mod.defId)?.name ?? mod.defId)
              : null;

            return (
              <ModSocket
                key={slot}
                slot={slot}
                mod={mod}
                modName={modName}
                hasWeapon={activeWeapon !== null}
                hasSelectedMod={hasSelectedMod}
                selectedModSlot={selectedModSlot}
                canAttach={Boolean(
                  activeWeapon &&
                    hasSelectedMod &&
                    selectedModSlot === slot &&
                    onAttachMod,
                )}
                onAttach={onAttachMod}
                onDetach={onDetachMod}
              />
            );
          })}
        </div>
      </div>

      {activeWeapon ? (
        <button
          type="button"
          onClick={() => onUnequip?.(loadout.activeIndex)}
          className={`mt-2.5 w-full border border-amber/45 px-2 py-1.5 text-[9px] tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/10 ${FOCUS_RING}`}
        >
          DESEQUIPAR SLOT {loadout.activeIndex + 1}
        </button>
      ) : (
        <p className="mt-2 border border-dashed border-line px-2 py-2 text-center text-[9px] leading-relaxed tracking-[0.1em] text-muted/85">
          ATIVE UM SLOT VAZIO E EQUIPE UMA ARMA PELO INVENTÁRIO
        </p>
      )}
    </section>
  );
}

function ModSocket({
  slot,
  mod,
  modName,
  hasWeapon,
  hasSelectedMod,
  selectedModSlot,
  canAttach,
  onAttach,
  onDetach,
}: {
  slot: EquipSlot;
  mod: ItemInstance | null;
  modName: string | null;
  hasWeapon: boolean;
  hasSelectedMod: boolean;
  selectedModSlot: EquipSlot | null;
  canAttach: boolean;
  onAttach?: (slot: EquipSlot) => void;
  onDetach?: (slot: EquipSlot) => void;
}) {
  const highlighted = hasWeapon && hasSelectedMod && selectedModSlot === slot;
  const reason = !hasWeapon
    ? 'SEM ARMA ATIVA'
    : !hasSelectedMod
      ? 'SELECIONE UM MOD NA GRADE'
      : !selectedModSlot
        ? 'MOD SEM SLOT CONHECIDO'
        : selectedModSlot !== slot
          ? `INCOMPATÍVEL · MOD É ${EQUIP_SLOT_LABEL[selectedModSlot]}`
          : modName
            ? 'CLIQUE PARA SUBSTITUIR'
            : 'CLIQUE PARA ACOPLAR';

  return (
    <div
      className={`relative min-w-0 border ${
        highlighted
          ? 'border-cyan/70 bg-cyan/10 ring-1 ring-cyan/40'
          : 'border-line bg-void/40'
      }`}
    >
      <button
        type="button"
        onClick={() => onAttach?.(slot)}
        disabled={!canAttach}
        aria-label={`Socket ${EQUIP_SLOT_LABEL[slot]} (tipo aceito: ${
          EQUIP_SLOT_LABEL[slot]
        }): ${modName ?? 'vazio'}. ${reason}`}
        title={reason}
        className={`block w-full p-1.5 text-left transition-colors ${FOCUS_RING} ${
          canAttach
            ? 'cursor-pointer hover:bg-cyan/10'
            : 'cursor-not-allowed'
        }`}
      >
        <span className="flex items-center justify-between gap-1">
          <span
            className={`text-[8px] tracking-[0.16em] ${
              highlighted ? 'text-cyan' : 'text-muted'
            }`}
          >
            {EQUIP_SLOT_LABEL[slot]}
          </span>
          <span
            className={`border px-1 text-[8px] leading-tight tracking-[0.1em] ${
              highlighted
                ? 'border-cyan/50 text-cyan'
                : 'border-line text-muted/85'
            }`}
          >
            TIPO
          </span>
        </span>

        <span
          className={`mt-1 block truncate text-[9px] tracking-[0.04em] ${
            modName ? 'text-ink' : 'text-muted/85'
          }`}
          title={modName ?? undefined}
        >
          {modName ?? '— VAZIO —'}
        </span>
        <span
          className={`mt-0.5 block truncate text-[8px] tracking-[0.06em] ${
            highlighted ? 'text-cyan' : 'text-muted/85'
          }`}
          title={reason}
        >
          {reason}
        </span>
      </button>

      {mod && onDetach && (
        <div className="flex justify-end border-t border-line/70 px-1.5 py-0.5">
          <button
            type="button"
            onClick={() => onDetach(slot)}
            aria-label={`Remover ${EQUIP_SLOT_LABEL[slot]}`}
            className={`text-[8px] tracking-[0.12em] text-muted transition-colors hover:text-rust ${FOCUS_RING}`}
          >
            REMOVER
          </button>
        </div>
      )}
    </div>
  );
}

function WeaponSlotCard({
  index,
  weapon,
  active,
  defs,
  onActivate,
}: {
  index: WeaponSlotIndex;
  weapon: ItemInstance | null;
  active: boolean;
  defs: ItemDefLookup;
  onActivate?: (index: WeaponSlotIndex) => void;
}) {
  const def = weapon ? resolveItemDef(defs, weapon.defId) : null;
  const name = def?.name ?? weapon?.defId ?? 'SLOT VAZIO';
  const mods = attachedModCount(weapon);
  const weight = weapon ? instanceWeightKg(weapon, defs) : 0;

  return (
    <button
      type="button"
      onClick={() => onActivate?.(index)}
      aria-pressed={active}
      aria-label={`${
        active ? 'Slot ativo' : 'Ativar slot'
      } ${index + 1}: ${weapon ? name : 'vazio'}`}
      title={
        weapon
          ? `${name} · ${formatWeightKg(weight)} · ${mods} mods`
          : 'Slot vazio — clique para ativar'
      }
      className={`min-w-0 border p-1.5 text-left transition-colors ${FOCUS_RING} ${
        active
          ? 'border-amber/70 bg-amber/[0.07] ring-1 ring-amber/40'
          : 'border-line bg-void/40 hover:border-ink/50 hover:bg-void/60'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`text-[9px] tracking-[0.16em] ${
            active ? 'text-amber' : 'text-muted'
          }`}
        >
          SLOT {index + 1}
        </span>
        <span
          className={`border px-1 text-[8px] leading-tight tracking-[0.14em] ${
            active
              ? 'border-amber/60 text-amber'
              : 'border-line text-muted/85'
          }`}
        >
          {active ? 'ATIVO' : weapon ? 'TROCAR' : 'VAZIO'}
        </span>
      </div>

      <p
        className={`mt-1 truncate text-[10px] leading-tight tracking-[0.04em] ${
          weapon ? 'text-ink' : 'text-muted/85'
        }`}
        title={name}
      >
        {name}
      </p>

      <p className="mt-1 truncate text-[9px] tracking-[0.08em] text-muted/85">
        {weapon ? `${formatWeightKg(weight)} · ${mods} MODS` : '—'}
      </p>
    </button>
  );
}
