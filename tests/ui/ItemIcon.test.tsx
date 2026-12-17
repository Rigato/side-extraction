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

  it('cobre todos os 53 itens mapeados com uma imagem (sem catálogo publicado)', () => {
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

describe('ItemIcon — ícones P5.11 dos 10 itens valiosos (catálogo real + fallback)', () => {
  const VALUE_LOOT_DEFS = [
    ['loot_copper_coil', 'assets/ui/icons/icon_loot_copper_coil.png'],
    ['loot_ration_tin', 'assets/ui/icons/icon_loot_ration_tin.png'],
    ['loot_dosimeter', 'assets/ui/icons/icon_loot_dosimeter.png'],
    ['loot_pressure_valve', 'assets/ui/icons/icon_loot_pressure_valve.png'],
    ['loot_data_tape', 'assets/ui/icons/icon_loot_data_tape.png'],
    ['loot_silver_watch', 'assets/ui/icons/icon_loot_silver_watch.png'],
    ['loot_gold_relay', 'assets/ui/icons/icon_loot_gold_relay.png'],
    ['loot_turbine_core', 'assets/ui/icons/icon_loot_turbine_core.png'],
    ['loot_cryo_vial', 'assets/ui/icons/icon_loot_cryo_vial.png'],
    ['loot_blackbox', 'assets/ui/icons/icon_loot_blackbox.png'],
  ] as const;

  const realCatalog = validateCatalog(
    JSON.parse(
      readFileSync(join(process.cwd(), 'public/assets/asset_catalog.json'), 'utf8'),
    ),
  );

  function catalogWithoutValueLootIcons(): AssetCatalog {
    const assets = { ...realCatalog.assets };
    for (const [defId] of VALUE_LOOT_DEFS) {
      delete assets[ITEM_ASSET_MAP[defId]!.key];
    }
    return { ...realCatalog, assets };
  }

  it('usa o PNG HD 3× publicado dos 10 ícones icon_loot_* e cai no SVG quando ausentes', () => {
    gameBus.publishCatalog({
      catalog: realCatalog,
      fallbackKeys: [],
      failedKeys: [],
    });
    for (const [defId, path] of VALUE_LOOT_DEFS) {
      const key = ITEM_ASSET_MAP[defId]!.key;
      const entry = realCatalog.assets[key];
      expect(entry, defId).toBeDefined();
      expect(entry!.available, defId).toBe(true);
      expect(entry!.pixelDensity, defId).toBe(3);
      expect(entry!.path, defId).toBe(path);

      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img')?.getAttribute('src'), defId).toContain(path);
      unmount();
    }

    gameBus.publishCatalog({
      catalog: catalogWithoutValueLootIcons(),
      fallbackKeys: [],
      failedKeys: [],
    });
    for (const [defId] of VALUE_LOOT_DEFS) {
      const { container, unmount } = render(<ItemIcon defId={defId} />);
      expect(container.querySelector('img'), defId).toBeNull();
      expect(container.querySelector('svg'), defId).not.toBeNull();
      unmount();
    }
  });
});

describe('ItemIcon — dimensões retangulares P5.10 (width/height)', () => {
  it('aplica width/height inline no wrapper e a imagem preenche com object-contain', () => {
    const { container } = render(
      <ItemIcon defId="weapon_sniper" width={141} height={32} />,
    );
    const wrapper = container.firstElementChild as HTMLElement;

    expect(wrapper.tagName).toBe('SPAN');
    expect(wrapper.style.width).toBe('141px');
    expect(wrapper.style.height).toBe('32px');
    const img = wrapper.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.className).toContain('object-contain');
    expect(img?.className).toContain('w-full');
    expect(img?.className).toContain('h-full');
    expect(wrapper.className).not.toMatch(/(?:^| )h-6(?: |$)/);
    expect(wrapper.className).not.toMatch(/(?:^| )w-6(?: |$)/);
  });

  it('fallback SVG proporcional preenche o wrapper retangular', () => {
    const { container } = render(
      <ItemIcon
        defId="weapon_sniper"
        width={141}
        height={32}
        forceFallback
      />,
    );
    const wrapper = container.firstElementChild as HTMLElement;

    expect(wrapper.style.width).toBe('141px');
    expect(wrapper.style.height).toBe('32px');
    expect(wrapper.querySelector('img')).toBeNull();
    const svg = wrapper.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('class')).toContain('h-full');
    expect(svg?.getAttribute('class')).toContain('w-full');
  });

  it('respeita a precedência width/height > size > className > default h-6 w-6', () => {
    const rectWins = render(
      <ItemIcon
        defId="weapon_sniper"
        width={141}
        height={32}
        size={20}
        className="h-8 w-8 custom-rect"
      />,
    );
    const rectWrapper = rectWins.container.firstElementChild as HTMLElement;
    expect(rectWrapper.style.width).toBe('141px');
    expect(rectWrapper.style.height).toBe('32px');
    expect(rectWrapper.className).toContain('custom-rect');
    rectWins.unmount();

    const sizeWins = render(
      <ItemIcon defId="weapon_sniper" size={20} className="h-8 w-8" />,
    );
    const sizeWrapper = sizeWins.container.firstElementChild as HTMLElement;
    expect(sizeWrapper.style.width).toBe('20px');
    expect(sizeWrapper.style.height).toBe('20px');
    expect(sizeWrapper.className).toMatch(/(?:^| )h-8(?: |$)/);
    expect(sizeWrapper.className).not.toMatch(/(?:^| )h-6(?: |$)/);
    sizeWins.unmount();

    const classWins = render(
      <ItemIcon defId="weapon_sniper" className="h-9 w-9" />,
    );
    const classWrapper = classWins.container.firstElementChild as HTMLElement;
    expect(classWrapper.style.width).toBe('');
    expect(classWrapper.style.height).toBe('');
    expect(classWrapper.className).toMatch(/(?:^| )h-9(?: |$)/);
    expect(classWrapper.className).toMatch(/(?:^| )w-9(?: |$)/);
    expect(classWrapper.className).not.toMatch(/(?:^| )h-6(?: |$)/);
    classWins.unmount();

    const defaulted = render(<ItemIcon defId="weapon_sniper" />);
    const defaultWrapper = defaulted.container.firstElementChild as HTMLElement;
    expect(defaultWrapper.style.width).toBe('');
    expect(defaultWrapper.className).toMatch(/(?:^| )h-6(?: |$)/);
    expect(defaultWrapper.className).toMatch(/(?:^| )w-6(?: |$)/);
  });

  it('com apenas um eixo informado usa o mesmo valor nos dois (atalho quadrado)', () => {
    const widthOnly = render(
      <ItemIcon defId="weapon_sniper" width={141} />,
    );
    const widthWrapper = widthOnly.container.firstElementChild as HTMLElement;
    expect(widthWrapper.style.width).toBe('141px');
    expect(widthWrapper.style.height).toBe('141px');
    widthOnly.unmount();

    const heightOnly = render(
      <ItemIcon defId="weapon_sniper" height={32} />,
    );
    const heightWrapper = heightOnly.container.firstElementChild as HTMLElement;
    expect(heightWrapper.style.width).toBe('32px');
    expect(heightWrapper.style.height).toBe('32px');
  });

  it('preserva size retangular legado e ignora width/height inválidos', () => {
    const sized = render(<ItemIcon defId="weapon_sniper" size={48} />);
    const sizedWrapper = sized.container.firstElementChild as HTMLElement;
    expect(sizedWrapper.style.width).toBe('48px');
    expect(sizedWrapper.style.height).toBe('48px');
    expect(sizedWrapper.className).not.toMatch(/(?:^| )h-6(?: |$)/);
    sized.unmount();

    const invalid = render(
      <ItemIcon
        defId="weapon_sniper"
        width={0}
        height={Number.NaN}
        size={24}
      />,
    );
    const invalidWrapper = invalid.container.firstElementChild as HTMLElement;
    expect(invalidWrapper.style.width).toBe('24px');
    expect(invalidWrapper.style.height).toBe('24px');
    invalid.unmount();

    const nonFinite = render(
      <ItemIcon
        defId="weapon_sniper"
        width={Number.POSITIVE_INFINITY}
        height={-4}
        className="h-7 w-7"
      />,
    );
    const nonFiniteWrapper =
      nonFinite.container.firstElementChild as HTMLElement;
    expect(nonFiniteWrapper.style.width).toBe('');
    expect(nonFiniteWrapper.className).toMatch(/(?:^| )h-7(?: |$)/);
    expect(nonFiniteWrapper.className).toMatch(/(?:^| )w-7(?: |$)/);
  });
});
