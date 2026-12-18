import { describe, expect, it } from 'vitest';
import { ITEM_DEFS, requireItemDef } from '../src/shared/items';
import {
  CONSUMABLE_DEFS,
  GRENADE_DEF,
  GRENADE_THROW,
  MEDKIT_HEAL_AMOUNT,
  MEDKIT_LARGE_HEAL_AMOUNT,
  MOD_DEFS,
  WEAPON_DEFS,
  getConsumableDef,
  getModDef,
  getWeaponDef,
} from '../src/shared/weapons';

describe('WEAPON_DEFS', () => {
  it('contém as três armas base e as quatro armas do WP2.1', () => {
    expect(Object.keys(WEAPON_DEFS).sort()).toEqual([
      'weapon_carbine',
      'weapon_grenade_launcher',
      'weapon_pistol',
      'weapon_rifle',
      'weapon_shotgun',
      'weapon_smg',
      'weapon_sniper',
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
      damage: 12,
      pellets: 1,
      rpm: 190,
      magazineSize: 12,
      reloadMs: 1100,
    });
  });

  it('define a SMG com os números tabelados', () => {
    expect(WEAPON_DEFS.weapon_smg).toMatchObject({
      id: 'weapon_smg',
      ammoType: '9mm',
      fireMode: 'auto',
      damage: 13,
      pellets: 1,
      rpm: 680,
      magazineSize: 28,
      reloadMs: 1600,
    });
  });

  it('define a shotgun com os números tabelados e 6 pellets', () => {
    expect(WEAPON_DEFS.weapon_shotgun).toMatchObject({
      id: 'weapon_shotgun',
      ammoType: '12g',
      fireMode: 'semi',
      pellets: 6,
      rpm: 70,
      magazineSize: 6,
      reloadMs: 2300,
    });

    const shotgun = WEAPON_DEFS.weapon_shotgun;
    expect(shotgun.damage).toBe(11);
    expect(shotgun.damage * shotgun.pellets).toBe(66);
  });

  it('mantém atributos de balística coerentes em todas as armas', () => {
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


describe('WP2.1 — novas armas, calibres e lança-granadas', () => {
  it('define carabina 5.56 automática precisa', () => {
    expect(WEAPON_DEFS.weapon_carbine).toMatchObject({
      id: 'weapon_carbine',
      ammoType: '5.56',
      fireMode: 'auto',
      damage: 21,
      rpm: 540,
      magazineSize: 30,
    });
    expect(WEAPON_DEFS.weapon_carbine.damage).toBeGreaterThan(
      WEAPON_DEFS.weapon_smg.damage,
    );
    expect(WEAPON_DEFS.weapon_carbine.spreadBaseDeg).toBeLessThan(
      WEAPON_DEFS.weapon_smg.spreadBaseDeg,
    );
  });

  it('define rifle 7.62 semiautomático pesado com alto recuo sem mods', () => {
    expect(WEAPON_DEFS.weapon_rifle).toMatchObject({
      id: 'weapon_rifle',
      ammoType: '7.62',
      fireMode: 'semi',
      damage: 34,
      rpm: 280,
      magazineSize: 20,
    });
    expect(WEAPON_DEFS.weapon_rifle.recoilKickDeg).toBeGreaterThan(
      WEAPON_DEFS.weapon_smg.recoilKickDeg,
    );
  });

  it('define sniper 7.62 de dano/penetração altos, cadência lenta e coice forte', () => {
    const sniper = WEAPON_DEFS.weapon_sniper;
    expect(sniper).toMatchObject({
      id: 'weapon_sniper',
      ammoType: '7.62',
      fireMode: 'semi',
      damage: 130,
      rpm: 50,
      magazineSize: 5,
      penetration: 0.8,
    });
    expect(sniper.damage).toBeGreaterThan(WEAPON_DEFS.weapon_rifle.damage);
    expect(sniper.rpm).toBeLessThan(WEAPON_DEFS.weapon_rifle.rpm);
    expect(sniper.recoilKickDeg).toBeGreaterThan(
      WEAPON_DEFS.weapon_rifle.recoilKickDeg,
    );
    expect(sniper.penetration ?? 0).toBeGreaterThan(0);
  });

  it('define lança-granadas 40mm pesado, lento, de 1 carga e projétil explosivo', () => {
    const launcher = WEAPON_DEFS.weapon_grenade_launcher;
    expect(launcher).toMatchObject({
      id: 'weapon_grenade_launcher',
      ammoType: '40mm',
      fireMode: 'semi',
      magazineSize: 1,
      damage: 60,
      rpm: 36,
    });
    expect(launcher.rpm).toBeLessThan(WEAPON_DEFS.weapon_sniper.rpm);
    expect(launcher.explosion).toEqual({ damage: 80, radiusPx: 130 });
    expect(launcher.explosion?.damage).toBeGreaterThan(0);
    expect(launcher.explosion?.radiusPx).toBeGreaterThan(0);
  });

  it('cobre todos os calibres com pelo menos uma arma', () => {
    const calibers = new Set(Object.values(WEAPON_DEFS).map((def) => def.ammoType));
    expect(calibers).toEqual(new Set(['9mm', '12g', '5.56', '7.62', '40mm']));
  });

  it('define maxDurability por classe em ITEM_DEFS para todas as armas', () => {
    expect(requireItemDef('weapon_pistol').maxDurability).toBe(160);
    expect(requireItemDef('weapon_smg').maxDurability).toBe(240);
    expect(requireItemDef('weapon_shotgun').maxDurability).toBe(140);
    expect(requireItemDef('weapon_carbine').maxDurability).toBe(210);
    expect(requireItemDef('weapon_rifle').maxDurability).toBe(200);
    expect(requireItemDef('weapon_sniper').maxDurability).toBe(85);
    expect(requireItemDef('weapon_grenade_launcher').maxDurability).toBe(50);

    for (const id of Object.keys(WEAPON_DEFS)) {
      expect(ITEM_DEFS[id]?.maxDurability, id).toBeGreaterThan(0);
    }
  });
});

describe('MOD_DEFS', () => {
  it('contém os cinco mods base e as duas coronhas do WP2.1', () => {
    expect(Object.keys(MOD_DEFS).sort()).toEqual([
      'mod_compensator',
      'mod_extended_mag',
      'mod_foregrip',
      'mod_optic',
      'mod_stock_heavy',
      'mod_stock_light',
      'mod_suppressor',
    ]);
  });

  it('usa a chave da tabela como id de cada mod', () => {
    for (const [key, def] of Object.entries(MOD_DEFS)) {
      expect(def.id).toBe(key);
    }
  });

  it('distribui os mods nos cinco slots corretos', () => {
    expect(MOD_DEFS.mod_suppressor.slot).toBe('muzzle');
    expect(MOD_DEFS.mod_compensator.slot).toBe('muzzle');
    expect(MOD_DEFS.mod_optic.slot).toBe('optic');
    expect(MOD_DEFS.mod_foregrip.slot).toBe('underbarrel');
    expect(MOD_DEFS.mod_extended_mag.slot).toBe('magazine');
    expect(MOD_DEFS.mod_stock_light.slot).toBe('stock');
    expect(MOD_DEFS.mod_stock_heavy.slot).toBe('stock');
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
    expect(MOD_DEFS.mod_stock_light).toMatchObject({
      slot: 'stock',
      weightMultiplier: 0.8,
      aimTimeMultiplier: 0.75,
      spreadMultiplier: 0.9,
    });
    expect(MOD_DEFS.mod_stock_heavy).toMatchObject({
      slot: 'stock',
      recoilMultiplier: 0.55,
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
      MOD_DEFS.mod_stock_light.weightMultiplier,
      MOD_DEFS.mod_stock_light.aimTimeMultiplier,
      MOD_DEFS.mod_stock_light.spreadMultiplier,
      MOD_DEFS.mod_stock_heavy.recoilMultiplier,
    ];

    for (const value of values) {
      expect(value).toBeGreaterThan(0);
    }
  });
});

describe('CONSUMABLE_DEFS e granada', () => {
  it('define o medkit leve (35 HP) e o Medkit Tático (75 HP)', () => {
    expect(MEDKIT_HEAL_AMOUNT).toBe(35);
    expect(MEDKIT_LARGE_HEAL_AMOUNT).toBe(75);
    expect(CONSUMABLE_DEFS.item_medkit).toMatchObject({
      id: 'item_medkit',
      healAmount: 35,
    });
    expect(CONSUMABLE_DEFS.item_medkit_large).toMatchObject({
      id: 'item_medkit_large',
      healAmount: 75,
    });
    expect(CONSUMABLE_DEFS.item_medkit_large.healAmount).toBe(
      CONSUMABLE_DEFS.item_medkit.healAmount * 2 + 5,
    );
    expect(CONSUMABLE_DEFS.item_medkit.cooldownMs).toBeGreaterThan(0);
    expect(CONSUMABLE_DEFS.item_medkit_large.cooldownMs).toBeGreaterThan(0);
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

describe('P5.2/Item #4 — allowedModSlots por arma', () => {
  it('declara exatamente os slots suportados de cada uma das 7 armas', () => {
    expect(WEAPON_DEFS.weapon_pistol.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'magazine',
    ]);
    expect(WEAPON_DEFS.weapon_smg.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'magazine',
      'stock',
    ]);
    expect(WEAPON_DEFS.weapon_shotgun.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'stock',
    ]);
    expect(WEAPON_DEFS.weapon_carbine.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'magazine',
      'stock',
    ]);
    expect(WEAPON_DEFS.weapon_rifle.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'underbarrel',
      'magazine',
      'stock',
    ]);
    expect(WEAPON_DEFS.weapon_sniper.allowedModSlots).toEqual([
      'muzzle',
      'optic',
      'magazine',
      'stock',
    ]);
    expect(WEAPON_DEFS.weapon_grenade_launcher.allowedModSlots).toEqual([
      'optic',
      'stock',
    ]);
  });

  it('não repete slots nas listas de compatibilidade', () => {
    for (const [id, def] of Object.entries(WEAPON_DEFS)) {
      expect(new Set(def.allowedModSlots).size, id).toBe(
        def.allowedModSlots.length,
      );
    }
  });
});
