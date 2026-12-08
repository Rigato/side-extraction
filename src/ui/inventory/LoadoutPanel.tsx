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
  /** Clique em um card: ativa o slot (0/1) via `cmd:switchWeapon`. */
  onActivateSlot?: (index: WeaponSlotIndex) => void;
  onUnequip?: (index: WeaponSlotIndex) => void;
  onDetachMod?: (slot: EquipSlot) => void;
  className?: string;
}

const SLOT_INDEXES: readonly WeaponSlotIndex[] = [0, 1];

/**
 * Dois cards de arma + os quatro sockets de mod da arma ativa. O painel só
 * emite intenção via callbacks; o overlay decide qual comando publicar.
 */
export function LoadoutPanel({
  loadout,
  defs: defsOverride,
  onActivateSlot,
  onUnequip,
  onDetachMod,
  className,
}: LoadoutPanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const activeWeapon = activeLoadoutWeapon(loadout);
  const activeDef = activeWeapon
    ? resolveItemDef(defs, activeWeapon.defId)
    : null;
  const activeMods = attachedModCount(activeWeapon);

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
              ? (activeDef?.name ?? activeWeapon.defId)
              : 'NENHUMA ARMA ATIVA'}
          </p>
          <span className="shrink-0 text-[8px] tracking-[0.12em] text-muted">
            {activeMods}/4 MODS
          </span>
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-1">
          {EQUIP_SLOT_ORDER.map((slot) => {
            const mod = activeWeapon?.mods?.[slot] ?? null;
            const modDef = mod ? resolveItemDef(defs, mod.defId) : null;

            return (
              <div
                key={slot}
                className={`min-w-0 border p-1.5 ${
                  mod ? 'border-cyan/40 bg-cyan/5' : 'border-line bg-void/30'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[8px] tracking-[0.16em] text-muted">
                    {EQUIP_SLOT_LABEL[slot]}
                  </span>
                  {mod && onDetachMod && (
                    <button
                      type="button"
                      onClick={() => onDetachMod(slot)}
                      aria-label={`Remover ${EQUIP_SLOT_LABEL[slot]}`}
                      className="px-0.5 text-[10px] leading-none text-muted transition-colors hover:text-rust"
                    >
                      ×
                    </button>
                  )}
                </div>
                <p
                  className={`mt-1 truncate text-[9px] tracking-[0.04em] ${
                    mod ? 'text-cyan' : 'text-muted/60'
                  }`}
                  title={mod ? (modDef?.name ?? mod.defId) : undefined}
                >
                  {mod ? (modDef?.name ?? mod.defId) : '—'}
                </p>
              </div>
            );
          })}
        </div>

        {activeWeapon ? (
          <button
            type="button"
            onClick={() => onUnequip?.(loadout.activeIndex)}
            className="mt-2.5 w-full border border-amber/45 px-2 py-1.5 text-[9px] tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
          >
            DESEQUIPAR SLOT {loadout.activeIndex + 1}
          </button>
        ) : (
          <p className="mt-2 border border-dashed border-line/80 px-2 py-2 text-center text-[8px] leading-relaxed tracking-[0.1em] text-muted/70">
            ATIVE UM SLOT VAZIO E EQUIPE UMA ARMA PELO INVENTÁRIO
          </p>
        )}
      </div>
    </section>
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
      className={`min-w-0 border p-1.5 text-left transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-cyan ${
        active
          ? 'border-amber/70 bg-amber/[0.07] ring-1 ring-amber/40'
          : 'border-line bg-void/30 hover:border-ink/40 hover:bg-void/50'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span
          className={`text-[8px] tracking-[0.16em] ${
            active ? 'text-amber' : 'text-muted'
          }`}
        >
          SLOT {index + 1}
        </span>
        <span
          className={`border px-1 text-[7px] leading-tight tracking-[0.14em] ${
            active
              ? 'border-amber/60 text-amber'
              : 'border-line/80 text-muted/60'
          }`}
        >
          {active ? 'ATIVO' : weapon ? 'TROCAR' : 'VAZIO'}
        </span>
      </div>

      <p
        className={`mt-1 truncate text-[10px] leading-tight tracking-[0.04em] ${
          weapon ? 'text-ink' : 'text-muted/60'
        }`}
        title={name}
      >
        {name}
      </p>

      <p className="mt-1 truncate text-[8px] tracking-[0.08em] text-muted/80">
        {weapon ? `${formatWeightKg(weight)} · ${mods} MODS` : '—'}
      </p>
    </button>
  );
}
