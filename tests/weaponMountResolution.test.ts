import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../src/shared/assets';
import { validateCatalog } from '../src/game/assets/catalogValidator';
import { resolveWeaponMount } from '../src/game/entities/weapons/weaponMountResolution';
import { modCatalogKey } from '../src/game/entities/weapons/weaponMountResolution';

const catalogJson: unknown = JSON.parse(
  readFileSync(
    new URL('../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
);
const catalog = validateCatalog(catalogJson);

function requireEntry(key: string, source: AssetCatalog = catalog): AssetEntry {
  const entry = source.assets[key];
  if (!entry) {
    throw new Error(`Entrada "${key}" ausente no catálogo de teste.`);
  }
  return entry;
}

function minimalCatalog(assets: Record<string, AssetEntry>): AssetCatalog {
  return {
    version: '0.2.0',
    grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
    assets,
  };
}

describe('modCatalogKey — arte HD dos mods', () => {
  it('mapeia os ids de item para as chaves visuais do catálogo', () => {
    expect(modCatalogKey('mod_suppressor')).toBe('mod_silencer');
    expect(modCatalogKey('mod_compensator')).toBe('mod_compensator');
    expect(modCatalogKey('mod_optic')).toBe('mod_optic_basic');
    expect(modCatalogKey('mod_foregrip')).toBe('mod_grip_tactical');
    expect(modCatalogKey('mod_extended_mag')).toBe('mod_mag_extended');
  });

  it('devolve null para itens que não são mods', () => {
    expect(modCatalogKey('weapon_smg')).toBeNull();
    expect(modCatalogKey('item_medkit')).toBeNull();
  });
});

describe('resolveWeaponMount — armas do catálogo', () => {
  it('SMG mantém o comportamento atual: sockets relativos ao grip e pose long', () => {
    const result = resolveWeaponMount('weapon_smg', catalog);

    expect(result.kind).toBe('catalog');
    if (result.kind !== 'catalog') {
      return;
    }
    expect(result.entry.key).toBe('weapon_smg');
    expect(result.entry.width).toBe(38);
    expect(result.entry.height).toBe(20);
    expect(result.entry.pixelDensity).toBe(3);
    expect(result.entry.pivot).toEqual({ x: 11.5, y: 13 });
    expect(result.muzzleLocal).toEqual({ x: 25.5, y: -6.8 });
    expect(result.stockLocal).toEqual({ x: -10, y: -5 });
    expect(result.frontGripLocal).toEqual({ x: 17, y: -4 });
    expect(result.gripPose).toBe('long');
  });

  it('pistola sem socket stock: pose pistol e muzzle = socket − grip', () => {
    const result = resolveWeaponMount('weapon_pistol', catalog);

    expect(result.kind).toBe('catalog');
    if (result.kind !== 'catalog') {
      return;
    }
    expect(result.entry.key).toBe('weapon_pistol');
    expect(result.entry.width).toBe(22);
    expect(result.entry.height).toBe(16);
    expect(result.entry.pixelDensity).toBe(3);
    expect(result.entry.pivot).toEqual({ x: 5, y: 11 });
    expect(result.muzzleLocal).toEqual({ x: 16, y: -8 });
    expect(result.stockLocal).toBeNull();
    expect(result.frontGripLocal).toBeNull();
    expect(result.gripPose).toBe('pistol');
  });

  it('shotgun com socket stock: pose long e offsets relativos ao grip', () => {
    const result = resolveWeaponMount('weapon_shotgun', catalog);

    expect(result.kind).toBe('catalog');
    if (result.kind !== 'catalog') {
      return;
    }
    expect(result.entry.key).toBe('weapon_shotgun');
    expect(result.entry.width).toBe(44);
    expect(result.entry.height).toBe(16);
    expect(result.entry.pixelDensity).toBe(3);
    expect(result.entry.pivot).toEqual({ x: 12.5, y: 11.5 });
    expect(result.muzzleLocal).toEqual({ x: 30.5, y: -7 });
    expect(result.stockLocal).toEqual({ x: -11, y: -1.5 });
    expect(result.frontGripLocal).toEqual({ x: 21.5, y: -3.5 });
    expect(result.gripPose).toBe('long');
  });

  it('é pura: não altera o catálogo ao resolver', () => {
    const before = JSON.stringify(catalog);

    resolveWeaponMount('weapon_smg', catalog);
    resolveWeaponMount('weapon_pistol', catalog);
    resolveWeaponMount('weapon_shotgun', catalog);

    expect(JSON.stringify(catalog)).toBe(before);
  });
});

describe('resolveWeaponMount — fallback procedural e casos limites', () => {
  it('sem entrada no catálogo usa o spec procedural legado', () => {
    const empty = minimalCatalog({});

    const pistol = resolveWeaponMount('weapon_pistol', empty);
    expect(pistol.kind).toBe('procedural');
    if (pistol.kind === 'procedural') {
      expect(pistol.spec.id).toBe('weapon_pistol');
      expect(pistol.spec.muzzle).toEqual({ x: 25, y: -10.5 });
    }

    const shotgun = resolveWeaponMount('weapon_shotgun', empty);
    expect(shotgun.kind).toBe('procedural');
    if (shotgun.kind === 'procedural') {
      expect(shotgun.spec.id).toBe('weapon_shotgun');
      expect(shotgun.spec.muzzle).toEqual({ x: 51, y: -10.5 });
    }
  });

  it('id desconhecido e defId null escondem o visual', () => {
    expect(resolveWeaponMount('weapon_desconhecida', catalog)).toEqual({
      kind: 'hidden',
    });
    expect(resolveWeaponMount(null, catalog)).toEqual({ kind: 'hidden' });
  });

  it('entrada sem socket grip não quebra: cai no fallback', () => {
    const pistol = requireEntry('weapon_pistol');
    const sockets = { ...pistol.sockets };
    delete sockets.grip;
    const entry: AssetEntry = { ...pistol, sockets };
    const noGrip = minimalCatalog({ [entry.key]: entry });

    // Existe spec procedural para pistola: usa o fallback.
    expect(resolveWeaponMount('weapon_pistol', noGrip).kind).toBe('procedural');

    // Sem spec (chave customizada): esconde sem lançar.
    const custom: AssetEntry = {
      ...entry,
      key: 'weapon_custom',
      sockets: { muzzle: { x: 20, y: 2 } },
    };
    expect(
      resolveWeaponMount('weapon_custom', minimalCatalog({ [custom.key]: custom })),
    ).toEqual({ kind: 'hidden' });
  });

  it('entrada sem socket muzzle também é tratada como ausente', () => {
    const shotgun = requireEntry('weapon_shotgun');
    const sockets = { ...shotgun.sockets };
    delete sockets.muzzle;
    const entry: AssetEntry = { ...shotgun, sockets };

    expect(
      resolveWeaponMount('weapon_shotgun', minimalCatalog({ [entry.key]: entry })).kind,
    ).toBe('procedural');
  });

  it('entradas que não são armas (sem grip/muzzle) escondem o visual', () => {
    expect(resolveWeaponMount('tile_industrial_floor', catalog)).toEqual({
      kind: 'hidden',
    });
    expect(resolveWeaponMount('char_operator_body', catalog)).toEqual({
      kind: 'hidden',
    });
  });
});

describe('WP2.1 — sockets de coronha e fallback geométrico das novas armas', () => {
  it('mapeia os mods de coronha para as chaves de arte do catálogo', () => {
    expect(modCatalogKey('mod_stock_light')).toBe('mod_stock_light');
    expect(modCatalogKey('mod_stock_heavy')).toBe('mod_stock_heavy');
  });

  it('novas armas ausentes do catálogo caem em spec procedural com muzzle e stock', () => {
    const empty = minimalCatalog({});
    for (const defId of [
      'weapon_carbine',
      'weapon_rifle',
      'weapon_sniper',
      'weapon_grenade_launcher',
    ]) {
      const result = resolveWeaponMount(defId, empty);
      expect(result.kind, defId).toBe('procedural');
      if (result.kind !== 'procedural') {
        continue;
      }
      expect(result.spec.muzzle.x).toBeGreaterThan(0);
      expect(result.modSockets.muzzle).toEqual(result.spec.muzzle);
      expect(result.modSockets.stock).toBeDefined();
      expect(result.modSockets.optic).toBeDefined();
      expect(result.spec.shapes.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('lança-granadas procedural tem porte mais alto/maciço e muzzle próprio', () => {
    const smg = resolveWeaponMount('weapon_smg', minimalCatalog({}));
    const launcher = resolveWeaponMount(
      'weapon_grenade_launcher',
      minimalCatalog({}),
    );
    expect(smg.kind).toBe('procedural');
    expect(launcher.kind).toBe('procedural');
    if (smg.kind !== 'procedural' || launcher.kind !== 'procedural') {
      return;
    }
    const smgBottom = Math.max(
      ...smg.spec.shapes.map((shape) => shape.y + shape.height),
    );
    const launcherBottom = Math.max(
      ...launcher.spec.shapes.map((shape) => shape.y + shape.height),
    );
    expect(launcherBottom).toBeGreaterThan(smgBottom);
  });

  it('entrada available:false continua resolvendo pelo catálogo (fallback proporcional)', () => {
    const carbine = requireEntry('weapon_carbine');
    const entry: AssetEntry = { ...carbine, available: false };
    const result = resolveWeaponMount('weapon_carbine', minimalCatalog({ [entry.key]: entry }));
    expect(result.kind).toBe('catalog');
    if (result.kind !== 'catalog') {
      return;
    }
    expect(result.entry.available).toBe(false);
    expect(result.muzzleLocal.x).toBeGreaterThan(0);
    expect(result.stockLocal).not.toBeNull();
  });

  it('novas armas do catálogo real expõem socket stock quando presentes', () => {
    for (const defId of [
      'weapon_carbine',
      'weapon_rifle',
      'weapon_sniper',
      'weapon_grenade_launcher',
    ]) {
      const result = resolveWeaponMount(defId, catalog);
      if (result.kind === 'catalog') {
        expect(result.muzzleLocal.x, defId).toBeGreaterThan(0);
        if (catalog.assets[defId]?.sockets.stock) {
          expect(result.stockLocal, defId).not.toBeNull();
          expect(result.modSockets.stock, defId).toEqual(result.stockLocal);
        }
      } else {
        expect(result.kind, defId).toBe('procedural');
      }
    }
  });
});
