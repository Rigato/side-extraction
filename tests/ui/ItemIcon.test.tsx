import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AssetCatalog, AssetEntry } from '../../src/shared/assets';
import { validateCatalog } from '../../src/game/assets/catalogValidator';
import { gameBus } from '../../src/shared/gameBus';
import { ITEM_ASSET_MAP } from '../../src/ui/inventory/itemAssetMap';
import { ItemIcon } from '../../src/ui/components/ItemIcon';
import { catalogWithoutP3, p3SyntheticCatalog } from '../p3Contract';

describe('ItemIcon — arte HD 3× com fallback seguro', () => {
  it('renderiza o PNG do catálogo para um defId conhecido', () => {
    const { container } = render(<ItemIcon defId="item_medkit" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('assets/ui/icons/icon_medkit.png');
    expect(img?.getAttribute('draggable')).toBe('false');
  });

  it('renderiza o PNG HD 3× do Medkit Tático (item_medkit_large)', () => {
    const { container } = render(<ItemIcon defId="item_medkit_large" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.getAttribute('src')).toContain('assets/ui/icons/icon_medkit_large.png');
  });

  it('cobre todos os 43 itens mapeados com uma imagem (sem catálogo publicado)', () => {
    for (const entry of Object.values(ITEM_ASSET_MAP)) {
      const { container, unmount } = render(<ItemIcon defId={entry.defId} />);
      expect(
        container.querySelector('img')?.getAttribute('src'),
        entry.defId,
      ).toContain(entry.path);
      unmount();
    }
  });

  it('defId desconhecido ou fallback forçado desenha o SVG de categoria', () => {
    const unknown = render(<ItemIcon defId="defId_inexistente" />);
    expect(unknown.container.querySelector('img')).toBeNull();
    expect(unknown.container.querySelector('svg')).not.toBeNull();
    unknown.unmount();

    const forced = render(
      <ItemIcon defId="weapon_smg" forceFallback className="h-8 w-8" />,
    );
    expect(forced.container.querySelector('img')).toBeNull();
    expect(forced.container.querySelector('svg')).not.toBeNull();
  });

  it('imagem quebrada troca para o fallback sem quebrar a UI', () => {
    const { container } = render(<ItemIcon defId="loot_scrap" />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).not.toBeNull();
  });
});

describe('ItemIcon — WP2.1 novos calibres e fallback sem asset', () => {
  it('renderiza os ícones dos novos calibres e da carga de demolição', () => {
    const expected: Array<[string, string]> = [
      ['ammo_556', 'assets/ui/icons/icon_ammo_556.png'],
      ['ammo_762', 'assets/ui/icons/icon_ammo_762.png'],
      ['ammo_40mm', 'assets/ui/icons/icon_ammo_40mm.png'],
      ['item_breach_charge', 'assets/ui/icons/icon_breach_charge.png'],
    ];
    for (const [defId, path] of expected) {
      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img')?.getAttribute('src')).toContain(path);
      unmount();
    }
  });

  it('sem asset (erro de imagem ou fallback forçado) desenha o SVG proporcional', () => {
    const broken = render(<ItemIcon defId="ammo_40mm" />);
    const img = broken.container.querySelector('img');
    expect(img).not.toBeNull();
    fireEvent.error(img as HTMLImageElement);
    expect(broken.container.querySelector('img')).toBeNull();
    expect(broken.container.querySelector('svg')).not.toBeNull();
    broken.unmount();

    const forced = render(<ItemIcon defId="weapon_grenade_launcher" forceFallback />);
    expect(forced.container.querySelector('img')).toBeNull();
    expect(forced.container.querySelector('svg')).not.toBeNull();
  });
});


describe('ItemIcon — catálogo/available (P2.1)', () => {
  function publishCatalogEntry(overrides: Partial<AssetEntry>): void {
    const entry: AssetEntry = {
      key: 'icon_helmet_tactical',
      category: 'ui/icons',
      path: 'assets/ui/icons/icon_helmet_tactical.png',
      width: 32,
      height: 32,
      pixelDensity: 3,
      pivot: { x: 16, y: 16 },
      sockets: {},
      fallback: { shape: 'rect', color: '#8aa0c8', label: 'HELMET' },
      tags: ['ui', 'icon'],
      available: true,
      ...overrides,
    };
    const catalog: AssetCatalog = {
      version: '0.2.0',
      grid: { tileSize: 48, characterHeight: 52, unit: 'px' },
      assets: { [entry.key]: entry },
    };
    gameBus.publishCatalog({ catalog, fallbackKeys: [], failedKeys: [] });
  }

  it('usa o path do catálogo quando a chave está available:true', () => {
    publishCatalogEntry({
      path: 'assets/ui/icons/icon_helmet_alt.png',
    });
    const { container } = render(<ItemIcon defId="equip_helmet_tactical" />);
    expect(container.querySelector('img')?.getAttribute('src')).toContain(
      'assets/ui/icons/icon_helmet_alt.png',
    );
  });

  it('cai no SVG quando available:false ou quando a chave não existe no catálogo', () => {
    publishCatalogEntry({ available: false });
    const unavailable = render(<ItemIcon defId="equip_helmet_tactical" />);
    expect(unavailable.container.querySelector('img')).toBeNull();
    expect(unavailable.container.querySelector('svg')).not.toBeNull();
    unavailable.unmount();

    // Catálogo publicado sem a chave de gás: também é fallback.
    publishCatalogEntry({ key: 'icon_other', path: 'assets/ui/icons/other.png' });
    const missing = render(<ItemIcon defId="equip_gas_mask" />);
    expect(missing.container.querySelector('img')).toBeNull();
    expect(missing.container.querySelector('svg')).not.toBeNull();
  });

  it('renderiza os ícones dos novos tiers de equipamento', () => {
    const expected: Array<[string, string]> = [
      ['equip_body_armor_light', 'assets/ui/icons/icon_armor_light.png'],
      ['equip_body_armor_tactical', 'assets/ui/icons/icon_body_armor.png'],
      ['equip_body_armor_heavy', 'assets/ui/icons/icon_armor_heavy.png'],
      ['equip_belt_t2', 'assets/ui/icons/icon_belt_t2.png'],
      ['equip_belt_t3', 'assets/ui/icons/icon_belt_t3.png'],
      ['equip_backpack_small', 'assets/ui/icons/icon_backpack_small.png'],
      ['equip_backpack_large', 'assets/ui/icons/icon_backpack_large.png'],
      ['equip_helmet_tactical', 'assets/ui/icons/icon_helmet_tactical.png'],
      ['equip_gas_mask', 'assets/ui/icons/icon_gas_mask.png'],
    ];
    for (const [defId, path] of expected) {
      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img')?.getAttribute('src')).toContain(path);
      unmount();
    }
  });
});

describe('ItemIcon — grades P2-A com sprite real', () => {
  const realCatalog = validateCatalog(
    JSON.parse(
      readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
    ),
  );

  it('4 armas longas e 2 coronhas usam o PNG real (available:true, HD 3×)', () => {
    gameBus.publishCatalog({
      catalog: realCatalog,
      fallbackKeys: [],
      failedKeys: [],
    });

    const expected: Array<[string, string]> = [
      ['weapon_carbine', 'assets/weapons/carbine.png'],
      ['weapon_rifle', 'assets/weapons/rifle.png'],
      ['weapon_sniper', 'assets/weapons/sniper.png'],
      ['weapon_grenade_launcher', 'assets/weapons/grenade_launcher.png'],
      ['mod_stock_light', 'assets/weapons/mods/stock_light.png'],
      ['mod_stock_heavy', 'assets/weapons/mods/stock_heavy.png'],
    ];

    for (const [defId, path] of expected) {
      const entry = Object.values(realCatalog.assets).find((item) => item.path === path);
      expect(entry, `entrada real de ${defId}`).toBeDefined();
      expect(entry!.available, defId).toBe(true);
      expect(entry!.pixelDensity, defId).toBe(3);

      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img')?.getAttribute('src'), defId).toContain(path);
      unmount();
    }
  });
});

describe('ItemIcon — P3 icon_arena_pass (forward-compat)', () => {
  const realCatalog = validateCatalog(
    JSON.parse(
      readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
    ),
  );

  it('sem a chave publicada cai no SVG; com o lote P3 usa o PNG do catálogo', () => {
    gameBus.publishCatalog({
      catalog: catalogWithoutP3(realCatalog),
      fallbackKeys: [],
      failedKeys: [],
    });
    const absent = render(<ItemIcon defId="item_arena_pass" />);
    expect(absent.container.querySelector('img')).toBeNull();
    expect(absent.container.querySelector('svg')).not.toBeNull();
    absent.unmount();

    gameBus.publishCatalog({
      catalog: p3SyntheticCatalog(realCatalog),
      fallbackKeys: [],
      failedKeys: [],
    });
    const present = render(<ItemIcon defId="item_arena_pass" />);
    expect(present.container.querySelector('img')?.getAttribute('src')).toContain(
      'assets/ui/icons/icon_arena_pass.png',
    );
    present.unmount();
  });
});

describe('ItemIcon — ícones P5.3 publicados no catálogo (fallback preservado)', () => {
  const P5_ICONS: ReadonlyArray<readonly [string, string]> = [
    ['equip_backpack_pouch', 'assets/ui/icons/icon_backpack_pouch.png'],
    ['equip_backpack_expedition', 'assets/ui/icons/icon_backpack_expedition.png'],
  ];

  const realCatalog = validateCatalog(
    JSON.parse(
      readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
    ),
  );

  /** Catálogo sintético sem as duas chaves, para forçar o fallback geométrico. */
  function catalogWithoutP5Icons(): AssetCatalog {
    const assets = { ...realCatalog.assets };
    for (const [defId] of P5_ICONS) {
      delete assets[ITEM_ASSET_MAP[defId]!.key];
    }
    return { ...realCatalog, assets };
  }

  it('com o catálogo publicado, as duas chaves usam o PNG HD 3× real', () => {
    gameBus.publishCatalog({
      catalog: realCatalog,
      fallbackKeys: [],
      failedKeys: [],
    });
    for (const [defId, path] of P5_ICONS) {
      const key = ITEM_ASSET_MAP[defId]!.key;
      const entry = realCatalog.assets[key];
      expect(entry, defId).toBeDefined();
      expect(entry!.available, defId).toBe(true);
      expect(entry!.pixelDensity, defId).toBe(3);
      expect(entry!.width, defId).toBe(32);
      expect(entry!.height, defId).toBe(32);
      expect(entry!.path, defId).toBe(path);

      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img')?.getAttribute('src'), defId).toContain(path);
      unmount();
    }
  });

  it('com o catálogo sem as chaves, desenha o SVG de equipamento', () => {
    gameBus.publishCatalog({
      catalog: catalogWithoutP5Icons(),
      fallbackKeys: [],
      failedKeys: [],
    });
    for (const [defId] of P5_ICONS) {
      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img'), defId).toBeNull();
      expect(container.querySelector('svg'), defId).not.toBeNull();
      unmount();
    }
  });

  it('available:false continua caindo no fallback geométrico', () => {
    const unavailable = catalogWithoutP5Icons();
    const key = ITEM_ASSET_MAP.equip_backpack_pouch!.key;
    unavailable.assets[key] = {
      ...realCatalog.assets[key]!,
      available: false,
    };
    gameBus.publishCatalog({ catalog: unavailable, fallbackKeys: [], failedKeys: [] });
    const fallback = render(<ItemIcon defId="equip_backpack_pouch" />);
    expect(fallback.container.querySelector('img')).toBeNull();
    expect(fallback.container.querySelector('svg')).not.toBeNull();
  });
});
