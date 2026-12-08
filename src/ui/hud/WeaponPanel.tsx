import type { EquipSlot } from '../../shared/items';
import type { WeaponHudState } from '../../shared/state';
import { useGameState } from '../hooks/useGameState';

const SLOT_ORDER: readonly EquipSlot[] = [
  'muzzle',
  'optic',
  'underbarrel',
  'magazine',
];

const SLOT_LABEL: Record<EquipSlot, string> = {
  muzzle: 'MUZZLE',
  optic: 'OPTIC',
  underbarrel: 'UNDERBARREL',
  magazine: 'MAGAZINE',
};

export interface WeaponPanelProps {
  /** Override para preview; sem ele lê `run.weapon` do snapshot retido. */
  weapon?: WeaponHudState | null;
  className?: string;
}

/**
 * HUD da arma equipada: munição no carregador, reserva, recarga, dispersão e
 * os quatro mods. Não dispara nada; recarga e tiro são input da cena.
 */
export function WeaponPanel({ weapon, className }: WeaponPanelProps) {
  const state = useGameState();
  const resolved = weapon === undefined ? (state?.run.weapon ?? null) : weapon;

  return (
    <section
      className={`w-[19rem] border border-line bg-panel/95 p-3 ${
        className ?? ''
      }`}
    >
      <div className="flex items-center justify-between border-b border-line pb-2">
        <p className="text-[10px] tracking-[0.24em] text-muted">ARMA // EQUIPADA</p>
        <span className="border border-line px-1.5 py-0.5 text-[8px] tracking-[0.18em] text-muted">
          R = RECARGA
        </span>
      </div>

      {!resolved ? (
        <div className="mt-3 border border-dashed border-line/80 px-3 py-5 text-center">
          <p className="text-[9px] tracking-[0.18em] text-muted">SEM ARMA EQUIPADA</p>
          <p className="mt-1.5 text-[8px] leading-relaxed tracking-[0.08em] text-muted/70">
            Equipe uma arma pelo inventário (TAB).
          </p>
        </div>
      ) : (
        <WeaponBody weapon={resolved} />
      )}
    </section>
  );
}

function WeaponBody({ weapon }: { weapon: WeaponHudState }) {
  const safeMagazine = Math.max(1, weapon.magazineSize);
  const ammoPercent = Math.min(
    100,
    Math.max(0, (weapon.ammoInMagazine / safeMagazine) * 100),
  );
  const lowAmmo = weapon.ammoInMagazine <= Math.max(1, Math.ceil(safeMagazine * 0.25));

  return (
    <>
      <div className="mt-2.5">
        <p className="truncate text-[12px] tracking-[0.1em] text-ink" title={weapon.name}>
          {weapon.name}
        </p>
        <p className="mt-0.5 text-[8px] tracking-[0.16em] text-muted">
          {weapon.reloading ? 'RECARREGANDO' : 'PRONTA'} · {weapon.magazineSize} TIROS
        </p>
      </div>

      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div>
          <p className="text-[9px] tracking-[0.18em] text-muted">CARREGADOR</p>
          <p
            className={`mt-0.5 text-3xl leading-none tracking-[0.06em] ${
              lowAmmo ? 'text-amber' : 'text-ink'
            }`}
          >
            {weapon.ammoInMagazine}
            <span className="ml-1 text-sm text-muted">/ {weapon.magazineSize}</span>
          </p>
        </div>

        <div className="text-right">
          <p className="text-[9px] tracking-[0.18em] text-muted">RESERVA</p>
          <p className="mt-0.5 text-lg leading-none tracking-[0.06em] text-cyan">
            {weapon.reserveAmmo}
          </p>
        </div>
      </div>

      <div
        className="mt-2 h-1.5 w-full overflow-hidden bg-line"
        role="meter"
        aria-label="Munição no carregador"
        aria-valuemin={0}
        aria-valuemax={safeMagazine}
        aria-valuenow={weapon.ammoInMagazine}
      >
        <div
          className={`h-full transition-[width] duration-150 ease-out ${
            weapon.reloading ? 'animate-pulse bg-amber' : lowAmmo ? 'bg-amber' : 'bg-cyan'
          }`}
          style={{ width: `${ammoPercent}%` }}
        />
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[9px] tracking-[0.12em]">
        <span className="text-muted">
          DISPERSÃO <span className="text-cyan">{weapon.spreadDeg.toFixed(1)}°</span>
        </span>
        <span className={weapon.reloading ? 'text-amber' : 'text-muted'}>
          {weapon.reloading ? 'RECARGA EM CURSO…' : 'CADÊNCIA LIVRE'}
        </span>
      </div>

      <div className="mt-2.5 border-t border-line pt-2">
        <div className="flex items-center justify-between">
          <p className="text-[9px] tracking-[0.18em] text-muted">MODS</p>
          <span className="text-[8px] tracking-[0.12em] text-muted/70">
            {SLOT_ORDER.filter((slot) => Boolean(weapon.attachedMods[slot])).length}/4
          </span>
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-1">
          {SLOT_ORDER.map((slot) => {
            const mod = weapon.attachedMods[slot];
            return (
              <div
                key={slot}
                className={`min-w-0 border px-1.5 py-1 ${
                  mod ? 'border-cyan/35 bg-cyan/5' : 'border-line'
                }`}
              >
                <p className="text-[7px] tracking-[0.14em] text-muted">
                  {SLOT_LABEL[slot]}
                </p>
                <p
                  className={`mt-0.5 truncate text-[8px] tracking-[0.04em] ${
                    mod ? 'text-cyan' : 'text-muted/60'
                  }`}
                  title={mod ?? undefined}
                >
                  {mod ?? '—'}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
