import { describe, expect, it } from 'vitest';
import {
  CONSUMABLE_DEFS,
  GRENADE_DEF,
  GRENADE_THROW,
  MEDKIT_HEAL_AMOUNT,
  MOD_DEFS,
  WEAPON_DEFS,
  getConsumableDef,
  getModDef,
  getWeaponDef,
} from '../src/shared/weapons';

describe('WEAPON_DEFS', () => {
  it('contém exatamente as três armas da seção 7.1', () => {
    expect(Object.keys(WEAPON_DEFS).sort()).toEqual([
      'weapon_pistol',
      'weapon_shotgun',
      'weapon_smg',
    ]);
  });

  it('usa a chave da tabela como id de cada arma', () => {
    for (const [key, def] of Object.entries(WEAPON_DEFS)) {
      expect(def.id).toBe(key);
    }
  });

  it('define a pistola com os números tabelados', () => {
    expect(WEAPON_DEFS.weapon_pistol).toMatchObject({
      id: 'weapon_pistol',
      ammoType: '9mm',
      fireMode: 'semi',
      damage: 16,
      pellets: 1,
      rpm: 240,
      magazineSize: 12,
      reloadMs: 1100,
    });
  });

  it('define a SMG com os números tabelados', () => {
    expect(WEAPON_DEFS.weapon_smg).toMatchObject({
      id: 'weapon_smg',
      ammoType: '9mm',
      fireMode: 'auto',
      damage: 10,
      pellets: 1,
      rpm: 720,
      magazineSize: 30,
      reloadMs: 1600,
    });
  });

  it('define a shotgun com os números tabelados e 6 pellets', () => {
    expect(WEAPON_DEFS.weapon_shotgun).toMatchObject({
      id: 'weapon_shotgun',
      ammoType: '12g',
      fireMode: 'semi',
      pellets: 6,
      rpm: 75,
      magazineSize: 6,
      reloadMs: 2300,
    });

    const shotgun = WEAPON_DEFS.weapon_shotgun;
    expect(shotgun.damage * shotgun.pellets).toBe(54);
  });

  it('mantém atributos de balística coerentes nas três armas', () => {
    for (const def of Object.values(WEAPON_DEFS)) {
      expect(Number.isFinite(def.damage)).toBe(true);
      expect(def.damage).toBeGreaterThan(0);
      expect(Number.isInteger(def.pellets)).toBe(true);
      expect(def.pellets).toBeGreaterThanOrEqual(1);
      expect(def.rpm).toBeGreaterThan(0);
      expect(Number.isInteger(def.magazineSize)).toBe(true);
      expect(def.magazineSize).toBeGreaterThanOrEqual(1);
      expect(def.reloadMs).toBeGreaterThan(0);
      expect(def.projectileSpeed).toBeGreaterThan(0);
      expect(def.spreadBaseDeg).toBeGreaterThanOrEqual(0);
      expect(def.spreadPerShotDeg).toBeGreaterThanOrEqual(0);
      expect(def.spreadMaxDeg).toBeGreaterThanOrEqual(def.spreadBaseDeg);
      expect(def.spreadRecoveryDegPerSec).toBeGreaterThan(0);
      expect(def.recoilKickDeg).toBeGreaterThanOrEqual(0);
      expect(def.recoilLateralDeg).toBeGreaterThanOrEqual(0);
      expect(def.recoilRecoveryDegPerSec).toBeGreaterThan(0);
      expect(def.recoilLateralRecoveryDegPerSec).toBeGreaterThan(0);
      expect(def.noiseRadius).toBeGreaterThan(0);
      expect(def.ttlMs).toBeGreaterThan(0);
    }
  });

  it('calibra o recuo por calibre: pistola seca, SMG acumulada e shotgun pesada', () => {
    const pistol = WEAPON_DEFS.weapon_pistol;
    const smg = WEAPON_DEFS.weapon_smg;
    const shotgun = WEAPON_DEFS.weapon_shotgun;

    expect(pistol.recoilKickDeg).toBeGreaterThan(smg.recoilKickDeg);
    expect(shotgun.recoilKickDeg).toBeGreaterThan(pistol.recoilKickDeg);

    // Rodada de polish: coice e jitter laterais mais pronunciados que os
    // valores originais (3/0,8/8 e 0,7/0,55/2,2), mantendo a recuperação.
    expect(pistol.recoilKickDeg).toBeGreaterThan(3);
    expect(smg.recoilKickDeg).toBeGreaterThan(0.8);
    expect(shotgun.recoilKickDeg).toBeGreaterThan(8);
    expect(pistol.recoilLateralDeg).toBeGreaterThan(0.7);
    expect(smg.recoilLateralDeg).toBeGreaterThan(0.55);
    expect(shotgun.recoilLateralDeg).toBeGreaterThan(2.2);

    expect(pistol).toMatchObject({
      recoilKickDeg: 4.2,
      recoilLateralDeg: 1.15,
      recoilRecoveryDegPerSec: 18,
      recoilLateralRecoveryDegPerSec: 14,
    });
    expect(smg).toMatchObject({
      recoilKickDeg: 1.1,
      recoilLateralDeg: 0.85,
      recoilRecoveryDegPerSec: 5.2,
      recoilLateralRecoveryDegPerSec: 8,
    });
    expect(shotgun).toMatchObject({
      recoilKickDeg: 10.5,
      recoilLateralDeg: 4,
      recoilRecoveryDegPerSec: 14,
      recoilLateralRecoveryDegPerSec: 12,
    });

    // SMG recupera devagar para a rajada subir; pistola/shotgun recuperam
    // quase todo o coice dentro do intervalo entre tiros.
    expect(smg.recoilRecoveryDegPerSec).toBeLessThan(pistol.recoilRecoveryDegPerSec);
    expect(
      (pistol.recoilRecoveryDegPerSec * (60_000 / pistol.rpm)) / 1000,
    ).toBeGreaterThan(pistol.recoilKickDeg);
    expect((smg.recoilRecoveryDegPerSec * (60_000 / smg.rpm)) / 1000).toBeLessThan(
      smg.recoilKickDeg,
    );
    expect(
      (shotgun.recoilRecoveryDegPerSec * (60_000 / shotgun.rpm)) / 1000,
    ).toBeGreaterThan(shotgun.recoilKickDeg);

    // O lateral também volta ao centro no intervalo da pistola/shotgun, mas
    // não no intervalo de 83 ms da SMG.
    expect(
      (pistol.recoilLateralRecoveryDegPerSec * (60_000 / pistol.rpm)) / 1000,
    ).toBeGreaterThan(pistol.recoilLateralDeg);
    expect(
      (smg.recoilLateralRecoveryDegPerSec * (60_000 / smg.rpm)) / 1000,
    ).toBeLessThan(smg.recoilLateralDeg);
    expect(
      (shotgun.recoilLateralRecoveryDegPerSec * (60_000 / shotgun.rpm)) / 1000,
    ).toBeGreaterThan(shotgun.recoilLateralDeg);

    expect(shotgun.recoilLateralDeg).toBeGreaterThan(smg.recoilLateralDeg);
  });
});

describe('MOD_DEFS', () => {
  it('contém exatamente os cinco mods da seção 7.1', () => {
    expect(Object.keys(MOD_DEFS).sort()).toEqual([
      'mod_compensator',
      'mod_extended_mag',
      'mod_foregrip',
      'mod_optic',
      'mod_suppressor',
    ]);
  });

  it('usa a chave da tabela como id de cada mod', () => {
    for (const [key, def] of Object.entries(MOD_DEFS)) {
      expect(def.id).toBe(key);
    }
  });

  it('distribui os mods nos quatro slots corretos', () => {
    expect(MOD_DEFS.mod_suppressor.slot).toBe('muzzle');
    expect(MOD_DEFS.mod_compensator.slot).toBe('muzzle');
    expect(MOD_DEFS.mod_optic.slot).toBe('optic');
    expect(MOD_DEFS.mod_foregrip.slot).toBe('underbarrel');
    expect(MOD_DEFS.mod_extended_mag.slot).toBe('magazine');
  });

  it('aplica os multiplicadores tabelados', () => {
    expect(MOD_DEFS.mod_suppressor).toMatchObject({
      noiseMultiplier: 0.55,
      damageMultiplier: 0.95,
    });
    expect(MOD_DEFS.mod_compensator).toMatchObject({
      spreadMultiplier: 0.8,
      recoilMultiplier: 0.9,
    });
    expect(MOD_DEFS.mod_optic).toMatchObject({
      spreadMultiplier: 0.85,
    });
    expect(MOD_DEFS.mod_foregrip).toMatchObject({
      recoilMultiplier: 0.75,
    });
    expect(MOD_DEFS.mod_extended_mag).toMatchObject({
      magazineMultiplier: 1.5,
      reloadMultiplier: 1.15,
    });
  });

  it('mantém todos os multiplicadores positivos', () => {
    const values = [
      MOD_DEFS.mod_suppressor.noiseMultiplier,
      MOD_DEFS.mod_suppressor.damageMultiplier,
      MOD_DEFS.mod_compensator.spreadMultiplier,
      MOD_DEFS.mod_compensator.recoilMultiplier,
      MOD_DEFS.mod_optic.spreadMultiplier,
      MOD_DEFS.mod_foregrip.recoilMultiplier,
      MOD_DEFS.mod_extended_mag.magazineMultiplier,
      MOD_DEFS.mod_extended_mag.reloadMultiplier,
    ];

    for (const value of values) {
      expect(value).toBeGreaterThan(0);
    }
  });
});

describe('CONSUMABLE_DEFS e granada', () => {
  it('define o medkit com cura de 35 HP', () => {
    expect(MEDKIT_HEAL_AMOUNT).toBe(35);
    expect(CONSUMABLE_DEFS.item_medkit).toMatchObject({
      id: 'item_medkit',
      healAmount: 35,
    });
    expect(CONSUMABLE_DEFS.item_medkit.cooldownMs).toBeGreaterThan(0);
  });

  it('define a granada com os stats da seção 7.1', () => {
    expect(GRENADE_DEF).toEqual({
      id: 'item_grenade',
      damage: 60,
      radiusPx: 160,
      fuseMs: 1600,
    });
    expect(CONSUMABLE_DEFS.item_grenade.id).toBe('item_grenade');
    expect(CONSUMABLE_DEFS.item_grenade.cooldownMs).toBe(GRENADE_DEF.fuseMs);
  });

  it('expõe constantes nomeadas de arremesso para a Onda 2C (D3)', () => {
    expect(GRENADE_THROW).toEqual({
      speedPxPerSec: 900,
      minAngleDeg: -80,
      maxAngleDeg: 5,
      gravityPxPerSecSq: 2200,
      noiseRadiusPx: 1200,
    });
    expect(GRENADE_THROW.noiseRadiusPx).toBeGreaterThan(WEAPON_DEFS.weapon_shotgun.noiseRadius);
    expect(GRENADE_THROW.speedPxPerSec).toBeGreaterThan(0);
    expect(GRENADE_THROW.minAngleDeg).toBeLessThan(GRENADE_THROW.maxAngleDeg);
  });
});

describe('getters de definição', () => {
  it('resolvem ids conhecidos', () => {
    expect(getWeaponDef('weapon_smg')).toBe(WEAPON_DEFS.weapon_smg);
    expect(getModDef('mod_optic')).toBe(MOD_DEFS.mod_optic);
    expect(getConsumableDef('item_medkit')).toBe(
      CONSUMABLE_DEFS.item_medkit,
    );
  });

  it('devolvem undefined para ids desconhecidos ou chaves de protótipo', () => {
    expect(getWeaponDef('weapon_unknown')).toBeUndefined();
    expect(getModDef('mod_unknown')).toBeUndefined();
    expect(getConsumableDef('item_unknown')).toBeUndefined();
    expect(getWeaponDef('toString')).toBeUndefined();
    expect(getModDef('__proto__')).toBeUndefined();
  });
});
