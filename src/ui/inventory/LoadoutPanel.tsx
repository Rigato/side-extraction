import {
  ITEM_DEFS,
  type EquipSlot,
  type ItemInstance,
} from '../../shared/items';
import {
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
  loadout: { weapon: ItemInstance | null };
  defs?: ItemDefLookup;
  onUnequip?: () => void;
  onDetachMod?: (slot: EquipSlot) => void;
  className?: string;
}

/**
 * Arma equipada + os quatro sockets de mod. O painel só emite intenção via
 * callbacks; o overlay decide qual comando do Event Bus publicar.
 */
export function LoadoutPanel({
  loadout,
  defs: defsOverride,
  onUnequip,
  onDetachMod,
  className,
}: LoadoutPanelProps) {
  const defs = defsOverride ?? ITEM_DEFS;
  const weapon = loadout.weapon;
  const weaponDef = weapon ? resolveItemDef(defs, weapon.defId) : null;
  const weaponName = weaponDef?.name ?? weapon?.defId ?? 'SEM ARMA';
  const attachedCount = weapon
    ? EQUIP_SLOT_ORDER.filter((slot) => Boolean(weapon.mods?.[slot])).length
    : 0;

  return (
    <section className={`border border-line bg-panel-2/50 p-3 ${className ?? ''}`}>
      <div className="flex items-center justify-between border-b border-line pb-1.5">
        <p className="text-[10px] tracking-[0.22em] text-muted">LOADOUT // ARMA</p>
        <span className="text-[9px] tracking-[0.12em] text-muted">
          {attachedCount}/4 MODS
        </span>
      </div>

      <div className="mt-2.5">
        <p className="truncate text-[12px] tracking-[0.1em] text-ink">
          {weapon ? weaponName : '—'}
        </p>
        <p className="mt-1 text-[9px] tracking-[0.08em] text-muted">
          {weapon
            ? `${weaponDef ? 'ARMA' : 'DESCONHECIDA'} · ${formatWeightKg(
                instanceWeightKg(weapon, defs),
              )}`
            : 'EQUIPE UMA ARMA DA STASH OU DA MOCHILA'}
        </p>
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {EQUIP_SLOT_ORDER.map((slot) => {
          const mod = weapon?.mods?.[slot] ?? null;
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

      {weapon && onUnequip && (
        <button
          type="button"
          onClick={onUnequip}
          className="mt-2.5 w-full border border-amber/45 px-2 py-1.5 text-[9px] tracking-[0.2em] text-amber transition-colors hover:border-amber hover:bg-amber/10"
        >
          DESEQUIPAR ARMA
        </button>
      )}
    </section>
  );
}
