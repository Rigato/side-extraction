import { describe, expect, it } from 'vitest';
import type { ItemInstance } from '../../src/shared/items';
import { MOD_DEFS, WEAPON_DEFS } from '../../src/shared/weapons';
import {
  buildWeaponBench,
  effectiveWeaponStats,
} from '../../src/ui/inventory/weaponBench';

function mod(instanceId: string, defId: string): ItemInstance {
  return { instanceId, defId, quantity: 1 };
}

describe('weaponBench — stats reais de WEAPON_DEFS + MOD_DEFS', () => {
  it('arma crua: dano, cadência e capacidade vêm direto da definição', () => {
    const view = buildWeaponBench({ instanceId: 'w', defId: 'weapon_pistol', quantity: 1 });
    expect(view).not.toBeNull();
    expect(view!.stats.damage).toBe(WEAPON_DEFS.weapon_pistol.damage);
    expect(view!.stats.rpm).toBe(WEAPON_DEFS.weapon_pistol.rpm);
    expect(view!.stats.magazineSize).toBe(WEAPON_DEFS.weapon_pistol.magazineSize);
    expect(view!.bars.map((bar) => bar.id)).toEqual([
      'damage',
      'stability',
      'rpm',
      'magazine',
    ]);
    expect(view!.bars.every((bar) => bar.deltaPercent === null)).toBe(true);
  });

  it('silenciador aplica damageMultiplier e mostra delta negativo de dano', () => {
    const view = buildWeaponBench({
      instanceId: 'w',
      defId: 'weapon_smg',
      quantity: 1,
      mods: { muzzle: mod('m1', 'mod_suppressor') },
    });
    expect(view).not.toBeNull();

    const expected = WEAPON_DEFS.weapon_smg.damage * (MOD_DEFS.mod_suppressor.damageMultiplier ?? 1);
    expect(view!.stats.damage).toBeCloseTo(expected, 5);

    const damageBar = view!.bars.find((bar) => bar.id === 'damage');
    expect(damageBar?.deltaPercent).toBeCloseTo(-5, 0);
    expect(damageBar?.display).toBe('12');
  });

  it('carregador estendido multiplica a capacidade e afeta a barra', () => {
    const view = buildWeaponBench({
      instanceId: 'w',
      defId: 'weapon_pistol',
      quantity: 1,
      mods: { magazine: mod('m2', 'mod_extended_mag') },
    });
    const expected = Math.round(
      WEAPON_DEFS.weapon_pistol.magazineSize *
        (MOD_DEFS.mod_extended_mag.magazineMultiplier ?? 1),
    );
    expect(view!.stats.magazineSize).toBe(expected);
    const magazineBar = view!.bars.find((bar) => bar.id === 'magazine');
    expect(magazineBar?.display).toBe(String(expected));
    expect(magazineBar?.deltaPercent).not.toBeNull();
  });

  it('mods acumulam multiplicadores como no backend', () => {
    const stats = effectiveWeaponStats(WEAPON_DEFS.weapon_shotgun, {
      muzzle: mod('a', 'mod_compensator'),
      underbarrel: mod('b', 'mod_foregrip'),
    });
    expect(stats.spreadBaseDeg).toBeCloseTo(
      WEAPON_DEFS.weapon_shotgun.spreadBaseDeg *
        (MOD_DEFS.mod_compensator.spreadMultiplier ?? 1),
      5,
    );
    expect(stats.recoilKickDeg).toBeCloseTo(
      WEAPON_DEFS.weapon_shotgun.recoilKickDeg *
        (MOD_DEFS.mod_compensator.recoilMultiplier ?? 1) *
        (MOD_DEFS.mod_foregrip.recoilMultiplier ?? 1),
      5,
    );
  });

  it('item sem arma ou sem defId conhecido devolve null', () => {
    expect(buildWeaponBench(null)).toBeNull();
    expect(
      buildWeaponBench({ instanceId: 'x', defId: 'loot_scrap', quantity: 1 }),
    ).toBeNull();
  });
});


describe('weaponBench — allowedModSlots/supportedSlotCount (P5.2 #4)', () => {
  const expectedAllowed = {
    weapon_pistol: ['muzzle', 'optic', 'magazine'],
    weapon_smg: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_shotgun: ['muzzle', 'optic', 'underbarrel', 'stock'],
    weapon_carbine: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_rifle: ['muzzle', 'optic', 'underbarrel', 'magazine', 'stock'],
    weapon_sniper: ['muzzle', 'optic', 'magazine', 'stock'],
    weapon_grenade_launcher: ['optic', 'stock'],
  } as const;

  it('expõe os slots suportados e a contagem por arma', () => {
    for (const [defId, expected] of Object.entries(expectedAllowed)) {
      const view = buildWeaponBench({ instanceId: 'w', defId, quantity: 1 });
      expect(view).not.toBeNull();
      expect(view!.allowedModSlots).toEqual(expected);
      expect(view!.supportedSlotCount).toBe(expected.length);
    }
  });

  it('mod legado em slot incompatível continua efetivo nas stats até ser removido', () => {
    const pistolWithLegacyStock = buildWeaponBench({
      instanceId: 'w',
      defId: 'weapon_pistol',
      quantity: 1,
      mods: { stock: mod('legacy-stock', 'mod_stock_heavy') },
    });
    expect(pistolWithLegacyStock).not.toBeNull();
    expect(pistolWithLegacyStock!.supportedSlotCount).toBe(3);
    expect(pistolWithLegacyStock!.allowedModSlots).not.toContain('stock');
    expect(pistolWithLegacyStock!.mods.stock?.defId).toBe('mod_stock_heavy');
    expect(pistolWithLegacyStock!.stats.recoilKickDeg).toBeCloseTo(
      WEAPON_DEFS.weapon_pistol.recoilKickDeg *
        (MOD_DEFS.mod_stock_heavy.recoilMultiplier ?? 1),
      5,
    );
    const stabilityBar = pistolWithLegacyStock!.bars.find(
      (bar) => bar.id === 'stability',
    );
    expect(stabilityBar?.deltaPercent).not.toBeNull();

    const shotgunWithLegacyMag = buildWeaponBench({
      instanceId: 's',
      defId: 'weapon_shotgun',
      quantity: 1,
      mods: { magazine: mod('legacy-mag', 'mod_extended_mag') },
    });
    expect(shotgunWithLegacyMag).not.toBeNull();
    expect(shotgunWithLegacyMag!.allowedModSlots).not.toContain('magazine');
    const expectedMag = Math.round(
      WEAPON_DEFS.weapon_shotgun.magazineSize *
        (MOD_DEFS.mod_extended_mag.magazineMultiplier ?? 1),
    );
    expect(shotgunWithLegacyMag!.stats.magazineSize).toBe(expectedMag);
    expect(
      shotgunWithLegacyMag!.bars.find((bar) => bar.id === 'magazine')?.display,
    ).toBe(String(expectedMag));
  });
});
