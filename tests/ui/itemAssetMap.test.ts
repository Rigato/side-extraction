import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../../src/shared/items';
import {
  ITEM_ASSET_MAP,
  itemAssetEntry,
  uiAssetUrl,
  type ItemAssetEntry,
} from '../../src/ui/inventory/itemAssetMap';

interface CatalogAsset {
  key: string;
  path: string;
  pixelDensity?: number;
  available: boolean;
}

interface CatalogFile {
  assets: Record<string, CatalogAsset>;
}

const catalog = JSON.parse(
  readFileSync(
    new URL('../../public/assets/asset_catalog.json', import.meta.url),
    'utf8',
  ),
) as CatalogFile;

const mapped = Object.values(ITEM_ASSET_MAP);
const defIds = Object.keys(ITEM_DEFS);

function catalogAsset(key: string): CatalogAsset {
  const asset = catalog.assets[key];
  expect(asset, `chave ausente no catálogo: ${key}`).toBeTruthy();
  return asset as CatalogAsset;
}

describe('itemAssetMap — 100% dos itens de ITEM_DEFS', () => {
  it('mapeia os 40 defIds canônicos, sem sobra nem falta', () => {
    expect(defIds).toHaveLength(40);
    expect(mapped).toHaveLength(40);
    expect(new Set(mapped.map((entry) => entry.defId))).toEqual(new Set(defIds));
  });

  it('cada defId aponta para uma entrada disponível do catálogo (P3 aceita fallback)', () => {
    for (const defId of defIds) {
      const entry = itemAssetEntry(defId) as ItemAssetEntry | null;
      expect(entry, `defId sem arte: ${defId}`).not.toBeNull();

      // `icon_arena_pass` é asset P3: pode ainda não existir no catálogo (160);
      // a UI cai no fallback SVG sem quebrar.
      if (entry!.key === 'icon_arena_pass' && !catalog.assets[entry!.key]) {
        continue;
      }
      const asset = catalogAsset(entry!.key);
      expect(asset.available).toBe(true);
      expect(asset.path).toBe(entry!.path);
    }
    const arenaPass = itemAssetEntry('item_arena_pass');
    expect(arenaPass).toMatchObject({
      defId: 'item_arena_pass',
      key: 'icon_arena_pass',
      path: 'assets/ui/icons/icon_arena_pass.png',
    });

    // WP4.7: a Multitool tática usa a chave P4 publicada no catálogo.
    const multitool = itemAssetEntry('item_multitool');
    expect(multitool).toMatchObject({
      defId: 'item_multitool',
      key: 'icon_multitool',
      path: 'assets/ui/icons/icon_multitool.png',
    });
    expect(catalogAsset('icon_multitool').available).toBe(true);
  });

  it('as 26 entradas de ui/icons são HD 3× de 96×96 e os itens de arma/mods existem', () => {
    const icons = mapped.filter((entry) => entry.path.startsWith('assets/ui/icons/'));
    expect(icons).toHaveLength(26);

    for (const entry of icons) {
      if (entry.key === 'icon_arena_pass' && !catalog.assets[entry.key]) {
        continue;
      }
      const asset = catalogAsset(entry.key);
      expect(asset.pixelDensity).toBe(3);
      // 32 px lógicos × 3 = PNG de 96×96.
      expect(entry.path).toMatch(/^assets\/ui\/icons\/icon_[a-z0-9_]+\.png$/);
    }

    for (const entry of mapped.filter((item) => item.defId.startsWith('weapon_'))) {
      expect(catalogAsset(entry.key).pixelDensity).toBe(3);
    }

    for (const entry of mapped.filter((item) => item.defId.startsWith('mod_'))) {
      expect(catalogAsset(entry.key).available).toBe(true);
    }
  });

  it('mapeia os novos tiers de equipamento e capacetes para as chaves do catálogo', () => {
    const expected: Array<[string, string, string]> = [
      ['equip_body_armor_light', 'icon_armor_light', 'assets/ui/icons/icon_armor_light.png'],
      ['equip_body_armor_tactical', 'icon_body_armor', 'assets/ui/icons/icon_body_armor.png'],
      ['equip_body_armor_heavy', 'icon_armor_heavy', 'assets/ui/icons/icon_armor_heavy.png'],
      ['equip_belt_t2', 'icon_belt_t2', 'assets/ui/icons/icon_belt_t2.png'],
      ['equip_belt_t3', 'icon_belt_t3', 'assets/ui/icons/icon_belt_t3.png'],
      ['equip_backpack_small', 'icon_backpack_small', 'assets/ui/icons/icon_backpack_small.png'],
      ['equip_backpack_large', 'icon_backpack_large', 'assets/ui/icons/icon_backpack_large.png'],
      ['equip_helmet_tactical', 'icon_helmet_tactical', 'assets/ui/icons/icon_helmet_tactical.png'],
      ['equip_gas_mask', 'icon_gas_mask', 'assets/ui/icons/icon_gas_mask.png'],
    ];
    for (const [defId, key, path] of expected) {
      const entry = itemAssetEntry(defId);
      expect(entry, defId).toMatchObject({ defId, key, path });
      expect(catalogAsset(key).path).toBe(path);
    }
  });

  it('defId desconhecido devolve null e a URL respeita a raiz pública', () => {
    expect(itemAssetEntry('def_que_nao_existe')).toBeNull();
    expect(itemAssetEntry(null)).toBeNull();

    const url = uiAssetUrl(ITEM_ASSET_MAP.ammo_9mm!.path);
    expect(url).toContain('assets/ui/icons/icon_ammo_9mm.png');
  });
});
