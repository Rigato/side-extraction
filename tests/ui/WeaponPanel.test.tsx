import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../../src/shared/items';
import type { WeaponHudState, WeaponSlotHud } from '../../src/shared/state';
import { WeaponPanel } from '../../src/ui/hud/WeaponPanel';

const emptyMods = {
  muzzle: null,
  optic: null,
  underbarrel: null,
  magazine: null,
  stock: null,
};

function launcherHud(): WeaponHudState {
  const attachedMods = {
    ...emptyMods,
    stock: 'Coronha Pesada',
  };
  const slot: WeaponSlotHud = {
    name: 'Lança-Granadas 40mm',
    ammoType: '40mm',
    ammoInMagazine: 1,
    magazineSize: 1,
    reserveAmmo: 4,
    attachedMods,
  };
  const slots: [WeaponSlotHud, WeaponSlotHud] = [slot, {
    name: null,
    ammoType: null,
    ammoInMagazine: 0,
    magazineSize: 0,
    reserveAmmo: 0,
    attachedMods: emptyMods,
  }];
  return {
    activeIndex: 0,
    name: 'Lança-Granadas 40mm',
    ammoType: slot.ammoType,
    ammoInMagazine: slot.ammoInMagazine,
    magazineSize: slot.magazineSize,
    reserveAmmo: slot.reserveAmmo,
    reloading: false,
    spreadDeg: 1,
    attachedMods,
    slots,
  };
}

describe('WeaponPanel — WP2.1 calibre e 5 mods no HUD', () => {
  it('mostra o calibre 40mm e os cinco pips de mods (incluindo COR)', () => {
    const { container } = render(<WeaponPanel weapon={launcherHud()} />);

    expect(screen.getByText('Lança-Granadas 40mm')).toBeTruthy();
    expect(screen.getByText('40mm')).toBeTruthy();
    expect(container.textContent).toContain('COR');
    expect(container.querySelector('.grid-cols-5')).not.toBeNull();
    expect(screen.getByText('RES 4')).toBeTruthy();
  });

  it('armas antigas sem ammoType no snapshot continuam funcionando', () => {
    const hud = launcherHud();
    const legacy: WeaponHudState = {
      ...hud,
      name: 'Pistola 9mm',
      ammoType: undefined,
      slots: [
        { ...hud.slots[0], name: 'Pistola 9mm', ammoType: undefined },
        hud.slots[1],
      ],
    };
    render(<WeaponPanel weapon={legacy} />);
    expect(screen.getByText('Pistola 9mm')).toBeTruthy();
  });
});

describe('WeaponPanel — durabilidade (WP2.1)', () => {
  function withDurability(
    durability: number | undefined,
    maxDurability: number | undefined,
  ): WeaponHudState {
    const hud = launcherHud();
    return {
      ...hud,
      ...(durability !== undefined ? { durability } : {}),
      ...(maxDurability !== undefined ? { maxDurability } : {}),
      slots: [
        {
          ...hud.slots[0],
          ...(durability !== undefined ? { durability } : {}),
          ...(maxDurability !== undefined ? { maxDurability } : {}),
        },
        hud.slots[1],
      ],
    };
  }

  it('mostra barra e percentual de durabilidade quando saudável', () => {
    render(<WeaponPanel weapon={withDurability(160, 200)} />);

    expect(screen.getByText('DURABILIDADE')).toBeTruthy();
    expect(screen.getByText('160/200 · 80%')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'Durabilidade da arma' });
    expect(meter.getAttribute('aria-valuenow')).toBe('160');
    expect(meter.getAttribute('aria-valuemax')).toBe('200');
    expect(screen.queryByText(/DESGASTE CRÍTICO/)).toBeNull();
  });

  it('alerta em desgaste crítico (<25%) e em arma travada (0)', () => {
    const { rerender } = render(<WeaponPanel weapon={withDurability(40, 200)} />);
    expect(screen.getByText('40/200 · 20%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();

    rerender(<WeaponPanel weapon={withDurability(0, 200)} />);
    expect(screen.getByText('TRAVADA')).toBeTruthy();
    expect(screen.getByText('ARMA TRAVADA — REPARE NO ABRIGO')).toBeTruthy();
    expect(
      screen
        .getByRole('meter', { name: 'Durabilidade da arma' })
        .getAttribute('aria-valuenow'),
    ).toBe('0');
  });

  it('snapshots legados sem durabilidade não mostram a barra', () => {
    render(<WeaponPanel weapon={withDurability(undefined, undefined)} />);
    expect(screen.queryByText('DURABILIDADE')).toBeNull();
    expect(screen.queryByRole('meter', { name: 'Durabilidade da arma' })).toBeNull();
  });

  it('P6.4: usa a durabilidade máxima calibrada da tabela canônica', () => {
    const sniperMax = ITEM_DEFS.weapon_sniper?.maxDurability ?? 85;
    expect(sniperMax).toBe(85);
    render(<WeaponPanel weapon={withDurability(12, sniperMax)} />);

    expect(screen.getByText('12/85 · 14%')).toBeTruthy();
    expect(screen.getByText('DESGASTE CRÍTICO · DISPERSÃO ×1,5')).toBeTruthy();
    const meter = screen.getByRole('meter', { name: 'Durabilidade da arma' });
    expect(meter.getAttribute('aria-valuenow')).toBe('12');
    expect(meter.getAttribute('aria-valuemax')).toBe('85');
  });
});
