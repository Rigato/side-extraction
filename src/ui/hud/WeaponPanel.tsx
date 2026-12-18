import { ITEM_DEFS, type AmmoType, type EquipSlot } from '../../shared/items';
import type { WeaponHudState, WeaponSlotHud } from '../../shared/state';
import { ItemIcon } from '../components/ItemIcon';
import { SegmentedBar } from '../components/SegmentedBar';
import { useGameState } from '../hooks/useGameState';
import { useInventory } from '../hooks/useInventory';
import { activeLoadoutWeapon } from '../inventory/inventoryViewMath';
import { getWeaponDef } from '../../shared/weapons';

const SLOT_ORDER: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
  'stock',
];

const SLOT_SHORT: Record<EquipSlot, string> = {
  muzzle: 'MUZ',
  optic: 'OPT',
  underbarrel: 'GRP',
  magazine: 'MAG',
  stock: 'COR',
};

export interface WeaponPanelProps {
  /** Override para preview; sem ele lê `run.weapon` do snapshot retido. */
  weapon?: WeaponHudState | null;
  className?: string;
}

/** Nome de item (snapshot do HUD) → defId canônico, para a arte HD. */
function defIdForItemName(name: string | null | undefined): string | null {
  if (!name) {
    return null;
  }

  for (const def of Object.values(ITEM_DEFS)) {
    if (def.name === name) {
      return def.id;
    }
  }

  return null;
}

/**
 * Dock de arma do HUD in-raid (inferior direito).
 *
 * Silhueta HD da arma ativa, cinco pips de mods luminosos, munição grande
 * tabular com mini-barra segmentada e as duas abas `[1]`/`[2]`. Só apresenta
 * o snapshot de 10 Hz — tiro, recarga e troca continuam input da cena.
 */
export function WeaponPanel({ weapon, className }: WeaponPanelProps) {
  const state = useGameState();
  const inventory = useInventory();
  const resolved = weapon === undefined ? (state?.run.weapon ?? null) : weapon;
  const inventoryWeapon = activeLoadoutWeapon(
    inventory?.loadout ?? {
      weapons: [null, null],
      activeIndex: 0,
      weapon: null,
    },
  );
  const activeDefId =
    resolved === null
      ? null
      : (inventoryWeapon?.defId ?? defIdForItemName(resolved.name));

  return (
    <section
      className={`tac-hud tac-topline w-[18.5rem] shrink-0 border border-line/90 px-2.5 py-2 ${className ?? ''}`}
      aria-label="Arma equipada"
    >
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-0.5 bg-amber/60"
      />

      {resolved !== null &&
        (resolved.reloading || resolved.ammoInMagazine <= 0) && (
          <div className="flex justify-end">
            <span
              className={`border px-1.5 py-0.5 text-[8px] tracking-[0.14em] ${
                resolved.reloading
                  ? 'border-amber/70 text-amber animate-rust-pulse'
                  : 'border-rust/60 text-rust'
              }`}
            >
              {resolved.reloading ? 'RECARREGANDO' : 'SEM MUNIÇÃO'}
            </span>
          </div>
        )}

      {!resolved ? (
        <div className="mt-2 flex items-center gap-2 border border-dashed border-line/80 bg-void/35 px-2 py-3">
          <ItemIcon defId={null} className="h-7 w-7 opacity-60" />
          <div className="min-w-0">
            <p className="text-[10px] tracking-[0.16em] text-muted">
              SEM ARMA EQUIPADA
            </p>
            <p className="mt-0.5 text-[9px] leading-tight tracking-[0.06em] text-muted/80">
              Equipe uma arma pelo inventário (TAB).
            </p>
          </div>
        </div>
      ) : (
        <WeaponBody weapon={resolved} activeDefId={activeDefId} />
      )}
    </section>
  );
}

function WeaponBody({
  weapon,
  activeDefId,
}: {
  weapon: WeaponHudState;
  activeDefId: string | null;
}) {
  const safeMagazine = Math.max(1, weapon.magazineSize);
  const lowAmmo =
    weapon.ammoInMagazine <= Math.max(1, Math.ceil(safeMagazine * 0.25));
  const fallbackDef = activeDefId ? getWeaponDef(activeDefId) : undefined;
  const caliber: AmmoType | null =
    weapon.ammoType ?? fallbackDef?.ammoType ?? null;
  const durabilityMax = weapon.maxDurability ?? 0;
  const hasDurability =
    durabilityMax > 0 && typeof weapon.durability === 'number';
  const durabilityCurrent = hasDurability
    ? Math.min(durabilityMax, Math.max(0, weapon.durability ?? durabilityMax))
    : 0;
  const durabilityBroken = hasDurability && durabilityCurrent <= 0;
  const durabilityRatio = hasDurability ? durabilityCurrent / durabilityMax : 0;
  // Destaque visual só abaixo de 50% (ou travada). A penalidade de dispersão
  // do motor continua em <25%, então o aviso textual permanece nesse limiar.
  const durabilityWorn = hasDurability && durabilityRatio < 0.5;
  const durabilityLow = hasDurability && durabilityRatio < 0.25;
  const durabilityPercent = hasDurability
    ? Math.round(durabilityRatio * 100)
    : 0;
  const durabilityTone = durabilityBroken
    ? 'rust'
    : durabilityWorn
      ? 'amber'
      : 'olive';

  return (
    <>
      <div className="mt-1.5 flex items-center gap-2">
        <div className="tac-grid relative flex h-14 w-[5.6rem] shrink-0 items-center justify-center border border-line/80">
          <ItemIcon defId={activeDefId} className="h-11 w-20" />
          <span
            aria-hidden
            className="absolute bottom-0 left-0 h-0.5 w-full bg-line-hi/50"
          />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-1">
            <p
              className="truncate text-[11px] font-semibold leading-tight tracking-[0.06em] text-ink"
              title={weapon.name}
            >
              {weapon.name}
            </p>
            {caliber && (
              <span
                className="shrink-0 border border-line/70 px-1 text-[7px] tracking-[0.08em] text-muted"
                title={`Calibre ${caliber}`}
              >
                {caliber}
              </span>
            )}
          </div>

          <div
            className="mt-1 grid grid-cols-5 gap-1"
            aria-label="Mods acoplados"
          >
            {SLOT_ORDER.map((slot) => {
              const modName = weapon.attachedMods[slot];
              return (
                <span
                  key={slot}
                  title={modName ?? `${SLOT_SHORT[slot]} vazio`}
                  className={`h-1.5 border ${
                    modName
                      ? 'border-cyan/70 bg-cyan/50'
                      : 'border-line/60 bg-void/40'
                  }`}
                >
                  <span className="sr-only">{SLOT_SHORT[slot]}</span>
                </span>
              );
            })}
          </div>
        </div>

        <div className="shrink-0 text-right">
          <p
            className={`tac-digits text-[28px] font-bold leading-none ${
              lowAmmo ? 'text-amber' : 'text-ink'
            }`}
          >
            {weapon.ammoInMagazine}
          </p>
          <p className="mt-0.5 text-[9px] leading-none tracking-[0.08em] text-muted">
            / {weapon.magazineSize}
          </p>
          <p
            className="mt-1 text-[9px] leading-none tracking-[0.08em] text-cyan"
            title={`Reserva real: mochila + cinto (${weapon.reserveAmmo})`}
          >
            RES {weapon.reserveAmmo}
          </p>
        </div>
      </div>

      <SegmentedBar
        className="mt-1.5"
        bare
        size="sm"
        segments={14}
        tone={weapon.reloading || lowAmmo ? 'amber' : 'cyan'}
        value={weapon.ammoInMagazine}
        max={safeMagazine}
        ariaLabel="Munição no carregador"
        pulse={weapon.reloading}
      />

      {hasDurability && (
        <div className="mt-1.5">
          <div className="flex items-baseline justify-between gap-2 text-[8px] tracking-[0.12em]">
            <span className="text-muted/70">DURABILIDADE</span>
            <span
              className={`tabular-nums ${
                durabilityBroken
                  ? 'text-rust'
                  : durabilityWorn
                    ? 'text-amber'
                    : 'text-muted/70'
              }`}
            >
              {durabilityBroken
                ? 'TRAVADA'
                : `${durabilityCurrent}/${durabilityMax} · ${durabilityPercent}%`}
            </span>
          </div>
          <SegmentedBar
            className={`mt-0.5 ${durabilityWorn || durabilityBroken ? '' : 'opacity-60'}`}
            bare
            size="sm"
            segments={10}
            tone={durabilityTone}
            value={durabilityCurrent}
            max={durabilityMax}
            ariaLabel="Durabilidade da arma"
            pulse={durabilityBroken || durabilityWorn}
          />
          {(durabilityBroken || durabilityLow) && (
            <p
              className={`mt-0.5 text-[8px] leading-tight tracking-[0.08em] ${
                durabilityBroken ? 'text-rust' : 'text-amber'
              }`}
            >
              {durabilityBroken
                ? 'ARMA TRAVADA — REPARE NO ABRIGO'
                : 'DESGASTE CRÍTICO · DISPERSÃO ×1,5'}
            </p>
          )}
        </div>
      )}

      <div className="mt-1.5 flex items-center gap-1">
        {weapon.slots.map((slot, index) => (
          <WeaponTab
            key={index}
            slot={slot}
            index={index}
            active={weapon.activeIndex === index}
          />
        ))}
      </div>
    </>
  );
}

function WeaponTab({
  slot,
  index,
  active,
}: {
  slot: WeaponSlotHud;
  index: number;
  active: boolean;
}) {
  const empty = slot.name === null;
  const shortName = empty
    ? 'VAZIA'
    : (slot.name ?? '').replace(/\s*(?:9mm|12g|5\.56|7\.62|40mm)$/i, '');

  return (
    <span
      aria-label={`Slot ${index + 1}: ${slot.name ?? 'vazio'}${active ? ', ativo' : ''}`}
      aria-current={active ? 'true' : undefined}
      className={`flex min-w-0 flex-1 items-baseline gap-1 border px-1.5 py-0.5 ${
        active
          ? 'border-amber/60 bg-amber/[0.08]'
          : 'border-line/70 bg-void/30'
      }`}
    >
      <span
        className={`shrink-0 text-[8px] tracking-[0.08em] ${
          active ? 'text-amber' : 'text-muted/70'
        }`}
      >
        [{index + 1}]
      </span>
      <span
        className={`truncate text-[9px] tracking-[0.06em] ${
          active ? 'text-ink' : empty ? 'text-muted/55' : 'text-muted'
        }`}
        title={slot.name ?? undefined}
      >
        {shortName}
      </span>
      {!empty && (
        <span className="ml-auto shrink-0 text-[8px] tabular-nums text-muted/80">
          {slot.ammoInMagazine}
        </span>
      )}
    </span>
  );
}
