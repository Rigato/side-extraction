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
  it('mapeia os 19 defIds canônicos, sem sobra nem falta', () => {
    expect(defIds).toHaveLength(19);
    expect(mapped).toHaveLength(19);
    expect(new Set(mapped.map((entry) => entry.defId))).toEqual(new Set(defIds));
  });

  it('cada defId aponta para uma entrada disponível do catálogo', () => {
    for (const defId of defIds) {
      const entry = itemAssetEntry(defId) as ItemAssetEntry | null;
      expect(entry, `defId sem arte: ${defId}`).not.toBeNull();

      const asset = catalogAsset(entry!.key);
      expect(asset.available).toBe(true);
      expect(asset.path).toBe(entry!.path);
    }
  });

  it('as 11 entradas de ui/icons são HD 3× de 96×96 e os itens de arma/mods existem', () => {
    const icons = mapped.filter((entry) => entry.path.startsWith('assets/ui/icons/'));
    expect(icons).toHaveLength(11);

    for (const entry of icons) {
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

  it('defId desconhecido devolve null e a URL respeita a raiz pública', () => {
    expect(itemAssetEntry('def_que_nao_existe')).toBeNull();
    expect(itemAssetEntry(null)).toBeNull();

    const url = uiAssetUrl(ITEM_ASSET_MAP.ammo_9mm!.path);
    expect(url).toContain('assets/ui/icons/icon_ammo_9mm.png');
  });
});
